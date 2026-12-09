import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';
import { dialogContent } from './fixtures/material';

test('metadata-only Passkeys keep file settings usable and JSON exports complete', async ({}, info) => {
  test.setTimeout(90_000);
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', reducedMotion: 'reduce',
    viewport: { width: 1160, height: 1000 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const renderErrors: string[] = [];
    page.on('pageerror', error => renderErrors.push(error.message));
    page.on('console', message => {
      if (/Unhandled error during execution|没有可导出的私钥/.test(message.text())) renderErrors.push(message.text());
    });
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const send = (input: object) => page.evaluate(request => chrome.runtime.sendMessage(request), input);
    expect(await send({ type: 'VAULT_SETUP', masterPassword: 'synthetic-review-password' })).toMatchObject({ ok: true });
    const common = { notes: '', favorite: false, providerRefs: [], customFields: [], createdAt: '2026-12-04T06:00:00.000Z', updatedAt: '2026-12-04T06:00:00.000Z' };
    for (const item of [
      { ...common, id: 'review-login', kind: 'login', title: 'Synthetic account', username: 'lin@example.test', password: 'synthetic-password', uris: ['https://example.test'] },
      { ...common, id: 'review-passkey', kind: 'passkey', title: 'Metadata Passkey', credentialId: 'synthetic-credential', rpId: 'example.test', rpName: 'Example', userHandle: 'synthetic-user', userName: 'lin@example.test', userDisplayName: 'Lin', algorithm: -7, publicKey: '', signCount: 0, discoverable: true, sourceMode: 'android-metadata-only' }
    ]) {
      const response = await send({ type: 'VAULT_UPSERT_ITEM', item });
      expect(response, JSON.stringify(response)).toMatchObject({ ok: true });
    }
    const before = (await send({ type: 'VAULT_LIST_ITEMS' })).data;
    await page.reload();
    await page.getByRole('button', { name: '设置与备份', exact: true }).click();
    await page.locator('[data-settings-entry="transfer"]').click();
    await expect(page.locator('[data-transfer-file]')).toBeAttached();
    const format = page.locator('[data-transfer-export-format]');
    await expect(format).toHaveValue('');
    await expect(page.locator('[data-transfer-export-error], [data-transfer-encryption-format]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '验证身份并导出', exact: true })).toBeDisabled();
    await format.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('export-unselected.png') });
    await format.selectOption('zip');
    await expect(page.locator('[data-transfer-export-error]')).toBeVisible();
    await expect(page.locator('[data-transfer-encryption-format]')).toHaveCount(0);
    const switchToJson = page.getByRole('button', { name: '切换到 Monica JSON', exact: true });
    await switchToJson.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('export-incompatible.png') });
    await switchToJson.click();
    await expect(format).toHaveValue('json');
    await expect(page.locator('[data-transfer-export-error]')).toHaveCount(0);
    await expect(page.locator('.transfer-scope')).toContainText('2 / 2');
    await expect(page.getByText('明文文件包含密码等敏感信息，请保存到可信位置。')).toBeVisible();
    await page.getByRole('button', { name: '验证身份并导出', exact: true }).click();
    const dialog = dialogContent(page).filter({ has: page.getByLabel('当前主密码', { exact: true }) });
    await dialog.getByLabel('当前主密码', { exact: true }).fill('synthetic-review-password');
    const pending = page.waitForEvent('download');
    await dialog.getByRole('button', { name: '验证并导出', exact: true }).click();
    const download = await pending;
    const destination = info.outputPath('synthetic-export.json');
    await download.saveAs(destination);
    const exported = JSON.parse(await readFile(destination, 'utf8')).items;
    expect(exported).toHaveLength(2);
    expect(exported.find((item: { id: string }) => item.id === 'review-passkey')).toMatchObject({ credentialId: 'synthetic-credential', sourceMode: 'android-metadata-only' });
    expect(exported.find((item: { id: string }) => item.id === 'review-login')).toMatchObject({ password: 'synthetic-password' });
    expect((await send({ type: 'VAULT_LIST_ITEMS' })).data).toEqual(before);
    await page.locator('[data-transfer-export-format]').selectOption('zip');
    await expect(page.locator('[data-transfer-export-error]')).toBeVisible();
    await expect(page.locator('[data-transfer-file]')).toBeAttached();
    expect(renderErrors).toEqual([]);
  } finally { await context.close(); }
});
