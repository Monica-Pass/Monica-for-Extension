import { KeePassOperationError } from '../providers/keepass/keepass-format';
import { previewImport, type FileImportPreview, type TransferInput } from './file-transfer';

export type KeePassPreviewResponse = { preview: FileImportPreview } | { error: string };

// A dedicated worker lets the manager interrupt even a synchronous KDF call.
self.onmessage = async ({ data }: MessageEvent<TransferInput>) => {
  let result: KeePassPreviewResponse;
  try {
    result = { preview: await previewImport(data) };
  } catch (cause) {
    if (cause instanceof KeePassOperationError && cause.code === 'invalid-credential') {
      result = { error: '数据库密码或密钥文件不正确，请检查后重试。' };
    } else {
      result = { error: cause instanceof Error ? cause.message : '读取失败，请检查文件格式和密码。' };
    }
  }
  self.postMessage(result);
};
