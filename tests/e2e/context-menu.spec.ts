import { expect, test } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';

test('context menu supports pointer and keyboard, stays in bounds, and discards a late secret after relocking', async ({}, info) => {
  test.setTimeout(120000);
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', reducedMotion: 'no-preference', viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const send = (request: object) => page.evaluate(input => chrome.runtime.sendMessage(input), request);
    const masterPassword = 'Synthetic context menu password';
    expect(await send({ type: 'VAULT_SETUP', masterPassword })).toMatchObject({ ok: true });
    const item = { id: 'menu-login', kind: 'login', title: 'Menu example', username: 'menu@example.test', password: 'synthetic-context-secret', uris: ['https://menu.example.test'], notes: '', favorite: false, providerRefs: [], customFields: [], createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z' };
    expect(await send({ type: 'VAULT_UPSERT_ITEM', item })).toMatchObject({ ok: true });
    const originalItems = (await send({ type: 'VAULT_LIST_ITEMS' })).data;
    await page.reload();
    const row = page.locator('[data-item-id="menu-login"]');
    const more = row.locator('.item-card-more');
    const menu = page.getByRole('menu', { name: 'Menu example 的操作菜单', exact: true });
    for (const [width, height, font] of [[1280, 900, '100%'], [390, 600, '100%'], [320, 420, '200%']] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(font => { document.documentElement.style.fontSize = font; }, font);
      await more.scrollIntoViewIfNeeded();
      await row.click({ button: 'right' });
      await expect(menu).toBeVisible();
      // Check the final, unscaled menu, with motion enabled.
      await page.waitForTimeout(180);
      const bounds = (await menu.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(7);
      expect(bounds.y).toBeGreaterThanOrEqual(7);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 7);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(height - 7);
      await page.keyboard.press('End');
      await expect(menu.locator('[data-context-action="delete"]')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(more).toBeFocused();
      await page.keyboard.press('Shift+F10');
      await expect(menu).toBeVisible();
      await page.keyboard.press('ArrowDown');
      await expect(menu.locator('[data-context-action="copy-username"]')).toBeFocused();
      await page.keyboard.press('Escape');
      await more.focus();
      await page.keyboard.press('Enter');
      await expect(menu).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await more.click();
    await menu.locator('[data-context-action="edit"]').click();
    await expect(menu).toHaveCount(0);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(more).toBeFocused();
    await more.click();
    expect(await send({ type: 'VAULT_LOCK' })).toMatchObject({ ok: true });
    await expect(menu).toHaveCount(0);
    const unlock = async () => {
      await page.getByLabel('主密码', { exact: true }).fill(masterPassword);
      await page.getByRole('button', { name: '解锁', exact: true }).click();
      await expect(row).toBeVisible();
    };
    await unlock();
    await page.evaluate(() => {
      const state = window as typeof window & { delayedSecret?: () => void; clipboardWrites: string[] };
      state.clipboardWrites = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value: string) => { state.clipboardWrites.push(value); } } });
    });
    // Read through the real background path; only the clipboard sink is synthetic.
    for (const [action, expected] of [['copy-username', item.username], ['copy-password', item.password]]) {
      await more.click();
      await menu.locator(`[data-context-action="${action}"]`).click();
      await expect.poll(() => page.evaluate(() => (window as any).clipboardWrites.at(-1))).toBe(expected);
      await expect(more).toBeFocused();
    }
    await page.evaluate(() => {
      const state = window as typeof window & { delayedSecret?: () => void; clipboardWrites: string[] };
      state.clipboardWrites = [];
      const original = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = ((request: { type?: string }) => {
        if (request.type === 'VAULT_LOGIN_SECRET') return new Promise(resolve => {
          state.delayedSecret = () => resolve({ ok: true, data: { value: 'synthetic-late-secret' } });
        });
        return original(request);
      }) as typeof chrome.runtime.sendMessage;
    });
    await more.click();
    await menu.locator('[data-context-action="copy-password"]').click();
    await expect.poll(() => page.evaluate(() => typeof (window as any).delayedSecret)).toBe('function');
    expect(await send({ type: 'VAULT_LOCK' })).toMatchObject({ ok: true });
    await unlock();
    await page.evaluate(() => (window as any).delayedSecret());
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as any).clipboardWrites)).toEqual([]);
    expect((await send({ type: 'VAULT_LIST_ITEMS' })).data).toEqual(originalItems);
  } finally { await context.close(); }
});
