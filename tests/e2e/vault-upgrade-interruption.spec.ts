import { expect, test, type BrowserContext } from '@playwright/test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { launchTestContext } from './fixtures/edge';

test('closing the browser after staging leaves the legacy ciphertext recoverable on a cold upgrade', async ({}, info) => {
  const fixture = await build({ entryPoints: ['tests/e2e/fixtures/interrupted-vault-upgrade.ts'], bundle: true,
    platform: 'browser', format: 'iife', globalName: 'upgradeFixture', write: false,
    alias: { crypto: resolve('scripts/stubs/node-crypto.js') } });
  const profile = info.outputPath('profile');
  const options = { channel: 'chromium', headless: true };
  let context: BrowserContext = await launchTestContext(profile, options);
  const open = async () => {
    await context.route('https://upgrade.example.test/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Synthetic interrupted upgrade</title>' }));
    const page = await context.newPage();
    await page.goto('https://upgrade.example.test/');
    await page.addScriptTag({ content: fixture.outputFiles[0].text });
    return page;
  };
  try {
    let page = await open();
    const original = await page.evaluate(() => (window as any).upgradeFixture.seed());
    await page.evaluate(() => { void (window as any).upgradeFixture.pauseBeforeActivation(); });
    await expect.poll(() => page.evaluate(() => (window as any).upgradeFixture.staged)).toBe(true);
    expect(await page.evaluate(() => (window as any).upgradeFixture.head())).toBe(original);
    await context.close();
    context = await launchTestContext(profile, options);
    page = await open();
    expect(await page.evaluate(() => (window as any).upgradeFixture.head())).toBe(original);
    const reopened = await page.evaluate(() => (window as any).upgradeFixture.reopen());
    expect(reopened.items).toEqual(Array.from({ length: 70 }, (_, i) => ({ id: `retained-${i}`, password: `synthetic-secret-${i}` })));
    expect(reopened.headVersion).toBe(2);
    expect(reopened.recoveryEnvelopes).toContain(original);
  } finally { await context.close(); }
});
