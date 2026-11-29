import { invalidNearby } from './wire-shape';
import type { NearbyIncomingRecord } from './local-adoption';
import { mdbx2TransferOperationScope as hash } from '../providers/mdbx2/mdbx2-transfer-identity';

/** Application authorization, stored before merging into the transport replica.
 * Transport pending alone never proves that a user approved application writes. */
export interface NearbyReceiveState {
  version: 1;
  replicaStorageId: string;
  providerId: string;
  scope: string;
  peerId: string;
  pairId: string;
  sourceHash: string;
  phase: 'staging' | 'awaiting' | 'approved';
  digest?: string;
  count: number;
  records: { id: string; digest: string }[];
  applied: string[];
  revisionBefore: string;
  /** Includes earlier staging, possibly from another authenticated peer. */
  retained: boolean;
}

export function readNearbyReceiveStates(value: unknown): NearbyReceiveState[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 32) invalidNearby('receive-state');
  const ids = new Set<string>();
  for (const row of value as NearbyReceiveState[]) {
    if (!row || row.version !== 1 || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.replicaStorageId)
      || ids.has(row.replicaStorageId) || typeof row.providerId !== 'string' || !row.providerId || row.providerId.length > 256
      || typeof row.scope !== 'string' || !row.scope || row.scope.length > 256
      || !/^[A-Za-z0-9_-]{1,64}$/.test(row.peerId) || !/^[A-Za-z0-9_-]{1,64}$/.test(row.pairId)
      || !/^[a-f0-9]{64}$/.test(row.sourceHash) || !['staging', 'awaiting', 'approved'].includes(row.phase)
      || typeof row.retained !== 'boolean' || !Number.isSafeInteger(row.count) || row.count < 0 || row.count > 20_000
      || row.digest !== undefined && !/^[a-f0-9]{64}$/.test(row.digest)
      || row.phase !== 'staging' && !row.digest) invalidNearby('receive-state');
    if (!Array.isArray(row.records) || !Array.isArray(row.applied) || row.records.length + row.applied.length !== row.count
      || typeof row.revisionBefore !== 'string' || !row.revisionBefore || row.revisionBefore.length > 128
      || new Set(row.records.map(record => record.id)).size !== row.records.length
      || row.records.some(record => !record || !/^[A-Za-z0-9_-]{1,64}$/.test(record.id) || !/^[a-f0-9]{64}$/.test(record.digest))
      || row.applied.some(digest => !/^[a-f0-9]{64}$/.test(digest))) invalidNearby('receive-state');
    ids.add(row.replicaStorageId);
  }
  return structuredClone(value) as NearbyReceiveState[];
}

export async function nearbyReceiveRecordProof(record: NearbyIncomingRecord): Promise<{ id: string; digest: string }> {
  return { id: record.id, digest: await hash({ id: record.id, dataJson: record.dataJson, clockJson: record.clockJson,
    deleted: record.deleted, localId: record.localId, scope: record.scope }) };
}
