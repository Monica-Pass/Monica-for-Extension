import { strFromU8, strToU8, zipSync } from 'fflate';
import type { vaultClient } from '../runtime/client';
import type { VaultExportInput } from '../security/authenticated-export';
import type { EncryptedVaultBackup } from '../security/secure-vault-service';
import { UNIFIED_BACKUP_MAX_BYTES as MAX, UNIFIED_BACKUP_MAX_SOURCES, unifiedBackupScope, type UnifiedBackupScope } from '../security/unified-backup';
import { decryptVaultState, deriveVaultKey } from '../security/vault-crypto';
import { base64ToBytes } from '../security/encoding';
import { decryptAndroidBackup, encryptAndroidBackup, getAndroidBackupEncryptionFormat } from '../providers/webdav/android-backup-crypto';
import { safeUnzipSync } from '../providers/webdav/zip-safety';
import { attachmentSha256 } from './attachment-reader';
import { readVerifiedMdbxExport } from './mdbx-export-reader';

type BackupClient = Pick<typeof vaultClient, 'authenticatedExport' | 'checkUnifiedBackup' | 'beginMdbx2FileExport' | 'readMdbx2FileExport' | 'releaseMdbx2FileExport' | 'exportKeePassFile'>;
export interface UnifiedBackupFile { path: string; bytes: number; sha256: string }
export type UnifiedBackupSource = UnifiedBackupScope['sources'][number] & {
  status: 'included' | 'missing' | 'projection-only';
  file?: UnifiedBackupFile;
  format?: 'mdbx' | 'zip' | 'kdbx';
  blobCount?: number;
}
export interface UnifiedBackupManifest {
  magic: 'MONICA_UNIFIED_BACKUP'; version: 1; createdAt: string;
  extension: UnifiedBackupFile;
  sources: UnifiedBackupSource[];
  recoveryCopies: { id: string; file?: UnifiedBackupFile }[];
  recoveryRecords: number; nearbyExcluded: boolean;
}
export interface OpenUnifiedBackup { manifest: UnifiedBackupManifest; files: Record<string, Uint8Array>; backup: EncryptedVaultBackup; archiveId: string }
export const unifiedBackupIsPartial = (m: UnifiedBackupManifest) => m.nearbyExcluded || m.recoveryRecords > 0 || m.sources.some(s => s.status !== 'included') || m.recoveryCopies.some(r => !r.file);
function fail(): never { throw new Error('统一备份格式、范围清单或文件校验无效。'); }
const checkAbort = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException('导出已取消。', 'AbortError'); };

/** Each native snapshot is immutable and verified, but different sources are
 * separate points in time. The extension lease rejects concurrent state edits. */
export async function createUnifiedBackup(client: BackupClient, input: VaultExportInput, signal?: AbortSignal) {
  checkAbort(signal);
  const result = await client.authenticatedExport({ ...input, format: 'encrypted', unified: true });
  if (result.format !== 'encrypted' || !result.unified || !input.backupPassword) fail();
  const { unified } = result;
  const files: Record<string, Uint8Array> = {};
  let total = 0;
  const check = async () => { checkAbort(signal); await client.checkUnifiedBackup(unified.token); checkAbort(signal); };
  const add = async (path: string, bytes: Uint8Array): Promise<UnifiedBackupFile> => {
    if (total + bytes.length > MAX - 1024 * 1024) throw new Error('统一备份超过 256 MiB 上限，请按库分别备份。');
    const sha256 = await attachmentSha256(bytes); total += bytes.length; files[path] = bytes;
    return { path, bytes: bytes.length, sha256 };
  };
  try {
    await check();
    const manifest: UnifiedBackupManifest = { magic: 'MONICA_UNIFIED_BACKUP', version: 1, createdAt: result.backup.exportedAt,
      extension: await add('extension.json', strToU8(JSON.stringify(result.backup))), sources: [], recoveryCopies: [],
      recoveryRecords: unified.recoveryRecords, nearbyExcluded: unified.nearbyExcluded };
    for (const [index, copy] of unified.recoveryCopies.entries()) {
      let file: UnifiedBackupFile | undefined;
      if (copy.backup) { try { file = await add(`recovery/${index}.json`, strToU8(JSON.stringify(copy.backup))); } catch { /* Listed missing, never silently omitted. */ } }
      manifest.recoveryCopies.push({ id: copy.id, ...(file ? { file } : {}) });
    }
    for (const [index, source] of unified.sources.entries()) {
      await check();
      const row: UnifiedBackupSource = { ...source, status: source.kind === 'local' ? 'included' : 'projection-only' };
      manifest.sources.push(row);
      try {
        if (source.kind === 'mdbx2') {
          row.status = 'missing';
          const snapshot = await readVerifiedMdbxExport(client, source.id, signal, MAX - 1024 * 1024 - total);
          row.file = await add(`sources/${index}.${snapshot.format}`, snapshot.bytes);
          row.format = snapshot.format; row.blobCount = snapshot.blobCount; row.status = 'included';
        } else if (source.kind === 'keepass') {
          row.status = 'missing';
          const snapshot = await client.exportKeePassFile(source.id);
          if (snapshot.file.length > Math.ceil((MAX - 1024 * 1024 - total) / 3) * 4) throw new Error('size');
          row.file = await add(`sources/${index}.kdbx`, base64ToBytes(snapshot.file));
          row.format = 'kdbx'; row.status = 'included';
        }
      } catch { /* Retain all successful sources and make this omission visible. */ }
      await check();
    }
    files['manifest.json'] = strToU8(JSON.stringify(manifest));
    const zip = zipSync(files, { level: 0 });
    try {
      const bytes = await encryptAndroidBackup(zip, input.backupPassword, undefined, MAX, 'v2');
      await check();
      return { bytes, manifest };
    } finally { zip.fill(0); }
  } finally { for (const bytes of Object.values(files)) bytes.fill(0); }
}

