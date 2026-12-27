import { inferBitwardenServerUrls, isLoopbackHost, type BitwardenServerUrls } from './bitwarden-server';
export { inferBitwardenServerUrls, type BitwardenServerUrls } from './bitwarden-server';
import { field, storedKey, verifyAccount } from './bitwarden-account-keys';
import { check, decodeKey, encodeKey, keyHex, XAES } from './bitwarden-cose';
import { bitwardenRevision } from './bitwarden-revision';
import { base64ToBytes, bytesToBase64 } from "../../security/encoding";
import { ProviderTransportError, providerHttpError, resilientFetch, type ProviderResponseConsumer, type ProviderTransportPolicy } from "../provider-transport";
import { readBoundedResponseText } from "../bounded-body";
import { parseLosslessJson } from "../../core/lossless-json";
import { extractBitwardenUserId, isValidBitwardenUserId } from "./bitwarden-cipher-protocol";
import {
  decryptBitwardenSymmetricKey,
  deriveBitwardenMasterKeyWithSalt,
  deriveBitwardenMasterPasswordHash,
  encryptBitwardenBytes,
  normalizeBitwardenEmail,
  stretchBitwardenMasterKey,
  type BitwardenKdfConfig,
  type BitwardenSymmetricKey
} from "./bitwarden-crypto";

export interface BitwardenSessionConfig extends Record<string, unknown> {
  vaultUrl: string;
  apiUrl: string;
  identityUrl: string;
  email: string;
  deviceId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  kdf: BitwardenKdfConfig;
  vaultKeyEnc: string;
  vaultKeyMac: string;
}

export type BitwardenLoginResult =
  | { status: "authenticated"; session: BitwardenSessionConfig }
  | { status: "two-factor-required"; providers: number[]; providerData?: Record<string, unknown> }
  | { status: "device-verification-required" }
  | { status: "sso-required"; organizationIdentifier: string };

export interface BitwardenClientLimits {
  maxAuthResponseBytes: number;
  maxVaultResponseBytes: number;
  maxAttachmentInfoResponseBytes: number;
}

export const DEFAULT_BITWARDEN_CLIENT_LIMITS: Readonly<BitwardenClientLimits> = Object.freeze({
  maxAuthResponseBytes: 2 * 1024 * 1024,
  maxVaultResponseBytes: 64 * 1024 * 1024,
  maxAttachmentInfoResponseBytes: 64 * 1024
});

export interface BitwardenAttachmentDownloadInfo {
  id?: string;
  url: string;
  fileName?: string;
  size?: string;
  key?: string;
}

export type BitwardenFileUploadType = 0 | 1;

export interface BitwardenAttachmentUploadRequest {
  key: string;
  fileName: string;
  fileSize: number;
  lastKnownRevisionDate: string;
}

export interface BitwardenAttachmentUploadInfo {
  attachmentId: string;
  fileUploadType: BitwardenFileUploadType;
  url?: string;
  cipherResponse?: Record<string, unknown>;
  cipherMiniResponse?: Record<string, unknown>;
}

export interface BitwardenSendFileUploadInfo {
  fileUploadType: BitwardenFileUploadType;
  url?: string;
  sendResponse: Record<string, unknown>;
}

export interface BitwardenFolderRequest {
  name: string;
}

export interface BitwardenFolderDeleteResult {
  session: BitwardenSessionConfig;
  deleted: true;
  alreadyAbsent: boolean;
}

export interface BitwardenCipherCollectionsRequest {
  collectionIds: string[];
}

export interface BitwardenLoginInput {
  vaultUrl: string;
  email: string;
  masterPassword: string;
  deviceId: string;
  twoFactorCode?: string;
  twoFactorProvider?: number;
  rememberTwoFactor?: boolean;
  newDeviceOtp?: string;
}

export interface BitwardenSsoLoginInput extends Omit<BitwardenLoginInput, "twoFactorCode" | "twoFactorProvider" | "rememberTwoFactor" | "newDeviceOtp"> {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  organizationIdentifier: string;
}

// Vaultwarden 1.38 requires this minimum browser protocol version for V2 accounts.
const CLIENT_VERSION = "2026.10.1";
const DEVICE_TYPE = "2";
const MAX_ATTACHMENT_CIPHERTEXT_BYTES = 100 * 1024 * 1024 + 64;
const MAX_ATTACHMENT_METADATA_TEXT = 1024 * 1024;
const MAX_PATH_ID_BYTES = 4096;
const MAX_ATTACHMENTS_IN_UPLOAD_RESPONSE = 512;
const MAX_SEND_FILE_CIPHERTEXT_BYTES = 100 * 1024 * 1024 + 128;

export class BitwardenClient {
  constructor(
    private readonly fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
    private readonly transportPolicy: ProviderTransportPolicy = {},
    private readonly limitOverrides: Partial<BitwardenClientLimits> = {}
  ) {}

