import { expect, test, type BrowserContext } from '@playwright/test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { launchEdgeContext } from './fixtures/edge';

test('a rejected Bitwarden create survives repeat sync and two browser restarts without a remote-delete escape', async ({}, info) => {
  const bundle = await build({ entryPoints: ['tests/e2e/fixtures/bitwarden-conflict-harness.ts'], bundle: true,
    platform: 'browser', format: 'iife', globalName: 'syntheticConflict', write: false, alias: { crypto: resolve('scripts/stubs/node-crypto.js') } });
  let posts = 0; const unexpected: string[] = [];
  const server = createServer((request, response) => {
    if (request.url === '/' || request.url === '/favicon.ico') { response.end('<title>Synthetic conflict test</title>'); return; }
    if (request.headers.authorization !== 'Bearer synthetic-token') { unexpected.push('authorization'); response.writeHead(401); response.end(); return; }
    if (request.url === '/api/sync?excludeDomains=true') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ profile: { id: '11111111-2222-4333-8444-555555555555', email: 'test@example.test' }, ciphers: [], folders: [] })); return;
    }
    if (request.url === '/api/ciphers' && request.method === 'POST') { posts++; request.resume(); response.writeHead(422); response.end('Synthetic rejection'); return; }
    unexpected.push(`${request.method} ${request.url}`); response.writeHead(404); response.end();
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const host = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  let context: BrowserContext | undefined;
  const open = async () => {
    context = await launchEdgeContext(info.outputPath('profile'));
    const page = await context.newPage(); await page.goto(host); await page.addScriptTag({ content: bundle.outputFiles[0].text }); return page;
  };
  try {
    let page = await open();
    const first = await page.evaluate(host => (window as any).syntheticConflict.first(host), host);
    const preserved = { blocked: true, unchanged: true, retained: true, hasDeletionEvidence: false, receipt: 'attempted', queueLength: 1 };
    expect(first).toMatchObject(preserved); expect(posts).toBe(1);
    await context!.close(); context = undefined; page = await open();
    const second = await page.evaluate(() => (window as any).syntheticConflict.resume(true));
    expect(second).toMatchObject({ ...preserved, itemId: first.itemId }); expect(second.reason).toContain('结果未知');
    expect(posts).toBe(1);
    await context!.close(); context = undefined; page = await open();
    expect(await page.evaluate(() => (window as any).syntheticConflict.resume(false))).toMatchObject({ ...preserved, itemId: first.itemId });
    expect(posts).toBe(1); expect(unexpected).toEqual([]);
  } finally { await context?.close(); await new Promise<void>(done => server.close(() => done())); }
});
