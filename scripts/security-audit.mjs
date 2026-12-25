import { auditRuntimeCommands, readRuntimeAuditSources } from './runtime-command-audit.mjs';
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(resolve(root, "dist/manifest.json"), "utf8"));
const sourceManifest = JSON.parse(await readFile(resolve(root, "public/manifest.json"), "utf8"));
const scripts = ["background.js", "content.js", "main-world.js"];
const missing = scripts.filter((name) => !manifest.content_scripts?.some((entry) => entry.js?.includes(name)) && name !== "background.js");
if (missing.length || manifest.background?.service_worker !== "background.js") throw new Error(`Missing trusted extension scripts: ${missing.join(", ")}`);
if (!manifest.content_scripts.some((entry) => entry.world === "MAIN" && entry.js?.includes("main-world.js") && entry.run_at === "document_start")) throw new Error("MAIN-world Passkey bridge is not document_start.");
if (manifest.externally_connectable || manifest.optional_host_permissions || JSON.stringify(manifest.optional_permissions) !== JSON.stringify(['clipboardRead', 'clipboardWrite'])) throw new Error("Release manifest exposes an unexpected external or optional privilege surface.");
// favicon reads the browser's local icon cache in extension pages only; the
// _favicon endpoint remains absent from web-accessible resources below.
// sidePanel reuses the same trusted manager path and locked session; opening is an
// explicit popup click and does not grant a webpage access to the manager.
// offscreen runs the bundled MDBX Worker. Its URL and background sender are
// authenticated; neither the document nor engine files are web-accessible.
if (JSON.stringify(manifest.permissions) !== JSON.stringify(["alarms", "cookies", "favicon", "identity", "nativeMessaging", "offscreen", "sidePanel", "storage", "unlimitedStorage", "webNavigation"])) throw new Error("Release manifest permission set changed without a security review.");
if (manifest.side_panel?.default_path !== "index.html?surface=sidepanel" || manifest.action?.default_popup !== "popup.html") throw new Error("Side panel must reuse the reviewed manager without replacing the action popup.");
if (JSON.stringify(manifest.host_permissions) !== JSON.stringify(["http://*/*", "https://*/*"])) throw new Error("Release manifest host access changed without a security review.");
const csp = manifest.content_security_policy?.extension_pages || "";
for (const directive of ["script-src 'self' 'wasm-unsafe-eval'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"]) {
  if (!csp.includes(directive)) throw new Error(`Release CSP is missing: ${directive}`);
}
if (/unsafe-inline|(?<!wasm-)unsafe-eval/.test(csp)) throw new Error("Release CSP permits unsafe inline or JavaScript eval execution.");
const accessible = manifest.web_accessible_resources || [];
const localeResources = ["ja", "ko", "de", "es", "ru", "vi"].map((locale) => `locales/ui-${locale}.json`);
if (accessible.length !== 1 || JSON.stringify(accessible[0].resources) !== JSON.stringify(["icons/logo-256.png", ...localeResources]) || accessible[0].use_dynamic_url !== true) {
  throw new Error("Web-accessible resources are broader than the reviewed logo and offline language catalogs.");
}
// These public JSON resources contain UI text only. They cannot add executable code,
// vault data, or an open-ended resource path to the content-script surface.
const catalogKeys = Object.keys(JSON.parse(await readFile(resolve(root, "src/i18n/ui-en.json"), "utf8"))).sort();
for (const resource of localeResources) {
  const catalog = JSON.parse(await readFile(resolve(root, "dist", resource), "utf8"));
  if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)
      || JSON.stringify(Object.keys(catalog).sort()) !== JSON.stringify(catalogKeys)
      || Object.values(catalog).some((value) => typeof value !== "string")) throw new Error(`Invalid public UI catalog: ${resource}`);
}
if (JSON.stringify(sourceManifest) !== JSON.stringify(manifest)) throw new Error("Built manifest differs from the reviewed source manifest.");
const outputFiles = await readdir(resolve(root, "dist"), { recursive: true });
if (outputFiles.some((name) => String(name).endsWith(".map"))) throw new Error("Release output contains source maps.");
const forbidden = ["super-secret-value", "webdav-secret", "android-backup-secret", "passkey e2e master password", "localStorage", "sessionStorage"];
for (const name of scripts) {
  const source = await readFile(resolve(root, "dist", name), "utf8");
  for (const token of forbidden) if (source.includes(token)) throw new Error(`${name} contains forbidden token: ${token}`);
  // The release CSP is `script-src 'self' 'wasm-unsafe-eval'`, so any code-generation form a bundled
  // dependency drags in would fail at load rather than at review time.
  // SignalR's platform detector checks whether the worker has this property.
  // Exempt only that exact read-only probe, retaining the ban on all imports,
  // property accesses/aliases and dynamically loaded worker code.
  const executableSource = source.replaceAll('"importScripts"in self', 'false');
  for (const form of ["new Function", "eval(", "importScripts"]) {
    if (executableSource.includes(form)) throw new Error(`${name} contains a CSP-forbidden code-generation form: ${form}`);
  }
}
const background = await readFile(resolve(root, "dist/background.js"), "utf8");
if (!background.includes("TRUSTED_CONTEXTS")) throw new Error("Session storage is not restricted to trusted contexts.");
if (!background.includes("WEB_PAGE_REQUEST_TYPES") && !background.includes("CREDENTIAL_CAPTURE")) throw new Error("Background page-command allowlist is missing from the release.");
const runtimeSources = await readRuntimeAuditSources(root);
const { declaredTypes, handlers, webTypes, allowlistBlock, productionSource: backgroundSource } = auditRuntimeCommands(runtimeSources);
// onConnect APIs do not appear in ExtensionRequest. Audit their ownership separately.
const nearbyOwnerSource = await readFile(resolve(root, 'src/background/nearby-owner.ts'), 'utf8');
const nearbyContractSource = await readFile(resolve(root, 'src/nearby/manager-contract.ts'), 'utf8');
for (const guard of ['assertTrustedManagerPage(sender,', 'sender.frameId !== 0', 'sender.documentId',
  'sender.documentLifecycle', 'this.lease !== lease', 'request.id <= lease.lastId', 'if (lease.busy)',
  'lease.coordinator?.close()', 'clearTimeout(lease.timer)', "this.close('session-expired')", 'readNearbyManagerRequest(value)']) {
  if (!nearbyOwnerSource.includes(guard)) throw new Error(`Nearby manager ownership guard is missing: ${guard}`);
}
if (nearbyOwnerSource.indexOf('assertTrustedManagerPage(sender,') > nearbyOwnerSource.indexOf('port.onMessage.addListener(lease.message)'))
  throw new Error('Nearby manager sender must be authenticated before registering messages.');
