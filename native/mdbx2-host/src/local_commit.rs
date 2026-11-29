//! Ordinary local saves use a separate, versioned recovery protocol. Older
//! hosts reject the method and never parse or rewrite these receipts.
use super::*;

const MAX_BYTES: u64 = 8 * 1024 * 1024;
const MAX_RECEIPTS: usize = 8192;
const MAX_PENDING: usize = 2048;

#[derive(Clone, Copy)]
pub(super) enum Action { Execute, Query, Stop }

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Receipt {
    epoch: String,
    vault_handle: String,
    vault_id: String,
    scope: String,
    semantic_sha256: String,
    operation_id: String,
    outcome: String,
    acknowledged: bool,
    result: Option<Value>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct State {
    version: u32,
    identity: String,
    epoch: String,
    revision: u64,
    receipts: Vec<Receipt>,
}

fn failure() -> RpcFailure {
    RpcFailure::storage("Local write recovery state is unavailable; original intent is retained.")
}

fn path(root: &Path, slot: u64) -> PathBuf {
    root.join("operations").join(format!("local-writes-v1.{slot}.json"))
}

// A damaged/unknown slot is never interpreted as an empty receipt inventory.
// Keeping both slots also preserves the previous prepared state on failed I/O.
fn load(root: &Path) -> Result<State, RpcFailure> {
    load_mode(root, true)
}

// Recovery inspection cannot finish initialization, repair a marker or rotate
// receipts. A query observes only an already valid, durable inventory.
fn load_mode(root: &Path, repair_pristine: bool) -> Result<State, RpcFailure> {
    let identity = read_bounded(&root.join("local-writes-v1.identity"), 128).map_err(|_| failure())?;
    let epoch = String::from_utf8(identity).map_err(|_| failure())?;
    if canonical_uuid(&epoch).is_none() { return Err(failure()); }
    let dual = root.join("local-writes-v1.dual");
    if dual.exists() && (read_bounded(&dual, 1).map_err(|_| failure())? != b"1"
        || !path(root, 0).exists() || !path(root, 1).exists()) { return Err(failure()); }
    let mut states = Vec::new();
    for slot in [0, 1] {
        let file = path(root, slot);
        if !file.exists() { continue; }
        let bytes = read_bounded(&file, MAX_BYTES).map_err(|_| failure())?;
        let state: State = serde_json::from_slice(&bytes).map_err(|_| failure())?;
        let mut scopes = HashSet::new();
        if state.version != 1 || state.identity != epoch || canonical_uuid(&state.epoch).is_none() || state.revision % 2 != slot || state.receipts.len() > MAX_RECEIPTS
            || state.receipts.iter().any(|r| canonical_uuid(&r.epoch).is_none() || !valid_sha256(&r.scope) || !valid_sha256(&r.semantic_sha256)
                || canonical_uuid(&r.operation_id).is_none() || canonical_uuid(&r.vault_handle).is_none()
                || canonical_uuid(&r.vault_id).is_none()
                || !["prepared", "committed", "rejected", "unchanged"].contains(&r.outcome.as_str())
                || !scopes.insert((r.vault_id.clone(), r.epoch.clone(), r.scope.clone()))) { return Err(failure()); }
        states.push(state);
    }
    if states.len() == 1 && states[0].revision != 1 { return Err(failure()); }
    if states.len() == 2 && !dual.exists() {
        if !repair_pristine || !pristine_pair(&states) { return Err(failure()); }
        atomic_write(&dual, b"1")?;
    }
    states.into_iter().max_by_key(|s| s.revision).ok_or_else(failure)
}

fn pristine_pair(states: &[State]) -> bool {
    states.len() == 2 && states.iter().all(|s| s.version == 1 && s.receipts.is_empty())
        && states[0].revision == 0 && states[1].revision == 1
        && states[0].identity == states[1].identity && states[0].epoch == states[1].epoch
}

fn gate(root: &Path) -> Result<File, RpcFailure> {
    gate_mode(root, true)
}

fn gate_mode(root: &Path, create: bool) -> Result<File, RpcFailure> {
    let file = OpenOptions::new().read(true).write(true).create(create).truncate(false)
        .open(root.join("local-writes-v1.lock")).map_err(|_| failure())?;
    #[cfg(not(target_os = "emscripten"))]
    {
        use fs2::FileExt;
        file.try_lock_exclusive().map_err(|_| RpcFailure::new("local-write-busy", "Another local writer is active; retry the same intent.", true))?;
    }
    Ok(file)
}

pub(super) fn capabilities(runtime: &HostRuntime, params: Value) -> Result<Value, RpcFailure> {
    let mut params = take_object(params, "Local capability params must be an object.")?;
    let handle = take_uuid(&mut params, "vaultHandle")?;
    reject_unknown(params)?;
    let vault = runtime.require_open_vault(&handle)?;
    let _gate = gate(&runtime.root)?;
    let marker = runtime.root.join("local-writes-v1.identity");
    if !marker.exists() {
        let state = if path(&runtime.root, 1).exists() && !path(&runtime.root, 0).exists() {
            // Interrupted first initialization can finish only from the exact
            // pristine generation, before a capability/epoch was ever exposed.
            let bytes = read_bounded(&path(&runtime.root, 1), MAX_BYTES).map_err(|_| failure())?;
            let state: State = serde_json::from_slice(&bytes).map_err(|_| failure())?;
            if state.version != 1 || state.revision != 1 || !state.receipts.is_empty()
                || canonical_uuid(&state.identity).is_none() || canonical_uuid(&state.epoch).is_none() { return Err(failure()); }
            state
        } else {
            if path(&runtime.root, 0).exists() || path(&runtime.root, 1).exists() { return Err(failure()); }
            let mut state = State { version: 1, identity: fresh_uuid(), epoch: fresh_uuid(), revision: 0, receipts: vec![] };
            persist(&runtime.root, &mut state)?;
            state
        };
        atomic_write(&marker, state.identity.as_bytes())?;
    }
    let mut state = load(&runtime.root)?;
    // Retirement follows the extension's durable projection/terminal ack.
    // Old scopes absent from the retained inventory can never execute afresh.
    // Prepared and unacknowledged old scopes still recover their exact intent.
    if state.receipts.iter().filter(|r| r.acknowledged && r.outcome != "prepared").count() >= 64 {
        state.epoch = fresh_uuid();
        state.receipts.retain(|r| !r.acknowledged || r.outcome == "prepared");
        persist(&runtime.root, &mut state)?;
    }
    Ok(json!({ "version": 1, "localEpoch": state.epoch, "vaultId": vault.info().vault_id }))
}

pub(super) fn acknowledge(runtime: &HostRuntime, params: Value) -> Result<Value, RpcFailure> {
    let mut params = take_object(params, "Local acknowledgement must be an object.")?;
    let handle = take_uuid(&mut params, "vaultHandle")?;
    let epoch = take_uuid(&mut params, "localEpoch")?;
    let scope = take_string(&mut params, "scope", 64, false)?;
    let id = take_uuid(&mut params, "operationId")?;
    reject_unknown(params)?;
    if !valid_sha256(&scope) { return Err(RpcFailure::invalid("Invalid local scope.")); }
    let vault = runtime.require_open_vault(&handle)?;
    let _gate = gate(&runtime.root)?;
    let mut state = load(&runtime.root)?;
    let row = state.receipts.iter_mut().find(|r| r.epoch == epoch && r.scope == scope && r.vault_id == vault.info().vault_id);
    let Some(row) = row else {
        if state.epoch != epoch { return Ok(json!({ "retired": true })); }
        return Err(failure());
    };
    if row.vault_handle != handle || row.operation_id != id { return Err(failure()); }
    // A read-only query may have recovered a core commit without changing its
    // prepared receipt. Only ACK, after the extension's durable projection, is
    // allowed to terminalize that receipt and make it eligible for retirement.
    if row.outcome == "prepared" || row.outcome == "committed" {
        recover_core_fact(&vault, row)?;
        if row.outcome != "committed" { return Err(failure()); }
    }
    row.acknowledged = true;
    persist(&runtime.root, &mut state)?;
    Ok(json!({ "retired": true }))
}

fn core_kind(receipt: &Receipt) -> Result<String, RpcFailure> {
    let items = receipt.result.as_ref().and_then(|r| r.get("items")).ok_or_else(failure)?;
    Ok(format!("local-write-v1:{}", sha256_hex(&serde_json::to_vec(&json!({
        "request": receipt.semantic_sha256, "items": items })).map_err(|_| failure())?)))
}

fn persist(root: &Path, state: &mut State) -> Result<(), RpcFailure> {
    // Establish two pristine slots before publishing the durable dual marker.
    // Before revision 2 no business write has executed. Interrupted setup can
    // finish from exactly this 0/1 empty pair, never from a later generation.
    if state.revision == 1 && !root.join("local-writes-v1.dual").exists() {
        let bytes = read_bounded(&path(root, 1), MAX_BYTES).map_err(|_| failure())?;
        let mut pristine: State = serde_json::from_slice(&bytes).map_err(|_| failure())?;
        if pristine.revision != 1 || !pristine.receipts.is_empty()
            || pristine.identity != state.identity || pristine.epoch != state.epoch { return Err(failure()); }
        pristine.revision = 0;
        atomic_write(&path(root, 0), &serde_json::to_vec(&pristine).map_err(|_| failure())?)?;
        atomic_write(&root.join("local-writes-v1.dual"), b"1")?;
    }
    state.revision = state.revision.checked_add(1).ok_or_else(failure)?;
    let bytes = serde_json::to_vec(state).map_err(|_| failure())?;
    if bytes.len() as u64 > MAX_BYTES { return Err(failure()); }
    if state.revision > 1 && !root.join("local-writes-v1.dual").exists() { return Err(failure()); }
    atomic_write(&path(root, state.revision % 2), &bytes)
}

fn atomic_write(destination: &Path, bytes: &[u8]) -> Result<(), RpcFailure> {
    let temp = destination.with_extension("pending");
    let mut file = OpenOptions::new().write(true).create(true).truncate(true).open(&temp).map_err(|_| failure())?;
    file.write_all(bytes).and_then(|_| file.sync_all()).map_err(|_| failure())?;
    drop(file);
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH};
        let source: Vec<u16> = temp.as_os_str().encode_wide().chain(Some(0)).collect();
        let target: Vec<u16> = destination.as_os_str().encode_wide().chain(Some(0)).collect();
        if unsafe { MoveFileExW(source.as_ptr(), target.as_ptr(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) } == 0 { return Err(failure()); }
    }
    #[cfg(not(windows))]
    {
        fs::rename(&temp, destination).map_err(|_| failure())?;
        #[cfg(not(target_os = "emscripten"))]
        File::open(destination.parent().ok_or_else(failure)?).and_then(|file| file.sync_all()).map_err(|_| failure())?;
    }
    Ok(())
}


