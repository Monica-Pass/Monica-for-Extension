import { expect, test, type Page, type TestInfo } from '@playwright/test';
import path from 'node:path';
import { launchEdgeContext } from './fixtures/edge';
import { editContentSection } from './fixtures/material';

const password = 'Synthetic UX test password';
async function setup(page: Page) {
  await page.getByRole('button', { name: '创建密码库', exact: true }).click();
  await page.getByLabel('主密码', { exact: true }).fill(password);
  await page.getByLabel('确认主密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '创建并解锁', exact: true }).click();
  await expect(page.locator('#primary-navigation')).toBeVisible();
}
async function launch(info: TestInfo) {
  const extension = path.resolve(process.env.MONICA_UX_EXTENSION || 'dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
  await page.goto(url); await setup(page);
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
    await page.getByRole('button', { name: '编辑登录项', exact: true }).click();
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
    await page.getByRole('button', { name: '编辑登录项', exact: true }).click();
    await expect(title).toHaveValue('Original account');
    await title.fill('Cleared by lock'); await page.keyboard.press('Escape');
    const other = await context.newPage(); await other.goto(url);
    await other.getByRole('button', { name: '立即锁定', exact: true }).click();
    await expect(editor).toHaveCount(0); await expect(confirm).toHaveCount(0);
    await page.getByLabel('主密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '解锁', exact: true }).click();
    await page.getByRole('button', { name: '编辑登录项', exact: true }).click();
    await expect(title).toHaveValue('Original account');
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
    await page.getByRole('button', { name: '生成密码', exact: true }).click();
    await generator.getByLabel('密码长度').fill('32');
    await generator.getByLabel('密码长度').press('Enter');
    const generated = await generator.getByLabel('生成结果').inputValue();
    expect(generated).toHaveLength(32);
    await expect(passwordField).toHaveValue('Keep until apply');
    await generator.getByRole('button', { name: '使用此密码', exact: true }).click();
    await expect(passwordField).toHaveValue(generated);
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
    await page.getByRole('button', { name: '编辑登录项', exact: true }).click();
    await expect(passwordField).toHaveValue(generated);
  } finally { await context.close(); }
});
