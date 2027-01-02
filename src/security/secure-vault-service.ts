import { requiredVaultSchema } from '../core/vault-schema';
import { Mdbx2LocalWriteCoordinator, Mdbx2LocalWritePendingError, Mdbx2LocalWriteConflictError } from '../providers/mdbx2/local-write-coordinator';
import { applyLocalWriteProjection, assertLocalWriteUnchanged, localWriteItemIds, readMdbx2LocalWrites, readMdbx2LocalWriteAcks, type Mdbx2LocalWrite } from '../providers/mdbx2/local-write-journal';
import { createEmptyVaultState, type PasskeyItem, type PendingMutation, type ProviderAccount, type ProviderConflict, type ProviderConflictInput, type ProviderConflictResolution, type ProviderDiagnostic, type ProviderDiagnosticExport, type ProviderMutationReceipt, type ProviderReference, type ProviderSourceRecord, type VaultItem, type VaultState, type WindowsHelloBinding } from "../core/model";
import { canAcceptBitwardenDeletion } from './bitwarden-conflict';
import { validAutoLockMinutes } from '../core/auto-lock';
import { sameProviderBinding, type ProviderAcknowledgedMutation, type ProviderRequestedMutation, type ProviderSyncGuard } from "../core/provider";
import type { BitwardenSyncProbe } from '../providers/bitwarden/bitwarden-durable-sync';
import { isSteamMaFileLogin } from '../providers/bitwarden/bitwarden-steam-mafile';
import { matchesBinding, oneDriveConnectionBinding, parseOneDriveConnection, validOneDriveTokens, type OneDriveConnection } from "../providers/onedrive/onedrive-token-manager";
import type { OneDriveTokens } from "../providers/onedrive/onedrive-auth";
import { capturePasswordHistory } from '../core/password-history';
import { walletContentOrderOnlyChanged } from '../core/wallet-content-order';
import { validateVaultBatch, type VaultBatchRequest } from '../core/vault-batch';
import { planKeePassProjectRemoval, type KeePassProjectRemovalDraft } from '../core/keepass-project-removal';
import { keePassRemovalRequestKey, keePassRemovalFileRequestHash, readKeePassProjectRemovalIntents, type KeePassProjectRemovalIntent } from '../core/keepass-project-removal-journal';
import { assertKeePassResolutionUnchanged, readKeePassProjectResolutionIntents, resolutionSnapshotKey, type KeePassProjectResolutionIntent } from '../core/keepass-project-resolution-journal';
import { keePassProjectResolutionRequestHash } from '../providers/keepass/keepass-project-resolution';
import { validateKeePassDurableMutationReceipt, type KeePassDurableMutationReceipt } from '../providers/keepass/keepass-working-copy-store';
import { assertKeePassRestoreProject, keePassRestoreProject, readKeePassProjectRestoreReceipts, readKeePassProjectRestoreRequest, type KeePassProjectRestoreRequest, type KeePassProjectRestoreReceipt } from '../core/keepass-project-restore';
import { mdbx2PasswordHistoryTransferBlockReason } from '../providers/mdbx2/mdbx2-batch-transfer';
import { providerSourceRecordsFor, replaceProviderSourceRecords, validProviderMutationReceipt } from "../core/migrations";
import { sourceRecordsBudgetError } from "../core/source-records";
import { applyLocalTransferBatch, isLocalTransferItem, prepareLocalTransferBatch, type LocalTransferBatch, type LocalTransferRequest, type LocalTransferResource } from '../core/local-transfer';
import { applyLocalAttachmentMutation, localAttachmentOwner, type LocalAttachmentMutation } from '../core/local-attachments';
import { isLocalTrashItem, isLocalOnlyVaultItem } from '../core/local-trash';
import { readKeePassTransfers, assertKeePassTransferBindings, keePassTransferSnapshotHash, keePassTransferResult, type KeePassTransferIntent } from '../core/keepass-transfer-journal';
import { readBitwardenCipherCopies, validateBitwardenCopyFiles, advanceBitwardenCipherCopy, assertBitwardenCopyTarget,
  bitwardenCopySourceHash, bitwardenCopyIntent, type BitwardenCipherCopyRecord } from '../core/bitwarden-transfer-journal';
import type { BitwardenCopySessionStore } from '../providers/bitwarden/bitwarden-transfer-execution';
import { readBitwardenBatches, bitwardenBatchSnapshotHash, bitwardenBatchSourceHash, assertBitwardenBatchCopies, assertBitwardenBatchMoveCurrent, verifyBitwardenBatchReadback,
  bitwardenBatchResult, bitwardenBatchAction, canKeepBitwardenBatchSources, type BitwardenBatchIntent } from '../core/bitwarden-batch-transfer';
import type { BitwardenBatchStore } from '../providers/bitwarden/bitwarden-batch-folders';
import { bitwardenTransferSelection } from '../providers/bitwarden/bitwarden-transfer-selection';
import { bindBitwardenTransferSso, bindBitwardenTransferFolder } from '../providers/bitwarden/bitwarden-transfer-cipher';
import { BitwardenClient, type BitwardenSessionConfig } from '../providers/bitwarden/bitwarden-client';
import { mdbx2TransferOperationScope as transferIdentityHash } from '../providers/mdbx2/mdbx2-transfer-identity';
import { mergeBitwardenProjectRestoration, type BitwardenProjectRestorationReadback, type BitwardenProjectPreparationReadback } from '../providers/bitwarden/bitwarden-project-removal-restoration';
import { adoptBitwardenPreparationCopies } from '../providers/bitwarden/bitwarden-preparation-recovery';
import type { BitwardenPasskeyPreservationPlan } from '../providers/bitwarden/bitwarden-passkey-preservation';
import { assertBitwardenPasskeyPreservationTransition, type BitwardenPasskeyPreservationJournal } from '../providers/bitwarden/bitwarden-passkey-preservation-transaction';
import { bitwardenRemovalSnapshotSha256 } from '../providers/bitwarden/bitwarden-project-removal-transaction';
import { parseLosslessJson } from '../core/lossless-json';
import { adoptBitwardenPasskeyCopies } from '../providers/bitwarden/bitwarden-passkey-preservation-adoption';
import { createProviderDiagnostic, redactProviderDiagnostic, redactProviderMessage } from "../providers/provider-diagnostics";
import { createLoginIndex, normalizeLoginSummaryQuery, type LoginSummaryQuery } from '../autofill/login-summaries';
import { createSnapshotReader, type ItemSnapshot } from '../core/item-snapshot';
import { validateExportInput, type VaultExportInput, type VaultExportResult } from './authenticated-export';
import { recoveryOverview, type VaultStorageOverview } from './vault-recovery';
import { createDeviceVaultKey, decryptVaultState, deriveVaultKey, encryptVaultState, exportVaultKey, importVaultKey, vaultKdfNeedsUpgrade, type DeviceVaultKdfParameters, type VaultEnvelope, type VaultKdfParameters } from "./vault-crypto";
import { validateMasterPassword } from "./master-password-policy";
import { bytesToBase64, randomBytes } from "./encoding";
import type { VaultSessionRecord, VaultSessionStore } from "./vault-session";
import { indexPayload, prepareRecords, readRecords, VaultRecordIntegrityError, type RecordIndex, type StoredHead } from './vault-records';
import { decryptVaultPayload, validateVaultPayload } from './vault-crypto';
import { recognizableHead, VaultRecoveryRequiredError, type DamagedVault, type VaultEnvelopeStorage } from "./vault-storage";
import type { VaultRecoveryOptions, VaultRecoverySource } from './vault-recovery';
import type { VaultDirectoryStatus } from './vault-directory';
import type { ExternalVault } from './external-vault';
import { MemoryVaultDeviceKeyStore, type VaultDeviceKeyStore } from "./vault-device-key";
import { LockedAutofillCache, supportsLockedAutofill } from "./locked-autofill";
import type { AutofillCredentialIdentity } from "../autofill/credential-identity";
import { isAutofillBlocked, normalizeSitePolicy, type AutofillSitePolicy } from "../autofill/site-policy";
import { addBlockedFieldSignature, normalizeBlockedFieldSignature, type BlockedFieldSignatureRecord } from "../autofill/field-policy";
import { normalizeHomePreferences, type HomePreferences } from "../core/home-preferences";
import { apiTokenValidationError } from "../core/api-token";
import { isLoginItem, type LoginItem } from "../core/model";
import { matchingLogins } from "../core/matching";
import { passwordGroupMembers } from "../core/password-groups";
import { reconcileProjectCredentialEdits } from "../core/project-credential-edits";
import { readProjectCredential } from "../core/project-credentials";
import { advanceHotpCounter, findBoundTotpItem, hotpSigningIdentity, hotpUsageFromItem, loginIdsWithOtp, otpSourceBinding, parametersFromItem, type HotpUsage } from '../core/login-otp';
import { normalizeOtpCounter } from '../core/otp-counter';
import { planPasswordProjectRemoval } from '../core/password-project-removal';
import { assertBitwardenProjectDeletionTransition, type BitwardenProjectDeletionJournal } from '../core/bitwarden-project-removal-journal';
import { BitwardenProjectLocalChange, bitwardenProjectCipherId, sameBitwardenProjectChild, sameBitwardenProjectChildren, snapshotBitwardenProjectChildren } from '../core/bitwarden-project-removal-local';
import { mergeBitwardenProjectRemovalReadback, type BitwardenProjectRemovalReadback } from '../providers/bitwarden/bitwarden-project-removal-readback';
import { isPasswordProjectRemovalPending, pendingRemovalForProvider, pendingRemovalTouches, retainPasswordProjectRemovalHistory, passwordProjectRemovalContent, readPasswordProjectRemovalJournal, type PasswordProjectNativeDeletionIntent, type PasswordProjectRemovalProof, type PasswordProjectRemovalRecord } from '../core/password-project-removal-journal';
import { cancelPasswordProjectRemovalDraft, assertCancellationPreservesLaterEdits } from '../core/password-project-removal-cancel';
import { assertPasswordProjectNativeDeletionScope } from '../core/password-project-removal-native';
import { readMdbx2RestoreJournal, assertMdbx2RestoreScope, type Mdbx2RestoreRecord } from '../core/mdbx2-restore-journal';
import { mdbx2RestoreBatchSources, readMdbx2RestoreBatchJournal, readMdbx2RestoreBatchRequest, assertMdbx2RestoreBatchScope, type Mdbx2RestoreBatchRecord, type Mdbx2RestoreBatchRequest } from '../core/mdbx2-restore-batch-journal';
import { readMdbx2DeletionCancellations, type Mdbx2DeletionCancellation } from '../core/mdbx2-deletion-cancellation';
import { passwordGroupKey } from '../core/password-groups';
import type { Mdbx2ObjectsRestoreResult } from '../providers/mdbx2/native-contract';
import { mdbx2AccountBackend, mdbx2AccountHandleBackend } from '../providers/mdbx2/account-backend';
import type { Mdbx2HandleRole } from '../providers/mdbx2/backend-origin-store';
import type { Mdbx2ObjectRestoreResult } from '../providers/mdbx2/native-contract';
import { mdbx2ItemFingerprint } from '../providers/mdbx2/mdbx2-provider';
import { readMdbx2MoveJournal, type Mdbx2MoveFinalizationRecord } from "../core/mdbx2-move-journal";
import { readMdbx2SourceDeletionIntent, type Mdbx2SourceDeletionIntent } from '../core/mdbx2-source-deletion';
import { assertMdbx2SourceDeletionScope } from '../providers/mdbx2/mdbx2-transfer-source-delete';
import { mdbx2TransferDependencies } from '../providers/mdbx2/mdbx2-transfer-dependencies';
import { assertBitwardenMdbxMoveBinding, type BitwardenMoveReadback } from '../core/bitwarden-mdbx-move';
import { assertBitwardenKeePassMoveBinding, assertBitwardenKeePassReceipt, sameKeePassMoveFile } from '../core/bitwarden-keepass-move';
import { bitwardenBatchKeptBoth } from '../core/bitwarden-batch-transfer';
import { readKeePassSourceRemoval, type KeePassSourceRemovalRequest, type KeePassSourceRemovalResult } from '../providers/keepass/keepass-source-removal';
import type { Mdbx2ObjectBatchResult } from '../providers/mdbx2/native-contract';
import { passkeyRegistrationTargetSupportsPrf } from "../passkey/registration-policy";
import { assertPasskeyCounterNotRegressed, nextBitwardenPasskeyCounter, nextPasskeyCounter, passkeyCounterHighWaterMark, preserveLocalPasskeyUsage, preservePasskeyCounterHistory, resolvePasskeyOwnership, samePasskeyCredential, samePasskeySigningIdentity } from "../passkey/ownership-policy";

export type VaultLifecycleStatus = "uninitialized" | "locked" | "unlocked";

export interface AutofillContext {
  /** Internal selection and unlock generation; never sent to a page. */
  selectedItemId?: string;
  sessionId?: string;
  locked: boolean;
  items: VaultItem[];
  credentialIdentities: Record<string, AutofillCredentialIdentity>;
  totpLoginIds: ReadonlySet<string>;
  allowedIds: string[];
  blockedHosts: string[];
  blockedFieldSignatures: string[];
  /** Internal revision check; never returned through extension messages. */
  envelopeVersion: Readonly<StoredHead>;
}

export interface EncryptedVaultBackup {
  magic: "MONICA_EXTENSION_BACKUP";
  version: 1;
  exportedAt: string;
  envelope: VaultEnvelope;
}

export interface RestoreEncryptedVaultOptions {
  independent?: boolean;
  replaceExisting?: boolean;
  currentPassword?: string;
}

export interface CompletedMdbx2TransferEntry {
  expected: VaultItem;
  result: VaultItem;
  action: "copy" | "move";
}

const MAX_PROVIDER_MUTATION_RECEIPTS = 500;

export class VaultLockedError extends Error {
  constructor(message = "Vault is locked") {
    super(message);
    this.name = "VaultLockedError";
  }
}

export class VaultUnlockError extends Error {
  constructor() {
    super("主密码错误或密码库数据已损坏。");
    this.name = "VaultUnlockError";
  }
}

export class SecureVaultService {
  private operationTail: Promise<void> = Promise.resolve();
  private mutationBase = new WeakMap<CryptoKey, { head: StoredHead; session: VaultSessionRecord; epoch: number }>();
  private recordIndex?: RecordIndex;
  private loginIndex?: ReturnType<typeof createLoginIndex>;
  private snapshotReader?: ReturnType<typeof createSnapshotReader>;
  private mdbx2LocalWriter?: Mdbx2LocalWriteCoordinator;
  private mdbx2AckDrain?: Promise<void>;
  private mdbx2AckCursor = 0;
  private userWriteKeys = new WeakSet<CryptoKey>();
  private mdbx2LegacySync?: (account: ProviderAccount, state: VaultState) => Promise<import('../core/provider').ProviderSyncResult>;

  /** Background composition only; never exposed through an extension message. */
  bindMdbx2LocalWriter(writer: Mdbx2LocalWriteCoordinator, legacySync?: (account: ProviderAccount, state: VaultState) => Promise<import('../core/provider').ProviderSyncResult>): void {
    this.mdbx2LocalWriter = writer; this.mdbx2LegacySync = legacySync;
    void this.drainMdbx2LocalWriteAcks();
  }
  private migrationDeferred = false;
  private decodedSnapshot?: { envelope: StoredHead; sessionId?: string; rawKey: string; state: VaultState };
  private snapshotTimer?: ReturnType<typeof setTimeout>;
  private snapshotEpoch = 0;
  // A write, lock or external head change replaces the authenticated state.
  private readonly nearbyHashes = new WeakMap<VaultState, string>();
  private readonly unifiedBackupLeases = new Map<string, { envelope: StoredHead; sessionId?: string; expiresAt: number }>();

  /** Session invalidation may arrive from Chrome while a read is in flight. */
  clearDecryptedState(): void {
    this.snapshotEpoch++;
    this.unifiedBackupLeases.clear();
    this.clearProviderCache?.();
    this.decodedSnapshot = undefined;
    this.recordIndex = undefined;
    this.loginIndex = undefined;
    this.snapshotReader = undefined;
    if (this.snapshotTimer !== undefined) clearTimeout(this.snapshotTimer);
    this.snapshotTimer = undefined;
  }

  constructor(
    private readonly storage: VaultEnvelopeStorage,
    private readonly sessions: VaultSessionStore,
    private readonly now: () => number = () => Date.now(),
    private readonly deviceKeys: VaultDeviceKeyStore = new MemoryVaultDeviceKeyStore(),
    private readonly lockedAutofill: LockedAutofillCache = new LockedAutofillCache(),
    private readonly directory?: ExternalVault,
    private readonly clearProviderCache?: () => void
  ) {}

  private damagedHead?: StoredHead;
  private checkedFailure = false;
  private directorySaveQueued = false;
  private lockRevision = 0;

  // A worker can stop while the user is choosing a backup. Only a digest of
  // the failed generation survives suspension, never a key or authorization.
  private async failedHeadDigest(envelope: StoredHead) {
    const bytes = new TextEncoder().encode(JSON.stringify(envelope));
    return bytesToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  }

  private async detectFailedHead(envelope: StoredHead) {
    if (this.damagedHead && !sameVaultEnvelope(this.damagedHead, envelope)) this.damagedHead = undefined;
    if (!this.checkedFailure) {
      const digest = await this.sessions.readFailedHead?.();
      if (digest && digest === await this.failedHeadDigest(envelope)) this.damagedHead = envelope;
      this.checkedFailure = true;
    }
    if (this.damagedHead) return true;
    return envelope.kdf.name === 'DEVICE-KEY' && this.deviceKeys.has && !await this.deviceKeys.has(envelope.kdf.keyId);
  }

  private async markFailedHead(envelope: StoredHead) {
    this.damagedHead = envelope;
    this.clearDecryptedState();
    await this.sessions.clear();
    if (this.sessions.rememberFailedHead) {
      const digest = await this.failedHeadDigest(envelope);
      await this.sessions.rememberFailedHead(digest).catch(() => undefined);
    }
  }

  private async inspectDamage() {
    if (!this.storage.inspectDamage || !this.storage.recover) throw new VaultRecoveryRequiredError();
    let failed: StoredHead | undefined;
    try {
      const head = await this.readHead();
      if (head && await this.detectFailedHead(head)) failed = head;
    } catch (error) {
      if (!(error instanceof VaultRecoveryRequiredError)) throw error;
    }
    const damage = await this.storage.inspectDamage(failed);
    if (this.damagedHead && (!damage.primary || !sameVaultEnvelope(this.damagedHead, damage.primary))) {
      this.damagedHead = undefined;
    }
    return damage;
  }

  private recoveryCandidates(damage: DamagedVault) {
    const candidates = new Map<string, { envelope: StoredHead; createdAt: string }>();
    if (recognizableHead(damage.primary) && !this.damagedHead) {
      candidates.set('primary', { envelope: damage.primary, createdAt: damage.primary.updatedAt });
    }
    for (const copy of damage.copies) {
      if (typeof copy?.id === 'string' && /^[a-f0-9-]{36}$/.test(copy.id) && typeof copy.createdAt === 'string' &&
          copy.envelope?.version === 1 && recognizableHead(copy.envelope)) candidates.set(copy.id, copy);
    }
    return candidates;
  }

  async recoveryOptions(): Promise<VaultRecoveryOptions> {
    return this.runExclusive(async () => {
      const damage = await this.inspectDamage();
      const choices: VaultRecoveryOptions['choices'] = [];
      for (const [id, { envelope, createdAt }] of this.recoveryCandidates(damage)) {
        const device = envelope.kdf.name === 'DEVICE-KEY' ? envelope.kdf : undefined;
        if (device && this.deviceKeys.has && !await this.deviceKeys.has(device.keyId)) continue;
        choices.push({ id, createdAt, device: Boolean(device), hello: Boolean(device?.windowsHelloBindingId) });
      }
      return { empty: damage.count === 0, choices };
    });
  }

  async recoverVault(source: VaultRecoverySource, verifyHello: (bindingId: string, challenge: string) => Promise<void>) {
    const revision = this.lockRevision;
    const check = () => { if (revision !== this.lockRevision) throw new VaultLockedError(); };
    return this.runExclusive(async () => {
      const damage = await this.inspectDamage();
      if (await this.sessions.read()) throw new VaultLockedError();
      if (!source || typeof source !== 'object') throw new VaultRecoveryRequiredError();
      if ('empty' in source) {
        if (source.empty !== true || damage.count || !this.storage.acknowledgeMissing) throw new VaultRecoveryRequiredError();
        check();
        await this.directory?.disable();
        check();
        await this.storage.acknowledgeMissing();
        return;
      }
      if (typeof source.password !== 'string' || source.password.length > 4096) throw new VaultUnlockError();
      if ('backup' in source) {
        const backup = validateEncryptedBackup(source.backup);
        if (backup.envelope.kdf?.name === 'DEVICE-KEY') throw new VaultUnlockError();
        await this.restoreBackup(backup, source.password, {}, damage, check);
        return;
      }
      const candidate = this.recoveryCandidates(damage).get(source.id);
      if (!candidate) throw new VaultRecoveryRequiredError();
      const { envelope } = candidate;
      const { kdf } = envelope;
      const verifyDevice = async (bindingId: string) => {
        const challenge = bytesToBase64(randomBytes(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        await verifyHello(bindingId, challenge);
        check();
      };
      if (kdf.name === 'DEVICE-KEY' && kdf.windowsHelloBindingId) await verifyDevice(kdf.windowsHelloBindingId);
      let key: CryptoKey;
      let state: VaultState;
      try {
        key = kdf.name === 'DEVICE-KEY' ? await this.deviceKey(kdf) : (await deriveVaultKey(source.password, kdf)).key;
        state = await this.decode(envelope, key);
      } catch { throw new VaultUnlockError(); }
      if (kdf.name === 'DEVICE-KEY') {
        const binding = state.settings.windowsHello;
        if (kdf.windowsHelloBindingId && binding?.bindingId !== kdf.windowsHelloBindingId) throw new VaultHelloRequiredError();
        if (binding) {
          if (binding.rpId !== 'monica-extension.local') throw new VaultHelloRequiredError();
          if (!kdf.windowsHelloBindingId) await verifyDevice(binding.bindingId);
        }
      }
      // A historical queue must not replay automatically against live providers.
      pauseRestoredProviders(state);
      state.settings.lockedAutofillItemIds = [];
      const restored = await encryptVaultState(state, key, kdf);
      check();
      await this.directory?.disable();
      check();
      await this.storage.recover!(damage, restored);
      this.damagedHead = undefined;
      await this.refreshLockedAutofill(state, restored);
      check();
      await this.startSession(key, state.settings.autoLockMinutes);
      await this.deviceKeys.setAutoUnlockSuspended(false);
    });
  }

  private async readHead() {
    try { return await this.storage.read(); }
    catch (error) {
      if (error instanceof VaultRecoveryRequiredError) {
        this.clearDecryptedState();
        await this.sessions.clear();
      }
      throw error;
    }
  }

  async status(): Promise<VaultLifecycleStatus> {
    return this.runExclusive(async () => {
    const envelope = await this.readHead();
    if (!envelope) { this.clearDecryptedState(); return "uninitialized"; }
    const session = await this.sessions.read();
    if (!session) {
      this.clearDecryptedState();
      if (this.storage.inspectDamage && await this.detectFailedHead(envelope)) throw new VaultRecoveryRequiredError();
      if (envelope.kdf.name !== "DEVICE-KEY") return "locked";
      if (await this.deviceKeys.isAutoUnlockSuspended()) return "locked";
      if (envelope.kdf.windowsHelloBindingId) return "locked";
      let key: CryptoKey | undefined;
      let state: VaultState | undefined;
      try {
        key = await this.deviceKey(envelope.kdf);
        const decoded = await this.decodeForSession(envelope, key);
        state = decoded.state;
        if (state.settings.windowsHello) {
          await this.storage.write(await encryptVaultState(state, key, withWindowsHelloBindingId(envelope.kdf, state.settings.windowsHello.bindingId)), envelope);
          return "locked";
        }
        await this.startSession(key, state.settings.autoLockMinutes, decoded);
        return "unlocked";
      } catch (error) {
        if (error instanceof VaultRecordIntegrityError) throw error;
        if (key && !state) await this.checkDamagedHead(envelope, key);
        return "locked";
      }
    }
    if (session.expiresAt <= this.now()) {
      this.clearDecryptedState();
      await this.sessions.clear();
      return "locked";
    }
    return "unlocked";
    });
  }

  async setup(masterPassword: string, initialItems: VaultItem[] = []): Promise<VaultState> {
    return this.runExclusive(async () => {
    if ((await this.storage.read()) !== null) throw new Error("Vault has already been initialized");
    const state = createEmptyVaultState();
    state.items = initialItems;
    state.updatedAt = new Date(this.now()).toISOString();
    let key: CryptoKey;
    let kdf: VaultKdfParameters;
    if (masterPassword) {
      validateMasterPassword(masterPassword);
      ({ key, kdf } = await deriveVaultKey(masterPassword));
      state.settings.protectionMode = "master-password";
    } else {
      const device = await createDeviceVaultKey();
      key = device.key;
      kdf = device.kdf;
      state.settings.protectionMode = "device-key";
      await this.deviceKeys.write(device.kdf.keyId, device.rawKey);
      await this.deviceKeys.setAutoUnlockSuspended(false);
    }
    const envelope = await encryptVaultState(state, key, kdf);
    await this.storage.write(envelope, null);
    await this.startSession(key, state.settings.autoLockMinutes);
    return state;
    });
  }

  async unlock(masterPassword: string, assertActive?: () => void): Promise<VaultState> {
    return this.runExclusive(async () => {
    assertActive?.();
    const envelope = await this.requireEnvelope();
    if (envelope.kdf.name === "DEVICE-KEY" && envelope.kdf.windowsHelloBindingId) throw new VaultHelloRequiredError();
    let key: CryptoKey | undefined;
    let decoded;
    try {
      key = envelope.kdf.name === "DEVICE-KEY" ? await this.deviceKey(envelope.kdf) : (await deriveVaultKey(masterPassword, envelope.kdf)).key;
      decoded = await this.decodeForSession(envelope, key);
    } catch (error) {
      this.clearDecryptedState();
      await this.sessions.clear();
      if (error instanceof VaultRecordIntegrityError) throw error;
      if (key) await this.checkDamagedHead(envelope, key);
      throw new VaultUnlockError();
    }
    const { state } = decoded;
    if (envelope.kdf.name === "DEVICE-KEY" && state.settings.windowsHello) {
      await this.storage.write(await encryptVaultState(state, key, withWindowsHelloBindingId(envelope.kdf, state.settings.windowsHello.bindingId)), envelope);
      throw new VaultHelloRequiredError();
    }
    assertActive?.();
    let deferRecords = false;
    if (envelope.kdf.name !== "DEVICE-KEY" && vaultKdfNeedsUpgrade(envelope.kdf)) {
      try {
        const upgraded = await deriveVaultKey(masterPassword);
        if (this.storage.records && envelope.version === 1) {
          await this.stageRecords(envelope, key, upgraded.key, upgraded.kdf, () => { assertActive?.(); });
        } else {
          await this.storage.write(await encryptVaultState(state, upgraded.key, upgraded.kdf), envelope);
        }
        key = upgraded.key;
      } catch (error) {
        // A failed best-effort migration must not make a valid legacy vault unreadable.
        if (!sameVaultEnvelope(envelope, await this.requireEnvelope())) throw error;
        deferRecords = true;
      }
    }
    assertActive?.();
    await this.startSession(key, state.settings.autoLockMinutes, decoded);
    this.migrationDeferred = deferRecords;
    await this.deviceKeys.setAutoUnlockSuspended(false);
    const currentHead = this.storage.records ? (await this.unlockedContext()).envelope : await this.requireEnvelope();
    await this.refreshLockedAutofill(state, currentHead);
    return decoded.index ? structuredClone(state) : state;
    });
  }

  async lock(): Promise<void> {
    this.lockRevision++;
    return this.runExclusive(async () => {
      try {
        const envelope = await this.storage.read();
        if (envelope?.kdf.name === "DEVICE-KEY") await this.deviceKeys.setAutoUnlockSuspended(true);
      } finally {
        this.clearDecryptedState();
        await this.sessions.clear();
      }
    });
  }

  async unlockWithWindowsHello(
    verify: (bindingId: string, challengeBase64Url: string) => Promise<unknown>,
    assertActive?: () => void
  ): Promise<VaultState> {
    // Capture the lock generation before queuing and run native verification
    // outside runExclusive so status checks and locking are never blocked by
    // the system Windows Hello modal.
    const startLockRevision = this.lockRevision;
    const assertUnchanged = () => {
      if (this.lockRevision !== startLockRevision) {
        throw new VaultLockedError("Windows Hello 验证期间密码库状态已变化。");
      }
      assertActive?.();
    };
    const captured = await this.runExclusive(async () => {
      assertUnchanged();
      let envelope = await this.requireEnvelope();
      if (envelope.kdf.name !== "DEVICE-KEY") {
        throw new VaultHelloRequiredError("当前密码库使用主密码保护，请输入主密码；Windows Hello 只用于本机设备密钥密码库。");
      }
      const deviceKdf = envelope.kdf;
      let bindingId = deviceKdf.windowsHelloBindingId;
      if (!bindingId) {
        let key: CryptoKey | undefined;
        let decoded;
        try {
          key = await this.deviceKey(deviceKdf);
          decoded = await this.decodeForSession(envelope, key);
        } catch (error) {
          this.clearDecryptedState();
          await this.sessions.clear();
          if (error instanceof VaultRecordIntegrityError) throw error;
          if (key) await this.checkDamagedHead(envelope, key);
          throw new VaultUnlockError();
        }
        const legacyBinding = decoded.state.settings.windowsHello;
        if (!legacyBinding) throw new VaultHelloRequiredError("当前密码库没有有效的 Windows Hello 绑定。");
        bindingId = legacyBinding.bindingId;
        const old = envelope;
        envelope = await encryptVaultState(decoded.state, key, withWindowsHelloBindingId(deviceKdf, bindingId));
        await this.storage.write(envelope, old);
      }
      const challengeBase64Url = bytesToBase64(randomBytes(32))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
      assertUnchanged();
      return { envelope, bindingId, challengeBase64Url };
    });
    assertUnchanged();
    await verify(captured.bindingId, captured.challengeBase64Url);
    return this.runExclusive(async () => {
      assertUnchanged();
      const currentEnvelope = await this.requireEnvelope();
      if (
        currentEnvelope.kdf.name !== "DEVICE-KEY" ||
        !sameVaultEnvelope(currentEnvelope, captured.envelope) ||
        currentEnvelope.kdf.windowsHelloBindingId !== captured.bindingId
      ) {
        throw new VaultHelloRequiredError("Windows Hello 验证期间密码库状态已变化。");
      }
      let key: CryptoKey | undefined;
      let decoded;
      try {
        key = await this.deviceKey(currentEnvelope.kdf);
        decoded = await this.decodeForSession(currentEnvelope, key);
      } catch (error) {
        this.clearDecryptedState();
        await this.sessions.clear();
        if (error instanceof VaultRecordIntegrityError) throw error;
        if (key) await this.checkDamagedHead(currentEnvelope, key);
        throw new VaultUnlockError();
      }
      const { state } = decoded;
      const binding = state.settings.windowsHello;
      if (!binding || binding.bindingId !== captured.bindingId || binding.rpId !== "monica-extension.local") {
        this.clearDecryptedState();
        await this.sessions.clear();
        throw new VaultHelloRequiredError("Windows Hello 本机绑定与加密密码库不一致，密码库保持锁定。");
      }
      assertUnchanged();
      await this.startSession(key, state.settings.autoLockMinutes, decoded);
      await this.deviceKeys.setAutoUnlockSuspended(false);
      await this.refreshLockedAutofill(state, await this.requireEnvelope());
      return decoded.index ? structuredClone(state) : state;
    });
  }

  async windowsHelloBinding(): Promise<WindowsHelloBinding | undefined> {
    return this.runExclusive(async () => {
      const { envelope, key } = await this.unlockedContext();
      const state = await this.decode(envelope, key);
      await this.touchSession(state.settings.autoLockMinutes);
      return structuredClone(state.settings.windowsHello);
    });
  }

  async windowsHelloBindingIdForRuntime(): Promise<string | undefined> {
    return this.runExclusive(async () => {
      const envelope = await this.storage.read();
      if (!envelope) return undefined;
      if (envelope.kdf.name === "DEVICE-KEY" && envelope.kdf.windowsHelloBindingId) return envelope.kdf.windowsHelloBindingId;
      try {
        const session = await this.sessions.read();
        let key: CryptoKey;
        if (session && session.expiresAt > this.now()) key = await importVaultKey(session.rawKey);
        else if (envelope.kdf.name === "DEVICE-KEY") key = await this.deviceKey(envelope.kdf);
        else return undefined;
        const state = await this.decode(envelope, key);
        const bindingId = state.settings.windowsHello?.bindingId;
        if (bindingId && envelope.kdf.name === "DEVICE-KEY") {
          await this.storage.write(await encryptVaultState(state, key, withWindowsHelloBindingId(envelope.kdf, bindingId)), envelope);
        }
        return bindingId;
      } catch {
        return undefined;
      }
    });
  }

  async protectionModeForRuntime(): Promise<"master-password" | "device-key" | "unknown"> {
    return this.runExclusive(async () => {
      const envelope = await this.storage.read();
      if (!envelope) return "unknown";
      if (envelope.kdf.name === "DEVICE-KEY") return "device-key";
      return "master-password";
    });
  }

  /** Fresh verification for one WebAuthn ceremony; it must not unlock or extend a session. */
  async verifyMasterPasswordForPasskey(masterPassword: string): Promise<void> {
    return this.runExclusive(async () => {
      const { envelope } = await this.unlockedContext();
      if (envelope.kdf.name === "DEVICE-KEY") throw new Error("此密码库未设置主密码，请使用 Windows Hello 验证身份。");
      if (typeof masterPassword !== "string" || !masterPassword || masterPassword.length > 4096) throw new VaultUnlockError();
      try {
        const { key } = await deriveVaultKey(masterPassword, envelope.kdf);
        await this.decode(envelope, key);
      } catch {
        throw new VaultUnlockError();
      }
    });
  }

  async enrollWindowsHello(
    enroll: (bindingId: string) => Promise<WindowsHelloNativeEnrollment>,
    revoke?: (bindingId: string) => Promise<void>
  ): Promise<WindowsHelloBinding> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      if (state.settings.protectionMode !== "device-key") throw new VaultHelloRequiredError("Windows Hello 解锁验证当前只适用于本机设备密钥保护方式；主密码保护请继续使用主密码。");
      if (state.settings.windowsHello) throw new Error("当前密码库已经注册 Windows Hello。先撤销现有绑定再重新注册。");
      const bindingId = crypto.randomUUID();
      let nativeEnrolled = false;
      try {
        const native = await enroll(bindingId);
        nativeEnrolled = true;
        if (native.version !== 1 || native.bindingId !== bindingId || native.rpId !== "monica-extension.local" || native.verified !== true || !Number.isSafeInteger(native.enrolledAtUnixSeconds) || native.enrolledAtUnixSeconds < 1) {
          throw new Error("Windows Hello 注册响应无效。");
        }
        const binding: WindowsHelloBinding = {
          version: 1,
          bindingId,
          rpId: "monica-extension.local",
          enrolledAt: new Date(native.enrolledAtUnixSeconds * 1000).toISOString()
        };
        state.settings.windowsHello = binding;
        state.updatedAt = new Date(this.now()).toISOString();
        if (envelope.kdf.name !== "DEVICE-KEY") throw new VaultHelloRequiredError();
        await this.persist(state, key, withWindowsHelloBindingId(envelope.kdf, bindingId));
        return binding;
      } catch (error) {
        if (nativeEnrolled && revoke) {
          try { await revoke(bindingId); } catch { /* Preserve the locked state if native cleanup is unavailable. */ }
        }
        throw error;
      }
    });
  }

  async revokeWindowsHello(revoke: (bindingId: string) => Promise<void>): Promise<void> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const binding = state.settings.windowsHello;
      if (!binding) throw new Error("当前密码库尚未注册 Windows Hello。");
      await revoke(binding.bindingId);
      delete state.settings.windowsHello;
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, withoutWindowsHelloBindingId(envelope.kdf));
    });
  }

  async changeMasterPassword(currentPassword: string, newPassword: string): Promise<void> {
    return this.runExclusive(async () => {
      const envelope = await this.requireEnvelope();
      let state: VaultState;
      try {
        const currentKey = envelope.kdf.name === "DEVICE-KEY" ? await this.deviceKey(envelope.kdf) : (await deriveVaultKey(currentPassword, envelope.kdf)).key;
        state = await this.decode(envelope, currentKey);
      } catch {
        throw new VaultUnlockError();
      }
      if (state.settings.windowsHello) throw new VaultHelloRequiredError("更改保护方式前需要先撤销当前 Windows Hello 本机绑定。");
      let newKey: CryptoKey;
      let newKdf: VaultKdfParameters;
      if (newPassword) {
        validateMasterPassword(newPassword);
        ({ key: newKey, kdf: newKdf } = await deriveVaultKey(newPassword));
        state.settings.protectionMode = "master-password";
      } else {
        const device = await createDeviceVaultKey();
        newKey = device.key;
        newKdf = device.kdf;
        state.settings.protectionMode = "device-key";
        await this.deviceKeys.write(device.kdf.keyId, device.rawKey);
      }
      state.updatedAt = new Date(this.now()).toISOString();
      const newEnvelope = await encryptVaultState(state, newKey, newKdf);
      await this.refreshLockedAutofill(state, newEnvelope);
      await this.storage.write(newEnvelope, envelope);
      if (envelope.kdf.name === "DEVICE-KEY" && envelope.kdf.keyId !== (newKdf.name === "DEVICE-KEY" ? newKdf.keyId : "")) await this.deviceKeys.remove(envelope.kdf.keyId);
      await this.deviceKeys.setAutoUnlockSuspended(false);
      try {
        await this.startSession(newKey, state.settings.autoLockMinutes);
      } catch {
        this.clearDecryptedState();
        await this.sessions.clear();
        throw new Error("主密码已更改，但无法继续当前会话；请使用新主密码重新解锁。");
      }
    });
  }

  /** Authentication runs outside the mutation queue so locking can cancel it. */
  async authenticatedExport(input: VaultExportInput, verifyHello?: (bindingId: string, challenge: string) => Promise<void>, directoryToken?: string): Promise<VaultExportResult> {
    validateExportInput(input);
    if (input.format === 'encrypted') validateMasterPassword(input.backupPassword!);
    const lockRevision = this.lockRevision;
    const captured = await this.runExclusive(async () => {
      const { envelope, session, key } = await this.unlockedContext();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      const recovery = input.recoveryId ? (await this.storage.recoveryCopies?.())?.find(copy => copy.id === input.recoveryId)?.envelope : undefined;
      if (input.recoveryId && (!recovery || JSON.stringify(recovery.kdf) !== JSON.stringify(envelope.kdf))) throw new Error('此恢复副本已不再可用，请刷新列表。');
      return { envelope, recovery, sessionId: session.id, rawKey: session.rawKey, bindingId: state.settings.windowsHello?.bindingId };
    });
    if (captured.envelope.kdf.name === 'DEVICE-KEY') {
      if (!captured.bindingId || !verifyHello) throw new Error('请先设置主密码或注册 Windows Hello，再验证导出。');
      const challenge = bytesToBase64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      await verifyHello(captured.bindingId, challenge);
    } else {
      if (!input.masterPassword) throw new VaultUnlockError();
      try {
        const { key } = await deriveVaultKey(input.masterPassword, captured.envelope.kdf);
        await this.decode(captured.envelope, key);
      } catch { throw new VaultUnlockError(); }
    }
    const backupKey = input.format === 'encrypted' ? await deriveVaultKey(input.backupPassword!) : undefined;
    return this.runExclusive(async () => {
      const { envelope, session, key } = await this.unlockedContext();
      if (session.id !== captured.sessionId || session.rawKey !== captured.rawKey || !sameVaultEnvelope(envelope, captured.envelope)) {
        throw new Error('验证期间密码库或会话已变化，请重新验证导出。');
      }
      const currentState = await this.decode(envelope, key);
      if (currentState.settings.windowsHello?.bindingId !== captured.bindingId) throw new Error('验证方式已变化，请重新验证。');
      if (input.recoveryId && !(await this.storage.recoveryCopies?.())?.some(copy => copy.id === input.recoveryId)) throw new Error('此恢复副本已不再可用，请刷新列表。');
      const state = captured.recovery ? await this.decode(captured.recovery, key) : currentState;
      if (input.format === 'plaintext') return { format: 'plaintext', version: 1, items: state.items.filter(item => !item.deletedAt && !item.archivedAt) };
      validateMasterPassword(input.backupPassword!);
      if (directoryToken) pauseRestoredProviders(state);
      const backupEnvelope = await encryptVaultState(state, backupKey!.key, backupKey!.kdf);
      let unified: import('./unified-backup').UnifiedBackupCapture | undefined;
      if (input.unified) {
        const { unifiedBackupScope } = await import('./unified-backup');
        const recoveryCopies: import('./unified-backup').UnifiedBackupCapture['recoveryCopies'] = [];
        for (const copy of await this.storage.recoveryCopies?.() ?? []) {
          try {
            if (JSON.stringify(copy.envelope.kdf) !== JSON.stringify(envelope.kdf)) throw new Error('foreign-key');
            const recovered = await this.decode(copy.envelope, key);
            recoveryCopies.push({ id: copy.id, backup: { magic: 'MONICA_EXTENSION_BACKUP', version: 1,
              exportedAt: new Date(this.now()).toISOString(), envelope: await encryptVaultState(recovered, backupKey!.key, backupKey!.kdf) } });
          } catch { recoveryCopies.push({ id: copy.id }); }
        }
        unified = { ...unifiedBackupScope(state), token: crypto.randomUUID(), recoveryCopies };
      }
      // Lock/session cancellation may occur while the KDF yields to WebCrypto.
      const current = await this.unlockedContext();
      if (current.session.id !== captured.sessionId || !sameVaultEnvelope(current.envelope, envelope)) throw new VaultLockedError();
      if (unified) {
        this.unifiedBackupLeases.clear();
        this.unifiedBackupLeases.set(unified.token, { envelope, sessionId: captured.sessionId, expiresAt: this.now() + 5 * 60_000 });
      }
      const backup: EncryptedVaultBackup = { magic: 'MONICA_EXTENSION_BACKUP', version: 1, exportedAt: new Date(this.now()).toISOString(), envelope: backupEnvelope };
      if (directoryToken && this.directory) {
        await this.directory.connect(directoryToken, backup, backupKey!.key, key, envelope.iv, this.directoryGuard(session, lockRevision, envelope));
      }
      return { format: 'encrypted', ...(unified ? { unified } : {}), backup };
    });
  }

  async checkUnifiedBackup(token: string): Promise<true> {
    return this.runExclusive(async () => {
      const lease = typeof token === 'string' ? this.unifiedBackupLeases.get(token) : undefined;
      const current = await this.unlockedContext();
      if (!lease || lease.expiresAt <= this.now() || lease.sessionId !== current.session.id || !sameVaultEnvelope(lease.envelope, current.envelope)) {
        this.unifiedBackupLeases.delete(token);
        throw new Error('备份期间密码库或会话已变化，请重新生成。');
      }
      return true as const;
    });
  }

  async exportEncryptedBackup(backupPassword: string): Promise<EncryptedVaultBackup> {
    return this.runExclusive(async () => {
      const { envelope, key } = await this.unlockedContext();
      const state = await this.decode(envelope, key);
      validateMasterPassword(backupPassword);
      // A vault envelope can be tied to a device-local key.  Backups always get
      // their own password-derived envelope so they can be restored elsewhere.
      const backup = await deriveVaultKey(backupPassword);
      await this.touchSession(state.settings.autoLockMinutes);
      return {
        magic: "MONICA_EXTENSION_BACKUP",
        version: 1,
        exportedAt: new Date(this.now()).toISOString(),
        envelope: await encryptVaultState(state, backup.key, backup.kdf)
      };
    });
  }

  async restoreEncryptedBackup(
    input: EncryptedVaultBackup,
    backupPassword: string,
    options: RestoreEncryptedVaultOptions = {}
  ): Promise<VaultState> {
    return this.runExclusive(() => this.restoreBackup(validateEncryptedBackup(input), backupPassword, options));
  }

  private async restoreBackup(backup: EncryptedVaultBackup, backupPassword: string, options: RestoreEncryptedVaultOptions,
    damaged?: DamagedVault, check?: () => void): Promise<VaultState> {
    const existing = damaged ? null : await this.storage.read();
    if (existing && (options.independent || !options.replaceExisting)) throw new Error("当前已存在密码库；替换恢复需要明确确认。");
    const replacedDeviceKeyId = existing?.kdf.name === "DEVICE-KEY" ? existing.kdf.keyId : undefined;

    let restoredState: VaultState;
    let backupKey: CryptoKey;
    try {
      backupKey = backup.envelope.kdf.name === "DEVICE-KEY" ? await this.deviceKey(backup.envelope.kdf) : (await deriveVaultKey(backupPassword, backup.envelope.kdf)).key;
      restoredState = await decryptVaultState(backup.envelope, backupKey);
    } catch {
      throw new VaultUnlockError();
    }

    if (damaged) pauseRestoredProviders(restoredState);
    if (options.independent) {
      const { prepareIndependentRestore } = await import('./unified-backup');
      prepareIndependentRestore(restoredState);
    }

    // New exports are always password-derived. A restored device-key vault
    // must therefore become a password-protected local vault rather than
    // advertising a device key that does not exist on this installation.
    if (backup.envelope.kdf.name !== "DEVICE-KEY") restoredState.settings.protectionMode = "master-password";
    // Windows Hello is bound to the current Windows profile and vault
    // envelope; portable backups must never advertise a foreign binding.
    delete restoredState.settings.windowsHello;
    // A portable restore is another device/replica. Retain content receipts,
    // but require a new nearby identity and explicit pairing on this device.
    delete restoredState.nearbyPreferences;
    delete restoredState.nearbyNativeJournal;
    const { invalidateNearbyReplayForRestore, readNearbyRetainedLocals } = await import('../nearby/local-adoption');
    const unreplicated = new Set(readNearbyRetainedLocals(restoredState.nearbyRetainedLocals).map(id => id.slice('local:'.length)));
    delete restoredState.nearbyRetainedLocals;
    // Consent belongs to the original transport replica, which is not part of
    // a portable projection backup. The original encrypted backup/profile is
    // retained; the restored installation must pair and review fresh content.
    delete restoredState.nearbyReceiveStates;
    restoredState.schemaVersion = requiredVaultSchema(restoredState);
    if (unreplicated.size) {
      const live = new Set(restoredState.items.map(item => item.id));
      restoredState.localItemAttachments = (restoredState.localItemAttachments ?? []).filter(file => !unreplicated.has(file.itemId) || live.has(file.itemId));
    }
    invalidateNearbyReplayForRestore(restoredState);
    // A portable backup cannot grant device-local access on another installation.
    restoredState.settings.lockedAutofillItemIds = [];

    if (existing) {
      try {
        const currentKey = existing.kdf.name === "DEVICE-KEY" ? await this.deviceKey(existing.kdf) : (await deriveVaultKey(options.currentPassword || "", existing.kdf)).key;
        await this.decode(existing, currentKey);
      } catch {
        throw new VaultUnlockError();
      }
    }

    let restoredEnvelope = await encryptVaultState(restoredState, backupKey, withoutWindowsHelloBindingId(backup.envelope.kdf));
    if (restoredEnvelope.kdf.name !== "DEVICE-KEY" && vaultKdfNeedsUpgrade(restoredEnvelope.kdf)) {
      try {
        const upgraded = await deriveVaultKey(backupPassword);
        restoredEnvelope = await encryptVaultState(restoredState, upgraded.key, upgraded.kdf);
        backupKey = upgraded.key;
      } catch {
        // Preserve compatibility if the runtime cannot complete the optional KDF upgrade.
      }
    }
    if (damaged) {
      check?.();
      await this.directory?.disable();
      check?.();
      await this.storage.recover!(damaged, restoredEnvelope);
    } else await this.storage.write(restoredEnvelope, existing);
    this.damagedHead = undefined;
    await this.refreshLockedAutofill(restoredState, restoredEnvelope);
    try {
      check?.();
      await this.startSession(backupKey, restoredState.settings.autoLockMinutes);
      await this.deviceKeys.setAutoUnlockSuspended(false);
    } catch {
      this.clearDecryptedState();
      await this.sessions.clear();
      throw new Error("加密备份已恢复，但无法继续当前会话；请使用备份密码重新解锁。");
    }
    if (replacedDeviceKeyId && (restoredEnvelope.kdf.name !== "DEVICE-KEY" || restoredEnvelope.kdf.keyId !== replacedDeviceKeyId)) {
      try { await this.deviceKeys.remove(replacedDeviceKeyId); } catch { /* The replaced vault is already durable; stale key cleanup is best effort. */ }
    }
    return restoredState;
  }

  async readState(activity = false): Promise<VaultState> {
    return this.readProjection(state => state, activity);
  }

  /** Detached merge baseline. Keep unrelated source payloads, attachments and journals out of sync copies. */
  readBitwardenSyncState() {
    return this.readProjection(state => ({
      items: state.items, mutationQueue: state.mutationQueue, providerMutationReceipts: state.providerMutationReceipts,
      passwordProjectRemovals: state.passwordProjectRemovals, providerConflicts: state.providerConflicts,
      bitwardenBatchTransfers: state.bitwardenBatchTransfers
    }));
  }

  readKeePassSyncState() {
    return this.readProjection(state => ({
      items: state.items,
      mutationQueue: state.mutationQueue,
      keePassPasskeyTitleSuffix: normalizeHomePreferences(state.settings.home).keePassPasskeyTitleSuffix
    }));
  }

  async readBitwardenSyncProbe(account: ProviderAccount): Promise<BitwardenSyncProbe | undefined> {
    return this.runExclusive(async () => {
      const { envelope, key, session } = await this.unlockedContext();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      return this.bitwardenProbeForState(account, state, session);
    });
  }

  private bitwardenProbeForState(account: ProviderAccount, state: VaultState, session: VaultSessionRecord): BitwardenSyncProbe | undefined {
    const current = state.providers.find(row => row.id === account.id);
    if (!current?.enabled || !sameProviderBinding(current, account)) throw new Error('Bitwarden 密码源已变化，已停止同步。');
    if (!session.id) return undefined;
    if (state.mutationQueue.some(row => row.providerId === account.id)
      || state.providerMutationReceipts.some(row => row.providerId === account.id)
      || state.providerConflicts.some(row => row.providerId === account.id && row.requiresExplicitResolution)
      || state.bitwardenBatchTransfers?.some(row => row.target.id === account.id && row.status === 'writing')
      || readPasswordProjectRemovalJournal(state.passwordProjectRemovals).some(row => row.providerBindings.some(binding => binding.id === account.id))) return undefined;
    for (const item of state.items) {
      const reference = item.providerRefs.find(row => row.providerId === account.id);
      if (reference && (item.updatedAt !== reference.revision
        || item.kind === 'login' && isSteamMaFileLogin(item) && !item.steamSharedSecretBase64)) return undefined;
    }
    return { epoch: this.snapshotEpoch, sessionId: session.id };
  }

  /** A background sync can finish while the server handles a file or folder.
   * Rebase its readback on the latest clean state in the same unlocked session.
   * The projection only compares stored/local ciphertext; it does no network I/O. */
  async applyBitwardenMetadata(account: ProviderAccount, started: BitwardenSyncProbe, project: (state: Readonly<VaultState>) =>
    Promise<{ items: VaultItem[]; sourceRecords: ProviderSourceRecord[] } | undefined>): Promise<void> {
    await this.runExclusive(async () => {
      const { envelope, key, session } = await this.unlockedContext();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      const probe = this.bitwardenProbeForState(account, state, session);
      if (!probe || probe.sessionId !== started.sessionId || state.providerConflicts.some(row => row.providerId === account.id)) return;
      const patch = await project(state);
      if (patch) await this.applyProviderSyncInside(account.id, patch.items, undefined, [], patch.sourceRecords,
        state.items, [], [], false, [], { expectedAccount: account, bitwardenMetadataProbe: probe });
    });
  }

  async verifyBitwardenSyncProbe(account: ProviderAccount, probe: BitwardenSyncProbe): Promise<boolean> {
    return this.runExclusive(async () => {
      const { envelope, key, session } = await this.unlockedContext();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      const current = state.providers.find(row => row.id === account.id);
      if (!current?.enabled || !sameProviderBinding(current, account)) throw new Error('Bitwarden 密码源已变化，已停止同步。');
      return probe.sessionId === session.id && probe.epoch === this.snapshotEpoch;
    });
  }

  pendingSyncProviderIds() {
    return this.readProjection(state => [...new Set(state.mutationQueue.filter(row => !row.lastError).map(row => row.providerId))]);
  }

  providerQueueStatus() {
    return this.readProjection(state => {
      const preparationRecoveries = readPasswordProjectRemovalJournal(state.passwordProjectRemovals)
        .filter(record => isPasswordProjectRemovalPending(record) && record.bitwardenPreparationRecovery);
      const providerIds = new Set([
        ...state.providers.map((provider) => provider.id),
        ...state.mutationQueue.map((item) => item.providerId),
        ...state.providerMutationReceipts.map((receipt) => receipt.providerId)
      ]);
      return [...providerIds].map((providerId) => {
        const entries = state.mutationQueue.filter((item) => item.providerId === providerId);
        const receipts = state.providerMutationReceipts.filter((receipt) => receipt.providerId === providerId);
        const lastError = [...entries].reverse().find((item) => item.lastError)?.lastError;
        return {
          providerId,
          pending: entries.length,
          failed: entries.filter((item) => item.lastError).length,
          recovering: receipts.filter((receipt) => receipt.stage !== "prepared").length
            + (state.mdbx2LocalWrites || []).filter(journal => journal.groups.some(group => group.account.id === providerId)).length
            + (state.mdbx2LocalWriteAcks || []).filter(ack => ack.providerId === providerId).length
            + preparationRecoveries.filter(record => record.providerBindings.some(binding => binding.id === providerId)).length,
          maxAttempts: Math.max(0, ...entries.map((item) => item.attempts), ...receipts.map((receipt) => receipt.attemptCount)),
          lastError: lastError ? redactProviderMessage(lastError) : undefined
        };
      });
    });
  }

  /** Scheduling needs account configuration and queue routing, never item payloads. */
  readProviderSyncSchedule() {
    return this.readProjection(state => ({ providers: state.providers,
      mutationQueue: state.mutationQueue.map(row => ({ providerId: row.providerId, lastError: row.lastError })) }));
  }

  private directoryGuard(session: VaultSessionRecord, revision: number, envelope: StoredHead) {
    return async () => {
      if (!sameVaultEnvelope(envelope, await this.requireEnvelope())) throw new VaultLockedError();
      await this.assertSessionCurrent(session);
      if (revision !== this.lockRevision) throw new VaultLockedError();
    };
  }

  async directoryStatus(): Promise<VaultDirectoryStatus> {
    return this.runExclusive(async () => {
      const { envelope, session } = await this.unlockedContext();
      const status = await this.directory?.status(envelope.iv);
      await this.assertSessionCurrent(session);
      return status ?? { enabled: false };
    });
  }

  async disableDirectory() {
    return this.runExclusive(async () => {
      await this.unlockedContext();
      await this.directory?.disable();
    });
  }

  async flushDirectory(manual = true): Promise<VaultDirectoryStatus> {
    const revision = this.lockRevision;
    return this.runExclusive(async () => {
      if (!manual) this.directorySaveQueued = false;
      if (!manual && !await this.directory?.configured()) return { enabled: false };
      const { envelope, key, session } = await this.unlockedContext();
      if (!this.directory) return { enabled: false };
      const check = this.directoryGuard(session, revision, envelope);
      const status = await this.directory.flush(envelope.iv, key, async () => {
        const state = await this.decode(envelope, key);
        pauseRestoredProviders(state);
        return state;
      }, check, manual);
      if (manual) await check();
      return status;
    });
  }

  scheduleDirectorySave() {
    if (!this.directory || this.directorySaveQueued) return;
    this.directorySaveQueued = true;
    // Coalesce queued edits. The alarm and next unlock retry any revision that
    // wasn't published before MV3 suspended the worker.
    void this.flushDirectory(false).catch(() => undefined);
  }

  async storageOverview(): Promise<VaultStorageOverview> {
    return this.runExclusive(async () => {
      const { envelope } = await this.unlockedContext();
      return recoveryOverview(envelope, await this.storage.recoveryCopies?.() || []);
    });
  }

  async clearRecoveryCopies(): Promise<void> {
    return this.runExclusive(async () => { await this.unlockedContext(); await this.storage.clearRecoveryCopies?.(); });
  }

  /** Internal only: a coordinator must retain its session and current epoch. */
  async assertNearbySession(epoch: string, sessionId: string): Promise<void> {
    return this.runExclusive(async () => {
      await this.assertLocalTransferSession(sessionId);
      const { envelope, key, session } = await this.unlockedContext();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      if (state.nearbyPreferences?.epoch !== epoch || !state.providers.some(provider => provider.id === state.nearbyPreferences?.localProviderId && ['local', 'mdbx2'].includes(provider.kind) && provider.enabled)) {
        const { NearbyPreferencesError } = await import('../nearby/preferences');
        throw new NearbyPreferencesError('stale-session');
      }
    });
  }

  async nearbySessionPreferences(sessionId: string, assertActive?: () => void): Promise<import('../nearby/preferences').NearbyPreferences> {
    return this.runExclusive(async () => {
      const assertSession = async () => { assertActive?.(); await this.assertLocalTransferSession(sessionId); assertActive?.(); };
      await assertSession();
      const { state, envelope, key } = await this.mutableContext();
      const { readNearbyPreferences, createNearbyPreferences, NearbyPreferencesError } = await import('../nearby/preferences');
      let preferences = readNearbyPreferences(state.nearbyPreferences);
      if (!preferences) {
        const locals = state.providers.filter(provider => provider.kind === 'local' && provider.enabled);
        if (locals.length !== 1) throw new NearbyPreferencesError('local-provider-required');
        preferences = createNearbyPreferences(locals[0]); state.nearbyPreferences = preferences;
        await this.persist(state, key, envelope.kdf, false, false, assertSession);
      } else if (!state.providers.some(provider => provider.id === preferences!.localProviderId && ['local', 'mdbx2'].includes(provider.kind) && provider.enabled)) {
        throw new NearbyPreferencesError('local-provider-required');
      }
      await assertSession();
      return structuredClone(preferences);
    });
  }

  async nearbyReceiveState(sessionId: string, input?: { epoch: string; next?: import('../nearby/receive-state').NearbyReceiveState }, assertActive?: () => void): Promise<import('../nearby/receive-state').NearbyReceiveState | undefined> {
    const change = input && structuredClone(input);
    return this.runExclusive(async () => {
      const active = async () => { assertActive?.(); await this.assertLocalTransferSession(sessionId); assertActive?.(); };
      await active();
      const { state, envelope, key } = await this.mutableContext(true);
      const preferences = state.nearbyPreferences;
      if (!preferences || change && change.epoch !== preferences.epoch) throw new Error('Nearby receive session changed');
      const { readNearbyReceiveStates } = await import('../nearby/receive-state');
      const rows = readNearbyReceiveStates(state.nearbyReceiveStates);
      if (!change) {
        await active();
        return rows.find(row => row.replicaStorageId === preferences.replicaStorageId);
      }
      if (change.next && (change.next.replicaStorageId !== preferences.replicaStorageId || change.next.providerId !== preferences.localProviderId))
        throw new Error('Nearby receive binding changed');
      state.nearbyReceiveStates = readNearbyReceiveStates([...rows.filter(row => row.replicaStorageId !== preferences.replicaStorageId), ...(change.next ? [change.next] : [])]);
      await this.persist(state, key, envelope.kdf, false, false, active);
      return change.next;
    });
  }

  async updateNearbyPreferences(change: import('../nearby/preferences').NearbyPreferencesChange, expectedEpoch: string, sessionId: string, assertActive?: () => void): Promise<import('../nearby/preferences').NearbyPreferencesView> {
    const input = structuredClone(change);
    return this.runExclusive(async () => {
      const assertSession = async () => { assertActive?.(); await this.assertLocalTransferSession(sessionId); assertActive?.(); };
      await assertSession();
      const { state, envelope, key } = await this.mutableContext();
      const { readNearbyPreferences, changeNearbyPreferences, nearbyPreferencesView, NearbyPreferencesError } = await import('../nearby/preferences');
      const previous = readNearbyPreferences(state.nearbyPreferences);
      if (!previous) throw new NearbyPreferencesError('not-initialized');
      if (!state.providers.some(provider => provider.id === previous.localProviderId && ['local', 'mdbx2'].includes(provider.kind) && provider.enabled)) throw new NearbyPreferencesError('local-provider-required');
      // A native write intent may already be applying under its original selection.
      // Complete that explicit recovery before accepting a different policy.
      if (input.kind === 'preferences' && input.categories !== undefined && state.nearbyNativeJournal?.intent)
        throw new NearbyPreferencesError('selection-recovery');
      if (input.kind === 'source') {
        if (state.nearbyReceiveStates?.some(row => row.replicaStorageId === previous.replicaStorageId)) throw new NearbyPreferencesError('recovery-required');
        if (state.nearbyNativeJournal?.intent) throw new NearbyPreferencesError('recovery-required');
        if (!state.providers.some(p => p.id === input.providerId && p.enabled && ['local', 'mdbx2'].includes(p.kind))) throw new NearbyPreferencesError('source-unavailable');
      }
      const preferences = changeNearbyPreferences(previous, input, expectedEpoch);
      if (preferences.replicaStorageId !== previous.replicaStorageId) {
        delete state.nearbyNativeJournal;
        const { invalidateNearbyReplayForRestore, readNearbyRetainedLocals } = await import('../nearby/local-adoption');
        // A new replica has no bindings for the old retained local ids.
        const orphans = new Set(readNearbyRetainedLocals(state.nearbyRetainedLocals).map(id => id.slice('local:'.length)));
        delete state.nearbyRetainedLocals;
        if (orphans.size) state.localItemAttachments = (state.localItemAttachments ?? []).filter(file => !orphans.has(file.itemId));
        invalidateNearbyReplayForRestore(state);
      }
      state.nearbyPreferences = preferences;
      await this.persist(state, key, envelope.kdf, false, false, assertSession);
      return nearbyPreferencesView(preferences);
    });
  }

  /** Internal nearby coordinator only; no runtime command accepts these records. */
  async readNearbyNativeJournal(sessionId: string): Promise<import('../nearby/native-journal').NearbyNativeJournal | undefined> {
    return this.runExclusive(async () => {
      await this.assertLocalTransferSession(sessionId);
      const { state } = await this.mutableContext();
      const { readNearbyNativeJournal } = await import('../nearby/native-journal');
      const result = readNearbyNativeJournal(state.nearbyNativeJournal);
      await this.assertLocalTransferSession(sessionId); return result;
    });
  }

  async stageNearbyNativeIntent(intent: import('../nearby/native-journal').NearbyNativeIntent, epoch: string, sessionId: string, assertActive: () => void): Promise<void> {
    const input = structuredClone(intent);
    return this.runExclusive(async () => {
      const check = async () => { assertActive(); await this.assertLocalTransferSession(sessionId); assertActive(); };
      await check(); const { state, envelope, key } = await this.mutableContext();
      const { readNearbyNativeJournal } = await import('../nearby/native-journal');
      const p = state.nearbyPreferences;
      if (!p || p.epoch !== epoch || p.replicaStorageId !== input.replicaStorageId || p.localProviderId !== input.providerId) throw new Error('Nearby source changed');
      const old = readNearbyNativeJournal(state.nearbyNativeJournal);
      if (old && (old.replicaStorageId !== input.replicaStorageId || old.providerId !== input.providerId || old.vaultId !== input.vaultId)) throw new Error('Nearby journal binding changed');
      if (old?.intent && JSON.stringify(old.intent) !== JSON.stringify(input)) throw new Error('Nearby recovery required');
      state.nearbyNativeJournal = readNearbyNativeJournal({ version: 1, providerId: input.providerId, replicaStorageId: input.replicaStorageId,
        vaultId: input.vaultId, intent: input, acknowledgements: old?.acknowledgements ?? [] });
      await this.persist(state, key, envelope.kdf, false, false, check);
    });
  }

  async advanceNearbyNativeIntent(operationId: string, commitId: string, sessionId: string, assertActive: () => void): Promise<import('../nearby/native-journal').NearbyNativeIntent> {
    return this.runExclusive(async () => {
      const check = async () => { assertActive(); await this.assertLocalTransferSession(sessionId); assertActive(); };
      await check(); const { state, envelope, key } = await this.mutableContext();
      const { readNearbyNativeJournal, advanceNearbyNativeIntent } = await import('../nearby/native-journal');
      const journal = readNearbyNativeJournal(state.nearbyNativeJournal);
      if (!journal?.intent || journal.intent.operationId !== operationId) throw new Error('Nearby intent missing');
      journal.intent = await advanceNearbyNativeIntent(journal.intent, commitId);
      state.nearbyNativeJournal = readNearbyNativeJournal(journal);
      await this.persist(state, key, envelope.kdf, false, false, check);
      return structuredClone(journal.intent);
    });
  }

  /** Internal approved recovery only; the manager never supplies this proof. */
  async approveNearbyNativeContinuation(operationId: string, previousRevision: string, proof: import('../nearby/native-recovery-review').NearbyRecoveryProof,
    epoch: string, sessionId: string, assertActive: () => void): Promise<import('../nearby/native-journal').NearbyNativeIntent> {
    const input = structuredClone(proof);
    return this.runExclusive(async () => {
      const check = async () => { assertActive(); await this.assertLocalTransferSession(sessionId); assertActive(); };
      await check(); const { state, envelope, key } = await this.mutableContext();
      const { readNearbyNativeJournal, approveNearbyNativeContinuation } = await import('../nearby/native-journal');
      const { invalidNearby } = await import('../nearby/wire-shape');
      const journal = readNearbyNativeJournal(state.nearbyNativeJournal), p = state.nearbyPreferences;
      if (!journal?.intent || journal.intent.operationId !== operationId || journal.intent.write.writeRevision.revisionSha256 !== previousRevision
        || !p || p.epoch !== epoch || p.localProviderId !== journal.providerId || p.replicaStorageId !== journal.replicaStorageId) return invalidNearby('native-recovery-changed');
      journal.intent = await approveNearbyNativeContinuation(journal.intent, input); await check();
      state.nearbyNativeJournal = readNearbyNativeJournal(journal);
      await this.persist(state, key, envelope.kdf, false, false, check);
      return structuredClone(journal.intent);
    });
  }

  async finishNearbyNativeIntent(operationId: string, sessionId: string, assertActive: () => void, stale = false): Promise<void> {
    return this.runExclusive(async () => {
      const check = async () => { assertActive(); await this.assertLocalTransferSession(sessionId); assertActive(); };
      await check(); const { state, envelope, key } = await this.mutableContext();
      const { readNearbyNativeJournal } = await import('../nearby/native-journal');
      const journal = readNearbyNativeJournal(state.nearbyNativeJournal);
      if (!journal?.intent || journal.intent.operationId !== operationId) throw new Error('Nearby intent missing');
      if (stale && journal.intent.sequence?.completedSteps) {
        journal.intent.sequence.conflict = true;
        state.nearbyNativeJournal = readNearbyNativeJournal(journal);
        await this.persist(state, key, envelope.kdf, false, false, check);
        const { invalidNearby } = await import('../nearby/wire-shape');
        invalidNearby('native-sequence-conflict');
      }
      if (!stale && journal.intent.sequence?.remaining.length) throw new Error('Nearby sequence incomplete');
      if (!stale) {
        const map = new Map(journal.acknowledgements.map(a => [a.recordId, a]));
        for (const a of journal.intent.acknowledgements) map.set(a.recordId, a);
        journal.acknowledgements = [...map.values()];
      }
      delete journal.intent; state.nearbyNativeJournal = readNearbyNativeJournal(journal);
      await this.persist(state, key, envelope.kdf, false, false, check);
    });
  }

  /** Internal nearby coordinator only; no runtime command accepts these records. */
  async nearbyLocalSnapshotHash(): Promise<string> {
    const { nearbyLocalSourceHash } = await import('../nearby/local-adoption');
    return this.runExclusive(async () => {
      const { envelope, key, session } = await this.unlockedContext();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      const digest = this.nearbyHashes.get(state) ?? await nearbyLocalSourceHash(state);
      await this.assertSessionCurrent(session);
      this.nearbyHashes.set(state, digest);
      return digest;
    });
  }

  async captureNearbyLocalRecords(): Promise<import('../nearby/local-adoption').NearbyLocalSnapshot> {
    const { captureNearbyLocalSnapshot } = await import('../nearby/local-adoption');
    const { state, session } = await this.runExclusive(async () => {
      const { envelope, key, session } = await this.unlockedContext();
      return { state: await this.readDecodedSnapshot(envelope, key, session), session };
    });
    const snapshot = await captureNearbyLocalSnapshot(structuredClone(state));
    await this.assertSessionCurrent(session);
    this.nearbyHashes.set(state, snapshot.sourceHash);
    return snapshot;
  }

  async adoptNearbyLocalRecords(input: import('../nearby/local-adoption').NearbyLocalBatch, sessionId: string): Promise<import('../nearby/local-adoption').NearbyLocalAcknowledgement[]> {
    return (await this.adoptNearbyLocalTransaction(input, sessionId)).acknowledgements;
  }

  async nearbySavedAcknowledgements(records: readonly import('../nearby/local-adoption').NearbyIncomingRecord[], sessionId: string): Promise<import('../nearby/local-adoption').NearbyLocalAcknowledgement[]> {
    const input = structuredClone(records);
    return this.runExclusive(async () => {
      await this.assertLocalTransferSession(sessionId);
      const { envelope, key, session } = await this.unlockedContext();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      const { nearbySavedAcknowledgements } = await import('../nearby/local-adoption');
      const result = await nearbySavedAcknowledgements(state, input);
      await this.assertLocalTransferSession(sessionId);
      return result;
    });
  }

  /** Empty Android tombstones carry no project field. Recover only grouping
   * identities from the authenticated local binding before batching deletions. */
  async nearbyPendingPasswordGroups(records: readonly import('../nearby/local-adoption').NearbyIncomingRecord[], sessionId: string): Promise<Array<[string, string]>> {
    const input = records.filter(row => row.deleted).map(row => ({ id: row.id, localId: row.localId }));
    return this.runExclusive(async () => {
      await this.assertLocalTransferSession(sessionId);
      const { envelope, key, session } = await this.unlockedContext();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      const { readNearbyLocalReceipts } = await import('../nearby/local-adoption');
      const receipts = new Map(readNearbyLocalReceipts(state.nearbyLocalReceipts).map(row => [row.recordId, row.itemId]));
      const items = new Map(state.items.map(item => [item.id, item]));
      const result: Array<[string, string]> = [];
      for (const row of input) {
        const id = row.localId?.startsWith('local:') ? row.localId.slice(6) : receipts.get(row.id);
        const item = id && items.get(id);
        if (item && item.kind === 'login' && item.passwordGroupId && isLocalTransferItem(item, state.providers)) result.push([row.id, item.passwordGroupId]);
      }
      await this.assertLocalTransferSession(sessionId); return result;
    });
  }

  async adoptNearbyLocalTransaction(input: import('../nearby/local-adoption').NearbyLocalBatch, sessionId: string, assertActive?: () => void): Promise<{ acknowledgements: import('../nearby/local-adoption').NearbyLocalAcknowledgement[]; sourceHash: string }> {
    const batch = structuredClone(input);
    return this.runExclusive(async () => {
      const assertSession = async () => { assertActive?.(); await this.assertLocalTransferSession(sessionId); assertActive?.(); };
      await assertSession();
      const { state, envelope, key } = await this.mutableContext();
      const { applyNearbyLocalBatch, nearbyLocalSourceHash } = await import('../nearby/local-adoption');
      const result = await applyNearbyLocalBatch(state, batch, new Date(this.now()).toISOString());
      if (result.changed) await this.persist(result.state, key, envelope.kdf, false, false, assertSession);
      else await assertSession();
      return { acknowledgements: structuredClone(result.acknowledgements), sourceHash: await nearbyLocalSourceHash(result.state) };
    });
  }

  /**
   * Ceremony reads do not need unrelated passwords, source envelopes or journals.
   * Providers still carry their full config (credentials included) for background
   * passkey use only; never forward them to UI or web (use publicProviderAccount).
   */
  async readPasskeyContext(): Promise<{ items: PasskeyItem[]; providers: ProviderAccount[]; settings: VaultState['settings'] }> {
    return this.readProjection(state => ({ items: state.items.filter((item): item is PasskeyItem => item.kind === 'passkey'), providers: state.providers, settings: state.settings }));
  }

  private async readProjection<T>(select: (state: VaultState) => T, activity = false): Promise<T> {
    return this.runExclusive(async () => {
    const { envelope, key, session } = await this.unlockedContext();
    const state = await this.readDecodedSnapshot(envelope, key, session);
    if (activity) await this.touchSession(state.settings.autoLockMinutes);
    // Callers may edit their copy before staging a mutation. Never expose the cache.
    return structuredClone(select(state));
    });
  }

  /** Only explicit user interaction renews inactivity expiry; background reads do not. */
  async recordUserActivity(): Promise<void> {
    return this.runExclusive(async () => {
      const session = await this.sessions.read();
      if (!session || session.expiresAt <= this.now()) return;
      const lifetime = session.expiresAt - session.lastActivityAt;
      const now = this.now();
      await this.sessions.write({ ...session, lastActivityAt: now, expiresAt: now + lifetime });
    });
  }

  async getAutofillSitePolicy(): Promise<AutofillSitePolicy> {
    return this.readProjection(state => ({ blockedHosts: state.settings.autofillBlockedHosts, saveBlockedHosts: state.settings.saveBlockedHosts }));
  }

  async getPasskeyPrfCreationEnabled(): Promise<boolean> {
    return this.readProjection(state => state.settings.passkeyPrfCreationEnabled === true);
  }

  async setPasskeyPrfCreationEnabled(enabled: boolean): Promise<boolean> {
    if (typeof enabled !== "boolean") throw new TypeError("Passkey PRF setting must be a boolean");
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      state.settings.passkeyPrfCreationEnabled = enabled;
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
      return enabled;
    });
  }

  async getAutoLockMinutes(): Promise<number> {
    return this.readProjection(state => state.settings.autoLockMinutes);
  }

  async setAutoLockMinutes(minutes: number): Promise<number> {
    if (!validAutoLockMinutes(minutes)) throw new Error('锁定时间必须是 1～1440 分钟的整数。');
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const sessionId = (await this.sessions.read())?.id;
      if (!sessionId) throw new VaultLockedError();
      state.settings.autoLockMinutes = minutes;
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf, false, false, () => this.assertLocalTransferSession(sessionId));
      try {
        await this.touchSession(minutes);
      } catch {
        // A shorter setting is already durable. Never leave the longer old
        // session active if updating its deadline failed, or revive an expired one.
        this.clearDecryptedState();
        if (envelope.kdf.name === 'DEVICE-KEY') await this.deviceKeys.setAutoUnlockSuspended(true);
        await this.sessions.clear();
        throw new VaultLockedError('锁定时间已保存，请重新解锁。');
      }
      return minutes;
    });
  }

  async getHomePreferences(): Promise<HomePreferences> {
    return this.readProjection(state => normalizeHomePreferences(state.settings.home));
  }

  async setHomePreferences(input: Partial<HomePreferences>): Promise<HomePreferences> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const current = normalizeHomePreferences(state.settings.home);
      const preferences = normalizeHomePreferences({ ...current, ...input, managerScopes: {...current.managerScopes,...input.managerScopes} });
      state.settings.home = preferences;
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
      return preferences;
    });
  }

  async setAutofillSitePolicy(input: AutofillSitePolicy): Promise<AutofillSitePolicy> {
    const policy = normalizeSitePolicy(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      state.settings.autofillBlockedHosts = policy.blockedHosts;
      state.settings.saveBlockedHosts = policy.saveBlockedHosts;
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
      return structuredClone(policy);
    });
  }

  async listAutofillBlockedFieldSignatures(): Promise<BlockedFieldSignatureRecord[]> {
    return this.readProjection(state => state.settings.autofillBlockedFieldSignatures);
  }

  async isAutofillFieldSignatureBlocked(signature: string): Promise<boolean> {
    if (!/^[0-9a-f]{64}$/.test(signature)) return false;
    return this.readProjection(state => state.settings.autofillBlockedFieldSignatures.some(record => record.signature === signature));
  }

  async addAutofillBlockedFieldSignature(input: BlockedFieldSignatureRecord): Promise<BlockedFieldSignatureRecord> {
    const record = normalizeBlockedFieldSignature(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      state.settings.autofillBlockedFieldSignatures = addBlockedFieldSignature(state.settings.autofillBlockedFieldSignatures, record);
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
      return structuredClone(record);
    });
  }

  async removeAutofillBlockedFieldSignature(signature: string): Promise<boolean> {
    if (!/^[0-9a-f]{64}$/.test(signature)) throw new Error("字段签名格式无效。");
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const next = state.settings.autofillBlockedFieldSignatures.filter((record) => record.signature !== signature);
      if (next.length === state.settings.autofillBlockedFieldSignatures.length) return false;
      state.settings.autofillBlockedFieldSignatures = next;
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
      return true;
    });
  }

  async prepareProviderMutationReceipts(receipts: ProviderMutationReceipt[]): Promise<void> {
    return this.runExclusive(async () => {
      if (!Array.isArray(receipts) || !receipts.length) return;
      if (receipts.length > 100 || receipts.some((receipt) => !validProviderMutationReceipt(receipt))) {
        throw new Error("密码源持久同步回执无效或超过单批上限。");
      }
      const { state, envelope, key } = await this.mutableContext();
      const providers = new Set(state.providers.map((provider) => provider.id));
      const byKey = new Map(state.providerMutationReceipts.map((receipt) => [providerMutationReceiptKey(receipt), receipt]));
      for (const receipt of receipts) {
        if (!providers.has(receipt.providerId)) throw new Error("持久同步回执引用了不存在的密码源。");
        const keyValue = providerMutationReceiptKey(receipt);
        const existing = byKey.get(keyValue);
        if (existing) {
          if (!sameProviderMutationIntent(existing, receipt)) throw new Error("密码源操作标识已用于不同的持久同步意图。");
          continue;
        }
        byKey.set(keyValue, structuredClone(receipt));
      }
      if (byKey.size > MAX_PROVIDER_MUTATION_RECEIPTS) throw new Error("密码源持久同步回执数量超过安全上限。");
      state.providerMutationReceipts = [...byKey.values()];
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf, false, false);
    });
  }

  async markProviderMutationReceiptsAttempted(providerId: string, mutationIds: string[]): Promise<void> {
    return this.runExclusive(async () => {
      const ids = boundedMutationIds(mutationIds);
      if (!ids.size) return;
      const { state, envelope, key } = await this.mutableContext();
      const now = new Date(this.now()).toISOString();
      const found = new Set<string>();
      state.providerMutationReceipts = state.providerMutationReceipts.map((receipt) => {
        if (receipt.providerId !== providerId || !ids.has(receipt.mutationId)) return receipt;
        found.add(receipt.mutationId);
        if (receipt.stage === "committed") return receipt;
        return {
          ...receipt,
          stage: "attempted",
          attemptCount: Math.min(16, receipt.attemptCount + 1),
          attemptedAt: now,
          committedAt: undefined,
          updatedAt: now
        };
      });
      if (found.size !== ids.size) throw new Error("准备中的密码源持久同步回执不存在。");
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf, false, false);
    });
  }

  async commitProviderMutationReceipts(providerId: string, acknowledgements: ProviderAcknowledgedMutation[]): Promise<void> {
    return this.runExclusive(async () => {
      if (!Array.isArray(acknowledgements) || !acknowledgements.length) return;
      if (acknowledgements.length > 100) throw new Error("密码源持久同步确认超过单批上限。");
      const byId = new Map<string, ProviderAcknowledgedMutation>();
      for (const acknowledgement of acknowledgements) {
        if (!acknowledgement?.mutationId || !acknowledgement.itemId || !acknowledgement.remoteId || byId.has(acknowledgement.mutationId)) {
          throw new Error("密码源持久同步确认无效或重复。");
        }
        byId.set(acknowledgement.mutationId, acknowledgement);
      }
      const { state, envelope, key } = await this.mutableContext();
      const now = new Date(this.now()).toISOString();
      const found = new Set<string>();
      state.providerMutationReceipts = state.providerMutationReceipts.map((receipt) => {
        if (receipt.providerId !== providerId || !byId.has(receipt.mutationId)) return receipt;
        const acknowledgement = byId.get(receipt.mutationId)!;
        if (receipt.itemId !== acknowledgement.itemId || receipt.operation !== acknowledgement.operation) {
          throw new Error("密码源持久同步确认与原始意图不一致。");
        }
        found.add(receipt.mutationId);
        return {
          ...receipt,
          stage: "committed",
          remoteId: acknowledgement.remoteId,
          attemptedAt: receipt.attemptedAt || now,
          committedAt: now,
          updatedAt: now
        };
      });
      if (found.size !== byId.size) throw new Error("密码源持久同步确认缺少准备回执。");
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf, false, false);
    });
  }

  async clearProviderMutationReceipts(providerId: string, mutationIds: string[]): Promise<void> {
    return this.runExclusive(async () => {
      const ids = boundedMutationIds(mutationIds);
      if (!ids.size) return;
      const { state, envelope, key } = await this.mutableContext();
      const before = state.providerMutationReceipts.length;
      state.providerMutationReceipts = state.providerMutationReceipts.filter((receipt) => receipt.providerId !== providerId || !ids.has(receipt.mutationId));
      if (state.providerMutationReceipts.length === before) return;
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf, false, false);
    });
  }

  async itemSnapshot(since?: string): Promise<ItemSnapshot> {
    return this.readProjection(state => {
      const lockedIds = state.settings.lockedAutofillItemIds || [];
      const leaves = this.recordIndex?.fields.find(field => field.name === 'items' && field.array)?.leaves;
      if (typeof since !== 'string' || !leaves || leaves.length !== state.items.length) {
        return { items: state.items, lockedAutofillIds: lockedIds };
      }
      this.snapshotReader ??= createSnapshotReader();
      return this.snapshotReader(state.items, leaves, since, lockedIds);
    });
  }

  async listItems(): Promise<VaultItem[]> {
    return this.readProjection(state => state.items.filter((item) => !item.deletedAt && !item.archivedAt));
  }

  readCredentialSaveContext(pageUrl?: string) {
    return this.readProjection(state => ({
      items: pageUrl ? (this.loginIndex ??= createLoginIndex(state.items)).site(pageUrl) : [],
      providers: state.providers.map(({ id, kind, name, enabled }) => ({ id, kind, name, enabled })),
      defaultProviderId: state.settings.defaultProviderId
    }));
  }

  async listLoginSummaries(query?: LoginSummaryQuery) {
    const normalized = query === undefined ? undefined : normalizeLoginSummaryQuery(query);
    return this.readProjection(state => (this.loginIndex ??= createLoginIndex(state.items)).select(
      normalized?.excludeMatchingUrl && isAutofillBlocked(normalized.excludeMatchingUrl, {
        blockedHosts: state.settings.autofillBlockedHosts, saveBlockedHosts: state.settings.saveBlockedHosts
      }) ? { ...normalized, excludeMatchingUrl: undefined } : normalized));
  }

  async listLockedAutofillItemIds(): Promise<string[]> {
    return this.readProjection(state => state.settings.lockedAutofillItemIds || []);
  }

  async setLockedAutofill(itemId: string, enabled: boolean): Promise<void> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      this.updateLockedAutofillGrant(state, itemId, enabled);
      await this.persist(state, key, envelope.kdf, enabled);
    });
  }

  /** Background-only projection; the runtime exposes summaries and explicit fills. */
  async readAutofillContext(selectedItemId?: string): Promise<AutofillContext> {
    return this.runExclusive(() => this.readAutofillContextInside(selectedItemId));
  }

  /** Session and policy snapshot for external credentials, without copying vault items. */
  readAutofillPolicyContext(): Promise<AutofillContext> {
    return this.runExclusive(() => this.readAutofillContextInside(undefined, undefined, false));
  }

  readSiteLogins(pageUrl: string) {
    return this.runExclusive(() => this.readAutofillContextInside(undefined, pageUrl));
  }

  private async readAutofillContextInside(selectedItemId?: string, pageUrl?: string, includeItems = true): Promise<AutofillContext> {
    // Match inside the vault snapshot before cloning. Group numbering still
    // uses the full active vault and locked reads use only the granted cache.
    const selectItems = (items: VaultItem[]) => !includeItems ? [] : pageUrl === undefined
      ? autofillContextItems(items, selectedItemId)
      : matchingLogins(items.filter(isLoginItem), pageUrl);
    const envelope = await this.requireEnvelope();
    // Strings are immutable. Retain encrypted bytes without serializing the
    // entire vault twice per fill; copy mutable metadata for the final recheck.
    const envelopeVersion = { ...envelope, kdf: { ...envelope.kdf } };
    const session = await this.sessions.read();
    if (session && session.expiresAt > this.now()) {
      const state = await this.readDecodedSnapshot(envelope, await importVaultKey(session.rawKey), session);
      const index = includeItems && selectedItemId === undefined ? (this.loginIndex ??= createLoginIndex(state.items)) : undefined;
      const items = index && pageUrl !== undefined ? index.site(pageUrl) : selectItems(state.items);
      const identities = index?.identities ?? {};
      // Selected reads already include the bound authenticator. Site reads use the full-vault index.
      const totpLoginIds = index
        ? new Set(items.filter(item => isLoginItem(item) && index.hasTotp(item.id)).map(item => item.id))
        : loginIdsWithOtp(items);
      return {
        locked: false, envelopeVersion, sessionId: session.id, selectedItemId, items: includeItems ? structuredClone(items) : items,
        credentialIdentities: includeItems ? structuredClone(pageUrl === undefined ? identities : Object.fromEntries(
          items.filter(item => Object.prototype.hasOwnProperty.call(identities, item.id)).map(item => [item.id, identities[item.id]]))) : {},
        totpLoginIds,
        allowedIds: includeItems ? [...(state.settings.lockedAutofillItemIds || [])] : [], blockedHosts: [...state.settings.autofillBlockedHosts],
        blockedFieldSignatures: state.settings.autofillBlockedFieldSignatures.map((record) => record.signature)
      };
    }
    this.clearDecryptedState();
    const cached = await this.lockedAutofill.read(envelope);
    return { locked: true, envelopeVersion, items: selectItems(cached?.logins || []), credentialIdentities: selectedItemId === undefined ? cached?.credentialIdentities || {} : {}, totpLoginIds: new Set(), allowedIds: cached?.logins.map((item) => item.id) || [], blockedHosts: cached?.blockedHosts || [], blockedFieldSignatures: cached?.blockedFieldSignatures || [] };
  }

  /** Project only suggestion summaries in one read. The callback uses local matching and
   * the device preference; no page request or credential delivery runs under this lock. */
  readInlineSuggestions(pageUrl: string, project: (context: AutofillContext) => Promise<import('../autofill/inline-contract').InlineAutofillResult>) {
    return this.runExclusive(async () => {
      const context = await this.readAutofillContextInside(undefined, pageUrl);
      const result = await project(context);
      await this.assertAutofillContextCurrent(context);
      return result;
    });
  }

  private async assertAutofillContextCurrent(context: AutofillContext, selectedItemId?: string): Promise<void> {
    const denied = () => new Error("填写权限或密码库已变化，请重新打开 Monica 后再填充。");
    const envelope = await this.requireEnvelope();
    const session = await this.sessions.read();
    const locked = !session || session.expiresAt <= this.now();
    if (locked !== context.locked || !locked && context.sessionId !== session?.id) throw denied();
    if (sameVaultEnvelope(envelope, context.envelopeVersion)) return;
    // Only the user's specific inline choice can survive an unrelated commit.
    // Never retry a delivery, a locked grant, or a choice from another unlock.
    if (!selectedItemId || selectedItemId !== context.selectedItemId || locked || !session?.id
      || context.items[0]?.id !== selectedItemId || JSON.stringify(envelope.kdf) !== JSON.stringify(context.envelopeVersion.kdf)) throw denied();
    const current = await this.readAutofillContextInside(selectedItemId);
    if (current.locked || current.sessionId !== context.sessionId
      || JSON.stringify(current.items) !== JSON.stringify(context.items)
      || JSON.stringify(current.allowedIds) !== JSON.stringify(context.allowedIds)
      || JSON.stringify(current.blockedHosts) !== JSON.stringify(context.blockedHosts)
      || JSON.stringify(current.blockedFieldSignatures) !== JSON.stringify(context.blockedFieldSignatures)) throw denied();
    // Recheck the live session and storage after the fresh read, without another fallback.
    await this.assertAutofillContextCurrent(current);
  }

  /** Recheck after asynchronous page inspection and OTP generation, immediately before dispatch. */
  async dispatchAutofill<T>(context: AutofillContext, dispatch: () => Promise<T>, selectedItemId?: string): Promise<T> {
    const { result } = await this.runExclusive(async () => {
      await this.assertAutofillContextCurrent(context, selectedItemId);
      // Start delivery while authorized, but never hold the vault lock while awaiting a page.
      return { result: dispatch() };
    });
    return result;
  }

  async listArchivedItems(): Promise<VaultItem[]> {
    return this.readProjection(state => state.items.filter((item) => !item.deletedAt && Boolean(item.archivedAt)));
  }

  async listDeletedItems(): Promise<VaultItem[]> {
    return this.readProjection(state => state.items.filter((item) => Boolean(item.deletedAt)));
  }

  async getItem(itemId: string): Promise<VaultItem | undefined> {
    return this.runExclusive(async () => {
      const { state, key, envelope } = await this.mutableContext();
      if (readMdbx2LocalWrites(state.mdbx2LocalWrites).some(row => row.phase !== 'reviewed' && localWriteItemIds(row).has(itemId)))
        throw new Mdbx2LocalWritePendingError();
      const item = state.items.find(row => row.id === itemId && !row.deletedAt);
      if (!item || !this.mdbx2LocalWriter) return item && structuredClone(item);
      const accounts = item.providerRefs.map(ref => state.providers.find(account => account.id === ref.providerId))
        .filter((account): account is ProviderAccount => account?.kind === 'mdbx2');
      if (!accounts.length) return structuredClone(item);
      if (state.mutationQueue.some(row => row.itemId === itemId && accounts.some(account => account.id === row.providerId)))
        throw new Mdbx2LocalWritePendingError();
      const sessionId = this.mutationBase.get(key)!.session.id!;
      const observed: VaultItem[] = [];
      for (const account of accounts) {
        if (!account.enabled) throw new Error('MDBX 密码源已停用。');
        observed.push(await this.mdbx2LocalWriter.read(account, item));
        await this.assertLocalTransferSession(sessionId);
      }
      // Multiple native bindings have no implicit primary. They must all still
      // match their acknowledged heads before exposing the combined projection.
      if (accounts.length > 1) {
        if (observed.some((current, i) => current.providerRefs.find(ref => ref.providerId === accounts[i].id)?.revision
          !== item.providerRefs.find(ref => ref.providerId === accounts[i].id)?.revision))
          throw new Error('关联的 MDBX 来源已变化，请先同步并处理来源冲突。');
        return structuredClone(item);
      }
      const current = observed[0];
      if (JSON.stringify(current) !== JSON.stringify(item)) {
        state.items = state.items.map(row => row.id === itemId ? current : row);
        await this.persist(state, key, envelope.kdf, false, false, () => this.assertLocalTransferSession(sessionId));
      }
      return structuredClone(current);
    });
  }

  async listProviders(): Promise<ProviderAccount[]> {
    return this.readProjection(state => state.providers.map(publicProviderAccount));
  }

  /** Background routing only; no I/O, keys or records leave this projection. */
  cachedMdbx2HandleBackend(handle: string, role: Mdbx2HandleRole) {
    return mdbx2AccountHandleBackend(this.decodedSnapshot?.state.providers || [], handle, role);
  }

  /**
   * Returns the full provider config (webDavPassword, databasePassword, accessToken and
   * similar credentials included) for background internals only — background sync and
   * native writers depend on it. Never forward this to UI or web surfaces; they must
   * read through listProviders/publicProviderAccount.
   */
  async getProvider(providerId: string): Promise<ProviderAccount | undefined> {
    const provider = await this.readProjection(state => state.providers.find(candidate => candidate.id === providerId)
      || (providerId === 'local' && state.providers.filter(row => row.kind === 'local').length === 1 ? state.providers.find(row => row.kind === 'local') : undefined));
    return provider ? providerWithRedactedLastError(provider) : undefined;
  }

  /** Ordinary native writers must call this while holding the provider queue. */
  async assertNoBitwardenMdbxMove(providerId: string): Promise<void> {
    await this.readProjection(state => {
      if (readMdbx2LocalWrites(state.mdbx2LocalWrites).some(row => row.phase !== 'reviewed' && row.groups.some(group => group.account.id === providerId)))
        throw new Mdbx2LocalWritePendingError();
      const account = state.providers.find(row => row.id === providerId);
      if (readBitwardenBatches(state.bitwardenBatchTransfers).some(batch => batch.status === 'writing'
        && batch.mdbxMoves?.some(group => group.account.id === providerId || account?.kind === 'mdbx2'
          && (account.config.vaultHandle === group.account.config.vaultHandle || account.config.nativeVaultId === group.vaultId))))
        throw new Error('此 MDBX 来源还有待恢复的 Bitwarden 移动，请先恢复后再修改或同步。');
    });
  }

  async assertNoNearbyNativeSequence(providerId: string): Promise<void> {
    await this.readProjection(state => {
      const intent = state.nearbyNativeJournal?.intent;
      if (!intent?.sequence) return;
      const account = state.providers.find(p => p.id === providerId), source = state.providers.find(p => p.id === intent.providerId);
      if (providerId === intent.providerId || account?.kind === 'mdbx2' && source?.kind === 'mdbx2'
        && (account.config.vaultHandle === source.config.vaultHandle || account.config.nativeVaultId === intent.vaultId))
        throw new Error('此 MDBX 还有待恢复的 Wi-Fi 接收，请先完成恢复后再修改或云同步。');
    });
  }

  async assertNoBitwardenKeePassMove(providerId: string): Promise<void> {
    await this.readProjection(state => {
      const account = state.providers.find(row => row.id === providerId);
      if (account && readBitwardenBatches(state.bitwardenBatchTransfers).some(batch => batch.status === 'writing'
        && batch.keepassMoves?.some(group => sameKeePassMoveFile(account, group.account))))
        throw new Error('此 KeePass 来源还有待恢复的 Bitwarden 移动，请先恢复后再修改或同步。');
    });
  }

  async upsertProvider(provider: ProviderAccount, activity = true, expectedProvider?: ProviderAccount,
    guard?: { sessionId: string; oneDriveReauthorization?: boolean }): Promise<ProviderAccount> {
    return this.runExclusive(async () => {
    const { state, envelope, key } = await this.mutableContext();
    if (guard && (await this.sessions.read())?.id !== guard.sessionId) throw new VaultLockedError();
    const currentProvider = state.providers.find(candidate => candidate.id === provider.id);
    if (provider.kind === 'mdbx2') {
      const backend = mdbx2AccountBackend(provider);
      if (currentProvider?.kind === 'mdbx2' && currentProvider.config.vaultHandle === provider.config.vaultHandle
        && mdbx2AccountBackend(currentProvider) !== backend) throw new Error('已有 MDBX 密码库不能切换存储位置，请另行导入副本。');
    }
    if (expectedProvider && (!currentProvider || !sameProviderBinding(expectedProvider, currentProvider))) throw new Error("同步期间密码源配置已变化，请重新同步。");
    // A KDBX sync snapshot predates an OAuth refresh. Keep the independently
    // persisted connection when applying unrelated working-copy metadata.
    if (guard?.oneDriveReauthorization) {
      const current = parseOneDriveConnection(currentProvider?.config.oneDriveConnection);
      const incoming = parseOneDriveConnection(provider.config.oneDriveConnection);
      if (provider.kind !== "keepass" || provider.config.sourceMode !== "onedrive" || !current || !incoming || !matchesBinding(incoming, oneDriveConnectionBinding(current)) ||
        provider.config.oneDriveDriveId !== currentProvider?.config.oneDriveDriveId || provider.config.oneDriveItemId !== currentProvider?.config.oneDriveItemId) {
        throw new Error("OneDrive 登录账号或数据库已变化，请新增密码源。");
      }
    }
    if (expectedProvider && currentProvider && provider.kind === "keepass" && provider.config.sourceMode === "onedrive" && !guard?.oneDriveReauthorization) {
      const current = parseOneDriveConnection(currentProvider.config.oneDriveConnection);
      const incoming = parseOneDriveConnection(provider.config.oneDriveConnection);
      // Changing the KDBX password must not revert an OAuth refresh that happened
      // while opening the file. Database credentials are a separate identity.
      if (current && incoming && matchesBinding(incoming, oneDriveConnectionBinding(current)) &&
        provider.config.oneDriveDriveId === currentProvider.config.oneDriveDriveId && provider.config.oneDriveItemId === currentProvider.config.oneDriveItemId) {
        provider = { ...provider, config: { ...provider.config, oneDriveConnection: currentProvider.config.oneDriveConnection } };
      }
    }
    if (!activity && currentProvider) provider = { ...provider, name: currentProvider.name, enabled: currentProvider.enabled, isDefaultSaveTarget: currentProvider.isDefaultSaveTarget };
    const exists = state.providers.some((candidate) => candidate.id === provider.id);
    state.providers = exists ? state.providers.map((candidate) => (candidate.id === provider.id ? provider : candidate)) : [...state.providers, provider];
    if (provider.isDefaultSaveTarget) {
      state.providers = state.providers.map((candidate) => ({ ...candidate, isDefaultSaveTarget: candidate.id === provider.id }));
      state.settings.defaultProviderId = provider.id;
    } else if (state.settings.defaultProviderId === provider.id) {
      const local = state.providers.find((candidate) => candidate.kind === "local");
      if (!local) throw new Error("本地密码源不存在。");
      state.providers = state.providers.map((candidate) => ({ ...candidate, isDefaultSaveTarget: candidate.id === local.id }));
      state.settings.defaultProviderId = local.id;
    }
    state.updatedAt = new Date(this.now()).toISOString();
    await this.persist(state, key, envelope.kdf, false, activity);
    return publicProviderAccount(provider);
    });
  }

  async rotateOneDriveTokens(providerId: string, previous: OneDriveConnection, tokens: OneDriveTokens, signal?: AbortSignal): Promise<void> {
    const expected = parseOneDriveConnection(previous);
    if (!expected || !validOneDriveTokens(tokens)) throw new Error("OneDrive 登录凭据无效，请重新登录。");
    const replacement = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt: tokens.expiresAt, scope: tokens.scope };
    return this.runExclusive(async () => {
      signal?.throwIfAborted();
      const { state, envelope, key } = await this.mutableContext();
      const provider = state.providers.find(candidate => candidate.id === providerId);
      const current = parseOneDriveConnection(provider?.config.oneDriveConnection);
      if (provider?.kind !== "keepass" || !provider.enabled || provider.config.sourceMode !== "onedrive" || !current || !matchesBinding(current, oneDriveConnectionBinding(expected)) ||
        current.tokens.accessToken !== expected.tokens.accessToken || current.tokens.refreshToken !== expected.tokens.refreshToken ||
        current.tokens.expiresAt !== expected.tokens.expiresAt || current.tokens.scope !== expected.tokens.scope) {
        throw new Error("OneDrive 登录会话已变化，请重新同步。");
      }
      provider.config = { ...provider.config, oneDriveConnection: { ...current, tokens: replacement } };
      state.updatedAt = new Date(this.now()).toISOString();
      signal?.throwIfAborted();
      await this.persist(state, key, envelope.kdf, false, false);
    });
  }

  async removeProvider(providerId: string): Promise<void> {
    return this.runExclusive(async () => {
    const { state, envelope, key } = await this.mutableContext();
    const provider = state.providers.find((candidate) => candidate.id === providerId);
    if (!provider || provider.kind === "local") throw new Error("本地密码源不能删除。");
    state.providers = state.providers.filter((candidate) => candidate.id !== providerId);
    state.sourceRecords = state.sourceRecords.filter((record) => record.providerId !== providerId);
    state.mutationQueue = state.mutationQueue.filter((mutation) => mutation.providerId !== providerId);
    state.providerMutationReceipts = state.providerMutationReceipts.filter((receipt) => receipt.providerId !== providerId);
    state.providerConflicts = state.providerConflicts.filter((conflict) => conflict.providerId !== providerId);
    state.items = state.items.flatMap((item): VaultItem[] => {
      if (!item.providerRefs.some((reference) => reference.providerId === providerId)) return [item];
      const providerRefs = item.providerRefs.filter((reference) => reference.providerId !== providerId);
      return providerRefs.length ? [{ ...item, providerRefs } as VaultItem] : [];
    });
    if (state.settings.defaultProviderId === providerId) {
      const local = state.providers.find((candidate) => candidate.kind === "local");
      if (!local) throw new Error("本地密码源不存在。");
      state.providers = state.providers.map((candidate) => ({ ...candidate, isDefaultSaveTarget: candidate.id === local.id }));
      state.settings.defaultProviderId = local.id;
    }
    state.updatedAt = new Date(this.now()).toISOString();
    await this.persist(state, key, envelope.kdf);
    });
  }

  async applyProviderSync(...args: Parameters<SecureVaultService['applyProviderSyncInside']>): Promise<{ conflicts: number }> {
    return this.runExclusive(() => this.applyProviderSyncInside(...args));
  }

  private async applyProviderSyncInside(
    providerId: string,
    items: VaultItem[],
    accountPatch?: Partial<ProviderAccount>,
    conflicts: ProviderConflictInput[] = [],
    sourceRecords?: ProviderSourceRecord[],
    syncSnapshot?: VaultItem[],
    acknowledgedMutations: ProviderAcknowledgedMutation[] = [],
    requestedMutations: ProviderRequestedMutation[] = [],
    adoptRemoteRemovals = false,
    deferredMutationIds: string[] = [],
    guard: ProviderSyncGuard = {}
  ): Promise<{ conflicts: number }> {
    const { state, envelope, key } = await this.mutableContext(!guard.keePassTransfer && !guard.bitwardenBatchTransfer);
    const provider = state.providers.find((candidate) => candidate.id === providerId);
    if (!provider) throw new Error("密码源不存在。");
    if (guard.expectedAccount && !sameProviderBinding(guard.expectedAccount, provider)) throw new Error("同步期间密码源配置已变化，请重新同步。");
    if (guard.bitwardenMetadataProbe) {
      const probe = guard.bitwardenMetadataProbe;
      const existing = state.providerConflicts.filter(row => row.providerId === providerId);
      // A file/folder acknowledgement is not a provider sync. If the clean
      // snapshot no longer applies, leave adoption to the normal coordinator.
      if (provider.kind !== 'bitwarden' || !provider.enabled || !guard.expectedAccount
        || probe.epoch !== this.snapshotEpoch || probe.sessionId !== this.mutationBase.get(key)?.session.id
        || existing.length || state.mutationQueue.some(row => row.providerId === providerId)
        || state.providerMutationReceipts.some(row => row.providerId === providerId)) return { conflicts: existing.length };
    }
    if (readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(row => row.status !== 'completed' && row.sourceProviderId === providerId))
      throw new Error('此密码源还有待恢复的移动，普通同步不能覆盖来源恢复快照。');
    if (readBitwardenBatches(state.bitwardenBatchTransfers).some(row => row.status === 'writing' && row.mdbxMoves?.some(group => group.account.id === providerId)))
      throw new Error('此 MDBX 来源还有待恢复的 Bitwarden 移动，普通同步不能覆盖恢复快照。');
    if (readBitwardenBatches(state.bitwardenBatchTransfers).some(row => row.status === 'writing' && row.keepassMoves?.some(group => sameKeePassMoveFile(provider, group.account))))
      throw new Error('此 KeePass 来源还有待恢复的 Bitwarden 移动，普通同步不能覆盖恢复快照。');
    if (!guard.bitwardenBatchTransfer && readBitwardenBatches(state.bitwardenBatchTransfers).some(row => row.target.id === providerId && row.status === 'writing'))
      throw new Error('Bitwarden 还有未完成的整批传输，请先恢复；普通同步不能提前入库部分副本。');
    const transferJournal = guard.keePassTransfer ? readKeePassTransfers(state.keepassTransfers) : [];
    const transfer = guard.keePassTransfer && transferJournal.find(row => row.request.operationId === guard.keePassTransfer!.operationId);
    const bitwardenBatches = guard.bitwardenBatchTransfer ? readBitwardenBatches(state.bitwardenBatchTransfers) : [];
    const bitwardenBatch = guard.bitwardenBatchTransfer && bitwardenBatches.find(row => row.request.operationId === guard.bitwardenBatchTransfer!.operationId);
    const bitwardenCopies = guard.bitwardenBatchTransfer ? readBitwardenCipherCopies(state.bitwardenCipherCopies) : [];
    let bitwardenMoveSources = new Set<string>();
    if (guard.bitwardenBatchTransfer) {
      await this.assertLocalTransferSession(guard.bitwardenBatchTransfer.sessionId);
      if (!bitwardenBatch || bitwardenBatch.status === 'cancelled' || bitwardenBatch.target.id !== providerId
        || provider.kind !== 'bitwarden' || !provider.enabled || !sameProviderBinding(provider, bitwardenBatch.target))
        throw new Error('Bitwarden 整批传输恢复记录或目标无效。');
      if (bitwardenBatch.status === 'completed') return { conflicts: 0 };
      if (!sourceRecords || !syncSnapshot || conflicts.length || acknowledgedMutations.length || requestedMutations.length)
        throw new Error('Bitwarden 整批入库需要无写入、无冲突的完整回读。');
      const ownerKey = new BitwardenClient().vaultKey(provider.config as BitwardenSessionConfig);
      try { await verifyBitwardenBatchReadback(bitwardenBatch, bitwardenCopies, sourceRecords, items, ownerKey); }
      finally { ownerKey.encKey.fill(0); ownerKey.macKey.fill(0); }
      bitwardenMoveSources = await assertBitwardenBatchMoveCurrent(state, bitwardenBatch, bitwardenCopies);
      if (bitwardenBatchAction(bitwardenBatch) === 'move' && bitwardenBatch.mdbxMoves?.some(group => !group.receipt)) throw new Error('MDBX 来源删除尚未确认，整批移动暂未完成。');
      if (bitwardenBatchAction(bitwardenBatch) === 'move' && bitwardenBatch.keepassMoves?.some(group => !group.publication)) throw new Error('KeePass 来源发布尚未确认，整批移动暂未完成。');
    }
    if (guard.keePassTransfer) {
      if (!transfer || transfer.status === 'cancelled' || transfer.target.id !== providerId) throw new Error('KeePass 传输恢复记录不存在或已取消。');
      keePassTransferResult(transfer, guard.keePassTransfer);
      if (transfer.status === 'completed') return { conflicts: 0 };
      assertKeePassTransferBindings(state, { target: transfer.target, sourceAccounts: [] });
    }
    if (state.providerConflicts.some(row => row.providerId === providerId && row.requiresExplicitResolution))
      throw new Error('恢复保留的数据需要明确解决冲突，普通同步不能覆盖。');
    if (pendingRemovalForProvider(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), providerId))
      throw new Error('密码项目的 Passkey 保留尚未完成，普通同步不能覆盖恢复状态。');
    if (readMdbx2RestoreJournal(state.mdbx2Restores).some(record => record.status === 'prepared' && record.provider.id === providerId)
      || readMdbx2RestoreBatchJournal(state.mdbx2RestoreBatches).some(record => record.status === 'prepared' && record.members[0].provider.id === providerId))
      throw new Error('此密码源还有待确认的恢复操作，请先重试恢复。');
    const detectedAt = new Date(this.now()).toISOString();
    const acknowledgementsById = new Map<string, ProviderAcknowledgedMutation>();
    for (const acknowledgement of acknowledgedMutations) {
      if (!acknowledgement?.mutationId || !acknowledgement.itemId || !acknowledgement.remoteId || acknowledgementsById.has(acknowledgement.mutationId)) {
        throw new Error("密码源同步确认无效或重复。");
      }
      acknowledgementsById.set(acknowledgement.mutationId, acknowledgement);
    }
    if (!Array.isArray(requestedMutations) || requestedMutations.length > 100) {
      throw new Error("密码源请求排队的操作超过单批上限。");
    }
    const requestedByItemId = new Map<string, ProviderRequestedMutation>();
    for (const request of requestedMutations) {
      if (!request?.itemId || (request.operation !== "create" && request.operation !== "update" && request.operation !== "delete") || requestedByItemId.has(request.itemId)) {
        throw new Error("密码源请求排队的操作无效或重复。");
      }
      requestedByItemId.set(request.itemId, structuredClone(request));
    }
    const acknowledgementsByItemId = new Map([...acknowledgementsById.values()].map((acknowledgement) => [acknowledgement.itemId, acknowledgement]));
    if (acknowledgementsByItemId.size !== acknowledgementsById.size) throw new Error("密码源同步确认包含重复项目。");
    const merge = syncSnapshot
      ? mergeProviderSyncItems(providerId, syncSnapshot, state.items, items, acknowledgementsByItemId, adoptRemoteRemovals, new Set(guard.confirmedRemovedItemIds || []))
      : { items, conflicts: [] as ProviderConflictInput[], locallyChangedIds: new Set<string>(), confirmedMutationIds: new Set<string>() };
    const persistedConflicts: ProviderConflict[] = [...conflicts, ...merge.conflicts].slice(0, 500).map((conflict) => ({
      ...structuredClone(conflict),
      id: crypto.randomUUID(),
      providerId,
      detectedAt
    }));
    const globalConflict = persistedConflicts.find((conflict) => conflict.itemId === providerId || !conflict.local && !conflict.remote);
    const hasPasskeys = merge.items.some(item => item.kind === "passkey");
    const previousById = new Map(hasPasskeys ? state.items.map(item => [item.id, item] as const) : []);
    const incomingById = new Map(hasPasskeys ? items.map(item => [item.id, item] as const) : []);
    state.items = merge.items.map(item => {
      if (item.kind !== "passkey") return item;
      const previous = previousById.get(item.id);
      const incoming = incomingById.get(item.id);
      const preserved = previous?.kind === "passkey" ? preservePasskeyCounterHistory(previous, item) : item;
      // History-only observations intentionally do not count as content edits,
      // but must survive even when the content merge keeps the local version.
      return incoming?.kind === "passkey" ? preservePasskeyCounterHistory(incoming, preserved) : preserved;
    });
    const deferredMutations = new Set(deferredMutationIds);
    const consumedAcknowledgements = new Set<string>();
    state.mutationQueue = state.mutationQueue.flatMap((mutation): PendingMutation[] => {
      if (mutation.providerId !== providerId) return [mutation];
      const conflict = globalConflict || persistedConflicts.find((candidate) => candidate.itemId === mutation.itemId);
      // A mutation made after the adapter took its snapshot was not acknowledged
      // by this sync, even if the remote response otherwise looks successful.
      if (conflict) return [{ ...mutation, lastError: conflict.reason }];
      if (deferredMutations.has(mutation.id)) return [mutation];
      const acknowledgement = acknowledgementsById.get(mutation.id);
      if (acknowledgement) {
        if (acknowledgement.itemId !== mutation.itemId || acknowledgement.operation !== mutation.operation) {
          throw new Error("密码源同步确认与排队操作不一致。");
        }
        consumedAcknowledgements.add(mutation.id);
        if (!acknowledgement.followUp && !merge.locallyChangedIds.has(mutation.itemId)) return [];
        const mergedItem = merge.items.find((item) => item.id === mutation.itemId);
        const reference = mergedItem?.providerRefs.find((candidate) => candidate.providerId === providerId);
        if (!mergedItem || !reference?.remoteId || baseProviderRemoteId(reference.remoteId) !== baseProviderRemoteId(acknowledgement.remoteId)) {
          throw new Error("密码源同步确认缺少对应的远端引用。");
        }
        return [{
          ...mutation,
          operation: mergedItem.deletedAt ? "delete" : "update",
          attempts: 0,
          lastError: undefined
        }];
      }
      if (merge.confirmedMutationIds.has(mutation.itemId)) return [];
      if (!merge.locallyChangedIds.has(mutation.itemId)) return [];
      const mergedItem = merge.items.find((item) => item.id === mutation.itemId);
      const reference = mergedItem?.providerRefs.find((candidate) => candidate.providerId === providerId);
      // Create-in-flight + local delete must become a remote delete once the
      // adapter has issued a remoteId; never promote a deleted item to update.
      if (mergedItem?.deletedAt && reference?.remoteId) {
        return [{ ...mutation, operation: "delete" }];
      }
      return [{ ...mutation, operation: mutation.operation === "create" && reference?.remoteId ? "update" : mutation.operation }];
    });
    if (consumedAcknowledgements.size !== acknowledgementsById.size) {
      throw new Error("密码源同步确认没有对应的排队操作。");
    }
    // Local delete during create cancels the create mutation before a remoteId
    // exists. Once acknowledgement attaches that remoteId, re-queue delete so
    // the remote copy is removed instead of being left orphaned.
    for (const item of merge.items) {
      if (!item.deletedAt || !merge.locallyChangedIds.has(item.id)) continue;
      const reference = item.providerRefs.find((candidate) => candidate.providerId === providerId);
      if (!reference?.remoteId) continue;
      if (state.mutationQueue.some((mutation) => mutation.providerId === providerId && mutation.itemId === item.id)) continue;
      state.mutationQueue = [...state.mutationQueue, {
        id: crypto.randomUUID(),
        providerId,
        itemId: item.id,
        operation: "delete",
        createdAt: detectedAt,
        attempts: 0
      }];
    }
    for (const request of requestedByItemId.values()) {
      const item = state.items.find((candidate) => candidate.id === request.itemId);
      const reference = item?.providerRefs.find((candidate) => candidate.providerId === providerId);
      if (!item || !reference) throw new Error("密码源请求排队的项目不存在或不属于此密码源。");
      if (globalConflict || persistedConflicts.some((conflict) => conflict.itemId === item.id)) {
        throw new Error("密码源不能为存在同步冲突的项目自动排队写入。");
      }
      const expectedOperation: PendingMutation["operation"] = item.deletedAt ? "delete" : reference.remoteId ? "update" : "create";
      if (request.operation !== expectedOperation) throw new Error("密码源请求排队的操作与项目状态不一致。");
      queueProviderMutation(state, item, providerId, request.operation, detectedAt);
    }
    state.providerConflicts = [...state.providerConflicts.filter((conflict) => conflict.providerId !== providerId), ...persistedConflicts];
    const bitwardenBatchConfig = bitwardenBatch && accountPatch?.config ? { ...provider.config } : undefined;
    if (bitwardenBatchConfig && accountPatch?.config) {
      for (const [name, value] of Object.entries(accountPatch.config)) {
        if (['accessToken','refreshToken','expiresAt'].includes(name)) continue;
        if (JSON.stringify(provider.config[name]) === JSON.stringify(guard.expectedAccount?.config[name])) bitwardenBatchConfig[name] = value;
      }
    }
    state.providers = state.providers.map((candidate) => candidate.id === providerId ? {
      ...candidate,
      ...accountPatch,
      // Refresh may finish after the coordinator's last read. Keep the token
      // from this encrypted transaction, not the earlier file publication.
      ...(transfer && accountPatch?.config && candidate.config.oneDriveConnection
        ? { config: { ...accountPatch.config, oneDriveConnection: candidate.config.oneDriveConnection } } : {}),
      ...(bitwardenBatchConfig ? { config: bitwardenBatchConfig } : {}),
      id: candidate.id,
      kind: candidate.kind,
      lastError: persistedConflicts.length ? `发现 ${persistedConflicts.length} 个同步冲突。` : accountPatch?.lastError
    } : candidate);
    if (sourceRecords) {
      replaceProviderSourceRecords(state, providerId, sourceRecords);
      const budgetError = sourceRecordsBudgetError(state.sourceRecords);
      if (budgetError) throw new Error(budgetError);
    }
    if (transfer && guard.keePassTransfer) {
      if (persistedConflicts.length) throw new Error('传输索引更新遇到后续修改，恢复记录与本地内容已保留。');
      transfer.status = 'completed'; transfer.result = keePassTransferResult(transfer, guard.keePassTransfer);
      state.keepassTransfers = readKeePassTransfers(transferJournal);
    }
    if (bitwardenBatch) {
      if (persistedConflicts.length) throw new Error('Bitwarden 整批入库遇到后续编辑，已保留恢复记录。');
      bitwardenBatch.result = bitwardenBatchResult(bitwardenBatch, bitwardenCopies, state.items); bitwardenBatch.status = 'completed';
      if (bitwardenMoveSources.size) {
        state.items = state.items.filter(item => !bitwardenMoveSources.has(item.id));
        state.localItemAttachments = (state.localItemAttachments || []).filter(file => !bitwardenMoveSources.has(file.itemId));
        state.localItemOrigins = (state.localItemOrigins || []).filter(origin => !bitwardenMoveSources.has(origin.itemId));
        state.settings.lockedAutofillItemIds = (state.settings.lockedAutofillItemIds || []).filter(id => !bitwardenMoveSources.has(id));
        const nativeSources = [...(bitwardenBatch.mdbxMoves || []), ...(bitwardenBatch.keepassMoves || [])].flatMap(group => group.sources.flatMap(item => item.providerRefs));
        state.sourceRecords = state.sourceRecords.filter(record => !nativeSources.some(ref => ref.providerId === record.providerId && ref.remoteId === record.remoteId));
        state.providerMutationReceipts = state.providerMutationReceipts.filter(receipt => !bitwardenMoveSources.has(receipt.itemId));
      }
      state.bitwardenBatchTransfers = readBitwardenBatches(bitwardenBatches);
    }
    state.updatedAt = new Date(this.now()).toISOString();
    if (guard.syncDiagnostic) {
      // Ordinary telemetry shares the data commit. Receipt preparation, remote
      // attempts and acknowledgements retain their separate durability barriers.
      this.appendProviderDiagnostic(state, createProviderDiagnostic(providerId, provider.kind, undefined, state.updatedAt, {
        operation: 'sync', outcome: persistedConflicts.length ? 'conflict' : 'success',
        code: persistedConflicts.length ? 'conflict' : 'ok', conflicts: persistedConflicts.length,
        warnings: guard.syncDiagnostic.warnings,
        // Time through adoption preparation; the containing storage commit is not yet complete.
        durationMs: Math.max(0, this.now() - guard.syncDiagnostic.startedAt),
        message: persistedConflicts.length ? `发现 ${persistedConflicts.length} 个同步冲突。` : '同步完成。'
      }));
    }
    await this.persist(state, key, envelope.kdf, false, false, guard.bitwardenBatchTransfer
      ? () => this.assertLocalTransferSession(guard.bitwardenBatchTransfer!.sessionId) : undefined);
    return { conflicts: persistedConflicts.length };
  }

  async getProviderSourceRecords(providerId: string): Promise<ProviderSourceRecord[]> {
    return providerSourceRecordsFor(await this.readState(), providerId);
  }

  async listProviderConflicts(providerId?: string): Promise<ProviderConflict[]> {
    return this.readProjection(state => {
      const reviews: ProviderConflict[] = readMdbx2LocalWrites(state.mdbx2LocalWrites).flatMap(row => row.groups.map(group => ({
        id: `${row.id}:${group.account.id}`, providerId: group.account.id, itemId: row.items[0].after.id, nativeReview: true as const, requiresExplicitResolution: true as const,
        ...(row.phase === 'reviewed' ? { nativeReviewed: true as const } : {}),
        ...(!row.phase ? { nativePending: true as const } : {}),
        ...(row.stopRequested ? { nativeStopped: true as const } : {}),
        detectedAt: row.createdAt, local: row.items[0].after,
        reason: !row.phase ? row.stopRequested ? '已请求停止原操作。已提交部分不会撤销；未知来源仍保留恢复材料，只能查询或重试停止。' : '原操作结果尚待确认。可只读核对各来源，或确认停止未执行部分；原草稿继续保留。'
          : row.phase === 'reviewed' ? '已重新读取当前项目，原草稿仍加密保留，可查看或删除草稿。'
          : group.expired ? '旧请求已过期，原结果尚不能确定。原草稿与当前来源已保留，请重新审阅完整项目。'
          : '完整项目未全部保存。已提交部分和原草稿已保留，后续删除不会自动继续。请重新审阅当前项目。'
      })));
      return [...state.providerConflicts, ...reviews].filter((conflict) => !providerId || conflict.providerId === providerId).map((conflict) => {
        const current = state.items.find((item) => item.id === conflict.itemId);
        const bitwarden = state.providers.some(provider => provider.id === conflict.providerId && provider.kind === 'bitwarden');
        return { ...conflict,
          remoteDeletedId: bitwarden && !canAcceptBitwardenDeletion(state, conflict) ? undefined : conflict.remoteDeletedId,
          local: conflict.requiresExplicitResolution ? conflict.local : current || conflict.local };
      });
    });
  }

  async recordProviderDiagnostic(diagnostic: ProviderDiagnostic): Promise<void> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      // A repeat of the latest record (same provider, operation, outcome, code,
      // and message) carries no new information; skip the append and the write.
      const safe = redactProviderDiagnostic(structuredClone(diagnostic));
      const tail = state.providerDiagnostics[state.providerDiagnostics.length - 1];
      if (tail && tail.providerRef === safe.providerRef && tail.operation === safe.operation
        && tail.outcome === safe.outcome && tail.code === safe.code && tail.message === safe.message) return;
      this.appendProviderDiagnostic(state, diagnostic);
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf, false, false);
    });
  }

  private appendProviderDiagnostic(state: VaultState, diagnostic: ProviderDiagnostic): void {
    const safe = redactProviderDiagnostic(structuredClone(diagnostic));
    state.providerDiagnostics = [...state.providerDiagnostics, safe].slice(-100);
  }

  async exportProviderDiagnostics(): Promise<ProviderDiagnosticExport> {
    const state = await this.readState();
    const diagnostics = redactProviderDiagnostic(structuredClone(state.providerDiagnostics));
    return {
      magic: "MONICA_PROVIDER_DIAGNOSTICS",
      version: 1,
      generatedAt: new Date(this.now()).toISOString(),
      summary: {
        total: diagnostics.length,
        successes: diagnostics.filter((entry) => entry.outcome === "success").length,
        conflicts: diagnostics.filter((entry) => entry.outcome === "conflict").length,
        failures: diagnostics.filter((entry) => entry.outcome === "failure").length,
        cancellations: diagnostics.filter((entry) => entry.outcome === "cancelled").length
      },
      diagnostics
    };
  }

  async resolveProviderConflict(conflictId: string, resolution: ProviderConflictResolution): Promise<string[] | VaultItem[] | import('../core/model').NativeRecoverySource[] | void> {
    if (resolution === 'query-recovery' || resolution === 'stop-recovery') return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readMdbx2LocalWrites(state.mdbx2LocalWrites).find(row => !row.phase && row.groups.some(group => `${row.id}:${group.account.id}` === conflictId));
      if (!journal || !this.mdbx2LocalWriter) throw new Mdbx2LocalWritePendingError();
      const sessionId = this.mutationBase.get(key)!.session.id!;
      const active = () => this.assertLocalTransferSession(sessionId);
      if (resolution === 'query-recovery') return this.mdbx2LocalWriter.inspect(journal, active);
      // This version fence is strict-persisted before the first stop RPC. Old
      // readers reject v3 instead of ignoring stopRequested and replaying deletes.
      if (!journal.stopRequested) {
        journal.version = 3; journal.stopRequested = true;
        await this.persistRaw(state, key, envelope.kdf, false, false, active);
      }
      try { await this.resumeMdbx2LocalWrite(journal.id); }
      catch (error) {
        if (!(error instanceof Mdbx2LocalWriteConflictError)) throw error;
        // All native facts are now terminal, and the original compound draft
        // was archived for review. No original follow-up is resumed.
      }
    });
    if (resolution === 'inspect-draft') return this.readProjection(state => {
      const journal = readMdbx2LocalWrites(state.mdbx2LocalWrites).find(row => row.groups.some(group => `${row.id}:${group.account.id}` === conflictId));
      if (!journal) throw new Mdbx2LocalWritePendingError();
      const items = new Map<string, VaultItem>();
      for (const field of journal.fields) if (field.key === 'passwordProjectRemovals')
        for (const row of readPasswordProjectRemovalJournal(field.after)) if (row.cancellationItems?.some(item => localWriteItemIds(journal).has(item.id)))
          for (const item of row.cancellationItems) items.set(item.id, item);
      for (const row of journal.items) items.set(row.after.id, row.after);
      return structuredClone([...items.values()]);
    });
    if (resolution === 'review-project') return this.reviewMdbx2LocalWrite(conflictId);
    if (resolution === 'discard-draft') return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journals = readMdbx2LocalWrites(state.mdbx2LocalWrites);
      const journal = journals.find(row => row.groups.some(group => `${row.id}:${group.account.id}` === conflictId));
      if (!journal || journal.phase !== 'reviewed') throw new Mdbx2LocalWritePendingError();
      state.mdbx2LocalWrites = journals.filter(row => row.id !== journal.id);
      await this.persistRaw(state, key, envelope.kdf);
    });
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext();
      const conflict = state.providerConflicts.find((candidate) => candidate.id === conflictId);
      if (!conflict) throw new Error("同步冲突不存在或已经解决。");
      const provider = state.providers.find((candidate) => candidate.id === conflict.providerId);
      if (!provider) throw new Error("冲突对应的密码源不存在。");
      const now = new Date(this.now()).toISOString();

      if (resolution === "keep-local") {
        const current = conflict.requiresExplicitResolution ? conflict.local : state.items.find((item) => item.id === conflict.itemId) || conflict.local;
        if (!current) throw new Error("此冲突没有可保留的本地版本。");
        const reference = current.providerRefs.find((candidate) => candidate.providerId === conflict.providerId);
        const remoteReference = conflict.remote?.providerRefs.find((candidate) => candidate.providerId === conflict.providerId);
        const resolvedReference: ProviderReference = conflict.remote
          ? {
              ...reference,
              ...remoteReference,
              providerId: conflict.providerId,
              remoteId: remoteReference?.remoteId || reference?.remoteId,
              revision: provider.kind === 'mdbx2' ? remoteReference?.revision : conflict.remote.updatedAt,
              etag: remoteReference?.etag
            }
          : { providerId: conflict.providerId };
        const resolved = {
          ...current,
          providerRefs: [...current.providerRefs.filter((candidate) => candidate.providerId !== conflict.providerId), resolvedReference]
        } as VaultItem;
        state.items = state.items.some((item) => item.id === resolved.id)
          ? state.items.map((item) => item.id === resolved.id ? resolved : item)
          : [resolved, ...state.items];
        queueProviderMutations(state, resolved, resolved.deletedAt ? "delete" : conflict.remote ? "update" : "create", now);
        state.mutationQueue = state.mutationQueue.map((mutation) => mutation.providerId === conflict.providerId && mutation.itemId === conflict.itemId
          ? { ...mutation, attempts: 0, lastError: undefined }
          : mutation);
        if (provider.kind === 'mdbx2' && conflict.requiresExplicitResolution) {
          const existingRefs = this.decodedSnapshot?.state.items.find(item => item.id === resolved.id)?.providerRefs || [];
          resolved.providerRefs = [...existingRefs.filter(ref => ref.providerId !== provider.id), resolvedReference];
        }
      } else if (resolution === "use-remote") {
        if (provider.kind === 'bitwarden' && !conflict.remote && !canAcceptBitwardenDeletion(state, conflict))
          throw new Error("远端删除尚未确认，浏览器版本已保留。请重新同步后处理冲突。");
        if (conflict.uploadFailed) throw new Error("此项目尚未上传到 Bitwarden，无法接受远端删除。");
        const current = state.items.find(item => item.id === conflict.itemId) || conflict.local;
        let remote = conflict.remote ? structuredClone(conflict.remote) : undefined;
        if (current?.kind === "passkey" && remote?.kind === "passkey") {
          remote = preservePasskeyCounterHistory(current, { ...remote, id: current.id });
        }
        state.items = remote
          ? state.items.some((item) => item.id === conflict.itemId)
            ? state.items.map((item) => item.id === conflict.itemId ? remote! : item)
            : [remote, ...state.items]
          : state.items.filter((item) => item.id !== conflict.itemId);
        state.mutationQueue = state.mutationQueue.filter((mutation) => mutation.providerId !== conflict.providerId || mutation.itemId !== conflict.itemId);
      } else {
        throw new Error("不支持的同步冲突解决方式。");
      }

      // An explicit conflict decision authorizes a fresh attempt. Retaining an
      // ambiguous create receipt here could either replay an old intent or
      // suppress the newly selected local version.
      state.providerMutationReceipts = state.providerMutationReceipts.filter((receipt) =>
        receipt.providerId !== conflict.providerId || receipt.itemId !== conflict.itemId
      );

      state.providerConflicts = state.providerConflicts.filter((candidate) => candidate.id !== conflict.id);
      const remaining = state.providerConflicts.filter((candidate) => candidate.providerId === conflict.providerId).length;
      state.providers = state.providers.map((candidate) => candidate.id === conflict.providerId
        ? { ...candidate, lastError: remaining ? `仍有 ${remaining} 个同步冲突待处理。` : undefined }
        : candidate);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
    });
  }

  async upsertItem(item: VaultItem, allowLockedAutofill?: boolean, expectedUpdatedAt?: string, beforeCommit?: () => Promise<void>,
    registration?: { target: ProviderAccount; sessionId: string; prfEnabled: boolean }): Promise<VaultItem> {
    item = structuredClone(item);
    return this.runExclusive(async () => {
    const { state, envelope, key } = await this.mutableUserContext(true, [item.id], item.providerRefs?.map(ref => ref.providerId));
    if (registration) {
      await this.assertLocalTransferSession(registration.sessionId);
      const target = state.providers.find(provider => provider.enabled && sameProviderBinding(provider, registration.target));
      if (!target) throw new Error("所选 Passkey 保存位置已变化，请重新发起注册。");
      if (registration.prfEnabled && (state.settings.passkeyPrfCreationEnabled !== true || !passkeyRegistrationTargetSupportsPrf(target.kind))) {
        throw new DOMException("Passkey PRF setting or destination changed", "NotAllowedError");
      }
    }
    assertApiTokenDestination(item, state.providers);
    const existingIndex = state.items.findIndex(candidate => candidate.id === item.id);
    const existing = state.items[existingIndex];
    if (item.kind === "opaque" || existing?.kind === "opaque") throw new Error("此原生类型或版本仅可读取，不能改写或转换为密码。");
    const now = new Date(Math.max(this.now(), (Date.parse(existing?.updatedAt || "") || 0) + 1)).toISOString();
    if (expectedUpdatedAt !== undefined && (typeof expectedUpdatedAt !== "string" || !existing || existing.updatedAt !== expectedUpdatedAt)) {
      throw new Error("此项目已被其他设备或窗口修改。你的草稿仍然保留，请重新打开最新项目后再保存。");
    }
    let normalized: VaultItem = {
      ...item,
      createdAt: existing?.createdAt || item.createdAt || now,
      updatedAt: now,
      providerRefs: providerReferencesForEdit(item, existing, state)
    } as VaultItem;
    if (existing?.kind === "passkey" && normalized.kind === "passkey") normalized = preservePasskeyCounterHistory(existing, normalized);
    if (existing?.kind === 'login' && normalized.kind === 'login') normalized = capturePasswordHistory(existing, normalized, now);
    if (existing) {
      state.items = state.items.slice();
      state.items[existingIndex] = normalized;
    } else state.items = [normalized, ...state.items];
    if (allowLockedAutofill !== undefined) this.updateLockedAutofillGrant(state, normalized.id, allowLockedAutofill);
    queueProviderMutations(state, normalized, existing ? "update" : "create", now, walletContentOrderOnlyChanged(existing, normalized));
    state.updatedAt = now;
    await this.persist(state, key, envelope.kdf, allowLockedAutofill === true, true, beforeCommit,
      normalized.kind === 'login' ? Math.max(0, existingIndex) : undefined);
    return structuredClone(state.items.find(row => row.id === normalized.id)!);
    });
  }

  /** Acknowledge actual copy/fill against current data; delayed replies cannot replace records. */
  async consumeHotp(usage: HotpUsage): Promise<boolean> {
    if (!usage || typeof usage.itemId !== 'string' || !usage.itemId || typeof usage.identity !== 'string'
      || !/^[a-f0-9]{64}$/.test(usage.identity) || usage.counter == null
      || usage.login && (typeof usage.login.itemId !== 'string' || typeof usage.login.binding !== 'string' || !/^[a-f0-9]{64}$/.test(usage.login.binding)))
      throw new Error('HOTP 使用记录无效。');
    const usedCounter = BigInt(normalizeOtpCounter(usage.counter));
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext(false, [usage.itemId]);
      const fail = () => new Error('验证码来源或计数已变化，请重新打开项目核对。');
      const source = state.items.find(item => item.id === usage.itemId);
      if (!source || source.kind !== 'login' && source.kind !== 'totp' || source.deletedAt || source.archivedAt) throw fail();
      const current = await hotpUsageFromItem(source);
      if (!current || current.identity !== usage.identity) throw fail();
      if (usage.login) {
        const login = state.items.find(item => item.id === usage.login!.itemId);
        if (!login || login.kind !== 'login' || login.deletedAt || login.archivedAt
          || await otpSourceBinding(login) !== usage.login.binding
          || (findBoundTotpItem(login, state.items) || login).id !== source.id) throw fail();
      }
      const metadata = source.kind === 'login' && readProjectCredential(source.customFields);
      const project = source.kind === 'login' ? passwordGroupMembers(source, state.items) : [];
      const members = source.kind === 'login' && source.passwordGroupId && metadata
        ? project.filter(item => readProjectCredential(item.customFields)?.groupId === metadata.groupId) : [source];
      // Pending project operations retain exact snapshots, including other credential groups.
      const ids = new Set([source.id, ...project.map(item => item.id), ...(usage.login ? [usage.login.itemId] : [])]);
      assertNoMdbx2RestoreBatchOverlap(state, ids);
      if (readMdbx2RestoreJournal(state.mdbx2Restores).some(row => row.status === 'prepared' && ids.has(row.source.id))
        || pendingRemovalTouches(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), ids)
        || readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(row => row.status !== 'completed'
          && row.entries.some(entry => ids.has(entry.expected.id) || ids.has(entry.result.id)))
        || state.providerConflicts.some(row => ids.has(row.itemId))
        || state.mutationQueue.some(row => ids.has(row.itemId) && row.operation === 'delete')) throw fail();
      const signingIdentity = await hotpSigningIdentity(source);
      for (const member of members) {
        if (member.deletedAt || member.archivedAt || await hotpSigningIdentity(member) !== signingIdentity
          || BigInt(normalizeOtpCounter(parametersFromItem(member).counter)) !== BigInt(current.counter)) throw fail();
      }
      if (BigInt(current.counter) < usedCounter) throw fail();
      if (BigInt(current.counter) > usedCounter) return false; // Duplicate/delayed acknowledgement.
      const time = Math.max(this.now(), ...members.map(item => (Date.parse(item.updatedAt) || 0) + 1));
      const now = new Date(time).toISOString();
      const updates = members.map(item => {
        const updated = advanceHotpCounter(item, time)!;
        return { ...updated, providerRefs: providerReferencesForEdit(updated, item, state) };
      });
      const replacements = new Map(updates.map(item => [item.id, item]));
      state.items = state.items.map(item => replacements.get(item.id) || item);
      for (const item of updates) queueProviderMutations(state, item, 'update', now);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return true;
    });
  }

  /** Commit the complete explicit project, including singletons, in one encrypted write. */
  async savePasswordGroup(items: LoginItem[], expected: Record<string, string>, allowLockedAutofill?: boolean): Promise<LoginItem[]> {
    if (allowLockedAutofill !== undefined && typeof allowLockedAutofill !== "boolean") throw new Error("免解锁填写设置必须是布尔值。");
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext(false, items.map(item => item.id), items.flatMap(item => item.providerRefs.map(ref => ref.providerId)));
      const { saved, now } = preparePasswordGroupWrite(state, items, expected, this.now());
      commitPasswordGroupWrite(state, saved, now);
      if (allowLockedAutofill !== undefined) this.updateLockedAutofillGrant(state, saved[0].id, allowLockedAutofill);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf, allowLockedAutofill === true);
      return saved.map(item => state.items.find(row => row.id === item.id) as LoginItem);
    });
  }

  /** Internal transaction entry point. Remote originals remain live until verified finalization. */
  async stagePasswordProjectRemoval(input: {
    operationId: string; items: LoginItem[]; expected: Record<string, string>; removedItemIds: string[]; allowLockedAutofill?: boolean;
  }): Promise<{ items: LoginItem[]; removal?: PasswordProjectRemovalRecord }> {
    if (!input || typeof input.operationId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(input.operationId))
      throw new Error('密码项目移除操作标识无效。');
    if (input.allowLockedAutofill !== undefined && typeof input.allowLockedAutofill !== 'boolean') throw new Error('免解锁填写设置必须是布尔值。');
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext(false, input.items.map(item => item.id), input.items.flatMap(item => item.providerRefs.map(ref => ref.providerId)));
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const requestHash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input))))]
        .map(byte => byte.toString(16).padStart(2, '0')).join('');
      const previous = journal.find(record => record.id === input.operationId);
      if (previous) {
        if (previous.requestHash !== requestHash) throw new Error('移除操作标识已用于其他草稿，原密码尚未移除。');
        return { items: previous.retained, removal: previous };
      }
      const { saved, now } = preparePasswordGroupWrite(state, input.items, input.expected, this.now());
      const ids = new Set(saved.map(item => item.id));
      if (pendingRemovalTouches(journal, ids))
        throw new Error('此密码项目还有待完成的移除操作，请先重试该操作。');
      const restores = readMdbx2RestoreJournal(state.mdbx2Restores);
      assertNoMdbx2RestoreBatchOverlap(state, ids);
      if (restores.some(record => record.status === 'prepared' && ids.has(record.source.id)))
        throw new Error('此密码项目还有待完成的恢复操作，请先完成恢复。');
      const originals = state.items.filter((item): item is LoginItem => item.kind === 'login' && ids.has(item.id));
      const plan = planPasswordProjectRemoval(saved, originals, input.removedItemIds);
      commitPasswordGroupWrite(state, plan.retained, now);
      let removal: PasswordProjectRemovalRecord | undefined;
      if (plan.removed.length) {
        const providerBindings = plan.retained[0].providerRefs.map(ref => state.providers.find(provider => provider.id === ref.providerId)!);
        if (plan.removed.length > 50 && providerBindings.some(provider => provider.kind === 'mdbx2'))
          throw new Error('单次原生事务最多移除 50 条密码，请分次编辑。');
        const local = providerBindings.every(provider => provider.kind === 'local');
        removal = { version: 1, id: input.operationId, requestHash, createdAt: now, updatedAt: now,
          status: local ? 'completed' : 'preparing', retained: plan.retained, removed: plan.removed,
          cancellationItems: structuredClone(saved.filter(row => [...plan.retained, ...plan.removed].some(item => item.id === row.id))),
          providerBindings, ownerTransfer: plan.ownerTransfer, ...(local ? { proofs: [] } : {}) };
        if (local) tombstonePasswordProjectRows(state, plan.removed, now);
        const pending = journal.filter(isPasswordProjectRemovalPending);
        if (pending.length >= 80) throw new Error('待完成的密码项目移除操作过多，请先完成已有操作。');
        state.passwordProjectRemovals = [...retainPasswordProjectRemovalHistory(journal, restores), removal];
        readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      }
      if (input.allowLockedAutofill !== undefined) this.updateLockedAutofillGrant(state, plan.retained[0].id, input.allowLockedAutofill);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf, input.allowLockedAutofill === true);
      return { items: plan.retained, removal };
    });
  }

  /** Internal ceremony binding; never exposes the key or extends the session. */
  async passkeySessionId(): Promise<string | undefined> {
    return this.runExclusive(async () => {
      const session = await this.sessions.read();
      return session && session.expiresAt > this.now() ? session.id : undefined;
    });
  }

  async readPasswordProjectRemovals(): Promise<PasswordProjectRemovalRecord[]> {
    return readPasswordProjectRemovalJournal(await this.readProjection(state => state.passwordProjectRemovals));
  }

  /** Only preparation can be cancelled: no native delete request can yet exist. */
  async cancelPasswordProjectRemovalPreparation(operationId: string): Promise<PasswordProjectRemovalRecord> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(row => row.id === operationId);
      if (!record) throw new Error('找不到密码项目移除操作。');
      if (record.status === 'cancelled') return structuredClone(record);
      if (record.status !== 'preparing' || record.nativeDeletion || record.bitwardenPreparationRecovery) throw new Error('删除或恢复请求已准备，必须先确认原操作结果，不能直接取消。');
      assertPasswordProjectRemovalBindings(state, record);
      const ids = new Set([...record.retained, ...record.removed].map(row => row.id));
      assertNoMdbx2RestoreBatchOverlap(state, ids);
      const current = state.items.filter((row): row is LoginItem => ids.has(row.id) && row.kind === 'login');
      if (state.providerConflicts.some(row => ids.has(row.itemId))
        || state.mutationQueue.some(row => ids.has(row.itemId) && row.operation === 'delete')
        || readMdbx2RestoreJournal(state.mdbx2Restores).some(row => row.status === 'prepared' && ids.has(row.source.id)))
        throw new Error('移除准备后项目又有变化，原始内容和恢复记录已保留。');
      const drafts = cancelPasswordProjectRemovalDraft(record, current);
      const { saved, now } = preparePasswordGroupWrite(state, drafts, Object.fromEntries(current.map(row => [row.id, row.updatedAt])), this.now());
      assertCancellationPreservesLaterEdits(record, current, saved);
      commitPasswordGroupWrite(state, saved, now);
      const cancelled: PasswordProjectRemovalRecord = { ...record, status: 'cancelled', updatedAt: now };
      state.passwordProjectRemovals = journal.map(row => row.id === record.id ? cancelled : row);
      state.updatedAt = now;
      readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      await this.persist(state, key, envelope.kdf);
      return structuredClone(cancelled);
    });
  }

  /** Persist the stop before read-only recovery. Later workers cannot resume copying/deletion. */
  async beginBitwardenPreparationRecoveryIfChanged(operationId: string): Promise<PasswordProjectRemovalRecord | null> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(row => row.id === operationId);
      if (!record) throw new Error('找不到密码项目移除操作。');
      if (record.status !== 'preparing') return null;
      if (record.bitwardenPreparationRecovery) return structuredClone(record);
      if (!(await passwordProjectBitwardenPreparationLocalChanges(state, record)).size) return null;
      const next: PasswordProjectRemovalRecord = { ...record, updatedAt: new Date(this.now()).toISOString(),
        bitwardenPreparationRecovery: { version: 1, reason: 'local-changed' } };
      readPasswordProjectRemovalJournal([next]);
      state.passwordProjectRemovals = journal.map(row => row.id === operationId ? next : row);
      state.updatedAt = next.updatedAt; await this.persist(state, key, envelope.kdf);
      return structuredClone(next);
    });
  }

  /** Native readback, local edits, observed copies and cancelled intent share one encrypted save. */
  async completeBitwardenPreparationRecovery(result: BitwardenProjectPreparationReadback): Promise<PasswordProjectRemovalRecord> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(row => row.id === result.operationId);
      if (!record?.bitwardenPreparationRecovery) throw new Error('没有待核对的 Bitwarden 准备恢复。');
      if (record.status === 'cancelled') return structuredClone(record);
      const changes = await passwordProjectBitwardenPreparationLocalChanges(state, record);
      const providerId = record.providerBindings.find(row => row.kind === 'bitwarden')!.id;
      const originalCiphers = new Set([...record.retained, ...record.removed].map(row => row.providerRefs.find(ref => ref.providerId === providerId)?.remoteId));
      const incomingCiphers = new Set(result.sourceRecords.map(row => row.remoteId));
      const affectedIds = new Set(state.items.filter(row => row.providerRefs.some(ref => ref.providerId === providerId && ref.remoteId
        && incomingCiphers.has(bitwardenProjectCipherId(ref.remoteId)))).map(row => row.id));
      for (const row of state.items) if (affectedIds.has(row.id) && row.providerRefs.some(ref => ref.providerId === providerId && ref.remoteId
        && !originalCiphers.has(bitwardenProjectCipherId(ref.remoteId)))) changes.add(row.id);
      // The original removal draft can itself contain unacknowledged edits.
      // A later child edit must not make readback replace those staged values.
      for (const mutation of state.mutationQueue) if (mutation.providerId === providerId && affectedIds.has(mutation.itemId)) changes.add(mutation.itemId);
      if (state.providerConflicts.some(row => row.providerId === providerId && affectedIds.has(row.itemId))
        || state.providerMutationReceipts.some(row => row.providerId === providerId && affectedIds.has(row.itemId))
        || state.mutationQueue.some(row => row.providerId === providerId && affectedIds.has(row.itemId) && row.operation === 'delete'))
        throw new Error('项目仍有冲突、删除或未确认的写入，请先核对恢复记录。');
      const merged = await mergeBitwardenProjectRestoration(record, state.items, result, changes);
      const adopted = await adoptBitwardenPreparationCopies(record, merged.items, result);
      const sourceRecords = [...result.sourceRecords, ...result.passkeyCopies.map(row => row.sourceRecord)];
      const sourceIds = new Set(sourceRecords.map(row => row.remoteId));
      validateImportedItems(adopted.items.filter(row => row.providerRefs.some(ref => ref.providerId === providerId && ref.remoteId
        && sourceIds.has(bitwardenProjectCipherId(ref.remoteId)))));
      const now = new Date(this.now()).toISOString();
      state.items = adopted.items;
      state.sourceRecords = [...state.sourceRecords.filter(row => row.providerId !== providerId || !sourceIds.has(row.remoteId)), ...sourceRecords];
      const budget = sourceRecordsBudgetError(state.sourceRecords); if (budget) throw new Error(budget);
      state.mutationQueue = state.mutationQueue.filter(row => !(row.providerId === providerId && affectedIds.has(row.itemId)));
      state.providerConflicts.push(...merged.conflicts.map(row => ({ ...row, id: crypto.randomUUID(), providerId, detectedAt: now })));
      state.providers = state.providers.map(row => row.id === providerId ? { ...row, config: { ...row.config, ...result.account.config },
        lastError: '项目移除期间本地内容已修改，移除已撤销；本地与远端版本均已保留，请核对后选择。' } : row);
      const next: PasswordProjectRemovalRecord = { ...record, status: 'cancelled', updatedAt: now,
        ...(adopted.preservation ? { bitwardenPasskeyPreservation: adopted.preservation } : {}) };
      readPasswordProjectRemovalJournal([next]);
      state.passwordProjectRemovals = journal.map(row => row.id === record.id ? next : row);
      state.updatedAt = now; await this.persist(state, key, envelope.kdf);
      return structuredClone(next);
    });
  }

  /** Reusable preflight before uploading attachments; finalization repeats it under the write lock. */
  async inspectPasswordProjectRemoval(operationId: string): Promise<{ record: PasswordProjectRemovalRecord; items: LoginItem[] }> {
    const state = await this.readState(false);
    const record = readPasswordProjectRemovalJournal(state.passwordProjectRemovals).find(candidate => candidate.id === operationId);
    if (!record) throw new Error('找不到密码项目移除操作。');
    if (record.status !== 'preparing') throw new Error('密码项目不在附件准备阶段。');
    return { record, items: assertPasswordProjectRemovalReady(state, record) };
  }

  /** Internal only: save immutable native-copy plans before any create request. */
  async initializePasswordProjectBitwardenPasskeyPreservation(operationId: string, input: BitwardenPasskeyPreservationPlan[],
    proofs?: PasswordProjectRemovalProof[]): Promise<PasswordProjectRemovalRecord> {
    const plans = structuredClone(input);
    const savedProofs = proofs === undefined ? undefined : structuredClone(proofs);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(row => row.id === operationId);
      if (!record || record.status !== 'preparing' || record.bitwardenPasskeyPreservation) throw new Error('Passkey 保留准备已变化，请重新读取恢复记录。');
      assertPasswordProjectRemovalReady(state, record);
      const next = { ...record, ...(savedProofs === undefined ? {} : { proofs: savedProofs }), updatedAt: new Date(this.now()).toISOString(), bitwardenPasskeyPreservation: {
        version: 1 as const, localChildren: await snapshotBitwardenProjectChildren(record, state.items),
        sources: plans.map(plan => ({ version: 1 as const, revision: 1, plan, copies: plan.copies.map(copy => ({ copyId: copy.copyId, stage: 'ready' as const })) }))
      } };
      readPasswordProjectRemovalJournal([next]);
      await assertPasswordProjectPasskeyPreservationReady(state, next);
      state.passwordProjectRemovals = journal.map(row => row.id === operationId ? next : row);
      readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      state.updatedAt = next.updatedAt; await this.persist(state, key, envelope.kdf);
      return structuredClone(next);
    });
  }

  /** Internal copy worker preflight; includes local child use, edits and native baselines. */
  async inspectPasswordProjectBitwardenPasskeyPreservation(operationId: string): Promise<PasswordProjectRemovalRecord> {
    const state = await this.readState(false);
    const record = readPasswordProjectRemovalJournal(state.passwordProjectRemovals).find(row => row.id === operationId);
    if (!record) throw new Error('找不到 Passkey 保留记录。');
    await assertPasswordProjectPasskeyPreservationReady(state, record);
    return record;
  }

  async updatePasswordProjectBitwardenPasskeyPreservation(operationId: string, cipherId: string, expectedRevision: number,
    input: BitwardenPasskeyPreservationJournal): Promise<void> {
    const progress = structuredClone(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(row => row.id === operationId);
      const saved = record?.bitwardenPasskeyPreservation?.sources.find(row => row.plan.sourceCipherId === cipherId);
      if (!record || !saved || saved.revision !== expectedRevision) throw new Error('Passkey 保留进度已变化，请重新读取恢复记录。');
      await assertPasswordProjectPasskeyPreservationReady(state, record);
      assertBitwardenPasskeyPreservationTransition(saved, progress);
      const next = { ...record, updatedAt: new Date(this.now()).toISOString(), bitwardenPasskeyPreservation: {
        ...record.bitwardenPasskeyPreservation!, sources: record.bitwardenPasskeyPreservation!.sources.map(row => row.plan.sourceCipherId === cipherId ? progress : row)
      } };
      readPasswordProjectRemovalJournal([next]);
      state.passwordProjectRemovals = journal.map(row => row.id === operationId ? next : row);
      state.updatedAt = next.updatedAt; await this.persist(state, key, envelope.kdf);
    });
  }

  /** Internal only: callers must read back and verify attachment copies before invoking this. */
  async finalizePasswordProjectRemoval(operationId: string, observed: LoginItem[], proofs: PasswordProjectRemovalProof[], nativeIntent?: PasswordProjectNativeDeletionIntent,
    bitwardenIntent?: BitwardenProjectDeletionJournal): Promise<PasswordProjectRemovalRecord> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(candidate => candidate.id === operationId);
      if (!record) throw new Error('找不到密码项目移除操作。');
      if (record.status !== 'preparing') return record;
      const members = assertPasswordProjectRemovalReady(state, record);
      const expected = [...record.retained, ...record.removed];
      const ids = new Set(expected.map(item => item.id));
      if (!Array.isArray(observed) || observed.length !== expected.length || new Set(observed.map(item => item.id)).size !== ids.size
        || observed.some(item => !ids.has(item.id))) throw new Error('密码项目校验快照不完整，原密码尚未移除。');
      for (const snapshot of expected) {
        const current = members.find(item => item.id === snapshot.id)!;
        const checked = observed.find(item => item.id === snapshot.id)!;
        if (passwordProjectRemovalContent(current) !== passwordProjectRemovalContent(checked)
          || current.updatedAt !== checked.updatedAt || JSON.stringify(current.providerRefs) !== JSON.stringify(checked.providerRefs))
          throw new Error('密码项目在移除校验期间已变化，原密码尚未移除。');
      }
      if (record.bitwardenPasskeyPreservation) await assertPasswordProjectPasskeyPreservationReady(state, record);
      const now = new Date(Math.max(this.now(), ...members.map(item => (Date.parse(item.updatedAt) || 0) + 1))).toISOString();
      const next: PasswordProjectRemovalRecord = { ...record, status: 'deleting', updatedAt: now, proofs,
        retained: record.retained.map(row => members.find(item => item.id === row.id)!),
        removed: record.removed.map(row => members.find(item => item.id === row.id)!) };
      tombstonePasswordProjectRows(state, record.removed.map(item => members.find(current => current.id === item.id)!), now);
      if (nativeIntent) {
        const removedIds = new Set(next.removed.map(row => row.id));
        next.nativeDeletion = { intent: structuredClone(nativeIntent), deletedAt: now,
          pendingMutations: structuredClone(state.mutationQueue.filter(mutation => removedIds.has(mutation.itemId))) };
      }
      if (bitwardenIntent) {
        if (nativeIntent || bitwardenIntent.revision !== 1 || bitwardenIntent.phase !== 'deleting'
          || bitwardenIntent.reason || bitwardenIntent.localChildren !== undefined || bitwardenIntent.members.some(row => row.stage !== 'ready'))
          throw new Error('Bitwarden 项目移除必须从尚未发送的请求开始。');
        next.bitwardenDeletion = { ...structuredClone(bitwardenIntent), localChildren: await snapshotBitwardenProjectChildren(next, state.items) };
        const childIds = new Set(next.bitwardenDeletion.localChildren!.map(row => row.itemId));
        if (state.mutationQueue.some(row => childIds.has(row.itemId)) || state.providerConflicts.some(row => childIds.has(row.itemId))
          || state.providerMutationReceipts.some(row => childIds.has(row.itemId)))
          throw new Error('Bitwarden 关联凭据尚未完成同步或存在冲突，原密码尚未移除。');
      }
      readPasswordProjectRemovalJournal([next]);
      if (nativeIntent) await assertPasswordProjectNativeDeletionScope(next);
      state.passwordProjectRemovals = journal.map(candidate => candidate.id === operationId ? next : candidate);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return next;
    });
  }

  /** Internal coordinator preflight, including a committed operation resumed
   * after a worker restart. No remote writes occur here. */
  async checkPasswordProjectBitwardenDeletionLocalState(operationId: string): Promise<void> {
    const state = await this.readState(false);
    const record = readPasswordProjectRemovalJournal(state.passwordProjectRemovals).find(row => row.id === operationId);
    if (!record) throw new Error('找不到 Bitwarden 项目移除记录。');
    await assertPasswordProjectBitwardenDeletionReady(state, record);
  }

  /** Internal-only durable step; the runtime never accepts journal state from UI.
   * Local source identities, pending tombstones and provider binding are checked
   * before every transition. This does not unlock ordinary sync deletion.
   */
  async updatePasswordProjectBitwardenDeletion(operationId: string, expectedRevision: number,
    progress: BitwardenProjectDeletionJournal): Promise<PasswordProjectRemovalRecord> {
    const nextProgress = structuredClone(progress);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(row => row.id === operationId);
      if (!record || record.status !== 'deleting' || !record.bitwardenDeletion || record.bitwardenDeletion.revision !== expectedRevision)
        throw new Error('Bitwarden 移除进度已变化，请重新读取恢复记录。');
      // Recovery changes only the durable remote intent. Local edits must not
      // prevent compensation, and are kept for explicit conflict resolution.
      if (['restoring', 'restored'].includes(nextProgress.phase)) assertPasswordProjectRemovalBindings(state, record);
      else await assertPasswordProjectBitwardenDeletionReady(state, record);
      assertBitwardenProjectDeletionTransition(record.bitwardenDeletion, nextProgress);
      const next = { ...record, bitwardenDeletion: nextProgress, updatedAt: new Date(this.now()).toISOString() };
      readPasswordProjectRemovalJournal([next]);
      state.passwordProjectRemovals = journal.map(row => row.id === operationId ? next : row);
      state.updatedAt = next.updatedAt;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(next);
    });
  }

  /** Internal coordinator only: server projection, child state, source envelopes
   * and deletion queue are adopted together in one encrypted write. No network
   * request runs while holding the vault lock.
   */
  async completePasswordProjectBitwardenDeletion(input: BitwardenProjectRemovalReadback): Promise<PasswordProjectRemovalRecord> {
    const result = structuredClone(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(row => row.id === result.operationId);
      if (!record?.bitwardenDeletion || record.bitwardenDeletion.revision !== result.journalRevision || record.bitwardenDeletion.phase !== 'committed')
        throw new Error('Bitwarden 项目尚未确认删除，恢复记录已保留。');
      if (record.status === 'completed') return structuredClone(record);
      await assertPasswordProjectBitwardenDeletionReady(state, record);
      const providerId = record.providerBindings.find(row => row.kind === 'bitwarden')!.id;
      const provider = state.providers.find(row => row.id === providerId)!;
      if (!sameProviderBinding(provider, result.account)) throw new Error('Bitwarden 删除回读来源已变化。');
      validateImportedItems(result.items);
      const merged = await mergeBitwardenProjectRemovalReadback(record, state.items, result);
      state.items = await adoptBitwardenPasskeyCopies(record, state.items, merged, result.account, result.passkeyCopies);
      const mergedItems = new Set(merged);
      const adopted = state.items.filter(row => !mergedItems.has(row));
      if (adopted.length) validateImportedItems(adopted);
      const removed = new Set(record.removed.map(row => row.id));
      state.mutationQueue = state.mutationQueue.filter(row => !(row.providerId === providerId && removed.has(row.itemId)));
      const sourceRecords = [...result.sourceRecords, ...(result.passkeyCopies?.sourceRecords || [])];
      const remoteIds = new Set(sourceRecords.map(row => row.remoteId));
      state.sourceRecords = [...state.sourceRecords.filter(row => row.providerId !== providerId || !remoteIds.has(row.remoteId)), ...sourceRecords];
      const budget = sourceRecordsBudgetError(state.sourceRecords); if (budget) throw new Error(budget);
      state.providers = state.providers.map(row => row.id === providerId ? { ...row, config: { ...row.config, ...result.account.config } } : row);
      const next: PasswordProjectRemovalRecord = { ...record, status: 'completed', updatedAt: new Date(this.now()).toISOString() };
      readPasswordProjectRemovalJournal([next]);
      state.passwordProjectRemovals = journal.map(row => row.id === next.id ? next : row);
      state.updatedAt = next.updatedAt;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(next);
    });
  }

  /** A confirmed remote rollback ends this removal without replaying the old
   * draft. Latest remote bytes and the cancelled journal are saved together.
   */
  async completePasswordProjectBitwardenRestoration(input: BitwardenProjectRestorationReadback): Promise<PasswordProjectRemovalRecord> {
    const result = structuredClone(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(row => row.id === result.operationId);
      if (!record?.bitwardenDeletion || record.bitwardenDeletion.phase !== 'restored' || record.bitwardenDeletion.revision !== result.journalRevision)
        throw new Error('Bitwarden 补偿尚未确认，恢复日志已保留。');
      if (record.status === 'cancelled') return structuredClone(record);
      assertPasswordProjectRemovalBindings(state, record);
      const localChanges = await passwordProjectBitwardenLocalChanges(state, record);
      const providerId = record.providerBindings.find(row => row.kind === 'bitwarden')!.id;
      const provider = state.providers.find(row => row.id === providerId)!;
      if (!sameProviderBinding(provider, result.account)) throw new Error('Bitwarden 补偿回读来源已变化。');
      const remoteIds = new Set(result.sourceRecords.map(row => row.remoteId));
      const affectedIds = new Set(state.items.filter(row => row.providerRefs.some(ref => ref.providerId === providerId
        && ref.remoteId && remoteIds.has(bitwardenProjectCipherId(ref.remoteId)))).map(row => row.id));
      const removed = new Set(record.removed.map(row => row.id));
      if (state.mutationQueue.some(row => affectedIds.has(row.itemId) && row.providerId === providerId && !removed.has(row.itemId) && !localChanges.has(row.itemId))
        || state.providerConflicts.some(row => affectedIds.has(row.itemId) && row.providerId === providerId)
        || state.providerMutationReceipts.some(row => affectedIds.has(row.itemId) && row.providerId === providerId))
        throw new Error('Bitwarden 补偿期间关联项目有本地修改或未确认请求，请先核对恢复记录。');
      const merged = await mergeBitwardenProjectRestoration(record, state.items, result, localChanges);
      validateImportedItems(merged.items.filter(row => row.providerRefs.some(ref => ref.providerId === providerId
        && ref.remoteId && remoteIds.has(bitwardenProjectCipherId(ref.remoteId)))));
      const now = new Date(this.now()).toISOString();
      state.items = merged.items;
      const conflictedIds = new Set(merged.conflicts.map(row => row.itemId));
      state.mutationQueue = state.mutationQueue.filter(row => !(row.providerId === providerId && (removed.has(row.itemId) || conflictedIds.has(row.itemId))));
      state.sourceRecords = [...state.sourceRecords.filter(row => row.providerId !== providerId || !remoteIds.has(row.remoteId)), ...result.sourceRecords];
      const budget = sourceRecordsBudgetError(state.sourceRecords); if (budget) throw new Error(budget);
      state.providerConflicts.push(...merged.conflicts.map(conflict => ({ ...conflict, id: crypto.randomUUID(), providerId, detectedAt: now })));
      state.providers = state.providers.map(row => row.id === providerId ? { ...row, config: { ...row.config, ...result.account.config },
        lastError: '项目移除已撤销，受本次操作影响的原密码已恢复；请核对当前项目后重新编辑。' } : row);
      const next: PasswordProjectRemovalRecord = { ...record, status: 'cancelled', updatedAt: now };
      readPasswordProjectRemovalJournal([next]);
      state.passwordProjectRemovals = journal.map(row => row.id === next.id ? next : row);
      state.updatedAt = now; await this.persist(state, key, envelope.kdf);
      return structuredClone(next);
    });
  }

  /** Replace a stale, uncommitted request only after a new complete remote verification. */
  async replacePasswordProjectNativeDeletionIntent(operationId: string, expectedScope: string,
    prepare: (record: PasswordProjectRemovalRecord) => Promise<PasswordProjectNativeDeletionIntent>): Promise<PasswordProjectRemovalRecord> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(candidate => candidate.id === operationId);
      if (!record?.nativeDeletion || record.status !== 'deleting' || record.nativeDeletion.intent.operationScope !== expectedScope)
        throw new Error('密码项目删除请求已变化，请重新读取恢复记录。');
      assertPasswordProjectNativeDeletionReady(state, record);
      await assertPasswordProjectNativeDeletionScope(record);
      // Callback receives detached data and must not re-enter the service lock.
      const intent = await prepare(structuredClone(record));
      if (intent.providerId !== record.nativeDeletion.intent.providerId || intent.vaultHandle !== record.nativeDeletion.intent.vaultHandle
        || intent.writeRevision.vaultId !== record.nativeDeletion.intent.writeRevision.vaultId
        || intent.writeRevision.revisionSha256 === record.nativeDeletion.intent.writeRevision.revisionSha256)
        throw new Error('密码项目删除重试缺少新的数据库校验。');
      const next = { ...record, updatedAt: new Date(this.now()).toISOString(), nativeDeletion: { ...record.nativeDeletion, intent } };
      readPasswordProjectRemovalJournal([next]); await assertPasswordProjectNativeDeletionScope(next);
      state.passwordProjectRemovals = journal.map(candidate => candidate.id === operationId ? next : candidate);
      await this.persist(state, key, envelope.kdf);
      return structuredClone(next);
    });
  }

  /** Local edits cannot interleave between the final check and the native transaction.
   * The request already exists on disk. A failed local save leaves it recoverable.
   */
  async applyPasswordProjectNativeDeletion(operationId: string, expectedScope: string,
    execute: (record: PasswordProjectRemovalRecord) => Promise<Mdbx2ObjectBatchResult>): Promise<PasswordProjectRemovalRecord> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(candidate => candidate.id === operationId);
      if (!record?.nativeDeletion || record.nativeDeletion.intent.operationScope !== expectedScope)
        throw new Error('密码项目删除请求已变化，请重新读取恢复记录。');
      await assertPasswordProjectNativeDeletionScope(record);
      if (record.status === 'completed') return record;
      assertPasswordProjectNativeDeletionReady(state, record);
      const result = await execute(structuredClone(record));
      const mutations = record.nativeDeletion.intent.mutations;
      if (!result.operationId || !result.commitId || result.items.length !== mutations.length
        || result.items.some((item, index) => item.kind !== 'delete' || item.logicalObjectId !== mutations[index].logicalObjectId
          || `native:${item.objectId}` !== item.logicalObjectId)) throw new Error('密码项目删除回执与保存的请求不一致。');
      const next: PasswordProjectRemovalRecord = { ...record, status: 'completed', updatedAt: new Date(this.now()).toISOString(),
        nativeDeletion: { ...record.nativeDeletion, receipt: { operationId: result.operationId, commitId: result.commitId } } };
      const pendingIds = new Set(record.nativeDeletion.pendingMutations.map(mutation => mutation.id));
      state.mutationQueue = state.mutationQueue.filter(mutation => !pendingIds.has(mutation.id));
      const removedIds = new Set(record.removed.map(row => row.id));
      state.items = state.items.map(row => removedIds.has(row.id) ? { ...row, providerRefs: row.providerRefs.map(ref =>
        ref.providerId === record.nativeDeletion!.intent.providerId ? { ...ref, revision: result.commitId! } : ref) } : row);
      state.passwordProjectRemovals = journal.map(candidate => candidate.id === operationId ? next : candidate);
      readPasswordProjectRemovalJournal([next]);
      state.updatedAt = next.updatedAt;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(next);
    });
  }

  /** Only replay a proven commit here; later local edits never authorize a new delete. */
  async acknowledgeCommittedPasswordProjectDeletion(operationId: string, expectedScope: string,
    confirm: (record: PasswordProjectRemovalRecord, restores: NonNullable<Mdbx2RestoreRecord['reapply']>[])
      => Promise<{ result: Mdbx2ObjectBatchResult; restores: Mdbx2RestoreRecord[] }>): Promise<PasswordProjectRemovalRecord> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(row => row.id === operationId);
      if (!record?.nativeDeletion || record.nativeDeletion.intent.operationScope !== expectedScope)
        throw new Error('密码项目删除请求已变化，请重新读取恢复记录。');
      await assertPasswordProjectNativeDeletionScope(record);
      if (record.status === 'completed') return structuredClone(record);
      assertPasswordProjectRemovalBindings(state, record);
      const native = record.nativeDeletion, providerId = native.intent.providerId;
      // Queue IDs are reused by later edits. Consume only the exact saved delete,
      // never an update or a newer deletion which happens to reuse its ID.
      const remainingQueue = state.mutationQueue.filter(row => !native.pendingMutations.some(saved => {
        if (!sameRemovalMutation(row, saved)) return false;
        const current = state.items.find(item => item.id === saved.itemId), original = record.removed.find(item => item.id === saved.itemId)!;
        return Boolean(current?.deletedAt === native.deletedAt && current.updatedAt === native.deletedAt
          && sameRemovalObject(current, original, providerId));
      }));
      const reapply = record.removed.flatMap(original => {
        const current = state.items.find(row => row.id === original.id);
        return current?.kind === 'login' && !current.deletedAt && sameRemovalObject(current, original, providerId)
          ? [{ deletionOperationId: record.id, item: current, pendingMutations: remainingQueue.filter(row => row.itemId === current.id) }] : [];
      });
      const verified = await confirm(structuredClone(record), structuredClone(reapply));
      const result = verified.result, mutations = native.intent.mutations;
      if (!result.alreadyCommitted || !result.operationId || !result.commitId || result.items.length !== mutations.length
        || result.items.some((row, index) => row.kind !== 'delete' || row.logicalObjectId !== mutations[index].logicalObjectId
          || `native:${row.objectId}` !== row.logicalObjectId)) throw new Error('缺少与原请求一致的已提交删除回执。');
      const restores = readMdbx2RestoreJournal(verified.restores);
      if (restores.length !== reapply.length) throw new Error('后续本地恢复请求不完整。');
      for (const desired of reapply) {
        const original = record.removed.find(row => row.id === desired.item.id)!;
        const restore = restores.find(row => row.source.id === desired.item.id);
        const source = { ...original, deletedAt: native.deletedAt, updatedAt: native.deletedAt,
          providerRefs: original.providerRefs.map(ref => ref.providerId === providerId ? { ...ref, revision: result.commitId } : ref) };
        if (!restore || restore.status !== 'prepared' || JSON.stringify(restore.source) !== JSON.stringify(source)
          || JSON.stringify(restore.reapply) !== JSON.stringify(desired)
          || JSON.stringify(restore.provider) !== JSON.stringify(record.providerBindings.find(row => row.id === providerId))
          || restore.intent.objectTypeId !== 'login' || restore.intent.writeRevision.vaultId !== native.intent.writeRevision.vaultId)
          throw new Error('后续本地恢复请求与当前编辑不一致。');
        await assertMdbx2RestoreScope(restore);
      }
      const priorRestores = readMdbx2RestoreJournal(state.mdbx2Restores);
      const pendingRestores = priorRestores.filter(row => row.status === 'prepared');
      if (pendingRestores.length + restores.length > 80) throw new Error('待完成的原生恢复操作过多。');
      const next: PasswordProjectRemovalRecord = { ...record, status: 'completed', updatedAt: new Date(this.now()).toISOString(),
        nativeDeletion: { ...native, receipt: { operationId: result.operationId, commitId: result.commitId } } };
      state.passwordProjectRemovals = journal.map(row => row.id === record.id ? next : row);
      state.mdbx2Restores = readMdbx2RestoreJournal([...pendingRestores, ...priorRestores.filter(row => row.status === 'completed').slice(-19), ...restores]);
      state.mutationQueue = remainingQueue;
      state.items = state.items.map(current => {
        const original = record.removed.find(row => row.id === current.id);
        if (!original || !current.deletedAt || !sameRemovalObject(current, original, providerId)) return current;
        const ref = current.providerRefs.find(row => row.providerId === providerId)!;
        if (ref.revision !== original.providerRefs.find(row => row.providerId === providerId)!.revision) return current;
        return { ...current, providerRefs: current.providerRefs.map(row => row.providerId === providerId ? { ...row, revision: result.commitId } : row) };
      });
      readPasswordProjectRemovalJournal([next]);
      state.updatedAt = next.updatedAt;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(next);
    });
  }

  /** Completion follows acknowledged provider deletion; a failed delete remains retryable. */
  async completePasswordProjectRemoval(operationId: string): Promise<PasswordProjectRemovalRecord> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readPasswordProjectRemovalJournal(state.passwordProjectRemovals);
      const record = journal.find(candidate => candidate.id === operationId);
      if (!record) throw new Error('找不到密码项目移除操作。');
      if (record.status === 'completed') return record;
      if (record.status !== 'deleting') throw new Error('密码项目尚未完成移除校验。');
      if (record.nativeDeletion) throw new Error('密码项目原生删除必须确认已保存请求的提交回执。');
      if (record.bitwardenDeletion) throw new Error('Bitwarden 项目删除必须通过对应协调器确认已保存请求的结果。');
      assertPasswordProjectRemovalBindings(state, record);
      const ids = new Set(record.removed.map(item => item.id));
      if (state.items.some(item => ids.has(item.id) && !item.deletedAt)
        || state.mutationQueue.some(mutation => ids.has(mutation.itemId)) || state.providerConflicts.some(conflict => ids.has(conflict.itemId)))
        throw new Error('部分密码尚未完成远端移除，请重试同步。');
      const next: PasswordProjectRemovalRecord = { ...record, status: 'completed', updatedAt: new Date(this.now()).toISOString() };
      state.passwordProjectRemovals = journal.map(candidate => candidate.id === operationId ? next : candidate);
      await this.persist(state, key, envelope.kdf);
      return next;
    });
  }

  async recordPasskeyUse(itemId: string, usedAt: string, expected?: PasskeyItem): Promise<PasskeyItem> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const item = state.items.find((candidate): candidate is PasskeyItem => candidate.id === itemId && candidate.kind === "passkey" && !candidate.deletedAt);
      if (!item || item.archivedAt) throw new Error("Passkey 不存在或已被删除。");
      if (expected && (!samePasskeySigningIdentity(expected, item) || expected.signCount !== item.signCount)) {
        throw new Error("登录期间 Passkey 已变化，请重新发起登录。");
      }
      if (expected) {
        assertPasskeyCounterNotRegressed(item);
        assertPasskeyCounterNotRegressed(item, expected);
      }
      // Usage is separate from counter commits performed before signing.
      // Changing updatedAt here would make every login look like a remote database edit.
      const updated: PasskeyItem = { ...item, lastUsedAt: usedAt, useCount: (item.useCount || 0) + 1 };
      state.items = state.items.map((candidate) => candidate.id === itemId ? updated : candidate);
      state.updatedAt = usedAt;
      await this.persist(state, key, envelope.kdf);
      return updated;
    });
  }

  /** Internal compare-and-set; never exposed as a runtime command. */
  async advanceLocalPasskeyCounter(expected: PasskeyItem): Promise<PasskeyItem> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext();
      const item = state.items.find((candidate): candidate is PasskeyItem => candidate.id === expected.id && candidate.kind === "passkey");
      if (!item || item.deletedAt || item.archivedAt || !samePasskeySigningIdentity(expected, item) || expected.signCount !== item.signCount || expected.updatedAt !== item.updatedAt) {
        throw new Error("登录期间 Passkey 已变化，请重新发起登录。");
      }
      if (resolvePasskeyOwnership(item, state.providers).kind !== "local") {
        throw new Error("此 Passkey 需要先确认密码源的签名计数。");
      }
      assertPasskeyCounterNotRegressed(item);
      assertPasskeyCounterNotRegressed(item, expected);
      const signCount = nextPasskeyCounter(item.signCount);
      if (!signCount) return item;
      const now = new Date(Math.max(this.now(), (Date.parse(item.updatedAt) || 0) + 1)).toISOString();
      const updated = { ...item, signCount, signCountHighWaterMark: signCount, updatedAt: now };
      state.items = state.items.map(candidate => candidate.id === item.id ? updated : candidate);
      state.updatedAt = now;
      // Persist before signing. Cancellation may skip a number, never reuse one.
      await this.persist(state, key, envelope.kdf);
      return updated;
    });
  }

  /** Internal compare-and-set; never exposed as a runtime command. */
  async advanceFilePasskeyCounter(expected: PasskeyItem, expectedAccount: ProviderAccount): Promise<PasskeyItem> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext(false, [expected.id]);
      const item = state.items.find((candidate): candidate is PasskeyItem => candidate.id === expected.id && candidate.kind === "passkey");
      if (!item || item.deletedAt || item.archivedAt || !samePasskeySigningIdentity(expected, item) || expected.signCount !== item.signCount || expected.updatedAt !== item.updatedAt) {
        throw new Error("登录期间 Passkey 已变化，请重新发起登录。");
      }
      const ownership = resolvePasskeyOwnership(item, state.providers);
      if ((ownership.kind !== "database" && ownership.kind !== "snapshot") || !ownership.account.enabled || !ownership.reference.remoteId
        || !sameProviderBinding(expectedAccount, ownership.account) || ownership.account.kind === "mdbx-legacy") {
        throw new Error("Passkey 密码源尚未完成同步或已变化。");
      }
      if (state.mutationQueue.some(mutation => mutation.providerId === ownership.account.id && mutation.itemId === item.id)) {
        throw new Error("此 Passkey 仍有未完成的同步。");
      }
      assertPasskeyCounterNotRegressed(item);
      assertPasskeyCounterNotRegressed(item, expected);
      const signCount = nextPasskeyCounter(item.signCount);
      if (!signCount) return item;
      const now = new Date(Math.max(this.now(), (Date.parse(item.updatedAt) || 0) + 1)).toISOString();
      const updated = { ...item, signCountHighWaterMark: Math.max(passkeyCounterHighWaterMark(item), item.signCount), signCount, updatedAt: now };
      state.items = state.items.map(candidate => candidate.id === item.id ? updated : candidate);
      queueProviderMutation(state, updated, ownership.account.id, "update", now);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return updated;
    });
  }

  /** Internal compare-and-set; never exposed as a runtime command. */
  async advanceBitwardenPasskeyCounter(expected: PasskeyItem): Promise<PasskeyItem> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const item = state.items.find((candidate): candidate is PasskeyItem => candidate.id === expected.id && candidate.kind === "passkey");
      if (!item || item.deletedAt || item.archivedAt || !samePasskeySigningIdentity(expected, item) || expected.signCount !== item.signCount || expected.updatedAt !== item.updatedAt) {
        throw new Error("登录期间 Passkey 已变化，请重新发起登录。");
      }
      const ownership = resolvePasskeyOwnership(item, state.providers);
      if (ownership.kind !== "bitwarden" || !ownership.account.enabled || !ownership.reference.remoteId || !ownership.reference.revision) {
        throw new Error("Bitwarden Passkey 尚未完成同步。");
      }
      assertPasskeyCounterNotRegressed(item);
      const signCount = nextBitwardenPasskeyCounter(item.signCount);
      if (!signCount) return item;
      const now = new Date(Math.max(this.now(), (Date.parse(item.updatedAt) || 0) + 1)).toISOString();
      const updated = { ...item, signCountHighWaterMark: Math.max(passkeyCounterHighWaterMark(item), item.signCount), signCount, updatedAt: now };
      state.items = state.items.map(candidate => candidate.id === item.id ? updated : candidate);
      queueProviderMutation(state, updated, ownership.account.id, "update", now);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return updated;
    });
  }

  async importItems(items: VaultItem[]): Promise<VaultItem[]> {
    return this.runExclusive(async () => {
      const imported = validateImportedItems(items);
      const { state, envelope, key } = await this.mutableUserContext(false, imported.map(item => item.id), imported.flatMap(item => item.providerRefs.map(ref => ref.providerId)));
      const providerIds = new Set(state.providers.map((provider) => provider.id));
      for (const item of imported) assertApiTokenDestination(item, state.providers);
      if (imported.some((item) => item.providerRefs.some((reference) => !providerIds.has(reference.providerId)))) {
        throw new Error("导入项目引用了当前密码库中不存在的密码源。");
      }
      const now = new Date(this.now()).toISOString();
      const existingById = new Map(state.items.map((item) => [item.id, item]));
      const replacements = new Map<string, VaultItem>();
      const additions: VaultItem[] = [];
      const committed: VaultItem[] = [];
      const providersById = new Map(state.providers.map((provider) => [provider.id, provider]));
      const queuedByProviderItem = new Map(state.mutationQueue.map((mutation) => [`${mutation.providerId}\u0000${mutation.itemId}`, mutation]));
      for (const item of imported) {
        const existing = existingById.get(item.id);
        if (existing?.kind === "opaque" || item.kind === "opaque" && item.providerRefs.length) throw new Error("只读项目不能通过导入改写或上传。");
        let normalized = {
          ...item,
          createdAt: existing?.createdAt || item.createdAt || now,
          updatedAt: now,
          providerRefs: item.providerRefs || []
        } as VaultItem;
        if (existing?.kind === "passkey" && normalized.kind === "passkey") normalized = preservePasskeyCounterHistory(existing, normalized);
        if (existing) replacements.set(item.id, normalized);
        else additions.push(normalized);
        queueImportedProviderMutations(normalized, providersById, queuedByProviderItem, now);
        committed.push(normalized);
      }

      // Preserve the previous per-item prepend semantics for new imports while
      // replacing existing records in place without repeated array rebuilds.
      state.items = [...additions.reverse(), ...state.items.map((item) => replacements.get(item.id) || item)];
      state.mutationQueue = [...queuedByProviderItem.values()];
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return committed.map(item => state.items.find(row => row.id === item.id)!);
    });
  }

  /**
   * Adopts Objects already committed by the MDBX2 Core. Keeping this separate from `importItems`
   * prevents a successful Native Host write from being queued a second time as a local mutation.
   */
  async readMdbx2MoveFinalizations(operationId?: string): Promise<Mdbx2MoveFinalizationRecord[]> {
    const state = await this.readState();
    return readMdbx2MoveJournal(state.mdbx2MoveFinalizations).filter(record => !operationId || record.operationId === operationId);
  }

  /** Persist before native write or source deletion. Caller must verify both Native vault IDs. */
  async stageMdbx2MoveFinalization(input: Mdbx2MoveFinalizationRecord): Promise<void> {
    const [record] = readMdbx2MoveJournal([input]);
    if (record.status === "completed" || record.sourceDeletion) throw new Error("移动恢复记录无效，已保留原始数据。");
    await this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const records = readMdbx2MoveJournal(state.mdbx2MoveFinalizations);
      const existing = records.find(item => item.id === record.id);
      if (existing) {
        if (JSON.stringify({ ...existing, status: record.status }) !== JSON.stringify(record)
          || existing.status === "writing" && record.status !== "writing"
          || existing.status !== "writing" && record.status === "writing") throw new Error("移动操作与已保存的恢复记录不一致。");
        return;
      }
      for (const entry of record.entries) {
        const current = state.items.find(item => item.id === entry.expected.id);
        if (!current || JSON.stringify(current) !== JSON.stringify(entry.expected)) throw new Error(`项目「${entry.expected.title || entry.expected.id}」在传输期间发生变化，请重新读取后重试。`);
      }
      const sourceIds = new Set(record.entries.map(entry => entry.expected.id));
      if (records.some(item => item.status !== "completed" && item.entries.some(entry => sourceIds.has(entry.expected.id)))
        || readBitwardenBatches(state.bitwardenBatchTransfers).some(batch => batch.status === 'writing'
          && batch.units.some(unit => unit.sources.some(source => sourceIds.has(source.id))))) {
        throw new Error("请先恢复未完成的移动操作。");
      }
      // Retain every unfinished operation; only completed receipts may age out.
      const pending = records.filter(item => item.status !== "completed");
      if (pending.length >= 100) throw new Error("请先恢复未完成的移动操作。");
      const completedSlots = 99 - pending.length;
      const completed = completedSlots ? records.filter(item => item.status === "completed").slice(-completedSlots) : [];
      state.mdbx2MoveFinalizations = [...pending, ...completed, record];
      await this.persist(state, key, envelope.kdf);
    });
  }

  /** Atomically promote a saved write intent after native receipt and attachment verification. */
  async prepareMdbx2MoveFinalization(input: Mdbx2MoveFinalizationRecord): Promise<void> {
    const [record] = readMdbx2MoveJournal([input]);
    if (record.status !== "prepared" || !record.writeIntent || !record.attachments) throw new Error("移动恢复记录无效，已保留原始数据。");
    await this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const records = readMdbx2MoveJournal(state.mdbx2MoveFinalizations);
      const existing = records.find(item => item.id === record.id);
      // Only the committed results and verified attachment proofs may change phases.
      const identity = (value: Mdbx2MoveFinalizationRecord) => JSON.stringify({ ...value, status: undefined,
        attachments: undefined, entries: value.entries.map(entry => ({ expected: entry.expected, action: entry.action })) });
      if (!existing || identity(existing) !== identity(record)) throw new Error("移动操作与已保存的恢复记录不一致。");
      if (existing.status !== "writing") {
        if (JSON.stringify({ ...existing, status: "prepared" }) !== JSON.stringify(record)) throw new Error("移动操作与已保存的恢复记录不一致。");
        return;
      }
      for (const entry of record.entries) {
        const current = state.items.find(item => item.id === entry.expected.id);
        if (!current || JSON.stringify(current) !== JSON.stringify(entry.expected)) throw new Error(`项目「${entry.expected.title || entry.expected.id}」在传输期间发生变化，请重新读取后重试。`);
      }
      state.mdbx2MoveFinalizations = records.map(item => item.id === record.id ? record : item);
      await this.persist(state, key, envelope.kdf);
    });
  }

  /** Save the exact deletion after read-only native verification, before IO that
   * can remove sources. A later revision must never overwrite this intent. */
  async prepareMdbx2SourceDeletion(id: string, input: Mdbx2SourceDeletionIntent): Promise<Mdbx2MoveFinalizationRecord> {
    const intent = readMdbx2SourceDeletionIntent(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const records = readMdbx2MoveJournal(state.mdbx2MoveFinalizations), record = records.find(row => row.id === id);
      const source = record && state.providers.find(row => row.id === record.sourceProviderId);
      if (!record || record.status === 'writing' || !record.attachments || !source) throw new Error('移动来源删除尚未准备。');
      await assertMdbx2SourceDeletionScope(intent, source, record.entries.map(row => row.expected), record.operationId, record.targetProviderId, record.sourceVaultId);
      if (record.sourceDeletion) {
        if (await transferIdentityHash(record.sourceDeletion) !== await transferIdentityHash(intent)) throw new Error('不能覆盖已保存的来源删除请求。');
        return structuredClone(record);
      }
      if (record.status !== 'prepared') throw new Error('移动来源删除阶段无效。');
      assertMdbx2MoveSourcesCurrent(state, record);
      record.sourceDeletion = intent;
      state.mdbx2MoveFinalizations = readMdbx2MoveJournal(records);
      await this.persist(state, key, envelope.kdf);
      return structuredClone(record);
    });
  }

  async applyCompletedMdbx2Transfer(
    entries: CompletedMdbx2TransferEntry[],
    targetProviderId?: string,
    deleteSources?: (pendingMoves: readonly CompletedMdbx2TransferEntry[], providers: readonly ProviderAccount[]) => Promise<void>,
    finalizationId?: string
  ): Promise<VaultItem[]> {
    return this.runExclusive(async () => {
      if (!Array.isArray(entries) || entries.length < 1 || entries.length > 200) throw new Error("MDBX2 批量传输结果数量无效。");
      const { state, envelope, key } = await this.mutableContext();
      const journal = finalizationId ? readMdbx2MoveJournal(state.mdbx2MoveFinalizations) : undefined;
      const finalization = journal?.find(record => record.id === finalizationId);
      if (finalizationId && (!finalization || finalization.status === "writing" || finalization.targetProviderId !== targetProviderId || JSON.stringify(finalization.entries) !== JSON.stringify(entries))) {
        throw new Error("移动操作与已保存的恢复记录不一致。");
      }
      const currentById = new Map(state.items.map((item) => [item.id, item]));
      const resultIds = new Set<string>();
      const sourceIds = new Set<string>();
      const pendingMoves: CompletedMdbx2TransferEntry[] = [];
      const pendingEntries: CompletedMdbx2TransferEntry[] = [];
      const existingById = new Map(state.items.map((item) => [item.id, item]));
      for (const entry of entries) {
        if (!entry || !entry.expected || !entry.result || (entry.action !== "copy" && entry.action !== "move")) throw new Error("MDBX2 批量传输结果格式无效。");
        if (sourceIds.has(entry.expected.id)) throw new Error("MDBX2 批量传输结果包含重复项目 ID。");
        sourceIds.add(entry.expected.id);
        const current = currentById.get(entry.expected.id);
        const sameMoveIdentity = entry.action === "move" && entry.result.id === entry.expected.id;
        const existingResult = sameMoveIdentity ? undefined : existingById.get(entry.result.id);
        if (existingResult && JSON.stringify(existingResult) !== JSON.stringify(entry.result)) throw new Error(`目标项目「${entry.result.title || entry.result.id}」已存在不同内容。`);
        if (sameMoveIdentity && current && JSON.stringify(current) === JSON.stringify(entry.result)) {
          // A response-loss retry has already adopted this move.
        } else if (!existingResult && (!current || JSON.stringify(current) !== JSON.stringify(entry.expected))) {
          throw new Error(`项目「${entry.expected.title || entry.expected.id}」在传输期间发生变化，请重新读取后重试。`);
        }
        if (!existingResult && !(sameMoveIdentity && current && JSON.stringify(current) === JSON.stringify(entry.result))) {
          const historyIssue = mdbx2PasswordHistoryTransferBlockReason(entry.expected, entry.action, targetProviderId);
          if (historyIssue) throw new Error(historyIssue);
          if (entry.expected.kind === 'login' && entry.expected.passwordHistory?.length) {
            const source = entry.expected.providerRefs[0];
            const target = entry.result.providerRefs.find(reference => reference.providerId === targetProviderId);
            if (!sameMoveIdentity || source?.remoteId !== target?.remoteId || entry.result.kind !== 'login'
              || JSON.stringify(entry.expected.passwordHistory) !== JSON.stringify(entry.result.passwordHistory)
              || entry.expected.passwordHistoryIncomplete !== entry.result.passwordHistoryIncomplete) {
              throw new Error('MDBX2 分类移动未保留原生项目身份或密码历史，来源项目已保留。');
            }
          }
          pendingEntries.push(entry);
          if (entry.action === "move") pendingMoves.push(entry);
        }
        if (resultIds.has(entry.result.id)) throw new Error("MDBX2 批量传输结果包含重复项目 ID。");
        resultIds.add(entry.result.id);
        if (entry.action === "copy" && entry.result.id === entry.expected.id && !existingResult) throw new Error("MDBX2 复制结果不能复用来源项目 ID。");
        const targetReference = entry.result.providerRefs.find((reference) => targetProviderId ? reference.providerId === targetProviderId && Boolean(reference.remoteId) : Boolean(reference.remoteId));
        if (!targetReference) throw new Error("MDBX2 批量传输结果缺少已提交的远端 Object 标识。");
      }
      // Validate every member before an external deletion can begin. The callback must
      // commit the source group atomically and support operation-ID recovery on retry.
      if (!pendingEntries.length && (!finalization || finalization.status === "completed")) return entries.map(entry => structuredClone(entry.result));
      if (finalization && pendingMoves.length) assertMdbx2MoveSourcesCurrent(state, finalization);
      // Supply a detached snapshot from this lock; callbacks must not re-enter service reads.
      if (pendingMoves.length && deleteSources) await deleteSources(pendingMoves, structuredClone(state.providers));
      const replaceById = new Map(pendingEntries.filter((entry) => entry.action === "move").map((entry) => [entry.expected.id, entry.result]));
      const copies = pendingEntries.filter((entry) => entry.action === "copy").map((entry) => entry.result);
      state.items = [
        ...copies.slice().reverse(),
        ...state.items.map((item) => replaceById.get(item.id) || item)
      ];
      const affectedIds = new Set(pendingEntries.flatMap((entry) => entry.action === "move" ? [entry.expected.id, entry.result.id] : [entry.result.id]));
      state.mutationQueue = state.mutationQueue.filter((mutation) => !affectedIds.has(mutation.itemId));
      state.providerConflicts = state.providerConflicts.filter((conflict) => !affectedIds.has(conflict.itemId));
      state.updatedAt = new Date(this.now()).toISOString();
      if (finalization) {
        finalization.status = "completed";
        state.mdbx2MoveFinalizations = journal;
      }
      await this.persist(state, key, envelope.kdf);
      return entries.map((entry) => structuredClone(entry.result));
    });
  }

  /**
   * Deletes a foreign source and adopts a committed MDBX2 result while holding the vault mutation
   * lock. If persistence fails after the provider deletion, retrying the same entry is idempotent:
   * the already-adopted result is returned or the source deletion callback is invoked again.
   */
  async finalizeCompletedMdbx2Transfer(
    entry: CompletedMdbx2TransferEntry,
    targetProviderId: string,
    deleteSource?: (providers: readonly ProviderAccount[]) => Promise<void>
  ): Promise<VaultItem> {
    const results = await this.applyCompletedMdbx2Transfer([entry], targetProviderId,
      deleteSource ? async (_pending, providers) => deleteSource(providers) : undefined);
    return results[0];
  }

  async readMdbx2Restores(): Promise<Mdbx2RestoreRecord[]> {
    return readMdbx2RestoreJournal(await this.readProjection(state => state.mdbx2Restores));
  }

  async readMdbx2RestoreBatches(): Promise<Mdbx2RestoreBatchRecord[]> {
    return readMdbx2RestoreBatchJournal(await this.readProjection(state => state.mdbx2RestoreBatches));
  }

  async readMdbx2DeletionCancellations(): Promise<Mdbx2DeletionCancellation[]> {
    return readMdbx2DeletionCancellations((await this.readState()).mdbx2DeletionCancellations);
  }

  async replayMdbx2DeletionCancellation(operationId: string, expected?: Mdbx2RestoreBatchRequest): Promise<VaultItem[] | undefined> {
    return replayMdbx2DeletionCancellation(await this.readState(), operationId, expected);
  }

  async cancelPendingMdbx2ProjectDeletion(input: Mdbx2RestoreBatchRequest, expected: LoginItem[], account: ProviderAccount,
    verifyStillActive: () => Promise<void>): Promise<VaultItem[]> {
    const request = readMdbx2RestoreBatchRequest(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const replay = replayMdbx2DeletionCancellation(state, request.operationId, request);
      if (replay) return replay;
      const fail = () => new Error('删除结果或项目成员已变化，请先同步后再恢复。');
      const ids = new Set(Object.keys(request.expected));
      const provider = state.providers.find(row => row.id === request.providerId);
      const sources = state.items.filter((row): row is LoginItem => row.kind === 'login' && ids.has(row.id));
      const first = sources.find(row => row.id === request.anchorItemId);
      if (!first?.passwordGroupId || sources.length !== ids.size || expected.length !== ids.size
        || new Set(expected.map(row=>row.id)).size !== ids.size || account.kind !== 'mdbx2' || !provider?.enabled
        || account.id !== request.providerId || !sameProviderBinding(provider, account)
        || provider.config.nativeVaultId !== account.config.nativeVaultId
        || sources.some(row => row.deletedAt !== request.deletedAt || row.updatedAt !== request.expected[row.id]
          || JSON.stringify(row) !== JSON.stringify(expected.find(item=>item.id===row.id))
          || passwordGroupKey(row) !== passwordGroupKey(first) || row.providerRefs.length !== 1 || row.providerRefs[0].providerId !== provider.id)
        || state.items.some(row => row.kind === 'login' && passwordGroupKey(row) === passwordGroupKey(first)
          && (!row.deletedAt || row.deletedAt === request.deletedAt) && !ids.has(row.id))) throw fail();
      const batches = readMdbx2RestoreBatchJournal(state.mdbx2RestoreBatches);
      if (batches.some(row => row.id === request.operationId)) throw fail();
      if (batches.some(row=>row.status==='prepared' && passwordGroupKey(row.members[0].source as LoginItem)===passwordGroupKey(first))) throw fail();
      assertNoMdbx2RestoreBatchOverlap(state, ids);
      if (readMdbx2RestoreJournal(state.mdbx2Restores).some(row=>row.status==='prepared' && ids.has(row.source.id))
        || pendingRemovalTouches(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), ids)
        || readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(row=>row.status!=='completed'
          && row.entries.some(entry=>ids.has(entry.expected.id)))
        || state.providerConflicts.some(row=>ids.has(row.itemId))) throw fail();
      const mutations=state.mutationQueue.filter(row=>ids.has(row.itemId));
      const remoteIds=sources.map(row=>row.providerRefs[0].remoteId).filter(Boolean);
      if(new Set(remoteIds).size!==remoteIds.length) throw fail();
      for(const source of sources) {
        const own=mutations.filter(row=>row.itemId===source.id), ref=source.providerRefs[0];
        if(own.length>1 || ref.remoteId && own.length!==1 || own.some(row=>row.providerId!==provider.id || row.operation!=='delete')) throw fail();
      }
      if(state.providerMutationReceipts.some(receipt=>ids.has(receipt.itemId)
        && (receipt.stage!=='prepared' || receipt.operation!=='delete' || !mutations.some(row=>row.id===receipt.mutationId)))) throw fail();
      // This callback reads only Native state. It must never reenter this service lock.
      await verifyStillActive();
      const now=new Date(Math.max(this.now(),...sources.map(row=>Date.parse(row.updatedAt)+1))).toISOString();
      const restored=sources.map(row=>({...row,deletedAt:undefined,updatedAt:now}));
      const byId=new Map(restored.map(row=>[row.id,row]));
      state.items=state.items.map(row=>byId.get(row.id)||row);
      state.mutationQueue=state.mutationQueue.filter(row=>!mutations.some(removed=>removed.id===row.id));
      state.providerMutationReceipts=state.providerMutationReceipts.filter(row=>!mutations.some(removed=>removed.id===row.mutationId));
      for(const row of restored) {
        const ref=row.providerRefs[0];
        if(!ref.remoteId) queueProviderMutation(state,row,provider.id,'create',now);
        else if(!ref.etag || ref.etag!==mdbx2ItemFingerprint(row)) queueProviderMutation(state,row,provider.id,'update',now);
      }
      state.mdbx2DeletionCancellations=[...readMdbx2DeletionCancellations(state.mdbx2DeletionCancellations).slice(-99),
        {version:1,request,title:first.title,completedAt:now}];
      state.updatedAt=now;
      // No preparation journal is needed: all state changes and the receipt share one save.
      await this.persist(state,key,envelope.kdf);
      return structuredClone(restored);
    });
  }

  async stageMdbx2RestoreBatch(input: Mdbx2RestoreBatchRecord, previousScope?: string): Promise<Mdbx2RestoreBatchRecord> {
    const [record] = readMdbx2RestoreBatchJournal([input]);
    if (record.status !== 'prepared') throw new Error('只能准备未提交的整组恢复请求。');
    await assertMdbx2RestoreBatchScope(record);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const records = readMdbx2RestoreBatchJournal(state.mdbx2RestoreBatches), old = records.find(row => row.id === record.id);
      if (readMdbx2DeletionCancellations(state.mdbx2DeletionCancellations).some(row=>row.request.operationId===record.id)) throw new Error('此恢复操作标识已用于撤销删除。');
      if (old && JSON.stringify(old) === JSON.stringify(record)) return structuredClone(old);
      // Refresh only the vault revision; member identities and complete snapshots stay immutable.
      const stable = (row: Mdbx2RestoreBatchRecord) => row.members.map(member => ({ ...member,
        intent: { ...member.intent, operationScope: '', writeRevision: { ...member.intent.writeRevision, revisionSha256: '' } } }));
      if (old && (old.status !== 'prepared' || old.operationScope !== previousScope || JSON.stringify(stable(old)) !== JSON.stringify(stable(record))
        || JSON.stringify(old.cancellation) !== JSON.stringify(record.cancellation)
        || JSON.stringify(old.request) !== JSON.stringify(record.request)))
        throw new Error('MDBX 整组恢复请求已变化。');
      if (!old && record.cancellation) {
        const { sources, pendingDeletions } = record.cancellation, ids = new Set(sources.map(row => row.id));
        const queue = state.mutationQueue.filter(row => ids.has(row.itemId));
        const nativeIds = new Set(record.members.map(row => row.source.id));
        if (sources.some(source => JSON.stringify(state.items.find(row => row.id === source.id)) !== JSON.stringify(source)
          || source.providerRefs[0].remoteId && !nativeIds.has(source.id) && !pendingDeletions.some(row => row.itemId === source.id))
          || queue.length !== pendingDeletions.length || queue.some(row => JSON.stringify(row) !== JSON.stringify(pendingDeletions.find(saved => saved.id === row.id)))
          || pendingDeletions.some(row => row.attempts > 0 && !nativeIds.has(row.itemId))
          || state.providerMutationReceipts.some(row => ids.has(row.itemId) && (row.stage !== 'prepared' || row.operation !== 'delete'
            || !pendingDeletions.some(saved => saved.id === row.mutationId && saved.itemId === row.itemId && saved.providerId === row.providerId))))
          throw new Error('项目的删除结果尚未确认，请先同步后再恢复。');
        const mutations = new Set(pendingDeletions.map(row => row.id));
        state.mutationQueue = state.mutationQueue.filter(row => !mutations.has(row.id));
        state.providerMutationReceipts = state.providerMutationReceipts.filter(row => !mutations.has(row.mutationId));
      }
      assertMdbx2RestoreBatchReady(state, record);
      const pending = records.filter(row => row.status === 'prepared' && row.id !== record.id);
      if (pending.length >= 80) throw new Error('待完成的整组恢复过多，请先完成已有操作。');
      state.mdbx2RestoreBatches = [...pending, ...records.filter(row => row.status === 'completed').slice(-19), record];
      readMdbx2RestoreBatchJournal(state.mdbx2RestoreBatches);
      await this.persist(state, key, envelope.kdf);
      return structuredClone(record);
    });
  }

  async applyMdbx2RestoreBatch(operationId: string, expectedScope: string,
    restore: (record: Mdbx2RestoreBatchRecord) => Promise<Mdbx2ObjectsRestoreResult>): Promise<VaultItem[]> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const records = readMdbx2RestoreBatchJournal(state.mdbx2RestoreBatches), record = records.find(row => row.id === operationId);
      if (!record || record.operationScope !== expectedScope) throw new Error('MDBX 整组恢复请求已变化。');
      await assertMdbx2RestoreBatchScope(record);
      if (record.status === 'completed') return mdbx2RestoreBatchSources(record).map(source => {
        const item = state.items.find(row => row.id === source.id);
        if (!item) throw new Error('恢复后的项目已被移除。');
        return structuredClone(item);
      });
      const deletedAgain = assertMdbx2RestoreBatchReady(state, record);
      const receipt = await restore(structuredClone(record));
      const completed: Mdbx2RestoreBatchRecord = { ...record, status: 'completed', receipt };
      readMdbx2RestoreBatchJournal([completed]);
      const restored = mdbx2RestoreBatchSources(record).map((source, index) => {
        const member = record.members.find(row => row.source.id === source.id);
        const local = deletedAgain[index] ? state.items.find(row => row.id === source.id)! : source;
        const now = new Date(Math.max(this.now(), Date.parse(local.updatedAt) + 1)).toISOString();
        return { ...local, deletedAt: deletedAgain[index] ? local.deletedAt : undefined, updatedAt: deletedAgain[index] ? local.updatedAt : now,
          providerRefs: local.providerRefs.map(ref => member && ref.providerId === member.provider.id ? { ...ref, revision: receipt.commitId,
            ...(deletedAgain[index] && !record.cancellation ? { etag: mdbx2ItemFingerprint(member.source) } : {}) } : ref) } as VaultItem;
      });
      const byId = new Map(restored.map(item => [item.id, item]));
      state.items = state.items.map(item => byId.get(item.id) || item);
      state.mdbx2RestoreBatches = records.map(row => row.id === record.id ? completed : row);
      if (record.cancellation) for (const item of restored) {
        if (item.deletedAt) continue;
        const ref = item.providerRefs[0];
        if (!ref.remoteId) queueProviderMutation(state, item, ref.providerId, 'create', item.updatedAt);
        else if (!ref.etag || ref.etag !== mdbx2ItemFingerprint(item)) queueProviderMutation(state, item, ref.providerId, 'update', item.updatedAt);
      }
      state.updatedAt = new Date(this.now()).toISOString();
      // All local members and the receipt are acknowledged in the same encrypted save.
      await this.persist(state, key, envelope.kdf);
      return structuredClone(restored);
    });
  }

  async cancelPendingMdbx2Deletion(expected: VaultItem, account: ProviderAccount,
    verifyStillActive: () => Promise<void>): Promise<VaultItem> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const provider = state.providers.find(row => row.id === account.id);
      const source = state.items.find(row => row.id === expected.id);
      const ref = source?.providerRefs.find(row => row.providerId === account.id);
      const mutations = state.mutationQueue.filter(row => row.itemId === expected.id);
      assertNoMdbx2RestoreBatchOverlap(state, new Set([expected.id]));
      if (!source?.deletedAt || source.kind === 'opaque' || !ref || account.kind !== 'mdbx2' || !provider?.enabled
        || !sameProviderBinding(provider, account) || provider.config.nativeVaultId !== account.config.nativeVaultId
        || JSON.stringify(source) !== JSON.stringify(expected) || mutations.length > 1
        || ref.remoteId && mutations.length !== 1
        || mutations.some(row => row.providerId !== account.id || row.operation !== 'delete')
        || state.providerConflicts.some(row => row.itemId === expected.id)
        || state.providerMutationReceipts.some(receipt => receipt.itemId === expected.id
          && (receipt.stage !== 'prepared' || receipt.operation !== 'delete' || receipt.providerId !== account.id
            || !mutations.some(row => row.id === receipt.mutationId)))
        || readMdbx2RestoreJournal(state.mdbx2Restores).some(row => row.status === 'prepared' && row.source.id === expected.id)
        || readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(row => row.status !== 'completed'
          && row.entries.some(entry => entry.expected.id === expected.id))
        || pendingRemovalTouches(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), new Set([expected.id])))
        throw new Error('删除结果尚未确认，请先同步后再恢复。');
      await verifyStillActive();
      const now = new Date(Math.max(this.now(), Date.parse(source.updatedAt) + 1)).toISOString();
      const restored = { ...source, deletedAt: undefined, updatedAt: now } as VaultItem;
      state.items = state.items.map(row => row.id === source.id ? restored : row);
      state.mutationQueue = state.mutationQueue.filter(row => !mutations.some(saved => saved.id === row.id));
      state.providerMutationReceipts = state.providerMutationReceipts.filter(row => !mutations.some(saved => saved.id === row.mutationId));
      if (!ref.remoteId) queueProviderMutation(state, restored, account.id, 'create', now);
      else if (!ref.etag || ref.etag !== mdbx2ItemFingerprint(restored)) queueProviderMutation(state, restored, account.id, 'update', now);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(restored);
    });
  }

  async stageMdbx2Restore(input: Mdbx2RestoreRecord, previousScope?: string): Promise<Mdbx2RestoreRecord> {
    const [record] = readMdbx2RestoreJournal([input]);
    if (record.status !== 'prepared') throw new Error('只能准备未提交的恢复请求。');
    await assertMdbx2RestoreScope(record);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const records = readMdbx2RestoreJournal(state.mdbx2Restores);
      const old = records.find(entry => entry.id === record.id);
      if (old && JSON.stringify(old) === JSON.stringify(record)) return old;
      if (old && (old.status !== 'prepared' || old.intent.operationScope !== previousScope
        || JSON.stringify(old.source) !== JSON.stringify(record.source) || JSON.stringify(old.provider) !== JSON.stringify(record.provider)
        || JSON.stringify(old.reapply) !== JSON.stringify(record.reapply)
        || JSON.stringify(old.supersededDeletion) !== JSON.stringify(record.supersededDeletion)
        || old.intent.objectId !== record.intent.objectId || old.intent.collectionId !== record.intent.collectionId
        || old.intent.objectTypeId !== record.intent.objectTypeId || old.intent.expectedHeadCommitId !== record.intent.expectedHeadCommitId
        || old.intent.writeRevision.vaultId !== record.intent.writeRevision.vaultId)) throw new Error('MDBX 恢复请求已变化。');
      if (!old && record.supersededDeletion) {
        const deletion = record.supersededDeletion;
        const queued = state.mutationQueue.filter(row => row.itemId === record.source.id);
        if (JSON.stringify(state.items.find(row => row.id === record.source.id)) !== JSON.stringify(record.source)
          || queued.length !== 1 || JSON.stringify(queued[0]) !== JSON.stringify(deletion)
          || state.providerMutationReceipts.some(row => row.itemId === record.source.id
            && (row.providerId !== record.provider.id || row.mutationId !== deletion.id || row.operation !== 'delete' || row.stage !== 'prepared'))
          || readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(row => row.status !== 'completed'
            && row.entries.some(entry => entry.expected.id === record.source.id)))
          throw new Error('删除结果尚未确认，请先同步后再恢复。');
        // Superseding the delete and staging restoration share one encrypted save.
        // A later delete creates a new queue entry and remains visible to recovery.
        state.mutationQueue = state.mutationQueue.filter(row => row.id !== deletion.id);
        state.providerMutationReceipts = state.providerMutationReceipts.filter(row => row.mutationId !== deletion.id);
      }
      assertMdbx2RestoreReady(state, record);
      const pending = records.filter(entry => entry.status === 'prepared' && entry.id !== record.id);
      if (pending.length >= 80 || pending.some(entry => entry.source.id === record.source.id)) throw new Error('此项目还有待完成的恢复操作。');
      state.mdbx2Restores = [...pending, ...records.filter(entry => entry.status === 'completed').slice(-19), record];
      await this.persist(state, key, envelope.kdf);
      return structuredClone(record);
    });
  }

  async applyMdbx2Restore(operationId: string, expectedScope: string,
    restore: (record: Mdbx2RestoreRecord) => Promise<Mdbx2ObjectRestoreResult>): Promise<VaultItem> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const records = readMdbx2RestoreJournal(state.mdbx2Restores);
      const record = records.find(entry => entry.id === operationId);
      if (!record || record.intent.operationScope !== expectedScope) throw new Error('MDBX 恢复请求已变化。');
      await assertMdbx2RestoreScope(record);
      if (record.status === 'completed') {
        const current = state.items.find(item => item.id === record.source.id);
        if (!current) throw new Error('恢复后的项目已被移除。');
        return structuredClone(current);
      }
      const deletedAgain = assertMdbx2RestoreReady(state, record);
      // Settle the durable request even when its response is unknown. A later
      // deletion stays queued; acknowledging restoration must never revive it.
      const receipt = await restore(structuredClone(record));
      const completed: Mdbx2RestoreRecord = { ...record, status: 'completed', receipt };
      readMdbx2RestoreJournal([completed]);
      const local = record.reapply || deletedAgain ? state.items.find(row => row.id === record.source.id)! : record.source;
      const now = new Date(Math.max(this.now(), Date.parse(local.updatedAt) + 1)).toISOString();
      const restored = { ...local, deletedAt: deletedAgain ? local.deletedAt : undefined, updatedAt: deletedAgain ? local.updatedAt : now, providerRefs: local.providerRefs.map(ref =>
        ref.providerId === record.provider.id ? { ...ref, revision: receipt.commitId,
          ...(record.reapply || deletedAgain ? { etag: mdbx2ItemFingerprint(record.source) } : {}) } : ref) } as VaultItem;
      state.items = state.items.map(item => item.id === restored.id ? restored : item);
      state.mdbx2Restores = records.map(entry => entry.id === record.id ? completed : entry);
      if (record.reapply && !deletedAgain && !state.mutationQueue.some(row => row.itemId === local.id && row.providerId === record.provider.id))
        queueProviderMutation(state, restored, record.provider.id, 'update', now);
      if (record.supersededDeletion && !deletedAgain) {
        const ref = restored.providerRefs.find(row => row.providerId === record.provider.id)!;
        if (!ref.etag || ref.etag !== mdbx2ItemFingerprint(restored)) queueProviderMutation(state, restored, record.provider.id, 'update', now);
      }
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(restored);
    });
  }

  async readKeePassProjectRestores() {
    return readKeePassProjectRestoreReceipts((await this.readState()).keepassProjectRestores);
  }

  async readKeePassProjectResolutions() {
    return readKeePassProjectResolutionIntents((await this.readState()).keepassProjectResolutionIntents);
  }

  async stageKeePassProjectResolution(input: Pick<KeePassProjectResolutionIntent, 'source' | 'request' | 'originals'>) {
    const request = structuredClone(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const intents = readKeePassProjectResolutionIntents(state.keepassProjectResolutionIntents);
      const candidate = readKeePassProjectResolutionIntents([{ ...request, version: 1, status: 'staged', createdAt: new Date(this.now()).toISOString() }])[0];
      const previous = intents.find(row => row.request.operationId === candidate.request.operationId);
      if (previous) {
        if (resolutionSnapshotKey([previous.source, previous.request, previous.originals]) !== resolutionSnapshotKey([request.source, request.request, request.originals]))
          throw new Error('冲突解决操作标识已用于其他选择。');
        return previous;
      }
      assertKeePassResolutionUnchanged(state, candidate);
      if (intents.some(row => row.source.id === candidate.source.id && ['staged', 'writing'].includes(row.status))
        || readKeePassProjectRemovalIntents(state.keepassProjectRemovalIntents).some(row => row.source.id === candidate.source.id && ['staged', 'writing'].includes(row.status)))
        throw new Error('此密码源已有待恢复操作。');
      state.keepassProjectResolutionIntents = readKeePassProjectResolutionIntents([...intents, candidate]);
      state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf);
      return structuredClone(candidate);
    });
  }

  async beginKeePassProjectResolution(operationId: string) {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const intents = readKeePassProjectResolutionIntents(state.keepassProjectResolutionIntents);
      const intent = intents.find(row => row.request.operationId === operationId);
      if (!intent) throw new Error('冲突解决记录不存在。');
      if (intent.status !== 'staged') return intent;
      assertKeePassResolutionUnchanged(state, intent); intent.status = 'writing';
      state.keepassProjectResolutionIntents = intents;
      state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf);
      return structuredClone(intent);
    });
  }

  async cancelKeePassProjectResolution(operationId: string) {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const intents = readKeePassProjectResolutionIntents(state.keepassProjectResolutionIntents);
      const intent = intents.find(row => row.request.operationId === operationId);
      if (!intent || !['staged', 'cancelled'].includes(intent.status)) throw new Error('冲突解决写入已开始，请先核对结果。');
      if (intent.status === 'cancelled') return intent;
      intent.status = 'cancelled'; state.keepassProjectResolutionIntents = intents;
      state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf); return structuredClone(intent);
    });
  }

  /** Internal only: caller holds provider/native/file queues and has successfully
   * proved that this operation has no durable file receipt. No item is restored. */
  async cancelUncommittedKeePassProjectResolution(operationId: string, requestHash: string) {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const intents = readKeePassProjectResolutionIntents(state.keepassProjectResolutionIntents);
      const intent = intents.find(row => row.request.operationId === operationId);
      if (!intent || intent.status === 'completed' || await keePassProjectResolutionRequestHash(intent.request) !== requestHash)
        throw new Error('冲突解决取消凭据不匹配。');
      if (intent.status === 'cancelled') return structuredClone(intent);
      const source = state.providers.find(row => row.id === intent.source.id);
      if (!source || !sameProviderBinding(source, intent.source) || source.config.databaseId !== intent.source.config.databaseId)
        throw new Error('冲突解决的密码源已变化。');
      intent.status = 'cancelled'; state.keepassProjectResolutionIntents = intents;
      state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf);
      return structuredClone(intent);
    });
  }

  async completeKeePassProjectResolution(operationId: string, input: {
    receipt: KeePassDurableMutationReceipt; projectionSha256: string; items: VaultItem[]; sourceRecords: ProviderSourceRecord[]; accountPatch?: Partial<ProviderAccount>;
  }) {
    const result = structuredClone(input), receipt = validateKeePassDurableMutationReceipt(result.receipt);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const intents = readKeePassProjectResolutionIntents(state.keepassProjectResolutionIntents);
      const intent = intents.find(row => row.request.operationId === operationId);
      if (!intent || !['writing', 'completed'].includes(intent.status) || receipt.operationId !== operationId || receipt.providerId !== intent.source.id
        || receipt.kind !== 'project-resolve' || receipt.result.type !== 'project-resolve' || receipt.result.reviewToken !== intent.request.reviewToken
        || receipt.intentSha256 !== await keePassProjectResolutionRequestHash(intent.request) || receipt.result.resolvedSha256 !== result.projectionSha256)
        throw new Error('冲突解决回执或文件投影不匹配。');
      if (intent.status === 'completed') {
        if (intent.resolvedSha256 !== result.projectionSha256) throw new Error('冲突解决回执版本不一致。');
        return intent;
      }
      const source = assertKeePassResolutionUnchanged(state, intent);
      const originals = new Map(intent.originals.map(item => [item.id, item]));
      if (new Set(result.items.map(item => item.id)).size !== result.items.length || result.items.some(item => !item.providerRefs.some(ref => ref.providerId === source.id)
        || state.items.some(existing => existing.id === item.id && !originals.has(existing.id)))
        || result.sourceRecords.some(row => row.providerId !== source.id)) throw new Error('冲突解决投影包含其他来源或重复项目。');
      for (const old of intent.originals) {
        const incoming = result.items.find(item => item.id === old.id);
        if (old.providerRefs.some(ref => ref.providerId !== source.id && (!incoming || !incoming.providerRefs.some(next => resolutionSnapshotKey(next) === resolutionSnapshotKey(ref)))))
          throw new Error('冲突解决不能移除其他密码源的引用。');
      }
      const merged = mergeProviderSyncItems(source.id, intent.originals, state.items, result.items, new Map(), true);
      if (merged.conflicts.length) throw new Error('冲突解决投影与当前密码库仍有冲突。');
      const incomingById = new Map(result.items.map(item => [item.id, item]));
      state.items = merged.items.map(item => {
        if (item.kind !== 'passkey') return item;
        const previous = originals.get(item.id), incoming = incomingById.get(item.id);
        const preserved = previous?.kind === 'passkey' ? preservePasskeyCounterHistory(previous, item) : item;
        // History-only observations are excluded from content comparisons but
        // must survive a resolution even when the merge retains local content.
        return incoming?.kind === 'passkey' ? preservePasskeyCounterHistory(incoming, preserved) : preserved;
      });
      replaceProviderSourceRecords(state, source.id, result.sourceRecords);
      const budgetError = sourceRecordsBudgetError(state.sourceRecords); if (budgetError) throw new Error(budgetError);
      if (result.accountPatch) {
        const updated = { ...source, ...result.accountPatch, id: source.id, kind: source.kind };
        if (!sameProviderBinding(source, updated) || updated.config.databaseId !== source.config.databaseId) throw new Error('冲突解决不能替换密码源。');
        state.providers = state.providers.map(row => row.id === source.id ? updated : row);
      }
      intent.status = 'completed'; intent.resolvedSha256 = result.projectionSha256; state.keepassProjectResolutionIntents = intents;
      state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf);
      return structuredClone(intent);
    });
  }

  /** Internal preparation, encrypted with the vault. Completed copy identities
   * are retained permanently; per-Cipher verification is not batch adoption. */
  async stageBitwardenCipherCopy(input: BitwardenCipherCopyRecord): Promise<BitwardenCipherCopyRecord> {
    const candidate = readBitwardenCipherCopies([input])[0];
    if (candidate.batchOperationId) throw new Error('整批传输必须共同保存后才能开始。');
    await validateBitwardenCopyFiles(candidate);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readBitwardenCipherCopies(state.bitwardenCipherCopies);
      assertBitwardenCopyTarget(state, candidate);
      const previous = journal.find(row => row.prepared.copyId === candidate.prepared.copyId);
      if (previous) {
        if (await transferIdentityHash(bitwardenCopyIntent(previous)) !== await transferIdentityHash(bitwardenCopyIntent(candidate)))
          throw new Error('Bitwarden 迁移操作身份已用于其他内容。');
        return previous;
      }
      if (candidate.stage !== 'prepared' || candidate.revision !== 0 || journal.length >= 1000)
        throw new Error('Bitwarden 迁移记录已满或初始状态无效。');
      if (candidate.sourceSnapshotSha256 !== await bitwardenCopySourceHash(state, candidate.sourceItemIds))
        throw new Error('Bitwarden 迁移来源已变化，请重新预览。');
      if (journal.some(row => row.stage !== 'verified' && row.sourceItemIds.some(id => candidate.sourceItemIds.includes(id))
        && row.target.id === candidate.target.id)) throw new Error('所选项目已有待恢复的 Bitwarden 副本。');
      state.bitwardenCipherCopies = [...journal, candidate];
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
      return structuredClone(candidate);
    });
  }

  /** Stage every accepted Cipher and its dependency graph in one encrypted write. */
  async stageBitwardenBatch(input: BitwardenBatchIntent, inputCopies: BitwardenCipherCopyRecord[]): Promise<BitwardenBatchIntent> {
    const batch = readBitwardenBatches([input])[0], copies = readBitwardenCipherCopies(inputCopies);
    if (bitwardenBatchKeptBoth(batch) || batch.status !== 'writing' || batch.requestHash !== await transferIdentityHash(batch.request)
      || batch.mdbxMoves?.some(group => group.deletion || group.receipt)
      || batch.keepassMoves?.some(group => group.deletion || group.receipt || group.publication)
      || batch.folders?.some(row => !['existing', 'prepared'].includes(row.stage))
      || copies.length !== batch.units.length || copies.some(row => row.stage !== 'prepared' || row.revision !== 0))
      throw new Error('Bitwarden 整批传输初始计划无效。');
    for (const row of copies) await validateBitwardenCopyFiles(row);
    if (copies.reduce((sum,row) => sum + row.files.reduce((n,file) => n + file.sizeBytes, 0), 0) > 16 * 1024 * 1024)
      throw new Error('Bitwarden 整批传输附件合计超过 16 MiB。');
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const batches = readBitwardenBatches(state.bitwardenBatchTransfers), journal = readBitwardenCipherCopies(state.bitwardenCipherCopies);
      const previous = batches.find(row => row.request.operationId === batch.request.operationId);
      if (previous) {
        if (previous.requestHash !== batch.requestHash || previous.status === 'cancelled') throw new Error('Bitwarden 整批操作身份已使用或取消。');
        return previous;
      }
      if (batches.length >= 1000 || journal.length + copies.length > 1000
        || batches.some(row => row.target.id === batch.target.id && row.status === 'writing')
        || copies.some(row => journal.some(old => old.prepared.copyId === row.prepared.copyId)))
        throw new Error('Bitwarden 目标有未完成传输或恢复记录已满。');
      const sourceIds = new Set(batch.units.flatMap(unit => unit.sources.map(source => source.id)));
      if (batches.some(old => old.status === 'writing' && old.keepassMoves?.some(prior => batch.keepassMoves?.some(next => sameKeePassMoveFile(prior.account, next.account)))))
        throw new Error('同一个 KeePass 文件已有待恢复的移动，请先恢复。');
      if (batches.some(old => old.status === 'writing' && (old.request.action === 'move' || batch.request.action === 'move')
        && old.units.some(unit => unit.sources.some(source => sourceIds.has(source.id))))
        || readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(old => old.status !== 'completed' && old.entries.some(entry => sourceIds.has(entry.expected.id))))
        throw new Error('来源已有未完成的移动，请先恢复。');
      assertBitwardenCopyTarget(state, copies[0]); assertBitwardenBatchCopies(state, batch, copies);
      if (batch.snapshotHash !== await bitwardenBatchSnapshotHash(state, batch.request)) throw new Error('整批预览后来源或目标已变化，请重新预览。');
      const selected = bitwardenTransferSelection(batch.request.itemIds, state.items, state.providers, batch.request.action);
      if (selected.selectedIds.length !== batch.plan.items.length || selected.selectedIds.some(id => !batch.plan.items.some(row => row.sourceItemId === id))
        || selected.components.some(group => group.some(id => batch.plan.items.find(row => row.sourceItemId === id)?.blockedReason)
          && group.some(id => !batch.plan.items.find(row => row.sourceItemId === id)?.blockedReason)))
        throw new Error('Bitwarden 整批计划缺少完整项目或关联，已停止创建。');
      for (const copy of copies) if (copy.sourceSnapshotSha256 !== await bitwardenBatchSourceHash(state, copy.sourceItemIds, [3, 5].includes(batch.version)))
        throw new Error('Bitwarden 整批来源快照不匹配。');
      await assertBitwardenBatchMoveCurrent(state, batch, copies);
      state.bitwardenBatchTransfers = [...batches, batch]; state.bitwardenCipherCopies = [...journal, ...copies];
      state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf); return structuredClone(batch);
    });
  }

  /** Only an explicit, current-session choice can permanently turn a move into
   * a copy. Never discard a native deletion intent, even with no known receipt:
   * a process lost after submission may still be committing that deletion. */
  async keepBitwardenBatchSources(providerId: string, operationId: string, confirmed: boolean, sessionId: string): Promise<BitwardenBatchIntent> {
    if (confirmed !== true) throw new Error('请先确认保留两端并按复制完成。');
    return this.runExclusive(async () => {
      const assertSession = () => this.assertLocalTransferSession(sessionId); await assertSession();
      const { state, envelope, key } = await this.mutableContext();
      const batches = readBitwardenBatches(state.bitwardenBatchTransfers), batch = batches.find(row => row.request.operationId === operationId);
      const account = state.providers.find(row => row.id === providerId);
      if (!batch || batch.target.id !== providerId || !account?.enabled || !sameProviderBinding(account, batch.target)
        || batch.requestHash !== await transferIdentityHash(batch.request)) throw new Error('传输目标不匹配或已变化。');
      if (batch.status !== 'writing') throw new Error('传输已结束，不能更改恢复方式。');
      if (bitwardenBatchKeptBoth(batch)) return structuredClone(batch);
      if (!canKeepBitwardenBatchSources(batch)) throw new Error('来源删除已进入确认流程或此操作不是移动，暂不能按保留两端完成。');
      const originalVersion = batch.version as 2 | 3 | 5;
      batch.version = originalVersion === 5 ? 6 : 4;
      batch.resolution = { version: 1, kind: 'keep-both', originalVersion, confirmedAt: new Date(this.now()).toISOString() };
      state.bitwardenBatchTransfers = readBitwardenBatches(batches);
      state.updatedAt = batch.resolution.confirmedAt;
      await this.persist(state, key, envelope.kdf, false, false, assertSession);
      return structuredClone(batch);
    });
  }

  /** Preparation can refresh login tokens before a copy journal exists. */
  async saveBitwardenTransferSession(previous: ProviderAccount, next: BitwardenSessionConfig, sessionId: string): Promise<ProviderAccount> {
    return this.saveBitwardenSessionTokens(previous, next, sessionId);
  }

  /** Save rotating tokens only, without extending inactivity or replacing
   * newer credentials. Shared by transfer preparation and notification auth. */
  async saveBitwardenSessionTokens(previous: ProviderAccount, next: BitwardenSessionConfig, sessionId: string): Promise<ProviderAccount> {
    return this.runExclusive(async () => {
      const assertSession = () => this.assertLocalTransferSession(sessionId); await assertSession();
      const { state, envelope, key } = await this.mutableContext(), current = state.providers.find(row => row.id === previous.id);
      if (!current?.enabled || current.kind !== 'bitwarden' || !sameProviderBinding(current, previous)
        || !sameProviderBinding(current, { ...current, config: next }) || typeof next.accessToken !== 'string' || !next.accessToken
        || !Number.isFinite(next.expiresAt) || next.refreshToken !== undefined && typeof next.refreshToken !== 'string') throw new Error('Bitwarden 登录身份已变化。');
      const fields = ['accessToken','refreshToken','expiresAt'] as const;
      if (fields.some(field => current.config[field] !== previous.config[field]) || fields.every(field => current.config[field] === next[field])) return structuredClone(current);
      const account = { ...current, config: { ...current.config } };
      for (const field of fields) { if (next[field] === undefined) delete account.config[field]; else account.config[field] = next[field]; }
      state.providers = state.providers.map(row => row.id === account.id ? account : row);
      state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf, false, false, assertSession); return structuredClone(account);
    });
  }

  async prepareBitwardenMdbxDeletion(operationId: string, groupId: string, input: Mdbx2SourceDeletionIntent,
    readback: BitwardenMoveReadback, sessionId: string): Promise<BitwardenBatchIntent> {
    const intent = readMdbx2SourceDeletionIntent(input);
    return this.runExclusive(async () => {
      await this.assertLocalTransferSession(sessionId);
      const { state, envelope, key } = await this.mutableContext();
      const batches = readBitwardenBatches(state.bitwardenBatchTransfers), batch = batches.find(row => row.request.operationId === operationId);
      const group = batch?.mdbxMoves?.find(row => row.id === groupId);
      if (!batch || ![3, 5].includes(batch.version) || batch.status !== 'writing' || !group || intent.version !== 1) throw new Error('MDBX 移动删除计划无效。');
      const account = assertBitwardenMdbxMoveBinding(state, group);
      await assertMdbx2SourceDeletionScope(intent, account, group.sources, group.id, batch.target.id, group.vaultId);
      await this.verifyBitwardenMoveReadback(state, batch, readback);
      if (group.deletion) {
        if (await transferIdentityHash(group.deletion) !== await transferIdentityHash(intent)) throw new Error('不能替换已保存的 MDBX 删除请求。');
        return batch;
      }
      group.deletion = intent;
      state.bitwardenBatchTransfers = readBitwardenBatches(batches);
      await this.persist(state, key, envelope.kdf, false, false, () => this.assertLocalTransferSession(sessionId));
      return structuredClone(batch);
    });
  }

  /** Native callback must use the supplied snapshot and never re-enter this
   * service. A failed encrypted write leaves the original deletion intent. */
  async deleteBitwardenMdbxSources(operationId: string, groupId: string, expected: Mdbx2SourceDeletionIntent,
    readback: BitwardenMoveReadback, sessionId: string,
    remove: (account: ProviderAccount, sources: VaultItem[], intent: Mdbx2SourceDeletionIntent) => Promise<Mdbx2ObjectBatchResult>): Promise<void> {
    return this.runExclusive(async () => {
      await this.assertLocalTransferSession(sessionId);
      const { state, envelope, key } = await this.mutableContext();
      const batches = readBitwardenBatches(state.bitwardenBatchTransfers), batch = batches.find(row => row.request.operationId === operationId);
      const group = batch?.mdbxMoves?.find(row => row.id === groupId);
      if (!batch || ![3, 5].includes(batch.version) || batch.status !== 'writing' || !group?.deletion
        || await transferIdentityHash(group.deletion) !== await transferIdentityHash(expected)) throw new Error('MDBX 删除恢复请求已变化。');
      const account = assertBitwardenMdbxMoveBinding(state, group);
      await this.verifyBitwardenMoveReadback(state, batch, readback);
      if (group.receipt) return;
      const result = await remove(structuredClone(account), structuredClone(group.sources), structuredClone(group.deletion));
      if (!result.operationId || !result.commitId || result.items.length !== group.sources.length
        || new Set(result.items.map(row => row.objectId)).size !== group.sources.length
        || result.items.some(row => row.kind !== 'delete' || row.logicalObjectId !== `native:${row.objectId}`
          || !group.sources.some(source => source.providerRefs[0].remoteId === row.objectId))) throw new Error('MDBX 删除回执与来源项目不一致。');
      group.receipt = { operationId: result.operationId, commitId: result.commitId };
      state.bitwardenBatchTransfers = readBitwardenBatches(batches);
      await this.persist(state, key, envelope.kdf, false, false, () => this.assertLocalTransferSession(sessionId));
    });
  }

  async prepareBitwardenKeePassDeletion(operationId: string, groupId: string, input: KeePassSourceRemovalRequest,
    readback: BitwardenMoveReadback, sessionId: string): Promise<BitwardenBatchIntent> {
    const request = structuredClone(input);
    return this.runExclusive(async () => {
      await this.assertLocalTransferSession(sessionId);
      const { state, envelope, key } = await this.mutableContext();
      const batches = readBitwardenBatches(state.bitwardenBatchTransfers), batch = batches.find(row => row.request.operationId === operationId);
      const group = batch?.keepassMoves?.find(row => row.id === groupId);
      if (!batch || batch.version !== 5 || batch.status !== 'writing' || !group) throw new Error('KeePass 移动删除计划无效。');
      const account = assertBitwardenKeePassMoveBinding(state, group);
      readKeePassSourceRemoval(account, request);
      await this.verifyBitwardenMoveReadback(state, batch, readback);
      if (group.deletion) {
        if (await transferIdentityHash(group.deletion) !== await transferIdentityHash(request)) throw new Error('不能替换已保存的 KeePass 删除请求。');
        return batch;
      }
      if (request.operationId !== group.id || request.targetProviderId !== batch.target.id
        || request.targetProofSha256 !== await transferIdentityHash(readback.records)
        || request.expectedWorkingSha256 !== group.inputSha256 || request.expectedContentSha256 !== group.inputContentSha256
        || JSON.stringify(request.sources) !== JSON.stringify(group.sources)) throw new Error('KeePass 删除请求与已核验的目标或来源不一致。');
      group.deletion = request; state.bitwardenBatchTransfers = readBitwardenBatches(batches);
      await this.persist(state, key, envelope.kdf, false, false, () => this.assertLocalTransferSession(sessionId));
      return structuredClone(batch);
    });
  }

  /** File callback performs only local persistence; cloud authentication or
   * publication must run outside the encrypted-vault mutation lock. */
  async deleteBitwardenKeePassSources(operationId: string, groupId: string, expected: KeePassSourceRemovalRequest,
    readback: BitwardenMoveReadback, sessionId: string,
    remove: (account: ProviderAccount, request: KeePassSourceRemovalRequest) => Promise<KeePassSourceRemovalResult>): Promise<void> {
    return this.runExclusive(async () => {
      await this.assertLocalTransferSession(sessionId);
      const { state, envelope, key } = await this.mutableContext();
      const batches = readBitwardenBatches(state.bitwardenBatchTransfers), batch = batches.find(row => row.request.operationId === operationId);
      const group = batch?.keepassMoves?.find(row => row.id === groupId);
      if (!batch || batch.version !== 5 || batch.status !== 'writing' || !group?.deletion
        || await transferIdentityHash(group.deletion) !== await transferIdentityHash(expected)) throw new Error('KeePass 删除恢复请求已变化。');
      const account = assertBitwardenKeePassMoveBinding(state, group);
      await this.verifyBitwardenMoveReadback(state, batch, readback);
      if (group.receipt) return;
      const result = await remove(structuredClone(account), structuredClone(group.deletion));
      assertBitwardenKeePassReceipt(group, result); group.receipt = structuredClone(result);
      state.bitwardenBatchTransfers = readBitwardenBatches(batches);
      await this.persist(state, key, envelope.kdf, false, false, () => this.assertLocalTransferSession(sessionId));
    });
  }

  async confirmBitwardenKeePassPublication(operationId: string, groupId: string, workingSha256: string,
    config: Record<string, unknown>, sessionId: string): Promise<void> {
    return this.runExclusive(async () => {
      await this.assertLocalTransferSession(sessionId);
      const { state, envelope, key } = await this.mutableContext();
      const batches = readBitwardenBatches(state.bitwardenBatchTransfers), batch = batches.find(row => row.request.operationId === operationId);
      const group = batch?.keepassMoves?.find(row => row.id === groupId);
      if (!batch || batch.version !== 5 || batch.status !== 'writing' || !group?.receipt || !/^[a-f0-9]{64}$/.test(workingSha256))
        throw new Error('KeePass 来源发布尚未确认。');
      const current = assertBitwardenKeePassMoveBinding(state, group);
      const updated = { ...current, config: { ...config, ...(current.config.oneDriveConnection ? { oneDriveConnection: current.config.oneDriveConnection } : {}) } };
      if (!sameProviderBinding(current, updated)) throw new Error('KeePass 发布期间来源连接已变化。');
      state.providers = state.providers.map(row => row.id === current.id ? updated : row);
      group.publication = { workingSha256, confirmedAt: new Date(this.now()).toISOString() };
      state.bitwardenBatchTransfers = readBitwardenBatches(batches);
      await this.persist(state, key, envelope.kdf, false, false, () => this.assertLocalTransferSession(sessionId));
    });
  }

  private async verifyBitwardenMoveReadback(state: VaultState, batch: BitwardenBatchIntent, readback: BitwardenMoveReadback): Promise<void> {
    const account = state.providers.find(row => row.id === batch.target.id);
    if (!account?.enabled || !sameProviderBinding(account, batch.target) || !sameProviderBinding(account, readback.account))
      throw new Error('移动期间 Bitwarden 目标已变化。');
    const copies = readBitwardenCipherCopies(state.bitwardenCipherCopies);
    await assertBitwardenBatchMoveCurrent(state, batch, copies);
    const key = new BitwardenClient().vaultKey(account.config as BitwardenSessionConfig);
    try { await verifyBitwardenBatchReadback(batch, copies, readback.records, readback.items, key); }
    finally { key.encKey.fill(0); key.macKey.fill(0); }
  }

  async openBitwardenBatchStore(): Promise<BitwardenBatchStore> {
    const sessionId = await this.passkeySessionId();
    if (!sessionId) throw new VaultLockedError();
    const assertSession = () => this.assertLocalTransferSession(sessionId);
    const copies = await this.openBitwardenCipherCopyStore();
    const find = (state: VaultState, operationId: string) => {
      const batches = readBitwardenBatches(state.bitwardenBatchTransfers), batch = batches.find(row => row.request.operationId === operationId);
      const account = batch && state.providers.find(row => row.id === batch.target.id);
      if (!batch || !account?.enabled || !sameProviderBinding(account, batch.target)) throw new Error('Bitwarden 整批传输不存在或目标已变化。');
      return { batches, batch };
    };
    return { copies,
      read: operationId => this.runExclusive(async () => {
        await assertSession(); const { state } = await this.mutableContext(); return find(state, operationId).batch;
      }),
      advanceFolder: (operationId, folderKey, expected, stage, targetId) => this.runExclusive(async () => {
        await assertSession(); const { state, envelope, key } = await this.mutableContext(), { batches, batch } = find(state, operationId);
        const folder = batch.folders?.find(row => row.key === folderKey);
        if (batch.status !== 'writing' || !folder || await transferIdentityHash(folder) !== await transferIdentityHash(expected)
          || stage === 'attempted' && (folder.stage !== 'prepared' || targetId !== undefined)
          || stage === 'created' && !['prepared','attempted'].includes(folder.stage)
          || !['attempted','created'].includes(stage)) throw new Error('Bitwarden 文件夹恢复状态已变化。');
        folder.stage = stage; if (targetId !== undefined) folder.targetId = targetId;
        state.bitwardenBatchTransfers = readBitwardenBatches(batches);
        state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf, false, true, assertSession);
        return structuredClone(folder);
      }),
      cancel: operationId => this.runExclusive(async () => {
        await assertSession(); const { state, envelope, key } = await this.mutableContext(), { batches, batch } = find(state, operationId);
        if (batch.status === 'cancelled') return;
        const journal = readBitwardenCipherCopies(state.bitwardenCipherCopies);
        if (batch.status !== 'writing' || batch.mdbxMoves?.some(group => group.deletion) || batch.keepassMoves?.some(group => group.deletion) || batch.folders?.some(row => ['attempted','created'].includes(row.stage))
          || batch.units.some(unit => !journal.some(row => row.prepared.copyId === unit.copyId && row.stage === 'prepared')))
          throw new Error('Bitwarden 已尝试写入，结果可能已保存，请恢复传输。');
        batch.status = 'cancelled'; state.bitwardenBatchTransfers = readBitwardenBatches(batches);
        state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf, false, true, assertSession);
      })
    };
  }

  /** Every execution handle belongs to one unlock session. Reopening the vault
   * requires a new handle even if its encryption key is unchanged. */
  async openBitwardenCipherCopyStore(): Promise<BitwardenCopySessionStore> {
    const session = (await this.unlockedContext()).session;
    const assertSession = async () => {
      const current = (await this.unlockedContext()).session;
      if (current.id !== session.id || current.rawKey !== session.rawKey) throw new VaultLockedError();
    };
    return {
      materialize: copyId => this.runExclusive(async () => {
        await assertSession();
        const { state, envelope, key } = await this.mutableContext();
        const copies = readBitwardenCipherCopies(state.bitwardenCipherCopies), copy = copies.find(row => row.prepared.copyId === copyId);
        if (!copy) throw new Error('Bitwarden 迁移恢复记录不存在。');
        const account = assertBitwardenCopyTarget(state, copy);
        if (!copy.prepared.pendingSso && !copy.prepared.pendingFolderKey) return copy;
        const batch = readBitwardenBatches(state.bitwardenBatchTransfers).find(row => row.request.operationId === copy.batchOperationId);
        const unit = batch?.units.find(row => row.copyId === copyId), dependency = copies.find(row => row.prepared.copyId === unit?.ssoTargetCopyId);
        if (!batch || batch.status !== 'writing' || !unit || copy.prepared.pendingSso && (!dependency || dependency.stage !== 'verified'
          || dependency.batchOperationId !== batch.request.operationId || dependency.target.id !== copy.target.id || !dependency.remoteId))
          throw new Error('关联记录尚未确认，已保留整批传输以便恢复。');
        const ownerKey = new BitwardenClient().vaultKey(account.config as BitwardenSessionConfig);
        try {
          if (copy.prepared.pendingFolderKey) {
            const folder = batch.folders?.find(row => row.key === unit.folderKey && row.key === copy.prepared.pendingFolderKey);
            if (!folder?.targetId || !['existing','created'].includes(folder.stage)) throw new Error('目标文件夹尚未确认，请恢复整批传输。');
            copy.prepared = await bindBitwardenTransferFolder(copy.prepared, folder.targetId, ownerKey);
          }
          if (copy.prepared.pendingSso) copy.prepared = await bindBitwardenTransferSso(copy.prepared, dependency!.remoteId!, ownerKey);
        }
        finally { ownerKey.encKey.fill(0); ownerKey.macKey.fill(0); }
        copy.revision++; state.bitwardenCipherCopies = readBitwardenCipherCopies(copies);
        state.updatedAt = new Date(this.now()).toISOString(); await this.persist(state, key, envelope.kdf, false, true, assertSession);
        return structuredClone(copy);
      }),
      account: copyId => this.runExclusive(async () => {
        await assertSession();
        const { state } = await this.mutableContext();
        const row = readBitwardenCipherCopies(state.bitwardenCipherCopies).find(row => row.prepared.copyId === copyId);
        if (!row) throw new Error('Bitwarden 迁移恢复记录不存在。');
        return structuredClone(assertBitwardenCopyTarget(state, row));
      }),
      saveSession: (copyId, previous, next) => this.runExclusive(async () => {
        await assertSession();
        const { state, envelope, key } = await this.mutableContext();
        const row = readBitwardenCipherCopies(state.bitwardenCipherCopies).find(row => row.prepared.copyId === copyId);
        if (!row) throw new Error('Bitwarden 迁移恢复记录不存在。');
        const current = assertBitwardenCopyTarget(state, row);
        if (!sameProviderBinding(current, previous) || !sameProviderBinding(current, { ...current, config: next })
          || typeof next.accessToken !== 'string' || !next.accessToken || !Number.isFinite(next.expiresAt)
          || next.refreshToken !== undefined && typeof next.refreshToken !== 'string') throw new Error('Bitwarden 迁移登录身份无效。');
        const fields = ['accessToken', 'refreshToken', 'expiresAt'] as const;
        if (fields.some(field => current.config[field] !== previous.config[field])
          || fields.every(field => current.config[field] === next[field])) return structuredClone(current);
        const account = { ...current, config: { ...current.config } };
        for (const field of fields) {
          if (next[field] === undefined) delete account.config[field]; else account.config[field] = next[field];
        }
        state.providers = state.providers.map(provider => provider.id === account.id ? account : provider);
        state.updatedAt = new Date(this.now()).toISOString();
        await this.persist(state, key, envelope.kdf, false, false, assertSession);
        return structuredClone(account);
      }),
      read: copyId => this.runExclusive(async () => {
        await assertSession();
        const { state } = await this.mutableContext();
        const row = readBitwardenCipherCopies(state.bitwardenCipherCopies).find(row => row.prepared.copyId === copyId);
        if (!row) throw new Error('Bitwarden 迁移恢复记录不存在。');
        assertBitwardenCopyTarget(state, row);
        return row;
      }),
      advance: (copyId, revision, progress) => this.runExclusive(async () => {
        await assertSession();
        const { state, envelope, key } = await this.mutableContext();
        const journal = readBitwardenCipherCopies(state.bitwardenCipherCopies), index = journal.findIndex(row => row.prepared.copyId === copyId);
        if (index < 0) throw new Error('Bitwarden 迁移恢复记录不存在。');
        const previous = journal[index]; assertBitwardenCopyTarget(state, previous);
        if (previous.batchOperationId) {
          const batch = readBitwardenBatches(state.bitwardenBatchTransfers).find(row => row.request.operationId === previous.batchOperationId);
          if (!batch || batch.status !== 'writing' || !batch.units.some(row => row.copyId === copyId) || previous.prepared.pendingSso || previous.prepared.pendingFolderKey)
            throw new Error('Bitwarden 整批传输尚未确认或关联尚未就绪。');
        } else if (previous.stage === 'prepared' && previous.sourceSnapshotSha256 !== await bitwardenCopySourceHash(state, previous.sourceItemIds))
          throw new Error('Bitwarden 迁移来源已变化，请重新预览。');
        const next = advanceBitwardenCipherCopy(previous, revision, progress);
        journal[index] = next; state.bitwardenCipherCopies = journal;
        state.updatedAt = new Date(this.now()).toISOString();
        await this.persist(state, key, envelope.kdf, false, true, assertSession);
        return structuredClone(next);
      })
    };
  }

  async stageKeePassTransfer(input: KeePassTransferIntent): Promise<KeePassTransferIntent> {
    const candidate = readKeePassTransfers([input])[0];
    if (candidate.requestHash !== await transferIdentityHash(candidate.request)) throw new Error('KeePass 传输请求校验失败。');
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readKeePassTransfers(state.keepassTransfers);
      const previous = journal.find(row => row.request.operationId === candidate.request.operationId);
      if (previous) {
        if (previous.requestHash !== candidate.requestHash || previous.fileIntentSha256 !== candidate.fileIntentSha256
          || previous.status === 'cancelled') throw new Error('传输操作标识已用于其他计划或已取消。');
        return previous;
      }
      if (candidate.status !== 'writing' || journal.length >= 1000) throw new Error('KeePass 传输恢复记录已满或状态无效。');
      assertKeePassTransferBindings(state, candidate);
      if (candidate.snapshotHash !== await keePassTransferSnapshotHash(state, candidate.request)) throw new Error('传输预览后来源或目标已变化。');
      if (journal.some(row => row.status === 'writing' && row.target.id === candidate.target.id)
        || readKeePassProjectRemovalIntents(state.keepassProjectRemovalIntents).some(row => row.source.id === candidate.target.id && ['staged', 'writing'].includes(row.status))
        || readKeePassProjectResolutionIntents(state.keepassProjectResolutionIntents).some(row => row.source.id === candidate.target.id && ['staged', 'writing'].includes(row.status)))
        throw new Error('目标 KeePass 已有未完成操作，请先恢复。');
      state.keepassTransfers = [...journal, candidate];
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
      return structuredClone(candidate);
    });
  }

  /** The caller holds the provider queue and has proved no file receipt exists. */
  async cancelUnwrittenKeePassTransfer(operationId: string): Promise<void> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readKeePassTransfers(state.keepassTransfers), intent = journal.find(row => row.request.operationId === operationId);
      if (!intent || intent.status === 'completed') throw new Error('已保存的传输不能取消，请恢复结果。');
      intent.status = 'cancelled'; state.keepassTransfers = journal;
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
    });
  }

  /** Internal encrypted preparation only; does not queue independent entry writes
   * or remove originals. The file transaction must revalidate this saved source,
   * full project and native attachment proofs before applying anything.
   */
  async stageKeePassProjectRemoval(input: { operationId: string; source: ProviderAccount; draft: KeePassProjectRemovalDraft }): Promise<KeePassProjectRemovalIntent> {
    const request = structuredClone(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const intents = readKeePassProjectRemovalIntents(state.keepassProjectRemovalIntents);
      const candidate = readKeePassProjectRemovalIntents([{ version: 1, operationId: request.operationId, status: 'staged',
        createdAt: new Date(this.now()).toISOString(), source: request.source, draft: request.draft }])[0];
      const previous = intents.find(row => row.operationId === request.operationId);
      if (previous) {
        if (keePassRemovalRequestKey(previous.source, previous.draft) !== keePassRemovalRequestKey(request.source, request.draft))
          throw new Error('移除操作标识已用于其他草稿。');
        return previous;
      }
      if (readKeePassProjectResolutionIntents(state.keepassProjectResolutionIntents).some(row => row.source.id === request.source.id
        && ['staged', 'writing'].includes(row.status))) throw new Error('此密码源已有待恢复的冲突解决。');
      const source = state.providers.find(row => row.id === request.source.id);
      if (!source || !source.enabled || !sameProviderBinding(source, request.source)
        || source.config.databaseId !== request.source.config.databaseId) throw new Error('KeePass 数据库来源已变化，请重新打开项目。');
      planKeePassProjectRemoval(request.draft, state.items, source);
      const ids = new Set(request.draft.items.map(row => row.id));
      if (state.providerConflicts.some(row => ids.has(row.itemId)) || intents.some(row => ['staged', 'writing'].includes(row.status)
        && row.draft.items.some(item => ids.has(item.id)))) throw new Error('项目已有待处理的移除操作或同步冲突。');
      // Never evict a pending intent or silently forget its operation ID.
      if (intents.length >= 100) throw new Error('KeePass 项目移除恢复记录已满。');
      state.keepassProjectRemovalIntents = [...intents, candidate];
      state.updatedAt = candidate.createdAt;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(candidate);
    });
  }

  async readKeePassProjectRemovalIntents(): Promise<KeePassProjectRemovalIntent[]> {
    return readKeePassProjectRemovalIntents((await this.readState()).keepassProjectRemovalIntents);
  }

  /** Persist the exact input file binding before a durable file write may start. */
  async beginKeePassProjectRemoval(operationId: string, expectedWorkingSha256: string): Promise<KeePassProjectRemovalIntent> {
    if (!/^[a-f0-9]{64}$/.test(expectedWorkingSha256)) throw new Error('KeePass 文件版本标识无效。');
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const intents = readKeePassProjectRemovalIntents(state.keepassProjectRemovalIntents);
      const intent = intents.find(row => row.operationId === operationId);
      if (!intent || intent.status === 'cancelled') throw new Error('KeePass 项目移除操作不存在或已取消。');
      if (intent.status !== 'staged') {
        if (intent.expectedWorkingSha256 !== expectedWorkingSha256) throw new Error('KeePass 移除操作已绑定其他文件版本。');
        return intent;
      }
      const source = state.providers.find(row => row.id === intent.source.id);
      if (!source || !source.enabled || !sameProviderBinding(source, intent.source)
        || source.config.databaseId !== intent.source.config.databaseId) throw new Error('KeePass 数据库来源已变化。');
      planKeePassProjectRemoval(intent.draft, state.items, source);
      const ids = new Set(intent.draft.items.map(row => row.id));
      if (state.providerConflicts.some(row => ids.has(row.itemId)) || state.mutationQueue.some(row => ids.has(row.itemId)))
        throw new Error('项目还有未完成的同步，请先完成同步后再移除。');
      intent.status = 'writing'; intent.expectedWorkingSha256 = expectedWorkingSha256;
      state.keepassProjectRemovalIntents = readKeePassProjectRemovalIntents(intents);
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
      return structuredClone(intent);
    });
  }

  /** Adopt only a verified native file receipt, in one commit with the terminal
   * intent. Later user edits cause a recoverable conflict, never an old overwrite.
   */
  async completeKeePassProjectRemoval(operationId: string, input: KeePassDurableMutationReceipt): Promise<KeePassProjectRemovalIntent> {
    const receipt = validateKeePassDurableMutationReceipt(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const intents = readKeePassProjectRemovalIntents(state.keepassProjectRemovalIntents);
      const intent = intents.find(row => row.operationId === operationId);
      if (!intent || !['writing', 'completed'].includes(intent.status) || receipt.operationId !== operationId
        || receipt.providerId !== intent.source.id || receipt.kind !== 'project-remove' || receipt.result.type !== 'project-remove'
        || receipt.result.inputSha256 !== intent.expectedWorkingSha256
        || receipt.intentSha256 !== await keePassRemovalFileRequestHash(intent.source, {
          operationId, expectedWorkingSha256: intent.expectedWorkingSha256!, draft: intent.draft })) throw new Error('KeePass 移除回执与原操作不匹配。');
      if (intent.status === 'completed') {
        if (intent.outputSha256 !== receipt.result.outputSha256) throw new Error('KeePass 移除回执文件版本不一致。');
        return intent;
      }
      const source = state.providers.find(row => row.id === intent.source.id);
      if (!source || !source.enabled || !sameProviderBinding(source, intent.source)
        || source.config.databaseId !== intent.source.config.databaseId) throw new Error('KeePass 数据库来源已变化。');
      const plan = planKeePassProjectRemoval(intent.draft, state.items, source);
      const desired = new Map([...plan.retained, ...plan.removed].map(item => [item.id, item]));
      const originals = new Map(intent.draft.originals.map(item => [item.id, item]));
      const removed = new Set(plan.removed.map(item => item.id));
      const result = receipt.result.snapshotItems;
      if (result.length !== desired.size || result.some(item => {
        const expected = desired.get(item.id), original = originals.get(item.id);
        const metadata = item.kind === 'login' ? readProjectCredential(item.customFields) : undefined;
        const expectedMetadata = expected && readProjectCredential(expected.customFields);
        return item.kind !== 'login' || !expected || item.password !== expected.password
          || Boolean(item.deletedAt) !== removed.has(item.id) || item.keepassDatabaseId !== expected.keepassDatabaseId
          || !metadata || !expectedMetadata || metadata.projectId !== plan.projectId
          || ['passwordId', 'groupId', 'primary', 'groupOrder', 'passwordOrder'].some(key =>
            metadata[key as keyof typeof metadata] !== expectedMetadata[key as keyof typeof expectedMetadata])
          || original && item.keepassEntryUuid !== original.keepassEntryUuid;
      })) throw new Error('KeePass 移除回执成员或凭据标识不一致。');
      if (state.providerConflicts.some(row => desired.has(row.itemId)) || state.mutationQueue.some(row => desired.has(row.itemId)))
        throw new Error('项目有后续修改或同步冲突，已保留本地内容与恢复记录。');
      const byId = new Map(result.map(item => [item.id, item]));
      const existing = new Set(state.items.map(item => item.id));
      state.items = [...result.filter(item => !existing.has(item.id)), ...state.items.map(item => byId.get(item.id) || item)];
      if (intent.draft.allowLockedAutofill !== undefined)
        this.updateLockedAutofillGrant(state, plan.retained[0].id, intent.draft.allowLockedAutofill);
      intent.status = 'completed'; intent.outputSha256 = receipt.result.outputSha256;
      state.keepassProjectRemovalIntents = readKeePassProjectRemovalIntents(intents);
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf, intent.draft.allowLockedAutofill === true);
      return structuredClone(intent);
    });
  }

  async cancelKeePassProjectRemovalIntent(operationId: string): Promise<void> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const intents = readKeePassProjectRemovalIntents(state.keepassProjectRemovalIntents);
      const intent = intents.find(row => row.operationId === operationId);
      if (!intent) throw new Error('KeePass 项目移除恢复记录不存在。');
      if (intent.status === 'cancelled') return;
      if (intent.status !== 'staged') throw new Error('文件写入已开始，请先恢复确认结果，不能直接取消。');
      intent.status = 'cancelled';
      state.keepassProjectRemovalIntents = intents;
      state.updatedAt = new Date(this.now()).toISOString();
      await this.persist(state, key, envelope.kdf);
    });
  }

  /** One encrypted commit contains every restore mutation and its retry receipt. */
  async restoreKeePassPasswordProject(input: KeePassProjectRestoreRequest): Promise<KeePassProjectRestoreReceipt> {
    const request = readKeePassProjectRestoreRequest(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const receipts = readKeePassProjectRestoreReceipts(state.keepassProjectRestores);
      const previous = receipts.find(row => row.request.operationId === request.operationId);
      if (previous) {
        if (JSON.stringify(previous.request) !== JSON.stringify(request)) throw new Error('恢复操作标识已用于其他范围。');
        return previous;
      }
      const anchor = state.items.find(item => item.id === request.anchorItemId);
      if (!anchor) throw new Error('回收站项目不存在。');
      const members = keePassRestoreProject(anchor, state.items, state.providers);
      const targets = assertKeePassRestoreProject(members, request);
      const ids = new Set(members.map(item => item.id));
      if (state.providerConflicts.some(row => ids.has(row.itemId))
        || pendingRemovalTouches(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), ids))
        throw new Error('项目还有待处理的同步或移除冲突，请先处理后再恢复。');
      const now = new Date(Math.max(this.now(), ...members.map(item => Date.parse(item.updatedAt) + 1))).toISOString();
      const restored = new Map(targets.map(item => [item.id, { ...item, deletedAt: undefined, updatedAt: now }]));
      for (const item of restored.values()) {
        queueProviderMutation(state, item, request.providerId, 'update', now);
        if (item.providerRefs[0].remoteId)
          state.mutationQueue.find(row => row.providerId === request.providerId && row.itemId === item.id)!.keepassRestore = true;
      }
      state.items = state.items.map(item => restored.get(item.id) || item);
      const receipt: KeePassProjectRestoreReceipt = { version: 1, request, title: anchor.title, queuedAt: now };
      state.keepassProjectRestores = [...receipts.slice(-99), receipt];
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(receipt);
    });
  }

  async restoreItem(itemId: string): Promise<VaultItem> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const item = state.items.find((candidate) => candidate.id === itemId);
      if (!item) throw new Error("回收站项目不存在。");
      if (item.kind === "opaque" && !isLocalOnlyVaultItem(item, state.providers)) throw new Error("此原生类型或版本仅可读取，请使用支持它的客户端管理。");
      if (!item.deletedAt) return structuredClone(item);
      if (item.providerRefs.some(ref => state.providers.some(provider => provider.id === ref.providerId && provider.kind === 'mdbx2')))
        throw new Error('MDBX 项目必须通过原生恢复流程确认后才能移出回收站。');

      const now = new Date(this.now()).toISOString();
      const sharedBitwardenCiphers = new Set(item.providerRefs.flatMap((reference) => {
        const provider = state.providers.find((candidate) => candidate.id === reference.providerId);
        return provider?.kind === "bitwarden" && reference.remoteId
          ? [`${reference.providerId}\u0000${baseProviderRemoteId(reference.remoteId)}`]
          : [];
      }));
      const targets = state.items.filter((candidate) => candidate.deletedAt && (
        candidate.id === itemId || candidate.providerRefs.some((reference) => reference.remoteId && sharedBitwardenCiphers.has(`${reference.providerId}\u0000${baseProviderRemoteId(reference.remoteId)}`))
      ));
      const restoredById = new Map(targets.map((candidate) => [candidate.id, { ...candidate, deletedAt: undefined, updatedAt: now } as VaultItem]));
      state.items = state.items.map((candidate) => restoredById.get(candidate.id) || candidate);

      for (const restored of restoredById.values()) {
        for (const reference of restored.providerRefs) {
          const provider = state.providers.find((candidate) => candidate.id === reference.providerId);
          if (!provider || provider.kind === "local") continue;
          if (provider.kind === 'keepass') {
            // A remote KeePass delete can be committed in its encrypted working
            // copy even when the general provider receipt store is still empty.
            queueProviderMutation(state, restored, provider.id, 'update', now);
            if (reference.remoteId) state.mutationQueue.find(mutation => mutation.providerId === provider.id && mutation.itemId === restored.id)!.keepassRestore = true;
            continue;
          }
          const pendingDelete = state.mutationQueue.find((mutation) => mutation.providerId === provider.id && mutation.itemId === restored.id && mutation.operation === "delete");
          if (pendingDelete) {
            const receipt = state.providerMutationReceipts.find((candidate) => candidate.providerId === provider.id && candidate.mutationId === pendingDelete.id);
            if (!receipt || receipt.stage === "prepared") {
              state.mutationQueue = state.mutationQueue.filter((mutation) => mutation !== pendingDelete);
              state.providerMutationReceipts = state.providerMutationReceipts.filter((candidate) => candidate !== receipt);
            }
            continue;
          }
          queueProviderMutation(state, restored, provider.id, "update", now);
        }
      }

      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(restoredById.get(itemId)!);
    });
  }

  /** Restore availability of exactly the selected current record, never an old full snapshot. */
  async unarchiveItem(itemId: string, expectedUpdatedAt: string): Promise<VaultItem> {
    if (typeof itemId !== 'string' || !itemId || typeof expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(expectedUpdatedAt)))
      throw new Error('项目已变化，请刷新列表后重试。');
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext(false, [itemId]);
      const item = state.items.find(row => row.id === itemId);
      if (!item || item.deletedAt || item.updatedAt !== expectedUpdatedAt) throw new Error('项目已变化，请刷新列表后重试。');
      if (item.kind === 'opaque') throw new Error('此原生类型或版本仅可读取，请使用支持它的客户端管理。');
      const ids = new Set([item.id, ...(item.kind === 'login' ? passwordGroupMembers(item, state.items).map(row => row.id) : [])]);
      assertNoMdbx2RestoreBatchOverlap(state, ids);
      if (readMdbx2RestoreJournal(state.mdbx2Restores).some(row => row.status === 'prepared' && ids.has(row.source.id))
        || pendingRemovalTouches(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), ids)
        || readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(row => row.status !== 'completed'
          && row.entries.some(entry => ids.has(entry.expected.id) || ids.has(entry.result.id)))
        || state.providerConflicts.some(row => ids.has(row.itemId))
        || state.mutationQueue.some(row => ids.has(row.itemId) && row.operation === 'delete'))
        throw new Error('项目还有待处理的同步或恢复操作，请先处理后再取消归档。');
      if (!item.archivedAt) return structuredClone(item);
      const now = new Date(Math.max(this.now(), Date.parse(item.updatedAt) + 1)).toISOString();
      const restored = { ...item, archivedAt: undefined, updatedAt: now };
      state.items = state.items.map(row => row.id === item.id ? restored : row);
      queueProviderMutations(state, restored, 'update', now);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(restored);
    });
  }

  async deletePasswordHistory(itemId: string, index: number, expectedUpdatedAt: string): Promise<LoginItem> {
    if (typeof itemId !== 'string' || !itemId || !Number.isSafeInteger(index) || index < 0 || typeof expectedUpdatedAt !== 'string')
      throw new Error('密码历史已变化，请重新打开项目后重试。');
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext(false, [itemId]);
      const item = state.items.find(row => row.id === itemId);
      if (!item || item.kind !== 'login' || item.deletedAt || item.updatedAt !== expectedUpdatedAt || !item.passwordHistory?.[index])
        throw new Error('密码历史已变化，请重新打开项目后重试。');
      const ids = new Set(passwordGroupMembers(item, state.items).map(row => row.id)); ids.add(item.id);
      assertNoMdbx2RestoreBatchOverlap(state, ids);
      if (readMdbx2RestoreJournal(state.mdbx2Restores).some(row => row.status === 'prepared' && ids.has(row.source.id))
        || pendingRemovalTouches(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), ids)
        || readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(row => row.status !== 'completed'
          && row.entries.some(entry => ids.has(entry.expected.id) || ids.has(entry.result.id)))
        || state.providerConflicts.some(row => ids.has(row.itemId))
        || state.mutationQueue.some(row => ids.has(row.itemId) && row.operation === 'delete'))
        throw new Error('项目还有待处理的同步或恢复操作，请先处理后再删除历史。');
      const now = new Date(Math.max(this.now(), (Date.parse(item.updatedAt) || 0) + 1)).toISOString();
      const updated = { ...item, updatedAt: now, passwordHistory: item.passwordHistory.filter((_, i) => i !== index) };
      state.items = state.items.map(row => row.id === item.id ? updated : row);
      queueProviderMutations(state, updated, 'update', now);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return structuredClone(updated);
    });
  }

  /** Validate the entire selection before a single encrypted commit or sync enqueue. */
  async batchMutateItems(input: VaultBatchRequest): Promise<{ affected: number }> {
    const request = structuredClone(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext(false, request.anchorIds);
      const members = validateVaultBatch(request, state.items);
      const now = new Date(members.reduce((latest, item) => Math.max(latest, (Date.parse(item.updatedAt) || 0) + 1), this.now())).toISOString();
      const updates = members.filter(item => request.action === 'trash' || item.favorite !== (request.action === 'favorite'))
        .map(item => request.action === 'trash' ? { ...item, deletedAt: now, updatedAt: now } : { ...item, favorite: request.action === 'favorite', updatedAt: now });
      if (!updates.length) return { affected: 0 };
      const byId = new Map(updates.map(item => [item.id, item]));
      for (const item of updates) queueProviderMutations(state, item, request.action === 'trash' ? 'delete' : 'update', now);
      state.items = state.items.map(item => byId.get(item.id) || item);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return { affected: updates.length };
    });
  }

  async deleteItem(itemId: string): Promise<void> {
    return this.runExclusive(async () => {
    const { state, envelope, key } = await this.mutableUserContext(false, [itemId]);
    const now = new Date(this.now()).toISOString();
    const item = state.items.find((candidate) => candidate.id === itemId);
    if (!item) return;
    if (item.kind === "opaque" && !isLocalOnlyVaultItem(item, state.providers)) throw new Error("此原生类型或版本仅可读取，请使用支持它的客户端管理。");
    state.items = state.items.map((candidate) => (candidate.id === itemId ? { ...candidate, deletedAt: now, updatedAt: now } : candidate)) as VaultItem[];
    queueProviderMutations(state, item, "delete", now);
    state.updatedAt = now;
    await this.persist(state, key, envelope.kdf);
    });
  }

  /** Removes local-only tombstones. Provider-backed entries keep their native deletion flow. */
  async emptyLocalTrash(): Promise<{ removed: number; retained: number }> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const trashed = state.items.filter(item => item.deletedAt);
      if (!trashed.length) return { removed: 0, retained: 0 };
      const removable = trashed.filter(item => isLocalTrashItem(item, state.providers));
      const retained = trashed.length - removable.length;
      if (!removable.length) return { removed: 0, retained };
      if (removable.some(item => hasPendingLocalTrashOperation(state, item.id)))
        throw new Error('回收站项目还有待处理的同步或恢复操作，请先处理后再清空。');
      const ids = new Set(removable.map(item => item.id));
      const { readNearbyRetainedLocals, NEARBY_RETAINED_LOCAL_LIMIT } = await import('../nearby/local-adoption');
      // The switch is on unless it was explicitly turned off. Without nearby
      // settings there is no replica that could hold a record for these items.
      const preserve = Boolean(state.nearbyPreferences) && state.nearbyPreferences!.incrementalOnly !== false;
      if (preserve) {
        const known = readNearbyRetainedLocals(state.nearbyRetainedLocals);
        const added = removable.map(item => `local:${item.id}`).filter(id => !known.includes(id));
        if (known.length + added.length > NEARBY_RETAINED_LOCAL_LIMIT)
          throw new Error('同步保留的已删除项目过多，请先关闭「只同步新增和修改」并完成一次同步，再清空回收站。');
        state.nearbyRetainedLocals = [...known, ...added];
      }
      const now = new Date(this.now()).toISOString();
      state.items = state.items.filter(item => !ids.has(item.id)).map(item => withoutRemovedLocalLinks(item, ids));
      state.nearbyLocalReceipts = (state.nearbyLocalReceipts ?? []).filter(receipt => !ids.has(receipt.itemId));
      // Exported records keep referencing these bytes until the remote record is
      // gone, so the encrypted copies must outlive the local item.
      state.localItemAttachments = (state.localItemAttachments ?? []).filter(file => preserve || !ids.has(file.itemId));
      state.localItemOrigins = (state.localItemOrigins ?? []).filter(row => !ids.has(row.itemId));
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return { removed: ids.size, retained };
    });
  }

  /** A display operation: no project membership or credential ordering is rewritten. */
  async setPasswordStack(anchorItemIds: string[], action: import("../core/password-manual-stacks").PasswordStackAction, expected: Record<string, string>): Promise<LoginItem[]> {
    return this.runExclusive(async () => {
      const { PASSWORD_STACK_ACTIONS, putPasswordStackSetting } = await import("../core/password-manual-stacks");
      const { passwordDisplaySourceKey } = await import("../core/password-display-stacks");
      if (!PASSWORD_STACK_ACTIONS.includes(action) || !Array.isArray(anchorItemIds) || !anchorItemIds.length
        || anchorItemIds.length > 1000 || anchorItemIds.some(id => typeof id !== "string")) throw new Error("请选择有效的密码项目和堆叠操作。");
      const { state, envelope, key } = await this.mutableUserContext(false, anchorItemIds);
      const selected = new Map<string, LoginItem>();
      const projectKeys = new Set<string>();
      for (const id of new Set(anchorItemIds)) {
        const anchor = state.items.find((item): item is LoginItem => item.id === id && item.kind === "login" && !item.deletedAt && !item.archivedAt);
        if (!anchor) throw new Error("项目已变化，请重新打开堆叠设置。");
        const members = passwordGroupMembers(anchor, state.items);
        if (members.some(item => item.archivedAt)) throw new Error("项目包含已归档密码，请先恢复后再设置堆叠。");
        projectKeys.add(passwordGroupKey(anchor));
        for (const member of members) selected.set(member.id, member);
      }
      const members = [...selected.values()];
      if (action === "stack" && projectKeys.size < 2) throw new Error("请选择至少两个密码项目。");
      if (action === "stack" && new Set(members.map(passwordDisplaySourceKey)).size > 1) throw new Error("请在同一个密码源内创建手动堆叠。");
      if (!expected || typeof expected !== "object" || Array.isArray(expected) || Object.keys(expected).length !== members.length
        || members.some(item => !Object.prototype.hasOwnProperty.call(expected, item.id) || expected[item.id] !== item.updatedAt)) {
        throw new Error("项目成员或内容已变化，请重新打开堆叠设置。");
      }
      const groupId = action === "stack" ? crypto.randomUUID() : undefined;
      // Validate every member before scheduling writes. Unknown marker formats retain their data.
      const changes = members.map(item => ({ item, fields: putPasswordStackSetting(item.customFields, action, groupId) }))
        .filter(({ item, fields }) => fields !== item.customFields);
      if (!changes.length) return [];
      const now = new Date(changes.reduce((latest, { item }) => Math.max(latest, (Date.parse(item.updatedAt) || 0) + 1), this.now())).toISOString();
      const updates = changes.map(({ item, fields }) => ({ ...item, customFields: fields, updatedAt: now }));
      const byId = new Map(updates.map(item => [item.id, item]));
      for (const item of updates) queueProviderMutations(state, item, "update", now);
      state.items = state.items.map(item => byId.get(item.id) || item);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return updates;
    });
  }

  /** A display operation: no project membership or credential ordering is rewritten. */
  async setPasswordCover(anchorItemId: string, enabled: boolean, expected: Record<string, string>): Promise<LoginItem[]> {
    return this.runExclusive(async () => {
      if (typeof enabled !== "boolean") throw new Error("封面设置必须是布尔值。");
      const { state, envelope, key } = await this.mutableUserContext(false, [anchorItemId]);
      const anchor = state.items.find((item): item is LoginItem => item.id === anchorItemId && item.kind === "login" && !item.deletedAt && !item.archivedAt);
      if (!anchor) throw new Error("此项目已变化，请刷新列表后重试。");
      const { passwordCoverPeers } = await import("../core/password-display-stacks");
      const peers = passwordCoverPeers(anchor, state.items);
      if (!expected || typeof expected !== "object" || Array.isArray(expected)
        || Object.keys(expected).length !== peers.length || peers.some(item => !Object.prototype.hasOwnProperty.call(expected, item.id) || expected[item.id] !== item.updatedAt)) {
        throw new Error("网站分组已变化，请刷新列表后重试。");
      }
      const changed = peers.filter(item => enabled ? (item.id === anchor.id ? item.isGroupCover !== true : item.isGroupCover === true) : item.id === anchor.id && item.isGroupCover === true);
      if (!changed.length) return [];
      const now = new Date(changed.reduce((latest, item) => Math.max(latest, (Date.parse(item.updatedAt) || 0) + 1), this.now())).toISOString();
      const updates = changed.map(item => ({ ...item, isGroupCover: enabled && item.id === anchor.id, updatedAt: now }));
      const byId = new Map(updates.map(item => [item.id, item]));
      for (const item of updates) queueProviderMutations(state, item, "update", now);
      state.items = state.items.map(item => byId.get(item.id) || item);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
      return updates;
    });
  }

  /** Delete one explicit project against the complete revision snapshot, atomically. */
  async deletePasswordGroup(anchorItemId: string, expected: Record<string, string>): Promise<void> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableUserContext(false, [anchorItemId]);
      const anchor = state.items.find((item): item is LoginItem => item.id === anchorItemId && item.kind === "login" && !item.deletedAt);
      if (!anchor?.passwordGroupId) throw new Error("此项目不存在或不属于显式分组，请重新打开项目。");
      if (!expected || typeof expected !== "object" || Array.isArray(expected)) throw new Error("分组成员已变化，请重新打开整个项目。");
      const members = passwordGroupMembers(anchor, state.items);
      const ids = new Set(members.map(item => item.id));
      const expectedIds = Object.keys(expected);
      if (expectedIds.length !== ids.size || expectedIds.some(id => !ids.has(id))) throw new Error("分组成员已变化，请重新打开整个项目。");
      if (members.some(item => typeof expected[item.id] !== "string" || expected[item.id] !== item.updatedAt)) throw new Error("分组成员已被修改，请重新打开整个项目后删除。");
      const now = new Date(Math.max(this.now(), ...members.map(item => (Date.parse(item.updatedAt) || 0) + 1))).toISOString();
      const deleted = new Map(members.map(item => [item.id, { ...item, deletedAt: now, updatedAt: now }]));
      for (const item of deleted.values()) queueProviderMutations(state, item, "delete", now);
      state.items = state.items.map(item => deleted.get(item.id) || item);
      state.updatedAt = now;
      await this.persist(state, key, envelope.kdf);
    });
  }

  async markProviderSyncFailure(providerId: string, message: string): Promise<void> {
    return this.runExclusive(async () => {
    const { state, envelope, key } = await this.mutableContext();
    // An empty queue for this provider leaves no retry state to advance; skip
    // the whole-vault write instead of persisting an unchanged vault.
    if (!state.mutationQueue.some((mutation) => mutation.providerId === providerId)) return;
    state.mutationQueue = state.mutationQueue.map((mutation) => mutation.providerId === providerId ? { ...mutation, attempts: Math.min(5, mutation.attempts + 1), lastError: message } : mutation);
    await this.persist(state, key, envelope.kdf, false, false);
    });
  }

  /** Background-only preparation. The batch contains secrets and must never be sent to a page. */
  async readLocalAttachmentSnapshot(providerId: string, itemId: string) {
    return this.runExclusive(async () => {
      const { envelope, key, session } = await this.unlockedContext();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      const item = localAttachmentOwner(state, providerId, itemId);
      return { sessionId: session.id, item: structuredClone(item), files: structuredClone((state.localItemAttachments || []).filter(row => row.itemId === itemId)) };
    });
  }

  async mutateLocalAttachment(input: LocalAttachmentMutation, sessionId: string) {
    const request = structuredClone(input);
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const result = await applyLocalAttachmentMutation(state, request);
      if (!result.replayed) await this.persist(state, key, envelope.kdf, false, true, () => this.assertLocalTransferSession(sessionId));
      return result.result;
    });
  }

  async prepareLocalTransfer(request: LocalTransferRequest, resources: readonly LocalTransferResource[] = []): Promise<{ sessionId: string; batch: LocalTransferBatch }> {
    const input = structuredClone(request), readbacks = structuredClone([...resources]);
    return this.runExclusive(async () => {
      const { envelope, key, session } = await this.unlockedContext();
      if (!session.id) throw new VaultLockedError();
      const state = await this.readDecodedSnapshot(envelope, key, session);
      const batch = await prepareLocalTransferBatch(state, input, readbacks);
      await this.assertLocalTransferSession(session.id);
      return { sessionId: session.id, batch };
    });
  }

  /** One encrypted commit for the whole selection; no remote mutation is enqueued. */
  async commitLocalTransfer(prepared: { sessionId: string; batch: LocalTransferBatch }, confirmed = false) {
    const input = structuredClone(prepared);
    return this.runExclusive(async () => {
      if (input.batch.request.action === 'move' && !confirmed) throw new Error('移动项目需要明确确认。');
      const { state, envelope, key } = await this.mutableContext();
      const result = await applyLocalTransferBatch(state, input.batch);
      if (!result.replayed) {
        await this.assertLocalTransferSession(input.sessionId);
        await this.persist(state, key, envelope.kdf, false, true, () => this.assertLocalTransferSession(input.sessionId));
      }
      return result;
    });
  }

  private async assertLocalTransferSession(sessionId: string): Promise<void> {
    const current = await this.sessions.read();
    if (!current?.id || current.id !== sessionId || current.expiresAt <= this.now()) throw new VaultLockedError();
  }

  private runExclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operationTail.then(operation, operation);
    this.operationTail = result.then(() => undefined, () => undefined);
    return result;
  }

  /** Recovery is explicit (retry/sync), and never reports a different new edit
   * as saved. No network transport is called while this vault queue is held. */
  async recoverMdbx2LocalWrites(providerId?: string, itemId?: string): Promise<void> {
    return this.runExclusive(async () => {
      void this.drainMdbx2LocalWriteAcks(providerId ? [providerId] : []);
      const { state } = await this.mutableContext();
      for (const journal of readMdbx2LocalWrites(state.mdbx2LocalWrites)) {
        if (journal.phase) continue;
        if (providerId && !journal.groups.some(group => group.account.id === providerId)) continue;
        if (itemId && !journal.items.some(entry => entry.after.id === itemId)) continue;
        await this.resumeMdbx2LocalWrite(journal.id);
      }
    });
  }

  async assertNoMdbx2LocalWrite(providerId: string): Promise<void> {
    await this.readProjection(state => {
      if (readMdbx2LocalWrites(state.mdbx2LocalWrites).some(journal => journal.phase !== 'reviewed' && journal.groups.some(group => group.account.id === providerId)))
        throw new Mdbx2LocalWritePendingError();
    });
  }

  async hasMdbx2LocalWriteForItems(itemIds: readonly string[]): Promise<boolean> {
    return this.readProjection(state => readMdbx2LocalWrites(state.mdbx2LocalWrites)
      .some(journal => journal.phase !== 'reviewed' && itemIds.some(id => localWriteItemIds(journal).has(id))));
  }

  /** Explicit whole-project review only reads current native sources. It never
   * replays old drafts, grants, attachment ownership or destructive follow-ups. */
  private async reviewMdbx2LocalWrite(conflictId: string): Promise<string[]> {
    return this.runExclusive(async () => {
      const { state, envelope, key } = await this.mutableContext();
      const journal = readMdbx2LocalWrites(state.mdbx2LocalWrites).find(row => row.phase
        && row.groups.some(group => `${row.id}:${group.account.id}` === conflictId));
      if (!journal || !this.mdbx2LegacySync) throw new Mdbx2LocalWritePendingError();
      const sessionId = this.mutationBase.get(key)!.session.id!;
      const ids = localWriteItemIds(journal);
      const drafts = [...state.items, ...journal.items.flatMap(entry => entry.before ? [entry.before] : [])];
      for (const item of drafts.filter(item => ids.has(item.id) && item.kind === 'login'))
        if (item.kind === 'login') for (const member of passwordGroupMembers(item, drafts)) ids.add(member.id);
      const sources: { providerId: string; items: VaultItem[] }[] = [];
      for (const group of journal.groups) {
        const account = state.providers.find(account => account.id === group.account.id && sameProviderBinding(account, group.account));
        if (!account) throw new Mdbx2LocalWritePendingError();
        // Empty mutation/recovery inputs make this an explicit full native read.
        const result = await this.mdbx2LegacySync(account, { ...state, items: [], mutationQueue: [], passwordProjectRemovals: [], mdbx2RestoreBatches: [] });
        await this.assertLocalTransferSession(sessionId);
        if (result.conflicts.length || result.warnings.length) throw new Error('当前来源无法完整读取，原草稿和来源已保留。请先处理数据库读取问题。');
        const remoteIds = new Set([...drafts.filter(item => ids.has(item.id)).flatMap(item => item.providerRefs.filter(ref => ref.providerId === account.id).map(ref => ref.remoteId)),
          ...group.receipt?.items.map(item => item.objectId) || []]);
        const selected = result.items.filter(item => ids.has(item.id) || item.providerRefs.some(ref => ref.providerId === account.id && remoteIds.has(ref.remoteId)));
        const closure = new Map(selected.map(item => [item.id, item]));
        for (const item of selected) if (item.kind === 'login') for (const member of passwordGroupMembers(item, result.items)) closure.set(member.id, member);
        for (const original of drafts.filter(item => ids.has(item.id))) if (original.kind === 'login')
          for (const member of passwordGroupMembers(original, result.items)) closure.set(member.id, member);
        sources.push({ providerId: account.id, items: [...closure.values()] });
      }
      const nativeProviders = new Set(journal.groups.map(group => group.account.id));
      // Preserve each source separately when they differ; never let the last
      // provider overwrite another provider's acknowledged current contents.
      const retained = state.items.flatMap(item => {
        if (!ids.has(item.id)) return [item];
        const refs = item.providerRefs.filter(ref => !nativeProviders.has(ref.providerId));
        return refs.length ? [{ ...item, providerRefs: refs }] : [];
      });
      const used = new Set(retained.map(item => item.id)), added: VaultItem[] = [];
      const selectedProvider = journal.groups.find(group => `${journal.id}:${group.account.id}` === conflictId)!.account.id;
      const anchors: string[] = [];
      for (const source of sources) for (const item of source.items) {
        const ref = item.providerRefs.find(ref => ref.providerId === source.providerId)!;
        const existing = state.items.find(row => row.providerRefs.some(old => old.providerId === source.providerId && old.remoteId === ref.remoteId));
        const preferred = existing?.id || item.id;
        const id = used.has(preferred) ? `mdbx-review:${journal.id}:${source.providerId}:${ref.remoteId}` : preferred;
        used.add(id); added.push({ ...item, id, providerRefs: [ref] });
        if (source.providerId === selectedProvider && !item.deletedAt && item.kind !== 'opaque') anchors.push(id);
      }
      state.items = [...retained, ...added];
      state.mdbx2LocalWrites = readMdbx2LocalWrites(state.mdbx2LocalWrites).map(row => row.id === journal.id
        ? { ...row, phase: 'reviewed', reviewItemIds: added.map(item => item.id) } : row);
      await this.persistRaw(state, key, envelope.kdf, false, false, () => this.assertLocalTransferSession(sessionId));
      return anchors;
    });
  }

  private async mutableUserContext(replacesRows = false, itemIds: readonly string[] = [], providerIds: readonly string[] = []) {
    void this.drainMdbx2LocalWriteAcks(providerIds);
    let context = await this.mutableContext(replacesRows);
    if (this.mdbx2LegacySync && context.state.providers.some(account => account.kind === 'mdbx2'
      && context.state.mutationQueue.some(row => row.providerId === account.id))) {
      const affected = new Set([...providerIds, ...context.state.items.filter(item => itemIds.includes(item.id))
        .flatMap(item => item.providerRefs.map(ref => ref.providerId))]);
      const accounts = context.state.providers.filter(account => account.kind === 'mdbx2' && affected.has(account.id)
        && context.state.mutationQueue.some(row => row.providerId === account.id));
      for (const account of accounts) {
        if (readMdbx2LocalWrites(context.state.mdbx2LocalWrites).some(row => !row.phase && row.groups.some(group => group.account.id === account.id)))
          throw new Mdbx2LocalWritePendingError();
        const sessionId = this.mutationBase.get(context.key)!.session.id!;
        const snapshot = structuredClone(context.state);
        // This local-only reconciliation reuses legacy operation scopes and
        // receipts. It is paid once for an old queue, never for a clean edit.
        const result = await this.mdbx2LegacySync(account, snapshot);
        await this.assertLocalTransferSession(sessionId);
        await this.applyProviderSyncInside(account.id, result.items, result.accountPatch, result.conflicts,
          result.sourceRecords, snapshot.items, [], [], false, [], { expectedAccount: account });
        if (result.conflicts.length) throw new Error('旧版 MDBX 待写修改有冲突，双方和当前草稿已保留，请先处理冲突。');
        context = await this.mutableContext(replacesRows);
      }
    }
    this.userWriteKeys.add(context.key);
    return context;
  }

  private async resumeMdbx2LocalWrite(id: string, beforeCommit?: () => Promise<void>, requireLockedAutofill = false): Promise<VaultState> {
    if (!this.mdbx2LocalWriter) throw new Mdbx2LocalWritePendingError();
    const initial = await this.mutableContext(true), journal = readMdbx2LocalWrites(initial.state.mdbx2LocalWrites).find(row => row.id === id);
    if (!journal) throw new Error('MDBX 原始写入意图不可用，已停止恢复。');
    assertLocalWriteUnchanged(initial.state, journal);
    const sessionId = this.mutationBase.get(initial.key)!.session.id!;
    const active = async () => { await beforeCommit?.(); await this.assertLocalTransferSession(sessionId); };
    const save = async (next: Mdbx2LocalWrite) => {
      await active();
      const { state, envelope, key } = await this.mutableContext(true);
      assertLocalWriteUnchanged(state, journal);
      state.mdbx2LocalWrites = readMdbx2LocalWrites(state.mdbx2LocalWrites).map(row => row.id === id ? next : row);
      await this.persistRaw(state, key, envelope.kdf, false, false, active);
    };
    let conflict: Mdbx2LocalWriteConflictError | undefined;
    let items: VaultItem[];
    try { items = await this.mdbx2LocalWriter.commit(journal, active, save); }
    catch (error) {
      if (!(error instanceof Mdbx2LocalWriteConflictError)) throw error;
      conflict = error; items = error.items;
    }
    await active();
    const { state, envelope, key } = await this.mutableContext(true);
    const completed = readMdbx2LocalWrites(state.mdbx2LocalWrites).find(row => row.id === id);
    if (!completed || completed.groups.some(group => !group.receipt && !group.rejected && !group.expired)) throw new Mdbx2LocalWritePendingError();
    const next = conflict ? structuredClone(state) : applyLocalWriteProjection(state, completed, items);
    if (conflict) {
      // Archive exact terminal facts and the complete original intent together.
      // Never apply fields.after, non-native drafts or queueAfter on failure.
      const observations = await this.mdbx2LocalWriter.observe(completed, active);
      const review: Mdbx2LocalWrite = { ...completed, phase: 'needs-review', observations };
      next.mdbx2LocalWrites = readMdbx2LocalWrites(state.mdbx2LocalWrites).map(row => row.id === id ? review : row);
      for (const fact of observations) {
        const original = state.items.find(item => item.id === fact.itemId);
        if (original && original.providerRefs.length === 1 && original.providerRefs[0].providerId === fact.providerId) {
          next.items = fact.current ? next.items.map(item => item.id === original.id ? fact.current! : item) : next.items.filter(item => item.id !== original.id);
        } else if (!original && fact.current && observations.filter(row => row.itemId === fact.itemId).length === 1) next.items.push(fact.current);
      }
    } else next.mdbx2LocalWrites = readMdbx2LocalWrites(state.mdbx2LocalWrites).filter(row => row.id !== id);
    next.mdbx2LocalWriteAcks = readMdbx2LocalWriteAcks([
      ...readMdbx2LocalWriteAcks(state.mdbx2LocalWriteAcks), ...completed.groups.filter(group => group.local && !group.expired).map(group => ({
        providerId: group.account.id, handle: String(group.account.config.vaultHandle), vaultId: group.vaultId,
        epoch: group.local!.epoch, scope: group.scope, operationId: (group.receipt || group.rejected)!.operationId
      }))
    ]);
    for (const pending of next.mdbx2LocalWrites) if (!pending.phase) assertLocalWriteUnchanged(next, pending);
    await this.persistRaw(next, key, envelope.kdf, requireLockedAutofill, true, active);
    void this.drainMdbx2LocalWriteAcks(completed.groups.map(group => group.account.id));
    if (conflict) throw conflict;
    return next;
  }

  /** At most eight acknowledgements per safe opportunity. Network/native waits
   * never hold the editing queue. The durable outbox, not this Promise, is the
   * recovery authority when an MV3 worker stops. */
  drainMdbx2LocalWriteAcks(priorityProviders: readonly string[] = []): Promise<void> {
    if (this.mdbx2AckDrain) return this.mdbx2AckDrain;
    const writer = this.mdbx2LocalWriter;
    if (!writer) return Promise.resolve();
    this.mdbx2AckDrain = (async () => {
      const batch = await this.runExclusive(async () => {
        const { state, key } = await this.mutableContext(true);
        const all = readMdbx2LocalWriteAcks(state.mdbx2LocalWriteAcks);
        const offset = this.mdbx2AckCursor % Math.max(1, all.length);
        const ordered = [...all.slice(offset), ...all.slice(0, offset)];
        // Half the budget remains fair to older/unrelated providers.
        const priority = ordered.filter(row => priorityProviders.includes(row.providerId)).slice(0, 4);
        const selected = [...priority, ...ordered.filter(row => !priority.includes(row))].slice(0, 8);
        this.mdbx2AckCursor += selected.length;
        return { sessionId: this.mutationBase.get(key)!.session.id!, rows: structuredClone(selected) };
      });
      if (!batch.rows.length) return;
      const outcomes = await Promise.allSettled(batch.rows.map(row => writer.acknowledge(row)));
      const confirmed = new Set(batch.rows.filter((_, index) => outcomes[index].status === 'fulfilled').map(row => JSON.stringify(row)));
      if (!confirmed.size) return;
      await this.runExclusive(async () => {
        await this.assertLocalTransferSession(batch.sessionId);
        const { state, envelope, key } = await this.mutableContext(true);
        state.mdbx2LocalWriteAcks = readMdbx2LocalWriteAcks(state.mdbx2LocalWriteAcks).filter(row => !confirmed.has(JSON.stringify(row)));
        await this.persistRaw(state, key, envelope.kdf, false, false, () => this.assertLocalTransferSession(batch.sessionId));
      });
    })().catch(() => { /* Completion is durable. Keep ACKs for the next safe opportunity. */ })
      .finally(() => { this.mdbx2AckDrain = undefined; });
    return this.mdbx2AckDrain;
  }

  private async mutableContext(replacesRows = false): Promise<{ state: VaultState; envelope: StoredHead; key: CryptoKey }> {
    const { envelope, key, session } = await this.unlockedContext();
    const base = await this.readDecodedSnapshot(envelope, key, session);
    this.mutationBase.set(key, { head: envelope, session, epoch: this.snapshotEpoch });
    // Replacing rows/journal arrays can share validated records. Callers that
    // mutate nested content in place must request the default isolated copy.
    return { state: replacesRows && envelope.version === 2 ? { ...base, settings: structuredClone(base.settings) } : structuredClone(base), envelope, key };
  }

  private recordBackend() {
    if (!this.storage.records) throw new Error('Record vault storage is unavailable');
    return this.storage.records;
  }

  // Authentication failure alone may mean a mistyped password. Only offer
  // recovery when a checkpoint under the very same protection verifies the key.
  private async checkDamagedHead(envelope: StoredHead, key: CryptoKey) {
    if (!this.storage.inspectDamage) return;
    const copies = await this.storage.recoveryCopies?.();
    if (!Array.isArray(copies)) return;
    for (const copy of copies) {
      if (JSON.stringify(copy?.envelope?.kdf) !== JSON.stringify(envelope.kdf)) continue;
      try { await decryptVaultState(copy.envelope, key); }
      catch { continue; }
      await this.markFailedHead(envelope);
      throw new VaultRecoveryRequiredError();
    }
  }

  private async decode(envelope: StoredHead, key: CryptoKey): Promise<VaultState> {
    return (await this.decodeForSession(envelope, key)).state;
  }

  private async decodeForSession(envelope: StoredHead, key: CryptoKey): Promise<{ state: VaultState; index?: RecordIndex }> {
    if (envelope.version === 1) return { state: await decryptVaultState(envelope, key) };
    const index = await this.readIndex(envelope, key);
    return { state: validateVaultPayload(indexPayload(index)), index };
  }

  private async readIndex(envelope: Extract<StoredHead, { version: 2 }>, key: CryptoKey) {
    try {
      const index = await readRecords(envelope, key, this.recordBackend().blocks);
      this.damagedHead = undefined;
      return index;
    } catch (error) {
      if (error instanceof VaultRecordIntegrityError && sameVaultEnvelope(envelope, await this.requireEnvelope())) {
        await this.markFailedHead(envelope);
      }
      throw error;
    }
  }

  private async assertSessionCurrent(session: VaultSessionRecord) {
    const current = await this.sessions.read();
    if (!current || current.id !== session.id || current.rawKey !== session.rawKey || current.expiresAt <= this.now())
      throw new VaultLockedError();
  }

  private async migrate(envelope: VaultEnvelope, key: CryptoKey, session: VaultSessionRecord): Promise<StoredHead> {
    let staged;
    try {
      staged = await this.stageRecords(envelope, key, key, envelope.kdf, () => this.assertSessionCurrent(session));
    } catch (error) {
      await this.assertSessionCurrent(session);
      const active = await this.requireEnvelope();
      if (!sameVaultEnvelope(active, envelope)) throw error;
      this.migrationDeferred = true;
      return envelope;
    }
    await this.refreshLockedAutofill(staged.state, staged.head);
    return staged.head;
  }

  private async stageRecords(envelope: VaultEnvelope, from: CryptoKey, to: CryptoKey, kdf: VaultKdfParameters, guard: () => void | Promise<void>) {
    const backend = this.recordBackend(), raw = await decryptVaultPayload(envelope, from);
    const state = validateVaultPayload(raw);
    const plan = await prepareRecords(raw as object, to, kdf, envelope.updatedAt);
    await guard();
    await backend.stage(envelope, plan);
    const checked = await readRecords(plan.head, to, backend.blocks);
    if (JSON.stringify(indexPayload(checked)) !== JSON.stringify(raw)) throw new Error('Vault migration verification failed');
    await guard();
    await backend.activate(envelope, plan.head);
    return { state, head: plan.head };
  }

  /** Call only within runExclusive: concurrent cache misses would invalidate each other's epoch.
   * Only a byte-identical authenticated envelope in the same live session can hit. */
  private async readDecodedSnapshot(envelope: StoredHead, key: CryptoKey, session: VaultSessionRecord): Promise<VaultState> {
    const cached = this.decodedSnapshot;
    const same = cached && cached.sessionId === session.id && cached.rawKey === session.rawKey
      && sameVaultEnvelope(cached.envelope, envelope);
    if (!same) this.clearDecryptedState();
    const epoch = this.snapshotEpoch;
    let index: RecordIndex | undefined;
    let state: VaultState;
    try {
      if (!same && envelope.version === 2) index = await this.readIndex(envelope, key);
      state = same ? cached.state : index ? validateVaultPayload(indexPayload(index)) : await this.decode(envelope, key);
    } catch (error) {
      if (!(error instanceof VaultRecordIntegrityError)) await this.checkDamagedHead(envelope, key);
      throw error;
    }
    if (session.expiresAt <= this.now()) { this.clearDecryptedState(); throw new VaultLockedError(); }
    if (epoch !== this.snapshotEpoch) throw new VaultLockedError();
    this.cacheSnapshot(envelope, session, state, index);
    return state;
  }

  private cacheSnapshot(envelope: StoredHead, session: VaultSessionRecord, state: VaultState, index?: RecordIndex) {
    if (index) this.recordIndex = index;
    this.decodedSnapshot = { envelope, sessionId: session.id, rawKey: session.rawKey, state };
    if (this.snapshotTimer !== undefined) clearTimeout(this.snapshotTimer);
    this.snapshotTimer = setTimeout(() => this.clearDecryptedState(), session.expiresAt - this.now());
    // Node tests should not stay alive for the browser session's expiry timer.
    if (typeof this.snapshotTimer === 'object') this.snapshotTimer.unref?.();
  }

  private updateLockedAutofillGrant(state: VaultState, itemId: string, enabled: boolean): void {
    const item = state.items.find((candidate) => candidate.id === itemId);
    if (enabled && (!item || !supportsLockedAutofill(item))) throw new Error("免解锁填写仅适用于有密码和匹配网站的未归档登录项。");
    const ids = new Set(state.settings.lockedAutofillItemIds || []);
    if (enabled) ids.add(itemId);
    else ids.delete(itemId);
    state.settings.lockedAutofillItemIds = [...ids];
  }

  private async refreshLockedAutofill(state: VaultState, envelope: StoredHead, required = false): Promise<void> {
    try { await this.lockedAutofill.prepare(state, envelope); }
    catch (error) {
      // Normal vault writes still commit: the new envelope invalidates the old cache.
      // An explicit grant must be fully prepared before reporting success.
      if (required) throw error;
    }
  }

  private async persist(state: VaultState, key: CryptoKey, kdf: VaultKdfParameters, requireLockedAutofill = false, activity = true, beforeCommit?: () => Promise<void>, editedLoginIndex?: number): Promise<void> {
    const previous = this.decodedSnapshot?.state;
    if (previous) for (const journal of readMdbx2LocalWrites(previous.mdbx2LocalWrites).filter(row => row.phase === 'needs-review')) {
      const ids = localWriteItemIds(journal);
      if (JSON.stringify(previous.items.filter(item => ids.has(item.id))) !== JSON.stringify(state.items.filter(item => ids.has(item.id)))
        || JSON.stringify(previous.mutationQueue.filter(row => ids.has(row.itemId))) !== JSON.stringify(state.mutationQueue.filter(row => ids.has(row.itemId))))
        throw new Error('此完整项目需要重新审阅，原草稿及已保存部分已保留。');
    }
    if (previous) for (const journal of readMdbx2LocalWrites(previous.mdbx2LocalWrites).filter(row => !row.phase)) {
      if (!state.mdbx2LocalWrites?.some(row => row.id === journal.id)) throw new Mdbx2LocalWritePendingError();
      assertLocalWriteUnchanged(state, journal);
    }
    // The native coordinator only prepares queued MDBX writes. Avoid serializing
    // the entire vault for a local edit when there is no native intent.
    if (this.userWriteKeys.delete(key) && this.mdbx2LocalWriter && previous
      && state.providers.some(account => account.kind === 'mdbx2' && state.mutationQueue.some(row => row.providerId === account.id))) {
      // Reject malformed user fields before making any native write durable.
      validateVaultPayload(JSON.parse(JSON.stringify(state)));
      const base = this.mutationBase.get(key);
      if (!base?.session.id) throw new VaultLockedError();
      const active = async () => { await beforeCommit?.(); await this.assertLocalTransferSession(base.session.id!); };
      const journal = await this.mdbx2LocalWriter.prepare(previous, state, active);
      if (journal) {
        const prepared = { ...previous, mdbx2LocalWrites: [...readMdbx2LocalWrites(previous.mdbx2LocalWrites), journal] };
        await this.persistRaw(prepared, key, kdf, false, false, active);
        const completed = await this.resumeMdbx2LocalWrite(journal.id, beforeCommit, requireLockedAutofill);
        Object.assign(state, completed);
        return;
      }
    }
    await this.persistRaw(state, key, kdf, requireLockedAutofill, activity, beforeCommit, editedLoginIndex);
  }

  private patchLoginIndex(previous: VaultState, next: VaultState, index: RecordIndex, plan: RecordIndex) {
    const before = index.fields.find(field => field.name === 'items' && field.array)?.leaves;
    const after = plan.fields.find(field => field.name === 'items' && field.array)?.leaves;
    if (!before || !after || before.length !== after.length
        || previous.items.length !== before.length || next.items.length !== after.length) return false;
    let changed = 0;
    for (let i = 0; i < before.length; i++) {
      const old = previous.items[i], item = next.items[i];
      if (before[i] === after[i]) {
        // Login migration depends only on the row. Preserve its identity for subsequent patches.
        if (old.kind === 'login' && item.kind === 'login') next.items[i] = old;
        continue;
      }
      if (++changed > 64 || old.kind !== 'login' || item.kind !== 'login'
          || old.passwordGroupId || item.passwordGroupId || !this.loginIndex?.replace(old, item)) return false;
    }
    return true;
  }

  private async persistRaw(state: VaultState, key: CryptoKey, kdf: VaultKdfParameters, requireLockedAutofill = false, activity = true, beforeCommit?: () => Promise<void>, editedLoginIndex?: number): Promise<void> {
    // Old extensions reject schema 3 instead of ignoring a new authorization
    // gate and applying retained transport pending without user confirmation.
    state.schemaVersion = requiredVaultSchema(state);
    // Once native deletion is authorized, freeze its local sources through
    // final adoption. This also covers edits through import, groups and settings.
    if (state.bitwardenBatchTransfers?.some(batch => batch.status === 'writing' && (batch.mdbxMoves?.length || batch.keepassMoves?.length))) {
      const copies = readBitwardenCipherCopies(state.bitwardenCipherCopies);
      for (const batch of readBitwardenBatches(state.bitwardenBatchTransfers)) {
        const groups = [...(batch.mdbxMoves || []), ...(batch.keepassMoves || [])];
        if (batch.status !== 'writing' || !groups.length) continue;
        const bindings = [batch.target, ...groups.map(group => group.account)];
        if (bindings.some(expected => !state.providers.some(current => current.enabled && sameProviderBinding(current, expected))))
          throw new Error('移动恢复期间不能移除、停用或替换来源及目标连接。');
        if (groups.some(group => group.deletion)) await assertBitwardenBatchMoveCurrent(state, batch, copies);
      }
    }
    const grants = new Set(state.settings.lockedAutofillItemIds || []);
    if (grants.size) {
      const eligible = new Set(state.items.filter(item => grants.has(item.id) && supportsLockedAutofill(item)).map(item => item.id));
      state.settings.lockedAutofillItemIds = [...grants].filter(id => eligible.has(id));
    }
    const base = this.mutationBase.get(key);
    if (!base) throw new VaultLockedError();
    const check = async () => {
      await beforeCommit?.();
      if (base.epoch !== this.snapshotEpoch) throw new VaultLockedError();
      await this.assertSessionCurrent(base.session);
    };
    if (base.head.version === 2 && JSON.stringify(kdf) === JSON.stringify(base.head.kdf)) {
      const index = this.recordIndex, backend = this.recordBackend();
      if (!index || !sameVaultEnvelope(index.head, base.head)) throw new VaultLockedError();
      const previous = this.decodedSnapshot?.state;
      const plan = await prepareRecords(state, key, kdf, state.updatedAt, index,
        editedLoginIndex !== undefined && previous ? previous as unknown as Record<string,unknown> : undefined);
      // A single login edit also reuses unrelated validated metadata.
      let next: VaultState;
      if (editedLoginIndex !== undefined && previous) {
        const selected = state.items[editedLoginIndex];
        const partial = validateVaultPayload(JSON.parse(JSON.stringify({
          magic: state.magic, schemaVersion: state.schemaVersion, providers: state.providers, settings: state.settings,
          items: [selected], mutationQueue: state.mutationQueue, nearbyReceiveStates: state.nearbyReceiveStates, mdbx2LocalWrites: state.mdbx2LocalWrites
        })));
        next = { ...previous, updatedAt: state.updatedAt, settings: partial.settings, mutationQueue: partial.mutationQueue,
          items: state.items.slice() };
        next.items[editedLoginIndex] = partial.items[0];
      } else next = previous ? validateRecordUpdate(previous, index, plan) : validateVaultPayload(indexPayload(plan));
      const checkpoint = await backend.checkpointDue()
        ? await encryptVaultState(indexPayload(index) as unknown as VaultState, key, kdf) : undefined;
      await this.refreshLockedAutofill(state, plan.head, requireLockedAutofill);
      await check();
      await backend.commit(base.head, plan, checkpoint);
      if (base.epoch === this.snapshotEpoch && this.decodedSnapshot && base.session.expiresAt > this.now()) {
        this.snapshotEpoch++;
        this.recordIndex = { head: plan.head, fields: plan.fields };
        if (editedLoginIndex !== undefined && previous && previous.items.length === next.items.length) {
          const before = index.fields.find(field => field.name === 'items')?.leaves;
          const after = plan.fields.find(field => field.name === 'items')?.leaves;
          const edited = next.items[editedLoginIndex];
          if (before && after) this.snapshotReader?.edited(before, after, editedLoginIndex, edited.id);
          // Index maintenance is optional after a durable commit. A failed patch must
          // never leave stale results or turn a successful save into a retry.
          try {
            if (!this.loginIndex?.replace(previous.items[editedLoginIndex], edited)) this.loginIndex = undefined;
          } catch { this.loginIndex = undefined; }
        } else if (this.loginIndex && previous) {
          // Patch only exact same-position login replacements after a durable commit.
          // Any structural change or failed patch discards the entire derived index.
          try {
            if (!this.patchLoginIndex(previous, next, index, plan)) this.loginIndex = undefined;
          } catch { this.loginIndex = undefined; }
        } else this.loginIndex = undefined;
        this.decodedSnapshot = { ...this.decodedSnapshot, envelope: plan.head, state: next };
      } else this.clearDecryptedState();
    } else {
      const envelope = await encryptVaultState(state, key, kdf);
      await this.refreshLockedAutofill(state, envelope, requireLockedAutofill);
      await check();
      await this.storage.write(envelope, base.head);
      this.clearDecryptedState();
    }
    this.scheduleDirectorySave();
    try {
      if (activity) await this.touchSession(state.settings.autoLockMinutes);
    } catch {
      // The encrypted IndexedDB write is already durable. Failing the caller here
      // would make a committed mutation look rolled back and invite duplicate writes.
      // Keeping the previous expiry is fail-secure: the vault may lock sooner.
    }
  }

  private async requireEnvelope(): Promise<StoredHead> {
    const envelope = await this.readHead();
    if (!envelope) { this.clearDecryptedState(); throw new Error("Vault is not initialized"); }
    return envelope;
  }

  private async deviceKey(kdf: DeviceVaultKdfParameters): Promise<CryptoKey> {
    const rawKey = await this.deviceKeys.read(kdf.keyId);
    if (!rawKey) throw new Error("此免主密码密码库的设备密钥不可用。");
    return importVaultKey(rawKey);
  }

  private async unlockedContext(): Promise<{ envelope: StoredHead; key: CryptoKey; session: VaultSessionRecord }> {
    let envelope = await this.requireEnvelope();
    const session = await this.sessions.read();
    if (!session || session.expiresAt <= this.now()) {
      this.clearDecryptedState();
      await this.sessions.clear();
      throw new VaultLockedError();
    }
    if (this.decodedSnapshot && (this.decodedSnapshot.rawKey !== session.rawKey || this.decodedSnapshot.sessionId !== session.id)) this.clearDecryptedState();
    const key = await importVaultKey(session.rawKey);
    if (envelope.version === 1 && this.storage.records && !this.migrationDeferred) {
      envelope = await this.migrate(envelope, key, session);
    }
    return { envelope, key, session };
  }

  private async startSession(key: CryptoKey, autoLockMinutes: number, decoded?: { state: VaultState; index?: RecordIndex }): Promise<void> {
    this.clearDecryptedState();
    this.damagedHead = undefined;
    this.migrationDeferred = false;
    const now = this.now();
    const session = {
      id: crypto.randomUUID(),
      rawKey: await exportVaultKey(key),
      lastActivityAt: now,
      expiresAt: now + autoLockMinutes * 60_000
    };
    await this.sessions.write(session);
    if (decoded?.index) {
      // Cache only under the head that was authenticated, even if migration or
      // another worker replaced it. Every reader rechecks the live head and session.
      const epoch = this.snapshotEpoch;
      await this.assertSessionCurrent(session);
      if (epoch === this.snapshotEpoch) this.cacheSnapshot(decoded.index.head, session, decoded.state, decoded.index);
    }
    void this.drainMdbx2LocalWriteAcks();
    this.scheduleDirectorySave();
  }

  private async touchSession(autoLockMinutes: number): Promise<void> {
    const session = await this.sessions.read();
    if (!session || session.expiresAt <= this.now()) throw new VaultLockedError();
    const now = this.now();
    await this.sessions.write({ ...session, lastActivityAt: now, expiresAt: now + autoLockMinutes * 60_000 });
  }
}

function sameVaultEnvelope(left: Readonly<StoredHead>, right: Readonly<StoredHead>): boolean {
  return left.version === right.version && (left.version !== 2 || (right.version === 2 && left.vaultId === right.vaultId && left.bytes === right.bytes)) && left.cipher === right.cipher && left.iv === right.iv
    && left.ciphertext === right.ciphertext && left.updatedAt === right.updatedAt
    && JSON.stringify(left.kdf) === JSON.stringify(right.kdf);
}

/** A selected fill needs only its login and the same OTP source as the full read. */
function autofillContextItems(items: VaultItem[], selectedItemId?: string): VaultItem[] {
  if (selectedItemId === undefined) return items.filter(item => !item.deletedAt && !item.archivedAt);
  const selected = items.find(item => item.id === selectedItemId && !item.deletedAt && !item.archivedAt);
  if (!selected) return [];
  const otp = selected.kind === 'login' ? findBoundTotpItem(selected, items) : undefined;
  return otp ? [selected, otp] : [selected];
}

function providerWithRedactedLastError(provider: ProviderAccount): ProviderAccount {
  return provider.lastError ? { ...provider, lastError: redactProviderMessage(provider.lastError) } : provider;
}

function publicProviderAccount(provider: ProviderAccount): ProviderAccount {
  const safe = providerWithRedactedLastError(provider);
  if (provider.kind === "monica-webdav") {
    return {
      ...safe,
      config: {
        baseUrl: stringConfig(provider, "baseUrl"),
        username: stringConfig(provider, "username"),
        lastFileName: stringConfig(provider, "lastFileName") || undefined,
        lastEtag: stringConfig(provider, "lastEtag") || undefined,
        passwordConfigured: Boolean(stringConfig(provider, "password")),
        backupPasswordConfigured: Boolean(stringConfig(provider, "backupPassword"))
      }
    };
  }
  if (provider.kind === "bitwarden") {
    const state = provider.config.accountState;
    const accountState = state && typeof state === "object" && !Array.isArray(state) ? state as Record<string, unknown> : undefined;
    const safeList = (value: unknown) => Array.isArray(value)
      ? value.filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && !Array.isArray(entry)))
        .map((entry) => Object.fromEntries(Object.entries(entry).filter(([key]) => ["id", "name", "type", "role", "collections", "enabled"].includes(key))))
      : [];
    return {
      ...safe,
      config: {
        vaultUrl: stringConfig(provider, "vaultUrl"),
        email: stringConfig(provider, "email"),
        authenticated: Boolean(stringConfig(provider, "accessToken")),
        accountState: accountState ? {
          userId: typeof accountState.userId === "string" ? accountState.userId : undefined,
          organizations: safeList(accountState.organizations),
          policies: safeList(accountState.policies),
          serverRevision: typeof accountState.serverRevision === "string" ? accountState.serverRevision : undefined,
          syncedAt: typeof accountState.syncedAt === "string" ? accountState.syncedAt : undefined
        } : undefined
      }
    };
  }
  if (provider.kind === "keepass") {
    const protectionMode = stringConfig(provider, "protectionMode");
    const sourceMode = stringConfig(provider, "sourceMode");
    return {
      ...safe,
      config: {
        ...(Number.isFinite(Number(provider.config.databaseId)) ? { databaseId: Number(provider.config.databaseId) } : {}),
        fileName: stringConfig(provider, "fileName") || undefined,
        protectionMode: ["password", "key-file", "password-and-key-file", "empty"].includes(protectionMode)
          ? protectionMode
          : undefined,
        ...(sourceMode === "webdav" ? {
          sourceMode: "webdav",
          webDavBaseUrl: stringConfig(provider, "webDavBaseUrl") || undefined,
          webDavUsername: stringConfig(provider, "webDavUsername") || undefined,
          remotePath: stringConfig(provider, "remotePath") || undefined,
          webDavPasswordConfigured: "webDavPassword" in provider.config,
          databaseCredentialStored: "databasePassword" in provider.config,
          keyFileConfigured: Boolean(stringConfig(provider, "keyFile")),
          workingCopyAvailable: Number.isSafeInteger(provider.config.workingCopyRevision) && Number(provider.config.workingCopyRevision) > 0,
          remoteEtagAvailable: Boolean(stringConfig(provider, "remoteEtag")),
          ...publicKeePassRemoteFailure(provider)
        } : sourceMode === "onedrive" ? {
          sourceMode: "onedrive",
          oneDriveDriveId: stringConfig(provider, "oneDriveDriveId") || undefined,
          oneDriveItemId: stringConfig(provider, "oneDriveItemId") || undefined,
          ...publicOneDriveConnection(provider.config.oneDriveConnection),
          databaseCredentialStored: "databasePassword" in provider.config,
          keyFileConfigured: Boolean(stringConfig(provider, "keyFile")),
          workingCopyAvailable: Number.isSafeInteger(provider.config.workingCopyRevision) && Number(provider.config.workingCopyRevision) > 0,
          remoteEtagAvailable: Boolean(stringConfig(provider, "remoteEtag")),
          ...publicKeePassRemoteFailure(provider)
        } : sourceMode === "local-file" ? {
          sourceMode: "local-file",
          ...(/^[a-f0-9]{64}$/.test(stringConfig(provider, "localFileSourceSha256"))
            ? { localFileSourceSha256: stringConfig(provider, "localFileSourceSha256") } : {})
        } : {})
      }
    };
  }
  if (provider.kind === "mdbx-legacy") {
    return {
      ...safe,
      config: {
        fileName: stringConfig(provider, "fileName") || undefined,
        formatVersion: "MDBX-1",
        supportState: "unsupported"
      }
    };
  }
  if (provider.kind === "mdbx2") {
    return {
      ...safe,
      config: {
        formatVersion: provider.config.formatVersion === "MDBX-3" ? "MDBX-3" : "MDBX-2",
        vaultHandle: stringConfig(provider, "vaultHandle") || undefined,
        runtimeBackend: mdbx2AccountBackend(provider),
        schemaVersion: typeof provider.config.schemaVersion === "number" ? provider.config.schemaVersion : undefined,
        syncTransport: provider.config.syncTransport === "onedrive" ? "onedrive" : "webdav",
        webDavBaseUrl: stringConfig(provider, "webDavBaseUrl") || undefined,
        webDavUsername: stringConfig(provider, "webDavUsername") || undefined,
        webDavPasswordConfigured: Boolean(stringConfig(provider, "webDavPassword")),
        oneDriveDriveId: stringConfig(provider, "oneDriveDriveId") || undefined,
        ...publicOneDriveConnection(provider.config.oneDriveConnection),
        remotePath: stringConfig(provider, "remotePath") || undefined,
        syncConfigured: Boolean(stringConfig(provider, "syncStateHandle")),
        hostVerifiedAt: stringConfig(provider, "hostVerifiedAt") || undefined
      }
    };
  }
  return { ...safe, config: {} };
}

export class VaultHelloRequiredError extends Error {
  constructor(message = "此设备密钥密码库需要 Windows Hello 验证；本机绑定不可用时请使用加密整库备份恢复。") {
    super(message);
    this.name = "VaultHelloRequiredError";
  }
}

function withWindowsHelloBindingId(kdf: DeviceVaultKdfParameters, bindingId: string): DeviceVaultKdfParameters {
  return { name: "DEVICE-KEY", keyId: kdf.keyId, windowsHelloBindingId: bindingId };
}

function withoutWindowsHelloBindingId(kdf: VaultKdfParameters): VaultKdfParameters {
  return kdf.name === "DEVICE-KEY" ? { name: "DEVICE-KEY", keyId: kdf.keyId } : kdf;
}

export interface WindowsHelloNativeEnrollment {
  version: 1;
  bindingId: string;
  rpId: "monica-extension.local";
  enrolledAtUnixSeconds: number;
  verified: true;
}

function publicOneDriveConnection(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const profile = (value as Record<string, unknown>).profile;
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) return {};
  const fields = profile as Record<string, unknown>;
  return {
    oneDriveClientId: parseOneDriveConnection(value)?.clientId,
    oneDriveUsername: typeof fields.username === "string" ? fields.username.slice(0, 320) : undefined,
    oneDriveDisplayName: typeof fields.displayName === "string" ? fields.displayName.slice(0, 256) : undefined
  };
}

function stringConfig(provider: ProviderAccount, key: string): string {
  return typeof provider.config[key] === "string" ? provider.config[key] as string : "";
}

const PUBLIC_KEEPASS_REMOTE_ERROR_CODES = new Set([
  "remote-provider-invalid", "remote-working-copy-missing", "remote-credential-missing", "remote-key-file-invalid",
  "remote-operation-reused", "remote-cache-key-missing", "remote-receipt-invalid", "remote-rebase-conflict", "remote-project-batch-limit",
  "remote-path-invalid", "remote-file-missing", "remote-metadata-invalid", "remote-etag-required",
  "remote-download-too-large", "remote-upload-too-large", "remote-write-verification-failed",
  "record-invalid", "revision-stale", "operation-reused", "cancelled", "timeout", "network", "rate-limited",
  "server", "authentication", "permission", "not-found", "conflict", "client", "unknown"
]);

function publicKeePassRemoteFailure(provider: ProviderAccount): Record<string, unknown> {
  const code = stringConfig(provider, "remoteLastErrorCode");
  const at = stringConfig(provider, "remoteLastErrorAt");
  if (!PUBLIC_KEEPASS_REMOTE_ERROR_CODES.has(code) || !Number.isFinite(Date.parse(at))) return {};
  return {
    remoteLastErrorCode: code,
    remoteLastErrorRetryable: provider.config.remoteLastErrorRetryable === true,
    remoteLastErrorAt: at
  };
}

/** UI drafts own destination selection, never a provider's acknowledged remote identity. */
function providerReferencesForEdit(item: VaultItem, existing: VaultItem | undefined, state: Pick<VaultState, "providers" | "mutationQueue">): ProviderReference[] {
  const requested = item.providerRefs ?? existing?.providerRefs ?? [];
  if (!Array.isArray(requested)) throw new Error("项目的密码源引用格式无效。");
  const available = new Set(state.providers.map(provider => provider.id));
  const selected = new Set<string>();
  const result = requested.map(reference => {
    if (!reference || typeof reference.providerId !== "string" || !available.has(reference.providerId) || selected.has(reference.providerId)) throw new Error("项目的密码源不存在或引用重复，请重新选择保存位置。");
    selected.add(reference.providerId);
    const authoritative = existing?.providerRefs.find(current => current.providerId === reference.providerId);
    // A new binding is a create even if a copied draft contains a different
    // database's remoteId/revision/folder. Sync and completed-transfer adoption
    // have separate authoritative APIs and do not pass through this edit path.
    return authoritative ? { ...authoritative } : { providerId: reference.providerId };
  });
  // Detaching a still-pending destination would leave an unrouteable mutation
  // or an ambiguous in-flight create behind. Finish it before changing targets.
  if (existing?.providerRefs.some(reference => !selected.has(reference.providerId) && state.mutationQueue.some(mutation => mutation.itemId === item.id && mutation.providerId === reference.providerId))) throw new Error("原密码源仍有待写入修改，请先完成同步再更改保存位置。");
  return result;
}

function queueProviderMutations(state: VaultState, item: VaultItem, operation: PendingMutation["operation"], now: string, layoutOnly = false): void {
  for (const reference of item.providerRefs) {
    const provider = state.providers.find((candidate) => candidate.id === reference.providerId);
    if (!provider || provider.kind === "local") continue;
    // Bitwarden does not carry wallet layout. Retain any pending content
    // mutation, but do not create a remote write just to change local order.
    if (layoutOnly && reference.remoteId && provider.kind === 'bitwarden') continue;
    queueProviderMutation(state, item, provider.id, operation, now);
  }
}

function hasPendingLocalTrashOperation(state: VaultState, itemId: string): boolean {
  return state.mutationQueue.some(row => row.itemId === itemId)
    || state.providerConflicts.some(row => row.itemId === itemId)
    || pendingRemovalTouches(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), new Set([itemId]))
    || readMdbx2RestoreJournal(state.mdbx2Restores).some(row => row.status === 'prepared' && row.source.id === itemId)
    || readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(row => row.status !== 'completed'
      && row.entries.some(entry => entry.expected.id === itemId || entry.result.id === itemId))
    || Boolean(state.bitwardenBatchTransfers?.some(row => row.status === 'writing' && row.request.action === 'move' && row.request.itemIds.includes(itemId)));
}

function withoutRemovedLocalLinks(item: VaultItem, removed: Set<string>): VaultItem {
  if (item.kind !== 'login') return item;
  const noteId = item.boundNoteEntryId?.startsWith('note:') ? item.boundNoteEntryId.slice(5) : item.boundNoteEntryId;
  const ssoId = item.ssoRefLogicalId?.startsWith('password:') ? item.ssoRefLogicalId.slice(9) : item.ssoRefLogicalId;
  const boundTotpItemId = item.boundTotpItemId && removed.has(item.boundTotpItemId) ? undefined : item.boundTotpItemId;
  const boundNoteEntryId = noteId && removed.has(noteId) ? undefined : item.boundNoteEntryId;
  const ssoRefLogicalId = ssoId && removed.has(ssoId) ? undefined : item.ssoRefLogicalId;
  if (boundTotpItemId === item.boundTotpItemId && boundNoteEntryId === item.boundNoteEntryId
    && ssoRefLogicalId === item.ssoRefLogicalId) return item;
  return { ...item, boundTotpItemId, boundNoteEntryId, ssoRefLogicalId };
}

function queueProviderMutation(
  state: VaultState,
  item: VaultItem,
  providerId: string,
  operation: PendingMutation["operation"],
  now: string
): void {
  const reference = item.providerRefs.find((candidate) => candidate.providerId === providerId);
  if (!reference) throw new Error("排队项目缺少对应的密码源引用。");
  const existing = state.mutationQueue.find((mutation) => mutation.providerId === providerId && mutation.itemId === item.id);
  if (operation === "delete" && existing?.operation === "create" && !reference.remoteId) {
    state.mutationQueue = state.mutationQueue.filter((mutation) => mutation !== existing);
    return;
  }
  const nextOperation = operation === "delete" ? "delete" : reference.remoteId ? "update" : "create";
  const queued: PendingMutation = {
    id: existing?.id || crypto.randomUUID(),
    providerId,
    itemId: item.id,
    operation: nextOperation,
    ...(nextOperation === 'update' && existing?.keepassRestore ? { keepassRestore: true as const } : {}),
    createdAt: existing?.createdAt || now,
    attempts: existing?.attempts || 0
  };
  state.mutationQueue = existing
    ? state.mutationQueue.map((mutation) => mutation === existing ? queued : mutation)
    : [...state.mutationQueue, queued];
}

function providerMutationReceiptKey(receipt: Pick<ProviderMutationReceipt, "providerId" | "mutationId">): string {
  return `${receipt.providerId}\u0000${receipt.mutationId}`;
}

function sameProviderMutationIntent(left: ProviderMutationReceipt, right: ProviderMutationReceipt): boolean {
  return left.providerId === right.providerId
    && left.mutationId === right.mutationId
    && left.itemId === right.itemId
    && left.operation === right.operation
    && left.intentFingerprint === right.intentFingerprint
    && (left.fingerprintVersion || 1) === (right.fingerprintVersion || 1)
    && (left.remoteId || "") === (right.remoteId || "")
    && (left.baseRevision || "") === (right.baseRevision || "");
}

function boundedMutationIds(input: string[]): Set<string> {
  if (!Array.isArray(input) || input.length > 100) throw new Error("密码源持久同步操作数量超过单批上限。");
  const ids = new Set<string>();
  for (const id of input) {
    if (typeof id !== "string" || !id || id.length > 512 || /[\u0000-\u001f\u007f]/.test(id) || ids.has(id)) {
      throw new Error("密码源持久同步操作标识无效或重复。");
    }
    ids.add(id);
  }
  return ids;
}

function baseProviderRemoteId(remoteId: string): string {
  return remoteId.replace(/#(?:fido2:.*|totp)$/, "");
}

function queueImportedProviderMutations(
  item: VaultItem,
  providersById: Map<string, ProviderAccount>,
  queuedByProviderItem: Map<string, PendingMutation>,
  now: string
): void {
  for (const reference of item.providerRefs) {
    const provider = providersById.get(reference.providerId);
    if (!provider || provider.kind === "local") continue;
    const key = `${provider.id}\u0000${item.id}`;
    const existing = queuedByProviderItem.get(key);
    queuedByProviderItem.set(key, {
      id: existing?.id || crypto.randomUUID(),
      providerId: provider.id,
      itemId: item.id,
      operation: reference.remoteId ? "update" : "create",
      createdAt: existing?.createdAt || now,
      attempts: existing?.attempts || 0
    });
  }
}

// Unchanged authenticated leaves already have detached, validated projections.
// Only skip row-local migrations. OTP repair, settings, bindings and journals
// still run together, and a structural change takes the normal validation path.
function validateRecordUpdate(previous: VaultState, index: RecordIndex, plan: RecordIndex): VaultState {
  const payload = indexPayload(plan);
  const positions = (name: 'items' | 'sourceRecords') => {
    const old = index.fields.find(field => field.name === name && field.array)?.leaves;
    const rows = plan.fields.find(field => field.name === name && field.array)?.leaves;
    if (!old || !rows || rows.length !== old.length || old.length !== previous[name].length || rows.length < 64) return;
    const changed: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] !== old[i]) changed.push(i);
    }
    if (changed.length === rows.length) return;
    return changed;
  };
  // Nearby receipts can change OTP parameters even for an unchanged leaf.
  const items = previous.nearbyLocalReceipts?.length || (Array.isArray(payload.nearbyLocalReceipts) && payload.nearbyLocalReceipts.length)
    ? undefined : positions('items');
  const sources = positions('sourceRecords');
  if (!items && !sources) return validateVaultPayload(payload);
  const partial = validateVaultPayload({ ...payload,
    ...(items && { items: items.map(i => (payload.items as unknown[])[i]) }),
    ...(sources && { sourceRecords: sources.map(i => (payload.sourceRecords as unknown[])[i]) })
  });
  // Migration can filter invalid source records. Never reinsert a discarded row.
  if (sources && sources.length !== partial.sourceRecords.length) return validateVaultPayload(payload);
  if (items) {
    const next = previous.items.slice();
    items.forEach((position, i) => { next[position] = partial.items[i]; });
    partial.items = next;
  }
  if (sources) {
    const next = previous.sourceRecords.slice();
    sources.forEach((position, i) => { next[position] = partial.sourceRecords[i]; });
    partial.sourceRecords = next;
  }
  return partial;
}

function mergeProviderSyncItems(
  providerId: string,
  snapshot: VaultItem[],
  current: VaultItem[],
  remote: VaultItem[],
  acknowledgementsByItemId: Map<string, ProviderAcknowledgedMutation> = new Map(),
  adoptRemoteRemovals = false,
  confirmedRemovedItemIds = new Set<string>()
): { items: VaultItem[]; conflicts: ProviderConflictInput[]; locallyChangedIds: Set<string>; confirmedMutationIds: Set<string> } {
  const snapshotById = new Map(snapshot.map((item) => [item.id, item]));
  const currentById = new Map(current.map((item) => [item.id, item]));
  const remoteById = new Map(remote.map((item) => [item.id, item]));
  const ids = new Set([...snapshotById.keys(), ...currentById.keys(), ...remoteById.keys()]);
  const replacementById = new Map<string, VaultItem | undefined>();
  const conflicts: ProviderConflictInput[] = [];
  const locallyChangedIds = new Set<string>();
  const confirmedMutationIds = new Set<string>();

  for (const id of ids) {
    const before = snapshotById.get(id);
    const local = currentById.get(id);
    const incoming = remoteById.get(id);
    // Compare both sides against the same serialization. Passkey usage and
    // counter history have separate merge rules in sameVaultItem.
    const baseline = before?.kind === "login" && before !== local && before !== incoming ? JSON.stringify(before) : undefined;
    const localChanged = baseline === undefined ? !sameVaultItem(local, before) : JSON.stringify(local) !== baseline;
    const remoteChanged = baseline === undefined ? !sameVaultItem(incoming, before) : JSON.stringify(incoming) !== baseline;
    const acknowledgement = acknowledgementsByItemId.get(id);
    if (localChanged) locallyChangedIds.add(id);

    if (!before) {
      if (!local && incoming) replacementById.set(id, incoming);
      else if (local && incoming && !sameVaultItem(local, incoming) && referencesProvider(providerId, local, incoming)) {
        conflicts.push({ itemId: id, reason: "同步期间本地和远端同时新增了同一项目。", local, remote: incoming });
      }
      continue;
    }
    // The incoming projection is the acknowledgement of the snapshot intent,
    // not an independent remote edit. If the user changed the item while the
    // request was in flight, preserve that newer payload and only rebase the
    // authoritative remote reference so a follow-up mutation remains queued.
    if (acknowledgement?.followUp && local) {
      replacementById.set(id, withAcknowledgedProviderReference(local, incoming, providerId, acknowledgement.remoteId));
      continue;
    }
    if (localChanged && acknowledgement && local) {
      replacementById.set(id, withAcknowledgedProviderReference(local, incoming, providerId, acknowledgement.remoteId));
      continue;
    }
    // The adapter has observed our delete: neither side needs to retain a
    // tombstone or a pending delete mutation.
    if (local?.deletedAt && !incoming) {
      replacementById.set(id, undefined);
      locallyChangedIds.delete(id);
      confirmedMutationIds.add(id);
      continue;
    }
    // Local delete during create: attach the newly issued remote ID so the
    // remaining mutation becomes a remote delete, never an update that revives it.
    if (local?.deletedAt && incoming && isRemoteReferenceAcknowledgement(providerId, before, incoming)) {
      replacementById.set(id, withProviderReference(local, incoming, providerId));
      continue;
    }
    // A create acknowledgement may add a remote ID/revision while the user is
    // editing the local item. Keep the Monica ID and local payload stable, but
    // attach the remote reference so the remaining mutation becomes an update.
    if (local && !local.deletedAt && incoming && isRemoteReferenceAcknowledgement(providerId, before, incoming)) {
      replacementById.set(id, withProviderReference(local, incoming, providerId));
      continue;
    }
    if (local && !local.deletedAt && !incoming) {
      if ((adoptRemoteRemovals || confirmedRemovedItemIds.has(id) && local.providerRefs.some(reference => reference.providerId === providerId)) && !localChanged) {
        replacementById.set(id, undefined);
        continue;
      }
      conflicts.push({ itemId: id, reason: "此项目已在远端删除，但浏览器中仍保留本地版本。", local,
        remoteDeletedId: before?.providerRefs.find(reference => reference.providerId === providerId)?.remoteId });
      continue;
    }
    if (!localChanged) {
      if (remoteChanged) replacementById.set(id, incoming);
      continue;
    }
    if (remoteChanged && !sameVaultItem(local, incoming) && referencesProvider(providerId, before, local, incoming)) {
      conflicts.push({ itemId: id, reason: "同步期间本地和远端同时修改了同一项目。", local, remote: incoming });
    }
  }

  const merged = current.flatMap((item): VaultItem[] => {
    if (!replacementById.has(item.id)) return [item];
    const replacement = replacementById.get(item.id);
    return replacement ? [item.kind === "passkey" && replacement.kind === "passkey" ? preserveLocalPasskeyUsage(item, replacement) : replacement] : [];
  });
  for (const item of remote) if (!currentById.has(item.id) && replacementById.get(item.id) === item) merged.push(item);
  return { items: merged, conflicts, locallyChangedIds, confirmedMutationIds };
}

function isRemoteReferenceAcknowledgement(providerId: string, before: VaultItem, incoming: VaultItem): boolean {
  const previous = before.providerRefs.find((reference) => reference.providerId === providerId);
  const acknowledged = incoming.providerRefs.find((reference) => reference.providerId === providerId);
  return Boolean(!previous?.remoteId && acknowledged?.remoteId);
}

function withProviderReference(local: VaultItem, incoming: VaultItem, providerId: string): VaultItem {
  const reference = incoming.providerRefs.find((candidate) => candidate.providerId === providerId);
  if (!reference) return local;
  return {
    ...local,
    // Native create ACKs establish routing as well as a provider reference.
    // Keep explicit local routing edits made during the request in flight.
    ...(local.kind === 'passkey' && incoming.kind === 'passkey' && local.backupEligible !== false
      && incoming.backupState === true && incoming.privateKeyPkcs8 && samePasskeyCredential(local, incoming) ? { backupState: true } : {}),
    ...(local.replicaGroupId === undefined && incoming.replicaGroupId !== undefined ? { replicaGroupId: incoming.replicaGroupId } : {}),
    ...(local.mdbxFolderId === undefined && incoming.mdbxFolderId !== undefined ? { mdbxFolderId: incoming.mdbxFolderId } : {}),
    ...(local.keepassEntryUuid === undefined && incoming.keepassEntryUuid !== undefined ? { keepassEntryUuid: incoming.keepassEntryUuid } : {}),
    ...(local.keepassGroupUuid === undefined && incoming.keepassGroupUuid !== undefined ? { keepassGroupUuid: incoming.keepassGroupUuid } : {}),
    providerRefs: [...local.providerRefs.filter((candidate) => candidate.providerId !== providerId), structuredClone(reference)]
  } as VaultItem;
}

function withAcknowledgedProviderReference(local: VaultItem, incoming: VaultItem | undefined, providerId: string, remoteId: string): VaultItem {
  const current = local.providerRefs.find((candidate) => candidate.providerId === providerId);
  const authoritative = incoming?.providerRefs.find((candidate) => candidate.providerId === providerId);
  return {
    ...(incoming ? withProviderReference(local, incoming, providerId) : local),
    providerRefs: [
      ...local.providerRefs.filter((candidate) => candidate.providerId !== providerId),
      {
        ...current,
        ...authoritative,
        providerId,
        remoteId: authoritative?.remoteId || remoteId,
        revision: authoritative?.revision || current?.revision
      }
    ]
  } as VaultItem;
}

function sameVaultItem(left: VaultItem | undefined, right: VaultItem | undefined): boolean {
  if (left?.kind === "passkey" && right?.kind === "passkey") {
    const { useCount: _leftUses, lastUsedAt: _leftUsedAt, signCountHighWaterMark: _leftCounterHistory, ...leftPayload } = left;
    const { useCount: _rightUses, lastUsedAt: _rightUsedAt, signCountHighWaterMark: _rightCounterHistory, ...rightPayload } = right;
    return JSON.stringify(leftPayload) === JSON.stringify(rightPayload);
  }
  return left === right || Boolean(left && right) && JSON.stringify(left) === JSON.stringify(right);
}

function referencesProvider(providerId: string, ...items: Array<VaultItem | undefined>): boolean {
  return items.some((item) => item?.providerRefs.some((reference) => reference.providerId === providerId));
}

function pauseRestoredProviders(state: VaultState) {
  const local = state.providers.find(provider => provider.kind === 'local');
  for (const provider of state.providers) {
    if (provider.kind !== 'local') provider.enabled = false;
    provider.isDefaultSaveTarget = provider === local;
  }
  if (local) state.settings.defaultProviderId = local.id;
}

function validateEncryptedBackup(input: unknown): EncryptedVaultBackup {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("加密备份格式无效。");
  const backup = input as Partial<EncryptedVaultBackup>;
  if (backup.magic !== "MONICA_EXTENSION_BACKUP" || backup.version !== 1 || typeof backup.exportedAt !== "string" || !backup.envelope || typeof backup.envelope !== "object") {
    throw new Error("加密备份格式无效或版本不受支持。");
  }
  return structuredClone(backup as EncryptedVaultBackup);
}

function validateImportedItems(input: unknown): VaultItem[] {
  if (!Array.isArray(input) || !input.length || input.length > 10_000) throw new Error("导入项目列表为空或过大。");
  const kinds = new Set(["login", "secure-note", "totp", "card", "identity", "billing-address", "payment-account", "api-token", "passkey", "opaque"]);
  const ids = new Set<string>();
  const items = input.map((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) throw new Error("导入项目格式无效。");
    const item = candidate as Partial<VaultItem>;
    if (typeof item.id !== "string" || !item.id || ids.has(item.id) || typeof item.kind !== "string" || !kinds.has(item.kind) || typeof item.title !== "string" || !Array.isArray(item.providerRefs)) {
      throw new Error("导入项目缺少有效的 ID、类型、标题或密码源引用。");
    }
    ids.add(item.id);
    if (item.providerRefs.some((reference) => !reference || typeof reference.providerId !== "string" || !reference.providerId)) throw new Error("导入项目包含无效的密码源引用。");
    return structuredClone(candidate as VaultItem);
  });
  return items;
}

function assertApiTokenDestination(item: VaultItem, providers: ProviderAccount[]): void {
  if (item.kind !== "api-token") return;
  const error = apiTokenValidationError(item);
  if (error) throw new Error(error);
  if (item.providerRefs.some(ref => !["local", "mdbx2"].includes(providers.find(provider => provider.id === ref.providerId)?.kind || ""))) {
    throw new Error("API 密钥支持 Monica 本地库与 MDBX2；与 Android 同步请选择 MDBX2 密码源。");
  }
}

function preparePasswordGroupWrite(state: VaultState, items: LoginItem[], expected: Record<string, string>, time: number): { saved: LoginItem[]; now: string } {
  if (!expected || typeof expected !== "object" || Array.isArray(expected) || !Array.isArray(items) || items.length < 1 || items.length > 100 || items.some(item => !item || item.kind !== "login" || !Array.isArray(item.providerRefs) || typeof item.id !== "string") || new Set(items.map(item => item.id)).size !== items.length) throw new Error("密码项目需包含 1–100 个不同的成员。");
  validateImportedItems(items);
  if (items.some(item => typeof item.title !== "string" || typeof item.username !== "string" || typeof item.password !== "string" || typeof item.notes !== "string" || !Array.isArray(item.uris) || item.uris.some(uri => typeof uri !== "string") || !Array.isArray(item.customFields) || item.customFields.some(field => !field || typeof field.name !== "string" || typeof field.value !== "string"))) throw new Error("多密码成员字段格式无效，原项目未修改。");
  const groupId = items[0].passwordGroupId;
  const scope = (item: LoginItem) => JSON.stringify([item.providerRefs.map(ref => ref.providerId).sort(), item.mdbxDatabaseId ?? null, item.keepassDatabaseId ?? null]);
  if (typeof groupId !== "string" || !groupId || items.some(item => item.kind !== "login" || item.passwordGroupId !== groupId || scope(item) !== scope(items[0]))) throw new Error("多密码成员必须属于同一数据库和显式分组。");
  const providerIds = new Set(state.providers.filter(provider => ["local", "mdbx2", "monica-webdav", "bitwarden", "keepass"].includes(provider.kind)).map(provider => provider.id));
  if (items.some(item => item.providerRefs.some(ref => !providerIds.has(ref.providerId)))) throw new Error("此后端没有 Android 多密码分组约定，不能创建分组。");
  if (items[0].providerRefs.some(ref => state.providers.some(provider => provider.id === ref.providerId && ['bitwarden', 'keepass'].includes(provider.kind)))) {
    const metadata = items.map(item => readProjectCredential(item.customFields));
    if (metadata.some(value => value?.projectId !== groupId) || new Set(metadata.map(value => value?.passwordId)).size !== items.length)
      throw new Error("多密码成员必须属于同一数据库和显式分组。");
  }
  const incoming = new Set(items.map(item => item.id));
  // A draft may not silently forget a member that was detached/deleted while
  // the editor was open. Removal requires its own explicit transaction.
  if (Object.keys(expected).some(id => !incoming.has(id))) throw new Error("分组成员已变化，请重新打开整个项目。");
  if (state.items.some(item => item.kind === "login" && !item.deletedAt && item.passwordGroupId === groupId && scope(item) === scope(items[0]) && !incoming.has(item.id))) throw new Error("分组成员已变化，请重新打开整个项目。");
  for (const item of items) {
    const old = state.items.find(candidate => candidate.id === item.id);
    if (old && (old.kind !== "login" || old.deletedAt || expected[item.id] !== old.updatedAt || scope(old) !== scope(item) || old.passwordGroupId && old.passwordGroupId !== groupId)) throw new Error("分组成员已被修改，草稿未保存。");
    if (!old && Object.prototype.hasOwnProperty.call(expected, item.id)) throw new Error("分组成员已被移除，草稿未保存。");
  }
  items = reconcileProjectCredentialEdits(items, state.items.filter((item): item is LoginItem => item.kind === 'login'));
  const now = new Date(Math.max(time, ...items.map(item => (Date.parse(expected[item.id] || "") || 0) + 1))).toISOString();
  const saved = items.map(item => {
    const old = state.items.find(candidate => candidate.id === item.id);
    const normalized = { ...item, createdAt: old?.createdAt || item.createdAt || now, updatedAt: now, providerRefs: providerReferencesForEdit(item, old, state) };
    return old?.kind === 'login' ? capturePasswordHistory(old, normalized, now) : normalized;
  });
  return { saved, now };
}

function commitPasswordGroupWrite(state: VaultState, saved: LoginItem[], now: string): void {
  for (const item of saved) {
    const old = state.items.find(candidate => candidate.id === item.id);
    queueProviderMutations(state, item, old ? "update" : "create", now);
  }
  const replacements = new Map(saved.map(item => [item.id, item]));
  const existingIds = new Set(state.items.map(item => item.id));
  state.items = [...saved.filter(item => !existingIds.has(item.id)), ...state.items.map(item => replacements.get(item.id) || item)];
}

function tombstonePasswordProjectRows(state: VaultState, rows: LoginItem[], now: string): void {
  const deleted = new Map(rows.map(item => [item.id, { ...item, updatedAt: now, deletedAt: now }]));
  for (const item of deleted.values()) queueProviderMutations(state, item, 'delete', now);
  state.items = state.items.map(item => deleted.get(item.id) || item);
}

function assertPasswordProjectRemovalBindings(state: VaultState, record: PasswordProjectRemovalRecord): void {
  if (record.providerBindings.some(expected => {
    const current = state.providers.find(provider => provider.id === expected.id);
    return !current || !current.enabled || !sameProviderBinding(expected, current)
      || expected.kind === 'mdbx2' && expected.config.nativeVaultId !== current.config.nativeVaultId;
  })) throw new Error('密码源已变化或不可用，原密码尚未移除。');
}

async function passwordProjectBitwardenPreparationLocalChanges(state: VaultState, record: PasswordProjectRemovalRecord): Promise<Set<string>> {
  if (record.status !== 'preparing' || record.bitwardenDeletion || record.nativeDeletion
    || record.providerBindings.filter(row => row.kind !== 'local').length !== 1
    || !record.providerBindings.some(row => row.kind === 'bitwarden')) throw new Error('Bitwarden 项目不在准备阶段。');
  assertPasswordProjectRemovalBindings(state, record);
  const changes = new Set<string>(), expected = [...record.retained, ...record.removed];
  const providerId = record.providerBindings.find(row => row.kind === 'bitwarden')!.id;
  const members = passwordGroupMembers(record.retained[0], state.items);
  if (members.length !== expected.length || members.some(row => !expected.some(saved => saved.id === row.id)))
    throw new Error('准备期间项目成员身份已变化，恢复记录已保留。');
  for (const saved of expected) {
    const current = members.find(row => row.id === saved.id)!;
    if (current.deletedAt || current.providerRefs.length !== saved.providerRefs.length
      || saved.providerRefs.some(ref => !current.providerRefs.some(actual => actual.providerId === ref.providerId
        && (!ref.remoteId || actual.remoteId === ref.remoteId) && (!ref.remoteFolderId || actual.remoteFolderId === ref.remoteFolderId))))
      throw new Error('准备期间项目来源身份已变化，恢复记录已保留。');
    if (passwordProjectRemovalContent({ ...current, createdAt: saved.createdAt }) !== passwordProjectRemovalContent(saved)) changes.add(current.id);
  }
  const children = await snapshotBitwardenProjectChildren(record, state.items);
  for (const saved of record.bitwardenPasskeyPreservation?.localChildren || []) {
    const current = children.find(row => row.itemId === saved.itemId);
    if (!current || current.kind !== saved.kind || current.remoteId !== saved.remoteId || current.cipherId !== saved.cipherId)
      throw new Error('准备期间关联凭据身份已变化，恢复记录已保留。');
    if (!sameBitwardenProjectChild(saved, current)) changes.add(current.itemId);
  }
  for (const child of children) if (state.mutationQueue.some(row => row.providerId === providerId && row.itemId === child.itemId)
    || record.bitwardenPasskeyPreservation && !record.bitwardenPasskeyPreservation.localChildren.some(saved => saved.itemId === child.itemId)) changes.add(child.itemId);
  return changes;
}

async function passwordProjectBitwardenLocalChanges(state: VaultState, record: PasswordProjectRemovalRecord): Promise<Set<string>> {
  if (record.status !== 'deleting' || !record.bitwardenDeletion) throw new Error('Bitwarden 项目不在待确认删除阶段。');
  assertPasswordProjectRemovalBindings(state, record);
  const changes = new Set<string>();
  const providerId = record.providerBindings.find(row => row.kind === 'bitwarden')!.id;
  const removed = new Set(record.removed.map(row => row.id));
  for (const expected of [...record.retained, ...record.removed]) {
    const current = state.items.find(row => row.id === expected.id);
    if (!current || current.kind !== 'login' || !sameRemovalObject(current, expected, providerId))
      throw new Error('Bitwarden 移除期间本地项目身份已变化，恢复记录已保留。');
    const { deletedAt: _deletedAt, ...live } = current;
    if (Boolean(current.deletedAt) !== removed.has(current.id) || passwordProjectRemovalContent(live) !== passwordProjectRemovalContent(expected)
      || JSON.stringify(current.providerRefs) !== JSON.stringify(expected.providerRefs))
      changes.add(current.id);
  }
  if (record.bitwardenDeletion.localChildren !== undefined) {
    const children = await snapshotBitwardenProjectChildren(record, state.items);
    for (const saved of record.bitwardenDeletion.localChildren) {
      const current = children.find(row => row.itemId === saved.itemId);
      if (!current || current.kind !== saved.kind || current.remoteId !== saved.remoteId || current.cipherId !== saved.cipherId)
        throw new Error('Bitwarden 移除期间关联凭据身份已变化，恢复记录已保留。');
      if (!sameBitwardenProjectChild(saved, current)) changes.add(current.itemId);
    }
    for (const child of children) if (!record.bitwardenDeletion.localChildren.some(row => row.itemId === child.itemId)) changes.add(child.itemId);
  }
  return changes;
}

async function assertPasswordProjectBitwardenDeletionReady(state: VaultState, record: PasswordProjectRemovalRecord): Promise<void> {
  if ((await passwordProjectBitwardenLocalChanges(state, record)).size) throw new BitwardenProjectLocalChange();
  const ids = new Set([...record.retained, ...record.removed].map(row => row.id));
  record.bitwardenDeletion!.localChildren?.forEach(row => ids.add(row.itemId));
  const removed = new Set(record.removed.map(row => row.id));
  const pending = state.mutationQueue.filter(row => ids.has(row.itemId));
  const providerId = record.providerBindings.find(row => row.kind === 'bitwarden')!.id;
  if (pending.length !== removed.size || new Set(pending.map(row => row.itemId)).size !== removed.size
    || pending.some(row => !removed.has(row.itemId) || row.providerId !== providerId || row.operation !== 'delete')
    || state.providerConflicts.some(row => ids.has(row.itemId)) || state.providerMutationReceipts.some(row => ids.has(row.itemId)))
    throw new Error('Bitwarden 移除期间队列或冲突状态已变化。');
}

function sameRemovalMutation(current: PendingMutation, saved: PendingMutation): boolean {
  return current.id === saved.id && current.itemId === saved.itemId && current.providerId === saved.providerId
    && current.operation === saved.operation && current.createdAt === saved.createdAt;
}

function sameRemovalObject(current: VaultItem, original: VaultItem, providerId: string): boolean {
  const expected = original.providerRefs.find(row => row.providerId === providerId);
  const actual = current.providerRefs.find(row => row.providerId === providerId);
  return current.kind === original.kind && Boolean(expected?.remoteId && actual?.remoteId === expected.remoteId
    && actual.remoteFolderId === expected.remoteFolderId);
}

async function assertPasswordProjectPasskeyPreservationReady(state: VaultState, record: PasswordProjectRemovalRecord): Promise<void> {
  if (record.status !== 'preparing' || !record.bitwardenPasskeyPreservation) throw new Error('项目不在 Passkey 保留准备阶段。');
  assertPasswordProjectRemovalReady(state, record);
  const preservation = record.bitwardenPasskeyPreservation;
  const children = await snapshotBitwardenProjectChildren(record, state.items);
  if (!sameBitwardenProjectChildren(preservation.localChildren, children)) throw new Error('Passkey 保留期间关联凭据已变化，原始凭据与副本均已保留。');
  const childIds = new Set(children.map(row => row.itemId));
  if (state.mutationQueue.some(row => childIds.has(row.itemId)) || state.providerConflicts.some(row => childIds.has(row.itemId))
    || state.providerMutationReceipts.some(row => childIds.has(row.itemId) || [...record.retained, ...record.removed].some(parent => parent.id === row.itemId)))
    throw new Error('关联凭据尚有本地修改、冲突或未确认请求，已停止复制。');
  const providerId = record.providerBindings.find(row => row.kind === 'bitwarden')!.id;
  for (const saved of preservation.sources) {
    const sources = state.sourceRecords.filter(row => row.providerId === providerId && row.remoteId === saved.plan.sourceCipherId);
    if (sources.length !== 1 || sources[0].format !== 'bitwarden-cipher' || sources[0].encoding !== 'json') throw new Error('Passkey 原始密文快照不可用。');
    const raw = parseLosslessJson(sources[0].payload) as Record<string, unknown>;
    if ((raw.id ?? raw.Id) !== saved.plan.sourceCipherId || raw.deletedDate || raw.DeletedDate
      || await bitwardenRemovalSnapshotSha256(raw) !== saved.plan.sourceSha256) throw new Error('Passkey 原始密文已变化，已停止复制。');
    const localRefs = children.filter(row => row.kind === 'passkey' && row.cipherId === saved.plan.sourceCipherId).map(row => row.remoteId).sort();
    if (JSON.stringify(localRefs) !== JSON.stringify(saved.plan.copies.map(row => row.sourceRemoteId).sort()))
      throw new Error('Passkey 保留计划未覆盖全部原始凭据。');
  }
}

function assertPasswordProjectRemovalReady(state: VaultState, record: PasswordProjectRemovalRecord): LoginItem[] {
  assertPasswordProjectRemovalBindings(state, record);
  if (record.bitwardenPreparationRecovery) throw new Error('正在核对取消准备的结果，不能继续复制或删除。');
  const expected = [...record.retained, ...record.removed], ids = new Set(expected.map(item => item.id));
  const members = passwordGroupMembers(record.retained[0], state.items);
  // Bitwarden assigns Cipher creation time on the server. A retained-member
  // update can adopt that authoritative timestamp after an earlier create ACK
  // kept the local one; it is not an edit to the password/project content.
  const dateProviders = record.providerBindings.filter(provider => provider.kind !== 'local');
  const bitwardenDates = dateProviders.length === 1 && dateProviders[0].kind === 'bitwarden';
  if (members.length !== ids.size || members.some(item => !ids.has(item.id))) throw new Error('分组成员已变化，原密码尚未移除。');
  for (const snapshot of expected) {
    const current = members.find(item => item.id === snapshot.id)!;
    const comparable = bitwardenDates ? { ...current, createdAt: snapshot.createdAt } : current;
    if (passwordProjectRemovalContent(comparable) !== passwordProjectRemovalContent(snapshot)
      || current.providerRefs.length !== snapshot.providerRefs.length
      || snapshot.providerRefs.some(ref => !current.providerRefs.some(actual => actual.providerId === ref.providerId && (!ref.remoteId || actual.remoteId === ref.remoteId))))
      throw new Error('密码项目在移除校验期间已变化，原密码尚未移除。');
  }
  if (state.mutationQueue.some(mutation => ids.has(mutation.itemId)) || state.providerConflicts.some(conflict => ids.has(conflict.itemId)))
    throw new Error('保留密码尚未完成同步或存在冲突，原密码尚未移除。');
  const external = new Set(record.providerBindings.filter(provider => provider.kind !== 'local').map(provider => provider.id));
  if (members.some(item => item.providerRefs.some(ref => external.has(ref.providerId) && !ref.remoteId)))
    throw new Error('保留密码尚未取得远端标识，原密码尚未移除。');
  return members;
}

function assertPasswordProjectNativeDeletionReady(state: VaultState, record: PasswordProjectRemovalRecord): void {
  assertPasswordProjectRemovalBindings(state, record);
  if (!record.nativeDeletion || record.status !== 'deleting') throw new Error('密码项目尚未保存原生删除请求。');
  const { deletedAt, pendingMutations } = record.nativeDeletion;
  const expected = [...record.retained, ...record.removed.map(row => ({ ...row, deletedAt, updatedAt: deletedAt }))];
  const ids = new Set(expected.map(row => row.id));
  const liveMembers = passwordGroupMembers(record.retained[0], state.items);
  if (liveMembers.length !== record.retained.length || liveMembers.some(row => !record.retained.some(saved => saved.id === row.id))
    || expected.some(snapshot => JSON.stringify(state.items.find(row => row.id === snapshot.id)) !== JSON.stringify(snapshot))
    || state.providerConflicts.some(conflict => ids.has(conflict.itemId)))
    throw new Error('密码项目在删除恢复期间已变化，当前编辑和恢复记录已保留。');
  const queue = state.mutationQueue.filter(mutation => ids.has(mutation.itemId));
  if (queue.length !== pendingMutations.length || pendingMutations.some(saved => {
    const current = queue.find(mutation => mutation.id === saved.id);
    return !current || current.itemId !== saved.itemId || current.providerId !== saved.providerId
      || current.operation !== saved.operation || current.createdAt !== saved.createdAt;
  })) throw new Error('密码项目的待同步修改已变化，当前编辑和恢复记录已保留。');
}

/** Returns whether a newer explicit delete must survive settlement of this restore. */
function assertMdbx2RestoreReady(state: VaultState, record: Mdbx2RestoreRecord, batchId?: string): boolean {
  assertNoMdbx2RestoreBatchOverlap(state, new Set([record.source.id]), batchId);
  const provider = state.providers.find(row => row.id === record.provider.id);
  const expected = record.reapply?.item || record.source;
  const current = state.items.find(row => row.id === record.source.id);
  const queue = state.mutationQueue.filter(row => row.itemId === record.source.id);
  if (record.reapply) {
    const deletion = readPasswordProjectRemovalJournal(state.passwordProjectRemovals).find(row => row.id === record.reapply!.deletionOperationId);
    if (deletion?.status !== 'completed' || !deletion.nativeDeletion?.receipt
      || deletion.nativeDeletion.receipt.commitId !== record.intent.expectedHeadCommitId
      || !deletion.removed.some(row => row.id === record.source.id && sameRemovalObject(row, record.source, record.provider.id)))
      throw new Error('后续恢复缺少已确认的原始删除记录。');
  }
  const sameIdentity = current && current.kind === expected.kind && current.providerRefs.length === expected.providerRefs.length
    && expected.providerRefs.every(ref => current.providerRefs.some(actual => actual.providerId === ref.providerId
      && actual.remoteId === ref.remoteId && actual.remoteFolderId === ref.remoteFolderId && actual.revision === ref.revision));
  const deletedAgain = Boolean(sameIdentity && current?.deletedAt && queue.length === 1
    && queue[0].providerId === record.provider.id && queue[0].operation === 'delete');
  const validLocal = deletedAgain || (record.reapply
    ? sameIdentity && !current!.deletedAt
      && queue.every(row => row.operation === 'update' && current.providerRefs.some(ref => ref.providerId === row.providerId))
    : JSON.stringify(current) === JSON.stringify(expected) && queue.length === 0);
  if (!provider?.enabled || !sameProviderBinding(provider, record.provider) || provider.config.nativeVaultId !== record.provider.config.nativeVaultId
    || !validLocal
    || state.providerConflicts.some(row => row.itemId === record.source.id))
    throw new Error('恢复期间项目或密码源已变化，当前内容已保留。');
  if (pendingRemovalTouches(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), new Set([record.source.id])))
    throw new Error('此密码项目的移除结果尚未确认，请先完成移除恢复。');
  return deletedAgain;
}

function assertMdbx2MoveSourcesCurrent(state: VaultState, record: Mdbx2MoveFinalizationRecord): void {
  const ids = record.entries.map(row => row.expected.id), selected = mdbx2TransferDependencies(ids, state.items, 'move').selectedIds;
  if (selected.length !== ids.length || selected.some(id => !ids.includes(id))
    || record.entries.some(row => JSON.stringify(state.items.find(item => item.id === row.expected.id)) !== JSON.stringify(row.expected))
    || state.providerConflicts.some(row => ids.includes(row.itemId))
    || state.mutationQueue.some(row => ids.includes(row.itemId)))
    throw new Error('移动期间来源项目或关联已变化，已保留来源和副本。');
}

function replayMdbx2DeletionCancellation(state: VaultState, operationId: string, expected?: Mdbx2RestoreBatchRequest): VaultItem[] | undefined {
  const receipt=readMdbx2DeletionCancellations(state.mdbx2DeletionCancellations).find(row=>row.request.operationId===operationId);
  if(!receipt) return undefined;
  if(expected && JSON.stringify(receipt.request)!==JSON.stringify(readMdbx2RestoreBatchRequest(expected))) throw new Error('此恢复操作标识对应的原请求已变化。');
  return Object.keys(receipt.request.expected).map(id=>{
    const item=state.items.find(row=>row.id===id);
    if(!item) throw new Error('恢复后的项目已被移除。');
    // Read the current state; an old completed request must never undo a later delete or edit.
    return structuredClone(item);
  });
}

function assertNoMdbx2RestoreBatchOverlap(state: VaultState, ids: Set<string>, exceptId?: string): void {
  if (readMdbx2RestoreBatchJournal(state.mdbx2RestoreBatches).some(row => row.id !== exceptId && row.status === 'prepared'
    && mdbx2RestoreBatchSources(row).some(source => ids.has(source.id)))) throw new Error('此密码项目还有待完成的整组恢复操作。');
}

function assertMdbx2RestoreBatchReady(state: VaultState, record: Mdbx2RestoreBatchRecord): boolean[] {
  const sources = mdbx2RestoreBatchSources(record), ids = new Set(sources.map(row => row.id));
  if (readMdbx2RestoreJournal(state.mdbx2Restores).some(row => row.status === 'prepared' && ids.has(row.source.id)))
    throw new Error('此密码项目还有待完成的单项恢复操作。');
  const first = record.members[0].source as LoginItem;
  if (readMdbx2RestoreBatchJournal(state.mdbx2RestoreBatches).some(row => row.id !== record.id && row.status === 'prepared'
    && passwordGroupKey(row.members[0].source as LoginItem) === passwordGroupKey(first)))
    throw new Error('同一密码项目已有待完成的整组恢复操作。');
  const cohort = state.items.filter((item): item is LoginItem => item.kind === 'login' && passwordGroupKey(item) === passwordGroupKey(first)
    && (!item.deletedAt || item.deletedAt === first.deletedAt));
  if (cohort.some(item => !ids.has(item.id))) throw new Error('整组恢复的成员已变化，请重新读取回收站。');
  if (readMdbx2MoveJournal(state.mdbx2MoveFinalizations).some(row => row.status !== 'completed'
    && row.entries.some(entry => ids.has(entry.expected.id)))) throw new Error('此项目还有待完成的移动操作。');
  return sources.map(source => {
    const member = record.members.find(row => row.source.id === source.id);
    if (member) return assertMdbx2RestoreReady(state, member, record.id);
    assertNoMdbx2RestoreBatchOverlap(state, new Set([source.id]), record.id);
    const current = state.items.find(row => row.id === source.id), queue = state.mutationQueue.filter(row => row.itemId === source.id);
    const sameIdentity = current?.kind === source.kind && JSON.stringify(current.providerRefs) === JSON.stringify(source.providerRefs);
    const deletedAgain = Boolean(sameIdentity && current?.deletedAt && queue.length === 1 && queue[0].operation === 'delete'
      && queue[0].providerId === record.members[0].provider.id);
    if ((!deletedAgain && (JSON.stringify(current) !== JSON.stringify(source) || queue.length))
      || state.providerConflicts.some(row => row.itemId === source.id)
      || pendingRemovalTouches(readPasswordProjectRemovalJournal(state.passwordProjectRemovals), new Set([source.id])))
      throw new Error('整组恢复期间成员已变化，当前内容已保留。');
    return deletedAgain;
  });
}