fn response(receipt: &Receipt) -> Value {
    json!({ "version": 1, "vaultId": receipt.vault_id, "scope": receipt.scope,
        "operationId": receipt.operation_id, "outcome": receipt.outcome, "result": receipt.result })
}

fn semantic_hash(vault_id: &str, mutations: &[ObjectMutation], expected: &mdbx_ffi::MdbxWriteRevision) -> Result<String, RpcFailure> {
    if expected.vault_id != vault_id { return Err(RpcFailure::invalid("Local write vault identity differs.")); }
    Ok(sha256_hex(&serde_json::to_vec(&json!({ "vaultId": vault_id,
        "revision": expected.revision_sha256, "mutations": object_mutation_semantic_values(mutations) }))
        .map_err(|_| failure())?))
}

fn recover_core_fact(vault: &mdbx_ffi::MdbxVault, receipt: &mut Receipt) -> Result<(), RpcFailure> {
    if let Some(commit) = vault.find_write_operation_commit(receipt.operation_id.clone(), core_kind(receipt)?).map_err(|_| failure())? {
        if receipt.outcome == "committed" && receipt.result.as_ref().and_then(|r| r.get("commitId")).and_then(Value::as_str) != Some(commit.as_str()) { return Err(failure()); }
        let result = receipt.result.as_mut().ok_or_else(failure)?;
        result["commitId"] = json!(commit);
        result["alreadyCommitted"] = json!(true);
        receipt.outcome = "committed".to_string();
    } else if receipt.outcome == "committed" { return Err(failure()); }
    Ok(())
}

