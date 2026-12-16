use std::collections::BTreeMap;
#[cfg(feature = "filesystem-blob-store")]
use std::io::Cursor;
#[cfg(feature = "derived-search-index")]
use std::path::{Path, PathBuf};

#[cfg(feature = "filesystem-blob-store")]
use mdbx_core::model::attachment::StorageMode;
#[cfg(feature = "derived-search-index")]
use mdbx_core::model::EntryType;
use mdbx_core::model::{
    CollectionTypeId, ExtensionCapabilityId, ObjectTypeId, RelationKindId, SnapshotKind,
    UnlockMethodType, VaultSession,
};
use mdbx_core::tiga::{
    AuthorizationOutcome, DeviceAssurance, DeviceContext, SessionAssurance, TigaOperation,
};
use mdbx_crypto::keyring::Keyring;
#[cfg(feature = "filesystem-blob-store")]
use mdbx_storage::blob_store::FileSystemBlobStore;
use mdbx_storage::connection::VaultConnection;
use mdbx_storage::error::StorageResult;
use mdbx_storage::format_meta::{
    CURRENT_SCHEMA_VERSION, FORMAT_V3, MIGRATION_SNAPSHOT_LIFECYCLE,
    MIGRATION_SYNC_STATE_EXTENSIONS,
};
use mdbx_storage::init::{initialize_vault, VaultInitParams};
use mdbx_storage::integrity_root::IntegrityRootService;
use mdbx_storage::migration::{
    inspect_migration_path, read_format_info, upgrade_path, upgrade_to_latest,
};
use mdbx_storage::recovery::{IssueSeverity, RecoveryVerifier};
#[cfg(feature = "filesystem-blob-store")]
use mdbx_storage::repo::AttachmentWriteOptions;
use mdbx_storage::repo::{
    AttachmentRepo, CollectionProfileRepo, CollectionProfileSpec, CommitChange, CommitContext,
    CommitHistoryRepo, CommitOperation, EntryRepo, ObjectLabelCreateRequest, ObjectLabelRepo,
    ObjectRelationCreateRequest, ObjectRelationRepo, OperationExecution, ProjectRepo,
    SnapshotLifecycleRepo, SnapshotRepo, TombstoneRepo,
};
#[cfg(feature = "derived-search-index")]
use mdbx_storage::search::SearchService;
use mdbx_storage::sync_apply::SyncApplyRepo;
use mdbx_storage::sync_delta::{
    collect_delta_body, NewSyncDeltaEnvelope, SyncDeltaBatchKind, SyncDeltaEnvelope,
    SyncDeltaLimits,
};
use mdbx_storage::sync_state::collect_sync_state;
#[cfg(feature = "filesystem-blob-store")]
use mdbx_storage::sync_state::{collect_sync_state_payload, decode_sync_state_payload};
use mdbx_storage::tiga::TigaService;
use mdbx_storage::tiga_policy::TigaAuthorizationContext;
use mdbx_storage::unlock::UnlockService;
use rusqlite::{params, Connection, OpenFlags};
use sha2::{Digest, Sha256};

// ---------------------------------------------------------------------------
// Migration golden fixtures + schema 17 rollback (from migration.rs)
// ---------------------------------------------------------------------------

