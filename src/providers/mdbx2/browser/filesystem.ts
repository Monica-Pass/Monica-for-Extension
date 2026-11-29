import { blockHash, emptyBrowserHead, MDBX_BROWSER_BLOCK_BYTES as BLOCK, MDBX_BROWSER_MAX_BYTES as MAX_BYTES, MDBX_BROWSER_ROOT as ROOT, MdbxBrowserBlockStore, parseBrowserHead, storageFailure, validateBrowserPath, type BrowserBlock, type BrowserCommit, type BrowserDirectory, type BrowserFile, type BrowserHead } from './block-store';

type FsOperations = Record<string, (...args: unknown[]) => unknown>;
export interface FsNode { id: number; mode: number; usedBytes?: number; contents?: Uint8Array | null; stream_ops?: FsOperations }
export interface FsStream { node: FsNode; position: number; flags: number; fd: number }
export interface FsStat { size: number; mode: number; mtime: Date }
export interface BrowserFs {
  readdir(path: string): string[];
  lstat(path: string): FsStat;
  lookupPath(path: string): { node: FsNode };
  getPath(node: FsNode): string;
  isDir(mode: number): boolean;
  isFile(mode: number): boolean;
  mkdirTree(path: string): void;
  chmod(path: string, mode: number): void;
  utime(path: string, atime: number, mtime: number): void;
  truncate(path: string, size: number): void;
  writeFile(path: string, bytes: Uint8Array): void;
  open(path: string, flags: string): FsStream;
  close(stream: FsStream): void;
  read(stream: FsStream, bytes: Uint8Array, offset: number, length: number, position: number): number;
  write(stream: FsStream, bytes: Uint8Array, offset: number, length: number, position?: number, canOwn?: boolean): number;
  msync(stream: FsStream, bytes: Uint8Array, offset: number, length: number, flags: number): number;
  doSetAttr(stream: FsStream | null, node: FsNode, attributes: { size?: number; [key: string]: unknown }, ...rest: unknown[]): void;
  createNode(parent: FsNode | null, name: string, mode: number, dev: number): FsNode;
  destroyNode(node: FsNode): void;
  rename(from: string, to: string): void;
  unlink(path: string): void;
}

const VAULT_FILE = /^\/monica\/vaults\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\//;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
// These operations only use vault metadata/journals, never external blob bytes.
// Unknown/new operations conservatively hydrate their vault (or all vaults).
const METADATA_METHODS = new Set([
  'vault.open', 'vault.inspect', 'vault.status', 'vault.writeRevision', 'vault.diagnostics', 'vault.tiga', 'vault.lock',
  'collection.list', 'collection.create', 'collection.rename', 'collection.move', 'collection.delete', 'collection.restore',
  'object.list', 'object.reveal', 'object.upsert', 'object.restore', 'object.restoreBatch', 'object.delete', 'object.batch',
  'object.localBatch', 'object.localQuery', 'object.localStop', 'object.localCapabilities', 'object.localAcknowledge',
  'object.operation.status', 'object.operation.resolve', 'history.list', 'history.diff',
  'snapshot.list', 'snapshot.structure', 'conflict.list', 'conflict.review', 'conflict.resolveReviewed', 'attachment.list', 'attachment.delete',
  'attachment.upload.begin', 'content.metadata.list', 'content.metadata.read', 'content.attachments.list', 'content.write.anchor'
]);
const MEMORY_METHODS = new Set(['host.hello', 'vault.create', 'attachment.upload.chunk', 'attachment.upload.abort',
  'attachment.read.chunk', 'attachment.read.release', 'content.write.chunk', 'content.write.abort',
  'vault.export.read', 'vault.export.release']);

/** Tracks MEMFS writes, mapped writes and truncation. Renames retain their file
 * identity: only catalog paths change. Reads do not serialize or rewrite files. */
export class MdbxBrowserFilesystem {
  private head: BrowserHead = emptyBrowserHead();
  private readonly ids = new Map<number, string>();
  private readonly dirty = new Map<number, Set<number>>();
  private readonly deferred = new Map<number, { file: BrowserFile; node: FsNode; operations: FsOperations }>();
  private readonly metadataDirty = new Set<number>();
  private readonly nodes = new Map<string, FsNode>();
  private treeDirty = true;
  private restoring = false;
  private unsafeAccess = false;
  private store?: MdbxBrowserBlockStore;
  private installed = false;
  constructor(private readonly fs: BrowserFs) {}

