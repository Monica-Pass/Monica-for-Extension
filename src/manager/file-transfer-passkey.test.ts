import { describe, expect, it } from 'vitest';
import { createLoginItem, type PasskeyItem } from '../core/model';
import { createTransferExport, exportableItems } from './file-transfer';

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
