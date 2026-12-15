import { expect, it } from 'vitest';
import type { PasskeyItem } from '../core/model';
import { createTransferExport, previewImport } from '../manager/file-transfer';
import { decodeBitwardenCipher, encodeBitwardenPasskeyCipher } from '../providers/bitwarden/bitwarden-cipher-codec';
import { decodeMdbx2Object, encodeMdbx2Object } from '../providers/mdbx2/mdbx2-item-codec';
import { createAssertion, createPasskey } from './webauthn-core';
import { prepareNearbyPasskey } from '../nearby/passkey-material';

const origin = 'https://rp.example.test', challenge = Buffer.alloc(32, 7).toString('base64url');
const key = { encKey: crypto.getRandomValues(new Uint8Array(32)), macKey: crypto.getRandomValues(new Uint8Array(32)) };
async function fixture(algorithm: number): Promise<PasskeyItem> {
  const input = { origin, challenge, rpName: 'RP', userId: 'AQ', userName: 'fixture', userDisplayName: 'Fixture' };
  const created = await createPasskey({ ...input, algorithms: [algorithm], excludeCredentialIds: [] });
  const now = new Date().toISOString();
  return { kind: 'passkey', title: 'Synthetic', favorite: false, notes: '', id: crypto.randomUUID(), providerRefs: [],
    createdAt: now, updatedAt: now, algorithm, rpId: created.rpId, rpName: input.rpName, userHandle: input.userId,
    userName: input.userName, userDisplayName: input.userDisplayName, credentialId: created.credentialId,
    publicKey: created.publicKeySpki, privateKeyPkcs8: created.privateKeyPkcs8, discoverable: true, signCount: 0,
    backupEligible: true, backupState: false, sourceMode: 'browser-local' };
}
async function check(item: PasskeyItem, original: PasskeyItem) {
  expect(item.privateKeyPkcs8 === original.privateKeyPkcs8).toBe(true);
  expect(item.algorithm).toBe(original.algorithm);
  expect(item.credentialId).toBe(original.credentialId);
  const assertion = await createAssertion({ ...item, origin, challenge, privateKeyPkcs8: item.privateKeyPkcs8! });
  expect(Buffer.from(assertion.response.authenticatorData, 'base64url')[32]).toBe(9);
}

it.each(['zip', 'kdbx'] as const)('refuses to lose a higher counter watermark through %s', async format => {
  const item = { ...await fixture(-7), signCountHighWaterMark: 8 };
  const password = 'Synthetic-Only-Session-42';
  for (const signCount of [0, 7]) {
    await expect(createTransferExport([{ ...item, signCount }], format, password)).rejects.toThrow('签名计数异常');
  }
  const { bytes } = await createTransferExport([{ ...item, signCount: 8 }], format, password);
  const reopened = await previewImport({ name: 'test.' + format, bytes, password });
  expect(reopened.items[0]).toMatchObject({ kind: 'passkey', signCount: 8 });
});

it('separates invalid Bitwarden credentials from valid siblings and the parent login', async () => {
  const item = await fixture(-35);
  const { bytes } = await createTransferExport([item], 'bitwarden');
  const data = JSON.parse(new TextDecoder().decode(bytes));
  const login = data.items[0].login;
  login.username = 'synthetic';
  login.password = 'synthetic-password';
  const valid = login.fido2Credentials[0];
  login.fido2Credentials.unshift({ ...valid, keyCurve: 'P-256' }, { ...valid, publicKey: (await fixture(-35)).publicKey });
  data.items.push({ name: 'Unsupported', type: 99 });
  const result = await previewImport({ name: 'mixed.json', bytes: new TextEncoder().encode(JSON.stringify(data)) });
  expect(result.skippedPasskeys).toBe(2);
  expect(result.skipped).toBe(1);
  expect(result.items.map(i => i.kind)).toEqual(['login', 'passkey']);
  expect(result.items[0]).toMatchObject({ username: 'synthetic', password: 'synthetic-password' });
  await check(result.items[1] as PasskeyItem, item);
});

it.each([-48, -49, -50, -35, -51])('round trips %i across Android records, encrypted KeePass and nearby', async algorithm => {
  const item = await fixture(algorithm);
  const record = encodeMdbx2Object(item, { future: 'kept', bound_password_entry_id: 'binding' })!;
  const payload = JSON.parse(record.payloadJson);
  expect(payload.future).toBe('kept');
  expect(payload.bound_password_entry_id).toBe('binding');
  expect(payload.public_key_algorithm).toBe(algorithm);
  expect(payload.private_key_alias === item.privateKeyPkcs8).toBe(true);
  const reopened = decodeMdbx2Object({ ...record, objectId: 'id', collectionId: 'vault', payloadSchemaVersion: 1, deleted: false },
    { headCommitId: 'new', updatedAt: item.updatedAt }, 'mdbx');
  await check(reopened.item as PasskeyItem, item);
  const wire = await prepareNearbyPasskey(payload);
  expect(wire.public_key_algorithm).toBe(algorithm);
  for (const format of ['zip', 'kdbx'] as const) {
    const pass = 'Synthetic-testing-Only-123';
    const { bytes } = await createTransferExport([item], format, pass);
    const preview = await previewImport({ bytes, password: pass, name: 'test.' + format });
    await check(preview.items[0] as PasskeyItem, item);
  }
  if (algorithm !== -35) {
    await expect(encodeBitwardenPasskeyCipher(item, key)).rejects.toThrow('Bitwarden');
    await expect(createTransferExport([item], 'bitwarden')).rejects.toThrow('Bitwarden');
  }
});

it.each([-7, -35])('preserves %i through Bitwarden updates and JSON; rejects a mislabeled curve', async algorithm => {
  const item = await fixture(algorithm);
  const raw = await encodeBitwardenPasskeyCipher(item, key);
  const updated = await encodeBitwardenPasskeyCipher(item, key, raw);
  const decoded = await decodeBitwardenCipher({ ...updated, id: 'cipher' }, 'bw', key);
  await check(decoded.items.find(i => i.kind === 'passkey') as PasskeyItem, item);
  const { bytes } = await createTransferExport([item], 'bitwarden');
  const imported = await previewImport({ name: 'test.json', bytes });
  await check(imported.items.find(i => i.kind === 'passkey') as PasskeyItem, item);
  const json = JSON.parse(new TextDecoder().decode(bytes));
  json.items[0].login.fido2Credentials[0].keyCurve = algorithm === -7 ? 'P-384' : 'P-256';
  await expect(previewImport({ name: 'test.json', bytes: new TextEncoder().encode(JSON.stringify(json)) })).rejects.toThrow();
  await expect(createTransferExport([{ ...item, signCount: 1 }], 'bitwarden')).rejects.toThrow('计数');
});
