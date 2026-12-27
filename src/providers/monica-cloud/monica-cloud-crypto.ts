import { argon2id } from "hash-wasm";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const subtle = globalThis.crypto.subtle;

export type CloudBytes = Uint8Array<ArrayBuffer>;

export const MONICA_CLOUD_KDF_PBKDF2 = 0;
export const MONICA_CLOUD_KDF_ARGON2ID = 1;

export const MONICA_CLOUD_PBKDF2_MIN = 100_000;
export const MONICA_CLOUD_PBKDF2_MAX = 2_000_000;
export const MONICA_CLOUD_ARGON2_MIN_ITERATIONS = 1;
export const MONICA_CLOUD_ARGON2_MAX_ITERATIONS = 10;
export const MONICA_CLOUD_ARGON2_MIN_MEMORY_KIB = 65_536;
/** Browser resource limits apply even if a Cloud server accepts larger parameters. */
export const MONICA_CLOUD_ARGON2_MAX_MEMORY_KIB = 128 * 1024;
const MONICA_CLOUD_ARGON2_MAX_WORK_KIB = 512 * 1024;
export const MONICA_CLOUD_ARGON2_MIN_PARALLELISM = 1;
export const MONICA_CLOUD_ARGON2_MAX_PARALLELISM = 16;

export const MONICA_CLOUD_ENC_VERSION = "1";
export const MONICA_CLOUD_BLOB_MAGIC = "MCB1";
export const MONICA_CLOUD_DEFAULT_CHUNK_SIZE = 64 * 1024;
export const MONICA_CLOUD_MAX_CHUNK_SIZE = 16 * 1024 * 1024;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;
const KEY_BYTES = 32;
const SEND_KEY_BYTES = 16;
const SEND_PASSWORD_ITERATIONS = 100_000;

export interface MonicaCloudKdf {
  kdf: number;
  iterations: number;
  memoryKib: number | null;
  parallelism: number | null;
}

export interface MonicaCloudKdfJson {
  kdf: number;
  kdfIterations: number;
  kdfMemoryKib?: number | null;
  kdfParallelism?: number | null;
}

export interface MonicaCloudMasterKeys {
  authHash: string;
  wrapKey: CryptoKey;
}

export interface MonicaCloudUserKey {
  raw: CloudBytes;
  key: CryptoKey;
}

export interface MonicaCloudEncryptedItem {
  key: string;
  data: string;
}

export interface MonicaCloudSendKeys {
  sendKey: CloudBytes;
  sendKeyUrl: string;
  contentKey: CryptoKey;
}

export const MONICA_CLOUD_PBKDF2_DEFAULT: MonicaCloudKdf = {
  kdf: MONICA_CLOUD_KDF_PBKDF2,
  iterations: 600_000,
  memoryKib: null,
  parallelism: null
};

export const MONICA_CLOUD_ARGON2ID_DEFAULT: MonicaCloudKdf = {
  kdf: MONICA_CLOUD_KDF_ARGON2ID,
  iterations: 3,
  memoryKib: 65_536,
  parallelism: 4
};

export function kdfFromJson(json: MonicaCloudKdfJson): MonicaCloudKdf {
  return validateMonicaCloudKdf({
    kdf: json.kdf,
    iterations: json.kdfIterations,
    memoryKib: json.kdfMemoryKib ?? null,
    parallelism: json.kdfParallelism ?? null
  });
}

export function kdfToJson(kdf: MonicaCloudKdf): MonicaCloudKdfJson {
  const valid = validateMonicaCloudKdf(kdf);
  return {
    kdf: valid.kdf,
    kdfIterations: valid.iterations,
    kdfMemoryKib: valid.memoryKib,
    kdfParallelism: valid.parallelism
  };
}

