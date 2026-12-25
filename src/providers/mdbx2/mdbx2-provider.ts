import { parseLosslessJson } from "../../core/lossless-json";
import { preserveLocalPasswordHistory } from '../../core/password-history';
import { assertPasswordProjectRemovalSyncSafe } from "../../core/password-project-removal-sync";
import { readMdbx2RestoreBatchJournal } from '../../core/mdbx2-restore-batch-journal';
import { createSHA256, sha256 } from "hash-wasm";
import type { ProviderAccount, ProviderReference, ProviderSourceRecord, VaultItem } from "../../core/model";
import type { ProviderAdapter, ProviderSyncContext, ProviderSyncResult } from "../../core/provider";
import { createSourceRecord } from "../../core/source-records";
import { passkeyContentFingerprint, preserveLocalPasskeyUsage } from "../../passkey/ownership-policy";
import { decodeMdbx2Object, encodeMdbx2Object, mdbx2LogicalObjectId } from "./mdbx2-item-codec";
import { serializeApiTokenMetadata, serializeApiTokenPayload } from "../../core/api-token";
import type { Mdbx2CloudSyncInput, Mdbx2CloudSyncReport } from "./mdbx2-sync-coordinator";
import type {
  Mdbx2ObjectBatchResult,
  Mdbx2CollectionSummary,
  Mdbx2CollectionSummaryPage,
  Mdbx2ObjectDeleteResult,
  Mdbx2ObjectRecord,
  Mdbx2ObjectMutationInput,
  Mdbx2ObjectOperationResolution,
  Mdbx2ObjectSummary,
  Mdbx2ObjectSummaryPage,
  Mdbx2ObjectUpsertInput,
  Mdbx2ObjectWriteResult,
  Mdbx2VaultRuntimeStatus,
  Mdbx2WriteRevision
} from "./native-contract";
import { MDBX2_MAX_OBJECT_BATCH_INTENT_BYTES, MDBX2_MAX_OBJECT_BATCH_MUTATIONS, Mdbx2NativeHostError } from "./native-contract";

const MAX_SYNC_OBJECTS = 50_000;
const MAX_SYNC_COLLECTIONS = 10_000;
const MAX_SYNC_PAYLOAD_BYTES = 32 * 1024 * 1024;
const MAX_SYNC_SOURCE_RECORDS = 20_000;
const MAX_SYNC_WARNINGS = 200;

export interface Mdbx2RuntimeClient {
  readWriteRevision?(vaultHandle: string): Promise<Mdbx2WriteRevision>;
  vaultStatus(vaultHandle: string): Promise<Mdbx2VaultRuntimeStatus>;
  listCollections(vaultHandle: string, input?: { deleted?: boolean; pageSize?: number; cursor?: string }): Promise<Mdbx2CollectionSummaryPage>;
  listObjects(vaultHandle: string, collectionId: string, input?: { objectTypeId?: string; deleted?: boolean; pageSize?: number; cursor?: string }): Promise<Mdbx2ObjectSummaryPage>;
  revealObject(vaultHandle: string, objectId: string): Promise<Mdbx2ObjectRecord>;
  upsertObject(vaultHandle: string, operationId: string, input: Mdbx2ObjectUpsertInput): Promise<Mdbx2ObjectWriteResult>;
  deleteObject(vaultHandle: string, operationId: string, logicalObjectId: string, expectedHeadCommitId?: string): Promise<Mdbx2ObjectDeleteResult>;
  mutateObjects(vaultHandle: string, operationScope: string, mutations: Mdbx2ObjectMutationInput[]): Promise<Mdbx2ObjectBatchResult>;
  resolveObjectOperation(vaultHandle: string, operationScope: string): Promise<Mdbx2ObjectOperationResolution>;
}

export interface Mdbx2CloudSynchronizer {
  synchronize(input: Mdbx2CloudSyncInput, signal?: AbortSignal): Promise<Mdbx2CloudSyncReport>;
}

export interface Mdbx2BatchWriteResult {
  operationScope: string;
  commitId: string;
  alreadyCommitted: boolean;
  items: VaultItem[];
}

export interface Mdbx2BatchWriteEntry {
  item: VaultItem;
  originalPayload?: Record<string, unknown>;
  originalItem?: VaultItem;
  payloadPatch?: Record<string, unknown>;
}

interface RemoteObject {
  record: Mdbx2ObjectRecord;
  summary: Mdbx2ObjectSummary;
  logicalObjectId: string;
  payload: Record<string, unknown>;
  item?: VaultItem;
  unsupportedReason?: string;
}

interface Mdbx2ProviderSession {
  vaultHandle: string;
  idle?: { revision: string; projection: string; syncedAt: string; stateHandle: string };
  payloads: Map<string, Record<string, unknown>>;
  originals: Map<string, VaultItem>;
}

interface RemoteSnapshot {
  active: Map<string, RemoteObject>;
  deleted: Map<string, Mdbx2ObjectSummary>;
  warnings: string[];
  sourceRecords: ProviderSourceRecord[];
  payloads: Map<string, Record<string, unknown>>;
  originals: Map<string, VaultItem>;
}

type PendingMutation = PendingUpsertMutation | PendingDeleteMutation;

interface PendingMutationBase {
  mutation: Mdbx2ObjectMutationInput;
  local: VaultItem;
  baseRevision: string;
  remoteHeadCommitId?: string;
}

interface PendingUpsertMutation extends PendingMutationBase {
  mutation: { kind: "upsert" } & Mdbx2ObjectUpsertInput;
  expectedRemoteId?: string;
  remoteObject?: RemoteObject;
}

interface PendingDeleteMutation extends PendingMutationBase {
  mutation: { kind: "delete"; logicalObjectId: string; expectedHeadCommitId?: string };
  expectedRemoteId?: string;
}

