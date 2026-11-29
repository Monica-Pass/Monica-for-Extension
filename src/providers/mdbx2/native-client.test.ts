import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MDBX2_CORE_REVISION,
  MDBX2_ENGINE_VERSION,
  MDBX2_FORMAT_VERSION,
  MDBX2_MAX_ATTACHMENT_BYTES,
  MDBX2_MAX_ATTACHMENT_MEMORY_BYTES,
  MDBX2_MAX_ATTACHMENT_PAGE_SIZE,
  MDBX2_MAX_ATTACHMENT_SESSIONS,
  MDBX2_MAX_ACTIVE_TRANSFERS,
  MDBX2_BLOB_REFERENCE_PAGE_SIZE,
  MDBX2_MAX_BINARY_CHUNK_BYTES,
  MDBX2_MAX_CONFLICT_PAGE_SIZE,
  MDBX2_MAX_CONFLICT_RESULT_BYTES,
  MDBX2_MAX_COLLECTION_RESULT_BYTES,
  MDBX2_MAX_COLLECTION_TITLE_BYTES,
  MDBX2_MAX_INBOUND_FILE_BYTES,
  MDBX2_MAX_HISTORY_PAGE_SIZE,
  MDBX2_MAX_HISTORY_REVERT_ITEMS,
  MDBX2_MAX_HISTORY_RESULT_BYTES,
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
  MDBX2_MAX_SNAPSHOT_RESULT_BYTES,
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
  MDBX2_SYNC_PROTOCOL_VERSION,
  MDBX2_SYNC_SEGMENT_PAGE_SIZE,
  MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION,
  MDBX2_WINDOWS_HELLO_RP_ID,
  Mdbx2NativeHostError,
  validateMdbx2HostCapabilities
} from "./native-contract";
import { Mdbx2NativeClient, type Mdbx2NativePort, type Mdbx2NativeRuntime } from "./native-client";

class FakeEvent<Listener extends (...args: never[]) => void> {
  readonly listeners = new Set<Listener>();
  addListener(listener: Listener): void { this.listeners.add(listener); }
  removeListener(listener: Listener): void { this.listeners.delete(listener); }
  emit(...args: Parameters<Listener>): void { for (const listener of this.listeners) listener(...args); }
}

class FakePort implements Mdbx2NativePort {
  readonly onMessage = new FakeEvent<(message: never) => void>();
  readonly onDisconnect = new FakeEvent<() => void>();
  readonly messages: unknown[] = [];
  disconnected = false;
  onPost?: (message: unknown) => void;

  postMessage(message: unknown): void {
    this.messages.push(message);
    this.onPost?.(message);
  }

  disconnect(): void { this.disconnected = true; }
}

class FakeRuntime implements Mdbx2NativeRuntime {
  lastError?: string;
  constructor(readonly port = new FakePort(), readonly connectError?: Error) {}
  connectNative(hostName: string): Mdbx2NativePort {
    expect(hostName).toBe(MDBX2_NATIVE_HOST_NAME);
    if (this.connectError) throw this.connectError;
    return this.port;
  }
  disconnectErrorMessage(): string | undefined { return this.lastError; }
}

const HELLO = {
  hostName: MDBX2_NATIVE_HOST_NAME,
  hostVersion: "0.1.0",
  protocolVersion: MDBX2_NATIVE_PROTOCOL_VERSION,
  mdbxCoreRevision: MDBX2_CORE_REVISION,
  mdbxEngineVersion: MDBX2_ENGINE_VERSION,
  mdbxFormatVersion: MDBX2_FORMAT_VERSION,
  supportsMdbx1: false,
  maxBinaryChunkBytes: MDBX2_MAX_BINARY_CHUNK_BYTES,
  maxInboundFileBytes: MDBX2_MAX_INBOUND_FILE_BYTES,
  maxActiveTransfers: MDBX2_MAX_ACTIVE_TRANSFERS,
  maxObjectPayloadBytes: MDBX2_MAX_OBJECT_PAYLOAD_BYTES,
  maxSummaryPageSize: MDBX2_MAX_SUMMARY_PAGE_SIZE,
  maxCollectionTitleBytes: MDBX2_MAX_COLLECTION_TITLE_BYTES,
  maxCollectionResultBytes: MDBX2_MAX_COLLECTION_RESULT_BYTES,
  supportsCollectionMutation: true,
  maxVaultDiagnosticCategories: MDBX2_MAX_VAULT_DIAGNOSTIC_CATEGORIES,
  maxVaultHealthIssueKinds: MDBX2_MAX_VAULT_HEALTH_ISSUE_KINDS,
  maxVaultDiagnosticsResultBytes: MDBX2_MAX_VAULT_DIAGNOSTICS_RESULT_BYTES,
  supportsVaultDiagnostics: true,
  supportsVaultHealthIssueKinds: true,
  maxHealthRepairItems: MDBX2_MAX_HEALTH_REPAIR_ITEMS,
  maxHealthRepairConflicts: MDBX2_MAX_HEALTH_REPAIR_CONFLICTS,
  maxHealthRepairResultBytes: MDBX2_MAX_HEALTH_REPAIR_RESULT_BYTES,
  supportsHealthRepair: true,
  maxVaultTigaResultBytes: MDBX2_MAX_VAULT_TIGA_RESULT_BYTES,
  maxVaultTigaUnlockMethods: MDBX2_MAX_VAULT_TIGA_UNLOCK_METHODS,
  maxVaultTigaBrowserLimitations: MDBX2_MAX_VAULT_TIGA_BROWSER_LIMITATIONS,
  supportsVaultTigaPosture: true,
  maxObjectBatchMutations: MDBX2_MAX_OBJECT_BATCH_MUTATIONS,
  maxObjectBatchIntentBytes: MDBX2_MAX_OBJECT_BATCH_INTENT_BYTES,
  maxHistoryPageSize: MDBX2_MAX_HISTORY_PAGE_SIZE,
  maxHistoryResultBytes: MDBX2_MAX_HISTORY_RESULT_BYTES,
  supportsHistoryDiff: true,
  maxHistoryRevertItems: MDBX2_MAX_HISTORY_REVERT_ITEMS,
  supportsHistoryRevert: true,
  maxSnapshotPageSize: MDBX2_MAX_SNAPSHOT_PAGE_SIZE,
  maxSnapshotStructurePageSize: MDBX2_MAX_SNAPSHOT_STRUCTURE_PAGE_SIZE,
  maxSnapshotResultBytes: MDBX2_MAX_SNAPSHOT_RESULT_BYTES,
  maxSnapshotNameBytes: MDBX2_MAX_SNAPSHOT_NAME_BYTES,
  maxSnapshotPruneCandidates: MDBX2_MAX_SNAPSHOT_PRUNE_CANDIDATES,
  maxSnapshotPruneKeepLatest: MDBX2_MAX_SNAPSHOT_PRUNE_KEEP_LATEST,
  supportsSnapshotStructure: true,
  supportsSnapshotMutation: true,
  supportsSnapshotPrune: true,
  maxConflictPageSize: MDBX2_MAX_CONFLICT_PAGE_SIZE,
  maxConflictResultBytes: MDBX2_MAX_CONFLICT_RESULT_BYTES,
  supportsConflictResolution: true,
  maxAttachmentBytes: MDBX2_MAX_ATTACHMENT_BYTES,
  maxAttachmentPageSize: MDBX2_MAX_ATTACHMENT_PAGE_SIZE,
  maxAttachmentSessions: MDBX2_MAX_ATTACHMENT_SESSIONS,
  maxAttachmentMemoryBytes: MDBX2_MAX_ATTACHMENT_MEMORY_BYTES,
  supportsAttachmentManagement: true,
  supportsDurableCloudSync: true,
  maxSyncSegmentPageSize: MDBX2_SYNC_SEGMENT_PAGE_SIZE,
  maxBlobReferencePageSize: MDBX2_BLOB_REFERENCE_PAGE_SIZE,
  maxRemoteBlobBytes: MDBX2_MAX_REMOTE_BLOB_BYTES,
  supportedUnlockMethods: ["password", "security-key", "password-security-key"],
  storageProfile: "full",
  syncProfile: "full",
  syncProtocolVersion: MDBX2_SYNC_PROTOCOL_VERSION,
  enabledStorageCapabilityIds: ["object-record-v2"],
  enabledSyncCapabilityIds: ["authenticated-state-delta-v8"],
  supportsWindowsHello: true,
  windowsHelloProtocolVersion: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION,
  windowsHelloRpId: MDBX2_WINDOWS_HELLO_RP_ID
} as const;

const DIAGNOSTIC_COUNTS = {
  commitCount: 0, tombstoneCount: 0, branchCount: 1, deviceCount: 1, snapshotCount: 0,
  unresolvedConflictCount: 0, projectCount: 0, folderCount: 0, deletedProjectCount: 0, entryCount: 0,
  deletedEntryCount: 0, attachmentCount: 0, deletedAttachmentCount: 0, externalAttachmentCount: 0,
  originalAttachmentBytes: 0, storedAttachmentBytes: 0
} as const;

const DIAGNOSTIC_REPORT = {
  checkedAtUnixSeconds: 1785648000,
  fileSizeBytes: 4096,
  formatVersion: MDBX2_FORMAT_VERSION,
  schemaVersion: 17,
  health: {
    healthy: true,
    issueCount: 0,
    infoCount: 0,
    warningCount: 0,
    errorCount: 0,
    criticalCount: 0,
    categories: [],
    issueKinds: []
  },
  diagnostics: DIAGNOSTIC_COUNTS
} as const;

const HEALTH_REPAIR_PLAN_HANDLE = "22222222-2222-4222-8222-222222222222";
const HEALTH_REPAIR_ITEM_HANDLE = "33333333-3333-4333-8333-333333333333";
const HEALTH_REPAIR_PLAN = {
  planHandle: HEALTH_REPAIR_PLAN_HANDLE,
  canApply: true,
  itemCount: 3,
  automaticCount: 2,
  conflictCount: 1,
  blockerCount: 0,
  automatic: [
    { kind: "missing-tombstone", objectType: "entry", itemCount: 1, tombstoneCount: 0 },
    { kind: "duplicate-tombstones", objectType: "attachment", itemCount: 1, tombstoneCount: 2 }
  ],
  conflicts: [{
    itemHandle: HEALTH_REPAIR_ITEM_HANDLE,
    kind: "active-object-tombstone-conflict",
    objectType: "project",
    tombstoneCount: 1
  }],
  blockers: []
} as const;

const HEALTH_REPAIR_RESULT = {
  status: "applied",
  repairedCount: 3,
  alreadyApplied: false,
  recoveryPointCreated: true,
  health: DIAGNOSTIC_REPORT.health
} as const;