export async function openUnifiedBackup(bytes: Uint8Array, password: string): Promise<OpenUnifiedBackup> {
  if (bytes.length > MAX + 84 || getAndroidBackupEncryptionFormat(bytes) !== 'v2') fail();
  const archiveId = await attachmentSha256(bytes);
  const plain = await decryptAndroidBackup(bytes, password, MAX);
  let files: Record<string, Uint8Array> | undefined;
  try {
    files = safeUnzipSync(plain, { maxArchiveBytes: MAX, maxEntries: 160, maxTotalUncompressedBytes: MAX, maxEntryUncompressedBytes: MAX, maxJsonEntryBytes: MAX });
    if (!files['manifest.json'] || files['manifest.json'].length > 1024 * 1024) fail();
    const m = JSON.parse(strFromU8(files['manifest.json'])) as UnifiedBackupManifest;
    if (m.magic !== 'MONICA_UNIFIED_BACKUP' || m.version !== 1 || !Number.isFinite(Date.parse(m.createdAt))
      || !Array.isArray(m.sources) || m.sources.length > UNIFIED_BACKUP_MAX_SOURCES || !Array.isArray(m.recoveryCopies) || m.recoveryCopies.length > 20
      || !Number.isSafeInteger(m.recoveryRecords) || m.recoveryRecords < 0 || typeof m.nearbyExcluded !== 'boolean') fail();
    const seen = new Set(['manifest.json']);
    const verify = async (f: UnifiedBackupFile, expected: string) => {
      if (!f || f.path !== expected || seen.has(f.path) || !Number.isSafeInteger(f.bytes) || f.bytes <= 0 || f.bytes > MAX || !/^[a-f0-9]{64}$/.test(f.sha256)) fail();
      const data = files![f.path];
      if (!data || data.length !== f.bytes || await attachmentSha256(data) !== f.sha256) fail();
      seen.add(f.path);
    };
    await verify(m.extension, 'extension.json');
    for (const [i, row] of m.sources.entries()) {
      if (!row || typeof row.id !== 'string' || row.id.length > 200 || typeof row.name !== 'string' || row.name.length > 1000 || !['included', 'missing', 'projection-only'].includes(row.status)) fail();
      if (row.kind === 'mdbx2' || row.kind === 'keepass') {
        if (row.status === 'included') {
          if (row.kind === 'keepass' ? row.format !== 'kdbx' : !['mdbx', 'zip'].includes(row.format || '') || !Number.isSafeInteger(row.blobCount) || row.blobCount! < 0 || (row.format === 'mdbx') !== (row.blobCount === 0)) fail();
          await verify(row.file!, `sources/${i}.${row.format}`);
        } else if (row.status !== 'missing' || row.file || row.format || row.blobCount !== undefined) fail();
      } else if (row.file || row.format || row.status !== (row.kind === 'local' ? 'included' : 'projection-only')) fail();
    }
    const ids = new Set<string>();
    for (const [i, copy] of m.recoveryCopies.entries()) {
      if (!copy || typeof copy.id !== 'string' || copy.id.length > 100 || ids.has(copy.id)) fail();
      ids.add(copy.id);
      if (copy.file) await verify(copy.file, `recovery/${i}.json`);
    }
    if (seen.size !== Object.keys(files).length) fail();
    const backup = JSON.parse(strFromU8(files['extension.json'])) as EncryptedVaultBackup;
    if (backup.magic !== 'MONICA_EXTENSION_BACKUP' || backup.version !== 1 || backup.envelope?.kdf?.name === 'DEVICE-KEY') fail();
    const { key } = await deriveVaultKey(password, backup.envelope.kdf);
    const state = await decryptVaultState(backup.envelope, key);
    const scope = unifiedBackupScope(state);
    if (scope.recoveryRecords !== m.recoveryRecords || scope.nearbyExcluded !== m.nearbyExcluded
      || JSON.stringify(scope.sources) !== JSON.stringify(m.sources.map(({ id, name, kind }) => ({ id, name, kind })))) fail();
    return { manifest: m, files, backup, archiveId };
  } catch (error) { if (files) for (const data of Object.values(files)) data.fill(0); throw error; }
  finally { plain.fill(0); }
}
