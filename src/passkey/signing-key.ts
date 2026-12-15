import { decode } from 'cborg';
import { unpackPasskeyMaterial, readPasskeyLargeBlob } from './extension-material';
import { parsePortablePasskeyPrivateKey, portablePasskeyKeyMatchesAlgorithm } from './private-key-portability';
import { ecCurve, isMlDsa } from './registration-policy';
import { mlDsaPublic, mlDsaSpki, signMlDsa, withMlDsaKey } from './ml-dsa';
import { bytesToBase64 } from '../security/encoding';

const invalid = () => new DOMException('Invalid Passkey key pair', 'DataError');
const bytes = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

function parameters(algorithm: number): EcKeyImportParams | RsaHashedImportParams | Algorithm {
  const namedCurve = ecCurve(algorithm);
  if (namedCurve) return { name: 'ECDSA', namedCurve };
  if (algorithm === -8) return { name: 'Ed25519' };
  if (algorithm === -257 || algorithm === -37) return { name: algorithm === -37 ? 'RSA-PSS' : 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  throw invalid();
}

export async function passkeySpki(value: string, algorithm: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!value || value.length > 32768) throw invalid();
  const data = bytes(value);
  if (data[0] === 0x30) {
    if (isMlDsa(algorithm)) mlDsaPublic(algorithm, data);
    else await crypto.subtle.importKey('spki', data, parameters(algorithm), false, ['verify']);
    return data;
  }
  const key = decode(data, { useMaps: true, rejectDuplicateMapKeys: true, allowIndefinite: false, strict: true });
  if (!(key instanceof Map) || key.get(3) !== algorithm) throw invalid();
  const binary = (label: number, length?: number) => {
    const field = key.get(label);
    if (!(field instanceof Uint8Array) || !field.length || length && field.length !== length) throw invalid();
    return field;
  };
  if (isMlDsa(algorithm) && key.get(1) === 7 && key.size === 3) return mlDsaSpki(algorithm, binary(-1));
  const curve = ecCurve(algorithm);
  if (curve && key.get(1) === 2 && key.get(-1) === (algorithm === -7 ? 1 : 2) && key.size === 5) {
    const n = algorithm === -7 ? 32 : 48;
    const raw = Uint8Array.of(4, ...binary(-2, n), ...binary(-3, n));
    const publicKey = await crypto.subtle.importKey('raw', raw, parameters(algorithm), true, ['verify']);
    return new Uint8Array(await crypto.subtle.exportKey('spki', publicKey));
  }
  const b64 = (label: number, n?: number) => bytesToBase64(binary(label, n)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const jwk = algorithm === -8 && key.get(1) === 1 && key.get(-1) === 6 ? { kty: 'OKP', crv: 'Ed25519', x: b64(-2, 32) }
    : (algorithm === -257 || algorithm === -37) && key.get(1) === 3 ? { kty: 'RSA', n: b64(-1), e: b64(-2) } : undefined;
  if (!jwk) throw invalid();
  const publicKey = await crypto.subtle.importKey('jwk', jwk, parameters(algorithm), true, ['verify']);
  return new Uint8Array(await crypto.subtle.exportKey('spki', publicKey));
}

async function privateBytes(material: string, algorithm: number) {
  const parts = unpackPasskeyMaterial(material);
  if (parts.fields?.largeBlob) (await readPasskeyLargeBlob(parts.fields.largeBlob)).fill(0);
  const portable = parsePortablePasskeyPrivateKey(parts.key);
  if (!portablePasskeyKeyMatchesAlgorithm(portable, algorithm)) throw invalid();
  return bytes(portable.pkcs8Base64);
}

export async function importPasskeySigningKey(material: string, algorithm: number) {
  const der = await privateBytes(material, algorithm);
  try {
    if (isMlDsa(algorithm)) return withMlDsaKey(algorithm, der, (_key, raw) => mlDsaSpki(algorithm, raw));
    return await crypto.subtle.importKey('pkcs8', der, parameters(algorithm), false, ['sign']);
  } finally { der.fill(0); }
}

// Sign only with the stored algorithm. Verify against any supplied public key
// before releasing the signature, including after SPKI/COSE conversion.
export async function signPasskey(material: string, algorithm: number, value: string | undefined, message: Uint8Array<ArrayBuffer>) {
  const der = await privateBytes(material, algorithm);
  try {
    if (isMlDsa(algorithm)) {
      if (!value) throw invalid();
      return signMlDsa(algorithm, der, message, mlDsaPublic(algorithm, await passkeySpki(value, algorithm)));
    }
    const params = parameters(algorithm);
    const key = await crypto.subtle.importKey('pkcs8', der, params, false, ['sign']);
    const signing = ecCurve(algorithm) ? { name: 'ECDSA', hash: algorithm === -7 ? 'SHA-256' : 'SHA-384' }
      : algorithm === -37 ? { name: 'RSA-PSS', saltLength: 32 } : { name: key.algorithm.name };
    const signature = new Uint8Array(await crypto.subtle.sign(signing, key, message));
    if (value) {
      const pub = await crypto.subtle.importKey('spki', await passkeySpki(value, algorithm), params, false, ['verify']);
      if (!await crypto.subtle.verify(signing, pub, signature, message)) throw invalid();
    }
    return signature;
  } finally { der.fill(0); }
}
