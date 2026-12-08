import { expect, test, type BrowserContext } from '@playwright/test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { launchEdgeContext } from './fixtures/edge';

for (const attempted of [false, true]) {
  test(`Bitwarden ${attempted ? 'attempted' : 'prepared'} intent and fallback identity survive unreadable reads and browser restarts`, async ({}, info) => {
    test.setTimeout(90_000);
    const bundle = await build({ entryPoints: ['tests/e2e/fixtures/bitwarden-partial-sync-harness.ts'], bundle: true,
      platform: 'browser', format: 'iife', globalName: 'syntheticPartial', write: false, alias: { crypto: resolve('scripts/stubs/node-crypto.js') } });
    let raw: Record<string, unknown>, brokenName = '', unreadable = false, loseResponse = attempted, denyProfile = false;
    let writes = 0, profileReads = 0;
    const unexpected: string[] = [];
    const userId = '11111111-2222-4333-8444-555555555555';
    const server = createServer((request, response) => {
      if (request.url === '/' || request.url === '/favicon.ico') { response.end('<title>Synthetic partial sync</title>'); return; }
      if (request.headers.authorization !== 'Bearer synthetic-token') { unexpected.push('authorization'); response.writeHead(401); response.end(); return; }
      response.setHeader('Content-Type', 'application/json');
      if (request.url === '/api/sync?excludeDomains=true') {
        response.end(JSON.stringify({ profile: { email: 'test@example.test' }, ciphers: [unreadable ? { ...raw, name: brokenName } : raw], folders: [] })); return;
      }
      if (request.url === '/api/accounts/profile') {
        profileReads++;
        if (denyProfile) { response.writeHead(503); response.end(); return; }
        response.end(JSON.stringify({ id: userId, email: 'test@example.test' })); return;
      }
      if (request.url === '/api/ciphers/remote' && request.method === 'PUT') {
        let body = ''; request.on('data', chunk => { body += chunk; });
        request.on('end', () => {
          const payload = JSON.parse(body);
          if (payload.encryptedFor !== userId) unexpected.push('encryptedFor');
          writes++; raw = { ...payload, id: 'remote', revisionDate: new Date(Date.parse('2026-12-01T00:00:00.000Z') + writes * 60000).toISOString() };
          response.end(loseResponse ? '{lost-response' : JSON.stringify(raw));
        }); return;
      }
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
      const seed = await page.evaluate(host => (window as any).syntheticPartial.setup(host), host);
      raw = seed.raw; brokenName = seed.brokenName;
      await page.evaluate(() => (window as any).syntheticPartial.sync());
      const edited = await page.evaluate(() => (window as any).syntheticPartial.edit('Local edit'));
      if (attempted) await page.evaluate(() => (window as any).syntheticPartial.sync());
      unreadable = true;
      const first = await page.evaluate(() => (window as any).syntheticPartial.sync());
      expect(first.queue).toEqual(edited.queue); expect(first.title).toBe('Local edit'); expect(first.warnings).toBeGreaterThan(0);
      expect(first.receipts).toEqual([expect.objectContaining({ stage: attempted ? 'attempted' : 'prepared' })]);
      await context!.close(); context = undefined; page = await open();
      expect(await page.evaluate(() => (window as any).syntheticPartial.reopen())).toMatchObject({ queue: first.queue, receipts: first.receipts, itemId: first.itemId });
      const again = await page.evaluate(() => (window as any).syntheticPartial.sync());
      expect(again.queue).toEqual(first.queue); expect(writes).toBe(attempted ? 1 : 0);
      unreadable = false; loseResponse = false;
      const recovered = await page.evaluate(() => (window as any).syntheticPartial.sync());
      expect(recovered).toMatchObject({ queue: [], receipts: [], title: 'Local edit', userId, conflicts: 0 });
      expect(writes).toBe(1); expect(profileReads).toBe(1);
      await context!.close(); context = undefined; page = await open();
      await page.evaluate(() => (window as any).syntheticPartial.reopen()); denyProfile = true;
      await page.evaluate(() => (window as any).syntheticPartial.edit('Second edit'));
      expect(await page.evaluate(() => (window as any).syntheticPartial.sync())).toMatchObject({ queue: [], receipts: [], title: 'Second edit', userId, conflicts: 0 });
      expect(writes).toBe(2); expect(profileReads).toBe(1); expect(unexpected).toEqual([]);
    } finally { await context?.close(); await new Promise<void>(done => server.close(() => done())); }
  });
}
