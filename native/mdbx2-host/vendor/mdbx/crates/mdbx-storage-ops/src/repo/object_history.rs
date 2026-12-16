use crate::repo::CommitHistoryRepo;
use mdbx_storage_core::connection::VaultConnection;
use mdbx_storage_core::error::{StorageError, StorageResult};
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct ObjectRevision {
    pub commit_id: String,
    pub created_at: String,
    pub device_id: String,
    pub local_seq: u64,
    pub legacy: bool,
    pub snapshot_bytes: u64,
}

#[derive(Debug, Serialize)]
pub struct ObjectHistoryPage {
    pub items: Vec<ObjectRevision>,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct HistoryUsage {
    pub versions: u64,
    pub snapshot_bytes: u64,
    pub objects: u64,
}

#[derive(Serialize, Deserialize)]
struct RevisionCursor {
    vault: String,
    kind: String,
    id: String,
    created_at: String,
    seq: u64,
    commit: String,
}

impl CommitHistoryRepo {
    /// Encrypted object snapshots only; excludes indexes, WAL and external blobs.
    pub fn history_usage(
        conn: &VaultConnection,
        entry_id: Option<&str>,
    ) -> StorageResult<HistoryUsage> {
        require_session(conn)?;
        let query = if entry_id.is_some() {
            "SELECT count(*), coalesce(sum(octet_length(snapshot_ct)),0), min(count(*),1)
             FROM object_versions WHERE object_type='entry' AND object_id=?1"
        } else {
            "SELECT coalesce(sum(n),0),coalesce(sum(bytes),0),count(*) FROM
                (SELECT count(*) n,sum(octet_length(snapshot_ct)) bytes
                 FROM object_versions GROUP BY object_type,object_id)"
        };
        Ok(conn
            .inner()
            .query_row(query, rusqlite::params_from_iter(entry_id), |row| {
                Ok(HistoryUsage {
                    versions: row.get(0)?,
                    snapshot_bytes: row.get(1)?,
                    objects: row.get(2)?,
                })
            })?)
    }

    /// List retained snapshots. A batch's other objects and message are private to the batch.
    pub fn list_object(
        conn: &VaultConnection,
        kind: &str,
        id: &str,
        limit: usize,
        cursor: Option<&str>,
    ) -> StorageResult<ObjectHistoryPage> {
        require_session(conn)?;
        if !(1..=100).contains(&limit) || kind.trim().is_empty() || id.trim().is_empty() {
            return Err(StorageError::Validation(
                "invalid object history request".into(),
            ));
        }
        let vault = conn.vault_id()?;
        let invalid = || StorageError::Validation("invalid object history cursor".into());
        let after = cursor
            .map(|text| {
                if text.len() > 8192 {
                    return Err(invalid());
                }
                let key: RevisionCursor = serde_json::from_str(text).map_err(|_| invalid())?;
                if key.vault != vault || key.kind != kind || key.id != id {
                    return Err(invalid());
                }
                Ok(key)
            })
            .transpose()?;
        let mut stmt = conn.inner().prepare(
            "SELECT c.commit_id, octet_length(v.snapshot_ct)
             FROM object_versions v JOIN commits c ON c.commit_id = v.commit_id
             WHERE v.object_type = ?1 AND v.object_id = ?2 AND
               (?3 IS NULL OR (c.created_at, c.local_seq, c.commit_id) < (?3, ?4, ?5))
             ORDER BY c.created_at DESC, c.local_seq DESC, c.commit_id DESC LIMIT ?6",
        )?;
        let mut rows = stmt.query(params![
            kind,
            id,
            after.as_ref().map(|k| &k.created_at),
            after.as_ref().map(|k| k.seq),
            after.as_ref().map(|k| &k.commit),
            (limit + 1) as i64
        ])?;
        let mut items = Vec::with_capacity(limit);
        while items.len() < limit {
            let Some(row) = rows.next()? else { break };
            let commit: String = row.get(0)?;
            let item = Self::get(conn, &commit)?.ok_or(StorageError::NotFound(commit))?;
            items.push(ObjectRevision {
                commit_id: item.commit_id,
                created_at: item.created_at,
                device_id: item.device_id,
                local_seq: item.local_seq,
                legacy: item.legacy,
                snapshot_bytes: row.get(1)?,
            });
        }
        let next_cursor = if rows.next()?.is_some() {
            let last = items.last().ok_or_else(invalid)?;
            Some(
                serde_json::to_string(&RevisionCursor {
                    vault,
                    kind: kind.into(),
                    id: id.into(),
                    created_at: last.created_at.clone(),
                    seq: last.local_seq,
                    commit: last.commit_id.clone(),
                })
                .map_err(|_| invalid())?,
            )
        } else {
            None
        };
        Ok(ObjectHistoryPage { items, next_cursor })
    }
}

pub fn require_session(conn: &VaultConnection) -> StorageResult<()> {
    if conn.active_session().is_none() || conn.keyring().is_none() {
        return Err(StorageError::Validation(
            "history requires an unlocked vault".into(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdbx_core::model::EntryType;
    use mdbx_storage_core::init::{initialize_vault, VaultInitParams};
    use mdbx_storage_core::repo::{CommitContext, EntryRepo, ProjectRepo};
    use mdbx_storage_core::unlock::UnlockService;

    #[test]
    fn object_history_pages_are_scoped_and_require_unlock() {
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
        let mut entry = EntryRepo::create(
            &conn,
            &ctx,
            &project.project_id,
            EntryType::Login,
            Some("private title"),
            &serde_json::json!({"password":"private value"}),
        )
        .unwrap();
        entry.title_ct = Some(b"updated".to_vec());
        let updated = EntryRepo::update(&conn, &ctx, &entry).unwrap();
        let first =
            CommitHistoryRepo::list_object(&conn, "entry", &entry.entry_id, 1, None).unwrap();
        assert_eq!(first.items[0].commit_id, updated.head_commit_id);
        assert!(!format!("{first:?}").contains("private"));
        let cursor = first.next_cursor.as_deref();
        assert!(cursor.is_some());
        let second =
            CommitHistoryRepo::list_object(&conn, "entry", &entry.entry_id, 1, cursor).unwrap();
        assert_eq!(second.items[0].commit_id, entry.head_commit_id);
        assert!(second.next_cursor.is_none());
        assert!(CommitHistoryRepo::list_object(&conn, "entry", "other", 1, cursor).is_err());
        assert!(
            CommitHistoryRepo::list_object(&conn, "project", &entry.entry_id, 1, cursor).is_err()
        );
        assert!(CommitHistoryRepo::list_object(&conn, "entry", "other", 0, None).is_err());
        conn.clear_session();
        assert!(CommitHistoryRepo::list_object(&conn, "entry", "other", 10, None).is_err());
    }
}
