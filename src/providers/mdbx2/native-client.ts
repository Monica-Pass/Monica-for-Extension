import { readConflictReview, readReviewedConflictResult, snapshotConflictDecision } from './conflict-review';
import type { Mdbx2ConflictDecision } from './native-contract';
import {
  type Mdbx2LocalBatchResult,
  type Mdbx2LocalQueryResult,
  MDBX2_BLOB_REFERENCE_PAGE_SIZE,
  MDBX2_FORMAT_VERSION,
  MDBX_IMPORTABLE_FORMAT_VERSIONS,
  MDBX2_MAX_BINARY_CHUNK_BYTES,
  MDBX2_MAX_COLLECTION_TITLE_BYTES,
  MDBX2_MAX_ATTACHMENT_BYTES,
  MDBX2_MAX_ATTACHMENT_PAGE_SIZE,
  MDBX2_MAX_CONFLICT_PAGE_SIZE,
  MDBX2_MAX_INBOUND_FILE_BYTES,
  MDBX2_MAX_HISTORY_DIFF_ITEMS,
  MDBX2_MAX_HISTORY_PAGE_SIZE,
  MDBX2_MAX_HISTORY_REVERT_ITEMS,
  MDBX2_MAX_HEALTH_REPAIR_CONFLICTS,
  MDBX2_MAX_HEALTH_REPAIR_ITEMS,
  MDBX2_MAX_HEALTH_REPAIR_RESULT_BYTES,
  MDBX2_MAX_OBJECT_BATCH_INTENT_BYTES,
  MDBX2_MAX_OBJECT_BATCH_MUTATIONS,
  MDBX2_MAX_OBJECT_PAYLOAD_BYTES,
  MDBX2_MAX_REMOTE_BLOB_BYTES,
  MDBX2_MAX_SNAPSHOT_NAME_BYTES,
  MDBX2_MAX_SNAPSHOT_PAGE_SIZE,
  MDBX2_MAX_SNAPSHOT_PRUNE_CANDIDATES,
  MDBX2_MAX_SNAPSHOT_PRUNE_KEEP_LATEST,
  MDBX2_MAX_SNAPSHOT_STRUCTURE_NODES,
  MDBX2_MAX_SNAPSHOT_STRUCTURE_PAGE_SIZE,
  MDBX2_MAX_SUMMARY_PAGE_SIZE,
  MDBX2_MAX_VAULT_DIAGNOSTIC_CATEGORIES,
  MDBX2_MAX_VAULT_HEALTH_ISSUE_KINDS,
  MDBX2_MAX_VAULT_DIAGNOSTICS_RESULT_BYTES,
  MDBX2_MAX_VAULT_TIGA_BROWSER_LIMITATIONS,
  MDBX2_MAX_VAULT_TIGA_RESULT_BYTES,
  MDBX2_MAX_VAULT_TIGA_UNLOCK_METHODS,
  MDBX2_NATIVE_HOST_NAME,
  MDBX2_NATIVE_PROTOCOL_VERSION,
  MDBX2_SYNC_SEGMENT_PAGE_SIZE,
  MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION,
  MDBX2_WINDOWS_HELLO_RP_ID,
  MDBX2_HEALTH_REPAIR_KINDS,
  MDBX2_HEALTH_REPAIR_OBJECT_TYPES,
  MDBX2_VAULT_DIAGNOSTIC_CATEGORIES,
  MDBX2_VAULT_HEALTH_ISSUE_KINDS,
  Mdbx2NativeHostError,
  mdbx2NativeConnectionError,
  parseMdbx2NativeResponse,
  validateMdbx2HostCapabilities,
  type Mdbx2HostCapabilities,
  type Mdbx2HostStatus,
  type Mdbx2WindowsHelloEnrollment,
  type Mdbx2WindowsHelloStatus,
  type Mdbx2WindowsHelloVerification,
  type Mdbx2HealthRepairApplyResult,
  type Mdbx2HealthRepairChoice,
  type Mdbx2HealthRepairDecision,
  type Mdbx2HealthRepairKind,
  type Mdbx2HealthRepairObjectType,
  type Mdbx2HealthRepairPlan,
  type Mdbx2AttachmentMutationResult,
  type Mdbx2AttachmentReadBeginResult,
  type Mdbx2AttachmentReadChunkResult,
  type Mdbx2AttachmentSummaryPage,
  type Mdbx2AttachmentUploadBeginInput,
  type Mdbx2AttachmentUploadBeginResult,
  type Mdbx2AttachmentUploadChunkResult,
  type Mdbx2CommitDiffResult,
  type Mdbx2CommitHistoryPage,
  type Mdbx2CommitRevertResult,
  type Mdbx2ConflictResolutionChoice,
  type Mdbx2ConflictResolutionResult,
  type Mdbx2ConflictSummaryPage,
  type Mdbx2ManagedSnapshotPage,
  type Mdbx2ExternalBlobChunk,
  type Mdbx2ExternalBlobReceiveState,
  type Mdbx2ExternalBlobReferencePage,
  type Mdbx2InboundTransferPurpose,
  type Mdbx2CollectionSummaryPage,
  type Mdbx2CollectionMutationResult,
  type Mdbx2NativeMethod,
  type Mdbx2NativeRequest,
  type Mdbx2ObjectDeleteResult,
  type Mdbx2ObjectBatchResult,
  type Mdbx2ObjectMutationInput,
  type Mdbx2ObjectOperationStatus,
  type Mdbx2ObjectOperationResolution,
  type Mdbx2ObjectRecord,
  type Mdbx2ObjectSummaryPage,
  type Mdbx2ObjectUpsertInput,
  type Mdbx2ObjectWriteResult,
  type Mdbx2ObjectRestoreInput,
  type Mdbx2ObjectRestoreResult,
  type Mdbx2ObjectsRestoreInput,
  type Mdbx2ObjectsRestoreResult,
  type Mdbx2OutputFileDescriptor,
  type Mdbx2CompleteBackupDescriptor,
  type Mdbx2CompleteBackupChunk,
  type Mdbx2RemoteStreamSummary,
  type Mdbx2SnapshotCreateResult,
  type Mdbx2SnapshotDeleteResult,
  type Mdbx2SnapshotPrunePlan,
  type Mdbx2SnapshotPruneResult,
  type Mdbx2SnapshotRestoreResult,
  type Mdbx2SnapshotStructurePage,
  type Mdbx2SnapshotStructureSide,
  type Mdbx2SyncBootstrapPrepareResult,
  type Mdbx2SyncSegmentApplyResult,
  type Mdbx2SyncSegmentDescriptor,
  type Mdbx2SyncSegmentPrepareResult,
  type Mdbx2SyncStateStatus,
  type Mdbx2TransferBeginResult,
  type Mdbx2TransferChunkResult,
  type Mdbx2TransferFinishResult,
  type Mdbx2TransferReadResult,
  type Mdbx2VaultCredential,
  type Mdbx2VaultDiagnosticsReport,
  type Mdbx2VaultHealthCategory,
  type Mdbx2VaultHealthIssueKind,
  type Mdbx2VaultHealthSeverity,
  type Mdbx2VaultHealthSummary,
  type MdbxImportableFormatVersion,
  type MdbxInspectedUnlockMethod,
  type Mdbx2VaultInspection,
  type Mdbx2VaultRuntimeStatus,
  type Mdbx2WriteRevision,
  type Mdbx2VaultSessionSummary,
  type Mdbx2VaultSource,
  type Mdbx2VaultTigaPosture,
  type Mdbx2TigaAuditLevel,
  type Mdbx2TigaBrowserLimitation,
  type Mdbx2TigaCompliance,
  type Mdbx2TigaDeviceAssurance,
  type Mdbx2TigaProfile,
  type Mdbx2TigaUnlockMethod
} from "./native-contract";
import { base64ToBytes, bytesToBase64 } from "../../security/encoding";
import { readMdbx2ContentMetadata, type Mdbx2ContentMetadataInput, type Mdbx2ContentMetadata } from "./content-metadata";
import { readMdbx2ContentProfiles, type Mdbx2ContentProfilesInput, type Mdbx2ContentProfiles } from "./content-profiles";
import { readMdbx2ContentAttachments, readMdbx2ContentAttachmentBytes, type Mdbx2ContentAttachmentsInput, type Mdbx2ContentAttachments, type Mdbx2ContentAttachment } from "./content-attachments";

const MAX_JAVASCRIPT_DATE_UNIX_SECONDS = 8_640_000_000;
const MAX_UINT32 = 0xffff_ffff;
const MAX_UINT8 = 0xff;

interface NativeEvent<Listener extends (...args: never[]) => void> {
  addListener(listener: Listener): void;
  removeListener(listener: Listener): void;
}

export interface Mdbx2NativePort {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: NativeEvent<(message: never) => void>;
  onDisconnect: NativeEvent<() => void>;
}

export interface Mdbx2NativeRuntime {
  connectNative(hostName: string): Mdbx2NativePort;
  disconnectErrorMessage(): string | undefined;
}

interface PendingRequest {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timeoutId: ReturnType<typeof setTimeout>;
}

export class Mdbx2NativeClient {
  private port?: Mdbx2NativePort;
  private readonly pending = new Map<string, PendingRequest>();
  // Keyed by the same ownerVaultHandle that routes host.hello, so a router
  // subclass never mixes capabilities across its native and browser engines.
  private readonly helloCache = new Map<string | undefined, Mdbx2HostCapabilities>();

  constructor(
    private readonly runtime: Mdbx2NativeRuntime,
    private readonly createRequestId: () => string = () => crypto.randomUUID(),
    private readonly hostName: string = MDBX2_NATIVE_HOST_NAME,
    private readonly hostLabel = "Monica MDBX2"
  ) {}

  async hello(timeoutMs = 5_000, ownerVaultHandle?: string): Promise<Mdbx2HostCapabilities> {
    const cached = this.helloCache.get(ownerVaultHandle);
    if (cached) return cached;
    const capabilities = validateMdbx2HostCapabilities(await this.request("host.hello", {}, timeoutMs, ownerVaultHandle));
    this.helloCache.set(ownerVaultHandle, capabilities);
    return capabilities;
  }

  private async requireApiTokenSupport(vaultHandle: string): Promise<void> {
    if (!(await this.hello(5_000, vaultHandle)).supportsApiTokenMetadata) throw new Mdbx2NativeHostError("api-token-host-update-required", "本机助手不支持 API 密钥，请更新本机助手。", false);
  }

  async windowsHelloStatus(bindingId?: string, timeoutMs = 15_000): Promise<Mdbx2WindowsHelloStatus> {
    const normalized = bindingId ? opaqueHandle(bindingId, "Windows Hello 绑定") : undefined;
    return windowsHelloStatus(await this.request("hello.status", { bindingId: normalized || null }, timeoutMs));
  }

  async enrollWindowsHello(bindingId: string, displayName = "Monica 密码库", timeoutMs = 5 * 60_000): Promise<Mdbx2WindowsHelloEnrollment> {
    const normalized = opaqueHandle(bindingId, "Windows Hello 绑定");
    if (displayName.length < 1 || displayName.length > 128) throw new Mdbx2NativeHostError("params-invalid", "Windows Hello 显示名称长度无效。", false);
    return windowsHelloEnrollment(await this.request("hello.enroll", { bindingId: normalized, displayName, confirmed: true }, timeoutMs), normalized);
  }

  async verifyWindowsHello(bindingId: string, challengeBase64Url: string, timeoutMs = 5 * 60_000): Promise<Mdbx2WindowsHelloVerification> {
    const normalized = opaqueHandle(bindingId, "Windows Hello 绑定");
    if (!/^[A-Za-z0-9_-]{43,86}$/.test(challengeBase64Url)) throw new Mdbx2NativeHostError("params-invalid", "Windows Hello 验证挑战格式无效。", false);
    return windowsHelloVerification(await this.request("hello.verify", { bindingId: normalized, challengeBase64Url }, timeoutMs), normalized);
  }

  async revokeWindowsHello(bindingId: string, timeoutMs = 60_000): Promise<boolean> {
    const normalized = opaqueHandle(bindingId, "Windows Hello 绑定");
    const value = objectResult(await this.request("hello.revoke", { bindingId: normalized, confirmed: true }, timeoutMs), "Windows Hello 撤销响应无效。");
    if (value.version !== MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION || value.bindingId !== normalized || value.revoked !== true) throw incompatibleResult("Windows Hello 撤销响应与请求不一致。");
    return true;
  }

