import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { unpackPasskeyMaterial } from './extension-material';
import { serializeRegistrationPrf, validateRegistrationPrf } from './registration-prf';
import { validatePasskeyRequest } from './request-policy';
import { createAssertion, createPasskey } from './webauthn-core';

const origin = 'https://passkey.example.test';
const basic = { origin, rpId: new URL(origin).hostname, rpName: 'Synthetic PRF', userId: 'AQ', userName: 'synthetic', userDisplayName: 'Synthetic',
  challenge: Buffer.alloc(32, 27).toString('base64url'), algorithms: [-7], excludeCredentialIds: [] };
const inputs = { first: Buffer.from([0, 255, 17]), second: Buffer.alloc(0) };
const prf = { eval: { first: inputs.first.toString('base64url'), second: '' } };
function evaluate(seed: string, input: Buffer): string {
  const salt = createHash('sha256').update('WebAuthn PRF\0').update(input).digest();
  return createHmac('sha256', Buffer.from(seed, 'base64url')).update(salt).digest('base64url');
}

describe('WebAuthn registration PRF', () => {
  it('does not infer PRF from the raw extension or an untrusted enable flag', async () => {
    const request = validatePasskeyRequest({ ...basic, operation: 'create', 'hmac-secret': true, allowPrf: true });
    expect(request).not.toHaveProperty('allowPrf');
    expect(request.operation).toBe('create');
    if (request.operation !== 'create') throw new Error('Expected a registration');
    for (const scope of [{ ...basic, allowPrf: true }, { ...basic, ...request }]) {
      const created = await createPasskey(scope);
      expect(created.prf).toBeUndefined();
      expect(unpackPasskeyMaterial(created.privateKeyPkcs8).fields).toBeUndefined();
    }
  });
  it('returns disabled and no material when the target or setting does not allow PRF', async () => {
    const created = await createPasskey({ ...basic, prf, allowPrf: false });
    expect(created.prf).toEqual({ enabled: false });
    expect(unpackPasskeyMaterial(created.privateKeyPkcs8).fields).toBeUndefined();
    await expect(createPasskey({ ...basic, prf, allowPrf: true })).rejects.toMatchObject({ name: 'NotAllowedError' });
  });
  it('stores two independent seeds, and only uses the verified seed for both client outputs', async () => {
    const created = await createPasskey({ ...basic, prf, userVerified: true, allowPrf: true });
    const secondCredential = await createPasskey({ ...basic, prf: {}, userVerified: true, allowPrf: true });
    const seeds = unpackPasskeyMaterial(created.privateKeyPkcs8).fields!.hmacCredentials!;
    const others = unpackPasskeyMaterial(secondCredential.privateKeyPkcs8).fields!.hmacCredentials!;
    const all = [seeds.credWithUV, seeds.credWithoutUV, others.credWithUV, others.credWithoutUV];
    expect(all.map(seed => Buffer.from(seed, 'base64url').length)).toEqual([32, 32, 32, 32]);
    expect(new Set(all).size).toBe(4);
    expect(secondCredential.prf).toEqual({ enabled: true });
    const results = { first: evaluate(seeds.credWithUV, inputs.first), second: evaluate(seeds.credWithUV, inputs.second) };
    expect(created.prf).toEqual({ enabled: true, results });
    expect(results.first).not.toBe(evaluate(seeds.credWithoutUV, inputs.first));
    const assertion = { ...basic, signCount: 0, userHandle: basic.userId, credentialId: created.credentialId,
      allowCredentialIds: [created.credentialId], privateKeyPkcs8: created.privateKeyPkcs8,
      extensions: { prf: { eval: { first: 'AA' }, evalByCredential: { [created.credentialId]: prf.eval } } } };
    await expect(createAssertion(assertion)).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect((await createAssertion({ ...assertion, userVerified: true })).clientExtensionResults).toEqual({ prf: { results } });
  });
  it('preserves BufferSource slices and rejects malformed or registration-only map inputs before saving', () => {
    const bytes = Uint8Array.of(1, 0, 255, 17, 2);
    expect(serializeRegistrationPrf({ eval: { first: bytes.subarray(1, 4), second: new ArrayBuffer(0) } })).toEqual(prf);
    expect(() => serializeRegistrationPrf({ eval: { first: new Uint8Array(65537) } })).toThrow();
    expect(() => validateRegistrationPrf({ eval: { first: 'AB==' } })).toThrow();
    expect(() => validateRegistrationPrf({ evalByCredential: {} })).toThrow(expect.objectContaining({ name: 'NotSupportedError' }));
    expect(() => validateRegistrationPrf({ eval: { second: '' } })).toThrow();
  });
});
