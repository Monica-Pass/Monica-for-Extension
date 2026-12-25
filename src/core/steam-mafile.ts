import { parseLosslessJson, jsonScalarText } from "./lossless-json";
import type { TotpItem } from "./model";

export interface SteamMaFileData {
  accountName: string;
  steamId?: string;
  deviceId?: string;
  sharedSecretBase64: string;
  identitySecret?: string;
  revocationCode?: string;
  tokenGid?: string;
  accessToken?: string;
  refreshToken?: string;
  steamLoginSecure?: string;
  rawJson: string;
}

export interface SteamMaFileBundleEntry {
  name: string;
  content: string;
}

const STEAM_ID_KEYS = ["steamid", "steam_id", "SteamID", "steam64", "steam_id64", "steamID64", "SteamID64", "sbeamid", "steamId", "steamID", "steamId64", "steamid64"];
const LOGIN_KEYS = ["SteamLoginSecure", "steamLoginSecure", "steam_login_secure"];
const ZERO_ACCOUNT = "76561197960265728";
const ID_CONFLICT = "maFile 中的 SteamID 与其他字段或当前账号不一致，无法导入。";

/** Stored attachments and export round trips may contain older, inconsistent aliases. */
export function parseSteamMaFile(content: string, fileName = "", mode: "stored" | "import" = "stored"): SteamMaFileData {
  let root: Record<string, unknown>;
  try { root = parseLosslessJson(content.trim()) as Record<string, unknown>; }
  catch { throw new Error("maFile 不是明文 JSON；加密 maFile 需要先在 Android/桌面客户端解密。"); }
  if (!root || typeof root !== "object" || Array.isArray(root)) throw new Error("maFile 根结构无效。");
  const session = record(first(root, "Session", "session"));
  const { steamId, steamLoginSecure, cookieToken } = readIdentity(root, fileName, mode === "import");
  const accountName = text(first(root, "account_name", "accountName", "AccountName")) || text(first(session, "AccountName", "account_name")) || (mode === "import" && steamId) || fileName.replace(/\.maFile(?:\.json)?$/i, "") || "Steam";
  const sharedSecretBase64 = normalizeSharedSecret(text(first(root, "shared_secret", "sharedSecret", "uri", "otp_uri", "otpauth_uri", "steam_uri")));
  if (!sharedSecretBase64) throw new Error("maFile 缺少有效 shared_secret。");
  return {
    accountName,
    steamId,
    deviceId: optional(first(root, "device_id", "deviceId")) || optional(first(session, "DeviceID", "device_id", "deviceId")),
    sharedSecretBase64,
    identitySecret: optional(first(root, "identity_secret", "identitySecret")),
    revocationCode: optional(first(root, "revocation_code", "revocationCode")),
    tokenGid: optional(first(root, "token_gid", "tokenGid")),
    accessToken: optional(first(root, "access_token", "accessToken", "oauth_token", "OAuthToken")) || optional(first(session, "AccessToken", "access_token", "OAuthToken", "oauth_token")) || cookieToken,
    refreshToken: optional(first(root, "refresh_token", "refreshToken")) || optional(first(session, "RefreshToken", "refresh_token")),
    steamLoginSecure,
    rawJson: mode === "import" ? JSON.stringify(root) : content
  };
}

function readLogin(value: unknown) {
  const login = typeof value === "string" ? value.trim().replace(/%7c%7c/gi, "||") : "";
  const separator = login.indexOf("||");
  return {
    login,
    id: separator < 0 ? undefined : steamIdValue(login.slice(0, separator)),
    token: separator < 0 ? undefined : optional(login.slice(separator + 2))
  };
}

function readIdentity(root: Record<string, unknown>, fileName: string, importing: boolean) {
  const sessions = [record(root.Session), record(root.session)];
  const ids = new Set<string>();
  let hasPlaceholder = false;
  for (const source of [root, ...sessions]) {
    for (const key of STEAM_ID_KEYS) {
      const id = steamIdValue(source[key]);
      if (id === ZERO_ACCOUNT) {
        hasPlaceholder = true;
        // A later read of raw JSON must not restore a zero-account association.
        if (importing) delete source[key];
      } else if (id) ids.add(id);
    }
  }
  let selectedLogin: ReturnType<typeof readLogin> | undefined;
  for (const source of [...sessions, root]) {
    for (const key of LOGIN_KEYS) {
      const cookie = readLogin(source[key]);
      if (!cookie.login) continue;
      if (cookie.id === ZERO_ACCOUNT && importing) {
        delete source[key];
        continue;
      }
      if (cookie.id === ZERO_ACCOUNT) hasPlaceholder = true;
      else if (cookie.id) ids.add(cookie.id);
      selectedLogin ??= cookie;
    }
  }
  if (importing && ids.size > 1) throw new Error(ID_CONFLICT);
  let steamId = ids.values().next().value;
  if (importing) {
    // Only an actual file name is a fallback. Stored callers may pass a vault title.
    const name = fileName.split(/[\\/]/).pop() || "";
    const fileId = name.match(/(?:^|\D)(7656119\d{10})(?!\d)/)?.[1];
    if (!steamId && fileId !== ZERO_ACCOUNT) steamId = fileId;
    if (steamId) {
      // Older storage adapters rehydrate the account from the canonical root key.
      if (steamIdValue(root.steamid) !== steamId) root.steamid = steamId;
      delete root.monica_missing_steamid;
      delete root.monicaMissingSteamId;
      delete root.monica_local_steamid;
      delete root.monicaLocalSteamId;
    }
    if (selectedLogin?.id && selectedLogin.token && !root.steamLoginSecure) root.steamLoginSecure = selectedLogin.login;
  } else if (!steamId && hasPlaceholder) steamId = ZERO_ACCOUNT;
  return { steamId, steamLoginSecure: selectedLogin?.login, cookieToken: selectedLogin?.token };
}

