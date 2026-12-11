import { exactDeflateFrame } from './deflate-framing';
import { parsePortablePasskeyPrivateKey } from './private-key-portability';

export const PASSKEY_BLOB_PREFIX = 'monica-passkey-blobs-v1:';
export interface PasskeyExtensionMaterial {
  credBlob?: string;
  largeBlob?: { uncompressedSize: number | string; data: string };
  hmacCredentials?: { algorithm: 'hmac-sha256'; credWithUV: string; credWithoutUV: string };
}

const invalid = () => new DOMException('Invalid Passkey extension material', 'DataError');
export function extensionBase64(bytes: Uint8Array): string {
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** Bounded, canonical standard/base64url decoding; never includes material in errors. */
export function extensionBytes(value: unknown, maximum: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || value.length > Math.ceil(maximum / 3) * 4
    || !/^[A-Za-z0-9+/_-]*={0,2}$/.test(value) || /[+/]/.test(value) && /[-_]/.test(value)) throw invalid();
  try {
    const bytes = Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    if (bytes.length > maximum || extensionBase64(bytes) !== value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')) { bytes.fill(0); throw invalid(); }
    return bytes;
  } catch { throw invalid(); }
}
function object(value: unknown, names: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !names.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
export function validateExtensionMaterial(value: unknown): PasskeyExtensionMaterial {
  const fields = object(value, ['credBlob', 'largeBlob', 'hmacCredentials']);
  if (!Object.keys(fields).length) throw invalid();
  if ('credBlob' in fields) extensionBytes(fields.credBlob, 255).fill(0);
  if ('hmacCredentials' in fields) {
    const hmac = object(fields.hmacCredentials, ['algorithm', 'credWithUV', 'credWithoutUV']);
    if (hmac.algorithm !== 'hmac-sha256') throw invalid();
    for (const name of ['credWithUV', 'credWithoutUV']) {
      const bytes = extensionBytes(hmac[name], 32);
      const length = bytes.length; bytes.fill(0); if (length !== 32) throw invalid();
    }
  }
  if ('largeBlob' in fields) {
    const blob = object(fields.largeBlob, ['uncompressedSize', 'data']);
    if (typeof blob.uncompressedSize !== 'number' && (typeof blob.uncompressedSize !== 'string' || !/^(0|[1-9][0-9]*)$/.test(blob.uncompressedSize))) throw invalid();
    const size = Number(blob.uncompressedSize);
    if (!Number.isSafeInteger(size) || size < 0 || size > 65536) throw invalid();
    const bytes = extensionBytes(blob.data, 65664);
    try {
      if (!(size === 0 && bytes.length === 0) && !exactDeflateFrame(bytes, size)
        && !(hasZlibHeader(bytes) && exactDeflateFrame(bytes.subarray(2, -4), size))) throw invalid();
    } finally { bytes.fill(0); }
  }
  return fields as unknown as PasskeyExtensionMaterial;
}

export function unpackPasskeyMaterial(value: string): { key: string; fields?: PasskeyExtensionMaterial } {
  if (!value.startsWith(PASSKEY_BLOB_PREFIX)) return { key: value };
  const separator = value.indexOf(':', PASSKEY_BLOB_PREFIX.length);
  if (value.length > 120000 || separator <= PASSKEY_BLOB_PREFIX.length || separator > PASSKEY_BLOB_PREFIX.length + 24000) throw invalid();
  try { return { key: value.slice(PASSKEY_BLOB_PREFIX.length, separator), fields: validateExtensionMaterial(JSON.parse(value.slice(separator + 1))) }; }
  catch { throw invalid(); }
}
export function packPasskeyMaterial(key: string, fields: unknown): string {
  if (!key || key.length > 24000 || key.includes(':')) throw invalid();
  const result = PASSKEY_BLOB_PREFIX + key + ':' + JSON.stringify(validateExtensionMaterial(fields));
  if (result.length > 120000) throw invalid();
  return result;
}
/** UI and export policy can describe the bundle without returning any of its contents. */
export function passkeyExtensionCapabilities(material: string | undefined): { bundled: boolean; prf: boolean } {
  if (!material?.startsWith(PASSKEY_BLOB_PREFIX)) return { bundled: false, prf: false };
  try { return { bundled: true, prf: Boolean(unpackPasskeyMaterial(material).fields?.hmacCredentials) }; }
  catch { return { bundled: true, prf: false }; }
}

/** Only extension-aware codecs use this. Key-only exporters must still reject bundles. */
export function parsePortablePasskeyMaterial(value: unknown) {
  if (typeof value !== 'string') return undefined;
  try {
    const parts = unpackPasskeyMaterial(value);
    const portable = parsePortablePasskeyPrivateKey(parts.key);
    return portable ? { ...portable, material: parts.fields ? packPasskeyMaterial(portable.pkcs8Base64, parts.fields) : portable.pkcs8Base64 } : undefined;
  } catch { return undefined; }
}

/** Streaming decompression bounds output even for hostile compressed input. */
export async function readPasskeyLargeBlob(blob: NonNullable<PasskeyExtensionMaterial['largeBlob']>): Promise<Uint8Array<ArrayBuffer>> {
  const compressed = extensionBytes(blob.data, 65664);
  const size = Number(blob.uncompressedSize);
  if (!compressed.length && size === 0) return compressed;
  try {
    for (const format of ['deflate-raw', 'deflate'] as const) {
      const output = new Uint8Array(size); let offset = 0;
      const raw = format === 'deflate-raw' ? compressed : compressed.subarray(2, -4);
      if (format === 'deflate' && !hasZlibHeader(compressed)) continue;
      if (!exactDeflateFrame(raw, size)) continue;
      const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream(format)).getReader();
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (offset + value.length > size) { value.fill(0); throw invalid(); }
          output.set(value, offset); offset += value.length; value.fill(0);
        }
        if (offset !== size) throw invalid();
        return output;
      } catch { output.fill(0); await reader.cancel().catch(() => undefined); }
      finally { reader.releaseLock(); }
    }
    throw invalid();
  } finally { compressed.fill(0); }
}

function hasZlibHeader(bytes: Uint8Array): boolean {
  return bytes.length >= 6 && bytes[0] % 16 === 8 && bytes[0] >> 4 <= 7 && (bytes[1] & 32) === 0 && ((bytes[0] << 8) + bytes[1]) % 31 === 0;
}
