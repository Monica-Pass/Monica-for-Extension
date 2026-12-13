import { bytesToBase64 } from "../../security/encoding";
import { decryptBitwardenString, encryptBitwardenString, type BitwardenSymmetricKey } from "./bitwarden-crypto";

export interface BitwardenProfileLookupClient<TSession extends Record<string, unknown>> {
  getProfile(
    session: TSession,
    signal?: AbortSignal
  ): Promise<{ session: TSession; userId: string; payload: Record<string, unknown> }>;
}

const MAX_BITWARDEN_USER_ID_LENGTH = 128;

export function isValidBitwardenUserId(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= MAX_BITWARDEN_USER_ID_LENGTH
    && !/[\u0000-\u001f\u007f\s]/.test(value);
}

export function extractBitwardenUserId(
  syncPayload?: Record<string, unknown>,
  accountConfig?: Record<string, unknown>
): string | undefined {
  const profile = syncPayload ? recordOf(syncPayload.Profile ?? syncPayload.profile) : undefined;
  const fromProfile = profile ? (profile.Id ?? profile.id) : undefined;
  if (isValidBitwardenUserId(fromProfile)) return fromProfile;
  const accountState = accountConfig ? recordOf(accountConfig.accountState) : undefined;
  const fromState = accountState?.userId;
  if (isValidBitwardenUserId(fromState)) return fromState;
  return undefined;
}

export async function resolveBitwardenUserId<TSession extends Record<string, unknown>>(
  client: BitwardenProfileLookupClient<TSession>,
  session: TSession,
  options: {
    syncPayload?: Record<string, unknown>;
    accountConfig?: Record<string, unknown>;
    signal?: AbortSignal;
  } = {}
): Promise<{ session: TSession; userId: string }> {
  const existing = extractBitwardenUserId(options.syncPayload, options.accountConfig ?? session);
  if (existing && session.vaultKeyMac !== 'cose') return { session, userId: existing };
  // Only a signed profile can supply the recipient of a modern write.
  if (session.vaultKeyMac === 'cose' && existing && extractBitwardenUserId(options.syncPayload)) return { session, userId: existing };
  const profile = await client.getProfile(session, options.signal);
  if (!isValidBitwardenUserId(profile.userId) || (existing && existing !== profile.userId)) {
    throw new Error("Bitwarden 账户身份不可用，请先重新同步或重新登录账户。");
  }
  return { session: profile.session, userId: profile.userId };
}

export function withBitwardenEncryptedFor(payload: Record<string, unknown>, userId: string): Record<string, unknown> {
  if (!isValidBitwardenUserId(userId)) {
    throw new Error("Bitwarden 账户身份不可用，请先重新同步或重新登录账户。");
  }
  const result = { ...payload };
  delete result.EncryptedFor;
  result.encryptedFor = userId;
  return result;
}

/**
 * Matches the official Bitwarden client and Android Monica: hash the exact
 * UTF-8 plaintext URI with SHA-256, Base64-encode the digest, then encrypt
 * that Base64 string with the active Cipher key. Reuse an existing valid
 * checksum ciphertext unchanged to avoid unnecessary ciphertext churn.
 */
export async function encryptBitwardenUriChecksum(
  uri: string,
  key: BitwardenSymmetricKey,
  existingChecksum?: unknown
): Promise<string> {
  const bytes = new TextEncoder().encode(uri);
  let digest: Uint8Array | undefined;
  try {
    digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
    const hashBase64 = bytesToBase64(digest);
    if (typeof existingChecksum === "string" && existingChecksum) {
      try {
        if (await decryptBitwardenString(existingChecksum, key) === hashBase64) return existingChecksum;
      } catch {
        // Recompute when the previous checksum cannot be verified under the current Cipher key.
      }
    }
    return await encryptBitwardenString(hashBase64, key);
  } finally {
    bytes.fill(0);
    digest?.fill(0);
  }
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
