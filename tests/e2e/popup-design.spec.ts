import { expect, test } from '@playwright/test';
import { M3eShapeElement } from '@m3e/web/shape';
import { M3eLoadingIndicatorElement } from '@m3e/web/loading-indicator';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';

test('built popup preserves upstream M3E paths and respects reduced motion', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, reducedMotion: 'reduce',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
    const components = [
      ['m3e-shape', '.wrapper', M3eShapeElement.styles],
      ['m3e-loading-indicator', '.active-indicator', M3eLoadingIndicatorElement.styles]
    ] as const;
    for (const [tag, selector, upstream] of components) {
      const actual = await popup.evaluate(async ({ tag, selector }) => {
        const component = await customElements.whenDefined(tag) as CustomElementConstructor & { elementStyles: unknown[] };
        const element = document.createElement(tag);
        if (tag === 'm3e-shape') element.setAttribute('name', 'flower');
        document.body.append(element);
        await new Promise(requestAnimationFrame);
        const style = getComputedStyle(element.shadowRoot!.querySelector(selector)!);
        return { css: component.elementStyles.map(String).join(''), clipped: style.clipPath.startsWith('polygon('),
          animation: style.animationName, transition: style.transitionDuration };
      }, { tag, selector });
      // Compare the unbundled library with the extension, including each path's name and point order.
      const paths = (css: string) => css.match(/(?:\[name="[^"]+"\]|--_polygon-[\w-]+:|polygon\([^)]+\))/g) ?? [];
      const digest = (css: string) => createHash('sha256').update(JSON.stringify(paths(css))).digest('hex');
      const expected = [upstream].flat(Infinity).map(String).join('');
      expect(expected).toContain('polygon(');
      expect(digest(actual.css), tag).toBe(digest(expected));
      expect(actual).toMatchObject({ clipped: true, animation: 'none', transition: '0s' });
    }
  } finally { await context.close(); }
});

test('unlock surfaces report Caps Lock before typing and forget it when focus leaves the window', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', colorScheme: 'dark',
    viewport: { width: 360, height: 600 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    const page = await context.newPage();
    await page.goto(`${base}/index.html`);
    const send = (message: object) => page.evaluate(input => chrome.runtime.sendMessage(input), message);
    const masterPassword = 'Synthetic unlock status test';
    expect(await send({ type: 'VAULT_SETUP', masterPassword })).toMatchObject({ ok: true });
    expect(await send({ type: 'VAULT_LOCK' })).toMatchObject({ ok: true });

    for (const surface of ['index.html', 'index.html?surface=sidepanel', 'popup.html']) {
      await page.goto(`${base}/${surface}`);
      const input = page.getByLabel('主密码', { exact: true });
      const hint = page.locator('#unlock-caps-lock');
      await expect(hint).toBeVisible();
      await expect(input).toHaveAccessibleDescription('轻按 Shift 查看大小写锁定状态');
      await input.press('Shift');
      await expect(hint).toHaveText('大写锁定已关闭');
      // Playwright's keyboard does not toggle the operating system's Caps Lock.
      await input.dispatchEvent('keydown', { key: 'CapsLock', modifierCapsLock: true });
      await expect(hint).toHaveText('大写锁定已开启');
      await expect(input).toHaveValue('');
      await expect(input).toHaveAttribute('type', 'password');
      await input.dispatchEvent('keyup', { key: 'CapsLock', modifierCapsLock: false });
      await expect(hint).toHaveText('大写锁定已关闭');
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await expect(hint).toHaveText('轻按 Shift 查看大小写锁定状态');
      await input.fill(masterPassword);
      await input.press('Enter');
      await expect(hint).toHaveCount(0);
      expect(await send({ type: 'VAULT_STATUS' })).toMatchObject({ ok: true, data: 'unlocked' });
      expect(await send({ type: 'VAULT_LOCK' })).toMatchObject({ ok: true });
    }
  } finally { await context.close(); }
});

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
