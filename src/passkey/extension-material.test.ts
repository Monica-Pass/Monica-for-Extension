import { expect, it } from 'vitest';
import { createPrivateKey, createPublicKey, createDecipheriv, verify, createHash } from 'node:crypto';
import { deflateSync, deflateRawSync, constants } from 'node:zlib';
import { android333Fields as fields, android333Material as material, android333Pkcs8, android333CredentialId as id, android333PrfInput, android333PrfSecond, android333Ciphertext } from '../../tests/fixtures/android333-passkey';
import { packPasskeyMaterial, parsePortablePasskeyMaterial, readPasskeyLargeBlob, unpackPasskeyMaterial, validateExtensionMaterial } from './extension-material';
import { parsePortablePasskeyPrivateKey } from './private-key-portability';
import { createAssertion } from './webauthn-core';
import { validateAssertionExtensions, serializeAssertionExtensions } from './assertion-extensions';
import { inspectPasskeyKey } from './capability';
import { androidRecordToItem, vaultItemToAndroidRecord } from '../providers/webdav/android-backup-codec';
import { buildKeePassPasskeyFields, keePassPasskeyToVaultItem, readKeePassPasskeyFields } from '../providers/keepass/keepass-passkey-codec';
import { decodeMdbx2Object, encodeMdbx2Object } from '../providers/mdbx2/mdbx2-item-codec';
import { assertWritableBitwardenPasskey } from '../providers/bitwarden/bitwarden-cipher-codec';
import type { PasskeyItem } from '../core/model';
import { exactDeflateFrame } from './deflate-framing';
import { buildKeePassFixture } from '../providers/keepass/keepass-fixture';
import { KeePassProvider } from '../providers/keepass/keepass-provider';
import type { ProviderAccount } from '../core/model';

const request = { prf: { eval: { first: '' }, evalByCredential: { [id]: { first: android333PrfInput, second: '' } } }, getCredBlob: true, largeBlob: { read: true } };
const input = { origin: 'https://rp.monica.test', rpId: 'rp.monica.test', challenge: Buffer.alloc(32, 7).toString('base64url'), credentialId: id,
  userHandle: 'dXNlcg', privateKeyPkcs8: material, signCount: 4, userVerified: true, extensions: request, allowCredentialIds: [id] };
const item: PasskeyItem = { id: 'synthetic', kind: 'passkey', title: 'Imported', favorite: false, notes: '', createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z', providerRefs: [],
  credentialId: id, rpId: input.rpId, rpName: 'Synthetic', userHandle: input.userHandle, userName: 'synthetic', userDisplayName: 'Synthetic', algorithm: -7, publicKey: '', privateKeyPkcs8: material, signCount: 4, discoverable: true, sourceMode: 'browser-local' };

it('retains the bundle and prevents key-only exporters from silently dropping extensions', async () => {
  expect(parsePortablePasskeyMaterial(material)?.material).toBe(material);
  expect(parsePortablePasskeyPrivateKey(material)).toBeUndefined();
  expect(parsePortablePasskeyPrivateKey(packPasskeyMaterial('-----BEGIN PRIVATE KEY-----\n'+android333Pkcs8+'\n-----END PRIVATE KEY-----', fields))).toBeUndefined();
  expect(await inspectPasskeyKey(material, -7)).toBe('usable');
  expect(() => assertWritableBitwardenPasskey(item)).toThrow(/PRF/);
});