if (!nearbyContractSource.includes("'monica-nearby-manager-v1'") || !nearbyContractSource.includes('default: invalid();'))
  throw new Error('Nearby manager port/strict request validation is missing.');
for (const field of ['trustedKey', 'replicaKey', 'privateKey', 'dataJson', 'snapshot', 'handle']) {
  if (new RegExp(`\\b${field}\\??\\s*:`).test(nearbyContractSource)) throw new Error(`Nearby manager accepts a forbidden raw field: ${field}`);
}
for (const hook of ['chrome.runtime.onConnect.addListener(port => nearbyOwner.attach(port))',
  "chrome.runtime.onSuspend.addListener(() => nearbyOwner.close('background-suspended'))",
  "nearbyOwner.close('session-changed')", "nearbyOwner.close('vault-locked')", "nearbyOwner.close('vault-restored')",
  "nearbyOwner.close('protection-changed')", "nearbyOwner.close('provider-changed')", 'nearbyOwner.sessionChanged(']) {
  if (!backgroundSource.includes(hook)) throw new Error(`Nearby production cancellation hook is missing: ${hook}`);
}
if (!backgroundSource.includes('if (isBrowserMdbxControlMessage(message)) return false;')) throw new Error('MDBX offscreen control messages must bypass the generic reply handler.');
const messageSource = await readFile(resolve(root, "src/runtime/messages.ts"), "utf8");
const accessSource = await readFile(resolve(root, 'src/background/request-access.ts'), 'utf8');
if (!handlers.has('MDBX2_HOST_STATUS') || handlers.has('MDBX_OPEN')) throw new Error('MDBX review requires MDBX2-only privileged commands.');
for (const type of ["CREDENTIAL_CAPTURE", "CREDENTIAL_PENDING", "CREDENTIAL_ACCEPT", "CREDENTIAL_DISMISS", "PASSKEY_BEGIN", "PASSKEY_UNLOCK_CONTINUE", "PASSKEY_ACCEPT", "PASSKEY_DISMISS"]) {
  if (!webTypes.has(type)) throw new Error(`Page request allowlist is missing ${type}.`);
}
for (const type of ['VAULT_BATCH_MUTATE', 'VAULT_AUTHENTICATED_EXPORT', 'VAULT_STORAGE_OVERVIEW', 'VAULT_RECOVERY_CLEAR', 'VAULT_AUTO_LOCK_GET', 'VAULT_AUTO_LOCK_SET', 'VAULT_PASSKEY_PRF_CREATION_GET', 'VAULT_PASSKEY_PRF_CREATION_SET']) {
  if (allowlistBlock.includes(type) || !handlers.get(type)?.includes('assertManagerPage(sender)')) throw new Error(`Export/recovery command ${type} is not manager-only.`);
}
if (!handlers.get('VAULT_RECOVERY_CLEAR')?.includes('request.confirmed !== true') || !handlers.get('VAULT_EXPORT_ENCRYPTED')?.includes('throw')) throw new Error('Recovery confirmation or legacy export denial is missing.');
const projectCommands = [...declaredTypes].filter(type=>type.startsWith('VAULT_PASSWORD_PROJECT_') || type.startsWith('VAULT_KEEPASS_PROJECT_'));
for (const type of projectCommands) {
  if (new RegExp(`["']${type}["']`).test(allowlistBlock) || !handlers.get(type).includes('assertManagerPage(sender)'))
    throw new Error(`Password project request ${type} is not restricted to the manager page.`);
}
for (const type of ['BITWARDEN_PENDING_TRANSFERS', 'BITWARDEN_CANCEL_UNWRITTEN_TRANSFER', 'BITWARDEN_KEEP_BOTH_TRANSFER']) {
  if (new RegExp(`["']${type}["']`).test(allowlistBlock) || !handlers.get(type)?.includes('assertManagerPage(sender)'))
    throw new Error(`Bitwarden batch recovery request ${type} is not restricted to the manager page.`);
}
for (const type of ['VAULT_PASSWORD_PROJECT_REMOVE', 'VAULT_PASSWORD_PROJECT_RESTORE', 'VAULT_KEEPASS_PROJECT_REMOVE', 'VAULT_KEEPASS_PROJECT_RESOLVE', 'VAULT_KEEPASS_PROJECT_RECOVERY_DELETE']) {
  if (!handlers.get(type)?.includes('request.confirmed !== true')) throw new Error(`Password project request ${type} lacks explicit confirmation.`);
}
for (const type of ["PASSKEY_VERIFICATION_CONTEXT", "PASSKEY_VERIFY_PASSWORD", "PASSKEY_VERIFY_HELLO", "PASSKEY_CANCEL_VERIFICATION"]) {
  if (allowlistBlock.includes(`"${type}"`)) throw new Error(`Passkey identity verification request ${type} is exposed to web pages.`);
  if (!handlers.has(type)) throw new Error(`Passkey identity verification handler ${type} is missing.`);
}
const steamTypes = [...messageSource.matchAll(/type:\s*"(STEAM_[A-Z0-9_]+)"/g)].map((match) => match[1]);
for (const type of steamTypes) if (allowlistBlock.includes(`"${type}"`)) throw new Error(`Privileged Steam request ${type} is exposed to web pages.`);
const mdbx2Types = [...messageSource.matchAll(/type:\s*"(MDBX2_[A-Z0-9_]+)"/g)].map((match) => match[1]);
for (const type of mdbx2Types) {
  if (allowlistBlock.includes(`"${type}"`)) throw new Error(`Privileged MDBX2 request ${type} is exposed to web pages.`);
  if (!handlers.get(type)?.includes("assertManagerPage(sender)")) throw new Error(`MDBX2 request ${type} is not restricted to the manager page.`);
}
if (!accessSource.includes('chrome.runtime.getURL("index.html")')) throw new Error("MDBX2 manager-page origin check is missing.");
if (
  !backgroundSource.includes("const mdbx2SyncCoordinator = new Mdbx2SyncCoordinator(mdbx2NativeClient, undefined, mdbx2RemoteFactory);")
  || !backgroundSource.includes('if (input.transport === "onedrive") return oneDriveSessions.mdbx2OneDriveClient(input);')
  || !backgroundSource.includes('return new Mdbx2WebDavClient({ baseUrl: normalizeServerUrl(input.baseUrl), username: input.username, password: input.password });')
  || !backgroundSource.includes("const mdbx2Provider = new Mdbx2Provider(mdbx2NativeClient, mdbx2SyncCoordinator);")
  || !backgroundSource.includes("providers.register(mdbx2Provider);")
) {
  throw new Error("MDBX2 Provider is not registered through the reviewed Native Host client.");
}
if (!backgroundSource.includes("mdbx2Provider.lock();") || !backgroundSource.includes("mdbx2Provider.lockAccount(request.providerId);")) {
  throw new Error("MDBX2 decrypted compatibility caches are not cleared on lock and provider removal.");
}
for (const legacyType of ["MDBX_OPEN", "MDBX_STATUS", "MDBX_EXPORT_FILE", "MDBX_LOCK"]) {
  if (messageSource.includes(`"${legacyType}"`) || backgroundSource.includes(`"${legacyType}"`)) throw new Error(`Legacy MDBX1 runtime request remains exposed: ${legacyType}.`);
}
const steamRequestDeclarations = messageSource.split("\n").filter((line) => line.includes('type: "STEAM_'));
for (const field of ["accessToken", "refreshToken", "identitySecret", "sharedSecret", "steamLoginSecure"]) {
  if (steamRequestDeclarations.some((line) => line.includes(field))) throw new Error(`Steam runtime request exposes credential field: ${field}.`);
}
const revocationDeclaration = steamRequestDeclarations.find((line) => line.includes('"STEAM_REVOKE_AUTHORIZED_DEVICE"')) || "";
if (revocationDeclaration.includes("password") && !revocationDeclaration.includes("confirmed: true")) throw new Error("Steam revocation password request is missing explicit confirmation.");
for (const line of steamRequestDeclarations.filter((entry) => entry.includes("password") && !entry.includes('"STEAM_REVOKE_AUTHORIZED_DEVICE"'))) throw new Error(`Unexpected Steam password field: ${line}`);
const contentSource = await readFile(resolve(root, "src/content/index.ts"), "utf8");
if (!contentSource.includes("sender.id !== chrome.runtime.id") || !contentSource.includes("isBoundedBridgeRequest")) throw new Error("Content-script message or Passkey bridge sender limits are missing.");
for (const name of ["content.js", "main-world.js"]) {
  const source = await readFile(resolve(root, "dist", name), "utf8");
  if (source.includes("com.monica_pass.mdbx2") || source.includes("connectNative")) throw new Error(`${name} contains a forbidden Native Messaging reference.`);
}
console.log("Security audit passed: encrypted/trusted runtime output contains no fixture secrets or source maps.");
console.log(`Parsed ${declaredTypes.size} runtime commands, including ${projectCommands.length} manager-only password project commands.`);
console.log('Audited the dedicated nearby manager port: document ownership, bounded requests, redaction and lifecycle cancellation.');