const TIGA_POSTURE = {
  checkedAtUnixSeconds: 1785648000,
  profile: "multi",
  compliance: "compliant",
  hasException: false,
  warningCount: 0,
  unlock: {
    mode: "multi",
    configuredMethods: ["password"],
    hasPortableUnlock: true,
    hasSecurityKeyUnlock: false,
    hasCombinedPasswordSecurityKey: false,
    hasRequiredCombinedStrength: false,
    satisfiesPolicy: true,
    warningCount: 1
  },
  policy: {
    policyVersion: 2,
    portableUnlockAllowed: true,
    minimumAuthFactors: 1,
    securityKeyRequired: false,
    securityKeyRecommended: true,
    idleTimeoutSeconds: 600,
    maxLifetimeSeconds: 7200,
    lockOnBackground: true,
    freshAuthWindowSeconds: 300,
    revealRequiresFreshAuth: true,
    clipboardAllowed: true,
    clipboardTtlSeconds: 30,
    copyRequiresFreshAuth: true,
    secureClipboardRequired: false,
    screenCaptureProtectionRequired: false,
    exportAllowed: true,
    printAllowed: true,
    egressRequiresFreshAuth: true,
    egressMinimumAuthFactors: 1,
    persistentPlaintextCacheAllowed: false,
    attachmentTemporaryFilesAllowed: false,
    lockedCiphertextSyncAllowed: true,
    minimumRecoveryMethods: 1,
    portableRecoveryRequired: true,
    administrationRequiresFreshAuth: true,
    administrationMinimumAuthFactors: 1,
    auditDeletionAllowed: true,
    minimumDeviceAssurance: "standard",
    auditLevel: "sensitive-operations"
  },
  browser: {
    deviceAssurance: "standard",
    secureClipboardAvailable: false,
    screenCaptureProtectionAvailable: false,
    secureTemporaryFilesAvailable: true,
    limitations: []
  }
} as const;

afterEach(() => vi.useRealTimers());

