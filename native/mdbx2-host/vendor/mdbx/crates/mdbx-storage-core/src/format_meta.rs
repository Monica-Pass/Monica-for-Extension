use mdbx_core::tiga::{DeviceAssurance, DeviceContext, TigaMode, GLITTER_POLICY_VERSION};
use mdbx_crypto::integrity::hmac_sha256;
use mdbx_crypto::keyring::Keyring;
use rusqlite::Connection;
use serde::Serialize;

use crate::error::{StorageError, StorageResult};

pub const FORMAT_V1: &str = "MDBX-1";
pub const FORMAT_V1_DRAFT: &str = "MDBX-1-DRAFT";
pub const FORMAT_V2: &str = "MDBX-2";
pub const FORMAT_V3: &str = "MDBX-3";
pub const MIGRATION_V1_TO_V3: &str = "mdbx-1-to-mdbx-3";
pub const MIGRATION_V2_TO_V3: &str = "mdbx-2-to-mdbx-3";
pub const CURRENT_SCHEMA_VERSION: u32 = 17;
pub const MIGRATION_V1_TO_V2: &str = "mdbx-1-to-mdbx-2";
pub const MIGRATION_TIGA2_POLICY: &str = "mdbx-2-tiga-policy-v2";
pub const MIGRATION_COMMIT2: &str = "mdbx-2-operation-commits-v1";
pub const MIGRATION_TIGA_AUDIT_CORRELATION: &str = "mdbx-2-tiga-audit-correlation-v1";
pub const MIGRATION_STABLE_BRANCH_ID: &str = "mdbx-2-stable-branch-id-v1";
pub const MIGRATION_GENERIC_METADATA: &str = "mdbx-2-generic-metadata-v1";
pub const MIGRATION_TOMBSTONE_DELETE_PROOF: &str = "mdbx-2-tombstone-delete-proof-v1";
pub const MIGRATION_PURGE_RECEIPTS: &str = "mdbx-2-purge-receipts-v1";
pub const MIGRATION_TIGA_ATTACHMENT_SCOPE: &str = "mdbx-2-tiga-attachment-scope-v1";
pub const MIGRATION_COLLECTION_PROFILES: &str = "mdbx-2-collection-profiles-v1";
pub const MIGRATION_COMMIT_INVENTORY: &str = "mdbx-2-commit-inventory-v1";
pub const MIGRATION_SYNC_DELTA_BATCHES: &str = "mdbx-2-sync-delta-batches-v1";
pub const MIGRATION_SYNC_DELTA_CAPTURE: &str = "mdbx-2-sync-delta-capture-v1";
pub const MIGRATION_SYNC_STATE_EXTENSIONS: &str = "mdbx-2-sync-state-extensions-v1";
pub const MIGRATION_VAULT_HEADER_AUTH: &str = "mdbx-2-vault-header-auth-v1";
pub const FIELD_KEY_EPOCHS_EXTENSION: &str = "field-key-epochs-v1";
pub const SNAPSHOT_RECORD_AUTH_EXTENSION: &str = "snapshot-record-auth-v1";
pub const AUTHENTICATED_STATE_ROOT_EXTENSION: &str = "authenticated-state-root-v1";
pub const GLITTER_EXTENSION: &str = "tiga-glitter-v1";
pub const MIGRATION_SNAPSHOT_LIFECYCLE: &str = "mdbx-2-snapshot-lifecycle-v1";

pub const INIT_KEY_EPOCH_PROFILE_ID: &str = "mdbx-init-marker-v1";
pub const RANDOM_KEY_EPOCH_PROFILE_ID: &str = "mdbx-random-data-key-epoch-v2";
const RANDOM_KEY_EPOCH_AAD_DOMAIN: &[u8] = b"mdbx-random-data-key-epoch-wrap-v2";

pub const SUPPORTED_CRITICAL_EXTENSIONS: &[&str] = &[
    GLITTER_EXTENSION,
    FIELD_KEY_EPOCHS_EXTENSION,
    SNAPSHOT_RECORD_AUTH_EXTENSION,
    AUTHENTICATED_STATE_ROOT_EXTENSION,
];

pub fn parse_critical_extensions(value: &str) -> StorageResult<Vec<String>> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed == "[]" {
        return Ok(Vec::new());
    }

    let raw = if trimmed.starts_with('[') {
        serde_json::from_str::<Vec<String>>(trimmed).map_err(|error| {
            StorageError::Validation(format!("invalid critical_extensions JSON: {}", error))
        })?
    } else {
        trimmed.split(',').map(str::to_string).collect()
    };

    let mut extensions = Vec::with_capacity(raw.len());
    for extension in raw {
        let extension = extension.trim();
        if extension.is_empty() {
            return Err(StorageError::Validation(
                "critical extension identifiers must not be empty".to_string(),
            ));
        }
        extensions.push(extension.to_string());
    }
    Ok(extensions)
}

