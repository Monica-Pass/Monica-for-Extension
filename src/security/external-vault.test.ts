import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyVaultState, createLoginItem } from '../core/model';
import { ExternalVault } from './external-vault';
import { decryptVaultState, deriveVaultKey, encryptVaultState } from './vault-crypto';
import { readDirectoryBinding, selectedDirectory, writeDirectoryBinding, type DirectoryBinding, type WritableDirectory } from './vault-directory';

vi.mock('./vault-directory', () => ({
  readDirectoryBinding: vi.fn(), selectedDirectory: vi.fn(), writeDirectoryBinding: vi.fn()
}));

class MemoryFile {
  text = '';
  modified = 1;
  onWrite?: () => void;
  beforeClose?: () => void;
  afterClose?: () => void;
  abort = vi.fn(async () => {});

  async getFile() {
    return new File([this.text], 'synthetic.json', { lastModified: this.modified });
  }

  async createWritable(options: { mode: string }) {
    expect(options.mode).toBe('exclusive');
    let staged = '';
    return {
      write: async (bytes: Uint8Array) => {
        staged = new TextDecoder().decode(bytes);
        this.onWrite?.();
      },
      close: async () => {
        this.beforeClose?.();
        this.text = staged;
        this.modified++;
        this.afterClose?.();
      },
      abort: this.abort
    };
  }
}

const check = async () => {};
const nextInterval = () => vi.setSystemTime(Date.now() + 15 * 60_000);
const interrupted = () => { throw new DOMException('Interrupted', 'OperationError'); };