describe("MDBX2 Native Messaging client", () => {
  it.each(['success', 'old-host', 'format', 'missing-blobs', 'size', 'digest'] as const)(
    'validates complete backup capabilities and descriptor: %s', async scenario => {
      const handle = '11111111-1111-4111-8111-111111111111';
      const runtime = new FakeRuntime();
      const descriptor = { fileHandle: handle, purpose: 'vault-backup', format: 'zip', blobCount: 3, sizeBytes: 4096, sha256: 'a'.repeat(64) };
      if (scenario === 'format') descriptor.format = 'rar';
      if (scenario === 'missing-blobs') descriptor.format = 'mdbx';
      if (scenario === 'size') descriptor.sizeBytes = 513 * 1024 * 1024;
      if (scenario === 'digest') descriptor.sha256 = 'invalid';
      runtime.port.onPost = message => {
        const request = message as { requestId: string; method: string };
        const result = request.method === 'host.hello' ? { ...HELLO, supportsCompleteBackup: scenario !== 'old-host' } : descriptor;
        queueMicrotask(() => runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never));
      };
      const client = new Mdbx2NativeClient(runtime);
      if (scenario === 'success') await expect(client.prepareCompleteBackup(handle)).resolves.toEqual(descriptor);
      else await expect(client.prepareCompleteBackup(handle)).rejects.toThrow();
      if (scenario === 'old-host') expect(runtime.port.messages).toHaveLength(1);
      client.close();
    });
  it.each(['success', 'wrong-identity', 'duplicate-result', 'missing-result', 'wrong-commit', 'partial-result', 'old-host', 'missing-revision'] as const)(
    'validates atomic group restore and never falls back to single writes: %s', async scenario => {
      const handle = '11111111-1111-4111-8111-111111111111', second = '22222222-2222-4222-8222-222222222222';
      const objects = [handle, second].map(objectId => ({ objectId, collectionId: handle, objectTypeId: 'login', expectedHeadCommitId: handle }));
      const input = { objects, writeRevision: { vaultId: handle, revisionSha256: 'a'.repeat(64) } };
      const runtime = new FakeRuntime();
      const receipt = { changed: true, operationId: handle, commitId: handle, alreadyCommitted: false,
        items: objects.map(row => ({ kind: 'restore', changed: true, objectId: row.objectId,
          logicalObjectId: `native:${row.objectId}`, collectionId: handle, objectTypeId: 'login' })) };
      if (scenario === 'wrong-identity') receipt.items[1].collectionId = second;
      if (scenario === 'duplicate-result') receipt.items[1] = receipt.items[0];
      if (scenario === 'missing-result') receipt.items.pop();
      if (scenario === 'wrong-commit') receipt.commitId = 'not-a-commit';
      if (scenario === 'partial-result') receipt.items[1].changed = false;
      runtime.port.onPost = message => {
        const request = message as { requestId: string; method: string };
        const result = request.method === 'host.hello' ? { ...HELLO, supportsObjectBatchRestore: scenario !== 'old-host',
          supportsVaultWriteRevision: scenario !== 'missing-revision' } : receipt;
        runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
      };
      const client = new Mdbx2NativeClient(runtime);
      try {
        const result = client.restoreObjects(handle, 'b'.repeat(64), input);
        if (scenario === 'success') await expect(result).resolves.toEqual(receipt);
        else await expect(result).rejects.toThrow();
        const methods = runtime.port.messages.map(message => (message as { method: string }).method);
        expect(methods).not.toContain('object.restore');
        expect(methods).not.toContain('object.batch');
        if (scenario === 'old-host' || scenario === 'missing-revision') expect(methods).toEqual(['host.hello']);
        else expect(runtime.port.messages).toContainEqual(expect.objectContaining({ method: 'object.restoreBatch',
          params: { vaultHandle: handle, operationScope: 'b'.repeat(64), ...input } }));
      } finally { client.close(); }
    });

  it('rejects incomplete, duplicate and oversized restore targets before dispatch', async () => {
    const handle = '11111111-1111-4111-8111-111111111111', runtime = new FakeRuntime(), client = new Mdbx2NativeClient(runtime);
    const row = { objectId: handle, collectionId: handle, objectTypeId: 'login', expectedHeadCommitId: handle };
    const revision = { vaultId: handle, revisionSha256: 'a'.repeat(64) };
    try {
      for (const objects of [[], [row, row], Array.from({ length: 51 }, () => row), [{ ...row, expectedHeadCommitId: '' }]])
        await expect(client.restoreObjects(handle, 'b'.repeat(64), { objects, writeRevision: revision })).rejects.toThrow();
      expect(runtime.port.messages).toEqual([]);
    } finally { client.close(); }
  });

  it.each(['success', 'wrong-identity', 'old-host', 'missing-revision'] as const)('validates native restore requests and receipts: %s', async scenario => {
    const handle = '11111111-1111-4111-8111-111111111111';
    const input = { objectId: handle, collectionId: handle, objectTypeId: 'login', expectedHeadCommitId: handle,
      writeRevision: { vaultId: handle, revisionSha256: 'a'.repeat(64) } };
    const runtime = new FakeRuntime();
    const receipt = { operationId: handle, commitId: handle, alreadyCommitted: false,
      logicalObjectId: `native:${handle}`, objectId: scenario === 'wrong-identity' ? '22222222-2222-4222-8222-222222222222' : handle,
      collectionId: handle, objectTypeId: 'login' };
    runtime.port.onPost = message => {
      const request = message as { requestId: string; method: string };
      const result = request.method === 'host.hello' ? { ...HELLO, supportsObjectRestore: scenario !== 'old-host',
        supportsVaultWriteRevision: scenario !== 'missing-revision' } : receipt;
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };
    const client = new Mdbx2NativeClient(runtime);
    try {
      const result = client.restoreObject(handle, 'b'.repeat(64), input);
      if (scenario === 'old-host' || scenario === 'missing-revision') {
        await expect(result).rejects.toMatchObject({ code: 'object-restore-host-update-required' });
        expect(runtime.port.messages.every(message => (message as { method: string }).method === 'host.hello')).toBe(true);
      } else {
        if (scenario === 'success') await expect(result).resolves.toEqual(receipt);
        else await expect(result).rejects.toMatchObject({ code: 'object-restore-invalid' });
        expect(runtime.port.messages).toContainEqual(expect.objectContaining({ method: 'object.restore',
          params: { vaultHandle: handle, operationScope: 'b'.repeat(64), ...input } }));
      }
    } finally { client.close(); }
  });

  it('binds guarded deletes to the exact vault revision and rejects old Hosts before any mutation', async () => {
    const handle = '11111111-1111-4111-8111-111111111111', revision = { vaultId: handle, revisionSha256: 'a'.repeat(64) };
    const runtime = new FakeRuntime();
    runtime.port.onPost = message => {
      const request = message as { requestId: string; method: string };
      const result = request.method === 'host.hello' ? { ...HELLO, supportsVaultWriteRevision: true, supportsNativeObjectIdentity: true,
        supportsObjectRevisionPreconditions: true, supportsLosslessJson: true } : request.method === 'vault.writeRevision' ? revision
        : { changed: true, operationId: handle, commitId: handle, alreadyCommitted: false,
          items: [{ kind: 'delete', changed: true, logicalObjectId: `native:${handle}`, objectId: handle }] };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };
    const client = new Mdbx2NativeClient(runtime);
    expect(await client.readWriteRevision(handle)).toEqual(revision);
    await client.mutateObjects(handle, 'b'.repeat(64), [{ kind: 'delete', logicalObjectId: `native:${handle}`, expectedHeadCommitId: handle }], 120_000, revision);
    expect(runtime.port.messages).toContainEqual(expect.objectContaining({ method: 'object.batch', params: expect.objectContaining({ writeRevision: revision }) }));
    await expect(client.mutateObjects(handle, 'b'.repeat(64), [{ kind: 'delete', logicalObjectId: handle }], 120_000, { ...revision, revisionSha256: 'broken' })).rejects.toThrow();
    client.close();
    const oldRuntime = new FakeRuntime();
    oldRuntime.port.onPost = message => { const request = message as { requestId: string };
      oldRuntime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result: HELLO } as never); };
    const old = new Mdbx2NativeClient(oldRuntime);
    await expect(old.readWriteRevision(handle)).rejects.toMatchObject({ code: 'vault-revision-host-update-required' });
    await expect(old.mutateObjects(handle, 'b'.repeat(64), [{ kind: 'delete', logicalObjectId: handle }], 120_000, revision)).rejects.toMatchObject({ code: 'vault-revision-host-update-required' });
    expect(oldRuntime.port.messages.every(message => (message as { method: string }).method === 'host.hello')).toBe(true);
    old.close();
  });

  it.each([
    { open: true, vaultId: "authenticated-vault-id" },
    { open: false, vaultId: null },
    { open: true, vaultId: undefined }
  ])("reads authenticated vault identity with legacy/locked compatibility: %j", async ({ open, vaultId }) => {
    const handle = "11111111-1111-4111-8111-111111111111";
    const runtime = new FakeRuntime();
    runtime.port.onPost = message => {
      const request = message as { requestId: string; method: string };
      const result = request.method === "host.hello" ? HELLO : { vaultHandle: handle, open, available: true, vaultId };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };
    const client = new Mdbx2NativeClient(runtime);
    await expect(client.vaultStatus(handle)).resolves.toEqual({
      vaultHandle: handle, open, available: true, ...(vaultId == null ? {} : { vaultId })
    });
    client.close();
  });

  it("forwards native deletion revision and prevents old helpers from receiving a native edit", async () => {
    const handle = "11111111-1111-4111-8111-111111111111";
    const runtime = new FakeRuntime();
    runtime.port.onPost = message => {
      const request = message as {requestId: string; method: string};
      const result = request.method === "host.hello"
        ? { ...HELLO, supportsNativeObjectIdentity: true, supportsObjectRevisionPreconditions: true, supportsLosslessJson: true }
        : { changed: true, logicalObjectId: `native:${handle}`, objectId: handle, commitId: handle, alreadyCommitted: false };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };
    const client = new Mdbx2NativeClient(runtime);
    await client.deleteObject(handle, handle, `native:${handle}`, handle);
    expect(runtime.port.messages).toContainEqual(expect.objectContaining({ method: "object.delete", params: { vaultHandle: handle, operationId: handle, logicalObjectId: `native:${handle}`, expectedHeadCommitId: handle } }));
    client.close();

    const oldRuntime = new FakeRuntime();
    oldRuntime.port.onPost = message => {
      const request = message as {requestId: string};
      oldRuntime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result: HELLO } as never);
    };
    const old = new Mdbx2NativeClient(oldRuntime);
    await expect(old.upsertObject(handle, handle, { logicalObjectId: `native:${handle}`, expectedHeadCommitId: handle, objectTypeId: "login", title: "Synthetic", payloadJson: '{"secret":"synthetic-only"}' })).rejects.toMatchObject({ code: "interop-host-update-required" });
    expect(oldRuntime.port.messages).toHaveLength(1);
    old.close();
  });
  it("blocks native collection writes through helpers without atomic attachment moves", async () => {
    const handle = "11111111-1111-4111-8111-111111111111";
    const runtime = new FakeRuntime();
    runtime.port.onPost = message => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true,
        result: { ...HELLO, supportsNativeObjectIdentity: true, supportsObjectRevisionPreconditions: true, supportsLosslessJson: true } } as never);
    };
    const client = new Mdbx2NativeClient(runtime);
    const input = { logicalObjectId: `native:${handle}`, collectionId: handle, expectedHeadCommitId: handle,
      objectTypeId: "login", title: "Synthetic", payloadJson: "{}" };
    await expect(client.upsertObject(handle, handle, input)).rejects.toMatchObject({ code: "attachment-move-host-update-required" });
    await expect(client.mutateObjects(handle, "ab".repeat(32), [{ kind: "upsert", ...input }])).rejects.toMatchObject({ code: "attachment-move-host-update-required" });
    expect(runtime.port.messages.every(message => (message as { method: string }).method === "host.hello")).toBe(true);
    client.close();
  });
  it("performs a pinned hello request and validates MDBX2-only capabilities", async () => {
    const runtime = new FakeRuntime();
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result: HELLO
      } as never);
    };
    const client = new Mdbx2NativeClient(runtime, () => "request-1");

    await expect(client.hello()).resolves.toEqual(HELLO);
    expect(runtime.port.messages).toEqual([{
      protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
      requestId: "request-1",
      method: "host.hello",
      params: {}
    }]);
    client.close();
  });

  it("reuses cached host capabilities per owner and re-reads them after the port is replaced", async () => {
    const handle = "11111111-1111-4111-8111-111111111111";
    const runtime = new FakeRuntime();
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result: HELLO } as never);
    };
    const client = new Mdbx2NativeClient(runtime);
    await expect(client.hello(5_000, handle)).resolves.toEqual(HELLO);
    await expect(client.hello(5_000, handle)).resolves.toEqual(HELLO);
    expect(runtime.port.messages).toEqual([expect.objectContaining({ method: "host.hello" })]);
    // A replaced port must re-read capabilities instead of replaying stale ones.
    runtime.port.onDisconnect.emit();
    await expect(client.hello(5_000, handle)).resolves.toEqual(HELLO);
    expect(runtime.port.messages).toHaveLength(2);
    client.close();
  });

  it.each(["upsert", "delete", "batch"] as const)("blocks API token %s on old helpers before sending credential material", async (method) => {
    const runtime = new FakeRuntime();
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result: HELLO } as never);
    };
    const client = new Mdbx2NativeClient(runtime);
    const handle = "11111111-1111-4111-8111-111111111111";
    const logicalObjectId = `api-token:${handle}`;
    const input = { logicalObjectId, objectTypeId: "api-token", title: "Workspace key", payloadJson: '{"schema":"monica.api-token.v1","provider":"github","api_base":"","token":"synthetic-private-token"}', apiTokenMetadataJson: '{"schema":"monica.api-token.fields.v1"}', apiTokenFavorite: false };
    try {
      const operation = method === "upsert" ? client.upsertObject(handle, handle, input)
        : method === "delete" ? client.deleteObject(handle, handle, logicalObjectId)
          : client.mutateObjects(handle, "synthetic-operation", [{ kind: "upsert", ...input }]);
      await expect(operation).rejects.toMatchObject({ code: "api-token-host-update-required" });
      expect(runtime.port.messages).toEqual([expect.objectContaining({ method: "host.hello" })]);
      expect(JSON.stringify(runtime.port.messages)).not.toContain("synthetic-private-token");
    } finally { client.close(); }
  });

  it("keeps Windows Hello registration and verification material inside the Native Host contract", async () => {
    const runtime = new FakeRuntime();
    const bindingId = "11111111-1111-4111-8111-111111111111";
    const proofId = "22222222-2222-4222-8222-222222222222";
    const challenge = "A".repeat(43);
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string; method: string; params: Record<string, unknown> };
      const result = request.method === "hello.status"
        ? { version: 1, supported: true, available: true, enrolled: true, bindingIdPresent: true, rpId: MDBX2_WINDOWS_HELLO_RP_ID, reason: "ready" }
        : request.method === "hello.enroll"
          ? { version: 1, bindingId, rpId: MDBX2_WINDOWS_HELLO_RP_ID, enrolledAtUnixSeconds: 1_785_600_000, verified: true }
          : request.method === "hello.verify"
            ? { version: 1, verified: true, bindingId, proofId, expiresAtUnixSeconds: 1_785_600_060 }
            : { version: 1, revoked: true, bindingId };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };
    let sequence = 0;
    const client = new Mdbx2NativeClient(runtime, () => `hello-request-${++sequence}`);

    await expect(client.windowsHelloStatus(bindingId)).resolves.toMatchObject({ enrolled: true, reason: "ready" });
    await expect(client.enrollWindowsHello(bindingId)).resolves.toMatchObject({ bindingId, verified: true });
    await expect(client.verifyWindowsHello(bindingId, challenge)).resolves.toMatchObject({ bindingId, proofId, verified: true });
    await expect(client.revokeWindowsHello(bindingId)).resolves.toBe(true);
    expect(JSON.stringify(runtime.port.messages)).not.toContain("credentialId");
    expect(JSON.stringify(runtime.port.messages)).not.toContain("privateKey");
    client.close();
  });

  it("accepts the bounded damaged-binding status without exposing credential material", async () => {
    const runtime = new FakeRuntime();
    const bindingId = "11111111-1111-4111-8111-111111111111";
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result: { version: 1, supported: true, available: true, enrolled: false, bindingIdPresent: true, rpId: MDBX2_WINDOWS_HELLO_RP_ID, reason: "binding-record-invalid" }
      } as never);
    };
    const client = new Mdbx2NativeClient(runtime, () => "hello-invalid-record");
    await expect(client.windowsHelloStatus(bindingId)).resolves.toMatchObject({ enrolled: false, bindingIdPresent: true, reason: "binding-record-invalid" });
    expect(JSON.stringify(runtime.port.messages)).not.toContain("credentialId");
    client.close();
  });

  it("rejects a Host that claims MDBX1 support or a different chunk boundary", () => {
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, supportsMdbx1: true })).toThrowError(Mdbx2NativeHostError);
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, maxBinaryChunkBytes: 64 * 1024 })).toThrow("分块限制");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, supportsHistoryRevert: false })).toThrow("历史恢复能力");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, supportsSnapshotPrune: false })).toThrow("自动快照清理能力");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, supportsCollectionMutation: false })).toThrow("Collection 管理能力");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, supportsVaultDiagnostics: false })).toThrow("诊断刷新能力");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, supportsVaultHealthIssueKinds: false })).toThrow("诊断原因能力");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, maxHealthRepairItems: 1 })).toThrow("健康修复数量限制");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, maxHealthRepairConflicts: 1 })).toThrow("健康修复冲突限制");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, maxHealthRepairResultBytes: 1 })).toThrow("健康修复响应限制");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, supportsHealthRepair: false })).toThrow("健康修复能力");
    expect(() => validateMdbx2HostCapabilities({ ...HELLO, supportsVaultTigaPosture: false })).toThrow("Tiga 安全态势能力");
  });

  it("preserves stable Host error codes and retryability", async () => {
    const runtime = new FakeRuntime();
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: false,
        error: { code: "vault-locked", message: "Vault is locked.", retryable: true }
      } as never);
    };
    const client = new Mdbx2NativeClient(runtime, () => "request-2");

    await expect(client.hello()).rejects.toMatchObject({ code: "vault-locked", retryable: true });
    client.close();
  });

  it("validates bounded Collection list and all retry-safe mutation methods", async () => {
    const runtime = new FakeRuntime();
    const vaultHandle = "11111111-1111-4111-8111-111111111111";
    const operationId = "22222222-2222-4222-8222-222222222222";
    const collectionId = "33333333-3333-4333-8333-333333333333";
    const parentCollectionId = "44444444-4444-4444-8444-444444444444";
    const commitId = "55555555-5555-4555-8555-555555555555";
    const requests: Array<{ method: string; params: Record<string, unknown> }> = [];
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string; method: string; params: Record<string, unknown> };
      requests.push({ method: request.method, params: request.params });
      const collection = {
        collectionId,
        title: request.method === "collection.rename" ? request.params.title : "Accounts",
        collectionTypeId: null,
        profileSchemaVersion: null,
        groupId: request.method === "collection.move" || request.method === "collection.restore"
          ? request.params.parentCollectionId
          : parentCollectionId,
        iconRef: null,
        favorite: false,
        archived: false,
        attachmentCount: 0,
        headCommitId: commitId,
        deleted: request.method === "collection.delete",
        updatedAt: "2026-08-02T00:00:00Z"
      };
      const result = request.method === "collection.list"
        ? { items: [collection], nextCursor: null }
        : { operationId, commitId, alreadyCommitted: false, collection };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result
      } as never);
    };
    let requestNumber = 0;
    const client = new Mdbx2NativeClient(runtime, () => `collection-request-${++requestNumber}`);

    await expect(client.listCollections(vaultHandle, { excludeRoot: true, pageSize: 50 })).resolves.toMatchObject({ items: [{ collectionId, groupId: parentCollectionId }] });
    await expect(client.createCollection(vaultHandle, operationId, collectionId, "  Accounts  ", parentCollectionId)).resolves.toMatchObject({ operationId, collection: { title: "Accounts" } });
    await expect(client.renameCollection(vaultHandle, operationId, collectionId, "Work")).resolves.toMatchObject({ collection: { title: "Work" } });
    await expect(client.moveCollection(vaultHandle, operationId, collectionId)).resolves.toMatchObject({ collection: { groupId: undefined } });
    await expect(client.deleteCollection(vaultHandle, operationId, collectionId)).resolves.toMatchObject({ collection: { deleted: true } });
    await expect(client.restoreCollection(vaultHandle, operationId, collectionId, parentCollectionId)).resolves.toMatchObject({ collection: { groupId: parentCollectionId, deleted: false } });

    expect(requests.map(({ method }) => method)).toEqual([
      "collection.list", "collection.create", "collection.rename", "collection.move", "collection.delete", "collection.restore"
    ]);
    expect(requests[0].params).toMatchObject({ deleted: false, excludeRoot: true, pageSize: 50, cursor: null });
    expect(requests[1].params).toMatchObject({ operationId, collectionId, title: "Accounts", parentCollectionId });
    expect(requests[3].params).toMatchObject({ parentCollectionId: null });
    client.close();
  });

  it("keeps legacy MDBX collection group labels that are not UUIDs", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result: {
          items: [{
            collectionId: handle, title: "Golden", collectionTypeId: null, profileSchemaVersion: null,
            groupId: "golden", iconRef: null, favorite: false, archived: false, attachmentCount: 0,
            headCommitId: "commit-1", deleted: false, updatedAt: "2026-08-02T00:00:00Z"
          }],
          nextCursor: null
        }
      } as never);
    };
    const client = new Mdbx2NativeClient(runtime, () => crypto.randomUUID());
    await expect(client.listCollections(handle)).resolves.toMatchObject({ items: [{ collectionId: handle, groupId: "golden" }] });
    client.close();
  });

  it("rejects invalid Collection titles, mismatched targets, and extra result fields", async () => {
    const runtime = new FakeRuntime();
    const vaultHandle = "11111111-1111-4111-8111-111111111111";
    const operationId = "22222222-2222-4222-8222-222222222222";
    const collectionId = "33333333-3333-4333-8333-333333333333";
    const otherCollectionId = "44444444-4444-4444-8444-444444444444";
    const commitId = "55555555-5555-4555-8555-555555555555";
    const client = new Mdbx2NativeClient(runtime, () => "collection-invalid-request");

    await expect(client.createCollection(vaultHandle, operationId, collectionId, "   ")).rejects.toMatchObject({ code: "collection-title-invalid" });
    await expect(client.createCollection(vaultHandle, operationId, collectionId, "x".repeat(MDBX2_MAX_COLLECTION_TITLE_BYTES + 1))).rejects.toMatchObject({ code: "collection-title-invalid" });
    expect(runtime.port.messages).toHaveLength(0);

    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result: {
          operationId,
          commitId,
          alreadyCommitted: false,
          collection: {
            collectionId: otherCollectionId,
            title: "Accounts",
            collectionTypeId: null,
            profileSchemaVersion: null,
            groupId: null,
            iconRef: null,
            favorite: false,
            archived: false,
            attachmentCount: 0,
            headCommitId: commitId,
            deleted: false,
            updatedAt: "2026-08-02T00:00:00Z"
          },
          leakedPayload: "forbidden"
        }
      } as never);
    };
    await expect(client.renameCollection(vaultHandle, operationId, collectionId, "Accounts"))
      .rejects.toMatchObject({ code: "native-host-incompatible" });
    client.close();
  });

  it("uses bounded transfer and MDBX2-only vault lifecycle methods", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    let requestNumber = 0;
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string; method: string };
      const result: Record<string, unknown> = {
        "transfer.begin": { transferId: handle, nextOffset: 0, maxChunkBytes: MDBX2_MAX_BINARY_CHUNK_BYTES },
        "transfer.chunk": { nextOffset: 3, acceptedBytes: 3, repeated: false },
        "transfer.finish": { fileHandle: handle, purpose: "vault-bootstrap", sizeBytes: 3, sha256: "a".repeat(64) },
        "vault.inspect": {
          source: { kind: "file", handle }, initialized: true, formatVersion: MDBX2_FORMAT_VERSION, schemaVersion: 17,
          minReaderVersion: "MDBX-2", minWriterVersion: "MDBX-2", requiresUpgrade: false,
          unknownCriticalExtensions: false, targetFormatVersion: MDBX2_FORMAT_VERSION, targetSchemaVersion: 17
        },
        "vault.open": {
          vaultHandle: handle, vaultId: handle, deviceId: handle,
          migrated: false, preUpgradeBackupCreated: false, ...DIAGNOSTIC_REPORT
        },
        "vault.status": { vaultHandle: handle, open: true, available: true },
        "vault.diagnostics": DIAGNOSTIC_REPORT,
        "vault.tiga": TIGA_POSTURE,
        "vault.lock": { locked: true },
        "collection.list": { items: [{ collectionId: handle, title: ".monica-root", collectionTypeId: null, profileSchemaVersion: null, groupId: null, iconRef: null, favorite: false, archived: false, attachmentCount: 0, headCommitId: "commit-1", deleted: false, updatedAt: "2026-08-02T00:00:00Z" }], nextCursor: null },
        "object.list": { items: [{ objectId: handle, collectionId: handle, objectTypeId: "login", title: "Example", payloadSchemaVersion: 1, headCommitId: "commit-2", deleted: false, updatedAt: "2026-08-02T00:00:00Z" }], nextCursor: null },
        "object.reveal": { objectId: handle, collectionId: handle, objectTypeId: "login", title: "Example", payloadJson: JSON.stringify({ kind: "password", monica_entry_id: "password:1" }), payloadSchemaVersion: 1, deleted: false },
        "object.upsert": { commitId: "commit-3", alreadyCommitted: false, logicalObjectId: "password:1", objectId: handle, collectionId: handle, objectTypeId: "login" },
        "object.delete": { changed: true, commitId: "commit-4", alreadyCommitted: false, logicalObjectId: "password:1", objectId: handle },
        "object.batch": {
          changed: true,
          operationId: handle,
          commitId: "commit-5",
          alreadyCommitted: false,
          items: [
            { kind: "upsert", changed: true, logicalObjectId: "password:1", objectId: handle, collectionId: handle, objectTypeId: "login" },
            { kind: "delete", changed: true, logicalObjectId: "password:2", objectId: handle, collectionId: null, objectTypeId: null }
          ]
        },
        "object.operation.status": { known: true, committed: true, commitId: "commit-5" },
        "object.operation.resolve": { known: true, committed: true, operationId: handle, commitId: "commit-5" },
        "history.list": {
          items: [{
            commitId: handle,
            deviceId: handle,
            localSeq: 5,
            commitKind: "change",
            changeScope: "entry",
            createdAt: "2026-08-02T00:00:00Z",
            operationId: "android-batch-operation",
            operationKind: "monica-extension-batch-objects",
            branchName: "main",
            message: null,
            changes: [{ objectType: "entry", objectId: handle, action: "update", fields: ["payload"] }],
            parentIds: [],
            legacy: false
          }],
          nextCursor: null
        },
        "history.diff": {
          items: [{
            commitId: handle,
            objectType: "entry",
            objectId: handle,
            collectionId: handle,
            previousTitle: "Before",
            currentTitle: "After",
            previousDeleted: false,
            currentDeleted: false,
            changedFields: ["payload"],
            payloadChanged: true,
            contentType: "login",
            createdAt: "2026-08-02T00:00:00Z"
          }]
        },
        "history.revert": { operationId: handle, commitId: handle, revertedObjectCount: 1 },
        "snapshot.list": {
          items: [{
            snapshotId: handle,
            baseCommitId: handle,
            name: "手动快照",
            kind: "manual",
            isFull: true,
            payloadBytes: 128,
            createdAt: "2026-08-02T00:00:00Z",
            createdByDeviceId: "device-a",
            autoPrune: false,
            integrityOk: true
          }],
          nextCursor: null
        },
        "snapshot.structure": {
          snapshotId: handle,
          side: "snapshot",
          currentItemCount: 2,
          snapshotItemCount: 1,
          totalNodes: 1,
          items: [{
            nodeId: handle,
            parentNodeId: null,
            name: "工作账号",
            nodeType: "entry",
            path: "登录/工作账号",
            status: "modified",
            childCount: 0
          }],
          nextCursor: null
        },
        "snapshot.prune.plan": { planToken: "a".repeat(64), keepLatest: 0, candidateCount: 2, hasMore: false, totalCiphertextBytes: 256 },
        "snapshot.prune.execute": { planToken: "a".repeat(64), commitId: handle, deletedSnapshotCount: 2 },
        "snapshot.create": { operationId: handle, snapshotId: handle, commitId: handle, alreadyCompleted: false },
        "snapshot.delete": { operationId: handle, snapshotId: handle, commitId: null, alreadyCompleted: true },
        "snapshot.restore": { operationId: handle, snapshotId: handle, commitId: handle, affectedObjectCount: 2, alreadyCompleted: false },
        "conflict.list": {
          items: [{
            conflictId: handle,
            objectType: "entry",
            objectId: handle,
            displayTitle: "Local account",
            contentType: "login",
            conflictingFields: ["payload", "title_ct"],
            createdAt: "2026-08-02T00:00:00Z"
          }],
          nextCursor: null
        },
        "conflict.resolve": {
          resolved: true,
          alreadyResolved: false,
          conflictId: handle,
          objectType: "entry",
          objectId: handle,
          choice: "incoming-wins",
          resolvedAt: "2026-08-02T00:01:00Z"
        },
        "attachment.list": {
          items: [{ attachmentId: handle, fileName: "evidence.bin", mediaType: "application/octet-stream", sizeBytes: 3, storageMode: "external-hash-ref", protected: true, deleted: false, updatedAt: "2026-08-02T00:00:00Z" }],
          nextCursor: null
        },
        "attachment.read.begin": { readHandle: handle, attachmentId: handle, fileName: "evidence.bin", mediaType: "application/octet-stream", sizeBytes: 3, maxChunkBytes: MDBX2_MAX_BINARY_CHUNK_BYTES },
        "attachment.read.chunk": { readHandle: handle, attachmentId: handle, fileName: "evidence.bin", mediaType: "application/octet-stream", sizeBytes: 3, offset: 0, dataBase64: "AQID", nextOffset: 3, eof: true },
        "attachment.read.release": { released: true },
        "attachment.upload.begin": { transferId: handle, operationId: handle, attachmentId: handle, nextOffset: 0, maxChunkBytes: MDBX2_MAX_BINARY_CHUNK_BYTES, alreadyCommitted: false },
        "attachment.upload.chunk": { transferId: handle, nextOffset: 3, acceptedBytes: 3, repeated: false },
        "attachment.upload.finish": { transferId: handle, attachment: { attachmentId: handle, fileName: "evidence.bin", mediaType: "application/octet-stream", sizeBytes: 3, storageMode: "external-hash-ref", protected: true, deleted: false }, commitId: handle, alreadyCommitted: false, changed: true },
        "attachment.upload.abort": { aborted: true },
        "attachment.delete": { operationId: handle, attachment: { attachmentId: handle, fileName: "evidence.bin", mediaType: "application/octet-stream", sizeBytes: 3, storageMode: "external-hash-ref", protected: true, deleted: true }, commitId: handle, alreadyCommitted: false, changed: true }
      }[request.method] as Record<string, unknown>;
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };
    const client = new Mdbx2NativeClient(runtime, () => `request-${++requestNumber}`);

    await expect(client.beginInboundTransfer(3, "a".repeat(64))).resolves.toMatchObject({ transferId: handle, nextOffset: 0 });
    await expect(client.sendInboundChunk(handle, 0, new Uint8Array([1, 2, 3]))).resolves.toMatchObject({ nextOffset: 3, acceptedBytes: 3 });
    await expect(client.finishInboundTransfer(handle)).resolves.toMatchObject({ fileHandle: handle, sizeBytes: 3 });
    await expect(client.inspectVault({ kind: "file", handle })).resolves.toMatchObject({ formatVersion: "MDBX-2", schemaVersion: 17, unlockMethods: [], portableUnlockAvailable: false });
    await expect(client.openVault({ kind: "file", handle }, { method: "password", password: "" })).resolves.toMatchObject({ vaultHandle: handle, health: { healthy: true } });
    await expect(client.vaultStatus(handle)).resolves.toEqual({ vaultHandle: handle, open: true, available: true });
    await expect(client.vaultDiagnostics(handle)).resolves.toMatchObject({ fileSizeBytes: 4096, health: { issueCount: 0 }, diagnostics: { folderCount: 0 } });
    await expect(client.vaultTiga(handle)).resolves.toMatchObject({ profile: "multi", unlock: { configuredMethods: ["password"], satisfiesPolicy: true }, browser: { limitations: [] } });
    await expect(client.listCollections(handle)).resolves.toMatchObject({ items: [{ collectionId: handle, title: ".monica-root" }] });
    await expect(client.listObjects(handle, handle)).resolves.toMatchObject({ items: [{ objectId: handle, objectTypeId: "login" }] });
    await expect(client.revealObject(handle, handle)).resolves.toMatchObject({ payloadSchemaVersion: 1, payloadJson: expect.stringContaining("password:1") });
    await expect(client.upsertObject(handle, handle, { logicalObjectId: "password:1", objectTypeId: "login", title: "Example", payloadJson: JSON.stringify({ kind: "password", monica_entry_id: "password:1" }) })).resolves.toMatchObject({ commitId: "commit-3", objectId: handle });
    await expect(client.deleteObject(handle, handle, "password:1")).resolves.toMatchObject({ changed: true, commitId: "commit-4" });
    await expect(client.mutateObjects(handle, "ab".repeat(32), [
      { kind: "upsert", logicalObjectId: "password:1", objectTypeId: "login", title: "Example", payloadJson: JSON.stringify({ kind: "password", monica_entry_id: "password:1" }) },
      { kind: "delete", logicalObjectId: "password:2" }
    ])).resolves.toMatchObject({ changed: true, commitId: "commit-5", items: [{ kind: "upsert" }, { kind: "delete" }] });
    await expect(client.objectOperationStatus(handle, handle)).resolves.toEqual({ known: true, committed: true, commitId: "commit-5" });
    await expect(client.resolveObjectOperation(handle, "ab".repeat(32))).resolves.toEqual({ known: true, committed: true, operationId: handle, commitId: "commit-5" });
    await expect(client.listCommitHistory(handle)).resolves.toMatchObject({ items: [{ commitId: handle, operationKind: "monica-extension-batch-objects", changes: [{ fields: ["payload"] }] }] });
    await expect(client.listCommitDiff(handle, handle)).resolves.toMatchObject({ items: [{ commitId: handle, currentTitle: "After", payloadChanged: true, contentType: "login" }] });
    await expect(client.revertCommit(handle, handle, handle)).resolves.toEqual({ operationId: handle, commitId: handle, revertedObjectCount: 1 });
    await expect(client.listSnapshots(handle)).resolves.toMatchObject({ items: [{ snapshotId: handle, name: "手动快照", integrityOk: true }] });
    await expect(client.listSnapshotStructure(handle, handle, "snapshot")).resolves.toMatchObject({ side: "snapshot", totalNodes: 1, items: [{ name: "工作账号", status: "modified" }] });
    await expect(client.planAutomaticSnapshotPrune(handle)).resolves.toEqual({ planToken: "a".repeat(64), keepLatest: 0, candidateCount: 2, hasMore: false, totalCiphertextBytes: 256 });
    await expect(client.pruneAutomaticSnapshots(handle, "a".repeat(64))).resolves.toEqual({ planToken: "a".repeat(64), commitId: handle, deletedSnapshotCount: 2 });
    await expect(client.createSnapshot(handle, handle, " 手动快照 ")).resolves.toMatchObject({ operationId: handle, alreadyCompleted: false });
    await expect(client.deleteSnapshot(handle, handle, handle)).resolves.toEqual({ operationId: handle, snapshotId: handle, commitId: undefined, alreadyCompleted: true });
    await expect(client.restoreSnapshot(handle, handle, handle)).resolves.toMatchObject({ operationId: handle, affectedObjectCount: 2 });
    await expect(client.listConflicts(handle)).resolves.toMatchObject({ items: [{ conflictId: handle, displayTitle: "Local account", conflictingFields: ["payload", "title_ct"] }] });
    await expect(client.resolveConflict(handle, handle, handle, "incoming-wins")).resolves.toMatchObject({ resolved: true, alreadyResolved: false, choice: "incoming-wins" });
    await expect(client.listAttachments(handle, handle, handle)).resolves.toMatchObject({ items: [{ attachmentId: handle, fileName: "evidence.bin", sizeBytes: 3 }] });
    await expect(client.beginAttachmentRead(handle, handle)).resolves.toMatchObject({ readHandle: handle, sizeBytes: 3 });
    await expect(client.readAttachmentChunk(handle, 0)).resolves.toMatchObject({ nextOffset: 3, eof: true });
    await expect(client.releaseAttachmentRead(handle)).resolves.toBe(true);
    await expect(client.beginAttachmentUpload(handle, { operationId: handle, attachmentId: handle, collectionId: handle, objectId: handle, fileName: "evidence.bin", mediaType: "application/octet-stream", mode: "create", sizeBytes: 3, sha256: "a".repeat(64) })).resolves.toMatchObject({ transferId: handle, nextOffset: 0 });
    await expect(client.sendAttachmentUploadChunk(handle, 0, new Uint8Array([1, 2, 3]))).resolves.toMatchObject({ nextOffset: 3, acceptedBytes: 3 });
    await expect(client.finishAttachmentUpload(handle)).resolves.toMatchObject({ attachment: { attachmentId: handle }, changed: true });
    await expect(client.abortAttachmentUpload(handle)).resolves.toBe(true);
    await expect(client.deleteAttachment(handle, handle, handle)).resolves.toMatchObject({ operationId: handle, attachment: { deleted: true } });
    await expect(client.lockVault(handle)).resolves.toBe(true);
    expect((runtime.port.messages[4] as { params: unknown }).params).toEqual({
      source: { kind: "file", handle },
      credential: { method: "password", password: "" }
    });
    client.close();
  });

  it("validates transfer chunk boundaries against the requested offset and length", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    let reply: Record<string, unknown> = { nextOffset: 3, acceptedBytes: 3, repeated: false };
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result: reply } as never);
    };
    const client = new Mdbx2NativeClient(runtime);
    await expect(client.sendInboundChunk(handle, 0, new Uint8Array([1, 2, 3]))).resolves.toMatchObject({ nextOffset: 3, acceptedBytes: 3, repeated: false });
    reply = { nextOffset: 4, acceptedBytes: 3, repeated: false };
    await expect(client.sendInboundChunk(handle, 0, new Uint8Array([1, 2, 3]))).rejects.toMatchObject({ code: "native-host-incompatible" });
    reply = { nextOffset: 3, acceptedBytes: 2, repeated: false };
    await expect(client.sendInboundChunk(handle, 0, new Uint8Array([1, 2, 3]))).rejects.toMatchObject({ code: "native-host-incompatible" });
    reply = { nextOffset: 6, acceptedBytes: 0, repeated: true };
    await expect(client.sendInboundChunk(handle, 3, new Uint8Array([4, 5, 6]))).resolves.toMatchObject({ nextOffset: 6, acceptedBytes: 0, repeated: true });
    reply = { nextOffset: 5, acceptedBytes: 0, repeated: true };
    await expect(client.sendInboundChunk(handle, 3, new Uint8Array([4, 5, 6]))).rejects.toMatchObject({ code: "native-host-incompatible" });
    reply = { nextOffset: 6, acceptedBytes: 3, repeated: true };
    await expect(client.sendInboundChunk(handle, 3, new Uint8Array([4, 5, 6]))).rejects.toMatchObject({ code: "native-host-incompatible" });
    client.close();
  });

  it("parses migratable MDBX-1 inspection without claiming live MDBX1 support", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result: {
          source: { kind: "file", handle }, initialized: true, formatVersion: "MDBX-1", schemaVersion: 1,
          requiresUpgrade: true, unknownCriticalExtensions: false, targetFormatVersion: MDBX2_FORMAT_VERSION,
          targetSchemaVersion: 17, unlockMethods: ["password"], portableUnlockAvailable: true
        }
      } as never);
    };
    const client = new Mdbx2NativeClient(runtime, () => crypto.randomUUID());
    await expect(client.inspectVault({ kind: "file", handle })).resolves.toMatchObject({
      formatVersion: "MDBX-1", requiresUpgrade: true, targetFormatVersion: "MDBX-2", unlockMethods: ["password"]
    });
  });

  it("accepts inspection with no listed unlock methods", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result: {
          source: { kind: "file", handle }, initialized: true, formatVersion: "MDBX-1",
          requiresUpgrade: true, unknownCriticalExtensions: false, targetFormatVersion: MDBX2_FORMAT_VERSION,
          targetSchemaVersion: 17, unlockMethods: []
        }
      } as never);
    };
    const client = new Mdbx2NativeClient(runtime, () => crypto.randomUUID());
    await expect(client.inspectVault({ kind: "file", handle })).resolves.toMatchObject({
      formatVersion: "MDBX-1", unlockMethods: [], portableUnlockAvailable: false
    });
  });

  it("plans and applies bounded identifier-free health repair through exact requests", async () => {
    const runtime = new FakeRuntime();
    const vaultHandle = "11111111-1111-4111-8111-111111111111";
    const operationId = "44444444-4444-4444-8444-444444444444";
    let responseNumber = 0;
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string; method: string };
      const result = responseNumber++ === 0 ? HEALTH_REPAIR_PLAN : HEALTH_REPAIR_RESULT;
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result
      } as never);
    };
    const client = new Mdbx2NativeClient(runtime, () => crypto.randomUUID());

    await expect(client.planHealthRepair(vaultHandle)).resolves.toEqual(HEALTH_REPAIR_PLAN);
    await expect(client.applyHealthRepair(vaultHandle, HEALTH_REPAIR_PLAN_HANDLE, operationId, [{
      itemHandle: HEALTH_REPAIR_ITEM_HANDLE,
      choice: "keep-content"
    }])).resolves.toEqual(HEALTH_REPAIR_RESULT);

    expect(runtime.port.messages.map((message) => {
      const request = message as { method: string; params: unknown };
      return { method: request.method, params: request.params };
    })).toEqual([
      { method: "health.repair.plan", params: { vaultHandle } },
      {
        method: "health.repair.apply",
        params: {
          vaultHandle,
          planHandle: HEALTH_REPAIR_PLAN_HANDLE,
          operationId,
          decisions: [{ itemHandle: HEALTH_REPAIR_ITEM_HANDLE, choice: "keep-content" }]
        }
      }
    ]);
    client.close();
  });

  it("rejects disclosed malformed or internally inconsistent health repair plans", async () => {
    const vaultHandle = "11111111-1111-4111-8111-111111111111";
    const duplicateConflict = HEALTH_REPAIR_PLAN.conflicts[0];
    const invalidPlans: unknown[] = [
      { ...HEALTH_REPAIR_PLAN, corePlanToken: "forbidden" },
      { ...HEALTH_REPAIR_PLAN, itemCount: 2 },
      {
        ...HEALTH_REPAIR_PLAN,
        automatic: [
          { ...HEALTH_REPAIR_PLAN.automatic[0], tombstoneCount: 1 },
          HEALTH_REPAIR_PLAN.automatic[1]
        ]
      },
      {
        ...HEALTH_REPAIR_PLAN,
        conflicts: [{ ...duplicateConflict, objectId: "forbidden" }]
      },
      {
        ...HEALTH_REPAIR_PLAN,
        itemCount: 4,
        conflictCount: 2,
        conflicts: [duplicateConflict, duplicateConflict]
      },
      {
        planHandle: null,
        canApply: false,
        itemCount: 1,
        automaticCount: 1,
        conflictCount: 0,
        blockerCount: 2,
        automatic: [HEALTH_REPAIR_PLAN.automatic[0]],
        conflicts: [],
        blockers: [{ category: "integrity", count: 1 }]
      },
      { ...HEALTH_REPAIR_PLAN, itemCount: MDBX2_MAX_HEALTH_REPAIR_ITEMS + 1 },
      { ...HEALTH_REPAIR_PLAN, padding: "x".repeat(MDBX2_MAX_HEALTH_REPAIR_RESULT_BYTES) }
    ];

    for (const [index, result] of invalidPlans.entries()) {
      const runtime = new FakeRuntime();
      runtime.port.onPost = (message) => {
        const request = message as { requestId: string; method: string };
        expect(request.method).toBe("health.repair.plan");
        runtime.port.onMessage.emit({
          protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
          requestId: request.requestId,
          ok: true,
          result
        } as never);
      };
      const client = new Mdbx2NativeClient(runtime, () => `health-plan-invalid-${index}`);
      await expect(client.planHealthRepair(vaultHandle)).rejects.toMatchObject({ code: "native-host-incompatible" });
      client.close();
    }
  });

  it("rejects unsafe health repair decisions and malformed apply results before disclosure", async () => {
    const vaultHandle = "11111111-1111-4111-8111-111111111111";
    const operationId = "44444444-4444-4444-8444-444444444444";
    const requestRuntime = new FakeRuntime();
    const requestClient = new Mdbx2NativeClient(requestRuntime, () => crypto.randomUUID());
    const decision = { itemHandle: HEALTH_REPAIR_ITEM_HANDLE, choice: "keep-content" as const };

    await expect(requestClient.applyHealthRepair(vaultHandle, HEALTH_REPAIR_PLAN_HANDLE, operationId, null as never))
      .rejects.toMatchObject({ code: "params-invalid" });
    await expect(requestClient.applyHealthRepair(vaultHandle, HEALTH_REPAIR_PLAN_HANDLE, operationId, [
      decision,
      decision
    ])).rejects.toMatchObject({ code: "params-invalid" });
    await expect(requestClient.applyHealthRepair(vaultHandle, HEALTH_REPAIR_PLAN_HANDLE, operationId, [{
      itemHandle: HEALTH_REPAIR_ITEM_HANDLE,
      choice: "future-choice" as never
    }])).rejects.toMatchObject({ code: "params-invalid" });
    await expect(requestClient.applyHealthRepair(
      vaultHandle,
      HEALTH_REPAIR_PLAN_HANDLE,
      operationId,
      Array.from({ length: MDBX2_MAX_HEALTH_REPAIR_CONFLICTS + 1 }, () => decision)
    )).rejects.toMatchObject({ code: "params-invalid" });
    expect(requestRuntime.port.messages).toHaveLength(0);
    requestClient.close();

    const invalidResults: unknown[] = [
      { ...HEALTH_REPAIR_RESULT, commitId: "forbidden" },
      { ...HEALTH_REPAIR_RESULT, status: "no-changes" },
      { ...HEALTH_REPAIR_RESULT, recoveryPointCreated: false },
      { ...HEALTH_REPAIR_RESULT, repairedCount: 0 },
      { ...HEALTH_REPAIR_RESULT, repairedCount: MDBX2_MAX_HEALTH_REPAIR_ITEMS + 1 },
      { ...HEALTH_REPAIR_RESULT, health: { ...HEALTH_REPAIR_RESULT.health, objectId: "forbidden" } }
    ];
    for (const [index, result] of invalidResults.entries()) {
      const runtime = new FakeRuntime();
      runtime.port.onPost = (message) => {
        const request = message as { requestId: string; method: string };
        expect(request.method).toBe("health.repair.apply");
        runtime.port.onMessage.emit({
          protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
          requestId: request.requestId,
          ok: true,
          result
        } as never);
      };
      const client = new Mdbx2NativeClient(runtime, () => `health-apply-invalid-${index}`);
      await expect(client.applyHealthRepair(vaultHandle, HEALTH_REPAIR_PLAN_HANDLE, operationId, [decision]))
        .rejects.toMatchObject({ code: "native-host-incompatible" });
      client.close();
    }
  });

  it("rejects oversized disclosed or internally inconsistent vault diagnostics", async () => {
    const vaultHandle = "11111111-1111-4111-8111-111111111111";
    const invalidReports: unknown[] = [
      { ...DIAGNOSTIC_REPORT, filePath: "C:\\private\\vault.mdbx" },
      {
        ...DIAGNOSTIC_REPORT,
        health: {
          healthy: true, issueCount: 1, infoCount: 1, warningCount: 0, errorCount: 0, criticalCount: 0,
          categories: [{ category: "future-user-category", count: 1, highestSeverity: "info" }],
          issueKinds: [{ kind: "unknown", count: 1, highestSeverity: "info" }]
        }
      },
      {
        ...DIAGNOSTIC_REPORT,
        health: {
          healthy: true, issueCount: 1, infoCount: 0, warningCount: 1, errorCount: 0, criticalCount: 0,
          categories: [],
          issueKinds: [{ kind: "inactive-device", count: 1, highestSeverity: "warning" }]
        }
      },
      {
        ...DIAGNOSTIC_REPORT,
        health: {
          healthy: false, issueCount: 1, infoCount: 0, warningCount: 0, errorCount: 0, criticalCount: 1,
          categories: [{ category: "integrity", count: 1, highestSeverity: "warning" }],
          issueKinds: [{ kind: "basic-integrity", count: 1, highestSeverity: "critical" }]
        }
      },
      {
        ...DIAGNOSTIC_REPORT,
        health: {
          healthy: true, issueCount: 1, infoCount: 0, warningCount: 1, errorCount: 0, criticalCount: 0,
          categories: [{ category: "stale-heads", count: 1, highestSeverity: "warning" }],
          issueKinds: [{ kind: "future-user-kind", count: 1, highestSeverity: "warning" }]
        }
      },
      {
        ...DIAGNOSTIC_REPORT,
        health: {
          healthy: false, issueCount: 2, infoCount: 0, warningCount: 0, errorCount: 2, criticalCount: 0,
          categories: [{ category: "tombstones", count: 2, highestSeverity: "error" }],
          issueKinds: [
            { kind: "tombstone-stale", count: 1, highestSeverity: "error" },
            { kind: "tombstone-stale", count: 1, highestSeverity: "error" }
          ]
        }
      },
      { ...DIAGNOSTIC_REPORT, fileSizeBytes: Number.MAX_SAFE_INTEGER + 1 },
      { ...DIAGNOSTIC_REPORT, checkedAtUnixSeconds: 8_640_000_001 },
      { ...DIAGNOSTIC_REPORT, padding: "x".repeat(MDBX2_MAX_VAULT_DIAGNOSTICS_RESULT_BYTES) }
    ];

    for (const [index, result] of invalidReports.entries()) {
      const runtime = new FakeRuntime();
      runtime.port.onPost = (message) => {
        const request = message as { requestId: string; method: string };
        expect(request.method).toBe("vault.diagnostics");
        runtime.port.onMessage.emit({
          protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
          requestId: request.requestId,
          ok: true,
          result
        } as never);
      };
      const client = new Mdbx2NativeClient(runtime, () => `diagnostics-invalid-${index}`);
      await expect(client.vaultDiagnostics(vaultHandle)).rejects.toMatchObject({ code: "native-host-incompatible" });
      client.close();
    }
  });

  it("rejects disclosed or internally inconsistent vault Tiga posture", async () => {
    const vaultHandle = "11111111-1111-4111-8111-111111111111";
    const invalidPostures: unknown[] = [
      { ...TIGA_POSTURE, auditEvents: [] },
      { ...TIGA_POSTURE, hasException: true },
      { ...TIGA_POSTURE, compliance: "exception", warningCount: 0, hasException: true },
      { ...TIGA_POSTURE, unlock: { ...TIGA_POSTURE.unlock, mode: "power" } },
      { ...TIGA_POSTURE, unlock: { ...TIGA_POSTURE.unlock, configuredMethods: ["password", "password"] } },
      { ...TIGA_POSTURE, unlock: { ...TIGA_POSTURE.unlock, hasPortableUnlock: false } },
      { ...TIGA_POSTURE, unlock: { ...TIGA_POSTURE.unlock, hasRequiredCombinedStrength: true } },
      { ...TIGA_POSTURE, policy: { ...TIGA_POSTURE.policy, minimumAuthFactors: 0 } },
      { ...TIGA_POSTURE, policy: { ...TIGA_POSTURE.policy, idleTimeoutSeconds: 7201 } },
      { ...TIGA_POSTURE, policy: { ...TIGA_POSTURE.policy, clipboardTtlSeconds: 0 } },
      { ...TIGA_POSTURE, policy: { ...TIGA_POSTURE.policy, secureClipboardRequired: true } },
      { ...TIGA_POSTURE, browser: { ...TIGA_POSTURE.browser, secureClipboardAvailable: true } },
      { ...TIGA_POSTURE, browser: { ...TIGA_POSTURE.browser, limitations: ["future-browser-capability"] } },
      { ...TIGA_POSTURE, checkedAtUnixSeconds: 8_640_000_001 },
      { ...TIGA_POSTURE, padding: "x".repeat(MDBX2_MAX_VAULT_TIGA_RESULT_BYTES) }
    ];

    for (const [index, result] of invalidPostures.entries()) {
      const runtime = new FakeRuntime();
      runtime.port.onPost = (message) => {
        const request = message as { requestId: string; method: string; params: unknown };
        expect(request.method).toBe("vault.tiga");
        expect(request.params).toEqual({ vaultHandle });
        runtime.port.onMessage.emit({
          protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
          requestId: request.requestId,
          ok: true,
          result
        } as never);
      };
      const client = new Mdbx2NativeClient(runtime, () => `tiga-invalid-${index}`);
      await expect(client.vaultTiga(vaultHandle)).rejects.toMatchObject({ code: "native-host-incompatible" });
      client.close();
    }
  });

  it("validates durable sync files, streams, segments and Blob RPC responses", async () => {
    const runtime = new FakeRuntime();
    const vaultHandle = "11111111-1111-4111-8111-111111111111";
    const stateHandle = "22222222-2222-4222-8222-222222222222";
    const fileHandle = "33333333-3333-4333-8333-333333333333";
    const remoteBinding = "ab".repeat(32);
    const digest = "cd".repeat(32);
    const blobId = "ef".repeat(32);
    let requestNumber = 0;
    const status = {
      stateHandle, vaultHandle, vaultId: "vault-a", deviceId: "device-a", initialized: true,
      hasLocalChanges: false, pendingBootstrap: false, pendingSegment: false,
      pendingRemoteAcknowledgement: false, remoteStreamCount: 1, blockedStreamCount: 0,
      blobTransferCount: 0, verifiedRemoteBlobCount: 0
    };
    const file = { fileHandle, purpose: "sync-segment", sizeBytes: 3, sha256: digest };
    const segment = {
      file, vaultId: "vault-a", sourceDeviceId: "device-a", transferId: "transfer-a",
      segmentIndex: 0, isLast: true, commitCount: 1, deltaCount: 1, payloadSha256: digest
    };
    const stream = {
      streamId: "device-a/transfer-a", deviceId: "device-a", generationId: "transfer-a",
      nextSequence: 1, lastAppliedDigest: digest, blockedReason: null
    };
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string; method: string };
      const result: Record<string, unknown> = {
        "transfer.read": { ...file, offset: 0, dataBase64: "AQID", nextOffset: 3, eof: true },
        "transfer.release": { released: true },
        "sync.state.register": status,
        "sync.state.status": status,
        "sync.bootstrap.prepare": { stateHandle, vaultId: "vault-a", deviceId: "device-a", file: { ...file, purpose: "sync-bootstrap" } },
        "sync.bootstrap.commit": status,
        "sync.segment.prepare": { hasSegment: true, stateHandle, ...segment },
        "sync.segment.commit": { committed: true, hasMore: false },
        "sync.stream.list": { items: [stream] },
        "sync.stream.block": { ...stream, blockedReason: "missing segment 0" },
        "sync.segment.inspect": segment,
        "sync.segment.apply": { status: "applied", appliedCommits: 1, skippedCommits: 0, conflictCount: 0, missingParentCount: 0, pendingAcknowledgement: true, blockedReason: null },
        "sync.segment.acknowledge": stream,
        "sync.blob.list": { rawReferenceCount: 1, uniqueReferenceCount: 1, items: [{ blobId, totalSize: 3, state: "available", remoteVerified: false }], nextCursor: null },
        "sync.blob.read": { blobId, totalSize: 3, offset: 0, dataBase64: "AQID", nextOffset: 3, isLast: true },
        "sync.blob.remote.verify": { blobId, totalSize: 3, remoteVerified: true },
        "sync.blob.receive.begin": { blobId, totalSize: 3, nextOffset: 0, complete: false },
        "sync.blob.receive.chunk": { blobId, totalSize: 3, nextOffset: 3, complete: true },
        "sync.blob.receive.abort": { aborted: true }
      }[request.method] as Record<string, unknown>;
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };
    const client = new Mdbx2NativeClient(runtime, () => `sync-request-${++requestNumber}`);

    await expect(client.readOutputFile(vaultHandle, stateHandle, remoteBinding, fileHandle, 0)).resolves.toMatchObject({ nextOffset: 3, eof: true });
    await expect(client.releaseFile(fileHandle)).resolves.toBe(true);
    await expect(client.registerSyncState(vaultHandle, remoteBinding)).resolves.toMatchObject({ stateHandle, initialized: true });
    await expect(client.syncStateStatus(vaultHandle, stateHandle, remoteBinding)).resolves.toMatchObject({ remoteStreamCount: 1 });
    await expect(client.prepareSyncBootstrap(vaultHandle, remoteBinding, stateHandle)).resolves.toMatchObject({ file: { purpose: "sync-bootstrap" } });
    await expect(client.commitSyncBootstrap(vaultHandle, stateHandle, remoteBinding, fileHandle)).resolves.toMatchObject({ initialized: true });
    await expect(client.prepareSyncSegment(vaultHandle, stateHandle, remoteBinding)).resolves.toMatchObject({ hasSegment: true, payloadSha256: digest });
    await expect(client.commitSyncSegment(vaultHandle, stateHandle, remoteBinding, fileHandle, digest)).resolves.toEqual({ committed: true, hasMore: false });
    await expect(client.listSyncStreams(vaultHandle, stateHandle, remoteBinding)).resolves.toMatchObject([{ streamId: stream.streamId, nextSequence: 1, lastAppliedDigest: digest }]);
    await expect(client.inspectSyncSegment(vaultHandle, fileHandle)).resolves.toMatchObject({ transferId: "transfer-a" });
    await expect(client.applySyncSegment(vaultHandle, stateHandle, remoteBinding, fileHandle, { deviceId: "device-a", generationId: "transfer-a", sequence: 0, digest })).resolves.toMatchObject({ status: "applied", pendingAcknowledgement: true });
    await expect(client.acknowledgeSyncSegment(vaultHandle, stateHandle, remoteBinding, { deviceId: "device-a", generationId: "transfer-a", sequence: 0, digest })).resolves.toMatchObject({ nextSequence: 1 });
    await expect(client.listExternalBlobs(vaultHandle, stateHandle, remoteBinding)).resolves.toMatchObject({ items: [{ blobId, state: "available" }] });
    await expect(client.readExternalBlob(vaultHandle, stateHandle, remoteBinding, blobId, 3, 0)).resolves.toMatchObject({ nextOffset: 3, isLast: true });
    await expect(client.markRemoteBlobVerified(vaultHandle, stateHandle, remoteBinding, blobId, 3)).resolves.toBeUndefined();
    await expect(client.beginExternalBlobReceive(vaultHandle, stateHandle, remoteBinding, blobId, 3)).resolves.toMatchObject({ nextOffset: 0, complete: false });
    await expect(client.writeExternalBlobReceiveChunk(vaultHandle, stateHandle, remoteBinding, blobId, 3, 0, new Uint8Array([1, 2, 3]), true)).resolves.toMatchObject({ complete: true });
    await expect(client.abortExternalBlobReceive(vaultHandle, stateHandle, remoteBinding, blobId)).resolves.toBe(true);
    client.close();
  });

  it("rejects unbounded history requests and oversized Host history pages", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    const client = new Mdbx2NativeClient(runtime, () => "history-request");

    await expect(client.listCommitHistory(handle, { pageSize: MDBX2_MAX_HISTORY_PAGE_SIZE + 1 }))
      .rejects.toMatchObject({ code: "history-page-size-invalid" });
    expect(runtime.port.messages).toHaveLength(0);

    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result: { items: Array.from({ length: MDBX2_MAX_HISTORY_PAGE_SIZE + 1 }, () => ({})), nextCursor: null }
      } as never);
    };
    await expect(client.listCommitHistory(handle, { pageSize: MDBX2_MAX_HISTORY_PAGE_SIZE }))
      .rejects.toMatchObject({ code: "native-host-incompatible" });
    client.close();
  });

  it("rejects malformed history revert responses and changed operation identity", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    const otherHandle = "22222222-2222-4222-8222-222222222222";
    const client = new Mdbx2NativeClient(runtime, () => crypto.randomUUID());
    let responseNumber = 0;
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      responseNumber += 1;
      const result = responseNumber === 1
        ? { operationId: otherHandle, commitId: handle, revertedObjectCount: 1 }
        : { operationId: handle, commitId: handle, revertedObjectCount: MDBX2_MAX_HISTORY_REVERT_ITEMS + 1 };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };

    await expect(client.revertCommit(handle, handle, handle)).rejects.toMatchObject({ code: "native-host-incompatible" });
    await expect(client.revertCommit(handle, handle, handle)).rejects.toMatchObject({ code: "native-host-incompatible" });
    client.close();
  });

  it("rejects unbounded conflict requests and unsupported resolution choices", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    const client = new Mdbx2NativeClient(runtime, () => "conflict-request");

    await expect(client.listConflicts(handle, { pageSize: MDBX2_MAX_CONFLICT_PAGE_SIZE + 1 }))
      .rejects.toMatchObject({ code: "conflict-page-size-invalid" });
    await expect(client.resolveConflict(handle, handle, handle, "custom" as never))
      .rejects.toMatchObject({ code: "conflict-choice-invalid" });
    expect(runtime.port.messages).toHaveLength(0);
    client.close();
  });

  it("rejects unbounded snapshot requests and malformed snapshot pages", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    const client = new Mdbx2NativeClient(runtime, () => crypto.randomUUID());

    await expect(client.listSnapshots(handle, { pageSize: MDBX2_MAX_SNAPSHOT_PAGE_SIZE + 1 }))
      .rejects.toMatchObject({ code: "snapshot-page-size-invalid" });
    await expect(client.listSnapshotStructure(handle, handle, "snapshot", { pageSize: MDBX2_MAX_SNAPSHOT_STRUCTURE_PAGE_SIZE + 1 }))
      .rejects.toMatchObject({ code: "snapshot-structure-page-size-invalid" });
    await expect(client.listSnapshotStructure(handle, handle, "both" as never))
      .rejects.toMatchObject({ code: "snapshot-structure-side-invalid" });
    await expect(client.createSnapshot(handle, handle, "x".repeat(MDBX2_MAX_SNAPSHOT_NAME_BYTES + 1)))
      .rejects.toMatchObject({ code: "snapshot-name-invalid" });
    expect(runtime.port.messages).toHaveLength(0);

    let responseNumber = 0;
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      responseNumber += 1;
      const result = responseNumber === 1
        ? { items: Array.from({ length: MDBX2_MAX_SNAPSHOT_PAGE_SIZE + 1 }, () => ({})), nextCursor: null }
        : responseNumber === 2
          ? { snapshotId: handle, side: "snapshot", currentItemCount: 1, snapshotItemCount: 1, totalNodes: MDBX2_MAX_SNAPSHOT_STRUCTURE_NODES + 1, items: [], nextCursor: null }
          : { snapshotId: handle, side: "snapshot", currentItemCount: 1, snapshotItemCount: 1, totalNodes: 1, items: [{ nodeId: handle, parentNodeId: null, name: "项目", nodeType: "entry", path: "项目", status: "custom", childCount: 0 }], nextCursor: null };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };

    await expect(client.listSnapshots(handle)).rejects.toMatchObject({ code: "native-host-incompatible" });
    await expect(client.listSnapshotStructure(handle, handle, "snapshot")).rejects.toMatchObject({ code: "native-host-incompatible" });
    await expect(client.listSnapshotStructure(handle, handle, "snapshot")).rejects.toMatchObject({ code: "native-host-incompatible" });
    client.close();
  });

  it("rejects malformed or mismatched automatic snapshot prune plans and results", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    const client = new Mdbx2NativeClient(runtime, () => crypto.randomUUID());

    await expect(client.planAutomaticSnapshotPrune(handle, MDBX2_MAX_SNAPSHOT_PRUNE_KEEP_LATEST + 1))
      .rejects.toMatchObject({ code: "snapshot-prune-keep-latest-invalid" });
    await expect(client.pruneAutomaticSnapshots(handle, "invalid"))
      .rejects.toMatchObject({ code: "digest-invalid" });
    expect(runtime.port.messages).toHaveLength(0);

    let responseNumber = 0;
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      responseNumber += 1;
      const result = responseNumber === 1
        ? { planToken: "a".repeat(64), keepLatest: 0, candidateCount: 1, hasMore: false, totalCiphertextBytes: 128, candidateIds: [handle] }
        : responseNumber === 2
          ? { planToken: "a".repeat(64), keepLatest: 1, candidateCount: 1, hasMore: false, totalCiphertextBytes: 128 }
          : responseNumber === 3
            ? { planToken: "b".repeat(64), commitId: handle, deletedSnapshotCount: 1 }
            : { planToken: "a".repeat(64), commitId: handle, deletedSnapshotCount: MDBX2_MAX_SNAPSHOT_PRUNE_CANDIDATES + 1 };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };

    await expect(client.planAutomaticSnapshotPrune(handle)).rejects.toMatchObject({ code: "native-host-incompatible" });
    await expect(client.planAutomaticSnapshotPrune(handle)).rejects.toMatchObject({ code: "native-host-incompatible" });
    await expect(client.pruneAutomaticSnapshots(handle, "a".repeat(64))).rejects.toMatchObject({ code: "native-host-incompatible" });
    await expect(client.pruneAutomaticSnapshots(handle, "a".repeat(64))).rejects.toMatchObject({ code: "native-host-incompatible" });
    client.close();
  });

  it("rejects snapshot responses that do not match the requested mutation intent", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    const otherHandle = "22222222-2222-4222-8222-222222222222";
    const client = new Mdbx2NativeClient(runtime, () => crypto.randomUUID());
    let responseNumber = 0;
    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      responseNumber += 1;
      const result = responseNumber === 1
        ? { operationId: otherHandle, snapshotId: handle, commitId: handle, alreadyCompleted: false }
        : responseNumber === 2
          ? { operationId: handle, snapshotId: otherHandle, commitId: null, alreadyCompleted: false }
          : { operationId: otherHandle, snapshotId: handle, commitId: handle, affectedObjectCount: 1, alreadyCompleted: false };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: request.requestId, ok: true, result } as never);
    };

    await expect(client.createSnapshot(handle, handle, "快照")).rejects.toMatchObject({ code: "native-host-incompatible" });
    await expect(client.deleteSnapshot(handle, handle, handle)).rejects.toMatchObject({ code: "native-host-incompatible" });
    await expect(client.restoreSnapshot(handle, handle, handle)).rejects.toMatchObject({ code: "native-host-incompatible" });
    client.close();
  });

  it("rejects unbounded attachment requests and malformed attachment disclosures", async () => {
    const runtime = new FakeRuntime();
    const handle = "11111111-1111-4111-8111-111111111111";
    const client = new Mdbx2NativeClient(runtime, () => crypto.randomUUID());

    await expect(client.listAttachments(handle, handle, handle, { pageSize: MDBX2_MAX_ATTACHMENT_PAGE_SIZE + 1 }))
      .rejects.toMatchObject({ code: "attachment-page-size-invalid" });
    await expect(client.beginAttachmentUpload(handle, {
      operationId: handle,
      attachmentId: handle,
      collectionId: handle,
      objectId: handle,
      fileName: "oversized.bin",
      mode: "create",
      sizeBytes: MDBX2_MAX_ATTACHMENT_BYTES + 1
    })).rejects.toMatchObject({ code: "attachment-size-invalid" });
    expect(runtime.port.messages).toHaveLength(0);

    runtime.port.onPost = (message) => {
      const request = message as { requestId: string };
      runtime.port.onMessage.emit({
        protocol: MDBX2_NATIVE_PROTOCOL_VERSION,
        requestId: request.requestId,
        ok: true,
        result: {
          items: [{ attachmentId: handle, fileName: "private.bin", sizeBytes: 1, storageMode: "external-hash-ref", protected: false, deleted: false }],
          nextCursor: null
        }
      } as never);
    };
    await expect(client.listAttachments(handle, handle, handle)).rejects.toMatchObject({ code: "native-host-incompatible" });
    client.close();
  });

  it("bounds request time without closing the shared native port", async () => {
    vi.useFakeTimers();
    const runtime = new FakeRuntime();
    const client = new Mdbx2NativeClient(runtime, () => "request-3");
    const request = client.hello(100);
    const rejection = expect(request).rejects.toMatchObject({ code: "native-request-timeout", retryable: true });
    await vi.advanceTimersByTimeAsync(101);

    await rejection;
    expect(runtime.port.disconnected).toBe(false);
    runtime.port.onPost = (message) => {
      const reply = message as { requestId: string };
      runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: reply.requestId, ok: true, result: HELLO } as never);
    };
    await expect(client.hello()).resolves.toEqual(HELLO);
    client.close();
  });

  it("keeps long in-flight requests alive when a concurrent short request times out", async () => {
    vi.useFakeTimers();
    const runtime = new FakeRuntime();
    let nextId = 0;
    const client = new Mdbx2NativeClient(runtime, () => `request-${++nextId}`);
    const longOperation = client.hello(5 * 60_000);
    const shortProbe = client.hello(100);
    const rejection = expect(shortProbe).rejects.toMatchObject({ code: "native-request-timeout", retryable: true });
    await vi.advanceTimersByTimeAsync(101);

    await rejection;
    expect(runtime.port.disconnected).toBe(false);
    // The host processes frames sequentially: the long reply lands only after
    // the short probe timed out, and the stale short reply is dropped silently.
    const longFrame = runtime.port.messages[0] as { requestId: string };
    const shortFrame = runtime.port.messages[1] as { requestId: string };
    runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: longFrame.requestId, ok: true, result: HELLO } as never);
    runtime.port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: shortFrame.requestId, ok: true, result: HELLO } as never);
    await expect(longOperation).resolves.toEqual(HELLO);
    expect(runtime.port.disconnected).toBe(false);
    client.close();
  });

  it("reports a missing Host without exposing the browser error text", async () => {
    const runtime = new FakeRuntime(undefined, new Error("Specified native messaging host not found."));
    const client = new Mdbx2NativeClient(runtime, () => "request-4");

    await expect(client.probe()).resolves.toEqual({
      availability: "not-installed",
      hostName: MDBX2_NATIVE_HOST_NAME,
      message: "尚未安装 Monica MDBX2 Native Host。"
    });
  });
});