export function validateMonicaCloudKdf(kdf: MonicaCloudKdf): MonicaCloudKdf {
  if (kdf.kdf === MONICA_CLOUD_KDF_PBKDF2) {
    if (
      !Number.isInteger(kdf.iterations) ||
      kdf.iterations < MONICA_CLOUD_PBKDF2_MIN ||
      kdf.iterations > MONICA_CLOUD_PBKDF2_MAX
    ) {
      throw new Error(`PBKDF2 iterations must be between ${MONICA_CLOUD_PBKDF2_MIN} and ${MONICA_CLOUD_PBKDF2_MAX}.`);
    }
    if (kdf.memoryKib !== null || kdf.parallelism !== null) {
      throw new Error("PBKDF2 parameters must not specify memory or parallelism.");
    }
    return kdf;
  }

  if (kdf.kdf === MONICA_CLOUD_KDF_ARGON2ID) {
    if (
      !Number.isInteger(kdf.iterations) ||
      kdf.iterations < MONICA_CLOUD_ARGON2_MIN_ITERATIONS ||
      kdf.iterations > MONICA_CLOUD_ARGON2_MAX_ITERATIONS
    ) {
      throw new Error(
        `Argon2id passes must be between ${MONICA_CLOUD_ARGON2_MIN_ITERATIONS} and ${MONICA_CLOUD_ARGON2_MAX_ITERATIONS}.`
      );
    }
    if (
      kdf.memoryKib === null ||
      !Number.isInteger(kdf.memoryKib) ||
      kdf.memoryKib < MONICA_CLOUD_ARGON2_MIN_MEMORY_KIB ||
      kdf.memoryKib > MONICA_CLOUD_ARGON2_MAX_MEMORY_KIB
    ) {
      throw new Error(
        `Argon2id memory must be between ${MONICA_CLOUD_ARGON2_MIN_MEMORY_KIB} and ${MONICA_CLOUD_ARGON2_MAX_MEMORY_KIB} KiB.`
      );
    }
    if (
      kdf.parallelism === null ||
      !Number.isInteger(kdf.parallelism) ||
      kdf.parallelism < MONICA_CLOUD_ARGON2_MIN_PARALLELISM ||
      kdf.parallelism > MONICA_CLOUD_ARGON2_MAX_PARALLELISM
    ) {
      throw new Error(
        `Argon2id parallelism must be between ${MONICA_CLOUD_ARGON2_MIN_PARALLELISM} and ${MONICA_CLOUD_ARGON2_MAX_PARALLELISM}.`
      );
    }
    if (kdf.memoryKib * kdf.iterations > MONICA_CLOUD_ARGON2_MAX_WORK_KIB) {
      throw new Error("Argon2id work exceeds the browser safety limit.");
    }
    return kdf;
  }

  throw new Error(`Unsupported Monica Cloud KDF type ${kdf.kdf}.`);
}

export function normalizeCloudEmail(email: string): string {
  return email.trim().toLowerCase();
}

function utf8(value: string): CloudBytes {
  return encoder.encode(value) as CloudBytes;
}

