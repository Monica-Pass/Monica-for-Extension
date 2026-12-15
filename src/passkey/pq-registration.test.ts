import { expect, it } from 'vitest';
import { createPublicKey, createHash, verify } from 'node:crypto';
import { ml_dsa44, ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { decode } from 'cborg';
import { createAssertion, createPasskey } from './webauthn-core';
import { selectPasskeyRegistrationAlgorithm as select } from './registration-policy';
import { passkeySpki } from './signing-key';
import { signMlDsa, mlDsaPublic } from './ml-dsa';

const input = { origin: 'https://rp.example.test', challenge: Buffer.alloc(32, 1).toString('base64url'),
  userId: 'AQ', userName: 'synthetic', userDisplayName: 'Synthetic', rpName: 'Fixture', excludeCredentialIds: [], userVerified: true };
it('negotiates in site order after the final target is known', () => {
  expect(select([-49, -35, -7], 'bitwarden')).toBe(-35);
  expect(select([-51, -48, -49, -50], 'bitwarden')).toBeUndefined();
  expect(select([-7, -48])).toBe(-7);
  expect(select([-99, -51, -35], 'keepass')).toBe(-51);
  expect(select([-48], 'unknown')).toBeUndefined();
});

it('checks all RFC 9881 choices, including inconsistent seed/expanded pairs and malformed DER', async () => {
  const created = await createPasskey({ ...input, algorithms: [-48] });
  const pkcs8 = Buffer.from(created.privateKeyPkcs8, 'base64');
  const seed = pkcs8.subarray(-32);
  const raw = mlDsaPublic(-48, Buffer.from(created.publicKeySpki, 'base64'));
  const { secretKey } = ml_dsa44.keygen(seed);
  const message = crypto.getRandomValues(new Uint8Array(32));
  // Fixed ML-DSA-44 AlgorithmIdentifier and DER lengths, independent of the encoder.
  const expanded = Buffer.concat([Buffer.from('30820a18020100300b060960864801650304031104820a0404820a00', 'hex'), secretKey]);
  const both = Buffer.concat([Buffer.from('30820a3e020100300b060960864801650304031104820a2a30820a260420', 'hex'),
    seed, Buffer.from('04820a00', 'hex'), secretKey]);
  for (const bytes of [pkcs8, expanded, both]) {
    const before = Buffer.from(bytes);
    expect(ml_dsa44.verify(signMlDsa(-48, bytes, message, raw), message, raw)).toBe(true);
    expect(bytes.equals(before)).toBe(true);
    expect(() => signMlDsa(-48, bytes.subarray(1), message, raw)).toThrow();
  }
  both[both.length - 1] ^= 1;
  expect(() => signMlDsa(-48, both, message, raw)).toThrow();
  expect(() => signMlDsa(-48, seed, message, raw)).toThrow();
  await expect(createPasskey({ ...input, algorithms: [-999] })).rejects.toThrow();
});

it.each([
  [-48, 1312, 2420, ml_dsa44], [-49, 1952, 3309, ml_dsa65], [-50, 2592, 4627, ml_dsa87],
  [-35, 48, 0, undefined], [-51, 48, 0, undefined]
] as const)('registers, reopens, signs and rejects mismatched keys for %i', async (algorithm, size, sigLength, scheme) => {
  const created = await createPasskey({ ...input, algorithms: [algorithm, -7] });
  expect(created.response.publicKeyAlgorithm).toBe(algorithm);
  const auth = Buffer.from(created.response.authenticatorData, 'base64url');
  expect(auth[32]).toBe(0x4d);
  expect(auth.readUInt32BE(33)).toBe(0);
  const cose = auth.subarray(55 + auth.readUInt16BE(53));
  const key = decode(cose, { useMaps: true });
  expect(key.get(3)).toBe(algorithm);
  expect(key.get(1)).toBe(scheme ? 7 : 2);
  if (scheme) expect(key.get(-1)).toHaveLength(size);
  else {
    expect(key.get(-1)).toBe(2);
    expect(key.get(-2)).toHaveLength(size);
    expect(key.get(-3)).toHaveLength(size);
  }
  expect(Buffer.from(await passkeySpki(cose.toString('base64'), algorithm)).toString('base64')).toBe(created.publicKeySpki);
  const args = { ...input, algorithm, credentialId: created.credentialId, privateKeyPkcs8: created.privateKeyPkcs8,
    userHandle: input.userId, signCount: 0 };
  for (const publicKey of [created.publicKeySpki, cose.toString('base64')]) {
    const { response } = await createAssertion({ ...args, publicKey });
    const data = Buffer.from(response.authenticatorData, 'base64url');
    expect(data[32]).toBe(0x0d);
    expect(data.readUInt32BE(33)).toBe(0);
    const bytes = Buffer.concat([data, createHash('sha256').update(Buffer.from(response.clientDataJSON, 'base64url')).digest()]);
    const signature = Buffer.from(response.signature, 'base64url');
    if (scheme) expect(signature).toHaveLength(sigLength);
    const valid = () => scheme ? scheme.verify(signature, bytes, key.get(-1))
      : verify('sha384', bytes, createPublicKey({ key: Buffer.from(created.publicKeySpki, 'base64'), format: 'der', type: 'spki' }), signature);
    expect(valid()).toBe(true);
    bytes[0] ^= 1;
    expect(valid()).toBe(false);
  }
  const other = await createPasskey({ ...input, algorithms: [algorithm] });
  await expect(createAssertion({ ...args, publicKey: other.publicKeySpki })).rejects.toThrow();
  await expect(createAssertion({ ...args, publicKey: created.publicKeySpki, algorithm: -7 })).rejects.toThrow();
});
