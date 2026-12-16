use std::collections::{HashMap, HashSet};

use super::object_history::require_session;
use super::CommitHistoryRepo;
use mdbx_storage_core::connection::VaultConnection;
use mdbx_storage_core::error::{StorageError, StorageResult};
use serde::Serialize;
use uuid::Uuid;

/// One group per user gesture. Persist and reuse the same part number on retry.
pub fn grouped_operation_id(group: &str, part: u32) -> StorageResult<String> {
    let id = Uuid::parse_str(group)
        .map_err(|_| StorageError::Validation("expected a history group UUID".into()))?;
    if id.is_nil() {
        return Err(StorageError::Validation("empty history group UUID".into()));
    }
    Ok(format!("mdbx-group-v1:{id}:{part}"))
}

fn parse_group(operation: &str) -> Option<&str> {
    let (group, part) = operation.strip_prefix("mdbx-group-v1:")?.split_once(':')?;
    let canonical = grouped_operation_id(group, part.parse().ok()?).ok()?;
    (canonical == operation).then_some(group)
}

#[derive(Debug, Serialize)]
pub struct HistoryGroup {
    pub group_id: Option<String>,
    /// A display bucket only. Every commit remains independently addressable.
    pub activity_date: Option<String>,
    pub device_id: String,
    pub branch_id: Option<String>,
    pub operation_kind: Option<String>,
    pub created_at: String,
    pub commit_ids: Vec<String>,
    pub object_count: u64,
}

#[derive(Debug, Serialize)]
pub struct HistoryGroupPage {
    pub items: Vec<HistoryGroup>,
    pub next_cursor: Option<String>,
}

impl CommitHistoryRepo {
    /// A bounded page of physical commits. Clients can join adjacent pages by the same
    /// (group, device, branch, operation kind) identity, even when edits interleave.
    pub fn list_groups(
        conn: &VaultConnection,
        limit: usize,
        cursor: Option<&str>,
    ) -> StorageResult<HistoryGroupPage> {
        Self::group_page(conn, limit, cursor, false)
    }

    /// Only neighboring saves within one editing interval share an implicit group.
    pub fn list_activity(
        conn: &VaultConnection,
        limit: usize,
        cursor: Option<&str>,
    ) -> StorageResult<HistoryGroupPage> {
        Self::group_page(conn, limit, cursor, true)
    }

    fn group_page(
        conn: &VaultConnection,
        limit: usize,
        cursor: Option<&str>,
        fold_daily: bool,
    ) -> StorageResult<HistoryGroupPage> {
        require_session(conn)?;
        let page = Self::list(conn, limit, cursor)?;
        let mut positions = HashMap::new();
        let mut groups = Vec::new();
        let mut last_save: Option<(
            chrono::DateTime<chrono::FixedOffset>,
            _,
            _,
            _,
            (String, String),
        )> = None;
        let mut session = 0;
        for item in page.items {
            let group_id = item
                .operation_id
                .as_deref()
                .and_then(parse_group)
                .map(str::to_owned);
            let activity_date = if fold_daily
                && group_id.is_none()
                && item.branch_id.is_some()
                && !item.legacy
                && item.commit_kind == "change"
                && item.changes.len() == 1
                && item.changes[0].object_type == "entry"
                && matches!(
                    item.changes[0].action.as_str(),
                    "change" | "create" | "update"
                ) {
                chrono::DateTime::parse_from_rfc3339(&item.created_at)
                    .ok()
                    .map(|time| time.to_utc().date_naive().to_string())
            } else {
                None
            };
            let save_time = activity_date
                .as_ref()
                .and_then(|_| chrono::DateTime::parse_from_rfc3339(&item.created_at).ok());
            let identity = save_time.map(|time| {
                (
                    time,
                    item.device_id.clone(),
                    item.branch_id.clone(),
                    item.operation_kind.clone(),
                    (
                        item.changes[0].action.clone(),
                        item.changes[0].object_id.clone(),
                    ),
                )
            });
            if let Some((time, device, branch, kind, action)) = &identity {
                let continuous = last_save.as_ref().is_some_and(|(last, d, b, k, a)| {
                    d == device
                        && b == branch
                        && k == kind
                        && (a.0 == action.0 || a.1 == action.1)
                        && (0..=900).contains(&last.signed_duration_since(*time).num_seconds())
                });
                if !continuous {
                    session += 1;
                }
            }
            last_save = identity;
            let single_id =
                (group_id.is_none() && activity_date.is_none()).then(|| item.commit_id.clone());
            let key = (
                activity_date.as_ref().map(|_| session),
                group_id.clone(),
                activity_date.clone(),
                single_id,
                item.device_id.clone(),
                item.branch_id.clone(),
                item.branch_name.clone(),
                item.operation_kind.clone(),
            );
            let index = *positions.entry(key).or_insert_with(|| {
                groups.push((
                    HistoryGroup {
                        group_id,
                        activity_date,
                        device_id: item.device_id,
                        branch_id: item.branch_id,
                        operation_kind: item.operation_kind,
                        created_at: item.created_at,
                        commit_ids: Vec::new(),
                        object_count: 0,
                    },
                    HashSet::new(),
                ));
                groups.len() - 1
            });
            let (group, objects) = &mut groups[index];
            group.commit_ids.push(item.commit_id);
            objects.extend(
                item.changes
                    .into_iter()
                    .map(|change| (change.object_type, change.object_id)),
            );
            group.object_count = objects.len() as u64;
        }
        Ok(HistoryGroupPage {
            items: groups.into_iter().map(|(item, _)| item).collect(),
            next_cursor: page.next_cursor,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdbx_storage_core::init::{initialize_vault, VaultInitParams};
    use mdbx_storage_core::repo::{
        CommitContext, CommitOperation, OperationExecution, ProjectRepo,
    };
    use mdbx_storage_core::unlock::UnlockService;

    #[test]
    fn history_group_handles_interleaving_retries_and_pages() {
        let mut conn = VaultConnection::open_in_memory().unwrap();
        initialize_vault(
            &conn,
            &VaultInitParams {
                device_id: "device".into(),
                ..Default::default()
            },
        )
        .unwrap();
        UnlockService::setup_password(&mut conn, "synthetic group fixture").unwrap();
        let ctx = CommitContext::new("device".into());
        let id = Uuid::new_v4().to_string();
        let save = |part| {
            let operation = CommitOperation::new(
                grouped_operation_id(&id, part).unwrap(),
                "import",
                "main",
                "change",
                "project",
                vec![],
            );
            ctx.run_operation(&conn, operation, |scoped| {
                ProjectRepo::create(&conn, scoped, "private", None, None)
            })
            .unwrap()
        };
        save(0);
        ProjectRepo::create(&conn, &ctx, "unrelated", None, None).unwrap();
        save(1);
        assert!(matches!(
            save(1),
            OperationExecution::AlreadyCommitted { .. }
        ));
        let page = CommitHistoryRepo::list_groups(&conn, 3, None).unwrap();
        assert_eq!(page.items.len(), 2);
        assert_eq!(page.items[0].object_count, 2);
        assert_eq!(page.items[0].commit_ids.len(), 2);
        assert!(page.items[1].group_id.is_none());
        let first = CommitHistoryRepo::list_groups(&conn, 2, None).unwrap();
        let second =
            CommitHistoryRepo::list_groups(&conn, 1, first.next_cursor.as_deref()).unwrap();
        assert_eq!(first.items[0].group_id, Some(id.clone()));
        assert_eq!(second.items[0].group_id, Some(id));
        assert!(parse_group("mdbx-group-v1:invalid:0").is_none());
    }
}
