import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';
import { chooseEditorStorage, dialogContent, editContentSection, editorTypeControl } from './fixtures/material';
import { createLoginItem, type LoginItem } from '../../src/core/model';

async function send<T = unknown>(page: Page, request: object): Promise<T> {
  const result = await page.evaluate(input => chrome.runtime.sendMessage(input), request);
  expect(result.ok, result.error).toBe(true);
  return result.data as T;
}

test('compact editor preserves populated optional fields across save, reload, cancel and lock', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), { channel: 'chromium', headless: true,
    locale: 'zh-CN', reducedMotion: 'no-preference', viewport: { width: 1180, height: 950 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const master = 'Synthetic editor retention password';
    await send(page, { type: 'VAULT_SETUP', masterPassword: master });
    const item: LoginItem = { ...createLoginItem({ title: 'Synthetic retained login', username: 'fixture@example.test', password: 'synthetic-preserved-secret' }),
      uris: ['https://retain.example.test'], notes: 'Synthetic retained recovery note', favorite: true,
      email: 'fixture@example.test', phone: '+12025550123', addressLine: '1 Synthetic Road', city: 'Fixture', state: 'Test', zipCode: '00123', country: 'US',
      creditCardNumber: '4111111111111111', creditCardHolder: 'Synthetic Holder', creditCardExpiry: '12/2030', creditCardCVV: '123',
      appName: 'Synthetic app', appPackageName: 'test.example.synthetic', totpSecret: 'JBSWY3DPEHPK3PXP',
      customFields: [{ name: 'Opaque future field', value: 'synthetic-opaque-value', protected: true }, { name: 'Recovery', value: 'synthetic-recovery', protected: false }] };
    await send(page, { type: 'VAULT_UPSERT_ITEM', item });
    const original = (await send<LoginItem[]>(page, { type: 'VAULT_LIST_ITEMS' }))[0];
    await page.reload();
    async function edit() {
      await page.getByRole('button', { name: '查看Synthetic retained login详情', exact: true }).click();
      await page.locator('.detail-dialog').getByRole('button', { name: '编辑', exact: true }).click();
      return dialogContent(page, { name: '编辑密码', exact: true });
    }
    let editor = await edit();
    await editContentSection(page, '银行卡与支付', section => expect(section.getByLabel('持卡人', { exact: true })).toHaveValue(item.creditCardHolder!));
    await editContentSection(page, '自定义字段', section => expect(section.getByLabel('自定义字段 1 值', { exact: true })).toHaveValue('synthetic-opaque-value'));
    await editor.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect(editor).toHaveCount(0);
    const saved = (await send<LoginItem[]>(page, { type: 'VAULT_LIST_ITEMS' }))[0];
    for (const key of ['id', 'username', 'password', 'uris', 'notes', 'favorite', 'email', 'phone', 'addressLine', 'city', 'state', 'zipCode', 'country', 'creditCardNumber', 'creditCardHolder', 'creditCardExpiry', 'creditCardCVV', 'appName', 'appPackageName', 'totpSecret', 'customFields'] as const) {
      expect(saved[key], key).toEqual(original[key]);
    }
    await page.reload();
    editor = await edit();
    await editContentSection(page, '自定义字段', section => section.getByLabel('自定义字段 1 值', { exact: true }).fill('discard-this-synthetic-change'));
    await editor.getByRole('button', { name: '取消', exact: true }).click();
    await page.locator('[data-discard-dialog]').getByRole('button', { name: '放弃修改', exact: true }).click();
    await expect(editor).toHaveCount(0);
    expect(await send(page, { type: 'VAULT_LIST_ITEMS' })).toEqual([saved]);
    await page.reload();
    editor = await edit();
    await editContentSection(page, '自定义字段', section => section.getByLabel('自定义字段 1 值', { exact: true }).fill('locked-draft-secret'));
    await send(page, { type: 'VAULT_LOCK' });
    await expect(editor).toHaveCount(0);
    expect(await page.locator('input,textarea').evaluateAll(nodes => nodes.some(node => (node as HTMLInputElement).value === 'locked-draft-secret'))).toBe(false);
    await send(page, { type: 'VAULT_UNLOCK', masterPassword: master });
    expect(await send(page, { type: 'VAULT_LIST_ITEMS' })).toEqual([saved]);
  } finally { await context.close(); }
});

