use clap::Subcommand;
use mdbx_storage::connection::VaultConnection;
use mdbx_storage::error::StorageResult;
use mdbx_storage::repo::history_action::EntryRestore;
use mdbx_storage::repo::{CommitHistoryRepo, HistoryActionRepo};
use mdbx_storage::tiga_policy::TigaAuthorizationContext;
use serde_json::{json, Value};

#[derive(Subcommand, Debug)]
pub enum HistoryAction {
    /// 统计全库或指定条目保留的对象版本与加密快照字节数
    Usage {
        #[arg(long)]
        entry: Option<String>,
    },
    /// 按操作组列出历史，保留每次实际提交的 ID
    List {
        /// 展开连续编辑产生的单条保存记录
        #[arg(long)]
        expanded: bool,
        #[arg(long, default_value_t = 50)]
        limit: usize,
        #[arg(long)]
        cursor: Option<String>,
    },
    /// 查看对象的历史版本和快照字节数
    Object {
        object_id: String,
        #[arg(long, default_value = "entry")]
        object_type: String,
        #[arg(long, default_value_t = 50)]
        limit: usize,
        #[arg(long)]
        cursor: Option<String>,
    },
    /// 查看提交涉及的对象和变更字段名
    Show { commit: String },
    /// 比较同一条目的两个版本，只输出字段名
    Diff {
        entry: String,
        from: String,
        to: String,
    },
    /// 生成新提交以恢复条目标题和内容，可用 --field 限定单一字段
    Restore {
        entry: String,
        source: String,
        #[arg(long)]
        expected_head: String,
        #[arg(long)]
        operation_id: String,
        #[arg(long)]
        field: Option<String>,
    },
}

pub fn execute(conn: &VaultConnection, action: HistoryAction) -> StorageResult<Value> {
    let device = super::cli_device_context();
    let auth = TigaAuthorizationContext {
        session: conn.active_session(),
        device: &device,
        now_unix_secs: chrono::Utc::now().timestamp(),
    };
    Ok(match action {
        HistoryAction::Usage { entry } => {
            json!(CommitHistoryRepo::history_usage(conn, entry.as_deref())?)
        }
        HistoryAction::List {
            limit,
            cursor,
            expanded,
        } => {
            let page = if expanded {
                CommitHistoryRepo::list_groups(conn, limit, cursor.as_deref())?
            } else {
                CommitHistoryRepo::list_activity(conn, limit, cursor.as_deref())?
            };
            json!(page)
        }
        HistoryAction::Object {
            object_id,
            object_type,
            limit,
            cursor,
        } => json!(CommitHistoryRepo::list_object(
            conn,
            &object_type,
            &object_id,
            limit,
            cursor.as_deref()
        )?),
        HistoryAction::Show { commit } => {
            json!(HistoryActionRepo::describe_commit(conn, &commit, auth)?)
        }
        HistoryAction::Diff { entry, from, to } => json!(HistoryActionRepo::compare_entry(
            conn, &entry, &from, &to, auth
        )?),
        HistoryAction::Restore {
            entry,
            source,
            expected_head,
            operation_id,
            field,
        } => {
            let request = EntryRestore {
                entry_id: &entry,
                source_commit: &source,
                expected_head: &expected_head,
                operation_id: &operation_id,
                field: field.as_deref(),
            };
            let commit =
                HistoryActionRepo::restore_entry_content(conn, &super::ctx(), request, auth)?;
            json!({"commit_id":commit})
        }
    })
}
