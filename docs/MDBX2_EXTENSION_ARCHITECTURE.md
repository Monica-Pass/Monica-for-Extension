# Monica Extension MDBX2 Architecture

## Status

Current implementation reference, updated 2026-12-15. The current development changes remain unpublished.

The pinned core is `Monica-Pass/Mdbx` revision `903920d3fb3f8a7acee25da683b6c5c97f49bb51`. `native/mdbx2-host/ENGINE-PROVENANCE.json` records the upstream files and ten extension overlays. The provider kind, Native Messaging name and protocol 2 remain stable; these are independent of the file format.

## Product boundary

The engine only writes MDBX-3. Inspection accepts MDBX-1, MDBX-1-DRAFT, MDBX-2 and MDBX-3. Before upgrading, back up the working copy, then open it with the original credentials. A failed import must never alter the user file or remove a prior recovery point. An existing helper must match the new core pin. Glitter is not available in the extension.

New vaults default to the bundled Rust/Emscripten browser engine. Existing native vaults keep their Native Messaging backend, handle, identity and sync checkpoints. The browser worker persists changed blocks and catalog together in a strict IndexedDB transaction and waits for `oncomplete` before replying. A failed persistence owner cannot keep using its uncommitted memory. The optional native helper remains necessary for Nearby LAN transport and supported OS integrations. Ordinary browser MDBX use does not require installing it.

## Ordinary local writes and recovery

The encrypted extension state is a protected projection and recovery journal. `Mdbx2LocalWriteCoordinator` freezes the exact intent, backend/vault identity, baseline revision and operation scope before a native transaction. The extension first persists this journal, then calls `object.localBatch`, checks its receipt, reads the committed object and persists the projection with an ACK outbox. A successful save has crossed both the native durability boundary and the projection boundary; it does not wait for a cloud upload. These are separate transactions, not a cross-database atomic commit.

An unknown response retains the same intent, object and Passkey credential. Retry queries/replays that operation without creating another credential. Native success followed by projection failure never triggers an inverse deletion. Lock/cancellation revokes future access and late UI responses; it cannot undo an already committed transaction. Native CAS, durable receipts and browser leases fence independent writers. Clean single-item edits reveal only the needed objects, while initial projection construction and old-queue recovery may still scan the source.

The native local receipt store uses a checked two-slot generation and a separate identity marker. Acknowledged terminal receipts can retire after 64; prepared and unacknowledged receipts remain. An unknown request from a retired epoch is rejected. ACK draining waits outside the extension editing queue and processes at most eight entries per batch. Legacy queues keep their existing operation identities and recover locally before new intents proceed.

Rejected or expired compound operations retain the original encrypted draft and per-source observations. Whole-project review rereads all current sources without publishing the old operation's remaining deletions, grants or unrelated drafts. New edits use current revisions. The draft view suppresses OTP generation and current attachment reads, including nested cards/notes. Only a reviewed draft can be explicitly deleted after confirmation; that removes its journal, not native data, other operations or the ACK outbox. `supersedes` is traceability metadata, not a recovery dependency. At 32 retained journals, new native writes stop with a recovery/review instruction; nothing is automatically discarded.

Schema 3 fences older extension writers while receive-consent state, local write journals or ACKs exist. Completing one subsystem cannot downgrade another unfinished subsystem. Portable extension backups retain encrypted local write intents but do not contain a complete native database or Nearby transport staging; preserve the original profile and use the separate complete MDBX backup when needed. Reinstallation of an older build is not a supported automatic rollback.

An authenticated `object-not-found` after a committed or rejected outcome records a durable stop decision, distinct from temporary read failures. Such journals use version 2 so older readers cannot ignore the decision; normal journals remain version 1. Known outcome groups are checked before unknown groups. With all outcomes confirmed, the complete draft enters review even if the missing object later reappears. With any unknown group, execution stays pending and never replays a remaining deletion automatically, including after restart. The existing native API cannot query a localBatch outcome without possible execution; safe automated recovery for this mixed case requires a future query-only capability. Preserve the original profile, databases and encrypted extension backup for maintainer investigation; deleting the journal or profile is not a recovery step.

## Components

