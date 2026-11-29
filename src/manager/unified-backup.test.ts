import { beforeAll, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { SecureVaultService } from '../security/secure-vault-service';
import { MemoryVaultStorage } from '../security/vault-storage';
import { MemoryVaultSessionStore } from '../security/vault-session';
import { createLoginItem } from '../core/model';
import { bytesToBase64 } from '../security/encoding';
import { decryptAndroidBackup, encryptAndroidBackup } from '../providers/webdav/android-backup-crypto';
import { attachmentSha256 } from './attachment-reader';
import { createUnifiedBackup, openUnifiedBackup, unifiedBackupIsPartial } from './unified-backup';
import { restoreUnifiedMdbx } from './unified-backup-restore';

const password = 'Synthetic archive password', nativeBytes = strToU8('Synthetic encrypted native bytes');
const input = { format: 'encrypted' as const, masterPassword: password, backupPassword: password, confirmed: true as const };
let capture: Awaited<ReturnType<SecureVaultService['authenticatedExport']>>, sha256: string;
beforeAll(async () => {
  const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
  await service.setup(password, [createLoginItem({ title: 'Synthetic archive record' })]);
  await service.upsertProvider({ id: 'native', kind: 'mdbx2', name: 'Synthetic MDBX', enabled: true, isDefaultSaveTarget: false, config: {} });
  await service.upsertProvider({ id: 'external', kind: 'bitwarden', name: 'Synthetic external', enabled: true, isDefaultSaveTarget: false, config: {} });
  capture = await service.authenticatedExport({ ...input, unified: true }); sha256 = await attachmentSha256(nativeBytes);
});
function client() {
  return {
    authenticatedExport: vi.fn().mockResolvedValue(capture), checkUnifiedBackup: vi.fn().mockResolvedValue(true),
    beginMdbx2FileExport: vi.fn().mockResolvedValue({ downloadHandle: 'download', fileName: 'synthetic.mdbx', sizeBytes: nativeBytes.length, sha256, format: 'mdbx', blobCount: 0, maxChunkBytes: 262144 }),
    readMdbx2FileExport: vi.fn().mockResolvedValue({ downloadHandle: 'download', offset: 0, nextOffset: nativeBytes.length, sizeBytes: nativeBytes.length, sha256, eof: true, dataBase64: bytesToBase64(nativeBytes) }),
    releaseMdbx2FileExport: vi.fn().mockResolvedValue(true), exportKeePassFile: vi.fn()
  };
}
async function mutate(bytes: Uint8Array, change: (files: Record<string, Uint8Array>) => void) {
  const files = unzipSync(await decryptAndroidBackup(bytes, password)); change(files);
  return encryptAndroidBackup(zipSync(files, { level: 0 }), password, undefined, undefined, 'v2');
}
describe('unified encrypted archive', () => {
  it('round-trips native bytes, recovery checkpoints and independently protected extension state; explicit external omission', async () => {
    const output = await createUnifiedBackup(client(), input);
    expect(unifiedBackupIsPartial(output.manifest)).toBe(true);
    expect(output.manifest.sources.find(s => s.id === 'external')?.status).toBe('projection-only');
    const opened = await openUnifiedBackup(output.bytes, password);
    expect(opened.files[opened.manifest.sources.find(s => s.id === 'native')!.file!.path]).toEqual(nativeBytes);
    const target = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const restored = await target.restoreEncryptedBackup(opened.backup, password, { independent: true });
    expect(restored.items[0].title).toBe('Synthetic archive record');
    expect(restored.providers.filter(p => p.kind !== 'local').every(p => !p.enabled)).toBe(true);
    expect(opened.manifest.recoveryCopies.some(copy => copy.file)).toBe(true);
  });

  it('reports unavailable or oversized native snapshots as missing and releases every acquired lease', async () => {
    for (const size of [nativeBytes.length, 512 * 1024 * 1024]) {
      const c = client();
      if (size === nativeBytes.length) c.readMdbx2FileExport.mockRejectedValue(new Error('source locked'));
      else c.beginMdbx2FileExport.mockResolvedValue({ ...(await c.beginMdbx2FileExport()), sizeBytes: size });
      const output = await createUnifiedBackup(c, input);
      expect(output.manifest.sources.find(s => s.id === 'native')?.status).toBe('missing');
      expect(c.releaseMdbx2FileExport).toHaveBeenCalledWith('native', 'download');
      if (size > nativeBytes.length) expect(c.readMdbx2FileExport).not.toHaveBeenCalled();
      await expect(openUnifiedBackup(output.bytes, password)).resolves.toBeTruthy();
    }
  });

  it('aborts globally on lock, state change or cancellation instead of returning a partial success', async () => {
    const c = client(); c.checkUnifiedBackup.mockResolvedValueOnce(true).mockRejectedValue(new Error('changed'));
    await expect(createUnifiedBackup(c, input)).rejects.toThrow('changed');
    const controller = new AbortController(); controller.abort();
    await expect(createUnifiedBackup(client(), input, controller.signal)).rejects.toThrow('取消');
  });

  it('rejects wrong passwords, tampered ciphertext and unencrypted containers', async () => {
    const output = await createUnifiedBackup(client(), input);
    await expect(openUnifiedBackup(output.bytes, 'wrong')).rejects.toThrow();
    const changed = output.bytes.slice(); changed[changed.length - 5] ^= 1;
    await expect(openUnifiedBackup(changed, password)).rejects.toThrow();
    await expect(openUnifiedBackup(await decryptAndroidBackup(output.bytes, password), password)).rejects.toThrow();
  });

  it('rejects missing/extra payloads, forged manifests and altered native bytes before any restoration', async () => {
    const output = await createUnifiedBackup(client(), input);
    const path = output.manifest.sources.find(s => s.id === 'native')!.file!.path;
    for (const change of [
      (files: Record<string, Uint8Array>) => { delete files[path]; },
      (files: Record<string, Uint8Array>) => { files[path][0] ^= 1; },
      (files: Record<string, Uint8Array>) => { files['extra.bin'] = new Uint8Array([1]); },
      (files: Record<string, Uint8Array>) => { const m = JSON.parse(strFromU8(files['manifest.json'])); m.sources[0].name = 'forged'; files['manifest.json'] = strToU8(JSON.stringify(m)); }
    ]) await expect(openUnifiedBackup(await mutate(output.bytes, change), password)).rejects.toThrow('校验无效');
  });
});

describe('independent native restore retries', () => {
  function restoreClient() {
    return { status: vi.fn().mockResolvedValue('unlocked'), recoverMdbx2Imports: vi.fn().mockResolvedValue([]), listProviders: vi.fn().mockResolvedValue([]),
      beginMdbx2Transfer: vi.fn().mockResolvedValue({ transferId: 'transfer', maxChunkBytes: 262144 }),
      sendMdbx2Chunk: vi.fn().mockResolvedValue({ nextOffset: nativeBytes.length }), finishMdbx2Transfer: vi.fn().mockResolvedValue({ fileHandle: 'file' }),
      abortMdbx2Transfer: vi.fn().mockResolvedValue(true), releaseMdbx2File: vi.fn().mockResolvedValue(true), prepareMdbx2Import: vi.fn().mockResolvedValue({}),
      commitMdbx2Import: vi.fn().mockRejectedValue(new Error('lost reply')), cancelMdbx2Import: vi.fn().mockResolvedValue({ cancelled: true }) };
  }
  it('keeps uncertain commits, recovers the exact original operation and never duplicates a registered source', async () => {
    const archive = await openUnifiedBackup((await createUnifiedBackup(client(), input)).bytes, password);
    const source = archive.manifest.sources.find(s => s.id === 'native')!, c = restoreClient();
    await expect(restoreUnifiedMdbx(c, archive, source, { method: 'password', password })).rejects.toThrow('lost reply');
    const operationId = c.prepareMdbx2Import.mock.calls[0][0].operationId;
    expect(c.cancelMdbx2Import).not.toHaveBeenCalled();
    c.recoverMdbx2Imports.mockResolvedValue([{ operationId, stage: 'registered', providerId: 'new-source' }]);
    c.listProviders.mockResolvedValue([{ id: 'new-source' }]);
    await expect(restoreUnifiedMdbx(c, archive, source, { method: 'password', password })).resolves.toMatchObject({ providerId: 'new-source' });
    expect(c.beginMdbx2Transfer).toHaveBeenCalledTimes(1); expect(c.commitMdbx2Import).toHaveBeenCalledTimes(1);
    c.listProviders.mockResolvedValue([]);
    await expect(restoreUnifiedMdbx(c, archive, source, { method: 'password', password })).rejects.toThrow('未创建重复');
  });
  it('cancels a staged import on lock without submitting it', async () => {
    const archive = await openUnifiedBackup((await createUnifiedBackup(client(), input)).bytes, password);
    const c = restoreClient(); c.prepareMdbx2Import.mockImplementation(async () => { c.status.mockResolvedValue('locked'); });
    await expect(restoreUnifiedMdbx(c, archive, archive.manifest.sources.find(s => s.id === 'native')!, { method: 'password', password })).rejects.toThrow('锁定');
    expect(c.commitMdbx2Import).not.toHaveBeenCalled(); expect(c.cancelMdbx2Import).toHaveBeenCalledTimes(1);
    expect(c.releaseMdbx2File).toHaveBeenCalledWith('file');
  });
});