  async prelogin(vaultUrl: string, email: string, signal?: AbortSignal): Promise<{ urls: BitwardenServerUrls; email: string; salt?: string; kdf: BitwardenKdfConfig }> {
    const urls = inferBitwardenServerUrls(vaultUrl);
    const normalizedEmail = normalizeBitwardenEmail(email);
    const requestPrelogin = (path: string) => this.request(`${urls.identity}${path}`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ email: normalizedEmail }),
      signal
    }, "Bitwarden 预登录", true, async (response, requestSignal) => {
      if (!response.ok) throw bitwardenHttpError("Bitwarden 预登录失败", response);
      return this.responseJson(response, this.limits().maxAuthResponseBytes, "Bitwarden 预登录响应", requestSignal);
    });
    let body: Record<string, unknown>;
    try {
      body = await requestPrelogin("/accounts/prelogin/password");
    } catch (error) {
      if (!(error instanceof ProviderTransportError)) throw error;
      if (error.status !== 404 && error.status !== 405) throw bitwardenPreloginTransportError(error, urls.identity);
      try {
        body = await requestPrelogin("/accounts/prelogin");
      } catch (fallbackError) {
        throw bitwardenPreloginTransportError(fallbackError, urls.identity);
      }
    }
    const salt = field(body, 'salt');
    check(salt == null || (typeof salt === 'string' && salt.trim().length > 0 && salt.length <= 256));
    return { urls, email: normalizedEmail, ...(salt ? { salt } : {}), kdf: parseKdf(body) };
  }

  async login(input: BitwardenLoginInput, signal?: AbortSignal): Promise<BitwardenLoginResult> {
    const twoFactorCode = normalizeBitwardenLoginCode(input.twoFactorCode, "两步验证码");
    const newDeviceOtp = normalizeBitwardenLoginCode(input.newDeviceOtp, "新设备验证码");
    const { urls, email, kdf, salt = email } = await this.prelogin(input.vaultUrl, input.email, signal);
    const masterKey = await deriveBitwardenMasterKeyWithSalt(input.masterPassword, salt, kdf);
    let stretchedKey: BitwardenSymmetricKey | undefined;
    try {
      const passwordHash = await deriveBitwardenMasterPasswordHash(masterKey, input.masterPassword);
      stretchedKey = await stretchBitwardenMasterKey(masterKey);
      const form = new URLSearchParams({
        grant_type: "password",
        username: email,
        password: passwordHash,
        scope: "api offline_access",
        client_id: "browser",
        deviceIdentifier: input.deviceId,
        deviceType: DEVICE_TYPE,
        deviceName: "Monica Browser Extension"
      });
      if (twoFactorCode && input.twoFactorProvider !== undefined) {
        form.set("twoFactorToken", twoFactorCode);
        form.set("twoFactorProvider", String(input.twoFactorProvider));
        form.set("twoFactorRemember", input.rememberTwoFactor ? "1" : "0");
      }
      if (newDeviceOtp) form.set("newDeviceOtp", newDeviceOtp);
      const body = await this.request(`${urls.identity}/connect/token`, {
        method: "POST",
        headers: tokenHeaders(email),
        body: form,
        signal
      }, "Bitwarden 登录", false, async (response, requestSignal) => {
        const body = await this.responseJson(response, this.limits().maxAuthResponseBytes, "Bitwarden 登录响应", requestSignal);
        if (!response.ok) {
          const providers = parseTwoFactorProviders(body);
          if (providers.length) return { status: "two-factor-required", providers, providerData: recordValue(body, "twoFactorProviders2", "TwoFactorProviders2") } as const;
          if (isBitwardenDeviceVerificationRequired(body)) return { status: "device-verification-required" } as const;
          const ssoOrganizationIdentifier = stringValue(body, "SsoOrganizationIdentifier", "ssoOrganizationIdentifier");
          if (ssoOrganizationIdentifier) return { status: "sso-required", organizationIdentifier: ssoOrganizationIdentifier } as const;
          if (stringValue(body, "HCaptcha_SiteKey", "hCaptcha_SiteKey")) throw new Error("Bitwarden 要求完成 CAPTCHA；请先在官方客户端登录此设备后重试。");
          throw bitwardenHttpError("Bitwarden 登录失败", response, body);
        }
        return { status: "ok", body } as const;
      });
      if (body.status !== "ok") return body;
      const tokenBody = body.body;
      const accessToken = stringValue(tokenBody, "access_token");
      const unlock = masterPasswordUnlock(tokenBody);
      const protectedKey = unlock?.protectedKey ?? stringValue(tokenBody, "Key", "key");
      if (!accessToken || !protectedKey) throw new Error("Bitwarden 登录响应缺少访问令牌或受保护密钥。");
      const vaultKey = unlock && (unlock.salt !== salt || !sameKdf(unlock.kdf, kdf))
        ? await decryptMasterPasswordUnlock(input.masterPassword, unlock)
        : await decryptBitwardenSymmetricKey(protectedKey, stretchedKey);
      return this.authenticatedSession(tokenBody, vaultKey, unlock, salt, {
        vaultUrl: urls.vault, apiUrl: urls.api, identityUrl: urls.identity, email, deviceId: input.deviceId,
        accessToken, refreshToken: stringValue(tokenBody, 'refresh_token') || undefined,
        expiresAt: Date.now() + (numberValue(tokenBody, 'expires_in') || 3600) * 1000, kdf
      }, signal);
    } finally {
      masterKey.fill(0);
      stretchedKey?.encKey.fill(0);
      stretchedKey?.macKey.fill(0);
    }
  }

  async refresh(session: BitwardenSessionConfig, signal?: AbortSignal): Promise<BitwardenSessionConfig> {
    if (!session.refreshToken) throw new Error("Bitwarden 会话没有刷新令牌，请重新登录。");
    const form = new URLSearchParams({ grant_type: "refresh_token", refresh_token: session.refreshToken, client_id: "browser" });
    const body = await this.request(`${session.identityUrl}/connect/token`, { method: "POST", headers: tokenHeaders(session.email, false), body: form, signal }, "Bitwarden 刷新会话", false, async (response, requestSignal) => {
      const body = await this.responseJson(response, this.limits().maxAuthResponseBytes, "Bitwarden 刷新响应", requestSignal);
      if (!response.ok) throw bitwardenHttpError("刷新 Bitwarden 会话失败", response, body);
      return body;
    });
    const accessToken = stringValue(body, "access_token");
    if (!accessToken) throw new Error("Bitwarden 刷新响应缺少访问令牌。");
    return {
      ...session,
      accessToken,
      refreshToken: stringValue(body, "refresh_token") || session.refreshToken,
      expiresAt: Date.now() + (numberValue(body, "expires_in") || 3600) * 1000
    };
  }

  async sendTwoFactorEmailCode(input: Pick<BitwardenLoginInput, "vaultUrl" | "email" | "masterPassword" | "deviceId">, signal?: AbortSignal): Promise<void> {
    const { urls, email, kdf, salt = email } = await this.prelogin(input.vaultUrl, input.email, signal);
    const masterKey = await deriveBitwardenMasterKeyWithSalt(input.masterPassword, salt, kdf);
    const masterPasswordHash = await deriveBitwardenMasterPasswordHash(masterKey, input.masterPassword).finally(() => masterKey.fill(0));
    await this.request(`${urls.api}/two-factor/send-email-login`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ deviceIdentifier: input.deviceId, email, masterPasswordHash }),
      signal
    }, "Bitwarden 发送邮箱验证码", false, async (response, requestSignal) => {
      if (!response.ok) throw bitwardenHttpError("发送 Bitwarden 邮箱验证码失败", response, await this.responseJson(response, this.limits().maxAuthResponseBytes, "Bitwarden 验证码响应", requestSignal));
    });
  }

  private async authenticatedSession(body: Record<string, unknown>, key: BitwardenSymmetricKey, unlock: MasterPasswordUnlock | undefined,
    salt: string, config: Pick<BitwardenSessionConfig, 'vaultUrl' | 'apiUrl' | 'identityUrl' | 'email' | 'deviceId' | 'accessToken' | 'refreshToken' | 'expiresAt' | 'kdf'>, signal?: AbortSignal): Promise<BitwardenLoginResult> {
    try {
      if (unlock?.containedKeyId != null) check(typeof unlock.containedKeyId === 'string' && unlock.containedKeyId.toLowerCase() === await keyHex(key));
      const kdf = config.kdf;
      if (key.modern?.algorithm === XAES) {
        check(unlock && unlock.salt === salt && sameKdf(unlock.kdf, kdf));
        const wrapper = field(body, 'key');
        check(wrapper == null || wrapper === unlock.protectedKey);
        for (const [name, expected] of Object.entries({ kdf: kdf.type, kdfIterations: kdf.iterations,
          kdfMemory: kdf.type === 1 ? kdf.memoryMb : undefined, kdfParallelism: kdf.type === 1 ? kdf.parallelism : undefined })) {
          const actual = field(body, name);
          check(actual == null || actual === expected);
        }
      }
      const session = { ...config, ...storedKey(key) };
      if (field(body, 'accountKeys') != null) await verifyAccount(body, key);
      else if (key.modern?.algorithm === XAES) return { status: 'authenticated', session: (await this.getProfile(session, signal)).session };
      return { status: 'authenticated', session };
    } finally { key.encKey.fill(0); key.macKey.fill(0); }
  }

  async sync(session: BitwardenSessionConfig, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    const result = await this.authorizedJson(session, "/sync?excludeDomains=true", { method: "GET", signal }, "同步 Bitwarden 密码库失败");
    const profile = field(result.payload, 'profile');
    if (session.vaultKeyMac === 'cose' || profile != null) {
      check(profile && typeof profile === 'object' && !Array.isArray(profile));
      await this.verifyProfile(session, profile as Record<string, unknown>);
    }
    return result;
  }

  private async verifyProfile(session: BitwardenSessionConfig, profile: Record<string, unknown>) {
    if (session.vaultKeyMac !== 'cose' && field(profile, 'accountKeys') == null) return;
    if (session.vaultKeyMac === 'cose') {
      const id = field(profile, 'id');
      const previous = extractBitwardenUserId(undefined, session);
      check(isValidBitwardenUserId(id) && (!previous || previous === id));
    }
    const email = field(profile, 'email');
    check(email == null || (typeof email === 'string' && normalizeBitwardenEmail(email) === session.email));
    const key = this.vaultKey(session);
    try { await verifyAccount(profile, key); } finally { key.encKey.fill(0); key.macKey.fill(0); }
  }

  /** Fetch the authenticated account profile when a write runs before the first /sync. */
  async getProfile(session: BitwardenSessionConfig, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; userId: string; payload: Record<string, unknown> }> {
    const result = await this.authorizedJson(session, "/accounts/profile", { method: "GET", signal }, "读取 Bitwarden 账户资料失败");
    await this.verifyProfile(session, result.payload);
    const email = stringValue(result.payload, "Email", "email").trim();
    if (email && email.toLowerCase() !== session.email.trim().toLowerCase()) {
      throw new Error("Bitwarden 账户已变化，请重新登录。");
    }
    const userId = stringValue(result.payload, "Id", "id");
    if (!isValidBitwardenUserId(userId)) {
      throw new Error("Bitwarden 账户身份不可用，请先重新同步或重新登录账户。");
    }
    return { session: result.session, userId, payload: result.payload };
  }

  /** The official browser uses this small response to detect missed notifications. */
  async accountRevision(session: BitwardenSessionConfig, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; revision: number }> {
    const result = await this.authorizedRequest(session, "/accounts/revision-date", { method: "GET", signal }, "检查 Bitwarden 修订失败", async (response, requestSignal) => {
      if (!response.ok) throw bitwardenHttpError("检查 Bitwarden 修订失败", response);
      const text = await readBoundedResponseText(response, 1024, "Bitwarden 修订响应", requestSignal);
      let revision: unknown;
      try { revision = JSON.parse(text); } catch { /* Validate below without logging response data. */ }
      if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < -1) throw new Error("Bitwarden 修订响应无效。");
      if (revision < 0) throw new ProviderTransportError("authentication", "Bitwarden 账户已失效，请重新登录。", { status: 401, retryable: false, operation: "检查 Bitwarden 修订", attempts: 1 });
      return revision;
    });
    return { session: result.session, revision: result.payload };
  }

  /** Fetch the authoritative Cipher; a notification is only a hint, never item data. */
  getCipherDetails(session: BitwardenSessionConfig, cipherId: string, signal?: AbortSignal,
    refresh?: (current: BitwardenSessionConfig) => Promise<BitwardenSessionConfig>): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> | null }> {
    assertPathId(cipherId, "Cipher");
    return this.authorizedRequest(session, `/ciphers/${encodeURIComponent(cipherId)}/details`, { method: "GET", signal }, "读取 Bitwarden 项目失败", async (response, requestSignal) => {
      if (response.status === 404) return null;
      const payload = await this.responseJson(response, this.limits().maxVaultResponseBytes, "Bitwarden 项目响应", requestSignal);
      if (!response.ok) throw bitwardenHttpError("读取 Bitwarden 项目失败", response, payload);
      if (stringValue(payload, "Id", "id") !== cipherId || !bitwardenRevision(stringValue(payload, "RevisionDate", "revisionDate"))) throw new Error("Bitwarden 项目响应的标识或修订无效。");
      return payload;
    }, undefined, refresh);
  }

  async revoke(session: BitwardenSessionConfig, signal?: AbortSignal): Promise<void> {
    if (!session.refreshToken) return;
    const form = new URLSearchParams({ token: session.refreshToken, token_type_hint: "refresh_token", client_id: "browser" });
    await this.request(`${session.identityUrl}/connect/revoke`, {
      method: "POST",
      headers: tokenHeaders(session.email, false),
      body: form,
      signal
    }, "撤销 Bitwarden 会话", true, async (response) => {
      if (!response.ok && response.status !== 404) throw bitwardenHttpError("撤销 Bitwarden 会话失败", response);
    });
  }

  async prevalidateSso(vaultUrl: string, organizationIdentifier: string, signal?: AbortSignal): Promise<{ urls: BitwardenServerUrls; token: string }> {
    const urls = inferBitwardenServerUrls(vaultUrl);
    const identifier = normalizeSsoIdentifier(organizationIdentifier);
    const body = await this.request(`${urls.identity}/sso/prevalidate?domainHint=${encodeURIComponent(identifier)}`, {
      method: "GET",
      headers: commonHeaders(),
      signal
    }, "Bitwarden SSO 预验证", false, async (response, requestSignal) => {
      const payload = await this.responseJson(response, this.limits().maxAuthResponseBytes, "Bitwarden SSO 预验证响应", requestSignal);
      if (!response.ok) throw bitwardenHttpError("Bitwarden SSO 预验证失败", response, payload);
      const token = stringValue(payload, "Token", "token");
      if (!token) throw new Error("Bitwarden SSO 预验证响应缺少令牌。");
      return payload;
    });
    return { urls, token: stringValue(body, "Token", "token") };
  }

  async loginSso(input: BitwardenSsoLoginInput, signal?: AbortSignal): Promise<BitwardenLoginResult> {
    const code = normalizeSsoValue(input.code, "SSO 授权码");
    const verifier = normalizeSsoValue(input.codeVerifier, "SSO code verifier");
    const redirectUri = normalizeSsoValue(input.redirectUri, "SSO 回调地址");
    normalizeSsoIdentifier(input.organizationIdentifier);
    const { urls, email, kdf, salt = email } = await this.prelogin(input.vaultUrl, input.email, signal);
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: "browser",
      username: email,
      scope: "api offline_access",
      deviceIdentifier: input.deviceId,
      deviceType: DEVICE_TYPE,
      deviceName: "Monica Browser Extension",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri
    });
    const body = await this.request(`${urls.identity}/connect/token`, {
      method: "POST",
      headers: tokenHeaders(email),
      body: form,
      signal
    }, "Bitwarden SSO 登录", false, async (response, requestSignal) => {
      const payload = await this.responseJson(response, this.limits().maxAuthResponseBytes, "Bitwarden SSO 登录响应", requestSignal);
      if (!response.ok) {
        const providers = parseTwoFactorProviders(payload);
        if (providers.length) return { status: "two-factor-required", providers, providerData: recordValue(payload, "twoFactorProviders2", "TwoFactorProviders2") } as const;
        throw bitwardenHttpError("Bitwarden SSO 登录失败", response, payload);
      }
      return { status: "ok", body: payload } as const;
    });
    if (body.status !== "ok") return body;
    const tokenBody = body.body;
    const accessToken = stringValue(tokenBody, "access_token");
    const unlock = masterPasswordUnlock(tokenBody);
    const protectedKey = unlock?.protectedKey ?? stringValue(tokenBody, "Key", "key");
    if (!accessToken || !protectedKey) throw new Error("Bitwarden SSO 登录响应缺少访问令牌或受保护密钥。");
    const vaultKey = await decryptMasterPasswordUnlock(input.masterPassword, unlock ?? { salt, kdf, protectedKey });
    return this.authenticatedSession(tokenBody, vaultKey, unlock, salt, {
      vaultUrl: urls.vault, apiUrl: urls.api, identityUrl: urls.identity, email, deviceId: input.deviceId,
      accessToken, refreshToken: stringValue(tokenBody, 'refresh_token') || undefined,
      expiresAt: Date.now() + (numberValue(tokenBody, 'expires_in') || 3600) * 1000, kdf
    }, signal);
  }

  listFolders(session: BitwardenSessionConfig, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedJson(session, "/folders", { method: "GET", signal }, "读取 Bitwarden 文件夹失败");
  }

  getFolder(session: BitwardenSessionConfig, folderId: string, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> | null }> {
    assertPathId(folderId, "文件夹");
    return this.authorizedRequest(session, '/folders/' + encodeURIComponent(folderId), { method: "GET", signal }, "读取 Bitwarden 文件夹失败", async (response, requestSignal) => {
      if (response.status === 404) return null;
      const payload = await this.responseJson(response, this.limits().maxVaultResponseBytes, "Bitwarden 文件夹响应", requestSignal);
      if (!response.ok) throw bitwardenHttpError("读取 Bitwarden 文件夹失败", response, payload);
      if (stringValue(payload, "Id", "id") !== folderId || !bitwardenRevision(stringValue(payload, "RevisionDate", "revisionDate"))) {
        throw new Error("Bitwarden 文件夹响应的标识或修订无效。");
      }
      return payload;
    });
  }

  createFolder(session: BitwardenSessionConfig, payload: BitwardenFolderRequest, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedJson(session, "/folders", { method: "POST", headers: jsonHeaders(), body: JSON.stringify(payload), signal }, "创建 Bitwarden 文件夹失败");
  }

  createFolderOnce(session: BitwardenSessionConfig, payload: BitwardenFolderRequest, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedRequest(session, '/folders', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify(payload), signal },
      '创建 Bitwarden 传输文件夹失败', async (response, requestSignal) => {
        const result = await this.responseJson(response, this.limits().maxVaultResponseBytes, 'Bitwarden 文件夹响应', requestSignal);
        if (!response.ok) throw bitwardenHttpError('创建 Bitwarden 传输文件夹失败', response, result);
        return result;
      }, false);
  }

  updateFolder(session: BitwardenSessionConfig, folderId: string, payload: BitwardenFolderRequest, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    assertPathId(folderId, "文件夹");
    return this.authorizedJson(session, `/folders/${encodeURIComponent(folderId)}`, { method: "PUT", headers: jsonHeaders(), body: JSON.stringify(payload), signal }, "更新 Bitwarden 文件夹失败");
  }

  async deleteFolder(session: BitwardenSessionConfig, folderId: string, signal?: AbortSignal): Promise<BitwardenFolderDeleteResult> {
    assertPathId(folderId, "文件夹");
    const active = session.expiresAt <= Date.now() + 60_000 ? await this.refresh(session, signal) : session;
    const status = await this.request(`${active.apiUrl}/folders/${encodeURIComponent(folderId)}`, {
      method: "DELETE",
      headers: authorizedHeaders(active.accessToken),
      signal
    }, "删除 Bitwarden 文件夹", true, async (response) => {
      if (response.status === 200 || response.status === 204 || response.status === 404) return response.status;
      throw bitwardenHttpError("删除 Bitwarden 文件夹失败", response);
    });
    return { session: active, deleted: true, alreadyAbsent: status === 404 };
  }

  createCipher(session: BitwardenSessionConfig, payload: Record<string, unknown>, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedJson(session, "/ciphers", { method: "POST", headers: jsonHeaders(), body: JSON.stringify(payload), signal }, "创建 Bitwarden 项目失败");
  }

  /** A persisted preservation intent must reconcile unknown creation results
   * before creating again; transport retries cannot make that decision. */
  createCipherOnce(session: BitwardenSessionConfig, payload: Record<string, unknown>, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedRequest(session, '/ciphers', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify(payload), signal },
      '创建 Bitwarden 保留副本失败', async (response, requestSignal) => {
        const result = await this.responseJson(response, this.limits().maxVaultResponseBytes, 'Bitwarden 创建响应', requestSignal);
        if (!response.ok) throw bitwardenHttpError('创建 Bitwarden 保留副本失败', response, result);
        return result;
      }, false);
  }

  updateCipher(session: BitwardenSessionConfig, cipherId: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedJson(session, `/ciphers/${encodeURIComponent(cipherId)}`, { method: "PUT", headers: jsonHeaders(), body: JSON.stringify(payload), signal }, "更新 Bitwarden 项目失败");
  }

  updateCipherCollections(
    session: BitwardenSessionConfig,
    cipherId: string,
    collectionIds: string[],
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    assertPathId(cipherId, "Cipher");
    if (!Array.isArray(collectionIds) || collectionIds.length > 200 || collectionIds.some((id) => typeof id !== "string" || !id || id.length > 512)) {
      throw new Error("Bitwarden Collection 路由列表无效。");
    }
    return this.authorizedJson(session, `/ciphers/${encodeURIComponent(cipherId)}/collections_v2`, {
      method: "PUT",
      headers: jsonHeaders(),
      body: JSON.stringify({ collectionIds: [...new Set(collectionIds)] } satisfies BitwardenCipherCollectionsRequest),
      signal
    }, "更新 Bitwarden Collection 路由失败");
  }

  /**
   * Bitwarden's recycle bin. The bare `DELETE /ciphers/{id}` is an irreversible purge and is
   * deliberately not exposed: Monica's own delete is a tombstone the user can still recover from.
   */
  async softDeleteCipher(session: BitwardenSessionConfig, cipherId: string, signal?: AbortSignal): Promise<BitwardenSessionConfig> {
    const active = session.expiresAt <= Date.now() + 60_000 ? await this.refresh(session, signal) : session;
    // Replaying after a lost response could delete a Cipher another device
    // has already restored. The durable coordinator reconciles the next read.
    await this.request(`${active.apiUrl}/ciphers/${encodeURIComponent(cipherId)}/delete`, {
      method: "PUT",
      headers: authorizedHeaders(active.accessToken),
      signal
    }, "Bitwarden 移入回收站", false, async (response, requestSignal) => {
      if (!response.ok) throw bitwardenHttpError("将 Bitwarden 项目移入回收站失败", response, await this.responseJson(response, this.limits().maxAuthResponseBytes, "Bitwarden 回收站响应", requestSignal));
    });
    return active;
  }

  restoreCipher(session: BitwardenSessionConfig, cipherId: string, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedJson(session, `/ciphers/${encodeURIComponent(cipherId)}/restore`, { method: "PUT", headers: jsonHeaders(), signal }, "恢复 Bitwarden 项目失败");
  }

  /** Compensation has its own durable receipt. An ambiguous restore must be
   * read back before any further action, not replayed over another device's delete.
   */
  restoreCipherOnce(session: BitwardenSessionConfig, cipherId: string, signal?: AbortSignal): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    assertPathId(cipherId, 'Cipher');
    return this.authorizedRequest(session, `/ciphers/${encodeURIComponent(cipherId)}/restore`, { method: 'PUT', headers: jsonHeaders(), signal },
      '恢复 Bitwarden 项目失败', async (response, requestSignal) => {
        const payload = await this.responseJson(response, this.limits().maxVaultResponseBytes, 'Bitwarden 恢复响应', requestSignal);
        if (!response.ok) throw bitwardenHttpError('恢复 Bitwarden 项目失败', response, payload);
        return payload;
      }, false);
  }

  async attachmentDownloadInfo(
    session: BitwardenSessionConfig,
    cipherId: string,
    attachmentId: string,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; info: BitwardenAttachmentDownloadInfo }> {
    const active = session.expiresAt <= Date.now() + 60_000 ? await this.refresh(session, signal) : session;
    const body = await this.request(`${active.apiUrl}/ciphers/${encodeURIComponent(cipherId)}/attachment/${encodeURIComponent(attachmentId)}`, {
      method: "GET",
      headers: authorizedHeaders(active.accessToken),
      signal
    }, "获取 Bitwarden 附件下载地址", true, async (response, requestSignal) => {
      const payload = await this.responseJson(response, this.limits().maxAttachmentInfoResponseBytes, "Bitwarden 附件下载信息", requestSignal);
      if (!response.ok) throw bitwardenHttpError("获取 Bitwarden 附件下载地址失败", response, payload);
      return payload;
    });
    const url = stringValue(body, "Url", "url");
    if (!url) throw new Error("Bitwarden 附件下载响应缺少签名地址。");
    return {
      session: active,
      info: {
        id: optionalStringValue(body, "Id", "id"),
        url,
        fileName: optionalStringValue(body, "FileName", "fileName"),
        size: optionalScalarText(body, "Size", "size"),
        key: optionalStringValue(body, "Key", "key")
      }
    };
  }

  async prepareAttachmentUpload(
    session: BitwardenSessionConfig,
    cipherId: string,
    input: BitwardenAttachmentUploadRequest,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; upload: BitwardenAttachmentUploadInfo }> {
    assertPathId(cipherId, "Cipher");
    validateAttachmentUploadRequest(input);
    const active = session.expiresAt <= Date.now() + 60_000 ? await this.refresh(session, signal) : session;
    const body = await this.request(`${active.apiUrl}/ciphers/${encodeURIComponent(cipherId)}/attachment/v2`, {
      method: "POST",
      headers: mergeHeaders(jsonHeaders(), authorizedHeaders(active.accessToken)),
      body: JSON.stringify(input),
      signal
    }, "创建 Bitwarden 附件上传", false, async (response, requestSignal) => {
      const payload = await this.responseJson(response, this.limits().maxAttachmentInfoResponseBytes, "Bitwarden 附件上传响应", requestSignal);
      if (!response.ok) throw bitwardenHttpError("创建 Bitwarden 附件上传失败", response, payload);
      return payload;
    });
    const cipherResponse = recordValue(body, "CipherResponse", "cipherResponse");
    const cipherMiniResponse = recordValue(body, "CipherMiniResponse", "cipherMiniResponse");
    const attachmentId = resolveAttachmentUploadId(body, input, cipherResponse, cipherMiniResponse);
    assertPathId(attachmentId, "附件");
    const rawUploadType = scalarInteger(body, "FileUploadType", "fileUploadType");
    if (rawUploadType !== 0 && rawUploadType !== 1) throw new Error("Bitwarden 返回了未知的附件上传模式。");
    const url = optionalStringValue(body, "Url", "url");
    if (rawUploadType === 1 && !url) throw new Error("Bitwarden Azure 附件上传响应缺少签名地址。");
    // Vaultwarden Direct mode returns an informational API-relative path. We
    // never follow it: uploadAttachmentDirect constructs its authenticated URL
    // from the configured API and these validated IDs. Only accept that exact
    // hint; Azure/signed uploads must still supply a valid absolute HTTPS URL.
    const directHint = `/ciphers/${encodeURIComponent(cipherId)}/attachment/${encodeURIComponent(attachmentId)}`;
    if (url && !(rawUploadType === 0 && url === directHint)) validateAttachmentSignedUrl(url);
    return {
      session: active,
      upload: {
        attachmentId,
        fileUploadType: rawUploadType,
        url,
        cipherResponse,
        cipherMiniResponse
      }
    };
  }

  async uploadAttachmentDirect(
    session: BitwardenSessionConfig,
    cipherId: string,
    attachmentId: string,
    encryptedFileName: string,
    encryptedBytes: Uint8Array,
    signal?: AbortSignal
  ): Promise<BitwardenSessionConfig> {
    assertPathId(cipherId, "Cipher");
    assertPathId(attachmentId, "附件");
    assertEncryptedAttachmentText(encryptedFileName, "加密文件名");
    assertEncryptedAttachmentBytes(encryptedBytes);
    const active = session.expiresAt <= Date.now() + 60_000 ? await this.refresh(session, signal) : session;
    const form = new FormData();
    form.append("data", new Blob([encryptedBytes as BlobPart], { type: "application/octet-stream" }), encryptedFileName);
    await this.request(`${active.apiUrl}/ciphers/${encodeURIComponent(cipherId)}/attachment/${encodeURIComponent(attachmentId)}`, {
      method: "POST",
      headers: authorizedHeaders(active.accessToken),
      body: form,
      signal
    }, "上传 Bitwarden Direct 附件", false, async (response) => {
      if (!response.ok) throw bitwardenHttpError("上传 Bitwarden Direct 附件失败", response);
    });
    return active;
  }

  async uploadAttachmentAzure(signedUrl: string, encryptedBytes: Uint8Array, signal?: AbortSignal): Promise<void> {
    const url = validateAttachmentSignedUrl(signedUrl);
    assertEncryptedAttachmentBytes(encryptedBytes);
    const headers = new Headers({
      "Content-Type": "application/octet-stream",
      "x-ms-blob-type": "BlockBlob",
      "x-ms-date": new Date().toUTCString()
    });
    const serviceVersion = new URL(url).searchParams.get("sv");
    if (serviceVersion) headers.set("x-ms-version", serviceVersion);
    await this.request(url, {
      method: "PUT",
      headers,
      body: new Blob([encryptedBytes as BlobPart], { type: "application/octet-stream" }),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal
    }, "上传 Bitwarden Azure 附件", true, async (response) => {
      if (response.status !== 201) throw providerHttpError("上传 Bitwarden Azure 附件失败", response);
    });
  }

  async renewAttachmentUploadUrl(
    session: BitwardenSessionConfig,
    cipherId: string,
    attachmentId: string,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; url: string }> {
    assertPathId(cipherId, "Cipher");
    assertPathId(attachmentId, "附件");
    const active = session.expiresAt <= Date.now() + 60_000 ? await this.refresh(session, signal) : session;
    const body = await this.request(`${active.apiUrl}/ciphers/${encodeURIComponent(cipherId)}/attachment/${encodeURIComponent(attachmentId)}/renew`, {
      method: "GET",
      headers: authorizedHeaders(active.accessToken),
      signal
    }, "续签 Bitwarden 附件上传地址", true, async (response, requestSignal) => {
      const payload = await this.responseJson(response, this.limits().maxAttachmentInfoResponseBytes, "Bitwarden 附件续签响应", requestSignal);
      if (!response.ok) throw bitwardenHttpError("续签 Bitwarden 附件上传地址失败", response, payload);
      return payload;
    });
    const url = stringValue(body, "Url", "url");
    if (!url) throw new Error("Bitwarden 附件续签响应缺少签名地址。");
    return { session: active, url: validateAttachmentSignedUrl(url) };
  }

  async deleteAttachment(
    session: BitwardenSessionConfig,
    cipherId: string,
    attachmentId: string,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; deleted: true }> {
    assertPathId(cipherId, "Cipher");
    assertPathId(attachmentId, "附件");
    const active = session.expiresAt <= Date.now() + 60_000 ? await this.refresh(session, signal) : session;
    await this.request(`${active.apiUrl}/ciphers/${encodeURIComponent(cipherId)}/attachment/${encodeURIComponent(attachmentId)}`, {
      method: "DELETE",
      headers: authorizedHeaders(active.accessToken),
      signal
    }, "删除 Bitwarden 附件", true, async (response) => {
      if (response.status === 200 || response.status === 204 || response.status === 404) return;
      throw bitwardenHttpError("删除 Bitwarden 附件失败", response);
    });
    return { session: active, deleted: true };
  }

  async listSends(
    session: BitwardenSessionConfig,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedJson(session, "/sends", { method: "GET", headers: commonHeaders(), signal }, "获取 Bitwarden Send 列表");
  }

  async getSend(
    session: BitwardenSessionConfig,
    sendId: string,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    assertPathId(sendId, "Send");
    return this.authorizedJson(session, `/sends/${encodeURIComponent(sendId)}`, { method: "GET", headers: commonHeaders(), signal }, "获取 Bitwarden Send");
  }

  async createSend(
    session: BitwardenSessionConfig,
    request: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedJson(session, "/sends", { method: "POST", headers: jsonHeaders(), body: JSON.stringify(request), signal }, "创建 Bitwarden Send");
  }

  async createFileSend(
    session: BitwardenSessionConfig,
    request: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; upload: BitwardenSendFileUploadInfo }> {
    const result = await this.authorizedJson(session, "/sends/file/v2", { method: "POST", headers: jsonHeaders(), body: JSON.stringify(request), signal }, "创建 Bitwarden 文件 Send");
    const sendResponse = recordValue(result.payload, "SendResponse", "sendResponse");
    if (!sendResponse) throw new Error("Bitwarden 文件 Send 响应缺少 Send 数据。");
    const rawType = scalarInteger(result.payload, "FileUploadType", "fileUploadType");
    if (rawType !== 0 && rawType !== 1) throw new Error("Bitwarden 返回了未知的 Send 文件上传模式。");
    const url = optionalStringValue(result.payload, "Url", "url");
    if (rawType === 1 && !url) throw new Error("Bitwarden Azure Send 上传响应缺少签名地址。");
    return {
      session: result.session,
      upload: { fileUploadType: rawType, url: url ? validateAttachmentSignedUrl(url) : undefined, sendResponse }
    };
  }

  async updateSend(
    session: BitwardenSessionConfig,
    sendId: string,
    request: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    assertPathId(sendId, "Send");
    return this.authorizedJson(session, `/sends/${encodeURIComponent(sendId)}`, { method: "PUT", headers: jsonHeaders(), body: JSON.stringify(request), signal }, "更新 Bitwarden Send");
  }

  async removeSendPassword(
    session: BitwardenSessionConfig,
    sendId: string,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    assertPathId(sendId, "Send");
    return this.authorizedJson(session, `/sends/${encodeURIComponent(sendId)}/remove-password`, { method: "PUT", headers: commonHeaders(), signal }, "移除 Bitwarden Send 密码");
  }

  async deleteSend(
    session: BitwardenSessionConfig,
    sendId: string,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; alreadyAbsent: boolean }> {
    assertPathId(sendId, "Send");
    const active = session.expiresAt <= Date.now() + 60_000 ? await this.refresh(session, signal) : session;
    const status = await this.request(`${active.apiUrl}/sends/${encodeURIComponent(sendId)}`, {
      method: "DELETE",
      headers: authorizedHeaders(active.accessToken),
      signal
    }, "删除 Bitwarden Send", true, async (response) => {
      if (response.status === 200 || response.status === 204 || response.status === 404) return response.status;
      throw bitwardenHttpError("删除 Bitwarden Send 失败", response);
    });
    return { session: active, alreadyAbsent: status === 404 };
  }

  async uploadSendFileDirect(
    session: BitwardenSessionConfig,
    sendId: string,
    fileId: string,
    encryptedFileName: string,
    encryptedBytes: Uint8Array,
    signal?: AbortSignal
  ): Promise<BitwardenSessionConfig> {
    assertPathId(sendId, "Send");
    assertPathId(fileId, "Send 文件");
    if (!encryptedFileName || encryptedFileName.length > MAX_ATTACHMENT_METADATA_TEXT) throw new Error("Bitwarden Send 加密文件名无效。");
    if (!(encryptedBytes instanceof Uint8Array) || encryptedBytes.length < 65 || encryptedBytes.length > MAX_SEND_FILE_CIPHERTEXT_BYTES) {
      throw new Error("Bitwarden Send 文件密文大小无效。");
    }
    const active = session.expiresAt <= Date.now() + 60_000 ? await this.refresh(session, signal) : session;
    const form = new FormData();
    form.append("data", new Blob([encryptedBytes as BlobPart], { type: "application/octet-stream" }), encryptedFileName);
    await this.request(`${active.apiUrl}/sends/${encodeURIComponent(sendId)}/file/${encodeURIComponent(fileId)}`, {
      method: "POST",
      headers: authorizedHeaders(active.accessToken),
      body: form,
      signal
    }, "上传 Bitwarden Send 文件", false, async (response) => {
      if (!response.ok) throw bitwardenHttpError("上传 Bitwarden Send 文件失败", response);
    });
    return active;
  }

  async uploadSendFileAzure(signedUrl: string, encryptedBytes: Uint8Array, signal?: AbortSignal): Promise<void> {
    const url = validateAttachmentSignedUrl(signedUrl);
    if (!(encryptedBytes instanceof Uint8Array) || encryptedBytes.length < 65 || encryptedBytes.length > MAX_SEND_FILE_CIPHERTEXT_BYTES) {
      throw new Error("Bitwarden Send 文件密文大小无效。");
    }
    const headers = new Headers({
      "Content-Type": "application/octet-stream",
      "x-ms-blob-type": "BlockBlob",
      "x-ms-date": new Date().toUTCString()
    });
    const serviceVersion = new URL(url).searchParams.get("sv");
    if (serviceVersion) headers.set("x-ms-version", serviceVersion);
    await this.request(url, {
      method: "PUT",
      headers,
      body: new Blob([encryptedBytes as BlobPart], { type: "application/octet-stream" }),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal
    }, "上传 Bitwarden Azure Send 文件", true, async (response) => {
      if (response.status !== 201) throw providerHttpError("上传 Bitwarden Azure Send 文件失败", response);
    });
  }

  async renewSendFileUploadUrl(
    session: BitwardenSessionConfig,
    sendId: string,
    fileId: string,
    signal?: AbortSignal
  ): Promise<{ session: BitwardenSessionConfig; fileUploadType: BitwardenFileUploadType; url?: string }> {
    assertPathId(sendId, "Send");
    assertPathId(fileId, "Send 文件");
    const result = await this.authorizedJson(session, `/sends/${encodeURIComponent(sendId)}/file/${encodeURIComponent(fileId)}`, { method: "GET", headers: commonHeaders(), signal }, "续签 Bitwarden Send 文件上传地址");
    const rawType = scalarInteger(result.payload, "FileUploadType", "fileUploadType");
    if (rawType !== 0 && rawType !== 1) throw new Error("Bitwarden 返回了未知的 Send 文件上传模式。");
    const url = optionalStringValue(result.payload, "Url", "url");
    if (rawType === 1 && !url) throw new Error("Bitwarden Send 续签响应缺少签名地址。");
    return { session: result.session, fileUploadType: rawType, url: url ? validateAttachmentSignedUrl(url) : undefined };
  }

  private async authorizedJson(
    session: BitwardenSessionConfig,
    path: string,
    init: RequestInit,
    errorPrefix: string
  ): Promise<{ session: BitwardenSessionConfig; payload: Record<string, unknown> }> {
    return this.authorizedRequest(session, path, init, errorPrefix, async (response, requestSignal) => {
      const payload = await this.responseJson(response, this.limits().maxVaultResponseBytes, "Bitwarden 密码库响应", requestSignal);
      if (!response.ok) throw bitwardenHttpError(errorPrefix, response, payload);
      return payload;
    });
  }

  private async authorizedRequest<T>(
    session: BitwardenSessionConfig,
    path: string,
    init: RequestInit,
    errorPrefix: string,
    consume: ProviderResponseConsumer<T>,
    idempotent?: boolean,
    refresh = (current: BitwardenSessionConfig) => this.refresh(current, init.signal || undefined)
  ): Promise<{ session: BitwardenSessionConfig; payload: T }> {
    let active = session.expiresAt <= Date.now() + 60_000 ? await refresh(session) : session;
    const execute = async (current: BitwardenSessionConfig): Promise<T> => {
      const headers = new Headers(init.headers);
      for (const [name, value] of authorizedHeaders(current.accessToken)) headers.set(name, value);
      return this.request(`${current.apiUrl}${path}`, {
        ...init,
        headers
      }, errorPrefix, idempotent, consume);
    };
    try {
      return { session: active, payload: await execute(active) };
    } catch (error) {
      // A token may be revoked before its advertised expiry. Refresh once and
      // replay the request; never loop or retry a second time.
      if (!(error instanceof ProviderTransportError) || error.status !== 401 || !active.refreshToken) throw error;
      try {
        active = await refresh(active);
        return { session: active, payload: await execute(active) };
      } catch {
        // Preserve the original authenticated-request error. Refresh failures
        // must not replace it with a transport/parser implementation detail.
        throw error;
      }
    }
  }

  vaultKey(session: BitwardenSessionConfig): BitwardenSymmetricKey {
    if (session.vaultKeyMac === 'cose') {
      const raw = base64ToBytes(session.vaultKeyEnc);
      try { const key = decodeKey(raw); check(key.modern); return key; } finally { raw.fill(0); }
    }
    return { encKey: base64ToBytes(session.vaultKeyEnc), macKey: base64ToBytes(session.vaultKeyMac) };
  }

  // Exposed for compatibility fixtures that need a protected user key.
  protectVaultKey(vaultKey: BitwardenSymmetricKey, stretchedKey: BitwardenSymmetricKey, iv: Uint8Array): Promise<string> {
    const raw = encodeKey(vaultKey);
    return encryptBitwardenBytes(raw, stretchedKey, () => iv).finally(() => raw.fill(0));
  }

  private request<T>(url: string, init: RequestInit, operation: string, idempotent: boolean | undefined, consume: ProviderResponseConsumer<T>): Promise<T> {
    return resilientFetch(url, { ...init, cache: "no-store", credentials: "omit", redirect: "error" }, {
      ...this.transportPolicy,
      operation,
      fetcher: this.fetcher,
      idempotent
    }, consume);
  }

  private limits(): BitwardenClientLimits {
    const limits = { ...DEFAULT_BITWARDEN_CLIENT_LIMITS, ...this.limitOverrides };
    for (const [name, value] of Object.entries(limits)) if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`Bitwarden 安全限制无效: ${name}`);
    return limits;
  }

  private async responseJson(response: Response, maximum: number, label: string, signal: AbortSignal): Promise<Record<string, unknown>> {
    const text = await readBoundedResponseText(response, maximum, label, signal);
    try {
      const parsed = parseLosslessJson(text);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch { return {}; }
  }
}

