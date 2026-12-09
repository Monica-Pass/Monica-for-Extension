import { chooseItemAction } from './fixtures/item-menu';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import path from 'node:path';
import { launchEdgeContext } from './fixtures/edge';
import { editContentSection } from './fixtures/material';
import { readFile } from 'node:fs/promises';

const password = 'Synthetic UX test password';
async function setup(page: Page) {
  await page.getByRole('button', { name: '创建密码库', exact: true }).click();
  await page.getByLabel('主密码', { exact: true }).fill(password);
  await page.getByLabel('确认主密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '创建并解锁', exact: true }).click();
  await expect(page.locator('#primary-navigation')).toBeVisible();
}
async function launch(info: TestInfo, initialize = true) {
  const extension = path.resolve(process.env.MONICA_UX_EXTENSION || 'dist');
  const context = await launchEdgeContext(info.outputPath(initialize ? 'profile' : 'restore-profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
  await page.goto(url); if (initialize) await setup(page);
  return { context, page, url };
  } catch (error) { await context.close(); throw error; }
}

test('unsaved login edits survive all dismiss paths and lock clears them', async ({}, info) => {
  test.setTimeout(120000);
  const { context, page, url } = await launch(info);
  try {
    const editor = page.locator('.material-editor-dialog');
    const title = page.getByPlaceholder('为这个项目起个名称');
    const confirm = page.locator('[data-discard-dialog]');
    await page.getByRole('button', { name: '新建', exact: true }).click();
    await page.keyboard.press('Escape'); await expect(editor).toHaveCount(0);
    await page.getByRole('button', { name: '新建', exact: true }).click();
    await title.fill('Original account');
    await page.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await chooseItemAction(page, 'edit');
    await title.fill('Unsaved account');
    for (const dismiss of ['escape', 'cancel', 'close', 'backdrop']) {
      if (dismiss === 'escape') await page.keyboard.press('Escape');
      if (dismiss === 'cancel') await editor.getByRole('button', { name: '取消', exact: true }).click();
      if (dismiss === 'close') await editor.getByRole('button', { name: '关闭', exact: true }).click();
      if (dismiss === 'backdrop') await page.mouse.click(2, 2);
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '继续编辑', exact: true }).click();
      await expect(title).toHaveValue('Unsaved account');
    }
    await page.keyboard.press('Escape'); await expect(confirm).toBeVisible();
    await page.keyboard.press('Escape'); await expect(confirm).toHaveCount(0);
    await expect(title).toHaveValue('Unsaved account');
    await page.keyboard.press('Escape');
    await confirm.getByRole('button', { name: '放弃修改', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await chooseItemAction(page, 'edit');
    await expect(title).toHaveValue('Original account');
    await title.fill('Cleared by lock'); await page.keyboard.press('Escape');
    const other = await context.newPage(); await other.goto(url);
    await other.getByRole('button', { name: '立即锁定', exact: true }).click();
    await expect(editor).toHaveCount(0); await expect(confirm).toHaveCount(0);
    await page.getByLabel('主密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '解锁', exact: true }).click();
    await chooseItemAction(page, 'edit');
    await expect(title).toHaveValue('Original account');
  } finally { await context.close(); }
});

test('backup guidance supports independent local restore and actionable unlock recovery', async ({}, info) => {
  test.setTimeout(120000);
  const { context, page } = await launch(info);
  let target: Awaited<ReturnType<typeof launch>> | undefined;
  try {
    await page.getByRole('button', { name: '新建', exact: true }).click();
    await page.getByPlaceholder('为这个项目起个名称').fill('Backup UX record');
    await page.getByRole('textbox', { name: '密码', exact: true }).fill('Synthetic retained password');
    await page.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect(page.locator('#login-item-form')).toHaveCount(0);
    page.once('dialog', async dialog => {
      expect(dialog.message()).toContain('可在回收站恢复');
      expect(dialog.message()).not.toContain('同步删除队列');
      await dialog.dismiss();
    });
    await chooseItemAction(page, 'delete');
    await page.getByRole('button', { name: '设置与备份', exact: true }).click();
    await page.locator('[data-settings-entry="backup"]').click();
    await expect(page.locator('.legacy-backup-options')).not.toHaveAttribute('open');
    const restoreEntry = page.getByRole('button', { name: '从备份恢复', exact: true });
    await restoreEntry.click();
    const restorePreview = page.locator('[data-unified-backup]');
    await expect(restorePreview.getByRole('heading', {name: '从备份恢复', exact: true})).toBeVisible();
    await expect(restorePreview.locator('[data-unified-file]')).toBeAttached();
    await expect(restorePreview.getByLabel('确认备份密码 *', {exact: true})).toHaveCount(0);
    await page.screenshot({path: info.outputPath('backup-restore-entry.png')});
    await page.keyboard.press('Escape');
    await expect(restorePreview).toHaveCount(0);
    await expect(restoreEntry).toBeFocused();
    await page.getByRole('button', { name: '创建加密备份', exact: true }).click();
    const backup = page.locator('[data-unified-backup]');
    await expect(backup.getByRole('heading', {name: '创建加密备份', exact: true})).toBeVisible();
    await expect(backup.locator('[data-unified-file]')).toHaveCount(0);
    await page.screenshot({path: info.outputPath('backup-create-entry.png')});
    const backupPassword = 'Synthetic UX portable backup';
    await backup.getByLabel('当前主密码', { exact: true }).fill(password);
    await backup.getByLabel('备份密码 *', { exact: true }).fill(backupPassword);
    await backup.getByLabel('确认备份密码 *', { exact: true }).fill(backupPassword);
    await backup.getByRole('button', { name: '验证并生成备份', exact: true }).click();
    await expect(backup.locator('[data-unified-inventory]')).toBeVisible();
    await expect(backup.locator('.backup-source')).toContainText('Monica 本地库');
    const downloading = page.waitForEvent('download');
    await backup.getByRole('button', { name: /^(保存统一备份|确认保存部分备份)$/ }).click();
    const archive = info.outputPath('synthetic.monica-backup'); await (await downloading).saveAs(archive);
    await context.close();
    target = await launch(info, false);
    await target.page.getByRole('button', { name: '恢复备份', exact: true }).click();
    await target.page.getByRole('button', { name: '选择备份并恢复', exact: true }).click();
    const restore = target.page.locator('[data-unified-backup]');
    await expect(restore.getByRole('heading', {name: '从备份恢复', exact: true})).toBeVisible();
    await restore.locator('[data-unified-file]').setInputFiles(archive);
    await restore.getByLabel('备份密码', { exact: true }).fill(backupPassword);
    await restore.getByRole('button', { name: '解密并核对备份', exact: true }).click();
    await restore.getByLabel('再次输入备份密码', { exact: true }).fill(backupPassword);
    await restore.getByRole('button', { name: '恢复到此浏览器', exact: true }).click();
    await restore.getByRole('button', { name: '确认恢复', exact: true }).click();
    await expect(restore).toContainText('密码库已恢复，可以进入查看。');
    await expect(restore).not.toContainText('外部连接已停用');
    await restore.getByRole('button', { name: '进入密码库', exact: true }).click();
    await chooseItemAction(target.page, 'edit');
    await expect(target.page.getByRole('textbox', { name: '密码', exact: true })).toHaveValue('Synthetic retained password');
    await target.page.keyboard.press('Escape');
    await target.page.getByRole('button', { name: '立即锁定', exact: true }).click();
    await target.page.getByLabel('主密码', { exact: true }).fill('Wrong synthetic password');
    await target.page.getByRole('button', { name: '解锁', exact: true }).click();
    await expect(target.page.getByText(/请先检查输入法、大小写和主密码后重试/)).toBeVisible();
    await expect(target.page.locator('.legacy-backup-options summary')).toBeVisible();
    await target.page.getByLabel('主密码', { exact: true }).fill(backupPassword);
    await target.page.getByRole('button', { name: '解锁', exact: true }).click();
    await expect(target.page.getByText('Backup UX record', { exact: true })).toBeVisible();
  } finally { await context.close(); await target?.context.close(); }
});

test('Wi-Fi settings detect a missing helper without claiming success or changing records', async ({}, info) => {
  const { context, page } = await launch(info);
  try {
    const worker = context.serviceWorkers()[0];
    await worker.evaluate(() => {
      const connect = chrome.runtime.connectNative.bind(chrome.runtime);
      chrome.runtime.connectNative = name => connect(name === 'com.monica_pass.mdbx2' ? 'com.monica_pass.missing_ux_helper' : name);
    });
    await page.getByRole('button', { name: '设置与备份', exact: true }).click();
    await page.locator('[data-settings-entry="wifi-sync"]').click();
    const connection = page.locator('[data-nearby-connection]');
    await expect(connection.getByRole('status')).toHaveText('尚未检测通信组件。');
    await page.getByRole('button', { name: '检测连接并查找设备', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('本机通信组件');
    await expect(connection.getByRole('status')).toHaveText('尚未检测通信组件。');
    await page.getByRole('button', { name: '配置本机通信组件', exact: true }).click();
    await expect(page.locator('[data-nearby-setup]')).toContainText('解压组件');
    await page.locator('[data-nearby-preferences] [slot="header"]').click();
    await expect(page.getByRole('switch', {name: '页面打开时自动同步'})).toHaveAccessibleDescription('锁定密码库或离开此页面后停止。');
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_STATUS' }))).toMatchObject({ ok: true, data: 'unlocked' });
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LIST_ITEMS' }))).toMatchObject({ ok: true, data: [] });
  } finally { await context.close(); }
});

test('Passkey help explains website creation and opens sources without a password editor', async ({}, info) => {
  const { context, page } = await launch(info);
  try {
    await page.locator('#primary-navigation').getByRole('button', { name: /Passkey/ }).click();
    await expect(page.getByText('在网站的账号安全设置中创建通行密钥，并选择 Monica 保存。', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '新建', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '如何添加通行密钥', exact: true }).click();
    await expect(page.getByText('打开网站的账号安全设置，选择创建通行密钥。')).toBeVisible();
    await expect(page.locator('#login-item-form')).toHaveCount(0);
    await page.getByRole('button', { name: '管理密码源', exact: true }).click();
    await expect(page.getByRole('heading', { name: '添加密码源', exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('passkey-sources.png') });
  } finally { await context.close(); }
});

test('note and API token editors protect changed input and close unchanged drafts', async ({}, info) => {
  const { context, page } = await launch(info);
  try {
    for (const kind of ['note', 'token']) {
      const create = async () => {
        if (kind === 'note') {
          await page.locator('#primary-navigation').getByRole('button', { name: /安全笔记/ }).click();
          await page.getByRole('button', { name: '添加安全笔记', exact: true }).click();
        } else {
          await page.getByRole('button', { name: '选择新建类型', exact: true }).click();
          await page.getByRole('menuitem', { name: 'API Token', exact: true }).click();
        }
      };
      await create(); await page.keyboard.press('Escape');
      await expect(page.locator('.material-editor-dialog')).toHaveCount(0);
      await create();
      await page.getByLabel('名称 *', { exact: true }).fill('Retain this draft');
      await page.keyboard.press('Escape');
      const confirm = page.locator('[data-discard-dialog]');
      await confirm.getByRole('button', { name: '继续编辑', exact: true }).click();
      await expect(page.getByLabel('名称 *', { exact: true })).toHaveValue('Retain this draft');
      await page.getByRole('button', { name: '取消', exact: true }).click();
      await confirm.getByRole('button', { name: '放弃修改', exact: true }).click();
      await expect(page.locator('.material-editor-dialog')).toHaveCount(0);
    }
  } finally { await context.close(); }
});

test('inline generation preserves edits until applied and large-text icon controls wrap', async ({}, info) => {
  const { context, page } = await launch(info);
  try {
    await page.getByRole('button', { name: '新建', exact: true }).click();
    const title = page.getByPlaceholder('为这个项目起个名称');
    await page.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect(title).toBeFocused();
    await title.fill('Generated account');
    const passwordField = page.getByRole('textbox', { name: '密码', exact: true });
    await passwordField.fill('Keep until apply');
    await page.getByRole('button', { name: '生成密码', exact: true }).click();
    const generator = page.locator('.inline-generator-options');
    await expect(generator.getByLabel('生成结果')).not.toHaveValue('');
    await generator.getByRole('button', { name: '取消', exact: true }).click();
    await expect(passwordField).toHaveValue('Keep until apply');
    await expect(page.getByRole('button', { name: '生成密码', exact: true })).toBeFocused();
    await page.getByRole('button', { name: '生成密码', exact: true }).click();
    await generator.getByLabel('密码长度').fill('32');
    await generator.getByLabel('密码长度').press('Enter');
    const generated = await generator.getByLabel('生成结果').inputValue();
    expect(generated).toHaveLength(32);
    await expect(passwordField).toHaveValue('Keep until apply');
    await generator.getByRole('button', { name: '使用此密码', exact: true }).click();
    await expect(passwordField).toHaveValue(generated);
    await expect(page.getByRole('button', { name: '生成密码', exact: true })).toBeFocused();
    await expect(title).toHaveValue('Generated account');
    await page.setViewportSize({ width: 320, height: 800 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await editContentSection(page, '项目图标', async () => {
      const label = page.locator('.icon-current strong');
      const bounds = await label.boundingBox();
      expect(bounds!.width).toBeGreaterThan(100);
      expect(bounds!.height).toBeLessThan(90);
      expect(await page.locator('.icon-current').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath('icon-large-stable.png') });
    });
    await page.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect(page.locator('#login-item-form')).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '100%'; });
    await chooseItemAction(page, 'edit');
    await expect(passwordField).toHaveValue(generated);
  } finally { await context.close(); }
});

test('new guidance and editor actions fit eight languages with large text', async ({}, info) => {
  test.setTimeout(180000);
  const { context, page, url } = await launch(info);
  try {
    for (const locale of ['zh-CN', 'en', 'ja', 'ko', 'de', 'es', 'ru', 'vi']) {
      const dictionary = locale === 'zh-CN' ? {} : JSON.parse(await readFile(locale === 'en' ? 'src/i18n/ui-en.json' : `public/locales/ui-${locale}.json`, 'utf8'));
      const t = (key: string) => dictionary[key] || key;
      await page.evaluate(value => chrome.storage.local.set({ 'monica.locale': value }), locale);
      await page.goto(url); await page.setViewportSize({ width: 320, height: 800 });
      await page.emulateMedia({ colorScheme: ['en', 'ko', 'es', 'vi'].includes(locale) ? 'dark' : 'light' });
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await page.getByRole('button', { name: t('新建'), exact: true }).click();
      await page.getByPlaceholder(t('为这个项目起个名称')).fill('Synthetic locale draft');
      await page.getByRole('button', { name: t('生成密码'), exact: true }).click();
      await page.locator('.inline-generator-options').getByRole('button', { name: t('使用此密码'), exact: true }).click();
      await page.keyboard.press('Escape');
      const confirm = page.locator('[data-discard-dialog]');
      await expect(confirm.getByRole('button', { name: t('继续编辑'), exact: true })).toBeInViewport();
      expect(await confirm.locator('dialog').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath(`draft-${locale}.png`) });
      await confirm.getByRole('button', { name: t('放弃修改'), exact: true }).click();
      await page.getByRole('button', { name: t('打开导航'), exact: true }).click();
      await page.locator('#primary-navigation').getByRole('button', { name: /Passkey/ }).click();
      await page.getByRole('button', { name: t('如何添加通行密钥'), exact: true }).click();
      await expect(page.getByRole('heading', { name: t('如何添加通行密钥'), exact: true })).toBeVisible();
      expect(await page.locator('m3e-dialog dialog').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: t('打开导航'), exact: true }).click();
      await page.locator('#primary-navigation').getByRole('button', { name: t('设置与备份'), exact: true }).click();
      await page.locator('[data-settings-entry="wifi-sync"]').click();
      const connection = page.locator('[data-nearby-connection]');
      await expect(connection.getByRole('button', { name: t('配置本机通信组件'), exact: true })).toBeVisible();
      expect(await connection.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath(`wifi-${locale}.png`), fullPage: true });
    }
  } finally { await context.close(); }
});
