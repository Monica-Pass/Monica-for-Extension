// Synthetic corruption of an isolated IDB only; no production entry point.
import { MdbxBrowserBlockStore, type BrowserFile } from '../../../src/providers/mdbx2/browser/block-store';
import { MdbxBrowserSession } from '../../../src/providers/mdbx2/browser/session';
// @ts-expect-error Generated pinned engine is packaged next to the worker.
import create from './engine.js';

const check = (ok: unknown, reason: string) => { if (!ok) throw Error(reason); };
export async function lazyStorageSuite() {
  const name = `synthetic-lazy-${crypto.randomUUID()}`, password = 'synthetic-lazy-password';
  const reads: string[] = [];
  class Store extends MdbxBrowserBlockStore {
    override async readBlocks(file: BrowserFile, first: number, count = 32) {
      reads.push(file.path); return super.readBlocks(file, first, count);
    }
  }
  const store = new Store(name);
  let session = await MdbxBrowserSession.open(create, store);
  const rpc = async (method: string, params: Record<string, unknown> = {}) => {
    const result = await session.request({ protocol: 2, requestId: crypto.randomUUID(), method, params }) as any;
    check(result.ok, `${method}:${result.error?.code}`); return result.result;
  };
  const refs = [];
  for (let i = 0; i < 2; i++) {
    const opened = await rpc('vault.create', { password, mode: 'sky' });
    const written = await rpc('object.upsert', { vaultHandle: opened.vaultHandle, operationId: crypto.randomUUID(),
      logicalObjectId: `lazy:${i}`, objectTypeId: 'login', title: `Synthetic ${i}`,
      payloadJson: JSON.stringify({ monica_entry_id: `lazy:${i}`, password_plain: 'synthetic' }) });
    refs.push({ vaultHandle: opened.vaultHandle, objectId: written.objectId, collectionId: written.collectionId });
  }
  const upload = await rpc('attachment.upload.begin', { ...refs[0], attachmentId: crypto.randomUUID(), operationId: crypto.randomUUID(),
    fileName: 'synthetic.bin', sizeBytes: 4, mode: 'create' });
  await rpc('attachment.upload.chunk', { transferId: upload.transferId, offset: 0, dataBase64: 'AQIDBA==' });
  const attached = await rpc('attachment.upload.finish', { transferId: upload.transferId });
  await session.close();
  const head = await store.readHead();
  const badVault = head.files.find(file => file.path === `/monica/vaults/${refs[1].vaultHandle}/vault.mdbx`)!;
  const badBlob = head.files.find(file => file.path.includes('vault.mdbx.blobs/'))!;
  const before = await store.readBlocks(badVault, 0, 1), blob = await store.readBlocks(badBlob, 0, 1);
  const put = async (file: BrowserFile, data: Uint8Array) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    try { await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('blocks', 'readwrite', { durability: 'strict' });
      tx.objectStore('blocks').put(data, [file.id, 0]); tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
    }); } finally { db.close(); }
  };
  const damaged = before[0].data.slice(); damaged[0] ^= 1; await put(badVault, damaged);
  const damagedBlob = blob[0].data.slice(); damagedBlob[0] ^= 1; await put(badBlob, damagedBlob);
  reads.length = 0;
  session = await MdbxBrowserSession.open(create, store);
  check(!reads.some(path => path.startsWith('/monica/vaults/')), 'cold start read a closed vault');
  const unlock = (ref: typeof refs[number]) => rpc('vault.open', { source: { kind: 'vault', handle: ref.vaultHandle }, credential: { method: 'password', password } });
  await unlock(refs[0]);
  check(!reads.some(path => path.includes('vault.mdbx.blobs/') || path.includes(refs[1].vaultHandle)), 'healthy unlock read unrelated bytes');
  const generation = (await store.readHead()).generation;
  for (const read of [() => unlock(refs[1]), () => rpc('attachment.read.begin', { vaultHandle: refs[0].vaultHandle, attachmentId: attached.attachment.attachmentId })]) {
    try { await read(); throw Error('corruption accepted'); } catch (error) { check((error as { code?: string }).code === 'block-integrity', 'wrong corruption failure'); }
    check((await store.readHead()).generation === generation, 'failed hydration committed');
    check((await rpc('object.reveal', { vaultHandle: refs[0].vaultHandle, objectId: refs[0].objectId })).payloadJson.includes('synthetic'), 'healthy vault unavailable');
  }
  const current = await rpc('object.reveal', { vaultHandle: refs[0].vaultHandle, objectId: refs[0].objectId });
  await rpc('object.upsert', { vaultHandle: refs[0].vaultHandle, collectionId: refs[0].collectionId, operationId: crypto.randomUUID(), expectedHeadCommitId: current.headCommitId,
    logicalObjectId: `native:${refs[0].objectId}`, objectTypeId: 'login', title: 'Healthy save', payloadJson: '{"monica_entry_id":"lazy:0","password_plain":"synthetic"}' });
  const after = await store.readHead();
  check(JSON.stringify(after.files.find(file => file.id === badVault.id)) === JSON.stringify(badVault), 'healthy save changed corrupt vault metadata');
  check(JSON.stringify(after.files.find(file => file.id === badBlob.id)) === JSON.stringify(badBlob), 'healthy save changed corrupt blob metadata');
  await put(badBlob, blob[0].data); reads.length = 0;
  const secondUpload = await rpc('attachment.upload.begin', { ...refs[0], attachmentId: crypto.randomUUID(), operationId: crypto.randomUUID(),
    fileName: 'second.bin', sizeBytes: 4, mode: 'create' });
  await rpc('attachment.upload.chunk', { transferId: secondUpload.transferId, offset: 0, dataBase64: 'BQYHCA==' });
  await rpc('attachment.upload.finish', { transferId: secondUpload.transferId });
  check(!reads.some(path => path.includes(refs[1].vaultHandle)), 'upload loaded an unrelated damaged vault');
  await session.close();
  // Repair only our injected bytes; original encrypted content is retained.
  await put(badVault, before[0].data); await put(badBlob, blob[0].data);
  let engine: any, touchUnloaded = false;
  session = await MdbxBrowserSession.open(async options => {
    engine = await create(options); const dispatch = engine._mdbx_dispatch.bind(engine);
    engine._mdbx_dispatch = () => { dispatch(); if (touchUnloaded) engine.FS.readFile(badBlob.path); };
    return engine;
  }, store);
  await unlock(refs[0]);
  const guarded = await store.readHead(); touchUnloaded = true;
  try { await rpc('host.hello'); throw Error('unexpected unloaded access accepted'); }
  catch (error) { check((error as { code?: string }).code === 'unloaded-file-access', 'wrong unloaded access error'); }
  check(JSON.stringify(await store.readHead()) === JSON.stringify(guarded), 'unexpected access changed original');
  session = await MdbxBrowserSession.open(async options => { engine = await create(options); return engine; }, store); await unlock(refs[0]); await unlock(refs[1]);
  const restored = await rpc('attachment.read.begin', { vaultHandle: refs[0].vaultHandle, attachmentId: attached.attachment.attachmentId });
  const content = await rpc('attachment.read.chunk', { readHandle: restored.readHandle, offset: 0, maxBytes: 4 });
  check(content.dataBase64 === 'AQIDBA==', 'restored blob content differs');
  await rpc('vault.lock', { vaultHandle: refs[0].vaultHandle });
  check(!engine.FS.lookupPath(badBlob.path).node.contents?.byteLength, 'locked vault retained loaded blob bytes');
  await unlock(refs[0]);
  check((await rpc('object.reveal', { vaultHandle: refs[0].vaultHandle, objectId: refs[0].objectId })).title === 'Healthy save', 'reopen after eviction lost save');
  await session.close();
  return { coldVaultReads: 0, damagedVaultIsolated: true, damagedBlobIsolated: true, healthySavePreservesDamagedFiles: true,
    unexpectedUnloadedAccessRejected: true, originalContentRecovered: true, uploadIsolation: true, evictAndReopen: true, catalogVersion: (await store.readHead()).version };
}
