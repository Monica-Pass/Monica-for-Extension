import { mergeBitwardenCipherProjection, decodeBitwardenCipher, encodeBitwardenCipher, resolveBitwardenCipherKey } from './bitwarden-cipher-codec';
import { readDocument, writeDocument } from './bitwarden-sealed';
import { describe, expect, it } from 'vitest';
import { BitwardenClient } from './bitwarden-client';
import { verifyAccount, storedKey } from './bitwarden-account-keys';
import { b64, decodeKey, keyHex, open, DOCUMENT, seal, encodeKey } from './bitwarden-cose';
import { decryptBitwardenString, deriveBitwardenMasterKeyWithSalt, stretchBitwardenMasterKey } from './bitwarden-crypto';
import account from './fixtures/account-v2.json';
import vectors from './fixtures/official-vectors.json';

const user = () => decodeKey(b64(account.decrypted_user_key));
const profile = () => ({ accountKeys: {
  signatureKeyPair: { wrappedSigningKey: account.signing_key },
  securityState: { securityVersion: 2, securityState: account.security_state },
  publicKeyEncryptionKeyPair: { signedPublicKey: account.signed_public_key, wrappedPrivateKey: account.private_key }
} });

describe('Bitwarden SDK public account v2 vectors', () => {
  it('accepts an exact echoed payload but rejects conflicting aliases in a write receipt', () => {
    const initial = { data: 'sealed', key: 'wrapped' };
    const echo = { ...initial, Data: 'sealed', Key: 'wrapped' };
    const result = mergeBitwardenCipherProjection(initial, echo);
    expect(result).toMatchObject(initial);
    expect(result).not.toHaveProperty('Data');
    expect(() => mergeBitwardenCipherProjection(initial, { ...echo, Key: 'other' })).toThrow();
    expect(() => mergeBitwardenCipherProjection(initial, { ...echo, Data: null })).toThrow();
  });
  it('binds both signatures and the RSA key to the password-unwrapped signing key', async () => {
    await verifyAccount(profile(), user());
    await expect(verifyAccount({}, user())).rejects.toThrow();
    const changed = profile();
    changed.accountKeys.securityState.securityVersion = 1;
    await expect(verifyAccount(changed, user())).rejects.toThrow();
    changed.accountKeys.securityState.securityVersion = 2;
    changed.accountKeys.securityState.securityState = account.signed_public_key;
    await expect(verifyAccount(changed, user())).rejects.toThrow();
    await expect(verifyAccount({ ...profile(), privateKey: '2.conflict' }, user())).rejects.toThrow();
    const tampered = profile();
    tampered.accountKeys.publicKeyEncryptionKeyPair.signedPublicKey = account.signed_public_key.slice(0, -8) + 'AAAAAAAA';
    await expect(verifyAccount(tampered, user())).rejects.toThrow();
  });
  it('reconnects with an independent salt after a password/KDF change and rejects a mismatched key ID', async () => {
    const salt = 'Case sensitive test salt', email = 'synthetic@example.test';
    for (const type of [0, 1] as const) {
      const password = `synthetic-${type}-password`;
      const kdf = type === 0 ? { type, iterations: 1000 } : { type, iterations: 1, memoryMb: 8, parallelism: 1 };
      const stretched = await stretchBitwardenMasterKey(await deriveBitwardenMasterKeyWithSalt(password, salt, kdf));
      const masterKeyEncryptedUserKey = await new BitwardenClient().protectVaultKey(user(), stretched, crypto.getRandomValues(new Uint8Array(16)));
      const unlock = { masterKeyEncryptedUserKey, containedKeyId: await keyHex(user()), salt, kdf: { kdfType: type, iterations: kdf.iterations, memory: kdf.memoryMb, parallelism: kdf.parallelism } };
      const client = new BitwardenClient(async url => Response.json(String(url).includes('prelogin') ? { salt, kdf: type, kdfIterations: kdf.iterations, kdfMemory: kdf.memoryMb, kdfParallelism: kdf.parallelism } : { access_token: 'synthetic', ...profile(), userDecryptionOptions: { masterPasswordUnlock: unlock } }));
      const input = { email, masterPassword: password, vaultUrl: 'https://vault.bitwarden.com', deviceId: 'synthetic-device' };
      const result = await client.login(input);
      if (result.status !== 'authenticated') throw new Error('Expected authentication');
      expect(storedKey(client.vaultKey(result.session))).toEqual(storedKey(user()));
      unlock.containedKeyId = '0'.repeat(32);
      await expect(client.login(input)).rejects.toThrow();
    }
  });
  it('authenticates the SDK type 7 legacy CBC envelope', async () => {
    expect(await decryptBitwardenString(vectors.cbcText, decodeKey(Uint8Array.from({ length: 64 }, (_, i) => i)))).toBe('Type 7 AES-256-CBC-HMAC test vector');
  });
});
it('reads both upstream sealed formats and all eight document envelopes', async () => {
  for (const v of vectors.documents) {
    const doc = await open(v.envelope, decodeKey(b64(v.key), false, true), DOCUMENT);
    expect(doc.bytes.length).toBeGreaterThan(0);
  }
  for (const v of vectors.sealed) {
    const key = decodeKey(b64(v.key));
    const result = await decodeBitwardenCipher({ id: 'synthetic', type: 2, data: v.data }, 'test', key);
    expect(result.items[0]).toMatchObject({ title: 'Test Cipher', notes: 'Some notes' });
    await expect(decodeBitwardenCipher({ id: 'synthetic', type: 1, data: v.data }, 'test', key)).rejects.toThrow();
  }
});