it('preserves legacy hash-derived object IDs while keeping runtime vault handles strict', async () => {
  const runtime = new FakeRuntime(), client = new Mdbx2NativeClient(runtime);
  const handle='11111111-1111-4111-8111-111111111111', legacy='12345678-1234-f234-0234-123456789abc';
  runtime.port.onPost = raw => {
    const r=raw as {method:string;requestId:string;params:Record<string,unknown>};
    const object={objectId:legacy,collectionId:legacy,objectTypeId:'note',title:'Synthetic',payloadSchemaVersion:1,headCommitId:handle,deleted:false,updatedAt:'2026-10-14',payloadJson:'{"item_data":"keep"}'};
    const result=r.method==='object.list' ? {items:[object],nextCursor:null} : object;
    runtime.port.onMessage.emit({protocol:MDBX2_NATIVE_PROTOCOL_VERSION,requestId:r.requestId,ok:true,result} as never);
  };
  expect((await client.listObjects(handle,legacy)).items[0].objectId).toBe(legacy);
  expect((await client.revealObject(handle,legacy)).objectId).toBe(legacy);
  await expect(client.revealObject(legacy,legacy)).rejects.toThrow();
  await expect(client.revealObject(handle,'../../arbitrary')).rejects.toThrow();client.close();
});

