import type { vaultClient } from '../runtime/client';
import type { Mdbx2VaultCredential } from '../providers/mdbx2/native-contract';
import { attachmentSha256 } from './attachment-reader';
import type { OpenUnifiedBackup, UnifiedBackupSource } from './unified-backup';

type RestoreClient = Pick<typeof vaultClient, 'status' | 'recoverMdbx2Imports' | 'listProviders' | 'beginMdbx2Transfer' | 'sendMdbx2Chunk' | 'finishMdbx2Transfer' | 'abortMdbx2Transfer' | 'releaseMdbx2File' | 'prepareMdbx2Import' | 'commitMdbx2Import' | 'cancelMdbx2Import'>;
export async function restoreUnifiedMdbx(client: RestoreClient, archive: OpenUnifiedBackup, source: UnifiedBackupSource, credential: Mdbx2VaultCredential, signal?: AbortSignal) {
  if (!archive.manifest.sources.includes(source) || source.kind !== 'mdbx2' || !source.file || source.status !== 'included') throw new Error('请选择已包含的 MDBX 来源。');
  const check = async () => {
    if (signal?.aborted) throw new DOMException('恢复已取消。', 'AbortError');
    if (await client.status() !== 'unlocked') throw new Error('密码库已锁定，请先解锁 Monica。');
  };
  await check();
  const hash = await attachmentSha256(new TextEncoder().encode(`${archive.archiveId}:${source.id}`));
  // Deterministic per archive/source: a lost reply or page restart uses the same
  // existing import journal and cannot silently create a second working copy.
  const operationId = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const previous = (await client.recoverMdbx2Imports(operationId)).find(row => row.operationId === operationId);
  const name = source.name.slice(0, 150) + ' · ' + archive.archiveId.slice(0, 8);
  if (previous?.providerId) {
    const provider = (await client.listProviders()).find(row => row.id === previous.providerId);
    if (!provider) throw new Error('此备份的接入记录已存在，请在密码源中核对；未创建重复副本。');
    return { providerId: provider.id, stage: previous.stage };
  }
  if (previous?.stage === 'committing') throw new Error('来源接入结果尚未确定，请保留备份并在密码源中核对。');
  let fileHandle: string | undefined;
  let committing = false;
  try {
    if (previous?.stage !== 'prepared') {
      const bytes = archive.files[source.file.path];
      const transfer = await client.beginMdbx2Transfer(bytes.length, source.file.sha256);
      try {
        let offset = 0;
        while (offset < bytes.length) {
          await check();
          const data = bytes.subarray(offset, Math.min(bytes.length, offset + transfer.maxChunkBytes));
          const response = await client.sendMdbx2Chunk(transfer.transferId, offset, data);
          if (response.nextOffset !== offset + data.length) throw new Error('恢复文件传输校验失败。');
          offset = response.nextOffset;
        }
        fileHandle = (await client.finishMdbx2Transfer(transfer.transferId)).fileHandle;
      } catch (error) { await client.abortMdbx2Transfer(transfer.transferId).catch(() => undefined); throw error; }
      await check();
      await client.prepareMdbx2Import({ operationId, source: { kind: 'file', handle: fileHandle }, credential, name,
        kind: source.format === 'zip' ? 'mdbx-complete-backup-zip' : 'mdbx-vault' });
    }
    await check(); committing = true;
    const result = await client.commitMdbx2Import({ operationId, name });
    if (!result.operation.providerId || !['completed', 'registered', 'syncing'].includes(result.operation.stage)) throw new Error('来源接入结果尚未确定，请保留备份并在密码源中核对。');
    return { providerId: result.operation.providerId, stage: result.operation.stage };
  } catch (error) {
    if (!committing) await client.cancelMdbx2Import(operationId).catch(() => undefined);
    throw error;
  } finally { if (fileHandle) await client.releaseMdbx2File(fileHandle).catch(() => undefined); }
}
