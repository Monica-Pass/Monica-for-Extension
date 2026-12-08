import { describe, expect, it, vi } from 'vitest';
import { createLoginItem, type ProviderAccount } from '../../core/model';
import { bytesToBase64 } from '../../security/encoding';
import { SecureVaultService } from '../../security/secure-vault-service';
import { MemoryVaultStorage } from '../../security/vault-storage';
import { MemoryVaultSessionStore } from '../../security/vault-session';
import { BitwardenProvider } from './bitwarden-provider';
import { BitwardenDurableSyncCoordinator } from './bitwarden-durable-sync';
import { encodeBitwardenCipher } from './bitwarden-cipher-codec';
import { encryptBitwardenString } from './bitwarden-crypto';

const key = { encKey: new Uint8Array(32).fill(11), macKey: new Uint8Array(32).fill(22) };
const wrongKey = { encKey: new Uint8Array(32).fill(33), macKey: new Uint8Array(32).fill(44) };
const userId = '11111111-2222-4333-8444-555555555555';
const revision = '2026-12-01T00:00:00.000Z';
const master = 'Synthetic partial sync restart';
const email = 'test@example.test';

async function fixture(profileId: unknown = userId) {
  const storage = new MemoryVaultStorage();
  let vault = new SecureVaultService(storage, new MemoryVaultSessionStore());
  const account: ProviderAccount = { id: 'synthetic', kind: 'bitwarden', name: 'Synthetic', enabled: true, isDefaultSaveTarget: true,
    config: { vaultUrl: 'https://vault.example.test', apiUrl: 'https://vault.example.test/api', identityUrl: 'https://vault.example.test/identity',
      email, deviceId: 'synthetic', accessToken: 'synthetic', refreshToken: 'synthetic', expiresAt: Date.now() + 3600000,
      vaultKeyEnc: bytesToBase64(key.encKey), vaultKeyMac: bytesToBase64(key.macKey), kdf: { type: 0, iterations: 100000 } } };
  await vault.setup(master); await vault.upsertProvider(account);
  const login = createLoginItem({ title: 'Synthetic', username: 'alice', password: 'synthetic', uris: ['https://example.test'] });
  let rows: Record<string, unknown>[] = [{ ...await encodeBitwardenCipher(login, key), id: 'remote', revisionDate: revision }];
  const brokenName = await encryptBitwardenString('Unreadable', wrongKey);
  const controls = { unreadable: '', loss: '', profileId, fallbackId: userId, fallbackEmail: email, fallbackUnavailable: false,
    beforeRead: undefined as (() => Promise<void>) | undefined };
  let writes = 0, deletes = 0, profileReads = 0;
  const fetcher: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === '/api/sync') {
      await controls.beforeRead?.();
      const ciphers = rows.map(row => {
        if (row.id !== 'remote') return row;
        if (controls.unreadable === 'cipher') return { ...row, name: brokenName };
        if (controls.unreadable === 'organization') return { ...row, organizationId: 'missing-key' };
        if (controls.unreadable === 'unsupported') return { ...row, type: 999 };
        return row;
      });
      return Response.json({ profile: { id: controls.profileId, email }, ciphers, folders: [] });
    }
    if (path === '/api/accounts/profile') {
      profileReads++;
      if (controls.fallbackUnavailable) return new Response('Synthetic unavailable', { status: 503 });
      return Response.json({ id: controls.fallbackId, email: controls.fallbackEmail });
    }
    const id = path.split('/')[3];
    const index = rows.findIndex(row => row.id === id);
    if (index >= 0 && path.endsWith('/details')) return Response.json(rows[index]);
    if (index >= 0 && init?.method === 'PUT') {
      if (path.endsWith('/delete')) {
        deletes++;
        rows[index] = { ...rows[index], deletedDate: '2026-12-02T00:00:00.000Z', revisionDate: '2026-12-02T00:00:00.000Z' };
        return new Response(null, { status: 200 });
      }
      writes++;
      if (controls.loss === 'before') return new Response('{lost-response', { status: 200, headers: { 'Content-Type': 'application/json' } });
      const body = JSON.parse(String(init.body));
      expect(body.encryptedFor).toBe(userId);
      rows[index] = { ...body, id, revisionDate: new Date(Date.parse(revision) + writes * 60000).toISOString() };
      if (controls.loss === 'after') return new Response('{lost-response', { status: 200, headers: { 'Content-Type': 'application/json' } });
      return Response.json(rows[index]);
    }
    throw new Error(`Unexpected synthetic request ${init?.method || 'GET'} ${path}`);
  };
  const currentAccount = async () => (await vault.readState()).providers.find(row => row.id === account.id)!;
  const sync = async (options: { readOnly?: boolean; allowEmptyRemote?: boolean } = {}, signal?: AbortSignal) =>
    new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), vault).synchronize(await currentAccount(), signal, options);
  await sync();
  const original = (await vault.readState()).items.find(row => row.providerRefs.some(ref => ref.remoteId === 'remote'))!;
  return {
    get vault() { return vault; }, controls, original, sync, currentAccount,
    stats: () => ({ writes, deletes, profileReads }),
    empty: () => { rows = []; },
    edit: async (title = 'Locally edited') => {
      const item = (await vault.readState()).items.find(row => row.id === original.id)!;
      await vault.upsertItem({ ...item, title });
    },
    addHealthy: async () => {
      rows.push({ ...rows[0], id: 'healthy' }); await sync();
      const item = (await vault.readState()).items.find(row => row.providerRefs.some(ref => ref.remoteId === 'healthy'))!;
      await vault.upsertItem({ ...item, title: 'Healthy edit' });
    },
    restart: async () => { await vault.lock(); vault = new SecureVaultService(storage, new MemoryVaultSessionStore()); await vault.unlock(master); }
  };
}

