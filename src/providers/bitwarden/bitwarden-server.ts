export interface BitwardenServerUrls {
  vault: string;
  api: string;
  identity: string;
}

export function inferBitwardenServerUrls(rawVaultUrl: string): BitwardenServerUrls {
  const raw = rawVaultUrl.trim() || "https://vault.bitwarden.com";
  const parsed = new URL(raw.includes("://") ? raw : `https://${raw}`);
  if (parsed.username || parsed.password) throw new Error("Bitwarden 地址不能包含用户名或密码。");
  if (parsed.search || parsed.hash) throw new Error("Bitwarden 地址不能包含查询参数或片段。");
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) throw new Error("Bitwarden 地址必须使用 HTTPS。");
  parsed.pathname = parsed.pathname.replace(/\/(api|identity)\/?$/i, "").replace(/\/$/, "");
  const vault = parsed.toString().replace(/\/$/, "");
  if (parsed.hostname === "vault.bitwarden.com") return { vault: "https://vault.bitwarden.com", api: "https://api.bitwarden.com", identity: "https://identity.bitwarden.com" };
  if (parsed.hostname === "vault.bitwarden.eu") return { vault: "https://vault.bitwarden.eu", api: "https://api.bitwarden.eu", identity: "https://identity.bitwarden.eu" };
  return { vault, api: `${vault}/api`, identity: `${vault}/identity` };
}

export function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

export function bitwardenWebVaultLinks(value: unknown) {
  if (typeof value !== 'string') return;
  const raw = value.trim();
  if (!/^https?:\/\/[^/@]+(?:\/|$)/i.test(raw) || /[\\?#\s]/.test(raw)) return;
  try {
    const server = new URL(raw);
    const { vault } = inferBitwardenServerUrls(raw);
    const target = new URL(vault);
    const path = server.pathname.replace(/\/(api|identity)\/?$/i, '').replace(/\/$/, '');
    if (server.origin !== target.origin || path !== target.pathname.replace(/\/$/, '')) return;
    return {
      register: `${vault}/#/register`,
      password: `${vault}/#/settings/security/password`,
      kdf: `${vault}/#/settings/security/security-keys`
    };
  } catch {
    return;
  }
}
