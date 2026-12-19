export const DESKTOP_BRIDGE_SESSION_KEY = "monica.desktopBridge.session.v1";
export const DESKTOP_BRIDGE_DEFAULT_PORT = 49152;
export const DESKTOP_BRIDGE_MAX_RESPONSE_BYTES = 65536;
const OFFICIAL_EXTENSION_ID = "lebnfedmijifofonogjdphpojihgohmc";
const DEFAULT_TIMEOUT_MS = 3000;

type DesktopBridgeStatus = "unpaired" | "ready" | "unavailable" | "expired" | "incompatible" | "error" | "unsupported";
export interface DesktopBridgeState {
  status: DesktopBridgeStatus;
  port: number;
  error?: string;
}
export interface DesktopBridgePairing {
  port: number;
  token: string;
}
export interface DesktopBridgeSummary {
  id: string;
  title: string;
  username: string;
}
export type DesktopBridgeErrorCode =
  | "DESKTOP_BRIDGE_UNPAIRED" | "DESKTOP_BRIDGE_UNSUPPORTED" | "DESKTOP_BRIDGE_UNAVAILABLE"
  | "DESKTOP_BRIDGE_EXPIRED" | "DESKTOP_BRIDGE_INCOMPATIBLE" | "DESKTOP_BRIDGE_ERROR"
  | "DESKTOP_BRIDGE_RESPONSE_TOO_LARGE" | "DESKTOP_BRIDGE_INVALID_RESPONSE"
  | "DESKTOP_BRIDGE_INVALID_INPUT" | "DESKTOP_BRIDGE_CHANGED"
  | "DESKTOP_BRIDGE_HTTP_ERROR" | "DESKTOP_BRIDGE_STORAGE_ERROR";

export class DesktopBridgeError extends Error {
  constructor(readonly code: DesktopBridgeErrorCode, message: string) {
    super(message);
    this.name = "DesktopBridgeError";
  }
}
export interface DesktopBridgeStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}
export interface DesktopBridgeRuntime {
  id: string;
  getURL(path: string): string;
}
export interface DesktopBridgeClientOptions {
  storage?: DesktopBridgeStorage;
  fetcher?: typeof fetch;
  runtime?: DesktopBridgeRuntime;
}
interface StoredPairing extends DesktopBridgePairing {
  pairingId: string;
}
function objectWithKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every(key => keys.includes(key));
}

export class DesktopBridgeClient {
  private readonly storage: DesktopBridgeStorage | undefined;
  private readonly fetcher: typeof fetch;
  private readonly runtime: DesktopBridgeRuntime | undefined;
  private pairing: StoredPairing | undefined;
  private loadError: string | undefined;
  private loaded = false;
  private loading: Promise<void> | undefined;
  private _revision = 0;
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(options: DesktopBridgeClientOptions = {}) {
    const browser = typeof chrome === "undefined" ? undefined : chrome;
    this.storage = options.storage ?? browser?.storage?.session;
    this.fetcher = options.fetcher ?? fetch.bind(globalThis);
    this.runtime = options.runtime ?? browser?.runtime;
  }

  get revision(): number { return this._revision; }

  assertCurrent(revision: number): void {
    if (revision !== this._revision)
      throw new DesktopBridgeError("DESKTOP_BRIDGE_CHANGED", "桌面端桥接会话已变化，请重试。");
  }

  async state(): Promise<DesktopBridgeState> {
    if (!this.isSupported()) return { status: "unsupported", port: DESKTOP_BRIDGE_DEFAULT_PORT };
    await this.ensureLoaded();
    if (this.loadError) return { status: "error", port: DESKTOP_BRIDGE_DEFAULT_PORT, error: this.loadError };
    return { status: this.pairing ? "ready" : "unpaired", port: this.pairing?.port ?? DESKTOP_BRIDGE_DEFAULT_PORT };
  }