  async beginInboundTransfer(
    sizeBytes: number,
    sha256?: string,
    purpose: Mdbx2InboundTransferPurpose = "vault-bootstrap",
    timeoutMs = 15_000,
    ownerVaultHandle?: string
  ): Promise<Mdbx2TransferBeginResult> {
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MDBX2_MAX_INBOUND_FILE_BYTES) {
      throw new Mdbx2NativeHostError("transfer-size-invalid", "MDBX2 文件大小超出允许范围。", false);
    }
    if (sha256 !== undefined && !/^[a-f0-9]{64}$/.test(sha256)) throw new Mdbx2NativeHostError("transfer-digest-invalid", "MDBX2 文件摘要无效。", false);
    if (purpose !== "vault-bootstrap" && purpose !== "sync-segment") throw new Mdbx2NativeHostError("transfer-purpose-invalid", "MDBX2 文件用途无效。", false);
    return transferBeginResult(await this.request("transfer.begin", {
      direction: "extension-to-host",
      purpose,
      sizeBytes,
      sha256: sha256 || null
    }, timeoutMs, ownerVaultHandle));
  }

  async beginInboundTransferForVault(vaultHandle: string, sizeBytes: number, sha256?: string, purpose: Mdbx2InboundTransferPurpose = 'vault-bootstrap'): Promise<Mdbx2TransferBeginResult> {
    return this.beginInboundTransfer(sizeBytes, sha256, purpose, 15_000, opaqueHandle(vaultHandle, '保险库'));
  }

  async sendInboundChunk(transferId: string, offset: number, bytes: Uint8Array, timeoutMs = 30_000): Promise<Mdbx2TransferChunkResult> {
    if (!bytes.length || bytes.length > MDBX2_MAX_BINARY_CHUNK_BYTES) {
      throw new Mdbx2NativeHostError("transfer-chunk-invalid", "MDBX2 文件分块大小无效。", false);
    }
    const normalizedOffset = safeInteger(offset, "传输偏移");
    const result = transferChunkResult(await this.request("transfer.chunk", {
      transferId: opaqueHandle(transferId, "传输"),
      offset: normalizedOffset,
      dataBase64: bytesToBase64(bytes)
    }, timeoutMs));
    if (result.repeated) {
      if (result.acceptedBytes !== 0 || result.nextOffset < normalizedOffset + bytes.length) throw incompatibleResult("Native Host 传输重试分块边界无效。");
    } else if (result.acceptedBytes !== bytes.length || result.nextOffset !== normalizedOffset + bytes.length) {
      throw incompatibleResult("Native Host 传输分块边界无效。");
    }
    return result;
  }

  async finishInboundTransfer(transferId: string, timeoutMs = 60_000): Promise<Mdbx2TransferFinishResult> {
    return transferFinishResult(await this.request("transfer.finish", { transferId: opaqueHandle(transferId, "传输") }, timeoutMs));
  }

  async abortInboundTransfer(transferId: string, timeoutMs = 15_000): Promise<boolean> {
    const result = objectResult(await this.request("transfer.abort", { transferId: opaqueHandle(transferId, "传输") }, timeoutMs), "Native Host 中止传输响应无效。");
    return booleanResult(result.aborted, "Native Host 中止传输状态无效。");
  }

  async inspectVault(source: Mdbx2VaultSource, timeoutMs = 15_000): Promise<Mdbx2VaultInspection> {
    return vaultInspection(await this.request("vault.inspect", { source: vaultSource(source) }, timeoutMs));
  }

  async openVault(source: Mdbx2VaultSource, credential: Mdbx2VaultCredential, timeoutMs = 5 * 60_000): Promise<Mdbx2VaultSessionSummary> {
    return vaultSessionSummary(await this.request("vault.open", { source: vaultSource(source), credential }, timeoutMs));
  }

  async discardVault(vaultHandle: string, timeoutMs = 15_000): Promise<boolean> {
    const result = objectResult(await this.request("vault.discard", { vaultHandle: opaqueHandle(vaultHandle, "保险库") }, timeoutMs), "Native Host 丢弃工作副本响应无效。");
    return booleanResult(result.discarded, "Native Host 丢弃工作副本状态无效。");
  }

  async createVault(password: string, mode: Mdbx2TigaProfile = 'sky'): Promise<Mdbx2VaultSessionSummary> {
    if (typeof password !== 'string' || !password || new TextEncoder().encode(password).length > 64 * 1024 || !['sky', 'multi', 'power'].includes(mode)) {
      throw new Mdbx2NativeHostError('params-invalid', 'MDBX 新建参数无效。', false);
    }
    return vaultSessionSummary(await this.request('vault.create', { password, mode }, 5 * 60_000));
  }

  async vaultStatus(vaultHandle: string, timeoutMs = 15_000): Promise<Mdbx2VaultRuntimeStatus> {
    const result = objectResult(await this.request("vault.status", { vaultHandle: opaqueHandle(vaultHandle, "保险库") }, timeoutMs), "Native Host 保险库状态响应无效。");
    return {
      ...(result.vaultId == null ? {} : { vaultId: stringResult(result.vaultId, 128, "Native Host vault ID 无效。") }),
      vaultHandle: opaqueHandle(result.vaultHandle, "保险库"),
      open: booleanResult(result.open, "Native Host 保险库打开状态无效。"),
      available: booleanResult(result.available, "Native Host 保险库可用状态无效。")
    };
  }

  async vaultDiagnostics(vaultHandle: string, timeoutMs = 60_000): Promise<Mdbx2VaultDiagnosticsReport> {
    return vaultDiagnosticsReport(await this.request("vault.diagnostics", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库")
    }, timeoutMs));
  }

  async readWriteRevision(vaultHandle: string, timeoutMs = 15_000): Promise<Mdbx2WriteRevision> {
    await this.requireWriteRevisionSupport(vaultHandle);
    return writeRevisionResult(await this.request('vault.writeRevision', { vaultHandle: opaqueHandle(vaultHandle, '保险库') }, timeoutMs));
  }

  readContentMetadata(vaultHandle: string, input: Mdbx2ContentMetadataInput, signal?: AbortSignal): Promise<Mdbx2ContentMetadata> {
    return readMdbx2ContentMetadata(this, vaultHandle, input, signal);
  }

  readContentProfiles(vaultHandle: string, input: Mdbx2ContentProfilesInput, signal?: AbortSignal): Promise<Mdbx2ContentProfiles> {
    return readMdbx2ContentProfiles(this, vaultHandle, input, signal);
  }

  readContentAttachments(vaultHandle: string, input: Mdbx2ContentAttachmentsInput, signal?: AbortSignal): Promise<Mdbx2ContentAttachments> {
    return readMdbx2ContentAttachments(this, vaultHandle, input, signal);
  }

  readContentAttachmentBytes(vaultHandle: string, input: { writeRevision: Mdbx2WriteRevision; attachment: Mdbx2ContentAttachment }, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    return readMdbx2ContentAttachmentBytes(this, vaultHandle, input, signal);
  }

  private async requireWriteRevisionSupport(vaultHandle: string): Promise<void> {
    if (!(await this.hello(5_000, vaultHandle)).supportsVaultWriteRevision) throw new Mdbx2NativeHostError(
      'vault-revision-host-update-required', '本机助手不支持附件校验后的原子删除，请更新本机助手。', false);
  }

  async vaultTiga(vaultHandle: string, timeoutMs = 60_000): Promise<Mdbx2VaultTigaPosture> {
    return vaultTigaPosture(await this.request("vault.tiga", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库")
    }, timeoutMs));
  }

  async planHealthRepair(vaultHandle: string, timeoutMs = 60_000): Promise<Mdbx2HealthRepairPlan> {
    return healthRepairPlan(await this.request("health.repair.plan", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库")
    }, timeoutMs));
  }

  async applyHealthRepair(
    vaultHandle: string,
    planHandle: string,
    operationId: string,
    decisions: Mdbx2HealthRepairDecision[],
    timeoutMs = 5 * 60_000
  ): Promise<Mdbx2HealthRepairApplyResult> {
    if (!Array.isArray(decisions) || decisions.length > MDBX2_MAX_HEALTH_REPAIR_CONFLICTS) {
      throw new Mdbx2NativeHostError("params-invalid", "MDBX2 健康修复选择超过安全上限。", false);
    }
    const normalized = decisions.map((decision) => ({
      itemHandle: opaqueHandle(decision.itemHandle, "健康修复项"),
      choice: healthRepairChoice(decision.choice)
    }));
    if (new Set(normalized.map((decision) => decision.itemHandle)).size !== normalized.length) {
      throw new Mdbx2NativeHostError("params-invalid", "MDBX2 健康修复选择包含重复项目。", false);
    }
    return healthRepairApplyResult(await this.request("health.repair.apply", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      planHandle: opaqueHandle(planHandle, "健康修复计划"),
      operationId: opaqueHandle(operationId, "健康修复操作"),
      decisions: normalized
    }, timeoutMs));
  }

  async lockVault(vaultHandle: string, timeoutMs = 15_000): Promise<boolean> {
    const result = objectResult(await this.request("vault.lock", { vaultHandle: opaqueHandle(vaultHandle, "保险库") }, timeoutMs), "Native Host 锁定响应无效。");
    return booleanResult(result.locked, "Native Host 锁定状态无效。");
  }

  async listCollections(vaultHandle: string, input: { deleted?: boolean; excludeRoot?: boolean; pageSize?: number; cursor?: string } = {}, timeoutMs = 15_000): Promise<Mdbx2CollectionSummaryPage> {
    const pageSize = pageSizeValue(input.pageSize);
    return collectionSummaryPage(await this.request("collection.list", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      deleted: Boolean(input.deleted),
      excludeRoot: Boolean(input.excludeRoot),
      pageSize,
      cursor: input.cursor || null
    }, timeoutMs));
  }

  async createCollection(
    vaultHandle: string,
    operationId: string,
    collectionId: string,
    title: string,
    parentCollectionId?: string,
    timeoutMs = 60_000
  ): Promise<Mdbx2CollectionMutationResult> {
    return this.collectionMutation("collection.create", vaultHandle, operationId, collectionId, {
      title: collectionTitleValue(title),
      parentCollectionId: parentCollectionId ? domainIdentity(parentCollectionId, "父 Collection") : null
    }, timeoutMs);
  }

  async renameCollection(
    vaultHandle: string,
    operationId: string,
    collectionId: string,
    title: string,
    timeoutMs = 60_000
  ): Promise<Mdbx2CollectionMutationResult> {
    return this.collectionMutation("collection.rename", vaultHandle, operationId, collectionId, {
      title: collectionTitleValue(title)
    }, timeoutMs);
  }

  async moveCollection(
    vaultHandle: string,
    operationId: string,
    collectionId: string,
    parentCollectionId?: string,
    timeoutMs = 60_000
  ): Promise<Mdbx2CollectionMutationResult> {
    return this.collectionMutation("collection.move", vaultHandle, operationId, collectionId, {
      parentCollectionId: parentCollectionId ? domainIdentity(parentCollectionId, "父 Collection") : null
    }, timeoutMs);
  }

  async deleteCollection(
    vaultHandle: string,
    operationId: string,
    collectionId: string,
    timeoutMs = 60_000
  ): Promise<Mdbx2CollectionMutationResult> {
    return this.collectionMutation("collection.delete", vaultHandle, operationId, collectionId, {}, timeoutMs);
  }

  async restoreCollection(
    vaultHandle: string,
    operationId: string,
    collectionId: string,
    parentCollectionId?: string,
    timeoutMs = 60_000
  ): Promise<Mdbx2CollectionMutationResult> {
    return this.collectionMutation("collection.restore", vaultHandle, operationId, collectionId, {
      parentCollectionId: parentCollectionId ? domainIdentity(parentCollectionId, "父 Collection") : null
    }, timeoutMs);
  }

  private async collectionMutation(
    method: "collection.create" | "collection.rename" | "collection.move" | "collection.delete" | "collection.restore",
    vaultHandle: string,
    operationId: string,
    collectionId: string,
    input: Record<string, unknown>,
    timeoutMs: number
  ): Promise<Mdbx2CollectionMutationResult> {
    const normalizedOperationId = opaqueHandle(operationId, "Collection 操作");
    const normalizedCollectionId = domainIdentity(collectionId, "Collection");
    const result = collectionMutationResult(await this.request(method, {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: normalizedOperationId,
      collectionId: normalizedCollectionId,
      ...input
    }, timeoutMs));
    if (result.operationId !== normalizedOperationId || result.collection.collectionId !== normalizedCollectionId) {
      throw incompatibleResult("Native Host MDBX2 Collection 响应与请求目标不一致。");
    }
    return result;
  }

  async listObjects(vaultHandle: string, collectionId: string, input: { objectTypeId?: string; deleted?: boolean; pageSize?: number; cursor?: string } = {}, timeoutMs = 15_000): Promise<Mdbx2ObjectSummaryPage> {
    const pageSize = pageSizeValue(input.pageSize);
    return objectSummaryPage(await this.request("object.list", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      collectionId: domainIdentity(collectionId, "Collection"),
      objectTypeId: input.objectTypeId || null,
      deleted: Boolean(input.deleted),
      pageSize,
      cursor: input.cursor || null
    }, timeoutMs));
  }

  async revealObject(vaultHandle: string, objectId: string, timeoutMs = 30_000, syncRetained = false): Promise<Mdbx2ObjectRecord> {
    return objectRecord(await this.request("object.reveal", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      objectId: domainIdentity(objectId, "Object"), ...(syncRetained ? { syncRetained: true } : {})
    }, timeoutMs));
  }

  async upsertObject(vaultHandle: string, operationId: string, input: Mdbx2ObjectUpsertInput, timeoutMs = 60_000): Promise<Mdbx2ObjectWriteResult> {
    if (input.logicalObjectId.startsWith("native:") || input.expectedHeadCommitId) await this.requireInterop315Support(vaultHandle);
    await this.requireAtomicMoveSupport(vaultHandle, input);
    if (input.objectTypeId === "api-token") await this.requireApiTokenSupport(vaultHandle);
    const logicalObjectId = textResult(input.logicalObjectId, 4096, false, "逻辑 Object ID 无效。");
    const objectTypeId = textResult(input.objectTypeId, 512, false, "Object 类型无效。");
    const title = textResult(input.title, 64 * 1024, true, "Object 标题无效。");
    const payloadJson = textResult(input.payloadJson, MDBX2_MAX_OBJECT_PAYLOAD_BYTES, false, "Object 载荷无效。");
    return objectWriteResult(await this.request("object.upsert", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: opaqueHandle(operationId, "操作"),
      logicalObjectId,
      collectionId: input.collectionId ? domainIdentity(input.collectionId, "Collection") : null,
      objectTypeId,
      title,
      payloadJson,
      expectedHeadCommitId: input.expectedHeadCommitId,
      payloadSchemaVersion: input.payloadSchemaVersion,
      ...apiTokenWriteFields(input)
    }, timeoutMs));
  }

  private async requireInterop315Support(vaultHandle: string): Promise<void> {
    const capabilities = await this.hello(5_000, vaultHandle);
    if (!capabilities.supportsNativeObjectIdentity || !capabilities.supportsObjectRevisionPreconditions || !capabilities.supportsLosslessJson) throw new Mdbx2NativeHostError("interop-host-update-required", "本机助手需要更新，才能安全保留原生身份与数字精度。", false);
  }

  private async requireAtomicMoveSupport(vaultHandle: string, input: Mdbx2ObjectUpsertInput): Promise<void> {
    if (!input.collectionId || !(input.logicalObjectId.startsWith("native:") || input.expectedHeadCommitId)) return;
    if (!(await this.hello(5_000, vaultHandle)).supportsAtomicObjectAttachmentMove) throw new Mdbx2NativeHostError(
      "attachment-move-host-update-required", "请更新本机助手，以确保项目和附件一起移动。", false);
  }

  async deleteObject(vaultHandle: string, operationId: string, logicalObjectId: string, expectedHeadCommitId?: string, timeoutMs = 60_000): Promise<Mdbx2ObjectDeleteResult> {
    if (logicalObjectId.startsWith("native:") || expectedHeadCommitId) await this.requireInterop315Support(vaultHandle);
    if (logicalObjectId.startsWith("api-token:")) await this.requireApiTokenSupport(vaultHandle);
    return objectDeleteResult(await this.request("object.delete", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: opaqueHandle(operationId, "操作"),
      logicalObjectId: textResult(logicalObjectId, 4096, false, "逻辑 Object ID 无效。"),
      expectedHeadCommitId
    }, timeoutMs));
  }

  async restoreObject(vaultHandle: string, operationScope: string, input: Mdbx2ObjectRestoreInput, timeoutMs = 120_000): Promise<Mdbx2ObjectRestoreResult> {
    const capabilities = await this.hello(5_000, vaultHandle);
    if (!capabilities.supportsObjectRestore || !capabilities.supportsVaultWriteRevision) throw new Mdbx2NativeHostError(
      'object-restore-host-update-required', '本机助手不支持保留原始内容的恢复，请更新本机助手。', false);
    const result = await this.request('object.restore', {
      vaultHandle: opaqueHandle(vaultHandle, '保险库'), operationScope: sha256Value(operationScope, '操作范围'),
      objectId: domainIdentity(input.objectId, 'Object'), collectionId: domainIdentity(input.collectionId, 'Collection'),
      objectTypeId: textResult(input.objectTypeId, 512, false, 'Object 类型无效。'),
      expectedHeadCommitId: opaqueHandle(input.expectedHeadCommitId, '提交'), writeRevision: writeRevisionResult(input.writeRevision)
    }, timeoutMs);
    const restored = objectWriteResult(result);
    const operationId = opaqueHandle((result as Record<string, unknown>).operationId, '操作');
    if (restored.objectId !== input.objectId || restored.collectionId !== input.collectionId || restored.objectTypeId !== input.objectTypeId
      || restored.logicalObjectId !== `native:${input.objectId}`) throw new Mdbx2NativeHostError('object-restore-invalid', '原生恢复响应与项目不一致。', false);
    return { ...restored, operationId };
  }

  async restoreObjects(vaultHandle: string, operationScope: string, input: Mdbx2ObjectsRestoreInput, timeoutMs = 120_000): Promise<Mdbx2ObjectsRestoreResult> {
    const invalid = () => new Mdbx2NativeHostError('object-restore-invalid', '批量恢复的项目或响应不一致。', false);
    if (!input || !Array.isArray(input.objects) || !input.objects.length || input.objects.length > MDBX2_MAX_OBJECT_BATCH_MUTATIONS) throw invalid();
    const objects = input.objects.map(row => ({ objectId: domainIdentity(row.objectId, 'Object'),
      collectionId: domainIdentity(row.collectionId, 'Collection'), objectTypeId: textResult(row.objectTypeId, 512, false, 'Object 类型无效。'),
      expectedHeadCommitId: opaqueHandle(row.expectedHeadCommitId, '提交') }));
    if (new Set(objects.map(row => row.objectId)).size !== objects.length) throw invalid();
    const params = { vaultHandle: opaqueHandle(vaultHandle, '保险库'), operationScope: sha256Value(operationScope, '操作范围'),
      objects, writeRevision: writeRevisionResult(input.writeRevision) };
    const capabilities = await this.hello(5_000, vaultHandle);
    if (!capabilities.supportsObjectBatchRestore || !capabilities.supportsVaultWriteRevision) throw new Mdbx2NativeHostError(
      'object-restore-host-update-required', '本机助手不支持整组恢复，请更新本机助手。', false);
    const value = objectResult(await this.request('object.restoreBatch', params, timeoutMs), '批量恢复响应无效。');
    if (value.changed !== true || !Array.isArray(value.items) || value.items.length !== objects.length) throw invalid();
    const items = value.items.map((candidate, index) => {
      const item = objectResult(candidate, '批量恢复项目响应无效。'), expected = objects[index];
      if (item.kind !== 'restore' || item.changed !== true || item.objectId !== expected.objectId || item.collectionId !== expected.collectionId
        || item.objectTypeId !== expected.objectTypeId || item.logicalObjectId !== `native:${expected.objectId}`) throw invalid();
      return { kind: 'restore' as const, changed: true as const, logicalObjectId: `native:${expected.objectId}`,
        objectId: expected.objectId, collectionId: expected.collectionId, objectTypeId: expected.objectTypeId };
    });
    return { changed: true, operationId: opaqueHandle(value.operationId, '操作'), commitId: opaqueHandle(value.commitId, '提交'),
      alreadyCommitted: booleanResult(value.alreadyCommitted, '恢复幂等状态无效。'), items };
  }

  async mutateObjects(vaultHandle: string, operationScope: string, mutations: Mdbx2ObjectMutationInput[], timeoutMs = 120_000, writeRevision?: Mdbx2WriteRevision): Promise<Mdbx2ObjectBatchResult> {
    return objectBatchResult(await this.sendObjectBatch(vaultHandle, operationScope, mutations, timeoutMs, writeRevision));
  }

  async localWriteCapabilities(vaultHandle: string): Promise<{ version: 1; localEpoch: string; vaultId: string }> {
    const value = objectResult(await this.request('object.localCapabilities', { vaultHandle: opaqueHandle(vaultHandle, '保险库') }), '原生保存能力无效。');
    if (value.version !== 1) throw new Mdbx2NativeHostError('local-write-unsupported', '请更新本机助手后保存，原草稿已保留。', false);
    return { version: 1, localEpoch: opaqueHandle(value.localEpoch, '写入代'), vaultId: opaqueHandle(value.vaultId, '数据库') };
  }

  async acknowledgeLocalWrite(vaultHandle: string, localEpoch: string, scope: string, operationId: string): Promise<void> {
    const value = objectResult(await this.request('object.localAcknowledge', {
      vaultHandle: opaqueHandle(vaultHandle, '保险库'), localEpoch: opaqueHandle(localEpoch, '写入代'),
      scope: sha256Value(scope, '操作范围'), operationId: opaqueHandle(operationId, '操作')
    }), '保存确认无效。');
    if (value.retired !== true) throw new Mdbx2NativeHostError('local-write-ack-invalid', '保存确认无效，保留确认记录。', false);
  }

  async commitLocalObjects(vaultHandle: string, scope: string, mutations: Mdbx2ObjectMutationInput[], localEpoch: string, revision: Mdbx2WriteRevision): Promise<Mdbx2LocalBatchResult> {
    const value = objectResult(await this.sendObjectBatch(vaultHandle, scope, mutations, 120_000, revision, opaqueHandle(localEpoch, '写入代')), '原生保存终态无效。');
    return this.localBatchResult(value, scope, revision);
  }

  async inspectLocalObjects(vaultHandle: string, scope: string, mutations: Mdbx2ObjectMutationInput[], localEpoch: string, revision: Mdbx2WriteRevision, stop = false): Promise<Mdbx2LocalQueryResult> {
    // No capabilities call: it may initialize or retire native receipts. Old
    // hosts reject these distinct methods; never fall back to mutation replay.
    const value = objectResult(await this.sendObjectBatch(vaultHandle, scope, mutations, 30_000, revision,
      opaqueHandle(localEpoch, '写入代'), stop ? 'object.localStop' : 'object.localQuery'), '原生保存终态无效。');
    if (value.version !== 1 || value.vaultId !== revision.vaultId || value.scope !== scope)
      throw new Mdbx2NativeHostError('local-write-receipt-invalid', '原生保存回执身份不符，保留原操作。', false);
    const common = { version: 1 as const, vaultId: revision.vaultId, scope };
    if ((value.outcome === 'unrecorded' || value.outcome === 'retired') && value.operationId == null && value.result == null)
      return { ...common, outcome: value.outcome };
    if (!stop && value.outcome === 'prepared' && value.result == null)
      return { ...common, outcome: 'prepared', operationId: opaqueHandle(value.operationId, '操作') };
    return this.localBatchResult(value, scope, revision);
  }

  private localBatchResult(value: Record<string, unknown>, scope: string, revision: Mdbx2WriteRevision): Mdbx2LocalBatchResult {
    const operationId = opaqueHandle(value.operationId, '操作');
    if (value.version !== 1 || value.vaultId !== revision.vaultId || value.scope !== scope) throw new Mdbx2NativeHostError('local-write-receipt-invalid', '原生保存回执身份不符，保留原操作。', false);
    const common = { version: 1 as const, vaultId: revision.vaultId, scope, operationId };
    if (value.outcome === 'rejected' && value.result == null) return { ...common, outcome: 'rejected' };
    const result = objectBatchResult(value.result);
    if (result.operationId !== operationId || value.outcome !== 'committed' && value.outcome !== 'unchanged'
      || (value.outcome === 'committed') !== Boolean(result.commitId) || (value.outcome === 'committed') !== result.changed)
      throw new Mdbx2NativeHostError('local-write-receipt-invalid', '原生保存终态不一致，保留原操作。', false);
    return { ...common, outcome: value.outcome, result };
  }

  private async sendObjectBatch(vaultHandle: string, operationScope: string, mutations: Mdbx2ObjectMutationInput[], timeoutMs: number, writeRevision?: Mdbx2WriteRevision, localEpoch?: string, recovery?: 'object.localQuery' | 'object.localStop'): Promise<unknown> {
    if (!Array.isArray(mutations) || mutations.length < 1 || mutations.length > MDBX2_MAX_OBJECT_BATCH_MUTATIONS) {
      throw new Mdbx2NativeHostError("object-batch-invalid", "MDBX2 Object 批量数量无效。", false);
    }
    const revision = writeRevision === undefined ? undefined : writeRevisionResult(writeRevision);
    if (revision) {
      if (!localEpoch && mutations.some(mutation => mutation.kind !== 'delete')) throw new Mdbx2NativeHostError('object-batch-invalid', '数据库提交校验当前仅支持删除操作。', false);
      if (!recovery) await this.requireWriteRevisionSupport(vaultHandle);
    }
    if (!recovery) {
    if (mutations.some(mutation => mutation.logicalObjectId?.startsWith("api-token:") || (mutation.kind === "upsert" && mutation.objectTypeId === "api-token"))) await this.requireApiTokenSupport(vaultHandle);
    if (mutations.some(mutation => mutation.logicalObjectId?.startsWith("native:") || mutation.expectedHeadCommitId)) await this.requireInterop315Support(vaultHandle);
    for (const mutation of mutations) if (mutation.kind === "upsert") await this.requireAtomicMoveSupport(vaultHandle, mutation);
    }
    const normalized = mutations.map((mutation): Mdbx2ObjectMutationInput => {
      const logicalObjectId = textResult(mutation.logicalObjectId, 4096, false, "逻辑 Object ID 无效。");
      if (mutation.kind === "delete") return { kind: "delete", logicalObjectId, expectedHeadCommitId: mutation.expectedHeadCommitId };
      if (mutation.kind !== "upsert") throw new Mdbx2NativeHostError("object-batch-invalid", "MDBX2 Object 批量操作无效。", false);
      return {
        kind: "upsert",
        logicalObjectId,
        collectionId: mutation.collectionId ? domainIdentity(mutation.collectionId, "Collection") : undefined,
        objectTypeId: textResult(mutation.objectTypeId, 512, false, "Object 类型无效。"),
        title: textResult(mutation.title, 64 * 1024, true, "Object 标题无效。"),
        payloadJson: textResult(mutation.payloadJson, MDBX2_MAX_OBJECT_PAYLOAD_BYTES, false, "Object 载荷无效。"),
        expectedHeadCommitId: mutation.expectedHeadCommitId,
        payloadSchemaVersion: mutation.payloadSchemaVersion,
        ...apiTokenWriteFields(mutation)
      };
    });
    if (normalized.length > 1 && new TextEncoder().encode(JSON.stringify(normalized)).byteLength > MDBX2_MAX_OBJECT_BATCH_INTENT_BYTES) {
      throw new Mdbx2NativeHostError("object-batch-too-large", "MDBX2 Object 批量内容超过 Native Host 上限。", false);
    }
    return this.request(recovery || (localEpoch ? 'object.localBatch' : 'object.batch'), {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: null,
      operationScope: sha256Value(operationScope, "操作范围"),
      ...(revision ? { writeRevision: revision } : {}),
      ...(localEpoch ? { localEpoch } : {}),
      mutations: normalized.map((mutation) => mutation.kind === "upsert"
        ? { ...mutation, collectionId: mutation.collectionId || null }
        : mutation)
    }, timeoutMs);
  }

  async objectOperationStatus(vaultHandle: string, operationId: string, timeoutMs = 30_000): Promise<Mdbx2ObjectOperationStatus> {
    return objectOperationStatusResult(await this.request("object.operation.status", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: opaqueHandle(operationId, "操作")
    }, timeoutMs));
  }

  async resolveObjectOperation(vaultHandle: string, operationScope: string, timeoutMs = 30_000): Promise<Mdbx2ObjectOperationResolution> {
    return objectOperationResolutionResult(await this.request("object.operation.resolve", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationScope: sha256Value(operationScope, "操作范围")
    }, timeoutMs));
  }

  async listCommitHistory(
    vaultHandle: string,
    input: { pageSize?: number; cursor?: string } = {},
    timeoutMs = 30_000
  ): Promise<Mdbx2CommitHistoryPage> {
    return commitHistoryPage(await this.request("history.list", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      pageSize: historyPageSizeValue(input.pageSize),
      cursor: input.cursor || null
    }, timeoutMs));
  }

  async listCommitDiff(vaultHandle: string, commitId: string, timeoutMs = 30_000): Promise<Mdbx2CommitDiffResult> {
    return commitDiffResult(await this.request("history.diff", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      commitId: opaqueHandle(commitId, "Commit")
    }, timeoutMs));
  }

  async revertCommit(
    vaultHandle: string,
    operationId: string,
    commitId: string,
    timeoutMs = 120_000
  ): Promise<Mdbx2CommitRevertResult> {
    const normalizedOperationId = opaqueHandle(operationId, "历史恢复操作");
    const result = commitRevertResult(await this.request("history.revert", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      commitId: opaqueHandle(commitId, "Commit"),
      operationId: normalizedOperationId
    }, timeoutMs));
    if (result.operationId !== normalizedOperationId) {
      throw incompatibleResult("Native Host MDBX2 历史恢复响应与请求操作不一致。");
    }
    return result;
  }

  async listSnapshots(
    vaultHandle: string,
    input: { pageSize?: number; cursor?: string } = {},
    timeoutMs = 30_000
  ): Promise<Mdbx2ManagedSnapshotPage> {
    return managedSnapshotPage(await this.request("snapshot.list", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      pageSize: snapshotPageSizeValue(input.pageSize),
      cursor: input.cursor ? textResult(input.cursor, 4096, false, "MDBX2 快照游标无效。") : null
    }, timeoutMs));
  }

  async planAutomaticSnapshotPrune(
    vaultHandle: string,
    keepLatest = 0,
    timeoutMs = 30_000
  ): Promise<Mdbx2SnapshotPrunePlan> {
    const normalizedKeepLatest = snapshotPruneKeepLatestValue(keepLatest);
    const result = snapshotPrunePlanResult(await this.request("snapshot.prune.plan", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      keepLatest: normalizedKeepLatest
    }, timeoutMs));
    if (result.keepLatest !== normalizedKeepLatest) {
      throw incompatibleResult("Native Host MDBX2 自动快照清理计划与请求不匹配。");
    }
    return result;
  }

  async pruneAutomaticSnapshots(
    vaultHandle: string,
    planToken: string,
    keepLatest = 0,
    timeoutMs = 120_000
  ): Promise<Mdbx2SnapshotPruneResult> {
    const normalizedPlanToken = sha256Value(planToken, "自动快照清理计划");
    const normalizedKeepLatest = snapshotPruneKeepLatestValue(keepLatest);
    const result = snapshotPruneResult(await this.request("snapshot.prune.execute", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      planToken: normalizedPlanToken,
      keepLatest: normalizedKeepLatest
    }, timeoutMs));
    if (result.planToken !== normalizedPlanToken) {
      throw incompatibleResult("Native Host MDBX2 自动快照清理结果与计划不匹配。");
    }
    return result;
  }

  async listSnapshotStructure(
    vaultHandle: string,
    snapshotId: string,
    side: Mdbx2SnapshotStructureSide,
    input: { pageSize?: number; cursor?: string } = {},
    timeoutMs = 30_000
  ): Promise<Mdbx2SnapshotStructurePage> {
    const normalizedSnapshotId = opaqueHandle(snapshotId, "快照");
    const normalizedSide = snapshotStructureSideValue(side);
    const result = snapshotStructurePage(await this.request("snapshot.structure", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      snapshotId: normalizedSnapshotId,
      side: normalizedSide,
      pageSize: snapshotStructurePageSizeValue(input.pageSize),
      cursor: input.cursor ? textResult(input.cursor, 4096, false, "MDBX2 快照结构游标无效。") : null
    }, timeoutMs));
    if (result.snapshotId !== normalizedSnapshotId || result.side !== normalizedSide) {
      throw incompatibleResult("Native Host MDBX2 快照结构响应与请求不匹配。");
    }
    return result;
  }

  async createSnapshot(
    vaultHandle: string,
    operationId: string,
    name: string,
    timeoutMs = 120_000
  ): Promise<Mdbx2SnapshotCreateResult> {
    const normalizedOperationId = opaqueHandle(operationId, "快照操作");
    const normalizedName = name.trim();
    if (new TextEncoder().encode(normalizedName).byteLength > MDBX2_MAX_SNAPSHOT_NAME_BYTES) {
      throw new Mdbx2NativeHostError("snapshot-name-invalid", "MDBX2 快照名称超过 96 字节。", false);
    }
    const result = snapshotCreateResult(await this.request("snapshot.create", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: normalizedOperationId,
      name: normalizedName
    }, timeoutMs));
    if (result.operationId !== normalizedOperationId) throw incompatibleResult("Native Host MDBX2 快照创建响应与请求不匹配。");
    return result;
  }

  async deleteSnapshot(
    vaultHandle: string,
    operationId: string,
    snapshotId: string,
    timeoutMs = 120_000
  ): Promise<Mdbx2SnapshotDeleteResult> {
    const normalizedOperationId = opaqueHandle(operationId, "快照操作");
    const normalizedSnapshotId = opaqueHandle(snapshotId, "快照");
    const result = snapshotDeleteResult(await this.request("snapshot.delete", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: normalizedOperationId,
      snapshotId: normalizedSnapshotId
    }, timeoutMs));
    if (result.operationId !== normalizedOperationId || result.snapshotId !== normalizedSnapshotId) {
      throw incompatibleResult("Native Host MDBX2 快照删除响应与请求不匹配。");
    }
    return result;
  }

  async restoreSnapshot(
    vaultHandle: string,
    operationId: string,
    snapshotId: string,
    timeoutMs = 5 * 60_000
  ): Promise<Mdbx2SnapshotRestoreResult> {
    const normalizedOperationId = opaqueHandle(operationId, "快照操作");
    const normalizedSnapshotId = opaqueHandle(snapshotId, "快照");
    const result = snapshotRestoreResult(await this.request("snapshot.restore", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: normalizedOperationId,
      snapshotId: normalizedSnapshotId
    }, timeoutMs));
    if (result.operationId !== normalizedOperationId || result.snapshotId !== normalizedSnapshotId) {
      throw incompatibleResult("Native Host MDBX2 快照恢复响应与请求不匹配。");
    }
    return result;
  }

  async listConflicts(
    vaultHandle: string,
    input: { pageSize?: number; cursor?: string } = {},
    timeoutMs = 30_000
  ): Promise<Mdbx2ConflictSummaryPage> {
    return conflictSummaryPage(await this.request("conflict.list", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      pageSize: conflictPageSizeValue(input.pageSize),
      cursor: input.cursor || null
    }, timeoutMs));
  }

  async reviewConflict(vaultHandle: string, conflictId: string) {
    const id = opaqueHandle(conflictId, '冲突');
    return readConflictReview(await this.request('conflict.review', { vaultHandle:opaqueHandle(vaultHandle, '保险库'), conflictId:id }), id);
  }

  async resolveReviewedConflict(vaultHandle: string, input: Mdbx2ConflictDecision) {
    const decision = snapshotConflictDecision(input);
    return readReviewedConflictResult(await this.request('conflict.resolveReviewed', { vaultHandle:opaqueHandle(vaultHandle, '保险库'), decision }), decision);
  }

  async resolveConflict(
    vaultHandle: string,
    operationId: string,
    conflictId: string,
    choice: Mdbx2ConflictResolutionChoice,
    timeoutMs = 30_000
  ): Promise<Mdbx2ConflictResolutionResult> {
    return conflictResolutionResult(await this.request("conflict.resolve", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: opaqueHandle(operationId, "冲突解决操作"),
      conflictId: opaqueHandle(conflictId, "冲突"),
      choice: conflictResolutionChoiceValue(choice)
    }, timeoutMs));
  }

  async listAttachments(
    vaultHandle: string,
    collectionId: string,
    objectId: string,
    input: { pageSize?: number; cursor?: string } = {},
    timeoutMs = 30_000
  ): Promise<Mdbx2AttachmentSummaryPage> {
    return attachmentSummaryPage(await this.request("attachment.list", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      collectionId: domainIdentity(collectionId, "Collection"),
      objectId: domainIdentity(objectId, "Object"),
      pageSize: attachmentPageSizeValue(input.pageSize),
      cursor: input.cursor ? textResult(input.cursor, 4096, false, "MDBX2 附件游标无效。") : null
    }, timeoutMs));
  }

  async beginAttachmentRead(
    vaultHandle: string,
    attachmentId: string,
    timeoutMs = 120_000
  ): Promise<Mdbx2AttachmentReadBeginResult> {
    const normalizedAttachmentId = opaqueHandle(attachmentId, "附件");
    const result = attachmentReadBeginResult(await this.request("attachment.read.begin", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      attachmentId: normalizedAttachmentId
    }, timeoutMs));
    if (result.attachmentId !== normalizedAttachmentId) throw incompatibleResult("Native Host MDBX2 附件读取响应与请求不匹配。");
    return result;
  }

  async readAttachmentChunk(
    readHandle: string,
    offset: number,
    maxBytes = MDBX2_MAX_BINARY_CHUNK_BYTES,
    timeoutMs = 30_000
  ): Promise<Mdbx2AttachmentReadChunkResult> {
    const normalizedReadHandle = opaqueHandle(readHandle, "附件读取");
    const normalizedOffset = safeInteger(offset, "附件偏移");
    const result = attachmentReadChunkResult(await this.request("attachment.read.chunk", {
      readHandle: normalizedReadHandle,
      offset: normalizedOffset,
      maxBytes: binaryChunkSize(maxBytes)
    }, timeoutMs));
    if (result.readHandle !== normalizedReadHandle || result.offset !== normalizedOffset) {
      throw incompatibleResult("Native Host MDBX2 附件分块响应与请求不匹配。");
    }
    return result;
  }

  async releaseAttachmentRead(readHandle: string, timeoutMs = 15_000): Promise<boolean> {
    const result = objectResult(await this.request("attachment.read.release", {
      readHandle: opaqueHandle(readHandle, "附件读取")
    }, timeoutMs), "Native Host MDBX2 附件读取释放响应无效。");
    return booleanResult(result.released, "Native Host MDBX2 附件读取释放状态无效。");
  }

  async beginAttachmentUpload(
    vaultHandle: string,
    input: Mdbx2AttachmentUploadBeginInput,
    timeoutMs = 30_000
  ): Promise<Mdbx2AttachmentUploadBeginResult> {
    const normalized = attachmentUploadInput(input);
    const result = attachmentUploadBeginResult(await this.request("attachment.upload.begin", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      ...normalized,
      mediaType: normalized.mediaType || null,
      sha256: normalized.sha256 || null
    }, timeoutMs));
    if (result.operationId !== normalized.operationId || result.attachmentId !== normalized.attachmentId) {
      throw incompatibleResult("Native Host MDBX2 附件上传响应与请求不匹配。");
    }
    return result;
  }

  async sendAttachmentUploadChunk(
    transferId: string,
    offset: number,
    bytes: Uint8Array,
    timeoutMs = 30_000
  ): Promise<Mdbx2AttachmentUploadChunkResult> {
    if (!bytes.length || bytes.length > MDBX2_MAX_BINARY_CHUNK_BYTES) {
      throw new Mdbx2NativeHostError("attachment-upload-chunk-invalid", "MDBX2 附件分块大小无效。", false);
    }
    const normalizedTransferId = opaqueHandle(transferId, "附件上传");
    const result = attachmentUploadChunkResult(await this.request("attachment.upload.chunk", {
      transferId: normalizedTransferId,
      offset: safeInteger(offset, "附件上传偏移"),
      dataBase64: bytesToBase64(bytes)
    }, timeoutMs));
    if (result.transferId !== normalizedTransferId) throw incompatibleResult("Native Host MDBX2 附件上传分块响应与请求不匹配。");
    if (result.repeated) {
      if (result.acceptedBytes !== 0 || result.nextOffset < offset + bytes.length) throw incompatibleResult("Native Host MDBX2 附件重试分块边界无效。");
    } else if (result.acceptedBytes !== bytes.length || result.nextOffset !== offset + bytes.length) {
      throw incompatibleResult("Native Host MDBX2 附件上传分块边界无效。");
    }
    return result;
  }

  async finishAttachmentUpload(transferId: string, timeoutMs = 5 * 60_000): Promise<Mdbx2AttachmentMutationResult> {
    const normalizedTransferId = opaqueHandle(transferId, "附件上传");
    const result = attachmentMutationResult(await this.request("attachment.upload.finish", {
      transferId: normalizedTransferId
    }, timeoutMs));
    if (result.transferId !== normalizedTransferId) throw incompatibleResult("Native Host MDBX2 附件上传完成响应与请求不匹配。");
    return result;
  }

  async abortAttachmentUpload(transferId: string, timeoutMs = 15_000): Promise<boolean> {
    const result = objectResult(await this.request("attachment.upload.abort", {
      transferId: opaqueHandle(transferId, "附件上传")
    }, timeoutMs), "Native Host MDBX2 附件上传中止响应无效。");
    return booleanResult(result.aborted, "Native Host MDBX2 附件上传中止状态无效。");
  }

  async deleteAttachment(
    vaultHandle: string,
    operationId: string,
    attachmentId: string,
    timeoutMs = 120_000
  ): Promise<Mdbx2AttachmentMutationResult> {
    const normalizedOperationId = opaqueHandle(operationId, "附件操作");
    const normalizedAttachmentId = opaqueHandle(attachmentId, "附件");
    const result = attachmentMutationResult(await this.request("attachment.delete", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      operationId: normalizedOperationId,
      attachmentId: normalizedAttachmentId
    }, timeoutMs));
    if (result.operationId !== normalizedOperationId || result.attachment.attachmentId !== normalizedAttachmentId) {
      throw incompatibleResult("Native Host MDBX2 附件删除响应与请求不匹配。");
    }
    return result;
  }

  async readOutputFile(
    vaultHandle: string,
    stateHandle: string,
    remoteBinding: string,
    fileHandle: string,
    offset: number,
    maxBytes = MDBX2_MAX_BINARY_CHUNK_BYTES,
    timeoutMs = 30_000
  ): Promise<Mdbx2TransferReadResult> {
    const result = transferReadResult(await this.request("transfer.read", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      stateHandle: opaqueHandle(stateHandle, "同步状态"),
      remoteBinding: sha256Value(remoteBinding, "远端绑定"),
      fileHandle: opaqueHandle(fileHandle, "文件"),
      offset: safeInteger(offset, "文件偏移"),
      maxBytes: binaryChunkSize(maxBytes)
    }, timeoutMs));
    if (result.offset !== offset) throw incompatibleResult("Native Host 文件读取偏移发生变化。");
    return result;
  }

  async releaseFile(fileHandle: string, timeoutMs = 15_000): Promise<boolean> {
    const result = objectResult(await this.request("transfer.release", {
      fileHandle: opaqueHandle(fileHandle, "文件")
    }, timeoutMs), "Native Host 文件释放响应无效。");
    return booleanResult(result.released, "Native Host 文件释放状态无效。");
  }

  async prepareCompleteBackup(vaultHandle: string): Promise<Mdbx2CompleteBackupDescriptor> {
    if (!(await this.hello(5_000, vaultHandle)).supportsCompleteBackup) throw new Mdbx2NativeHostError(
      "complete-backup-host-update-required", "请更新本机助手后使用 MDBX2 完整备份。", false);
    return completeBackupDescriptor(await this.request("vault.export.begin", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库")
    }, 5 * 60_000));
  }

  async readCompleteBackup(vaultHandle: string, fileHandle: string, offset: number, maxBytes: number): Promise<Mdbx2CompleteBackupChunk> {
    const value = objectResult(await this.request("vault.export.read", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"), fileHandle: opaqueHandle(fileHandle, "文件"),
      offset: safeInteger(offset, "文件偏移"), maxBytes: safeInteger(maxBytes, "分段大小")
    }, 30_000), "完整备份分段响应无效。");
    return { ...completeBackupDescriptor(value),
      offset: safeInteger(value.offset, "文件偏移"), nextOffset: safeInteger(value.nextOffset, "后续偏移"),
      eof: booleanResult(value.eof, "文件结束标记无效。"),
      dataBase64: textResult(value.dataBase64, 349528, false, "备份分段无效。") };
  }

  async releaseCompleteBackup(fileHandle: string): Promise<boolean> {
    const value = objectResult(await this.request("vault.export.release", { fileHandle: opaqueHandle(fileHandle, "文件") }, 15_000), "备份释放响应无效。");
    return booleanResult(value.released, "备份释放状态无效。");
  }

  async registerSyncState(vaultHandle: string, remoteBinding: string, stateHandle?: string, timeoutMs = 30_000): Promise<Mdbx2SyncStateStatus> {
    return syncStateStatus(await this.request("sync.state.register", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      stateHandle: stateHandle ? opaqueHandle(stateHandle, "同步状态") : null,
      remoteBinding: sha256Value(remoteBinding, "远端绑定")
    }, timeoutMs));
  }

  async syncStateStatus(vaultHandle: string, stateHandle: string, remoteBinding: string, timeoutMs = 15_000): Promise<Mdbx2SyncStateStatus> {
    return syncStateStatus(await this.request("sync.state.status", syncStateParams(vaultHandle, stateHandle, remoteBinding), timeoutMs));
  }

  async prepareSyncBootstrap(vaultHandle: string, remoteBinding: string, stateHandle?: string, timeoutMs = 5 * 60_000): Promise<Mdbx2SyncBootstrapPrepareResult> {
    const value = objectResult(await this.request("sync.bootstrap.prepare", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      stateHandle: stateHandle ? opaqueHandle(stateHandle, "同步状态") : null,
      remoteBinding: sha256Value(remoteBinding, "远端绑定")
    }, timeoutMs), "Native Host MDBX2 bootstrap 响应无效。");
    return {
      stateHandle: opaqueHandle(value.stateHandle, "同步状态"),
      vaultId: textResult(value.vaultId, 128, false, "MDBX2 vault ID 无效。"),
      deviceId: textResult(value.deviceId, 128, false, "MDBX2 device ID 无效。"),
      file: outputFileDescriptor(value.file, "sync-bootstrap")
    };
  }

  async commitSyncBootstrap(vaultHandle: string, stateHandle: string, remoteBinding: string, fileHandle: string, timeoutMs = 30_000): Promise<Mdbx2SyncStateStatus> {
    return syncStateStatus(await this.request("sync.bootstrap.commit", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      fileHandle: opaqueHandle(fileHandle, "文件")
    }, timeoutMs));
  }

  async prepareSyncSegment(vaultHandle: string, stateHandle: string, remoteBinding: string, timeoutMs = 60_000): Promise<Mdbx2SyncSegmentPrepareResult> {
    return syncSegmentPrepareResult(await this.request("sync.segment.prepare", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      pageSize: MDBX2_SYNC_SEGMENT_PAGE_SIZE
    }, timeoutMs));
  }

  async commitSyncSegment(vaultHandle: string, stateHandle: string, remoteBinding: string, fileHandle: string, payloadSha256: string, timeoutMs = 30_000): Promise<{ committed: true; hasMore: boolean }> {
    const value = objectResult(await this.request("sync.segment.commit", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      fileHandle: opaqueHandle(fileHandle, "文件"),
      payloadSha256: sha256Value(payloadSha256, "增量段摘要")
    }, timeoutMs), "Native Host MDBX2 增量段提交响应无效。");
    if (value.committed !== true) throw incompatibleResult("Native Host MDBX2 增量段提交状态无效。");
    return { committed: true, hasMore: booleanResult(value.hasMore, "MDBX2 后续增量段状态无效。") };
  }

  async listSyncStreams(vaultHandle: string, stateHandle: string, remoteBinding: string, timeoutMs = 15_000): Promise<Mdbx2RemoteStreamSummary[]> {
    const value = objectResult(await this.request("sync.stream.list", syncStateParams(vaultHandle, stateHandle, remoteBinding), timeoutMs), "Native Host MDBX2 远端流列表无效。");
    if (!Array.isArray(value.items) || value.items.length > 4_096) throw incompatibleResult("Native Host MDBX2 远端流数量无效。");
    return value.items.map(remoteStreamSummary);
  }

  async blockSyncStream(
    vaultHandle: string,
    stateHandle: string,
    remoteBinding: string,
    descriptor: { deviceId: string; generationId: string; sequence: number; digest: string; reason: string },
    timeoutMs = 15_000
  ): Promise<Mdbx2RemoteStreamSummary> {
    return remoteStreamSummary(await this.request("sync.stream.block", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      deviceId: remoteComponent(descriptor.deviceId, "设备 ID"),
      generationId: remoteComponent(descriptor.generationId, "传输 ID"),
      sequence: safeInteger(descriptor.sequence, "增量段序号"),
      digest: sha256Value(descriptor.digest, "增量段摘要"),
      reason: textResult(descriptor.reason, 512, false, "远端流阻止原因无效。")
    }, timeoutMs));
  }

  async inspectSyncSegment(vaultHandle: string, fileHandle: string, timeoutMs = 30_000): Promise<Mdbx2SyncSegmentDescriptor> {
    return syncSegmentDescriptor(await this.request("sync.segment.inspect", {
      vaultHandle: opaqueHandle(vaultHandle, "保险库"),
      fileHandle: opaqueHandle(fileHandle, "文件")
    }, timeoutMs));
  }

  async applySyncSegment(
    vaultHandle: string,
    stateHandle: string,
    remoteBinding: string,
    fileHandle: string,
    descriptor: { deviceId: string; generationId: string; sequence: number; digest: string },
    timeoutMs = 60_000
  ): Promise<Mdbx2SyncSegmentApplyResult> {
    return syncSegmentApplyResult(await this.request("sync.segment.apply", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      fileHandle: opaqueHandle(fileHandle, "文件"),
      deviceId: remoteComponent(descriptor.deviceId, "设备 ID"),
      generationId: remoteComponent(descriptor.generationId, "传输 ID"),
      sequence: safeInteger(descriptor.sequence, "增量段序号"),
      digest: sha256Value(descriptor.digest, "增量段摘要")
    }, timeoutMs));
  }

  async acknowledgeSyncSegment(
    vaultHandle: string,
    stateHandle: string,
    remoteBinding: string,
    descriptor: { deviceId: string; generationId: string; sequence: number; digest: string },
    timeoutMs = 15_000
  ): Promise<Mdbx2RemoteStreamSummary> {
    return remoteStreamSummary(await this.request("sync.segment.acknowledge", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      deviceId: remoteComponent(descriptor.deviceId, "设备 ID"),
      generationId: remoteComponent(descriptor.generationId, "传输 ID"),
      sequence: safeInteger(descriptor.sequence, "增量段序号"),
      digest: sha256Value(descriptor.digest, "增量段摘要")
    }, timeoutMs));
  }

  async listExternalBlobs(vaultHandle: string, stateHandle: string, remoteBinding: string, cursor?: string, timeoutMs = 30_000): Promise<Mdbx2ExternalBlobReferencePage> {
    return externalBlobReferencePage(await this.request("sync.blob.list", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      cursor: cursor ? sha256Value(cursor, "Blob 游标") : null,
      pageSize: MDBX2_BLOB_REFERENCE_PAGE_SIZE
    }, timeoutMs));
  }

  async readExternalBlob(
    vaultHandle: string,
    stateHandle: string,
    remoteBinding: string,
    blobId: string,
    totalSize: number,
    offset: number,
    maxBytes = MDBX2_MAX_BINARY_CHUNK_BYTES,
    timeoutMs = 30_000
  ): Promise<Mdbx2ExternalBlobChunk> {
    return externalBlobChunk(await this.request("sync.blob.read", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      blobId: sha256Value(blobId, "Blob ID"),
      totalSize: remoteBlobSize(totalSize),
      offset: safeInteger(offset, "Blob 偏移"),
      maxBytes: binaryChunkSize(maxBytes)
    }, timeoutMs));
  }

  async markRemoteBlobVerified(vaultHandle: string, stateHandle: string, remoteBinding: string, blobId: string, totalSize: number, timeoutMs = 15_000): Promise<void> {
    const value = objectResult(await this.request("sync.blob.remote.verify", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      blobId: sha256Value(blobId, "Blob ID"),
      totalSize: remoteBlobSize(totalSize)
    }, timeoutMs), "Native Host MDBX2 Blob 验证响应无效。");
    if (value.remoteVerified !== true || value.blobId !== blobId || value.totalSize !== totalSize) throw incompatibleResult("Native Host MDBX2 Blob 验证状态无效。");
  }

  async beginExternalBlobReceive(vaultHandle: string, stateHandle: string, remoteBinding: string, blobId: string, totalSize: number, timeoutMs = 15_000): Promise<Mdbx2ExternalBlobReceiveState> {
    return externalBlobReceiveState(await this.request("sync.blob.receive.begin", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      blobId: sha256Value(blobId, "Blob ID"),
      totalSize: remoteBlobSize(totalSize)
    }, timeoutMs));
  }

  async writeExternalBlobReceiveChunk(
    vaultHandle: string,
    stateHandle: string,
    remoteBinding: string,
    blobId: string,
    totalSize: number,
    offset: number,
    bytes: Uint8Array,
    finalize: boolean,
    timeoutMs = 30_000
  ): Promise<Mdbx2ExternalBlobReceiveState> {
    if (!bytes.length || bytes.length > MDBX2_MAX_BINARY_CHUNK_BYTES) throw new Mdbx2NativeHostError("blob-chunk-invalid", "MDBX2 Blob 分块大小无效。", false);
    return externalBlobReceiveState(await this.request("sync.blob.receive.chunk", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      blobId: sha256Value(blobId, "Blob ID"),
      totalSize: remoteBlobSize(totalSize),
      offset: safeInteger(offset, "Blob 偏移"),
      dataBase64: bytesToBase64(bytes),
      finalize
    }, timeoutMs));
  }

  async abortExternalBlobReceive(vaultHandle: string, stateHandle: string, remoteBinding: string, blobId: string, timeoutMs = 15_000): Promise<boolean> {
    const value = objectResult(await this.request("sync.blob.receive.abort", {
      ...syncStateParams(vaultHandle, stateHandle, remoteBinding),
      blobId: sha256Value(blobId, "Blob ID")
    }, timeoutMs), "Native Host MDBX2 Blob 中止响应无效。");
    return booleanResult(value.aborted, "Native Host MDBX2 Blob 中止状态无效。");
  }

  /** Read capabilities without retiring a shared browser Worker lease. */
  async status(timeoutMs = 5_000, ownerVaultHandle?: string): Promise<Mdbx2HostStatus> {
    try {
      const capabilities = await this.hello(timeoutMs, ownerVaultHandle);
      return {
        availability: "ready",
        hostName: MDBX2_NATIVE_HOST_NAME,
        message: "Monica MDBX2 连接已就绪并通过版本检查。",
        capabilities
      };
    } catch (error) {
      const nativeError = error instanceof Mdbx2NativeHostError ? error : mdbx2NativeConnectionError(error, this.hostLabel);
      return {
        availability: nativeError.code === "native-host-not-installed"
          ? "not-installed"
          : nativeError.code === "native-host-incompatible" || nativeError.code === "native-host-forbidden"
            ? "incompatible"
            : "unavailable",
        hostName: MDBX2_NATIVE_HOST_NAME,
        message: nativeError.message
      };
    }
  }

  /** Only for a disposable client. Shared application clients use status(). */
  async probe(timeoutMs = 5_000): Promise<Mdbx2HostStatus> {
    try { return await this.status(timeoutMs); } finally { this.close(); }
  }

  // ownerVaultHandle is local routing context for unbound operations. The
  // native implementation deliberately never includes it in the wire request.
  async request(method: Mdbx2NativeMethod, params: Record<string, unknown>, timeoutMs = 15_000, _ownerVaultHandle?: string): Promise<unknown> {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 100 || timeoutMs > 5 * 60_000) {
      throw new Mdbx2NativeHostError("native-timeout-invalid", "Native Host 请求超时设置无效。", false);
    }
    const port = this.ensurePort();
    const requestId = this.createRequestId();
    const request: Mdbx2NativeRequest = { protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId, method, params };
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        // The port is shared by concurrent requests, so a timeout only fails
        // its own request; closing here would abort long in-flight operations
        // (the host replies sequentially). A late reply hits an unknown
        // requestId and is dropped by onMessage.
        this.pending.delete(requestId);
        reject(new Mdbx2NativeHostError("native-request-timeout", "Native Host 请求超时。", true));
      }, timeoutMs);
      this.pending.set(requestId, { resolve, reject, timeoutId });
      try {
        port.postMessage(request);
      } catch (error) {
        clearTimeout(timeoutId);
        this.pending.delete(requestId);
        reject(mdbx2NativeConnectionError(error, this.hostLabel));
        this.close();
      }
    });
  }

  close(): void {
    const port = this.port;
    this.port = undefined;
    this.helloCache.clear();
    if (port) {
      port.onMessage.removeListener(this.onMessage);
      port.onDisconnect.removeListener(this.onDisconnect);
      try { port.disconnect(); } catch { /* Port may already be closed. */ }
    }
    this.rejectPending(new Mdbx2NativeHostError("native-host-closed", "Native Host 会话已关闭。", true));
  }

  private ensurePort(): Mdbx2NativePort {
    if (this.port) return this.port;
    try {
      const port = this.runtime.connectNative(this.hostName);
      port.onMessage.addListener(this.onMessage);
      port.onDisconnect.addListener(this.onDisconnect);
      this.port = port;
      return port;
    } catch (error) {
      throw mdbx2NativeConnectionError(error, this.hostLabel);
    }
  }

  private readonly onMessage = (message: never): void => {
    let response;
    try {
      response = parseMdbx2NativeResponse(message);
    } catch (error) {
      this.rejectPending(error instanceof Error ? error : new Error("Native Host 响应无效。"));
      this.close();
      return;
    }
    const pending = this.pending.get(response.requestId);
    if (!pending) return;
    this.pending.delete(response.requestId);
    clearTimeout(pending.timeoutId);
    if (response.ok) pending.resolve(response.result);
    else pending.reject(new Mdbx2NativeHostError(response.error.code, response.error.message, response.error.retryable));
  };

  private readonly onDisconnect = (): void => {
    const message = this.runtime.disconnectErrorMessage();
    const port = this.port;
    this.port = undefined;
    this.helloCache.clear();
    if (port) {
      port.onMessage.removeListener(this.onMessage);
      port.onDisconnect.removeListener(this.onDisconnect);
    }
    this.rejectPending(mdbx2NativeConnectionError(message || "Native Host 连接已断开。", this.hostLabel));
  };

  private rejectPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timeoutId);
      pending.reject(error);
    }
    this.pending.clear();
  }
}

