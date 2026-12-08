import { expect, test } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';

test('popup password reveal resets after clearing, unlocking and relocking without helper actions submitting', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true,
    locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 390, height: 600 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    await context.route('https://popup-design.example.test/**', route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><title>Popup design fixture</title><label>Username<input autocomplete="username"></label><label>Password<input type="password" autocomplete="current-password"></label>'
    }));
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    const manager = await context.newPage();
    await manager.goto(`${base}/index.html`);
    const send = (message: object) => manager.evaluate(input => chrome.runtime.sendMessage(input), message);
    const masterPassword = 'Synthetic popup reveal regression password';
    expect(await send({ type: 'VAULT_SETUP', masterPassword })).toMatchObject({ ok: true });
    expect(await send({ type: 'VAULT_LOCK' })).toMatchObject({ ok: true });
    const site = await context.newPage();
    await site.goto('https://popup-design.example.test/login');
    const popup = await context.newPage();
    await popup.addInitScript(() => {
      const state = window as typeof window & { popupUnlockRequests: number };
      state.popupUnlockRequests = 0;
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = ((request: { type?: string }) => {
        if (request.type === 'VAULT_UNLOCK') state.popupUnlockRequests++;
        return send(request);
      }) as typeof chrome.runtime.sendMessage;
    });
    await site.bringToFront();
    await popup.goto(`${base}/popup.html`);
    const input = popup.getByLabel('主密码', { exact: true });
    const attempts = () => popup.evaluate(() => (window as typeof window & { popupUnlockRequests: number }).popupUnlockRequests);
    await expect(input).toHaveAttribute('type', 'password');
    await expect(popup.getByText('设备密钥模式可留空解锁。', { exact: true })).not.toBeVisible();
    await expect(popup.getByRole('button', { name: '显示密码', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await input.fill('Wrong synthetic password');
    await popup.getByRole('button', { name: '显示密码', exact: true }).click();
    await expect(input).toHaveAttribute('type', 'text');
    await expect(popup.getByRole('button', { name: '隐藏密码', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const help = popup.getByRole('button', { name: '解锁说明', exact: true });
    await help.click();
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await help.click();
    expect(await attempts()).toBe(0);
    expect(await send({ type: 'VAULT_STATUS' })).toMatchObject({ ok: true, data: 'locked' });
    await popup.getByRole('button', { name: '解锁', exact: true }).click();
    await expect(popup.locator('.popup-status')).not.toBeEmpty();
    expect(await attempts()).toBe(1);
    expect(await send({ type: 'VAULT_STATUS' })).toMatchObject({ ok: true, data: 'locked' });
    await input.fill('');
    await expect(input).toHaveAttribute('type', 'password');
    await input.fill(masterPassword);
    await popup.getByRole('button', { name: '显示密码', exact: true }).click();
    await help.click();
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await popup.getByRole('button', { name: '解锁', exact: true }).click();
    await expect(popup.locator('.popup-unlock')).toHaveCount(0);
    await expect(popup.getByRole('searchbox')).toBeVisible();
    expect(await attempts()).toBe(2);
    expect(await send({ type: 'VAULT_LOCK' })).toMatchObject({ ok: true });
    await expect(input).toHaveValue('');
    await expect(input).toHaveAttribute('type', 'password');
    await expect(popup.getByRole('button', { name: '显示密码', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(help).toHaveAttribute('aria-expanded', 'false');
    expect(await send({ type: 'VAULT_STATUS' })).toMatchObject({ ok: true, data: 'locked' });
  } finally { await context.close(); }
});

test('popup still unlocks a device-key vault with an empty password', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', reducedMotion: 'reduce',
    viewport: { width: 320, height: 600 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    const manager = await context.newPage();
    await manager.goto(`${base}/index.html`);
    const send = (message: object) => manager.evaluate(input => chrome.runtime.sendMessage(input), message);
    expect(await send({ type: 'VAULT_SETUP', masterPassword: '' })).toMatchObject({ ok: true });
    expect(await send({ type: 'VAULT_LOCK' })).toMatchObject({ ok: true });

    const popup = await context.newPage();
    await popup.goto(`${base}/popup.html`);
    await popup.getByRole('button', { name: '解锁', exact: true }).click();
    await expect(popup.getByRole('searchbox')).toBeVisible();
    expect(await send({ type: 'VAULT_STATUS' })).toMatchObject({ ok: true, data: 'unlocked' });
  } finally { await context.close(); }
});
