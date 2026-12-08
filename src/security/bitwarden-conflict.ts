import type { ProviderConflict, VaultState } from '../core/model';

/** Absence of a conflict's remote snapshot is not evidence of deletion. Bind
 * positive sync evidence to the same remote identity, and recheck live intents
 * at resolution time so a stale conflict cannot discard an unconfirmed create. */
export function canAcceptBitwardenDeletion(state: VaultState, conflict: ProviderConflict): boolean {
  const remoteId = conflict.remoteDeletedId;
  if (!remoteId || conflict.remote || conflict.uploadFailed) return false;
  const current = state.items.find(item => item.id === conflict.itemId);
  const reference = (item: typeof current) => item?.providerRefs.find(ref => ref.providerId === conflict.providerId)?.remoteId;
  return reference(current) === remoteId && reference(conflict.local) === remoteId
    && !state.mutationQueue.some(row => row.providerId === conflict.providerId && row.itemId === conflict.itemId && row.operation === 'create')
    && !state.providerMutationReceipts.some(row => row.providerId === conflict.providerId && row.itemId === conflict.itemId && row.operation === 'create');
}