/// Both operations take the original protocol gate before observing receipts.
/// Stop never executes a mutation or uses an earlier UI query as authority.
/// An absent receipt has lost its scope->operationId binding: it is NOT proof
/// of non-execution, even when the generation has retired.
pub(super) fn inspect(runtime: &HostRuntime, handle: String, epoch: String, scope: String,
    mutations: Vec<ObjectMutation>, expected: mdbx_ffi::MdbxWriteRevision, stop: bool) -> Result<Value, RpcFailure> {
    let _gate = gate_mode(&runtime.root, false)?;
    #[cfg(any(test, feature = "recovery-test-hooks"))]
    if stop { test_checkpoint(&runtime.root, "stop-gate", &scope)?; }
    let vault = runtime.require_open_vault(&handle)?;
    let vault_id = vault.info().vault_id;
    let semantic = semantic_hash(&vault_id, &mutations, &expected)?;
    let mut state = load_mode(&runtime.root, false)?;
    let Some(index) = state.receipts.iter().position(|r| r.vault_id == vault_id && r.epoch == epoch && r.scope == scope) else {
        return Ok(json!({ "version": 1, "vaultId": vault_id, "scope": scope, "operationId": null,
            "outcome": if state.epoch == epoch { "unrecorded" } else { "retired" }, "result": null }));
    };
    let receipt = &mut state.receipts[index];
    if receipt.vault_handle != handle || receipt.semantic_sha256 != semantic {
        return Err(RpcFailure::new("local-write-intent-mismatch", "Local operation identity was reused for different content.", false));
    }
    if receipt.outcome == "prepared" || receipt.outcome == "committed" {
        recover_core_fact(&vault, receipt)?;
        if stop && receipt.outcome == "prepared" {
            // The original operation ID has no authenticated core commit and
            // every original local executor is fenced by this same gate. Old
            // hosts understand rejected and can never execute this scope again.
            receipt.outcome = "rejected".into();
            receipt.result = None;
            persist(&runtime.root, &mut state)?;
            #[cfg(any(test, feature = "recovery-test-hooks"))]
            test_checkpoint(&runtime.root, "stopped", &scope)?;
        }
    }
    let row = &state.receipts[index];
    if row.outcome == "prepared" {
        Ok(json!({ "version": 1, "vaultId": row.vault_id, "scope": row.scope,
            "operationId": row.operation_id, "outcome": "prepared", "result": null }))
    } else { Ok(response(row)) }
}