export class Mdbx2Provider implements ProviderAdapter {
  readonly kind = "mdbx2" as const;
  private readonly sessions = new Map<string, Mdbx2ProviderSession>();

  constructor(
    private readonly runtime: Mdbx2RuntimeClient,
    private readonly cloudSync?: Mdbx2CloudSynchronizer
  ) {}

  async testConnection(account: ProviderAccount): Promise<void> {
    const status = await this.runtime.vaultStatus(vaultHandleOf(account));
    if (!status.available) throw new Error("MDBX2 本机工作副本不存在，请重新导入可移植备份。");
    if (!status.open) throw new Error("MDBX2 保险库尚未解锁。");
  }

  async sync(account: ProviderAccount, context: ProviderSyncContext): Promise<ProviderSyncResult> {
    if (readMdbx2RestoreBatchJournal(context.mdbx2RestoreBatches).some(row => row.status === 'prepared' && row.members[0].provider.id === account.id))
      throw new Error('此密码源还有待确认的整组恢复操作，请先重试恢复。');
    assertPasswordProjectRemovalSyncSafe(account, context);
    context.signal?.throwIfAborted();
    const session = this.session(account);
    const cloud = cloudSyncInput(account);
    const cloudReports: Mdbx2CloudSyncReport[] = [];
    if (cloud) {
      if (!this.cloudSync) throw new Error("MDBX2 WebDAV 同步协调器尚未初始化。");
      cloudReports.push(await this.cloudSync.synchronize(cloud, context.signal));
    }
    // A Multi disclosure itself creates a syncable audit event. Only skip the
    // projection when the previous full read was adopted and all branch heads
    // still match (including label-only commits). Never cache a reveal result
    // for this shortcut or use it to acknowledge a pending edit.
    const webDav = cloud && cloud.transport !== 'onedrive' ? cloud : undefined;
    const previous = session.idle;
    const revision = webDav && cloudReports[0].pendingLocalChanges === false ? await this.syncRevision(session.vaultHandle) : undefined;
    if (revision && previous?.revision === revision && previous.stateHandle === webDav?.syncStateHandle
      && !account.lastError && previous.syncedAt === account.lastSyncAt && !context.pendingMutations?.length
      && !cloudReports[0].conflicts && !cloudReports[0].appliedCommits && !cloudReports[0].blockedStreams
      && previous.projection === await projectionDigest(account.id, context.localItems)) {
      await this.testConnection(account);
      context.signal?.throwIfAborted();
      this.assertActive(account, session);
      if (session.idle === previous)
        return { unchanged: true, items: context.localItems, conflicts: [], warnings: cloudReportWarnings(cloudReports[0]) };
    }
    this.assertActive(account, session);
    const { result, wrote } = await this.reconcileLocal(account, context, session);
    if (!cloud) return result;
    // Receiving a segment advances the export checkpoint. Scan again only
    // for a pending local change or a write made during reconciliation.
    if (cloud.transport !== "onedrive" && !wrote && !cloudReports[0].pendingLocalChanges) {
      if (revision && !result.conflicts.length && revision === await this.syncRevision(session.vaultHandle)) {
        session.idle = { revision, projection: await projectionDigest(account.id, result.items), syncedAt: context.now, stateHandle: cloud.syncStateHandle };
      }
      context.signal?.throwIfAborted();
      this.assertActive(account, session);
      return { ...result, warnings: [...new Set([...result.warnings, ...cloudReportWarnings(cloudReports[0])])] };
    }
    cloudReports.push(await this.cloudSync!.synchronize(cloud, context.signal));
    const finalRemote = await this.loadRemote(account, context.signal);
    this.assertActive(account, session);
    return materializeCloudResult(account, context.now, result, finalRemote, cloudReports);
  }

  private assertActive(account: ProviderAccount, session: Mdbx2ProviderSession): void {
    if (this.sessions.get(account.id) !== session) throw new DOMException('Aborted', 'AbortError');
  }

  private async syncRevision(handle: string): Promise<string | undefined> {
    try {
      const revision = await this.runtime.readWriteRevision?.(handle);
      return revision && `${revision.vaultId}:${revision.revisionSha256}`;
    } catch (error) {
      if (error instanceof Mdbx2NativeHostError && error.code === 'vault-revision-host-update-required') return undefined;
      throw error;
    }
  }

  async syncLocal(account: ProviderAccount, context: ProviderSyncContext): Promise<ProviderSyncResult> {
    return (await this.reconcileLocal(account, context)).result;
  }

