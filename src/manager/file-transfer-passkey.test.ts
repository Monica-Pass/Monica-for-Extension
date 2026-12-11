import { describe, expect, it } from 'vitest';
import { createLoginItem, type PasskeyItem } from '../core/model';
import { createTransferExport, exportableItems, previewImport } from './file-transfer';
import { android333CredentialId, android333Material } from '../../tests/fixtures/android333-passkey';

const login = createLoginItem({ title: 'Synthetic account', username: 'lin@example.test', password: 'synthetic-password' });
const passkey: PasskeyItem = {
  id: 'synthetic-metadata-passkey', kind: 'passkey', title: 'Metadata Passkey',
  credentialId: 'synthetic-credential', rpId: 'example.test', rpName: 'Example',
  userHandle: 'synthetic-user', userName: 'lin@example.test', userDisplayName: 'Lin',
  algorithm: -7, publicKey: '', signCount: 0, discoverable: true,
  sourceMode: 'android-metadata-only', notes: '', favorite: false, providerRefs: [],
  createdAt: login.createdAt, updatedAt: login.updatedAt
};

describe('file transfer with metadata-only Passkeys', () => {
  it('rejects the entire Android ZIP instead of silently omitting an unsupported Passkey', async () => {
    const items = [login, passkey], original = structuredClone(items);
    expect(() => exportableItems(items, 'zip')).toThrow('没有可导出的私钥');
    await expect(createTransferExport(items, 'zip')).rejects.toThrow('没有可导出的私钥');
    expect(items).toEqual(original);
  });

  it('preserves every field in JSON without inventing private key material', async () => {
    const items = [login, passkey], original = structuredClone(items);
    const output = await createTransferExport(items, 'json');
    expect(output.count).toBe(2);
    expect(JSON.parse(new TextDecoder().decode(output.bytes)).items).toEqual(original);
    expect(items).toEqual(original);
  });
});

describe('transfer of Passkeys with PRF', () => {
  const bundle: PasskeyItem = { ...passkey, credentialId: android333CredentialId, sourceMode: 'browser-local', privateKeyPkcs8: android333Material };
  it('requires encryption rather than dropping PRF or writing its seeds in plaintext', async () => {
    await expect(createTransferExport([login, bundle], 'json')).rejects.toThrow('加密 ZIP');
    await expect(createTransferExport([login, bundle], 'zip')).rejects.toThrow('加密 ZIP');
    expect((await createTransferExport([login, bundle], 'csv')).count).toBe(1);
    expect(bundle.privateKeyPkcs8).toBe(android333Material);
  });
  it.each(['zip', 'kdbx'] as const)('preserves the complete bundle in encrypted %s', async format => {
    const password = 'synthetic File Password 335';
    const exported = await createTransferExport([bundle], format, password);
    await expect(previewImport({ name: 'export.' + format, bytes: exported.bytes, password: 'wrong' })).rejects.toThrow();
    const preview = await previewImport({ name: 'export.' + format, bytes: exported.bytes, password });
    expect(preview.items).toHaveLength(1);
    expect(preview.items[0]).toMatchObject({ kind: 'passkey', credentialId: android333CredentialId, privateKeyPkcs8: android333Material });
  });
});
