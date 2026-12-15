//! Extension-only transfer policy. Inspect the engine's encrypted wire copy;
//! never edit replica storage, clocks, bindings, or the shared Android engine.
use super::*;
use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    ChaCha20Poly1305, Nonce,
};

const MAGIC: &[u8] = b"MONICA-DEVICE-REPLICA-1\0";
const MAX_WIRE: usize = 64 * 1024 * 1024;

// Only record types understood by this helper can be requested. Absence means the
// existing full-sync protocol; an empty/invalid request must never widen it.
pub(super) fn entry_types(value: Option<Value>) -> Result<Option<HashSet<String>>> {
    let Some(value) = value else {
        return Ok(None);
    };
    let values: Vec<String> =
        serde_json::from_value(value).map_err(|_| failure("nearby-invalid-request"))?;
    let allowed = [
        "login",
        "ssh-key",
        "totp",
        "steam-mafile",
        "passkey",
        "card",
        "identity",
        "document-ref",
        "billing-address",
        "payment-account",
        "note",
        "api-token",
        "folder",
        "vault-metadata",
    ];
    let count = values.len();
    let types: HashSet<_> = values.into_iter().collect();
    if count == 0 || count != types.len() || types.iter().any(|t| !allowed.contains(&t.as_str())) {
        return Err(failure("nearby-invalid-request"));
    }
    Ok(Some(types))
}

