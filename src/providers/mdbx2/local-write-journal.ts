import type { PendingMutation, ProviderAccount, VaultItem, VaultState } from '../../core/model';
import { sameProviderBinding } from '../../core/provider';
import { readPasswordProjectRemovalJournal } from '../../core/password-project-removal-journal';
import type { Mdbx2ObjectBatchResult, Mdbx2ObjectMutationInput, Mdbx2WriteRevision } from './native-contract';

export interface Mdbx2LocalWriteAck { providerId: string; handle: string; vaultId: string; epoch: string; scope: string; operationId: string }
export function readMdbx2LocalWriteAcks(value: unknown): Mdbx2LocalWriteAck[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 3200 || value.some(r => !r || typeof r.providerId !== 'string'
    || ![r.handle, r.vaultId, r.epoch, r.operationId].every(v => typeof v === 'string' && uuid.test(v))
    || typeof r.scope !== 'string' || !digest.test(r.scope))) throw new Error('MDBX 保存确认记录无效，原始数据已保留。');
  return value;
}

/** Encrypted extension intent. This does not change the MDBX disk format. */
export interface Mdbx2LocalWrite {
  version: 1 | 2 | 3;
  /** Persisted before any stop RPC. Version 1/2 readers MUST reject version 3. */
  stopRequested?: true;
  id: string;
  phase?: 'needs-review' | 'reviewed';
  supersedes?: string[];
  observations?: { providerId: string; itemId: string; current?: VaultItem }[];
  reviewItemIds?: string[];
  /** Version 2 fences older readers that cannot preserve this stop decision. */
  terminalMissing?: { providerId: string; itemId: string }[];
  createdAt: string;
  items: { before?: VaultItem; after: VaultItem }[];
  queueBefore: PendingMutation[];
  queueAfter: PendingMutation[];
  /** Additional changes made by the same compound operation (for example its
   * removal journal). Unrelated edits may proceed only if these fields match. */
  fields: { key: string; before?: unknown; after?: unknown }[];
  groups: {
    account: ProviderAccount;
    vaultId: string;
    scope: string;
    entries: { itemId: string; remoteId?: string; mutation: Mdbx2ObjectMutationInput }[];
    receipt?: Mdbx2ObjectBatchResult;
    local?: { method: 'object.localBatch'; version: 1; epoch: string; revision: Mdbx2WriteRevision };
    rejected?: { operationId: string };
    expired?: true;
  }[];
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const excludedFields = new Set(['magic', 'schemaVersion', 'items', 'mutationQueue', 'mdbx2LocalWrites', 'mdbx2LocalWriteAcks', 'updatedAt']);
// Only actual persisted state fields can be patched. Never accept prototype keys.
const patchFields = new Set(['settings', 'providers', 'providerConflicts', 'providerMutationReceipts',
  'passwordProjectRemovals', 'mdbx2Restores', 'mdbx2RestoreBatches', 'mdbx2MoveFinalizations',
  'localItemAttachments', 'localTransfers', 'sourceRecords', 'providerDiagnostics']);
export const sameLocalWriteValue = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function localWriteFields(before: VaultState, after: VaultState): Mdbx2LocalWrite['fields'] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => !excludedFields.has(key))
    .flatMap(key => {
      const old = (before as unknown as Record<string, unknown>)[key];
      const next = (after as unknown as Record<string, unknown>)[key];
      if (sameLocalWriteValue(old, next)) return [];
      if (!patchFields.has(key)) throw new Error('此复合操作尚不能与 MDBX 原生写入同时提交，原始数据保持不变。');
      return [{ key, before: old, after: next }];
    });
}

