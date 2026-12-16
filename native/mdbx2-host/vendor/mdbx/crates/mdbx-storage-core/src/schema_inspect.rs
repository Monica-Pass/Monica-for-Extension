use rusqlite::{params, Connection, OptionalExtension};

use crate::error::{StorageError, StorageResult};
use crate::format_meta::{
    has_unknown_critical_extensions, CURRENT_SCHEMA_VERSION, FORMAT_V1, FORMAT_V1_DRAFT, FORMAT_V2,
    FORMAT_V3,
};
use crate::schema::v2;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FormatInfo {
    pub format_version: String,
    pub schema_version: u32,
    pub min_reader_version: String,
    pub min_writer_version: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrationInfo {
    pub initialized: bool,
    pub format_version: Option<String>,
    pub schema_version: Option<u32>,
    pub min_reader_version: Option<String>,
    pub min_writer_version: Option<String>,
    pub requires_upgrade: bool,
    pub unknown_critical_extensions: bool,
    pub target_format_version: String,
    pub target_schema_version: u32,
}

pub fn table_exists(conn: &Connection, table: &str) -> StorageResult<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
        params![table],
        |row| row.get(0),
    )
    .map_err(StorageError::Database)
}

pub fn optional_meta_text(conn: &Connection, column: &str) -> StorageResult<Option<String>> {
    if !v2::column_exists(conn, "vault_meta", column)? {
        return Ok(None);
    }
    conn.query_row(
        &format!("SELECT {column} FROM vault_meta LIMIT 1"),
        [],
        |row| row.get::<_, String>(0),
    )
    .optional()
    .map_err(StorageError::Database)
}

/// Inspect a vault without changing it. This is the client-facing planning
/// step for backup, consent, progress, and remediation UI.
pub fn inspect_migration(conn: &Connection) -> StorageResult<MigrationInfo> {
    if !table_exists(conn, "vault_meta")? {
        return Ok(MigrationInfo {
            initialized: false,
            format_version: None,
            schema_version: None,
            min_reader_version: None,
            min_writer_version: None,
            requires_upgrade: false,
            unknown_critical_extensions: false,
            target_format_version: FORMAT_V3.to_string(),
            target_schema_version: CURRENT_SCHEMA_VERSION,
        });
    }

    let meta: Option<(String, String)> = conn
        .query_row(
            "SELECT format_version, critical_extensions FROM vault_meta LIMIT 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(StorageError::Database)?;
    let Some((format_version, critical_extensions)) = meta else {
        return Ok(MigrationInfo {
            initialized: false,
            format_version: None,
            schema_version: None,
            min_reader_version: None,
            min_writer_version: None,
            requires_upgrade: false,
            unknown_critical_extensions: false,
            target_format_version: FORMAT_V3.to_string(),
            target_schema_version: CURRENT_SCHEMA_VERSION,
        });
    };

    let schema_version = if v2::column_exists(conn, "vault_meta", "schema_version")? {
        conn.query_row("SELECT schema_version FROM vault_meta LIMIT 1", [], |row| {
            row.get::<_, u32>(0)
        })
        .optional()?
    } else {
        Some(1)
    };
    let min_reader_version = optional_meta_text(conn, "min_reader_version")?;
    let min_writer_version = optional_meta_text(conn, "min_writer_version")?;
    let requires_upgrade = match format_version.as_str() {
        FORMAT_V1 | FORMAT_V1_DRAFT | FORMAT_V2 | FORMAT_V3 => {
            let schema = schema_version.unwrap_or(1);
            if !(1..=CURRENT_SCHEMA_VERSION).contains(&schema)
                || (format_version == FORMAT_V3 && schema != CURRENT_SCHEMA_VERSION)
            {
                return Err(StorageError::Validation(format!(
                    "unsupported {format_version} schema version {schema}"
                )));
            }
            format_version != FORMAT_V3
        }
        other => {
            return Err(StorageError::Validation(format!(
                "unsupported MDBX format version: {other}"
            )))
        }
    };

    Ok(MigrationInfo {
        initialized: true,
        format_version: Some(format_version),
        schema_version,
        min_reader_version,
        min_writer_version,
        requires_upgrade,
        unknown_critical_extensions: has_unknown_critical_extensions(&critical_extensions),
        target_format_version: FORMAT_V3.to_string(),
        target_schema_version: CURRENT_SCHEMA_VERSION,
    })
}
