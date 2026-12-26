import { isLoopbackHost } from "../bitwarden/bitwarden-server";

export const MONICA_CLOUD_MAX_URL_LENGTH = 2048;

/**
 * Validates and normalizes a Monica Cloud base URL (e.g. `https://cloud.example.com`).
 * HTTPS is required except on loopback interfaces for local self-hosted testing.
 */
export function normalizeMonicaCloudServerUrl(rawServerUrl: string): string {
  const trimmed = rawServerUrl.trim();
  if (!trimmed) throw new Error("Monica Cloud 服务器地址不能为空。");
  if (trimmed.length > MONICA_CLOUD_MAX_URL_LENGTH) throw new Error("Monica Cloud 服务器地址过长。");
  if (trimmed.includes("\\") || /\s/.test(trimmed)) {
    throw new Error("Monica Cloud 服务器地址格式无效。");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error("Monica Cloud 服务器地址不是有效的 URL。");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Monica Cloud 服务器地址不能包含用户名或密码。");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("Monica Cloud 服务器地址不能包含查询参数或片段。");
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) {
    throw new Error("Monica Cloud 服务器地址必须使用 HTTPS。");
  }

  const lower = trimmed.toLowerCase();
  if (lower.includes("%2e") || lower.includes("%2f") || lower.includes("%5c")) {
    throw new Error("Monica Cloud 服务器地址不能包含编码路径分隔符。");
  }

  const cleanPath = parsed.pathname.replace(/\/api\/v1\/?$/i, "").replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

export function monicaCloudApiUrl(serverUrl: string, path: string): string {
  const base = normalizeMonicaCloudServerUrl(serverUrl);
  if (!path.startsWith("/")) throw new Error("Monica Cloud API path must start with '/'.");
  return `${base}/api/v1${path}`;
}
