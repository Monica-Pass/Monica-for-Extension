import { afterEach, expect, it, vi } from 'vitest';
import { createLoginItem } from '../core/model';
import { SecureVaultService } from './secure-vault-service';
import { MemoryVaultStorage } from './vault-storage';
import { MemoryVaultSessionStore } from './vault-session';

afterEach(() => vi.restoreAllMocks());

it.each([false, true])('reads concurrent cold snapshots with attachment first=%s without revoking a read', async attachmentFirst => {
  const storage = new MemoryVaultStorage(), sessions = new MemoryVaultSessionStore();
  const service = new SecureVaultService(storage, sessions);
  const item = createLoginItem({ title: 'Concurrent retained item', password: 'synthetic secret' });
  await service.setup('', [item]);
  service.clearDecryptedState();
  const before = { session: await sessions.read(), envelope: await storage.read() };
  const attachment = () => service.readLocalAttachmentSnapshot('local', item.id);
  const readers = [() => service.listItems(), attachment, attachment, attachment];
  if (attachmentFirst) readers.reverse();
  const results = await Promise.allSettled(readers.map(read => read()));
  expect({ session: await sessions.read(), envelope: await storage.read() }).toEqual(before);
  expect(results.filter(result => result.status === 'rejected')).toEqual([]);
  for (const result of results) if (result.status === 'fulfilled') {
    expect(Array.isArray(result.value) ? result.value : [result.value.item]).toEqual([item]);
  }
  expect(await service.status()).toBe('unlocked');
  await service.lock();
});

it('honors a queued lock before attachment and item reads, then permits a fresh unlock', async () => {
  const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
  const item = createLoginItem({ title: 'Lock boundary' });
  await service.setup('', [item]);
  const locking = service.lock();
  const reads = Promise.allSettled([service.readLocalAttachmentSnapshot('local', item.id), service.listItems()]);
  await locking;
  expect((await reads).map(result => result.status)).toEqual(['rejected', 'rejected']);
  await service.unlock('');
  expect((await service.readLocalAttachmentSnapshot('local', item.id)).item).toEqual(item);
  await service.lock();
});

it.each(['invalidation', 'expiry'] as const)('rejects an in-flight attachment read on %s without poisoning the operation queue', async cause => {
  const storage = new MemoryVaultStorage(), sessions = new MemoryVaultSessionStore();
  let now = Date.now();
  const service = new SecureVaultService(storage, sessions, () => now);
  const item = createLoginItem({ title: 'Revoked attachment read' });
  await service.setup('', [item]);
  const original = structuredClone(await storage.read());
  const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
  let release!: () => void, started!: () => void;
  const entered = new Promise<void>(resolve => { started = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  vi.spyOn(crypto.subtle, 'decrypt').mockImplementationOnce(async (...args) => {
    started(); await gate; return decrypt(...args);
  });
  const reading = service.readLocalAttachmentSnapshot('local', item.id);
  const rejected = expect(reading).rejects.toThrow('locked');
  await entered;
  if (cause === 'invalidation') service.clearDecryptedState();
  else now = sessions.session!.expiresAt + 1;
  release();
  await rejected;
  expect(await storage.read()).toEqual(original);
  if (cause === 'expiry') await service.unlock('');
  expect(await service.listItems()).toEqual([item]);
  expect((await service.readLocalAttachmentSnapshot('local', item.id)).item).toEqual(item);
  await service.lock();
});