  private async reconcileLocal(account: ProviderAccount, context: ProviderSyncContext, session = this.session(account)) {
    if (readMdbx2RestoreBatchJournal(context.mdbx2RestoreBatches).some(row => row.status === 'prepared' && row.members[0].provider.id === account.id))
      throw new Error('此密码源还有待确认的整组恢复操作，请先重试恢复。');
    assertPasswordProjectRemovalSyncSafe(account, context);
    context.signal?.throwIfAborted();
    await this.testConnection(account);
    const remote = await this.loadRemote(account, context.signal);
    this.assertActive(account, session);
    session.idle = undefined;
    session.payloads = remote.payloads;
    session.originals = remote.originals;
    const scoped = context.localItems.filter((item) => referenceOf(item, account.id));
    const unrelated = context.localItems.filter((item) => !referenceOf(item, account.id));
    const localByRemote = new Map<string, VaultItem>();
    const localByLogical = new Map<string, VaultItem>();
    for (const item of scoped) {
      const reference = referenceOf(item, account.id)!;
      const remoteId = reference.remoteId;
      if (remoteId) localByRemote.set(remoteId, item);
      else if (!item.deletedAt) localByLogical.set(mdbx2LogicalObjectId(item), item);
    }

    const items = [...unrelated];
    const conflicts: ProviderSyncResult["conflicts"] = [];
    const handled = new Set<string>();
    const matchedLocalIds = new Set<string>();
    const cleanMutations: PendingMutation[] = [];
    const recoveryMutations: PendingMutation[] = [];
    for (const [remoteId, remoteObject] of remote.active) {
      context.signal?.throwIfAborted();
      handled.add(remoteId);
      const local = localByRemote.get(remoteId) || localByLogical.get(remoteObject.logicalObjectId);
      if (local) matchedLocalIds.add(local.id);
      if (!remoteObject.item) {
        if (local) items.push(local);
        continue;
      }
      if (remoteObject.item.kind === "opaque") {
        items.push(finalizeRemote(remoteObject.item, local, account.id, remoteObject.summary));
        continue;
      }
      if (!local) {
        items.push(finalizeRemote(remoteObject.item, undefined, account.id, remoteObject.summary));
        continue;
      }
      const reference = referenceOf(local, account.id)!;
      const queuedCreation = !reference.remoteId;
      const localChanged = queuedCreation || Boolean(reference.etag) && fingerprint(local) !== passkeyContentFingerprint(reference.etag!);
      // Android edits notes, custom fields and favorites in separate labels;
      // these can change while the credential object's head stays the same.
      const remoteChanged = queuedCreation
        || Boolean(reference.revision) && reference.revision !== remoteObject.summary.headCommitId
        || remoteObject.item.kind === "api-token" && Boolean(reference.etag) && fingerprint(remoteObject.item) !== reference.etag;
      if (local.deletedAt) {
        const pending: PendingDeleteMutation = {
          mutation: { kind: "delete", logicalObjectId: `native:${remoteId}`, expectedHeadCommitId: remoteObject.summary.headCommitId },
          local,
          baseRevision: reference.revision || "",
          remoteHeadCommitId: remoteObject.summary.headCommitId,
          expectedRemoteId: remoteId
        };
        (remoteChanged ? recoveryMutations : cleanMutations).push(pending);
        continue;
      }
      if (localChanged && remoteChanged) {
        const encoded = encodeMdbx2Object(local, remoteObject.payload, remoteObject.item);
        if (!encoded) {
          conflicts.push({ itemId: local.id, reason: "此 Monica 项目类型暂时无法写入 MDBX2。", local, remote: remoteObject.item });
          items.push(local);
          continue;
        }
        recoveryMutations.push({
          mutation: { kind: "upsert", ...encoded },
          local,
          baseRevision: reference.revision || "",
          remoteHeadCommitId: remoteObject.summary.headCommitId,
          expectedRemoteId: remoteId,
          remoteObject
        });
        continue;
      }
      if (localChanged) {
        const encoded = encodeMdbx2Object(local, remoteObject.payload, remoteObject.item);
        if (!encoded) {
          conflicts.push({ itemId: local.id, reason: "此 Monica 项目类型暂时无法写入 MDBX2。", local, remote: remoteObject.item });
          items.push(local);
          continue;
        }
        cleanMutations.push({
          mutation: { kind: "upsert", ...encoded },
          local,
          baseRevision: reference.revision || "",
          expectedRemoteId: remoteId,
          remoteObject
        });
        continue;
      }
      items.push(finalizeRemote(remoteObject.item, local, account.id, remoteObject.summary));
    }

    for (const [remoteId, summary] of remote.deleted) {
      context.signal?.throwIfAborted();
      handled.add(remoteId);
      const local = localByRemote.get(remoteId);
      if (!local) continue;
      matchedLocalIds.add(local.id);
      const reference = referenceOf(local, account.id)!;
      const localChanged = Boolean(reference.etag) && fingerprint(local) !== passkeyContentFingerprint(reference.etag!);
      if (local.deletedAt && reference.revision && reference.revision !== summary.headCommitId) {
        recoveryMutations.push({
          mutation: { kind: "delete", logicalObjectId: `native:${remoteId}`, expectedHeadCommitId: reference.revision },
          local,
          baseRevision: reference.revision,
          remoteHeadCommitId: summary.headCommitId,
          expectedRemoteId: remoteId
        });
      } else if (localChanged) {
        conflicts.push({ itemId: local.id, reason: "MDBX2 Object 已由其他设备删除，但浏览器仍有未同步修改。", local });
        items.push(local);
      } else {
        items.push(finalizeDeleted(local, account.id, summary.headCommitId, summary.updatedAt));
      }
    }

    for (const [remoteId, local] of localByRemote) {
      context.signal?.throwIfAborted();
      if (handled.has(remoteId)) continue;
      const reference = referenceOf(local, account.id)!;
      const localChanged = Boolean(reference.etag) && fingerprint(local) !== passkeyContentFingerprint(reference.etag!);
      if (localChanged && !local.deletedAt) {
        conflicts.push({ itemId: local.id, reason: "MDBX2 中已找不到该 Object，但浏览器仍有未同步修改。", local });
        items.push(local);
      }
    }

    for (const item of scoped) {
      context.signal?.throwIfAborted();
      const reference = referenceOf(item, account.id)!;
      if (reference.remoteId || item.deletedAt || matchedLocalIds.has(item.id)) continue;
      const encoded = encodeMdbx2Object(item);
      if (!encoded) {
        conflicts.push({ itemId: item.id, reason: "此 Monica 项目类型暂时无法写入 MDBX2。", local: item });
        items.push(item);
        continue;
      }
      cleanMutations.push({
        mutation: { kind: "upsert", ...encoded },
        local: item,
        baseRevision: ""
      });
    }

    await this.recoverObjectMutations(account, recoveryMutations, remote, items, conflicts, context.signal);
    await this.applyObjectMutations(account, cleanMutations, remote, items, context.signal);

    const result: ProviderSyncResult = {
      items,
      accountPatch: conflicts.length
        ? { lastError: `发现 ${conflicts.length} 个 MDBX2 同步冲突。` }
        : { lastSyncAt: context.now, lastError: undefined },
      conflicts,
      warnings: remote.warnings,
      sourceRecords: remote.sourceRecords
    };
    return { result, wrote: cleanMutations.length > 0 };
  }

