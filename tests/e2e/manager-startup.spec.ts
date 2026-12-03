import { expect, test } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';

test('manager remains usable while native Windows Hello status is delayed', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', reducedMotion: 'reduce', args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const password = 'Synthetic release startup password';
    expect(await page.evaluate(masterPassword => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword }), password)).toMatchObject({ ok: true });
    await page.addInitScript(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = ((request: { type?: string }) => {
        if (request.type === 'VAULT_HELLO_STATUS') {
          (window as any).helloStatusPending = true;
          return new Promise(() => {});
        }
        return send(request);
      }) as typeof chrome.runtime.sendMessage;
    });
    await page.reload();
    await expect.poll(() => page.evaluate(() => (window as any).helloStatusPending)).toBe(true);
    await page.getByRole('button', { name: '密码源', exact: true }).click({ timeout: 10_000 });
    await expect(page.getByText('正在检查加密密码库…', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LOCK' }))).toMatchObject({ ok: true });
    await page.reload();
    await expect(page.getByLabel('主密码', { exact: true })).toBeVisible({ timeout: 10_000 });
    await page.getByLabel('主密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '解锁', exact: true }).click();
    await expect(page.getByRole('button', { name: '密码源', exact: true })).toBeVisible({ timeout: 10_000 });
  } finally { await context.close(); }
});

for (const requestType of ['VAULT_ITEM_SNAPSHOT', 'RUNTIME_INFO', 'VAULT_STATUS']) {
test(`a failed initial ${requestType} read is never presented as an empty unlocked vault`, async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
    await page.goto(url);
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: 'Synthetic startup retained password' }))).toMatchObject({ ok: true });
    const now = new Date().toISOString();
    expect(await page.evaluate(item => chrome.runtime.sendMessage({ type: 'VAULT_UPSERT_ITEM', item }), {
      id: 'startup-retained', kind: 'login', title: 'Retained startup item', username: 'synthetic-user', password: 'synthetic-secret',
      uris: ['https://startup.example.test'], favorite: false, notes: '', createdAt: now, updatedAt: now, providerRefs: [], customFields: []
    })).toMatchObject({ ok: true });
    await page.addInitScript(requestType => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      (window as any).failStartupRead = true;
      chrome.runtime.sendMessage = ((request: { type?: string }) => {
        if (request.type === requestType && (window as any).failStartupRead) return requestType === 'VAULT_ITEM_SNAPSHOT'
          ? Promise.reject(new Error('Synthetic interrupted vault read')) : new Promise(() => {});
        return send(request);
      }) as typeof chrome.runtime.sendMessage;
    }, requestType);
    await page.reload();
    await expect(page.getByText('正在检查加密密码库…', { exact: true })).toHaveCount(0, { timeout: 20_000 });
    // The real vault still contains the item: only the UI's read failed.
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LIST_ITEMS' }))).toMatchObject({ ok: true, data: [{ id: 'startup-retained' }] });
    await expect(page.getByText('还没有保存的项目', { exact: true })).toHaveCount(0);
    await expect(page.locator('.vault-startup-error')).toContainText(requestType === 'VAULT_ITEM_SNAPSHOT'
      ? 'Synthetic interrupted vault read' : '暂时无法连接 Monica 后台');
    await expect(page.getByRole('button', { name: '创建密码库', exact: true })).toHaveCount(0);
    await page.evaluate(() => { (window as any).failStartupRead = false; });
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.getByText('Retained startup item', { exact: true }).first()).toBeVisible();
  } finally { await context.close(); }
});
}
