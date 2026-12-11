import { ChromeVaultSessionStore } from '../security/vault-session';
import { VaultLockedError } from '../security/secure-vault-service';
import { base64ToBytes, bytesToBase64 } from '../security/encoding';
import type { PasskeyCompletionReceipt } from './passkey-state-types';

export type StoredPasskeyReceipt = PasskeyCompletionReceipt | (Omit<PasskeyCompletionReceipt, 'result'> & { protectedResult: { iv: string; ciphertext: string } });
const sessionStore = new ChromeVaultSessionStore();
async function sessionKey(receipt: Pick<PasskeyCompletionReceipt, 'vaultSessionId'>) {
  const session = await sessionStore.read();
  if (!session?.id || session.id !== receipt.vaultSessionId || session.expiresAt <= Date.now()) throw new VaultLockedError();
  const raw = base64ToBytes(session.rawKey);
  try { return await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']); }
  finally { raw.fill(0); }
}
function aad(receipt: Omit<PasskeyCompletionReceipt, 'result'>) {
  return new TextEncoder().encode(JSON.stringify(['monica.passkey.extensions.v1', receipt.id, receipt.vaultSessionId, receipt.tabId, receipt.frameId, receipt.documentId, receipt.origin, receipt.itemId, receipt.operation, receipt.requestExpiresAt, receipt.status, receipt.expiresAt]));
}
export async function protectPasskeyReceipt(receipt: PasskeyCompletionReceipt): Promise<StoredPasskeyReceipt> {
  const { result, ...metadata } = receipt;
  if (result.operation === 'create' ? !result.clientExtensionResults.prf?.results : !Object.keys(result.clientExtensionResults || {}).length) return receipt;
  const key = await sessionKey(receipt); const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(result));
  try {
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(metadata) }, key, plaintext);
    await sessionKey(receipt); // A lock during encryption must not publish a new receipt.
    return { ...metadata, protectedResult: { iv: bytesToBase64(iv), ciphertext: bytesToBase64(new Uint8Array(ciphertext)) } };
  } finally { plaintext.fill(0); }
}
export async function unprotectPasskeyReceipt(receipt: StoredPasskeyReceipt): Promise<PasskeyCompletionReceipt> {
  if (!('protectedResult' in receipt)) return receipt;
  const { protectedResult, ...metadata } = receipt;
  const key = await sessionKey(receipt);
  const bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(protectedResult.iv) as BufferSource, additionalData: aad(metadata) }, key, base64ToBytes(protectedResult.ciphertext) as BufferSource));
  try { await sessionKey(receipt); return { ...metadata, result: JSON.parse(new TextDecoder().decode(bytes)) as PasskeyCompletionReceipt['result'] }; }
  finally { bytes.fill(0); }
}
