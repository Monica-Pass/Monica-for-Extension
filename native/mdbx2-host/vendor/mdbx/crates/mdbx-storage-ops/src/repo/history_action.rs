use rusqlite::{params, OptionalExtension};
use serde::de::DeserializeOwned;

use mdbx_core::tiga::{AuthorizationDecision, TigaOperation, TigaScope};

use crate::repo::CommitHistoryRepo;
use mdbx_storage_core::connection::VaultConnection;
use mdbx_storage_core::crypto_layer::{decrypt_field, FieldKeyPurpose};
use mdbx_storage_core::error::{StorageError, StorageResult};
use mdbx_storage_core::repo::{
    AttachmentRepo, CommitChange, CommitContext, CommitOperation, EntryRepo, ObjectVersionRepo,
    OperationExecution,
};
use mdbx_storage_core::sync_state::{
    AttachmentRow, EntryRow, ObjectLabelAssignmentRow, ObjectLabelRow, ObjectRelationRow,
    ProjectRow,
};
use mdbx_storage_core::tiga::TigaService;
use mdbx_storage_core::tiga_policy::TigaAuthorizationContext;

pub const MAX_COMMIT_DIFF_ITEMS: usize = 500;
pub const MAX_COMMIT_DIFF_PREVIEW_CHARS: usize = 512;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommitDiffItem {
    pub commit_id: String,
    pub object_type: String,
    pub object_id: String,
    pub collection_id: Option<String>,
    pub previous_title: Option<String>,
    pub current_title: Option<String>,
    pub previous_payload_preview: Option<String>,
    pub current_payload_preview: Option<String>,
    pub previous_deleted: Option<bool>,
    pub current_deleted: bool,
    pub changed_fields: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommitRevertResult {
    pub commit_id: String,
    pub reverted_object_count: usize,
}

#[derive(Debug, Clone)]
struct RawObjectVersion {
    object_type: String,
    object_id: String,
    commit_id: String,
    snapshot_ct: Vec<u8>,
}

#[derive(Debug, Clone, Default)]
struct DecodedState {
    collection_id: Option<String>,
    title: Option<String>,
    payload: Option<Vec<u8>>,
    deleted: bool,
}

pub struct HistoryActionRepo;

#[derive(Debug, serde::Serialize)]
pub struct HistoryDetail {
    pub object_type: String,
    pub object_id: String,
    pub action: String,
    pub snapshot_available: bool,
    pub previous_commit: Option<String>,
    pub changed_fields: Vec<String>,
}

pub struct EntryRestore<'a> {
    pub entry_id: &'a str,
    pub source_commit: &'a str,
    pub expected_head: &'a str,
    pub operation_id: &'a str,
    /// None restores title and payload. An explicit field restores only that field.
    pub field: Option<&'a str>,
}

impl HistoryActionRepo {
    /// Redacted commit detail, including declared changes whose snapshots are no longer retained.
    pub fn describe_commit(
        conn: &VaultConnection,
        commit: &str,
        context: TigaAuthorizationContext<'_>,
    ) -> StorageResult<Vec<HistoryDetail>> {
        super::object_history::require_session(conn)?;
        let history = CommitHistoryRepo::get(conn, commit)?
            .ok_or_else(|| StorageError::NotFound(commit.into()))?;
        let mut details = Vec::new();
        for change in history.changes {
            let available: bool = conn.inner().query_row(
                "SELECT EXISTS(SELECT 1 FROM object_versions WHERE object_type=?1 AND object_id=?2 AND commit_id=?3)",
                params![change.object_type, change.object_id, commit], |row| row.get(0))?;
            let mut previous_commit = None;
            let mut changed_fields = Vec::new();
            if available && change.object_type == "entry" && change.action != "create" {
                previous_commit = previous_entry_commit(conn, &change.object_id, commit)?;
                if let Some(from) = &previous_commit {
                    changed_fields =
                        Self::compare_entry(conn, &change.object_id, from, commit, context)?;
                }
            } else if change.object_type != "entry" || change.action == "create" {
                changed_fields = change
                    .fields
                    .into_iter()
                    .filter(|name| {
                        matches!(
                            name.as_str(),
                            "title"
                                | "payload"
                                | "project_id"
                                | "group_id"
                                | "entry_type"
                                | "deleted"
                                | "name"
                                | "label_id"
                                | "relation_kind"
                                | "payload_schema_version"
                        )
                    })
                    .collect();
            }
            let action = match change.action.as_str() {
                "change" | "update" if changed_fields.iter().any(|f| f == "deleted") => {
                    if checked_revision(conn, &change.object_id, commit)?.deleted {
                        "delete".into()
                    } else {
                        "restore".into()
                    }
                }
                "change" | "update" if changed_fields.iter().any(|f| f == "collection") => {
                    "move".into()
                }
                "change" if previous_commit.is_some() => "update".into(),
                "create" | "update" | "move" | "delete" | "restore" | "revert" | "change" => {
                    change.action
                }
                _ => "other".into(),
            };
            details.push(HistoryDetail {
                object_type: change.object_type,
                object_id: change.object_id,
                action,
                snapshot_available: available,
                previous_commit,
                changed_fields,
            });
        }
        Ok(details)
    }

