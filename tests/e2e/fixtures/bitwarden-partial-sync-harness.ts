// Synthetic HTTP origin only; this harness is never included in the extension.
import { SecureVaultService } from '../../../src/security/secure-vault-service';
import { IndexedDbVaultStorage } from '../../../src/security/vault-storage';
import { MemoryVaultSessionStore } from '../../../src/security/vault-session';
import { createLoginItem, type ProviderAccount } from '../../../src/core/model';
import { bytesToBase64 } from '../../../src/security/encoding';
import { BitwardenProvider } from '../../../src/providers/bitwarden/bitwarden-provider';
import { BitwardenDurableSyncCoordinator } from '../../../src/providers/bitwarden/bitwarden-durable-sync';
import { encodeBitwardenCipher } from '../../../src/providers/bitwarden/bitwarden-cipher-codec';
import { encryptBitwardenString } from '../../../src/providers/bitwarden/bitwarden-crypto';

const password = 'Synthetic partial sync browser restart';
const vault = new SecureVaultService(new IndexedDbVaultStorage(), new MemoryVaultSessionStore());
const providerId = 'synthetic-partial';
const key = { encKey: new Uint8Array(32).fill(11), macKey: new Uint8Array(32).fill(22) };

export async function setup(host: string) {
  await vault.setup(password);
  const account: ProviderAccount = { id: providerId, kind: 'bitwarden', name: 'Synthetic', enabled: true, isDefaultSaveTarget: true,
    config: { vaultUrl: host, apiUrl: `${host}/api`, identityUrl: `${host}/identity`, email: 'test@example.test', deviceId: 'synthetic',
      accessToken: 'synthetic-token', refreshToken: 'synthetic-refresh', expiresAt: Date.now() + 3600000,
      vaultKeyEnc: bytesToBase64(key.encKey), vaultKeyMac: bytesToBase64(key.macKey), kdf: { type: 0, iterations: 100000 } } };
  await vault.upsertProvider(account);
  const login = createLoginItem({ title: 'Before edit', username: 'alice', password: 'synthetic-only', uris: ['https://example.test'] });
  return { raw: { ...await encodeBitwardenCipher(login, key), id: 'remote', revisionDate: '2026-12-01T00:00:00.000Z' },
    brokenName: await encryptBitwardenString('Unreadable', { encKey: new Uint8Array(32).fill(33), macKey: new Uint8Array(32).fill(44) }) };
}

export async function inspect() {
  const state = await vault.readState();
  const item = state.items.find(row => row.providerRefs.some(ref => ref.providerId === providerId && ref.remoteId === 'remote'))!;
  const account = state.providers.find(row => row.id === providerId)!;
  return { itemId: item?.id, title: item?.title, queue: state.mutationQueue.map(row => ({ id: row.id, itemId: row.itemId, operation: row.operation })),
    receipts: state.providerMutationReceipts.map(row => ({ mutationId: row.mutationId, stage: row.stage, attemptCount: row.attemptCount })),
    conflicts: state.providerConflicts.length, userId: (account.config.accountState as { userId?: string })?.userId };
}

export async function sync() {
  const account = (await vault.readState()).providers.find(row => row.id === providerId)!;
  const result = await new BitwardenDurableSyncCoordinator(new BitwardenProvider(), vault).synchronize(account);
  return { ...await inspect(), warnings: result.warnings.length };
}

export async function edit(title: string) {
  const item = (await vault.readState()).items.find(row => row.providerRefs.some(ref => ref.providerId === providerId && ref.remoteId === 'remote'))!;
  await vault.upsertItem({ ...item, title });
  return inspect();
}

export async function reopen() { await vault.unlock(password); return inspect(); }