  async restore(store: MdbxBrowserBlockStore): Promise<void> {
    if (this.installed) storageFailure('already-restored');
    this.head = await store.readHead();
    this.store = store;
    this.fs.mkdirTree(ROOT);
    for (const directory of [...this.head.directories].sort((a, b) => a.path.length - b.path.length)) this.fs.mkdirTree(directory.path);
    for (const file of this.head.files) {
      this.fs.writeFile(file.path, new Uint8Array());
      const node = this.fs.lookupPath(file.path).node;
      this.ids.set(node.id, file.id);
      if (VAULT_FILE.test(file.path)) {
        if (!node.stream_ops || node.usedBytes !== 0) storageFailure('filesystem-incompatible');
        const operations = node.stream_ops;
        // MEMFS stat/exists/readdir see the original file; no zero-filled body is
        // allocated. Any unplanned access fails the session before persistence.
        node.usedBytes = file.size;
        node.stream_ops = Object.fromEntries(Object.keys(operations).map(key => [key, () => this.unloadedAccess()]));
        this.deferred.set(node.id, { file, node, operations });
        this.fs.chmod(file.path, file.mode & 0o777);
        this.fs.utime(file.path, file.mtime, file.mtime);
        continue;
      }
      this.fs.truncate(file.path, file.size);
      const stream = this.fs.open(file.path, 'r+');
      try {
        for (let first = 0; first < file.hashes.length; first += 32) {
          const blocks = await store.readBlocks(file, first);
          for (const block of blocks) {
            try {
              if (this.fs.write(stream, block.data, 0, block.data.length, block.index * BLOCK, false) !== block.data.length) storageFailure('restore-short-write');
            } finally { block.data.fill(0); }
          }
        }
      } finally { this.fs.close(stream); }
      this.ids.set(this.fs.lookupPath(file.path).node.id, file.id);
      this.fs.chmod(file.path, file.mode & 0o777);
      this.fs.utime(file.path, file.mtime, file.mtime);
    }
    // Creating children changes parent timestamps; restore directory metadata last.
    for (const directory of this.head.directories) { this.fs.chmod(directory.path, directory.mode & 0o777); this.fs.utime(directory.path, directory.mtime, directory.mtime); }
    this.install();
    this.indexNodes();
    this.treeDirty = false;
  }

  private unloadedAccess(): never { this.unsafeAccess = true; storageFailure('unloaded-file-access'); }
  assertSafe(): void { if (this.unsafeAccess) storageFailure('unloaded-file-access'); }

  evictLockedVault(handle: unknown): void {
    if (typeof handle !== 'string' || !UUID.test(handle)) storageFailure('invalid-vault-handle');
    const prefix = `${ROOT}/vaults/${handle}/`;
    for (const file of this.head.files) {
      if (!file.path.startsWith(prefix)) continue;
      const node = this.nodes.get(file.path)!;
      if (this.deferred.has(node.id)) continue;
      const operations = node.stream_ops;
      if (!operations) storageFailure('filesystem-incompatible');
      node.contents?.fill(0); node.contents = null; node.usedBytes = file.size;
      node.stream_ops = Object.fromEntries(Object.keys(operations).map(key => [key, () => this.unloadedAccess()]));
      this.deferred.set(node.id, { file, node, operations });
    }
  }

  /** Hydration is read-only and precedes dispatch. A failed block check never
   * executes the request or publishes a partly restored file. */
  async loadForRequest(method: string, params: Record<string, unknown>): Promise<void> {
    if (MEMORY_METHODS.has(method)) return;
    const source = params.source && typeof params.source === 'object' ? params.source as Record<string, unknown> : undefined;
    const handle = params.vaultHandle ?? (source?.kind === 'vault' ? source.handle : undefined);
    const prefix = typeof handle === 'string' && UUID.test(handle) ? `${ROOT}/vaults/${handle}/` : undefined;
    if ((method === 'vault.open' || method === 'vault.inspect') && source?.kind === 'file') return;
    const metadataOnly = !!prefix && METADATA_METHODS.has(method);
    this.restoring = true;
    try {
      for (const [id, entry] of this.deferred) {
        const { file, node, operations } = entry;
        if (prefix && !file.path.startsWith(prefix) || metadataOnly && file.path.startsWith(`${prefix}vault.mdbx.blobs/`)) continue;
        // Restore the pinned MEMFS operations only while we own the request queue.
        node.stream_ops = operations; node.usedBytes = 0;
        this.deferred.delete(id);
        try {
          this.fs.truncate(file.path, file.size);
          const stream = this.fs.open(file.path, 'r+');
          try {
            for (let first = 0; first < file.hashes.length; first += 32) {
              const blocks = await this.store!.readBlocks(file, first);
              try {
                for (const block of blocks) if (this.fs.write(stream, block.data, 0, block.data.length, block.index * BLOCK, false) !== block.data.length) storageFailure('restore-short-write');
              } finally { for (const block of blocks) block.data.fill(0); }
            }
          } finally { this.fs.close(stream); }
          this.fs.chmod(file.path, file.mode & 0o777);
          this.fs.utime(file.path, file.mtime, file.mtime);
        } catch (error) {
          // No native dispatch has occurred. Remove the partial bytes and keep
          // this file guarded so an unrelated healthy vault remains usable.
          node.contents?.fill(0); node.contents = null; node.usedBytes = file.size;
          this.fs.chmod(file.path, file.mode & 0o777);
          this.fs.utime(file.path, file.mtime, file.mtime);
          node.stream_ops = Object.fromEntries(Object.keys(operations).map(key => [key, () => this.unloadedAccess()]));
          this.deferred.set(id, entry);
          throw error;
        }
      }
    } finally { this.restoring = false; }
  }

