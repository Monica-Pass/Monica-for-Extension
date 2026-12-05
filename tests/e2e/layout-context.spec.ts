import { expect, test } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';

test('visible filter chips remove only their condition and tool pages show relevant actions', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', reducedMotion: 'reduce',
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const send = (request: object) => page.evaluate(input => chrome.runtime.sendMessage(input), request);
    expect(await send({ type: 'VAULT_SETUP', masterPassword: 'Synthetic layout verification password' })).toMatchObject({ ok: true });
    const common = { kind: 'login', username: 'layout@example.test', password: 'synthetic-secret', uris: ['https://layout.example.test'], notes: '', createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z', providerRefs: [], customFields: [] };
    for (const [id, favorite] of [['layout-favorite', true], ['layout-other', false]] as const) {
      expect(await send({ type: 'VAULT_UPSERT_ITEM', item: { ...common, id, title: id, favorite } })).toMatchObject({ ok: true });
    }
    const original = await send({ type: 'VAULT_LIST_ITEMS' });
    await page.reload();
    const cards = page.locator('.vault-list-card .item-card');
    await expect(cards).toHaveCount(2);
    await page.getByRole('button', { name: '筛选', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '筛选密码库', exact: true });
    for (const name of ['收藏', '仅本地']) {
      await dialog.locator('.filter-chip-row').getByRole('button', { name, exact: true }).click();
    }
    await page.keyboard.press('Escape');
    const strip = page.getByRole('region', { name: '当前筛选', exact: true });
    await expect(strip.locator('.active-filter-chip')).toHaveCount(2);
    await expect(cards).toHaveCount(1);
    await strip.getByRole('button', { name: '移除筛选：收藏', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(strip.locator('.active-filter-chip')).toHaveCount(1);
    await expect(strip).toContainText('仅本地');
    await expect(cards).toHaveCount(2);
    await page.getByRole('searchbox').fill('layout-favorite');
    await expect(cards).toHaveCount(1);
    await strip.getByRole('button', { name: '清除筛选', exact: true }).click();
    await expect(strip).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toHaveValue('layout-favorite');
    await expect(cards).toHaveCount(1);
    await page.getByRole('searchbox').fill('');
    const nav = page.locator('#primary-navigation');
    for (const name of ['密码源', '生成器', '设置与备份']) {
      await nav.getByRole('button', { name, exact: true }).click();
      await expect(page.getByRole('searchbox')).toHaveCount(0);
      await expect(page.locator('.page-appbar').getByRole('button', { name: '新建', exact: true })).toHaveCount(0);
    }
    await nav.getByRole('button', { name: '安全发送', exact: true }).click();
    await expect(page.getByRole('searchbox')).toBeVisible();
    await expect(page.locator('.page-appbar').getByRole('button', { name: '新建', exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await page.getByRole('button', { name: '打开导航', exact: true }).click();
    await nav.getByRole('button', { name: '设置与备份', exact: true }).click();
    await expect(page.getByRole('heading', { name: '设置与备份', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '打开导航', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(await send({ type: 'VAULT_LIST_ITEMS' })).toEqual(original);
  } finally { await context.close(); }
});


test('compact narrow rows keep Passkey availability visible', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', reducedMotion: 'reduce',
    viewport: { width: 390, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: 'Synthetic Passkey layout password' }))).toMatchObject({ ok: true });
    const item = { id: 'layout-passkey', kind: 'passkey', title: 'Metadata-only example', credentialId: 'synthetic-credential', rpId: 'example.test', rpName: 'Example', userHandle: 'synthetic-user', userName: 'layout@example.test', userDisplayName: 'Example', algorithm: -7, publicKey: '', signCount: 0, discoverable: true, sourceMode: 'android-metadata-only', notes: '', favorite: false, providerRefs: [], customFields: [], createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z' };
    expect(await page.evaluate(item => chrome.runtime.sendMessage({ type: 'VAULT_UPSERT_ITEM', item }), item)).toMatchObject({ ok: true });
    await page.reload();
    const row = page.locator('[data-item-id="layout-passkey"]');
    for (const [width, font] of [[390, '100%'], [320, '100%'], [320, '200%']] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(font => { document.documentElement.style.fontSize = font; }, font);
      await expect(row.locator('.passkey-status-badge').first()).toBeVisible();
      await expect(row.locator('.passkey-status-badge').first()).toContainText('不可用');
      const badge = (await row.locator('.passkey-status-badge').first().boundingBox())!;
      expect(badge.x).toBeGreaterThanOrEqual(0);
      expect(badge.x + badge.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
  } finally { await context.close(); }
});