```text
WebDAV object store
  ├─ vaults/<opaque>.mdbx
  └─ vaults/<opaque>.mdbx.sync/
      ├─ streams/<device>/<generation>/segments/<sequence>-<sha256>.mdbxsync
      └─ blobs/<aa>/<bb>/<sha256>
                ↕
Extension WebDAV object transport
                ↕ bounded ciphertext chunks
Native Messaging RPC
                ↕
Monica MDBX2 Host
  ├─ pinned mdbx-ffi core
  ├─ app-private working copies
  ├─ durable checkpoints, transfer state and Object operation receipts
  └─ encrypted Blob store
```

The remote object tree exactly matches current Monica Android `MdbxRemoteSyncPaths`. A new bootstrap directory convention is not introduced.

## Native host responsibilities

The Host owns every MDBX2 invariant:

- read-only format inspection, direct migration and MDBX-3-only writes;
- vault creation, open, unlock and lock;
- stable device identity;
- bounded Collection, Object, attachment, conflict, history and snapshot summaries;
- identifier-free health categories and semantic issue kinds for controlled recovery guidance;
- Tiga authorization and explicit secret disclosure;
- typed multi-object write operations;
- bounded batch mutation receipts and unknown-result recovery;
- Commit2, object versions, tombstones, heads, snapshots and conflicts;
- portable bootstrap creation;
- authenticated incremental segment export, inspection and apply;
- encrypted Blob inventory, chunk I/O and leases;
- rollback anchors, health checks and diagnostics;
- durable local working copy and transfer state.

The Host never logs credentials, decrypted payloads, epoch keys, integrity keys or raw secret fields.

## Extension responsibilities

The extension owns:

- encrypted Provider configuration;
- WebDAV authentication and HTTPS policy;
- bounded stat, listing, directory creation, download and conditional upload;
- Android-compatible immutable object naming;
- synchronization scheduling, cancellation and progress display;
- chunked transfer between WebDAV and the Host;
- M3E management UI and explicit Tiga prompts;
- Popup candidate summaries and single-item disclosure requests;
- install and health status for the Native Host.

Content scripts and the Popup cannot call the Native Host directly. All native requests pass through the privileged background Service Worker and the existing extension-page sender allowlist.

## Native Messaging protocol

Host name: `com.monica_pass.mdbx2`.

Protocol messages use versioned JSON control frames. Binary data is Base64 encoded only inside bounded transfer chunks. Chrome limits a Host-to-extension message to 1 MiB and an extension-to-Host message to 64 MiB, so the protocol uses at most 256 KiB of raw binary per chunk in either direction.

Every request contains:

```json
{
  "protocol": 2,
  "requestId": "uuid",
  "method": "host.hello",
  "params": {}
}
```

Every response contains the same request ID and either a result or a stable error category. Error text is bounded and excludes user data.

Large transfers use explicit begin, chunk, finish and abort methods. A transfer ID binds direction, vault, declared size, expected SHA-256 and durable offset. Chunks must arrive at the next exact offset. Completion verifies size and digest before publication. Retry of an accepted chunk is idempotent.

The background uses `chrome.runtime.connectNative()`. The port keeps an MV3 Service Worker alive on supported Chrome versions; disconnect handlers reopen the port only when an active native task still exists.

Manager commands for WebDAV configuration, bootstrap download, publication, registration, staged-file release, synchronization status, bounded health guidance, commit history/diff and conflict list/resolution are accepted only from `index.html`. Popup and content-script senders are rejected before Provider lookup or network access. Public status responses contain controlled enums, booleans and counts; WebDAV passwords and the opaque synchronization state handle remain in the encrypted Provider record.

Health checks inspect Core descriptions only inside the Native Host. Before crossing Native Messaging, issues are reduced to allowlisted category and semantic issue-kind enums with count and highest severity. Raw descriptions, local paths, Vault/Device/Object/Commit identifiers and future unknown category strings never enter the manager page.

History pages contain at most 50 commits and are additionally capped at 850 KiB before framing. Commit diffs inherit the core's 500-Object limit. The Host removes decrypted previous/current payload previews and returns only a `payloadChanged` flag, titles, deletion state and changed-field names. The M3E list presents human operation labels and times without showing technical Object or Commit IDs in the primary view.

