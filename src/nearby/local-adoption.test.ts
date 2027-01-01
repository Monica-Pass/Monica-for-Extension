import { describe, expect, it, vi } from 'vitest';
import { createEmptyVaultState, createLoginItem } from '../core/model';
import { applyNearbyLocalBatch, captureNearbyLocalSnapshot, nearbyLocalSourceHash } from './local-adoption';
import * as metadata from './local-metadata';

it('resolves empty tombstones from one original snapshot and checks every binding', async () => {
  const state = createEmptyVaultState();
  state.items = ['one', 'two', 'three'].map(title => createLoginItem({ title, password: title }));
  const original = await captureNearbyLocalSnapshot(state);
  const records = original.records.slice(0, 2).map(row => ({
    id: row.global_id, localId: row.local_id, scope: row.scope, expectedGuard: row.guard,
    clockJson: '{"phone":1}', dataJson: '{}', deleted: true
  }));
  const batch = { records, assets: [], providerId: state.providers[0].id, sourceHash: original.sourceHash };
  const capture = vi.spyOn(metadata, 'captureNearbyMetadata');
  try {
    const result = await applyNearbyLocalBatch(state, batch, state.createdAt);
    // One metadata pass for adoption and one for the shared fallback snapshot.
    expect(capture).toHaveBeenCalledTimes(2);
    expect(result.state.items.filter(item => item.deletedAt).map(item => item.title)).toEqual(['one', 'two']);
    expect(result.acknowledgements.map(row => row.localId)).toEqual(records.map(row => row.localId));
    records[1].expectedGuard = records[0].expectedGuard;
    await expect(applyNearbyLocalBatch(state, batch, state.createdAt)).rejects.toMatchObject({ code: 'local-binding-changed' });
    expect(state.items.some(item => item.deletedAt)).toBe(false);
  } finally { capture.mockRestore(); }
});

describe('nearby local adoption removal-journal contention', () => {
  // Pending-looking but structurally damaged: an empty retained snapshot fails
  // the journal reader, while the old raw status check saw "pending" yet no
  // overlapping item and silently allowed the adoption to continue.
  it('treats a damaged removal journal as invalid instead of silently adopting past it', async () => {
    const state = createEmptyVaultState();
    state.items = [createLoginItem({ title: 'Local project' })];
    state.passwordProjectRemovals = [{
      version: 1, id: 'damaged-operation', requestHash: '0'.repeat(64), createdAt: '2026-10-15T00:00:00.000Z',
      updatedAt: '2026-10-15T00:00:00.000Z', status: 'preparing', retained: [], removed: [], providerBindings: []
    }];
    await expect(nearbyLocalSourceHash(state)).rejects.toThrow('密码项目移除恢复记录无效');
    await expect(captureNearbyLocalSnapshot(state)).rejects.toThrow('密码项目移除恢复记录无效');
  });
});