describe('Bitwarden partial reads retain durable intent', () => {
  it.each(['cipher', 'organization', 'unsupported'])('retains a prepared update across %s read failures and restart while another update succeeds', async kind => {
    const f = await fixture();
    try {
      await f.addHealthy(); await f.edit(); f.controls.unreadable = kind;
      const result = await f.sync();
      expect(result.warnings.length).toBeGreaterThan(0);
      const state = await f.vault.readState();
      expect(state.mutationQueue).toEqual([expect.objectContaining({ itemId: f.original.id, operation: 'update' })]);
      expect(state.providerMutationReceipts).toEqual([expect.objectContaining({ itemId: f.original.id, stage: 'prepared', attemptCount: 0 })]);
      expect(state.items.find(row => row.id === f.original.id)?.title).toBe('Locally edited');
      expect(state.providerConflicts).toEqual([]);
      expect(f.stats().writes).toBe(1);
      await f.restart(); await f.sync();
      expect((await f.vault.readState()).mutationQueue).toEqual(state.mutationQueue);
      f.controls.unreadable = ''; await f.sync();
      const final = await f.vault.readState();
      expect(f.stats().writes).toBe(2);
      expect(final.mutationQueue).toEqual([]); expect(final.providerMutationReceipts).toEqual([]);
      expect(final.items.find(row => row.id === f.original.id)?.title).toBe('Locally edited');
    } finally { await f.vault.lock(); }
  });

  it.each(['before', 'after'])('recovers an attempted update with response loss %s commit after unreadable sync and restart', async loss => {
    const f = await fixture();
    try {
      await f.edit(); f.controls.loss = loss; await f.sync();
      const attempted = (await f.vault.readState()).providerMutationReceipts[0];
      expect(attempted.stage).toBe('attempted');
      f.controls.unreadable = 'cipher'; await f.sync(); await f.restart(); await f.sync();
      const pending = await f.vault.readState();
      expect(pending.mutationQueue).toHaveLength(1); expect(pending.providerMutationReceipts).toEqual([attempted]);
      f.controls.loss = ''; f.controls.unreadable = ''; await f.sync();
      expect(f.stats().writes).toBe(loss === 'after' ? 1 : 2);
      const final = await f.vault.readState();
      expect(final.mutationQueue).toEqual([]); expect(final.providerMutationReceipts).toEqual([]);
      expect(final.items.find(row => row.id === f.original.id)?.title).toBe('Locally edited');
    } finally { await f.vault.lock(); }
  });

  it('retains a queued delete without sending it while its remote cipher is unreadable', async () => {
    const f = await fixture();
    try {
      await f.vault.deleteItem(f.original.id); f.controls.unreadable = 'cipher'; await f.sync(); await f.restart();
      expect((await f.vault.readState()).mutationQueue[0]).toMatchObject({ itemId: f.original.id, operation: 'delete' });
      expect(f.stats().deletes).toBe(0);
      f.controls.unreadable = ''; await f.sync();
      expect(f.stats().deletes).toBe(1); expect((await f.vault.readState()).mutationQueue).toEqual([]);
    } finally { await f.vault.lock(); }
  });

  it('retains a committed receipt if adoption was interrupted and the next read is unreadable', async () => {
    const f = await fixture();
    try {
      await f.edit();
      const apply = vi.spyOn(f.vault, 'applyProviderSync').mockRejectedValueOnce(new Error('Synthetic interrupted adoption'));
      await expect(f.sync()).rejects.toThrow('Synthetic interrupted adoption'); apply.mockRestore();
      expect((await f.vault.readState()).providerMutationReceipts[0].stage).toBe('committed');
      await f.restart(); f.controls.unreadable = 'cipher';
      const blocked = await f.sync();
      expect(blocked.conflicts).toHaveLength(1);
      expect((await f.vault.readState()).mutationQueue).toHaveLength(1);
      expect((await f.vault.readState()).providerMutationReceipts[0].stage).toBe('committed');
      f.controls.unreadable = ''; await f.sync();
      expect(f.stats().writes).toBe(1); expect((await f.vault.readState()).providerMutationReceipts).toEqual([]);
    } finally { await f.vault.lock(); }
  });

  it('retains intent during read-only synchronization then uploads it on a writable sync', async () => {
    const f = await fixture();
    try {
      await f.edit(); await f.sync({ readOnly: true });
      expect((await f.vault.readState()).mutationQueue).toHaveLength(1); expect(f.stats().writes).toBe(0);
      await f.sync(); expect(f.stats().writes).toBe(1); expect((await f.vault.readState()).mutationQueue).toEqual([]);
    } finally { await f.vault.lock(); }
  });
});

