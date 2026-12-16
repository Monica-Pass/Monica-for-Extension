use mdbx_core::model::EntryType;

#[cfg(test)]
use mdbx_core::model::Project;
use rusqlite::OptionalExtension;
use rusqlite::{params, params_from_iter};
use zeroize::{Zeroize, Zeroizing};

use mdbx_storage_core::connection::VaultConnection;
use mdbx_storage_core::error::{StorageError, StorageResult};
use mdbx_storage_core::repo::commit_ctx::CommitContext;
use mdbx_storage_core::repo::project::ProjectRepo;

type SearchRow = (String, Vec<u8>, Option<Vec<u8>>, String);

/// 搜索结果条目。
#[derive(Debug, Clone)]
pub struct SearchResult {
    pub project_id: String,
    pub title: String,
    pub summary: String,
    pub entry_types: Vec<String>,
    pub tags: Vec<String>,
    pub updated_at: String,
    /// FTS 相关性得分（仅标题匹配时有值）
    pub relevance_score: Option<f64>,
}

/// 搜索服务。
///
/// 支持：
/// - 项目标题全文搜索（FTS5）
/// - 标签搜索
/// - Entry 类型筛选
/// - 更新时间范围筛选
/// - 组合查询
pub struct SearchService;

impl SearchService {
    /// Ensure the per-connection FTS index is temporary.
    ///
    /// Older schema versions created `project_titles_fts` in the main database,
    /// which could persist plaintext title tokens. The temp table shadows any
    /// main table with the same name for this connection, and the main table is
    /// dropped to remove legacy persisted tokens.
    fn ensure_temp_fts(conn: &VaultConnection) -> StorageResult<()> {
        conn.inner()
            .execute_batch(
                "DROP TABLE IF EXISTS main.project_titles_fts;
                 CREATE VIRTUAL TABLE IF NOT EXISTS temp.project_titles_fts USING fts5(
                     project_id UNINDEXED,
                     title,
                     folded UNINDEXED,
                     tokenize='unicode61 remove_diacritics 2'
                 );
                 CREATE TEMP TABLE IF NOT EXISTS title_index_version(version INTEGER);
                 CREATE TEMP TABLE IF NOT EXISTS dirty_titles(id INTEGER PRIMARY KEY);
                 CREATE TEMP TRIGGER IF NOT EXISTS title_insert AFTER INSERT ON main.projects BEGIN
                    INSERT OR IGNORE INTO dirty_titles VALUES(NEW.rowid);
                 END;
                 CREATE TEMP TRIGGER IF NOT EXISTS title_change AFTER UPDATE OF title_ct, deleted, project_id ON main.projects BEGIN
                    INSERT OR IGNORE INTO dirty_titles VALUES(OLD.rowid);
                    INSERT OR IGNORE INTO dirty_titles VALUES(NEW.rowid);
                 END;
                 CREATE TEMP TRIGGER IF NOT EXISTS title_delete AFTER DELETE ON main.projects BEGIN
                    INSERT OR IGNORE INTO dirty_titles VALUES(OLD.rowid);
                 END;",
            )
            .map_err(StorageError::Database)
    }

    // -----------------------------------------------------------------------
    // INDEX — 索引维护
    // -----------------------------------------------------------------------

    /// 为项目标题建立 FTS 索引。
    ///
    /// 应在项目创建或标题更新后调用。
    pub fn index_project_title(
        conn: &VaultConnection,
        project_id: &str,
        title: &str,
    ) -> StorageResult<()> {
        Self::ensure_searchable(conn)?;
        Self::ensure_temp_fts(conn)?;

        // 先删除旧索引（如果存在）
        conn.inner()
            .execute(
                "DELETE FROM project_titles_fts WHERE project_id = ?1",
                params![project_id],
            )
            .map_err(StorageError::Database)?;

        // 插入新索引
        conn.inner()
            .execute(
                "INSERT INTO temp.project_titles_fts (rowid, project_id, title, folded)
                 SELECT rowid, project_id, ?2, ?3 FROM projects WHERE project_id=?1 AND deleted=0",
                params![
                    project_id,
                    title,
                    Zeroizing::new(title.to_lowercase()).as_str()
                ],
            )
            .map_err(StorageError::Database)?;

        Ok(())
    }

    /// 移除项目的 FTS 索引（项目删除时调用）。
    pub fn remove_project_index(conn: &VaultConnection, project_id: &str) -> StorageResult<()> {
        Self::ensure_searchable(conn)?;
        Self::ensure_temp_fts(conn)?;

        conn.inner()
            .execute(
                "DELETE FROM project_titles_fts WHERE project_id = ?1",
                params![project_id],
            )
            .map_err(StorageError::Database)?;

        // 同时清理标签
        conn.inner()
            .execute(
                "DELETE FROM project_tags WHERE project_id = ?1",
                params![project_id],
            )
            .map_err(StorageError::Database)?;

        Ok(())
    }

    /// 批量重建所有项目的 FTS 索引。
    pub fn rebuild_fts_index(conn: &VaultConnection) -> StorageResult<u32> {
        Self::ensure_searchable(conn)?;
        Self::ensure_temp_fts(conn)?;
        // A failed decryption must restore the old index even inside a caller's
        // transaction. Rebuilding temp data should not start a vault write.
        let db = conn.inner();
        db.execute_batch("SAVEPOINT mdbx_rebuild_fts")?;
        let result = Self::replace_titles(conn, true).and_then(|count| {
            db.execute_batch("RELEASE mdbx_rebuild_fts")?;
            Ok(count)
        });
        if result.is_err() && !db.is_autocommit() {
            db.execute_batch("ROLLBACK TO mdbx_rebuild_fts; RELEASE mdbx_rebuild_fts")?;
        }
        result
    }