export function readMdbx2LocalWrites(value: unknown): Mdbx2LocalWrite[] {
  if (value === undefined) return [];
  const fail = (): never => { throw new Error('MDBX 本地写入恢复记录无效，已保留原始数据。'); };
  if (!Array.isArray(value) || value.length > 32 || new TextEncoder().encode(JSON.stringify(value)).length > 16 * 1024 * 1024) fail();
  const operationIds = new Set<string>();
  const rows = value as Mdbx2LocalWrite[];
  for (const row of rows) {
    if (!row || ![1, 2, 3].includes(row.version) || !uuid.test(row.id) || operationIds.has(row.id) || !Number.isFinite(Date.parse(row.createdAt))
      || !Array.isArray(row.items) || !row.items.length || row.items.length > 500
      || !Array.isArray(row.queueBefore) || !Array.isArray(row.queueAfter) || !Array.isArray(row.fields)
      || row.fields.length > patchFields.size || !Array.isArray(row.groups) || !row.groups.length || row.groups.length > 100) fail();
    operationIds.add(row.id);
    if (row.version === 3 ? row.stopRequested !== true : row.stopRequested !== undefined) fail();
    if (row.phase !== undefined && !['needs-review', 'reviewed'].includes(row.phase)) fail();
    if (row.supersedes && (!Array.isArray(row.supersedes) || row.supersedes.some(id => !uuid.test(id)))) fail();
    if (row.reviewItemIds && (!Array.isArray(row.reviewItemIds) || row.reviewItemIds.length > 500 || row.reviewItemIds.some(id => typeof id !== 'string' || !id))) fail();
    if (row.phase && (!Array.isArray(row.observations) || row.groups.some(group => !group.receipt && !group.rejected && !group.expired))) fail();
    if (row.observations?.some(fact => !row.groups.some(group => group.account.id === fact.providerId
      && group.entries.some(entry => entry.itemId === fact.itemId)) || fact.current && fact.current.id !== fact.itemId)) fail();
    if (row.version === 1 && row.terminalMissing !== undefined || row.version === 2 && (!Array.isArray(row.terminalMissing) || !row.terminalMissing.length)) fail();
    if (row.terminalMissing && (row.terminalMissing.length > 5000
      || new Set(row.terminalMissing.map(fact => JSON.stringify(fact))).size !== row.terminalMissing.length
      || row.terminalMissing.some(fact => !fact || typeof fact.providerId !== 'string' || typeof fact.itemId !== 'string'
        || !row.groups.some(group => group.account.id === fact.providerId && (group.receipt || group.rejected || group.expired)
          && group.entries.some(entry => entry.itemId === fact.itemId))))) fail();
    const ids = new Set<string>();
    for (const entry of row.items) {
      if (!entry?.after || typeof entry.after.id !== 'string' || !entry.after.id || ids.has(entry.after.id)
        || !Array.isArray(entry.after.providerRefs) || entry.before && entry.before.id !== entry.after.id) fail();
      ids.add(entry.after.id);
    }
    for (const queued of [...row.queueBefore, ...row.queueAfter]) {
      if (!queued || !ids.has(queued.itemId) || typeof queued.providerId !== 'string' || typeof queued.id !== 'string'
        || !['create', 'update', 'delete'].includes(queued.operation)) fail();
    }
    const fields = new Set<string>();
    for (const field of row.fields) {
      if (!field || !patchFields.has(field.key) || fields.has(field.key)) fail();
      fields.add(field.key);
    }
    const providers = new Set<string>();
    for (const group of row.groups) {
      if (!group || group.account?.kind !== 'mdbx2' || !group.account.enabled || typeof group.account.id !== 'string'
        || providers.has(group.account.id) || !uuid.test(group.vaultId) || !digest.test(group.scope)
        || !uuid.test(String(group.account.config?.vaultHandle || '')) || !Array.isArray(group.entries)
        || !group.entries.length || group.entries.length > 50) fail();
      providers.add(group.account.id);
      if (group.local && (group.local.method !== 'object.localBatch' || group.local.version !== 1 || !uuid.test(group.local.epoch)
        || group.local.revision?.vaultId !== group.vaultId || !digest.test(group.local.revision.revisionSha256))) fail();
      if (group.rejected && (!group.local || group.receipt || !uuid.test(group.rejected.operationId))) fail();
      if (group.expired !== undefined && (group.expired !== true || !group.local || group.receipt || group.rejected)) fail();
      const members = new Set<string>();
      for (const entry of group.entries) {
        if (!entry || !ids.has(entry.itemId) || members.has(entry.itemId) || !entry.mutation
          || !['upsert', 'delete'].includes(entry.mutation.kind) || typeof entry.mutation.logicalObjectId !== 'string'
          || entry.remoteId && !uuid.test(entry.remoteId)) fail();
        if (entry.mutation.kind === 'upsert' && (typeof entry.mutation.payloadJson !== 'string'
          || typeof entry.mutation.title !== 'string' || typeof entry.mutation.objectTypeId !== 'string')) fail();
        members.add(entry.itemId);
      }
      if (group.receipt) assertLocalWriteReceipt(group, group.receipt);
    }
  }
  return rows;
}

