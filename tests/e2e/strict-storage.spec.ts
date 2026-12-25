import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launchEdgeContext } from './fixtures/edge';

test('strict intent and native catalog writes retain the prior generation on unsupported durability and late abort', async ({}, info) => {
  const root = info.outputPath('strict-fixture');
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Synthetic strict storage', version: '1.0.0', background: { service_worker: 'background.js' } }));
  await writeFile(path.join(root, 'background.js'), 'chrome.runtime.onMessage.addListener(()=>false);');
  await writeFile(path.join(root, 'index.html'), '<!doctype html><script src="fixture.js"></script>');
  await build({ stdin: { contents: `import {IndexedDbVaultStorage} from './src/security/vault-storage';
    import {MdbxBrowserBlockStore} from './src/providers/mdbx2/browser/block-store';
    globalThis.fixture={vault:new IndexedDbVaultStorage(),blocks:new MdbxBrowserBlockStore()};`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'iife', platform: 'browser', outfile: path.join(root, 'fixture.js') });
  const profile = info.outputPath('profile');
  const options = { args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`] };
  let context = await launchEdgeContext(profile, options);
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
    const page = await context.newPage(); await page.goto(url);
    const result = await page.evaluate(async () => {
      const { vault, blocks } = (globalThis as any).fixture;
      const envelope = (ciphertext: string) => ({ version: 1, kdf: { name: 'DEVICE-KEY', keyId: '00000000-0000-4000-8000-000000000001' }, cipher: 'AES-256-GCM', iv: 'AAAAAAAAAAAAAAAA', ciphertext, updatedAt: new Date().toISOString() });
      const empty = await blocks.readHead();
      const next = { ...empty, generation: 1 };
      const originalTransaction = IDBDatabase.prototype.transaction;
      const originalPut = IDBObjectStore.prototype.put;
      const policies: string[] = [];
      let fault = '';
      IDBDatabase.prototype.transaction = function (...args: any[]): IDBTransaction {
        const tx = originalTransaction.apply(this, args as any);
        if (args[1] === 'readwrite') {
          policies.push(args[2]?.durability || 'default');
          if (fault === 'unsupported') Object.defineProperty(tx, 'durability', { value: 'default' });
        }
        return tx;
      };
      IDBObjectStore.prototype.put = function (value: any, key?: IDBValidKey): IDBRequest {
        const request = originalPut.call(this, value, key!);
        if (fault === 'abort' && (key === 'primary' || key === 'active')) {
          const tx = this.transaction;
          request.addEventListener('success', () => tx.abort());
        }
        return request;
      };
      const rejected: boolean[] = [];
      try {
        await vault.write(envelope('AAAAAAAAAAAAAAAAAAAAAAAA'));
        await blocks.commit({ previous: empty, next, blocks: [] });
        for (const mode of ['unsupported', 'abort']) {
          fault = mode;
          try { await vault.write(envelope('BBBBBBBBBBBBBBBBBBBBBBBB')); rejected.push(false); } catch { rejected.push(true); }
          try { await blocks.commit({ previous: next, next: { ...next, generation: 2 }, blocks: [] }); rejected.push(false); } catch { rejected.push(true); }
        }
        fault = '';
        return { rejected, policies, primary: (await vault.read()).ciphertext, copies: await vault.recoveryCopies(), generation: (await blocks.readHead()).generation };
      } finally { IDBDatabase.prototype.transaction = originalTransaction; IDBObjectStore.prototype.put = originalPut; }
    });
    expect(result.rejected).toEqual([true, true, true, true]);
    expect(result.policies.length).toBeGreaterThanOrEqual(6);
    expect(result.policies.every(value => value === 'strict')).toBe(true);
    expect(result.primary).toBe('AAAAAAAAAAAAAAAAAAAAAAAA'); expect(result.copies).toEqual([]); expect(result.generation).toBe(1);
    await context.close();
    context = await launchEdgeContext(profile, options);
    const reopened = await context.newPage(); await reopened.goto(url);
    expect(await reopened.evaluate(async () => {
      const { vault, blocks } = (globalThis as any).fixture;
      return { ciphertext: (await vault.read()).ciphertext, generation: (await blocks.readHead()).generation };
    })).toEqual({ ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAA', generation: 1 });
  } finally { await context.close(); }
});
