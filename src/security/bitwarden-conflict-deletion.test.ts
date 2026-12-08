import { afterEach, expect, it } from 'vitest';
import { createLoginItem, type ProviderAccount, type ProviderConflictInput } from '../core/model';
import { bytesToBase64 } from './encoding';
import { SecureVaultService } from './secure-vault-service';
import { MemoryVaultStorage } from './vault-storage';
import { MemoryVaultSessionStore } from './vault-session';
import { BitwardenProvider } from '../providers/bitwarden/bitwarden-provider';
import { BitwardenDurableSyncCoordinator } from '../providers/bitwarden/bitwarden-durable-sync';
import { encodeBitwardenCipher } from '../providers/bitwarden/bitwarden-cipher-codec';

const key = { encKey: new Uint8Array(32).fill(12), macKey: new Uint8Array(32).fill(34) };
const account: ProviderAccount = { id: 'synthetic-bw', kind: 'bitwarden', name: 'Synthetic', enabled: true, isDefaultSaveTarget: true,
  config: { vaultUrl: 'https://vault.example.test', apiUrl: 'https://vault.example.test/api', identityUrl: 'https://vault.example.test/identity',
    email: 'test@example.test', deviceId: 'synthetic', accessToken: 'synthetic-token', refreshToken: 'synthetic-refresh', expiresAt: Date.now() + 3600000,
    vaultKeyEnc: bytesToBase64(key.encKey), vaultKeyMac: bytesToBase64(key.macKey), kdf: { type: 0, iterations: 100000 } } };
const profile = { id: '11111111-2222-4333-8444-555555555555', email: 'test@example.test' };
const local = () => createLoginItem({ title: 'Synthetic unsent record', username: 'alice', password: 'synthetic-only',
  uris: ['https://review.example.test'], providerRefs: [{ providerId: account.id }] });
const services: SecureVaultService[] = [];
function service(storage = new MemoryVaultStorage()) {
  const vault = new SecureVaultService(storage, new MemoryVaultSessionStore()); services.push(vault); return vault;
}
afterEach(async () => { for (const vault of services.splice(0)) await vault.lock(); });

it('retains a failed create, receipt and queue across another sync and encrypted restart; an explicit retry can succeed', async () => {
  const storage = new MemoryVaultStorage(), vault = service(storage);
  await vault.setup('Synthetic recovery password'); await vault.upsertProvider(account); const item = await vault.upsertItem(local());
  let posts = 0, reject = true;
  const remote: Record<string, unknown>[] = [];
  const provider = new BitwardenProvider(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/sync') return Response.json({ profile, ciphers: remote, folders: [] });
    if (url.pathname === '/api/ciphers' && init?.method === 'POST') {
      posts++;
      if (reject) return new Response('Unprocessable Entity', { status: 422 });
      const cipher = { ...JSON.parse(String(init.body)), id: 'created', revisionDate: new Date().toISOString() };
      remote.push(cipher); return Response.json(cipher);
    }
    throw new Error('Unexpected synthetic request');
  });
  await new BitwardenDurableSyncCoordinator(provider, vault).synchronize(account);
  const first = (await vault.listProviderConflicts(account.id))[0];
  expect(first.uploadFailed).toBe(true);
  await expect(vault.resolveProviderConflict(first.id, 'use-remote')).rejects.toThrow('远端删除尚未确认');
  await vault.lock();
  const reopened = service(storage); await reopened.unlock('Synthetic recovery password');
  const coordinator = new BitwardenDurableSyncCoordinator(provider, reopened);
  await coordinator.synchronize(account);
  const second = (await reopened.listProviderConflicts(account.id))[0];
  expect(second.reason).toContain('结果未知'); expect(second.remoteDeletedId).toBeUndefined(); expect(posts).toBe(1);
  const before = await reopened.readState();
  expect(before.providerMutationReceipts[0].stage).toBe('attempted');
  await expect(reopened.resolveProviderConflict(second.id, 'use-remote')).rejects.toThrow('远端删除尚未确认');
  expect(await reopened.readState()).toEqual(before);
  expect(before.items.find(row => row.id === item.id)).toMatchObject({ password: 'synthetic-only' });
  reject = false;
  await reopened.resolveProviderConflict(second.id, 'keep-local');
  await coordinator.synchronize(account);
  const final = await reopened.readState();
  expect(posts).toBe(2); expect(final.providerConflicts).toEqual([]); expect(final.providerMutationReceipts).toEqual([]);
  expect(final.mutationQueue).toEqual([]);
  expect(final.items.find(row => row.id === item.id)?.providerRefs).toContainEqual(expect.objectContaining({ remoteId: 'created' }));
});

