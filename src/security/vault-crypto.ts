import { argon2id } from "hash-wasm";
import { validAutoLockMinutes } from '../core/auto-lock';
import type { VaultState } from "../core/model";
import { MAX_SOURCE_RECORD_TAG_LENGTH, migrateVaultState, validProviderMutationReceipt } from "../core/migrations";
import { normalizeSitePolicy } from "../autofill/site-policy";
import { normalizeBlockedFieldSignatures } from "../autofill/field-policy";
import { base64ToBytes, bytesToBase64, randomBytes } from "./encoding";

const AAD = new TextEncoder().encode("monica-extension-vault-envelope-v1");
const DEFAULT_ARGON2_ITERATIONS = 3;
const DEFAULT_ARGON2_MEMORY_KIB = 64 * 1024;
const DEFAULT_ARGON2_PARALLELISM = 1;
const MAX_PBKDF2_ITERATIONS = 10_000_000;
const MAX_ARGON2_ITERATIONS = 6;
const MAX_ARGON2_MEMORY_KIB = 128 * 1024;
const MAX_ARGON2_PARALLELISM = 4;
const MAX_ARGON2_WORK_KIB = 384 * 1024;
const MAX_VAULT_CIPHERTEXT_BYTES = 64 * 1024 * 1024;

export interface Pbkdf2VaultKdfParameters {
  name: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
}

export interface Argon2idVaultKdfParameters {
  name: "ARGON2ID";
  iterations: number;
  memoryKiB: number;
  parallelism: number;
  salt: string;
}

export interface DeviceVaultKdfParameters {
  name: "DEVICE-KEY";
  keyId: string;
  windowsHelloBindingId?: string;
}

export type VaultKdfParameters = Pbkdf2VaultKdfParameters | Argon2idVaultKdfParameters | DeviceVaultKdfParameters;

export interface VaultEnvelope {
  version: 1;
  kdf: VaultKdfParameters;
  cipher: "AES-256-GCM";
  iv: string;
  ciphertext: string;
  updatedAt: string;
}

export async function deriveVaultKey(masterPassword: string, parameters?: VaultKdfParameters): Promise<{ key: CryptoKey; kdf: VaultKdfParameters }> {
  if (!masterPassword) throw new Error("Master password is required");
  if (parameters?.name === "DEVICE-KEY") throw new Error("Device-key vaults do not use a master-password KDF");
  const kdf: VaultKdfParameters = parameters || {
    name: "ARGON2ID",
    iterations: DEFAULT_ARGON2_ITERATIONS,
    memoryKiB: DEFAULT_ARGON2_MEMORY_KIB,
    parallelism: DEFAULT_ARGON2_PARALLELISM,
    salt: bytesToBase64(randomBytes(32))
  };
  validateKdfParameters(kdf);
  const salt = decodeKdfSalt(kdf.salt);
  const passwordBytes = new TextEncoder().encode(masterPassword);
  let rawKey: Uint8Array | undefined;
  try {
    if (kdf.name === "ARGON2ID") {
      rawKey = await argon2id({
        password: passwordBytes,
        salt,
        iterations: kdf.iterations,
        memorySize: kdf.memoryKiB,
        parallelism: kdf.parallelism,
        hashLength: 32,
        outputType: "binary"
      });
    } else {
      const material = await crypto.subtle.importKey("raw", passwordBytes as BufferSource, "PBKDF2", false, ["deriveBits"]);
      rawKey = new Uint8Array(await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: kdf.iterations },
        material,
        256
      ));
    }
    const key = await crypto.subtle.importKey("raw", rawKey as BufferSource, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    return { key, kdf };
  } finally {
    passwordBytes.fill(0);
    rawKey?.fill(0);
  }
}

export function vaultKdfNeedsUpgrade(kdf: VaultKdfParameters): boolean {
  if (kdf.name === "DEVICE-KEY") return false;
  return kdf.name !== "ARGON2ID" || kdf.iterations < DEFAULT_ARGON2_ITERATIONS || kdf.memoryKiB < DEFAULT_ARGON2_MEMORY_KIB;
}

export async function createDeviceVaultKey(): Promise<{ key: CryptoKey; rawKey: string; kdf: DeviceVaultKdfParameters }> {
  const raw = randomBytes(32);
  try {
    return {
      key: await crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]),
      rawKey: bytesToBase64(raw),
      kdf: { name: "DEVICE-KEY", keyId: crypto.randomUUID() }
    };
  } finally {
    raw.fill(0);
  }
}

