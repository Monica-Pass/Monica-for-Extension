import { expect, test } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';

test('production bundles do not contain the removed CLI transport or opt-in', async () => {
  const root = path.resolve('dist');
  const files = (await readdir(root, { recursive: true })).filter(file => file.endsWith('.js'));
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const source = await readFile(path.join(root, file), 'utf8');
    expect(source, file).not.toContain('app.monica.cli');
    expect(source, file).not.toContain('monica.cli.integration.enabled');
    expect(source, file).not.toContain('monica.cli.operation.');
  }
});

for (const previouslyEnabled of [false, true]) {
  test(`removed CLI integration stays unavailable with legacy opt-in ${previouslyEnabled}`, async ({}, info) => {
    const extension = path.resolve('dist');
    const context = await launchTestContext(info.outputPath('profile'), {
      channel: 'chromium', headless: true, locale: 'zh-CN', viewport: { width: 1200, height: 950 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    });
    try {
      await context.addInitScript(() => {
        const calls: string[] = [];
        Object.assign(window, { removedCliCalls: calls });
        const original = chrome.runtime.connectNative.bind(chrome.runtime);
        chrome.runtime.connectNative = name => {
          if (name === 'app.monica.cli') { calls.push(name); throw new Error('Removed CLI host must not be contacted'); }
          return original(name);
        };
      });
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
      await worker.evaluate(enabled => chrome.storage.local.set({ 'monica.cli.integration.enabled': enabled }), previouslyEnabled);
      const page = await context.newPage();
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      const receipt = { id: '00000000-0000-4000-8000-000000000001', vault: 'synthetic-cli-vault', database: 'current', operation: 'password_new', created: 1 };
      await page.evaluate(value => localStorage.setItem(`monica.cli.operation.${value.id}`, JSON.stringify(value)), receipt);
      expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: 'Synthetic removal test password' }))).toMatchObject({ ok: true });
      const item = { id: 'cli-removal-local-login', kind: 'login', title: 'Retained local record', username: 'synthetic', password: 'synthetic-only', uris: [], favorite: false, notes: '', customFields: [], providerRefs: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
      expect(await page.evaluate(value => chrome.runtime.sendMessage({ type: 'VAULT_IMPORT_ITEMS', items: [value] }), item)).toMatchObject({ ok: true });
      const saved = await page.evaluate(id => chrome.runtime.sendMessage({ type: 'VAULT_GET_ITEM', itemId: id }), item.id);
      // Import stamps updatedAt; compare every stored field with that committed baseline.
      expect(saved).toMatchObject({ ok: true, data: { ...item, updatedAt: expect.any(String) } });
      await page.reload();
      for (const enabled of [previouslyEnabled, !previouslyEnabled, previouslyEnabled]) {
        await worker.evaluate(value => chrome.storage.local.set({ 'monica.cli.integration.enabled': value }), enabled);
        await page.reload();
        await expect(page.getByRole('button', { name: '查看Retained local record详情', exact: true })).toBeVisible();
        await expect(page.locator('#primary-navigation .nav-item')).toHaveCount(13);
        await expect(page.getByRole('button', { name: /CLI 内容管理/ })).toHaveCount(0);
        await page.getByRole('button', { name: '设置与备份', exact: true }).click();
        await expect(page.getByRole('switch', { name: /CLI/ })).toHaveCount(0);
        await expect(page.locator('[data-cli-management], .cli-integration-setting')).toHaveCount(0);
        expect(await page.evaluate(() => (window as unknown as { removedCliCalls: string[] }).removedCliCalls)).toEqual([]);
        expect(await page.evaluate(id => localStorage.getItem(`monica.cli.operation.${id}`), receipt.id)).toBe(JSON.stringify(receipt));
        const response = await page.evaluate(id => chrome.runtime.sendMessage({ type: 'VAULT_GET_ITEM', itemId: id }), item.id);
        expect(response).toEqual(saved);
      }
    } finally { await context.close(); }
  });
}