export function createChromeMdbx2NativeRuntime(): Mdbx2NativeRuntime {
  return {
    connectNative: (hostName) => chrome.runtime.connectNative(hostName) as unknown as Mdbx2NativePort,
    disconnectErrorMessage: () => chrome.runtime.lastError?.message
  };
}

function transferBeginResult(input: unknown): Mdbx2TransferBeginResult {
  const value = objectResult(input, "Native Host 传输开始响应无效。");
  const maxChunkBytes = safeInteger(value.maxChunkBytes, "分块上限");
  if (maxChunkBytes !== MDBX2_MAX_BINARY_CHUNK_BYTES) throw incompatibleResult("Native Host 分块上限发生变化。");
  return {
    transferId: opaqueHandle(value.transferId, "传输"),
    nextOffset: safeInteger(value.nextOffset, "传输偏移"),
    maxChunkBytes: MDBX2_MAX_BINARY_CHUNK_BYTES
  };
}

function transferChunkResult(input: unknown): Mdbx2TransferChunkResult {
  const value = objectResult(input, "Native Host 传输分块响应无效。");
  return {
    nextOffset: safeInteger(value.nextOffset, "传输偏移"),
    acceptedBytes: safeInteger(value.acceptedBytes, "已接收字节数"),
    repeated: booleanResult(value.repeated, "Native Host 分块重试状态无效。")
  };
}