pub(super) fn execute(runtime: &mut HostRuntime, handle: String, epoch: String, scope: String,
    mutations: Vec<ObjectMutation>, expected: mdbx_ffi::MdbxWriteRevision) -> Result<Value, RpcFailure> {
    // Every supported host takes this OS lock before reading the inventory and
    // holds it through native execution and terminal persistence. Other database
    // writers are fenced by BEGIN IMMEDIATE + the frozen branch-head revision.
    // WASM has one lifetime Web Lock owner and serialized calls through IDB ack.
    let _gate = gate(&runtime.root)?;
    #[cfg(any(test, feature = "recovery-test-hooks"))]
    test_checkpoint(&runtime.root, "execute-gate", &scope)?;
    let vault = runtime.require_open_vault(&handle)?;
    let vault_id = vault.info().vault_id;
    let semantic = semantic_hash(&vault_id, &mutations, &expected)?;
    let mut state = load(&runtime.root)?;
    let existing = state.receipts.iter().position(|r| r.vault_id == vault_id && r.epoch == epoch && r.scope == scope);
    if existing.is_none() && state.epoch != epoch { return Err(RpcFailure::new("local-write-epoch-retired", "This operation generation has retired; its original draft is retained and will not execute.", false)); }
    if let Some(index) = existing {
        let receipt = &mut state.receipts[index];
        if receipt.vault_handle != handle || receipt.semantic_sha256 != semantic {
            return Err(RpcFailure::new("local-write-intent-mismatch", "Local operation identity was reused for different content.", false));
        }
        if receipt.outcome == "rejected" || receipt.outcome == "unchanged" { return Ok(response(receipt)); }
        // Recover the original fact before any plan construction or inspection
        // of today's mutable collection/type/object state.
        if let Some(commit) = vault.find_write_operation_commit(receipt.operation_id.clone(), core_kind(receipt)?).map_err(|_| failure())? {
            if receipt.outcome == "committed" && receipt.result.as_ref().and_then(|r| r.get("commitId")).and_then(Value::as_str) != Some(commit.as_str()) { return Err(failure()); }
            let result = receipt.result.as_mut().ok_or_else(failure)?;
            result["commitId"] = json!(commit);
            result["alreadyCommitted"] = json!(true);
            receipt.outcome = "committed".to_string();
            persist(&runtime.root, &mut state)?;
            return Ok(response(&state.receipts[index]));
        }
        if receipt.outcome == "committed" { return Err(failure()); }
    }
    if existing.is_none() && (state.receipts.len() >= MAX_RECEIPTS
        || state.receipts.iter().filter(|r| r.outcome == "prepared").count() >= MAX_PENDING) {
        return Err(RpcFailure::new("local-write-receipt-limit", "Local recovery inventory is full; existing intents are retained.", false));
    }
    let index = existing.unwrap_or(state.receipts.len());
    let mut receipt = existing.map(|i| state.receipts[i].clone()).unwrap_or(Receipt {
        epoch,
        vault_handle: handle, vault_id, scope, semantic_sha256: semantic,
        operation_id: fresh_uuid(), outcome: "prepared".to_string(), result: None,
        acknowledged: false,
    });
    let current = vault.read_write_revision().map_err(|_| failure())?;
    if current != expected {
        // All callers of this protocol are excluded by the OS/Web lock. A
        // previous attempt has been checked above; this attempt cannot execute.
        receipt.outcome = "rejected".to_string(); receipt.result = None;
        if existing.is_some() { state.receipts[index] = receipt; } else { state.receipts.push(receipt); }
        persist(&runtime.root, &mut state)?;
        return Ok(response(&state.receipts[index]));
    }
    validate_object_mutation_preconditions(&vault, &mutations)?;
    let plan = build_object_mutation_plan(&vault, &mutations)?;
    receipt.result = Some(json!({ "operationId": receipt.operation_id,
        "changed": !plan.commands.is_empty(), "commitId": null,
        "items": plan.items.into_iter().map(object_mutation_result_json).collect::<Vec<_>>() }));
    // Persist the full result mapping before invoking the engine; recovery never
    // needs to derive it from changed or purged objects.
    if existing.is_some() { state.receipts[index] = receipt; } else { state.receipts.push(receipt); }
    persist(&runtime.root, &mut state)?;
    #[cfg(any(test, feature = "recovery-test-hooks"))]
    test_checkpoint(&runtime.root, "prepared", &state.receipts[index].scope)?;
    if plan.commands.is_empty() {
        state.receipts[index].outcome = if vault.read_write_revision().map_err(|_| failure())? == expected { "unchanged" } else { "rejected" }.to_string();
        if state.receipts[index].outcome == "rejected" { state.receipts[index].result = None; }
    } else {
        let result = vault.execute_write_operation_at_revision(state.receipts[index].operation_id.clone(),
            core_kind(&state.receipts[index])?, plan.commands, expected);
        match result {
            Ok(result) => {
                #[cfg(any(test, feature = "recovery-test-hooks"))]
                test_checkpoint(&runtime.root, "committed", &state.receipts[index].scope)?;
                state.receipts[index].outcome = "committed".to_string();
                let value = state.receipts[index].result.as_mut().ok_or_else(failure)?;
                value["commitId"] = json!(result.commit_id);
                value["alreadyCommitted"] = json!(result.already_committed);
            }
            Err(error) if error.to_string().contains("write revision changed") => {
                state.receipts[index].outcome = "rejected".to_string();
                state.receipts[index].result = None;
            }
            Err(_) => return Err(RpcFailure::new("local-write-unknown", "Native result is not confirmed; retry the original intent.", false)),
        }
    }
    persist(&runtime.root, &mut state)?;
    Ok(response(&state.receipts[index]))
}

