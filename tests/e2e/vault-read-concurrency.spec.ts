import { expect, test, type BrowserContext } from '@playwright/test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { launchTestContext } from './fixtures/edge';
import type * as Fixture from './fixtures/vault-read-concurrency';

declare global { interface Window { concurrentVaultFixture: typeof Fixture } }

test('cold concurrent list and attachment reads retain a migrated vault across browser restart', async ({}, info) => {
  test.setTimeout(120_000);
  const fixture = await build({ entryPoints: ['tests/e2e/fixtures/vault-read-concurrency.ts'], bundle: true,
    platform: 'browser', format: 'iife', globalName: 'concurrentVaultFixture', write: false,
    alias: { crypto: resolve('scripts/stubs/node-crypto.js') } });
  const profile = info.outputPath('profile'), options = { channel: 'chromium', headless: true };
  let context: BrowserContext = await launchTestContext(profile, options);
  const open = async () => {
    await context.route('https://concurrent-vault.example.test/**', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><title>Synthetic concurrent reads</title>'
    }));
    const page = await context.newPage(); await page.goto('https://concurrent-vault.example.test/');
    await page.addScriptTag({ content: fixture.outputFiles[0].text }); return page;
  };
  const expectedItems = Array.from({ length: 100 }, (_, i) => ({ id: `retained-${i}`, password: `synthetic-${i}` }));
  const expectedContent = Buffer.from('Synthetic retained attachment 📦').toString('base64');
  try {
    let page = await open();
    const original = await page.evaluate(() => window.concurrentVaultFixture.seedLegacy());
    for (let restart = 0; restart < 2; restart++) {
      const migrated = await page.evaluate(() => window.concurrentVaultFixture.unlock());
      expect(migrated.version).toBe(2); expect(migrated.recovery).toContain(original);
      for (let round = 0; round < 20; round++) {
        const result = await page.evaluate(first => window.concurrentVaultFixture.readCold(first), round % 2 === 0);
        expect(result.errors).toEqual([]);
        expect(result.unchanged).toBe(true);
        expect(result.items).toEqual(expectedItems);
        expect(result.contents).toEqual([expectedContent, expectedContent]);
      }
      expect(await page.evaluate(() => window.concurrentVaultFixture.lockedReads())).toEqual(['rejected', 'rejected']);
      if (restart === 0) {
        await context.close(); context = await launchTestContext(profile, options); page = await open();
      }
    }
  } finally { await context.close(); }
});