function transferFinishResult(input: unknown): Mdbx2TransferFinishResult {
  const value = objectResult(input, "Native Host 传输完成响应无效。");
  const sha256 = stringResult(value.sha256, 64, "Native Host 文件摘要无效。");
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw incompatibleResult("Native Host 文件摘要无效。");
  return {
    fileHandle: opaqueHandle(value.fileHandle, "文件"),
    purpose: transferPurpose(value.purpose),
    sizeBytes: safeInteger(value.sizeBytes, "文件大小"),
    sha256
  };
}

function transferReadResult(input: unknown): Mdbx2TransferReadResult {
  const value = objectResult(input, "Native Host 文件读取响应无效。");
  const descriptor = outputFileDescriptor(value, value.purpose === "sync-bootstrap" ? "sync-bootstrap" : "sync-segment");
  const dataBase64 = textResult(value.dataBase64, Math.ceil(MDBX2_MAX_BINARY_CHUNK_BYTES / 3) * 4 + 4, false, "Native Host 文件分块无效。");
  const bytes = decodeBoundedBase64(dataBase64, MDBX2_MAX_BINARY_CHUNK_BYTES, "Native Host 文件分块无效。");
  const offset = safeInteger(value.offset, "文件偏移");
  const nextOffset = safeInteger(value.nextOffset, "文件下一偏移");
  if (nextOffset !== offset + bytes.length || nextOffset > descriptor.sizeBytes) throw incompatibleResult("Native Host 文件分块边界无效。");
  const eof = booleanResult(value.eof, "Native Host 文件结束状态无效。");
  if (eof !== (nextOffset === descriptor.sizeBytes)) throw incompatibleResult("Native Host 文件结束边界无效。");
  return { ...descriptor, offset, dataBase64, nextOffset, eof };
}

function completeBackupDescriptor(input: unknown): Mdbx2CompleteBackupDescriptor {
  const value = objectResult(input, "完整备份描述无效。");
  const sizeBytes = safeInteger(value.sizeBytes, "备份大小");
  const blobCount = safeInteger(value.blobCount, "附件块数量");
  if (value.purpose !== "vault-backup" || (value.format !== "mdbx" && value.format !== "zip") ||
    sizeBytes < 1 || sizeBytes > 512 * 1024 * 1024 || (value.format === "mdbx") !== (blobCount === 0)) {
    throw incompatibleResult("完整备份格式或大小无效，请更新本机组件。");
  }
  return { fileHandle: opaqueHandle(value.fileHandle, "备份"), purpose: "vault-backup", format: value.format,
    blobCount, sizeBytes, sha256: sha256Value(textResult(value.sha256, 64, false, "备份摘要无效。"), "备份摘要") };
}

function outputFileDescriptor(input: unknown, expectedPurpose?: Mdbx2OutputFileDescriptor["purpose"]): Mdbx2OutputFileDescriptor {
  const value = objectResult(input, "Native Host 文件描述无效。");
  const purpose = value.purpose === "sync-bootstrap" || value.purpose === "sync-segment" ? value.purpose : undefined;
  if (!purpose || expectedPurpose && purpose !== expectedPurpose) throw incompatibleResult("Native Host 文件用途无效。");
  return {
    fileHandle: opaqueHandle(value.fileHandle, "文件"),
    purpose,
    sizeBytes: positiveSafeInteger(value.sizeBytes, "文件大小"),
    sha256: sha256Result(value.sha256, "文件摘要")
  };
}

function syncStateStatus(input: unknown): Mdbx2SyncStateStatus {
  const value = objectResult(input, "Native Host MDBX2 同步状态无效。");
  return {
    stateHandle: opaqueHandle(value.stateHandle, "同步状态"),
    vaultHandle: opaqueHandle(value.vaultHandle, "保险库"),
    vaultId: textResult(value.vaultId, 128, false, "MDBX2 vault ID 无效。"),
    deviceId: textResult(value.deviceId, 128, false, "MDBX2 device ID 无效。"),
    initialized: booleanResult(value.initialized, "MDBX2 初始化状态无效。"),
    hasLocalChanges: booleanResult(value.hasLocalChanges, "MDBX2 本机修改状态无效。"),
    pendingBootstrap: booleanResult(value.pendingBootstrap, "MDBX2 bootstrap 等待状态无效。"),
    pendingSegment: booleanResult(value.pendingSegment, "MDBX2 增量段等待状态无效。"),
    pendingRemoteAcknowledgement: booleanResult(value.pendingRemoteAcknowledgement, "MDBX2 远端确认状态无效。"),
    remoteStreamCount: safeInteger(value.remoteStreamCount, "MDBX2 远端流数量"),
    blockedStreamCount: safeInteger(value.blockedStreamCount, "MDBX2 受阻远端流数量"),
    blobTransferCount: safeInteger(value.blobTransferCount, "MDBX2 Blob 传输数量"),
    verifiedRemoteBlobCount: safeInteger(value.verifiedRemoteBlobCount, "MDBX2 已验证 Blob 数量")
  };
}

function syncSegmentPrepareResult(input: unknown): Mdbx2SyncSegmentPrepareResult {
  const value = objectResult(input, "Native Host MDBX2 增量段准备响应无效。");
  const stateHandle = opaqueHandle(value.stateHandle, "同步状态");
  const hasSegment = booleanResult(value.hasSegment, "MDBX2 增量段存在状态无效。");
  if (!hasSegment) return { hasSegment: false, stateHandle };
  return { hasSegment: true, stateHandle, ...syncSegmentDescriptor(value) };
}

function syncSegmentDescriptor(input: unknown): Mdbx2SyncSegmentDescriptor {
  const value = objectResult(input, "Native Host MDBX2 增量段描述无效。");
  return {
    file: outputFileDescriptor(value.file, "sync-segment"),
    vaultId: textResult(value.vaultId, 128, false, "MDBX2 增量段 vault ID 无效。"),
    sourceDeviceId: remoteComponentResult(value.sourceDeviceId, "MDBX2 增量段设备 ID"),
    transferId: remoteComponentResult(value.transferId, "MDBX2 增量段传输 ID"),
    segmentIndex: safeInteger(value.segmentIndex, "MDBX2 增量段序号"),
    isLast: booleanResult(value.isLast, "MDBX2 增量段结束状态无效。"),
    commitCount: safeInteger(value.commitCount, "MDBX2 Commit 数量"),
    deltaCount: safeInteger(value.deltaCount, "MDBX2 state delta 数量"),
    payloadSha256: sha256Result(value.payloadSha256, "MDBX2 增量段载荷摘要")
  };
}

function remoteStreamSummary(input: unknown): Mdbx2RemoteStreamSummary {
  const value = objectResult(input, "Native Host MDBX2 远端流摘要无效。");
  const deviceId = remoteComponentResult(value.deviceId, "MDBX2 远端流设备 ID");
  const generationId = remoteComponentResult(value.generationId, "MDBX2 远端流传输 ID");
  const streamId = textResult(value.streamId, 513, false, "MDBX2 远端流 ID 无效。");
  if (streamId !== `${deviceId}/${generationId}`) throw incompatibleResult("Native Host MDBX2 远端流 ID 不一致。");
  return {
    streamId,
    deviceId,
    generationId,
    nextSequence: safeInteger(value.nextSequence, "MDBX2 远端流下一序号"),
    lastAppliedDigest: optionalSha256(value.lastAppliedDigest, "MDBX2 远端流最近摘要"),
    blockedReason: optionalString(value.blockedReason, 512, "MDBX2 远端流受阻原因")
  };
}

function syncSegmentApplyResult(input: unknown): Mdbx2SyncSegmentApplyResult {
  const value = objectResult(input, "Native Host MDBX2 增量段应用响应无效。");
  const status = value.status === "applied" || value.status === "duplicate" || value.status === "blocked" ? value.status : undefined;
  if (!status) throw incompatibleResult("Native Host MDBX2 增量段应用状态无效。");
  return {
    status,
    appliedCommits: safeInteger(value.appliedCommits, "MDBX2 已应用 Commit 数量"),
    skippedCommits: safeInteger(value.skippedCommits, "MDBX2 已跳过 Commit 数量"),
    conflictCount: safeInteger(value.conflictCount, "MDBX2 冲突数量"),
    missingParentCount: safeInteger(value.missingParentCount, "MDBX2 缺失父 Commit 数量"),
    pendingAcknowledgement: booleanResult(value.pendingAcknowledgement, "MDBX2 远端确认等待状态无效。"),
    blockedReason: optionalString(value.blockedReason, 512, "MDBX2 增量段受阻原因")
  };
}

function externalBlobReferencePage(input: unknown): Mdbx2ExternalBlobReferencePage {
  const value = objectResult(input, "Native Host MDBX2 Blob 分页响应无效。");
  if (!Array.isArray(value.items) || value.items.length > MDBX2_BLOB_REFERENCE_PAGE_SIZE) throw incompatibleResult("Native Host MDBX2 Blob 分页大小无效。");
  return {
    rawReferenceCount: safeInteger(value.rawReferenceCount, "MDBX2 Blob 原始引用数量"),
    uniqueReferenceCount: safeInteger(value.uniqueReferenceCount, "MDBX2 Blob 唯一引用数量"),
    items: value.items.map((candidate) => {
      const item = objectResult(candidate, "Native Host MDBX2 Blob 引用无效。");
      const state = item.state === "available" || item.state === "missing" || item.state === "size-mismatch" ? item.state : undefined;
      if (!state) throw incompatibleResult("Native Host MDBX2 Blob 状态无效。");
      return {
        blobId: sha256Result(item.blobId, "MDBX2 Blob ID"),
        totalSize: optionalRemoteBlobSize(item.totalSize),
        state,
        remoteVerified: booleanResult(item.remoteVerified, "MDBX2 Blob 远端验证状态无效。")
      };
    }),
    nextCursor: optionalSha256(value.nextCursor, "MDBX2 Blob 游标")
  };
}