interface MasterPasswordUnlock {
  containedKeyId?: unknown;
  salt: string;
  kdf: BitwardenKdfConfig;
  protectedKey: string;
}

function sameKdf(left: BitwardenKdfConfig, right: BitwardenKdfConfig): boolean {
  return left.type === right.type && left.iterations === right.iterations
    && (left.type === 0 || (right.type === 1 && left.memoryMb === right.memoryMb && left.parallelism === right.parallelism));
}

function masterPasswordUnlock(body: Record<string, unknown>): MasterPasswordUnlock | undefined {
  const options = field(body, 'userDecryptionOptions');
  check(options == null || (typeof options === 'object' && !Array.isArray(options)));
  const raw = options && field(options as Record<string, unknown>, 'masterPasswordUnlock');
  // Older servers and non-password unlock options may omit this object.
  if (raw === undefined || raw === null) return undefined;
  const invalid = () => new Error("Bitwarden 会话配置不完整。");
  if (typeof raw !== "object" || Array.isArray(raw)) throw invalid();
  const data = raw as Record<string, unknown>;
  const salt = field(data, "salt");
  const protectedKey = field(data, "masterKeyEncryptedUserKey");
  const config = field(data, "kdf");
  if (typeof salt !== "string" || !salt || salt.length > 256 || typeof protectedKey !== "string" || !protectedKey || !config || typeof config !== "object" || Array.isArray(config)) throw invalid();
  const integer = (name: string): number => {
    const value = field(config as Record<string, unknown>, name);
    if (typeof value !== "number" || !Number.isSafeInteger(value)) throw invalid();
    return value;
  };
  const type = integer("kdfType");
  const iterations = integer("iterations");
  if (type !== 0 && type !== 1) throw invalid();
  const kdf: BitwardenKdfConfig = type === 0 ? { type, iterations } : {
    type, iterations, memoryMb: integer("memory"), parallelism: integer("parallelism")
  };
  return { salt, protectedKey, kdf, containedKeyId: field(data, 'containedKeyId') };
}