  private async recoverObjectMutations(
    account: ProviderAccount,
    pending: PendingMutation[],
    remote: RemoteSnapshot,
    items: VaultItem[],
    conflicts: ProviderSyncResult["conflicts"],
    signal?: AbortSignal
  ): Promise<void> {
    for (const batch of batchPendingMutations(pending)) {
      signal?.throwIfAborted();
      const operationScope = await pendingOperationScope(vaultHandleOf(account), batch);
      const status = await this.runtime.resolveObjectOperation(vaultHandleOf(account), operationScope);
      if (status.known && status.committed && batch.every((entry) => entry.remoteHeadCommitId === status.commitId)) {
        for (const entry of batch) {
          if (entry.mutation.kind === "delete") {
            if (entry.expectedRemoteId) {
              remote.payloads.delete(entry.expectedRemoteId);
              remote.originals.delete(entry.expectedRemoteId);
            }
            items.push(finalizeDeleted(entry.local, account.id, status.commitId!));
            continue;
          }
          const remoteObject = (entry as PendingUpsertMutation).remoteObject;
          if (!remoteObject?.item) throw new Error("MDBX2 已提交操作缺少可恢复的远端 Object。");
          const finalized = finalizeRemote(remoteObject.item, entry.local, account.id, remoteObject.summary);
          remote.payloads.set(remoteObject.summary.objectId, remoteObject.payload);
          remote.originals.set(remoteObject.summary.objectId, finalized);
          items.push(finalized);
        }
        continue;
      }
      for (const entry of batch) {
        if (entry.mutation.kind === "delete") {
          conflicts.push({ itemId: entry.local.id, reason: "MDBX2 Object 在浏览器删除后又被其他设备修改。", local: entry.local });
        } else {
          conflicts.push({
            itemId: entry.local.id,
            reason: entry.expectedRemoteId
              ? "浏览器与 MDBX2 远端在同一基线后都修改了该 Object。"
              : "MDBX2 中已存在相同逻辑 ID 的 Object，且无法证明它来自刚才的浏览器提交。",
            local: entry.local,
            remote: (entry as PendingUpsertMutation).remoteObject?.item
          });
        }
        items.push(entry.local);
      }
    }
  }

  private async applyObjectMutations(
    account: ProviderAccount,
    pending: PendingMutation[],
    remote: RemoteSnapshot,
    items: VaultItem[],
    signal?: AbortSignal
  ): Promise<void> {
    for (const batch of batchPendingMutations(pending)) {
      signal?.throwIfAborted();
      const operationScope = await pendingOperationScope(vaultHandleOf(account), batch);
      const result = await executePendingBatch(this.runtime, vaultHandleOf(account), operationScope, batch);
      if (result.items.length !== batch.length) throw new Error("MDBX2 Object 批量结果数量不一致。");
      for (let index = 0; index < batch.length; index += 1) {
        const entry = batch[index];
        const written = result.items[index];
        if (written.kind !== entry.mutation.kind || written.logicalObjectId !== entry.mutation.logicalObjectId) {
          throw new Error("MDBX2 Object 批量结果顺序或逻辑 ID 不一致。");
        }
        if (entry.expectedRemoteId && written.objectId !== entry.expectedRemoteId) {
          throw new Error("MDBX2 物理 Object ID 与 Android 兼容算法不一致。");
        }
        if (entry.mutation.kind === "delete") {
          if (entry.expectedRemoteId) {
            remote.payloads.delete(entry.expectedRemoteId);
            remote.originals.delete(entry.expectedRemoteId);
          }
          if (!result.commitId) throw new Error('MDBX2 删除结果缺少 Commit 元数据。');
          items.push(finalizeDeleted(entry.local, account.id, result.commitId));
          continue;
        }
        if (!result.commitId || !written.collectionId || !written.objectTypeId) {
          throw new Error("MDBX2 Object 写入结果缺少 Commit 或 Collection 元数据。");
        }
        const writeResult: Mdbx2ObjectWriteResult = {
          commitId: result.commitId,
          alreadyCommitted: Boolean(result.alreadyCommitted),
          logicalObjectId: written.logicalObjectId,
          objectId: written.objectId,
          collectionId: written.collectionId,
          objectTypeId: written.objectTypeId
        };
        const payload = parseLosslessJson(entry.mutation.payloadJson) as Record<string, unknown>;
        remote.payloads.set(written.objectId, payload);
        const finalized = finalizeWritten(entry.local, account.id, writeResult);
        remote.originals.set(written.objectId, finalized);
        items.push(finalized);
      }
    }
  }

  async create(account: ProviderAccount, item: VaultItem): Promise<VaultItem> {
    await this.testConnection(account);
    const encoded = encodeMdbx2Object(item);
    if (!encoded) throw new Error("此 Monica 项目类型暂时无法写入 MDBX2。");
    const result = await this.runtime.upsertObject(vaultHandleOf(account), crypto.randomUUID(), encoded);
    this.session(account).payloads.set(result.objectId, parseLosslessJson(encoded.payloadJson) as Record<string, unknown>);
    const finalized = finalizeWritten(item, account.id, result);
    this.session(account).originals.set(result.objectId, finalized);
    return finalized;
  }