// Test-only builds can pause at actual native boundaries for external process
// termination/races. Production builds contain neither probes nor switches.
#[cfg(any(test, feature = "recovery-test-hooks"))]
fn test_checkpoint(root: &Path, stage: &str, scope: &str) -> Result<(), RpcFailure> {
    let trigger = root.join(format!("test-local-write-{stage}.pause"));
    if fs::read_to_string(&trigger).ok().as_deref() != Some(scope) { return Ok(()); }
    #[cfg(test)]
    { Err(RpcFailure::new("test-local-write-interrupted", "Synthetic checkpoint.", false)) }
    #[cfg(all(not(test), feature = "recovery-test-hooks"))]
    {
        fs::write(root.join(format!("test-local-write-{stage}.reached")), scope).map_err(|_| failure())?;
        let start = std::time::Instant::now();
        while fs::read_to_string(&trigger).ok().as_deref() == Some(scope) {
            if start.elapsed() > std::time::Duration::from_secs(45) { return Err(failure()); }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const PASSWORD: &str = "synthetic-local-commit-password";

    fn fixture() -> (tempfile::TempDir, HostRuntime, String, String) {
        let root = tempfile::tempdir().unwrap();
        let mut runtime = HostRuntime::new(root.path().to_path_buf()).unwrap();
        let source = mdbx_ffi::create_vault(path_string(&root.path().join("synthetic.mdbx")).unwrap(), PASSWORD.into(), "local-test".into()).unwrap();
        let input = fresh_uuid();
        source.create_backup(path_string(&runtime.import_file_path(&input)).unwrap()).unwrap(); drop(source);
        let opened = runtime.handle("vault.open", json!({ "source": {"kind":"file","handle": input},
            "credential":{"method":"password","password":PASSWORD} })).unwrap();
        let handle = opened["vaultHandle"].as_str().unwrap().to_string();
        let folder = runtime.require_open_vault(&handle).unwrap().create_project("Synthetic".into()).unwrap().project_id;
        (root, runtime, handle, folder)
    }

    fn request(runtime: &mut HostRuntime, handle: &str, folder: &str) -> Value {
        let cap = runtime.handle("object.localCapabilities", json!({"vaultHandle":handle})).unwrap();
        let revision = runtime.handle("vault.writeRevision", json!({"vaultHandle":handle})).unwrap();
        let id = format!("synthetic:{}", fresh_uuid());
        json!({"vaultHandle":handle,"operationScope":sha256_hex(id.as_bytes()),"localEpoch":cap["localEpoch"],"writeRevision":revision,
            "mutations":[{"kind":"upsert","logicalObjectId":id,"collectionId":folder,"objectTypeId":"login","title":"Synthetic secret title",
                "payloadJson":format!("{{\"monica_entry_id\":\"{id}\",\"username\":\"synthetic\",\"password\":\"secret-must-not-leak\"}}")}]})
    }

    fn checkpoint(runtime: &mut HostRuntime, root: &Path, input: &Value, stage: &str) {
        let trigger = root.join(format!("test-local-write-{stage}.pause"));
        fs::write(&trigger, input["operationScope"].as_str().unwrap()).unwrap();
        assert_eq!(runtime.handle("object.localBatch", input.clone()).unwrap_err().code, "test-local-write-interrupted");
        fs::remove_file(trigger).unwrap();
    }

    fn inventory(root: &Path, handle: &str) -> Vec<(PathBuf, String)> {
        fn walk(path: &Path, shm: &Path, result: &mut Vec<(PathBuf, String)>) {
            for entry in fs::read_dir(path).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() { walk(&path, shm, result); } else {
                    // This zero-byte ownership sentinel is exclusively locked
                    // by the unrelated backup scratch owner on Windows.
                    let bytes = if path.file_name().is_some_and(|name| name == ".owner.lock") {
                        assert_eq!(fs::metadata(&path).unwrap().len(), 0); vec![]
                    } else { fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display())) };
                    // SQLite WAL readers update transient reader marks in SHM.
                    // Preserve its presence/size in the inventory; all durable
                    // DB/WAL/receipt bytes remain covered by exact hashes.
                    let hash = if path == shm {
                        format!("sqlite-reader-coordination:{}", bytes.len())
                    } else { sha256_hex(&bytes) };
                    result.push((path, hash));
                }
            }
        }
        let mut result = vec![]; walk(root, &root.join("vaults").join(handle).join("vault.mdbx-shm"), &mut result); result.sort_by(|a, b| a.0.cmp(&b.0)); result
    }

    #[test]
    fn query_and_stop_recover_actual_core_commit_without_writing_until_ack() {
        let (root, mut runtime, handle, folder) = fixture();
        let input = request(&mut runtime, &handle, &folder);
        checkpoint(&mut runtime, root.path(), &input, "committed");
        assert_eq!(load_mode(root.path(), false).unwrap().receipts[0].outcome, "prepared");
        let before = inventory(root.path(), &handle);
        let result = runtime.handle("object.localQuery", input.clone()).unwrap();
        assert_eq!(result["outcome"], "committed");
        assert_eq!(inventory(root.path(), &handle), before);
        assert_eq!(runtime.handle("object.localStop", input.clone()).unwrap(), result);
        assert_eq!(inventory(root.path(), &handle), before);
        let ack = json!({"vaultHandle":handle,"localEpoch":input["localEpoch"],"scope":input["operationScope"],"operationId":result["operationId"]});
        runtime.handle("object.localAcknowledge", ack.clone()).unwrap();
        runtime.handle("object.localAcknowledge", ack).unwrap();
        let state = load_mode(root.path(), false).unwrap();
        assert_eq!(state.receipts[0].outcome, "committed"); assert!(state.receipts[0].acknowledged);
    }

    #[test]
    fn stopped_real_prepared_operation_is_fenced_for_two_runtime_instances() {
        let (root, mut first, handle, folder) = fixture();
        let input = request(&mut first, &handle, &folder);
        checkpoint(&mut first, root.path(), &input, "prepared");
        let mut second = HostRuntime::new(root.path().to_path_buf()).unwrap();
        second.handle("vault.open", json!({"source":{"kind":"vault","handle":handle},"credential":{"method":"password","password":PASSWORD}})).unwrap();
        let revision = first.require_open_vault(&handle).unwrap().read_write_revision().unwrap();
        let before = inventory(root.path(), &handle);
        let queried = second.handle("object.localQuery", input.clone()).unwrap();
        assert_eq!(queried["outcome"], "prepared"); assert_eq!(inventory(root.path(), &handle), before);
        let ack = json!({"vaultHandle":handle,"localEpoch":input["localEpoch"],"scope":input["operationScope"],"operationId":queried["operationId"]});
        assert!(first.handle("object.localAcknowledge", ack).is_err());
        let result = second.handle("object.localStop", input.clone()).unwrap();
        assert_eq!(result["outcome"], "rejected"); assert_eq!(result["operationId"], queried["operationId"]);
        assert_eq!(first.handle("object.localBatch", input.clone()).unwrap(), result);
        assert_eq!(second.handle("object.localBatch", input.clone()).unwrap(), result);
        assert_eq!(first.require_open_vault(&handle).unwrap().read_write_revision().unwrap(), revision);
        let mut wrong = input; wrong["mutations"][0]["title"] = json!("different");
        for method in ["object.localQuery", "object.localStop"] {
            assert_eq!(first.handle(method, wrong.clone()).unwrap_err().code, "local-write-intent-mismatch");
        }
    }

    #[test]
    fn query_unknown_retired_missing_or_damaged_inventory_is_never_repaired() {
        let (root, mut runtime, handle, folder) = fixture();
        let input = request(&mut runtime, &handle, &folder);
        for method in ["object.localQuery", "object.localStop"] {
            let before = inventory(root.path(), &handle);
            let result = runtime.handle(method, input.clone()).unwrap();
            assert_eq!(result["outcome"], "unrecorded"); assert!(result["operationId"].is_null());
            assert_eq!(inventory(root.path(), &handle), before);
        }
        // An old generation must still inspect a retained original receipt.
        checkpoint(&mut runtime, root.path(), &input, "prepared");
        let mut state = load(root.path()).unwrap(); state.epoch = fresh_uuid(); persist(root.path(), &mut state).unwrap();
        assert_eq!(runtime.handle("object.localQuery", input.clone()).unwrap()["outcome"], "prepared");
        let mut absent = input.clone(); absent["operationScope"] = json!(sha256_hex(b"absent"));
        assert_eq!(runtime.handle("object.localStop", absent).unwrap()["outcome"], "retired");
        for file in [root.path().join("local-writes-v1.lock"), root.path().join("local-writes-v1.dual"), path(root.path(), 0)] {
            let original = fs::read(&file).unwrap(); fs::remove_file(&file).unwrap();
            let before = inventory(root.path(), &handle);
            for method in ["object.localQuery", "object.localStop"] { assert!(runtime.handle(method, input.clone()).is_err()); }
            assert_eq!(inventory(root.path(), &handle), before); fs::write(&file, original).unwrap();
        }
        fs::write(path(root.path(), 0), b"corrupt synthetic inventory").unwrap();
        let before = inventory(root.path(), &handle);
        for method in ["object.localQuery", "object.localStop"] { assert!(runtime.handle(method, input.clone()).is_err()); }
        assert_eq!(inventory(root.path(), &handle), before);
    }

    #[test]
    fn query_never_repairs_pristine_marker_or_trusts_contradictory_committed_receipt() {
        let (root, mut runtime, handle, folder) = fixture();
        let input = request(&mut runtime, &handle, &folder);
        let mut pristine = load(root.path()).unwrap();
        // Establish the otherwise valid pristine 0/1 pair, then lose only its
        // marker. Query cannot finish initialization even when execute could.
        persist(root.path(), &mut pristine).unwrap();
        let mut zero = pristine.clone(); zero.revision = 0;
        let mut one = pristine; one.revision = 1;
        fs::write(path(root.path(), 0), serde_json::to_vec(&zero).unwrap()).unwrap();
        fs::write(path(root.path(), 1), serde_json::to_vec(&one).unwrap()).unwrap();
        fs::remove_file(root.path().join("local-writes-v1.dual")).unwrap();
        let before = inventory(root.path(), &handle);
        for method in ["object.localQuery", "object.localStop"] { assert!(runtime.handle(method, input.clone()).is_err()); }
        assert_eq!(inventory(root.path(), &handle), before);
        // Explicit capability initialization can repair it; no business fact
        // exists yet. A forged committed sidecar must still fail closed.
        runtime.handle("object.localCapabilities", json!({"vaultHandle":handle})).unwrap();
        checkpoint(&mut runtime, root.path(), &input, "prepared");
        let mut state = load(root.path()).unwrap();
        state.receipts[0].outcome = "committed".into();
        state.receipts[0].result.as_mut().unwrap()["commitId"] = json!(fresh_uuid());
        persist(root.path(), &mut state).unwrap();
        let before = inventory(root.path(), &handle);
        for method in ["object.localQuery", "object.localStop"] { assert!(runtime.handle(method, input.clone()).is_err()); }
        assert_eq!(inventory(root.path(), &handle), before);
    }

    #[test]
    fn local_commit_recovers_fact_before_changed_plan_without_plaintext_sidecar() {
        let (root, mut runtime, handle, folder) = fixture();
        let input = request(&mut runtime, &handle, &folder);
        let result = runtime.handle("object.localBatch", input.clone()).unwrap();
        assert_eq!(result["outcome"], "committed");
        let object = result["result"]["items"][0]["objectId"].as_str().unwrap();
        let vault = runtime.require_open_vault(&handle).unwrap();
        vault.execute_write_operation(fresh_uuid(), "synthetic-independent-delete".into(),
            vec![MdbxWriteCommand::DeleteEntry { entry_id: object.into(), project_id: folder }]).unwrap();
        // Model a lost terminal receipt after a real core commit.
        let mut state = load(root.path()).unwrap();
        state.receipts[0].outcome = "prepared".into();
        state.receipts[0].result.as_mut().unwrap()["commitId"] = Value::Null;
        persist(root.path(), &mut state).unwrap();
        drop(runtime);
        let mut runtime = HostRuntime::new(root.path().to_path_buf()).unwrap();
        runtime.handle("vault.open", json!({"source":{"kind":"vault","handle":handle},"credential":{"method":"password","password":PASSWORD}})).unwrap();
        let before_query = inventory(root.path(), &handle);
        for method in ["object.localQuery", "object.localStop"] {
            let fact = runtime.handle(method, input.clone()).unwrap();
            assert_eq!(fact["result"]["commitId"], result["result"]["commitId"]);
            assert_eq!(inventory(root.path(), &handle), before_query);
        }
        let replay = runtime.handle("object.localBatch", input.clone()).unwrap();
        assert_eq!(replay["result"]["commitId"], result["result"]["commitId"]);
        assert!(vault.get_object_summary(object.into()).unwrap().unwrap().deleted);
        let mut different = input; different["mutations"][0]["title"] = json!("different");
        assert_eq!(runtime.handle("object.localBatch", different).unwrap_err().code, "local-write-intent-mismatch");
        for slot in [0,1] {
            let contents = fs::read_to_string(path(root.path(), slot)).unwrap();
            assert!(!contents.contains("secret-must-not-leak")); assert!(!contents.contains("Synthetic secret title"));
        }
    }

    #[test]
    fn local_commit_two_hosts_freeze_before_independent_writer_and_replay_rejection() {
        let (root, mut first, handle, folder) = fixture();
        let input = request(&mut first, &handle, &folder);
        let mut second = HostRuntime::new(root.path().to_path_buf()).unwrap();
        second.handle("vault.open", json!({"source":{"kind":"vault","handle":handle},"credential":{"method":"password","password":PASSWORD}})).unwrap();
        let independent = second.require_open_vault(&handle).unwrap().create_object(folder, "login".into(), "Other writer".into(), "{}".into(), 1).unwrap();
        let result = first.handle("object.localBatch", input.clone()).unwrap();
        assert_eq!(result["outcome"], "rejected");
        assert_eq!(second.handle("object.localBatch", input.clone()).unwrap(), result);
        assert!(second.require_open_vault(&handle).unwrap().get_object_summary(independent.object_id).unwrap().is_some());
        let _gate = gate(root.path()).unwrap();
        assert_eq!(second.handle("object.localBatch", input).unwrap_err().code, "local-write-busy");
    }

    #[test]
    fn local_commit_epoch_retirement_fences_old_requests_and_ack_is_idempotent() {
        let (root, mut runtime, handle, folder) = fixture();
        let input = request(&mut runtime, &handle, &folder);
        let result = runtime.handle("object.localBatch", input.clone()).unwrap();
        let ack = json!({"vaultHandle":handle,"localEpoch":input["localEpoch"],"scope":input["operationScope"],"operationId":result["operationId"]});
        let mut invalid = ack.clone(); invalid["operationId"] = json!(fresh_uuid());
        assert!(runtime.handle("object.localAcknowledge", invalid).is_err());
        runtime.handle("object.localAcknowledge", ack.clone()).unwrap();
        runtime.handle("object.localAcknowledge", ack.clone()).unwrap();
        let mut state = load(root.path()).unwrap();
        let template = state.receipts[0].clone();
        for index in 1..64 { let mut row = template.clone(); row.scope = sha256_hex(index.to_string().as_bytes()); row.operation_id = fresh_uuid(); state.receipts.push(row); }
        persist(root.path(), &mut state).unwrap();
        let cap = runtime.handle("object.localCapabilities", json!({"vaultHandle":handle})).unwrap();
        assert_ne!(cap["localEpoch"], input["localEpoch"]);
        assert_eq!(runtime.handle("object.localBatch", input).unwrap_err().code, "local-write-epoch-retired");
        assert_eq!(runtime.handle("object.localAcknowledge", ack).unwrap()["retired"], true);
        assert!(load(root.path()).unwrap().receipts.is_empty());
    }

    #[test]
    fn local_commit_corrupt_inventory_never_reinitializes_and_pending_file_is_not_published() {
        let (root, mut runtime, handle, folder) = fixture();
        let input = request(&mut runtime, &handle, &folder);
        let pristine = fs::read(path(root.path(), 1)).unwrap();
        fs::write(path(root.path(), 0).with_extension("pending"), b"partial terminal write").unwrap();
        assert!(load(root.path()).unwrap().receipts.is_empty());
        fs::write(path(root.path(), 1), b"{broken").unwrap();
        assert!(runtime.handle("object.localCapabilities", json!({"vaultHandle":handle})).is_err());
        assert!(runtime.handle("object.localBatch", input.clone()).is_err());
        fs::write(path(root.path(), 1), pristine).unwrap();
        assert_eq!(runtime.handle("object.localBatch", input).unwrap()["outcome"], "committed");
    }

    #[test]
    fn local_commit_partial_retirement_retains_old_intents_across_three_real_generations() {
        let (root, mut runtime, handle, folder) = fixture();
        let prepared = request(&mut runtime, &handle, &folder);
        let prepared_result = runtime.handle("object.localBatch", prepared.clone()).unwrap();
        // The core committed, but its terminal sidecar was not received.
        let mut state = load(root.path()).unwrap();
        state.receipts[0].outcome = "prepared".into();
        state.receipts[0].result.as_mut().unwrap()["commitId"] = Value::Null;
        persist(root.path(), &mut state).unwrap();
        let unacked = request(&mut runtime, &handle, &folder);
        let unacked_result = runtime.handle("object.localBatch", unacked.clone()).unwrap();
        let delayed = request(&mut runtime, &handle, &folder);
        let mut previous_epoch = delayed["localEpoch"].clone();
        for generation in 0..3 {
            let mut recycled = None;
            for index in 0..64 {
                let input = request(&mut runtime, &handle, &folder);
                let terminal = runtime.handle("object.localBatch", input.clone()).unwrap();
                assert_eq!(terminal["outcome"], "committed");
                let ack = json!({"vaultHandle":handle,"localEpoch":input["localEpoch"],"scope":input["operationScope"],"operationId":terminal["operationId"]});
                runtime.handle("object.localAcknowledge", ack.clone()).unwrap();
                if index == 0 { recycled = Some((input, ack)); }
            }
            let cap = runtime.handle("object.localCapabilities", json!({"vaultHandle":handle})).unwrap();
            assert_ne!(cap["localEpoch"], previous_epoch, "generation {generation}");
            previous_epoch = cap["localEpoch"].clone();
            let retained = load(root.path()).unwrap();
            assert_eq!(retained.receipts.len(), 2);
            assert_eq!(retained.receipts[0].outcome, "prepared");
            assert!(!retained.receipts[1].acknowledged);
            let (input, ack) = recycled.unwrap();
            assert_eq!(runtime.handle("object.localBatch", input).unwrap_err().code, "local-write-epoch-retired");
            assert_eq!(runtime.handle("object.localAcknowledge", ack).unwrap()["retired"], true);
            assert_eq!(runtime.handle("object.localBatch", delayed.clone()).unwrap_err().code, "local-write-epoch-retired");
        }
        drop(runtime);
        let mut runtime = HostRuntime::new(root.path().to_path_buf()).unwrap();
        runtime.handle("vault.open", json!({"source":{"kind":"vault","handle":handle},"credential":{"method":"password","password":PASSWORD}})).unwrap();
        for (input, result) in [(prepared, prepared_result), (unacked, unacked_result)] {
            let replay = runtime.handle("object.localBatch", input.clone()).unwrap();
            assert_eq!(replay["operationId"], result["operationId"]);
            assert_eq!(replay["result"]["commitId"], result["result"]["commitId"]);
            let mut wrong = input.clone(); wrong["mutations"][0]["title"] = json!("changed old request");
            assert_eq!(runtime.handle("object.localBatch", wrong).unwrap_err().code, "local-write-intent-mismatch");
            runtime.handle("object.localAcknowledge", json!({"vaultHandle":handle,"localEpoch":input["localEpoch"],"scope":input["operationScope"],"operationId":replay["operationId"]})).unwrap();
        }
    }

    #[test]
    fn local_commit_missing_latest_slot_never_revives_retired_epoch() {
        let (root, mut runtime, handle, folder) = fixture();
        let delayed = request(&mut runtime, &handle, &folder);
        let mut state = load(root.path()).unwrap();
        // Complete pristine dual-slot setup before simulating retirement.
        // A fresh profile cannot legitimately rotate an epoch before any
        // receipts have existed; the production initialization guard rejects it.
        persist(root.path(), &mut state).unwrap();
        // A rotation with no database change is the strongest stale guard case.
        state.epoch = fresh_uuid(); persist(root.path(), &mut state).unwrap();
        let latest_path = path(root.path(), state.revision % 2);
        let latest = fs::read(&latest_path).unwrap();
        fs::remove_file(&latest_path).unwrap();
        assert!(load(root.path()).is_err());
        assert!(runtime.handle("object.localCapabilities", json!({"vaultHandle":handle})).is_err());
        assert!(runtime.handle("object.localBatch", delayed.clone()).is_err());
        // Restoring the exact missing material is safe; falling back is not.
        fs::write(&latest_path, latest).unwrap();
        assert_eq!(runtime.handle("object.localBatch", delayed).unwrap_err().code, "local-write-epoch-retired");
        fs::write(root.path().join("local-writes-v1.dual"), b"corrupt").unwrap();
        assert!(load(root.path()).is_err());
    }

    #[test]
    fn local_commit_initial_dual_setup_resumes_only_the_pristine_pair() {
        for after_marker in [false, true] {
            let (root, mut runtime, handle, folder) = fixture();
            let input = request(&mut runtime, &handle, &folder);
            let original = load(root.path()).unwrap();
            let mut pristine = original.clone(); pristine.revision = 0;
            atomic_write(&path(root.path(), 0), &serde_json::to_vec(&pristine).unwrap()).unwrap();
            if after_marker { atomic_write(&root.path().join("local-writes-v1.dual"), b"1").unwrap(); }
            drop(runtime);
            let mut runtime = HostRuntime::new(root.path().to_path_buf()).unwrap();
            runtime.handle("vault.open", json!({"source":{"kind":"vault","handle":handle},"credential":{"method":"password","password":PASSWORD}})).unwrap();
            assert_eq!(load(root.path()).unwrap().revision, 1);
            assert_eq!(runtime.handle("object.localBatch", input).unwrap()["outcome"], "committed");
            fs::remove_file(root.path().join("local-writes-v1.dual")).unwrap();
            assert!(load(root.path()).is_err());
        }
    }
}
