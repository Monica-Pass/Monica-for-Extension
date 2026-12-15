use crate::error::{StorageError, StorageResult};
use zeroize::Zeroizing;

/// Compare the authenticated values when independent writes randomized the
/// ciphertext. Keep the selected envelope, including its original key epoch.
pub(super) fn merge_ciphertext<'a>(
    base: Option<&'a [u8]>,
    local: Option<&'a [u8]>,
    incoming: Option<&'a [u8]>,
    decrypt: impl Fn(&[u8]) -> StorageResult<Vec<u8>>,
) -> StorageResult<Option<Option<&'a [u8]>>> {
    if let Some(selected) = merge_value(&base, &local, &incoming) {
        return Ok(Some(selected));
    }
    let decode = |value: Option<&[u8]>| {
        value
            .map(&decrypt)
            .transpose()
            .map(|v| v.map(Zeroizing::new))
    };
    let base_value = decode(base)?;
    let local_value = decode(local)?;
    let incoming_value = decode(incoming)?;
    if local_value == incoming_value || incoming_value == base_value {
        Ok(Some(local))
    } else if local_value == base_value {
        Ok(Some(incoming))
    } else {
        Ok(None)
    }
}

pub(super) fn merge_value<T: Clone + PartialEq>(base: &T, local: &T, incoming: &T) -> Option<T> {
    if local == incoming || incoming == base {
        Some(local.clone())
    } else if local == base && incoming != base {
        Some(incoming.clone())
    } else {
        None
    }
}

pub(super) fn bump_object_clock(clock: &str) -> String {
    let counter: u64 = serde_json::from_str::<serde_json::Value>(clock)
        .ok()
        .and_then(|value| value.get("counter")?.as_u64())
        .unwrap_or(0);
    format!(r#"{{"counter":{}}}"#, counter + 1)
}

pub(super) fn validate_payload_schema_version(value: u32) -> StorageResult<()> {
    if value == 0 {
        return Err(StorageError::Validation(
            "payload_schema_version must be greater than zero".to_string(),
        ));
    }
    Ok(())
}