    // TEMP triggers roll back with the write that dirtied the title. Other
    // connections cannot fire them, so use SQLite's per-connection data version.
    fn refresh_titles(conn: &VaultConnection) -> StorageResult<()> {
        Self::ensure_temp_fts(conn)?;
        let db = conn.inner();
        let current: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM temp.title_index_version WHERE version=(SELECT data_version FROM pragma_data_version))",
            [], |row| row.get(0),
        )?;
        if !current {
            Self::rebuild_fts_index(conn)?;
        } else if db.query_row(
            "SELECT EXISTS(SELECT 1 FROM temp.dirty_titles)",
            [],
            |row| row.get::<_, bool>(0),
        )? {
            Self::replace_titles(conn, false)?;
        }
        Ok(())
    }

    fn replace_titles(conn: &VaultConnection, full: bool) -> StorageResult<u32> {
        let db = conn.inner();
        let selection = if full {
            db.execute("DELETE FROM temp.project_titles_fts", [])?;
            "SELECT project_id, title_ct, rowid FROM projects WHERE deleted = 0"
        } else {
            db.execute("DELETE FROM temp.project_titles_fts WHERE rowid IN (SELECT id FROM temp.dirty_titles)", [])?;
            "SELECT project_id, title_ct, rowid FROM projects WHERE deleted = 0 AND rowid IN (SELECT id FROM temp.dirty_titles)"
        };
        let mut projects = db.prepare(selection)?;
        let mut insert = db.prepare("INSERT INTO temp.project_titles_fts (rowid, project_id, title, folded) VALUES (?1, ?2, ?3, ?4)")?;
        let mut rows = projects.query([])?;
        let mut count = 0u32;
        while let Some(row) = rows.next()? {
            let project_id: String = row.get(0)?;
            let title_ct = row.get_ref(1)?.as_blob().map_err(rusqlite::Error::from)?;
            let title = Zeroizing::new(Self::decrypt_title(conn, &project_id, title_ct)?);
            let folded = Zeroizing::new(title.to_lowercase());
            insert.execute(params![
                row.get::<_, i64>(2)?,
                project_id,
                title.as_str(),
                folded.as_str()
            ])?;
            count = count.saturating_add(1);
        }
        db.execute("DELETE FROM temp.dirty_titles", [])?;
        if full {
            db.execute_batch(
                "DELETE FROM temp.title_index_version;
                INSERT INTO temp.title_index_version SELECT data_version FROM pragma_data_version;",
            )?;
        }
        Ok(count)
    }

    // -----------------------------------------------------------------------
    // TAGS — 标签管理
    // -----------------------------------------------------------------------

    /// 为项目添加标签。
    pub fn add_tag(conn: &VaultConnection, project_id: &str, tag: &str) -> StorageResult<()> {
        let trimmed = tag.trim().to_lowercase();
        if trimmed.is_empty() {
            return Err(StorageError::Validation(
                "tag must not be empty".to_string(),
            ));
        }

        conn.inner()
            .execute(
                "INSERT OR IGNORE INTO project_tags (project_id, tag) VALUES (?1, ?2)",
                params![project_id, trimmed],
            )
            .map_err(StorageError::Database)?;

        Ok(())
    }

    /// 为项目添加标签，并记录 project 级 commit 供同步使用。
    ///
    /// 旧 `add_tag` 保持可用；Android 和新客户端应优先使用该 tracked API。
    pub fn add_tag_tracked(
        conn: &VaultConnection,
        ctx: &CommitContext,
        project_id: &str,
        tag: &str,
    ) -> StorageResult<()> {
        conn.with_immediate_transaction(|| {
            ensure_active_project(conn, project_id)?;
            Self::add_tag(conn, project_id, tag)?;
            create_project_tag_commit(conn, ctx, project_id)?;
            Ok(())
        })
    }

    /// 为项目批量设置标签（替换现有标签）。
    pub fn set_tags(
        conn: &VaultConnection,
        project_id: &str,
        tags: &[String],
    ) -> StorageResult<()> {
        conn.with_immediate_transaction(|| {
            conn.inner()
                .execute(
                    "DELETE FROM project_tags WHERE project_id = ?1",
                    params![project_id],
                )
                .map_err(StorageError::Database)?;

            for tag in tags {
                Self::add_tag(conn, project_id, tag)?;
            }
            Ok(())
        })
    }

    /// 为项目批量设置标签，并记录 project 级 commit 供同步使用。
    pub fn set_tags_tracked(
        conn: &VaultConnection,
        ctx: &CommitContext,
        project_id: &str,
        tags: &[String],
    ) -> StorageResult<()> {
        conn.with_immediate_transaction(|| {
            ensure_active_project(conn, project_id)?;
            Self::set_tags(conn, project_id, tags)?;
            create_project_tag_commit(conn, ctx, project_id)?;
            Ok(())
        })
    }

    /// 移除项目的指定标签。
    pub fn remove_tag(conn: &VaultConnection, project_id: &str, tag: &str) -> StorageResult<()> {
        let affected = conn
            .inner()
            .execute(
                "DELETE FROM project_tags WHERE project_id = ?1 AND tag = ?2",
                params![project_id, tag.trim().to_lowercase()],
            )
            .map_err(StorageError::Database)?;

        if affected == 0 {
            return Err(StorageError::NotFound(format!(
                "tag '{}' not found on project '{}'",
                tag, project_id
            )));
        }
        Ok(())
    }

    /// 移除项目标签，并记录 project 级 commit 供同步使用。
    pub fn remove_tag_tracked(
        conn: &VaultConnection,
        ctx: &CommitContext,
        project_id: &str,
        tag: &str,
    ) -> StorageResult<()> {
        conn.with_immediate_transaction(|| {
            ensure_active_project(conn, project_id)?;
            Self::remove_tag(conn, project_id, tag)?;
            create_project_tag_commit(conn, ctx, project_id)?;
            Ok(())
        })
    }

    /// 列出项目的所有标签。
    pub fn list_tags(conn: &VaultConnection, project_id: &str) -> StorageResult<Vec<String>> {
        let mut stmt = conn
            .inner()
            .prepare("SELECT tag FROM project_tags WHERE project_id = ?1 ORDER BY tag")
            .map_err(StorageError::Database)?;

        let tags: Vec<String> = stmt
            .query_map(params![project_id], |row| row.get(0))
            .map_err(StorageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(StorageError::Database)?;

        Ok(tags)
    }

    /// 列出所有已使用的标签。
    pub fn list_all_tags(conn: &VaultConnection) -> StorageResult<Vec<(String, u32)>> {
        let mut stmt = conn
            .inner()
            .prepare(
                "SELECT tag, COUNT(*) as cnt FROM project_tags GROUP BY tag ORDER BY cnt DESC, tag",
            )
            .map_err(StorageError::Database)?;

        let tags: Vec<(String, u32)> = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(StorageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(StorageError::Database)?;

        Ok(tags)
    }

    // -----------------------------------------------------------------------
    // SEARCH — 查询
    // -----------------------------------------------------------------------

    /// 全文搜索项目标题。
    ///
    /// 按相关性返回前 50 条标题匹配结果。
    pub fn search_by_title(
        conn: &VaultConnection,
        query: &str,
    ) -> StorageResult<Vec<SearchResult>> {
        Self::search_by_title_page(conn, query, 0, 50)
    }

    /// Offset counts matching titles. Equal scores use update time and project ID.
    pub fn search_by_title_page(
        conn: &VaultConnection,
        query: &str,
        offset: usize,
        limit: usize,
    ) -> StorageResult<Vec<SearchResult>> {
        if !(1..=100).contains(&limit) || offset > i64::MAX as usize {
            return Err(StorageError::Validation("invalid title search page".into()));
        }
        if query.trim().is_empty() {
            return Ok(Vec::new());
        }
        Self::search_filtered(
            conn,
            Some(query),
            "p.deleted = 0",
            Vec::new(),
            Some((offset, limit)),
        )
    }

    /// 按标签搜索项目。
    pub fn search_by_tag(conn: &VaultConnection, tag: &str) -> StorageResult<Vec<SearchResult>> {
        let mut stmt = conn
            .inner()
            .prepare(
                "SELECT p.project_id, p.title_ct, p.summary_ct, p.updated_at
                 FROM projects p
                 JOIN project_tags pt ON pt.project_id = p.project_id
                 WHERE p.deleted = 0 AND pt.tag = ?1
                 ORDER BY p.updated_at DESC
                 LIMIT 50",
            )
            .map_err(StorageError::Database)?;

        let rows: Vec<SearchRow> = stmt
            .query_map(params![tag.trim().to_lowercase()], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })
            .map_err(StorageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(StorageError::Database)?;

        let results = Self::build_results(conn, &rows)?;
        Self::enrich_results(conn, results)
    }

    /// 按 entry 类型搜索。
    pub fn search_by_entry_type(
        conn: &VaultConnection,
        entry_type: EntryType,
    ) -> StorageResult<Vec<SearchResult>> {
        let mut stmt = conn
            .inner()
            .prepare(
                "SELECT DISTINCT p.project_id, p.title_ct, p.summary_ct, p.updated_at
                 FROM projects p
                 JOIN entries e ON e.project_id = p.project_id
                 WHERE p.deleted = 0
                   AND e.deleted = 0
                   AND e.entry_type = ?1
                 ORDER BY p.updated_at DESC
                 LIMIT 50",
            )
            .map_err(StorageError::Database)?;

        let rows: Vec<SearchRow> = stmt
            .query_map(params![entry_type.to_string()], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })
            .map_err(StorageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(StorageError::Database)?;

        let results = Self::build_results(conn, &rows)?;
        Self::enrich_results(conn, results)
    }

    /// 按更新时间范围搜索。
    ///
    /// `from` 和 `to` 为 ISO 8601 格式的时间字符串。
    pub fn search_by_date_range(
        conn: &VaultConnection,
        from: &str,
        to: &str,
    ) -> StorageResult<Vec<SearchResult>> {
        let mut stmt = conn
            .inner()
            .prepare(
                "SELECT project_id, title_ct, summary_ct, updated_at
                 FROM projects
                 WHERE deleted = 0
                   AND updated_at >= ?1
                   AND updated_at <= ?2
                 ORDER BY updated_at DESC
                 LIMIT 100",
            )
            .map_err(StorageError::Database)?;

        let rows: Vec<SearchRow> = stmt
            .query_map(params![from, to], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })
            .map_err(StorageError::Database)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(StorageError::Database)?;

        let results = Self::build_results(conn, &rows)?;
        Self::enrich_results(conn, results)
    }

    /// 组合搜索：标题 + 标签 + entry 类型 + 时间范围。
    ///
    /// 所有参数都可选。至少需要一个非空参数。
    pub fn search(
        conn: &VaultConnection,
        title_query: Option<&str>,
        tag: Option<&str>,
        entry_type: Option<EntryType>,
        date_from: Option<&str>,
        date_to: Option<&str>,
    ) -> StorageResult<Vec<SearchResult>> {
        let mut conditions = vec!["p.deleted = 0".to_string()];
        let mut param_values = Vec::new();

        // 标签筛选
        if let Some(t) = tag {
            if !t.trim().is_empty() {
                conditions.push(format!(
                    "p.project_id IN (SELECT project_id FROM project_tags WHERE tag = ?{})",
                    param_values.len() + 1
                ));
                param_values.push(t.trim().to_lowercase());
            }
        }

        // Entry 类型筛选
        if let Some(et) = entry_type {
            conditions.push(format!(
                "p.project_id IN (SELECT project_id FROM entries WHERE deleted = 0 AND entry_type = ?{})",
                param_values.len() + 1
            ));
            param_values.push(et.to_string());
        }

        // 时间范围
        if let Some(from) = date_from {
            conditions.push(format!("p.updated_at >= ?{}", param_values.len() + 1));
            param_values.push(from.to_string());
        }
        if let Some(to) = date_to {
            conditions.push(format!("p.updated_at <= ?{}", param_values.len() + 1));
            param_values.push(to.to_string());
        }

        Self::search_filtered(
            conn,
            title_query,
            &conditions.join(" AND "),
            param_values,
            None,
        )
    }

    fn search_filtered(
        conn: &VaultConnection,
        title: Option<&str>,
        filters: &str,
        mut values: Vec<String>,
        page: Option<(usize, usize)>,
    ) -> StorageResult<Vec<SearchResult>> {
        Self::ensure_searchable(conn)?;
        let query = title.map(str::trim).filter(|q| !q.is_empty());
        let (offset, limit) = page.unwrap_or((0, 50));
        conn.with_read_transaction(|| {
            if let Some(text) = query {
                let fts_query = Self::build_fts_query(text);
                let indexed = Self::refresh_titles(conn).and_then(|()| {
                    values.push(fts_query);
                    values.push(text.to_lowercase());
                    let results = Self::search_index(conn, filters, &values, page);
                    values.truncate(values.len() - 2);
                    results
                });
                match indexed {
                    Ok(rows) => return Self::enrich_results(conn, rows),
                    Err(StorageError::Database(rusqlite::Error::SqliteFailure(
                        _,
                        Some(message),
                    ))) if message.contains("no such module: fts5")
                        || message.contains("fts5: syntax error")
                        || message.contains("unterminated string") =>
                    {
                        // Fall through to literal matching on decrypted titles.
                    }
                    Err(error) => return Err(error),
                }
            }
            let needle = query.map(str::to_lowercase);
            let mut stmt = conn.inner().prepare_cached(&format!(
                "SELECT p.project_id, p.title_ct, p.summary_ct, p.updated_at, NULL
                 FROM projects p WHERE {filters} ORDER BY p.updated_at DESC, p.project_id DESC"
            ))?;
            let rows = stmt.query(params_from_iter(&values))?;
            let results = Self::read_search_rows(conn, rows, needle.as_deref(), offset, limit)?;
            Self::enrich_results(conn, results)
        })
    }

    fn search_index(
        conn: &VaultConnection,
        filters: &str,
        values: &[String],
        page: Option<(usize, usize)>,
    ) -> StorageResult<Vec<SearchResult>> {
        let (offset, limit) = page.unwrap_or((0, 50));
        let score = if page.is_some() { "-hits.rank" } else { "NULL" };
        let needle = values.len();
        let fts = needle - 1;
        let hits = if values[fts - 1].is_empty() {
            format!("SELECT NULL AS rowid, NULL AS rank WHERE ?{fts} IS NULL")
        } else {
            format!("SELECT rowid, rank FROM temp.project_titles_fts WHERE project_titles_fts MATCH ?{fts}")
        };
        let mut stmt = conn.inner().prepare_cached(&format!(
            "WITH hits AS MATERIALIZED ({hits})
             SELECT p.project_id, p.title_ct, p.summary_ct, p.updated_at, {score} AS score
             FROM temp.project_titles_fts AS t JOIN projects p ON p.rowid=t.rowid
             LEFT JOIN hits ON hits.rowid=t.rowid
             WHERE {filters} AND (hits.rowid IS NOT NULL OR instr(t.folded, ?{needle}) > 0)
             ORDER BY score DESC, p.updated_at DESC, p.project_id DESC LIMIT ? OFFSET ?"
        ))?;
        let mut params: Vec<&dyn rusqlite::ToSql> =
            values.iter().map(|v| v as &dyn rusqlite::ToSql).collect();
        params.extend([&limit as &dyn rusqlite::ToSql, &offset]);
        let rows = stmt.query(params.as_slice())?;
        Self::read_search_rows(conn, rows, None, 0, limit)
    }

    fn read_search_rows(
        conn: &VaultConnection,
        mut rows: rusqlite::Rows<'_>,
        needle: Option<&str>,
        mut offset: usize,
        limit: usize,
    ) -> StorageResult<Vec<SearchResult>> {
        let mut results = Vec::new();
        while let Some(row) = rows.next()? {
            let project_id: String = row.get(0)?;
            let mut title = Self::decrypt_title(conn, &project_id, &row.get::<_, Vec<u8>>(1)?)?;
            if let Some(text) = needle {
                let lowered = Zeroizing::new(title.to_lowercase());
                if !lowered.contains(text) {
                    title.zeroize();
                    continue;
                }
            }
            if offset > 0 {
                title.zeroize();
                offset -= 1;
                continue;
            }
            let summary = match row.get::<_, Option<Vec<u8>>>(2)? {
                Some(bytes) => Self::decrypt_summary(conn, &project_id, &bytes)?,
                None => String::new(),
            };
            results.push(SearchResult {
                project_id,
                title,
                summary,
                entry_types: Vec::new(),
                tags: Vec::new(),
                updated_at: row.get(3)?,
                relevance_score: row.get(4)?,
            });
            if results.len() == limit {
                break;
            }
        }
        Ok(results)
    }

    fn ensure_searchable(conn: &VaultConnection) -> StorageResult<()> {
        if conn.keyring().is_none()
            && (mdbx_storage_core::vault_header_integrity::check(conn)?
                == mdbx_storage_core::vault_header_integrity::VaultHeaderIntegrityStatus::UnverifiedLocked
                || conn.inner().query_row(
                    "SELECT EXISTS(SELECT 1 FROM unlock_methods)",
                    [],
                    |row| row.get::<_, bool>(0),
                )?)
        {
            return Err(StorageError::Validation(
                "unlock the vault before searching".into(),
            ));
        }
        Ok(())
    }

    // -----------------------------------------------------------------------
    // HELPERS
    // -----------------------------------------------------------------------

    fn decrypt_title(
        conn: &VaultConnection,
        project_id: &str,
        title_ct: &[u8],
    ) -> StorageResult<String> {
        let plaintext = Zeroizing::new(ProjectRepo::decrypt_metadata(
            conn, project_id, "title", title_ct,
        )?);
        Ok(String::from_utf8_lossy(&plaintext).to_string())
    }

    fn decrypt_summary(
        conn: &VaultConnection,
        project_id: &str,
        summary_ct: &[u8],
    ) -> StorageResult<String> {
        let plaintext = Zeroizing::new(ProjectRepo::decrypt_metadata(
            conn, project_id, "summary", summary_ct,
        )?);
        Ok(String::from_utf8_lossy(&plaintext).to_string())
    }

    fn build_results(
        conn: &VaultConnection,
        rows: &[SearchRow],
    ) -> StorageResult<Vec<SearchResult>> {
        Self::ensure_searchable(conn)?;
        let mut results = Vec::new();
        for (project_id, title_ct, summary_ct, updated_at) in rows {
            let title = Self::decrypt_title(conn, project_id, title_ct)?;
            let summary = match summary_ct {
                Some(bytes) => Self::decrypt_summary(conn, project_id, bytes)?,
                None => String::new(),
            };
            results.push(SearchResult {
                project_id: project_id.clone(),
                title,
                summary,
                entry_types: Vec::new(),
                tags: Vec::new(),
                updated_at: updated_at.clone(),
                relevance_score: None,
            });
        }
        Ok(results)
    }

    /// 为搜索结果填充 entry_types 和 tags。
    fn enrich_results(
        conn: &VaultConnection,
        mut results: Vec<SearchResult>,
    ) -> StorageResult<Vec<SearchResult>> {
        if results.is_empty() {
            return Ok(results);
        }
        // Every caller caps its page at 50 or 100 projects. Bind IDs once for
        // both sets and keep the original relevance or date ordering.
        let ids = results
            .iter()
            .map(|result| result.project_id.clone())
            .collect::<Vec<_>>();
        let positions = ids
            .iter()
            .enumerate()
            .map(|(index, id)| (id.as_str(), index))
            .collect::<std::collections::HashMap<_, _>>();
        let slots = (1..=ids.len())
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(",");
        let mut stmt = conn.inner().prepare_cached(&format!(
            "SELECT DISTINCT project_id, 0, entry_type FROM entries WHERE deleted = 0 AND project_id IN ({slots})
             UNION ALL SELECT project_id, 1, tag FROM project_tags WHERE project_id IN ({slots})
             ORDER BY 1, 2, 3"
        ))?;
        let mut rows = stmt.query(params_from_iter(&ids))?;
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let result = &mut results[positions[id.as_str()]];
            if row.get::<_, bool>(1)? {
                result.tags.push(row.get(2)?);
            } else {
                result.entry_types.push(row.get(2)?);
            }
        }
        Ok(results)
    }

    /// 将用户查询转换为 FTS5 查询语法。
    ///
    /// 对每个词添加前缀匹配支持（*通配符）。
    fn build_fts_query(query: &str) -> String {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return "*".to_string();
        }

        // 如果已经是 FTS5 表达式，直接返回
        if trimmed.contains('"') || trimmed.contains(" AND ") || trimmed.contains(" OR ") {
            return trimmed.to_string();
        }

        // 为每个词添加前缀匹配
        trimmed
            .split_whitespace()
            .map(|word| {
                // 清理特殊字符
                let cleaned: String = word
                    .chars()
                    .filter(|c| c.is_alphanumeric() || c.is_whitespace())
                    .collect();
                if cleaned.is_empty() {
                    String::new()
                } else {
                    format!("\"{}\"*", cleaned.replace('"', ""))
                }
            })
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" ")
    }
}

