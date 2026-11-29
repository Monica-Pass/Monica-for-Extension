import { describe, expect, it, vi } from 'vitest';
import { sha256 } from 'hash-wasm';
import { createEmptyVaultState, createLoginItem, type ProviderAccount } from '../../core/model';
import { decodeMdbx2Object, encodeMdbx2Object } from './mdbx2-item-codec';
import type { Mdbx2ObjectBatchResult, Mdbx2ObjectMutationInput, Mdbx2ObjectRecord, Mdbx2LocalBatchResult, Mdbx2WriteRevision } from './native-contract';
import { Mdbx2NativeHostError } from './native-contract';
import { Mdbx2LocalWriteCoordinator } from './local-write-coordinator';
import { Mdbx2Provider } from './mdbx2-provider';
import { applyLocalWriteProjection, assertLocalWriteUnchanged, readMdbx2LocalWrites, type Mdbx2LocalWrite } from './local-write-journal';
import { SecureVaultService } from '../../security/secure-vault-service';
import { MemoryVaultStorage, type VaultEnvelopeStorage, type RecordBackend } from '../../security/vault-storage';
import type { StoredHead, Blocks } from '../../security/vault-records';
import { MemoryVaultSessionStore } from '../../security/vault-session';
import { decryptVaultState, deriveVaultKey, encryptVaultState } from '../../security/vault-crypto';
import { requiredVaultSchema } from '../../core/vault-schema';
import { migrateVaultState } from '../../core/migrations';
import { PROJECT_CREDENTIAL_FIELD } from '../../core/project-credentials';
import { PasswordProjectRemovalWorkflow } from '../../background/password-project-removal';
import { ProviderOperationQueue } from '../../background/provider-operation-queue';
import type { NearbyReceiveState } from '../../nearby/receive-state';

const handle = '11111111-1111-4111-8111-111111111111';
const vaultId = '22222222-2222-4222-8222-222222222222';
const folder = '33333333-3333-4333-8333-333333333333';
const time = '2026-11-29T00:00:00.000Z';
const account: ProviderAccount = { id: 'native', kind: 'mdbx2', name: 'Synthetic', enabled: true,
  isDefaultSaveTarget: false, config: { vaultHandle: handle, nativeVaultId: vaultId, runtimeBackend: 'browser' } };

/** A conditional transactional fake: failure after commit preserves its receipt,
 * and exact replay is independent of whether the caller received the reply. */
class Native {
  acknowledgeLocalWrite = vi.fn(async () => {});
  terminals = new Map<string, Mdbx2LocalBatchResult>();
  localWriteCapabilities = vi.fn(async () => ({ version: 1 as const, localEpoch: handle, vaultId }));
  readWriteRevision = vi.fn(async () => ({ vaultId, revisionSha256: await sha256(JSON.stringify([...this.records.values()].map(r => r.headCommitId))) }));
  commitLocalObjects = vi.fn(async (_handle: string, scope: string, entries: Mdbx2ObjectMutationInput[], _epoch: string, revision: Mdbx2WriteRevision): Promise<Mdbx2LocalBatchResult> => {
    const old = this.terminals.get(scope);
    if (old) return structuredClone(old);
    const receipt = this.receipts.get(scope);
    const common = { version: 1 as const, vaultId, scope, operationId: receipt?.result.operationId || crypto.randomUUID() };
    if (!receipt && (await this.readWriteRevision()).revisionSha256 !== revision.revisionSha256) {
      const result: Mdbx2LocalBatchResult = { ...common, outcome: 'rejected' }; this.terminals.set(scope, result); return result;
    }
    const result = await this.mutateObjects(_handle, scope, entries);
    const terminal: Mdbx2LocalBatchResult = { ...common, operationId: result.operationId, outcome: result.changed ? 'committed' : 'unchanged', result };
    this.terminals.set(scope, terminal); return terminal;
  });
  records = new Map<string, Mdbx2ObjectRecord>();
  receipts = new Map<string, { input: string; result: Mdbx2ObjectBatchResult }>();
  commits = 0;
  loseReply = false;
  rejectWrite = false;
  vaultStatus = vi.fn(async (selected: string) => ({ vaultHandle: selected, vaultId, open: true, available: true }));
  revealObject = vi.fn(async (_handle: string, id: string) => structuredClone(this.records.get(id)!));
  listCollections = vi.fn(async (_handle: string, input: { deleted?: boolean } = {}) => ({ items: input.deleted ? [] : [{
    collectionId: folder, title: '.monica-root', favorite: false, archived: false, attachmentCount: 0,
    headCommitId: vaultId, deleted: false, updatedAt: time }] }));
  listObjects = vi.fn(async (_handle: string, _collection: string, input: { deleted?: boolean } = {}) => ({
    items: [...this.records.values()].filter(record => record.deleted === Boolean(input.deleted)).map(record => ({ ...record, headCommitId: record.headCommitId!, updatedAt: time })) }));
  async upsertObject(): Promise<never> { throw new Error('Unexpected non-batch write'); }
  async deleteObject(): Promise<never> { throw new Error('Unexpected non-batch deletion'); }
  async resolveObjectOperation(_handle: string, scope: string) {
    const result = this.receipts.get(scope)?.result;
    return result?.commitId ? { known: true as const, committed: true as const, operationId: result.operationId, commitId: result.commitId }
      : { known: false as const, committed: false as const };
  }
  mutateObjects = vi.fn(async (_handle: string, scope: string, entries: Mdbx2ObjectMutationInput[]) => {
    const old = this.receipts.get(scope), input = JSON.stringify(entries);
    if (old) {
      if (old.input !== input) throw new Error('Different intent');
      return { ...structuredClone(old.result), alreadyCommitted: true };
    }
    if (this.rejectWrite) throw new Error('Injected durable transaction failure');
    const next = structuredClone(this.records), commitId = crypto.randomUUID();
    const items = entries.map(entry => {
      const existing = [...next.values()].find(record => entry.logicalObjectId === `native:${record.objectId}`
        || JSON.parse(record.payloadJson).monica_entry_id === entry.logicalObjectId);
      if (entry.expectedHeadCommitId && existing?.headCommitId !== entry.expectedHeadCommitId) throw new Error('Revision conflict');
      if (!entry.expectedHeadCommitId && existing) throw new Error('Existing object');
      const objectId = existing?.objectId || crypto.randomUUID();
      const record: Mdbx2ObjectRecord = entry.kind === 'delete' ? { ...existing!, deleted: true }
        : { objectId, collectionId: entry.collectionId || folder, objectTypeId: entry.objectTypeId, title: entry.title,
          payloadJson: entry.payloadJson, payloadSchemaVersion: 1, deleted: false, headCommitId: existing?.headCommitId };
      const changed = JSON.stringify(record) !== JSON.stringify(existing);
      if (changed) { record.headCommitId = commitId; next.set(objectId, record); }
      return { kind: entry.kind, logicalObjectId: entry.logicalObjectId, objectId, changed,
        ...(entry.kind === 'upsert' ? { collectionId: record.collectionId, objectTypeId: record.objectTypeId } : {}) };
    });
    const changed = items.some(item => item.changed);
    const result: Mdbx2ObjectBatchResult = { changed, operationId: crypto.randomUUID(), ...(changed ? { commitId } : {}), items };
    this.records = next; if (changed) this.commits++;
    this.receipts.set(scope, { input, result });
    if (this.loseReply) { this.loseReply = false; throw new Error('Injected reply loss after commit'); }
    return structuredClone(result);
  });
}

function fixture(existing = true) {
  const runtime = new Native(), coordinator = new Mdbx2LocalWriteCoordinator(runtime);
  const before = createEmptyVaultState(time); before.providers.push(structuredClone(account));
  let item = createLoginItem({ title: 'Original', password: 'synthetic password', providerRefs: [{ providerId: account.id }] });
  if (existing) {
    const encoded = encodeMdbx2Object(item)!;
    const record: Mdbx2ObjectRecord = { objectId: crypto.randomUUID(), collectionId: folder, objectTypeId: 'login', title: item.title,
      payloadJson: encoded.payloadJson.replace(/}$/, ',"unknown":{"large":9007199254740993123,"small":1e-80,"empty":null}}'),
      payloadSchemaVersion: 1, deleted: false, headCommitId: crypto.randomUUID() };
    runtime.records.set(record.objectId, record);
    item = decodeMdbx2Object(record, { headCommitId: record.headCommitId!, updatedAt: time }, account.id).item as typeof item;
    before.items = [item];
  }
  const after = structuredClone(before); after.updatedAt = '2026-11-29T00:00:01.000Z';
  after.items = [{ ...item, title: 'Edited', updatedAt: after.updatedAt }];
  after.mutationQueue = [{ id: crypto.randomUUID(), providerId: account.id, itemId: item.id, operation: existing ? 'update' : 'create', createdAt: time, attempts: 0 }];
  return { runtime, coordinator, before, after, item };
}
const active = async () => {};

