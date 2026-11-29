import type { VaultState } from './model';

/** A single downgrade fence for all state older extension writers cannot honor.
 * Finishing one subsystem must never reopen an unfinished operation in another. */
export function requiredVaultSchema(state: Pick<VaultState, 'nearbyReceiveStates' | 'mdbx2LocalWrites' | 'mdbx2LocalWriteAcks'>): 2 | 3 {
  return state.nearbyReceiveStates?.length || state.mdbx2LocalWrites?.length || state.mdbx2LocalWriteAcks?.length ? 3 : 2;
}
