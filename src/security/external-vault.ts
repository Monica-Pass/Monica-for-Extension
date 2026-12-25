import type { VaultState } from '../core/model';
import type { EncryptedVaultBackup } from './secure-vault-service';
import { bytesToBase64 } from './encoding';
import { encryptVaultState } from './vault-crypto';
import { readDirectoryBinding, selectedDirectory, writeDirectoryBinding, type DirectoryBinding, type VaultDirectoryStatus, type WritableDirectory } from './vault-directory';

const encoder = new TextEncoder();
const interval = 15 * 60_000;
const maxFileBytes = 90 * 1024 * 1024;
class FileConflict extends Error {}
class KeyUnavailable extends Error {}

// The vault service queues operations in one worker. Serialize the complete
// file + receipt sequence across extension contexts sharing this IndexedDB.
async function withDirectoryLock<T>(operation: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return operation();
  return await navigator.locks.request('monica-vault-directory', operation);
}

async function requirePermission(handle: WritableDirectory) {
  if (await handle.queryPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new DOMException('请重新授权密码库目录。', 'NotAllowedError');
  }
}

function problemFor(error: unknown): VaultDirectoryStatus['problem'] {
  if (error instanceof FileConflict) return 'conflict';
  if (error instanceof KeyUnavailable) return 'reconnect';
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'permission';
    if (error.name === 'NotFoundError' || error.name === 'TypeMismatchError') return 'conflict';
  }
  return 'pending';
}

function wrappingParams(binding: Pick<DirectoryBinding, 'fileName' | 'kdf' | 'iv'>) {
  const additionalData = encoder.encode(JSON.stringify(['monica-external-vault-v1', binding.fileName, binding.kdf]));
  return { name: 'AES-GCM', iv: binding.iv, additionalData };
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

async function readBytes(data: File) {
  if (data.size > maxFileBytes) throw new FileConflict();
  return new Uint8Array(await data.arrayBuffer());
}

async function fileDigest(file: FileSystemFileHandle) {
  const bytes = await readBytes(await file.getFile());
  return digest(bytes);
}

async function checkedFile(directory: WritableDirectory, name: string, existing: boolean) {
  try {
    const handle = await directory.getFileHandle(name);
    if (!existing) throw new FileConflict();
    return handle;
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error;
    if (existing) throw new FileConflict();
    return directory.getFileHandle(name, { create: true });
  }
}

// createWritable stages bytes separately and publishes on close. Recheck the
// old contents under the writer lock; never replace a changed or missing file.
async function publish(
  file: FileSystemFileHandle,
  previous: string | undefined,
  bytes: Uint8Array<ArrayBuffer>,
  expected: string,
  check: () => Promise<void>,
  prepare?: () => Promise<void>
) {
  const stream = await file.createWritable({ mode: 'exclusive' } as FileSystemCreateWritableOptions);
  try {
    await stream.write(bytes);
    const current = await file.getFile();
    if (previous ? await digest(await readBytes(current)) !== previous : current.size !== 0) throw new FileConflict();
    await prepare?.();
    await check();
    // Native applications do not participate in the browser's writer lock.
    const latest = await file.getFile();
    if (latest.size !== current.size || latest.lastModified !== current.lastModified) throw new FileConflict();
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => undefined);
    throw error;
  }
  if (await fileDigest(file) !== expected) throw new FileConflict();
}

async function rotate(binding: DirectoryBinding, previous: Uint8Array<ArrayBuffer>, check: () => Promise<void>) {
  const now = Date.now();
  const latest = binding.history[0];
  if (!binding.rotating && latest) {
    if (latest.digest === binding.digest) {
      // A previous attempt archived this version but did not publish the new
      // primary. Reuse that slot even when the next retry is much later.
      const archive = await checkedFile(binding.handle, latest.name, true);
      if (await fileDigest(archive) !== latest.digest) throw new FileConflict();
      return;
    }
    if (now - latest.time < interval) return;
  }
  const oldest = binding.history.length >= 3 ? binding.history[binding.history.length - 1] : undefined;
  const name = oldest?.name ?? binding.fileName.slice(0, -5) + '.backup-' + (binding.history.length + 1) + '.json';
  const resuming = Boolean(binding.rotating);
  // Establish ownership before recording an interrupted rotation. An existing
  // empty file at a new slot must remain a conflict on every retry.
  const target = await checkedFile(binding.handle, name, resuming || Boolean(oldest));
  if (!binding.rotating) {
    if (oldest && await fileDigest(target) !== oldest.digest) throw new FileConflict();
    binding.rotating = { name, digest: binding.digest, time: now };
    await writeDirectoryBinding(binding);
  }
  // Suspension can happen after the history stream closes, before its receipt
  // commits. Accept only our exact pending bytes or the original slot contents.
  const rotation = binding.rotating;
  if (rotation.name !== name || rotation.digest !== binding.digest) throw new FileConflict();
  if (!resuming || await fileDigest(target) !== rotation.digest) {
    await publish(target, oldest?.digest, previous, rotation.digest, check);
  }
  binding.history = [rotation, ...binding.history.slice(0, 2)];
  delete binding.rotating;
  await writeDirectoryBinding(binding);
}