  /**
   * Writes a prepared transfer batch through the Core's authenticated object operation. The caller
   * owns the operation scope so an MV3 response-loss retry can submit the identical intent.
   */
  async createBatch(
    account: ProviderAccount,
    operationScope: string,
    items: readonly VaultItem[]
  ): Promise<Mdbx2BatchWriteResult> {
    return this.createPreparedBatch(account, operationScope, items.map((item) => ({ item })));
  }

  async createPreparedBatch(
    account: ProviderAccount,
    operationScope: string,
    entries: readonly Mdbx2BatchWriteEntry[]
  ): Promise<Mdbx2BatchWriteResult> {
    await this.testConnection(account);
    if (!/^[a-f0-9]{64}$/.test(operationScope)) throw new Error("MDBX2 批量传输操作范围必须是 64 位小写 SHA-256。");
    if (!entries.length || entries.length > MDBX2_MAX_OBJECT_BATCH_MUTATIONS) throw new Error("MDBX2 批量传输数量超出限制。");
    const mutations = entries.map((entry) => {
      const encoded = encodeMdbx2Object(entry.item, entry.originalPayload, entry.originalItem);
      if (!encoded) throw new Error(`项目「${entry.item.title || entry.item.id}」无法写入 MDBX2。`);
      if (entry.payloadPatch) {
        const payload = parseLosslessJson(encoded.payloadJson) as Record<string, unknown>;
        encoded.payloadJson = JSON.stringify({ ...payload, ...entry.payloadPatch });
      }
      return { kind: "upsert" as const, ...encoded };
    });
    const intentBytes = new TextEncoder().encode(JSON.stringify(mutations)).byteLength;
    if (intentBytes > MDBX2_MAX_OBJECT_BATCH_INTENT_BYTES) throw new Error("MDBX2 批量传输载荷超出限制。");
    const result = await this.runtime.mutateObjects(vaultHandleOf(account), operationScope, mutations);
    if (result.items.length !== entries.length) throw new Error("MDBX2 批量传输结果数量不一致。");
    const committedId = result.commitId;
    if (!committedId) throw new Error("MDBX2 批量传输结果缺少 Commit 标识。");
    const session = this.session(account);
    const finalized: VaultItem[] = [];
    for (let index = 0; index < entries.length; index += 1) {
      const input = mutations[index];
      const written = result.items[index];
      if (written.kind !== "upsert" || written.logicalObjectId !== input.logicalObjectId) {
        throw new Error("MDBX2 批量传输结果顺序或逻辑 ID 不一致。");
      }
      const commitId = committedId;
      const objectId = written.objectId;
      const collectionId = written.collectionId;
      const objectTypeId = written.objectTypeId;
      if (!commitId || !objectId || !collectionId || !objectTypeId) throw new Error("MDBX2 批量传输结果缺少核心提交信息。");
      const writeResult: Mdbx2ObjectWriteResult = {
        commitId,
        alreadyCommitted: Boolean(result.alreadyCommitted),
        logicalObjectId: written.logicalObjectId,
        objectId,
        collectionId,
        objectTypeId
      };
      const payload = parseLosslessJson(input.payloadJson) as Record<string, unknown>;
      session.payloads.set(objectId, payload);
      const item = finalizeWritten(entries[index].item, account.id, writeResult);
      session.originals.set(objectId, item);
      finalized.push(item);
    }
    return {
      operationScope,
      commitId: committedId,
      alreadyCommitted: Boolean(result.alreadyCommitted),
      items: finalized
    };
  }

  async update(account: ProviderAccount, item: VaultItem): Promise<VaultItem> {
    await this.testConnection(account);
    const reference = referenceOf(item, account.id);
    const remoteId = reference?.remoteId;
    if (!remoteId) return this.create(account, item);
    if (!reference.revision) throw new Error("MDBX2 项目缺少原始版本，请刷新后重试。");
    const session = this.session(account);
    const record = await this.runtime.revealObject(vaultHandleOf(account), remoteId);
    if (record.objectId !== remoteId || record.deleted || record.headCommitId && record.headCommitId !== reference.revision) throw new Error("MDBX2 项目已变化或删除，请刷新后重试。");
    const original = decodeMdbx2Object(record, { headCommitId: record.headCommitId || reference.revision, updatedAt: item.updatedAt }, account.id);
    if (!original.item || original.item.kind === "opaque") throw new Error("此原生类型或版本仅可安全查看。");
    const encoded = encodeMdbx2Object(item, original.payload, original.item);
    if (!encoded) throw new Error("此 Monica 项目类型暂时无法写入 MDBX2。");
    encoded.logicalObjectId = item.kind === "api-token" ? `api-token:${remoteId}` : `native:${remoteId}`;
    encoded.expectedHeadCommitId = reference.revision;
    const result = await this.runtime.upsertObject(vaultHandleOf(account), crypto.randomUUID(), encoded);
    if (result.objectId !== remoteId) throw new Error("MDBX2 写入响应改变了原生 Object 身份。");
    session.payloads.set(result.objectId, parseLosslessJson(encoded.payloadJson) as Record<string, unknown>);
    const finalized = finalizeWritten(item, account.id, result);
    session.originals.set(result.objectId, finalized);
    return finalized;
  }

  async remove(account: ProviderAccount, item: VaultItem): Promise<void> {
    await this.testConnection(account);
    if (item.kind === "opaque") throw new Error("此原生类型或版本仅可安全查看。");
    const reference = referenceOf(item, account.id);
    const remoteId = reference?.remoteId;
    if (!remoteId || !reference.revision) throw new Error("MDBX2 项目缺少原生身份或版本，请刷新后重试。");
    const result = await this.runtime.deleteObject(vaultHandleOf(account), crypto.randomUUID(), `native:${remoteId}`, reference.revision);
    if (result.objectId !== remoteId) throw new Error("MDBX2 删除响应改变了原生 Object 身份。");
    if (remoteId) {
      this.session(account).payloads.delete(remoteId);
      this.session(account).originals.delete(remoteId);
    }
  }

