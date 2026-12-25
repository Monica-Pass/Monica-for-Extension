import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultEnvelope } from './vault-crypto';
import type { RecordHead } from './vault-records';
import { VAULT_STORAGE_LIMIT } from './vault-recovery';
import { IndexedDbVaultStorage, recognizableHead, VaultRecoveryRequiredError } from './vault-storage';

const marker = 'monica.vault.initialized.v1';
const legacy: VaultEnvelope = {
  version: 1, cipher: 'AES-256-GCM', updatedAt: '2026-01-01T00:00:00Z',
  kdf: { name: 'PBKDF2-SHA256', iterations: 100_000, salt: 'AAAAAAAAAAAAAAAAAAAAAA==' },
  iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAA'
};
const records: RecordHead = {
  ...legacy, version: 2, vaultId: '00000000-0000-4000-8000-000000000001', bytes: 18
};

afterEach(() => vi.unstubAllGlobals());

function request<T>(result: T) {
  const pending = { result, onsuccess: undefined as (() => void) | undefined };
  queueMicrotask(() => pending.onsuccess?.());
  return pending;
}

// Drive only the request/transaction events the storage boundary consumes.
// Browser tests cover persisted rows and actual IndexedDB rollback.
function fixture(rows: Record<string, unknown> = {}) {
  const preferences: Record<string, unknown> = {};
  const history = {
    get: vi.fn(async () => ({ ...preferences })),
    set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(preferences, values); }),
    remove: vi.fn(async (key: string) => { delete preferences[key]; })
  };
  const storage = new IndexedDbVaultStorage(history as unknown as chrome.storage.StorageArea);
  const store = {
    get: (key: string) => request(structuredClone(rows[key])),
    count: () => request(Object.keys(rows).length),
    openCursor: vi.fn(() => request<unknown>(null)),
    add: vi.fn(), delete: vi.fn(), put: vi.fn(() => request(undefined))
  };
  const fault = { abort: false };
  const database = {
    close: vi.fn(),
    transaction: (_name: string, _mode: string, options?: IDBTransactionOptions) => {
      const tx = {
        durability: options?.durability, abort: vi.fn(), objectStore: () => ({ ...store, transaction: tx }),
        onabort: undefined as (() => void) | undefined, oncomplete: undefined as (() => void) | undefined
      };
      setImmediate(() => {
        if (fault.abort || tx.abort.mock.calls.length) tx.onabort?.();
        else tx.oncomplete?.();
      });
      return tx;
    }
  };
  vi.stubGlobal('indexedDB', { open: () => request(database) });
  return { storage, history, preferences, rows, store, fault };
}

describe('vault initialization history', () => {
  it('accepts an interrupted legacy migration and marks it once, retrying failed preference writes', async () => {
    const { storage, history, preferences } = fixture({ primary: legacy, staging: records });
    history.set.mockRejectedValueOnce(new Error('Synthetic preference failure'));
    for (let i = 0; i < 3; i++) await expect(storage.read()).resolves.toEqual(legacy);
    expect(history.set).toHaveBeenCalledTimes(2);
    expect(preferences[marker]).toBe(true);
  });

  it('repairs the independent marker for residual data and refuses stale first-run writes', async () => {
    const { storage, rows, preferences, store } = fixture();
    await expect(storage.read()).resolves.toBeNull();
    rows.recovery = [];
    await expect(storage.write(legacy, null)).rejects.toBeInstanceOf(VaultRecoveryRequiredError);
    await expect(storage.read()).rejects.toBeInstanceOf(VaultRecoveryRequiredError);
    expect(preferences[marker]).toBe(true);
    delete preferences[marker];
    storage.historyChanged({ [marker]: { oldValue: true } }, 'local');
    await vi.waitFor(() => expect(preferences[marker]).toBe(true));
    await expect(storage.acknowledgeMissing()).rejects.toBeInstanceOf(VaultRecoveryRequiredError);
    await expect(storage.clearRecoveryCopies()).rejects.toBeInstanceOf(VaultRecoveryRequiredError);
    expect(store.delete).not.toHaveBeenCalled();
    expect(store.put).not.toHaveBeenCalled();
  });

  it('requires explicit acknowledgement after database loss and invalidates the old recovery attempt', async () => {
    const { storage, preferences, history } = fixture();
    preferences[marker] = true;
    await expect(storage.read()).rejects.toBeInstanceOf(VaultRecoveryRequiredError);
    await expect(storage.write(legacy, null)).rejects.toBeInstanceOf(VaultRecoveryRequiredError);
    const snapshot = await storage.inspectDamage();
    history.remove.mockImplementationOnce(async key => {
      delete preferences[key];
      storage.historyChanged({ [key]: { oldValue: true } }, 'local');
    });
    await storage.acknowledgeMissing();
    await expect(storage.read()).resolves.toBeNull();
    await expect(storage.recover(snapshot, legacy)).rejects.toThrow('密码库状态已变化');
    expect(preferences).toEqual({});
  });

  it('re-arms the marker if another writer restores a vault during acknowledgement', async () => {
    const { storage, preferences, history, rows } = fixture();
    preferences[marker] = true;
    history.remove.mockImplementationOnce(async key => {
      delete preferences[key];
      rows.primary = legacy;
    });
    await expect(storage.acknowledgeMissing()).rejects.toThrow('密码库状态已变化');
    expect(preferences[marker]).toBe(true);
    await expect(storage.read()).resolves.toEqual(legacy);
  });
});