pub(super) fn apply(
    path: &Path,
    output: &Path,
    content_key: &str,
    omit: bool,
    types: Option<&HashSet<String>>,
    live_ids: Option<&HashSet<String>>,
    result: &mut Value,
) -> Result<()> {
    if fs::metadata(path)
        .map_err(|_| failure("nearby-export-read"))?
        .len()
        > (MAX_WIRE + 1024) as u64
    {
        return Err(failure("nearby-engine-invalid"));
    }
    let bytes = fs::read(path).map_err(|_| failure("nearby-export-read"))?;
    if bytes.len() < MAGIC.len() + 28 || bytes.len() > MAX_WIRE + 1024 || !bytes.starts_with(MAGIC)
    {
        return Err(failure("nearby-engine-invalid"));
    }
    let key = Zeroizing::new(
        URL_SAFE_NO_PAD
            .decode(content_key)
            .map_err(|_| failure("nearby-engine-invalid"))?,
    );
    let cipher =
        ChaCha20Poly1305::new_from_slice(&key).map_err(|_| failure("nearby-engine-invalid"))?;
    let n = MAGIC.len();
    let plain = Zeroizing::new(
        cipher
            .decrypt(
                Nonce::from_slice(&bytes[n..n + 12]),
                Payload {
                    msg: &bytes[n + 12..],
                    aad: MAGIC,
                },
            )
            .map_err(|_| failure("nearby-export-authentication"))?,
    );
    let mut wire = Secret(
        monica_lan_sync::json::from_slice(&plain).map_err(|_| failure("nearby-engine-invalid"))?,
    );
    if wire.0["version"] != 1 {
        return Err(failure("nearby-engine-invalid"));
    }
    let records = wire.0["records"]
        .as_object_mut()
        .ok_or_else(|| failure("nearby-engine-invalid"))?;
    let mut deleted = HashSet::new();
    for (id, row) in records.iter() {
        match row["deleted"].as_bool() {
            Some(true) => {
                deleted.insert(id.clone());
            }
            Some(false) => {}
            None => return Err(failure("nearby-engine-invalid")),
        }
    }
    result["deletion_count"] = json!(if types.is_some() { 0 } else { deleted.len() });
    result["deletion_policy"] = json!(if omit { "omit" } else { "include" });
    if types.is_none() && (!omit || deleted.is_empty()) {
        return Ok(());
    }
    let included_record = |id: &str, record: &Value| {
        !deleted.contains(id)
            && live_ids.is_none_or(|ids| ids.contains(id))
            && types.is_none_or(|types| {
                record["data"]["trashed"] != true
                    && record["data"]["entry_type"]
                        .as_str()
                        .is_some_and(|t| types.contains(t))
            })
    };
    if let Some(types) = types {
        // Keep whole records and their clocks intact. A link into an excluded
        // category cannot be removed from just this copy of the same revision.
        for (_, record) in records.iter().filter(|(id, r)| included_record(id, r)) {
            let data = &record["data"];
            let excluded = |target: &str| {
                records
                    .get(target)
                    .is_some_and(|r| !included_record(target, r))
            };
            for node in [data, &data["extensions"], &data["payload"]] {
                for (key, kind) in [
                    ("bound_note_entry_id", "note"),
                    ("bound_password_entry_id", "login"),
                    ("sso_ref_entry_id", "login"),
                ] {
                    if let Some(target) = node[key].as_str().filter(|t| !t.is_empty()) {
                        if !types.contains(kind) || excluded(target) {
                            return Err(failure("selection-linked"));
                        }
                    }
                }
            }
            if data["relations"]
                .as_array()
                .is_some_and(|rs| rs.iter().filter_map(|r| r["target"].as_str()).any(excluded))
            {
                return Err(failure("selection-linked"));
            }
        }
    }
    records.retain(|id, record| {
        if !included_record(id, record) {
            wipe(record);
            false
        } else {
            true
        }
    });
    let live: HashSet<_> = records.keys().cloned().collect();
    // Keep only aliases resolving to included records. Resolve chains with a
    // cache so long histories stay linear, and reject malformed/cyclic aliases.
    let aliases = wire.0["aliases"]
        .as_object_mut()
        .ok_or_else(|| failure("nearby-engine-invalid"))?;
    // An alias in a partial delta can refer to an existing item whose type
    // is not in this snapshot. Never rebind that item on partial authority.
    if types.is_some() {
        aliases.clear();
    }
    let mut included: HashMap<String, bool> = HashMap::new();
    for id in aliases.keys() {
        let mut current = id.as_str();
        let mut chain = Vec::new();
        let mut seen = HashSet::new();
        let keep = loop {
            if let Some(keep) = included.get(current) {
                break *keep;
            }
            match aliases.get(current) {
                None => break live.contains(current),
                Some(value) => {
                    if !seen.insert(current) {
                        return Err(failure("nearby-engine-invalid"));
                    }
                    chain.push(current.to_owned());
                    current = value
                        .as_str()
                        .ok_or_else(|| failure("nearby-engine-invalid"))?;
                }
            }
        };
        for id in chain {
            included.insert(id, keep);
        }
    }
    aliases.retain(|id, _| included.get(id) == Some(&true));
    let assets: HashSet<String> = wire.0["records"]
        .as_object()
        .unwrap()
        .values()
        .flat_map(|row| row["data"]["assets"].as_array().into_iter().flatten())
        .map(|asset| {
            asset["id"]
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| failure("nearby-engine-invalid"))
        })
        .collect::<Result<_>>()?;
    let plain =
        Zeroizing::new(serde_json::to_vec(&wire.0).map_err(|_| failure("nearby-engine-invalid"))?);
    let mut nonce = [0; 12];
    getrandom::getrandom(&mut nonce).map_err(|_| failure("nearby-random-unavailable"))?;
    let encrypted = cipher
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &plain,
                aad: MAGIC,
            },
        )
        .map_err(|_| failure("nearby-export-encryption"))?;
    let mut bytes = Vec::with_capacity(n + 12 + encrypted.len());
    bytes.extend_from_slice(MAGIC);
    bytes.extend_from_slice(&nonce);
    bytes.extend_from_slice(&encrypted);
    fs::write(output, bytes).map_err(|_| failure("nearby-export-write"))?;
    result["revision"] = json!(format!("incremental-{}", digest(&plain)));
    result["asset_ids"] = json!(assets);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_deleted_assets_and_alias_chains_preserving_literal_user_data() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("outgoing");
        let key = [31; 32];
        let cipher = ChaCha20Poly1305::new((&key).into());
        let plain = br#"{"version":1,"records":{"gone":{"deleted":true,"data":{"assets":[{"id":"deleted-asset"}]}},"live":{"deleted":false,"data":{"assets":[{"id":"live-asset"}],"payload":{"integer":18446744073709551615,"fraction":1.234567890123456789,"$serde_json::private::Number":"literal"}}}},"aliases":{"old-gone":"gone","chain-gone":"old-gone","old-live":"live","chain-live":"old-live"}}"#;
        let nonce = [7; 12];
        let mut sealed = MAGIC.to_vec();
        sealed.extend_from_slice(&nonce);
        sealed.extend_from_slice(
            &cipher
                .encrypt(
                    Nonce::from_slice(&nonce),
                    Payload {
                        msg: plain,
                        aad: MAGIC,
                    },
                )
                .unwrap(),
        );
        fs::write(&file, sealed).unwrap();
        let mut result = json!({});
        apply(
            &file,
            &file,
            &URL_SAFE_NO_PAD.encode(key),
            true,
            None,
            None,
            &mut result,
        )
        .unwrap();
        assert_eq!(result["deletion_count"], 1);
        assert_eq!(result["asset_ids"], json!(["live-asset"]));
        let bytes = fs::read(&file).unwrap();
        let n = MAGIC.len();
        let output = cipher
            .decrypt(
                Nonce::from_slice(&bytes[n..n + 12]),
                Payload {
                    msg: &bytes[n + 12..],
                    aad: MAGIC,
                },
            )
            .unwrap();
        let output = monica_lan_sync::json::from_slice(&output).unwrap();
        assert_eq!(output["records"].as_object().unwrap().len(), 1);
        assert_eq!(
            output["aliases"],
            json!({"old-live":"live","chain-live":"old-live"})
        );
        assert_eq!(
            output["records"]["live"]["data"],
            monica_lan_sync::json::from_slice(plain).unwrap()["records"]["live"]["data"]
        );
        assert!(apply(
            &file,
            &file,
            &URL_SAFE_NO_PAD.encode([32; 32]),
            true,
            None,
            None,
            &mut result
        )
        .is_err());
    }
}