    pub fn restore_entry_content(
        conn: &VaultConnection,
        ctx: &CommitContext,
        request: EntryRestore<'_>,
        context: TigaAuthorizationContext<'_>,
    ) -> StorageResult<String> {
        super::object_history::require_session(conn)?;
        let EntryRestore {
            entry_id,
            source_commit,
            expected_head,
            operation_id,
            field,
        } = request;
        if field == Some("monica_password_encoding") {
            return Err(StorageError::Validation(
                "restore the password, not its encoding".into(),
            ));
        }
        let field = field.map(canonical_field);
        if field.is_some_and(|name| {
            !matches!(name, "title" | "collection") && !KNOWN_FIELDS.contains(&name)
        }) {
            return Err(StorageError::Validation("unsupported restore field".into()));
        }
        let change = CommitChange {
            object_type: "entry".into(),
            object_id: entry_id.into(),
            action: "restore".into(),
            fields: vec![field.unwrap_or("content").into()],
        };
        let operation = CommitOperation::new(
            operation_id,
            "restore-entry-content",
            "main",
            "restore",
            "entry",
            vec![change],
        )
        .with_parents(vec![expected_head.into()])
        .with_message(format!("restore entry revision {source_commit}"));
        let scope = TigaScope::Entry {
            entry_id: entry_id.into(),
        };
        let (commit, _) = TigaService::execute_authorized_with_commit(
            conn,
            &scope,
            TigaOperation::RestoreSnapshot,
            context,
            || {
                let execution = ctx.run_operation_in_transaction(conn, operation, |scoped| {
                    let mut current = ObjectVersionRepo::current_entry_row(conn, entry_id)?;
                    if current.head_commit_id != expected_head || current.deleted {
                        return Err(StorageError::ConstraintViolation(
                            "entry has changed or was deleted".into(),
                        ));
                    }
                    let source = checked_revision(conn, entry_id, source_commit)?;
                    if source.entry_type != current.entry_type
                        || source.payload_schema_version != current.payload_schema_version
                    {
                        return Err(StorageError::ConstraintViolation(
                            "incompatible entry revision".into(),
                        ));
                    }
                    let changed = entry_fields(conn, &current, &source)?;
                    if !changed.iter().any(|name| {
                        field.map_or_else(
                            || !matches!(name.as_str(), "collection" | "deleted" | "policy"),
                            |key| name == key,
                        )
                    }) {
                        return Err(StorageError::ConstraintViolation(
                            "entry content is unchanged".into(),
                        ));
                    }
                    match field {
                        None => {
                            current.title_ct = source.title_ct;
                            current.payload_ct = source.payload_ct;
                        }
                        Some("title") => current.title_ct = source.title_ct,
                        Some("collection") => {
                            let entry_type = current
                                .entry_type
                                .parse()
                                .map_err(StorageError::Validation)?;
                            mdbx_storage_core::repo::CollectionProfileRepo::ensure_object_write_allowed(
                                conn,
                                &current.project_id,
                                &entry_type,
                            )?;
                            current.project_id = source.project_id;
                        }
                        Some(key) => restore_payload_field(conn, &mut current, &source, key)?,
                    }
                    let id = scoped
                        .commit_object_change(conn, "entries", entry_id, "restore", "entry")?;
                    EntryRepo::apply_version_for_commit(conn, scoped, &current, &id)
                })?;
                let (OperationExecution::Applied { commit_id, .. }
                | OperationExecution::AlreadyCommitted { commit_id }) = execution;
                Ok((commit_id.clone(), commit_id))
            },
        )?;
        Ok(commit)
    }

    /// Compare retained revisions inside the disclosure decision. Only fixed labels leave storage.
    pub fn compare_entry(
        conn: &VaultConnection,
        entry_id: &str,
        from: &str,
        to: &str,
        context: TigaAuthorizationContext<'_>,
    ) -> StorageResult<Vec<String>> {
        super::object_history::require_session(conn)?;
        let scope = TigaScope::Entry {
            entry_id: entry_id.into(),
        };
        let (fields, _) = TigaService::execute_authorized(
            conn,
            &scope,
            TigaOperation::RevealSecret,
            context,
            || {
                let before = checked_revision(conn, entry_id, from)?;
                let after = checked_revision(conn, entry_id, to)?;
                entry_fields(conn, &before, &after)
            },
        )?;
        Ok(fields)
    }

    pub fn list_commit_diff(
        conn: &VaultConnection,
        commit_id: &str,
    ) -> StorageResult<Vec<CommitDiffItem>> {
        let history = CommitHistoryRepo::get(conn, commit_id)?
            .ok_or_else(|| StorageError::NotFound(commit_id.to_string()))?;
        let versions = versions_for_commit(conn, commit_id)?;
        let mut items = Vec::with_capacity(versions.len());
        for version in versions {
            let change = history.changes.iter().find(|change| {
                change.object_type == version.object_type && change.object_id == version.object_id
            });
            let created = change.is_some_and(|change| change.action == "create");
            let previous = if created {
                None
            } else {
                previous_version(conn, &version)?
            };
            let current_state = decode_state(conn, &version)?;
            let previous_state = previous
                .as_ref()
                .map(|value| decode_state(conn, value))
                .transpose()?;
            let declared_fields = change
                .map(|change| change.fields.clone())
                .unwrap_or_default();
            let mut changed_fields =
                if version.object_type == "entry" && !created && previous.is_none() {
                    vec!["previous_unavailable".into()]
                } else {
                    merge_changed_fields(declared_fields, previous_state.as_ref(), &current_state)
                };
            if version.object_type == "entry" {
                if let Some(previous) = &previous {
                    let before = checked_revision(conn, &version.object_id, &previous.commit_id)?;
                    let after = checked_revision(conn, &version.object_id, commit_id)?;
                    for field in entry_fields(conn, &before, &after)? {
                        if !changed_fields.contains(&field) {
                            changed_fields.push(field);
                        }
                    }
                }
            }
            items.push(CommitDiffItem {
                commit_id: version.commit_id.clone(),
                object_type: version.object_type.clone(),
                object_id: version.object_id.clone(),
                collection_id: current_state
                    .collection_id
                    .clone()
                    .or_else(|| previous_state.as_ref()?.collection_id.clone()),
                previous_title: previous_state
                    .as_ref()
                    .and_then(|state| state.title.clone()),
                current_title: current_state.title,
                previous_payload_preview: previous_state
                    .as_ref()
                    .and_then(|state| state.payload.as_deref())
                    .map(preview_bytes),
                current_payload_preview: current_state.payload.as_deref().map(preview_bytes),
                previous_deleted: previous_state.as_ref().map(|state| state.deleted),
                current_deleted: current_state.deleted,
                changed_fields,
                created_at: history.created_at.clone(),
            });
        }
        Ok(items)
    }