it.each([false, true])('protects an old persisted conflict without deletion evidence (bound=%s)', async bound => {
  const storage = new MemoryVaultStorage(), vault = service(storage); await vault.setup('Synthetic recovery password'); await vault.upsertProvider(account);
  const item = local(); if (bound) item.providerRefs[0].remoteId = 'old-remote';
  await vault.applyProviderSync(account.id, [item], undefined, [{ itemId: item.id, reason: 'Legacy failure', local: item }]);
  await vault.lock(); const reopened = service(storage); await reopened.unlock('Synthetic recovery password');
  const conflict = (await reopened.listProviderConflicts(account.id))[0], before = await reopened.readState();
  expect(conflict.remoteDeletedId).toBeUndefined();
  await expect(reopened.resolveProviderConflict(conflict.id, 'use-remote')).rejects.toThrow('远端删除尚未确认');
  expect(await reopened.readState()).toEqual(before);
});

it.each(['accept', 'confirmed-empty', 'rebound', 'pending-create', 'attempted-create'])(
  'checks positive deletion evidence against the live remote identity and create intents: %s', async scenario => {
    const vault = service(); await vault.setup('Synthetic recovery password'); await vault.upsertProvider(account);
    const raw = { ...await encodeBitwardenCipher(local(), key), id: 'bound-remote', revisionDate: '2026-12-01T00:00:00.000Z' };
    const sentinel = { ...await encodeBitwardenCipher({ ...local(), title: 'Unaffected remote' }, key), id: 'sentinel', revisionDate: raw.revisionDate };
    let ciphers = [raw, sentinel];
    const provider = new BitwardenProvider(async () => Response.json({ profile, ciphers, folders: [] }));
    const sync = new BitwardenDurableSyncCoordinator(provider, vault);
    await sync.synchronize(account);
    const imported = (await vault.readState()).items.find(row => row.providerRefs.some(ref => ref.remoteId === 'bound-remote'))!;
    await vault.upsertItem({ ...imported, title: 'Edited locally' }); ciphers = scenario === 'confirmed-empty' ? [] : [sentinel];
    await sync.synchronize(account, undefined, { allowEmptyRemote: true });
    const conflict = (await vault.listProviderConflicts(account.id))[0];
    expect(conflict.remoteDeletedId).toBe('bound-remote');
    if (scenario !== 'accept' && scenario !== 'confirmed-empty') {
      const state = await vault.readState();
      const mutation = state.mutationQueue.find(row => row.itemId === imported.id)!;
      // Simulate a persisted intent predating conflict classification, without relying on UI flags.
      if (scenario === 'rebound') state.items = state.items.map(row => row.id === imported.id
        ? { ...row, providerRefs: [{ providerId: account.id, remoteId: 'other' }] } : row);
      else state.mutationQueue = state.mutationQueue.map(row => row.id === mutation.id ? { ...row, operation: 'create' as const } : row);
      if (scenario === 'attempted-create') {
        state.providerMutationReceipts = [{ version: 1, providerId: account.id, itemId: imported.id, mutationId: mutation.id,
          operation: 'create', stage: 'attempted', attemptedAt: mutation.createdAt, intentFingerprint: 'a'.repeat(64), attemptCount: 1,
          createdAt: mutation.createdAt, updatedAt: mutation.createdAt }];
        state.mutationQueue = [];
      }
      const { deriveVaultKey, encryptVaultState } = await import('./vault-crypto');
      // Restore via the public encrypted import path used by backups.
      const protection = await deriveVaultKey('Synthetic recovery password');
      const envelope = await encryptVaultState(state, protection.key, protection.kdf);
      const restoredStorage = new MemoryVaultStorage(); await restoredStorage.write(envelope);
      const restored = service(restoredStorage); await restored.unlock('Synthetic recovery password');
      expect((await restored.listProviderConflicts(account.id))[0].remoteDeletedId).toBeUndefined();
      await expect(restored.resolveProviderConflict(conflict.id, 'use-remote')).rejects.toThrow('远端删除尚未确认');
      expect((await restored.readState()).items.some(row => row.id === imported.id)).toBe(true); return;
    }
    await vault.resolveProviderConflict(conflict.id, 'use-remote');
    const final = await vault.readState(); expect(final.items.some(row => row.id === imported.id)).toBe(false);
    expect(final.mutationQueue).toEqual([]); expect(final.providerMutationReceipts).toEqual([]);
  }
);

it('still accepts a remote version for a normal content conflict', async () => {
  const vault = service(); await vault.setup('Synthetic recovery password'); await vault.upsertProvider(account);
  const item = local(), remote = { ...item, title: 'Remote version' };
  const input: ProviderConflictInput = { itemId: item.id, reason: 'Concurrent edit', local: item, remote };
  await vault.applyProviderSync(account.id, [item], undefined, [input]);
  await vault.resolveProviderConflict((await vault.listProviderConflicts(account.id))[0].id, 'use-remote');
  expect((await vault.readState()).items.find(row => row.id === item.id)?.title).toBe('Remote version');
});