Conflict pages contain at most 50 unresolved summaries and are capped at 850 KiB. The Host removes base/local/incoming Commit IDs and never returns payload previews; it exposes only an opaque conflict handle, Object kind, current local display metadata, conflicting field names and time. Resolution accepts only the core-equivalent `local-wins` and `incoming-wins` choices. Each mutation uses a random durable operation receipt, rejects changed retry intent and fails closed with an unknown-outcome error if the core transaction completed but the receipt could not be persisted.

## Local files

The Host stores data below the current user's application-data directory:

```text
Monica Extension/MDBX2/
  device.json
  vaults/<opaque-vault-handle>/vault.mdbx
  vaults/<opaque-vault-handle>/blobs/<aa>/<bb>/<sha256>
  transfers/<opaque-transfer-id>.part
  transfers/<opaque-transfer-id>.state.<slot>.json
  sync/states/<opaque-state-handle>.state.<slot>.json
  operations/object-operations.state.<slot>.json
  operations/conflict-resolutions.state.<slot>.json
```

User-controlled titles, domains and account names never appear in file names. Object-operation receipts contain random IDs, bounded hashes, changed indexes and Commit IDs. Conflict receipts contain only opaque IDs, Object type, the selected winner and timestamps. Neither receipt format stores decrypted titles or Object payloads. Local sync state also contains no decrypted payload. Windows ACLs and user scope provide the outer filesystem boundary; MDBX2 remains encrypted at rest.

## WebDAV rules

An idle pass verifies the bootstrap and lists streams, skipping this device before descent. Other devices still require generation and segment listings. Local reconciliation triggers a second pass only for a write or pending local changes. Uploads retain create-only checks and verify identical content on collisions. HTTP 429 and 503 with Retry-After defer to the scheduler instead of retrying inside the request. An origin/account hash keys a session deadline (one minute by default, up to a day); it also gates manual attempts after a service-worker restart.

- HTTPS is mandatory except loopback development servers.
- Redirects are rejected.
- Provider requests cannot cross the configured origin.
- Segment and Blob uploads use create-only semantics.
- Existing immutable objects are accepted only after exact size and SHA-256 verification.
- Provider collisions stop the affected stream.
- ETag is the only accepted WebDAV conditional-replacement token.
- Bootstrap download and every segment/Blob transfer use declared and streamed size limits.

## Synchronization order

Upload:

1. Reuse or create a durable authenticated pending segment.
2. Upload referenced encrypted Blobs.
3. Upload the immutable segment.
4. Persist the new export checkpoint.

Download:

1. Enumerate remote streams other than the local device.
2. Download only the next expected segment for each stream.
3. Let the Host authenticate and atomically apply it.
4. Persist the local export checkpoint immediately.
5. Download and verify referenced missing Blobs.
6. Advance the remote stream cursor.

Missing parents, sequence gaps and digest collisions block only their stream and remain visible in diagnostics.

## Provider migration

The old extension `mdbx` provider is retired. Existing persisted accounts are kept as disabled legacy records and never opened by the MDBX2 Host. New accounts use an explicit MDBX2 generation marker. sql.js and the historical MDBX1 browser crypto/writer are removed after the Host-backed provider is active.

## Security review requirements

Adding `nativeMessaging` changes the extension permission surface and requires updates to the manifest audit. The Host manifest uses exact `allowed_origins`; installers never use a wildcard. Release checks build and test the Host from a pinned core revision and verify the executable hash included in the installer metadata.

The Native Host is part of the trusted computing base. Release packaging therefore includes Cargo dependency locking, license review, source revision verification, unit tests, protocol fuzz-style boundary tests and a Windows installer verification step.

The Windows x64 release is a separate reproducible ZIP containing the exact tested executable, per-user Chrome and Edge installer, uninstaller, manifest template, lockfile, license and executable metadata. Installation requires one or two explicit 32-character extension IDs and writes exact Native Messaging origins under `HKCU`.

## Compatibility claim

Automated tests can prove protocol, fixture and simulated WebDAV behavior. Full Android compatibility requires a real Android-created MDBX2 vault, real WebDAV segment exchange in both directions, edits on both clients, conflict handling, Blob transfer and Android reopen verification.
