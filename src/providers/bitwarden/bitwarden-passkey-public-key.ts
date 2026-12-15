import type { PasskeyItem } from '../../core/model';
import { bitwardenCurve } from '../../passkey/registration-policy';
import { parsePortablePasskeyPrivateKey } from '../../passkey/private-key-portability';
import { signPasskey } from '../../passkey/signing-key';

export function bitwardenAlgorithm(name: string, curve: string) {
  const normalized = name.trim().toLowerCase();
  const p384 = curve.trim().toUpperCase() === 'P-384';
  if (normalized === 'ecdsa') return p384 ? -35 : -7;
  if (normalized === 'es384') return -35;
  if (normalized === 'es256') return -7;
  if (normalized === 'rsa' || normalized === 'rs256') return -257;
  if (normalized === 'ps256') return -37;
  if (normalized === 'eddsa' || normalized === 'ed25519') return -8;
  return 0;
}

export function bitwardenPrivateKey(algorithm: number, type: string, curve: string, value: string) {
  const expected = bitwardenCurve(algorithm);
  if (!expected || type && type !== 'public-key' || (curve || 'P-256').toUpperCase() !== expected) return;
  const parsed = parsePortablePasskeyPrivateKey(value);
  return parsed?.algorithm === algorithm ? parsed.pkcs8Base64 : undefined;
}

export async function assertBitwardenPasskeyPublicKey(publicKey: string, projected: Pick<PasskeyItem, "algorithm" | "privateKeyPkcs8">): Promise<void> {
  try {
    if (!bitwardenCurve(projected.algorithm) || !projected.privateKeyPkcs8) throw new Error();
    const proof = await signPasskey(projected.privateKeyPkcs8, projected.algorithm, publicKey, crypto.getRandomValues(new Uint8Array(32)));
    proof.fill(0);
  } catch {
    throw new Error('Bitwarden 无法确认 publicKey 与原私钥匹配，已保留来源。');
  }
}
