import { bitwardenCurve } from '../../passkey/registration-policy';
import { createSHA256 } from "hash-wasm";
import type { LoginItem, PendingMutation, ProviderAccount, ProviderMutationReceipt, VaultItem, VaultState } from "../../core/model";
import type { ProviderAcknowledgedMutation, ProviderSyncContext, ProviderSyncGuard, ProviderSyncResult } from "../../core/provider";
import type { BitwardenProvider } from "./bitwarden-provider";
import { bitwardenComparableLoginUrlFields, bitwardenSshComparableData } from "./bitwarden-cipher-codec";
import { assertPasswordProjectRemovalSyncSafe } from "../../core/password-project-removal-sync";
import { passwordGroupKey } from "../../core/password-groups";
import { decodeBitwardenCredentialId, normalizeCredentialId } from '../../passkey/source-policy';
import { parsePortablePasskeyPrivateKey } from '../../passkey/private-key-portability';

export const BITWARDEN_ITEM_SYNC_BATCH_LIMIT = 100;

export interface BitwardenSyncProbe { epoch: number; sessionId: string }

export interface BitwardenDurableSyncVault {
  /** Returns a fresh isolated projection which the caller can retain across receipt writes. */
  readBitwardenSyncState?(): ReturnType<BitwardenDurableSyncVault['readState']>;
  readBitwardenSyncProbe?(account: ProviderAccount): Promise<BitwardenSyncProbe | undefined>;
  verifyBitwardenSyncProbe?(account: ProviderAccount, probe: BitwardenSyncProbe): Promise<boolean>;
  readState(activity?: boolean): Promise<Pick<VaultState, "items" | "mutationQueue" | "providerMutationReceipts" | "passwordProjectRemovals"> & Partial<Pick<VaultState, "providerConflicts" | "bitwardenBatchTransfers">>>;
  prepareProviderMutationReceipts(receipts: ProviderMutationReceipt[]): Promise<void>;
  markProviderMutationReceiptsAttempted(providerId: string, mutationIds: string[]): Promise<void>;
  commitProviderMutationReceipts(providerId: string, acknowledgements: ProviderAcknowledgedMutation[]): Promise<void>;
  clearProviderMutationReceipts(providerId: string, mutationIds: string[]): Promise<void>;
  applyProviderSync(
    providerId: string,
    items: VaultItem[],
    accountPatch?: Partial<ProviderAccount>,
    conflicts?: ProviderSyncResult["conflicts"],
    sourceRecords?: ProviderSyncResult["sourceRecords"],
    syncSnapshot?: VaultItem[],
    acknowledgedMutations?: ProviderAcknowledgedMutation[],
    requestedMutations?: ProviderSyncResult["requestedMutations"],
    adoptRemoteRemovals?: boolean,
    deferredMutationIds?: string[],
    guard?: ProviderSyncGuard
  ): Promise<unknown>;
}

/**
 * Fingerprints only the item content Bitwarden can compare after decrypting a
 * Cipher. Volatile local identity, provider routing and timestamps are omitted
 * so a response received after a Service Worker restart can be recognized
 * without persisting plaintext in the durable receipt.
 */
export async function bitwardenMutationFingerprint(item: VaultItem, version: 1 | 2 = 1): Promise<string> {
  return fingerprintPayload(bitwardenComparablePayload(item, version));
}

/** v2 before native URI matching normalized editor defaults but kept the original URL fields. */
export async function matchesLegacyUrlReceipt(item: LoginItem, fingerprint: string): Promise<boolean> {
  if (!bitwardenComparableLoginUrlFields(item)) return false;
  const { customFields, uris, uriRules } = item;
  return await fingerprintPayload({ ...bitwardenComparablePayload(item, 2), customFields, uris, uriRules }) === fingerprint;
}

async function fingerprintPayload(payload: Record<string, unknown>): Promise<string> {
  const hasher = await createSHA256();
  hasher.init();
  hasher.update(stableJson(payload));
  return hasher.digest("hex");
}

