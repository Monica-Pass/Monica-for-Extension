import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { hostRust } from "./mdbx2-host-build.mjs";

const root = resolve(import.meta.dirname, "..");
const hostRoot = resolve(root, "native", "mdbx2-host");
const coreRevision = "903920d3fb3f8a7acee25da683b6c5c97f49bb51";

const [manifest, lockfile, toolchain, hostManifest, installer, uninstaller, runtime, windowsHello, contract] = await Promise.all([
  readFile(resolve(hostRoot, "Cargo.toml"), "utf8"),
  readFile(resolve(hostRoot, "Cargo.lock"), "utf8"),
  readFile(resolve(hostRoot, "rust-toolchain.toml"), "utf8"),
  readFile(resolve(hostRoot, "host-manifest.template.json"), "utf8"),
  readFile(resolve(hostRoot, "install-host.ps1"), "utf8"),
  readFile(resolve(hostRoot, "uninstall-host.ps1"), "utf8"),
  readFile(resolve(hostRoot, "src", "runtime.rs"), "utf8"),
  readFile(resolve(hostRoot, "src", "windows_hello.rs"), "utf8"),
  readFile(resolve(root, "src", "providers", "mdbx2", "native-contract.ts"), "utf8")
]);

if (!manifest.includes('mdbx-ffi = { path = "vendor/mdbx/crates/mdbx-ffi" }') || !manifest.includes('mdbx-core = { path = "vendor/mdbx/crates/mdbx-core" }')) throw new Error("MDBX2 Host must use the verified MDBX3 runtime source.");
if (!manifest.includes('uniffi = "=0.31.1"')) throw new Error("MDBX2 Host UniFFI version is not pinned to the Android release version.");
if (lockfile.includes('git+https://github.com/Monica-Pass/Mdbx')) throw new Error("MDBX2 Host Cargo.lock still resolves an unpatched Git dependency.");
const provenance = JSON.parse(await readFile(resolve(hostRoot, "ENGINE-PROVENANCE.json"), "utf8"));
if (provenance.source.commit !== coreRevision || provenance.source.tree !== "757b10400d89d5585d5d6e0df5ee423a6d48c9de"
  || provenance.runtime.writable_storage_format !== "MDBX-3" || provenance.extension_overlays.length !== 10
  || Object.keys(provenance.files).length !== 215) throw new Error("MDBX3 Host runtime provenance mismatch.");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const normalize = (path, bytes) => /\.(rs|toml|lock|md|json)$/.test(path) || path === "LICENSE" ? Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n")) : bytes;
const lanProvenance = JSON.parse(await readFile(resolve(hostRoot, "LAN-PROVENANCE.json"), "utf8"));
if (lanProvenance.source.commit !== "202cdeaea16dfae9cf03e1a69a4afd40b235923d" || lanProvenance.source.directory !== "Monica for Android/rust-lan-sync") throw new Error("Nearby protocol source must match the reviewed Android snapshot.");
if (!manifest.includes('monica-lan-sync = { path = "vendor/monica-lan-sync" }')) throw new Error("Nearby Host must use the pinned local Android protocol core.");
if (Object.keys(lanProvenance.files).length !== 22) throw new Error("Nearby source inventory differs.");
const lanExtensionHashes = {};
const lanAddedHashes = {};
for (const overlay of lanProvenance.extension_overlays || []) {
  if (!overlay.patch?.startsWith('runtime-patches/') || overlay.patch.includes('..')) throw new Error('Invalid nearby extension overlay path.');
  if (sha256(await readFile(resolve(hostRoot, overlay.patch))) !== overlay.patch_sha256) throw new Error(`Nearby extension overlay hash differs: ${overlay.id}.`);
  if (Object.keys(overlay.files).length !== Object.keys(overlay.base_files).length) throw new Error('Nearby extension overlay file inventory differs.');
  for (const [path, hash] of Object.entries(overlay.files)) {
    if (!(lanProvenance.files[path] || lanAddedHashes[path]) || (lanExtensionHashes[path] || lanProvenance.files[path] || lanAddedHashes[path]) !== overlay.base_files[path]) throw new Error(`Nearby extension overlay baseline differs: ${path}.`);
    lanExtensionHashes[path] = hash;
  }
  for (const [path, hash] of Object.entries(overlay.added_files || {})) {
    if (!/^src\/[a-z_]+\.rs$/.test(path) || lanProvenance.files[path] || lanAddedHashes[path] || !/^[a-f0-9]{64}$/.test(hash)) throw new Error(`Invalid nearby added source: ${path}.`);
    lanAddedHashes[path] = hash;
  }
}
const lanFinalFiles = { ...lanProvenance.files, ...lanAddedHashes };
const lanSourceRoot = resolve(hostRoot, 'vendor', 'monica-lan-sync', 'src');
const lanSourceNames = (await readdir(lanSourceRoot, { recursive: true, withFileTypes: true }))
  .filter(entry => !entry.isDirectory()).map(entry => {
    if (!entry.isFile()) throw new Error('Unexpected nearby source entry.');
    return resolve(entry.parentPath, entry.name).slice(lanSourceRoot.length + 1).replaceAll('\\', '/');
  });
