import { base64ToBytes } from './encoding';
import type { Argon2idVaultKdfParameters, Pbkdf2VaultKdfParameters, VaultKdfParameters } from './vault-crypto';

const MAX_PBKDF2_ITERATIONS = 10_000_000;
const MAX_ARGON2_ITERATIONS = 6;
const MAX_ARGON2_MEMORY_KIB = 128 * 1024;
const MAX_ARGON2_PARALLELISM = 4;
const MAX_ARGON2_WORK_KIB = 384 * 1024;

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

export function decodeKdfSalt(value: unknown): Uint8Array {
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