function externalBlobChunk(input: unknown): Mdbx2ExternalBlobChunk {
  const value = objectResult(input, "Native Host MDBX2 Blob 分块响应无效。");
  const dataBase64 = textResult(value.dataBase64, Math.ceil(MDBX2_MAX_BINARY_CHUNK_BYTES / 3) * 4 + 4, false, "MDBX2 Blob 分块无效。");
  const bytes = decodeBoundedBase64(dataBase64, MDBX2_MAX_BINARY_CHUNK_BYTES, "MDBX2 Blob 分块无效。");
  const offset = safeInteger(value.offset, "MDBX2 Blob 偏移");
  const nextOffset = safeInteger(value.nextOffset, "MDBX2 Blob 下一偏移");
  const totalSize = remoteBlobSize(value.totalSize);
  if (nextOffset !== offset + bytes.length || nextOffset > totalSize) throw incompatibleResult("Native Host MDBX2 Blob 分块边界无效。");
  const isLast = booleanResult(value.isLast, "MDBX2 Blob 结束状态无效。");
  if (isLast !== (nextOffset === totalSize)) throw incompatibleResult("Native Host MDBX2 Blob 结束边界无效。");
  return { blobId: sha256Result(value.blobId, "MDBX2 Blob ID"), totalSize, offset, dataBase64, nextOffset, isLast };
}

function externalBlobReceiveState(input: unknown): Mdbx2ExternalBlobReceiveState {
  const value = objectResult(input, "Native Host MDBX2 Blob 接收状态无效。");
  const totalSize = remoteBlobSize(value.totalSize);
  const nextOffset = safeInteger(value.nextOffset, "MDBX2 Blob 接收偏移");
  if (nextOffset > totalSize) throw incompatibleResult("Native Host MDBX2 Blob 接收偏移无效。");
  const complete = booleanResult(value.complete, "MDBX2 Blob 接收完成状态无效。");
  if (complete !== (nextOffset === totalSize)) throw incompatibleResult("Native Host MDBX2 Blob 接收完成边界无效。");
  return { blobId: sha256Result(value.blobId, "MDBX2 Blob ID"), totalSize, nextOffset, complete };
}

function transferPurpose(value: unknown): Mdbx2InboundTransferPurpose {
  if (value === "vault-bootstrap" || value === "sync-segment") return value;
  throw incompatibleResult("Native Host 文件用途无效。");
}

function windowsHelloStatus(input: unknown): Mdbx2WindowsHelloStatus {
  const value = objectResult(input, "Windows Hello 状态响应无效。");
  const reason = value.reason === "windows-only" || value.reason === "platform-authenticator-unavailable" || value.reason === "not-enrolled" || value.reason === "binding-record-invalid" || value.reason === "ready"
    ? value.reason
    : undefined;
  if (value.version !== MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION || value.rpId !== MDBX2_WINDOWS_HELLO_RP_ID || !reason) throw incompatibleResult("Windows Hello 状态响应版本或 RP ID 无效。");
  return {
    version: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION,
    supported: booleanResult(value.supported, "Windows Hello 支持状态"),
    available: booleanResult(value.available, "Windows Hello 可用状态"),
    enrolled: booleanResult(value.enrolled, "Windows Hello 注册状态"),
    bindingIdPresent: booleanResult(value.bindingIdPresent, "Windows Hello 绑定状态"),
    rpId: MDBX2_WINDOWS_HELLO_RP_ID,
    reason
  };
}

function windowsHelloEnrollment(input: unknown, bindingId: string): Mdbx2WindowsHelloEnrollment {
  const value = objectResult(input, "Windows Hello 注册响应无效。");
  if (value.version !== MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION || value.bindingId !== bindingId || value.rpId !== MDBX2_WINDOWS_HELLO_RP_ID || value.verified !== true) throw incompatibleResult("Windows Hello 注册响应与请求不一致。");
  return {
    version: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION,
    bindingId,
    rpId: MDBX2_WINDOWS_HELLO_RP_ID,
    enrolledAtUnixSeconds: safeInteger(value.enrolledAtUnixSeconds, "Windows Hello 注册时间"),
    verified: true
  };
}

function windowsHelloVerification(input: unknown, bindingId: string): Mdbx2WindowsHelloVerification {
  const value = objectResult(input, "Windows Hello 验证响应无效。");
  const proofId = opaqueHandle(value.proofId, "Windows Hello 验证证明");
  const expiresAtUnixSeconds = safeInteger(value.expiresAtUnixSeconds, "Windows Hello 证明有效期");
  if (value.version !== MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION || value.bindingId !== bindingId || value.verified !== true || expiresAtUnixSeconds <= 0) throw incompatibleResult("Windows Hello 验证响应与请求不一致。");
  return { version: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION, verified: true, bindingId, proofId, expiresAtUnixSeconds };
}

function vaultInspection(input: unknown): Mdbx2VaultInspection {
  const value = objectResult(input, "Native Host 保险库检查响应无效。");
  const source = objectResult(value.source, "Native Host 保险库来源无效。");
  const kind = source.kind === "file" || source.kind === "vault" ? source.kind : undefined;
  if (!kind) throw incompatibleResult("Native Host 保险库来源类型无效。");
  const formatVersion = importableFormatVersion(value.formatVersion);
  const unlockMethods = inspectUnlockMethods(value.unlockMethods);
  if (value.initialized !== true || value.unknownCriticalExtensions !== false || value.targetFormatVersion !== MDBX2_FORMAT_VERSION) {
    throw incompatibleResult("Native Host 返回了非可导入 MDBX 保险库检查结果。");
  }
  return {
    source: { kind, handle: opaqueHandle(source.handle, "来源") },
    initialized: true,
    formatVersion,
    schemaVersion: optionalInteger(value.schemaVersion, "Schema 版本"),
    minReaderVersion: optionalString(value.minReaderVersion, 64, "最低读取版本"),
    minWriterVersion: optionalString(value.minWriterVersion, 64, "最低写入版本"),
    requiresUpgrade: booleanResult(value.requiresUpgrade, "升级状态无效。"),
    unknownCriticalExtensions: false,
    targetFormatVersion: MDBX2_FORMAT_VERSION,
    targetSchemaVersion: safeInteger(value.targetSchemaVersion, "目标 Schema 版本"),
    unlockMethods,
    portableUnlockAvailable: value.portableUnlockAvailable == null
      ? unlockMethods.includes("password") || unlockMethods.includes("pin")
      : booleanResult(value.portableUnlockAvailable, "可移植解锁状态无效。")
  };
}

function importableFormatVersion(value: unknown): MdbxImportableFormatVersion {
  if (typeof value === "string" && (MDBX_IMPORTABLE_FORMAT_VERSIONS as readonly string[]).includes(value)) return value as MdbxImportableFormatVersion;
  throw incompatibleResult("Native Host 返回了非可导入 MDBX 保险库检查结果。");
}

function inspectUnlockMethods(value: unknown): MdbxInspectedUnlockMethod[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw incompatibleResult("Native Host 解锁方式列表无效。");
  const methods: MdbxInspectedUnlockMethod[] = [];
  for (const item of value) {
    if (item !== "pin" && item !== "password" && item !== "security-key" && item !== "password-security-key") {
      throw incompatibleResult("Native Host 解锁方式无效。");
    }
    if (!methods.includes(item)) methods.push(item);
  }
  return methods;
}

function vaultSessionSummary(input: unknown): Mdbx2VaultSessionSummary {
  const value = exactObjectResult(input, [
    "vaultHandle", "vaultId", "deviceId", "migrated", "preUpgradeBackupCreated",
    "checkedAtUnixSeconds", "fileSizeBytes", "formatVersion", "schemaVersion", "health", "diagnostics"
  ], "Native Host 保险库打开响应无效。");
  const report = vaultDiagnosticsReportValue(value);
  return {
    ...report,
    vaultHandle: opaqueHandle(value.vaultHandle, "保险库"),
    vaultId: stringResult(value.vaultId, 128, "Native Host vault ID 无效。"),
    deviceId: stringResult(value.deviceId, 128, "Native Host device ID 无效。"),
    migrated: booleanResult(value.migrated, "迁移状态无效。"),
    preUpgradeBackupCreated: booleanResult(value.preUpgradeBackupCreated, "升级备份状态无效。")
  };
}

function vaultDiagnosticsReport(input: unknown): Mdbx2VaultDiagnosticsReport {
  let encodedBytes: number;
  try {
    encodedBytes = new TextEncoder().encode(JSON.stringify(input)).byteLength;
  } catch {
    throw incompatibleResult("Native Host MDBX2 诊断响应无法编码。");
  }
  if (encodedBytes > MDBX2_MAX_VAULT_DIAGNOSTICS_RESULT_BYTES) {
    throw incompatibleResult("Native Host MDBX2 诊断响应超过安全上限。");
  }
  const value = exactObjectResult(input, [
    "checkedAtUnixSeconds", "fileSizeBytes", "formatVersion", "schemaVersion", "health", "diagnostics"
  ], "Native Host MDBX2 诊断响应无效。");
  return vaultDiagnosticsReportValue(value);
}

function vaultDiagnosticsReportValue(value: Record<string, unknown>): Mdbx2VaultDiagnosticsReport {
  if (value.formatVersion !== MDBX2_FORMAT_VERSION) throw incompatibleResult("Native Host 返回了非 MDBX2 诊断数据。");
  const checkedAtUnixSeconds = safeInteger(value.checkedAtUnixSeconds, "诊断检查时间");
  if (checkedAtUnixSeconds > MAX_JAVASCRIPT_DATE_UNIX_SECONDS) {
    throw incompatibleResult("Native Host MDBX2 诊断检查时间无效。");
  }
  const health = vaultHealthSummary(value.health);
  const diagnostics = exactObjectResult(value.diagnostics, [
    "commitCount", "tombstoneCount", "branchCount", "deviceCount", "snapshotCount", "unresolvedConflictCount",
    "projectCount", "folderCount", "deletedProjectCount", "entryCount", "deletedEntryCount", "attachmentCount",
    "deletedAttachmentCount", "externalAttachmentCount", "originalAttachmentBytes", "storedAttachmentBytes"
  ], "Native Host MDBX2 诊断统计无效。");
  const count = (key: string) => safeInteger(diagnostics[key], `诊断字段 ${key}`);
  const projectCount = count("projectCount");
  const folderCount = count("folderCount");
  const attachmentCount = count("attachmentCount");
  const externalAttachmentCount = count("externalAttachmentCount");
  if (folderCount > projectCount || externalAttachmentCount > attachmentCount) {
    throw incompatibleResult("Native Host MDBX2 诊断统计关系无效。");
  }
  return {
    checkedAtUnixSeconds,
    fileSizeBytes: safeInteger(value.fileSizeBytes, "MDBX2 本机文件大小"),
    formatVersion: MDBX2_FORMAT_VERSION,
    schemaVersion: safeInteger(value.schemaVersion, "Schema 版本"),
    health,
    diagnostics: {
      commitCount: count("commitCount"), tombstoneCount: count("tombstoneCount"), branchCount: count("branchCount"), deviceCount: count("deviceCount"),
      snapshotCount: count("snapshotCount"), unresolvedConflictCount: count("unresolvedConflictCount"), projectCount, folderCount,
      deletedProjectCount: count("deletedProjectCount"), entryCount: count("entryCount"), deletedEntryCount: count("deletedEntryCount"),
      attachmentCount, deletedAttachmentCount: count("deletedAttachmentCount"), externalAttachmentCount,
      originalAttachmentBytes: count("originalAttachmentBytes"), storedAttachmentBytes: count("storedAttachmentBytes")
    }
  };
}

function vaultHealthSummary(input: unknown): Mdbx2VaultHealthSummary {
  const health = exactObjectResult(input, [
    "healthy", "issueCount", "infoCount", "warningCount", "errorCount", "criticalCount", "categories", "issueKinds"
  ], "Native Host MDBX2 健康摘要无效。");
  const issueCount = safeInteger(health.issueCount, "健康问题数量");
  const infoCount = safeInteger(health.infoCount, "健康提示数量");
  const warningCount = safeInteger(health.warningCount, "健康警告数量");
  const errorCount = safeInteger(health.errorCount, "健康错误数量");
  const criticalCount = safeInteger(health.criticalCount, "健康严重问题数量");
  if (infoCount + warningCount + errorCount + criticalCount !== issueCount) {
    throw incompatibleResult("Native Host MDBX2 健康严重级别合计无效。");
  }
  const healthy = booleanResult(health.healthy, "保险库健康状态无效。");
  if (healthy !== (errorCount === 0 && criticalCount === 0)) {
    throw incompatibleResult("Native Host MDBX2 健康状态与严重级别不一致。");
  }
  if (!Array.isArray(health.categories) || health.categories.length > MDBX2_MAX_VAULT_DIAGNOSTIC_CATEGORIES) {
    throw incompatibleResult("Native Host MDBX2 健康类别数量无效。");
  }
  const seenCategories = new Set<Mdbx2VaultHealthCategory>();
  const categories = health.categories.map((candidate) => {
    const row = exactObjectResult(candidate, ["category", "count", "highestSeverity"], "Native Host MDBX2 健康类别无效。");
    const category = vaultHealthCategory(row.category);
    if (seenCategories.has(category)) throw incompatibleResult("Native Host MDBX2 健康类别重复。");
    seenCategories.add(category);
    const count = safeInteger(row.count, "健康类别数量");
    if (count < 1) throw incompatibleResult("Native Host MDBX2 健康类别数量无效。");
    return { category, count, highestSeverity: vaultHealthSeverity(row.highestSeverity) };
  });
  if (categories.reduce((sum, row) => sum + row.count, 0) !== issueCount) {
    throw incompatibleResult("Native Host MDBX2 健康类别合计无效。");
  }
  if (!Array.isArray(health.issueKinds) || health.issueKinds.length > MDBX2_MAX_VAULT_HEALTH_ISSUE_KINDS) {
    throw incompatibleResult("Native Host MDBX2 健康原因数量无效。");
  }
  const seenIssueKinds = new Set<Mdbx2VaultHealthIssueKind>();
  const issueKinds = health.issueKinds.map((candidate) => {
    const row = exactObjectResult(candidate, ["kind", "count", "highestSeverity"], "Native Host MDBX2 健康原因无效。");
    const kind = vaultHealthIssueKind(row.kind);
    if (seenIssueKinds.has(kind)) throw incompatibleResult("Native Host MDBX2 健康原因重复。");
    seenIssueKinds.add(kind);
    const count = safeInteger(row.count, "健康原因数量");
    if (count < 1) throw incompatibleResult("Native Host MDBX2 健康原因数量无效。");
    return { kind, count, highestSeverity: vaultHealthSeverity(row.highestSeverity) };
  });
  if (issueKinds.reduce((sum, row) => sum + row.count, 0) !== issueCount) {
    throw incompatibleResult("Native Host MDBX2 健康原因合计无效。");
  }
  const highestCountSeverity = criticalCount ? "critical" : errorCount ? "error" : warningCount ? "warning" : "info";
  const highestCategorySeverity = categories.reduce(
    (highest, row) => Math.max(highest, vaultHealthSeverityRank(row.highestSeverity)),
    0
  );
  if (issueCount && highestCategorySeverity !== vaultHealthSeverityRank(highestCountSeverity)) {
    throw incompatibleResult("Native Host MDBX2 健康类别严重级别不一致。");
  }
  const highestIssueKindSeverity = issueKinds.reduce(
    (highest, row) => Math.max(highest, vaultHealthSeverityRank(row.highestSeverity)),
    0
  );
  if (issueCount && highestIssueKindSeverity !== vaultHealthSeverityRank(highestCountSeverity)) {
    throw incompatibleResult("Native Host MDBX2 健康原因严重级别不一致。");
  }
  return { healthy, issueCount, infoCount, warningCount, errorCount, criticalCount, categories, issueKinds };
}

function healthRepairPlan(input: unknown): Mdbx2HealthRepairPlan {
  boundedEncodedResultBytes(input, MDBX2_MAX_HEALTH_REPAIR_RESULT_BYTES, "健康修复计划");
  const value = exactObjectResult(input, [
    "planHandle", "canApply", "itemCount", "automaticCount", "conflictCount", "blockerCount",
    "automatic", "conflicts", "blockers"
  ], "Native Host MDBX2 健康修复计划无效。");
  const canApply = booleanResult(value.canApply, "健康修复可执行状态无效。");
  const itemCount = safeInteger(value.itemCount, "健康修复项目数量");
  const automaticCount = safeInteger(value.automaticCount, "健康修复自动项目数量");
  const conflictCount = safeInteger(value.conflictCount, "健康修复冲突数量");
  const blockerCount = safeInteger(value.blockerCount, "健康修复阻断数量");
  if (
    itemCount > MDBX2_MAX_HEALTH_REPAIR_ITEMS ||
    automaticCount > itemCount ||
    conflictCount > MDBX2_MAX_HEALTH_REPAIR_CONFLICTS ||
    automaticCount + conflictCount !== itemCount
  ) {
    throw incompatibleResult("Native Host MDBX2 健康修复数量关系无效。");
  }
  const planHandle = value.planHandle === null || value.planHandle === undefined
    ? undefined
    : opaqueHandle(value.planHandle, "健康修复计划");
  if (canApply !== (itemCount > 0 && blockerCount === 0) || canApply !== Boolean(planHandle)) {
    throw incompatibleResult("Native Host MDBX2 健康修复可执行状态不一致。");
  }
  if (!Array.isArray(value.automatic) || value.automatic.length > automaticCount) {
    throw incompatibleResult("Native Host MDBX2 自动修复摘要无效。");
  }
  const automaticKeys = new Set<string>();
  const automatic = value.automatic.map((candidate) => {
    const row = exactObjectResult(candidate, ["kind", "objectType", "itemCount", "tombstoneCount"], "Native Host MDBX2 自动修复摘要无效。");
    const kind = healthRepairKind(row.kind);
    if (kind === "active-object-tombstone-conflict") throw incompatibleResult("Native Host 将冲突错误标记为自动修复。");
    const objectType = healthRepairObjectType(row.objectType);
    const rowItemCount = safeInteger(row.itemCount, "自动修复摘要数量");
    const tombstoneCount = safeInteger(row.tombstoneCount, "自动修复 Tombstone 数量");
    if (rowItemCount < 1 || rowItemCount > automaticCount) {
      throw incompatibleResult("Native Host MDBX2 自动修复摘要数量无效。");
    }
    if (
      (kind === "missing-tombstone" && tombstoneCount !== 0) ||
      (kind === "duplicate-tombstones" && tombstoneCount < rowItemCount * 2)
    ) {
      throw incompatibleResult("Native Host MDBX2 自动修复 Tombstone 数量无效。");
    }
    const key = `${kind}\n${objectType}`;
    if (automaticKeys.has(key)) throw incompatibleResult("Native Host MDBX2 自动修复摘要重复。");
    automaticKeys.add(key);
    return { kind, objectType, itemCount: rowItemCount, tombstoneCount };
  });
  if (automatic.reduce((sum, row) => sum + row.itemCount, 0) !== automaticCount) {
    throw incompatibleResult("Native Host MDBX2 自动修复摘要合计无效。");
  }
  if (!Array.isArray(value.conflicts) || value.conflicts.length > MDBX2_MAX_HEALTH_REPAIR_CONFLICTS) {
    throw incompatibleResult("Native Host MDBX2 健康修复冲突列表无效。");
  }
  if (value.conflicts.length !== (canApply ? conflictCount : 0)) {
    throw incompatibleResult("Native Host MDBX2 健康修复冲突披露状态无效。");
  }
  const conflictHandles = new Set<string>();
  const conflicts = value.conflicts.map((candidate) => {
    const row = exactObjectResult(candidate, ["itemHandle", "kind", "objectType", "tombstoneCount"], "Native Host MDBX2 健康修复冲突无效。");
    const itemHandle = opaqueHandle(row.itemHandle, "健康修复项");
    if (conflictHandles.has(itemHandle)) throw incompatibleResult("Native Host MDBX2 健康修复项重复。");
    conflictHandles.add(itemHandle);
    const kind = healthRepairKind(row.kind);
    if (kind !== "active-object-tombstone-conflict") throw incompatibleResult("Native Host MDBX2 健康修复冲突类型无效。");
    const tombstoneCount = safeInteger(row.tombstoneCount, "冲突 Tombstone 数量");
    if (tombstoneCount < 1) throw incompatibleResult("Native Host MDBX2 健康修复冲突数量无效。");
    return { itemHandle, kind, objectType: healthRepairObjectType(row.objectType), tombstoneCount };
  });
  if (!Array.isArray(value.blockers) || value.blockers.length > MDBX2_MAX_VAULT_DIAGNOSTIC_CATEGORIES) {
    throw incompatibleResult("Native Host MDBX2 健康修复阻断摘要无效。");
  }
  const blockerCategories = new Set<Mdbx2VaultHealthCategory>();
  const blockers = value.blockers.map((candidate) => {
    const row = exactObjectResult(candidate, ["category", "count"], "Native Host MDBX2 健康修复阻断摘要无效。");
    const category = vaultHealthCategory(row.category);
    if (blockerCategories.has(category)) throw incompatibleResult("Native Host MDBX2 健康修复阻断类别重复。");
    blockerCategories.add(category);
    const count = safeInteger(row.count, "健康修复阻断数量");
    if (count < 1 || count > blockerCount) throw incompatibleResult("Native Host MDBX2 健康修复阻断数量无效。");
    return { category, count };
  });
  if (blockers.reduce((sum, row) => sum + row.count, 0) !== blockerCount) {
    throw incompatibleResult("Native Host MDBX2 健康修复阻断摘要合计无效。");
  }
  return { planHandle, canApply, itemCount, automaticCount, conflictCount, blockerCount, automatic, conflicts, blockers };
}

