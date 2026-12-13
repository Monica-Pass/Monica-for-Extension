import { decode, encode } from 'cborg';
import { cmac } from '@noble/ciphers/aes.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { base64ToBytes, bytesToBase64, randomBytes } from '../../security/encoding';
import type { BitwardenSymmetricKey as Key } from './bitwarden-crypto';

export const XAES = -70010, XCHACHA = -70000, DOCUMENT_KEY = 3;
export const TEXT = 'application/x.bitwarden.utf8-padded', DOCUMENT = 'application/x.bitwarden.cbor-padded';
export const LEGACY_KEY = 'application/x.bitwarden.legacy-key';
const empty = new Uint8Array();
export function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Bitwarden 密钥或加密数据无效。');
}
export function binary(value: unknown, length?: number): Uint8Array {
  check(value instanceof Uint8Array && (length === undefined || value.length === length));
  return value;
}
export function b64(value: unknown): Uint8Array {
  check(typeof value === 'string' && value.length > 0 && value.length <= 1024 * 1024 && /^[A-Za-z0-9+/]+={0,2}$/.test(value));
  return base64ToBytes(value);
}
export function equal(a: Uint8Array, b: unknown) {
  check(b instanceof Uint8Array && a.length === b.length);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  check(diff === 0);
}
export function unpack(bytes: Uint8Array): unknown {
  check(bytes.length > 0 && bytes.length <= 1024 * 1024);
  try { return decode(bytes, { strict: true, useMaps: true, rejectDuplicateMapKeys: true, rejectInvalidUtf8: true,
    allowIndefinite: false, allowUndefined: false, allowNaN: false, allowInfinity: false, allowBigInt: false }); } catch { check(false); }
}
export function fields(value: unknown, names: (string | number)[]): Map<string | number, unknown> {
  check(value instanceof Map && value.size === names.length && names.every(n => value.has(n)));
  return value;
}
function pad(data: Uint8Array, minimum: number) {
  const count = Math.max(1, minimum - data.length);
  const padded = new Uint8Array(data.length + count).fill(count);
  padded.set(data);
  return padded;
}
function unpad(data: Uint8Array) {
  const n = data[data.length - 1];
  check(n && n <= data.length && data.subarray(-n).every(v => v === n));
  return data.subarray(0, data.length - n);
}
export function freshKey(algorithm = XAES): Key {
  return { encKey: randomBytes(32), macKey: empty, modern: { algorithm, id: randomBytes(16), operations: algorithm === DOCUMENT_KEY ? [3, 4] : [3, 4, 5, 6] } };
}
export function decodeKey(bytes: Uint8Array, raw = false, document = false): Key {
  if ((!raw && bytes.length < 64) || bytes.length > 4096) throw new Error(`Bitwarden 对称密钥长度无效：${bytes.length}`);
  if (!raw && bytes.length === 64) return { encKey: bytes.slice(0, 32), macKey: bytes.slice(32) };
  const map = fields(unpack(raw ? bytes : unpad(bytes)), [1, 2, 3, 4, -1]);
  const algorithm = map.get(3), operations = map.get(4);
  check(map.get(1) === 4 && (algorithm === XAES || algorithm === XCHACHA || (document && algorithm === DOCUMENT_KEY)));
  check(Array.isArray(operations) && operations.length && operations.every(v => [3, 4, 5, 6].includes(v)) && new Set(operations).size === operations.length);
  return { encKey: binary(map.get(-1), 32).slice(), macKey: empty, modern: { algorithm, id: binary(map.get(2), 16).slice(), operations } };
}
export function encodeKey(key: Key, raw = false) {
  const meta = key.modern;
  if (!meta) return new Uint8Array([...binary(key.encKey, 32), ...binary(key.macKey, 32)]);
  const bytes = encode(new Map<number, unknown>([[1, 4], [2, meta.id], [3, meta.algorithm], [4, meta.operations], [-1, key.encKey]]));
  if (raw) return bytes;
  try { return pad(bytes, 65); } finally { bytes.fill(0); }
}
export async function identifier(key: Key) {
  if (key.modern) return key.modern.id;
  const raw = encodeKey(key);
  const data = encode(new Map<number, unknown>([[1, 4], [-1, raw]]));
  try { return new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource)).slice(0, 16); }
  finally { raw.fill(0); data.fill(0); }
}
export async function keyHex(key: Key) {
  return Array.from(await identifier(key), v => v.toString(16).padStart(2, '0')).join('');
}
// C2SP XAES-256-GCM derives an ephemeral AES key from the first 96 nonce bits.
async function crypt(mode: 'encrypt' | 'decrypt', key: Key, nonce: Uint8Array, data: Uint8Array, aad: Uint8Array) {
  const meta = key.modern;
  check(meta && meta.operations.includes(mode === 'encrypt' ? 3 : 4));
  binary(nonce, meta.algorithm === DOCUMENT_KEY ? 12 : 24);
  if (meta.algorithm === XCHACHA) return xchacha20poly1305(key.encKey, nonce, aad)[mode](data);
  check(meta.algorithm === XAES || meta.algorithm === DOCUMENT_KEY);
  const material = meta.algorithm === DOCUMENT_KEY ? key.encKey.slice() : new Uint8Array(32);
  try {
    if (meta.algorithm === XAES) for (const counter of [1, 2]) {
      const block = cmac(new Uint8Array([0, counter, 0x58, 0, ...nonce.subarray(0, 12)]), key.encKey);
      material.set(block, 16 * (counter - 1)); block.fill(0);
    }
    const aes = await crypto.subtle.importKey('raw', material, 'AES-GCM', false, [mode]);
    return new Uint8Array(await crypto.subtle[mode]({ name: 'AES-GCM', iv: nonce.slice(-12), additionalData: aad as BufferSource }, aes, data as BufferSource));
  } finally { material.fill(0); }
}
export async function seal(bytes: Uint8Array, key: Key, format: string | number) {
  const meta = key.modern;
  check(meta && (meta.algorithm !== DOCUMENT_KEY || format === DOCUMENT));
  const headers = new Map<number, unknown>([[1, meta.algorithm], [3, format], [4, meta.id]]);
  if (format === DOCUMENT) { headers.set(-80002, 2); headers.set(-80001, 1); }
  const header = encode(headers), nonce = randomBytes(meta.algorithm === DOCUMENT_KEY ? 12 : 24);
  const data = format === TEXT ? pad(bytes, 32 * (1 + Math.floor(bytes.length / 32))) : format === DOCUMENT ? pad(bytes, 64) : bytes;
  try {
    const encrypted = await crypt('encrypt', key, nonce, data, encode(['Encrypt0', header, empty]));
    const result = bytesToBase64(encode([header, new Map([[5, nonce]]), encrypted]));
    check(result.length <= 1024 * 1024);
    return format === DOCUMENT ? result : `7.${result}`;
  } finally { if (data !== bytes) data.fill(0); }
}
export async function open(value: string, key: Key, ...formats: (string | number)[]) {
  const document = formats[0] === DOCUMENT;
  check(document || value.startsWith('7.'));
  const outer = unpack(b64(document ? value : value.slice(2)));
  check(Array.isArray(outer) && outer.length === 3);
  const header = binary(outer[0]), meta = key.modern;
  const params = fields(unpack(header), document ? [1, 3, 4, -80002, -80001] : [1, 3, 4]);
  const nonce = binary(fields(outer[1], [5]).get(5)), data = binary(outer[2]);
  check(params.get(1) === (meta?.algorithm ?? -70011) && formats.some(f => params.get(3) === f));
  equal(await identifier(key), params.get(4));
  if (document) check(meta && params.get(-80002) === 2 && params.get(-80001) === 1);
  else check(meta?.algorithm !== DOCUMENT_KEY);
  const aad = encode(['Encrypt0', header, empty]);
  const bytes = meta ? await crypt('decrypt', key, nonce, data, aad) : await openLegacy(key, nonce, data, aad);
  if (document || params.get(3) === TEXT) {
    try { return { bytes: unpad(bytes).slice(), format: params.get(3) }; } finally { bytes.fill(0); }
  }
  return { bytes, format: params.get(3) };
}
async function openLegacy(key: Key, nonce: Uint8Array, data: Uint8Array, aad: Uint8Array) {
  check(nonce.length === 16 && data.length >= 48 && data.length % 16 === 0);
  const encrypted = data.slice(0, -32);
  const length = (n: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setUint32(4, n); return b; };
  const input = new Blob([new TextEncoder().encode('bitwarden.aes256-cbc-hmac-sha256-aead.v1'), nonce.slice(), length(encrypted.length), encrypted, length(aad.length), aad.slice()]);
  const mac = await crypto.subtle.importKey('raw', key.macKey as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  check(await crypto.subtle.verify('HMAC', mac, data.slice(-32), await input.arrayBuffer()));
  const aes = await crypto.subtle.importKey('raw', key.encKey as BufferSource, 'AES-CBC', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: nonce.slice() }, aes, encrypted));
}