it('creates an independent sealed login, edits it without dropping unknown metadata and refuses mixed representations', async () => {
  const owner = user(), now = new Date().toISOString();
  const item = { kind: 'login' as const, title: 'Synthetic', id: 'test', username: 'Example', password: 'Example password',
    favorite: false, notes: 'notes', uris: ['https://example.test'], providerRefs: [], createdAt: now, updatedAt: now,
    customFields: [{ name: 'A', value: 'B', protected: true }] };
  const raw: Record<string, unknown> = { ...await encodeBitwardenCipher(item, owner), id: 'test' };
  expect(raw.name).toBeUndefined(); expect(raw.login).toBeUndefined();
  const key = await resolveBitwardenCipherKey(raw, owner);
  expect(await keyHex(key)).not.toBe(await keyHex(owner));
  const doc = await readDocument(String(raw.data), key);
  raw.data = await writeDocument({ ...doc, future: true }, key);
  const edited = await encodeBitwardenCipher({ ...item, title: 'Changed' }, key, raw);
  expect((await readDocument(String(edited.data), key)).future).toBe(true);
  expect((await decodeBitwardenCipher(edited, 'test', owner)).items[0]).toMatchObject({ title: 'Changed', username: 'Example', password: item.password, uris: item.uris, customFields: item.customFields });
  await expect(decodeBitwardenCipher({ ...raw, name: '2.invalid' }, 'test', owner)).rejects.toThrow();
  await expect(decodeBitwardenCipher({ ...raw, encryptedByKeyId: 'bad' }, 'test', owner)).rejects.toThrow();
});

const types = ['LOGIN', 'SECURE_NOTE', 'CARD', 'IDENTITY', 'SSH_KEY'];
it.each(types)('preserves the SDK %s document across an edit', async kind => {
  const v = vectors.documents.find(entry => entry.kind === kind)!;
  const key = user();
  const cek = decodeKey(b64(v.key), false, true);
  const data = JSON.stringify({ format_version: 1, wrapped_cek: await seal(encodeKey(cek, true), key, 101), envelope: v.envelope });
  const raw = { id: 'synthetic', type: types.indexOf(kind) + 1, data };
  const { items } = await decodeBitwardenCipher(raw, 'test', key);
  const edited = await encodeBitwardenCipher({ ...items[0], title: 'Updated' }, key, raw);
  const result = await decodeBitwardenCipher(edited, 'test', key);
  expect(result.items[0].title).toBe('Updated');
  if (kind === 'LOGIN') {
    const doc = await readDocument(String(edited.data), key);
    expect(doc.content).toMatchObject({ typeData: { autofillOnPageLoad: true, httpAuthenticationEnabled: false,
      fido2Credentials: [{ counter: 42, discoverable: true, keyValue: 'key-value-base64' }] }, passwordHistory: [expect.any(Object)] });
  }
});