fn assert_real_mdbx1_fixture_upgrades_and_preserves_all_record_families(
    fixture: &[u8],
    manifest_json: &str,
) {
    let manifest: serde_json::Value = serde_json::from_str(manifest_json).unwrap();
    let mut digest = Sha256::new();
    digest.update(fixture);
    assert_eq!(
        format!("{:X}", digest.finalize()),
        manifest["fixture_sha256"].as_str().unwrap()
    );
    assert_eq!(
        fixture.len(),
        manifest["fixture_bytes"].as_u64().unwrap() as usize
    );

    let path = std::env::temp_dir().join(format!(
        "mdbx1-release-golden-{}.mdbx",
        uuid::Uuid::new_v4()
    ));
    std::fs::write(&path, fixture).unwrap();

    let before = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
    let format: String = before
        .query_row("SELECT format_version FROM vault_meta", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(format, manifest["format"].as_str().unwrap());
    let before_counts: (i64, i64, i64, i64, i64) = before
        .query_row(
            "SELECT
                (SELECT COUNT(*) FROM projects),
                (SELECT COUNT(*) FROM entries),
                (SELECT COUNT(*) FROM attachments),
                (SELECT COUNT(*) FROM snapshots),
                (SELECT COUNT(*) FROM commits)",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .unwrap();
    assert_eq!(before_counts, (1, 1, 1, 1, 6));
    let before_commit_ids: Vec<String> = {
        let mut statement = before
            .prepare("SELECT commit_id FROM commits ORDER BY commit_id")
            .unwrap();
        statement
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    };
    let before_object_version_ids: Vec<(String, String, String)> = {
        let mut statement = before
            .prepare(
                "SELECT object_type, object_id, commit_id
                 FROM object_versions
                 ORDER BY object_type, object_id, commit_id",
            )
            .unwrap();
        statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    };
    drop(before);

    let plan = inspect_migration_path(&path).unwrap();
    assert!(plan.requires_upgrade);
    assert_eq!(plan.format_version.as_deref(), manifest["format"].as_str());
    assert_eq!(plan.schema_version, Some(1));
    let inspected_bytes = std::fs::read(&path).unwrap();
    let mut inspected_digest = Sha256::new();
    inspected_digest.update(&inspected_bytes);
    assert_eq!(
        format!("{:X}", inspected_digest.finalize()),
        manifest["fixture_sha256"].as_str().unwrap()
    );

    let info = upgrade_path(&path).unwrap().unwrap();
    assert_eq!(info.format_version, FORMAT_V3);
    assert_eq!(info.schema_version, CURRENT_SCHEMA_VERSION);

    let mut conn = VaultConnection::open(&path).unwrap();
    UnlockService::unlock_with_password(
        &mut conn,
        manifest["test_unlock_password"].as_str().unwrap(),
    )
    .unwrap();
    let (header_profile, header_tag): (String, Option<Vec<u8>>) = conn
        .inner()
        .query_row(
            "SELECT header_integrity_profile, header_integrity_tag FROM vault_meta",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(
        header_profile,
        mdbx_storage::schema::v16::HEADER_AUTH_HMAC_SHA256_V1_PROFILE
    );
    assert_eq!(header_tag.unwrap().len(), 32);
    let project_id = manifest["project_id"].as_str().unwrap();
    let project = ProjectRepo::get_by_id(&conn, project_id).unwrap().unwrap();
    assert_eq!(
        String::from_utf8(project.title_ct).unwrap(),
        manifest["project_title"].as_str().unwrap()
    );
    assert_eq!(project.group_id.as_deref(), Some("golden"));

    let entry_id = manifest["entry_id"].as_str().unwrap();
    let entry = EntryRepo::get_by_id(&conn, entry_id).unwrap().unwrap();
    assert_eq!(entry.project_id, project_id);
    assert_eq!(
        String::from_utf8(entry.title_ct.unwrap()).unwrap(),
        manifest["entry_title"].as_str().unwrap()
    );
    let payload: serde_json::Value = serde_json::from_slice(&entry.payload_ct).unwrap();
    assert_eq!(payload["username"], "golden-user");
    assert_eq!(payload["password"], "golden-secret");
    assert_eq!(payload["url"], "https://mdbx1.example");

    let tag_count: i64 = conn
        .inner()
        .query_row(
            "SELECT COUNT(*) FROM project_tags
             WHERE project_id = ?1 AND tag = 'golden'",
            [project_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(tag_count, 1);

    let attachment_id = manifest["attachment_id"].as_str().unwrap();
    let attachment = AttachmentRepo::get_by_id(&conn, attachment_id)
        .unwrap()
        .unwrap();
    assert_eq!(
        String::from_utf8(attachment.file_name_ct).unwrap(),
        manifest["attachment_file_name"].as_str().unwrap()
    );
    assert_eq!(
        AttachmentRepo::read_content(&conn, attachment_id).unwrap(),
        manifest["attachment_bytes"].as_str().unwrap().as_bytes()
    );
    assert!(SnapshotRepo::list_all(&conn)
        .unwrap()
        .iter()
        .any(|snapshot| snapshot.snapshot_id == manifest["snapshot_id"]));
    let legacy_lifecycle =
        SnapshotLifecycleRepo::get(&conn, manifest["snapshot_id"].as_str().unwrap())
            .unwrap()
            .unwrap();
    assert_eq!(legacy_lifecycle.kind, SnapshotKind::Manual);
    assert!(legacy_lifecycle.retention_eligible_at.is_none());
    assert_eq!(
        conn.inner()
            .query_row::<i64, _, _>("SELECT COUNT(*) FROM snapshot_lifecycle", [], |row| row
                .get(0),)
            .unwrap(),
        0
    );

    let after_counts: (i64, i64, i64, i64, i64) = conn
        .inner()
        .query_row(
            "SELECT
                (SELECT COUNT(*) FROM projects),
                (SELECT COUNT(*) FROM entries),
                (SELECT COUNT(*) FROM attachments),
                (SELECT COUNT(*) FROM snapshots),
                (SELECT COUNT(*) FROM commits)",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .unwrap();
    assert_eq!(after_counts, before_counts);
    let after_commit_ids: Vec<String> = {
        let mut statement = conn
            .inner()
            .prepare("SELECT commit_id FROM commits ORDER BY commit_id")
            .unwrap();
        statement
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    };
    assert_eq!(after_commit_ids, before_commit_ids);
    let after_object_version_ids: Vec<(String, String, String)> = {
        let mut statement = conn
            .inner()
            .prepare(
                "SELECT object_type, object_id, commit_id
                 FROM object_versions
                 ORDER BY object_type, object_id, commit_id",
            )
            .unwrap();
        statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    };
    assert_eq!(after_object_version_ids, before_object_version_ids);

    let first_info = read_format_info(conn.inner()).unwrap();
    upgrade_to_latest(conn.inner()).unwrap();
    assert_eq!(read_format_info(conn.inner()).unwrap(), first_info);
    let migration_count: i64 = conn
        .inner()
        .query_row(
            "SELECT COUNT(*) FROM schema_migrations WHERE migration_id = ?1",
            params![MIGRATION_SYNC_STATE_EXTENSIONS],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(migration_count, 1);
    let lifecycle_migration_count: i64 = conn
        .inner()
        .query_row(
            "SELECT COUNT(*) FROM schema_migrations WHERE migration_id = ?1",
            params![MIGRATION_SNAPSHOT_LIFECYCLE],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(lifecycle_migration_count, 1);

    drop(conn);
    let _ = std::fs::remove_file(&path);
    let _ = std::fs::remove_file(path.with_extension("mdbx-wal"));
    let _ = std::fs::remove_file(path.with_extension("mdbx-shm"));
}

#[test]
fn real_mdbx1_release_fixture_upgrades_and_preserves_all_record_families() {
    assert_real_mdbx1_fixture_upgrades_and_preserves_all_record_families(
        include_bytes!("../test-data/mdbx1-release-1.0.mdbx"),
        include_str!("../test-data/mdbx1-release-1.0.manifest.json"),
    );
}

#[test]
fn real_mdbx1_draft_fixture_upgrades_and_preserves_all_record_families() {
    assert_real_mdbx1_fixture_upgrades_and_preserves_all_record_families(
        include_bytes!("../test-data/mdbx1-draft-golden.mdbx"),
        include_str!("../test-data/mdbx1-draft-golden.manifest.json"),
    );
}

#[test]
fn schema17_validation_failure_rolls_back_marker_and_migration_rows() {
    let conn = VaultConnection::open_in_memory().unwrap();
    initialize_vault(
        &conn,
        &VaultInitParams {
            device_id: "migration-rollback-device".to_string(),
            ..Default::default()
        },
    )
    .unwrap();
    let snapshot = SnapshotRepo::create_snapshot(
        &conn,
        &CommitContext::new("migration-rollback-device".to_string()),
    )
    .unwrap();
    conn.inner()
        .execute(
            "INSERT INTO snapshot_lifecycle
                (snapshot_id, snapshot_kind, retention_eligible_at,
                 integrity_profile, integrity_tag)
             VALUES (?1, 'manual', NULL, 'hmac-sha256-v1', ?2)",
            params![snapshot.snapshot_id, vec![0_u8; 32]],
        )
        .unwrap();
    conn.inner()
        .execute(
            "UPDATE snapshot_lifecycle
             SET integrity_profile = 'tampered-profile'",
            [],
        )
        .unwrap();
    conn.inner()
        .execute(
            "UPDATE vault_meta SET format_version = 'MDBX-2', schema_version = 16",
            [],
        )
        .unwrap();
    let before_migrations: i64 = conn
        .inner()
        .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .unwrap();

    let error = upgrade_to_latest(conn.inner()).unwrap_err();
    assert!(error
        .to_string()
        .contains("snapshot_lifecycle contains invalid"));
    assert_eq!(
        conn.inner()
            .query_row::<i64, _, _>("SELECT schema_version FROM vault_meta", [], |row| {
                row.get(0)
            })
            .unwrap(),
        16
    );
    assert_eq!(
        conn.inner()
            .query_row::<i64, _, _>("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap(),
        before_migrations
    );
    let profile: String = conn
        .inner()
        .query_row(
            "SELECT integrity_profile FROM snapshot_lifecycle LIMIT 1",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(profile, "tampered-profile");
}

// ---------------------------------------------------------------------------
// Collection profile cross-layer checks (from repo/collection_profile.rs)
// ---------------------------------------------------------------------------

fn setup_collection_profile() -> (VaultConnection, CommitContext, String) {
    let mut conn = VaultConnection::open_in_memory().unwrap();
    initialize_vault(&conn, &VaultInitParams::default()).unwrap();
    conn.set_extension_capabilities([ExtensionCapabilityId::new("com.monica.mail.store").unwrap()]);
    let ctx = CommitContext::new("device-1".to_string());
    let project = ProjectRepo::create(&conn, &ctx, "Mail", None, None).unwrap();
    (conn, ctx, project.project_id)
}

fn collection_profile_spec(collection_id: &str) -> CollectionProfileSpec {
    CollectionProfileSpec {
        collection_id: collection_id.to_string(),
        collection_type_id: CollectionTypeId::new("com.monica.mail").unwrap(),
        payload: br#"{"account":"primary"}"#.to_vec(),
        payload_schema_version: 1,
        allowed_object_type_ids: vec![ObjectTypeId::custom("com.monica.mail.message").unwrap()],
        required_capability_ids: vec![ExtensionCapabilityId::new("com.monica.mail.store").unwrap()],
    }
}

#[test]
fn health_check_reports_invalid_collection_profile_metadata() {
    let (conn, ctx, collection_id) = setup_collection_profile();
    CollectionProfileRepo::set(&conn, &ctx, collection_profile_spec(&collection_id)).unwrap();
    conn.inner()
        .execute(
            "UPDATE collection_profiles SET collection_type_id = 'Mail' WHERE project_id = ?1",
            params![collection_id],
        )
        .unwrap();

    let issues = RecoveryVerifier::check_collection_profiles(&conn).unwrap();
    assert_eq!(issues.len(), 1);
    assert_eq!(issues[0].category, "collection-profiles");
}

#[test]
fn encrypted_profile_tampering_is_rejected_and_reported() {
    let mut conn = VaultConnection::open_in_memory().unwrap();
    initialize_vault(&conn, &VaultInitParams::default()).unwrap();
    conn.attach_keyring(Keyring::from_vault_key(&[7_u8; 32], b"collection-profile-test").unwrap());
    conn.set_extension_capabilities([ExtensionCapabilityId::new("com.monica.mail.store").unwrap()]);
    let ctx = CommitContext::new("device-1".to_string());
    let project = ProjectRepo::create(&conn, &ctx, "Mail", None, None).unwrap();
    CollectionProfileRepo::set(&conn, &ctx, collection_profile_spec(&project.project_id)).unwrap();
    conn.inner()
        .execute(
            "UPDATE collection_profiles SET payload_ct = ?2 WHERE project_id = ?1",
            params![&project.project_id, b"invalid-ciphertext".as_slice()],
        )
        .unwrap();

    assert!(CollectionProfileRepo::get_by_collection_id(&conn, &project.project_id).is_err());
    let issues = RecoveryVerifier::check_collection_profiles(&conn).unwrap();
    assert_eq!(issues.len(), 1);
    assert!(issues[0].description.contains("invalid"));
}

#[test]
fn missing_adapter_blocks_collection_metadata_relations_and_attachments() {
    let (mut conn, ctx, collection_id) = setup_collection_profile();
    CollectionProfileRepo::set(&conn, &ctx, collection_profile_spec(&collection_id)).unwrap();
    let first = EntryRepo::create(
        &conn,
        &ctx,
        &collection_id,
        ObjectTypeId::custom("com.monica.mail.message").unwrap(),
        Some("First"),
        &serde_json::json!({}),
    )
    .unwrap();
    let second = EntryRepo::create(
        &conn,
        &ctx,
        &collection_id,
        ObjectTypeId::custom("com.monica.mail.message").unwrap(),
        Some("Second"),
        &serde_json::json!({}),
    )
    .unwrap();
    conn.set_extension_capabilities([]);

    assert!(ObjectRelationRepo::create(
        &conn,
        &ctx,
        ObjectRelationCreateRequest::new(
            &first.entry_id,
            &second.entry_id,
            RelationKindId::new("com.monica.mail.reply-to").unwrap(),
            serde_json::json!({}),
        ),
    )
    .is_err());
    assert!(ObjectLabelRepo::create(
        &conn,
        &ctx,
        ObjectLabelCreateRequest::new(&collection_id, "Inbox", serde_json::json!({})),
    )
    .is_err());
    assert!(AttachmentRepo::add(
        &conn,
        &ctx,
        &collection_id,
        Some(&first.entry_id),
        "message.eml",
        Some("message/rfc822"),
        "hash",
        0,
    )
    .is_err());
    assert!(ProjectRepo::soft_delete(&conn, &ctx, &collection_id).is_err());
}

// ---------------------------------------------------------------------------
// Commit context + commit history checks (from repo/commit_ctx.rs)
// ---------------------------------------------------------------------------

fn initialized_commit_ctx() -> (VaultConnection, CommitContext) {
    let conn = VaultConnection::open_in_memory().unwrap();
    initialize_vault(
        &conn,
        &VaultInitParams {
            device_id: "device-a".to_string(),
            ..Default::default()
        },
    )
    .unwrap();
    (conn, CommitContext::new("device-a".to_string()))
}

fn sample_commit_operation(id: &str) -> CommitOperation {
    CommitOperation::new(
        id,
        "batch-move",
        "main",
        "change",
        "entry",
        vec![
            CommitChange {
                object_type: "entry".to_string(),
                object_id: "entry-1".to_string(),
                action: "move".to_string(),
                fields: vec!["project_id".to_string()],
            },
            CommitChange {
                object_type: "entry".to_string(),
                object_id: "entry-2".to_string(),
                action: "move".to_string(),
                fields: vec!["project_id".to_string()],
            },
        ],
    )
    .with_message("Move two entries")
}

#[test]
fn batch_delete_finalizes_once_with_all_parent_clocks() {
    let (conn, ctx) = initialized_commit_ctx();
    let other = CommitContext::new("device-b".to_string());
    let projects = [
        ProjectRepo::create(&conn, &ctx, "A", None, None).unwrap(),
        ProjectRepo::create(&conn, &other, "B", None, None).unwrap(),
        ProjectRepo::create(&conn, &other, "C", None, None).unwrap(),
    ];
    conn.inner()
        .execute_batch(
            "CREATE TEMP TABLE rewrites(id TEXT);
             CREATE TEMP TRIGGER count_rewrites AFTER UPDATE ON commits
             BEGIN INSERT INTO rewrites VALUES(NEW.commit_id); END;",
        )
        .unwrap();
    let request = CommitOperation::new(
        "delete-group",
        "bulk-delete",
        "main",
        "change",
        "project",
        Vec::new(),
    );
    let result = ctx
        .run_operation(&conn, request.clone(), |scoped| {
            for project in &projects {
                ProjectRepo::soft_delete(&conn, scoped, &project.project_id)?;
            }
            Ok(())
        })
        .unwrap();
    let OperationExecution::Applied { commit_id, .. } = result else {
        panic!("expected new commit")
    };
    let history = CommitHistoryRepo::get(&conn, &commit_id).unwrap().unwrap();
    assert_eq!(history.changes.len(), projects.len());
    for project in projects {
        assert!(history.parent_ids.contains(&project.head_commit_id));
    }
    let counts: (i64, i64) = conn
        .inner()
        .query_row(
            "SELECT (SELECT COUNT(*) FROM rewrites), COUNT(*) FROM tombstones t
             JOIN commits c ON c.commit_id = t.delete_commit_id
             WHERE c.commit_id = ?1 AND t.delete_clock = c.vector_clock
               AND json_extract(c.vector_clock, '$.device-b') >= 2",
            params![commit_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(counts, (1, 3));
    let retry = ctx
        .run_operation(&conn, request, |_| -> StorageResult<()> {
            panic!("unexpected replay")
        })
        .unwrap();
    assert_eq!(retry, OperationExecution::AlreadyCommitted { commit_id });
}

#[test]
fn legacy_name_only_operation_remains_verifiable_and_retryable() {
    let (conn, ctx) = initialized_commit_ctx();
    let request = sample_commit_operation("legacy-name-only-operation");
    let commit_id = ctx.create_operation_commit(&conn, &request).unwrap();
    let (change_summary_ct, created_at): (Vec<u8>, String) = conn
        .inner()
        .query_row(
            "SELECT o.change_summary_ct, o.created_at
             FROM commit_operations o WHERE o.commit_id = ?1",
            params![commit_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    let request_hash = CommitContext::operation_request_hash_for_test(&request).unwrap();
    let integrity_tag = CommitContext::operation_integrity_for_test(
        &conn,
        &request,
        &commit_id,
        &change_summary_ct,
        &request_hash,
        &created_at,
    )
    .unwrap();
    conn.inner()
        .execute(
            "UPDATE commit_operations
             SET branch_id = NULL, request_hash = ?1, integrity_tag = ?2
             WHERE commit_id = ?3",
            params![request_hash, integrity_tag, commit_id],
        )
        .unwrap();

    let history = CommitHistoryRepo::get(&conn, &commit_id).unwrap().unwrap();
    let retry = ctx.create_operation_commit(&conn, &request).unwrap();

    assert_eq!(history.branch_id, None);
    assert_eq!(history.branch_name.as_deref(), Some("main"));
    assert_eq!(retry, commit_id);
}

// ---------------------------------------------------------------------------
// Tombstone purge + recovery + snapshot restore (from repo/tombstone.rs)
// ---------------------------------------------------------------------------

fn setup_tombstone_with_keyring(context: &[u8]) -> (VaultConnection, CommitContext, String) {
    let mut conn = VaultConnection::open_in_memory().unwrap();
    let params = VaultInitParams {
        device_id: "test-device".to_string(),
        ..VaultInitParams::default()
    };
    initialize_vault(&conn, &params).unwrap();
    conn.attach_keyring(Keyring::from_vault_key(&[7_u8; 32], context).unwrap());
    let ctx = CommitContext::new("test-device".to_string());
    let project = ProjectRepo::create(&conn, &ctx, "Tombstone Project", None, None).unwrap();
    (conn, ctx, project.project_id)
}

fn administrative_session(now: i64) -> VaultSession {
    VaultSession {
        session_id: "purge-admin-session".to_string(),
        unlock_method: UnlockMethodType::Password,
        created_at: chrono::DateTime::from_timestamp(now, 0)
            .unwrap()
            .to_rfc3339(),
        assurance: SessionAssurance::from_unlock_method(UnlockMethodType::Password, now),
    }
}

fn administrative_device() -> DeviceContext {
    DeviceContext {
        device_id: Some("test-device".to_string()),
        assurance: DeviceAssurance::Standard,
        secure_clipboard_available: false,
        screen_capture_protection_available: false,
        secure_temp_files_available: true,
    }
}

fn unix_time(value: &str) -> i64 {
    chrono::DateTime::parse_from_rfc3339(value)
        .unwrap()
        .timestamp()
}

#[test]
fn authorized_tombstone_purge_is_atomic_audited_and_idempotent() {
    let (conn, ctx, project_id) = setup_tombstone_with_keyring(b"purge-test");
    ProjectRepo::soft_delete(&conn, &ctx, &project_id).unwrap();
    let tombstone = TombstoneRepo::find_by_target(&conn, &project_id)
        .unwrap()
        .unwrap();
    let now = unix_time("2031-01-01T00:00:00Z");
    let session = administrative_session(now);
    let device = administrative_device();
    let context = TigaAuthorizationContext {
        session: Some(&session),
        device: &device,
        now_unix_secs: now,
    };
    TombstoneRepo::schedule_purge_authorized(
        &conn,
        &ctx,
        &tombstone.tombstone_id,
        "2030-01-01T00:00:00Z",
        context,
    )
    .unwrap();

    let (receipt, decision) =
        TombstoneRepo::purge_authorized(&conn, &ctx, &tombstone.tombstone_id, context).unwrap();
    assert_eq!(decision.outcome, AuthorizationOutcome::Allow);
    assert_eq!(receipt.target_object_id, project_id);
    receipt.verify_integrity(&conn).unwrap();
    assert!(ProjectRepo::get_by_id(&conn, &receipt.target_object_id)
        .unwrap()
        .is_none());
    assert!(
        TombstoneRepo::find_by_target(&conn, &receipt.target_object_id)
            .unwrap()
            .is_none()
    );
    let version_count: i64 = conn
        .inner()
        .query_row(
            "SELECT COUNT(*) FROM object_versions
             WHERE object_type = 'project' AND object_id = ?1",
            params![receipt.target_object_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(version_count, 0);
    let acknowledgement_count: i64 = conn
        .inner()
        .query_row(
            "SELECT COUNT(*) FROM tombstone_acknowledgements WHERE tombstone_id = ?1",
            params![receipt.tombstone_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(acknowledgement_count, 0);
    let reuse_error =
        ProjectRepo::create_with_id(&conn, &ctx, &receipt.target_object_id, "Reused", None, None)
            .unwrap_err();
    assert!(reuse_error.to_string().contains("permanent purge receipt"));
    let commit_count: i64 = conn
        .inner()
        .query_row("SELECT COUNT(*) FROM commits", [], |row| row.get(0))
        .unwrap();

    let (retry, _) =
        TombstoneRepo::purge_authorized(&conn, &ctx, &receipt.tombstone_id, context).unwrap();
    assert_eq!(retry.purge_id, receipt.purge_id);
    let retry_commit_count: i64 = conn
        .inner()
        .query_row("SELECT COUNT(*) FROM commits", [], |row| row.get(0))
        .unwrap();
    assert_eq!(retry_commit_count, commit_count);
    let events = TigaService::list_security_audit_events(&conn, 20).unwrap();
    assert!(events.iter().any(|event| {
        event.operation == TigaOperation::PurgeDeletedObject
            && event.commit_id.as_deref() == Some(receipt.purge_commit_id.as_str())
    }));
    assert!(RecoveryVerifier::check_purge_receipts(&conn)
        .unwrap()
        .is_empty());
    conn.inner()
        .execute(
            "UPDATE purge_receipts SET integrity_tag = X'00' WHERE purge_id = ?1",
            params![receipt.purge_id],
        )
        .unwrap();
    assert!(RecoveryVerifier::check_purge_receipts(&conn)
        .unwrap()
        .iter()
        .any(|issue| issue.severity == IssueSeverity::Critical));
}

#[test]
fn purge_receipt_prevents_snapshot_restore_from_reintroducing_object() {
    let (conn, ctx, project_id) = setup_tombstone_with_keyring(b"purge-snapshot");
    let snapshot = SnapshotRepo::create_snapshot(&conn, &ctx).unwrap();
    ProjectRepo::soft_delete(&conn, &ctx, &project_id).unwrap();
    let tombstone = TombstoneRepo::find_by_target(&conn, &project_id)
        .unwrap()
        .unwrap();
    let now = unix_time("2031-01-01T00:00:00Z");
    let session = administrative_session(now);
    let device = administrative_device();
    let context = TigaAuthorizationContext {
        session: Some(&session),
        device: &device,
        now_unix_secs: now,
    };
    TombstoneRepo::schedule_purge_authorized(
        &conn,
        &ctx,
        &tombstone.tombstone_id,
        "2030-01-01T00:00:00Z",
        context,
    )
    .unwrap();
    TombstoneRepo::purge_authorized(&conn, &ctx, &tombstone.tombstone_id, context).unwrap();

    SnapshotRepo::restore_snapshot_authorized(&conn, &ctx, &snapshot.snapshot_id, context).unwrap();
    assert!(ProjectRepo::get_by_id(&conn, &project_id)
        .unwrap()
        .is_none());
    assert!(
        TombstoneRepo::find_purge_receipt_by_target(&conn, "project", &project_id)
            .unwrap()
            .is_some()
    );
}

// ---------------------------------------------------------------------------
// Sync state cross-layer tests (from sync_state.rs)
// ---------------------------------------------------------------------------

#[cfg(feature = "derived-search-index")]
#[test]
fn collect_sync_state_includes_empty_project_tag_sets() {
    let conn = VaultConnection::open_in_memory().unwrap();
    initialize_vault(&conn, &VaultInitParams::default()).unwrap();
    let ctx = CommitContext::new("test-device".to_string());
    let tagged = ProjectRepo::create(&conn, &ctx, "Tagged", None, None).unwrap();
    let empty = ProjectRepo::create(&conn, &ctx, "Empty", None, None).unwrap();
    SearchService::add_tag(&conn, &tagged.project_id, "work").unwrap();

    let state = collect_sync_state(&conn).unwrap();
    let tag_sets = state.project_tags.unwrap();
    let tagged_tags = tag_sets
        .iter()
        .find(|row| row.project_id == tagged.project_id)
        .unwrap();
    let empty_tags = tag_sets
        .iter()
        .find(|row| row.project_id == empty.project_id)
        .unwrap();

    assert_eq!(tagged_tags.tags, vec!["work".to_string()]);
    assert!(empty_tags.tags.is_empty());
}

#[test]
fn sync_state_excludes_local_snapshot_lifecycle_metadata() {
    let mut conn = VaultConnection::open_in_memory().unwrap();
    initialize_vault(&conn, &VaultInitParams::default()).unwrap();
    let ctx = CommitContext::new("test-device".to_string());
    UnlockService::setup_password(&mut conn, "sync snapshot lifecycle password").unwrap();
    let eligible_at = (chrono::Utc::now() + chrono::Duration::hours(1)).to_rfc3339();
    let snapshot = SnapshotRepo::create_automatic_snapshot(&conn, &ctx, &eligible_at).unwrap();

    let lifecycle_count: i64 = conn
        .inner()
        .query_row(
            "SELECT COUNT(*) FROM snapshot_lifecycle WHERE snapshot_id = ?1",
            [&snapshot.snapshot_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(lifecycle_count, 1);

    let state = collect_sync_state(&conn).unwrap();
    let encoded = serde_json::to_value(&state).unwrap();
    let object = encoded.as_object().unwrap();
    assert!(!object.contains_key("snapshot_lifecycle"));
    assert!(!object.contains_key("snapshots"));
}

// ---------------------------------------------------------------------------
// Integrity root + SyncApplyRepo (from integrity_root.rs)
// ---------------------------------------------------------------------------

#[test]
fn received_batch_without_row_changes_advances_anchor_once() {
    let mut conn = VaultConnection::open_in_memory().unwrap();
    initialize_vault(
        &conn,
        &VaultInitParams {
            device_id: "root-device".to_string(),
            ..Default::default()
        },
    )
    .unwrap();
    UnlockService::setup_password(&mut conn, "root-integrity-password").unwrap();
    IntegrityRootService::enable(&conn).unwrap();
    let before = IntegrityRootService::verify(&conn).unwrap();
    let ctx = CommitContext::new("receiver".into());
    let body = collect_delta_body(&conn, &BTreeMap::new()).unwrap();
    let envelope = SyncDeltaEnvelope::new(
        &conn,
        NewSyncDeltaEnvelope {
            batch_id: "empty-auxiliary".into(),
            batch_kind: SyncDeltaBatchKind::Auxiliary,
            commit_ids: vec![],
            logical_row_count: 0,
            payload: serde_json::to_vec(&body).unwrap(),
            created_at: chrono::Utc::now().to_rfc3339(),
        },
        SyncDeltaLimits::default(),
    )
    .unwrap();
    for _ in 0..2 {
        SyncApplyRepo::apply_auxiliary_delta(&conn, &ctx, &envelope).unwrap();
        let after = IntegrityRootService::verify(&conn).unwrap();
        assert_eq!(after.latest_delta_seq, before.latest_delta_seq + 1);
        assert_eq!(after.generation, before.generation + 1);
        assert_eq!(after.root_hash, before.root_hash);
    }
}

// ---------------------------------------------------------------------------
// Attachment external references + snapshot (from repo/attachment.rs)
// ---------------------------------------------------------------------------

#[cfg(feature = "filesystem-blob-store")]
#[test]
fn external_references_survive_snapshot_and_sync_state_serialization() {
    let mut conn = VaultConnection::open_in_memory().unwrap();
    initialize_vault(&conn, &VaultInitParams::default()).unwrap();
    conn.attach_keyring(Keyring::from_vault_key(&[9u8; 32], b"attachment-test-vault").unwrap());
    let ctx = CommitContext::new("test-device".to_string());
    let project = ProjectRepo::create(&conn, &ctx, "Attachments", None, None).unwrap();
    let directory = tempfile::tempdir().unwrap();
    let store = FileSystemBlobStore::new(directory.path());
    let data = b"snapshot and synchronization keep encrypted references".repeat(4);
    let att = AttachmentRepo::add(
        &conn,
        &ctx,
        &project.project_id,
        None,
        "portable-external.bin",
        None,
        "",
        data.len() as u64,
    )
    .unwrap();
    let mut reader = Cursor::new(&data);
    AttachmentRepo::write_external_content_from_reader_with_options(
        &conn,
        &ctx,
        &att.attachment_id,
        &mut reader,
        AttachmentWriteOptions::exact(48, data.len() as u64),
        &store,
    )
    .unwrap();

    let payload = collect_sync_state_payload(&conn).unwrap();
    let state = decode_sync_state_payload(&payload).unwrap().unwrap();
    let synced_attachment = state
        .attachments
        .iter()
        .find(|row| row.attachment_id == att.attachment_id)
        .unwrap();
    assert_eq!(synced_attachment.storage_mode, "external-hash-ref");
    let synced_chunks: Vec<_> = state
        .attachment_chunks
        .iter()
        .filter(|row| row.attachment_id == att.attachment_id)
        .collect();
    assert!(!synced_chunks.is_empty());
    assert!(synced_chunks
        .iter()
        .all(|row| row.chunk_ct.is_none() && row.external_uri_ct.is_some()));

    let snapshot = SnapshotRepo::create_snapshot(&conn, &ctx).unwrap();
    AttachmentRepo::write_inline_content(&conn, &ctx, &att.attachment_id, b"replacement").unwrap();
    SnapshotRepo::restore_snapshot(&conn, &ctx, &snapshot.snapshot_id).unwrap();

    let restored = AttachmentRepo::get_by_id(&conn, &att.attachment_id)
        .unwrap()
        .unwrap();
    assert_eq!(restored.storage_mode, StorageMode::ExternalHashRef);
    assert_eq!(
        AttachmentRepo::read_content_with_blob_store(&conn, &att.attachment_id, &store).unwrap(),
        data
    );
}

// ---------------------------------------------------------------------------
// Sync apply + SearchService (from sync_apply.rs)
// ---------------------------------------------------------------------------

#[cfg(feature = "derived-search-index")]
fn temp_vault_path(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!("mdbx-cross-{label}-{}.db", uuid::Uuid::new_v4()))
}

#[cfg(feature = "derived-search-index")]
fn remove_vault_files(path: &Path) {
    let _ = std::fs::remove_file(path);
    let _ = std::fs::remove_file(format!("{}-wal", path.display()));
    let _ = std::fs::remove_file(format!("{}-shm", path.display()));
}

#[cfg(feature = "derived-search-index")]
#[test]
fn concurrent_tag_edits_keep_additions_and_respect_removals() {
    use mdbx_storage::peer_sync::PeerSyncService;
    use mdbx_sync::message::CommitBatch;

    let source_path = temp_vault_path("merge-tags-source");
    let target_path = temp_vault_path("merge-tags-target");
    let id;
    {
        let source = VaultConnection::create(&source_path).unwrap();
        initialize_vault(
            &source,
            &VaultInitParams {
                vault_id: Some("merge-tags-vault".to_string()),
                device_id: "device-a".to_string(),
                ..Default::default()
            },
        )
        .unwrap();
        let source_ctx = CommitContext::new("device-a".to_string());
        let project = ProjectRepo::create(&source, &source_ctx, "P", Some("base"), None).unwrap();
        id = project.project_id;
        source
            .inner()
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .unwrap();
    }
    std::fs::copy(&source_path, &target_path).unwrap();

    let source = VaultConnection::open(&source_path).unwrap();
    let target = VaultConnection::open(&target_path).unwrap();
    let a = CommitContext::new("device-a".into());
    let b = CommitContext::new("device-b".into());
    let export = |conn, device| {
        let bundle = PeerSyncService::export_complete_bundle(conn, device).unwrap();
        CommitBatch::new(bundle.commits, 0, true)
    };
    SearchService::add_tag_tracked(&source, &a, &id, "old").unwrap();
    let old = export(&source, "device-a");
    SyncApplyRepo::apply_batch(&target, &b, &old).unwrap();
    assert_eq!(SearchService::list_tags(&target, &id).unwrap(), ["old"]);
    SearchService::add_tag_tracked(&source, &a, &id, "remote").unwrap();
    SearchService::set_tags_tracked(&target, &b, &id, &["local".into()]).unwrap();
    let remote = export(&source, "device-a");
    SyncApplyRepo::apply_batch(&target, &b, &remote).unwrap();
    assert_eq!(
        SearchService::list_tags(&target, &id).unwrap(),
        ["local", "remote"]
    );
    SyncApplyRepo::apply_batch(&target, &b, &old).unwrap();
    assert_eq!(
        SearchService::list_tags(&target, &id).unwrap(),
        ["local", "remote"]
    );
    SyncApplyRepo::apply_batch(&source, &a, &export(&target, "device-b")).unwrap();
    assert_eq!(
        SearchService::list_tags(&source, &id).unwrap(),
        ["local", "remote"]
    );
    drop((source, target));
    remove_vault_files(&source_path);
    remove_vault_files(&target_path);
}

// ---------------------------------------------------------------------------
// Snapshot restore + SearchService (from repo/snapshot.rs)
// ---------------------------------------------------------------------------

#[cfg(feature = "derived-search-index")]
#[test]
fn restore_reinstates_exact_active_set_tags_and_causal_heads() {
    let conn = VaultConnection::open_in_memory().unwrap();
    initialize_vault(&conn, &VaultInitParams::default()).unwrap();
    let ctx = CommitContext::new("test-device".to_string());
    let original = ProjectRepo::create(&conn, &ctx, "Original", None, None).unwrap();
    SearchService::set_tags_tracked(
        &conn,
        &ctx,
        &original.project_id,
        &["snapshot-tag".to_string()],
    )
    .unwrap();
    let snapshot = SnapshotRepo::create_snapshot(&conn, &ctx).unwrap();

    SearchService::set_tags_tracked(
        &conn,
        &ctx,
        &original.project_id,
        &["later-tag".to_string()],
    )
    .unwrap();
    let later_project = ProjectRepo::create(&conn, &ctx, "Later", None, None).unwrap();
    let later_entry = EntryRepo::create(
        &conn,
        &ctx,
        &later_project.project_id,
        EntryType::Login,
        Some("Later login"),
        &serde_json::json!({"username": "alice", "password": "s3cret"}),
    )
    .unwrap();
    let later_attachment = AttachmentRepo::add(
        &conn,
        &ctx,
        &later_project.project_id,
        Some(&later_entry.entry_id),
        "later.bin",
        None,
        "",
        0,
    )
    .unwrap();

    SnapshotRepo::restore_snapshot(&conn, &ctx, &snapshot.snapshot_id).unwrap();

    assert_eq!(ProjectRepo::list_all(&conn).unwrap().len(), 1);
    assert_eq!(ProjectRepo::list_deleted(&conn).unwrap().len(), 1);
    assert!(
        EntryRepo::get_by_id(&conn, &later_entry.entry_id)
            .unwrap()
            .unwrap()
            .deleted
    );
    assert!(
        AttachmentRepo::get_by_id(&conn, &later_attachment.attachment_id)
            .unwrap()
            .unwrap()
            .deleted
    );
    assert_eq!(
        SearchService::list_tags(&conn, &original.project_id).unwrap(),
        vec!["snapshot-tag".to_string()]
    );

    let restore_head: String = conn
        .inner()
        .query_row(
            "SELECT head_commit_id FROM branches WHERE branch_name = 'main'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    for (object_type, object_id) in [
        ("project", original.project_id.as_str()),
        ("project", later_project.project_id.as_str()),
        ("entry", later_entry.entry_id.as_str()),
        ("attachment", later_attachment.attachment_id.as_str()),
    ] {
        let count: i64 = conn
            .inner()
            .query_row(
                "SELECT COUNT(*) FROM object_versions
                 WHERE object_type = ?1 AND object_id = ?2 AND commit_id = ?3",
                params![object_type, object_id, restore_head],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            count, 1,
            "missing restore version for {object_type}:{object_id}"
        );
    }
}
