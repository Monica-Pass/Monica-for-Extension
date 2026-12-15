use mdbx_storage::repo::{
    CommitContext, CommitDiffItem, CommitRevertResult, HistoryActionRepo, MAX_COMMIT_DIFF_ITEMS,
    MAX_COMMIT_DIFF_PREVIEW_CHARS,
};
use mdbx_storage::tiga_policy::TigaAuthorizationContext;

use super::{unix_now, MdbxDeviceContext, MdbxFfiError, MdbxVault};
use mdbx_storage::repo::history_action::EntryRestore;
use mdbx_storage::repo::CommitHistoryRepo;

#[derive(Debug, Clone, uniffi::Record)]
pub struct MdbxHistoryUsage {
    pub versions: u64,
    pub snapshot_bytes: u64,
    pub objects: u64,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MdbxObjectRevision {
    pub commit_id: String,
    pub created_at: String,
    pub device_id: String,
    pub local_seq: u64,
    pub legacy: bool,
    pub snapshot_bytes: u64,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MdbxObjectHistoryPage {
    pub items: Vec<MdbxObjectRevision>,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MdbxHistoryGroup {
    pub group_id: Option<String>,
    pub activity_date: Option<String>,
    pub device_id: String,
    pub branch_id: Option<String>,
    pub operation_kind: Option<String>,
    pub created_at: String,
    pub commit_ids: Vec<String>,
    pub object_count: u64,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MdbxHistoryGroupPage {
    pub items: Vec<MdbxHistoryGroup>,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MdbxHistoryDetail {
    pub object_type: String,
    pub object_id: String,
    pub action: String,
    pub snapshot_available: bool,
    pub previous_commit: Option<String>,
    pub changed_fields: Vec<String>,
}

#[uniffi::export]
pub fn grouped_operation_id(group_id: String, part: u32) -> Result<String, MdbxFfiError> {
    Ok(mdbx_storage::repo::history_group::grouped_operation_id(
        &group_id, part,
    )?)
}

#[derive(Debug, Clone, PartialEq, Eq, uniffi::Record)]
pub struct MdbxCommitDiffItem {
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

#[derive(Debug, Clone, PartialEq, Eq, uniffi::Record)]
pub struct MdbxCommitRevertResult {
    pub commit_id: String,
    pub reverted_object_count: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, uniffi::Record)]
pub struct MdbxCommitActionLimits {
    pub max_diff_items: u32,
    pub max_preview_chars: u32,
}

#[uniffi::export]
pub fn default_commit_action_limits() -> MdbxCommitActionLimits {
    MdbxCommitActionLimits {
        max_diff_items: MAX_COMMIT_DIFF_ITEMS as u32,
        max_preview_chars: MAX_COMMIT_DIFF_PREVIEW_CHARS as u32,
    }
}

#[uniffi::export]
impl MdbxVault {
    pub fn history_usage(
        &self,
        entry_id: Option<String>,
    ) -> Result<MdbxHistoryUsage, MdbxFfiError> {
        let conn = self.conn.lock().map_err(MdbxFfiError::from)?;
        let usage = CommitHistoryRepo::history_usage(&conn, entry_id.as_deref())?;
        Ok(MdbxHistoryUsage {
            versions: usage.versions,
            snapshot_bytes: usage.snapshot_bytes,
            objects: usage.objects,
        })
    }

    pub fn list_object_history(
        &self,
        object_type: String,
        object_id: String,
        page_size: u32,
        cursor: Option<String>,
    ) -> Result<MdbxObjectHistoryPage, MdbxFfiError> {
        let conn = self.conn.lock().map_err(MdbxFfiError::from)?;
        let page = CommitHistoryRepo::list_object(
            &conn,
            &object_type,
            &object_id,
            page_size as usize,
            cursor.as_deref(),
        )?;
        Ok(MdbxObjectHistoryPage {
            items: page
                .items
                .into_iter()
                .map(|item| MdbxObjectRevision {
                    commit_id: item.commit_id,
                    created_at: item.created_at,
                    device_id: item.device_id,
                    local_seq: item.local_seq,
                    legacy: item.legacy,
                    snapshot_bytes: item.snapshot_bytes,
                })
                .collect(),
            next_cursor: page.next_cursor,
        })
    }

    pub fn list_history_groups(
        &self,
        page_size: u32,
        cursor: Option<String>,
    ) -> Result<MdbxHistoryGroupPage, MdbxFfiError> {
        let conn = self.conn.lock().map_err(MdbxFfiError::from)?;
        let page = CommitHistoryRepo::list_groups(&conn, page_size as usize, cursor.as_deref())?;
        Ok(page.into())
    }

    pub fn list_history_activity(
        &self,
        page_size: u32,
        cursor: Option<String>,
    ) -> Result<MdbxHistoryGroupPage, MdbxFfiError> {
        let conn = self.conn.lock().map_err(MdbxFfiError::from)?;
        Ok(CommitHistoryRepo::list_activity(&conn, page_size as usize, cursor.as_deref())?.into())
    }

    pub fn describe_commit(
        &self,
        commit_id: String,
        device: MdbxDeviceContext,
    ) -> Result<Vec<MdbxHistoryDetail>, MdbxFfiError> {
        let conn = self.conn.lock().map_err(MdbxFfiError::from)?;
        super::object_facade::reject_legacy_glitter_payload_access(&conn)?;
        let device = device.into_core(&self.device_id);
        let details = HistoryActionRepo::describe_commit(
            &conn,
            &commit_id,
            TigaAuthorizationContext {
                session: conn.active_session(),
                device: &device,
                now_unix_secs: unix_now(),
            },
        )?;
        Ok(details
            .into_iter()
            .map(|item| MdbxHistoryDetail {
                object_type: item.object_type,
                object_id: item.object_id,
                action: item.action,
                snapshot_available: item.snapshot_available,
                previous_commit: item.previous_commit,
                changed_fields: item.changed_fields,
            })
            .collect())
    }

    pub fn compare_entry_revisions(
        &self,
        entry_id: String,
        from_commit: String,
        to_commit: String,
        device: MdbxDeviceContext,
    ) -> Result<Vec<String>, MdbxFfiError> {
        let conn = self.conn.lock().map_err(MdbxFfiError::from)?;
        super::object_facade::reject_legacy_glitter_payload_access(&conn)?;
        let device = device.into_core(&self.device_id);
        Ok(HistoryActionRepo::compare_entry(
            &conn,
            &entry_id,
            &from_commit,
            &to_commit,
            TigaAuthorizationContext {
                session: conn.active_session(),
                device: &device,
                now_unix_secs: unix_now(),
            },
        )?)
    }

    pub fn restore_entry_content(
        &self,
        entry_id: String,
        source_commit: String,
        expected_head: String,
        operation_id: String,
        field: Option<String>,
        device: MdbxDeviceContext,
    ) -> Result<String, MdbxFfiError> {
        let conn = self.conn.lock().map_err(MdbxFfiError::from)?;
        super::object_facade::reject_legacy_glitter_payload_access(&conn)?;
        let device = device.into_core(&self.device_id);
        let request = EntryRestore {
            entry_id: &entry_id,
            source_commit: &source_commit,
            expected_head: &expected_head,
            operation_id: &operation_id,
            field: field.as_deref(),
        };
        Ok(HistoryActionRepo::restore_entry_content(
            &conn,
            &CommitContext::new(self.device_id.clone()),
            request,
            TigaAuthorizationContext {
                session: conn.active_session(),
                device: &device,
                now_unix_secs: unix_now(),
            },
        )?)
    }

    pub fn list_commit_diff(
        &self,
        commit_id: String,
    ) -> Result<Vec<MdbxCommitDiffItem>, MdbxFfiError> {
        let conn = self.conn.lock().map_err(MdbxFfiError::from)?;
        // This legacy preview decrypts historical object payloads and cannot
        // express their individual disclosure decisions.
        super::object_facade::reject_legacy_glitter_payload_access(&conn)?;
        Ok(HistoryActionRepo::list_commit_diff(&conn, &commit_id)?
            .into_iter()
            .map(Into::into)
            .collect())
    }

    pub fn revert_commit(
        &self,
        commit_id: String,
        operation_id: String,
        device: MdbxDeviceContext,
    ) -> Result<MdbxCommitRevertResult, MdbxFfiError> {
        let conn = self.conn.lock().map_err(MdbxFfiError::from)?;
        let session = conn.active_session().cloned();
        let device = device.into_core(&self.device_id);
        let ctx = CommitContext::new(self.device_id.clone());
        let (result, _) = HistoryActionRepo::revert_commit_authorized(
            &conn,
            &ctx,
            &commit_id,
            &operation_id,
            TigaAuthorizationContext {
                session: session.as_ref(),
                device: &device,
                now_unix_secs: unix_now(),
            },
        )?;
        Ok(result.into())
    }
}

impl From<mdbx_storage::repo::history_group::HistoryGroupPage> for MdbxHistoryGroupPage {
    fn from(page: mdbx_storage::repo::history_group::HistoryGroupPage) -> Self {
        Self {
            items: page
                .items
                .into_iter()
                .map(|item| MdbxHistoryGroup {
                    group_id: item.group_id,
                    activity_date: item.activity_date,
                    device_id: item.device_id,
                    branch_id: item.branch_id,
                    operation_kind: item.operation_kind,
                    created_at: item.created_at,
                    commit_ids: item.commit_ids,
                    object_count: item.object_count,
                })
                .collect(),
            next_cursor: page.next_cursor,
        }
    }
}

impl From<CommitDiffItem> for MdbxCommitDiffItem {
    fn from(value: CommitDiffItem) -> Self {
        Self {
            commit_id: value.commit_id,
            object_type: value.object_type,
            object_id: value.object_id,
            collection_id: value.collection_id,
            previous_title: value.previous_title,
            current_title: value.current_title,
            previous_payload_preview: value.previous_payload_preview,
            current_payload_preview: value.current_payload_preview,
            previous_deleted: value.previous_deleted,
            current_deleted: value.current_deleted,
            changed_fields: value.changed_fields,
            created_at: value.created_at,
        }
    }
}

impl From<CommitRevertResult> for MdbxCommitRevertResult {
    fn from(value: CommitRevertResult) -> Self {
        Self {
            commit_id: value.commit_id,
            reverted_object_count: value.reverted_object_count as u32,
        }
    }
}