export function bitwardenComparablePayload(item: VaultItem, version: 1 | 2 = 2): Record<string, unknown> {
  if (item.kind === "passkey") {
    return stableValue({
      kind: item.kind,
      credentialId: version === 1 ? item.credentialId : normalizeCredentialId(decodeBitwardenCredentialId(item.credentialId)),
      rpId: item.rpId,
      rpName: item.rpName || item.title,
      userHandle: item.userHandle,
      userName: item.userName,
      userDisplayName: item.userDisplayName,
      algorithm: item.algorithm,
      keyAlgorithm: version === 2 && bitwardenCurve(item.algorithm) ? 'ECDSA' : item.keyAlgorithm || (bitwardenCurve(item.algorithm) ? "ECDSA" : undefined),
      privateKeyPkcs8: version === 1 ? item.privateKeyPkcs8 : parsePortablePasskeyPrivateKey(item.privateKeyPkcs8)?.pkcs8Base64 || item.privateKeyPkcs8,
      ...(version === 2 ? { backupEligible: item.backupEligible !== false } : {}),
      signCount: Math.max(0, Math.floor(item.signCount)),
      discoverable: item.discoverable,
      archivedAt: item.archivedAt
    }) as Record<string, unknown>;
  }
  const payload = item as unknown as Record<string, unknown>;
  let comparablePayload = payload;
  // The OTP URI parser represents a missing PIN as an empty string.
  if (item.kind === "totp" && version === 2 && item.pin === "") comparablePayload = { ...payload, pin: undefined };
  if (item.kind === "login" && version === 2) {
    const optionalStrings = [
      "appPackageName", "appName", "email", "phone", "addressLine", "city", "state", "zipCode", "country",
      "passkeyBindings", "ssoProvider", "ssoRefLogicalId", "wifiMetadata"
    ];
    const normalizedUrlFields = bitwardenComparableLoginUrlFields(item);
    if (normalizedUrlFields || item.loginType === "PASSWORD" || optionalStrings.some((key) => payload[key] === "")) {
      comparablePayload = { ...payload, ...(normalizedUrlFields || {}) };
      if (item.loginType === "PASSWORD") comparablePayload.loginType = undefined;
      for (const key of optionalStrings) if (comparablePayload[key] === "") comparablePayload[key] = undefined;
    }
  }
  if (item.kind === "login" && item.loginType === "SSH_KEY")
    comparablePayload = { ...comparablePayload, sshKeyData: bitwardenSshComparableData(item) };
  return stableValue(comparablePayload, new Set([
    "id",
    "providerRefs",
    "createdAt",
    "updatedAt",
    "deletedAt",
    "bitwardenCustomFieldsVersion",
    "bitwardenCipherId",
    "bitwardenSshKeyMode",
    "editorSectionOrder", // Device-local wallet layout is not part of the Cipher.
    "passwordGroupId" // Derived from the credential custom field, which is already fingerprinted.
  ])) as Record<string, unknown>;
}

// Keep the comparison baseline detached from the adapter without monopolizing
// the worker during a large copy. No vault lock is held between batches.
async function cloneSyncItems(items: VaultItem[], signal?: AbortSignal) {
  if (items.length < 1000) return structuredClone(items);
  const copy: VaultItem[] = [];
  for (let start = 0; start < items.length; start += 1000) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    copy.push(...structuredClone(items.slice(start, start + 1000)));
  }
  return copy;
}

export class BitwardenDurableSyncCoordinator {
  constructor(
    private readonly provider: BitwardenProvider,
    private readonly vault: BitwardenDurableSyncVault
  ) {}

  async synchronize(account: ProviderAccount, signal?: AbortSignal, options: { allowEmptyRemote?: boolean; readOnly?: boolean; itemIds?: string[]; syncHint?: ProviderSyncContext["syncHint"]; diagnosticStartedAt?: number } = {}): Promise<ProviderSyncResult> {
    try { return await this.synchronizeAttempt(account, signal, options); }
    catch (error) {
      // The provider may have prepared a new remote baseline before the local
      // encrypted commit failed. Never acknowledge it on the next revision check.
      this.provider.lockAccount(account.id);
      throw error;
    }
  }