describe('MDBX local durable intent coordinator', () => {
  it('rejects new writes at retained-draft capacity without changing or pruning any recovery record', async () => {
    const f = fixture(); const journal = (await f.coordinator.prepare(f.before, f.after, active))!;
    f.before.mdbx2LocalWrites = Array.from({ length: 32 }, () => ({ ...structuredClone(journal), id: crypto.randomUUID(),
      phase: 'reviewed' as const, observations: [], groups: journal.groups.map(group => ({ ...structuredClone(group), expired: true as const })) }));
    const original = structuredClone(f.before);
    f.runtime.revealObject.mockClear();
    await expect(f.coordinator.prepare(f.before, f.after, active)).rejects.toThrow('查看并删除不再需要的已审阅草稿');
    expect(f.before).toEqual(original); expect(f.runtime.commits).toBe(0); expect(f.runtime.revealObject).not.toHaveBeenCalled();
  });

  it('reads only the selected object, retains unknown JSON lexemes, and commits before projecting', async () => {
    const f = fixture(); const journal = (await f.coordinator.prepare(f.before, f.after, active))!;
    expect(f.runtime.revealObject).toHaveBeenCalledTimes(1); expect(f.runtime.commits).toBe(0);
    const saved = vi.fn(async () => {});
    const items = await f.coordinator.commit(journal, active, saved);
    expect(f.runtime.commits).toBe(1); expect(saved).toHaveBeenCalledTimes(1);
    const native = [...f.runtime.records.values()][0];
    expect(native.payloadJson).toContain('9007199254740993123'); expect(native.payloadJson).toContain('1e-80');
    expect(native.payloadJson).toContain('"empty":null');
    const state = applyLocalWriteProjection(f.before, journal, items);
    expect(state.items[0].title).toBe('Edited'); expect(state.mutationQueue).toEqual([]);
    expect(state.items[0].providerRefs[0].revision).toBe(native.headCommitId);
    expect(f.before.items[0].title).toBe('Original');
  });

  it.each(['reply', 'receipt', 'projection'] as const)('recovers a %s failure without another commit or object', async point => {
    const f = fixture(false); let stored = (await f.coordinator.prepare(f.before, f.after, active))!;
    const initial = JSON.stringify(stored);
    f.runtime.loseReply = point === 'reply';
    const persist = async (row: Mdbx2LocalWrite) => {
      if (point === 'receipt') throw new Error('Injected projection storage abort');
      stored = structuredClone(row);
    };
    if (point === 'projection') await f.coordinator.commit(stored, active, persist);
    else await expect(f.coordinator.commit(stored, active, persist)).rejects.toThrow('Injected');
    expect(f.runtime.records.size).toBe(1); expect(f.runtime.commits).toBe(1);
    const resumed = new Mdbx2LocalWriteCoordinator(f.runtime);
    const items = await resumed.commit(JSON.parse(JSON.stringify(stored)), active, async row => { stored = structuredClone(row); });
    const state = applyLocalWriteProjection(f.before, stored, items);
    expect(state.items[0].title).toBe('Edited'); expect(f.runtime.records.size).toBe(1); expect(f.runtime.commits).toBe(1);
    expect(stored.id).toBe(JSON.parse(initial).id); expect(stored.groups[0].scope).toBe(JSON.parse(initial).groups[0].scope);
  });

  it('rejects another writer after prepare and preserves the original draft', async () => {
    const f = fixture(), journal = (await f.coordinator.prepare(f.before, f.after, active))!;
    const record = [...f.runtime.records.values()][0]; record.title = 'Independent writer'; record.headCommitId = crypto.randomUUID();
    await expect(f.coordinator.commit(journal, active, active)).rejects.toThrow('修订冲突');
    expect(record.title).toBe('Independent writer'); expect(f.runtime.commits).toBe(0);
    expect(journal.items[0].after.title).toBe('Edited'); expect(journal.groups[0].receipt).toBeUndefined();
  });

  it('does not write after lock or accept a different vault identity', async () => {
    const f = fixture(), journal = (await f.coordinator.prepare(f.before, f.after, active))!;
    await expect(f.coordinator.commit(journal, async () => { throw new Error('Locked'); }, active)).rejects.toThrow('Locked');
    f.runtime.vaultStatus.mockResolvedValue({ vaultHandle: handle, vaultId: crypto.randomUUID(), open: true, available: true });
    await expect(f.coordinator.commit(journal, active, active)).rejects.toThrow('尚待确认');
    expect(f.runtime.mutateObjects).not.toHaveBeenCalled();
  });

  it('recovers the original commit but projects a later independent writer', async () => {
    const f = fixture(false), journal = (await f.coordinator.prepare(f.before, f.after, active))!;
    f.runtime.loseReply = true;
    await expect(f.coordinator.commit(journal, active, active)).rejects.toThrow('reply loss');
    const record = [...f.runtime.records.values()][0]; record.title = 'Later writer'; record.headCommitId = crypto.randomUUID();
    const result = await f.coordinator.commit(journal, active, active);
    expect(result[0].title).toBe('Later writer'); expect(f.runtime.commits).toBe(1);
    expect(result[0].providerRefs[0].revision).toBe(record.headCommitId);
  });

  it('obtains the revision before disclosure and does not recapture it after a race', async () => {
    const f = fixture(); const reveal = f.runtime.revealObject.getMockImplementation()!;
    f.runtime.revealObject.mockImplementationOnce(async (...args) => {
      const old = await reveal(...args); [...f.runtime.records.values()][0].headCommitId = crypto.randomUUID(); return old;
    });
    const journal = (await f.coordinator.prepare(f.before, f.after, active))!;
    expect(f.runtime.readWriteRevision).toHaveBeenCalledTimes(1);
    await expect(f.coordinator.commit(journal, active, active)).rejects.toThrow('修订冲突');
    expect(f.runtime.commits).toBe(0);
  });

  it('leaves native data and recovery intent after lock following native commit', async () => {
    const f = fixture(), journal = (await f.coordinator.prepare(f.before, f.after, active))!;
    const guard = async () => { if (f.runtime.commits) throw new Error('Locked'); };
    await expect(f.coordinator.commit(journal, guard, active)).rejects.toThrow('Locked');
    expect(f.runtime.commits).toBe(1);
    const items = await f.coordinator.commit(journal, active, active);
    expect(items[0].title).toBe('Edited'); expect(f.runtime.commits).toBe(1);
  });

  it('does not create a business commit for an unchanged payload', async () => {
    const f = fixture(); f.after.items[0] = { ...f.item, updatedAt: f.after.updatedAt };
    const journal = await f.coordinator.prepare(f.before, f.after, active);
    expect(journal).toBeUndefined(); expect(f.runtime.mutateObjects).not.toHaveBeenCalled();
    expect(f.after.mutationQueue).toEqual([]); expect(f.after.items[0].providerRefs[0].revision).toBe(f.item.providerRefs[0].revision);
  });

  it('freezes input before native I/O yields and preserves compound operation metadata', async () => {
    const f = fixture(); f.after.settings.lockedAutofillItemIds = [f.item.id];
    const preparing = f.coordinator.prepare(f.before, f.after, active);
    f.after.items[0].title = 'Unrelated later draft'; f.after.settings.lockedAutofillItemIds = [];
    const journal = (await preparing)!;
    const items = await f.coordinator.commit(journal, active, active);
    const result = applyLocalWriteProjection(f.before, journal, items);
    expect(result.items[0].title).toBe('Edited'); expect(result.settings.lockedAutofillItemIds).toEqual([f.item.id]);
    const altered = structuredClone(f.before); altered.items[0].notes = 'Another local edit';
    expect(() => assertLocalWriteUnchanged(altered, journal)).toThrow('尚待确认');
  });

  it('retains old pending queues and rejects preparing a replacement intent', async () => {
    const f = fixture(); f.before.mutationQueue = structuredClone(f.after.mutationQueue);
    await expect(f.coordinator.prepare(f.before, f.after, active)).rejects.toThrow('旧版待写');
    expect(f.runtime.mutateObjects).not.toHaveBeenCalled(); expect(f.before.mutationQueue).toEqual(f.after.mutationQueue);
  });

  it('validates journals and refuses mismatched receipts without projection', async () => {
    const f = fixture(), journal = (await f.coordinator.prepare(f.before, f.after, active))!;
    const unsafe = structuredClone(journal); unsafe.fields.push({ key: '__proto__', after: {} });
    expect(() => readMdbx2LocalWrites([unsafe])).toThrow('无效');
    f.runtime.mutateObjects.mockResolvedValue({ operationId: crypto.randomUUID(), changed: true, commitId: crypto.randomUUID(), items: [] });
    await expect(f.coordinator.commit(journal, active, active)).rejects.toThrow('回执不完整');
    expect(journal.groups[0].receipt).toBeUndefined();
  });
});