it('uses Android’s independent PRF vector, signs credBlob with ED, and reads the imported largeBlob', async () => {
  const assertion = await createAssertion(input);
  const results = assertion.clientExtensionResults!;
  expect(results.prf?.results?.second).toBe(android333PrfSecond);
  const sealed = Buffer.from(android333Ciphertext, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(results.prf!.results!.first, 'base64url'), Uint8Array.from({ length: 12 }, (_, i) => i));
  decipher.setAAD(Buffer.from('rp.monica.test')); decipher.setAuthTag(sealed.subarray(-16));
  expect(Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]).toString()).toBe('Before transfer: a readable vault.');
  expect(results.getCredBlob).toBe('AP_-'); expect(results.largeBlob?.blob).toBe(Buffer.from('hello').toString('base64url'));
  const authData = Buffer.from(assertion.response.authenticatorData, 'base64url');
  expect(authData[32] & 0x84).toBe(0x84);
  expect(authData.subarray(37).toString('hex')).toBe('a16863726564426c6f624300fffe');
  const publicKey = createPublicKey(createPrivateKey({ key: Buffer.from(android333Pkcs8, 'base64'), format: 'der', type: 'pkcs8' }).export({format:'pem',type:'pkcs8'}));
  const signed = Buffer.concat([authData, createHash('sha256').update(Buffer.from(assertion.response.clientDataJSON, 'base64url')).digest()]);
  expect(verify('sha256', signed, publicKey, Buffer.from(assertion.response.signature, 'base64url'))).toBe(true);
});

it('does not release extension results without UV or to the wrong RP and never claims a blob write', async () => {
  await expect(createAssertion({ ...input, userVerified: false })).rejects.toThrow(/verification/);
  await expect(createAssertion({ ...input, origin: 'https://unrelated.test' })).rejects.toThrow(/RP/);
  const response = await createAssertion({ ...input, extensions: { largeBlob: { write: 'AQID' } } });
  expect(response.clientExtensionResults).toEqual({ largeBlob: { written: false } });
  expect(unpackPasskeyMaterial(material).fields).toEqual(fields);
});

it('roundtrips Android backup, protected KeePass fields and native MDBX extensions', () => {
  const android = vaultItemToAndroidRecord(item, undefined, undefined, { allowPortablePasskeys: true })!;
  expect(android.privateKeyAlias).toBe(material);
  expect(androidRecordToItem('passkeys/test.json', android, 'source', { allowPortablePasskeys: true })).toMatchObject({ privateKeyPkcs8: material });
  const keepass = buildKeePassPasskeyFields({ item });
  const projection = readKeePassPasskeyFields(keepass)!;
  expect(keePassPasskeyToVaultItem(projection, item).privateKeyPkcs8).toBe(material);
  expect((keepass.get('KPEX_PASSKEY_PRIVATE_KEY_PEM') as { getText(): string }).getText()).toContain('-----BEGIN PRIVATE KEY-----');
  const encoded = encodeMdbx2Object(item)!;
  expect(JSON.parse(encoded.payloadJson)).toMatchObject({ private_key_alias: android333Pkcs8, fido2_extensions: fields });
  const record = { ...encoded, collectionId: encoded.collectionId || '', payloadSchemaVersion: 1, objectId: '11111111-1111-4111-8111-111111111111', deleted: false };
  const decoded = decodeMdbx2Object(record, { headCommitId: 'head', updatedAt: item.updatedAt }, 'source');
  expect(decoded.item).toMatchObject({ privateKeyPkcs8: material });
  const next = encodeMdbx2Object({ ...decoded.item!, title: 'Edited' }, decoded.payload, decoded.item)!;
  expect(JSON.parse(next.payloadJson).fido2_extensions).toEqual(fields);
});

it('saves and reopens an encrypted KDBX with imported extensions and signs after metadata editing', async () => {
  const target: ProviderAccount = { id: 'synthetic-kdbx', kind: 'keepass', name: 'Synthetic', enabled: true, isDefaultSaveTarget: false, config: { databaseId: 7 } };
  const password = 'synthetic KDBX password';
  const provider = new KeePassProvider();
  await provider.unlock(target, await buildKeePassFixture({ password, entries: [] }), { password });
  const created = await provider.create(target, { ...item, providerRefs: [{ providerId: target.id }] });
  const bytes = await provider.exportFile(target.id); provider.lock();
  const reopened = new KeePassProvider(); await reopened.unlock(target, bytes, { password });
  const loaded = (await reopened.sync(target, { now: item.updatedAt, localItems: [] })).items.find(row => row.kind === 'passkey') as PasskeyItem;
  expect(loaded.privateKeyPkcs8).toBe(material);
  await reopened.update(target, { ...loaded, title: 'Renamed', notes: 'Retained material' });
  const final = new KeePassProvider(); await final.unlock(target, await reopened.exportFile(target.id), { password }); reopened.lock();
  const saved = (await final.sync(target, { now: item.updatedAt, localItems: [] })).items.find(row => row.kind === 'passkey') as PasskeyItem;
  expect(saved.credentialId).toBe(created.kind === 'passkey' ? created.credentialId : undefined);
  expect(saved.privateKeyPkcs8).toBe(material);
  expect((await createAssertion({ ...input, privateKeyPkcs8: saved.privateKeyPkcs8! })).clientExtensionResults?.prf?.results?.second).toBe(android333PrfSecond);
  final.lock();
});