if (lanSourceNames.some(name => !lanFinalFiles[`src/${name}`]) || lanSourceNames.length !== Object.keys(lanFinalFiles).filter(path => path.startsWith('src/')).length) throw new Error('Nearby compiled source inventory differs.');
for (const [path, expected] of Object.entries(lanFinalFiles)) {
  if (!/^(?:Cargo\.(?:toml|lock)|LICENSE|src\/(?:(?:rtc|transport)\/)?[a-z_]+\.rs)$/.test(path)) throw new Error("Invalid nearby provenance path.");
  if (sha256(normalize(path, await readFile(resolve(hostRoot, "vendor", "monica-lan-sync", path)))) !== (lanExtensionHashes[path] || expected)) throw new Error(`Nearby source differs from its recorded baseline/overlay: ${path}.`);
}
const extensionHashes = {};
for (const overlay of provenance.extension_overlays || []) {
  if (!overlay.patch?.startsWith('runtime-patches/') || overlay.patch.includes('..')) throw new Error('Invalid extension overlay path.');
  if (sha256(await readFile(resolve(hostRoot, overlay.patch))) !== overlay.patch_sha256) throw new Error(`Extension overlay hash differs: ${overlay.id}.`);
  if (Object.keys(overlay.files).length !== Object.keys(overlay.base_files).length) throw new Error('Extension overlay file inventory differs.');
  for (const [path, hash] of Object.entries(overlay.files)) {
    if (!provenance.files[path] || (extensionHashes[path] || provenance.files[path]) !== overlay.base_files[path]) throw new Error(`Extension overlay baseline differs: ${path}.`);
    extensionHashes[path] = hash;
  }
}
for (const [path, expected] of Object.entries(provenance.files)) {
  if (path.includes("..") || path.startsWith("/")) throw new Error("Invalid runtime provenance path.");
  const actual = sha256(normalize(path, await readFile(resolve(hostRoot, "vendor", "mdbx", path))));
  if (actual !== (extensionHashes[path] || expected)) throw new Error(`MDBX2 vendored source changed: ${path}.`);
}
const vendor = resolve(hostRoot, "vendor", "mdbx");
for (const entry of await readdir(vendor, { recursive: true, withFileTypes: true })) {
  if (entry.isDirectory()) continue;
  const path = resolve(entry.parentPath, entry.name).slice(vendor.length + 1).replaceAll("\\", "/");
  if (!entry.isFile() || (path !== ".gitignore" && !Object.hasOwn(provenance.files, path))) throw new Error(`Unexpected MDBX3 source: ${path}.`);
}
if (!runtime.includes(`MDBX_CORE_REVISION: &str = "${coreRevision}"`) || !contract.includes(`MDBX2_CORE_REVISION = "${coreRevision}"`)) throw new Error("MDBX2 runtime and extension revision gates differ.");
for (const capability of ["supportsNativeObjectIdentity", "supportsObjectRevisionPreconditions", "supportsLosslessJson", "supportsAtomicObjectAttachmentMove", "supportsVaultWriteRevision", "supportsObjectRestore"]) {
  if (!runtime.includes(`"${capability}": true`)) throw new Error(`MDBX2 Host is missing ${capability}.`);
}
if (!toolchain.includes(`channel = "${hostRust}"`)) throw new Error("MDBX2 Host Rust toolchain differs from the pinned host release toolchain.");

