#[cfg(feature = "benchmarks")]
pub use mdbx_bench as benchmark;
pub use mdbx_storage_blobs::{blob_lifecycle, blob_replica, blob_sync_adapter, blob_transfer};
pub mod capability;
pub use mdbx_storage_core::{
    blob_store, connection, error, extension_registry, format_meta, init, integrity_root,
    key_epoch, metadata_cache, migration, object_disclosure, presentation_metadata, runtime,
    schema, schema_inspect, sync_delta, sync_state, tiga, tiga_policy, unlock,
};
pub use mdbx_storage_ops::object_metadata_disclosure;
#[cfg(feature = "derived-search-index")]
pub use mdbx_storage_recovery::search;
pub use mdbx_storage_recovery::{health_repair, recovery};
pub use mdbx_storage_snapshot::{backup, rollback_anchor, vault_content_manifest};
pub use mdbx_storage_sync::{conflict, peer_sync, sync_apply};

#[cfg(any(feature = "kdbx-import", feature = "kdbx-export"))]
pub use mdbx_kdbx as import;

pub mod repo {
    pub use mdbx_storage_core::repo::{
        attachment, branch, collection_profile, commit_ctx, entry, object_version, project,
        tombstone, AttachmentCreateRequest, AttachmentPlaintextPurpose, AttachmentRepo,
        AttachmentWriteOptions, BranchRepo, CollectionProfileRepo, CollectionProfileSpec,
        CommitChange, CommitContext, CommitOperation, EntryCreateRequest, EntryRepo,
        ObjectVersionRepo, OperationExecution, PermanentPurgeReceipt, ProjectRepo,
        TombstonePurgeBlocker, TombstonePurgeEligibility, TombstonePurgeScheduleResult,
        TombstoneRepo,
    };
    pub use mdbx_storage_ops::repo::{
        attachment_summary, collection_summary, commit_history, hash_write_operation_intent,
        history_action, history_group, object_history, object_label, object_metadata_summary,
        object_relation, object_summary, operation_coordinator, payload_migration,
        write_operation_changes, write_operation_scope, AttachmentSummaryRepo,
        CollectionSummaryRepo, CommitDiffItem, CommitHistoryItem, CommitHistoryPage,
        CommitHistoryRepo, CommitRevertResult, HistoryActionRepo,
        ObjectLabelAssignmentCreateRequest, ObjectLabelAssignmentRepo, ObjectLabelCreateRequest,
        ObjectLabelRepo, ObjectMetadataSummaryRepo, ObjectRelationCreateRequest,
        ObjectRelationRepo, ObjectSummaryRepo, OperationCoordinator, OperationCoordinatorError,
        PayloadMigrationPlanRequest, PayloadMigrationRepo, PreparedWriteOperation, WriteCommand,
        WriteOperationLimits, WriteOperationOutcome, WriteOperationRequest,
        DEFAULT_MAX_WRITE_COMMANDS, DEFAULT_MAX_WRITE_INTENT_BYTES,
        DEFAULT_MAX_WRITE_PAYLOAD_BYTES, DEFAULT_MAX_WRITE_PAYLOAD_BYTES_PER_COMMAND,
        HARD_MAX_WRITE_COMMANDS, HARD_MAX_WRITE_INTENT_BYTES, HARD_MAX_WRITE_PAYLOAD_BYTES,
        HARD_MAX_WRITE_PAYLOAD_BYTES_PER_COMMAND, MAX_ATTACHMENT_SUMMARY_CURSOR_BYTES,
        MAX_ATTACHMENT_SUMMARY_PAGE_SIZE, MAX_COLLECTION_SUMMARY_CURSOR_BYTES,
        MAX_COLLECTION_SUMMARY_PAGE_SIZE, MAX_COMMIT_DIFF_ITEMS, MAX_COMMIT_DIFF_PREVIEW_CHARS,
        MAX_OBJECT_METADATA_SUMMARY_PAGE_SIZE, MAX_OBJECT_SUMMARY_CURSOR_BYTES,
        MAX_OBJECT_SUMMARY_PAGE_SIZE,
    };
    pub use mdbx_storage_snapshot::repo::{
        snapshot, snapshot_lifecycle, snapshot_metadata, snapshot_summary, SnapshotDeleteResult,
        SnapshotDisplayMetadata, SnapshotLifecycleRepo, SnapshotMetadataRepo, SnapshotRepo,
        SnapshotRestoreResult, SnapshotStructureNode, SnapshotStructurePreview,
        SnapshotSummaryRepo, MAX_SNAPSHOT_DISPLAY_NAME_BYTES, MAX_SNAPSHOT_LIFECYCLE_TEXT_BYTES,
        MAX_SNAPSHOT_LIFECYCLE_TIMESTAMP_BYTES, MAX_SNAPSHOT_PRUNE_CANDIDATES,
        MAX_SNAPSHOT_PRUNE_KEEP_LATEST, MAX_SNAPSHOT_SUMMARY_CURSOR_BYTES,
        MAX_SNAPSHOT_SUMMARY_PAGE_SIZE, MAX_SNAPSHOT_SUMMARY_TEXT_BYTES,
        SNAPSHOT_LIFECYCLE_INTEGRITY_PROFILE,
    };
    pub use mdbx_storage_sync::repo::{
        commit_inventory, conflict, conflict_summary, sync_delta_inventory, CommitInventoryItem,
        CommitInventoryPage, CommitInventoryRepo, ConflictCreateRequest, ConflictRepo,
        ConflictSummaryRepo, SyncDeltaInventoryItem, SyncDeltaInventoryPage,
        SyncDeltaInventoryRepo, MAX_COMMIT_INVENTORY_PAGE_SIZE, MAX_COMMIT_INVENTORY_TOKEN_BYTES,
        MAX_CONFLICT_SUMMARY_CURSOR_BYTES, MAX_CONFLICT_SUMMARY_FIELDS_JSON_BYTES,
        MAX_CONFLICT_SUMMARY_FIELD_BYTES, MAX_CONFLICT_SUMMARY_FIELD_COUNT,
        MAX_CONFLICT_SUMMARY_PAGE_SIZE, MAX_SYNC_DELTA_INVENTORY_PAGE_SIZE,
        MAX_SYNC_DELTA_INVENTORY_TOKEN_BYTES,
    };
}