export async function encryptVaultState(state: VaultState, key: CryptoKey, kdf: VaultKdfParameters): Promise<VaultEnvelope> {
  const iv = randomBytes(12);
  const plaintext = new TextEncoder().encode(JSON.stringify(state));
  let encrypted: ArrayBuffer;
  try {
    // The reader enforces this same limit, including the 16-byte GCM tag.
    // Refuse an oversized write before replacing a still-readable envelope.
    if (plaintext.byteLength + 16 > MAX_VAULT_CIPHERTEXT_BYTES) throw new Error('密码库超过 64 MiB 加密存储上限，原始密码库已保留。');
    encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: AAD as BufferSource, tagLength: 128 }, key, plaintext);
  } finally { plaintext.fill(0); }
  return {
    version: 1,
    kdf,
    cipher: "AES-256-GCM",
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    updatedAt: state.updatedAt
  };
}

export async function decryptVaultState(envelope: VaultEnvelope, key: CryptoKey): Promise<VaultState> {
  return validateVaultPayload(await decryptVaultPayload(envelope, key));
}

/** Storage migration must also preserve data the current model does not project. */
export async function decryptVaultPayload(envelope: VaultEnvelope, key: CryptoKey): Promise<unknown> {
  validateEnvelope(envelope);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(envelope.iv) as BufferSource, additionalData: AAD as BufferSource, tagLength: 128 },
    key,
    base64ToBytes(envelope.ciphertext) as BufferSource
  );
  try { return JSON.parse(new TextDecoder().decode(decrypted)); }
  catch { throw new Error('Vault payload is invalid or unsupported'); }
  finally { new Uint8Array(decrypted).fill(0); }
}

export function validateVaultPayload(payload: unknown): VaultState {
  let state: VaultState;
  try { state = migrateVaultState(payload); }
  catch { throw new Error('Vault payload is invalid or unsupported'); }
  if (
    state.magic !== "MONICA_EXTENSION_VAULT" ||
    (state.schemaVersion !== 2 && state.schemaVersion !== 3) ||
    !Array.isArray(state.items) ||
    !Array.isArray(state.providers) ||
    !Array.isArray(state.mutationQueue) ||
    !Array.isArray(state.providerMutationReceipts) ||
    state.providerMutationReceipts.length > 500 ||
    !state.providerMutationReceipts.every(validProviderMutationReceipt) ||
    !Array.isArray(state.providerConflicts) ||
    state.providerConflicts.length > 1_000 ||
    !state.providerConflicts.every(validProviderConflict) ||
    !Array.isArray(state.providerDiagnostics) ||
    state.providerDiagnostics.length > 100 ||
    !state.providerDiagnostics.every(validProviderDiagnostic) ||
    !Array.isArray(state.sourceRecords) ||
    state.sourceRecords.length > 20_000 ||
    !state.sourceRecords.every(validProviderSourceRecord) ||
    !state.settings ||
    typeof state.settings.defaultProviderId !== "string" ||
    (state.settings.protectionMode !== "master-password" && state.settings.protectionMode !== "device-key") ||
    (state.settings.windowsHello !== undefined && !validWindowsHelloBinding(state.settings.windowsHello)) ||
    !validSitePolicySettings(state.settings) ||
    !validAutoLockMinutes(state.settings.autoLockMinutes) ||
    (state.settings.passkeyPrfCreationEnabled !== undefined && typeof state.settings.passkeyPrfCreationEnabled !== "boolean") ||
    !state.providers.some((provider) => provider.id === state.settings.defaultProviderId)
  ) {
    throw new Error("Vault payload is invalid or unsupported");
  }
  return state;
}

function validSitePolicySettings(settings: VaultState["settings"]): boolean {
  try {
    const normalized = normalizeSitePolicy({ blockedHosts: settings.autofillBlockedHosts, saveBlockedHosts: settings.saveBlockedHosts });
    return JSON.stringify(normalized.blockedHosts) === JSON.stringify(settings.autofillBlockedHosts)
      && JSON.stringify(normalized.saveBlockedHosts) === JSON.stringify(settings.saveBlockedHosts)
      && JSON.stringify(normalizeBlockedFieldSignatures(settings.autofillBlockedFieldSignatures)) === JSON.stringify(settings.autofillBlockedFieldSignatures);
  } catch {
    return false;
  }
}

function validWindowsHelloBinding(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const binding = value as Record<string, unknown>;
  return binding.version === 1
    && typeof binding.bindingId === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(binding.bindingId)
    && binding.rpId === "monica-extension.local"
    && typeof binding.enrolledAt === "string"
    && binding.enrolledAt.length <= 64;
}

function validProviderSourceRecord(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.providerId === "string" && typeof record.remoteId === "string" && typeof record.payload === "string" && typeof record.contentHash === "string"
    && typeof record.format === "string" && Boolean(record.format) && record.format.length <= MAX_SOURCE_RECORD_TAG_LENGTH
    && typeof record.encoding === "string" && Boolean(record.encoding) && record.encoding.length <= MAX_SOURCE_RECORD_TAG_LENGTH;
}