const parsedHostManifest = JSON.parse(hostManifest);
if (parsedHostManifest.name !== "com.monica_pass.mdbx2" || parsedHostManifest.type !== "stdio") {
  throw new Error("MDBX2 native-host manifest identity changed without review.");
}
if (!Array.isArray(parsedHostManifest.allowed_origins) || parsedHostManifest.allowed_origins.length !== 1) {
  throw new Error("MDBX2 native-host manifest must contain one installer-substituted exact origin.");
}
const allowedOrigin = parsedHostManifest.allowed_origins[0];
if (allowedOrigin !== "chrome-extension://__EXTENSION_ID__/" || allowedOrigin.includes("*")) {
  throw new Error("MDBX2 native-host manifest contains an unreviewed origin pattern.");
}
if (parsedHostManifest.path !== "__HOST_EXECUTABLE_PATH__") {
  throw new Error("MDBX2 native-host manifest path must be supplied by the installer.");
}
if (!installer.includes('"^[a-p]{32}$"') || installer.includes("chrome-extension://*/")) {
  throw new Error("MDBX2 Host installer must validate exact Chrome extension IDs and forbid wildcard origins.");
}
for (const registryPath of ["Google\\Chrome\\NativeMessagingHosts", "Microsoft\\Edge\\NativeMessagingHosts"]) {
  if (!installer.includes(registryPath) || !uninstaller.includes(registryPath)) throw new Error(`MDBX2 Host installer lifecycle is missing ${registryPath}.`);
}
if (!uninstaller.includes("GetPathRoot") || !uninstaller.includes("-LiteralPath $InstallRoot -Recurse")) {
  throw new Error("MDBX2 Host uninstaller is missing its reviewed absolute-path deletion guard.");
}
for (const required of ['"history.list"', '"history.diff"', '"history.revert"', 'MAX_HISTORY_PAGE_SIZE', 'MAX_HISTORY_RESULT_BYTES', 'MAX_HISTORY_REVERT_ITEMS', '"supportsHistoryDiff": true', '"supportsHistoryRevert".to_string()']) {
  if (!runtime.includes(required)) throw new Error(`MDBX2 Host history boundary is missing ${required}.`);
}
for (const required of ['"collection.list"', '"collection.create"', '"collection.rename"', '"collection.move"', '"collection.delete"', '"collection.restore"', 'MAX_COLLECTION_TITLE_BYTES', 'MAX_COLLECTION_RESULT_BYTES', '"supportsCollectionMutation".to_string()']) {
  if (!runtime.includes(required)) throw new Error(`MDBX2 Host Collection boundary is missing ${required}.`);
}
for (const required of ['"vault.diagnostics"', 'MAX_VAULT_DIAGNOSTIC_CATEGORIES', 'MAX_VAULT_HEALTH_ISSUE_KINDS', 'MAX_VAULT_DIAGNOSTICS_RESULT_BYTES', '"supportsVaultDiagnostics".to_string()', '"supportsVaultHealthIssueKinds".to_string()', 'vault_health_projection', 'safe_vault_health_issue_kind']) {
  if (!runtime.includes(required)) throw new Error(`MDBX2 Host diagnostics boundary is missing ${required}.`);
}
for (const required of ['"vault.tiga"', 'MAX_VAULT_TIGA_RESULT_BYTES', 'MAX_VAULT_TIGA_UNLOCK_METHODS', 'MAX_VAULT_TIGA_BROWSER_LIMITATIONS', '"supportsVaultTigaPosture".to_string()', 'vault_tiga_report']) {
  if (!runtime.includes(required)) throw new Error(`MDBX2 Host Tiga posture boundary is missing ${required}.`);
}
for (const required of ['"snapshot.prune.plan"', '"snapshot.prune.execute"', 'MAX_SNAPSHOT_PRUNE_CANDIDATES', 'MAX_SNAPSHOT_PRUNE_KEEP_LATEST', '"supportsSnapshotPrune".to_string()']) {
  if (!runtime.includes(required)) throw new Error(`MDBX2 Host snapshot prune boundary is missing ${required}.`);
}
for (const required of ['"conflict.list"', '"conflict.resolve"', 'MAX_CONFLICT_PAGE_SIZE', 'MAX_CONFLICT_RESULT_BYTES', '"supportsConflictResolution": true', 'conflict-resolutions.state.']) {
  if (!runtime.includes(required)) throw new Error(`MDBX2 Host conflict boundary is missing ${required}.`);
}
for (const required of ['"attachment.list"', '"attachment.read.begin"', '"attachment.upload.begin"', '"attachment.delete"', 'MAX_ATTACHMENT_BYTES', 'MAX_ATTACHMENT_MEMORY_BYTES', '"supportsAttachmentManagement": true', 'Zeroizing<Vec<u8>>']) {
  if (!runtime.includes(required)) throw new Error(`MDBX2 Host attachment boundary is missing ${required}.`);
}
for (const required of ["GetForegroundWindow", "hello-window-unavailable", "binding-record-invalid", "credential_bytes", "confirmation-required", "hello_native_failure", "hello_client_data"]) {
  if (!windowsHello.includes(required)) throw new Error(`MDBX2 Host Windows Hello boundary is missing ${required}.`);
}
if ((windowsHello.match(/dwAuthenticatorAttachment: WEBAUTHN_AUTHENTICATOR_ATTACHMENT_PLATFORM/g) || []).length !== 2
  || (windowsHello.match(/dwUserVerificationRequirement: WEBAUTHN_USER_VERIFICATION_REQUIREMENT_REQUIRED/g) || []).length !== 2
  || windowsHello.includes("WEBAUTHN_AUTHENTICATOR_ATTACHMENT_ANY")) throw new Error("Windows Hello must require the local platform authenticator and user verification for enrollment and unlock.");
