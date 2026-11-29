import type { ProviderKind, VaultState } from '../core/model';
import type { EncryptedVaultBackup } from './secure-vault-service';

export const UNIFIED_BACKUP_MAX_BYTES = 256 * 1024 * 1024;
export const UNIFIED_BACKUP_MAX_SOURCES = 128;
export interface UnifiedBackupScope {
  sources: { id: string; name: string; kind: ProviderKind }[];
  /** A count of retained operation records, not a count of failed writes. */
  recoveryRecords: number;
  nearbyExcluded: boolean;
}
export interface UnifiedBackupCapture extends UnifiedBackupScope {
  token: string;
  recoveryCopies: { id: string; backup?: EncryptedVaultBackup }[];
}

/** Conservative: portable state must never resume an old mutation against a
 * different replica. Even completed retained journals require original-context
 * review; the encrypted archive keeps them intact for that review. */
export function unifiedBackupScope(state: VaultState): UnifiedBackupScope {
  const fields = ['mutationQueue', 'providerMutationReceipts', 'mdbx2LocalWrites', 'mdbx2LocalWriteAcks',
    'passwordProjectRemovals', 'mdbx2Restores', 'mdbx2RestoreBatches', 'keepassProjectRestores',
    'keepassProjectRemovalIntents', 'keepassProjectResolutionIntents', 'mdbx2DeletionCancellations',
    'mdbx2MoveFinalizations', 'keepassTransfers', 'bitwardenCipherCopies', 'bitwardenBatchTransfers'];
  const object = state as unknown as Record<string, unknown>;
  const recoveryRecords = fields.reduce((sum, key) => sum + (Array.isArray(object[key]) ? object[key].length : object[key] ? 1 : 0), 0)
    + (state.nearbyNativeJournal?.intent ? 1 : 0);
  if (state.providers.length > UNIFIED_BACKUP_MAX_SOURCES) throw new Error('统一备份最多支持 128 个来源。');
  return {
    sources: state.providers.map(({ id, name, kind }) => ({ id, name, kind })), recoveryRecords,
    nearbyExcluded: Boolean(state.nearbyPreferences || state.nearbyNativeJournal || state.nearbyReceiveStates?.length || state.nearbyRetainedLocals?.length)
  };
}

export function prepareIndependentRestore(state: VaultState): void {
  if (unifiedBackupScope(state).recoveryRecords) throw new Error('备份包含需要原环境核对的操作记录；请保留备份并在原环境完成恢复处理。');
  const local = state.providers.find(row => row.kind === 'local');
  if (!local) throw new Error('备份缺少本地来源，无法独立恢复。');
  for (const source of state.providers) {
    source.enabled = source.kind === 'local';
    source.isDefaultSaveTarget = source.id === local.id;
  }
  state.settings.defaultProviderId = local.id;
}