fn ensure_active_project(conn: &VaultConnection, project_id: &str) -> StorageResult<()> {
    let deleted: Option<bool> = conn
        .inner()
        .query_row(
            "SELECT deleted FROM projects WHERE project_id = ?1",
            params![project_id],
            |row| Ok(row.get::<_, i32>(0)? != 0),
        )
        .optional()
        .map_err(StorageError::Database)?;

    match deleted {
        Some(false) => Ok(()),
        Some(true) => Err(StorageError::ConstraintViolation(format!(
            "project {} is deleted",
            project_id
        ))),
        None => Err(StorageError::NotFound(format!(
            "project {} not found",
            project_id
        ))),
    }
}

fn create_project_tag_commit(
    conn: &VaultConnection,
    ctx: &CommitContext,
    project_id: &str,
) -> StorageResult<()> {
    let project = ProjectRepo::get_by_id(conn, project_id)?
        .ok_or_else(|| StorageError::NotFound(project_id.into()))?;
    ProjectRepo::update(conn, ctx, &project)?;
    Ok(())
}

// ---------------------------------------------------------------------------
// 测试
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use mdbx_storage_core::init::{initialize_vault, VaultInitParams};
    use mdbx_storage_core::repo::commit_ctx::CommitContext;
    use mdbx_storage_core::repo::entry::EntryRepo;
    use mdbx_storage_core::repo::project::ProjectRepo;

    fn setup() -> (VaultConnection, CommitContext) {
        let conn = VaultConnection::open_in_memory().unwrap();
        let params = VaultInitParams::default();
        initialize_vault(&conn, &params).unwrap();
        let ctx = CommitContext::new("test-device".to_string());
        (conn, ctx)
    }

    fn create_project_with_entry(
        conn: &VaultConnection,
        ctx: &CommitContext,
        title: &str,
        entry_type: EntryType,
        username: &str,
        password: &str,
    ) -> Project {
        let project = ProjectRepo::create(conn, ctx, title, None, None).unwrap();
        let payload = serde_json::json!({
            "username": username,
            "password": password,
            "url": format!("https://{}.example.com", title.to_lowercase()),
        });
        EntryRepo::create(
            conn,
            ctx,
            &project.project_id,
            entry_type,
            Some(title),
            &payload,
        )
        .unwrap();
        project
    }

    // -----------------------------------------------------------------------
    // TITLE SEARCH
    // -----------------------------------------------------------------------

    #[test]
    fn encrypted_title_search_without_index_respects_filters_and_lock() {
        let (mut conn, ctx) = setup();
        mdbx_storage_core::unlock::UnlockService::setup_password(&mut conn, "search test").unwrap();
        let project = create_project_with_entry(
            &conn,
            &ctx,
            "我的中文账户 GitHub 50%_",
            EntryType::Login,
            "a",
            "b",
        );
        SearchService::add_tag(&conn, &project.project_id, "work").unwrap();
        ProjectRepo::create(&conn, &ctx, "中文账户", None, None).unwrap();
        for query in ["ITHub", "%_"] {
            let rows = SearchService::search_by_title(&conn, query).unwrap();
            assert_eq!(rows.len(), 1);
            assert_eq!(rows[0].project_id, project.project_id);
            assert_eq!(rows[0].entry_types, ["login"]);
            assert_eq!(rows[0].tags, ["work"]);
        }
        let rows = SearchService::search(
            &conn,
            Some("中文"),
            Some("work"),
            Some(EntryType::Login),
            None,
            None,
        )
        .unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].project_id, project.project_id);
        assert!(
            SearchService::search(&conn, Some("中文"), Some("other"), None, None, None)
                .unwrap()
                .is_empty()
        );
        SearchService::rebuild_fts_index(&conn).unwrap();
        assert!(SearchService::search_by_title(&conn, "GitHub").unwrap()[0]
            .relevance_score
            .is_some());
        conn.clear_session();
        let exists: bool = conn
            .inner()
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_temp_master WHERE name = 'project_titles_fts')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(!exists);
        assert!(SearchService::search_by_title(&conn, "GitHub").is_err());
        assert!(SearchService::search(&conn, Some("中文"), None, None, None, None).is_err());
        assert!(SearchService::index_project_title(&conn, &project.project_id, "GitHub").is_err());
        assert!(SearchService::remove_project_index(&conn, &project.project_id).is_err());
        assert!(SearchService::rebuild_fts_index(&conn).is_err());
    }

    #[test]
    fn failed_rebuild_preserves_index_inside_caller_transaction() {
        let (mut conn, ctx) = setup();
        mdbx_storage_core::unlock::UnlockService::setup_password(&mut conn, "index test").unwrap();
        let project = ProjectRepo::create(&conn, &ctx, "Original", None, None).unwrap();
        SearchService::rebuild_fts_index(&conn).unwrap();
        conn.inner()
            .execute_batch("BEGIN; UPDATE projects SET title_ct = X'FF';")
            .unwrap();
        assert!(SearchService::rebuild_fts_index(&conn).is_err());
        assert!(!conn.inner().is_autocommit());
        let indexed: String = conn.inner().query_row(
            "SELECT project_id FROM temp.project_titles_fts WHERE project_titles_fts MATCH 'Original'",
            [],
            |row| row.get(0),
        ).unwrap();
        assert_eq!(indexed, project.project_id);
        conn.inner().execute_batch("ROLLBACK;").unwrap();
        assert_eq!(SearchService::rebuild_fts_index(&conn).unwrap(), 1);
    }

    #[test]
    fn indexed_and_infix_matches_coexist_across_crud_and_rollback() {
        let (conn, ctx) = setup();
        let mut project = ProjectRepo::create(&conn, &ctx, "银行账户 Bank", None, None).unwrap();
        ProjectRepo::create(&conn, &ctx, "招商银行 MyBank", None, None).unwrap();
        SearchService::rebuild_fts_index(&conn).unwrap();
        let find = |text| SearchService::search_by_title(&conn, text).unwrap();
        assert_eq!(find("银行").len(), 2);
        assert_eq!(find("bAnK").len(), 2);
        assert_eq!(find("Bank OR MyBank").len(), 2);
        project.title_ct = b"Travel".to_vec();
        conn.inner().execute_batch("BEGIN").unwrap();
        ProjectRepo::update(&conn, &ctx, &project).unwrap();
        assert_eq!(find("Bank").len(), 1);
        assert!(find("Travel")[0].relevance_score.is_some());
        conn.inner().execute_batch("ROLLBACK").unwrap();
        assert_eq!(find("Bank").len(), 2);
        assert!(find("Travel").is_empty());
        ProjectRepo::soft_delete(&conn, &ctx, &project.project_id).unwrap();
        assert_eq!(find("Bank").len(), 1);
        ProjectRepo::restore(&conn, &ctx, &project.project_id, None).unwrap();
        assert_eq!(find("Bank").len(), 2);
    }

    #[test]
    fn title_pages_are_bounded_and_stable_for_equal_timestamps() {
        let (conn, ctx) = setup();
        for _ in 0..57 {
            ProjectRepo::create(&conn, &ctx, "Bank", None, None).unwrap();
        }
        conn.inner()
            .execute("UPDATE projects SET updated_at='2026-01-01'", [])
            .unwrap();
        let mut rows = SearchService::search_by_title(&conn, "bank").unwrap();
        assert_eq!(rows.len(), 50);
        rows.extend(SearchService::search_by_title_page(&conn, "bank", 50, 10).unwrap());
        assert_eq!(rows.len(), 57);
        assert!(rows
            .windows(2)
            .all(|pair| pair[0].project_id > pair[1].project_id));
        assert!(SearchService::search_by_title_page(&conn, "bank", 57, 1)
            .unwrap()
            .is_empty());
        assert!(SearchService::search_by_title_page(&conn, "bank", 0, 101).is_err());
    }

    #[test]
    fn title_index_tracks_another_connection() {
        let path = std::env::temp_dir().join(format!("mdbx-search-{}.mdbx", uuid::Uuid::new_v4()));
        let conn = VaultConnection::create(&path).unwrap();
        initialize_vault(&conn, &VaultInitParams::default()).unwrap();
        let ctx = CommitContext::new("writer".into());
        let mut project = ProjectRepo::create(&conn, &ctx, "Bank", None, None).unwrap();
        SearchService::rebuild_fts_index(&conn).unwrap();
        let writer = VaultConnection::open(&path).unwrap();
        project.title_ct = b"Travel".to_vec();
        ProjectRepo::update(&writer, &ctx, &project).unwrap();
        assert!(SearchService::search_by_title(&conn, "Bank")
            .unwrap()
            .is_empty());
        assert!(SearchService::search_by_title(&conn, "Travel").unwrap()[0]
            .relevance_score
            .is_some());
        drop(writer);
        drop(conn);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn test_index_and_search_title() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(
            &conn,
            &ctx,
            "My GitHub Account",
            EntryType::Login,
            "alice",
            "s3cret",
        );
        SearchService::index_project_title(&conn, &p.project_id, "My GitHub Account").unwrap();

        let results = SearchService::search_by_title(&conn, "GitHub").unwrap();
        assert!(!results.is_empty());
        assert!(results.iter().any(|r| r.project_id == p.project_id));
    }

    #[test]
    fn test_search_title_no_match() {
        let (conn, ctx) = setup();
        create_project_with_entry(&conn, &ctx, "Bank Account", EntryType::Login, "bob", "pass");
        let results = SearchService::search_by_title(&conn, "NonexistentXYZ").unwrap();
        assert!(results.is_empty());
    }

    #[test]
    fn test_search_empty_query() {
        let (conn, _ctx) = setup();
        let results = SearchService::search_by_title(&conn, "").unwrap();
        assert!(results.is_empty());
    }

    #[test]
    fn test_search_partial_match() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(
            &conn,
            &ctx,
            "Production Database Server",
            EntryType::Login,
            "admin",
            "root",
        );
        SearchService::index_project_title(&conn, &p.project_id, "Production Database Server")
            .unwrap();

        // 部分词匹配
        let results = SearchService::search_by_title(&conn, "Database").unwrap();
        assert!(!results.is_empty());
    }

    #[test]
    fn test_rebuild_fts_index() {
        let (conn, ctx) = setup();
        create_project_with_entry(&conn, &ctx, "Alpha Site", EntryType::Login, "a", "1");
        create_project_with_entry(&conn, &ctx, "Beta Site", EntryType::Login, "b", "2");
        create_project_with_entry(&conn, &ctx, "Gamma Site", EntryType::Login, "c", "3");

        let count = SearchService::rebuild_fts_index(&conn).unwrap();
        assert_eq!(count, 3);

        let results = SearchService::search_by_title(&conn, "Beta").unwrap();
        assert!(!results.is_empty());
    }

    // -----------------------------------------------------------------------
    // TAG SEARCH
    // -----------------------------------------------------------------------

    #[test]
    fn test_add_and_search_tag() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(
            &conn,
            &ctx,
            "Work Email",
            EntryType::Login,
            "alice",
            "s3cret",
        );

        SearchService::add_tag(&conn, &p.project_id, "work").unwrap();
        SearchService::add_tag(&conn, &p.project_id, "email").unwrap();

        let results = SearchService::search_by_tag(&conn, "work").unwrap();
        assert!(!results.is_empty());
        assert_eq!(results[0].project_id, p.project_id);
    }

    #[test]
    fn test_list_tags() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(&conn, &ctx, "Site", EntryType::Login, "user", "pass");

        SearchService::add_tag(&conn, &p.project_id, "important").unwrap();
        SearchService::add_tag(&conn, &p.project_id, "finance").unwrap();

        let tags = SearchService::list_tags(&conn, &p.project_id).unwrap();
        assert_eq!(tags.len(), 2);
        assert!(tags.contains(&"finance".to_string()));
        assert!(tags.contains(&"important".to_string()));
    }

    #[test]
    fn test_set_tags_replaces_existing() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(&conn, &ctx, "Site", EntryType::Login, "user", "pass");

        SearchService::add_tag(&conn, &p.project_id, "old-tag").unwrap();
        SearchService::set_tags(
            &conn,
            &p.project_id,
            &["new-a".to_string(), "new-b".to_string()],
        )
        .unwrap();

        let tags = SearchService::list_tags(&conn, &p.project_id).unwrap();
        assert_eq!(tags.len(), 2);
        assert!(tags.contains(&"new-a".to_string()));
        assert!(!tags.contains(&"old-tag".to_string()));
    }

    #[test]
    fn test_remove_tag() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(&conn, &ctx, "Site", EntryType::Login, "user", "pass");

        SearchService::add_tag(&conn, &p.project_id, "temp").unwrap();
        SearchService::remove_tag(&conn, &p.project_id, "temp").unwrap();

        let tags = SearchService::list_tags(&conn, &p.project_id).unwrap();
        assert!(tags.is_empty());
    }

    #[test]
    fn test_remove_nonexistent_tag() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(&conn, &ctx, "Site", EntryType::Login, "user", "pass");
        let result = SearchService::remove_tag(&conn, &p.project_id, "nonexistent");
        assert!(result.is_err());
    }

    #[test]
    fn test_empty_tag_rejected() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(&conn, &ctx, "Site", EntryType::Login, "user", "pass");
        let result = SearchService::add_tag(&conn, &p.project_id, "");
        assert!(result.is_err());
    }

    #[test]
    fn test_tag_case_insensitive() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(&conn, &ctx, "Site", EntryType::Login, "user", "pass");

        SearchService::add_tag(&conn, &p.project_id, "IMPORTANT").unwrap();

        // 用小写也能搜到
        let results = SearchService::search_by_tag(&conn, "important").unwrap();
        assert!(!results.is_empty());
    }

    #[test]
    fn test_list_all_tags() {
        let (conn, ctx) = setup();
        let p1 = create_project_with_entry(&conn, &ctx, "Site A", EntryType::Login, "a", "1");
        let p2 = create_project_with_entry(&conn, &ctx, "Site B", EntryType::Login, "b", "2");

        SearchService::add_tag(&conn, &p1.project_id, "shared").unwrap();
        SearchService::add_tag(&conn, &p2.project_id, "shared").unwrap();
        SearchService::add_tag(&conn, &p1.project_id, "unique").unwrap();

        let all_tags = SearchService::list_all_tags(&conn).unwrap();
        assert_eq!(all_tags.len(), 2);
        // "shared" 出现次数多，排第一
        assert_eq!(all_tags[0].0, "shared");
        assert_eq!(all_tags[0].1, 2);
        assert_eq!(all_tags[1].0, "unique");
        assert_eq!(all_tags[1].1, 1);
    }

    #[test]
    fn test_tracked_tag_mutations_create_commits_without_extra_steps() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(&conn, &ctx, "Tracked", EntryType::Login, "a", "1");
        let before: i64 = conn
            .inner()
            .query_row("SELECT COUNT(*) FROM commits", [], |row| row.get(0))
            .unwrap();

        SearchService::add_tag_tracked(&conn, &ctx, &p.project_id, "work").unwrap();
        SearchService::set_tags_tracked(
            &conn,
            &ctx,
            &p.project_id,
            &["work".to_string(), "mobile".to_string()],
        )
        .unwrap();
        SearchService::remove_tag_tracked(&conn, &ctx, &p.project_id, "work").unwrap();

        let after: i64 = conn
            .inner()
            .query_row("SELECT COUNT(*) FROM commits", [], |row| row.get(0))
            .unwrap();
        let tags = SearchService::list_tags(&conn, &p.project_id).unwrap();

        assert_eq!(after, before + 3);
        assert_eq!(tags, vec!["mobile".to_string()]);
    }

    // -----------------------------------------------------------------------
    // ENTRY TYPE SEARCH
    // -----------------------------------------------------------------------

    #[test]
    fn test_search_by_entry_type_login() {
        let (conn, ctx) = setup();
        create_project_with_entry(&conn, &ctx, "Login Site", EntryType::Login, "alice", "pass");
        create_project_with_entry(&conn, &ctx, "Note Site", EntryType::Note, "bob", "");

        let results = SearchService::search_by_entry_type(&conn, EntryType::Login).unwrap();
        assert!(!results.is_empty());
        assert!(results.iter().any(|r| r.title == "Login Site"));
    }

    #[test]
    fn test_search_by_entry_type_note() {
        let (conn, ctx) = setup();
        create_project_with_entry(&conn, &ctx, "A Login", EntryType::Login, "a", "1");
        create_project_with_entry(&conn, &ctx, "A Note", EntryType::Note, "b", "");

        let results = SearchService::search_by_entry_type(&conn, EntryType::Note).unwrap();
        assert!(results.iter().any(|r| r.title == "A Note"));
    }

    // -----------------------------------------------------------------------
    // DATE RANGE SEARCH
    // -----------------------------------------------------------------------

    #[test]
    fn test_search_by_date_range() {
        let (conn, ctx) = setup();
        create_project_with_entry(&conn, &ctx, "Old Site", EntryType::Login, "a", "1");

        // 使用宽范围，应能找到
        let results = SearchService::search_by_date_range(
            &conn,
            "2020-01-01T00:00:00Z",
            "2099-12-31T23:59:59Z",
        )
        .unwrap();
        assert!(!results.is_empty());
    }

    #[test]
    fn test_search_by_date_range_no_match() {
        let (conn, ctx) = setup();
        create_project_with_entry(&conn, &ctx, "Site", EntryType::Login, "a", "1");

        let results = SearchService::search_by_date_range(
            &conn,
            "2000-01-01T00:00:00Z",
            "2000-01-02T00:00:00Z",
        )
        .unwrap();
        assert!(results.is_empty());
    }

    // -----------------------------------------------------------------------
    // COMBINED SEARCH
    // -----------------------------------------------------------------------

    #[test]
    fn test_combined_search_title_and_tag() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(
            &conn,
            &ctx,
            "Work Gmail",
            EntryType::Login,
            "alice",
            "s3cret",
        );
        SearchService::index_project_title(&conn, &p.project_id, "Work Gmail").unwrap();
        SearchService::add_tag(&conn, &p.project_id, "email").unwrap();

        let results =
            SearchService::search(&conn, Some("Gmail"), Some("email"), None, None, None).unwrap();
        assert!(!results.is_empty());
        assert_eq!(results[0].project_id, p.project_id);
    }

    #[test]
    fn test_combined_search_all_filters() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(
            &conn,
            &ctx,
            "Bank Login",
            EntryType::Login,
            "alice",
            "s3cret",
        );
        SearchService::index_project_title(&conn, &p.project_id, "Bank Login").unwrap();
        SearchService::add_tag(&conn, &p.project_id, "finance").unwrap();

        let results = SearchService::search(
            &conn,
            Some("Bank"),
            Some("finance"),
            Some(EntryType::Login),
            Some("2020-01-01T00:00:00Z"),
            Some("2099-12-31T23:59:59Z"),
        )
        .unwrap();
        assert!(!results.is_empty());
        assert_eq!(results[0].project_id, p.project_id);
    }

    #[test]
    fn test_combined_search_no_results() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(&conn, &ctx, "Site", EntryType::Login, "alice", "s3cret");
        SearchService::add_tag(&conn, &p.project_id, "work").unwrap();

        let results =
            SearchService::search(&conn, None, Some("nonexistent-tag"), None, None, None).unwrap();
        assert!(results.is_empty());
    }

    // -----------------------------------------------------------------------
    // REMOVE PROJECT INDEX
    // -----------------------------------------------------------------------

    #[test]
    fn test_remove_project_index_cleans_tags() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(&conn, &ctx, "To Delete", EntryType::Login, "a", "1");
        SearchService::add_tag(&conn, &p.project_id, "temp").unwrap();
        SearchService::index_project_title(&conn, &p.project_id, "To Delete").unwrap();

        SearchService::remove_project_index(&conn, &p.project_id).unwrap();

        let tags = SearchService::list_tags(&conn, &p.project_id).unwrap();
        assert!(tags.is_empty());
    }

    // -----------------------------------------------------------------------
    // FTS QUERY BUILDING
    // -----------------------------------------------------------------------

    #[test]
    fn test_fts_query_simple() {
        let query = SearchService::build_fts_query("hello");
        assert!(query.contains("hello"));
    }

    #[test]
    fn test_fts_query_multiple_words() {
        let query = SearchService::build_fts_query("hello world");
        assert!(query.contains("hello"));
        assert!(query.contains("world"));
    }

    #[test]
    fn test_fts_query_empty() {
        let query = SearchService::build_fts_query("");
        assert_eq!(query, "*");
    }

    // -----------------------------------------------------------------------
    // ENRICHED RESULTS
    // -----------------------------------------------------------------------

    #[test]
    fn test_search_result_includes_entry_types_and_tags() {
        let (conn, ctx) = setup();
        let p = create_project_with_entry(
            &conn,
            &ctx,
            "Full Project",
            EntryType::Login,
            "alice",
            "s3cret",
        );
        // 添加 Note entry
        EntryRepo::create(
            &conn,
            &ctx,
            &p.project_id,
            EntryType::Note,
            Some("Notes"),
            &serde_json::json!({"text": "some note"}),
        )
        .unwrap();

        SearchService::add_tag(&conn, &p.project_id, "test").unwrap();
        SearchService::index_project_title(&conn, &p.project_id, "Full Project").unwrap();

        let results = SearchService::search_by_title(&conn, "Full").unwrap();
        assert!(!results.is_empty());
        let result = &results[0];
        assert!(result.entry_types.contains(&"login".to_string()));
        assert!(result.entry_types.contains(&"note".to_string()));
        assert!(result.tags.contains(&"test".to_string()));
    }
}