async function decryptMasterPasswordUnlock(password: string, unlock: MasterPasswordUnlock): Promise<BitwardenSymmetricKey> {
  // Existing derivation bounds and CipherString MAC checks remain mandatory.
  // Do not retry the legacy key if authenticated unlock metadata is invalid.
  const masterKey = await deriveBitwardenMasterKeyWithSalt(password, unlock.salt, unlock.kdf);
  let stretched: BitwardenSymmetricKey | undefined;
  try {
    stretched = await stretchBitwardenMasterKey(masterKey);
    return await decryptBitwardenSymmetricKey(unlock.protectedKey, stretched);
  } finally {
    masterKey.fill(0);
    stretched?.encKey.fill(0);
    stretched?.macKey.fill(0);
  }
}

function parseKdf(body: Record<string, unknown>): BitwardenKdfConfig {
  const settings = field(body, 'kdfSettings');
  check(settings == null || (typeof settings === 'object' && !Array.isArray(settings)));
  function parameter(flatName: string, nestedName: string): number | undefined {
    const raw = field(body, flatName);
    const flat = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
    const value = settings == null ? flat : field(settings as Record<string, unknown>, nestedName);
    check(flat == null || flat === value);
    if (value == null) return undefined;
    check(typeof value === 'number' && Number.isSafeInteger(value));
    return value;
  }
  const type = parameter('kdf', 'kdfType');
  const iterations = parameter('kdfIterations', 'iterations');
  check(type === 0 || type === 1);
  check(iterations === undefined || iterations > 0);
  if (type === 0 && settings == null) return { type, iterations: iterations ?? 600_000 };
  const memoryMb = parameter('kdfMemory', 'memory');
  const parallelism = parameter('kdfParallelism', 'parallelism');
  if (type === 0) {
    check(iterations !== undefined && iterations >= 5_000 && iterations <= 2_000_000);
    check(memoryMb === undefined && parallelism === undefined);
    return { type, iterations };
  }
  if (settings == null) {
    check((memoryMb ?? 64) > 0 && (parallelism ?? 4) > 0);
    return { type, iterations: iterations ?? 3, memoryMb: memoryMb ?? 64, parallelism: parallelism ?? 4 };
  }
  check(iterations !== undefined && iterations >= 2 && iterations <= 10);
  check(memoryMb !== undefined && memoryMb >= 16 && memoryMb <= 1024);
  check(parallelism !== undefined && parallelism >= 1 && parallelism <= 16);
  return { type, iterations, memoryMb, parallelism };
}

