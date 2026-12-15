import { evaluateAssertionExtensions, validateAssertionExtensions, type PasskeyAssertionExtensions, type PasskeyExtensionResults } from './assertion-extensions';
import { packPasskeyMaterial, unpackPasskeyMaterial } from './extension-material';
import { prepareRegistrationPrf, type PasskeyRegistrationPrf, type PasskeyRegistrationPrfResult } from './registration-prf';
import { normalizeCredentialId } from './source-policy';
import { parse as parseDomain } from "tldts";
import { assertPasskeyCounter } from "./ownership-policy";
import { ecCurve, isMlDsa, selectPasskeyRegistrationAlgorithm, type PasskeyRegistrationAlgorithm } from "./registration-policy";
import { generateMlDsa } from './ml-dsa';
import { signPasskey } from './signing-key';
import { assertPasskeyBackupFlags } from './backup-flags';

export function supportsPasskeySigningAlgorithm(algorithm: number): boolean {
  return selectPasskeyRegistrationAlgorithm([algorithm]) !== undefined || algorithm === -37 || algorithm === -8;
}

const MONICA_AAGUID = Uint8Array.of(
  0x6d, 0x6f, 0x6e, 0x69, 0x63, 0x61, 0x4d, 0x33,
  0xa0, 0x01, 0x70, 0x61, 0x73, 0x73, 0x6b, 0x79
);

export interface PasskeyCreateInput {
  origin: string;
  challenge: string;
  rpId?: string;
  rpName: string;
  userId: string;
  userName: string;
  userDisplayName: string;
  algorithms: number[];
  excludeCredentialIds: string[];
  userVerified?: boolean;
  prf?: PasskeyRegistrationPrf;
  /** A trusted caller checked the local preference and the selected writer. */
  allowPrf?: boolean;
  /** Internal storage choice. UUID credentials retain the same 16 bytes in WebAuthn responses. */
  credentialIdFormat?: "uuid";
}

export interface PasskeyCreateOutput {
  credentialId: string;
  credentialIdUuid?: string;
  rpId: string;
  publicKeySpki: string;
  privateKeyPkcs8: string;
  prf?: PasskeyRegistrationPrfResult;
  response: {
    clientDataJSON: string;
    attestationObject: string;
    authenticatorData: string;
    publicKey: string;
    publicKeyAlgorithm: PasskeyRegistrationAlgorithm;
  };
}

export interface PasskeyAssertionInput {
  origin: string;
  challenge: string;
  rpId?: string;
  credentialId: string;
  userHandle: string;
  privateKeyPkcs8: string;
  publicKey?: string;
  extensions?: PasskeyAssertionExtensions;
  allowCredentialIds?: string[];
  /** Defaults to ES256 for existing callers; imported credentials must pass their COSE ID. */
  algorithm?: number;
  /** Exact counter authorized by the source policy; positive counters must already be committed. */
  signCount: number;
  backupEligible?: boolean;
  backupState?: boolean;
  userVerified?: boolean;
}

export function validateRpId(origin: string, requestedRpId?: string): string {
  const page = new URL(origin);
  const pageHost = normalizeRpId(page.hostname);
  const local = isLoopbackRpId(pageHost);
  if (page.protocol !== "https:" && !(local && page.protocol === "http:")) throw new Error("Passkey 只允许安全 HTTPS 来源。");
  const rpId = normalizeRpId(requestedRpId || pageHost);
  if (!pageHost || !rpId || !(pageHost === rpId || pageHost.endsWith(`.${rpId}`))) throw new Error("RP ID 与当前页面来源不匹配。");
  const parsed = parseDomain(rpId, { allowPrivateDomains: true });
  if (!local && !parsed.isIp && !parsed.domain) throw new Error("RP ID 不能是公共后缀。");
  return rpId;
}

async function registrationKey(algorithm: PasskeyRegistrationAlgorithm) {
  if (isMlDsa(algorithm)) {
    const { raw, spki, pkcs8 } = generateMlDsa(algorithm);
    return { spki, pkcs8, coseKey: encodeCbor(new Map<unknown, unknown>([[1, 7], [3, algorithm], [-1, raw]])) };
  }
  const namedCurve = ecCurve(algorithm);
  const pair = namedCurve
    ? await crypto.subtle.generateKey({ name: "ECDSA", namedCurve }, true, ["sign", "verify"])
    : await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const coseKey = encodeCbor(namedCurve
    ? new Map<unknown, unknown>([[1, 2], [3, algorithm], [-1, algorithm === -7 ? 1 : 2], [-2, fromBase64Url(jwk.x!)], [-3, fromBase64Url(jwk.y!)]])
    : new Map<unknown, unknown>([[1, 3], [3, algorithm], [-1, fromBase64Url(jwk.n!)], [-2, fromBase64Url(jwk.e!)]]));
  return { coseKey, spki: new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey)),
    pkcs8: new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey)) };
}