export function base64Encode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function base64DecodeStrict(value: string, label: string): CloudBytes {
  if (!value || value.length % 4 !== 0 || /[\s\-_]/.test(value)) {
    throw new Error(`Invalid Base64 ${label}.`);
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (base64Encode(bytes) !== value) throw new Error(`Non-canonical Base64 ${label}.`);
  return bytes;
}

export function base64UrlEncodeUnpadded(bytes: Uint8Array): string {
  return base64Encode(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecodeUnpadded(value: string): CloudBytes {
  if (!value || /[^A-Za-z0-9\-_]/.test(value)) throw new Error("Invalid Monica Cloud Send key encoding.");
  const remainder = value.length % 4;
  if (remainder === 1) throw new Error("Invalid Monica Cloud Send key length.");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + (remainder === 0 ? "" : "=".repeat(4 - remainder));
  const bytes = base64DecodeStrict(padded, "sendKey");
  if (bytes.length !== SEND_KEY_BYTES) {
    bytes.fill(0);
    throw new Error(`Send key must be ${SEND_KEY_BYTES} bytes.`);
  }
  return bytes;
}

export function randomCloudBytes(length: number): CloudBytes {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 65_536) {
    globalThis.crypto.getRandomValues(bytes.subarray(i, Math.min(i + 65_536, length)));
  }
  return bytes;
}

async function pbkdf2(password: CloudBytes, salt: CloudBytes, iterations: number): Promise<CloudBytes> {
  const key = await subtle.importKey("raw", password, "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, KEY_BYTES * 8);
  return new Uint8Array(bits);
}

async function hkdf(ikm: CloudBytes, info: string): Promise<CloudBytes> {
  const key = await subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: utf8(info) },
    key,
    KEY_BYTES * 8
  );
  return new Uint8Array(bits);
}

export async function importCloudAesKey(raw: CloudBytes): Promise<CryptoKey> {
  if (raw.length !== KEY_BYTES) throw new Error(`AES-256 keys must be ${KEY_BYTES} bytes.`);
  return subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function deriveMasterKeys(
  email: string,
  masterPassword: string,
  kdf: MonicaCloudKdf = MONICA_CLOUD_PBKDF2_DEFAULT
): Promise<MonicaCloudMasterKeys> {
  const valid = validateMonicaCloudKdf(kdf);
  const password = utf8(masterPassword.normalize("NFC"));
  const salt = utf8(normalizeCloudEmail(email));

  let masterKey: CloudBytes;
  try {
    if (valid.kdf === MONICA_CLOUD_KDF_ARGON2ID) {
      masterKey = (await argon2id({
        password,
        salt,
        iterations: valid.iterations,
        parallelism: valid.parallelism!,
        memorySize: valid.memoryKib!,
        hashLength: KEY_BYTES,
        outputType: "binary"
      })) as CloudBytes;
    } else {
      masterKey = await pbkdf2(password, salt, valid.iterations);
    }

    try {
      const authHash = base64Encode(await pbkdf2(masterKey, password, 1));
      const wrapKey = await importCloudAesKey(await hkdf(masterKey, "monica-cloud/v1/wrap"));
      return { authHash, wrapKey };
    } finally {
      masterKey.fill(0);
    }
  } finally {
    password.fill(0);
  }
}

export async function encryptCloudBytes(key: CryptoKey, plaintext: CloudBytes, ivOverride?: CloudBytes): Promise<string> {
  const iv = ivOverride ?? randomCloudBytes(GCM_IV_BYTES);
  if (iv.length !== GCM_IV_BYTES) throw new Error(`AES-256-GCM nonce must be ${GCM_IV_BYTES} bytes.`);
  const sealed = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext));
  return `${MONICA_CLOUD_ENC_VERSION}.${base64Encode(iv)}.${base64Encode(sealed)}`;
}

export async function decryptCloudBytes(key: CryptoKey, encString: string): Promise<CloudBytes> {
  if (!encString.startsWith(`${MONICA_CLOUD_ENC_VERSION}.`)) {
    throw new Error("Unsupported Monica Cloud ciphertext version; please upgrade the extension.");
  }
  const parts = encString.split(".");
  if (parts.length !== 3) throw new Error("Invalid Monica Cloud EncString format.");
  const iv = base64DecodeStrict(parts[1], "nonce");
  const sealed = base64DecodeStrict(parts[2], "ciphertext");
  if (iv.length !== GCM_IV_BYTES || sealed.length < GCM_TAG_BYTES) {
    throw new Error("Invalid Monica Cloud EncString component length.");
  }
  return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv }, key, sealed));
}

export async function encryptCloudString(key: CryptoKey, value: string, ivOverride?: CloudBytes): Promise<string> {
  const bytes = utf8(value);
  try {
    return await encryptCloudBytes(key, bytes, ivOverride);
  } finally {
    bytes.fill(0);
  }
}