function parseTwoFactorProviders(body: Record<string, unknown>): number[] {
  const modern = recordValue(body, "twoFactorProviders2", "TwoFactorProviders2");
  const legacy = arrayValue(body, "twoFactorProviders", "TwoFactorProviders");
  const values = modern ? Object.keys(modern) : legacy;
  return [...new Set(values.map((value) => Number(value)).filter((value) => Number.isInteger(value) && value >= 0))];
}

function jsonHeaders(): Headers {
  const headers = commonHeaders();
  headers.set("Content-Type", "application/json");
  return headers;
}

function tokenHeaders(email: string, includeAuthEmail = true): Headers {
  const headers = commonHeaders();
  headers.set("Content-Type", "application/x-www-form-urlencoded");
  headers.set("device-type", DEVICE_TYPE);
  if (includeAuthEmail) headers.set("Auth-Email", base64Url(email));
  return headers;
}

function authorizedHeaders(accessToken: string): Headers {
  const headers = commonHeaders();
  headers.set("Authorization", `Bearer ${accessToken}`);
  return headers;
}

function commonHeaders(): Headers {
  return new Headers({ Accept: "application/json", "Bitwarden-Client-Name": "browser", "Bitwarden-Client-Version": CLIENT_VERSION, "Cache-Control": "no-store" });
}