export function localWriteItemIds(journal: Mdbx2LocalWrite): Set<string> {
  const ids = new Set([...journal.items.map(entry => entry.after.id), ...(journal.reviewItemIds || [])]);
  for (const field of journal.fields) if (field.key === 'passwordProjectRemovals') {
    const before = readPasswordProjectRemovalJournal(field.before);
    for (const row of readPasswordProjectRemovalJournal(field.after)) {
      if (sameLocalWriteValue(before.find(old => old.id === row.id), row)) continue;
      for (const item of [...row.retained, ...row.removed, ...(row.cancellationItems || [])]) ids.add(item.id);
    }
  }
  return ids;
}

export function assertLocalWriteReceipt(group: Mdbx2LocalWrite['groups'][number], result: Mdbx2ObjectBatchResult): void {
  if (!uuid.test(result.operationId) || typeof result.changed !== 'boolean'
    || result.commitId !== undefined && !uuid.test(result.commitId) || result.changed && !result.commitId
    || !Array.isArray(result.items) || result.items.length !== group.entries.length)
    throw new Error('MDBX 原生提交回执不完整，保留待确认操作。');
  if (result.changed !== result.items.some(item => item.changed)) throw new Error('MDBX 原生提交回执不一致。');
  for (let i = 0; i < group.entries.length; i++) {
    const entry = group.entries[i], written = result.items[i];
    if (written.kind !== entry.mutation.kind || written.logicalObjectId !== entry.mutation.logicalObjectId
      || typeof written.changed !== 'boolean' || !uuid.test(written.objectId) || entry.remoteId && written.objectId !== entry.remoteId
      || !written.changed && !result.commitId && !entry.mutation.expectedHeadCommitId
      || entry.mutation.kind === 'upsert' && (!written.collectionId || !uuid.test(written.collectionId)
        || written.objectTypeId !== entry.mutation.objectTypeId
        || entry.mutation.collectionId && written.collectionId !== entry.mutation.collectionId))
      throw new Error('MDBX 原生提交回执与原始请求不一致，保留待确认操作。');
  }
}

/** Freeze the exact originals, not the whole vault. No inverse native operation. */
export function assertLocalWriteUnchanged(state: VaultState, journal: Mdbx2LocalWrite): void {
  for (const group of journal.groups) if (!state.providers.some(account => account.enabled && sameProviderBinding(account, group.account)))
    throw new Error('MDBX 写入尚待确认，不能移除或替换该密码源。');
  for (const entry of journal.items) if (!sameLocalWriteValue(state.items.find(item => item.id === entry.after.id), entry.before))
    throw new Error('MDBX 写入尚待确认，原草稿和原生恢复材料已保留。');
  const ids = new Set(journal.items.map(entry => entry.after.id));
  if (!sameLocalWriteValue(state.mutationQueue.filter(row => ids.has(row.itemId)), journal.queueBefore))
    throw new Error('MDBX 写入尚待确认，不能替换原待写队列。');
  for (const field of journal.fields) if (!sameLocalWriteValue((state as unknown as Record<string, unknown>)[field.key], field.before))
    throw new Error('MDBX 写入尚待确认，不能替换该操作的恢复信息。');
}

export function applyLocalWriteProjection(state: VaultState, journal: Mdbx2LocalWrite, items: VaultItem[]): VaultState {
  assertLocalWriteUnchanged(state, journal);
  const ids = new Set(journal.items.map(entry => entry.after.id));
  const byId = new Map(items.map(item => [item.id, item]));
  if (byId.size !== ids.size || [...ids].some(id => !byId.has(id))) throw new Error('MDBX 投影恢复内容不完整。');
  const existing = new Set(state.items.map(item => item.id));
  const nativeProviders = new Set(journal.groups.map(group => group.account.id));
  const fields = Object.fromEntries(journal.fields.map(field => [field.key, field.after]));
  return { ...state, ...fields, updatedAt: journal.createdAt,
    items: [...items.filter(item => !existing.has(item.id)), ...state.items.map(item => byId.get(item.id) || item)],
    mutationQueue: [...state.mutationQueue.filter(row => !ids.has(row.itemId)),
      ...journal.queueAfter.filter(row => !nativeProviders.has(row.providerId))] };
}
