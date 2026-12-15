import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { launchEdgeContext } from './fixtures/edge';
import { temporaryNativeHost } from './fixtures/native-host';
import { createLoginItem } from '../../src/core/model';
import { normalizeImportedVaultItem } from '../../src/manager/import-items';

const password = 'Synthetic first Wi-Fi password';
let cleanupAfterTest: (() => Promise<void>) | undefined;
test.afterEach(async () => { await cleanupAfterTest?.(); cleanupAfterTest = undefined; });
test('first Wi-Fi choice fits all languages at 320px with large text and keyboard activation', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('layout-profile'), { locale: 'zh-CN', reducedMotion: 'reduce',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    for (const locale of ['zh-CN', 'en', 'ja', 'ko', 'de', 'es', 'ru', 'vi']) {
      const dictionary = locale === 'zh-CN' ? {} : JSON.parse(await readFile(locale === 'en' ? 'src/i18n/ui-en.json' : `public/locales/ui-${locale}.json`, 'utf8'));
      const label = dictionary['通过 Wi-Fi 导入'] || '通过 Wi-Fi 导入';
      await page.evaluate(locale => chrome.storage.local.set({ 'monica.locale': locale }), locale);
      await page.reload();
      await page.emulateMedia({ colorScheme: ['en', 'ko', 'es', 'vi'].includes(locale) ? 'dark' : 'light' });
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      const choice = page.getByRole('button', { name: label, exact: true });
      await expect(choice).toBeVisible(); await choice.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath(`first-wifi-${locale}-large.png`), fullPage: true });
    }
  } finally { await context.close(); }
});
async function send(page: Page, request: object): Promise<any> {
  const response = await page.evaluate(input => chrome.runtime.sendMessage(input), request);
  expect(response.ok, JSON.stringify(response)).toBe(true); return response.data;
}
async function initialize(page: Page) {
  await expect(page.getByRole('heading', { name: '首次使用', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '通过 Wi-Fi 导入', exact: true }).click();
  await expect(page.getByText('先设置本机保护，再从另一台设备接收。Wi-Fi 导入需要本机通信组件；取消或失败会保留已创建的密码库。')).toBeVisible();
  await page.getByLabel('主密码', { exact: true }).fill(password);
  await page.getByLabel('确认主密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '继续到 Wi-Fi 接收', exact: true }).click();
  await expect(page.locator('[data-first-run-wifi]')).toBeVisible();
  const syncSettings = page.locator('[data-nearby-preferences] [slot="header"]');
  await syncSettings.click();
  await expect(page.getByRole('combobox', { name: '同步方向', exact: true })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: '同步方向', exact: true })).toHaveJSProperty('value', 'receive_only');
  await syncSettings.click();
}

test('first Wi-Fi import preserves protection and drafts when the helper is absent or cancelled', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(() => { const connect = chrome.runtime.connectNative.bind(chrome.runtime);
      chrome.runtime.connectNative = name => connect(name === 'com.monica_pass.mdbx2' ? 'com.monica_pass.missing_first_wifi' : name); });
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await page.getByRole('button', { name: '通过 Wi-Fi 导入', exact: true }).click();
    await page.getByLabel('主密码', { exact: true }).fill('cancelled draft password');
    await page.getByRole('button', { name: '返回', exact: true }).click();
    expect(await send(page, { type: 'VAULT_STATUS' })).toBe('uninitialized');
    await initialize(page);
    await page.getByRole('button', { name: '显示本机邀请', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('本机通信组件');
    expect(await send(page, { type: 'VAULT_STATUS' })).toBe('unlocked');
    const retained = createLoginItem({ title: 'Retained after failed pairing', password: 'synthetic retained secret' });
    await send(page, { type: 'VAULT_UPSERT_ITEM', item: retained });
    await page.getByRole('button', { name: '配置本机通信组件', exact: true }).click();
    await expect(page.locator('[data-nearby-setup]')).toBeVisible();
    await page.reload();
    await expect(page.locator('[data-first-run-wifi]')).toBeVisible();
    await page.locator('[data-first-run-wifi]').getByRole('button', { name: '稍后处理', exact: true }).click();
    await expect(page).not.toHaveURL(/onboarding=wifi/);
    expect(await send(page, { type: 'VAULT_LIST_ITEMS' })).toContainEqual(expect.objectContaining({ id: retained.id, password: retained.password }));
    await send(page, { type: 'VAULT_LOCK' });
    await send(page, { type: 'VAULT_UNLOCK', masterPassword: password });
    await page.reload();
    await expect(page.locator('.first-run-actions')).toHaveCount(0);
    expect(await send(page, { type: 'VAULT_LIST_ITEMS' })).toContainEqual(expect.objectContaining({ id: retained.id }));
  } finally { await context.close(); }
});

