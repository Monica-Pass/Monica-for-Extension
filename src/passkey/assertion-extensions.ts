import { extensionBase64, extensionBytes, readPasskeyLargeBlob, type PasskeyExtensionMaterial } from './extension-material';

export interface PasskeyPrfValues { first: string; second?: string }
export interface PasskeyAssertionExtensions {
  prf?: { eval?: PasskeyPrfValues; evalByCredential?: Record<string, PasskeyPrfValues> };
  getCredBlob?: boolean;
  largeBlob?: { read?: boolean; write?: string };
}
export interface PasskeyExtensionResults {
  prf?: { enabled?: boolean; results?: PasskeyPrfValues };
  getCredBlob?: string;
  largeBlob?: { blob?: string; written?: boolean };
}
const invalid = () => new DOMException('Invalid Passkey extension request', 'DataError');
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
function binary(value: unknown, max = 65536): string {
  const bytes = extensionBytes(value, max);
  const normalized = extensionBase64(bytes); bytes.fill(0);
  if (normalized !== value) throw invalid();
  return normalized;
}
export function validatePrfValues(input: unknown): PasskeyPrfValues {
  const value = object(input, ['first', 'second']);
  return { first: binary(value.first), ...(value.second !== undefined ? { second: binary(value.second) } : {}) };
}

export function serializePrfValues(input: unknown): PasskeyPrfValues {
  const v = object(input, ['first', 'second']);
  return { first: encodeBufferSource(v.first), ...(v.second !== undefined ? { second: encodeBufferSource(v.second) } : {}) };
}

function encodeBufferSource(input: unknown): string {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : ArrayBuffer.isView(input)
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : undefined;
  if (!bytes || bytes.length > 65536) throw invalid();
  return extensionBase64(bytes);
}
export function validateAssertionExtensions(input: unknown, allowed: string[]): PasskeyAssertionExtensions | undefined {
  if (input === undefined) return undefined;
  if (JSON.stringify(input).length > 256000) throw invalid();
  const value = object(input, ['prf', 'getCredBlob', 'largeBlob']);
  const result: PasskeyAssertionExtensions = {};
  if (value.prf !== undefined) {
    const prf = object(value.prf, ['eval', 'evalByCredential']); result.prf = {};
    if (prf.eval !== undefined) result.prf.eval = validatePrfValues(prf.eval);
    if (prf.evalByCredential !== undefined) {
      if (!allowed.length) throw invalid();
      const byCredential = object(prf.evalByCredential, allowed);
      result.prf.evalByCredential = Object.fromEntries(Object.entries(byCredential).map(([id, inputs]) => {
        if (!id || id.length > 1364) throw invalid();
        binary(id, 1023);
        return [id, validatePrfValues(inputs)];
      }));
    }
  }
  if (value.getCredBlob !== undefined) {
    if (typeof value.getCredBlob !== 'boolean') throw invalid();
    result.getCredBlob = value.getCredBlob;
  }
  if (value.largeBlob !== undefined) {
    const blob = object(value.largeBlob, ['read', 'write']);
    if (blob.read !== undefined && typeof blob.read !== 'boolean' || blob.read === true && blob.write !== undefined) throw invalid();
    if (blob.write !== undefined && allowed.length !== 1) throw invalid();
    result.largeBlob = { ...(blob.read !== undefined ? { read: blob.read as boolean } : {}), ...(blob.write !== undefined ? { write: binary(blob.write) } : {}) };
  }
  return result;
}

/** MAIN-world BufferSources become bounded base64url; the background validates again. */
export function serializeAssertionExtensions(input: unknown, allowed: string[]): PasskeyAssertionExtensions | undefined {
  if (input === undefined) return undefined;
  const filtered = Object.fromEntries(Object.entries(input as Record<string, unknown>).filter(([name, value]) => !(value === false && ['credProps', 'enforceCredentialProtectionPolicy'].includes(name))));
  const value = object(filtered, ['prf', 'getCredBlob', 'largeBlob']);
  const wire: Record<string, unknown> = { ...value };
  if (value.prf !== undefined) {
    const prf = object(value.prf, ['eval', 'evalByCredential']);
    wire.prf = { ...(prf.eval !== undefined ? { eval: serializePrfValues(prf.eval) } : {}), ...(prf.evalByCredential !== undefined ? { evalByCredential: Object.fromEntries(Object.entries(object(prf.evalByCredential, allowed)).map(([key, v]) => [key, serializePrfValues(v)])) } : {}) };
  }
  if (value.largeBlob !== undefined) { const blob = object(value.largeBlob, ['read', 'write']); wire.largeBlob = { ...blob, ...(blob.write !== undefined ? { write: encodeBufferSource(blob.write) } : {}) }; }
  return validateAssertionExtensions(wire, allowed);
}

/** The caller must already have validated the RP, selected the credential and verified the user. */
export async function evaluateVerifiedPrf(seed: string, values: PasskeyPrfValues): Promise<PasskeyPrfValues> {
  const secret = extensionBytes(seed, 32);
  try {
    if (secret.length !== 32) throw invalid();
    const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const evaluate = async (input: string) => {
      const bytes = extensionBytes(input, 65536); const prefix = new TextEncoder().encode('WebAuthn PRF\0');
      const salted = new Uint8Array(prefix.length + bytes.length); salted.set(prefix); salted.set(bytes, prefix.length);
      let salt: Uint8Array<ArrayBuffer> | undefined; let output: Uint8Array<ArrayBuffer> | undefined;
      try { salt = new Uint8Array(await crypto.subtle.digest('SHA-256', salted)); output = new Uint8Array(await crypto.subtle.sign('HMAC', key, salt)); return extensionBase64(output); }
      finally { bytes.fill(0); salted.fill(0); salt?.fill(0); output?.fill(0); }
    };
    return { first: await evaluate(values.first), ...(values.second !== undefined ? { second: await evaluate(values.second) } : {}) };
  } finally { secret.fill(0); }
}

/** Called only after origin/RP checks and fresh UV. Only the with-UV seed is used. */
export async function evaluateAssertionExtensions(fields: PasskeyExtensionMaterial | undefined, request: PasskeyAssertionExtensions | undefined, credentialId: string, userVerified: boolean) {
  const results: PasskeyExtensionResults = {};
  let credentialBlob: Uint8Array<ArrayBuffer> | undefined;
  if (!fields || !request) return { results, credentialBlob };
  if (!userVerified) throw new DOMException('Passkey extensions require user verification', 'NotAllowedError');
  if (request.prf && fields.hmacCredentials) {
    results.prf = {};
    const byCredential = request.prf.evalByCredential;
    const values = byCredential && Object.prototype.hasOwnProperty.call(byCredential, credentialId)
      ? byCredential[credentialId] : request.prf.eval;
    if (values) results.prf.results = await evaluateVerifiedPrf(fields.hmacCredentials.credWithUV, values);
  }
  if (request.getCredBlob && fields.credBlob !== undefined) { credentialBlob = extensionBytes(fields.credBlob, 255); results.getCredBlob = extensionBase64(credentialBlob); }
  if (request.largeBlob && (fields.largeBlob || fields.credBlob !== undefined)) {
    results.largeBlob = {};
    if (request.largeBlob.write !== undefined) results.largeBlob.written = false;
    else if (request.largeBlob.read && fields.largeBlob) { const blob = await readPasskeyLargeBlob(fields.largeBlob); try { results.largeBlob.blob = extensionBase64(blob); } finally { blob.fill(0); } }
  }
  return { results, credentialBlob };
}
