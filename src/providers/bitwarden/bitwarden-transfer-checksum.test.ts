import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { decryptBitwardenString, encryptBitwardenBytes, encryptBitwardenString } from './bitwarden-crypto';
import { resolveBitwardenCipherKey } from './bitwarden-cipher-codec';
import { prepareBitwardenTransferCipher, verifyBitwardenTransferCipher } from './bitwarden-transfer-cipher';

const sourceKey = { encKey: new Uint8Array(32).fill(12), macKey: new Uint8Array(32).fill(34) };
const targetKey = { encKey: new Uint8Array(32).fill(56), macKey: new Uint8Array(32).fill(78) };
const stamp = '2026-12-01T00:00:00.000Z';
const checksum = (uri: string) => createHash('sha256').update(uri, 'utf8').digest('base64');
async function fixture() {
  return { id: 'legacy-source', type: 1, key: null, revisionDate: stamp, name: await encryptBitwardenString('Legacy', sourceKey),
    login: { username: await encryptBitwardenString('alice', sourceKey), password: await encryptBitwardenString('synthetic', sourceKey),
      uris: [] as Record<string, unknown>[] } };
}
const prepare = (source: Record<string, unknown>) => prepareBitwardenTransferCipher({
  operationId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1', copyId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2',
  targetProviderId: 'target', source, sourceOwnerKey: sourceKey, targetOwnerKey: targetKey
});

it('adds target-key checksums before hashing legacy copies without normalizing URI bytes, order or extra fields', async () => {
  const source = await fixture();
  const uris = ['https://Example.test/路径?q=%2f#é', 'https://Example.test/路径?q=%2f#é', '', 'https://other.example.test'];
  for (const [i, uri] of uris.entries()) source.login.uris.push({ uri: await encryptBitwardenString(uri, sourceKey), match: i,
    extra: { keep: i }, ...(i === 1 || i === 3 ? { uriChecksum: await encryptBitwardenString(i === 1 ? checksum(uri) : 'stale', sourceKey) } : {}) });
  const original = JSON.stringify(source), plan = await prepare(source);
  expect(JSON.stringify(source)).toBe(original);
  const payload = JSON.parse(plan.payloadJson), key = await resolveBitwardenCipherKey(payload, targetKey);
  expect(payload.key).toEqual(expect.any(String)); expect(payload.login.uris).toHaveLength(4);
  for (const [i, row] of payload.login.uris.entries()) {
    expect(await decryptBitwardenString(row.uri, key)).toBe(uris[i]);
    expect(await decryptBitwardenString(row.uriChecksum, key)).toBe(checksum(uris[i]));
    expect(row.match).toBe(i); expect(row.extra).toEqual({ keep: i });
  }
  const readback = { ...payload, id: 'target-copy', revisionDate: stamp };
  await expect(verifyBitwardenTransferCipher(plan, readback, targetKey)).resolves.toBeDefined();
  for (const mode of ['missing', 'wrong'] as const) {
    const changed = structuredClone(readback);
    if (mode === 'missing') delete changed.login.uris[0].uriChecksum;
    else changed.login.uris[0].uriChecksum = await encryptBitwardenString('tampered', key);
    await expect(verifyBitwardenTransferCipher(plan, changed, targetKey)).rejects.toThrow();
  }
  expect(plan.payloadJson).toBe(JSON.stringify(payload));
});

it.each(['plaintext', 'wrong-key', 'invalid-utf8', 'bad-shape', 'alias-collision'])(
  'rejects unreadable or ambiguous URI data before preparing a copy: %s', async mode => {
    const source = await fixture();
    const uri = mode === 'plaintext' ? 'https://example.test' : mode === 'wrong-key' ? await encryptBitwardenString('https://example.test', targetKey)
      : mode === 'invalid-utf8' ? await encryptBitwardenBytes(new Uint8Array([0xff, 0xfe]), sourceKey)
      : await encryptBitwardenString('https://example.test', sourceKey);
    source.login.uris.push({ uri, ...(mode === 'alias-collision' ? { Uri: uri } : {}) });
    if (mode === 'bad-shape') (source.login as Record<string, unknown>).uris = { uri };
    await expect(prepare(source)).rejects.toThrow();
  }
);

it('accepts API casing and retains null URI rows', async () => {
  const source = await fixture();
  const raw = { ...source, login: undefined, Login: { ...source.login, uris: undefined,
    Uris: [{ Uri: await encryptBitwardenString('https://case.example.test', sourceKey), Match: 3 }, { Uri: null, Match: null }] } };
  delete raw.login; delete raw.Login.uris;
  const plan = await prepare(raw), payload = JSON.parse(plan.payloadJson);
  const key = await resolveBitwardenCipherKey(payload, targetKey);
  expect(await decryptBitwardenString(payload.login.uris[0].uriChecksum, key)).toBe(checksum('https://case.example.test'));
  expect(payload.login.uris[1]).toEqual({ uri: null, match: null });
});