export async function createPasskey(input: PasskeyCreateInput): Promise<PasskeyCreateOutput> {
  const rpId = validateRpId(input.origin, input.rpId);
  assertChallenge(input.challenge);
  const algorithm = selectPasskeyRegistrationAlgorithm(input.algorithms);
  if (algorithm === undefined) throw new Error("不支持此 Passkey 签名算法。");
  const credentialIdUuid = input.credentialIdFormat === "uuid" ? crypto.randomUUID() : undefined;
  const credentialBytes = credentialIdUuid
    ? Uint8Array.from(credentialIdUuid.replace(/-/g, "").match(/../g)!, byte => Number.parseInt(byte, 16))
    : crypto.getRandomValues(new Uint8Array(32));
  const credentialId = toBase64Url(credentialBytes);
  if (input.excludeCredentialIds.includes(credentialId)) throw new Error("此凭据已被网站排除。");
  const prf = await prepareRegistrationPrf(input.prf, input.allowPrf === true, input.userVerified === true);
  const rpHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rpId)));
  const { spki, pkcs8, coseKey } = await registrationKey(algorithm);
  const flags = 0x49 | (input.userVerified ? 0x04 : 0);
  const authenticatorData = concat(rpHash, Uint8Array.of(flags), uint32(0), MONICA_AAGUID, uint16(credentialBytes.length), credentialBytes, coseKey);
  const attestationObject = encodeCbor(new Map<unknown, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authenticatorData]]));
  const clientDataJSON = clientData("webauthn.create", input.challenge, input.origin);
  const keyBytes = pkcs8;
  let privateKeyPkcs8: string;
  try {
    const key = toBase64(keyBytes);
    privateKeyPkcs8 = prf?.material ? packPasskeyMaterial(key, prf.material) : key;
  } finally { keyBytes.fill(0); }
  return {
    credentialId,
    ...(credentialIdUuid ? { credentialIdUuid } : {}),
    rpId,
    publicKeySpki: toBase64(spki),
    privateKeyPkcs8,
    ...(prf ? { prf: prf.client } : {}),
    response: {
      clientDataJSON: toBase64Url(clientDataJSON),
      attestationObject: toBase64Url(attestationObject),
      authenticatorData: toBase64Url(authenticatorData),
      publicKey: toBase64Url(spki),
      publicKeyAlgorithm: algorithm
    }
  };
}

export async function createAssertion(input: PasskeyAssertionInput): Promise<{ response: { clientDataJSON: string; authenticatorData: string; signature: string; userHandle: string }; signCount: number; clientExtensionResults?: PasskeyExtensionResults }> {
  const rpId = validateRpId(input.origin, input.rpId);
  assertChallenge(input.challenge);
  const algorithm = input.algorithm ?? -7;
  if (!supportsPasskeySigningAlgorithm(algorithm)) throw new Error("不支持此 Passkey 签名算法。");
  assertPasskeyBackupFlags(input);
  // Counter policy and any required server commit happen before cryptographic signing.
  assertPasskeyCounter(input.signCount);
  const nextCount = input.signCount;
  const rpHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rpId)));
  const backupEligible = input.backupEligible !== false;
  const backupState = backupEligible && input.backupState === true;
  const requested = validateAssertionExtensions(input.extensions, input.allowCredentialIds ?? []);
  const extensionOutput = await evaluateAssertionExtensions(unpackPasskeyMaterial(input.privateKeyPkcs8).fields, requested, normalizeCredentialId(input.credentialId), input.userVerified === true);
  const signedExtensions = extensionOutput.credentialBlob ? encodeCbor(new Map([['credBlob', extensionOutput.credentialBlob]])) : new Uint8Array();
  extensionOutput.credentialBlob?.fill(0);
  const flags = (signedExtensions.length ? 0x80 : 0) | 0x01 | (backupEligible ? 0x08 : 0) | (backupState ? 0x10 : 0) | (input.userVerified ? 0x04 : 0);
  const authenticatorData = concat(rpHash, Uint8Array.of(flags), uint32(nextCount), signedExtensions);
  const clientDataJSON = clientData("webauthn.get", input.challenge, input.origin);
  const clientHash = new Uint8Array(await crypto.subtle.digest("SHA-256", arrayBuffer(clientDataJSON)));
  const rawSignature = await signPasskey(input.privateKeyPkcs8, algorithm, input.publicKey, concat(authenticatorData, clientHash));
  return {
    response: {
      clientDataJSON: toBase64Url(clientDataJSON),
      authenticatorData: toBase64Url(authenticatorData),
      signature: toBase64Url(ecCurve(algorithm) ? ecdsaRawToDer(rawSignature) : rawSignature),
      userHandle: input.userHandle
    },
    signCount: nextCount,
    ...(Object.keys(extensionOutput.results).length ? { clientExtensionResults: extensionOutput.results } : {})
  };
}