describe('Bitwarden validated account identity cache', () => {
  it.each([null, '', ' ', 'invalid id', '\u0000', 'x'.repeat(129)])('persists fallback identity for invalid sync identity %j and reuses it after restart', async invalid => {
    const f = await fixture(invalid);
    try {
      // Invalid IDs must not enter the account cache during the initial read.
      expect((await f.currentAccount()).config.accountState).not.toHaveProperty('userId', invalid);
      await f.edit(); await f.sync();
      expect((await f.currentAccount()).config.accountState).toHaveProperty('userId', userId);
      expect(f.stats().profileReads).toBe(1);
      await f.restart(); f.controls.fallbackUnavailable = true;
      await f.sync(); await f.edit('Another edit'); await f.sync();
      expect(f.stats()).toMatchObject({ writes: 2, profileReads: 1 });
      expect((await f.currentAccount()).config.accountState).toHaveProperty('userId', userId);
      expect((await f.vault.readState()).mutationQueue).toEqual([]);
      expect((await f.vault.readState()).providerConflicts).toEqual([]);
    } finally { await f.vault.lock(); }
  });

  it.each([false, true])('preserves a validated cache during empty remote protection (confirmed=%s)', async allowEmptyRemote => {
    const f = await fixture();
    try {
      await f.edit(); f.empty(); f.controls.profileId = null;
      const result = await f.sync({ allowEmptyRemote });
      expect(result.accountPatch?.requiresEmptyRemoteConfirmation).toBe(true);
      expect((await f.currentAccount()).config.accountState).toHaveProperty('userId', userId);
      expect((await f.vault.readState()).mutationQueue).toHaveLength(1);
      expect(f.stats()).toMatchObject({ writes: 0, profileReads: 0 });
    } finally { await f.vault.lock(); }
  });

  it('replaces cached metadata with a valid identity from a new authenticated sync', async () => {
    const f = await fixture();
    try {
      const nextId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'; f.controls.profileId = nextId;
      await f.sync(); expect((await f.currentAccount()).config.accountState).toHaveProperty('userId', nextId);
      expect(f.stats().profileReads).toBe(0);
    } finally { await f.vault.lock(); }
  });

  it.each(['email', 'id'])('rejects an invalid fallback %s before sending a write', async invalid => {
    const f = await fixture(null);
    try {
      await f.edit();
      if (invalid === 'email') f.controls.fallbackEmail = 'other@example.test'; else f.controls.fallbackId = ' ';
      const result = await f.sync();
      expect(result.conflicts).toHaveLength(1); expect(f.stats().writes).toBe(0);
      expect((await f.currentAccount()).config.accountState).not.toHaveProperty('userId', f.controls.fallbackId);
      expect((await f.vault.readState()).mutationQueue).toHaveLength(1);
    } finally { await f.vault.lock(); }
  });

  it.each(['cancel', 'lock', 'account-change'])('does not adopt a late identity after %s', async mode => {
    const f = await fixture(null);
    try {
      await f.edit(); const abort = new AbortController();
      f.controls.unreadable = 'cipher'; f.controls.profileId = userId;
      f.controls.beforeRead = async () => {
        if (mode === 'cancel') abort.abort();
        if (mode === 'lock') await f.vault.lock();
        if (mode === 'account-change') {
          const account = await f.currentAccount();
          await f.vault.upsertProvider({ ...account, config: { ...account.config, email: 'changed@example.test' } });
        }
      };
      await expect(f.sync({}, abort.signal)).rejects.toThrow();
      if (mode === 'lock') await f.vault.unlock(master);
      expect((await f.currentAccount()).config.accountState).not.toHaveProperty('userId', userId);
      expect((await f.vault.readState()).mutationQueue).toHaveLength(1); expect(f.stats().writes).toBe(0);
    } finally { await f.vault.lock(); }
  });
});
