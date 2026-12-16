use mdbx_sync::{
    AuthenticatedStateRootCheckpoint, SyncError, SyncResult, AUTHENTICATED_STATE_ROOT_PROFILE_V1,
};

fn build_checkpoint(generation: u64) -> SyncResult<AuthenticatedStateRootCheckpoint> {
    AuthenticatedStateRootCheckpoint::new(
        AUTHENTICATED_STATE_ROOT_PROFILE_V1.to_string(),
        generation,
        1,
        vec![0x11; 32],
        1,
        0,
        vec![0x22; 32],
    )
}

fn validate_checkpoint(root: &AuthenticatedStateRootCheckpoint) -> SyncResult<()> {
    root.validate()
}

#[test]
fn authenticated_state_root_checkpoint_methods_return_sync_result_directly() {
    let checkpoint = build_checkpoint(1).expect("valid checkpoint");
    assert!(validate_checkpoint(&checkpoint).is_ok());

    let err = build_checkpoint(0).expect_err("generation 0 must be rejected");
    assert!(matches!(err, SyncError::InvalidMessage(_)));

    let mut invalid = checkpoint;
    invalid.generation = 0;
    let err = validate_checkpoint(&invalid).expect_err("invalid checkpoint must be rejected");
    assert!(matches!(err, SyncError::InvalidMessage(_)));
}
