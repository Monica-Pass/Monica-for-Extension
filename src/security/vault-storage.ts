import { validateKdfParameters } from './vault-kdf-parameters';
import type { VaultEnvelope } from "./vault-crypto";
import { strictWriteTransaction } from './strict-idb';
import type { Blocks, RecordHead, RecordWrite, StoredHead } from './vault-records';
import { nextRecoveryCopies, vaultCiphertextBytes, VAULT_STORAGE_LIMIT, type VaultRecoveryCopy } from './vault-recovery';

export interface VaultEnvelopeStorage {
  read(): Promise<StoredHead | null>;
  write(envelope: VaultEnvelope, expected?: StoredHead | null): Promise<void>;
  records?: RecordBackend;
  clear(): Promise<void>;
  recoveryCopies?(): Promise<VaultRecoveryCopy[]>;
  clearRecoveryCopies?(): Promise<void>;
  inspectDamage?(failedHead?: StoredHead): Promise<DamagedVault>;
  recover?(snapshot: DamagedVault, envelope: VaultEnvelope): Promise<void>;
  acknowledgeMissing?(): Promise<void>;
}

export class VaultRecoveryRequiredError extends Error {
  constructor() { super('检测到原密码库缺失或损坏，请检查恢复选项。'); }
}

export interface DamagedVault {
  primary?: StoredHead;
  active: unknown;
  count: number;
  copies: VaultRecoveryCopy[];
}

const historyKey = 'monica.vault.initialized.v1';
const vaultIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Status checks also run on large legacy envelopes. Leave decoding and
// authentication of the ciphertext to the vault reader.
function plausibleCiphertext(value: string) {
  if (typeof value !== 'string' || value.length % 4 === 1) return false;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const bytes = Math.floor((value.length - padding) * 3 / 4);
  return (!padding || value.length % 4 === 0) && bytes >= 16 && bytes <= VAULT_STORAGE_LIMIT;
}

export function recognizableHead(primary: StoredHead | undefined): primary is StoredHead {
  if (!primary || primary.cipher !== 'AES-256-GCM' || typeof primary.updatedAt !== 'string' ||
      typeof primary.iv !== 'string' || !/^[A-Za-z0-9+/]{16}$/.test(primary.iv) || !plausibleCiphertext(primary.ciphertext)) return false;
  try { validateKdfParameters(primary.kdf); } catch { return false; }
  return primary.version === 1 || (primary.version === 2 && typeof primary.vaultId === 'string' && vaultIdPattern.test(primary.vaultId) &&
    Number.isSafeInteger(primary.bytes) && primary.bytes >= 18 && primary.bytes <= VAULT_STORAGE_LIMIT);
}

function validHeader(primary: StoredHead | undefined, active: unknown) {
  return recognizableHead(primary) && (primary.version === 2 ? active === true : active === undefined);
}

export interface RecordBackend {
  blocks(ids: string[]): Promise<Blocks>;
  stage(expected: VaultEnvelope, plan: RecordWrite): Promise<void>;
  activate(expected: VaultEnvelope, head: RecordHead): Promise<void>;
  checkpointDue(): Promise<boolean>;
  commit(expected: RecordHead, plan: RecordWrite, checkpoint?: VaultEnvelope): Promise<void>;
}
function assertExpected(current: unknown, expected: StoredHead | null) {
  if (JSON.stringify(current ?? null) !== JSON.stringify(expected)) throw new Error('Vault changed during storage operation');
}
const blockRange = () => IDBKeyRange.bound(['block'], ['block', []]);
const blockKey = (id: string) => ['block', id];

export class IndexedDbVaultStorage implements VaultEnvelopeStorage {
  private readonly databaseName = "monica-extension-secure-vault";
  private readonly storeName = "vault";
  private readonly recordKey = "primary";
  private observed = false;
  private markerSaved = false;
  // Keep the exact stored recovery value for the transaction's revision check,
  // even when a damaged value could not be exposed as a list of candidates.
  private readonly inspectedHistory = new WeakMap<DamagedVault, unknown>();

  constructor(private readonly history?: Pick<chrome.storage.StorageArea, 'get' | 'set' | 'remove'>) {}

  historyChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    if (area !== 'local' || !changes[historyKey] || changes[historyKey].newValue === true) return;
    this.markerSaved = false;
    // Clearing extension preferences must not erase the history of a live vault.
    // A deliberate acknowledgement has no remaining primary to mark.
    void this.read().catch(() => undefined);
  }

  private async remember() {
    this.observed = true;
    if (!this.history || this.markerSaved) return;
    this.markerSaved = true;
    try { await this.history.set({ [historyKey]: true }); }
    catch { this.markerSaved = false; }
  }

  private async previouslyInitialized() {
    if (this.observed) return true;
    if (!this.history) return false;
    const marker = (await this.history.get(historyKey))[historyKey];
    if (marker === undefined) return false;
    this.observed = true;
    this.markerSaved = marker === true;
    return true;
  }

  private async forget() {
    // onChanged can fire before remove() resolves. Do not restore our own
    // marker unless another writer has already put records back in the store.
    this.observed = false;
    this.markerSaved = false;
    try { await this.history?.remove(historyKey); }
    catch (error) { this.observed = true; throw error; }
  }

  async read(): Promise<StoredHead | null> {
    const result = await this.withStore<StoredHead | null | 'damaged'>("readonly", (store, resolve, reject) => {
      const request = store.get(this.recordKey), active = store.get('records-active');
      active.onsuccess = () => {
        if (validHeader(request.result, active.result)) return resolve(request.result);
        const count = store.count();
        count.onsuccess = () => resolve(count.result ? 'damaged' : null);
      };
      request.onerror = () => reject(request.error);
    });
    if (result === null && !await this.previouslyInitialized()) return null;
    await this.remember();
    if (!result || result === 'damaged') throw new VaultRecoveryRequiredError();
    return result;
  }

  async write(envelope: VaultEnvelope, expected?: StoredHead | null): Promise<void> {
    if (!recognizableHead(envelope)) throw new Error('Vault envelope is invalid or unsupported');
    const known = expected == null && await this.previouslyInitialized();
    const commit = (retain: boolean) => this.withStore<void>('readwrite', (store, resolve, reject) => {
      const previous = store.get(this.recordKey), history = store.get('recovery');
      const active = store.get('records-active');
      const count = store.count();
      count.onsuccess = () => {
        try {
          if (!validHeader(previous.result, active.result) && (count.result || known)) throw new VaultRecoveryRequiredError();
          if (expected !== undefined) assertExpected(previous.result, expected);
          if (previous.result?.version === 2 && expected === undefined) throw new Error('Replacing record storage requires the authenticated revision');
          const copies = retain && previous.result?.version === 1 ? nextRecoveryCopies(previous.result, envelope, history.result || []) : [];
          store.delete(blockRange()); store.delete('staging'); store.delete('records-active'); store.delete('checkpoint-at');
          if (previous.result && JSON.stringify(previous.result.kdf) !== JSON.stringify(envelope.kdf)) store.put(true, 'new-protection');
          else store.delete('new-protection');
          store.put(copies, 'recovery');
          const request = store.put(envelope, this.recordKey);
          request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
        } catch (error) {
          // Exceptions in request callbacks do not reach withStore's initial
          // try/catch. Abort both writes and preserve the precise retry reason.
          store.transaction.abort(); reject(error);
        }
      };
    });
    try { await commit(true); }
    catch (error) {
      if ((error as DOMException)?.name !== 'QuotaExceededError') throw error;
      // Checkpoints must not make an otherwise valid primary write impossible.
      await commit(false);
    }
    await this.remember();
  }

  async inspectDamage(failedHead?: StoredHead): Promise<DamagedVault> {
    const snapshot = await this.withStore<DamagedVault>('readonly', (store, done, fail) => {
      const head = store.get('primary'), active = store.get('records-active');
      const history = store.get('recovery'), count = store.count();
      count.onsuccess = () => {
        if (validHeader(head.result, active.result) && (!failedHead || JSON.stringify(failedHead) !== JSON.stringify(head.result))) {
          return fail(new Error('密码库状态已变化，请重试。'));
        }
        const damage = { primary: head.result, active: active.result, count: count.result,
          copies: Array.isArray(history.result) ? history.result : [] };
        this.inspectedHistory.set(damage, history.result);
        done(damage);
      };
    });
    if (!snapshot.count && !await this.previouslyInitialized()) throw new Error('密码库状态已变化，请重试。');
    await this.remember();
    return snapshot;
  }

  async acknowledgeMissing(): Promise<void> {
    if ((await this.inspectDamage()).count) throw new VaultRecoveryRequiredError();
    await this.forget();
    // The independent marker and IndexedDB cannot share a transaction. If a
    // writer raced the removal, read() re-arms the marker before we return.
    if (await this.read()) throw new Error('密码库状态已变化，请重试。');
  }

  async recover(snapshot: DamagedVault, envelope: VaultEnvelope) {
    if (!recognizableHead(envelope)) throw new Error('Vault envelope is invalid or unsupported');
    if (!this.inspectedHistory.has(snapshot) || (!snapshot.count && !await this.previouslyInitialized())) {
      throw new Error('密码库状态已变化，请重试。');
    }
    await this.withStore<void>('readwrite', (store, done, fail) => {
      const head = store.get('primary'), active = store.get('records-active');
      const history = store.get('recovery'), count = store.count();
      count.onsuccess = () => {
        try {
          assertExpected(head.result, snapshot.primary ?? null);
          if (JSON.stringify(active.result) !== JSON.stringify(snapshot.active) || count.result !== snapshot.count ||
              JSON.stringify(history.result) !== JSON.stringify(this.inspectedHistory.get(snapshot))) {
            throw new Error('密码库状态已变化，请重试。');
          }
          // Move the damaged generation, including all ciphertext and checkpoints,
          // in the same strict transaction. Quota failure rolls back the entire move.
          const generation = crypto.randomUUID();
          const cursor = store.openCursor();
          cursor.onsuccess = () => {
            try {
              const row = cursor.result;
              if (!row) {
                store.add(envelope, 'primary');
                done();
                return;
              }
              if (!Array.isArray(row.key) || row.key[0] !== 'retained') {
                store.add(row.value, ['retained', generation, row.key]);
                row.delete();
              }
              row.continue();
            } catch (error) { fail(error); }
          };
        } catch (error) { fail(error); }
      };
    });
    this.inspectedHistory.delete(snapshot);
    await this.remember();
  }

  readonly records: RecordBackend = {
    blocks: ids => this.withStore<Blocks>('readonly', (store, done) => {
      const result: Blocks = new Map();
      for (const id of ids) { const req = store.get(blockKey(id)); req.onsuccess = () => { if (req.result) result.set(id, req.result); }; }
      done(result);
    }),
    stage: (expected, plan) => this.guarded(expected, store => {
      store.delete(blockRange());
      for (const [id, box] of plan.puts) store.add(box, blockKey(id));
      store.put(plan.head, 'staging');
    }),
    activate: (expected, head) => this.guarded(expected, (store, guard) => {
      const staged = store.get('staging'), newProtection = store.get('new-protection'), history = store.get('recovery');
      history.onsuccess = () => guard(() => {
        assertExpected(staged.result, head);
        const now = Date.now(), copies: VaultRecoveryCopy[] = history.result || [];
        // Always retain the exact pre-migration bytes, even when the last checkpoint is recent.
        const rows = newProtection.result || JSON.stringify(expected.kdf) !== JSON.stringify(head.kdf) ? [] : [{ id: crypto.randomUUID(), createdAt: new Date(now).toISOString(), envelope: expected },
          ...copies.filter(c => c.envelope.ciphertext !== expected.ciphertext && JSON.stringify(c.envelope.kdf) === JSON.stringify(expected.kdf))];
        let bytes = 0;
        store.put(rows.slice(0,3).filter(c => (bytes += vaultCiphertextBytes(c.envelope)) <= VAULT_STORAGE_LIMIT), 'recovery');
        store.put(rows.length ? now : 0, 'checkpoint-at'); store.delete('new-protection');
        store.put(true, 'records-active'); store.put(head, 'primary'); store.delete('staging');
      });
    }),
    checkpointDue: () => this.withStore<boolean>('readonly', (store, done) => {
      const req = store.get('checkpoint-at'); req.onsuccess = () => done(Date.now() - (req.result || 0) >= 15 * 60_000);
    }),
    commit: (expected, plan, checkpoint) => this.guarded(expected, (store, guard) => {
      for (const [id, box] of plan.puts) store.add(box, blockKey(id));
      for (const id of plan.removes) store.delete(blockKey(id));
      if (checkpoint) {
        const req = store.get('recovery'); req.onsuccess = () => guard(() => {
          const copies = nextRecoveryCopies(checkpoint, plan.head, req.result || []);
          store.put(copies, 'recovery'); store.put(Date.now(), 'checkpoint-at');
        });
      }
      store.put(plan.head, 'primary');
    })
  };

  private guarded(expected: StoredHead | undefined, action: (store: IDBObjectStore, guard: (fn: () => void) => void) => void): Promise<void> {
    return this.withStore('readwrite', (store, done, fail) => {
      const guard = (fn: () => void) => { try { fn(); } catch (err) { fail(err); } };
      const req = store.get('primary'), active = store.get('records-active');
      active.onsuccess = () => guard(() => {
        if (!validHeader(req.result, active.result)) throw new VaultRecoveryRequiredError();
        if (expected !== undefined) assertExpected(req.result, expected);
        action(store, guard);
        done();
      });
    });
  }

  async recoveryCopies(): Promise<VaultRecoveryCopy[]> {
    return this.withStore<VaultRecoveryCopy[]>('readonly', (store, resolve, reject) => {
      const request = store.get('recovery'); request.onsuccess = () => resolve(request.result || []); request.onerror = () => reject(request.error);
    });
  }
  async clearRecoveryCopies(): Promise<void> {
    return this.guarded(undefined, store => {
      store.delete('checkpoint-at');
      store.delete('recovery');
    });
  }

  async clear(): Promise<void> {
    await this.withStore<void>("readwrite", (store, resolve, reject) => {
      const request = store.clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    await this.forget();
  }

  private async withStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore, resolve: (value: T) => void, reject: (reason?: unknown) => void) => void): Promise<T> {
    const database = await this.openDatabase();
    return new Promise<T>((resolve, reject) => {
      let transaction: IDBTransaction;
      try { transaction = mode === 'readwrite' ? strictWriteTransaction(database, this.storeName) : database.transaction(this.storeName, mode); }
      catch (error) { database.close(); reject(error); return; }
      let result: T;
      let failed = false;
      const capture = (value: T) => { result = value; };
      const fail = (reason?: unknown) => {
        if (failed) return;
        failed = true;
        try { transaction.abort(); } catch { /* It may already have aborted. */ }
        database.close();
        reject(reason);
      };
      try {
        action(transaction.objectStore(this.storeName), capture, fail);
      } catch (error) {
        try { transaction.abort(); } catch { /* transaction may already be inactive */ }
        fail(error);
      }
      transaction.oncomplete = () => {
        database.close();
        if (!failed) resolve(result!);
      };
      // A failed request bubbles before transaction.error has been populated.
      transaction.onerror = event => fail((event.target as IDBRequest)?.error ?? transaction.error ?? new Error('Vault transaction failed'));
      transaction.onabort = () => fail(transaction.error || new Error("Vault transaction aborted"));
    });
  }

  private openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      // Old builds explicitly open version 1. Fence out their unconditional primary writes.
      const request = indexedDB.open(this.databaseName, 2);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(new Error('密码库状态已变化，请重试。'));
      };
      request.onupgradeneeded = () => {
        if (blocked) return request.transaction?.abort();
        if (!request.result.objectStoreNames.contains(this.storeName)) request.result.createObjectStore(this.storeName);
      };
      request.onsuccess = () => {
        if (blocked) return request.result.close();
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
  }
}

export class MemoryVaultStorage implements VaultEnvelopeStorage {
  envelope: VaultEnvelope | null = null;
  copies: VaultRecoveryCopy[] = [];

  async read(): Promise<VaultEnvelope | null> {
    return this.envelope ? structuredClone(this.envelope) : null;
  }

  async write(envelope: VaultEnvelope): Promise<void> {
    this.copies = structuredClone(nextRecoveryCopies(this.envelope || undefined, envelope, this.copies));
    this.envelope = structuredClone(envelope);
  }

  async recoveryCopies(): Promise<VaultRecoveryCopy[]> { return structuredClone(this.copies); }
  async clearRecoveryCopies(): Promise<void> { this.copies = []; }

  async clear(): Promise<void> {
    this.envelope = null;
    this.copies = [];
  }
}