export async function decryptCloudString(key: CryptoKey, encString: string): Promise<string> {
  const bytes = await decryptCloudBytes(key, encString);
  try {
    return decoder.decode(bytes);
  } finally {
    bytes.fill(0);
  }
}

export async function unwrapCloudUserKey(wrapKey: CryptoKey, protectedUserKey: string): Promise<MonicaCloudUserKey> {
  const raw = await decryptCloudBytes(wrapKey, protectedUserKey);
  if (raw.length !== KEY_BYTES) {
    raw.fill(0);
    throw new Error(`Unwrapped userKey must be ${KEY_BYTES} bytes.`);
  }
  return { raw, key: await importCloudAesKey(raw) };
}

export async function encryptCloudItem(
  userKey: CryptoKey,
  payload: unknown,
  itemKeyOverride?: CloudBytes,
  keyIvOverride?: CloudBytes,
  dataIvOverride?: CloudBytes
): Promise<MonicaCloudEncryptedItem & { itemKeyRaw: CloudBytes }> {
  const raw = itemKeyOverride ? (new Uint8Array(itemKeyOverride) as CloudBytes) : randomCloudBytes(KEY_BYTES);
  const itemKey = await importCloudAesKey(raw);
  return {
    key: await encryptCloudBytes(userKey, raw, keyIvOverride),
    data: await encryptCloudString(itemKey, JSON.stringify(payload), dataIvOverride),
    itemKeyRaw: raw
  };
}

export async function decryptCloudItem<T>(
  userKey: CryptoKey,
  item: MonicaCloudEncryptedItem
): Promise<{ payload: T; itemKeyRaw: CloudBytes; itemKey: CryptoKey }> {
  const itemKeyRaw = await decryptCloudBytes(userKey, item.key);
  if (itemKeyRaw.length !== KEY_BYTES) {
    itemKeyRaw.fill(0);
    throw new Error(`Decrypted itemKey must be ${KEY_BYTES} bytes.`);
  }
  const itemKey = await importCloudAesKey(itemKeyRaw);
  const payload = JSON.parse(await decryptCloudString(itemKey, item.data)) as T;
  return { payload, itemKeyRaw, itemKey };
}

function chunkAad(index: number, isFinal: boolean): CloudBytes {
  const aad = new Uint8Array(9);
  new DataView(aad.buffer).setBigUint64(0, BigInt(index), false);
  aad[8] = isFinal ? 1 : 0;
  return aad;
}

export function encryptedCloudBlobSize(plainLength: number, chunkSize = MONICA_CLOUD_DEFAULT_CHUNK_SIZE): number {
  if (!Number.isSafeInteger(plainLength) || plainLength < 0) throw new Error("Invalid blob plaintext length.");
  if (!Number.isInteger(chunkSize) || chunkSize <= 0 || chunkSize > MONICA_CLOUD_MAX_CHUNK_SIZE) {
    throw new Error("Invalid blob chunk size.");
  }
  const chunks = Math.max(1, Math.ceil(plainLength / chunkSize));
  return 8 + chunks * (GCM_IV_BYTES + GCM_TAG_BYTES) + plainLength;
}

export async function encryptCloudBlob(
  key: CryptoKey,
  plaintext: CloudBytes,
  chunkSize = MONICA_CLOUD_DEFAULT_CHUNK_SIZE,
  ivFactory?: (index: number) => CloudBytes
): Promise<CloudBytes> {
  const out = new Uint8Array(encryptedCloudBlobSize(plaintext.length, chunkSize));
  out.set(utf8(MONICA_CLOUD_BLOB_MAGIC), 0);
  new DataView(out.buffer).setUint32(4, chunkSize, false);
  const chunks = Math.max(1, Math.ceil(plaintext.length / chunkSize));
  let offset = 8;
  for (let i = 0; i < chunks; i++) {
    const plain = plaintext.subarray(i * chunkSize, Math.min((i + 1) * chunkSize, plaintext.length));
    const iv = ivFactory ? ivFactory(i) : randomCloudBytes(GCM_IV_BYTES);
    const sealed = new Uint8Array(
      await subtle.encrypt({ name: "AES-GCM", iv, additionalData: chunkAad(i, i === chunks - 1) }, key, plain)
    );
    out.set(iv, offset);
    out.set(sealed, offset + GCM_IV_BYTES);
    offset += GCM_IV_BYTES + sealed.length;
  }
  return out;
}

