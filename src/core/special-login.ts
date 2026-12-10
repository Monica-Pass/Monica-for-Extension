import { parseLosslessJson } from "./lossless-json";
import { preserveUneditedProjection } from "./edited-projection";
export interface WifiMetadata {
  ssid: string;
  hiddenNetwork: boolean;
  security: "NONE" | "WEP" | "WPA_WPA2" | "WPA2_WPA3" | "WPA3" | "WPA2_ENTERPRISE" | "WPA3_ENTERPRISE";
  bssid: string;
  eap?: Record<string, unknown> | null;
  macRandomization?: string;
  proxy?: Record<string, unknown>;
  ip?: Record<string, unknown>;
}

export interface SshKeyMetadata {
  algorithm: string;
  keySize: number;
  publicKeyOpenSsh: string;
  privateKeyOpenSsh: string;
  fingerprintSha256: string;
  comment: string;
  format: string;
}

const WIFI_SECURITIES = new Set<WifiMetadata["security"]>(["NONE", "WEP", "WPA_WPA2", "WPA2_WPA3", "WPA3", "WPA2_ENTERPRISE", "WPA3_ENTERPRISE"]);

export function parseWifiMetadata(raw: string | undefined): WifiMetadata {
  const source = parseObject(raw);
  const security = String(source.security || "WPA2_WPA3").toUpperCase() as WifiMetadata["security"];
  return {
    ssid: string(source.ssid),
    hiddenNetwork: Boolean(source.hiddenNetwork),
    security: WIFI_SECURITIES.has(security) ? security : "WPA2_WPA3",
    bssid: string(source.bssid),
    eap: objectOrNull(source.eap),
    macRandomization: optional(source.macRandomization),
    proxy: objectOrUndefined(source.proxy),
    ip: objectOrUndefined(source.ip)
  };
}

export function serializeWifiMetadata(original: string | undefined, value: WifiMetadata): string {
  const source = parseObject(original, true);
  if (original && sameWifiMetadata(parseWifiMetadata(original), value)) return original;
  const edited = original ? preserveUneditedProjection(source, parseWifiMetadata(original), value as unknown as Record<string, unknown>) : value;
  return JSON.stringify({ ...source, ...edited });
}

export function buildWifiQrPayload(value: WifiMetadata, password: string, identity = ""): string {
  const security = value.security === "NONE" ? "nopass" : value.security === "WEP" ? "WEP" : value.security.includes("ENTERPRISE") ? "WPA2-EAP" : "WPA";
  const fields = [`T:${security}`, `S:${escapeWifi(value.ssid)}`];
  if (password) fields.push(`P:${escapeWifi(password)}`);
  if (identity) fields.push(`I:${escapeWifi(identity)}`);
  if (value.hiddenNetwork) fields.push("H:true");
  return `WIFI:${fields.join(";")};;`;
}

export function parseWifiQrPayload(raw: string): (Pick<WifiMetadata, "ssid" | "security" | "hiddenNetwork"> & { password: string; identity?: string }) | undefined {
  const text = raw.trim();
  if (text.slice(0, 5).toUpperCase() !== "WIFI:") return;
  const fields = new Map<string, string>();
  let token = "";
  const addField = () => {
    const separator = token.indexOf(":");
    if (separator < 0) return true;
    const key = token.slice(0, separator).toUpperCase();
    if (!["S", "T", "P", "H", "I"].includes(key)) return true;
    if (fields.has(key)) return false;
    fields.set(key, token.slice(separator + 1));
    return true;
  };
  for (let i = 5; i < text.length; i++) {
    if (text[i] === "\\") {
      if (++i >= text.length) return;
      token += text[i];
    } else if (text[i] === ";") {
      if (!addField()) return;
      token = "";
    } else token += text[i];
  }
  if (!addField()) return;
  const ssid = fields.get("S");
  if (!ssid?.trim()) return;
  const type = (fields.get("T") ?? "WPA").toUpperCase();
  const security = type === "NOPASS" || type === "" ? "NONE" : type === "WEP" ? "WEP"
    : type === "WPA3" || type === "SAE" ? "WPA3"
    : type === "WPA-EAP" || type === "WPA2-EAP" ? "WPA2_ENTERPRISE"
    : type === "WPA3-EAP" ? "WPA3_ENTERPRISE" : "WPA2_WPA3";
  return { ssid, security, password: fields.get("P") ?? "", hiddenNetwork: fields.get("H")?.toLowerCase() === "true", identity: fields.get("I") };
}

export function parseSshKeyMetadata(raw: string | undefined): SshKeyMetadata {
  const source = parseObject(raw);
  return {
    algorithm: string(source.algorithm),
    keySize: safeInteger(source.keySize),
    publicKeyOpenSsh: string(source.publicKeyOpenSsh),
    privateKeyOpenSsh: string(source.privateKeyOpenSsh),
    fingerprintSha256: string(source.fingerprintSha256),
    comment: string(source.comment),
    format: string(source.format) || "OPENSSH"
  };
}

export function serializeSshKeyMetadata(original: string | undefined, value: SshKeyMetadata): string {
  const source = parseObject(original, true);
  if (original && sameSshKeyMetadata(parseSshKeyMetadata(original), value)) return original;
  if (!original && ![value.algorithm, value.publicKeyOpenSsh, value.privateKeyOpenSsh, value.fingerprintSha256].some((field) => field.trim())) return "";
  const edited = original ? preserveUneditedProjection(source, parseSshKeyMetadata(original), value as unknown as Record<string, unknown>) : value;
  return JSON.stringify({ ...source, ...edited });
}

function parseObject(raw: string | undefined, strict = false): Record<string, unknown> {
  try {
    const value = raw ? parseLosslessJson(raw) : {};
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("元数据不是对象。");
    return value as Record<string, unknown>;
  } catch {
    if (strict) throw new Error("元数据格式不受支持，未覆盖原内容。");
    return {};
  }
}

function objectOrNull(value: unknown): Record<string, unknown> | null | undefined {
  return value == null ? (value as null | undefined) : objectOrUndefined(value) || {};
}

function objectOrUndefined(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function sameWifiMetadata(left: WifiMetadata, right: WifiMetadata): boolean {
  return left.ssid === right.ssid
    && left.hiddenNetwork === right.hiddenNetwork
    && left.security === right.security
    && left.bssid === right.bssid
    && structuredEqual(left.eap, right.eap)
    && left.macRandomization === optional(right.macRandomization)
    && structuredEqual(left.proxy, right.proxy)
    && structuredEqual(left.ip, right.ip);
}

function sameSshKeyMetadata(left: SshKeyMetadata, right: SshKeyMetadata): boolean {
  return left.algorithm === right.algorithm
    && left.keySize === safeInteger(right.keySize)
    && left.publicKeyOpenSsh === right.publicKeyOpenSsh
    && left.privateKeyOpenSsh === right.privateKeyOpenSsh
    && left.fingerprintSha256 === right.fingerprintSha256
    && left.comment === right.comment
    && left.format === right.format;
}

function structuredEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function string(value: unknown): string { return typeof value === "string" ? value : value == null ? "" : String(value); }
function optional(value: unknown): string | undefined { return string(value).trim() || undefined; }
function safeInteger(value: unknown): number { const parsed = Number(value); return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0; }
function escapeWifi(value: string): string { return value.replace(/([\\;,:"])/g, "\\$1"); }