function bitwardenHttpError(prefix: string, response: Response, body?: Record<string, unknown>): Error {
  const error = providerHttpError(prefix, response);
  const safeMessage = bitwardenSafeHttpMessage(prefix, response.status, body);
  if (safeMessage) error.message = safeMessage;
  return error;
}

function bitwardenPreloginTransportError(error: unknown, identityUrl: string): Error {
  if (!(error instanceof ProviderTransportError) || (error.code !== "network" && error.code !== "timeout")) return error instanceof Error ? error : new Error("Bitwarden 预登录请求失败。");
  let host = identityUrl;
  try { host = new URL(identityUrl).host; } catch { /* URL validation already happens before requests. */ }
  return new Error(error.code === "timeout"
    ? `无法连接 Bitwarden 服务器（${host}）。请检查 HTTPS 证书、反向代理和网络代理。`
    : `Bitwarden 服务器（${host}）的 HTTPS/TLS 请求失败。请检查证书、反向代理是否转发 /identity，并确认浏览器可以直接打开服务器地址。`);
}

function isBitwardenDeviceVerificationRequired(body: Record<string, unknown>): boolean {
  return bitwardenLoginErrorMessages(body).includes("new device verification required");
}

function bitwardenLoginErrorMessages(body: Record<string, unknown>): string[] {
  const errorModel = recordValue(body, "ErrorModel", "errorModel");
  // Only compare these fields against known protocol messages. Never display or
  // attach arbitrary server text, which may echo credentials or tokens.
  return [stringValue(body, "error_description"), stringValue(errorModel || {}, "Message", "message")]
    .map((value) => value.trim().toLocaleLowerCase("en-US").replace(/\.$/, ""));
}

