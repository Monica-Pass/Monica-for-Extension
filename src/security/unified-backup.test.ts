import { describe, expect, it } from 'vitest';
import { createEmptyVaultState, createLoginItem } from '../core/model';
import { SecureVaultService } from './secure-vault-service';
import { MemoryVaultStorage } from './vault-storage';
import { MemoryVaultSessionStore } from './vault-session';
import { decryptVaultState, deriveVaultKey, encryptVaultState } from './vault-crypto';
import { prepareIndependentRestore, unifiedBackupScope } from './unified-backup';

const password = 'synthetic unified password', backupPassword = 'synthetic portable password';
const input = { format: 'encrypted' as const, masterPassword: password, backupPassword, unified: true as const, confirmed: true as const };
const create = () => { const storage = new MemoryVaultStorage(); return { storage, service: new SecureVaultService(storage, new MemoryVaultSessionStore()) }; };

describe('authenticated unified backup and independent restore', () => {
  it('reauthenticates, re-encrypts available checkpoints and revokes leases on edit, lock or restart', async () => {
    const { storage, service } = create(); await service.setup(password);
    await service.upsertItem(createLoginItem({ title: 'Synthetic retained checkpoint' }));
    await expect(service.authenticatedExport({ ...input, masterPassword: 'wrong' })).rejects.toThrow();
    const result = await service.authenticatedExport(input);
    if (result.format !== 'encrypted' || !result.unified) throw new Error('missing capture');
    expect(result.unified.recoveryCopies).toHaveLength(1);
    const checkpoint = result.unified.recoveryCopies[0].backup!;
    expect(checkpoint.envelope.kdf).toEqual(result.backup.envelope.kdf);
    const { key } = await deriveVaultKey(backupPassword, checkpoint.envelope.kdf);
    expect((await decryptVaultState(checkpoint.envelope, key)).items).toHaveLength(0);
    await expect(service.checkUnifiedBackup(result.unified.token)).resolves.toBe(true);
    await service.upsertItem(createLoginItem({ title: 'Later edit' }));
    await expect(service.checkUnifiedBackup(result.unified.token)).rejects.toThrow();
    const next = await service.authenticatedExport(input);
    if (next.format !== 'encrypted') throw new Error('wrong format');
    await service.lock(); await service.unlock(password);
    await expect(service.checkUnifiedBackup(next.unified!.token)).rejects.toThrow();
    const cold = new SecureVaultService(storage, new MemoryVaultSessionStore()); await cold.unlock(password);
    await expect(cold.checkUnifiedBackup(next.unified!.token)).rejects.toThrow();
  });

  it('retains an unreadable recovery copy as missing and rejects expired export authorization', async () => {
    const storage = new MemoryVaultStorage(); let now = Date.now();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => now); await service.setup(password);
    storage.copies = [{ id: crypto.randomUUID(), createdAt: new Date(now).toISOString(), envelope: { ...storage.envelope!, ciphertext: 'broken' } }];
    const result = await service.authenticatedExport(input);
    if (result.format !== 'encrypted') throw new Error('wrong format');
    expect(result.unified?.recoveryCopies).toEqual([{ id: storage.copies[0].id }]);
    now += 5 * 60_000 + 1;
    await expect(service.checkUnifiedBackup(result.unified!.token)).rejects.toThrow();
    expect(storage.copies).toHaveLength(1);
  });

  it('restores to an empty destination with external connections disabled and refuses overwrite', async () => {
    const { service } = create(); await service.setup(password, [createLoginItem({ title: 'Independent synthetic record' })]);
    await service.upsertProvider({ id: 'external', kind: 'monica-webdav', enabled: true, isDefaultSaveTarget: true, name: 'Synthetic external', config: {} });
    const result = await service.authenticatedExport(input); if (result.format !== 'encrypted') throw new Error('wrong format');
    const target = create();
    const state = await target.service.restoreEncryptedBackup(result.backup, backupPassword, { independent: true });
    expect(state.items[0].title).toBe('Independent synthetic record');
    expect(state.providers.find(p => p.id === 'external')).toMatchObject({ enabled: false, isDefaultSaveTarget: false });
    expect(state.providers.find(p => p.id === state.settings.defaultProviderId)?.kind).toBe('local');
    expect(state.settings.windowsHello).toBeUndefined(); expect(state.settings.lockedAutofillItemIds).toEqual([]);
    const before = await target.storage.read();
    await expect(target.service.restoreEncryptedBackup(result.backup, backupPassword, { independent: true, replaceExisting: true, currentPassword: backupPassword })).rejects.toThrow('已存在');
    expect(await target.storage.read()).toEqual(before);
    await target.service.lock(); await target.service.unlock(backupPassword);
    expect(await target.service.listItems()).toHaveLength(1);
  });

  it('retains pending records in the encrypted backup but refuses to replay them at a new target', async () => {
    const state = createEmptyVaultState(); const item = createLoginItem({ title: 'Pending synthetic mutation' });
    state.items.push(item); state.mutationQueue.push({ id: crypto.randomUUID(), itemId: item.id, providerId: state.providers[0].id, operation: 'delete', createdAt: state.createdAt, attempts: 0 });
    const { key, kdf } = await deriveVaultKey(backupPassword);
    const backup = { magic: 'MONICA_EXTENSION_BACKUP' as const, version: 1 as const, exportedAt: state.updatedAt, envelope: await encryptVaultState(state, key, kdf) };
    const target = create();
    await expect(target.service.restoreEncryptedBackup(backup, backupPassword, { independent: true })).rejects.toThrow('操作记录');
    expect(await target.storage.read()).toBeNull();
    expect((await decryptVaultState(backup.envelope, key)).mutationQueue).toHaveLength(1);
  });

  it('counts retained journal families conservatively and keeps Wi-Fi exclusions explicit', () => {
    const state = createEmptyVaultState();
    const pending = { ...state, mdbx2LocalWrites: [{}], mdbx2LocalWriteAcks: [{}], keepassTransfers: [{}], nearbyNativeJournal: { intent: {} } } as any;
    expect(unifiedBackupScope(pending)).toMatchObject({ recoveryRecords: 4, nearbyExcluded: true });
    expect(() => prepareIndependentRestore(pending)).toThrow('操作记录');
    expect(unifiedBackupScope(state)).toMatchObject({ recoveryRecords: 0, nearbyExcluded: false });
  });
});
