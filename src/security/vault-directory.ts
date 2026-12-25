import { strictWriteTransaction } from './strict-idb';
import type { VaultKdfParameters } from './vault-crypto';

export interface VaultDirectoryStatus {
  enabled: boolean;
  name?: string;
  fileName?: string;
  savedAt?: string;
  problem?: 'permission' | 'conflict' | 'pending' | 'reconnect';
}

export interface WritableDirectory extends FileSystemDirectoryHandle {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
}

interface Selection { handle: WritableDirectory; token: string; expiresAt: number }

function currentSelection(selection: Selection | undefined, token: string): selection is Selection {
  return Boolean(selection && selection.token === token && Number.isFinite(selection.expiresAt) && selection.expiresAt > Date.now());
}

export interface DirectoryBinding {
  handle: WritableDirectory;
  fileName: string;
  kdf: VaultKdfParameters;
  iv: Uint8Array<ArrayBuffer>;
  wrappedKey: ArrayBuffer;
  revision: string;
  savedAt: string;
  digest: string;
  pending?: { revision: string; savedAt: string; digest: string };
  rotating?: { name: string; digest: string; time: number };
  history: { name: string; digest: string; time: number }[];
  problem?: VaultDirectoryStatus['problem'];
}

// Chrome runtime messages serialize JSON. Only the picker page receives a handle,
// so pass it to the worker via extension-origin IndexedDB, never as a path.
async function directoryRecord<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('monica-vault-directory', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('directory');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = mode === 'readonly' ? db.transaction('directory') : strictWriteTransaction(db, 'directory');
      tx.onabort = () => reject(tx.error ?? new DOMException('Directory selection changed', 'AbortError'));
      try {
        const request = operation(tx.objectStore('directory'));
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        // A synchronous clone failure must also roll back any queued requests.
        tx.abort();
        reject(error);
      }
    });
  } finally { db.close(); }
}

const picker = () => (window as Window & { showDirectoryPicker?: (options: {mode: 'readwrite'}) => Promise<WritableDirectory> }).showDirectoryPicker;
export function supportsVaultDirectory() { return typeof window !== 'undefined' && typeof picker() === 'function'; }

export async function chooseVaultDirectory() {
  const handle = await picker()!.call(window, { mode: 'readwrite' });
  const token = crypto.randomUUID();
  await directoryRecord('readwrite', store => store.put({ handle, token, expiresAt: Date.now() + 300_000 }, 'selection'));
  return token;
}

export async function discardDirectorySelection(token: string) {
  await directoryRecord('readwrite', store => {
    const pending = store.get('selection');
    pending.onsuccess = () => {
      if (pending.result?.token === token) store.delete('selection');
    };
    return pending;
  });
}

export async function selectedDirectory(token: string) {
  const selection = await directoryRecord<Selection | undefined>('readonly', store => store.get('selection'));
  if (!currentSelection(selection, token)) throw new Error('请重新选择密码库目录。');
  return selection.handle;
}

export function readDirectoryBinding() {
  return directoryRecord<DirectoryBinding | undefined>('readonly', store => store.get('active'));
}

export async function writeDirectoryBinding(binding?: DirectoryBinding, selectionToken?: string) {
  if (!binding) {
    await directoryRecord('readwrite', store => {
      store.delete('selection');
      return store.delete('active');
    });
    return;
  }
  await directoryRecord('readwrite', store => {
    const request = store.get(selectionToken === undefined ? 'active' : 'selection');
    request.onsuccess = () => {
      if (selectionToken === undefined) {
        // A late receipt must never recreate a removed or replaced binding.
        if (request.result?.fileName !== binding.fileName) store.transaction.abort();
      } else if (currentSelection(request.result, selectionToken)) store.delete('selection');
      else store.transaction.abort();
    };
    return store.put(binding, 'active');
  });
}

export async function requestVaultDirectoryPermission() {
  const binding = await readDirectoryBinding();
  if (!binding || await binding.handle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new DOMException('请重新授权密码库目录。', 'NotAllowedError');
  }
}
