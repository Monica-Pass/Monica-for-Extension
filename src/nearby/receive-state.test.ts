import { describe, expect, it } from 'vitest';
import { SecureVaultService } from '../security/secure-vault-service';
import { MemoryVaultStorage } from '../security/vault-storage';
import { MemoryVaultSessionStore } from '../security/vault-session';
import { createLoginItem } from '../core/model';
import { decryptVaultPayload, deriveVaultKey } from '../security/vault-crypto';
import type { NearbyReceiveState } from './receive-state';

describe('portable backup with pending Nearby consent', () => {
  it('preserves the original recovery backup and restores application data without foreign receive authority', async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup('Synthetic original master', [createLoginItem({ title: 'Already saved', password: 'synthetic secret' })]);
    const session = (await service.passkeySessionId())!;
    const preferences = await service.nearbySessionPreferences(session);
    const marker: NearbyReceiveState = { version: 1, replicaStorageId: preferences.replicaStorageId, providerId: preferences.localProviderId,
      scope: 'local', peerId: 'synthetic-peer', pairId: 'synthetic-pair', sourceHash: 'a'.repeat(64), phase: 'awaiting',
      count: 1, digest: 'b'.repeat(64), retained: false, revisionBefore: 'before', records: [{ id: 'incoming', digest: 'c'.repeat(64) }], applied: [] };
    await service.nearbyReceiveState(session, { epoch: preferences.epoch, next: marker });
    const backup = await service.exportEncryptedBackup('Synthetic portable master');
    const original = JSON.stringify(backup);
    const { key } = await deriveVaultKey('Synthetic portable master', backup.envelope.kdf);
    expect(await decryptVaultPayload(backup.envelope, key)).toMatchObject({ schemaVersion: 3, nearbyReceiveStates: [marker] });
    const target = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await target.restoreEncryptedBackup(backup, 'Synthetic portable master');
    const restored = await target.readState();
    expect(restored.schemaVersion).toBe(2);
    expect(restored.nearbyReceiveStates).toBeUndefined(); expect(restored.nearbyPreferences).toBeUndefined();
    expect(restored.items[0]).toMatchObject({ title: 'Already saved', password: 'synthetic secret' });
    expect(JSON.stringify(backup)).toBe(original);
    expect(await service.nearbyReceiveState(session)).toEqual(marker);
  });
});
