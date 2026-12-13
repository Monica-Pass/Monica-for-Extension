import { expect, test } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';

test('protection controls retain denied clipboard permission and Hello eligibility across refreshes', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    await context.addInitScript(() => {
      const fixture = { permissionAllowed: false, permissionGranted: false, requests: 0, gestures: [] as boolean[], hello: 'unavailable' };
      Object.assign(window, { protectionFixture: fixture });
      chrome.permissions.request = (async () => {
        fixture.requests++; fixture.gestures.push(navigator.userActivation.isActive);
        fixture.permissionGranted = fixture.permissionAllowed;
        return fixture.permissionGranted;
      }) as typeof chrome.permissions.request;
      chrome.permissions.contains = (async () => fixture.permissionGranted) as typeof chrome.permissions.contains;
      chrome.permissions.remove = (async () => { fixture.permissionGranted = false; return true; }) as typeof chrome.permissions.remove;
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (async (message: { type: string }) => {
        if (message.type !== 'VAULT_HELLO_STATUS') return send(message);
        if (fixture.hello === 'error') return { ok: false, error: 'Synthetic Hello refresh failure' };
        return { ok: true, data: {
          native: { supported: fixture.hello !== 'unavailable', available: fixture.hello !== 'unavailable', reason: 'Synthetic device' },
          vaultEnrolled: fixture.hello === 'mismatch', bindingConsistent: fixture.hello !== 'mismatch',
          protectionMode: fixture.hello === 'master' ? 'master-password' : 'device-key', unlockAvailable: false
        } };
      }) as typeof chrome.runtime.sendMessage;
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: '' }))).toMatchObject({ ok: true });
    await page.reload();
    await page.getByRole('button', { name: '设置与备份', exact: true }).click();
    await page.locator('[data-settings-entry="protection"]').click();
    const changeMode = page.getByRole('button', { name: '更改保护方式', exact: true });
    await expect(changeMode).toHaveAttribute('aria-expanded', 'false');
    await changeMode.click();
    const newPassword = page.getByLabel('新主密码', { exact: true });
    const passwordField = page.locator('.settings-password-field').filter({ has: newPassword });
    await newPassword.fill('Synthetic visibility check');
    await passwordField.getByRole('button', { name: '显示密码', exact: true }).click();
    await expect(newPassword).toHaveAttribute('type', 'text');
    await newPassword.fill('');
    await expect(newPassword).toHaveAttribute('type', 'password');
    const autoLock = page.locator('.auto-lock-settings');
    const minutes = autoLock.getByLabel('自动锁定时间（分钟）');
    await expect(minutes).toHaveValue('15');
    await page.evaluate(() => document.fonts.ready);
    const chipGeometry = () => autoLock.locator('m3e-filter-chip').evaluateAll(chips => chips.map(chip => {
      const rect = chip.getBoundingClientRect(), parent = chip.parentElement!.getBoundingClientRect();
      return [rect.x - parent.x, rect.y - parent.y, rect.width, rect.height];
    }));
    const beforeSelection = await chipGeometry();
    await autoLock.getByRole('button', { name: '30 分钟', exact: true }).click();
    await expect(minutes).toHaveValue('30');
    expect(await chipGeometry()).toEqual(beforeSelection);
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_AUTO_LOCK_GET' }))).toMatchObject({ ok: true, data: 15 });
    await autoLock.getByRole('button', { name: '保存锁定时间', exact: true }).click();
    await expect(autoLock.getByRole('status')).toContainText('锁定时间已保存');
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_AUTO_LOCK_GET' }))).toMatchObject({ ok: true, data: 30 });
    const timing = autoLock.getByRole('button', { name: /计时说明/ });
    await timing.focus(); await page.keyboard.press('Enter');
    await expect(autoLock.getByText(/默认 15 分钟/)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(autoLock.getByText(/默认 15 分钟/)).not.toBeVisible();
    const clipboard = page.locator('.clipboard-settings'), toggle = clipboard.getByRole('switch');
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(clipboard.getByRole('alert')).toBeVisible();
    await expect(toggle).not.toBeChecked();
    expect(await worker.evaluate(async () => (await chrome.storage.local.get('monica.clipboard.preferences.v1'))['monica.clipboard.preferences.v1']?.enabled)).not.toBe(true);
    await page.evaluate(() => { (window as any).protectionFixture.permissionAllowed = true; });
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(clipboard.getByRole('alert')).toHaveCount(0);
    await clipboard.getByRole('button', { name: '120 秒', exact: true }).click();
    await expect.poll(() => worker.evaluate(async () => (await chrome.storage.local.get('monica.clipboard.preferences.v1'))['monica.clipboard.preferences.v1'])).toEqual({ enabled: true, seconds: 120 });
    await expect(clipboard.getByRole('button', { name: '120 秒', exact: true })).toHaveJSProperty('selected', true);
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    expect(await page.evaluate(() => (window as any).protectionFixture.gestures)).toEqual([true, true]);
    const hello = page.locator('.windows-hello-card');
    const enroll = hello.getByRole('button', { name: '注册 Windows Hello 本机凭据', exact: true });
    await expect(enroll).toBeDisabled();
    for (const state of ['master', 'ready', 'mismatch', 'error']) {
      await page.evaluate(value => { (window as any).protectionFixture.hello = value; }, state);
      await hello.getByRole('button', { name: '刷新状态', exact: true }).click();
      if (state === 'ready') await expect(enroll).toBeEnabled();
      else if (state === 'mismatch') {
        await expect(enroll).toHaveCount(0);
        await expect(hello.getByRole('button', { name: '撤销本机绑定', exact: true })).toBeEnabled();
        await expect(hello).toContainText('绑定异常');
      } else {
        await expect(enroll).toBeDisabled();
        if (state === 'error') await expect(hello.getByRole('alert')).toContainText('Synthetic Hello refresh failure');
      }
    }
  } finally { await context.close(); }
});
