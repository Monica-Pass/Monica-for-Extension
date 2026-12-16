use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const CAPABILITY_AUTHENTICATED_STATE_ROOT_V1: &str = "authenticated-state-root-v1";
pub const AUTHENTICATED_STATE_ROOT_PROFILE_V1: &str = "mdbx-authenticated-state-root-v1";
pub const AUTHENTICATED_STATE_ROOT_HASH_BYTES: usize = 32;
pub const MAX_AUTHENTICATED_STATE_ROOT_PROFILE_BYTES: usize = 128;

#[derive(Debug, Error)]
pub enum SyncError {
    #[error("protocol error: {0}")]
    Protocol(String),

    #[error("serialization error: {0}")]
    Serialization(String),

    #[error("invalid message: {0}")]
    InvalidMessage(String),

    #[error("connection error: {0}")]
    Connection(String),

    #[error("version mismatch: local {local}, remote {remote}")]
    VersionMismatch { local: u32, remote: u32 },

    #[error("sync conflict: {0}")]
    Conflict(String),

    #[error("I/O error: {0}")]
    IoError(#[from] std::io::Error),

    #[error("bundle format: {0}")]
    BundleFormat(String),

    #[error("bundle integrity: {0}")]
    BundleIntegrity(String),

    #[error("resource limit exceeded for {resource}: {actual} bytes > {limit} bytes")]
    ResourceLimit {
        resource: String,
        actual: u64,
        limit: u64,
    },

    #[error("unsupported feature: {0}")]
    UnsupportedFeature(String),
}

pub type SyncResult<T> = Result<T, SyncError>;

/// Bounded root metadata whose authentication tag is verified by the storage
/// adapter with the vault integrity subkey.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct AuthenticatedStateRootCheckpoint {
    pub profile: String,
    pub generation: u64,
    pub leaf_count: u64,
    pub root_hash: Vec<u8>,
    pub latest_commit_sequence: u64,
    pub latest_delta_sequence: u64,
    pub authentication_tag: Vec<u8>,
}

impl AuthenticatedStateRootCheckpoint {
    pub fn new(
        profile: String,
        generation: u64,
        leaf_count: u64,
        root_hash: Vec<u8>,
        latest_commit_sequence: u64,
        latest_delta_sequence: u64,
        authentication_tag: Vec<u8>,
    ) -> SyncResult<Self> {
        let checkpoint = Self {
            profile,
            generation,
            leaf_count,
            root_hash,
            latest_commit_sequence,
            latest_delta_sequence,
            authentication_tag,
        };
        checkpoint.validate()?;
        Ok(checkpoint)
    }

    pub fn validate(&self) -> SyncResult<()> {
        if self.profile != AUTHENTICATED_STATE_ROOT_PROFILE_V1
            || self.profile.len() > MAX_AUTHENTICATED_STATE_ROOT_PROFILE_BYTES
        {
            return Err(SyncError::InvalidMessage(
                "unsupported authenticated state-root profile".to_string(),
            ));
        }
        if self.generation == 0 {
            return Err(SyncError::InvalidMessage(
                "authenticated state-root generation must be positive".to_string(),
            ));
        }
        if self.root_hash.len() != AUTHENTICATED_STATE_ROOT_HASH_BYTES {
            return Err(SyncError::InvalidMessage(format!(
                "authenticated state-root hash must be {AUTHENTICATED_STATE_ROOT_HASH_BYTES} bytes"
            )));
        }
        if self.authentication_tag.len() != AUTHENTICATED_STATE_ROOT_HASH_BYTES {
            return Err(SyncError::InvalidMessage(format!(
                "authenticated state-root tag must be {AUTHENTICATED_STATE_ROOT_HASH_BYTES} bytes"
            )));
        }
        Ok(())
    }
}

/// 可跨同步协议传输的 operation 元数据投影。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CommitOperationMetadata {
    pub operation_id: String,
    pub operation_kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_id: Option<String>,
    pub branch_name: String,
    pub change_summary_ct: Vec<u8>,
    pub request_hash: Vec<u8>,
    pub integrity_tag: Vec<u8>,
}

/// Commit 引用的加密对象负载。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObjectPayload {
    /// 对象类型: "project" | "entry" | "attachment"
    pub object_type: String,
    /// 对象 ID。
    pub object_id: String,
    /// 加密后的对象数据。
    pub ciphertext: Vec<u8>,
    /// 关联数据（用于 AEAD 验证）。
    pub associated_data: Vec<u8>,
}