function status(binding: DirectoryBinding): VaultDirectoryStatus {
  return { enabled: true, name: binding.handle.name, fileName: binding.fileName, savedAt: binding.savedAt,
    problem: binding.problem ?? (binding.pending || binding.rotating ? 'pending' : undefined) };
}

export class ExternalVault {
  async configured() {
    return Boolean(await readDirectoryBinding());
  }

  disable() {
    return withDirectoryLock(() => writeDirectoryBinding());
  }

  status(revision: string): Promise<VaultDirectoryStatus> {
    return withDirectoryLock(async () => {
      const binding = await readDirectoryBinding();
      if (!binding) return { enabled: false };
      try {
        await requirePermission(binding.handle);
        const file = await checkedFile(binding.handle, binding.fileName, true);
        const actual = await fileDigest(file);
        if (actual !== binding.digest && actual !== binding.pending?.digest) throw new FileConflict();
        if (binding.problem === 'permission') delete binding.problem;
        if (binding.revision !== revision) binding.problem ??= 'pending';
      } catch (error) {
        binding.problem = problemFor(error);
      }
      return status(binding);
    });
  }

  connect(token: string, backup: EncryptedVaultBackup, portableKey: CryptoKey, vaultKey: CryptoKey, revision: string, check: () => Promise<void>) {
    return withDirectoryLock(async () => {
      const handle = await selectedDirectory(token);
      await requirePermission(handle);
      const fileName = 'Monica-' + crypto.randomUUID() + '.json';
      const params = { fileName, kdf: backup.envelope.kdf, iv: crypto.getRandomValues(new Uint8Array(12)) };
      const raw = new Uint8Array(await crypto.subtle.exportKey('raw', portableKey));
      const wrappedKey = await crypto.subtle.encrypt(wrappingParams(params), vaultKey, raw).finally(() => raw.fill(0));
      const bytes = encoder.encode(JSON.stringify(backup));
      const hash = await digest(bytes);
      const checkSelection = async () => {
        await selectedDirectory(token);
        await requirePermission(handle);
        await check();
      };
      await checkSelection();
      const file = await checkedFile(handle, fileName, false);
      await publish(file, undefined, bytes, hash, checkSelection);
      await check();
      await writeDirectoryBinding({ ...params, handle, wrappedKey, revision, savedAt: backup.exportedAt, digest: hash, history: [] }, token);
    });
  }

  flush(revision: string, vaultKey: CryptoKey, read: () => Promise<VaultState>, check: () => Promise<void>, manual = false): Promise<VaultDirectoryStatus> {
    return withDirectoryLock(async () => {
      const binding = await readDirectoryBinding();
      if (!binding) return { enabled: false };
      const upToDate = !binding.pending && !binding.rotating && binding.revision === revision && !binding.problem;
      const needsReview = binding.problem === 'conflict' || binding.problem === 'reconnect';
      if (!manual && (upToDate || needsReview)) return status(binding);
      const checkWrite = async () => {
        await requirePermission(binding.handle);
        await check();
      };
      try {
        await requirePermission(binding.handle);
        const file = await checkedFile(binding.handle, binding.fileName, true);
        const previous = await readBytes(await file.getFile());
        const actual = await digest(previous);
        // The worker can stop after close but before the IndexedDB receipt.
        if (binding.pending && actual === binding.pending.digest) Object.assign(binding, binding.pending);
        if (actual !== binding.digest) throw new FileConflict();
        delete binding.pending;
        if (binding.revision !== revision) {
          const portableKey = await unwrap(binding, vaultKey);
          await check();
          const savedAt = new Date().toISOString();
          const envelope = await encryptVaultState(await read(), portableKey, binding.kdf);
          const backup: EncryptedVaultBackup = { magic: 'MONICA_EXTENSION_BACKUP', version: 1, exportedAt: savedAt, envelope };
          const bytes = encoder.encode(JSON.stringify(backup));
          const hash = await digest(bytes);
          await checkWrite();
          await publish(file, binding.digest, bytes, hash, checkWrite, async () => {
            // Stage the primary successfully before consuming a history slot.
            await checkWrite();
            await rotate(binding, previous, checkWrite);
            binding.pending = { digest: hash, savedAt, revision };
            await writeDirectoryBinding(binding);
          });
          binding.digest = hash;
          binding.savedAt = savedAt;
          binding.revision = revision;
          delete binding.pending;
        }
        delete binding.problem;
      } catch (error) {
        binding.problem = problemFor(error);
      }
      await writeDirectoryBinding(binding);
      return status(binding);
    });
  }
}

async function unwrap(binding: DirectoryBinding, key: CryptoKey) {
  try {
    const bytes = new Uint8Array(await crypto.subtle.decrypt(wrappingParams(binding), key, binding.wrappedKey));
    try { return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt']); }
    finally { bytes.fill(0); }
  } catch {
    throw new KeyUnavailable();
  }
}
