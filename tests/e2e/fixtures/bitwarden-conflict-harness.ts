// Synthetic test origin only. This bundle is never part of extension runtime code.
import { SecureVaultService } from '../../../src/security/secure-vault-service';
import { IndexedDbVaultStorage } from '../../../src/security/vault-storage';
import { MemoryVaultSessionStore } from '../../../src/security/vault-session';
import { createLoginItem, type ProviderAccount } from '../../../src/core/model';
import { bytesToBase64 } from '../../../src/security/encoding';
import { BitwardenProvider } from '../../../src/providers/bitwarden/bitwarden-provider';
import { BitwardenDurableSyncCoordinator } from '../../../src/providers/bitwarden/bitwarden-durable-sync';

const password = 'Synthetic conflict restart acceptance';
const vault = new SecureVaultService(new IndexedDbVaultStorage(), new MemoryVaultSessionStore());
async function inspect() {
  const conflict = (await vault.listProviderConflicts('synthetic-bw'))[0];
  const before = await vault.readState(); let blocked = false;
  try { await vault.resolveProviderConflict(conflict.id, 'use-remote'); } catch { blocked = true; }
  const after = await vault.readState();
  return { blocked, unchanged: JSON.stringify(before) === JSON.stringify(after),
    hasDeletionEvidence: Boolean(conflict.remoteDeletedId), itemId: conflict.itemId,
    retained: after.items.some(item => item.id === conflict.itemId), receipt: after.providerMutationReceipts[0]?.stage,
    queueLength: after.mutationQueue.length, reason: conflict.reason };
}

export async function first(host: string) {
  await vault.setup(password);
  const account: ProviderAccount = { id: 'synthetic-bw', kind: 'bitwarden', name: 'Synthetic', enabled: true, isDefaultSaveTarget: true,
    config: { vaultUrl: host, apiUrl: `${host}/api`, identityUrl: `${host}/identity`, email: 'test@example.test',
      deviceId: 'synthetic', accessToken: 'synthetic-token', refreshToken: 'synthetic-refresh', expiresAt: Date.now() + 3600000,
      vaultKeyEnc: bytesToBase64(new Uint8Array(32).fill(12)), vaultKeyMac: bytesToBase64(new Uint8Array(32).fill(34)),
      kdf: { type: 0, iterations: 100000 } } };
  await vault.upsertProvider(account);
  await vault.upsertItem(createLoginItem({ title: 'Unconfirmed upload', username: 'alice', password: 'synthetic-only',
    uris: ['https://example.test'], providerRefs: [{ providerId: account.id }] }));
  await new BitwardenDurableSyncCoordinator(new BitwardenProvider(), vault).synchronize(account);
  return inspect();
}

export async function resume(sync: boolean) {
  await vault.unlock(password);
  if (sync) {
    const account = (await vault.readState()).providers.find(row => row.id === 'synthetic-bw')!;
    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(), vault).synchronize(account);
  }
  return inspect();
}