function normalizeBitwardenLoginCode(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new Error(`Bitwarden ${label}无效。`);
  const normalized = value.trim();
  if (!normalized || normalized.length > 256 || /[\u0000-\u001f\u007f]/.test(normalized)) throw new Error(`Bitwarden ${label}无效。`);
  return normalized;
}

function normalizeSsoIdentifier(value: unknown): string {
  return normalizeSsoValue(value, "组织 SSO 标识");
}

function normalizeSsoValue(value: unknown, label: string): string {
  if (typeof value !== "string") throw new Error(`Bitwarden ${label}无效。`);
  const normalized = value.trim();
  if (!normalized || normalized.length > 512 || /[\u0000-\u001f\u007f]/.test(normalized)) throw new Error(`Bitwarden ${label}无效。`);
  return normalized;
}

function bitwardenSafeHttpMessage(prefix: string, status: number, body?: Record<string, unknown>): string | undefined {
  if (prefix !== "Bitwarden 登录失败" || status !== 400) return undefined;
  if (!body) return undefined;
  const code = `${stringValue(body, "error")} ${stringValue(body, "error_description")}`.toLocaleLowerCase("en-US");
  const messages = bitwardenLoginErrorMessages(body);
  if (code.includes("invalid_username_or_password") || messages.includes("username or password is incorrect. try again")) {
    return "Bitwarden 邮箱或主密码错误；请同时确认账号区域与服务器地址一致（US 或 EU）。";
  }
  if (
    code.includes("invalid_two_factor")
    || code.includes("two_factor_token_invalid")
    || messages.some((message) => message.includes("two-step login code is invalid") || message.includes("two factor token is invalid"))
  ) {
    return "Bitwarden 两步验证码错误或已过期，请获取新验证码后重试。";
  }
  if (messages.includes("invalid new device otp")) {
    return "Bitwarden 新设备验证码错误或已过期，请获取新验证码后重试。";
  }
  switch (stringValue(body, "error").trim().toLocaleLowerCase("en-US")) {
    case "invalid_client_version":
      return "Bitwarden 服务器要求更新客户端才能登录，请更新 Monica 扩展；若已是最新版，请反馈此兼容问题。";
    case "version_header_missing":
      return "Bitwarden 服务器未收到客户端版本信息，请检查代理是否保留 Bitwarden-Client-Version 请求头。";
    case "invalid_client":
      return "Bitwarden 服务器不接受当前客户端的登录请求，请更新 Monica 扩展；若官网可以登录，请反馈此兼容问题。";
  }
  if (messages.includes("no device information provided")) {
    return "Bitwarden 服务器未收到有效设备信息，请更新 Monica 扩展后重试。";
  }
  return "Bitwarden 登录失败（HTTP 400）：服务器拒绝了登录请求。若官方网页可以正常登录，请反馈扩展登录兼容问题。";
}