it.each([
  { hmacCredentials: { ...fields.hmacCredentials, credWithUV: 'AA' } },
  { hmacCredentials: { ...fields.hmacCredentials, algorithm: 'unknown' } },
  { hmacCredentials: { ...fields.hmacCredentials, unknown: true } },
  { credBlob: '_x' }, { credBlob: Buffer.alloc(256).toString('base64') }, { unknown: true }, {},
  { largeBlob: { data: '', uncompressedSize: 65537 } }, { largeBlob: { data: '', uncompressedSize: '00' } }
])('rejects invalid/unknown extension material %#', value => {
  expect(() => validateExtensionMaterial(value)).toThrow();
  expect(parsePortablePasskeyMaterial('monica-passkey-blobs-v1:'+android333Pkcs8+':'+JSON.stringify(value))).toBeUndefined();
});

it('bounds decompression and rejects truncation, trailing data and incorrect lengths', async () => {
  for (const data of [deflateRawSync(Buffer.from('hello')), deflateSync(Buffer.from('hello'))]) {
    expect(Buffer.from(await readPasskeyLargeBlob({ data: data.toString('base64'), uncompressedSize: 5 })).toString()).toBe('hello');
    await expect(readPasskeyLargeBlob({ data: data.subarray(0, -1).toString('base64'), uncompressedSize: 5 })).rejects.toThrow();
    await expect(readPasskeyLargeBlob({ data: Buffer.concat([data, Buffer.from('junk')]).toString('base64'), uncompressedSize: 5 })).rejects.toThrow();
    await expect(readPasskeyLargeBlob({ data: data.toString('base64'), uncompressedSize: 4 })).rejects.toThrow();
  }
  await expect(readPasskeyLargeBlob({ data: deflateRawSync(Buffer.alloc(1_000_000)).toString('base64'), uncompressedSize: 5 })).rejects.toThrow();
});

it('accepts independent RFC1951 stored/fixed/dynamic streams and rejects mutations without allocating output', () => {
  for (const size of [0, 1, 257, 4096, 65536]) {
    for (const strategy of [constants.Z_DEFAULT_STRATEGY, constants.Z_FIXED, constants.Z_HUFFMAN_ONLY]) {
      for (const level of [0, 1, 9]) {
        const source = Buffer.from(Array.from({ length: size }, (_, n) => (n * n + n * 31) % 251));
        const compressed = deflateRawSync(source, { strategy, level });
        expect(exactDeflateFrame(compressed, size)).toBe(true);
        expect(exactDeflateFrame(Buffer.concat([compressed, Buffer.from([0])]), size)).toBe(false);
        expect(exactDeflateFrame(compressed.subarray(0, -1), size)).toBe(false);
        expect(exactDeflateFrame(compressed, size + 1)).toBe(false);
      }
    }
  }
});

it('validates per-credential PRF maps and BufferSource offsets at both message boundaries', () => {
  expect(serializeAssertionExtensions({ prf: { eval: { first: new Uint8Array([9, 1, 2, 8]).subarray(1, 3), second: new ArrayBuffer(0) } } }, [])).toEqual({ prf: { eval: { first: 'AQI', second: '' } } });
  for (const extensions of [{ prf: { evalByCredential: { bad: { first: '' } } } }, { prf: { eval: {} } }, { largeBlob: { read: true, write: '' } }, { largeBlob: { support: 'required' } }, { unknown: true }]) {
    expect(() => validateAssertionExtensions(extensions, [id])).toThrow();
  }
  expect(() => validateAssertionExtensions(request, [])).toThrow();
});
