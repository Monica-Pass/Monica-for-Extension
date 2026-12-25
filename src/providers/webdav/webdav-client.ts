import { bytesToBase64 } from "../../security/encoding";
import { readBoundedResponseBytes, readBoundedResponseText } from "../bounded-body";
import { ProviderTransportError, providerHttpError, resilientFetch, type ProviderResponseConsumer, type ProviderTransportPolicy } from "../provider-transport";
import { DEFAULT_ZIP_SAFETY_LIMITS } from "./zip-safety";

export interface WebDavCredentials {
  baseUrl: string;
  username: string;
  password: string;
}

export interface WebDavBackupFile {
  name: string;
  url: string;
  etag?: string;
  size?: number;
  lastModified?: string;
  encrypted: boolean;
}

export interface WebDavClientLimits {
  maxMultiStatusBytes: number;
  maxDownloadBytes: number;
  maxUploadBytes: number;
}

export const DEFAULT_WEBDAV_CLIENT_LIMITS: Readonly<WebDavClientLimits> = Object.freeze({
  maxMultiStatusBytes: 2 * 1024 * 1024,
  // V2 adds a fixed 68-byte authenticated header and a 16-byte GCM tag.
  maxDownloadBytes: DEFAULT_ZIP_SAFETY_LIMITS.maxArchiveBytes + 84,
  maxUploadBytes: DEFAULT_ZIP_SAFETY_LIMITS.maxArchiveBytes + 84
});

const BACKUP_FILE_PATTERN = /^monica_backup_[^/]+(?:\.enc)?\.zip$/i;

export class WebDavClient {
  constructor(
    private readonly credentials: WebDavCredentials,
    private readonly fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
    private readonly transportPolicy: ProviderTransportPolicy = {},
    private readonly limitOverrides: Partial<WebDavClientLimits> = {}
  ) {}

  async testConnection(signal?: AbortSignal): Promise<void> {
    await this.request(collectionUrl(this.credentials.baseUrl), { method: "PROPFIND", headers: { Depth: "0" }, signal }, "WebDAV 连接", async (response) => {
      if (!response.ok && response.status !== 207) throw webDavError("连接 WebDAV 失败", response);
    });
  }

  async listBackups(signal?: AbortSignal, createMissing = true): Promise<WebDavBackupFile[]> {
    const folderUrl = backupFolderUrl(this.credentials.baseUrl);
    let result = await this.listFolder(folderUrl, signal);
    if (result.status === 404) {
      if (!createMissing) return [];
      await this.ensureBackupFolder(signal);
      result = await this.listFolder(folderUrl, signal);
    }
    if (result.status !== 200 && result.status !== 207) throw result.error;
    return parseMultiStatus(result.body, folderUrl)
      .filter((file) => BACKUP_FILE_PATTERN.test(file.name))
      .sort((left, right) => compareBackups(right, left));
  }

  async download(file: WebDavBackupFile, signal?: AbortSignal): Promise<Uint8Array> {
    const limits = this.limits();
    assertBackupFileUrl(file.url, backupFolderUrl(this.credentials.baseUrl));
    if (!BACKUP_FILE_PATTERN.test(file.name)) throw new Error("WebDAV 备份文件名不符合 Monica 格式。");
    if (file.size !== undefined && (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > limits.maxDownloadBytes)) {
      throw new Error("WebDAV 备份下载超过安全上限。");
    }
    const expectedEtag = normalizeEtag(file.etag);
    const headers: Record<string, string> = expectedEtag && expectedEtag !== "*" && !expectedEtag.startsWith("W/") ? { "If-Match": expectedEtag } : {};
    return this.request(file.url, { method: "GET", headers, signal }, "WebDAV 下载备份", async (response, requestSignal) => {
      if (!response.ok) throw webDavError(`下载备份 ${file.name} 失败`, response);
      const receivedEtag = normalizeEtag(response.headers.get("etag"));
      // Read-only weak comparison tolerates Apache's fresh-file W/ transition.
      // Weak validators are still never sent as If-Match or used to overwrite.
      if (file.etag?.trim() && receivedEtag && !sameEtagEntity(expectedEtag, receivedEtag)) throw new Error("WebDAV 备份在下载期间发生变化，请重新同步。");
      return readBoundedResponseBytes(response, limits.maxDownloadBytes, "WebDAV 备份下载", requestSignal);
    });
  }