function healthRepairApplyResult(input: unknown): Mdbx2HealthRepairApplyResult {
  boundedEncodedResultBytes(input, MDBX2_MAX_HEALTH_REPAIR_RESULT_BYTES, "健康修复结果");
  const value = exactObjectResult(input, [
    "status", "repairedCount", "alreadyApplied", "recoveryPointCreated", "health"
  ], "Native Host MDBX2 健康修复结果无效。");
  if (value.status !== "applied" || value.recoveryPointCreated !== true) {
    throw incompatibleResult("Native Host MDBX2 健康修复结果状态无效。");
  }
  const repairedCount = safeInteger(value.repairedCount, "健康修复完成数量");
  if (repairedCount < 1 || repairedCount > MDBX2_MAX_HEALTH_REPAIR_ITEMS) {
    throw incompatibleResult("Native Host MDBX2 健康修复完成数量无效。");
  }
  return {
    status: "applied",
    repairedCount,
    alreadyApplied: booleanResult(value.alreadyApplied, "健康修复重试状态无效。"),
    recoveryPointCreated: true,
    health: vaultHealthSummary(value.health)
  };
}

function healthRepairKind(input: unknown): Mdbx2HealthRepairKind {
  if (typeof input !== "string" || !(MDBX2_HEALTH_REPAIR_KINDS as readonly string[]).includes(input)) {
    throw incompatibleResult("Native Host MDBX2 健康修复类型无效。");
  }
  return input as Mdbx2HealthRepairKind;
}

function healthRepairObjectType(input: unknown): Mdbx2HealthRepairObjectType {
  if (typeof input !== "string" || !(MDBX2_HEALTH_REPAIR_OBJECT_TYPES as readonly string[]).includes(input)) {
    throw incompatibleResult("Native Host MDBX2 健康修复对象类型无效。");
  }
  return input as Mdbx2HealthRepairObjectType;
}

function healthRepairChoice(input: unknown): Mdbx2HealthRepairChoice {
  if (input !== "keep-content" && input !== "delete-object") {
    throw new Mdbx2NativeHostError("params-invalid", "MDBX2 健康修复选择无效。", false);
  }
  return input;
}

function vaultTigaPosture(input: unknown): Mdbx2VaultTigaPosture {
  let encodedBytes: number;
  try {
    encodedBytes = new TextEncoder().encode(JSON.stringify(input)).byteLength;
  } catch {
    throw incompatibleResult("Native Host MDBX2 Tiga 安全态势响应无法编码。");
  }
  if (encodedBytes > MDBX2_MAX_VAULT_TIGA_RESULT_BYTES) {
    throw incompatibleResult("Native Host MDBX2 Tiga 安全态势响应超过安全上限。");
  }

  const value = exactObjectResult(input, [
    "checkedAtUnixSeconds", "profile", "compliance", "hasException", "warningCount", "unlock", "policy", "browser"
  ], "Native Host MDBX2 Tiga 安全态势响应无效。");
  const checkedAtUnixSeconds = safeInteger(value.checkedAtUnixSeconds, "Tiga 检查时间");
  if (checkedAtUnixSeconds > MAX_JAVASCRIPT_DATE_UNIX_SECONDS) {
    throw incompatibleResult("Native Host MDBX2 Tiga 检查时间无效。");
  }
  const profile = tigaProfileResult(value.profile);
  const compliance = tigaComplianceResult(value.compliance);
  const hasException = booleanResult(value.hasException, "Tiga 例外状态无效。");
  const warningCount = uint32Result(value.warningCount, "Tiga 策略警告数量");
  if (hasException !== (compliance === "exception") || (compliance !== "compliant" && warningCount < 1)) {
    throw incompatibleResult("Native Host MDBX2 Tiga 合规状态关系无效。");
  }

  const unlockValue = exactObjectResult(value.unlock, [
    "mode", "configuredMethods", "hasPortableUnlock", "hasSecurityKeyUnlock", "hasCombinedPasswordSecurityKey",
    "hasRequiredCombinedStrength", "satisfiesPolicy", "warningCount"
  ], "Native Host MDBX2 Tiga 解锁态势无效。");
  const unlockMode = tigaProfileResult(unlockValue.mode);
  if (unlockMode !== profile) throw incompatibleResult("Native Host MDBX2 Tiga 模式与解锁态势不一致。");
  if (!Array.isArray(unlockValue.configuredMethods) || unlockValue.configuredMethods.length > MDBX2_MAX_VAULT_TIGA_UNLOCK_METHODS) {
    throw incompatibleResult("Native Host MDBX2 Tiga 解锁方式数量无效。");
  }
  const configuredMethods = unlockValue.configuredMethods.map(tigaUnlockMethodResult);
  if (new Set(configuredMethods).size !== configuredMethods.length) {
    throw incompatibleResult("Native Host MDBX2 Tiga 解锁方式重复。");
  }
  const hasPortableUnlock = booleanResult(unlockValue.hasPortableUnlock, "Tiga 可移植解锁状态无效。");
  const hasSecurityKeyUnlock = booleanResult(unlockValue.hasSecurityKeyUnlock, "Tiga 安全密钥解锁状态无效。");
  const hasCombinedPasswordSecurityKey = booleanResult(unlockValue.hasCombinedPasswordSecurityKey, "Tiga 组合解锁状态无效。");
  const hasRequiredCombinedStrength = booleanResult(unlockValue.hasRequiredCombinedStrength, "Tiga 组合解锁强度状态无效。");
  const satisfiesPolicy = booleanResult(unlockValue.satisfiesPolicy, "Tiga 解锁合规状态无效。");
  const derivedPortable = configuredMethods.some((method) => method === "pin" || method === "password");
  const derivedSecurityKey = configuredMethods.some((method) => method === "security-key" || method === "password-security-key");
  const derivedCombined = configuredMethods.includes("password-security-key");
  const derivedSatisfaction = profile === "power"
    ? hasRequiredCombinedStrength && !hasPortableUnlock
    : configuredMethods.length > 0 && hasPortableUnlock;
  if (hasPortableUnlock !== derivedPortable
      || hasSecurityKeyUnlock !== derivedSecurityKey
      || hasCombinedPasswordSecurityKey !== derivedCombined
      || (hasRequiredCombinedStrength && !hasCombinedPasswordSecurityKey)
      || satisfiesPolicy !== derivedSatisfaction) {
    throw incompatibleResult("Native Host MDBX2 Tiga 解锁布尔关系无效。");
  }

  const policyValue = exactObjectResult(value.policy, [
    "policyVersion", "portableUnlockAllowed", "minimumAuthFactors", "securityKeyRequired", "securityKeyRecommended",
    "idleTimeoutSeconds", "maxLifetimeSeconds", "lockOnBackground", "freshAuthWindowSeconds", "revealRequiresFreshAuth",
    "clipboardAllowed", "clipboardTtlSeconds", "copyRequiresFreshAuth", "secureClipboardRequired",
    "screenCaptureProtectionRequired", "exportAllowed", "printAllowed", "egressRequiresFreshAuth",
    "egressMinimumAuthFactors", "persistentPlaintextCacheAllowed", "attachmentTemporaryFilesAllowed",
    "lockedCiphertextSyncAllowed", "minimumRecoveryMethods", "portableRecoveryRequired",
    "administrationRequiresFreshAuth", "administrationMinimumAuthFactors", "auditDeletionAllowed",
    "minimumDeviceAssurance", "auditLevel"
  ], "Native Host MDBX2 Tiga 策略摘要无效。");
  const policyVersion = positiveUint32Result(policyValue.policyVersion, "Tiga 策略版本");
  const minimumAuthFactors = positiveUint8Result(policyValue.minimumAuthFactors, "Tiga 最低认证因子数量");
  const idleTimeoutSeconds = positiveUint32Result(policyValue.idleTimeoutSeconds, "Tiga 空闲超时");
  const maxLifetimeSeconds = positiveUint32Result(policyValue.maxLifetimeSeconds, "Tiga 最长会话时间");
  if (idleTimeoutSeconds > maxLifetimeSeconds) throw incompatibleResult("Native Host MDBX2 Tiga 会话超时关系无效。");
  const clipboardAllowed = booleanResult(policyValue.clipboardAllowed, "Tiga 剪贴板策略无效。");
  const clipboardTtlSeconds = uint32Result(policyValue.clipboardTtlSeconds, "Tiga 剪贴板清除时间");
  if (clipboardAllowed && clipboardTtlSeconds < 1) throw incompatibleResult("Native Host MDBX2 Tiga 剪贴板策略关系无效。");
  const policy = {
    policyVersion,
    portableUnlockAllowed: booleanResult(policyValue.portableUnlockAllowed, "Tiga 可移植解锁策略无效。"),
    minimumAuthFactors,
    securityKeyRequired: booleanResult(policyValue.securityKeyRequired, "Tiga 安全密钥要求无效。"),
    securityKeyRecommended: booleanResult(policyValue.securityKeyRecommended, "Tiga 安全密钥建议无效。"),
    idleTimeoutSeconds,
    maxLifetimeSeconds,
    lockOnBackground: booleanResult(policyValue.lockOnBackground, "Tiga 后台锁定策略无效。"),
    freshAuthWindowSeconds: uint32Result(policyValue.freshAuthWindowSeconds, "Tiga 新鲜认证窗口"),
    revealRequiresFreshAuth: booleanResult(policyValue.revealRequiresFreshAuth, "Tiga 查看认证策略无效。"),
    clipboardAllowed,
    clipboardTtlSeconds,
    copyRequiresFreshAuth: booleanResult(policyValue.copyRequiresFreshAuth, "Tiga 复制认证策略无效。"),
    secureClipboardRequired: booleanResult(policyValue.secureClipboardRequired, "Tiga 安全剪贴板要求无效。"),
    screenCaptureProtectionRequired: booleanResult(policyValue.screenCaptureProtectionRequired, "Tiga 截屏防护要求无效。"),
    exportAllowed: booleanResult(policyValue.exportAllowed, "Tiga 导出策略无效。"),
    printAllowed: booleanResult(policyValue.printAllowed, "Tiga 打印策略无效。"),
    egressRequiresFreshAuth: booleanResult(policyValue.egressRequiresFreshAuth, "Tiga 数据导出认证策略无效。"),
    egressMinimumAuthFactors: positiveUint8Result(policyValue.egressMinimumAuthFactors, "Tiga 数据导出认证因子数量"),
    persistentPlaintextCacheAllowed: booleanResult(policyValue.persistentPlaintextCacheAllowed, "Tiga 明文缓存策略无效。"),
    attachmentTemporaryFilesAllowed: booleanResult(policyValue.attachmentTemporaryFilesAllowed, "Tiga 附件临时文件策略无效。"),
    lockedCiphertextSyncAllowed: booleanResult(policyValue.lockedCiphertextSyncAllowed, "Tiga 锁定同步策略无效。"),
    minimumRecoveryMethods: positiveUint8Result(policyValue.minimumRecoveryMethods, "Tiga 最低恢复方式数量"),
    portableRecoveryRequired: booleanResult(policyValue.portableRecoveryRequired, "Tiga 可移植恢复策略无效。"),
    administrationRequiresFreshAuth: booleanResult(policyValue.administrationRequiresFreshAuth, "Tiga 管理认证策略无效。"),
    administrationMinimumAuthFactors: positiveUint8Result(policyValue.administrationMinimumAuthFactors, "Tiga 管理认证因子数量"),
    auditDeletionAllowed: booleanResult(policyValue.auditDeletionAllowed, "Tiga 审计删除策略无效。"),
    minimumDeviceAssurance: tigaDeviceAssuranceResult(policyValue.minimumDeviceAssurance),
    auditLevel: tigaAuditLevelResult(policyValue.auditLevel)
  };

  const browserValue = exactObjectResult(value.browser, [
    "deviceAssurance", "secureClipboardAvailable", "screenCaptureProtectionAvailable", "secureTemporaryFilesAvailable", "limitations"
  ], "Native Host MDBX2 Tiga 浏览器态势无效。");
  const deviceAssurance = tigaDeviceAssuranceResult(browserValue.deviceAssurance);
  const secureClipboardAvailable = booleanResult(browserValue.secureClipboardAvailable, "浏览器安全剪贴板能力无效。");
  const screenCaptureProtectionAvailable = booleanResult(browserValue.screenCaptureProtectionAvailable, "浏览器截屏防护能力无效。");
  const secureTemporaryFilesAvailable = booleanResult(browserValue.secureTemporaryFilesAvailable, "浏览器安全临时文件能力无效。");
  if (deviceAssurance !== "standard" || secureClipboardAvailable || screenCaptureProtectionAvailable || !secureTemporaryFilesAvailable) {
    throw incompatibleResult("Native Host MDBX2 Tiga 浏览器能力声明与审核基线不一致。");
  }
  if (!Array.isArray(browserValue.limitations) || browserValue.limitations.length > MDBX2_MAX_VAULT_TIGA_BROWSER_LIMITATIONS) {
    throw incompatibleResult("Native Host MDBX2 Tiga 浏览器限制数量无效。");
  }
  const limitations = browserValue.limitations.map(tigaBrowserLimitationResult);
  if (new Set(limitations).size !== limitations.length) throw incompatibleResult("Native Host MDBX2 Tiga 浏览器限制重复。");
  const expectedLimitations: Mdbx2TigaBrowserLimitation[] = [];
  if (policy.minimumDeviceAssurance === "trusted-hardware") expectedLimitations.push("device-assurance-insufficient");
  if (policy.secureClipboardRequired) expectedLimitations.push("secure-clipboard-unavailable");
  if (policy.screenCaptureProtectionRequired) expectedLimitations.push("screen-capture-protection-unavailable");
  if (JSON.stringify(limitations) !== JSON.stringify(expectedLimitations)) {
    throw incompatibleResult("Native Host MDBX2 Tiga 浏览器限制与策略要求不一致。");
  }

  return {
    checkedAtUnixSeconds,
    profile,
    compliance,
    hasException,
    warningCount,
    unlock: {
      mode: unlockMode,
      configuredMethods,
      hasPortableUnlock,
      hasSecurityKeyUnlock,
      hasCombinedPasswordSecurityKey,
      hasRequiredCombinedStrength,
      satisfiesPolicy,
      warningCount: uint32Result(unlockValue.warningCount, "Tiga 解锁警告数量")
    },
    policy,
    browser: {
      deviceAssurance,
      secureClipboardAvailable,
      screenCaptureProtectionAvailable,
      secureTemporaryFilesAvailable,
      limitations
    }
  };
}

function vaultHealthCategory(value: unknown): Mdbx2VaultHealthCategory {
  if (typeof value !== "string" || !MDBX2_VAULT_DIAGNOSTIC_CATEGORIES.includes(value as Mdbx2VaultHealthCategory)) {
    throw incompatibleResult("Native Host MDBX2 健康类别无效。");
  }
  return value as Mdbx2VaultHealthCategory;
}

function vaultHealthIssueKind(value: unknown): Mdbx2VaultHealthIssueKind {
  if (typeof value !== "string" || !MDBX2_VAULT_HEALTH_ISSUE_KINDS.includes(value as Mdbx2VaultHealthIssueKind)) {
    throw incompatibleResult("Native Host MDBX2 健康原因无效。");
  }
  return value as Mdbx2VaultHealthIssueKind;
}

function vaultHealthSeverity(value: unknown): Mdbx2VaultHealthSeverity {
  if (value !== "info" && value !== "warning" && value !== "error" && value !== "critical") {
    throw incompatibleResult("Native Host MDBX2 健康严重级别无效。");
  }
  return value;
}

function vaultHealthSeverityRank(value: Mdbx2VaultHealthSeverity): number {
  return value === "critical" ? 3 : value === "error" ? 2 : value === "warning" ? 1 : 0;
}

function collectionSummaryPage(input: unknown): Mdbx2CollectionSummaryPage {
  const value = exactObjectResult(input, ["items", "nextCursor"], "Native Host Collection 分页响应无效。");
  if (!Array.isArray(value.items) || value.items.length > MDBX2_MAX_SUMMARY_PAGE_SIZE) throw incompatibleResult("Native Host Collection 分页大小无效。");
  return {
    items: value.items.map(collectionSummaryResult),
    nextCursor: optionalString(value.nextCursor, 4096, "Collection 游标")
  };
}

function collectionSummaryResult(input: unknown): Mdbx2CollectionSummaryPage["items"][number] {
  const item = exactObjectResult(input, [
    "collectionId", "title", "collectionTypeId", "profileSchemaVersion", "groupId", "iconRef",
    "favorite", "archived", "attachmentCount", "headCommitId", "deleted", "updatedAt"
  ], "Native Host Collection 摘要无效。");
  return {
    collectionId: domainIdentity(item.collectionId, "Collection"),
    title: textResult(item.title, 64 * 1024, true, "Collection 标题无效。"),
    collectionTypeId: optionalString(item.collectionTypeId, 512, "Collection 类型"),
    profileSchemaVersion: optionalInteger(item.profileSchemaVersion, "Collection Profile Schema 版本"),
    groupId: optionalString(item.groupId, 4096, "Collection 分组"),
    iconRef: optionalString(item.iconRef, 4096, "Collection 图标引用"),
    favorite: booleanResult(item.favorite, "Collection 收藏状态无效。"),
    archived: booleanResult(item.archived, "Collection 归档状态无效。"),
    attachmentCount: safeInteger(item.attachmentCount, "Collection 附件数量"),
    headCommitId: textResult(item.headCommitId, 128, false, "Collection Commit ID 无效。"),
    deleted: booleanResult(item.deleted, "Collection 删除状态无效。"),
    updatedAt: textResult(item.updatedAt, 128, false, "Collection 更新时间无效。")
  };
}

function collectionMutationResult(input: unknown): Mdbx2CollectionMutationResult {
  const value = exactObjectResult(
    input,
    ["operationId", "commitId", "alreadyCommitted", "collection"],
    "Native Host MDBX2 Collection 修改响应无效。"
  );
  return {
    operationId: opaqueHandle(value.operationId, "Collection 操作"),
    commitId: opaqueHandle(value.commitId, "Collection Commit"),
    alreadyCommitted: booleanResult(value.alreadyCommitted, "Collection 幂等状态无效。"),
    collection: collectionSummaryResult(value.collection)
  };
}

function objectSummaryPage(input: unknown): Mdbx2ObjectSummaryPage {
  const value = objectResult(input, "Native Host Object 分页响应无效。");
  if (!Array.isArray(value.items) || value.items.length > MDBX2_MAX_SUMMARY_PAGE_SIZE) throw incompatibleResult("Native Host Object 分页大小无效。");
  return {
    items: value.items.map((candidate) => {
      const item = objectResult(candidate, "Native Host Object 摘要无效。");
      return {
        objectId: domainIdentity(item.objectId, "Object"),
        collectionId: domainIdentity(item.collectionId, "Collection"),
        objectTypeId: textResult(item.objectTypeId, 512, false, "Object 类型无效。"),
        title: textResult(item.title, 64 * 1024, true, "Object 标题无效。"),
        payloadSchemaVersion: safeInteger(item.payloadSchemaVersion, "Object 载荷 Schema 版本"),
        headCommitId: textResult(item.headCommitId, 128, false, "Object Commit ID 无效。"),
        deleted: booleanResult(item.deleted, "Object 删除状态无效。"),
        updatedAt: textResult(item.updatedAt, 128, false, "Object 更新时间无效。")
      };
    }),
    nextCursor: optionalString(value.nextCursor, 4096, "Object 游标")
  };
}

function objectRecord(input: unknown): Mdbx2ObjectRecord {
  const value = objectResult(input, "Native Host Object 披露响应无效。");
  const payloadJson = textResult(value.payloadJson, MDBX2_MAX_OBJECT_PAYLOAD_BYTES, false, "Object 载荷无效。");
  // Generic disclosures may contain arrays/scalars or future encodings. The
  // read-only adapter displays original text; this boundary must not hide it.
  return {
    objectId: domainIdentity(value.objectId, "Object"),
    collectionId: domainIdentity(value.collectionId, "Collection"),
    objectTypeId: textResult(value.objectTypeId, 512, false, "Object 类型无效。"),
    title: textResult(value.title, 64 * 1024, true, "Object 标题无效。"),
    payloadJson,
    payloadSchemaVersion: safeInteger(value.payloadSchemaVersion, "Object 载荷 Schema 版本"),
    headCommitId: optionalString(value.headCommitId, 128, "Object 提交身份"),
    deleted: booleanResult(value.deleted, "Object 删除状态无效。"),
    ...(value.objectTypeId === "api-token" ? {
      apiTokenMetadataJson: optionalString(value.apiTokenMetadataJson, 64 * 1024, "API 密钥补充信息"),
      apiTokenFavorite: value.apiTokenFavorite === undefined ? undefined : booleanResult(value.apiTokenFavorite, "API 密钥收藏状态无效。")
    } : {})
  };
}