    pub fn revert_commit_authorized(
        conn: &VaultConnection,
        ctx: &CommitContext,
        commit_id: &str,
        operation_id: &str,
        context: TigaAuthorizationContext<'_>,
    ) -> StorageResult<(CommitRevertResult, AuthorizationDecision)> {
        let (result, decision) = TigaService::execute_authorized_with_commit(
            conn,
            &TigaScope::Vault,
            TigaOperation::RestoreSnapshot,
            context,
            || {
                let result = Self::revert_commit(conn, ctx, commit_id, operation_id)?;
                let recovery_commit_id = result.commit_id.clone();
                Ok((result, recovery_commit_id))
            },
        )?;
        Ok((result, decision))
    }

    fn revert_commit(
        conn: &VaultConnection,
        ctx: &CommitContext,
        commit_id: &str,
        operation_id: &str,
    ) -> StorageResult<CommitRevertResult> {
        let history = CommitHistoryRepo::get(conn, commit_id)?
            .ok_or_else(|| StorageError::NotFound(commit_id.to_string()))?;
        let target_versions = versions_for_commit(conn, commit_id)?
            .into_iter()
            .filter(|version| version.object_type == "entry")
            .collect::<Vec<_>>();
        if target_versions.is_empty() {
            return Err(StorageError::ConstraintViolation(format!(
                "commit {commit_id} has no restorable entry versions"
            )));
        }
        if history.changes.iter().any(|change| {
            change.object_type == "entry"
                && !target_versions
                    .iter()
                    .any(|v| v.object_id == change.object_id)
        }) {
            return Err(StorageError::ConstraintViolation(
                "incomplete entry history".into(),
            ));
        }
        let changes = target_versions
            .iter()
            .map(|row| CommitChange {
                object_type: "entry".to_string(),
                object_id: row.object_id.clone(),
                action: "revert".to_string(),
                fields: vec!["history".to_string()],
            })
            .collect::<Vec<_>>();
        let operation = CommitOperation::new(
            operation_id.to_string(),
            "revert-commit",
            "main",
            "restore",
            "entry",
            changes,
        )
        .with_message(format!("revert commit {commit_id}"));
        let replay: bool = conn.inner().query_row(
            "SELECT EXISTS(SELECT 1 FROM commit_operations WHERE operation_id = ?1)",
            [operation_id],
            |row| row.get(0),
        )?;
        // The existing receipt path also verifies the original request and integrity tag.
        let recovery_commit_id = ctx.create_operation_commit(conn, &operation)?;
        if !replay {
            for version in &target_versions {
                let current = ObjectVersionRepo::current_entry_row(conn, &version.object_id)?;
                let created = history.changes.iter().any(|c| {
                    c.object_type == "entry"
                        && c.object_id == version.object_id
                        && c.action == "create"
                });
                let target = if created {
                    let mut row = current.clone();
                    row.deleted = true;
                    row
                } else {
                    let previous = previous_entry_commit(conn, &version.object_id, commit_id)?
                        .ok_or_else(|| {
                            StorageError::ConstraintViolation(
                                "previous entry revision unavailable".into(),
                            )
                        })?;
                    checked_revision(conn, &version.object_id, &previous)?
                };
                if current.head_commit_id != commit_id
                    && (created || !entry_fields(conn, &current, &target)?.is_empty())
                {
                    return Err(StorageError::ConstraintViolation(
                        "entry changed after this commit".into(),
                    ));
                }
                EntryRepo::apply_version_for_commit(conn, ctx, &target, &recovery_commit_id)?;
            }
        }
        Ok(CommitRevertResult {
            commit_id: recovery_commit_id,
            reverted_object_count: target_versions.len(),
        })
    }
}

// A missing revision or a merge with two possible bases requires explicit selection.
fn previous_entry_commit(
    conn: &VaultConnection,
    id: &str,
    commit: &str,
) -> StorageResult<Option<String>> {
    use std::collections::HashSet;
    let mut seen = HashSet::from([commit.to_owned()]);
    let mut level = mdbx_storage_core::repo::CommitGraphRepo::parent_ids(conn, commit)?;
    while !level.is_empty() {
        let mut next = Vec::new();
        let mut found = None;
        for parent in level {
            if !seen.insert(parent.clone()) {
                continue;
            }
            if seen.len() > 10000 {
                return Ok(None);
            }
            let Some(item) = CommitHistoryRepo::get(conn, &parent)? else {
                return Ok(None);
            };
            if item.changes.iter().any(|change| {
                change.object_id == id && (change.object_type == "entry" || item.legacy)
            }) {
                if found.is_some() || ObjectVersionRepo::get_entry(conn, id, &parent)?.is_none() {
                    return Ok(None);
                }
                found = Some(parent);
            } else {
                next.extend(item.parent_ids);
            }
        }
        if found.is_some() {
            return Ok(found);
        }
        level = next;
    }
    Ok(None)
}

// Keep unselected JSON values verbatim, including future data types and exact numbers.
type PayloadFields = std::collections::BTreeMap<String, Box<serde_json::value::RawValue>>;

