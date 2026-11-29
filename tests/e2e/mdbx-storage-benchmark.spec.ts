import { test, expect, chromium } from '@playwright/test';
import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launchEdgeContext, requireInstalledEdge, EDGE_EXECUTABLE } from './fixtures/edge';

test('measure real WASM 1k 10k multi-vault and aggregate100/500MiB attachments', async ({}, info) => {
  test.skip(process.env.MONICA_STORAGE_BENCHMARK !== '1', 'Explicit large synthetic storage benchmark');
  test.setTimeout(45 * 60_000);
  const resumePath = process.env.MONICA_STORAGE_BENCHMARK_RESUME;
  const resume = resumePath ? JSON.parse(await readFile(resumePath, 'utf8')) : undefined;
  const extension = resumePath ? path.join(path.dirname(resumePath), 'extension') : info.outputPath('extension');
  if (resumePath) expect(JSON.parse(await readFile(path.join(extension, 'manifest.json'), 'utf8')).name).toBe('Synthetic storage benchmark');
  await mkdir(extension, { recursive: true });
  await writeFile(path.join(extension, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Synthetic storage benchmark', version: '1.0.0',
    background: { service_worker: 'background.js' }, content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'" } }));
  await writeFile(path.join(extension, 'background.js'), 'chrome.runtime.onMessage.addListener(()=>false);');
  await writeFile(path.join(extension, 'index.html'), '<!doctype html><script src="harness.js"></script>');
  await writeFile(path.join(extension, 'harness.js'), `let worker;let pending=new Map();globalThis.probe={start(){worker=new Worker('./worker.js',{type:'module'});worker.onmessage=({data})=>{if(data.progress){console.log(data.progress);return;}const p=pending.get(data.id);pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.result);}},stop(){worker.terminate();},call(op,data){return new Promise((resolve,reject)=>{const id=crypto.randomUUID();pending.set(id,{resolve,reject});worker.postMessage({id,op,data});});}};probe.start();`);
  for (const file of ['engine.js', 'monica_mdbx2_browser.wasm']) await copyFile(path.resolve('native/mdbx2-browser/pkg', file), path.join(extension, file));
  const baselineWorker = process.env.MONICA_STORAGE_BENCHMARK_WORKER;
  if (baselineWorker) await copyFile(baselineWorker, path.join(extension, 'worker.js'));
  else await build({ entryPoints: ['tests/e2e/fixtures/mdbx-storage-benchmark-worker.ts'], outfile: path.join(extension, 'worker.js'), bundle: true, format: 'esm', target: 'chrome130', external: ['./engine.js'] });
  const options = { args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] };
  let context;
  if (resumePath) {
    const original = JSON.parse(await readFile(path.join(path.dirname(resumePath), 'profile-browser.json'), 'utf8'));
    expect(JSON.parse(await readFile(path.join(original.profile, '.monica-e2e-profile.json'), 'utf8')).kind).toBe('monica-edge-test-profile-v1');
    await requireInstalledEdge();
    context = await chromium.launchPersistentContext(original.profile, { ...options, executablePath: EDGE_EXECUTABLE, channel: 'msedge', headless: true });
  } else context = await launchEdgeContext(info.outputPath('profile'), options);
  const results: any = { status: 'running', metricsLimit: 'WASM capacity, MEMFS allocated buffers and actual IDB bytes; not full process peak RSS', stages: [], resumedFrom: resumePath, baselineWorker };
  const save = () => writeFile(info.outputPath('measurements.json'), JSON.stringify(results, null, 2));
  try {
    const background = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); await page.goto(`chrome-extension://${new URL(background.url()).host}/index.html`);
    page.on('console', message => console.log(message.text()));
    const call = (op: string, data?: object) => page.evaluate(({ op, data }) => (globalThis as any).probe.call(op, data), { op, data });
    const db = 'synthetic-storage-benchmark';
    await call('open', { name: db }); const refs = resume?.refs || await call('create'); results.refs = refs; await save();
    if (!resume) for (let i = 1; i < refs.length; i++) await call('seed', { ...refs[i], start: 0, count: 100 });
    const ref = refs[0]; let objectId = resume?.stages.find((s: any) => s.stage === '10000-entries').seed.sampleObjectId;
    let attachmentStart = 2;
    if (resume) {
      await call('unlock', ref);
      const attachments = await call('attachments-count', { ...ref, objectId });
      expect(attachments.nextCursor).toBeNull(); attachmentStart = attachments.items.length;
      results.existingAttachments = attachmentStart;
    }
    for (const stage of resume ? [500] : process.env.MONICA_STORAGE_BENCHMARK_SMALL === '1' ? [1000, 10000, 100] : [1000, 10000, 100, 500]) {
      const seed = stage >= 1000 ? await call('seed', { ...ref, start: stage === 1000 ? 0 : 1000, count: stage })
        : await call('attachments', { ...ref, objectId, start: stage === 100 ? 0 : attachmentStart, count: stage / 50 });
      if (stage >= 1000) objectId = seed.sampleObjectId;
      await call('close'); await page.evaluate(() => { (globalThis as any).probe.stop(); (globalThis as any).probe.start(); });
      const cold = await call('open', { name: db }), unlock = await call('unlock', ref), hot = await call('hot', { ...ref, objectId });
      expect(hot.samples).toHaveLength(15);
      results.stages.push({ stage: stage >= 1000 ? `${stage}-entries` : `${stage}-MiB-attachments`, seed, cold, unlock, hot });
      await save(); console.log(`Measured ${results.stages.at(-1).stage}: cold=${cold.ms.toFixed(1)}ms read=${cold.readBytes}`);
    }
    results.status = 'passed';
  } catch (error) { results.status = 'failed'; results.error = String(error); throw error; }
  finally { await context.close(); await save(); }
});