function apiTokenWriteFields(input: Mdbx2ObjectUpsertInput): Pick<Mdbx2ObjectUpsertInput, "apiTokenMetadataJson" | "apiTokenFavorite"> {
  if (input.objectTypeId !== "api-token") return {};
  return {
    apiTokenMetadataJson: textResult(input.apiTokenMetadataJson, 64 * 1024, false, "API 密钥补充信息无效。"),
    apiTokenFavorite: booleanResult(input.apiTokenFavorite, "API 密钥收藏状态无效。")
  };
}

function objectWriteResult(input: unknown): Mdbx2ObjectWriteResult {
  const value = objectResult(input, "Native Host Object 写入响应无效。");
  return {
    commitId: textResult(value.commitId, 128, false, "Object Commit ID 无效。"),
    alreadyCommitted: booleanResult(value.alreadyCommitted, "Object 幂等状态无效。"),
    logicalObjectId: textResult(value.logicalObjectId, 4096, false, "逻辑 Object ID 无效。"),
    objectId: domainIdentity(value.objectId, "Object"),
    collectionId: domainIdentity(value.collectionId, "Collection"),
    objectTypeId: textResult(value.objectTypeId, 512, false, "Object 类型无效。")
  };
}

function objectDeleteResult(input: unknown): Mdbx2ObjectDeleteResult {
  const value = objectResult(input, "Native Host Object 删除响应无效。");
  const changed = booleanResult(value.changed, "Object 删除状态无效。");
  return {
    changed,
    commitId: changed ? textResult(value.commitId, 128, false, "Object 删除 Commit ID 无效。") : undefined,
    alreadyCommitted: changed ? booleanResult(value.alreadyCommitted, "Object 删除幂等状态无效。") : undefined,
    logicalObjectId: textResult(value.logicalObjectId, 4096, false, "逻辑 Object ID 无效。"),
    objectId: domainIdentity(value.objectId, "Object")
  };
}

function attachmentSummaryPage(input: unknown): Mdbx2AttachmentSummaryPage {
  const value = objectResult(input, "Native Host MDBX2 附件分页响应无效。");
  if (!Array.isArray(value.items) || value.items.length > MDBX2_MAX_ATTACHMENT_PAGE_SIZE) {
    throw incompatibleResult("Native Host MDBX2 附件分页大小无效。");
  }
  return {
    items: value.items.map(attachmentSummaryResult),
    nextCursor: optionalString(value.nextCursor, 4096, "MDBX2 附件游标")
  };
}

function attachmentSummaryResult(input: unknown): Mdbx2AttachmentSummaryPage["items"][number] {
  const value = objectResult(input, "Native Host MDBX2 附件摘要无效。");
  const sizeBytes = safeInteger(value.sizeBytes, "MDBX2 附件大小");
  if (sizeBytes > MDBX2_MAX_ATTACHMENT_BYTES) throw incompatibleResult("Native Host MDBX2 附件大小超过允许范围。");
  if (value.protected !== true) throw incompatibleResult("Native Host MDBX2 附件保护状态无效。");
  return {
    attachmentId: opaqueHandle(value.attachmentId, "附件"),
    fileName: textResult(value.fileName, 4096, false, "MDBX2 附件名称无效。"),
    mediaType: optionalString(value.mediaType, 512, "MDBX2 附件媒体类型"),
    sizeBytes,
    storageMode: attachmentStorageModeResult(value.storageMode),
    protected: true,
    deleted: booleanResult(value.deleted, "MDBX2 附件删除状态无效。"),
    updatedAt: optionalString(value.updatedAt, 128, "MDBX2 附件更新时间")
  };
}

function attachmentReadBeginResult(input: unknown): Mdbx2AttachmentReadBeginResult {
  const value = objectResult(input, "Native Host MDBX2 附件读取开始响应无效。");
  const summary = attachmentReadDescriptor(value);
  if (value.maxChunkBytes !== MDBX2_MAX_BINARY_CHUNK_BYTES) throw incompatibleResult("Native Host MDBX2 附件读取分块限制无效。");
  return { ...summary, readHandle: opaqueHandle(value.readHandle, "附件读取"), maxChunkBytes: MDBX2_MAX_BINARY_CHUNK_BYTES };
}

function attachmentReadChunkResult(input: unknown): Mdbx2AttachmentReadChunkResult {
  const value = objectResult(input, "Native Host MDBX2 附件读取分块响应无效。");
  const descriptor = attachmentReadDescriptor(value);
  const dataBase64 = textResult(value.dataBase64, Math.ceil(MDBX2_MAX_BINARY_CHUNK_BYTES / 3) * 4 + 4, false, "MDBX2 附件分块无效。");
  const bytes = decodeBoundedBase64(dataBase64, MDBX2_MAX_BINARY_CHUNK_BYTES, "MDBX2 附件分块无效。");
  const offset = safeInteger(value.offset, "MDBX2 附件偏移");
  const nextOffset = safeInteger(value.nextOffset, "MDBX2 附件下一偏移");
  if (nextOffset !== offset + bytes.length || nextOffset > descriptor.sizeBytes) throw incompatibleResult("Native Host MDBX2 附件分块边界无效。");
  const eof = booleanResult(value.eof, "MDBX2 附件结束状态无效。");
  if (eof !== (nextOffset === descriptor.sizeBytes)) throw incompatibleResult("Native Host MDBX2 附件结束边界无效。");
  return {
    ...descriptor,
    readHandle: opaqueHandle(value.readHandle, "附件读取"),
    offset,
    dataBase64,
    nextOffset,
    eof
  };
}

function attachmentReadDescriptor(input: Record<string, unknown>): Omit<Mdbx2AttachmentReadBeginResult, "readHandle" | "maxChunkBytes"> {
  const sizeBytes = safeInteger(input.sizeBytes, "MDBX2 附件大小");
  if (sizeBytes > MDBX2_MAX_ATTACHMENT_BYTES) throw incompatibleResult("Native Host MDBX2 附件大小超过允许范围。");
  return {
    attachmentId: opaqueHandle(input.attachmentId, "附件"),
    fileName: textResult(input.fileName, 4096, false, "MDBX2 附件名称无效。"),
    mediaType: optionalString(input.mediaType, 512, "MDBX2 附件媒体类型"),
    sizeBytes
  };
}

function attachmentUploadBeginResult(input: unknown): Mdbx2AttachmentUploadBeginResult {
  const value = objectResult(input, "Native Host MDBX2 附件上传开始响应无效。");
  const nextOffset = safeInteger(value.nextOffset, "MDBX2 附件上传偏移");
  if (nextOffset > MDBX2_MAX_ATTACHMENT_BYTES || value.maxChunkBytes !== MDBX2_MAX_BINARY_CHUNK_BYTES) {
    throw incompatibleResult("Native Host MDBX2 附件上传边界无效。");
  }
  return {
    transferId: opaqueHandle(value.transferId, "附件上传"),
    operationId: opaqueHandle(value.operationId, "附件操作"),
    attachmentId: opaqueHandle(value.attachmentId, "附件"),
    nextOffset,
    maxChunkBytes: MDBX2_MAX_BINARY_CHUNK_BYTES,
    alreadyCommitted: booleanResult(value.alreadyCommitted, "MDBX2 附件上传完成状态无效。")
  };
}

function attachmentUploadChunkResult(input: unknown): Mdbx2AttachmentUploadChunkResult {
  const value = objectResult(input, "Native Host MDBX2 附件上传分块响应无效。");
  const nextOffset = safeInteger(value.nextOffset, "MDBX2 附件上传下一偏移");
  if (nextOffset > MDBX2_MAX_ATTACHMENT_BYTES) throw incompatibleResult("Native Host MDBX2 附件上传偏移超过允许范围。");
  return {
    transferId: opaqueHandle(value.transferId, "附件上传"),
    nextOffset,
    acceptedBytes: safeInteger(value.acceptedBytes, "MDBX2 附件已接收字节"),
    repeated: booleanResult(value.repeated, "MDBX2 附件分块重试状态无效。")
  };
}

function attachmentMutationResult(input: unknown): Mdbx2AttachmentMutationResult {
  const value = objectResult(input, "Native Host MDBX2 附件修改响应无效。");
  const alreadyCommitted = booleanResult(value.alreadyCommitted, "MDBX2 附件幂等状态无效。");
  const changed = booleanResult(value.changed, "MDBX2 附件修改状态无效。");
  if (changed === alreadyCommitted) throw incompatibleResult("Native Host MDBX2 附件修改状态不一致。");
  const transferId = optionalOpaqueHandle(value.transferId, "附件上传");
  const operationId = optionalOpaqueHandle(value.operationId, "附件操作");
  if (Boolean(transferId) === Boolean(operationId)) throw incompatibleResult("Native Host MDBX2 附件修改身份无效。");
  return {
    transferId,
    operationId,
    attachment: attachmentSummaryResult(value.attachment),
    commitId: textResult(value.commitId, 128, false, "MDBX2 附件 Commit ID 无效。"),
    alreadyCommitted,
    changed
  };
}

function commitHistoryPage(input: unknown): Mdbx2CommitHistoryPage {
  const value = objectResult(input, "Native Host MDBX2 历史分页响应无效。");
  if (!Array.isArray(value.items) || value.items.length > MDBX2_MAX_HISTORY_PAGE_SIZE) {
    throw incompatibleResult("Native Host MDBX2 历史分页大小无效。");
  }
  return {
    items: value.items.map((candidate) => {
      const item = objectResult(candidate, "Native Host MDBX2 历史项目无效。");
      if (!Array.isArray(item.changes) || item.changes.length > MDBX2_MAX_HISTORY_DIFF_ITEMS) {
        throw incompatibleResult("Native Host MDBX2 历史变更数量无效。");
      }
      return {
        commitId: opaqueHandle(item.commitId, "Commit"),
        deviceId: textResult(item.deviceId, 128, false, "MDBX2 历史设备 ID 无效。"),
        localSeq: safeInteger(item.localSeq, "MDBX2 历史序号"),
        commitKind: textResult(item.commitKind, 128, false, "MDBX2 Commit 类型无效。"),
        changeScope: textResult(item.changeScope, 128, false, "MDBX2 变更范围无效。"),
        createdAt: textResult(item.createdAt, 128, false, "MDBX2 历史时间无效。"),
        operationId: optionalString(item.operationId, 512, "MDBX2 操作 ID"),
        operationKind: optionalString(item.operationKind, 512, "MDBX2 操作类型"),
        branchName: optionalString(item.branchName, 1024, "MDBX2 分支名称"),
        message: optionalTextResult(item.message, 64 * 1024, true, "MDBX2 历史消息无效。"),
        changes: item.changes.map((changeCandidate) => {
          const change = objectResult(changeCandidate, "Native Host MDBX2 历史变更无效。");
          return {
            objectType: textResult(change.objectType, 512, false, "MDBX2 历史 Object 类型无效。"),
            objectId: textResult(change.objectId, 128, false, "MDBX2 历史 Object ID 无效。"),
            action: textResult(change.action, 128, false, "MDBX2 历史动作无效。"),
            fields: boundedTextArray(change.fields, 512, 4096, "MDBX2 历史字段")
          };
        }),
        parentIds: boundedTextArray(item.parentIds, 32, 128, "MDBX2 父 Commit"),
        legacy: booleanResult(item.legacy, "MDBX2 历史兼容标记无效。")
      };
    }),
    nextCursor: optionalString(value.nextCursor, 4096, "MDBX2 历史游标")
  };
}

function commitDiffResult(input: unknown): Mdbx2CommitDiffResult {
  const value = objectResult(input, "Native Host MDBX2 Commit 差异响应无效。");
  if (!Array.isArray(value.items) || value.items.length > MDBX2_MAX_HISTORY_DIFF_ITEMS) {
    throw incompatibleResult("Native Host MDBX2 Commit 差异数量无效。");
  }
  return {
    items: value.items.map((candidate) => {
      const item = objectResult(candidate, "Native Host MDBX2 Commit 差异项目无效。");
      return {
        commitId: opaqueHandle(item.commitId, "Commit"),
        objectType: textResult(item.objectType, 512, false, "MDBX2 Commit Object 类型无效。"),
        objectId: textResult(item.objectId, 128, false, "MDBX2 Commit Object ID 无效。"),
        collectionId: optionalDomainIdentity(item.collectionId, "Collection"),
        previousTitle: optionalTextResult(item.previousTitle, 64 * 1024, true, "MDBX2 Commit 原标题无效。"),
        currentTitle: optionalTextResult(item.currentTitle, 64 * 1024, true, "MDBX2 Commit 新标题无效。"),
        previousDeleted: optionalBooleanResult(item.previousDeleted, "MDBX2 Commit 原删除状态无效。"),
        currentDeleted: booleanResult(item.currentDeleted, "MDBX2 Commit 删除状态无效。"),
        changedFields: boundedTextArray(item.changedFields, 512, 4096, "MDBX2 Commit 变更字段"),
        payloadChanged: booleanResult(item.payloadChanged, "MDBX2 Commit 内容变更状态无效。"),
        contentType: optionalString(item.contentType, 512, "MDBX2 Commit 内容类型"),
        createdAt: textResult(item.createdAt, 128, false, "MDBX2 Commit 差异时间无效。")
      };
    })
  };
}

function commitRevertResult(input: unknown): Mdbx2CommitRevertResult {
  const value = objectResult(input, "Native Host MDBX2 历史恢复响应无效。");
  const revertedObjectCount = safeInteger(value.revertedObjectCount, "MDBX2 历史恢复 Object 数量");
  if (revertedObjectCount < 1 || revertedObjectCount > MDBX2_MAX_HISTORY_REVERT_ITEMS) {
    throw incompatibleResult("Native Host MDBX2 历史恢复 Object 数量无效。");
  }
  return {
    operationId: opaqueHandle(value.operationId, "历史恢复操作"),
    commitId: opaqueHandle(value.commitId, "恢复 Commit"),
    revertedObjectCount
  };
}

function managedSnapshotPage(input: unknown): Mdbx2ManagedSnapshotPage {
  const value = objectResult(input, "Native Host MDBX2 快照分页响应无效。");
  if (!Array.isArray(value.items) || value.items.length > MDBX2_MAX_SNAPSHOT_PAGE_SIZE) {
    throw incompatibleResult("Native Host MDBX2 快照分页大小无效。");
  }
  return {
    items: value.items.map((candidate) => {
      const item = objectResult(candidate, "Native Host MDBX2 快照项目无效。");
      const kind = snapshotKindResult(item.kind);
      const autoPrune = booleanResult(item.autoPrune, "MDBX2 快照自动清理标记无效。");
      if (autoPrune !== (kind === "automatic")) throw incompatibleResult("MDBX2 快照类型与自动清理标记不一致。");
      return {
        snapshotId: opaqueHandle(item.snapshotId, "快照"),
        baseCommitId: opaqueHandle(item.baseCommitId, "快照 Commit"),
        name: textResult(item.name, MDBX2_MAX_SNAPSHOT_NAME_BYTES, false, "MDBX2 快照名称无效。"),
        kind,
        isFull: booleanResult(item.isFull, "MDBX2 快照完整类型无效。"),
        payloadBytes: safeInteger(item.payloadBytes, "MDBX2 快照大小"),
        createdAt: textResult(item.createdAt, 128, false, "MDBX2 快照时间无效。"),
        createdByDeviceId: textResult(item.createdByDeviceId, 4096, false, "MDBX2 快照设备 ID 无效。"),
        autoPrune,
        integrityOk: booleanResult(item.integrityOk, "MDBX2 快照完整性状态无效。")
      };
    }),
    nextCursor: optionalString(value.nextCursor, 4096, "MDBX2 快照游标")
  };
}

function snapshotStructurePage(input: unknown): Mdbx2SnapshotStructurePage {
  const value = objectResult(input, "Native Host MDBX2 快照结构响应无效。");
  if (!Array.isArray(value.items) || value.items.length > MDBX2_MAX_SNAPSHOT_STRUCTURE_PAGE_SIZE) {
    throw incompatibleResult("Native Host MDBX2 快照结构分页大小无效。");
  }
  const totalNodes = safeInteger(value.totalNodes, "MDBX2 快照结构节点总数");
  if (totalNodes > MDBX2_MAX_SNAPSHOT_STRUCTURE_NODES || value.items.length > totalNodes) {
    throw incompatibleResult("Native Host MDBX2 快照结构节点数量无效。");
  }
  return {
    snapshotId: opaqueHandle(value.snapshotId, "快照"),
    side: snapshotStructureSideResult(value.side),
    currentItemCount: safeInteger(value.currentItemCount, "MDBX2 现版本项目数量"),
    snapshotItemCount: safeInteger(value.snapshotItemCount, "MDBX2 快照项目数量"),
    totalNodes,
    items: value.items.map((candidate) => {
      const item = objectResult(candidate, "Native Host MDBX2 快照结构节点无效。");
      return {
        nodeId: opaqueHandle(item.nodeId, "快照结构节点"),
        parentNodeId: optionalOpaqueHandle(item.parentNodeId, "快照结构父节点"),
        name: textResult(item.name, 4096, true, "MDBX2 快照结构名称无效。"),
        nodeType: snapshotNodeTypeResult(item.nodeType),
        path: textResult(item.path, 4096, true, "MDBX2 快照结构路径无效。"),
        status: snapshotNodeStatusResult(item.status),
        childCount: safeInteger(item.childCount, "MDBX2 快照结构子项数量")
      };
    }),
    nextCursor: optionalString(value.nextCursor, 4096, "MDBX2 快照结构游标")
  };
}

function snapshotPrunePlanResult(input: unknown): Mdbx2SnapshotPrunePlan {
  const value = exactObjectResult(
    input,
    ["planToken", "keepLatest", "candidateCount", "hasMore", "totalCiphertextBytes"],
    "Native Host MDBX2 自动快照清理计划响应无效。"
  );
  const keepLatest = safeInteger(value.keepLatest, "MDBX2 自动快照保留数量");
  const candidateCount = safeInteger(value.candidateCount, "MDBX2 自动快照清理候选数量");
  const hasMore = booleanResult(value.hasMore, "MDBX2 自动快照清理后续候选标记无效。");
  if (keepLatest > MDBX2_MAX_SNAPSHOT_PRUNE_KEEP_LATEST
      || candidateCount > MDBX2_MAX_SNAPSHOT_PRUNE_CANDIDATES
      || (hasMore && candidateCount !== MDBX2_MAX_SNAPSHOT_PRUNE_CANDIDATES)) {
    throw incompatibleResult("Native Host MDBX2 自动快照清理计划边界无效。");
  }
  return {
    planToken: sha256Result(value.planToken, "MDBX2 自动快照清理计划令牌"),
    keepLatest,
    candidateCount,
    hasMore,
    totalCiphertextBytes: safeInteger(value.totalCiphertextBytes, "MDBX2 自动快照清理密文大小")
  };
}

function snapshotPruneResult(input: unknown): Mdbx2SnapshotPruneResult {
  const value = exactObjectResult(
    input,
    ["planToken", "commitId", "deletedSnapshotCount"],
    "Native Host MDBX2 自动快照清理响应无效。"
  );
  const deletedSnapshotCount = safeInteger(value.deletedSnapshotCount, "MDBX2 自动快照清理数量");
  if (deletedSnapshotCount < 1 || deletedSnapshotCount > MDBX2_MAX_SNAPSHOT_PRUNE_CANDIDATES) {
    throw incompatibleResult("Native Host MDBX2 自动快照清理数量无效。");
  }
  return {
    planToken: sha256Result(value.planToken, "MDBX2 自动快照清理计划令牌"),
    commitId: opaqueHandle(value.commitId, "自动快照清理 Commit"),
    deletedSnapshotCount
  };
}

function snapshotCreateResult(input: unknown): Mdbx2SnapshotCreateResult {
  const value = objectResult(input, "Native Host MDBX2 快照创建响应无效。");
  return {
    operationId: opaqueHandle(value.operationId, "快照操作"),
    snapshotId: opaqueHandle(value.snapshotId, "快照"),
    commitId: opaqueHandle(value.commitId, "快照 Commit"),
    alreadyCompleted: booleanResult(value.alreadyCompleted, "MDBX2 快照创建重试状态无效。")
  };
}

function snapshotDeleteResult(input: unknown): Mdbx2SnapshotDeleteResult {
  const value = objectResult(input, "Native Host MDBX2 快照删除响应无效。");
  return {
    operationId: opaqueHandle(value.operationId, "快照操作"),
    snapshotId: opaqueHandle(value.snapshotId, "快照"),
    commitId: optionalOpaqueHandle(value.commitId, "快照 Commit"),
    alreadyCompleted: booleanResult(value.alreadyCompleted, "MDBX2 快照删除重试状态无效。")
  };
}