for (const required of ["MDBX2_MAX_HISTORY_PAGE_SIZE", "MDBX2_MAX_HISTORY_RESULT_BYTES", "MDBX2_MAX_HISTORY_REVERT_ITEMS", "supportsHistoryDiff: true", "supportsHistoryRevert: true"]) {
  if (!contract.includes(required)) throw new Error(`MDBX2 extension history contract is missing ${required}.`);
}
for (const required of ["MDBX2_MAX_COLLECTION_TITLE_BYTES", "MDBX2_MAX_COLLECTION_RESULT_BYTES", "supportsCollectionMutation: true", '"collection.create"', '"collection.restore"']) {
  if (!contract.includes(required)) throw new Error(`MDBX2 extension Collection contract is missing ${required}.`);
}
for (const required of ["MDBX2_MAX_VAULT_DIAGNOSTIC_CATEGORIES", "MDBX2_MAX_VAULT_HEALTH_ISSUE_KINDS", "MDBX2_MAX_VAULT_DIAGNOSTICS_RESULT_BYTES", "supportsVaultDiagnostics: true", "supportsVaultHealthIssueKinds: true", '"vault.diagnostics"', "Mdbx2VaultDiagnosticsReport"]) {
  if (!contract.includes(required)) throw new Error(`MDBX2 extension diagnostics contract is missing ${required}.`);
}
for (const required of ["MDBX2_MAX_VAULT_TIGA_RESULT_BYTES", "MDBX2_MAX_VAULT_TIGA_UNLOCK_METHODS", "MDBX2_MAX_VAULT_TIGA_BROWSER_LIMITATIONS", "supportsVaultTigaPosture: true", '"vault.tiga"', "Mdbx2VaultTigaPosture"]) {
  if (!contract.includes(required)) throw new Error(`MDBX2 extension Tiga posture contract is missing ${required}.`);
}
for (const required of ["MDBX2_MAX_SNAPSHOT_PRUNE_CANDIDATES", "MDBX2_MAX_SNAPSHOT_PRUNE_KEEP_LATEST", "supportsSnapshotPrune: true", '"snapshot.prune.plan"', '"snapshot.prune.execute"']) {
  if (!contract.includes(required)) throw new Error(`MDBX2 extension snapshot prune contract is missing ${required}.`);
}
for (const required of ["MDBX2_MAX_CONFLICT_PAGE_SIZE", "MDBX2_MAX_CONFLICT_RESULT_BYTES", "supportsConflictResolution: true"]) {
  if (!contract.includes(required)) throw new Error(`MDBX2 extension conflict contract is missing ${required}.`);
}
for (const required of ["MDBX2_MAX_ATTACHMENT_BYTES", "MDBX2_MAX_ATTACHMENT_MEMORY_BYTES", "supportsAttachmentManagement: true", '"attachment.upload.finish"']) {
  if (!contract.includes(required)) throw new Error(`MDBX2 extension attachment contract is missing ${required}.`);
}

console.log(`Verified MDBX2 Host pin ${coreRevision} with ${(provenance.extension_overlays || []).length} explicit extension overlays and ${Object.keys(provenance.files).length} vendored files, Rust ${hostRust}, UniFFI 0.31.1, lossless JSON/native identity/revision boundaries, exact-origin installer, Windows Hello, Collection, diagnostics, Tiga, history, snapshot, conflict and attachment boundaries.`);