function validProviderDiagnostic(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const diagnostic = value as Record<string, unknown>;
  return typeof diagnostic.at === "string" && typeof diagnostic.providerRef === "string" && typeof diagnostic.kind === "string"
    && typeof diagnostic.operation === "string" && typeof diagnostic.outcome === "string" && typeof diagnostic.code === "string"
    && typeof diagnostic.retryable === "boolean" && Number.isInteger(diagnostic.attempts) && typeof diagnostic.message === "string";
}

function validProviderConflict(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const conflict = value as Record<string, unknown>;
  return typeof conflict.id === "string" && typeof conflict.providerId === "string" && typeof conflict.itemId === "string"
    && typeof conflict.reason === "string" && typeof conflict.detectedAt === "string"
    && (conflict.uploadFailed === undefined || conflict.uploadFailed === true)
    && (conflict.remoteDeletedId === undefined || typeof conflict.remoteDeletedId === 'string' && Boolean(conflict.remoteDeletedId) && conflict.remoteDeletedId.length <= 4096)
    && (conflict.local === undefined || Boolean(conflict.local) && typeof conflict.local === "object" && !Array.isArray(conflict.local))
    && (conflict.remote === undefined || Boolean(conflict.remote) && typeof conflict.remote === "object" && !Array.isArray(conflict.remote));
}

export async function exportVaultKey(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  return bytesToBase64(new Uint8Array(raw));
}

export async function importVaultKey(rawKey: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", base64ToBytes(rawKey) as BufferSource, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

function validateEnvelope(value: VaultEnvelope): void {
  if (!value || value.version !== 1 || value.cipher !== "AES-256-GCM" || typeof value.iv !== "string" || typeof value.ciphertext !== "string" || value.ciphertext.length > MAX_VAULT_CIPHERTEXT_BYTES * 2) {
    throw new Error("Vault envelope is invalid or unsupported");
  }
  try {
    validateKdfParameters(value.kdf);
    const iv = base64ToBytes(value.iv);
    const ciphertext = base64ToBytes(value.ciphertext);
    if (iv.length !== 12 || ciphertext.length < 16 || ciphertext.length > MAX_VAULT_CIPHERTEXT_BYTES) throw new Error("invalid length");
  } catch {
    throw new Error("Vault envelope is invalid or unsupported");
  }
}

export function validateKdfParameters(value: unknown): asserts value is VaultKdfParameters {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Unsupported or unsafe vault KDF parameters");
  const kdf = value as Partial<VaultKdfParameters>;
  if (kdf.name === "DEVICE-KEY") {
    if (typeof kdf.keyId !== "string" || !/^[0-9a-f-]{16,64}$/i.test(kdf.keyId)) throw new Error("Unsupported or unsafe vault KDF parameters");
    if (kdf.windowsHelloBindingId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(kdf.windowsHelloBindingId)) {
      throw new Error("Unsupported or unsafe vault KDF parameters");
    }
    return;
  } else if (kdf.name === "PBKDF2-SHA256") {
    if (!Number.isInteger(kdf.iterations) || kdf.iterations! < 100_000 || kdf.iterations! > MAX_PBKDF2_ITERATIONS) throw new Error("Unsupported or unsafe vault KDF parameters");
  } else if (kdf.name === "ARGON2ID") {
    if (
      !Number.isInteger(kdf.iterations) || kdf.iterations! < 1 || kdf.iterations! > MAX_ARGON2_ITERATIONS ||
      !Number.isInteger(kdf.memoryKiB) || kdf.memoryKiB! < 19 * 1024 || kdf.memoryKiB! > MAX_ARGON2_MEMORY_KIB ||
      !Number.isInteger(kdf.parallelism) || kdf.parallelism! < 1 || kdf.parallelism! > MAX_ARGON2_PARALLELISM ||
      kdf.iterations! * kdf.memoryKiB! > MAX_ARGON2_WORK_KIB
    ) throw new Error("Unsupported or unsafe vault KDF parameters");
  } else {
    throw new Error("Unsupported or unsafe vault KDF parameters");
  }
  decodeKdfSalt((kdf as Pbkdf2VaultKdfParameters | Argon2idVaultKdfParameters).salt);
}

function decodeKdfSalt(value: unknown): Uint8Array {
  if (typeof value !== "string") throw new Error("Vault KDF salt is invalid");
  let salt: Uint8Array;
  try {
    salt = base64ToBytes(value);
  } catch {
    throw new Error("Vault KDF salt is invalid");
  }
  if (salt.length < 16 || salt.length > 64) throw new Error("Vault KDF salt is invalid");
  return salt;
}
