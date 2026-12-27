import { readBoundedResponseBytes } from "../bounded-body";
import { resilientFetch, type ProviderTransportPolicy } from "../provider-transport";
import {
  deriveMasterKeys,
  kdfFromJson,
  kdfToJson,
  unwrapCloudUserKey,
  type MonicaCloudKdf,
  type MonicaCloudKdfJson,
  type MonicaCloudUserKey
} from "./monica-cloud-crypto";
import { monicaCloudApiUrl, normalizeMonicaCloudServerUrl } from "./monica-cloud-server";

const MAX_JSON_RESPONSE_BYTES = 32 * 1024 * 1024;
const textDecoder = new TextDecoder();

export interface MonicaCloudServerConfig {
  name: string;
  version: string;
  protocolVersion: number;
  domain: string;
  initialized: boolean;
  signupsAllowed: boolean;
  sendsAllowed: boolean;
  kdf: number;
  kdfIterations: number;
  attachmentMaxBytes: number;
  emailEnabled: boolean;
  emailVerificationRequired: boolean;
  features: string[];
}

export interface MonicaCloudAccount {
  id: string;
  email: string;
  name: string;
  role: "owner" | "admin" | "user";
}

export interface MonicaCloudProfile extends MonicaCloudAccount, MonicaCloudKdfJson {
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  creationDate: string;
  revisionDate: string;
  lastLoginDate: string | null;
}

export interface MonicaCloudTokenResponse {
  accessToken: string;
  expiresIn: number;
  tokenType: "Bearer";
  refreshToken: string;
  protectedUserKey: string;
  kdf: number;
  kdfIterations: number;
  kdfMemoryKib: number | null;
  kdfParallelism: number | null;
  account: MonicaCloudAccount;
  deviceId: string;
}

export interface MonicaCloudAttachmentRecord {
  id: string;
  fileName: string;
  key: string;
  size: number;
  creationDate: string;
}

export interface MonicaCloudItemRecord {
  id: string;
  type: number;
  folderId: string | null;
  favorite: boolean;
  key: string;
  data: string;
  attachments: MonicaCloudAttachmentRecord[];
  creationDate: string;
  revisionDate: string;
  deletedDate: string | null;
  archivedDate: string | null;
}

export interface MonicaCloudFolderRecord {
  id: string;
  name: string;
  creationDate: string;
  revisionDate: string;
}

export interface MonicaCloudTombstone {
  type: "item" | "folder" | "send";
  id: string;
  deletedAt: string;
}

export interface MonicaCloudSyncResponse {
  full: boolean;
  revisionDate: string;
  profile: MonicaCloudProfile;
  folders: MonicaCloudFolderRecord[];
  items: MonicaCloudItemRecord[];
  sends: unknown[];
  deleted: MonicaCloudTombstone[];
}

export interface MonicaCloudItemWrite {
  type: number;
  folderId: string | null;
  favorite: boolean;
  key: string;
  data: string;
  archived: boolean;
  lastKnownRevisionDate?: string;
}

export interface MonicaCloudDeviceInfo {
  identifier: string;
  name: string;
  type: "web" | "android" | "desktop" | "cli" | "ios";
  appVersion?: string;
}

export class MonicaCloudApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly current?: unknown;

  constructor(status: number, code: string, message: string, current?: unknown) {
    super(message);
    this.name = "MonicaCloudApiError";
    this.status = status;
    this.code = code;
    this.current = current;
  }
}

export class MonicaCloudTwoFactorRequiredError extends Error {
  constructor() {
    super("two_factor_required");
    this.name = "MonicaCloudTwoFactorRequiredError";
  }
}

export interface MonicaCloudClientOptions {
  fetcher?: typeof fetch;
  transportPolicy?: ProviderTransportPolicy;
  maxBlobBytes?: number;
  onSession?: (session: MonicaCloudTokenResponse | null) => void;
}

export class MonicaCloudClient {
  readonly serverUrl: string;
  session: MonicaCloudTokenResponse | null = null;
  private readonly fetcher?: typeof fetch;
  private readonly transportPolicy?: ProviderTransportPolicy;
  private readonly maxBlobBytes: number;
  private readonly onSession?: (session: MonicaCloudTokenResponse | null) => void;
  private refreshing: Promise<void> | null = null;
  private sessionGeneration = 0;

  constructor(serverUrl: string, options: MonicaCloudClientOptions = {}) {
    this.serverUrl = normalizeMonicaCloudServerUrl(serverUrl);
    this.fetcher = options.fetcher;
    this.transportPolicy = options.transportPolicy;
    this.maxBlobBytes = options.maxBlobBytes ?? 100 * 1024 * 1024;
    this.onSession = options.onSession;
  }