  async upload(bytes: Uint8Array, encrypted: boolean, signal?: AbortSignal): Promise<WebDavBackupFile> {
    if (bytes.length > this.limits().maxUploadBytes) throw new Error("WebDAV 备份上传超过安全上限。");
    await this.ensureBackupFolder(signal);
    const now = new Date();
    const name = `monica_backup_${formatTimestamp(now)}_browser${encrypted ? ".enc.zip" : ".zip"}`;
    const url = joinUrl(backupFolderUrl(this.credentials.baseUrl), name);
    const file: WebDavBackupFile = { name, url, size: bytes.length, lastModified: now.toISOString(), encrypted };
    try {
      await this.request(url, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", "If-None-Match": "*" },
        body: bytes as BodyInit,
        signal
      }, "WebDAV 上传备份", async (response) => {
        if (!response.ok) throw webDavError(`上传备份 ${name} 失败`, response);
      });
    } catch (cause) {
      if (cause instanceof ProviderTransportError && ["conflict", "network", "timeout", "server"].includes(cause.code)) {
        // A lost response does not authorize another PUT. Confirm this exact
        // immutable snapshot, retaining the original error if it is not there.
        try { return await this.verifyUpload(file, bytes, signal); } catch { /* Preserve the failed upload outcome. */ }
      }
      throw cause;
    }
    return this.verifyUpload(file, bytes, signal);
  }

  private async verifyUpload(file: WebDavBackupFile, intended: Uint8Array, signal?: AbortSignal): Promise<WebDavBackupFile> {
    return this.request(file.url, { method: "GET", signal }, "WebDAV 确认备份", async (response, requestSignal) => {
      if (!response.ok) throw webDavError("读取刚上传的 WebDAV 备份失败", response);
      const received = await readBoundedResponseBytes(response, this.limits().maxDownloadBytes, "WebDAV 备份确认", requestSignal);
      if (received.length !== intended.length || !received.every((byte, index) => byte === intended[index])) {
        throw new Error("WebDAV 备份上传后内容校验失败，请重新同步。");
      }
      return { ...file, etag: normalizeEtag(response.headers.get("etag")) || undefined,
        lastModified: response.headers.get("last-modified") || file.lastModified };
    });
  }

  private async ensureBackupFolder(signal?: AbortSignal): Promise<void> {
    const folderUrl = backupFolderUrl(this.credentials.baseUrl);
    const check = await this.request(collectionUrl(folderUrl), { method: "PROPFIND", headers: { Depth: "0" }, signal }, "WebDAV 检查目录", async (response) => ({ status: response.status, error: response.ok || response.status === 207 ? undefined : webDavError("检查 Monica_Backups 目录失败", response) }));
    if (check.status >= 200 && check.status < 300 || check.status === 207) return;
    if (check.status !== 404) throw check.error || new Error("检查 Monica_Backups 目录失败。");
    await this.request(folderUrl, { method: "MKCOL", signal }, "WebDAV 创建目录", async (response) => {
      if (!response.ok && response.status !== 405) throw webDavError("创建 Monica_Backups 目录失败", response);
    });
  }

  private async listFolder(folderUrl: string, signal?: AbortSignal): Promise<{ status: number; body: string; error: Error }> {
    return this.request(collectionUrl(folderUrl), { method: "PROPFIND", headers: { Depth: "1" }, signal }, "WebDAV 列出备份", async (response, requestSignal) => {
      if (!response.ok && response.status !== 207) return { status: response.status, body: "", error: webDavError("读取 Monica_Backups 失败", response) };
      return { status: response.status, body: await readBoundedResponseText(response, this.limits().maxMultiStatusBytes, "WebDAV 目录响应", requestSignal), error: new Error() };
    });
  }

  private request<T>(url: string, init: RequestInit, operation: string, consume: ProviderResponseConsumer<T>): Promise<T> {
    assertSameProviderOrigin(url, this.credentials.baseUrl);
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Basic ${bytesToBase64(new TextEncoder().encode(`${this.credentials.username}:${this.credentials.password}`))}`);
    headers.set("Accept", "*/*");
    return resilientFetch(url, { ...init, headers, cache: "no-store", credentials: "omit", redirect: "error" }, {
      ...this.transportPolicy,
      operation,
      fetcher: this.fetcher,
      idempotent: init.method !== "PUT",
      // The deadline spans sending the request body and reading the response
      // body; archive-sized GET/PUT transfers cannot fit the 15s default, while
      // metadata calls (PROPFIND/MKCOL) keep it.
      ...(init.method === "GET" || init.method === "PUT"
        ? { timeoutMs: this.transportPolicy.timeoutMs ?? (init.method === "GET" ? 600_000 : 300_000) }
        : {})
    }, consume);
  }

  private limits(): WebDavClientLimits {
    const limits = { ...DEFAULT_WEBDAV_CLIENT_LIMITS, ...this.limitOverrides };
    for (const [name, value] of Object.entries(limits)) {
      if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`WebDAV 安全限制无效: ${name}`);
    }
    return limits;
  }
}

const MAX_ETAG_LENGTH = 1024;
// RFC 9110 §8.8.3: etagc = %x21 / %x23-7E / obs-text (no DQUOTE, SP, or CTL).
const OPAQUE_ETAG_PATTERN = /^[\x21\x23-\x7e\x80-\xff]+$/;
const STRONG_ETAG_PATTERN = /^"[\x21\x23-\x7e\x80-\xff]*"$/;

export function normalizeEtag(raw: string | null | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value || value.length > MAX_ETAG_LENGTH || /[\r\n]/.test(value)) return "";
  if (value === "*") return "*";
  const isWeak = value.startsWith("W/");
  const body = (isWeak ? value.slice(2) : value).trim();
  if (!body) return "";
  if (body.length >= 2 && body.startsWith('"') && body.endsWith('"')) {
    return body.slice(1, -1).includes('"') ? "" : `${isWeak ? "W/" : ""}${body}`;
  }
  // Tolerate servers (e.g., Seafile seafdav / older WsgiDAV) that omit quotes in DAV:getetag.
  if (body !== "*" && OPAQUE_ETAG_PATTERN.test(body)) {
    return `${isWeak ? "W/" : ""}"${body}"`;
  }
  return "";
}

export function sameEtagEntity(left: string | null | undefined, right: string | null | undefined): boolean {
  const normalizedLeft = normalizeEtag(left);
  const normalizedRight = normalizeEtag(right);
  if (!normalizedLeft || !normalizedRight || normalizedLeft === "*" || normalizedRight === "*") return false;
  return normalizedLeft.replace(/^W\//, "") === normalizedRight.replace(/^W\//, "");
}

export function normalizeStrongEtag(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const normalized = normalizeEtag(raw);
  return STRONG_ETAG_PATTERN.test(normalized) ? normalized : undefined;
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("WebDAV 地址不能为空。");
  const withScheme = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
  const url = new URL(withScheme);
  if (url.username || url.password) throw new Error("WebDAV 地址不能包含用户名或密码。");
  if (url.search || url.hash) throw new Error("WebDAV 地址不能包含查询参数或片段。");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopbackHost(url.hostname))) {
    throw new Error("WebDAV 必须使用 HTTPS；仅回环地址允许 HTTP。");
  }
  return url.toString().replace(/\/$/, "");
}

export function backupFolderUrl(baseUrl: string): string {
  const normalized = normalizeServerUrl(baseUrl);
  return /\/Monica_Backups$/i.test(new URL(normalized).pathname) ? normalized : joinUrl(normalized, "Monica_Backups");
}

/** Canonical directory URL: avoids Apache's 301 without relaxing redirect safety. */
export function collectionUrl(baseUrl: string): string {
  return `${normalizeServerUrl(baseUrl)}/`;
}

export function parseMultiStatus(xml: string, folderUrl: string): WebDavBackupFile[] {
  const trustedFolderUrl = backupFolderUrl(folderUrl);
  const responses = xml.match(/<(?:[A-Za-z0-9_-]+:)?response\b[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?response>/gi) || [];
  return responses.flatMap((block): WebDavBackupFile[] => {
    if (/<(?:[A-Za-z0-9_-]+:)?collection\b/i.test(block)) return [];
    const href = xmlValue(block, "href");
    if (!href) return [];
    const resolvedUrl = new URL(href, `${trustedFolderUrl.replace(/\/$/, "")}/`);
    assertBackupFileUrl(resolvedUrl.toString(), trustedFolderUrl);
    const decodedPath = safeDecode(resolvedUrl.pathname);
    const name = decodedPath.split("/").filter(Boolean).pop() || "";
    if (!name) return [];
    return [{
      name,
      url: resolvedUrl.toString(),
      etag: normalizeEtag(xmlValue(block, "getetag")) || undefined,
      size: optionalNumber(xmlValue(block, "getcontentlength")),
      lastModified: xmlValue(block, "getlastmodified") || undefined,
      encrypted: /\.enc\.zip$/i.test(name)
    }];
  });
}

function assertSameProviderOrigin(target: string, configuredBaseUrl: string): void {
  const base = new URL(normalizeServerUrl(configuredBaseUrl));
  const url = new URL(target);
  if (url.origin !== base.origin || url.username || url.password || url.search || url.hash) {
    throw new Error("请求越过 WebDAV Provider 安全边界。");
  }
}

function assertBackupFileUrl(target: string, folderUrl: string): void {
  const folder = new URL(backupFolderUrl(folderUrl));
  const url = new URL(target);
  const prefix = `${folder.pathname.replace(/\/$/, "")}/`;
  const decodedRelativePath = safeDecode(url.pathname.slice(prefix.length));
  if (
    url.origin !== folder.origin ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.startsWith(prefix) ||
    !decodedRelativePath ||
    decodedRelativePath.includes("/") ||
    decodedRelativePath.includes("\\") ||
    decodedRelativePath === "." ||
    decodedRelativePath === ".."
  ) {
    throw new Error("目标越过 WebDAV 备份目录边界。");
  }
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

function joinUrl(base: string, child: string): string {
  const url = new URL(base.endsWith("/") ? base : `${base}/`);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/${child.split("/").filter(Boolean).map(encodeURIComponent).join("/")}`;
  return url.toString();
}

function xmlValue(block: string, localName: string): string {
  const match = block.match(new RegExp(`<(?:[A-Za-z0-9_-]+:)?${localName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${localName}>`, "i"));
  return match ? decodeXml(match[1].trim()) : "";
}

function decodeXml(value: string): string {
  return value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
}

function safeDecode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

function optionalNumber(value: string): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function compareBackups(left: WebDavBackupFile, right: WebDavBackupFile): number {
  const leftTime = left.lastModified ? Date.parse(left.lastModified) : 0;
  const rightTime = right.lastModified ? Date.parse(right.lastModified) : 0;
  return leftTime - rightTime || left.name.localeCompare(right.name);
}

function formatTimestamp(date: Date): string {
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}_${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}_${pad(date.getUTCMilliseconds(), 3)}`;
}

function webDavError(prefix: string, response: Response): Error {
  return providerHttpError(prefix, response);
}