describe('vault storage guards', () => {
  it('recognizes legacy and current formats and rejects impossible header fields', () => {
    expect(recognizableHead(legacy)).toBe(true);
    expect(recognizableHead(records)).toBe(true);
    for (const invalid of [
      { ...legacy, iv: 'truncated' }, { ...legacy, ciphertext: 'AAAA' },
      { ...legacy, kdf: { ...legacy.kdf, iterations: 1 } }, { ...records, vaultId: '' },
      { ...records, bytes: 17 }, { ...records, bytes: VAULT_STORAGE_LIMIT + 1 }
    ]) expect(recognizableHead(invalid)).toBe(false);
  });

  it('checks the activation flag again before replacing an authenticated revision', async () => {
    const { storage, rows, store } = fixture({ primary: records, 'records-active': true });
    await expect(storage.read()).resolves.toEqual(records);
    await expect(storage.inspectDamage()).rejects.toThrow('密码库状态已变化');
    delete rows['records-active'];
    await expect(storage.read()).rejects.toBeInstanceOf(VaultRecoveryRequiredError);
    await expect(storage.write(legacy, records)).rejects.toBeInstanceOf(VaultRecoveryRequiredError);
    expect(store.delete).not.toHaveBeenCalled();
  });

  it('rejects a stale or substituted recovery snapshot before moving any rows', async () => {
    const { storage, rows, store } = fixture({ recovery: { malformed: 1 } });
    const snapshot = await storage.inspectDamage();
    await expect(storage.recover({ ...snapshot }, legacy)).rejects.toThrow('密码库状态已变化');
    rows.recovery = { malformed: 2 };
    await expect(storage.recover(snapshot, legacy)).rejects.toThrow('密码库状态已变化');
    expect(store.openCursor).not.toHaveBeenCalled();
  });

  it('propagates cursor write failures and waits for strict completion before accepting recovery', async () => {
    const { storage, preferences, store, fault } = fixture();
    preferences[marker] = true;
    const snapshot = await storage.inspectDamage();
    const quota = new DOMException('Synthetic quota failure', 'QuotaExceededError');
    store.add.mockImplementationOnce(() => { throw quota; });
    await expect(storage.recover(snapshot, legacy)).rejects.toBe(quota);
    fault.abort = true;
    await expect(storage.recover(snapshot, legacy)).rejects.toThrow('Vault transaction aborted');
    fault.abort = false;
    await storage.recover(snapshot, legacy);
    await expect(storage.recover(snapshot, legacy)).rejects.toThrow('密码库状态已变化');
    expect(store.add).toHaveBeenCalledTimes(3);
  });

  it('closes a late database handle after a blocked upgrade', async () => {
    const close = vi.fn();
    const pending = { result: { close }, onblocked: vi.fn(), onsuccess: vi.fn() };
    vi.stubGlobal('indexedDB', { open: () => pending });
    const read = new IndexedDbVaultStorage().read();
    pending.onblocked();
    await expect(read).rejects.toThrow('密码库状态已变化');
    pending.onsuccess();
    expect(close).toHaveBeenCalledOnce();
  });
});