  private setSession(next: MonicaCloudTokenResponse | null) {
    this.session = next;
    this.onSession?.(next);
  }

  private async requestJson<T>(
    operation: string,
    method: string,
    path: string,
    options: { body?: unknown; auth?: boolean } = {},
    retried = false,
    generation = this.sessionGeneration
  ): Promise<T> {
    const headers: Record<string, string> = {};
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    let accessToken: string | undefined;
    if (options.auth !== false) {
      if (!this.session) throw new MonicaCloudApiError(401, "unauthorized", "Not logged in");
      accessToken = this.session.accessToken;
      headers.Authorization = `Bearer ${accessToken}`;
    }

    const url = monicaCloudApiUrl(this.serverUrl, path);
    const result = await resilientFetch(
      url,
      {
        method,
        headers,
        body,
        credentials: "omit",
        cache: "no-store",
        redirect: "error"
      },
      {
        operation,
        fetcher: this.fetcher,
        ...this.transportPolicy,
        ...(method === "GET" ? {} : { idempotent: false })
      },
      async (response, signal) => {
        if (response.status === 401 && accessToken && !retried) {
          void response.body?.cancel().catch(() => undefined);
          return { retryAuth: true as const };
        }
        const bytes = await readBoundedResponseBytes(response, MAX_JSON_RESPONSE_BYTES, operation, signal);
        const text = textDecoder.decode(bytes);
        let parsed: Record<string, unknown> | undefined;
        try {
          parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
        } catch {
          parsed = undefined;
        }
        if (!response.ok) {
          const code = typeof parsed?.error === "string" ? parsed.error : "http";
          const message = typeof parsed?.message === "string" ? parsed.message : response.statusText || `HTTP ${response.status}`;
          throw new MonicaCloudApiError(response.status, code, message, parsed?.current);
        }
        if (parsed === undefined) throw new Error(`Invalid JSON response from ${operation}.`);
        return { retryAuth: false as const, data: parsed as T };
      }
    );

    if (options.auth !== false) this.assertSessionGeneration(generation);
    if (result.retryAuth) {
      if (this.session && this.session.accessToken === accessToken) {
        await this.refresh();
      }
      this.assertSessionGeneration(generation);
      return this.requestJson<T>(operation, method, path, options, true, generation);
    }
    return result.data;
  }

  private assertSessionGeneration(generation: number) {
    if (generation !== this.sessionGeneration) throw new MonicaCloudApiError(401, "unauthorized", "Session changed");
  }

  config() {
    return this.requestJson<MonicaCloudServerConfig>("monica-cloud.config", "GET", "/config", { auth: false });
  }

  async prelogin(email: string): Promise<MonicaCloudKdf> {
    const json = await this.requestJson<MonicaCloudKdfJson>("monica-cloud.prelogin", "POST", "/accounts/prelogin", {
      auth: false,
      body: { email }
    });
    return kdfFromJson(json);
  }

  async login(
    email: string,
    masterPassword: string,
    device: MonicaCloudDeviceInfo,
    twoFactorToken?: string
  ): Promise<MonicaCloudUserKey> {
    const generation = ++this.sessionGeneration;
    this.refreshing = null;
    if (this.session) this.setSession(null);
    const kdf = await this.prelogin(email);
    const keys = await deriveMasterKeys(email, masterPassword, kdf);
    this.assertSessionGeneration(generation);
    let session: MonicaCloudTokenResponse;
    try {
      session = await this.requestJson<MonicaCloudTokenResponse>("monica-cloud.token", "POST", "/auth/token", {
        auth: false,
        body: {
          grantType: "password",
          email,
          authHash: keys.authHash,
          device,
          ...(twoFactorToken ? { twoFactorToken } : {})
        }
      });
    } catch (error) {
      if (error instanceof MonicaCloudApiError && error.code === "two_factor_required") {
        throw new MonicaCloudTwoFactorRequiredError();
      }
      throw error;
    }
    const userKey = await unwrapCloudUserKey(keys.wrapKey, session.protectedUserKey);
    this.assertSessionGeneration(generation);
    this.setSession(session);
    return userKey;
  }