test('compact editor retains extra credential groups, password identities and unknown metadata', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), { channel: 'chromium', headless: true,
    locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1180, height: 950 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await send(page, { type: 'VAULT_SETUP', masterPassword: '' });
    const projectId = 'd68f61d0-7e18-4cd7-af73-000000000001';
    const groups = ['d68f61d0-7e18-4cd7-af73-000000000002', 'd68f61d0-7e18-4cd7-af73-000000000003'];
    const items = [0, 1, 2].map(index => ({
      ...createLoginItem({ title: 'Synthetic grouped editor', username: index < 2 ? 'primary@example.test' : 'recovery@example.test', password: `synthetic-group-secret-${index}` }),
      passwordGroupId: projectId, totpSecret: 'JBSWY3DPEHPK3PXP',
      customFields: [{ name: 'monica.content.credential', protected: true, value: JSON.stringify({ version: 1, projectId,
        groupId: groups[index < 2 ? 0 : 1], passwordId: `d68f61d0-7e18-4cd7-af73-00000000001${index}`,
        label: index < 2 ? 'Primary account' : 'Recovery account', primary: index < 2, groupOrder: index < 2 ? 0 : 1,
        passwordOrder: index < 2 ? index : 0, note: index < 2 ? 'Primary note' : 'Recovery note', future: { untouched: 'synthetic-unknown' } }) }]
    }));
    await send(page, { type: 'VAULT_IMPORT_ITEMS', items });
    const original = await send<LoginItem[]>(page, { type: 'VAULT_LIST_ITEMS' });
    await page.reload();
    await page.getByRole('button', { name: '查看Synthetic grouped editor详情', exact: true }).click();
    await page.locator('.detail-dialog').getByRole('button', { name: '编辑', exact: true }).click();
    const editor = dialogContent(page, { name: '编辑密码', exact: true });
    await expect(editor.getByLabel('密码 2', { exact: true })).toHaveValue('synthetic-group-secret-1');
    await editContentSection(page, 'Recovery account', async section => {
      await expect(section.getByLabel('用户名', { exact: true })).toHaveValue('recovery@example.test');
      await expect(section.getByLabel('密码 1', { exact: true })).toHaveValue('synthetic-group-secret-2');
      await expect(section.getByLabel('凭据备注', { exact: true })).toHaveValue('Recovery note');
    });
    await editor.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await page.reload();
    const restored = await send<LoginItem[]>(page, { type: 'VAULT_LIST_ITEMS' });
    expect(restored).toHaveLength(3);
    for (const old of original) {
      const actual = restored.find(item => item.id === old.id)!;
      expect(actual).toBeDefined();
      for (const key of ['passwordGroupId', 'username', 'password', 'totpSecret', 'customFields'] as const) expect(actual[key], key).toEqual(old[key]);
    }
  } finally { await context.close(); }
});