async function fixture() {
  const files = new Map<string, MemoryFile>();
  const folder = {
    name: 'synthetic',
    queryPermission: vi.fn(async (): Promise<PermissionState> => 'granted'),
    getFileHandle: async (name: string, options?: { create: boolean }) => {
      if (!files.has(name) && options?.create) files.set(name, new MemoryFile());
      if (!files.has(name)) throw new DOMException('Missing', 'NotFoundError');
      return files.get(name)!;
    }
  };
  const handle = folder as unknown as WritableDirectory;
  let binding: DirectoryBinding | undefined;
  const copy = (value?: DirectoryBinding) => value && { ...structuredClone({ ...value, handle: undefined }), handle };
  vi.mocked(selectedDirectory).mockResolvedValue(handle);
  vi.mocked(readDirectoryBinding).mockImplementation(async () => copy(binding));
  vi.mocked(writeDirectoryBinding).mockImplementation(async value => { binding = copy(value); });

  const vault = new ExternalVault();
  const vaultKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const portable = await deriveVaultKey('synthetic backup password', {
    name: 'PBKDF2-SHA256', iterations: 100_000, salt: 'AAECAwQFBgcICQoLDA0ODw=='
  });
  const state = createEmptyVaultState();
  const envelope = await encryptVaultState(state, portable.key, portable.kdf);
  const connect = () => vault.connect('selection', {
    magic: 'MONICA_EXTENSION_BACKUP', version: 1, exportedAt: state.updatedAt, envelope
  }, portable.key, vaultKey, 'initial', check);
  await connect();
  const name = binding!.fileName;
  const archive = (slot: number) => name.slice(0, -5) + '.backup-' + slot + '.json';
  const primary = files.get(name)!;
  const read = vi.fn(async () => state);
  const save = (revision: string, manual = false) => vault.flush(revision, vaultKey, read, check, manual);
  return { vault, vaultKey, portable, state, read, connect, folder, files, primary, name, archive, save };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  let tail: Promise<unknown> = Promise.resolve();
  vi.stubGlobal('navigator', { locks: {
    request(_name: string, operation: () => Promise<unknown>) {
      tail = tail.then(operation, operation);
      return tail;
    }
  } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('external encrypted vault', () => {
  it('publishes portable ciphertext and keeps three distinct historical versions at most once per interval', async () => {
    const { files, primary, archive, save, state, portable } = await fixture();
    const original = primary.text;
    const item = createLoginItem({ title: 'Synthetic', password: 'Synthetic item password' });
    state.items.push(item);
    expect((await save('one')).problem).toBeUndefined();
    expect(primary.text).not.toContain(item.password);
    const reopened = await decryptVaultState(JSON.parse(primary.text).envelope, portable.key);
    expect(reopened.items[0].id).toBe(state.items[0].id);
    await save('same interval');
    expect(files.get(archive(1))?.text).toBe(original);
    expect(files.size).toBe(2);
    for (const slot of [2, 3, 1]) {
      nextInterval();
      const previous = primary.text;
      expect((await save('revision-' + slot)).problem).toBeUndefined();
      expect(files.get(archive(slot))?.text).toBe(previous);
    }
    expect(files.size).toBe(4);
    expect((await readDirectoryBinding())?.history.map(row => row.name)).toEqual([archive(1), archive(3), archive(2)]);
  });

  it('never claims an existing empty history file on a manual retry', async () => {
    const { files, primary, archive, save } = await fixture();
    const original = primary.text;
    const foreign = new MemoryFile();
    files.set(archive(1), foreign);
    expect((await save('one')).problem).toBe('conflict');
    expect((await save('one', true)).problem).toBe('conflict');
    expect(foreign.text).toBe('');
    expect(primary.text).toBe(original);
    expect((await readDirectoryBinding())?.rotating).toBeUndefined();
  });

  it('stops on a modified or missing oldest slot and preserves the primary', async () => {
    const { files, primary, archive, save } = await fixture();
    for (const revision of ['one', 'two', 'three']) {
      await save(revision);
      nextInterval();
    }
    const original = primary.text;
    const oldest = files.get(archive(1))!;
    oldest.text = 'edited outside';
    expect((await save('four')).problem).toBe('conflict');
    expect(oldest.text).toBe('edited outside');
    files.delete(archive(1));
    expect((await save('four', true)).problem).toBe('conflict');
    expect(files.has(archive(1))).toBe(false);
    expect(primary.text).toBe(original);
  });

  it('reconciles interrupted history and primary closes by exact ciphertext after restart', async () => {
    const { files, primary, archive, save, vaultKey, read } = await fixture();
    const original = primary.text;
    const open = files.set.bind(files);
    vi.spyOn(files, 'set').mockImplementation((name, file) => {
      file.afterClose = interrupted;
      return open(name, file);
    });
    expect((await save('one')).problem).toBe('pending');
    expect(files.get(archive(1))?.text).toBe(original);
    expect(primary.text).toBe(original);
    primary.afterClose = interrupted;
    expect((await save('one')).problem).toBe('pending');
    const published = primary.text;
    expect(published).not.toBe(original);
    read.mockClear();
    expect((await new ExternalVault().flush('one', vaultKey, read, check)).problem).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
    expect(primary.text).toBe(published);
    expect((await readDirectoryBinding())?.pending).toBeUndefined();
    expect(files.size).toBe(2);
  });

  it('does not evict history for repeated failed primary closes across intervals', async () => {
    const { files, primary, archive, save } = await fixture();
    const original = primary.text;
    primary.beforeClose = interrupted;
    for (let attempt = 0; attempt < 4; attempt++) {
      expect((await save('one')).problem).toBe('pending');
      nextInterval();
    }
    primary.beforeClose = undefined;
    expect((await save('two')).problem).toBeUndefined();
    expect(files.size).toBe(2);
    expect(files.get(archive(1))?.text).toBe(original);
    expect(primary.text).not.toBe(original);
  });

  it('aborts on permission loss or lock while staging, then retries after access returns', async () => {
    const { folder, primary, save, vault, read, vaultKey } = await fixture();
    const original = primary.text;
    folder.queryPermission.mockRejectedValueOnce(new DOMException('Unavailable', 'SecurityError'));
    expect((await vault.status('initial')).problem).toBe('permission');
    primary.onWrite = () => folder.queryPermission.mockResolvedValue('denied');
    expect((await save('one')).problem).toBe('permission');
    expect(primary.text).toBe(original);
    folder.queryPermission.mockResolvedValue('granted');
    let locked = false;
    primary.onWrite = () => { locked = true; };
    const guard = async () => { if (locked) throw new Error('locked'); };
    expect((await vault.flush('one', vaultKey, read, guard)).problem).toBe('pending');
    expect(primary.abort).toHaveBeenCalledTimes(2);
    expect(primary.text).toBe(original);
    primary.onWrite = undefined;
    expect((await save('one')).problem).toBeUndefined();
    expect(primary.text).not.toBe(original);
  });

  it('requires reconnect after a vault key change without reading plaintext or replacing files', async () => {
    const { primary, vault, read, files } = await fixture();
    const original = primary.text;
    const otherKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    expect((await vault.flush('one', otherKey, read, check)).problem).toBe('reconnect');
    expect(read).not.toHaveBeenCalled();
    expect(primary.text).toBe(original);
    expect(files.size).toBe(1);
  });

  it('refuses an external edit while staging and reports a missing primary on refresh', async () => {
    const { primary, save, vault, files, name } = await fixture();
    primary.onWrite = () => { primary.text = 'external edit'; };
    expect((await save('one')).problem).toBe('conflict');
    expect(primary.text).toBe('external edit');
    expect(files.size).toBe(1);
    files.delete(name);
    expect((await vault.status('one')).problem).toBe('conflict');
    expect((await save('one', true)).problem).toBe('conflict');
    expect(files.size).toBe(0);
  });

  it('serializes writers across instances and cannot resurrect a disabled directory', async () => {
    const { vault, save, vaultKey, read, files } = await fixture();
    const other = new ExternalVault();
    expect(await vault.configured()).toBe(true);
    const [first, second] = await Promise.all([save('one'), other.flush('two', vaultKey, read, check), other.disable()]);
    expect([first.problem, second.problem]).toEqual([undefined, undefined]);
    expect(await vault.configured()).toBe(false);
    expect(await save('three')).toEqual({ enabled: false });
    expect(files.size).toBe(2);
  });

  it('rejects a superseded directory selection before publishing or switching bindings', async () => {
    const { connect, files, name } = await fixture();
    const open = files.set.bind(files);
    vi.spyOn(files, 'set').mockImplementation((fileName, file) => {
      file.onWrite = () => vi.mocked(selectedDirectory).mockRejectedValue(new Error('selection expired'));
      return open(fileName, file);
    });
    await expect(connect()).rejects.toThrow('selection expired');
    expect((await readDirectoryBinding())?.fileName).toBe(name);
    expect([...files.values()].filter(file => file.text)).toHaveLength(1);
  });
});