  lockAccount(providerId: string): void {
    this.sessions.delete(providerId);
  }

  lock(): void {
    this.sessions.clear();
  }

  private session(account: ProviderAccount): Mdbx2ProviderSession {
    const vaultHandle = vaultHandleOf(account);
    const current = this.sessions.get(account.id);
    if (current?.vaultHandle === vaultHandle) return current;
    const session = { vaultHandle, payloads: new Map<string, Record<string, unknown>>(), originals: new Map<string, VaultItem>() };
    this.sessions.set(account.id, session);
    return session;
  }

  private async loadRemote(account: ProviderAccount, signal?: AbortSignal): Promise<RemoteSnapshot> {
    const vaultHandle = vaultHandleOf(account);
    signal?.throwIfAborted();
    const collectionMap = new Map<string, Mdbx2CollectionSummary>();
    for (const collection of [
      ...await listAllCollections(this.runtime, vaultHandle, false, signal),
      ...await listAllCollections(this.runtime, vaultHandle, true, signal)
    ]) collectionMap.set(collection.collectionId, collection);
    const collections = [...collectionMap.values()];
    if (collections.length > MAX_SYNC_COLLECTIONS) throw new Error(`MDBX2 Collection 数量超过浏览器单次同步上限 ${MAX_SYNC_COLLECTIONS}。`);
    const active = new Map<string, RemoteObject>();
    const deleted = new Map<string, Mdbx2ObjectSummary>();
    const warnings: string[] = [];
    const sourceRecords: ProviderSourceRecord[] = [];
    const payloads = new Map<string, Record<string, unknown>>();
    const originals = new Map<string, VaultItem>();
    let total = 0;
    let totalPayloadBytes = 0;
    let omittedWarnings = 0;
    const addWarning = (warning: string) => {
      if (warnings.length < MAX_SYNC_WARNINGS) warnings.push(warning);
      else omittedWarnings += 1;
    };
    for (const collection of collections) {
      signal?.throwIfAborted();
      for (const deletedState of [false, true]) {
        const summaries = await listAllObjects(this.runtime, vaultHandle, collection.collectionId, deletedState, signal);
        total += summaries.length;
        if (total > MAX_SYNC_OBJECTS) throw new Error(`MDBX2 Object 数量超过浏览器单次同步上限 ${MAX_SYNC_OBJECTS}。`);
        for (const summary of summaries) {
          signal?.throwIfAborted();
          if (summary.deleted || deletedState) {
            deleted.set(summary.objectId, summary);
            continue;
          }
          let record: Mdbx2ObjectRecord;
          try {
            record = await this.runtime.revealObject(vaultHandle, summary.objectId);
          } catch (error) {
            // An incomplete remote snapshot cannot establish absence. Abort
            // before reconciling or writing anything, retaining the local vault.
            // eslint-disable-next-line preserve-caught-error -- tsconfig lib is ES2020 without ErrorOptions; the caught error's message is already embedded in the thrown message
            throw new Error(`${summary.title || summary.objectId}: 项目读取失败，同步未修改本地数据。${error instanceof Error ? error.message : "Tiga 披露失败"}`);
          }
          if (record.objectId !== summary.objectId || record.collectionId !== summary.collectionId || record.objectTypeId !== summary.objectTypeId || record.payloadSchemaVersion !== summary.payloadSchemaVersion || record.deleted || record.headCommitId && record.headCommitId !== summary.headCommitId) {
            throw new Error("MDBX2 项目在摘要与详情读取之间变化，同步已停止，请重试。");
          }
          totalPayloadBytes += new TextEncoder().encode(record.payloadJson).byteLength + new TextEncoder().encode(record.apiTokenMetadataJson || "").byteLength;
          if (totalPayloadBytes > MAX_SYNC_PAYLOAD_BYTES) throw new Error(`MDBX2 Object 载荷总量超过浏览器单次同步上限 ${MAX_SYNC_PAYLOAD_BYTES} 字节。`);
          const decoded = decodeMdbx2Object(record, { headCommitId: summary.headCommitId, updatedAt: summary.updatedAt }, account.id);
          payloads.set(summary.objectId, decoded.payload);
          if (decoded.item) originals.set(summary.objectId, decoded.item);
          const remoteObject: RemoteObject = { record, summary, ...decoded };
          active.set(summary.objectId, remoteObject);
          if (decoded.unsupportedReason) {
            addWarning(decoded.unsupportedReason);
            if (sourceRecords.length >= MAX_SYNC_SOURCE_RECORDS) throw new Error(`MDBX2 未映射 Object 数量超过浏览器保存上限 ${MAX_SYNC_SOURCE_RECORDS}。`);
            sourceRecords.push(await createSourceRecord({
              providerId: account.id,
              remoteId: summary.objectId,
              revision: summary.headCommitId,
              format: "mdbx2-object-v1",
              encoding: "json",
              payload: JSON.stringify({ record, payload: decoded.payload })
            }));
          }
        }
      }
    }
    if (omittedWarnings) warnings.push(`另有 ${omittedWarnings} 条 MDBX2 兼容性提示已省略。`);
    return { active, deleted, warnings, sourceRecords, payloads, originals };
  }
}

async function projectionDigest(providerId: string, items: VaultItem[]): Promise<string> {
  const hash = await createSHA256();
  // Vault merges retain local list order, which can differ from native paging.
  const scoped = items.filter(item => referenceOf(item, providerId));
  scoped.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const item of scoped) hash.update(JSON.stringify(item)).update('\n');
  return hash.digest('hex');
}