test('storage picker saves to the selected database and preserves the draft on dismissal', async ({}, info) => {
  test.setTimeout(120_000);
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), { channel: 'chromium', headless: true,
    locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1180, height: 950 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await send(page, { type: 'VAULT_SETUP', masterPassword: '' });
    const { account } = await send<{ account: { id: string } }>(page, { type: 'MDBX2_VAULT_CREATE', input: {
      name: 'Synthetic database with a long name for keyboard and narrow layout verification', password: 'Synthetic database password', isDefaultSaveTarget: false
    } });
    await page.reload();
    await page.getByRole('button', { name: '新建', exact: true }).click();
    const editor = dialogContent(page, { name: '添加密码', exact: true });
    await editor.getByLabel('名称 *', { exact: true }).fill('Synthetic selected destination');
    await editor.getByLabel('密码', { exact: true }).fill('synthetic-selected-source-secret');
    const type = editorTypeControl(editor);
    await type.focus(); await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Wi-Fi', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(type).toBeFocused();
    await expect(editor).toBeVisible();
    const source = editor.locator('[data-editor-storage]').getByRole('button').first();
    const titleBefore = await editor.getByLabel('名称 *', { exact: true }).boundingBox();
    await source.click();
    const titleDuring = await editor.getByLabel('名称 *', { exact: true }).boundingBox();
    expect(Math.abs(titleBefore!.y - titleDuring!.y)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(editor).toBeVisible();
    await expect(source).toBeFocused();
    await expect(editor.getByLabel('名称 *', { exact: true })).toHaveValue('Synthetic selected destination');
    await source.click();
    await page.setViewportSize({ width: 320, height: 700 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    const option = page.locator(`[data-provider-option="${account.id}"]`);
    await expect(option).toBeVisible();
    expect(await option.evaluate(node => {
      const box = node.getBoundingClientRect();
      return box.left >= -1 && box.right <= document.documentElement.clientWidth + 1 && node.scrollWidth <= node.clientWidth + 1;
    })).toBe(true);
    const providerIcon = option.locator('svg.editor-icon[slot="icon"]');
    await expect(providerIcon).toHaveCount(1);
    expect(await providerIcon.evaluate(node => {
      const box = node.getBoundingClientRect();
      const parent = node.closest('m3e-menu-item')!.getBoundingClientRect();
      return box.width >= 18 && Math.abs(box.width - box.height) <= 1
        && box.left >= parent.left && box.right <= parent.right
        && box.top >= parent.top && box.bottom <= parent.bottom;
    })).toBe(true);
    expect(await editor.locator('.editor-storage-badge').evaluate(node => {
      const badge = node.getBoundingClientRect();
      const icon = node.querySelector('svg')!.getBoundingClientRect();
      return icon.width >= 18 && Math.abs(icon.x + icon.width / 2 - badge.x - badge.width / 2) <= 1
        && Math.abs(icon.y + icon.height / 2 - badge.y - badge.height / 2) <= 1;
    })).toBe(true);
    await page.screenshot({ path: info.outputPath('storage-picker-320-large.png') });
    await option.focus(); await page.keyboard.press('Enter');
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await page.setViewportSize({ width: 1180, height: 950 });
    await expect(editor.locator('[data-editor-storage]')).toContainText('Synthetic database');
    await expect(editor.getByLabel('密码', { exact: true })).toHaveValue('synthetic-selected-source-secret');
    await editor.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect(editor).toHaveCount(0);
    const items = await send<LoginItem[]>(page, { type: 'VAULT_LIST_ITEMS' });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Synthetic selected destination', password: 'synthetic-selected-source-secret', providerRefs: [{ providerId: account.id }] });
  } finally { await context.close(); }
});

for (const popover of [true, false]) {
  test(`an unavailable destination stays explicit and can be replaced with the remaining vault (popover=${popover})`, async ({}, info) => {
    const extension = path.resolve('dist');
    const context = await launchTestContext(info.outputPath('profile'), { channel: 'chromium', headless: true,
      locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1180, height: 950 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
    try {
      if (!popover) await context.addInitScript(() => { Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined, configurable: true }); });
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
      const page = await context.newPage();
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await send(page, { type: 'VAULT_SETUP', masterPassword: '' });
      const { account } = await send<{ account: { id: string } }>(page, { type: 'MDBX2_VAULT_CREATE', input: {
        name: 'Synthetic removable destination', password: 'Synthetic isolated database password', isDefaultSaveTarget: false
      } });
      await page.reload();
      await page.getByRole('button', { name: '新建', exact: true }).click();
      const editor = dialogContent(page, { name: '添加密码', exact: true });
      await editor.getByLabel('名称 *', { exact: true }).fill('Synthetic retained draft after source removal');
      await chooseEditorStorage(editor, 'Synthetic removable destination');
      await send(page, { type: 'PROVIDER_REMOVE', providerId: account.id });
      await expect(editor.locator('[data-editor-storage]')).toContainText('密码源不可用');
      await expect(editor.getByLabel('名称 *', { exact: true })).toHaveValue('Synthetic retained draft after source removal');
      await chooseEditorStorage(editor, 'Monica 本地库');
      await expect(editor.locator('[data-editor-storage]')).not.toContainText('密码源不可用');
      await editor.getByRole('button', { name: '加密保存', exact: true }).click();
      await expect(editor).toHaveCount(0);
      const items = await send<LoginItem[]>(page, { type: 'VAULT_LIST_ITEMS' });
      expect(items).toHaveLength(1);
      expect(items[0].title).toBe('Synthetic retained draft after source removal');
      expect(items[0].providerRefs).toEqual([]);
    } finally { await context.close(); }
  });
}
