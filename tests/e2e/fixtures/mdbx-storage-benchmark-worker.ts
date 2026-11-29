import { MdbxBrowserSession, type MdbxBrowserModule } from '../../../src/providers/mdbx2/browser/session';
import { MdbxBrowserBlockStore, type BrowserCommit, type BrowserFile } from '../../../src/providers/mdbx2/browser/block-store';
// @ts-expect-error Actual pinned engine packaged alongside this fixture.
import create from './engine.js';

let session: MdbxBrowserSession, module: MdbxBrowserModule;
let metrics = { readBytes: 0, readBlocks: 0, writtenBytes: 0, writtenBlocks: 0, commits: 0 };
let store: MeasuredStore;
const password = 'synthetic-storage-benchmark-password';
class MeasuredStore extends MdbxBrowserBlockStore {
  override async readBlocks(file: BrowserFile, first: number, count = 32) {
    const blocks = await super.readBlocks(file, first, count);
    metrics.readBlocks += blocks.length; metrics.readBytes += blocks.reduce((n, b) => n + b.data.length, 0); return blocks;
  }
  override async commit(plan: BrowserCommit) {
    await super.commit(plan); metrics.commits++; metrics.writtenBlocks += plan.blocks.length;
    metrics.writtenBytes += plan.blocks.reduce((n, b) => n + b.data.length, 0);
  }
}
async function rpc(method: string, params: object) {
  const result = await session.request({ protocol: 2, requestId: crypto.randomUUID(), method, params: params as Record<string, unknown> }) as any;
  if (!result.ok) throw Error(`${method}: ${result.error.code}`); return result.result;
}
const reset = () => { metrics = { readBytes: 0, readBlocks: 0, writtenBytes: 0, writtenBlocks: 0, commits: 0 }; };
async function stats() {
  const head = await store.readHead();
  return { ...metrics, catalogFiles: head.files.length, catalogBytes: head.files.reduce((n, f) => n + f.size, 0),
    memfsAllocatedBytes: head.files.reduce((n, f) => n + (module.FS.lookupPath(f.path).node.contents?.byteLength || 0), 0),
    wasmMemoryCapacity: module.HEAPU8.length, generation: head.generation };
}
async function action(op: string, data: any) {
  if (op === 'open') {
    reset(); store = new MeasuredStore(data.name); const start = performance.now();
    session = await MdbxBrowserSession.open(async options => { module = await create(options); return module; }, store);
    return { ms: performance.now() - start, ...await stats() };
  }
  if (op === 'create') {
    const refs = [];
    for (let i = 0; i < 3; i++) {
      const opened = await rpc('vault.create', { password, mode: 'sky' });
      const collectionId = crypto.randomUUID();
      await rpc('collection.create', { vaultHandle: opened.vaultHandle, collectionId, operationId: crypto.randomUUID(), title: `Synthetic ${i}` });
      refs.push({ vaultHandle: opened.vaultHandle, collectionId });
    }
    return refs;
  }
  if (op === 'unlock') {
    const start = performance.now(); reset();
    await rpc('vault.open', { source: { kind: 'vault', handle: data.vaultHandle }, credential: { method: 'password', password } });
    return { ms: performance.now() - start, ...await stats() };
  }
  if (op === 'seed') {
    const start = performance.now(); reset(); let last;
    for (let offset = data.start; offset < data.count; offset += 50) {
      const cap = await rpc('object.localCapabilities', { vaultHandle: data.vaultHandle });
      const revision = await rpc('vault.writeRevision', { vaultHandle: data.vaultHandle });
      const scope = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
      last = await rpc('object.localBatch', { vaultHandle: data.vaultHandle, operationScope: scope, localEpoch: cap.localEpoch, writeRevision: revision,
        mutations: Array.from({ length: Math.min(50, data.count - offset) }, (_, i) => ({ kind: 'upsert', collectionId: data.collectionId,
          logicalObjectId: `benchmark:${offset + i}`, objectTypeId: 'login', title: `Synthetic entry ${offset + i}`,
          payloadJson: JSON.stringify({ monica_entry_id: `benchmark:${offset + i}`, username: `synthetic-${offset + i}`, password_plain: 'synthetic benchmark secret', notes: 'synthetic'.repeat(32) }) })) });
      await rpc('object.localAcknowledge', { vaultHandle: data.vaultHandle, localEpoch: cap.localEpoch, scope, operationId: last.operationId });
      if ((offset + 50) % 1000 === 0) postMessage({ progress: `Seeded ${offset + 50} entries` });
    }
    return { ms: performance.now() - start, sampleObjectId: last?.result.items[0].objectId, ...await stats() };
  }
  if (op === 'attachments') {
    const start = performance.now(); reset(); const attachmentIds = [];
    if (data.start >= data.count) return { ms: performance.now() - start, attachmentIds, ...await stats() };
    // Keep the per-attachment64MiB boundary; totals100/500MiB use50MiB files.
    const bytes = new Uint8Array(50 * 1024 * 1024);
    for (let offset = 0; offset < bytes.length; offset += 65536) crypto.getRandomValues(bytes.subarray(offset, Math.min(bytes.length, offset + 65536)));
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
    for (let file = data.start; file < data.count; file++) {
      const begin = await rpc('attachment.upload.begin', { vaultHandle: data.vaultHandle, operationId: crypto.randomUUID(), attachmentId: crypto.randomUUID(),
        collectionId: data.collectionId, objectId: data.objectId, fileName: `synthetic-${file}.bin`, mediaType: 'application/octet-stream', sizeBytes: bytes.length, sha256, mode: 'create' });
      for (let offset = 0; offset < bytes.length; offset += 256 * 1024) {
        const chunk = bytes.subarray(offset, offset + 256 * 1024); let value = '';
        for (let i = 0; i < chunk.length; i += 8192) value += String.fromCharCode(...chunk.subarray(i, i + 8192));
        await rpc('attachment.upload.chunk', { transferId: begin.transferId, offset, dataBase64: btoa(value) });
      }
      const result = await rpc('attachment.upload.finish', { transferId: begin.transferId }); attachmentIds.push(result.attachment.attachmentId);
      // Finish retains a retry receipt until the caller explicitly releases it.
      await rpc('attachment.upload.abort', { transferId: begin.transferId });
      postMessage({ progress: `Stored ${(file + 1) * 50} MiB attachments` });
    }
    bytes.fill(0); return { ms: performance.now() - start, attachmentIds, ...await stats() };
  }
  if (op === 'hot') {
    const samples = []; reset();
    for (let i = 0; i < 15; i++) {
      const old = await rpc('object.reveal', { vaultHandle: data.vaultHandle, objectId: data.objectId });
      const start = performance.now();
      await rpc('object.upsert', { vaultHandle: data.vaultHandle, collectionId: data.collectionId, operationId: crypto.randomUUID(), logicalObjectId: `native:${data.objectId}`,
        objectTypeId: 'login', title: `Synthetic edit ${i}`, payloadJson: old.payloadJson, expectedHeadCommitId: old.headCommitId });
      samples.push(performance.now() - start);
    }
    return { samples, ...await stats() };
  }
  if (op === 'close') { await session.close(); return true; }
  if (op === 'attachments-count') {
    const page = await rpc('attachment.list', { vaultHandle: data.vaultHandle, collectionId: data.collectionId, objectId: data.objectId, pageSize: 50, cursor: null });
    return page;
  }
  throw Error('Unknown benchmark action');
}
onmessage = ({ data: { id, op, data } }) => {
  void action(op, data).then(result => postMessage({ id, result }), error => postMessage({ id, error: String(error) }));
};