  private async synchronizeAttempt(account: ProviderAccount, signal: AbortSignal | undefined, options: { allowEmptyRemote?: boolean; readOnly?: boolean; itemIds?: string[]; syncHint?: ProviderSyncContext["syncHint"]; diagnosticStartedAt?: number }): Promise<ProviderSyncResult> {
    if (account.kind !== "bitwarden") throw new Error("所选密码源不是 Bitwarden。");
    signal?.throwIfAborted();

    let prefetched: Awaited<ReturnType<BitwardenProvider['prefetchSync']>> | undefined;
    if (options.syncHint?.type === 'check-remote' && !options.readOnly && !options.itemIds && !options.allowEmptyRemote
      && this.vault.readBitwardenSyncProbe && this.vault.verifyBitwardenSyncProbe) {
      const probe = await this.vault.readBitwardenSyncProbe(account);
      if (probe) {
        prefetched = await this.provider.prefetchSync(account, options.syncHint, signal);
        signal?.throwIfAborted();
        const current = await this.vault.verifyBitwardenSyncProbe(account, probe);
        signal?.throwIfAborted();
        // Unchanged results are never adopted as snapshots. No caller needs a
        // copy of every item to report that this check changed nothing.
        if (current && prefetched.unchanged) return { items: [], conflicts: [], warnings: [], unchanged: true };
      }
    }

    const readState = () => this.vault.readBitwardenSyncState?.() ?? this.vault.readState(false);
    let state = await readState();
    if (state.bitwardenBatchTransfers?.some(row => row.target.id === account.id && row.status === 'writing'))
      throw new Error('Bitwarden 还有未完成的整批传输，请先恢复。');
    if (state.providerConflicts?.some(row => row.providerId === account.id && row.requiresExplicitResolution))
      throw new Error('Bitwarden 恢复保留了需要明确选择的凭据冲突，请先处理后再同步。');
    const passwordProjectRemovals = structuredClone(state.passwordProjectRemovals);
    assertPasswordProjectRemovalSyncSafe(account, { now: new Date().toISOString(), localItems: state.items,
      pendingMutations: state.mutationQueue, passwordProjectRemovals });
    const allPending = state.mutationQueue
      .filter((mutation) => mutation.providerId === account.id)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
    const allPendingById = new Map(allPending.map((mutation) => [mutation.id, mutation]));
    const selectedIds = options.itemIds ? new Set(options.itemIds) : undefined;
    const selectedProjects = new Set(state.items.flatMap(item => selectedIds?.has(item.id) && item.kind === 'login' ? [passwordGroupKey(item)] : []));
    const itemById = new Map(state.items.map(item => [item.id, item]));
    const eligiblePending = options.readOnly ? [] : allPending.filter(mutation => {
      const item = itemById.get(mutation.itemId);
      return !selectedIds || selectedIds.has(mutation.itemId) || item?.kind === 'login' && selectedProjects.has(passwordGroupKey(item));
    });
    const pending = selectProjectBatch(eligiblePending, itemById);
    const processedIds = new Set(pending.map(mutation => mutation.id));
    const deferredMutationIds = allPending.filter(mutation => !processedIds.has(mutation.id)).map(mutation => mutation.id);
    const snapshot = this.vault.readBitwardenSyncState ? state.items : structuredClone(state.items);
    const providerReceipts = state.providerMutationReceipts
      .filter((receipt) => receipt.providerId === account.id)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.mutationId.localeCompare(right.mutationId));

