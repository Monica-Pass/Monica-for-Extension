import { expect, test, type Page, type TestInfo } from '@playwright/test';
import path from 'node:path';
import { launchEdgeContext } from './fixtures/edge';

const master = 'Synthetic UX recheck master';
async function launch(info: TestInfo, deviceKey = false) {
  const extension = path.resolve(process.env.MONICA_UX_EXTENSION || 'dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1100, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(() => {
      const connect = chrome.runtime.connectNative.bind(chrome.runtime);
      chrome.runtime.connectNative = name => connect(name === 'com.monica_pass.mdbx2' ? 'com.monica_pass.missing_ux_recheck' : name);
    });
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await page.getByRole('button', { name: '创建密码库', exact: true }).click();
    if (!deviceKey) {
      await page.getByLabel('主密码', { exact: true }).fill(master);
      await page.getByLabel('确认主密码', { exact: true }).fill(master);
    }
    await page.getByRole('button', { name: '创建并解锁', exact: true }).click();
    await expect(page.locator('#primary-navigation')).toBeVisible();
    return { context, page };
  } catch (error) { await context.close(); throw error; }
}
async function backup(page: Page) {
  await page.getByRole('button', { name: '设置与备份', exact: true }).click();
  await page.locator('[data-settings-entry="backup"]').click();
  await page.getByRole('button', { name: '备份全部数据与恢复', exact: true }).click();
  return page.locator('[data-unified-backup]');
}

test('choosing a restore file separates backup generation and cancel returns to a clean form', async ({}, info) => {
  const { context, page } = await launch(info);
  try {
    const dialog = await backup(page);
    const secret = 'Synthetic recheck backup password';
    await dialog.getByLabel('备份密码 *', { exact: true }).fill(secret);
    await dialog.getByLabel('确认备份密码 *', { exact: true }).fill(secret);
    await expect(dialog.getByRole('button', { name: '验证并生成备份', exact: true })).toBeDisabled();
    await dialog.getByLabel('当前主密码', { exact: true }).fill(master);
    await dialog.getByRole('button', { name: '验证并生成备份', exact: true }).click();
    const pending = page.waitForEvent('download');
    await dialog.getByRole('button', { name: '保存统一备份', exact: true }).click();
    const archive = info.outputPath('synthetic.monica-backup');
    await (await pending).saveAs(archive);
    await dialog.getByRole('button', { name: '重新生成', exact: true }).click();
    await dialog.locator('[data-unified-file]').setInputFiles(archive);
    await expect(dialog.getByRole('button', { name: '验证并生成备份', exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('当前主密码', { exact: true })).toHaveCount(0);
    await dialog.getByLabel('备份密码', { exact: true }).fill(secret);
    await dialog.getByRole('button', { name: '解密并核对备份', exact: true }).click();
    await expect(dialog.locator('[data-unified-inventory]')).toContainText('Monica 本地库');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await expect(dialog.locator('[data-unified-inventory]')).toHaveCount(0);
    await expect(dialog.getByLabel('当前主密码', { exact: true })).toHaveValue('');
    await expect(dialog.getByLabel('备份密码 *', { exact: true })).toHaveValue('');
    await expect(dialog.getByRole('button', { name: '验证并生成备份', exact: true })).toBeDisabled();
    // The same dialog can select a file again; cancelling before decrypt clears its password too.
    await dialog.locator('[data-unified-file]').setInputFiles(archive);
    await dialog.getByLabel('备份密码', { exact: true }).fill(secret);
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await expect(dialog.getByLabel('备份密码 *', { exact: true })).toHaveValue('');
    await dialog.locator('[data-unified-file]').setInputFiles(archive);
    await dialog.getByLabel('备份密码', { exact: true }).fill('Wrong synthetic password');
    await dialog.getByRole('button', { name: '解密并核对备份', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(dialog.getByLabel('当前主密码', { exact: true })).toHaveValue('');
  } finally { await context.close(); }
});

test('device-key backup explains unavailable authentication instead of promising Windows Hello', async ({}, info) => {
  const { context, page } = await launch(info, true);
  try {
    const dialog = await backup(page);
    await expect(dialog).toContainText('请先在解锁与保护中设置主密码或注册 Windows Hello，再验证导出。');
    await expect(dialog).not.toContainText('继续后，Windows Hello 将验证你的身份。');
    await dialog.getByLabel('备份密码 *', { exact: true }).fill('Synthetic backup secret');
    await dialog.getByLabel('确认备份密码 *', { exact: true }).fill('Synthetic backup secret');
    await expect(dialog.getByRole('button', { name: '验证并生成备份', exact: true })).toBeDisabled();
    await page.setViewportSize({ width: 320, height: 800 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await dialog.getByRole('alert').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('device-key-backup.png') });
  } finally { await context.close(); }
});

for (const completedKind of ['pairing', 'sync'] as const) test(`Wi-Fi ${completedKind} completion reports its actual outcome`, async ({}, info) => {
  const { context, page } = await launch(info);
  try {
    // UI contract: real manager/preferences, synthetic pairing and progress replies.
    // This deliberately does not install a helper or claim a real peer transfer.
    await page.evaluate(completedKind => {
      const connect = chrome.runtime.connect.bind(chrome.runtime);
      chrome.runtime.connect = ((options: chrome.runtime.ConnectInfo) => {
        const port = connect(options);
        if (options.name !== 'monica-nearby-manager-v1') return port;
        const listeners = new Set<(message: any) => void>();
        port.onMessage.addListener(message => listeners.forEach(listener => listener(message)));
        return { ...port, onDisconnect: port.onDisconnect, disconnect: () => port.disconnect(),
          onMessage: { addListener: (listener: (message: any) => void) => listeners.add(listener), removeListener: (listener: (message: any) => void) => listeners.delete(listener) },
          postMessage: (request: any) => {
            if (request.type === 'pair' || request.type === 'progress') {
              const data = request.type === 'pair' ? { phase: 'pairing', kind: 'pairing' } : { phase: 'completed', kind: completedKind };
              queueMicrotask(() => listeners.forEach(listener => listener({ id: request.id, ok: true, data })));
            } else port.postMessage(request);
          }
        } as unknown as chrome.runtime.Port;
      }) as typeof chrome.runtime.connect;
    }, completedKind);
    await page.getByRole('button', { name: '设置与备份', exact: true }).click();
    await page.locator('[data-settings-entry="wifi-sync"]').click();
    await page.getByRole('button', { name: '显示本机邀请', exact: true }).click();
    await expect(page.locator('[data-nearby-phase]')).toContainText(completedKind === 'pairing' ? '配对成功，尚未同步数据' : '同步完成');
    if (completedKind === 'pairing') {
      await expect(page.locator('[data-nearby-steps]')).not.toContainText('本次同步已完成。');
      await expect(page.locator('[data-nearby-steps] li').nth(2)).toContainText('配对后选择设备开始同步');
    } else await expect(page.locator('[data-nearby-steps] li').nth(2)).toContainText('本次同步已完成。');
    const items = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LIST_ITEMS' }));
    expect(items).toMatchObject({ ok: true, data: [] });
  } finally { await context.close(); }
});
