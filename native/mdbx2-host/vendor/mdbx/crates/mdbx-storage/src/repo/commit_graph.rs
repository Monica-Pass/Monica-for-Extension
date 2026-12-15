use rusqlite::params;

use crate::connection::VaultConnection;
use crate::error::StorageResult;

/// Read-only commit DAG queries shared by synchronization, cleanup, and health.
pub(crate) struct CommitGraphRepo;

// UNION visits each ID once, including on converging branches or cyclic input.
const ANCESTORS: &str = "WITH RECURSIVE ancestors(commit_id) AS (
    VALUES (?1)
    UNION
    SELECT p.parent_commit_id FROM commit_parents p
    JOIN ancestors ON ancestors.commit_id = p.commit_id
)";

impl CommitGraphRepo {
    pub(crate) fn commit_exists(conn: &VaultConnection, commit_id: &str) -> StorageResult<bool> {
        let count: i64 = conn.inner().query_row(
            "SELECT COUNT(*) FROM commits WHERE commit_id = ?1",
            params![commit_id],
            |row| row.get(0),
        )?;
        Ok(count > 0)
    }

    pub(crate) fn parent_ids(
        conn: &VaultConnection,
        commit_id: &str,
    ) -> StorageResult<Vec<String>> {
        let mut stmt = conn.inner().prepare_cached(
            "SELECT parent_commit_id FROM commit_parents
             WHERE commit_id = ?1
             ORDER BY parent_commit_id",
        )?;
        let rows = stmt.query_map(params![commit_id], |row| row.get(0))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
            .map_err(Into::into)
    }

    pub(crate) fn is_ancestor(
        conn: &VaultConnection,
        ancestor: &str,
        descendant: &str,
    ) -> StorageResult<bool> {
        if ancestor == descendant {
            return Ok(true);
        }
        let mut stmt = conn.inner().prepare_cached(&format!(
            "{ANCESTORS} SELECT EXISTS(SELECT 1 FROM ancestors WHERE commit_id = ?2)"
        ))?;
        Ok(stmt.query_row(params![descendant, ancestor], |row| row.get(0))?)
    }

    pub(crate) fn nearest_known_common_parent(
        conn: &VaultConnection,
        left: &str,
        right: &str,
    ) -> StorageResult<Option<String>> {
        if Self::is_ancestor(conn, right, left)? {
            return Ok(Some(right.to_owned()));
        }
        if Self::is_ancestor(conn, left, right)? {
            return Ok(Some(left.to_owned()));
        }
        // Common ancestors are closed under parent edges. Removing their direct
        // parents therefore excludes every dominated candidate, even on a DAG.
        // Break criss-cross ties by ID, independently of which peer sent the batch.
        let mut stmt = conn.inner().prepare_cached(&format!(
            "{ANCESTORS}, other(commit_id) AS (
                VALUES (?2) UNION SELECT p.parent_commit_id FROM commit_parents p
                JOIN other ON other.commit_id=p.commit_id
             ), shared(commit_id) AS MATERIALIZED (
                SELECT commit_id FROM ancestors INTERSECT SELECT commit_id FROM other
             ), bases AS (
                SELECT commit_id FROM shared EXCEPT
                SELECT p.parent_commit_id FROM shared s JOIN commit_parents p ON s.commit_id=p.commit_id
             ) SELECT MAX(commit_id) FROM bases"
        ))?;
        Ok(stmt.query_row(params![left, right], |row| row.get(0))?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merge_base_is_symmetric_and_excludes_older_common_ancestors() {
        let conn = VaultConnection::open_in_memory().unwrap();
        conn.inner().execute_batch("CREATE TEMP TABLE commit_parents(commit_id TEXT,parent_commit_id TEXT,PRIMARY KEY(commit_id,parent_commit_id));
          INSERT INTO commit_parents VALUES ('L','B'),('B','O'),('R','B'),('R','Z'),('Z','O')").unwrap();
        for (left, right) in [("L", "R"), ("R", "L")] {
            assert_eq!(
                CommitGraphRepo::nearest_known_common_parent(&conn, left, right)
                    .unwrap()
                    .as_deref(),
                Some("B")
            );
        }
    }

    #[test]
    fn shared_ancestors_keep_merge_order_and_terminate_on_cycles() {
        let conn = VaultConnection::open_in_memory().unwrap();
        // A real vault's inventory trigger would reject the cycle below.
        conn.inner()
            .execute_batch(
                "CREATE TEMP TABLE commit_parents (
                commit_id TEXT, parent_commit_id TEXT, PRIMARY KEY (commit_id, parent_commit_id)
             );
             INSERT INTO commit_parents VALUES
             ('a', 'root'), ('b', 'root'), ('left', 'a'), ('left', 'b'),
             ('right', 'a'), ('right', 'b')",
            )
            .unwrap();
        assert!(CommitGraphRepo::is_ancestor(&conn, "root", "right").unwrap());
        assert!(CommitGraphRepo::is_ancestor(&conn, "left", "left").unwrap());
        assert!(!CommitGraphRepo::is_ancestor(&conn, "left", "right").unwrap());
        let common = |l, r| CommitGraphRepo::nearest_known_common_parent(&conn, l, r).unwrap();
        assert_eq!(common("left", "right").as_deref(), Some("b"));
        assert_eq!(common("left", "a").as_deref(), Some("a"));
        conn.inner()
            .execute("INSERT INTO commit_parents VALUES ('root', 'left')", [])
            .unwrap();
        assert!(!CommitGraphRepo::is_ancestor(&conn, "other", "right").unwrap());
        assert_eq!(common("left", "other"), None);
        assert_eq!(common("other", "right"), None);
    }
}