fn payload_fields(bytes: &[u8]) -> serde_json::Result<PayloadFields> {
    use serde::de::{Deserializer, Error, MapAccess, Visitor};
    struct Object;
    impl<'de> Visitor<'de> for Object {
        type Value = PayloadFields;
        fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            formatter.write_str("an entry payload object")
        }
        fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
            let mut fields = PayloadFields::new();
            while let Some((key, value)) = map.next_entry()? {
                if fields.insert(key, value).is_some() {
                    return Err(A::Error::custom("ambiguous entry field"));
                }
            }
            Ok(fields)
        }
    }
    let mut parser = serde_json::Deserializer::from_slice(bytes);
    let fields = parser.deserialize_map(Object)?;
    parser.end()?;
    Ok(fields)
}

fn restore_payload_field(
    conn: &VaultConnection,
    current: &mut EntryRow,
    source: &EntryRow,
    key: &str,
) -> StorageResult<()> {
    let decode = |row: &EntryRow| {
        let bytes = EntryRepo::decrypt_payload_blob(conn, &row.entry_id, &row.payload_ct)?;
        payload_fields(&bytes).map_err(|_| {
            StorageError::Validation("field restore requires an object payload".into())
        })
    };
    let mut payload = decode(current)?;
    let mut original = decode(source)?;
    // Copy the exact representation. An empty password_plain overrides the legacy
    // password, and its encoding flag is not meaningful without the original value.
    let matches = |name: &str| canonical_field(name) == key;
    if !original
        .keys()
        .any(|name| matches(name) && name != "monica_password_encoding")
    {
        return Err(StorageError::Validation(
            "field is absent from source revision".into(),
        ));
    }
    payload.retain(|name, _| !matches(name));
    original.retain(|name, _| matches(name));
    payload.extend(original);
    let bytes = serde_json::to_vec(&payload)
        .map_err(|_| StorageError::Validation("invalid restored payload".into()))?;
    current.payload_ct = mdbx_storage_core::crypto_layer::encrypt_field(
        conn,
        FieldKeyPurpose::Record,
        &bytes,
        "entry",
        &current.entry_id,
        "payload",
    )?;
    Ok(())
}

fn checked_revision(conn: &VaultConnection, id: &str, commit: &str) -> StorageResult<EntryRow> {
    CommitHistoryRepo::get(conn, commit)?.ok_or_else(|| StorageError::NotFound(commit.into()))?;
    let row = ObjectVersionRepo::get_entry(conn, id, commit)?
        .ok_or_else(|| StorageError::NotFound("entry revision unavailable".into()))?;
    if row.entry_id != id || row.head_commit_id != commit {
        return Err(StorageError::Validation(
            "entry revision identity mismatch".into(),
        ));
    }
    Ok(row)
}

fn canonical_field(name: &str) -> &str {
    match name {
        "password_plain" | "monica_password_encoding" => "password",
        "custom_fields" => "customFields",
        "is_favorite" => "favorite",
        "authenticator_key" => "otp",
        _ => name,
    }
}

const KNOWN_FIELDS: &[&str] = &[
    "username",
    "password",
    "url",
    "urls",
    "website",
    "email",
    "notes",
    "otp",
    "totp",
    "tags",
    "customFields",
    "attachments",
    "favorite",
    "lastAccessTime",
    "usageCount",
    "ssh_key_data",
    "passkey_bindings",
];

fn entry_fields(
    conn: &VaultConnection,
    before: &EntryRow,
    after: &EntryRow,
) -> StorageResult<Vec<String>> {
    let title = |row: &EntryRow| {
        row.title_ct
            .as_deref()
            .map(|bytes| EntryRepo::decrypt_metadata(conn, &row.entry_id, "title", bytes))
            .transpose()
    };
    let mut fields = Vec::new();
    for (label, changed) in [
        ("title", title(before)? != title(after)?),
        ("collection", before.project_id != after.project_id),
        ("deleted", before.deleted != after.deleted),
        ("type", before.entry_type != after.entry_type),
        (
            "schema",
            before.payload_schema_version != after.payload_schema_version,
        ),
        (
            "policy",
            before.tiga_mode_override != after.tiga_mode_override,
        ),
    ] {
        if changed {
            fields.push(label.to_owned());
        }
    }
    let left = EntryRepo::decrypt_payload_blob(conn, &before.entry_id, &before.payload_ct)?;
    let right = EntryRepo::decrypt_payload_blob(conn, &after.entry_id, &after.payload_ct)?;
    if left != right {
        match (payload_fields(&left), payload_fields(&right)) {
            (Ok(old), Ok(new)) => {
                let mut changed = std::collections::HashSet::new();
                for key in old.keys().chain(new.keys()) {
                    if old.get(key).map(|v| v.get()) != new.get(key).map(|v| v.get()) {
                        let label = canonical_field(key);
                        changed.insert(if KNOWN_FIELDS.contains(&label) {
                            label
                        } else {
                            "other"
                        });
                    }
                }
                for &label in KNOWN_FIELDS.iter().chain(["other"].iter()) {
                    if changed.contains(label) {
                        fields.push(label.into());
                    }
                }
            }
            _ => fields.push("payload".into()),
        }
    }
    Ok(fields)
}

fn versions_for_commit(
    conn: &VaultConnection,
    commit_id: &str,
) -> StorageResult<Vec<RawObjectVersion>> {
    let mut statement = conn.inner().prepare(
        "SELECT object_type, object_id, commit_id, snapshot_ct
         FROM object_versions
         WHERE commit_id = ?1
         ORDER BY object_type, object_id
         LIMIT ?2",
    )?;
    let rows = statement.query_map(
        params![commit_id, (MAX_COMMIT_DIFF_ITEMS + 1) as i64],
        read_raw_version,
    )?;
    let versions = rows.collect::<rusqlite::Result<Vec<_>>>()?;
    if versions.len() > MAX_COMMIT_DIFF_ITEMS {
        return Err(StorageError::ResourceLimit {
            resource: "commit diff objects".to_string(),
            actual: versions.len() as u64,
            limit: MAX_COMMIT_DIFF_ITEMS as u64,
        });
    }
    Ok(versions)
}