function stringValue(body: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) if (typeof body[key] === "string") return body[key] as string;
  return "";
}

function mergeHeaders(...sources: Headers[]): Headers {
  const output = new Headers();
  for (const source of sources) for (const [name, value] of source) output.set(name, value);
  return output;
}

function optionalStringValue(body: Record<string, unknown>, ...keys: string[]): string | undefined {
  return stringValue(body, ...keys) || undefined;
}

function optionalScalarText(body: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = body[key];
    if (typeof value === "string" && value) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function numberValue(body: Record<string, unknown>, ...keys: string[]): number {
  for (const key of keys) {
    const value = Number(body[key]);
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

function recordValue(body: Record<string, unknown>, ...keys: string[]): Record<string, unknown> | undefined {
  for (const key of keys) {
    const value = body[key];
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  }
  return undefined;
}

function arrayValue(body: Record<string, unknown>, ...keys: string[]): unknown[] {
  for (const key of keys) if (Array.isArray(body[key])) return body[key] as unknown[];
  return [];
}

function scalarInteger(body: Record<string, unknown>, ...keys: string[]): number {
  for (const key of keys) {
    const value = body[key];
    if (typeof value === "number" && Number.isSafeInteger(value)) return value;
    if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  }
  return Number.NaN;
}

function validateAttachmentUploadRequest(input: BitwardenAttachmentUploadRequest): void {
  assertEncryptedAttachmentText(input.key, "附件密钥");
  assertEncryptedAttachmentText(input.fileName, "加密文件名");
  if (!Number.isSafeInteger(input.fileSize) || input.fileSize < 1 || input.fileSize > MAX_ATTACHMENT_CIPHERTEXT_BYTES) {
    throw new Error("Bitwarden 附件密文大小无效。");
  }
  if (
    typeof input.lastKnownRevisionDate !== "string"
    || !input.lastKnownRevisionDate
    || input.lastKnownRevisionDate.length > 256
    || /[\u0000-\u001f\u007f]/.test(input.lastKnownRevisionDate)
  ) throw new Error("Bitwarden Cipher 修订时间无效。");
}

function resolveAttachmentUploadId(
  body: Record<string, unknown>,
  request: BitwardenAttachmentUploadRequest,
  cipherResponse?: Record<string, unknown>,
  cipherMiniResponse?: Record<string, unknown>
): string {
  const direct = optionalStringValue(body, "AttachmentId", "attachmentId");
  if (direct) return direct;
  const matches: string[] = [];
  for (const cipher of [cipherResponse, cipherMiniResponse]) {
    if (!cipher) continue;
    const attachments = arrayValue(cipher, "Attachments", "attachments");
    if (attachments.length > MAX_ATTACHMENTS_IN_UPLOAD_RESPONSE) throw new Error("Bitwarden 附件上传响应包含过多附件元数据。");
    for (const value of attachments) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const attachment = value as Record<string, unknown>;
      const size = optionalScalarText(attachment, "Size", "size");
      if (
        optionalStringValue(attachment, "FileName", "fileName") === request.fileName
        && optionalStringValue(attachment, "Key", "key") === request.key
        && size !== undefined
        && Number(size) === request.fileSize
      ) {
        const id = optionalStringValue(attachment, "Id", "id");
        if (id) matches.push(id);
      }
    }
  }
  const unique = [...new Set(matches)];
  if (unique.length !== 1) throw new Error(unique.length ? "Bitwarden 附件上传响应的附件 ID 不唯一。" : "Bitwarden 附件上传响应缺少附件 ID。");
  return unique[0];
}

function assertEncryptedAttachmentText(value: string, label: string): void {
  if (typeof value !== "string" || !value || value.length > MAX_ATTACHMENT_METADATA_TEXT || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`Bitwarden ${label}无效。`);
  }
}

function assertEncryptedAttachmentBytes(value: Uint8Array): void {
  if (!(value instanceof Uint8Array) || value.length < 64 || value.length > MAX_ATTACHMENT_CIPHERTEXT_BYTES) {
    throw new Error("Bitwarden 附件密文字节无效。");
  }
}

function assertPathId(value: string, label: string): void {
  const byteLength = typeof value === "string" ? new TextEncoder().encode(value).byteLength : 0;
  if (!value || byteLength > MAX_PATH_ID_BYTES || /[\u0000-\u001f\u007f]/.test(value)) throw new Error(`Bitwarden ${label} ID 无效。`);
}

function validateAttachmentSignedUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Bitwarden 附件签名地址无效。");
  }
  if (parsed.username || parsed.password || parsed.hash) throw new Error("Bitwarden 附件签名地址包含不允许的凭据或片段。");
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) {
    throw new Error("Bitwarden 附件签名地址必须使用 HTTPS。");
  }
  return parsed.toString();
}

function base64Url(value: string): string {
  return bytesToBase64(new TextEncoder().encode(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
