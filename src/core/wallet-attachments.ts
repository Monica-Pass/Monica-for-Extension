import { readCardFaceConfig } from './card-face';
import type { VaultItem } from './model';
import { readWalletContents, type WalletAsset } from './password-content';

/** Standalone faces use an owner-relative filename. Embedded copies also bind
 * the exact plaintext length and digest under their independent asset name. */
export function walletAttachmentReferences(item: VaultItem): Map<string, WalletAsset | undefined> {
  const references = new Map<string, WalletAsset | undefined>();
  if (item.kind === 'card' || item.kind === 'identity' || item.kind === 'billing-address') {
    const name = readCardFaceConfig(item.cardFace)?.imageAttachmentName;
    if (name) references.set(name, undefined);
  }
  if (item.kind === 'login' || item.kind === 'api-token') {
    for (const wallet of readWalletContents(item.customFields || [])) {
      if (!wallet.value) throw new Error('副本附件清单无效。');
      for (const asset of wallet.value.assets) {
        const previous = references.get(asset.name);
        if (previous && (previous.size !== asset.size || previous.sha256 !== asset.sha256)) throw new Error('副本附件清单无效。');
        references.set(asset.name, asset);
      }
    }
  }
  return references;
}

interface AttachmentIdentity { fileName: string; attachmentId: string; sizeBytes: number; sha256?: string }

export function assertWalletAttachments(item: VaultItem, files: readonly AttachmentIdentity[]) {
  for (const [name, asset] of walletAttachmentReferences(item)) {
    // Source and destination IDs may differ. An ID-only match will break on copy.
    const matches = files.filter(file => file.fileName === name || file.attachmentId === name);
    if (matches.length !== 1 || matches[0].fileName !== name) throw new Error('副本附件清单无效。');
    const file = matches[0];
    // An encrypted Bitwarden listing may advertise ciphertext sizes. Compare
    // lengths only on the verified plaintext receipts, alongside their digests.
    if (asset && file.sha256 !== undefined && (file.sizeBytes !== asset.size || file.sha256 !== asset.sha256)) {
      throw new Error('附件完整性校验失败，原始数据已保留。');
    }
  }
}