fn previous_version(
    conn: &VaultConnection,
    version: &RawObjectVersion,
) -> StorageResult<Option<RawObjectVersion>> {
    if version.object_type == "entry" {
        let Some(previous) = previous_entry_commit(conn, &version.object_id, &version.commit_id)?
        else {
            return Ok(None);
        };
        return Ok(conn
            .inner()
            .query_row(
                "SELECT object_type, object_id, commit_id, snapshot_ct FROM object_versions
             WHERE object_type='entry' AND object_id=?1 AND commit_id=?2",
                params![version.object_id, previous],
                read_raw_version,
            )
            .optional()?);
    }
    conn.inner()
        .query_row(
            "WITH RECURSIVE ancestry(commit_id, depth) AS (
                SELECT parent_commit_id, 1
                FROM commit_parents
                WHERE commit_id = ?3
                UNION
                SELECT parents.parent_commit_id, ancestry.depth + 1
                FROM commit_parents parents
                JOIN ancestry ON parents.commit_id = ancestry.commit_id
                WHERE ancestry.depth < 1000
             ), nearest AS (
                SELECT commit_id, MIN(depth) AS depth
                FROM ancestry
                GROUP BY commit_id
             )
             SELECT versions.object_type, versions.object_id,
                    versions.commit_id, versions.snapshot_ct
             FROM nearest
             JOIN object_versions versions
               ON versions.commit_id = nearest.commit_id
              AND versions.object_type = ?1
              AND versions.object_id = ?2
             JOIN commits ON commits.commit_id = versions.commit_id
             ORDER BY nearest.depth ASC, commits.created_at DESC,
                      commits.local_seq DESC, versions.commit_id DESC
             LIMIT 1",
            params![version.object_type, version.object_id, version.commit_id],
            read_raw_version,
        )
        .optional()
        .map_err(StorageError::Database)
}

fn read_raw_version(row: &rusqlite::Row<'_>) -> rusqlite::Result<RawObjectVersion> {
    Ok(RawObjectVersion {
        object_type: row.get(0)?,
        object_id: row.get(1)?,
        commit_id: row.get(2)?,
        snapshot_ct: row.get(3)?,
    })
}

fn decode_row<T: DeserializeOwned>(version: &RawObjectVersion) -> StorageResult<T> {
    serde_json::from_slice(&version.snapshot_ct).map_err(|error| {
        StorageError::Validation(format!(
            "invalid {} history row {}: {error}",
            version.object_type, version.object_id
        ))
    })
}

fn decode_state(conn: &VaultConnection, version: &RawObjectVersion) -> StorageResult<DecodedState> {
    match version.object_type.as_str() {
        "entry" => {
            let row: EntryRow = decode_row(version)?;
            let title = row
                .title_ct
                .as_deref()
                .map(|value| EntryRepo::decrypt_metadata(conn, &row.entry_id, "title", value))
                .transpose()?
                .map(decode_utf8)
                .transpose()?
                .or_else(|| Some(row.entry_type.clone()));
            let payload = EntryRepo::decrypt_payload_blob(conn, &row.entry_id, &row.payload_ct)?;
            Ok(DecodedState {
                collection_id: Some(row.project_id),
                title,
                payload: Some(payload),
                deleted: row.deleted,
            })
        }
        "project" => {
            let row: ProjectRow = decode_row(version)?;
            let title = decode_utf8(mdbx_storage_core::repo::ProjectRepo::decrypt_metadata(
                conn,
                &row.project_id,
                "title",
                &row.title_ct,
            )?)?;
            let summary = row
                .summary_ct
                .as_deref()
                .map(|value| {
                    mdbx_storage_core::repo::ProjectRepo::decrypt_metadata(
                        conn,
                        &row.project_id,
                        "summary",
                        value,
                    )
                })
                .transpose()?;
            Ok(DecodedState {
                collection_id: row.group_id,
                title: Some(title),
                payload: summary,
                deleted: row.deleted,
            })
        }
        "attachment" => {
            let row: AttachmentRow = decode_row(version)?;
            let title = decode_utf8(AttachmentRepo::decrypt_attachment_field(
                conn,
                &row.attachment_id,
                "file_name",
                &row.file_name_ct,
            )?)?;
            let media_type = row
                .media_type_ct
                .as_deref()
                .map(|value| {
                    AttachmentRepo::decrypt_attachment_field(
                        conn,
                        &row.attachment_id,
                        "media_type",
                        value,
                    )
                })
                .transpose()?
                .map(decode_utf8)
                .transpose()?;
            Ok(DecodedState {
                collection_id: Some(row.project_id),
                title: Some(title),
                payload: media_type.map(String::into_bytes),
                deleted: row.deleted,
            })
        }
        "object-relation" => {
            let row: ObjectRelationRow = decode_row(version)?;
            let payload = decrypt_field(
                conn,
                FieldKeyPurpose::Record,
                &row.payload_ct,
                "object-relation",
                &row.relation_id,
                "payload",
            )?;
            Ok(DecodedState {
                title: Some(row.relation_kind),
                payload: Some(payload),
                deleted: row.deleted,
                ..Default::default()
            })
        }
        "object-label" => {
            let row: ObjectLabelRow = decode_row(version)?;
            let name = decrypt_field(
                conn,
                FieldKeyPurpose::Metadata,
                &row.name_ct,
                "object-label",
                &row.label_id,
                "name",
            )?;
            let payload = decrypt_field(
                conn,
                FieldKeyPurpose::Record,
                &row.payload_ct,
                "object-label",
                &row.label_id,
                "payload",
            )?;
            Ok(DecodedState {
                collection_id: Some(row.collection_id),
                title: Some(decode_utf8(name)?),
                payload: Some(payload),
                deleted: row.deleted,
            })
        }
        "object-label-assignment" => {
            let row: ObjectLabelAssignmentRow = decode_row(version)?;
            Ok(DecodedState {
                title: Some(row.label_id),
                payload: Some(row.object_id.into_bytes()),
                deleted: row.deleted,
                ..Default::default()
            })
        }
        _ => {
            let value: serde_json::Value = decode_row(version)?;
            Ok(DecodedState {
                deleted: value
                    .get("deleted")
                    .and_then(serde_json::Value::as_bool)
                    .unwrap_or(false),
                ..Default::default()
            })
        }
    }
}