function batchPendingMutations(pending: PendingMutation[]): PendingMutation[][] {
  const sorted = [...pending].sort((left, right) => left.mutation.logicalObjectId.localeCompare(right.mutation.logicalObjectId));
  const batches: PendingMutation[][] = [];
  let current: PendingMutation[] = [];
  for (const entry of sorted) {
    const candidate = [...current, entry];
    const exceedsCount = candidate.length > MDBX2_MAX_OBJECT_BATCH_MUTATIONS;
    const exceedsBytes = mutationIntentBytes(candidate) > MDBX2_MAX_OBJECT_BATCH_INTENT_BYTES;
    if (current.length && (exceedsCount || exceedsBytes)) {
      batches.push(current);
      current = [entry];
    } else {
      current = candidate;
    }
  }
  if (current.length) batches.push(current);
  return batches;
}

function mutationIntentBytes(batch: PendingMutation[]): number {
  return new TextEncoder().encode(JSON.stringify(batch.map((entry) => entry.mutation))).byteLength;
}

async function pendingOperationScope(vaultHandle: string, batch: PendingMutation[]): Promise<string> {
  return sha256(JSON.stringify({
    version: 1,
    vaultHandle,
    mutations: batch.map((entry) => ({ baseRevision: entry.baseRevision, mutation: { ...entry.mutation, expectedHeadCommitId: entry.baseRevision || undefined } }))
  }));
}

async function executePendingBatch(
  runtime: Mdbx2RuntimeClient,
  vaultHandle: string,
  operationScope: string,
  batch: PendingMutation[]
): Promise<Mdbx2ObjectBatchResult> {
  return runtime.mutateObjects(vaultHandle, operationScope, batch.map((entry) => entry.mutation));
}

