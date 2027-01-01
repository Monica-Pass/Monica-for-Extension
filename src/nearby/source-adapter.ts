import type { SecureVaultService } from '../security/secure-vault-service';
import type { NearbyIncomingRecord, NearbyLocalBatch } from './local-adoption';
import type { NearbyAcknowledgement } from './native-journal';
import type { NearbyWireData } from './wire-shape';
import { base64ToBytes } from '../security/encoding';
import type { NearbyRecoveryReviewView } from './native-recovery-review';

export interface NearbySourceSnapshot {
  sourceHash: string;
  /** Creating the MDBX root consumes one command in the first object write. */
  needsNativeRoot?: boolean;
  records: { local_id: string; global_id: string; scope: string; guard: string; deleted: boolean; data: NearbyWireData | Record<string, never> }[];
  /** Local ids that must stay live in the replica even though no record is captured. */
  retained?: string[];
  readAsset: (id: string) => Promise<Uint8Array>;
}
export interface NearbySourceAdapter {
  scope: string;
  /** Native adoption refreshes write guards from a complete, verified inventory. */
  native: boolean;
  capture(): Promise<NearbySourceSnapshot>;
  snapshotHash(): Promise<string>;
  recover(expectedOperationId?: string): Promise<NearbyAcknowledgement[]>;
  reviewRecovery?(operationId: string): Promise<NearbyRecoveryReviewView>;
  confirmRecovery?(reviewId: string): Promise<NearbyAcknowledgement[]>;
  saved(records: readonly NearbyIncomingRecord[]): Promise<NearbyAcknowledgement[]>;
  groups(records: readonly NearbyIncomingRecord[]): Promise<Array<[string, string]>>;
  /** Transient MDBX buffers belong to this call and are wiped by the coordinator. */
  adopt(batch: NearbyLocalBatch, nativeAssets?: ReadonlyMap<string, Uint8Array>): Promise<{ sourceHash: string; acknowledgements: NearbyAcknowledgement[] }>;
}
export function localNearbySource(store: Pick<SecureVaultService, 'captureNearbyLocalRecords' | 'nearbyLocalSnapshotHash' | 'nearbySavedAcknowledgements' | 'nearbyPendingPasswordGroups' | 'adoptNearbyLocalTransaction'>,
  sessionId: string, assertActive: () => void): NearbySourceAdapter {
  return {
    scope: 'local', native: false,
    async capture() {
      const source = await store.captureNearbyLocalRecords();
      const assets = new Map(source.assets.map(asset => [asset.id, asset.dataBase64]));
      return { sourceHash: source.sourceHash, records: source.records, retained: source.retained, async readAsset(id) {
        const data = assets.get(id);
        if (data === undefined) throw new Error('Nearby source asset missing');
        return base64ToBytes(data);
      } };
    },
    snapshotHash: () => store.nearbyLocalSnapshotHash(), recover: async () => [],
    saved: records => store.nearbySavedAcknowledgements(records, sessionId),
    groups: records => store.nearbyPendingPasswordGroups(records, sessionId),
    adopt: batch => store.adoptNearbyLocalTransaction(batch, sessionId, assertActive)
  };
}