fn merge_changed_fields(
    mut declared: Vec<String>,
    previous: Option<&DecodedState>,
    current: &DecodedState,
) -> Vec<String> {
    if previous.is_none() {
        declared.push("created".to_string());
    }
    if previous.and_then(|state| state.title.as_ref()) != current.title.as_ref() {
        declared.push("title".to_string());
    }
    if previous.and_then(|state| state.payload.as_ref()) != current.payload.as_ref() {
        declared.push("payload".to_string());
    }
    if previous.map(|state| state.deleted) != Some(current.deleted) {
        declared.push("deleted".to_string());
    }
    if previous.and_then(|state| state.collection_id.as_ref()) != current.collection_id.as_ref() {
        declared.push("collection".to_string());
    }
    declared.sort();
    declared.dedup();
    if declared.is_empty() {
        declared.push("metadata".to_string());
    }
    declared
}

fn decode_utf8(value: Vec<u8>) -> StorageResult<String> {
    String::from_utf8(value)
        .map_err(|error| StorageError::Validation(format!("history text is not UTF-8: {error}")))
}

fn preview_bytes(value: &[u8]) -> String {
    let text = String::from_utf8_lossy(value);
    let mut chars = text.chars();
    let preview = chars
        .by_ref()
        .take(MAX_COMMIT_DIFF_PREVIEW_CHARS)
        .collect::<String>();
    if chars.next().is_some() {
        format!("{preview}…")
    } else {
        preview
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdbx_core::model::EntryType;
    use mdbx_core::tiga::{DeviceAssurance, DeviceContext};
    use mdbx_storage_core::init::{initialize_vault, VaultInitParams};
    use mdbx_storage_core::repo::{EntryRepo, ProjectRepo};
    use mdbx_storage_core::unlock::UnlockService;

    #[test]
    fn history_android_restore_and_interleaved_heads() {
        let mut conn = VaultConnection::open_in_memory().unwrap();
        initialize_vault(
            &conn,
            &VaultInitParams {
                device_id: "device".into(),
                ..Default::default()
            },
        )
        .unwrap();
        UnlockService::setup_password(&mut conn, "synthetic history fixture").unwrap();
        let ctx = CommitContext::new("device".into());
        let project = ProjectRepo::create(&conn, &ctx, "History", None, None).unwrap();
        let create = |value| {
            EntryRepo::create(
                &conn,
                &ctx,
                &project.project_id,
                EntryType::Login,
                None,
                &value,
            )
            .unwrap()
        };
        let mut a = create(
            serde_json::json!({"password_plain":"","password":"legacy","custom_fields":[],"is_favorite":false,"authenticator_key":"a"}),
        );
        let b = create(serde_json::json!({"notes":"other"}));
        a.payload_ct=br#"{"password_plain":"new","password":"legacy","custom_fields":[1],"is_favorite":true,"authenticator_key":"b","ssh_key_data":{},"passkey_bindings":[],"future":9007199254740993}"#.to_vec();
        let updated = EntryRepo::update(&conn, &ctx, &a).unwrap();
        let parents =
            mdbx_storage_core::repo::CommitGraphRepo::parent_ids(&conn, &updated.head_commit_id)
                .unwrap();
        assert!(parents.contains(&b.head_commit_id));
        assert_eq!(
            previous_entry_commit(&conn, &a.entry_id, &updated.head_commit_id).unwrap(),
            Some(a.head_commit_id.clone())
        );
        let device = DeviceContext {
            device_id: Some("device".into()),
            assurance: DeviceAssurance::Standard,
            ..Default::default()
        };
        let auth = TigaAuthorizationContext {
            session: conn.active_session(),
            device: &device,
            now_unix_secs: chrono::Utc::now().timestamp(),
        };
        let details =
            HistoryActionRepo::describe_commit(&conn, &updated.head_commit_id, auth).unwrap();
        for name in [
            "password",
            "customFields",
            "favorite",
            "otp",
            "ssh_key_data",
            "passkey_bindings",
            "other",
        ] {
            assert!(
                details[0].changed_fields.iter().any(|s| s == name),
                "{name}"
            );
        }
        HistoryActionRepo::restore_entry_content(
            &conn,
            &ctx,
            EntryRestore {
                entry_id: &a.entry_id,
                source_commit: &a.head_commit_id,
                expected_head: &updated.head_commit_id,
                operation_id: "restore-android",
                field: Some("password"),
            },
            auth,
        )
        .unwrap();
        let result = EntryRepo::get_by_id(&conn, &a.entry_id).unwrap().unwrap();
        let payload: serde_json::Value = serde_json::from_slice(&result.payload_ct).unwrap();
        assert_eq!(payload["password_plain"], "");
        assert_eq!(payload["future"], 9007199254740993_u64);
        assert_eq!(payload["is_favorite"], true);
        let usage = CommitHistoryRepo::history_usage(&conn, Some(&a.entry_id)).unwrap();
        assert_eq!((usage.objects, usage.versions), (1, 3));
        assert!(
            CommitHistoryRepo::history_usage(&conn, None)
                .unwrap()
                .snapshot_bytes
                > usage.snapshot_bytes
        );
        let folder = ProjectRepo::create(&conn, &ctx, "Other", None, None).unwrap();
        let moved =
            EntryRepo::move_to_project(&conn, &ctx, &a.entry_id, &folder.project_id).unwrap();
        HistoryActionRepo::restore_entry_content(
            &conn,
            &ctx,
            EntryRestore {
                entry_id: &a.entry_id,
                source_commit: &a.head_commit_id,
                expected_head: &moved.head_commit_id,
                operation_id: "restore-folder",
                field: Some("collection"),
            },
            auth,
        )
        .unwrap();
        let restored = EntryRepo::get_by_id(&conn, &a.entry_id).unwrap().unwrap();
        assert_eq!(restored.project_id, project.project_id);
        assert_eq!(restored.payload_ct, result.payload_ct);
    }

    #[test]
    fn history_missing_revision_is_not_creation_and_batch_revert_is_atomic() {
        let mut conn = VaultConnection::open_in_memory().unwrap();
        initialize_vault(
            &conn,
            &VaultInitParams {
                device_id: "device".into(),
                ..Default::default()
            },
        )
        .unwrap();
        UnlockService::setup_password(&mut conn, "synthetic history fixture").unwrap();
        let ctx = CommitContext::new("device".into());
        let project = ProjectRepo::create(&conn, &ctx, "History", None, None).unwrap();
        let device = DeviceContext {
            device_id: Some("device".into()),
            assurance: DeviceAssurance::Standard,
            ..Default::default()
        };
        let auth = TigaAuthorizationContext {
            session: conn.active_session(),
            device: &device,
            now_unix_secs: chrono::Utc::now().timestamp(),
        };
        let operation =
            CommitOperation::new("create-two", "import", "main", "change", "entry", vec![]);
        let OperationExecution::Applied {
            commit_id,
            mut value,
        } = ctx
            .run_operation(&conn, operation, |scoped| {
                (0..2)
                    .map(|_| {
                        EntryRepo::create(
                            &conn,
                            scoped,
                            &project.project_id,
                            EntryType::Login,
                            None,
                            &serde_json::json!({}),
                        )
                    })
                    .collect::<StorageResult<Vec<_>>>()
            })
            .unwrap()
        else {
            panic!("expected creation")
        };
        value.sort_by(|a, b| a.entry_id.cmp(&b.entry_id));
        let first = &value[0].entry_id;
        let mut second = value[1].clone();
        second.title_ct = Some(b"Later".to_vec());
        let updated = EntryRepo::update(&conn, &ctx, &second).unwrap();
        let revert =
            |id| HistoryActionRepo::revert_commit_authorized(&conn, &ctx, id, "revert", auth);
        assert!(revert(&commit_id).is_err());
        let untouched = ObjectVersionRepo::current_entry_row(&conn, first).unwrap();
        assert!(!untouched.deleted);
        assert_eq!(untouched.head_commit_id, commit_id);
        conn.inner()
            .execute(
                "DELETE FROM object_versions WHERE object_id=?1 AND commit_id=?2",
                params![second.entry_id, commit_id],
            )
            .unwrap();
        let details = HistoryActionRepo::describe_commit(&conn, &commit_id, auth).unwrap();
        assert!(details
            .iter()
            .any(|item| item.object_id == second.entry_id && !item.snapshot_available));
        let diff = HistoryActionRepo::list_commit_diff(&conn, &updated.head_commit_id).unwrap();
        assert_eq!(diff[0].changed_fields, ["previous_unavailable"]);
        assert!(revert(&updated.head_commit_id).is_err());
        assert_eq!(
            EntryRepo::get_by_id(&conn, &second.entry_id)
                .unwrap()
                .unwrap()
                .head_commit_id,
            updated.head_commit_id
        );
        let receipts: i64 = conn
            .inner()
            .query_row(
                "SELECT count(*) FROM commit_operations WHERE operation_id='revert'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(receipts, 0);
    }

    #[test]
    fn history_field_restore_preserves_unrecognized_values_exactly() {
        let mut fields = payload_fields(br#"{"password":"old","future":[ 1.0000000000000000000000001, {"$serde_json::private::Number":"literal"} ]}"#).unwrap();
        let future = fields["future"].get().to_owned();
        fields.insert(
            "password".into(),
            serde_json::value::to_raw_value("new").unwrap(),
        );
        assert_eq!(
            payload_fields(&serde_json::to_vec(&fields).unwrap()).unwrap()["future"].get(),
            future
        );
        assert!(payload_fields(br#"{"password":1,"\u0070assword":2}"#).is_err());
    }

    #[test]
    fn history_compares_full_values_and_redacts_unknown_fields() {
        let mut conn = VaultConnection::open_in_memory().unwrap();
        initialize_vault(
            &conn,
            &VaultInitParams {
                device_id: "device".into(),
                ..Default::default()
            },
        )
        .unwrap();
        UnlockService::setup_password(&mut conn, "synthetic fixture password").unwrap();
        let ctx = CommitContext::new("device".into());
        let project = ProjectRepo::create(&conn, &ctx, "History", None, None).unwrap();
        let prefix = "长".repeat(600);
        let mut entry = EntryRepo::create(
            &conn,
            &ctx,
            &project.project_id,
            EntryType::Login,
            None,
            &serde_json::json!({"notes":prefix,"password":"old","private key":"private value"}),
        )
        .unwrap();
        let same = EntryRepo::update(&conn, &ctx, &entry).unwrap();
        assert_eq!(same.head_commit_id, entry.head_commit_id);
        entry.payload_ct =
            serde_json::to_vec(&serde_json::json!({"notes":prefix,"password":"new"})).unwrap();
        let next = EntryRepo::update(&conn, &ctx, &entry).unwrap();
        let device = DeviceContext {
            device_id: Some("device".into()),
            assurance: DeviceAssurance::Standard,
            ..Default::default()
        };
        let auth = TigaAuthorizationContext {
            session: conn.active_session(),
            device: &device,
            now_unix_secs: chrono::Utc::now().timestamp(),
        };
        let fields = HistoryActionRepo::compare_entry(
            &conn,
            &entry.entry_id,
            &entry.head_commit_id,
            &next.head_commit_id,
            auth,
        )
        .unwrap();
        assert_eq!(fields, ["password", "other"]);
        let diff = HistoryActionRepo::list_commit_diff(&conn, &next.head_commit_id).unwrap();
        assert_eq!(
            diff[0].previous_payload_preview,
            diff[0].current_payload_preview
        );
        assert!(diff[0].changed_fields.contains(&"payload".to_string()));
        assert!(HistoryActionRepo::compare_entry(
            &conn,
            &entry.entry_id,
            &project.head_commit_id,
            &next.head_commit_id,
            auth
        )
        .is_err());
        let restore = |operation_id, field| {
            HistoryActionRepo::restore_entry_content(
                &conn,
                &ctx,
                EntryRestore {
                    entry_id: &entry.entry_id,
                    source_commit: &entry.head_commit_id,
                    expected_head: &next.head_commit_id,
                    operation_id,
                    field,
                },
                auth,
            )
        };
        let restored = restore("restore-password", Some("password")).unwrap();
        assert_ne!(restored, next.head_commit_id);
        let current = EntryRepo::get_by_id(&conn, &entry.entry_id)
            .unwrap()
            .unwrap();
        let payload: serde_json::Value = serde_json::from_slice(&current.payload_ct).unwrap();
        assert_eq!(
            payload,
            serde_json::json!({"notes":prefix,"password":"old"})
        );
        assert_eq!(
            restore("restore-password", Some("password")).unwrap(),
            restored
        );
        assert!(restore("restore-password", None).is_err());
        assert!(restore("stale", None).is_err());
        assert!(HistoryActionRepo::revert_commit_authorized(
            &conn,
            &ctx,
            &next.head_commit_id,
            "stale-revert",
            auth
        )
        .is_err());
        assert_eq!(
            ObjectVersionRepo::current_entry_row(&conn, &entry.entry_id)
                .unwrap()
                .head_commit_id,
            restored
        );
    }

    #[test]
    fn commit_diff_and_authorized_revert_restore_previous_entry_state() {
        let mut conn = VaultConnection::open_in_memory().unwrap();
        initialize_vault(
            &conn,
            &VaultInitParams {
                device_id: "history-action-device".to_string(),
                ..Default::default()
            },
        )
        .unwrap();
        UnlockService::setup_password(&mut conn, "history action password").unwrap();
        let ctx = CommitContext::new("history-action-device".to_string());
        let project = ProjectRepo::create(&conn, &ctx, "History", None, None).unwrap();
        let entry = EntryRepo::create(
            &conn,
            &ctx,
            &project.project_id,
            EntryType::Login,
            Some("Before"),
            &serde_json::json!({"password":"one"}),
        )
        .unwrap();
        let mut changed = entry.clone();
        changed.title_ct = Some(b"After".to_vec());
        changed.payload_ct = serde_json::to_vec(&serde_json::json!({"password":"two"})).unwrap();
        let updated = EntryRepo::update(&conn, &ctx, &changed).unwrap();
        let diff = HistoryActionRepo::list_commit_diff(&conn, &updated.head_commit_id).unwrap();
        assert_eq!(diff.len(), 1);
        assert_eq!(diff[0].previous_title.as_deref(), Some("Before"));
        assert_eq!(diff[0].current_title.as_deref(), Some("After"));

        let device = DeviceContext {
            device_id: Some("history-action-device".to_string()),
            assurance: DeviceAssurance::Standard,
            ..Default::default()
        };
        let now = chrono::Utc::now().timestamp();
        let operation_id = uuid::Uuid::new_v4().to_string();
        let (result, _) = HistoryActionRepo::revert_commit_authorized(
            &conn,
            &ctx,
            &updated.head_commit_id,
            &operation_id,
            TigaAuthorizationContext {
                session: conn.active_session(),
                device: &device,
                now_unix_secs: now,
            },
        )
        .unwrap();
        assert_eq!(result.reverted_object_count, 1);
        let restored = EntryRepo::get_by_id(&conn, &entry.entry_id)
            .unwrap()
            .unwrap();
        assert_eq!(
            String::from_utf8(restored.title_ct.unwrap()).unwrap(),
            "Before"
        );
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&restored.payload_ct).unwrap(),
            serde_json::json!({"password":"one"})
        );
        EntryRepo::soft_delete(&conn, &ctx, &entry.entry_id).unwrap();
        let deleted = ObjectVersionRepo::current_entry_row(&conn, &entry.entry_id).unwrap();
        let auth = TigaAuthorizationContext {
            session: conn.active_session(),
            device: &device,
            now_unix_secs: now,
        };
        let (retry, _) = HistoryActionRepo::revert_commit_authorized(
            &conn,
            &ctx,
            &updated.head_commit_id,
            &operation_id,
            auth,
        )
        .unwrap();
        assert_eq!(retry, result);
        assert_eq!(
            ObjectVersionRepo::current_entry_row(&conn, &entry.entry_id).unwrap(),
            deleted
        );
        let detail =
            HistoryActionRepo::describe_commit(&conn, &deleted.head_commit_id, auth).unwrap();
        assert_eq!(detail[0].action, "delete");
        assert_eq!(detail[0].changed_fields, ["deleted"]);
    }
}