export function normalizeRpId(value: string): string {
  const trimmed = value.trim().replace(/\.+$/, "");
  if (!trimmed) return "";
  if (/[/@?#%]/.test(trimmed)) return "";
  const ipv6 = /^\[[0-9a-f:.]+\]$/i.test(trimmed);
  if (trimmed.includes(":") && !ipv6) return "";
  try {
    const parsed = new URL(`https://${trimmed}/`);
    if (parsed.username || parsed.password || parsed.port || parsed.pathname !== "/" || parsed.search || parsed.hash) return "";
    const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, "");
    if (isLoopbackRpId(hostname) || parseDomain(hostname).isIp) return hostname;
    return hostname.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ? hostname : "";
  } catch {
    return "";
  }
}

function isLoopbackRpId(value: string): boolean {
  return value === "localhost" || value === "127.0.0.1" || value === "[::1]";
}

function clientData(type: "webauthn.create" | "webauthn.get", challenge: string, origin: string): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
}

function assertChallenge(value: string): void {
  if (fromBase64Url(value).length < 16) throw new Error("WebAuthn challenge 太短。");
}

function ecdsaRawToDer(raw: Uint8Array): Uint8Array {
  if (raw.length !== 64 && raw.length !== 96) throw new Error("ECDSA 签名长度无效。");
  const integer = (part: Uint8Array) => {
    let start = 0;
    while (start < part.length - 1 && part[start] === 0) start += 1;
    const body = part.slice(start);
    const positive = body[0] & 0x80 ? concat(Uint8Array.of(0), body) : body;
    return concat(Uint8Array.of(0x02, positive.length), positive);
  };
  const body = concat(integer(raw.slice(0, raw.length / 2)), integer(raw.slice(raw.length / 2)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

function encodeCbor(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return concat(cborHead(2, value.length), value);
  if (typeof value === "string") { const bytes = new TextEncoder().encode(value); return concat(cborHead(3, bytes.length), bytes); }
  if (typeof value === "number" && Number.isInteger(value)) return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  if (value instanceof Map) {
    const entries = [...value.entries()];
    return concat(cborHead(5, entries.length), ...entries.flatMap(([key, item]) => [encodeCbor(key), encodeCbor(item)]));
  }
  throw new Error("不支持的 CBOR 值。");
}

function cborHead(major: number, length: number): Uint8Array {
  if (length < 24) return Uint8Array.of((major << 5) | length);
  if (length < 256) return Uint8Array.of((major << 5) | 24, length);
  if (length < 65536) return concat(Uint8Array.of((major << 5) | 25), uint16(length));
  return concat(Uint8Array.of((major << 5) | 26), uint32(length));
}

function uint16(value: number): Uint8Array { return Uint8Array.of((value >>> 8) & 255, value & 255); }
function uint32(value: number): Uint8Array { return Uint8Array.of((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255); }
function concat(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> { const output = new Uint8Array(arrays.reduce((sum, item) => sum + item.length, 0)); let offset = 0; for (const item of arrays) { output.set(item, offset); offset += item.length; } return output; }
function arrayBuffer(bytes: Uint8Array): ArrayBuffer { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer; }
export function toBase64Url(bytes: Uint8Array): string { return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
export function fromBase64Url(value: string): Uint8Array { return fromBase64(value.replace(/-/g, "+").replace(/_/g, "/")); }
function toBase64(bytes: Uint8Array): string { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); }
function fromBase64(value: string): Uint8Array { const normalized = value + "=".repeat((4 - value.length % 4) % 4); const binary = atob(normalized); return Uint8Array.from(binary, (char) => char.charCodeAt(0)); }