  async refresh(): Promise<void> {
    if (!this.session) throw new MonicaCloudApiError(401, "unauthorized", "Not logged in");
    if (!this.refreshing) {
      const generation = this.sessionGeneration;
      const stale = this.session.refreshToken;
      const refreshing = (async () => {
        try {
          const next = await this.requestJson<MonicaCloudTokenResponse>("monica-cloud.refresh", "POST", "/auth/token", {
            auth: false,
            body: { grantType: "refresh_token", refreshToken: stale }
          });
          this.assertSessionGeneration(generation);
          this.setSession(next);
        } catch (error) {
          if (error instanceof MonicaCloudApiError && (error.status === 401 || error.status === 403)) {
            if (generation === this.sessionGeneration && this.session?.refreshToken === stale) this.setSession(null);
          }
          throw error;
        }
      })().finally(() => {
        if (this.refreshing === refreshing) this.refreshing = null;
      });
      this.refreshing = refreshing;
    }
    return this.refreshing;
  }

  async logout(): Promise<void> {
    const generation = ++this.sessionGeneration;
    const logout = this.session
      ? this.requestJson("monica-cloud.logout", "POST", "/auth/logout", { body: {} }, true, generation)
      : undefined;
    this.refreshing = null;
    this.setSession(null);
    await logout;
  }

  profile() {
    return this.requestJson<MonicaCloudProfile>("monica-cloud.profile", "GET", "/accounts/profile");
  }

  revisionDate() {
    return this.requestJson<{ revisionDate: string }>("monica-cloud.revision", "GET", "/accounts/revision-date");
  }

  sync(since?: string) {
    const path = since ? `/sync?since=${encodeURIComponent(since)}` : "/sync";
    return this.requestJson<MonicaCloudSyncResponse>("monica-cloud.sync", "GET", path);
  }

  createItem(item: MonicaCloudItemWrite) {
    return this.requestJson<MonicaCloudItemRecord>("monica-cloud.item.create", "POST", "/items", { body: item });
  }

  updateItem(id: string, item: MonicaCloudItemWrite) {
    return this.requestJson<MonicaCloudItemRecord>("monica-cloud.item.update", "PUT", `/items/${encodeURIComponent(id)}`, {
      body: item
    });
  }

  trashItem(id: string) {
    return this.requestJson<MonicaCloudItemRecord>("monica-cloud.item.trash", "POST", `/items/${encodeURIComponent(id)}/trash`, {
      body: {}
    });
  }

  restoreItem(id: string) {
    return this.requestJson<MonicaCloudItemRecord>("monica-cloud.item.restore", "POST", `/items/${encodeURIComponent(id)}/restore`, {
      body: {}
    });
  }

  deleteItem(id: string) {
    return this.requestJson("monica-cloud.item.delete", "DELETE", `/items/${encodeURIComponent(id)}`);
  }

  importItems(folders: { ref: string; name: string }[], items: (MonicaCloudItemWrite & { ref?: string; folderRef?: string })[]) {
    return this.requestJson<{ folders: { ref: string; folder: MonicaCloudFolderRecord }[]; items: MonicaCloudItemRecord[] }>(
      "monica-cloud.items.import",
      "POST",
      "/items/import",
      { body: { folders, items } }
    );
  }

  createFolder(name: string) {
    return this.requestJson<MonicaCloudFolderRecord>("monica-cloud.folder.create", "POST", "/folders", { body: { name } });
  }

  updateFolder(id: string, name: string) {
    return this.requestJson<MonicaCloudFolderRecord>("monica-cloud.folder.update", "PUT", `/folders/${encodeURIComponent(id)}`, {
      body: { name }
    });
  }

  deleteFolder(id: string) {
    return this.requestJson("monica-cloud.folder.delete", "DELETE", `/folders/${encodeURIComponent(id)}`);
  }

  async downloadAttachment(itemId: string, attachmentId: string): Promise<Uint8Array> {
    if (!this.session) throw new MonicaCloudApiError(401, "unauthorized", "Not logged in");
    const generation = this.sessionGeneration;
    const url = monicaCloudApiUrl(
      this.serverUrl,
      `/items/${encodeURIComponent(itemId)}/attachments/${encodeURIComponent(attachmentId)}`
    );
    const bytes = await resilientFetch(
      url,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${this.session.accessToken}` },
        credentials: "omit",
        cache: "no-store",
        redirect: "error"
      },
      {
        operation: "monica-cloud.attachment.download",
        fetcher: this.fetcher,
        ...this.transportPolicy
      },
      async (response, signal) => {
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          throw new MonicaCloudApiError(response.status, "http", response.statusText || `HTTP ${response.status}`);
        }
        return readBoundedResponseBytes(response, this.maxBlobBytes, "monica-cloud.attachment.download", signal);
      }
    );
    this.assertSessionGeneration(generation);
    return bytes;
  }

  /** Helper exposing validated KDF JSON serialization for registration/password change callers. */
  serializeKdf(kdf: MonicaCloudKdf): MonicaCloudKdfJson {
    return kdfToJson(kdf);
  }
}