    const orphanAttempted = providerReceipts.find((receipt) => receipt.stage === "attempted" && !allPendingById.has(receipt.mutationId));
    if (orphanAttempted) throw new Error("Bitwarden 持久同步存在没有排队操作的未知远端写入，已停止同步。");
    // A prepared receipt never reached the network, while a committed receipt
    // with no surviving queue entry means only cleanup was interrupted.
    const staleSafeReceipts = providerReceipts.filter((receipt) => receipt.stage !== "attempted" && !allPendingById.has(receipt.mutationId));
    if (staleSafeReceipts.length) {
      await this.vault.clearProviderMutationReceipts(account.id, staleSafeReceipts.map((receipt) => receipt.mutationId));
      state = await readState();
    }

    const currentReceipts = state.providerMutationReceipts
      .filter((receipt) => receipt.providerId === account.id)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.mutationId.localeCompare(right.mutationId));
    const receiptByMutationId = new Map(currentReceipts.map((receipt) => [receipt.mutationId, receipt]));
    const newReceipts: ProviderMutationReceipt[] = [];
    const refreshedPreparedIds: string[] = [];
    const now = new Date().toISOString();
    for (const mutation of pending) {
      const item = itemById.get(mutation.itemId);
      if (!item) throw new Error("Bitwarden 持久同步批次引用的项目不存在。");
      const existing = receiptByMutationId.get(mutation.id);
      const intentFingerprint = await bitwardenMutationFingerprint(item, 2);
      if (existing) {
        if (existing.itemId !== mutation.itemId || existing.operation !== mutation.operation) {
          throw new Error("Bitwarden 持久同步回执与排队操作不一致。");
        }
        if (existing.stage !== "prepared" || existing.intentFingerprint === intentFingerprint && existing.fingerprintVersion === 2) continue;
        refreshedPreparedIds.push(existing.mutationId);
      }
      newReceipts.push({
        version: 1,
        providerId: account.id,
        mutationId: mutation.id,
        itemId: mutation.itemId,
        operation: mutation.operation,
        stage: "prepared",
        intentFingerprint,
        fingerprintVersion: 2,
        remoteId: item.providerRefs.find((reference) => reference.providerId === account.id)?.remoteId,
        baseRevision: item.providerRefs.find((reference) => reference.providerId === account.id)?.revision,
        attemptCount: 0,
        createdAt: mutation.createdAt,
        updatedAt: now
      });
    }
    if (refreshedPreparedIds.length) await this.vault.clearProviderMutationReceipts(account.id, refreshedPreparedIds);
    if (newReceipts.length) {
      await this.vault.prepareProviderMutationReceipts(newReceipts);
      state = await readState();
    }

    const currentByMutationId = new Map(state.providerMutationReceipts
      .filter((receipt) => receipt.providerId === account.id)
      .map((receipt) => [receipt.mutationId, receipt]));
    const receipts = pending.map((mutation) => currentByMutationId.get(mutation.id)).filter((receipt): receipt is ProviderMutationReceipt => Boolean(receipt));
    if (receipts.length !== pending.length) throw new Error("Bitwarden 持久同步批次缺少加密回执。");
    const committed = receipts
      .filter((receipt): receipt is ProviderMutationReceipt & { stage: "committed"; remoteId: string } => receipt.stage === "committed" && Boolean(receipt.remoteId))
      .map((receipt) => ({
        mutationId: receipt.mutationId,
        itemId: receipt.itemId,
        operation: receipt.operation,
        remoteId: receipt.remoteId
      } satisfies ProviderAcknowledgedMutation));
    const activePending = pending.filter((mutation) => !committed.some((acknowledgement) => acknowledgement.mutationId === mutation.id));

    const result = await this.provider.sync(account, {
      signal,
      now: new Date().toISOString(),
      localItems: await cloneSyncItems(snapshot, signal),
      passwordProjectRemovals,
      pendingMutations: structuredClone(activePending),
      acknowledgedMutations: committed,
      mutationReceipts: structuredClone(receipts),
      markMutationsAttempted: (mutationIds) => this.vault.markProviderMutationReceiptsAttempted(account.id, mutationIds),
      allowEmptyRemote: options.allowEmptyRemote === true,
      readOnly: options.readOnly === true,
      syncHint: options.syncHint
    }, prefetched);

    signal?.throwIfAborted();
    if (result.unchanged) return result;

    if (eligiblePending.length > pending.length) {
      result.warnings = [...result.warnings, `本轮处理了 ${pending.length} 条 Bitwarden 修改，其余修改将在下次同步继续；同一密码项目的修改会一起处理。`];
    }
    // The provider revalidates committed receipts against the current read too.
    // Do not force one through if its Cipher could not be confirmed this round.
    const acknowledgements = uniqueAcknowledgements(result.acknowledgedMutations || []);
    // A successful read (including a skipped unreadable Cipher) is not a write
    // acknowledgement. Preserve every unconfirmed intent and its receipt so a
    // later sync/restart can retry or reconcile it without losing the queue.
    const acknowledgedIds = new Set(acknowledgements.map(row => row.mutationId));
    deferredMutationIds.push(...pending.filter(row => !acknowledgedIds.has(row.id)).map(row => row.id));
    if (acknowledgements.length) await this.vault.commitProviderMutationReceipts(account.id, acknowledgements);
    // Let pending inline query/fill messages enter the vault queue before adoption.
    if (snapshot.length >= 1000) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
    }
    await this.vault.applyProviderSync(
      account.id,
      result.items,
      result.accountPatch,
      result.conflicts,
      result.sourceRecords,
      snapshot,
      acknowledgements,
      result.requestedMutations,
      result.adoptRemoteRemovals,
      deferredMutationIds,
      { expectedAccount: account, confirmedRemovedItemIds: result.confirmedRemovedItemIds,
        ...(options.diagnosticStartedAt === undefined ? {} : { syncDiagnostic: { startedAt: options.diagnosticStartedAt, warnings: result.warnings.length } }) }
    );
    if (acknowledgements.length) await this.vault.clearProviderMutationReceipts(account.id, acknowledgements.map((acknowledgement) => acknowledgement.mutationId));

    return result;
  }
}