for (const interruption of ['none', 'selected-types', 'cancel-reload', 'cancel-send', 'cancel-cold-send', 'empty', 'saved-before-ack'] as const) test(`first Wi-Fi screen pairs and durably receives synthetic data through the real helper (${interruption})`, async ({}, info) => {
  test.setTimeout(150_000);
  const extension = path.resolve('dist'), run = info.outputPath('isolated');
  const contexts: Awaited<ReturnType<typeof launchEdgeContext>>[] = [];
  let registration: Awaited<ReturnType<typeof temporaryNativeHost>> | undefined;
  let cleanupPromise: Promise<void> | undefined;
  const cleanup = () => cleanupPromise ??= (async () => {
    for (const context of contexts) await context.close().catch(() => undefined);
    await registration?.restore();
  })();
  cleanupAfterTest = cleanup;
  async function open(name: string, loadedExtension = extension) {
    const data = path.join(run, `appdata-${name}`); await mkdir(data, { recursive: true });
    const context = await launchEdgeContext(path.join(run, `profile-${name}`), { locale: 'zh-CN',
      env: { ...process.env, APPDATA: data, LOCALAPPDATA: data }, args: [`--disable-extensions-except=${loadedExtension}`, `--load-extension=${loadedExtension}`] });
    contexts.push(context);
    context.setDefaultTimeout(20_000);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    return page;
  }
  try {
    let receiver = await open('receiver');
    const receiverWorker = receiver.context().serviceWorkers()[0];
    if (interruption === 'saved-before-ack') await receiverWorker.evaluate(() => {
      const fixture = globalThis as typeof globalThis & { dropReceiveAck?: boolean; receiveAckDropped?: boolean };
      const connect = chrome.runtime.connectNative.bind(chrome.runtime);
      chrome.runtime.connectNative = name => {
        const port = connect(name), post = port.postMessage.bind(port);
        port.postMessage = message => {
          if (fixture.dropReceiveAck && message.method === 'nearby.call' && message.params.operation === 'acknowledge') {
            fixture.dropReceiveAck = false; fixture.receiveAckDropped = true;
            port.disconnect(); throw new Error('Synthetic disconnect after application save before transport acknowledgement');
          }
          post(message);
        };
        return port;
      };
    });
    registration = await temporaryNativeHost(new URL(receiver.url()).host, path.join(run, 'native'));
    await initialize(receiver);
    const sender = await open('sender');
    await send(sender, { type: 'VAULT_SETUP', masterPassword: password });
    const item = createLoginItem({ title: 'Synthetic Wi-Fi import', username: 'alice', password: 'synthetic received password' });
    const selected = interruption === 'selected-types';
    const privateItems = selected ? [
      normalizeImportedVaultItem({ title: 'Private note', kind: 'secure-note', content: 'Not saved by receiver' })!,
      normalizeImportedVaultItem({ title: 'Private card', kind: 'card', cardNumber: '4111111111111111' })!
    ] : [];
    if (interruption !== 'empty') await send(sender, { type: 'VAULT_IMPORT_ITEMS', items: [item, ...privateItems] });
    await sender.reload();
    await sender.getByRole('button', { name: '设置与备份', exact: true }).first().click();
    await sender.locator('[data-settings-entry="wifi-sync"]').click();
    if (selected) {
      for (const page of [sender, receiver]) await page.locator('[data-nearby-preferences] [slot="header"]').click();
      await sender.locator('[data-transfer-category="wallet"]').uncheck();
      await receiver.locator('[data-transfer-category="notes"]').uncheck();
      await expect(sender.locator('[data-transfer-category="wallet"]')).not.toBeChecked();
      await expect(receiver.locator('[data-transfer-category="notes"]')).not.toBeChecked();
      await receiver.getByRole('group',{name:'选择保存到扩展的项目类别'}).screenshot({path:info.outputPath('selected-receive.png')});
    }
    await receiver.getByRole('button', { name: '显示本机邀请', exact: true }).click();
    const invitation = receiver.locator('.nearby-settings textarea[readonly]');
    await expect(invitation).toHaveValue(/^monica-lan:2:/);
    await sender.getByRole('button', { name: '输入配对链接', exact: true }).click();
    await sender.getByRole('textbox', { name: '配对邀请', exact: true }).fill(await invitation.inputValue());
    await sender.getByRole('button', { name: '连接设备', exact: true }).click();
    for (const page of [receiver, sender]) await expect(page.getByRole('region', { name: '同步状态', exact: true }).getByRole('status')).toContainText('配对成功，尚未同步数据', { timeout: 25_000 });
    expect(await send(receiver, { type: 'VAULT_LIST_ITEMS' })).toEqual([]);
    await Promise.all([receiver, sender].map(page => page.locator('.peer-row').getByRole('button', { name: '同步', exact: true }).click()));
    if (interruption === 'empty') {
      await expect(receiver.getByRole('region', { name: '同步状态', exact: true }).getByRole('status')).toContainText('同步完成', { timeout: 40_000 });
      await expect(receiver.locator('[data-nearby-receive-review]')).toHaveCount(0);
      expect(await send(receiver, { type: 'VAULT_LIST_ITEMS' })).toEqual([]);
      return;
    }
    await expect(receiver.locator('[data-nearby-receive-review]')).toBeVisible({ timeout: 40_000 });
    if (interruption === 'cancel-cold-send' && process.env.MONICA_E2E_PREVIOUS_DIST) {
      const { backup } = await send(receiver, { type: 'VAULT_AUTHENTICATED_EXPORT', input: {
        format: 'encrypted', masterPassword: password, backupPassword: password, confirmed: true
      } });
      const old = await open('old-validator', path.resolve(process.env.MONICA_E2E_PREVIOUS_DIST));
      await send(old, { type: 'VAULT_SETUP', masterPassword: password });
      const retained = createLoginItem({ title: 'Old installation retained', password: 'synthetic old password' });
      await send(old, { type: 'VAULT_IMPORT_ITEMS', items: [retained] });
      const rejected = await old.evaluate(({ backup, password }) => chrome.runtime.sendMessage({ type: 'VAULT_RESTORE_ENCRYPTED', backup,
        backupPassword: password, replaceExisting: true, currentPassword: password }), { backup, password });
      expect(rejected.ok).toBe(false);
      expect(await send(old, { type: 'VAULT_LIST_ITEMS' })).toMatchObject([{ id: retained.id, password: retained.password }]);
      await old.context().close();
    }
    expect(await send(receiver, { type: 'VAULT_LIST_ITEMS' })).toEqual([]);
    if (interruption === 'cancel-reload' || interruption === 'cancel-send' || interruption === 'cancel-cold-send') {
      await receiver.locator('[data-nearby-receive-review]').getByRole('button', { name: '取消', exact: true }).click();
      await sender.reload();
      await sender.getByRole('button', { name: '设置与备份', exact: true }).first().click();
      await sender.locator('[data-settings-entry="wifi-sync"]').click();
      if (interruption === 'cancel-cold-send') {
        await receiver.context().close(); receiver = await open('receiver');
        expect(await send(receiver, { type: 'VAULT_STATUS' })).toBe('locked');
        await send(receiver, { type: 'VAULT_UNLOCK', masterPassword: password });
        await receiver.goto(`${receiver.url().split('?')[0]}?onboarding=wifi`);
      } else await receiver.reload();
      await expect(receiver.locator('[data-first-run-wifi]')).toBeVisible();
      expect(await send(receiver, { type: 'VAULT_LIST_ITEMS' })).toEqual([]);
      if (interruption === 'cancel-send' || interruption === 'cancel-cold-send') {
        await receiver.locator('[data-first-run-wifi]').getByRole('button', { name: '稍后处理', exact: true }).click();
        await receiver.getByRole('button', { name: '设置与备份', exact: true }).first().click();
        await receiver.locator('[data-settings-entry="wifi-sync"]').click();
        await receiver.locator('[data-nearby-preferences] [slot="header"]').click();
        const { chooseOption } = await import('./fixtures/material');
        await chooseOption(receiver.locator('m3e-select[aria-label="同步方向"]'), 'send_only');
      }
      await Promise.all([receiver, sender].map(page => page.locator('.peer-row').getByRole('button', { name: '同步', exact: true }).click()));
      await expect(receiver.locator('[data-nearby-receive-review]')).toBeVisible({ timeout: 40_000 });
      expect(await send(receiver, { type: 'VAULT_LIST_ITEMS' })).toEqual([]);
      await expect(receiver.locator('[data-nearby-receive-review]')).toContainText('包含此前未确认的暂存内容');
      await receiver.screenshot({ path: info.outputPath('retained-consent.png'), fullPage: true });
    }
    if (interruption === 'saved-before-ack') await receiverWorker.evaluate(() => {
      (globalThis as typeof globalThis & { dropReceiveAck?: boolean }).dropReceiveAck = true;
    });
    await receiver.locator('[data-nearby-receive-review]').getByRole('button', { name: '确认接收', exact: true }).click();
    await expect.poll(async () => (await send(receiver, { type: 'VAULT_LIST_ITEMS' })).map((i: any) => i.title), { timeout: 40_000 }).toEqual([item.title]);
    if (interruption === 'saved-before-ack') {
      await expect.poll(() => receiverWorker.evaluate(() => (globalThis as typeof globalThis & { receiveAckDropped?: boolean }).receiveAckDropped)).toBe(true);
      await expect(receiver.getByRole('alert')).toBeVisible();
      await receiver.context().close();
      const reopened = await open('receiver');
      expect(await send(reopened, { type: 'VAULT_STATUS' })).toBe('locked');
      await send(reopened, { type: 'VAULT_UNLOCK', masterPassword: password });
      const saved = await send(reopened, { type: 'VAULT_LIST_ITEMS' });
      expect(saved).toHaveLength(1); expect(saved[0]).toMatchObject({ username: item.username, password: item.password });
      expect(await send(sender, { type: 'VAULT_LIST_ITEMS' })).toHaveLength(1);
      return;
    }
    await expect(receiver.getByRole('region', { name: '同步状态', exact: true }).getByRole('status')).toContainText('同步完成', { timeout: 20_000 });
    const before = await send(receiver, { type: 'VAULT_LIST_ITEMS' });
    expect(before[0]).toMatchObject({ username: item.username, password: item.password });
    await receiver.reload();
    expect(await send(receiver, { type: 'VAULT_LIST_ITEMS' })).toEqual(before);
    expect(await send(sender, { type: 'VAULT_LIST_ITEMS' })).toHaveLength(selected ? 3 : 1);
    // Only-send recovery was verified above. Sending back to the original sender
    // is a different operation and is covered by ordinary Nearby suites.
    if (interruption === 'cancel-send' || interruption === 'cancel-cold-send') return;
    await expect(sender.locator('[data-nearby-result]')).toBeVisible();
    await sender.locator('.nearby-result-dialog').getByRole('button', { name: '知道了', exact: true }).click();
    await Promise.all([receiver, sender].map(page => page.locator('.peer-row').getByRole('button', { name: '同步', exact: true }).click()));
    await expect(receiver.getByRole('region', { name: '同步状态', exact: true }).getByRole('status')).toContainText('同步完成', { timeout: 20_000 });
    await expect(receiver.locator('[data-nearby-receive-review]')).toHaveCount(0);
    expect(await send(receiver, { type: 'VAULT_LIST_ITEMS' })).toEqual(before);
    await receiver.screenshot({ path: info.outputPath('first-wifi-received.png'), fullPage: true });
    if (selected) {
      // Allow notes on the receiver only. No source edit or re-pairing should
      // be needed; the sender still excludes its card.
      for (const page of [receiver, sender]) await page.locator('.nearby-result-dialog').getByRole('button', { name: '知道了', exact:true }).click();
      await receiver.locator('[data-nearby-preferences] [slot="header"]').click();
      await expect(receiver.locator('[data-transfer-category="notes"]')).not.toBeChecked();
      await receiver.locator('[data-transfer-category="notes"]').check();
      await Promise.all([receiver, sender].map(page => page.locator('.peer-row').getByRole('button', { name:'同步', exact:true }).click()));
      const review = receiver.locator('[data-nearby-receive-review]');
      await review.getByRole('button', {name:'确认接收', exact:true}).click({timeout:40_000});
      await expect.poll(async () => (await send(receiver, {type:'VAULT_LIST_ITEMS'})).map((row:{title:string})=>row.title).sort()).toEqual(['Private note',item.title].sort());
      expect(await send(sender, {type:'VAULT_LIST_ITEMS'})).toHaveLength(3);
    }
  } finally { await cleanup(); }
});