it('local recovery sends only a versioned inspect RPC and rejects old hosts without executing the intent', async () => {
  const runtime = new FakeRuntime(), client = new Mdbx2NativeClient(runtime);
  const handle = '11111111-1111-4111-8111-111111111111', scope = 'a'.repeat(64);
  let outcome = 'unrecorded';
  runtime.port.onPost = raw => {
    const request = raw as { method: string; requestId: string; params: Record<string, unknown> };
    expect(['object.localQuery', 'object.localStop']).toContain(request.method);
    if (outcome === 'unsupported') runtime.port.onMessage.emit({ protocol: 2, requestId: request.requestId, ok: false, error: { code: 'method-not-found', message: 'Old Host', retryable: false } } as never);
    else runtime.port.onMessage.emit({ protocol: 2, requestId: request.requestId, ok: true, result: { version: 1, vaultId: handle, scope, operationId: null, outcome, result: null } } as never);
  };
  const mutations = [{ kind: 'delete' as const, logicalObjectId: `native:${handle}`, expectedHeadCommitId: handle }];
  const revision = { vaultId: handle, revisionSha256: 'b'.repeat(64) };
  expect((await client.inspectLocalObjects(handle, scope, mutations, handle, revision)).outcome).toBe('unrecorded');
  expect((await client.inspectLocalObjects(handle, scope, mutations, handle, revision, true)).outcome).toBe('unrecorded');
  outcome = 'unsupported';
  await expect(client.inspectLocalObjects(handle, scope, mutations, handle, revision)).rejects.toMatchObject({ code: 'method-not-found' });
  outcome = 'rejected';
  await expect(client.inspectLocalObjects(handle, scope, mutations, handle, revision, true)).rejects.toThrow();
  expect(runtime.port.messages).toHaveLength(4); client.close();
});
