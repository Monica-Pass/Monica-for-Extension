import { ml_dsa44, ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import type { MlDsaAlgorithm } from './registration-policy';

const schemes = { [-48]: ml_dsa44, [-49]: ml_dsa65, [-50]: ml_dsa87 };
const invalid = () => new DOMException('Invalid ML-DSA key', 'DataError');

// RFC 9881 uses absent parameters and a fixed NIST AlgorithmIdentifier.
function identifier(alg: MlDsaAlgorithm) {
  return Uint8Array.of(0x30, 11, 6, 9, 0x60, 0x86, 0x48, 1, 0x65, 3, 4, 3, -alg - 31);
}

function der(tag: number, ...values: Uint8Array[]) {
  const size = values.reduce((sum, value) => sum + value.length, 0);
  const result = new Uint8Array(size + (size < 128 ? 2 : 4));
  result.set(size < 128 ? [tag, size] : [tag, 0x82, size >> 8, size & 255]);
  let offset = result.length - size;
  for (const value of values) { result.set(value, offset); offset += value.length; }
  return result;
}

function equal(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

export function mlDsaSpki(alg: MlDsaAlgorithm, raw: Uint8Array) {
  if (raw.length !== schemes[alg].lengths.publicKey) throw invalid();
  return der(0x30, identifier(alg), der(3, Uint8Array.of(0), raw));
}

export function mlDsaPublic(alg: MlDsaAlgorithm, spki: Uint8Array) {
  const raw = spki.subarray(-schemes[alg].lengths.publicKey!);
  if (!equal(spki, mlDsaSpki(alg, raw))) throw invalid();
  return raw;
}

function privateInfo(alg: MlDsaAlgorithm, value: Uint8Array) {
  const wrapped = der(4, value);
  try { return der(0x30, Uint8Array.of(2, 1, 0), identifier(alg), wrapped); }
  finally { wrapped.fill(0); value.fill(0); }
}

export function generateMlDsa(alg: MlDsaAlgorithm) {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  try {
    const { publicKey, secretKey } = schemes[alg].keygen(seed);
    secretKey.fill(0);
    return { raw: publicKey, spki: mlDsaSpki(alg, publicKey), pkcs8: privateInfo(alg, der(0x80, seed)) };
  } finally { seed.fill(0); }
}

// Accept exactly the three DER choices. Re-encoding also checks all lengths,
// tags, algorithm parameters and trailing data without a permissive ASN.1 parser.
export function withMlDsaKey<T>(alg: MlDsaAlgorithm, pkcs8: Uint8Array, use: (key: Uint8Array, raw: Uint8Array) => T): T {
  const scheme = schemes[alg];
  const n = scheme.lengths.secretKey!;
  const seedOnly = pkcs8.length === 54;
  const both = pkcs8.length === n + 66;
  if (!seedOnly && !both && pkcs8.length !== n + 28) throw invalid();
  const seed = seedOnly ? pkcs8.subarray(-32) : pkcs8.subarray(-n - 36, -n - 4);
  const expanded = pkcs8.subarray(-n);
  const encoded = seedOnly ? der(0x80, seed) : der(4, expanded);
  const expected = privateInfo(alg, both ? der(0x30, der(4, seed), encoded) : encoded);
  try {
    if (!equal(expected, pkcs8)) throw invalid();
    if (!both && !seedOnly) return use(expanded, scheme.getPublicKey(expanded));
    const pair = scheme.keygen(seed);
    try {
      if (both && !equal(pair.secretKey, expanded)) throw invalid();
      return use(pair.secretKey, pair.publicKey);
    } finally { pair.secretKey.fill(0); }
  } finally { expected.fill(0); encoded.fill(0); }
}

export function signMlDsa(alg: MlDsaAlgorithm, pkcs8: Uint8Array, message: Uint8Array, expected: Uint8Array) {
  return withMlDsaKey(alg, pkcs8, (key, raw) => {
    if (!equal(raw, expected)) throw invalid();
    const scheme = schemes[alg];
    const signature = scheme.sign(message, key, { context: new Uint8Array() });
    if (!scheme.verify(signature, message, raw)) throw invalid();
    return signature;
  });
}