describe('encrypted extension/native commit boundary', () => {
  it('preserves shared record snapshots across a rejected projection and cold native recovery', async () => {
    let head: StoredHead | null = null, failProjection = false;
    const blocks: Blocks = new Map(), sessions = new MemoryVaultSessionStore(), runtime = new Native();
    const equal = (expected: StoredHead) => { expect(head).toEqual(expected); };
    const records: RecordBackend = {
      blocks: async ids => new Map(ids.filter(id => blocks.has(id)).map(id => [id, structuredClone(blocks.get(id)!)])),
      stage: async (expected, plan) => { equal(expected); for (const [id, value] of plan.puts) blocks.set(id, structuredClone(value)); },
      activate: async (expected, next) => { equal(expected); head = structuredClone(next); },
      checkpointDue: async () => false,
      commit: async (expected, plan) => {
        equal(expected);
        if (failProjection && runtime.commits) { failProjection = false; throw Error('Synthetic projection abort'); }
        for (const id of plan.removes) blocks.delete(id);
        for (const [id, value] of plan.puts) blocks.set(id, structuredClone(value));
        head = structuredClone(plan.head);
      }
    };
    const storage: VaultEnvelopeStorage = { records, read: async () => structuredClone(head),
      write: async next => { head = structuredClone(next); }, clear: async () => { head = null; blocks.clear(); } };
    const service = new SecureVaultService(storage, sessions);
    const unrelated = createLoginItem({ title: 'Unrelated', password: 'synthetic-unrelated', notes: 'retained'.repeat(1000) });
    await service.setup('synthetic record master password', [unrelated]); await service.upsertProvider(account);
    expect((await storage.read())?.version).toBe(2);
    service.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(runtime));
    const original = await service.getItem(unrelated.id);
    const item = createLoginItem({ title: 'Record native', password: 'synthetic-record-secret', providerRefs: [{ providerId: account.id }] });
    failProjection = true;
    await expect(service.upsertItem(item)).rejects.toThrow('Synthetic projection abort');
    expect(await service.getItem(unrelated.id)).toEqual(original);
    await expect(service.getItem(item.id)).rejects.toThrow('尚待确认');
    const pending = await service.readState();
    expect(pending.items.some(row => row.id === item.id)).toBe(false);
    expect(pending.mdbx2LocalWrites).toHaveLength(1);
    expect(runtime.commits).toBe(1);
    await service.lock();
    const reopened = new SecureVaultService(storage, sessions);
    reopened.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(runtime));
    await reopened.unlock('synthetic record master password'); await reopened.recoverMdbx2LocalWrites(account.id);
    await reopened.drainMdbx2LocalWriteAcks();
    expect(await reopened.getItem(unrelated.id)).toEqual(original);
    expect((await reopened.getItem(item.id))?.title).toBe(item.title);
    expect(runtime.commits).toBe(1); expect((await reopened.readState()).mdbx2LocalWrites).toEqual([]);
    await reopened.lock();
  });

  async function serviceFixture() {
    const storage = new MemoryVaultStorage(), sessions = new MemoryVaultSessionStore(), runtime = new Native();
    const service = new SecureVaultService(storage, sessions);
    await service.setup('synthetic native persistence password', []); await service.upsertProvider(account);
    const provider = new Mdbx2Provider(runtime);
    service.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(runtime), (account, state) => provider.syncLocal(account, {
      now: time, localItems: structuredClone(state.items), pendingMutations: structuredClone(state.mutationQueue)
    }));
    const item = createLoginItem({ title: 'Native saved', password: 'synthetic native private password', providerRefs: [{ providerId: account.id }] });
    return { service, storage, sessions, runtime, item };
  }

  async function twoSourceFixture() {
    const f = await serviceFixture(), second = new Native();
    const other = { ...account, id: 'native-z', config: { ...account.config, vaultHandle: folder } };
    await f.service.upsertProvider(other);
    const select = (handle: string) => handle === folder ? second : f.runtime;
    const runtime = {
      vaultStatus: (handle: string) => select(handle).vaultStatus(handle),
      mutateObjects: (...args: Parameters<Native['mutateObjects']>) => select(args[0]).mutateObjects(...args),
      localWriteCapabilities: async (handle: string) => select(handle).localWriteCapabilities(),
      readWriteRevision: async (handle: string) => select(handle).readWriteRevision(),
      commitLocalObjects: (...args: Parameters<Native['commitLocalObjects']>) => select(args[0]).commitLocalObjects(...args),
      acknowledgeLocalWrite: async (handle: string) => select(handle).acknowledgeLocalWrite(),
      revealObject: async (handle: string, id: string) => {
        if (!select(handle).records.has(id)) throw new Mdbx2NativeHostError('object-not-found', 'Synthetic later purge');
        return select(handle).revealObject(handle, id);
      }
    };
    f.service.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(runtime), (account, state) => new Mdbx2Provider(select(String(account.config.vaultHandle))).syncLocal(account, {
      now: time, localItems: structuredClone(state.items), pendingMutations: structuredClone(state.mutationQueue)
    }));
    const saved = await f.service.upsertItem({ ...f.item, providerRefs: [{ providerId: account.id }, { providerId: other.id }] });
    await f.service.drainMdbx2LocalWriteAcks();
    return { ...f, second, other, saved, coordinatorRuntime: runtime };
  }

  it('does not send stop when the versioned stop decision cannot be persisted', async () => {
    const f = await serviceFixture(); f.runtime.rejectWrite = true;
    await expect(f.service.upsertItem(f.item)).rejects.toThrow('Injected');
    const conflict = (await f.service.listProviderConflicts(account.id))[0];
    const inspect = vi.fn(); Object.assign(f.runtime, { inspectLocalObjects: inspect });
    vi.spyOn(f.storage, 'write').mockRejectedValueOnce(new Error('Synthetic stop intent abort'));
    await expect(f.service.resolveProviderConflict(conflict.id, 'stop-recovery')).rejects.toThrow('stop intent abort');
    expect(inspect).not.toHaveBeenCalled();
    const row = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(row.stopRequested).toBeUndefined(); expect(row.version).toBe(1);
  });

  it('persists v3 before stop, retains unknown results, and never replays after cold reopen', async () => {
    const f = await serviceFixture(); f.runtime.rejectWrite = true;
    await expect(f.service.upsertItem(f.item)).rejects.toThrow('Injected');
    const initial = (await f.service.readState()).mdbx2LocalWrites![0];
    const conflict = (await f.service.listProviderConflicts(account.id))[0];
    const inspect = vi.fn(async (_handle: string, scope: string, _mutations: Mdbx2ObjectMutationInput[], _epoch: string, _revision: Mdbx2WriteRevision, stop: boolean) => {
      const envelope = (await f.storage.read())!;
      const { key } = await deriveVaultKey('synthetic native persistence password', envelope.kdf);
      expect((await decryptVaultState(envelope, key)).mdbx2LocalWrites![0]).toMatchObject({ version: 3, stopRequested: true });
      expect(stop).toBe(true);
      return { version: 1 as const, vaultId, scope, outcome: 'unrecorded' as const };
    });
    Object.assign(f.runtime, { inspectLocalObjects: inspect });
    const writes = f.runtime.commitLocalObjects.mock.calls.length;
    const stopFailure = await f.service.resolveProviderConflict(conflict.id, 'stop-recovery').catch(error => error as Error);
    expect(stopFailure).toBeInstanceOf(Error);
    expect((stopFailure as Error).message).toContain('停止决定已保存');
    expect((stopFailure as Error).message).toContain('已提交部分不会撤销');
    expect((stopFailure as Error).message).not.toContain('曾确认缺失');
    const saved = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(saved).toMatchObject({ version: 3, stopRequested: true }); expect(saved.items).toEqual(initial.items);
    expect(() => readMdbx2LocalWrites([{ ...saved, version: 2 }])).toThrow('无效');
    expect(() => readMdbx2LocalWrites([{ ...saved, stopRequested: undefined }])).toThrow('无效');
    await f.service.lock();
    const reopened = new SecureVaultService(f.storage, f.sessions);
    reopened.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(f.runtime));
    await reopened.unlock('synthetic native persistence password');
    inspect.mockImplementation(async (_handle, scope) => ({ version: 1 as const, vaultId, scope, outcome: 'unrecorded' as const }));
    await expect(reopened.recoverMdbx2LocalWrites()).rejects.toThrow('尚待确认');
    expect(f.runtime.commitLocalObjects).toHaveBeenCalledTimes(writes);
    expect(f.runtime.commits).toBe(0);
    expect((await reopened.readState()).mdbx2LocalWrites![0].items).toEqual(initial.items);
    await expect(reopened.resolveProviderConflict(conflict.id, 'discard-draft')).rejects.toThrow();
  });

  it('query returns per-source facts without mutation, projection, acknowledgement or stop intent', async () => {
    const f = await serviceFixture(); f.runtime.loseReply = true;
    await expect(f.service.upsertItem(f.item)).rejects.toThrow('Injected');
    const before = await f.service.readState(), row = before.mdbx2LocalWrites![0];
    const receipt = f.runtime.receipts.get(row.groups[0].scope)!.result;
    const inspect = vi.fn(async () => ({ version: 1 as const, vaultId, scope: row.groups[0].scope, operationId: receipt.operationId, outcome: 'committed' as const, result: receipt }));
    Object.assign(f.runtime, { inspectLocalObjects: inspect });
    const write = vi.spyOn(f.storage, 'write'); write.mockClear();
    const conflict = (await f.service.listProviderConflicts(account.id))[0];
    expect(await f.service.resolveProviderConflict(conflict.id, 'query-recovery')).toEqual([{ providerId: account.id, name: account.name, outcome: 'committed' }]);
    expect(write).not.toHaveBeenCalled(); expect(f.runtime.acknowledgeLocalWrite).not.toHaveBeenCalled();
    expect(await f.service.readState()).toEqual(before); expect(f.runtime.commits).toBe(1);
  });

  it('retains an unavailable first source while stopping another source, including backup and cold retry', async () => {
    const f = await twoSourceFixture(); f.runtime.rejectWrite = true;
    await expect(f.service.upsertItem({ ...f.saved, title: 'Pending two-source edit' })).rejects.toThrow('Injected');
    const pending = (await f.service.readState()).mdbx2LocalWrites![0], conflict = (await f.service.listProviderConflicts(account.id))[0];
    const inspection = vi.fn(async (selected: string, scope: string) => {
      if (selected === handle) throw new Error('Synthetic unavailable source');
      return { version: 1 as const, vaultId, scope, operationId: crypto.randomUUID(), outcome: 'rejected' as const };
    });
    Object.assign(f.coordinatorRuntime, { inspectLocalObjects: inspection });
    const firstWrites = f.runtime.commitLocalObjects.mock.calls.length, secondWrites = f.second.commitLocalObjects.mock.calls.length;
    await expect(f.service.resolveProviderConflict(conflict.id, 'stop-recovery')).rejects.toThrow('尚待确认');
    const retained = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(inspection).toHaveBeenCalledTimes(2);
    expect(retained.groups[0].rejected).toBeUndefined(); expect(retained.groups[1].rejected?.operationId).toBeTruthy();
    expect(retained).toMatchObject({ version: 3, stopRequested: true, items: pending.items, fields: pending.fields });
    const backup = await f.service.exportEncryptedBackup('synthetic portable recovery password');
    const portable = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await portable.restoreEncryptedBackup(backup, 'synthetic portable recovery password');
    expect((await portable.readState()).mdbx2LocalWrites).toEqual([retained]);
    await f.service.lock();
    const reopened = new SecureVaultService(f.storage, f.sessions);
    reopened.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(f.coordinatorRuntime));
    await reopened.unlock('synthetic native persistence password'); inspection.mockClear();
    await expect(reopened.recoverMdbx2LocalWrites()).rejects.toThrow('尚待确认');
    expect(inspection).toHaveBeenCalledTimes(1);
    expect(f.runtime.commitLocalObjects).toHaveBeenCalledTimes(firstWrites);
    expect(f.second.commitLocalObjects).toHaveBeenCalledTimes(secondWrites);
    expect((await reopened.readState()).items).toEqual([f.saved]);
  });

  it('returns a durable native reference, independent of an explicit provider sync', async () => {
    const f = await serviceFixture(); const saved = await f.service.upsertItem(f.item);
    expect(saved.providerRefs[0].remoteId).toBeTruthy(); expect(f.runtime.commits).toBe(1);
    await f.service.drainMdbx2LocalWriteAcks();
    const state = await f.service.readState(); expect(state.mutationQueue).toEqual([]);
    expect(state.mdbx2LocalWrites).toEqual([]); expect(state.schemaVersion).toBe(2);
    await f.service.lock(); await f.service.unlock('synthetic native persistence password');
    expect((await f.service.getItem(saved.id))?.providerRefs).toEqual(saved.providerRefs);
    expect([...f.runtime.records.values()][0].payloadJson).toContain(f.item.password);
  });

  it('retains encrypted native intent after response loss, survives cold service reconstruction and blocks overlapping edits', async () => {
    const f = await serviceFixture(); f.runtime.loseReply = true;
    await expect(f.service.upsertItem(f.item)).rejects.toThrow('Injected reply loss');
    const pending = await f.service.readState();
    expect(pending.items).toEqual([]); expect(pending.schemaVersion).toBe(3); expect(pending.mdbx2LocalWrites).toHaveLength(1);
    expect(JSON.stringify(await f.storage.read())).not.toContain(f.item.password);
    await expect(f.service.upsertItem({ ...f.item, title: 'Different new intent' })).rejects.toThrow('尚待确认');
    await f.service.lock();
    const reopened = new SecureVaultService(f.storage, f.sessions);
    reopened.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(f.runtime));
    await reopened.unlock('synthetic native persistence password');
    await reopened.recoverMdbx2LocalWrites(account.id);
    await reopened.drainMdbx2LocalWriteAcks();
    const restored = await reopened.getItem(f.item.id);
    expect(restored?.title).toBe('Native saved'); expect(f.runtime.commits).toBe(1); expect(f.runtime.records.size).toBe(1);
    expect((await reopened.readState()).schemaVersion).toBe(2);
  });

  it('rejects encrypted intent persistence before touching the native database', async () => {
    const f = await serviceFixture();
    vi.spyOn(f.storage, 'write').mockRejectedValueOnce(new Error('Injected encrypted intent quota'));
    await expect(f.service.upsertItem(f.item)).rejects.toThrow('Injected encrypted intent quota');
    expect(f.runtime.commits).toBe(0); expect(f.runtime.mutateObjects).not.toHaveBeenCalled();
    expect((await f.service.readState()).items).toEqual([]);
  });

  it.each(['reply-loss', 'projection-abort'] as const)('reviews a committed object purged after %s without reviving it or losing the draft', async fault => {
    const f = await serviceFixture(), saved = await f.service.upsertItem(f.item);
    await f.service.drainMdbx2LocalWriteAcks();
    const draft = { ...saved, title: 'Committed draft before later purge' };
    if (fault === 'reply-loss') f.runtime.loseReply = true;
    else {
      const write = f.storage.write.bind(f.storage); let count = 0;
      vi.spyOn(f.storage, 'write').mockImplementation(async (...args) => {
        if (++count === 3) throw new Error('Injected final projection abort');
        return write(...args);
      });
    }
    await expect(f.service.upsertItem(draft)).rejects.toThrow('Injected');
    const pending = (await f.service.readState()).mdbx2LocalWrites![0];
    const receipt = structuredClone(f.runtime.receipts.get(pending.groups[0].scope)!.result);
    expect(f.runtime.commits).toBe(2);
    f.runtime.records.delete(saved.providerRefs[0].remoteId!);
    const reveal = f.runtime.revealObject.getMockImplementation()!;
    f.runtime.revealObject.mockImplementation(async (...args) => {
      if (!f.runtime.records.has(args[1])) throw new Mdbx2NativeHostError('object-not-found', 'Synthetic subsequent purge');
      return reveal(...args);
    });
    await f.service.lock();
    const reopened = new SecureVaultService(f.storage, f.sessions), provider = new Mdbx2Provider(f.runtime);
    reopened.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(f.runtime), (account, state) => provider.syncLocal(account, {
      now: time, localItems: structuredClone(state.items), pendingMutations: structuredClone(state.mutationQueue)
    }));
    await reopened.unlock('synthetic native persistence password');
    await expect(reopened.recoverMdbx2LocalWrites(account.id)).rejects.toThrow('修订冲突');
    await reopened.drainMdbx2LocalWriteAcks();
    const review = (await reopened.readState()).mdbx2LocalWrites![0];
    expect(review.phase).toBe('needs-review'); expect(review.items).toEqual(pending.items);
    expect(review.groups[0].receipt).toMatchObject(receipt); expect(review.groups[0].rejected).toBeUndefined();
    expect(review.observations).toEqual([{ providerId: account.id, itemId: saved.id }]);
    expect(f.runtime.commits).toBe(2); expect(f.runtime.records.size).toBe(0);
    await expect(reopened.getItem(saved.id)).rejects.toThrow('尚待确认');
    await expect(reopened.assertNoMdbx2LocalWrite(account.id)).rejects.toThrow('尚待确认');
    const conflict = (await reopened.listProviderConflicts(account.id))[0];
    await reopened.resolveProviderConflict(conflict.id, 'review-project');
    await reopened.assertNoMdbx2LocalWrite(account.id);
    expect(await reopened.getItem(saved.id)).toBeUndefined();
    expect(await reopened.resolveProviderConflict(conflict.id, 'inspect-draft')).toEqual(pending.items.map(row => row.after));
    await reopened.recoverMdbx2LocalWrites(account.id);
    expect(f.runtime.commits).toBe(2); expect(f.runtime.records.size).toBe(0);
    const other = await reopened.upsertItem(createLoginItem({ title: 'Fresh unrelated save', providerRefs: [{ providerId: account.id }] }));
    expect((await reopened.getItem(other.id))?.title).toBe(other.title);
    expect((await reopened.readState()).mdbx2LocalWrites![0].items).toEqual(pending.items);
    expect(f.runtime.commits).toBe(3);
  });

  it.each(['io-failed', 'vault-locked', 'vault-corrupt', 'unsupported-object', 'plain-not-found', 'wrong-vault'])('keeps committed recovery pending for %s instead of inferring a purge', async fault => {
    const f = await serviceFixture(); f.runtime.loseReply = true;
    await expect(f.service.upsertItem(f.item)).rejects.toThrow('Injected');
    const pending = (await f.service.readState()).mdbx2LocalWrites![0];
    if (fault === 'wrong-vault') f.runtime.vaultStatus.mockImplementation(async selected => ({ vaultHandle: selected, vaultId: folder, open: true, available: true }));
    else f.runtime.revealObject.mockRejectedValue(fault === 'plain-not-found' ? new Error('object-not-found') : new Mdbx2NativeHostError(fault, 'Synthetic current read failure'));
    await expect(f.service.recoverMdbx2LocalWrites(account.id)).rejects.toThrow();
    const retained = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(retained.phase).toBeUndefined(); expect(retained.observations).toBeUndefined(); expect(retained.items).toEqual(pending.items);
    expect(f.runtime.commits).toBe(1); expect(f.runtime.records.size).toBe(1);
    expect(f.runtime.acknowledgeLocalWrite).not.toHaveBeenCalled();
    expect(await f.service.listProviderConflicts(account.id)).toEqual([expect.objectContaining({ nativePending: true, nativeReview: true })]);
    await expect(f.service.assertNoMdbx2LocalWrite(account.id)).rejects.toThrow('尚待确认');
  });

  it('still requires review if a terminal object reappears after recording its earlier absence', async () => {
    const f = await serviceFixture(); f.runtime.loseReply = true;
    await expect(f.service.upsertItem(f.item)).rejects.toThrow('Injected');
    const record = structuredClone([...f.runtime.records.values()][0]); f.runtime.records.clear();
    f.runtime.revealObject.mockRejectedValueOnce(new Mdbx2NativeHostError('object-not-found', 'Synthetic later purge'))
      .mockRejectedValueOnce(new Mdbx2NativeHostError('io-failed', 'Synthetic observation interruption'));
    await expect(f.service.recoverMdbx2LocalWrites()).rejects.toThrow('Synthetic observation');
    const retained = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(retained.version).toBe(2); expect(retained.phase).toBeUndefined(); expect(retained.terminalMissing).toHaveLength(1);
    f.runtime.records.set(record.objectId, { ...record, title: 'Later independent content', headCommitId: crypto.randomUUID() });
    await f.service.lock(); const reopened = new SecureVaultService(f.storage, f.sessions);
    reopened.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(f.runtime));
    await reopened.unlock('synthetic native persistence password');
    await expect(reopened.recoverMdbx2LocalWrites()).rejects.toThrow('修订冲突');
    const review = (await reopened.readState()).mdbx2LocalWrites![0];
    expect(review.phase).toBe('needs-review'); expect(review.items).toEqual(retained.items);
    expect(review.observations![0].current?.title).toBe('Later independent content'); expect(f.runtime.commits).toBe(1);
  });

  it('reviews a missing committed source while retaining the other committed source and the entire multi-source draft', async () => {
    const f = await twoSourceFixture();
    const write = f.storage.write.bind(f.storage); let count = 0;
    vi.spyOn(f.storage, 'write').mockImplementation(async (...args) => {
      if (++count === 4) throw new Error('Injected multi-source projection abort');
      return write(...args);
    });
    await expect(f.service.upsertItem({ ...f.saved, title: 'Committed to both sources' })).rejects.toThrow('Injected');
    const pending = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(pending.groups.every(group => group.receipt)).toBe(true);
    f.runtime.records.delete(f.saved.providerRefs.find(ref => ref.providerId === account.id)!.remoteId!);
    const otherRecords = structuredClone(f.second.records);
    await expect(f.service.recoverMdbx2LocalWrites()).rejects.toThrow('修订冲突');
    const review = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(review.phase).toBe('needs-review'); expect(review.items).toEqual(pending.items);
    expect(review.observations?.find(row => row.providerId === account.id)?.current).toBeUndefined();
    expect(review.observations?.find(row => row.providerId === f.other.id)?.current?.title).toBe('Committed to both sources');
    expect(review.groups.map(group => group.receipt)).toEqual(pending.groups.map(group => group.receipt));
    const conflict = (await f.service.listProviderConflicts(f.other.id))[0];
    await f.service.resolveProviderConflict(conflict.id, 'review-project');
    await f.service.assertNoMdbx2LocalWrite(account.id); await f.service.assertNoMdbx2LocalWrite(f.other.id);
    const current = (await f.service.readState()).items.find(item => item.id === f.saved.id)!;
    expect(current.title).toBe('Committed to both sources'); expect(current.providerRefs.map(ref => ref.providerId)).toEqual([f.other.id]);
    expect((await f.service.readState()).mdbx2LocalWrites![0].items).toEqual(pending.items);
    expect(f.runtime.records.size).toBe(0); expect(f.second.records).toEqual(otherRecords);
    expect(f.runtime.commits).toBe(2); expect(f.second.commits).toBe(2);
  });

  it.each([false, true])('does not replay an unknown destructive group after a committed source disappears (other group already committed=%s)', async alreadyCommitted => {
    const f = await twoSourceFixture();
    if (alreadyCommitted) f.second.loseReply = true;
    else f.second.commitLocalObjects.mockRejectedValueOnce(new Error('Injected before second source execution'));
    await expect(f.service.deleteItem(f.saved.id)).rejects.toThrow('Injected');
    const pending = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(pending.groups[0].receipt).toBeDefined(); expect(pending.groups[1].receipt).toBeUndefined();
    expect(pending.groups[1].entries[0].mutation.kind).toBe('delete');
    const removedId = f.saved.providerRefs.find(ref => ref.providerId === account.id)!.remoteId!;
    const removed = structuredClone(f.runtime.records.get(removedId)!);
    f.runtime.records.delete(removedId);
    const otherRecords = structuredClone(f.second.records), calls = f.second.commitLocalObjects.mock.calls.length;
    f.runtime.acknowledgeLocalWrite.mockClear(); f.second.acknowledgeLocalWrite.mockClear();
    // Restore a valid encrypted journal with the unknown deletion listed first.
    // Ordering and cold reconstruction must not make it safe to execute.
    const backupPassword = 'Synthetic multi-source recovery backup';
    const backup = await f.service.exportEncryptedBackup(backupPassword);
    const { key } = await deriveVaultKey(backupPassword, backup.envelope.kdf);
    const restored = await decryptVaultState(backup.envelope, key);
    restored.mdbx2LocalWrites![0].groups.reverse();
    backup.envelope = await encryptVaultState(restored, key, backup.envelope.kdf);
    await f.service.restoreEncryptedBackup(backup, backupPassword, { replaceExisting: true, currentPassword: 'synthetic native persistence password' });
    const write = f.storage.write.bind(f.storage); let writes = 0;
    vi.spyOn(f.storage, 'write').mockImplementation(async (...args) => {
      if (++writes === 2) throw new Error('Injected missing-fact persistence abort');
      return write(...args);
    });
    await expect(f.service.recoverMdbx2LocalWrites()).rejects.toThrow('Injected missing-fact');
    expect(f.second.commitLocalObjects).toHaveBeenCalledTimes(calls);
    for (let retry = 0; retry < 2; retry++) {
      await f.service.lock(); await f.service.unlock(backupPassword);
      await expect(f.service.recoverMdbx2LocalWrites()).rejects.toThrow('其他来源的旧操作尚待确认');
    }
    const retained = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(retained.phase).toBeUndefined(); expect(retained.items).toEqual(pending.items);
    expect(retained.groups[0]).toEqual(pending.groups[1]);
    expect(f.second.commitLocalObjects).toHaveBeenCalledTimes(calls);
    expect(f.second.records).toEqual(otherRecords); expect(f.second.commits).toBe(alreadyCommitted ? 2 : 1);
    expect(f.runtime.commits).toBe(2); expect(f.runtime.records.size).toBe(0);
    expect(f.runtime.acknowledgeLocalWrite).not.toHaveBeenCalled(); expect(f.second.acknowledgeLocalWrite).not.toHaveBeenCalled();
    await expect(f.service.assertNoMdbx2LocalWrite(f.other.id)).rejects.toThrow('尚待确认');
    expect(retained.version).toBe(2);
    expect(retained.terminalMissing).toEqual([{ providerId: account.id, itemId: f.saved.id }]);
    expect(() => readMdbx2LocalWrites([{ ...retained, version: 1 }])).toThrow('无效');
    expect(() => readMdbx2LocalWrites([{ ...retained, terminalMissing: [{ providerId: 'unknown', itemId: f.saved.id }] }])).toThrow('无效');
    expect(() => readMdbx2LocalWrites([{ ...retained, terminalMissing: [{ providerId: f.other.id, itemId: f.saved.id }] }])).toThrow('无效');
    f.runtime.records.set(removedId, { ...removed, title: 'Independent recreation after stop', deleted: false, headCommitId: crypto.randomUUID() });
    await f.service.lock();
    const reopened = new SecureVaultService(f.storage, f.sessions);
    reopened.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(f.coordinatorRuntime));
    await reopened.unlock(backupPassword);
    await expect(reopened.recoverMdbx2LocalWrites()).rejects.toThrow('其他来源的旧操作尚待确认');
    expect(f.second.commitLocalObjects).toHaveBeenCalledTimes(calls); expect(f.second.records).toEqual(otherRecords);
    const afterRecreation = (await reopened.readState()).mdbx2LocalWrites![0];
    expect(afterRecreation.items).toEqual(pending.items); expect(afterRecreation.terminalMissing).toEqual(retained.terminalMissing);
  });

  it.each(['object-not-found', 'io-failed'])('keeps the rejected outcome distinct when the current object read returns %s', async code => {
    const f = await serviceFixture(), saved = await f.service.upsertItem(f.item);
    await f.service.drainMdbx2LocalWriteAcks(); f.runtime.acknowledgeLocalWrite.mockClear();
    const commit = f.runtime.commitLocalObjects.getMockImplementation()!;
    f.runtime.commitLocalObjects.mockImplementationOnce(async (...args) => {
      f.runtime.records.delete(saved.providerRefs[0].remoteId!);
      f.runtime.revealObject.mockRejectedValue(new Mdbx2NativeHostError(code, 'Synthetic read after rejected CAS'));
      return commit(...args);
    });
    await expect(f.service.upsertItem({ ...saved, title: 'Rejected retained draft' })).rejects.toThrow(code === 'object-not-found' ? '修订冲突' : 'Synthetic read');
    const journal = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(journal.groups[0].rejected).toBeDefined(); expect(journal.groups[0].receipt).toBeUndefined();
    expect(journal.items[0].after.title).toBe('Rejected retained draft');
    expect(f.runtime.commits).toBe(1); expect(f.runtime.records.size).toBe(0);
    if (code === 'io-failed') {
      expect(journal.phase).toBeUndefined(); expect(f.runtime.acknowledgeLocalWrite).not.toHaveBeenCalled();
      return;
    }
    expect(journal.phase).toBe('needs-review'); expect(journal.observations).toEqual([{ providerId: account.id, itemId: saved.id }]);
    const conflict = (await f.service.listProviderConflicts(account.id))[0];
    await f.service.resolveProviderConflict(conflict.id, 'review-project');
    await f.service.assertNoMdbx2LocalWrite(account.id); expect(await f.service.getItem(saved.id)).toBeUndefined();
    expect((await f.service.readState()).mdbx2LocalWrites![0].items).toEqual(journal.items);
    expect(f.runtime.commits).toBe(1); expect(f.runtime.records.size).toBe(0);
  });

  it('does not start the other deletion after a rejected source is confirmed missing', async () => {
    const f = await twoSourceFixture(), commit = f.runtime.commitLocalObjects.getMockImplementation()!;
    f.runtime.commitLocalObjects.mockImplementationOnce(async (...args) => {
      f.runtime.records.delete(f.saved.providerRefs.find(ref => ref.providerId === account.id)!.remoteId!);
      return commit(...args);
    });
    const otherRecords = structuredClone(f.second.records), calls = f.second.commitLocalObjects.mock.calls.length;
    await expect(f.service.deleteItem(f.saved.id)).rejects.toThrow('其他来源的旧操作尚待确认');
    const journal = (await f.service.readState()).mdbx2LocalWrites![0];
    expect(journal.groups[0].rejected).toBeDefined(); expect(journal.groups[1].rejected).toBeUndefined();
    expect(journal.groups[1].receipt).toBeUndefined(); expect(journal.phase).toBeUndefined();
    await expect(f.service.recoverMdbx2LocalWrites()).rejects.toThrow('其他来源的旧操作尚待确认');
    expect(f.second.commitLocalObjects).toHaveBeenCalledTimes(calls); expect(f.second.records).toEqual(otherRecords);
    expect(f.runtime.commits).toBe(1); expect(f.second.commits).toBe(1);
  });

  it('persists a final projection and ACK together and retries a lost ACK after restart', async () => {
    const f = await serviceFixture();
    f.runtime.acknowledgeLocalWrite.mockRejectedValue(new Error('ACK reply lost'));
    const saved = await f.service.upsertItem(f.item);
    const state = await f.service.readState();
    expect(state.mdbx2LocalWrites).toEqual([]); expect(state.mdbx2LocalWriteAcks).toHaveLength(1);
    expect(state.items[0].providerRefs[0].remoteId).toBe(saved.providerRefs[0].remoteId); expect(state.schemaVersion).toBe(3);
    f.runtime.acknowledgeLocalWrite.mockResolvedValue();
    await f.service.lock(); const reopened = new SecureVaultService(f.storage, f.sessions);
    reopened.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(f.runtime));
    await reopened.unlock('synthetic native persistence password'); await reopened.recoverMdbx2LocalWrites(account.id);
    await reopened.drainMdbx2LocalWriteAcks();
    expect((await reopened.readState()).mdbx2LocalWriteAcks).toEqual([]); expect(f.runtime.commits).toBe(1);
  });

  it('retains a rejected draft until whole-project review and lets the user save a fresh intent from current data', async () => {
    const f = await serviceFixture(); const saved = await f.service.upsertItem(f.item);
    const commit = f.runtime.commitLocalObjects.getMockImplementation()!;
    f.runtime.commitLocalObjects.mockImplementationOnce(async (...args) => {
      const record = [...f.runtime.records.values()][0]; record.title = 'Independent writer'; record.headCommitId = crypto.randomUUID();
      return commit(...args);
    });
    await expect(f.service.upsertItem({ ...saved, title: 'User retained draft' })).rejects.toThrow('修订冲突');
    const conflicts = await f.service.listProviderConflicts(account.id);
    expect(conflicts).toHaveLength(1); expect(conflicts[0].local?.title).toBe('User retained draft'); expect(conflicts[0].nativeReview).toBe(true);
    const pending = await f.service.readState(); expect(pending.mdbx2LocalWrites?.[0].phase).toBe('needs-review');
    expect(pending.mdbx2LocalWrites?.[0].observations?.[0].current?.title).toBe('Independent writer');
    await expect(f.service.resolveProviderConflict(conflicts[0].id, 'keep-local')).rejects.toThrow();
    await expect(f.service.resolveProviderConflict(conflicts[0].id, 'discard-draft')).rejects.toThrow();
    expect(await f.service.resolveProviderConflict(conflicts[0].id, 'inspect-draft')).toEqual([pending.mdbx2LocalWrites![0].items[0].after]);
    await expect(f.service.getItem(saved.id)).rejects.toThrow('尚待确认');
    await f.service.resolveProviderConflict(conflicts[0].id, 'review-project');
    const current = await f.service.getItem(saved.id);
    expect(current?.title).toBe('Independent writer');
    f.runtime.acknowledgeLocalWrite.mockRejectedValue(new Error('Keep durable ACK for later retry'));
    await f.service.upsertItem({ ...current!, title: 'User retained draft' });
    expect((await f.service.getItem(saved.id))?.title).toBe('User retained draft');
    expect((await f.service.listProviderConflicts(account.id))[0].nativeReviewed).toBe(true);
    expect((await f.service.readState()).mdbx2LocalWrites?.[0].items[0].after.title).toBe('User retained draft');
    await f.service.lock();
    await expect(f.service.resolveProviderConflict(conflicts[0].id, 'inspect-draft')).rejects.toThrow();
    await expect(f.service.resolveProviderConflict(conflicts[0].id, 'discard-draft')).rejects.toThrow();
    await f.service.unlock('synthetic native persistence password');
    const beforeDiscard = await f.service.readState(), nativeBeforeDiscard = structuredClone(f.runtime.records);
    expect(beforeDiscard.mdbx2LocalWriteAcks?.length).toBeGreaterThan(0);
    await f.service.resolveProviderConflict(conflicts[0].id, 'discard-draft');
    expect((await f.service.readState()).mdbx2LocalWriteAcks).toEqual(beforeDiscard.mdbx2LocalWriteAcks);
    expect(f.runtime.records).toEqual(nativeBeforeDiscard);
    expect(await f.service.listProviderConflicts(account.id)).toEqual([]);
    expect((await f.service.getItem(saved.id))?.title).toBe('User retained draft');
  });

  it('archives partial native success without publishing unrelated local drafts, grants or queues', async () => {
    const f = await serviceFixture();
    const other = { ...account, id: 'native-z', config: { ...account.config, vaultHandle: folder } };
    await f.service.upsertProvider(other);
    const first = createLoginItem({ title: 'Native A', providerRefs: [{ providerId: account.id }] });
    const second = createLoginItem({ title: 'Native B rejected', providerRefs: [{ providerId: other.id }] });
    const local = createLoginItem({ title: 'Uncommitted local draft', providerRefs: [] });
    await expect(f.service.importItems([first, second, local])).rejects.toThrow('修订冲突');
    const state = await f.service.readState(), review = state.mdbx2LocalWrites![0];
    expect(review.phase).toBe('needs-review'); expect(review.items).toHaveLength(3);
    expect(state.items.some(item => item.id === local.id || item.id === second.id)).toBe(false);
    expect(state.items.find(item => item.id === first.id)?.title).toBe(first.title);
    expect(state.mutationQueue).toEqual([]); expect(state.schemaVersion).toBe(3);
    expect(f.runtime.commits).toBe(1);
    const independent = await f.service.upsertItem(createLoginItem({ title: 'Unrelated edit', providerRefs: [{ providerId: account.id }] }));
    expect(independent.providerRefs[0].remoteId).toBeTruthy();
    await f.service.recoverMdbx2LocalWrites(); expect(f.runtime.commits).toBe(2);
    expect(await f.service.hasMdbx2LocalWriteForItems([second.id])).toBe(true);
    const backup = await f.service.exportEncryptedBackup('synthetic review backup');
    const restored = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await restored.restoreEncryptedBackup(backup, 'synthetic review backup');
    expect((await restored.readState()).mdbx2LocalWrites).toEqual((await f.service.readState()).mdbx2LocalWrites);
  });

  it.each([{ abortArchive: false, purge: false }, { abortArchive: true, purge: false }, { abortArchive: false, purge: true }])('preserves the whole owner-removal draft and never misreports not-staged ($abortArchive / purge=$purge)', async ({ abortArchive, purge }) => {
    const f = await serviceFixture(), projectId = crypto.randomUUID(), groupId = crypto.randomUUID();
    const originals = [0, 1].map(index => ({ ...createLoginItem({ title: 'Whole project', password: `secret ${index}`, uris: ['https://synthetic.example.test'], providerRefs: [{ providerId: account.id }] }),
      passwordGroupId: projectId, customFields: [{ name: PROJECT_CREDENTIAL_FIELD, protected: true, value: JSON.stringify({ version: 1, projectId, groupId,
        passwordId: crypto.randomUUID(), label: 'Account', primary: true, groupOrder: 0, passwordOrder: index }) }] }));
    const saved = await f.service.savePasswordGroup(originals, {}); await f.service.drainMdbx2LocalWriteAcks();
    const firstNative = structuredClone(f.runtime.records.get(saved[0].providerRefs[0].remoteId!)!);
    const input = { operationId: crypto.randomUUID(), items: saved, expected: Object.fromEntries(saved.map(item => [item.id, item.updatedAt])),
      removedItemIds: [saved[0].id], allowLockedAutofill: true };
    const nativeCommit = f.runtime.commitLocalObjects.getMockImplementation()!;
    f.runtime.commitLocalObjects.mockImplementationOnce(async (...args) => {
      const retained = f.runtime.records.get(saved[1].providerRefs[0].remoteId!)!;
      if (purge) {
        f.runtime.records.delete(retained.objectId);
        const reveal = f.runtime.revealObject.getMockImplementation()!;
        f.runtime.revealObject.mockImplementation(async (...args) => {
          if (!f.runtime.records.has(args[1])) throw new Mdbx2NativeHostError('object-not-found', 'Synthetic member purge before CAS');
          return reveal(...args);
        });
      } else { retained.title = 'Independent change'; retained.headCommitId = crypto.randomUUID(); }
      return nativeCommit(...args);
    });
    if (abortArchive) {
      const write = f.storage.write.bind(f.storage); let calls = 0;
      vi.spyOn(f.storage, 'write').mockImplementation(async (...args) => {
        if (++calls === 3) throw new Error('Injected review archive abort');
        return write(...args);
      });
    }
    const runner = { resume: vi.fn(async () => { throw new Error('Must not delete'); }) };
    const workflow = new PasswordProjectRemovalWorkflow(f.service, runner, { restore: vi.fn() }, new ProviderOperationQueue());
    const result = await workflow.stage(input).catch(error => error);
    expect(result.code, String(result)).not.toBe('password-project-removal-not-staged');
    expect(await f.service.readPasswordProjectRemovals()).toEqual([]); expect(runner.resume).not.toHaveBeenCalled();
    expect(f.runtime.records.get(firstNative.objectId)).toEqual(firstNative);
    expect((await f.service.readState()).settings.lockedAutofillItemIds || []).toEqual([]);
    if (abortArchive) {
      await f.service.lock();
      const reopened = new SecureVaultService(f.storage, f.sessions);
      reopened.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(f.runtime));
      await reopened.unlock('synthetic native persistence password');
      await expect(reopened.recoverMdbx2LocalWrites(account.id)).rejects.toThrow('修订冲突');
      expect((await reopened.readState()).mdbx2LocalWrites?.[0].phase).toBe('needs-review');
    }
    const state = await f.service.readState(), journal = state.mdbx2LocalWrites![0];
    expect(journal.phase).toBe('needs-review');
    expect(journal.fields.some(field => field.key === 'passwordProjectRemovals')).toBe(true);
    expect(await f.service.hasMdbx2LocalWriteForItems([saved[0].id])).toBe(true);
    expect(f.runtime.records.get(firstNative.objectId)?.deleted).toBe(false);
  });

  it('a slow ACK cannot block another native save, and ACK cleanup failure cannot undo business success', async () => {
    const f = await serviceFixture();
    let release!: () => void, entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    f.runtime.acknowledgeLocalWrite.mockImplementationOnce(async () => { entered(); await held; });
    const first = await f.service.upsertItem(f.item);
    await started;
    try {
      const other = { ...account, id: 'other-native' };
      await f.service.upsertProvider(other);
      const second = await f.service.upsertItem(createLoginItem({ title: 'Other source', providerRefs: [{ providerId: other.id }] }));
      expect(second.providerRefs[0].remoteId).toBeTruthy(); expect(f.runtime.commits).toBe(2);
      expect((await f.service.readState()).mdbx2LocalWriteAcks).toHaveLength(2);
      vi.spyOn(f.storage, 'write').mockRejectedValueOnce(new Error('ACK cleanup quota'));
    } finally { release(); }
    await f.service.drainMdbx2LocalWriteAcks();
    expect((await f.service.readState()).mdbx2LocalWriteAcks).toHaveLength(2);
    expect((await f.service.getItem(first.id))?.title).toBe(first.title);
    await f.service.drainMdbx2LocalWriteAcks();
    expect((await f.service.readState()).mdbx2LocalWriteAcks).toEqual([]);
    expect(f.runtime.commits).toBe(2);
  });

  it('bounds ACK work, merges its durable cleanup, and resumes remaining acknowledgements', async () => {
    const f = await serviceFixture();
    f.runtime.acknowledgeLocalWrite.mockRejectedValue(new Error('offline'));
    for (let i = 0; i < 10; i++) await f.service.upsertItem(createLoginItem({ title: `Pending ${i}`, providerRefs: [{ providerId: account.id }] }));
    await f.service.drainMdbx2LocalWriteAcks();
    expect((await f.service.readState()).mdbx2LocalWriteAcks).toHaveLength(10);
    f.runtime.acknowledgeLocalWrite.mockClear().mockResolvedValue();
    const writes = vi.spyOn(f.storage, 'write');
    await f.service.drainMdbx2LocalWriteAcks();
    expect(f.runtime.acknowledgeLocalWrite).toHaveBeenCalledTimes(8); expect(writes).toHaveBeenCalledTimes(1);
    expect((await f.service.readState()).mdbx2LocalWriteAcks).toHaveLength(2);
    await f.service.drainMdbx2LocalWriteAcks();
    expect((await f.service.readState()).mdbx2LocalWriteAcks).toEqual([]);
  });

  it('drains a legacy queue locally once and never scans the whole source for subsequent edits', async () => {
    const storage = new MemoryVaultStorage(), sessions = new MemoryVaultSessionStore(), runtime = new Native();
    const service = new SecureVaultService(storage, sessions);
    await service.setup('synthetic legacy migration password', []); await service.upsertProvider(account);
    const item = createLoginItem({ title: 'Old queued draft', password: 'synthetic old secret', providerRefs: [{ providerId: account.id }] });
    await service.upsertItem(item); expect((await service.readState()).mutationQueue).toHaveLength(1);
    const provider = new Mdbx2Provider(runtime);
    service.bindMdbx2LocalWriter(new Mdbx2LocalWriteCoordinator(runtime), (account, state) => provider.syncLocal(account, {
      now: time, localItems: structuredClone(state.items), pendingMutations: structuredClone(state.mutationQueue)
    }));
    const saved = await service.upsertItem({ ...item, title: 'New edit after migration' });
    expect(runtime.records.size).toBe(1); expect(runtime.commits).toBe(2); expect(saved.providerRefs[0].remoteId).toBeTruthy();
    expect((await service.readState()).mutationQueue).toEqual([]);
    const scans = runtime.listObjects.mock.calls.length;
    await service.upsertItem({ ...saved, title: 'Second clean edit' });
    expect(runtime.listObjects.mock.calls.length).toBe(scans); expect(runtime.commits).toBe(3);
  });

  it('fences both independent journals until each has completed and preserves native intent on portable restore', async () => {
    const f = await serviceFixture(); f.runtime.loseReply = true;
    await expect(f.service.upsertItem(f.item)).rejects.toThrow('Injected');
    const sessionId = (await f.service.passkeySessionId())!, prefs = await f.service.nearbySessionPreferences(sessionId);
    const state = await f.service.readState();
    const receive: NearbyReceiveState = { version: 1, replicaStorageId: prefs.replicaStorageId, providerId: prefs.localProviderId, scope: 'test',
      peerId: 'test-peer', pairId: 'test-pair', sourceHash: 'a'.repeat(64), phase: 'staging', count: 0,
      records: [], applied: [], revisionBefore: '1', retained: false };
    await f.service.nearbyReceiveState(sessionId, { epoch: prefs.epoch, next: receive });
    state.nearbyReceiveStates = [receive]; state.schemaVersion = requiredVaultSchema(state);
    expect(migrateVaultState(state).schemaVersion).toBe(3);
    const nativeDone = structuredClone(state); nativeDone.mdbx2LocalWrites = [];
    nativeDone.schemaVersion = requiredVaultSchema(nativeDone); expect(migrateVaultState(nativeDone).schemaVersion).toBe(3);
    const nearbyDone = structuredClone(state); nearbyDone.nearbyReceiveStates = [];
    nearbyDone.schemaVersion = requiredVaultSchema(nearbyDone); expect(migrateVaultState(nearbyDone).schemaVersion).toBe(3);
    nearbyDone.mdbx2LocalWrites = []; nearbyDone.schemaVersion = requiredVaultSchema(nearbyDone);
    expect(migrateVaultState(nearbyDone).schemaVersion).toBe(2);
    expect(() => migrateVaultState({ ...state, schemaVersion: 2 })).toThrow('fence');
    const backup = await f.service.exportEncryptedBackup('synthetic backup password'), original = JSON.stringify(backup);
    const portable = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await portable.restoreEncryptedBackup(backup, 'synthetic backup password');
    const restored = await portable.readState();
    expect(restored.schemaVersion).toBe(3); expect(restored.mdbx2LocalWrites).toEqual(state.mdbx2LocalWrites);
    expect(restored.nearbyReceiveStates).toBeUndefined(); expect(JSON.stringify(backup)).toBe(original);
    await f.service.nearbyReceiveState(sessionId, { epoch: prefs.epoch });
    expect((await f.service.readState()).schemaVersion).toBe(3);
    await f.service.nearbyReceiveState(sessionId, { epoch: prefs.epoch, next: receive });
    await f.service.recoverMdbx2LocalWrites(account.id);
    await f.service.drainMdbx2LocalWriteAcks();
    expect((await f.service.readState()).schemaVersion).toBe(3);
    await f.service.nearbyReceiveState(sessionId, { epoch: prefs.epoch });
    expect((await f.service.readState()).schemaVersion).toBe(2);
  });
});