pub fn has_unknown_critical_extensions(value: &str) -> bool {
    parse_critical_extensions(value)
        .map(|extensions| {
            extensions
                .iter()
                .any(|extension| !SUPPORTED_CRITICAL_EXTENSIONS.contains(&extension.as_str()))
        })
        .unwrap_or(true)
}

pub fn merge_critical_extension(value: &str, extension: &str) -> StorageResult<String> {
    if !SUPPORTED_CRITICAL_EXTENSIONS.contains(&extension) {
        return Err(StorageError::Validation(format!(
            "cannot register unsupported critical extension: {}",
            extension
        )));
    }
    let mut extensions = parse_critical_extensions(value)?;
    if !extensions.iter().any(|current| current == extension) {
        extensions.push(extension.to_string());
    }
    extensions.sort();
    extensions.dedup();
    serde_json::to_string(&extensions).map_err(|error| {
        StorageError::Validation(format!("cannot serialize critical extensions: {}", error))
    })
}

pub fn has_critical_extension(value: &str, extension: &str) -> StorageResult<bool> {
    Ok(parse_critical_extensions(value)?
        .iter()
        .any(|current| current == extension))
}

pub fn random_epoch_wrap_aad(vault_id: &[u8], key_epoch_id: &str) -> Vec<u8> {
    let mut aad = Vec::new();
    for part in [
        RANDOM_KEY_EPOCH_AAD_DOMAIN,
        vault_id,
        key_epoch_id.as_bytes(),
    ] {
        aad.extend_from_slice(&(part.len() as u64).to_le_bytes());
        aad.extend_from_slice(part);
    }
    aad
}

/// Format-level invariant, independent of mutable policy overrides.
pub fn is_glitter_db(conn: &Connection) -> StorageResult<bool> {
    let (mode, extensions, version): (String, String, u32) = conn.query_row(
        "SELECT default_tiga_mode, critical_extensions, tiga_policy_version FROM vault_meta",
        [],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )?;
    let marked = has_critical_extension(&extensions, GLITTER_EXTENSION)?;
    if marked != (mode == "glitter")
        || (marked && version != GLITTER_POLICY_VERSION)
        || (!marked && version == GLITTER_POLICY_VERSION)
    {
        return Err(StorageError::Validation(
            "unsupported Tiga policy version or inconsistent Glitter format contract".into(),
        ));
    }
    Ok(marked)
}

/// Ordinary portable clients are supported. Explicitly unknown contexts
/// fail closed; no hardware or capture capability is required.
pub fn validate_glitter_device(device: &DeviceContext) -> StorageResult<()> {
    if device.assurance < DeviceAssurance::Standard {
        return Err(StorageError::Validation(
            "Glitter requires a Standard or stronger client context".into(),
        ));
    }
    Ok(())
}

pub fn read_global_tiga_mode_db(conn: &Connection) -> StorageResult<TigaMode> {
    let s: String = conn
        .query_row("SELECT default_tiga_mode FROM vault_meta", [], |row| {
            row.get(0)
        })
        .map_err(StorageError::Database)?;

    s.parse()
        .map_err(|e| StorageError::SchemaCreation(format!("invalid global tiga_mode: {}", e)))
}

pub fn optional_integrity_tag_with_keyring<T: Serialize>(
    keyring: Option<&Keyring>,
    domain: &[u8],
    value: &T,
) -> StorageResult<Option<Vec<u8>>> {
    let Some(keyring) = keyring else {
        return Ok(None);
    };
    let encoded = serde_json::to_vec(value).map_err(|e| StorageError::Validation(e.to_string()))?;
    hmac_sha256(&keyring.integrity_subkey, &[domain, &encoded])
        .map(Some)
        .map_err(StorageError::Crypto)
}

pub fn verify_optional_integrity_tag_with_keyring<T: Serialize>(
    keyring: Option<&Keyring>,
    domain: &[u8],
    value: &T,
    stored_tag: Option<&[u8]>,
) -> StorageResult<()> {
    let Some(stored_tag) = stored_tag else {
        return Ok(());
    };
    let Some(expected_tag) = optional_integrity_tag_with_keyring(keyring, domain, value)? else {
        // Locked sync can carry a vault-key HMAC but cannot verify it until a
        // later unlocked read.
        return Ok(());
    };
    if expected_tag.as_slice() != stored_tag {
        return Err(StorageError::Validation(
            "Tiga record integrity tag mismatch".to_string(),
        ));
    }
    Ok(())
}