/** The queue is ordered, but one project's mutations may not be adjacent.
 * Keep its complete pending unit in a batch; do not skip it for later work.
 * Bitwarden still writes individual Ciphers, with per-Cipher durable recovery.
 */
function selectProjectBatch(pending: PendingMutation[], items: Map<string, VaultItem>): PendingMutation[] {
  const units = new Map<string, PendingMutation[]>();
  for (const mutation of pending) {
    const item = items.get(mutation.itemId);
    const key = item?.kind === 'login' ? passwordGroupKey(item) : `item:${mutation.itemId}`;
    const unit = units.get(key) || [];
    unit.push(mutation); units.set(key, unit);
  }
  const selected: PendingMutation[] = [];
  for (const unit of units.values()) {
    if (unit.length > BITWARDEN_ITEM_SYNC_BATCH_LIMIT)
      throw new Error('单个 Bitwarden 密码项目待同步的修改超过 100 条，无法安全拆分；本地修改已保留。');
    if (selected.length + unit.length > BITWARDEN_ITEM_SYNC_BATCH_LIMIT) break;
    selected.push(...unit);
  }
  return selected;
}

function uniqueAcknowledgements(input: ProviderAcknowledgedMutation[]): ProviderAcknowledgedMutation[] {
  const result: ProviderAcknowledgedMutation[] = [];
  const seen = new Set<string>();
  for (const acknowledgement of input) {
    if (seen.has(acknowledgement.mutationId)) continue;
    seen.add(acknowledgement.mutationId);
    result.push(acknowledgement);
  }
  return result;
}

function stableJson(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

function stableValue(value: unknown, omit = new Set<string>()): unknown {
  if (Array.isArray(value)) return value.map((entry) => stableValue(entry));
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record)
    .filter((key) => !omit.has(key) && record[key] !== undefined)
    .sort()
    .map((key) => [key, stableValue(record[key])]));
}
