import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { encode } from 'cborg';
import { bytesToBase64 } from '../../security/encoding';
import type { BitwardenSymmetricKey as Key } from './bitwarden-crypto';
import { b64, binary, check, encodeKey, equal, fields, open, unpack, XAES } from './bitwarden-cose';

type Row = Record<string, unknown>;
export function field(row: Row, name: string) {
  const matches = Object.keys(row).filter(k => k.toLowerCase() === name.toLowerCase());
  check(matches.length <= 1);
  return matches.length ? row[matches[0]] : undefined;
}
function object(value: unknown): Row {
  check(value && typeof value === 'object' && !Array.isArray(value));
  return value as Row;
}
function text(row: Row, name: string) {
  const value = field(row, name);
  check(typeof value === 'string' && value.length && value.length <= 32768);
  return value;
}
function signed(value: string, publicKey: Uint8Array, id: Uint8Array, namespace: number) {
  const message = unpack(b64(value));
  check(Array.isArray(message) && message.length === 4);
  fields(message[1], []);
  const header = binary(message[0]), payload = binary(message[2]);
  const params = fields(unpack(header), [1, 3, 4, -80000]);
  check(params.get(1) === -48 && params.get(3) === 60 && params.get(-80000) === namespace);
  equal(id, params.get(4));
  check(ml_dsa44.verify(binary(message[3], 2420), encode(['Signature1', header, new Uint8Array(), payload]), publicKey));
  return unpack(payload);
}
function checkSigningKey(key: Map<string | number, unknown>, usage: number) {
  const ops = key.get(4);
  check(key.get(1) === 7 && key.get(3) === -48 && Array.isArray(ops) && ops.length === 1 && ops[0] === usage);
}
export function privateEnvelope(profile: Row) {
  const account = field(profile, 'accountKeys');
  const legacy = field(profile, 'privateKey');
  if (account == null) return typeof legacy === 'string' ? legacy : undefined;
  const wrapped = text(object(field(object(account), 'publicKeyEncryptionKeyPair')), 'wrappedPrivateKey');
  check(legacy == null || legacy === wrapped);
  return wrapped;
}
// The password-unwrapped signing seed anchors both signatures. A server-supplied
// verifying key alone cannot establish trust in a new account or a changed profile.
export async function verifyAccount(profile: Row, key: Key) {
  const account = field(profile, 'accountKeys');
  if (account == null) { check(key.modern?.algorithm !== XAES); return; }
  const keys = object(account), rsa = object(field(keys, 'publicKeyEncryptionKeyPair'));
  const signing = field(keys, 'signatureKeyPair'), security = field(keys, 'securityState');
  const wrapped = privateEnvelope(profile);
  if (key.modern?.algorithm !== XAES) {
    check(signing == null && security == null && field(rsa, 'signedPublicKey') == null && !wrapped?.startsWith('7.'));
    return;
  }
  check(wrapped && field(object(security), 'securityVersion') === 2);
  const pair = object(signing);
  const { bytes } = await open(text(pair, 'wrappedSigningKey'), key, 101);
  try {
    const akp = fields(unpack(bytes), [1, 2, 3, 4, -1, -2]);
    checkSigningKey(akp, 1);
    const id = binary(akp.get(2), 16), seed = binary(akp.get(-2), 32);
    const { publicKey, secretKey } = ml_dsa44.keygen(seed);
    secretKey.fill(0); seed.fill(0);
    equal(publicKey, akp.get(-1));
    if (field(pair, 'verifyingKey') != null) {
      const remote = fields(unpack(b64(text(pair, 'verifyingKey'))), [1, 2, 3, 4, -1]);
      checkSigningKey(remote, 2); equal(id, remote.get(2)); equal(publicKey, remote.get(-1));
    }
    const state = signed(text(object(security), 'securityState'), publicKey, id, 2);
    check(fields(state, ['version']).get('version') === 2);
    const payload = fields(signed(text(rsa, 'signedPublicKey'), publicKey, id, 1), ['algorithm', 'contentFormat', 'publicKey']);
    check(payload.get('algorithm') === 0 && payload.get('contentFormat') === 0);
    const spki = binary(payload.get('publicKey'));
    if (field(rsa, 'publicKey') != null) equal(spki, b64(text(rsa, 'publicKey')));
    const pkcs8 = await open(wrapped, key, 284);
    try {
      const algorithm = { name: 'RSA-PSS', hash: 'SHA-256' };
      const privateKey = await crypto.subtle.importKey('pkcs8', pkcs8.bytes as BufferSource, algorithm, false, ['sign']);
      const rsaPublic = await crypto.subtle.importKey('spki', spki as BufferSource, algorithm, false, ['verify']);
      const pss = { name: 'RSA-PSS', saltLength: 32 }, challenge = crypto.getRandomValues(new Uint8Array(32));
      check(await crypto.subtle.verify(pss, rsaPublic, await crypto.subtle.sign(pss, privateKey, challenge), challenge));
    } finally { pkcs8.bytes.fill(0); }
  } finally { bytes.fill(0); }
}
export function storedKey(key: Key) {
  if (!key.modern) return { vaultKeyEnc: bytesToBase64(key.encKey), vaultKeyMac: bytesToBase64(key.macKey) };
  const raw = encodeKey(key);
  try { return { vaultKeyEnc: bytesToBase64(raw), vaultKeyMac: 'cose' }; } finally { raw.fill(0); }
}
