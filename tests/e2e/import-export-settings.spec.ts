import { expect, test } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildKeePassFixture } from '../../src/providers/keepass/keepass-fixture';
import { launchEdgeContext, launchTestContext } from './fixtures/edge';

test('KDBX preview shows rejected credentials in view and allows retry without writing', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1160, height: 500 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const send = (request: object) => page.evaluate(input => chrome.runtime.sendMessage(input), request);
    expect((await send({ type: 'VAULT_SETUP', masterPassword: '' })).ok).toBe(true);
    await page.reload();
    await page.getByRole('button', { name: '设置与备份', exact: true }).click();
    await page.locator('[data-settings-entry="transfer"]').click();
    const password = 'synthetic file password';
    const keyFile = new Uint8Array(32).fill(42);
    const bytes = await buildKeePassFixture({ password, keyFile, entries: [{ title: 'Synthetic login', fields: { UserName: 'test' } }] });
    const mimeType = 'application/octet-stream';
    await page.locator('[data-transfer-file]').setInputFiles({ name: 'test.kdbx', mimeType, buffer: Buffer.from(bytes) });
    const field = page.getByLabel('文件密码（如有）', { exact: true });
    const key = page.locator('[data-transfer-key]');
    const read = page.getByRole('button', { name: '读取并预览', exact: true });
    const alert = page.getByRole('alert');
    const preview = page.locator('[data-transfer-preview]');
    async function expectRejected() {
      await read.click();
      await expect(alert).toContainText('数据库密码或密钥文件不正确');
      await expect(read).toBeEnabled();
      await expect(alert).toBeInViewport({ ratio: 0.99 });
      await expect(preview).toHaveCount(0);
      expect((await send({ type: 'VAULT_LIST_ITEMS' })).data).toHaveLength(0);
    }
    await field.fill(password);
    await key.setInputFiles({ name: 'wrong.key', mimeType, buffer: Buffer.alloc(32, 9) });
    // Cancel as soon as the control mounts, even on a fast machine with a tiny fixture.
    const actions = page.locator('.transfer-read-actions');
    await actions.evaluate(container => {
      const observer = new MutationObserver(() => {
        const cancel = Array.from(container.querySelectorAll<HTMLElement>('m3e-button'))
          .find(button => button.textContent?.trim() === '取消读取');
        if (!cancel) return;
        observer.disconnect();
        container.dataset.exportLabel = document.querySelector('.transfer-section:last-of-type fieldset > m3e-button')?.textContent?.trim();
        cancel.click();
      });
      observer.observe(container, { childList: true });
    });
    await read.click();
    await expect(actions).toHaveAttribute('data-export-label', '验证身份并导出');
    await expect(read).toBeEnabled();
    await expect(alert).toHaveCount(0);
    await expect(preview).toHaveCount(0);
    await expectRejected();
    await page.screenshot({ path: info.outputPath('key-file-error.png') });
    await page.getByRole('button', { name: '移除密钥文件' }).click();
    await expect(alert).toHaveCount(0);
    await expect(field).toHaveValue(password);
    await page.setViewportSize({ width: 360, height: 480 });
    await key.setInputFiles({ name: 'correct.key', mimeType, buffer: Buffer.from(keyFile) });
    await field.fill('wrong');
    await expectRejected();
    await field.fill(password);
    await expect(alert).toHaveCount(0);
    await read.click();
    await expect(preview).toContainText('可导入 1 个项目');
    expect((await send({ type: 'VAULT_LIST_ITEMS' })).data).toHaveLength(0);
  } finally { await context.close(); }
});

test('independent file migration previews before saving and reauthenticates every export in Edge', async ({}, info) => {
  test.setTimeout(180000);
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1160, height: 1000 }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => console.log('Migration page error:', error.message));
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const send = (request: object) => page.evaluate(input => chrome.runtime.sendMessage(input), request);
    expect((await send({ type: 'VAULT_SETUP', masterPassword: '1234' })).ok).toBe(true);
    await page.reload(); await page.getByRole('button', { name: '设置与备份', exact: true }).click();
    await page.locator('[data-settings-entry="transfer"]').click();
    await expect(page.getByRole('heading', { name: '导入与导出', exact: true })).toBeVisible();
    await page.locator('[data-transfer-file]').setInputFiles(path.resolve('.tmp/file-transfer-interop/extension.zip'));
    await page.getByLabel('文件密码（如有）', { exact: true }).fill('wrong');
    await page.getByRole('button', { name: '读取并预览', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('[data-transfer-preview]')).toHaveCount(0);
    await page.getByLabel('文件密码（如有）', { exact: true }).fill('synthetic-file-password');
    await page.getByRole('button', { name: '读取并预览', exact: true }).click();
    await expect(page.locator('[data-transfer-preview]')).toContainText('可导入 3 个项目');
    expect((await send({ type: 'VAULT_LIST_ITEMS' })).data).toHaveLength(0);
    await page.getByRole('button', { name: '导入 3 个项目', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('已加密导入 3 个密码库项目');
    const imported = (await send({ type: 'VAULT_LIST_ITEMS' })).data;
    expect(imported).toHaveLength(3); expect(imported.every((item: { providerRefs: unknown[] }) => item.providerRefs.length === 0)).toBe(true);
    const outputs = path.resolve('.tmp/file-transfer-interop/edge'); await mkdir(outputs, { recursive: true });
    for (const format of ['json', 'zip', 'kdbx']) {
      await page.locator('[data-transfer-export-format]').selectOption(format);
      if (format !== 'json') {
        await page.getByLabel(format === 'zip' ? '文件密码（留空导出明文 ZIP）' : 'KDBX 文件密码', { exact: true }).fill('synthetic-file-password');
        await page.getByLabel('确认文件密码', { exact: true }).fill('synthetic-file-password');
      }
      await page.getByRole('button', { name: '验证身份并导出', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '验证身份并导出', exact: true });
      if (format === 'json') {
        await dialog.getByLabel('当前主密码', { exact: true }).fill('wrong');
        await dialog.getByRole('button', { name: '验证并导出', exact: true }).click();
        await expect(dialog.getByRole('alert')).toBeVisible();
        await expect(dialog.getByLabel('当前主密码', { exact: true })).toHaveValue('');
      }
      await dialog.getByLabel('当前主密码', { exact: true }).fill('1234');
      const pending = page.waitForEvent('download', { timeout: 20000 });
      await dialog.getByRole('button', { name: '验证并导出', exact: true }).click();
      const download = await pending.catch(async cause => { console.log('Export state:', await page.locator('.transfer-settings').innerText()); throw cause; });
      await download.saveAs(path.join(outputs, `extension.${format}`));
      if (format === 'json') expect(JSON.parse(await readFile(path.join(outputs, 'extension.json'), 'utf8')).items).toHaveLength(3);
      await expect(page.getByRole('status')).toContainText('已导出 3 个项目');
    }
    await page.screenshot({ path: info.outputPath('import-export-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#primary-navigation')).toHaveAttribute('aria-hidden', 'true');
    await expect.poll(() => page.locator('#primary-navigation').evaluate(node => node.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
    await expect(page.locator('[data-transfer-export-format]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo({ top: 0, behavior: 'instant' }); });
    await page.screenshot({ path: info.outputPath('import-export-mobile.png') });
    await page.setViewportSize({ width: 320, height: 900 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await expect(page.getByRole('button', { name: '验证身份并导出', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.screenshot({ path: info.outputPath('import-export-320-large.png') });
  } finally { await context.close(); }
});
