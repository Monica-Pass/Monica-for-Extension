import { SecureVaultService } from '../../../src/security/secure-vault-service';
import { IndexedDbVaultStorage } from '../../../src/security/vault-storage';
import { MemoryVaultSessionStore } from '../../../src/security/vault-session';
import { createEmptyVaultState, createLoginItem } from '../../../src/core/model';
import { deriveVaultKey, encryptVaultState } from '../../../src/security/vault-crypto';
import { LocalAttachmentService } from '../../../src/providers/attachments/local-attachments';
import { bytesToBase64 } from '../../../src/security/encoding';

const storage = new IndexedDbVaultStorage(), sessions = new MemoryVaultSessionStore();
const password = 'Synthetic concurrent upgrade password';
const attachmentId = 'synthetic-file', itemId = 'retained-0';

export async function seedLegacy() {
  const state = createEmptyVaultState();
  state.items = Array.from({ length: 100 }, (_, i) => ({
    ...createLoginItem({ title: `Retained ${i}`, password: `synthetic-${i}` }), id: `retained-${i}`
  }));
  const bytes = new TextEncoder().encode('Synthetic retained attachment 📦');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  state.localItemAttachments = [{ itemId, attachmentId, fileName: 'retained.txt', sizeBytes: bytes.length,
    dataBase64: bytesToBase64(bytes), sha256: Array.from(digest, n => n.toString(16).padStart(2, '0')).join('') }];
  const { key, kdf } = await deriveVaultKey(password);
  const envelope = await encryptVaultState(state, key, kdf);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('monica-extension-secure-vault', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('vault');
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('vault', 'readwrite'); tx.objectStore('vault').put(envelope, 'primary');
      tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
  return JSON.stringify(envelope);
}

export async function unlock() {
  const service = new SecureVaultService(storage, sessions);
  try { await service.unlock(password); } finally { service.clearDecryptedState(); }
  return { version: (await storage.read())?.version,
    recovery: (await storage.recoveryCopies()).map(copy => JSON.stringify(copy.envelope)) };
}

export async function readCold(attachmentFirst: boolean) {
  // A new service with the retained session models a worker's empty decode cache.
  const service = new SecureVaultService(storage, sessions), files = new LocalAttachmentService(service);
  const before = JSON.stringify({ head: await storage.read(), session: await sessions.read() });
  try {
    const readers = [() => service.listItems(), () => files.begin('local', itemId, attachmentId),
      () => files.begin('local', itemId, attachmentId), () => service.getProvider('local')];
    if (attachmentFirst) readers.reverse();
    const results = await Promise.allSettled(readers.map(read => read()));
    const errors = results.flatMap(result => result.status === 'rejected' ? [String(result.reason)] : []);
    if (errors.length) return { errors };
    const itemResult = results[attachmentFirst ? 3 : 0];
    const items = itemResult.status === 'fulfilled' && Array.isArray(itemResult.value) ? itemResult.value : [];
    const contents = [];
    for (const result of results) if (result.status === 'fulfilled' && result.value && 'readHandle' in result.value) {
      contents.push((await files.chunk('local', result.value.readHandle, 0)).dataBase64);
    }
    const after = JSON.stringify({ head: await storage.read(), session: await sessions.read() });
    return { errors, unchanged: before === after, contents,
      items: items.map(item => ({ id: item.id, password: item.kind === 'login' ? item.password : '' })) };
  } finally { files.clear(); service.clearDecryptedState(); }
}

export async function lockedReads() {
  const service = new SecureVaultService(storage, sessions);
  await service.lock();
  const results = await Promise.allSettled([service.listItems(), service.readLocalAttachmentSnapshot('local', itemId)]);
  return results.map(result => result.status);
}