async function listAllCollections(runtime: Mdbx2RuntimeClient, vaultHandle: string, deleted: boolean, signal?: AbortSignal): Promise<Mdbx2CollectionSummary[]> {
  const items: Mdbx2CollectionSummary[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    signal?.throwIfAborted();
    const page = await runtime.listCollections(vaultHandle, { deleted, pageSize: 200, cursor });
    items.push(...page.items);
    if (!page.nextCursor) break;
    if (!page.items.length || seen.has(page.nextCursor)) throw new Error("MDBX2 Collection 分页游标没有前进。");
    seen.add(page.nextCursor);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

async function listAllObjects(runtime: Mdbx2RuntimeClient, vaultHandle: string, collectionId: string, deleted: boolean, signal?: AbortSignal): Promise<Mdbx2ObjectSummary[]> {
  const items: Mdbx2ObjectSummary[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    signal?.throwIfAborted();
    const page = await runtime.listObjects(vaultHandle, collectionId, { deleted, pageSize: 200, cursor });
    items.push(...page.items);
    if (!page.nextCursor) break;
    if (!page.items.length || seen.has(page.nextCursor)) throw new Error("MDBX2 Object 分页游标没有前进。");
    seen.add(page.nextCursor);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

function vaultHandleOf(account: ProviderAccount): string {
  const value = typeof account.config.vaultHandle === "string" ? account.config.vaultHandle : "";
  if (!value) throw new Error("MDBX2 密码源缺少本机工作副本句柄。");
  return value;
}

function referenceOf(item: VaultItem, providerId: string): ProviderReference | undefined {
  return item.providerRefs.find((reference) => reference.providerId === providerId);
}

function finalizeRemote(remote: VaultItem, local: VaultItem | undefined, providerId: string, summary: Mdbx2ObjectSummary): VaultItem {
  if (local?.kind === "passkey" && remote.kind === "passkey") remote = preserveLocalPasskeyUsage(local, remote);
  if (local?.kind === 'login' && remote.kind === 'login') remote = preserveLocalPasswordHistory(local, remote);
  const merged = (local
    ? { ...remote, id: local.id, favorite: remote.kind === "api-token" ? remote.favorite : local.favorite, createdAt: local.createdAt }
    : remote) as VaultItem;
  if (local) {
    const previous = referenceOf(local, providerId);
    // Native commit timestamps are not editor CAS tokens. A readback of the
    // acknowledged head may materialize defaults but is not another edit.
    // API labels can change independently of the object head, so also compare
    // their lossless payload/metadata projection before treating it as an ACK.
    const unchanged = previous?.remoteId === summary.objectId
      && previous.revision === summary.headCommitId
      && (remote.kind !== "api-token" || fingerprint(merged) === fingerprint(local));
    merged.updatedAt = unchanged ? local.updatedAt : new Date(Math.max(
      Date.parse(merged.updatedAt) || 0,
      (Date.parse(local.updatedAt) || 0) + 1
    )).toISOString();
  }
  const reference: ProviderReference = {
    providerId,
    remoteId: summary.objectId,
    remoteFolderId: summary.collectionId,
    revision: summary.headCommitId,
    etag: fingerprint(merged)
  };
  return { ...merged, providerRefs: [...merged.providerRefs.filter((candidate) => candidate.providerId !== providerId), reference] } as VaultItem;
}

function finalizeWritten(item: VaultItem, providerId: string, result: Mdbx2ObjectWriteResult): VaultItem {
  const updated = { ...item, ...(item.kind === "api-token" ? { apiTokenPayload: serializeApiTokenPayload(item), apiTokenMetadata: serializeApiTokenMetadata(item) } : {}), replicaGroupId: result.logicalObjectId.startsWith("native:") ? item.replicaGroupId : result.logicalObjectId, mdbxFolderId: result.collectionId } as VaultItem;
  const reference: ProviderReference = {
    providerId,
    remoteId: result.objectId,
    remoteFolderId: result.collectionId,
    revision: result.commitId,
    etag: fingerprint(updated)
  };
  return { ...updated, providerRefs: [...updated.providerRefs.filter((candidate) => candidate.providerId !== providerId), reference] } as VaultItem;
}

function finalizeDeleted(item: VaultItem, providerId: string, commitId: string, deletedAt = item.deletedAt): VaultItem {
  if (!deletedAt) throw new Error('MDBX2 删除结果缺少回收站时间。');
  return { ...item, deletedAt: item.deletedAt || deletedAt, updatedAt: item.deletedAt ? item.updatedAt : deletedAt,
    providerRefs: item.providerRefs.map(ref => ref.providerId === providerId ? { ...ref, revision: commitId } : ref) } as VaultItem;
}

export { fingerprint as mdbx2ItemFingerprint };
function fingerprint(item: VaultItem): string {
  const { id: _id, providerRefs: _refs, createdAt: _createdAt, updatedAt: _updatedAt, deletedAt: _deletedAt, ...content } = item;
  if (content.kind === "passkey") { delete content.useCount; delete content.lastUsedAt; delete content.signCountHighWaterMark; }
  const portable = item.kind === "api-token" ? {
    kind: item.kind, title: item.title, favorite: item.favorite, mdbxFolderId: item.mdbxFolderId,
    replicaGroupId: item.replicaGroupId,
    payload: parseLosslessJson(serializeApiTokenPayload(item)), metadata: parseLosslessJson(serializeApiTokenMetadata(item))
  } : content;
  const isRawJson = (JSON as typeof JSON & { isRawJSON?: (value: unknown) => boolean }).isRawJSON;
  return JSON.stringify(portable, (_key, value) => value && typeof value === "object" && !Array.isArray(value) && !isRawJson?.(value)
    ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)))
    : value);
}

function cloudSyncInput(account: ProviderAccount): Mdbx2CloudSyncInput | undefined {
  const syncStateHandle = stringConfig(account, "syncStateHandle");
  const remotePath = stringConfig(account, "remotePath");
  if (account.config.syncTransport === "onedrive") {
    const driveId = stringConfig(account, "oneDriveDriveId");
    if (!driveId && !syncStateHandle) return undefined;
    if (!driveId) throw new Error("MDBX2 OneDrive 云盘未配置。");
    if (!remotePath) throw new Error("MDBX2 OneDrive 远端文件位置未配置。");
    if (!syncStateHandle) throw new Error("MDBX2 云同步尚未完成 bootstrap 注册。");
    return {
      transport: "onedrive",
      driveId,
      providerId: account.id,
      remotePath,
      syncStateHandle,
      vaultHandle: vaultHandleOf(account)
    };
  }
  const baseUrl = stringConfig(account, "webDavBaseUrl");
  const username = stringConfig(account, "webDavUsername");
  const password = stringConfig(account, "webDavPassword");
  if (!baseUrl && !syncStateHandle && !username && !password) return undefined;
  if (!baseUrl) throw new Error("MDBX2 WebDAV 地址未配置。");
  if (!remotePath) throw new Error("MDBX2 WebDAV 远端文件位置未配置。");
  if (!syncStateHandle) throw new Error("MDBX2 WebDAV 尚未完成 bootstrap 注册。");
  return {
    vaultHandle: vaultHandleOf(account),
    syncStateHandle,
    baseUrl,
    username,
    password,
    remotePath
  };
}

function stringConfig(account: ProviderAccount, key: string): string {
  return typeof account.config[key] === "string" ? account.config[key] as string : "";
}

function materializeCloudResult(
  account: ProviderAccount,
  now: string,
  result: ProviderSyncResult,
  remote: RemoteSnapshot,
  reports: Mdbx2CloudSyncReport[]
): ProviderSyncResult {
  const unrelated = result.items.filter((item) => !referenceOf(item, account.id));
  const scoped = result.items.filter((item) => referenceOf(item, account.id));
  const localByRemote = new Map(scoped.flatMap((item) => {
    const remoteId = referenceOf(item, account.id)?.remoteId;
    return remoteId ? [[remoteId, item] as const] : [];
  }));
  const conflictIds = new Set(result.conflicts.map((conflict) => conflict.itemId));
  const items = [...unrelated];
  const retained = new Set<string>();
  for (const [remoteId, object] of remote.active) {
    const local = localByRemote.get(remoteId);
    if (local && conflictIds.has(local.id)) {
      items.push(local);
      retained.add(local.id);
    } else if (object.item) {
      const item = finalizeRemote(object.item, local, account.id, object.summary);
      items.push(item);
      retained.add(item.id);
    } else if (local) {
      items.push(local);
      retained.add(local.id);
    }
  }
  for (const local of scoped) {
    if (retained.has(local.id)) continue;
    const remoteId = referenceOf(local, account.id)?.remoteId;
    if (!remoteId || conflictIds.has(local.id)) items.push(local);
  }
  const warnings = [...new Set([
    ...result.warnings,
    ...remote.warnings,
    ...reports.flatMap(cloudReportWarnings)
  ])];
  return {
    ...result,
    items,
    pendingMergeUpload: !result.conflicts.length && Boolean(reports[reports.length - 1]?.pendingLocalChanges)
      && reports.every(report => !report.conflicts && !report.blockedStreams),
    accountPatch: result.conflicts.length
      ? { ...result.accountPatch, lastError: `发现 ${result.conflicts.length} 个 MDBX2 同步冲突。` }
      : { ...result.accountPatch, lastSyncAt: now, lastError: undefined },
    warnings,
    sourceRecords: remote.sourceRecords
  };
}

function cloudReportWarnings(report: Mdbx2CloudSyncReport): string[] {
  const warnings: string[] = [];
  if (report.conflicts) warnings.push(`MDBX2 核心在增量应用中记录了 ${report.conflicts} 个冲突。`);
  if (report.blockedStreams) warnings.push(`MDBX2 有 ${report.blockedStreams} 个远端设备流正在等待缺失增量段或父 Commit。`);
  return warnings;
}