/** Validate before changing the draft, including the saved account even if its ID was edited. */
export function assertSteamMaFileImport(value: SteamMaFileData, draftSteamId: string, current?: TotpItem): void {
  const saved = current?.otpType === "STEAM" ? current : undefined;
  const stored = saved?.steamRawJson ? parseSteamMaFile(saved.steamRawJson, "", "import") : undefined;
  const cookie = readLogin(saved?.steamLoginSecure);
  const expected = [steamIdValue(draftSteamId), steamIdValue(saved?.steamId), stored?.steamId, cookie.id];
  if (expected.some(id => id && id !== ZERO_ACCOUNT && id !== value.steamId)) throw new Error(ID_CONFLICT);
  if (!saved) return;
  const shared = normalizeSharedSecret(saved.steamSharedSecretBase64 || saved.secret) || stored?.sharedSecretBase64;
  const identity = saved.steamIdentitySecret || stored?.identitySecret;
  if ((shared && shared !== value.sharedSecretBase64) ||
      (identity && identity !== value.identitySecret) ||
      ((saved.steamAccessToken || stored?.accessToken || cookie.token) && !value.accessToken) ||
      ((saved.steamRefreshToken || stored?.refreshToken) && !value.refreshToken)) {
    throw new Error("maFile 与当前验证器的密钥不一致或缺少已有的会话信息，无法导入。");
  }
}

/** Parse a plain or Android encrypted maFile from a selected maFile/manifest pair. */
export async function parseSteamMaFileBundle(entries: readonly SteamMaFileBundleEntry[], password = ""): Promise<SteamMaFileData> {
  const maFile = entries.find((entry) => /\.mafile(?:\.json)?$/i.test(entry.name))
    || entries.find((entry) => entry.name.toLowerCase().endsWith(".json") && !/manifest\.json$/i.test(entry.name));
  if (!maFile) throw new Error("未选择 maFile 文件。");
  const trimmed = maFile.content.trim();
  if (trimmed.startsWith("{")) return parseSteamMaFile(trimmed, maFile.name, "import");
  const manifestEntry = entries.find((entry) => /(?:^|[\\/])manifest\.json$/i.test(entry.name));
  if (!manifestEntry) throw new Error("加密 maFile 需要同时选择 manifest.json。");
  if (!password) throw new Error("加密 maFile 需要输入密码。");
  const manifest = parseManifest(manifestEntry.content);
  const fileName = maFile.name.replace(/^.*[\\/]/, "");
  const metadata = manifest.find((entry) => entry.filename === fileName) || (manifest.length === 1 ? manifest[0] : undefined);
  if (!metadata?.salt || !metadata.iv) throw new Error("manifest.json 中没有匹配 maFile 的加密参数。");
  const plaintext = await decryptSteamMaFileText(trimmed, password, metadata.salt, metadata.iv);
  return parseSteamMaFile(plaintext, fileName, "import");
}

export async function decryptSteamMaFileText(encryptedBase64: string, password: string, saltBase64: string, ivBase64: string): Promise<string> {
  if (!password) throw new Error("加密 maFile 需要输入密码。");
  const salt = decodeBase64Bytes(saltBase64);
  const iv = decodeBase64Bytes(ivBase64);
  const ciphertext = decodeBase64Bytes(encryptedBase64.trim());
  if (salt.length === 0 || iv.length !== 16 || ciphertext.length === 0) throw new Error("加密 maFile 的 manifest 参数无效。");
  const baseKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt as BufferSource, iterations: 50_000, hash: "SHA-1" }, baseKey, { name: "AES-CBC", length: 256 }, false, ["decrypt"]);
  try {
    const plaintext = await crypto.subtle.decrypt({ name: "AES-CBC", iv: iv as BufferSource }, key, ciphertext as BufferSource);
    return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
  } catch {
    throw new Error("无法解密 maFile，请检查密码和 manifest.json。");
  }
}