  private mark(node: FsNode, start: number, length: number): void {
    if (this.restoring) return;
    if (!this.fs.isFile(node.mode)) return;
    const path = this.fs.getPath(node);
    if (!path.startsWith(`${ROOT}/`)) return;
    validateBrowserPath(path);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length < 0 || start + length > MAX_BYTES) storageFailure('write-range');
    if (!length) return;
    const blocks = this.dirty.get(node.id) || new Set<number>();
    for (let index = Math.floor(start / BLOCK); index <= Math.floor((start + length - 1) / BLOCK); index++) blocks.add(index);
    this.dirty.set(node.id, blocks);
  }

  private install(): void {
    const fs = this.fs;
    if (typeof fs.write !== 'function' || typeof fs.msync !== 'function' || typeof fs.doSetAttr !== 'function') storageFailure('filesystem-incompatible');
    const write = fs.write.bind(fs), msync = fs.msync.bind(fs), setattr = fs.doSetAttr.bind(fs);
    fs.write = (stream, bytes, offset, length, position, canOwn) => {
      const written = write(stream, bytes, offset, length, position, canOwn);
      this.mark(stream.node, position === undefined ? stream.position - written : position, written);
      return written;
    };
    fs.msync = (stream, bytes, offset, length, flags) => {
      const result = msync(stream, bytes, offset, length, flags);
      if (result === 0) this.mark(stream.node, offset, length);
      return result;
    };
    fs.doSetAttr = (stream, node, attributes, ...rest) => {
      if (this.deferred.has(node.id)) this.unloadedAccess();
      const oldSize = node.usedBytes;
      setattr(stream, node, attributes, ...rest);
      const path = this.fs.getPath(node);
      if (!this.restoring && (path === ROOT || path.startsWith(`${ROOT}/`))) this.metadataDirty.add(node.id);
      if (attributes.size !== undefined && oldSize !== undefined) this.mark(node, Math.min(oldSize, attributes.size), Math.abs(oldSize - attributes.size));
    };
    const create = fs.createNode.bind(fs), destroy = fs.destroyNode.bind(fs), rename = fs.rename.bind(fs), unlink = fs.unlink.bind(fs), utime = fs.utime.bind(fs);
    // The pinned Emscripten utime calls node_ops.setattr directly, bypassing
    // doSetAttr. Track it explicitly, including directory/root timestamps.
    fs.utime = (path, atime, mtime) => {
      const node = fs.lookupPath(path).node;
      if (this.deferred.has(node.id)) this.unloadedAccess();
      utime(path, atime, mtime);
      const resolved = fs.getPath(node);
      if (!this.restoring && (resolved === ROOT || resolved.startsWith(`${ROOT}/`))) this.metadataDirty.add(node.id);
    };
    fs.createNode = (...args) => { const node = create(...args); if (!this.restoring && fs.getPath(node).startsWith(`${ROOT}/`)) this.treeDirty = true; return node; };
    fs.destroyNode = node => { if (this.deferred.has(node.id)) this.unloadedAccess(); if (fs.getPath(node).startsWith(`${ROOT}/`)) this.treeDirty = true; destroy(node); };
    const guardPath = (path: string) => {
      try { path = fs.getPath(fs.lookupPath(path).node); } catch { /* New rename destinations need not exist. */ }
      for (const { file } of this.deferred.values()) if (file.path === path || file.path.startsWith(`${path}/`)) this.unloadedAccess();
    };
    fs.rename = (from, to) => { guardPath(from); guardPath(to); rename(from, to); this.treeDirty = true; };
    fs.unlink = path => { guardPath(path); unlink(path); this.treeDirty = true; };
    this.installed = true;
  }

  async prepare(): Promise<BrowserCommit | null> {
    if (!this.installed) storageFailure('not-restored');
    this.assertSafe();
    if (!this.treeDirty && !this.dirty.size && !this.metadataDirty.size) return null;
    const directories: BrowserDirectory[] = [], pending: { file: BrowserFile; node: FsNode }[] = [];
    const before = new Map(this.head.files.map(file => [file.id, file]));
    let total = 0, count = 0;
    const walk = (path: string, depth: number) => {
      if (++count > 100_000 || depth > 30) storageFailure('filesystem-limit');
      validateBrowserPath(path);
      const stat = this.fs.lstat(path), node = this.fs.lookupPath(path).node;
      const base = { path, mode: stat.mode, mtime: stat.mtime.getTime() };
      if (this.fs.isDir(stat.mode)) {
        directories.push(base);
        for (const name of this.fs.readdir(path)) if (name !== '.' && name !== '..') walk(`${path}/${name}`, depth + 1);
      } else if (this.fs.isFile(stat.mode)) {
        if (!Number.isSafeInteger(stat.size) || stat.size < 0 || (total += stat.size) > MAX_BYTES) storageFailure('filesystem-limit');
        const id = this.ids.get(node.id) || crypto.randomUUID(); this.ids.set(node.id, id);
        const old = before.get(id);
        const unchanged = old && !this.dirty.has(node.id) && old.size === stat.size && old.path === path && old.mode === stat.mode && old.mtime === base.mtime;
        pending.push({ node, file: unchanged ? old : { ...base, id, size: stat.size, hashes: old?.hashes.slice(0, Math.ceil(stat.size / BLOCK)) || [] } });
      } else storageFailure('filesystem-node-unsupported');
    };
    if (this.treeDirty) walk(ROOT, 0);
    else {
      for (const directory of this.head.directories) {
        const node = this.nodes.get(directory.path)!;
        const stat = this.metadataDirty.has(node.id) ? this.fs.lstat(directory.path) : undefined;
        directories.push(stat ? { path: directory.path, mode: stat.mode, mtime: stat.mtime.getTime() } : directory);
      }
      for (const file of this.head.files) {
        const node = this.nodes.get(file.path)!;
        if (this.dirty.has(node.id) || this.metadataDirty.has(node.id)) walk(file.path, 1);
        else pending.push({ file, node });
      }
    }
    const blocks: BrowserBlock[] = [];
    for (const { file, node } of pending) {
      const old = before.get(file.id), dirty = new Set(this.dirty.get(node.id));
      const length = Math.ceil(file.size / BLOCK);
      if (!old) for (let index = 0; index < length; index++) dirty.add(index);
      else if (old.size !== file.size && length) dirty.add(Math.floor(Math.min(old.size, file.size - 1) / BLOCK));
      for (let index = file.hashes.length; index < length; index++) dirty.add(index);
      if (!dirty.size) continue;
      const stream = this.fs.open(file.path, 'r');
      try {
        for (const index of [...dirty].sort((a, b) => a - b)) {
          if (index >= length) continue;
          const size = Math.min(BLOCK, file.size - index * BLOCK), data = new Uint8Array(size);
          if (this.fs.read(stream, data, 0, size, index * BLOCK) !== size) storageFailure('snapshot-short-read');
          const hash = await blockHash(data); file.hashes[index] = hash;
          if (hash !== old?.hashes[index]) blocks.push({ id: file.id, index, data }); else data.fill(0);
        }
      } finally { this.fs.close(stream); }
    }
    const compare = (a: BrowserDirectory, b: BrowserDirectory) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
    const next = parseBrowserHead({ version: 1, generation: this.head.generation + 1, directories: directories.sort(compare), files: pending.map(item => item.file).sort(compare) });
    if (!blocks.length && JSON.stringify({ ...next, generation: this.head.generation }) === JSON.stringify(this.head)) {
      if (this.treeDirty) this.indexNodes();
      this.clearChanges(); return null;
    }
    return { previous: this.head, next, blocks };
  }

  accept(plan: BrowserCommit): void {
    if (plan.previous !== this.head || plan.next.generation !== this.head.generation + 1) storageFailure('generation-conflict');
    this.head = plan.next;
    if (this.treeDirty) this.indexNodes();
    this.clearChanges();
    for (const block of plan.blocks) block.data.fill(0);
  }

  private clearChanges(): void { this.dirty.clear(); this.metadataDirty.clear(); this.treeDirty = false; }
  private indexNodes(): void {
    this.nodes.clear();
    for (const entry of [...this.head.directories, ...this.head.files]) this.nodes.set(entry.path, this.fs.lookupPath(entry.path).node);
  }
}