export async function decryptCloudBlob(key: CryptoKey, ciphertext: CloudBytes): Promise<CloudBytes> {
  if (ciphertext.length < 8 + GCM_IV_BYTES + GCM_TAG_BYTES) {
    throw new Error("Monica Cloud blob is truncated.");
  }
  const magic = decoder.decode(ciphertext.subarray(0, 4));
  if (magic !== MONICA_CLOUD_BLOB_MAGIC) throw new Error("Unsupported Monica Cloud blob header.");
  const chunkSize = new DataView(ciphertext.buffer, ciphertext.byteOffset, ciphertext.byteLength).getUint32(4, false);
  if (chunkSize === 0 || chunkSize > MONICA_CLOUD_MAX_CHUNK_SIZE) {
    throw new Error(`Invalid Monica Cloud blob chunk size: ${chunkSize}.`);
  }

  const chunkStride = GCM_IV_BYTES + chunkSize + GCM_TAG_BYTES;
  const bodyLength = ciphertext.length - 8;
  const fullChunks = Math.floor(bodyLength / chunkStride);
  const remainder = bodyLength % chunkStride;
  const parts: CloudBytes[] = [];
  let offset = 8;
  let totalPlain = 0;
  let index = 0;

  while (offset < ciphertext.length) {
    const remaining = ciphertext.length - offset;
    const isFinal = offset + chunkStride >= ciphertext.length;
    const take = Math.min(chunkStride, remaining);
    if (take < GCM_IV_BYTES + GCM_TAG_BYTES) throw new Error("Monica Cloud blob chunk is truncated.");
    const iv = ciphertext.subarray(offset, offset + GCM_IV_BYTES);
    const sealed = ciphertext.subarray(offset + GCM_IV_BYTES, offset + take);
    const plain = new Uint8Array(
      await subtle.decrypt({ name: "AES-GCM", iv, additionalData: chunkAad(index, isFinal) }, key, sealed)
    );
    parts.push(plain);
    totalPlain += plain.length;
    offset += take;
    index++;
  }

  // Guard against degenerate exact-stride edge where extra trailing chunk data could sneak past.
  if (fullChunks === 0 && remainder === 0) throw new Error("Monica Cloud blob is empty.");
  const out = new Uint8Array(totalPlain);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export async function deriveSendKeys(sendKey: CloudBytes): Promise<MonicaCloudSendKeys> {
  if (sendKey.length !== SEND_KEY_BYTES) throw new Error(`Send key must be ${SEND_KEY_BYTES} bytes.`);
  const raw = new Uint8Array(sendKey) as CloudBytes;
  const contentKey = await importCloudAesKey(await hkdf(raw, "monica-cloud/v1/send"));
  return { sendKey: raw, sendKeyUrl: base64UrlEncodeUnpadded(raw), contentKey };
}

export async function deriveSendPasswordHash(password: string, sendKey: CloudBytes): Promise<string> {
  if (sendKey.length !== SEND_KEY_BYTES) throw new Error(`Send key must be ${SEND_KEY_BYTES} bytes.`);
  const passwordBytes = utf8(password.normalize("NFC"));
  try {
    return base64Encode(await pbkdf2(passwordBytes, sendKey, SEND_PASSWORD_ITERATIONS));
  } finally {
    passwordBytes.fill(0);
  }
}