  async pair(input: DesktopBridgePairing): Promise<DesktopBridgeState> {
    if (!this.isSupported()) throw new DesktopBridgeError("DESKTOP_BRIDGE_UNSUPPORTED", "此浏览器或环境不支持桌面端桥接。");
    if (!input || !Number.isInteger(input.port) || input.port < 1024 || input.port > 65535
      || typeof input.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input.token))
      throw new DesktopBridgeError("DESKTOP_BRIDGE_INVALID_INPUT", "桌面端端口或配对令牌无效。");
    const revision = ++this._revision;
    const candidate: StoredPairing = { port: input.port, token: input.token, pairingId: crypto.randomUUID() };
    await this.ensureLoaded();
    this.assertCurrent(revision);
    try {
      await this.sessionCheck(candidate);
    } catch (error) {
      this.assertCurrent(revision);
      if (error instanceof DesktopBridgeError && error.code === "DESKTOP_BRIDGE_INCOMPATIBLE")
        return { status: "incompatible", port: candidate.port };
      throw error;
    }
    this.assertCurrent(revision);
    await this.mutate(async () => {
      this.assertCurrent(revision);
      try {
        await this.storageRequired().set({ [DESKTOP_BRIDGE_SESSION_KEY]: candidate });
        // A disconnect or newer pair may have arrived while storage was writing.
        // The queue prevents its write from starting before this cleanup finishes.
        if (revision !== this._revision) {
          await this.storageRequired().remove(DESKTOP_BRIDGE_SESSION_KEY);
          return;
        }
      } catch {
        throw new DesktopBridgeError("DESKTOP_BRIDGE_STORAGE_ERROR", "无法保存桌面端桥接设置，请重试。");
      }
      this.pairing = candidate;
      this.loaded = true;
      this.loadError = undefined;
    });
    this.assertCurrent(revision);
    // Invalidate work that started with the previous pairing while this one was pending.
    ++this._revision;
    return { status: "ready", port: candidate.port };
  }

  async check(): Promise<DesktopBridgeState> {
    if (!this.isSupported()) return { status: "unsupported", port: DESKTOP_BRIDGE_DEFAULT_PORT };
    const revision = this._revision;
    await this.ensureLoaded();
    this.assertCurrent(revision);
    if (this.loadError || !this.pairing) return this.state();
    const pairing = this.pairing;
    try {
      await this.sessionCheck(pairing);
      this.assertCurrent(revision);
      return { status: "ready", port: pairing.port };
    } catch (error) {
      this.assertCurrent(revision);
      if (!(error instanceof DesktopBridgeError)) throw error;
      if (error.code === "DESKTOP_BRIDGE_EXPIRED") await this.invalidate(pairing);
      const status = error.code === "DESKTOP_BRIDGE_EXPIRED" ? "expired"
        : error.code === "DESKTOP_BRIDGE_INCOMPATIBLE" ? "incompatible"
          : error.code === "DESKTOP_BRIDGE_UNAVAILABLE" ? "unavailable" : "error";
      return { status, port: pairing.port, error: error.message };
    }
  }

  async requireCurrentSession(): Promise<void> {
    const result = await this.check();
    if (result.status === "ready") return;
    const code = result.status === "unpaired" ? "DESKTOP_BRIDGE_UNPAIRED"
      : result.status === "unsupported" ? "DESKTOP_BRIDGE_UNSUPPORTED"
        : result.status === "expired" ? "DESKTOP_BRIDGE_EXPIRED"
          : result.status === "incompatible" ? "DESKTOP_BRIDGE_INCOMPATIBLE" : "DESKTOP_BRIDGE_UNAVAILABLE";
    throw new DesktopBridgeError(code, result.error || "桌面端连接不可用，请检查配对设置。");
  }

  async disconnect(): Promise<void> {
    ++this._revision;
    this.pairing = undefined;
    this.loaded = true;
    this.loadError = undefined;
    await this.mutate(async () => {
      try { await this.storageRequired().remove(DESKTOP_BRIDGE_SESSION_KEY); }
      catch {
        this.loadError = "无法删除桌面端桥接设置，请重试。";
        throw new DesktopBridgeError("DESKTOP_BRIDGE_STORAGE_ERROR", this.loadError);
      }
    });
  }

  async query(origin: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<DesktopBridgeSummary[]> {
    const { items, pairingId, hostname } = await this.requestItems(origin, timeoutMs);
    const seen = new Set<number>();
    return items.map(value => {
      if (!objectWithKeys(value, ["id", "title", "username", "website"])
        || typeof value.id !== "number" || !Number.isSafeInteger(value.id) || value.id <= 0 || seen.has(value.id)
        || typeof value.title !== "string" || typeof value.username !== "string"
        || typeof value.website !== "string" || !this.websiteMatches(value.website, hostname))
        throw new DesktopBridgeError("DESKTOP_BRIDGE_INVALID_RESPONSE", "桌面端返回的数据无效。");
      seen.add(value.id);
      return { id: `${pairingId}:${value.id}`, title: value.title, username: value.username };
    });
  }

  async read(origin: string, candidateId: string): Promise<{ username: string; password: string } | undefined> {
    const match = /^([\da-f-]{36}):([1-9]\d*)$/.exec(candidateId);
    const id = Number(match?.[2]);
    if (!match || !Number.isSafeInteger(id))
      throw new DesktopBridgeError("DESKTOP_BRIDGE_INVALID_INPUT", "桌面登录项标识无效。");
    const { items, hostname } = await this.requestItems(origin, DEFAULT_TIMEOUT_MS, { pairingId: match[1]!, id });
    if (items.length === 0) return undefined;
    const value = items[0];
    if (items.length !== 1 || !objectWithKeys(value, ["id", "title", "username", "password", "website"])
      || value.id !== id || typeof value.title !== "string" || typeof value.username !== "string"
      || typeof value.password !== "string" || typeof value.website !== "string" || !this.websiteMatches(value.website, hostname))
      throw new DesktopBridgeError("DESKTOP_BRIDGE_INVALID_RESPONSE", "桌面端返回的数据无效。");
    return { username: value.username, password: value.password };
  }

  private async requestItems(origin: string, timeoutMs: number, selection?: { pairingId: string; id: number }) {
    if (!this.isSupported()) throw new DesktopBridgeError("DESKTOP_BRIDGE_UNSUPPORTED", "此浏览器或环境不支持桌面端桥接。");
    let url: URL;
    try { url = new URL(origin); }
    catch { throw new DesktopBridgeError("DESKTOP_BRIDGE_INVALID_INPUT", "网页来源无效。"); }
    if (typeof origin !== "string" || url.protocol !== "https:" || url.username || url.password || url.origin !== origin)
      throw new DesktopBridgeError("DESKTOP_BRIDGE_INVALID_INPUT", "网页来源无效。");
    const revision = this._revision;
    await this.ensureLoaded();
    this.assertCurrent(revision);
    if (this.loadError) throw new DesktopBridgeError("DESKTOP_BRIDGE_STORAGE_ERROR", this.loadError);
    const pairing = this.pairing;
    if (!pairing) throw new DesktopBridgeError("DESKTOP_BRIDGE_UNPAIRED", "请先连接桌面端。");
    if (selection && selection.pairingId !== pairing.pairingId)
      throw new DesktopBridgeError("DESKTOP_BRIDGE_CHANGED", "桌面端桥接会话已变化，请重试。");
    const deadline = Number.isFinite(timeoutMs) ? Math.min(5000, Math.max(250, Math.trunc(timeoutMs))) : DEFAULT_TIMEOUT_MS;
    let body: unknown;
    const path = selection ? "/v2/credentials/read" : "/v2/credentials/query";
    try { body = await this.request(path, pairing, deadline, JSON.stringify({ origin, id: selection?.id })); }
    catch (error) {
      this.assertCurrent(revision);
      if (error instanceof DesktopBridgeError && error.code === "DESKTOP_BRIDGE_EXPIRED") await this.invalidate(pairing);
      throw error;
    }
    this.assertCurrent(revision);
    if (this.pairing !== pairing) throw new DesktopBridgeError("DESKTOP_BRIDGE_CHANGED", "桌面端桥接会话已变化，请重试。");
    if (!objectWithKeys(body, ["items"]) || !Array.isArray(body.items))
      throw new DesktopBridgeError("DESKTOP_BRIDGE_INVALID_RESPONSE", "桌面端返回的数据无效。");
    return { items: body.items as unknown[], pairingId: pairing.pairingId, hostname: url.hostname };
  }

  private isSupported(): boolean {
    return this.runtime?.id === OFFICIAL_EXTENSION_ID
      && this.runtime.getURL("") === `chrome-extension://${OFFICIAL_EXTENSION_ID}/`;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loading ??= (async () => {
      try {
        const value = (await this.storageRequired().get(DESKTOP_BRIDGE_SESSION_KEY))[DESKTOP_BRIDGE_SESSION_KEY];
        // Disconnect changes memory synchronously; a late storage read must not undo it.
        if (this.loaded) return;
        if (value !== undefined) {
          if (!objectWithKeys(value, ["port", "token", "pairingId"]) || typeof value.port !== "number"
            || !Number.isInteger(value.port) || value.port < 1024 || value.port > 65535
            || typeof value.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value.token)
            || typeof value.pairingId !== "string" || !value.pairingId)
            throw new Error("Invalid pairing");
          this.pairing = { port: value.port, token: value.token, pairingId: value.pairingId };
        }
      } catch {
        if (!this.loaded) this.loadError = "无法读取桌面端桥接设置，请重试。";
      }
      this.loaded = true;
    })();
    await this.loading;
  }

  private storageRequired(): DesktopBridgeStorage {
    if (!this.storage) throw new DesktopBridgeError("DESKTOP_BRIDGE_STORAGE_ERROR", "浏览器不支持会话存储。");
    return this.storage;
  }

  private mutate(work: () => Promise<void>): Promise<void> {
    const pending = this.mutationQueue.then(work);
    this.mutationQueue = pending.catch(() => undefined);
    return pending;
  }

  private async invalidate(pairing: StoredPairing): Promise<void> {
    if (this.pairing !== pairing) return;
    ++this._revision;
    this.pairing = undefined;
    await this.mutate(async () => {
      try { await this.storageRequired().remove(DESKTOP_BRIDGE_SESSION_KEY); }
      catch {
        this.loadError = "无法删除失效的桌面端桥接设置，请重试。";
        throw new DesktopBridgeError("DESKTOP_BRIDGE_STORAGE_ERROR", this.loadError);
      }
    });
  }

  private async sessionCheck(pairing: StoredPairing): Promise<void> {
    const body = await this.request("/v2/session/check", pairing, DEFAULT_TIMEOUT_MS);
    if (!objectWithKeys(body, ["ready", "protocolVersion"]) || body.ready !== true || body.protocolVersion !== 2)
      throw new DesktopBridgeError("DESKTOP_BRIDGE_INCOMPATIBLE", "桌面端桥接协议版本不兼容，请更新桌面端应用。");
  }

  private async request(path: string, pairing: StoredPairing, timeoutMs: number, body?: string): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await this.fetcher(`http://127.0.0.1:${pairing.port}${path}`, {
        method: "POST", headers: { Authorization: `Bearer ${pairing.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body, credentials: "omit", cache: "no-store", redirect: "error", signal: controller.signal
      });
      if (response.status === 401) throw new DesktopBridgeError("DESKTOP_BRIDGE_EXPIRED", "桌面端连接已失效，请重新配对。");
      if (response.status === 404) throw new DesktopBridgeError("DESKTOP_BRIDGE_INCOMPATIBLE", "桌面端桥接协议版本不兼容，请更新桌面端应用。");
      if (response.status === 413) throw new DesktopBridgeError("DESKTOP_BRIDGE_RESPONSE_TOO_LARGE", "桌面端返回的数据过大。");
      if (!response.ok) throw new DesktopBridgeError("DESKTOP_BRIDGE_HTTP_ERROR", "桌面端请求失败，请重试。");
      return await this.readBody(response);
    } catch (error) {
      if (error instanceof DesktopBridgeError) throw error;
      throw new DesktopBridgeError("DESKTOP_BRIDGE_UNAVAILABLE", "无法连接桌面端，请确认应用已解锁并正在运行。");
    } finally { clearTimeout(timer); }
  }

  private async readBody(response: Response): Promise<unknown> {
    if (Number(response.headers.get("content-length")) > DESKTOP_BRIDGE_MAX_RESPONSE_BYTES) {
      await response.body?.cancel();
      throw new DesktopBridgeError("DESKTOP_BRIDGE_RESPONSE_TOO_LARGE", "桌面端返回的数据过大。");
    }
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (reader) {
      try {
        while (true) {
          const next = await reader.read();
          if (next.done) break;
          total += next.value.byteLength;
          if (total > DESKTOP_BRIDGE_MAX_RESPONSE_BYTES) {
            await reader.cancel();
            throw new DesktopBridgeError("DESKTOP_BRIDGE_RESPONSE_TOO_LARGE", "桌面端返回的数据过大。");
          }
          chunks.push(next.value);
        }
      } finally { reader.releaseLock(); }
    }
    const bytes = chunks.length === 1 ? chunks[0]! : new Uint8Array(total);
    if (chunks.length > 1) {
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    }
    try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown; }
    catch { throw new DesktopBridgeError("DESKTOP_BRIDGE_INVALID_RESPONSE", "桌面端返回的数据无效。"); }
  }

  private websiteMatches(website: string, hostname: string): boolean {
    return website.split(/[;,\r\n]+/).some(candidate => {
      const value = candidate.trim();
      if (!value) return false;
      try {
        const url = new URL(value.includes("://") ? value : `https://${value}`);
        return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password
          && (url.hostname === hostname || hostname.endsWith(`.${url.hostname}`));
      } catch { return false; }
    });
  }
}