export function exportSteamMaFile(item: TotpItem): string {
  const previous = item.steamRawJson ? parseSteamMaFile(item.steamRawJson, item.title) : undefined;
  const root = item.steamRawJson ? parseLosslessJson(item.steamRawJson) as Record<string, unknown> : {};
  const set = (aliases: string[], value: string | undefined, before: string | undefined, sessionAliases: string[] = []) => {
    if (previous && (value ?? "") === (before ?? "")) return;
    const targets = aliases.filter(key => Object.prototype.hasOwnProperty.call(root, key));
    for (const key of targets.length ? targets : [aliases[0]]) root[key] = value ?? "";
    for (const sessionKey of ["Session", "session"]) {
      const session = record(root[sessionKey]);
      for (const key of sessionAliases) if (Object.prototype.hasOwnProperty.call(session, key)) session[key] = value ?? "";
    }
  };
  set(["account_name", "accountName", "AccountName"], item.accountName ?? item.title, previous?.accountName, ["AccountName", "account_name"]);
  set(STEAM_ID_KEYS, item.steamId, previous?.steamId, STEAM_ID_KEYS);
  set(["device_id", "deviceId"], item.steamDeviceId, previous?.deviceId, ["DeviceID", "device_id", "deviceId"]);
  set(["shared_secret", "sharedSecret"], item.steamSharedSecretBase64 || item.secret, previous?.sharedSecretBase64);
  set(["identity_secret", "identitySecret"], item.steamIdentitySecret, previous?.identitySecret);
  set(["revocation_code", "revocationCode"], item.steamRevocationCode, previous?.revocationCode);
  set(["token_gid", "tokenGid"], item.steamTokenGid, previous?.tokenGid);
  set(["access_token", "accessToken", "oauth_token", "OAuthToken"], item.steamAccessToken, previous?.accessToken, ["AccessToken", "access_token", "OAuthToken", "oauth_token"]);
  set(["refresh_token", "refreshToken"], item.steamRefreshToken, previous?.refreshToken, ["RefreshToken", "refresh_token"]);
  set(["steamLoginSecure", "steam_login_secure", "SteamLoginSecure"], item.steamLoginSecure, previous?.steamLoginSecure, LOGIN_KEYS);
  return JSON.stringify(root, null, 2);
}

function normalizeSharedSecret(input: string): string {
  let value = input.trim();
  if (/^steam:\/\//i.test(value)) value = decodeURIComponent(value.replace(/^steam:\/\//i, "").split(/[?#]/, 1)[0]);
  else if (/^otpauth:\/\//i.test(value)) value = new URL(value).searchParams.get("secret") || "";
  const compact = value.replace(/\s+/g, "");
  // Padless [A-Z2-7] only, aligned with `isSteamSharedSecretBase64` in totp.ts: a padded base64 secret whose data chars all fit the base32 alphabet must stay base64.
  if (/^[A-Z2-7]+$/i.test(compact) && compact.length >= 32) return bytesToBase64(decodeBase32(compact));
  try { const bytes = Uint8Array.from(atob(padBase64(compact)), (character) => character.charCodeAt(0)); return bytes.length ? bytesToBase64(bytes) : ""; } catch { return ""; }
}

function decodeBase32(value: string): Uint8Array { const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; const bytes: number[] = []; let buffer = 0; let bits = 0; for (const character of value.toUpperCase().replace(/[\s=-]/g, "")) { const index = alphabet.indexOf(character); if (index < 0) return new Uint8Array(); buffer = (buffer << 5) | index; bits += 5; if (bits >= 8) { bits -= 8; bytes.push((buffer >>> bits) & 255); } } return Uint8Array.from(bytes); }
function bytesToBase64(bytes: Uint8Array): string { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); }
function padBase64(value: string): string { const normalized = value.replace(/-/g, "+").replace(/_/g, "/"); return normalized + "=".repeat((4 - normalized.length % 4) % 4); }
function decodeBase64Bytes(value: string): Uint8Array {
  try { const binary = atob(padBase64(value.replace(/\s+/g, ""))); return Uint8Array.from(binary, (character) => character.charCodeAt(0)); }
  catch { return new Uint8Array(); }
}
function parseManifest(content: string): Array<{ filename: string; salt?: string; iv?: string }> {
  let root: Record<string, unknown>;
  try { root = parseLosslessJson(content) as Record<string, unknown>; } catch { throw new Error("manifest.json 不是有效 JSON。"); }
  const values = Array.isArray(root.entries) ? root.entries : [];
  return values.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const object = entry as Record<string, unknown>;
    const filename = text(object.filename ?? object.Filename);
    const salt = text(object.encryption_salt ?? object.Salt ?? object.salt);
    const iv = text(object.encryption_iv ?? object.IV ?? object.iv);
    return filename ? [{ filename, salt: salt || undefined, iv: iv || undefined }] : [];
  });
}
function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function first(value: Record<string, unknown>, ...keys: string[]): unknown { for (const key of keys) if (value[key] != null) return value[key]; return undefined; }
function text(value: unknown): string { return jsonScalarText(value).trim(); }
function optional(value: unknown): string | undefined { return text(value) || undefined; }
function steamIdValue(value: unknown): string | undefined {
  if (Array.isArray(value)) return undefined;
  const result = text(value);
  return /^7656119\d{10}$/.test(result) ? result : undefined;
}