function snapshotRestoreResult(input: unknown): Mdbx2SnapshotRestoreResult {
  const value = objectResult(input, "Native Host MDBX2 快照恢复响应无效。");
  return {
    operationId: opaqueHandle(value.operationId, "快照操作"),
    snapshotId: opaqueHandle(value.snapshotId, "快照"),
    commitId: opaqueHandle(value.commitId, "快照 Commit"),
    affectedObjectCount: safeInteger(value.affectedObjectCount, "MDBX2 快照恢复 Object 数量"),
    alreadyCompleted: booleanResult(value.alreadyCompleted, "MDBX2 快照恢复重试状态无效。")
  };
}

function conflictSummaryPage(input: unknown): Mdbx2ConflictSummaryPage {
  const value = objectResult(input, "Native Host MDBX2 冲突分页响应无效。");
  if (!Array.isArray(value.items) || value.items.length > MDBX2_MAX_CONFLICT_PAGE_SIZE) {
    throw incompatibleResult("Native Host MDBX2 冲突分页大小无效。");
  }
  return {
    items: value.items.map((candidate) => {
      const item = objectResult(candidate, "Native Host MDBX2 冲突项目无效。");
      return {
        conflictId: opaqueHandle(item.conflictId, "冲突"),
        objectType: textResult(item.objectType, 128, false, "MDBX2 冲突 Object 类型无效。"),
        objectId: domainIdentity(item.objectId, "冲突 Object"),
        displayTitle: optionalTextResult(item.displayTitle, 64 * 1024, true, "MDBX2 冲突标题无效。"),
        contentType: optionalString(item.contentType, 512, "MDBX2 冲突内容类型"),
        conflictingFields: boundedTextArray(item.conflictingFields, 256, 4096, "MDBX2 冲突字段"),
        createdAt: textResult(item.createdAt, 128, false, "MDBX2 冲突时间无效。")
      };
    }),
    nextCursor: optionalString(value.nextCursor, 4096, "MDBX2 冲突游标")
  };
}

function conflictResolutionResult(input: unknown): Mdbx2ConflictResolutionResult {
  const value = objectResult(input, "Native Host MDBX2 冲突解决响应无效。");
  if (value.resolved !== true) throw incompatibleResult("Native Host MDBX2 冲突解决状态无效。");
  return {
    resolved: true,
    alreadyResolved: booleanResult(value.alreadyResolved, "MDBX2 冲突重试状态无效。"),
    conflictId: opaqueHandle(value.conflictId, "冲突"),
    objectType: textResult(value.objectType, 128, false, "MDBX2 冲突 Object 类型无效。"),
    objectId: domainIdentity(value.objectId, "冲突 Object"),
    choice: conflictResolutionChoiceResult(value.choice),
    resolvedAt: optionalString(value.resolvedAt, 128, "MDBX2 冲突解决时间")
  };
}

function writeRevisionResult(input: unknown): Mdbx2WriteRevision {
  const value = objectResult(input, 'Native Host 数据库提交校验响应无效。');
  return { vaultId: opaqueHandle(value.vaultId, '数据库身份'), revisionSha256: sha256Value(stringResult(value.revisionSha256, 64, '数据库提交摘要无效。'), '数据库提交摘要') };
}

function objectBatchResult(input: unknown): Mdbx2ObjectBatchResult {
  const value = objectResult(input, "Native Host Object 批量响应无效。");
  const changed = booleanResult(value.changed, "Object 批量变更状态无效。");
  if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > MDBX2_MAX_OBJECT_BATCH_MUTATIONS) {
    throw incompatibleResult("Native Host Object 批量项目数量无效。");
  }
  const commitId = changed ? textResult(value.commitId, 128, false, "Object 批量 Commit ID 无效。") : undefined;
  const alreadyCommitted = changed ? booleanResult(value.alreadyCommitted, "Object 批量幂等状态无效。") : undefined;
  return {
    changed,
    operationId: opaqueHandle(value.operationId, "操作"),
    commitId,
    alreadyCommitted,
    items: value.items.map((candidate) => {
      const item = objectResult(candidate, "Native Host Object 批量项目无效。");
      const kind = item.kind;
      if (kind !== "upsert" && kind !== "delete") throw incompatibleResult("Native Host Object 批量项目类型无效。");
      return {
        kind,
        changed: booleanResult(item.changed, "Object 批量项目状态无效。"),
        logicalObjectId: textResult(item.logicalObjectId, 4096, false, "逻辑 Object ID 无效。"),
        objectId: domainIdentity(item.objectId, "Object"),
        collectionId: optionalDomainIdentity(item.collectionId, "Collection"),
        objectTypeId: optionalString(item.objectTypeId, 512, "Object 类型")
      };
    })
  };
}

function objectOperationStatusResult(input: unknown): Mdbx2ObjectOperationStatus {
  const value = objectResult(input, "Native Host Object 操作状态响应无效。");
  const known = booleanResult(value.known, "Object 操作已知状态无效。");
  const committed = booleanResult(value.committed, "Object 操作提交状态无效。");
  if (!known && committed) throw incompatibleResult("未知的 Object 操作不能标记为已提交。");
  if (!known) return { known: false, committed: false };
  if (!committed) return { known: true, committed: false };
  return { known: true, committed: true, commitId: textResult(value.commitId, 128, false, "Object 操作 Commit ID 无效。") };
}

function objectOperationResolutionResult(input: unknown): Mdbx2ObjectOperationResolution {
  const value = objectResult(input, "Native Host Object 操作恢复响应无效。");
  const known = booleanResult(value.known, "Object 操作已知状态无效。");
  const committed = booleanResult(value.committed, "Object 操作提交状态无效。");
  if (!known && committed) throw incompatibleResult("未知的 Object 操作不能标记为已提交。");
  if (!known) return { known: false, committed: false };
  const operationId = opaqueHandle(value.operationId, "操作");
  if (!committed) return { known: true, committed: false, operationId };
  return {
    known: true,
    committed: true,
    operationId,
    commitId: textResult(value.commitId, 128, false, "Object 操作 Commit ID 无效。")
  };
}

function vaultSource(source: Mdbx2VaultSource): Mdbx2VaultSource {
  if (source.kind !== "file" && source.kind !== "vault") throw new Mdbx2NativeHostError("vault-source-invalid", "MDBX2 保险库来源无效。", false);
  return { kind: source.kind, handle: opaqueHandle(source.handle, "来源") };
}

function syncStateParams(vaultHandle: string, stateHandle: string, remoteBinding: string): Record<string, unknown> {
  return {
    vaultHandle: opaqueHandle(vaultHandle, "保险库"),
    stateHandle: opaqueHandle(stateHandle, "同步状态"),
    remoteBinding: sha256Value(remoteBinding, "远端绑定")
  };
}

function sha256Value(value: string, label: string): string {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Mdbx2NativeHostError("digest-invalid", `${label}无效。`, false);
  return value;
}

function sha256Result(value: unknown, label: string): string {
  const digest = stringResult(value, 64, `${label}无效。`);
  if (!/^[a-f0-9]{64}$/.test(digest)) throw incompatibleResult(`${label}无效。`);
  return digest;
}

function optionalSha256(value: unknown, label: string): string | undefined {
  return value === null || value === undefined ? undefined : sha256Result(value, label);
}

function remoteComponent(value: string, label: string): string {
  const normalized = textResult(value.trim(), 256, false, `${label}无效。`);
  if (normalized === "." || normalized === ".." || /[\\/\0]/.test(normalized)) throw new Mdbx2NativeHostError("remote-component-invalid", `${label}无效。`, false);
  return normalized;
}

function remoteComponentResult(value: unknown, label: string): string {
  const component = textResult(value, 256, false, `${label}无效。`);
  if (component !== component.trim() || component === "." || component === ".." || /[\\/\0]/.test(component)) throw incompatibleResult(`${label}无效。`);
  return component;
}

function binaryChunkSize(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > MDBX2_MAX_BINARY_CHUNK_BYTES) throw new Mdbx2NativeHostError("chunk-size-invalid", "MDBX2 分块大小无效。", false);
  return value;
}

function remoteBlobSize(value: unknown): number {
  const size = positiveSafeInteger(value, "MDBX2 Blob 大小");
  if (size > MDBX2_MAX_REMOTE_BLOB_BYTES) throw incompatibleResult("MDBX2 Blob 大小超过允许范围。");
  return size;
}

function optionalRemoteBlobSize(value: unknown): number | undefined {
  return value === null || value === undefined ? undefined : remoteBlobSize(value);
}

function positiveSafeInteger(value: unknown, label: string): number {
  const number = safeInteger(value, label);
  if (number < 1) throw incompatibleResult(`${label}无效。`);
  return number;
}

function decodeBoundedBase64(value: string, maximum: number, message: string): Uint8Array {
  try {
    const bytes = base64ToBytes(value);
    if (!bytes.length || bytes.length > maximum) throw new Error();
    return bytes;
  } catch {
    throw incompatibleResult(message);
  }
}

function objectResult(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw incompatibleResult(message);
  return value as Record<string, unknown>;
}

function exactObjectResult(value: unknown, keys: string[], message: string): Record<string, unknown> {
  const result = objectResult(value, message);
  const expected = new Set(keys);
  const actual = Object.keys(result);
  if (actual.length !== expected.size || actual.some((key) => !expected.has(key))) {
    throw incompatibleResult(message);
  }
  return result;
}

function boundedEncodedResultBytes(value: unknown, maximum: number, label: string): number {
  let encodedBytes: number;
  try {
    encodedBytes = new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    throw incompatibleResult(`Native Host MDBX2 ${label}无法编码。`);
  }
  if (encodedBytes > maximum) {
    throw incompatibleResult(`Native Host MDBX2 ${label}超过安全上限。`);
  }
  return encodedBytes;
}

/** Native logical IDs also contain legacy hash-derived 128-bit UUIDs. Their
 * version/variant bits are not session-handle authority. Preserve every bit. */
function domainIdentity(value: unknown, label: string): string {
  const id = stringResult(value, 36, `${label}身份无效。`);
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) throw incompatibleResult(`${label}身份无效。`);
  return id;
}
function optionalDomainIdentity(value: unknown, label: string): string | undefined {
  return value === null || value === undefined ? undefined : domainIdentity(value, label);
}

function opaqueHandle(value: unknown, label: string): string {
  const handle = stringResult(value, 36, `${label}句柄无效。`);
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(handle)) throw incompatibleResult(`${label}句柄无效。`);
  return handle;
}

function optionalOpaqueHandle(value: unknown, label: string): string | undefined {
  return value === null || value === undefined ? undefined : opaqueHandle(value, label);
}

function safeInteger(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw incompatibleResult(`${label}无效。`);
  return value;
}

function uint32Result(value: unknown, label: string): number {
  const number = safeInteger(value, label);
  if (number > MAX_UINT32) throw incompatibleResult(`${label}无效。`);
  return number;
}

function positiveUint32Result(value: unknown, label: string): number {
  const number = uint32Result(value, label);
  if (number < 1) throw incompatibleResult(`${label}无效。`);
  return number;
}

function positiveUint8Result(value: unknown, label: string): number {
  const number = positiveUint32Result(value, label);
  if (number > MAX_UINT8) throw incompatibleResult(`${label}无效。`);
  return number;
}

function tigaProfileResult(value: unknown): Mdbx2TigaProfile {
  if (value === "sky" || value === "multi" || value === "power") return value;
  throw incompatibleResult("Native Host MDBX2 Tiga 模式无效。");
}

function tigaComplianceResult(value: unknown): Mdbx2TigaCompliance {
  if (value === "compliant" || value === "exception" || value === "remediation-required") return value;
  throw incompatibleResult("Native Host MDBX2 Tiga 合规状态无效。");
}

function tigaUnlockMethodResult(value: unknown): Mdbx2TigaUnlockMethod {
  if (value === "pin" || value === "password" || value === "security-key" || value === "password-security-key") return value;
  throw incompatibleResult("Native Host MDBX2 Tiga 解锁方式无效。");
}

function tigaDeviceAssuranceResult(value: unknown): Mdbx2TigaDeviceAssurance {
  if (value === "unknown" || value === "standard" || value === "trusted-hardware") return value;
  throw incompatibleResult("Native Host MDBX2 Tiga 设备保障级别无效。");
}

function tigaAuditLevelResult(value: unknown): Mdbx2TigaAuditLevel {
  if (value === "security-changes" || value === "sensitive-operations" || value === "all-decisions") return value;
  throw incompatibleResult("Native Host MDBX2 Tiga 审计级别无效。");
}

function tigaBrowserLimitationResult(value: unknown): Mdbx2TigaBrowserLimitation {
  if (value === "device-assurance-insufficient"
      || value === "secure-clipboard-unavailable"
      || value === "screen-capture-protection-unavailable") return value;
  throw incompatibleResult("Native Host MDBX2 Tiga 浏览器限制无效。");
}

function collectionTitleValue(value: string): string {
  const title = typeof value === "string" ? value.trim() : "";
  if (!title || title.includes("\0") || new TextEncoder().encode(title).byteLength > MDBX2_MAX_COLLECTION_TITLE_BYTES) {
    throw new Mdbx2NativeHostError("collection-title-invalid", "MDBX2 文件夹名称无效或超过 4096 个 UTF-8 字节。", false);
  }
  return title;
}

function pageSizeValue(value: number | undefined): number {
  const pageSize = value ?? MDBX2_MAX_SUMMARY_PAGE_SIZE;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MDBX2_MAX_SUMMARY_PAGE_SIZE) throw new Mdbx2NativeHostError("page-size-invalid", "MDBX2 摘要分页大小无效。", false);
  return pageSize;
}

function historyPageSizeValue(value: number | undefined): number {
  const pageSize = value ?? 20;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MDBX2_MAX_HISTORY_PAGE_SIZE) {
    throw new Mdbx2NativeHostError("history-page-size-invalid", "MDBX2 历史分页大小无效。", false);
  }
  return pageSize;
}

function snapshotPageSizeValue(value: number | undefined): number {
  const pageSize = value ?? 20;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MDBX2_MAX_SNAPSHOT_PAGE_SIZE) {
    throw new Mdbx2NativeHostError("snapshot-page-size-invalid", "MDBX2 快照分页大小无效。", false);
  }
  return pageSize;
}

function snapshotPruneKeepLatestValue(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > MDBX2_MAX_SNAPSHOT_PRUNE_KEEP_LATEST) {
    throw new Mdbx2NativeHostError("snapshot-prune-keep-latest-invalid", "MDBX2 自动快照保留数量无效。", false);
  }
  return value;
}

function snapshotStructurePageSizeValue(value: number | undefined): number {
  const pageSize = value ?? 100;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MDBX2_MAX_SNAPSHOT_STRUCTURE_PAGE_SIZE) {
    throw new Mdbx2NativeHostError("snapshot-structure-page-size-invalid", "MDBX2 快照结构分页大小无效。", false);
  }
  return pageSize;
}

function snapshotStructureSideValue(value: unknown): Mdbx2SnapshotStructureSide {
  if (value === "current" || value === "snapshot") return value;
  throw new Mdbx2NativeHostError("snapshot-structure-side-invalid", "MDBX2 快照结构侧无效。", false);
}

function snapshotStructureSideResult(value: unknown): Mdbx2SnapshotStructureSide {
  if (value === "current" || value === "snapshot") return value;
  throw incompatibleResult("Native Host MDBX2 快照结构侧无效。");
}

function snapshotKindResult(value: unknown): "manual" | "automatic" {
  if (value === "manual" || value === "automatic") return value;
  throw incompatibleResult("Native Host MDBX2 快照类型无效。");
}

function snapshotNodeTypeResult(value: unknown): "folder" | "entry" {
  if (value === "folder" || value === "entry") return value;
  throw incompatibleResult("Native Host MDBX2 快照结构类型无效。");
}

function snapshotNodeStatusResult(value: unknown): "unchanged" | "added" | "removed" | "modified" {
  if (value === "unchanged" || value === "added" || value === "removed" || value === "modified") return value;
  throw incompatibleResult("Native Host MDBX2 快照结构状态无效。");
}

function conflictPageSizeValue(value: number | undefined): number {
  const pageSize = value ?? 20;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MDBX2_MAX_CONFLICT_PAGE_SIZE) {
    throw new Mdbx2NativeHostError("conflict-page-size-invalid", "MDBX2 冲突分页大小无效。", false);
  }
  return pageSize;
}

function conflictResolutionChoiceValue(value: unknown): Mdbx2ConflictResolutionChoice {
  if (value === "local-wins" || value === "incoming-wins") return value;
  throw new Mdbx2NativeHostError("conflict-choice-invalid", "MDBX2 冲突解决方式无效。", false);
}

function conflictResolutionChoiceResult(value: unknown): Mdbx2ConflictResolutionChoice {
  if (value === "local-wins" || value === "incoming-wins") return value;
  throw incompatibleResult("Native Host MDBX2 冲突解决方式无效。");
}

function attachmentPageSizeValue(value: number | undefined): number {
  const pageSize = value ?? 20;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MDBX2_MAX_ATTACHMENT_PAGE_SIZE) {
    throw new Mdbx2NativeHostError("attachment-page-size-invalid", "MDBX2 附件分页大小无效。", false);
  }
  return pageSize;
}

function attachmentStorageModeResult(value: unknown): "embedded-inline" | "embedded-chunked" | "external-hash-ref" {
  if (value === "embedded-inline" || value === "embedded-chunked" || value === "external-hash-ref") return value;
  throw incompatibleResult("Native Host MDBX2 附件存储方式无效。");
}

function attachmentUploadInput(input: Mdbx2AttachmentUploadBeginInput): Mdbx2AttachmentUploadBeginInput {
  const fileNameBytes = typeof input.fileName === "string" ? new TextEncoder().encode(input.fileName).byteLength : 0;
  if (!fileNameBytes || fileNameBytes > 4096 || !input.fileName.trim() || input.fileName.includes("\0")) {
    throw new Mdbx2NativeHostError("attachment-name-invalid", "MDBX2 附件名称为空、含 NUL 或超过 4096 字节。", false);
  }
  const mediaType = input.mediaType?.trim() || undefined;
  if (mediaType && (new TextEncoder().encode(mediaType).byteLength > 512 || mediaType.includes("\0"))) {
    throw new Mdbx2NativeHostError("attachment-media-type-invalid", "MDBX2 附件媒体类型超过 512 字节或含 NUL。", false);
  }
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes < 0 || input.sizeBytes > MDBX2_MAX_ATTACHMENT_BYTES) {
    throw new Mdbx2NativeHostError("attachment-size-invalid", "MDBX2 附件大小超过 64 MiB 上限。", false);
  }
  if (input.mode !== "create" && input.mode !== "replace") {
    throw new Mdbx2NativeHostError("attachment-mode-invalid", "MDBX2 附件上传方式无效。", false);
  }
  if (input.sha256 !== undefined && !/^[a-f0-9]{64}$/.test(input.sha256)) {
    throw new Mdbx2NativeHostError("attachment-sha256-invalid", "MDBX2 附件 SHA-256 无效。", false);
  }
  return {
    operationId: opaqueHandle(input.operationId, "附件操作"),
    attachmentId: opaqueHandle(input.attachmentId, "附件"),
    collectionId: domainIdentity(input.collectionId, "Collection"),
    objectId: domainIdentity(input.objectId, "Object"),
    fileName: input.fileName,
    mediaType,
    mode: input.mode,
    sizeBytes: input.sizeBytes,
    sha256: input.sha256
  };
}

function optionalInteger(value: unknown, label: string): number | undefined {
  return value === null || value === undefined ? undefined : safeInteger(value, label);
}

function stringResult(value: unknown, maxBytes: number, message: string): string {
  return textResult(value, maxBytes, false, message);
}

function textResult(value: unknown, maxBytes: number, allowEmpty: boolean, message: string): string {
  if (typeof value !== "string" || (!allowEmpty && !value) || new TextEncoder().encode(value).byteLength > maxBytes) throw incompatibleResult(message);
  return value;
}

function optionalString(value: unknown, maxBytes: number, label: string): string | undefined {
  return value === null || value === undefined ? undefined : stringResult(value, maxBytes, `${label}无效。`);
}

function optionalTextResult(value: unknown, maxBytes: number, allowEmpty: boolean, message: string): string | undefined {
  return value === null || value === undefined ? undefined : textResult(value, maxBytes, allowEmpty, message);
}

function optionalBooleanResult(value: unknown, message: string): boolean | undefined {
  return value === null || value === undefined ? undefined : booleanResult(value, message);
}

function boundedTextArray(value: unknown, maxItems: number, maxBytes: number, label: string): string[] {
  if (!Array.isArray(value) || value.length > maxItems) throw incompatibleResult(`${label}列表无效。`);
  return value.map((entry) => textResult(entry, maxBytes, false, `${label}无效。`));
}

function booleanResult(value: unknown, message: string): boolean {
  if (typeof value !== "boolean") throw incompatibleResult(message);
  return value;
}

function incompatibleResult(message: string): Mdbx2NativeHostError {
  return new Mdbx2NativeHostError("native-host-incompatible", message, false);
}
