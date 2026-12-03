import { SecureVaultService } from '../../../src/security/secure-vault-service';
import { IndexedDbVaultStorage } from '../../../src/security/vault-storage';
import { MemoryVaultSessionStore } from '../../../src/security/vault-session';
import { createEmptyVaultState, createLoginItem } from '../../../src/core/model';
import { deriveVaultKey, encryptVaultState } from '../../../src/security/vault-crypto';

const password = 'Synthetic interrupted migration password';
const storage = new IndexedDbVaultStorage();
const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
export let staged = false;

export async function seed() {
  const state = createEmptyVaultState();
  state.items = Array.from({ length: 70 }, (_, i) => ({ ...createLoginItem({ title: `Retained ${i}`, password: `synthetic-secret-${i}` }), id: `retained-${i}` }));
  const { key, kdf } = await deriveVaultKey(password);
  const envelope = await encryptVaultState(state, key, kdf);
  await storage.write(envelope, null);
  return JSON.stringify(envelope);
}

export async function pauseBeforeActivation() {
  storage.records.activate = () => { staged = true; return new Promise(() => {}); };
  await service.unlock(password);
}

export async function head() { return JSON.stringify(await storage.read()); }

export async function reopen() {
  await service.unlock(password);
  const state = await service.readState();
  return { items: state.items.map(item => ({ id: item.id, password: item.kind === 'login' ? item.password : '' })),
    headVersion: (await storage.read())?.version,
    recoveryEnvelopes: (await storage.recoveryCopies()).map(copy => JSON.stringify(copy.envelope)) };
}
