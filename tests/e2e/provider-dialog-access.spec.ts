import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';
import { dialogContent } from './fixtures/material';

const auditViewports = [
  { width: 390, height: 720, fontSize: '150%' },
  { width: 320, height: 900, fontSize: '200%' }
];

async function providerPage(profile: string, viewport: { width: number; height: number }) {
  const extension = path.resolve('dist');
  const context = await launchTestContext(profile, {
    channel: 'chromium', headless: true, locale: 'zh-CN',
    reducedMotion: 'reduce', viewport,
    args: ['--window-size=1440,1000', '--no-first-run', '--no-default-browser-check',
      `--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    expect(await page.evaluate(() => chrome.runtime.sendMessage({
      type: 'VAULT_SETUP', masterPassword: 'Synthetic provider dialog accessibility password'
    }))).toMatchObject({ ok: true });
    await page.reload();
    await page.locator('.shell').waitFor();
    return { context, page };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function enterProviders(page: Page) {
  const nav = page.getByRole('button', { name: '打开导航', exact: true });
  if (await nav.isVisible()) await nav.click();
  await page.locator('.sidebar').getByRole('button', { name: '密码源', exact: true }).click();
}

function isFocused(target: Locator) {
  return target.evaluate(node => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    for (let current = active; current; ) {
      if (current === node) return true;
      const root = current.getRootNode();
      current = current.assignedSlot ?? current.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
    }
    return false;
  });
}

// isVisible and click({trial:true}) do not prove the user can reach a clipped
// action by scrolling. Require real hit testing at the center of the control.
function isHitTarget(target: Locator) {
  return target.evaluate(node => {
    const box = node.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight + 1 && (hit === node || node.contains(hit));
  });
}

for (const { width, height, fontSize } of auditViewports) {
  test(`Bitwarden bottom actions can be reached by scrolling at ${width}px and ${fontSize} text`, async ({}, info) => {
    const { context, page } = await providerPage(info.outputPath('profile'), { width: 1440, height: 900 });
    try {
      await enterProviders(page);
      await page.setViewportSize({ width, height });
      await page.evaluate(size => { document.documentElement.style.fontSize = size; }, fontSize);
      await page.getByRole('button', { name: /连接 Bitwarden/ }).click();
      const dialog = dialogContent(page, { name: '连接 Bitwarden', exact: true });
      await expect(dialog).toBeVisible();
      const submit = dialog.getByRole('button', { name: '登录并连接', exact: true });
      const cancel = dialog.getByRole('button', { name: '取消', exact: true });
      await page.mouse.move(width / 2, height * 0.68);
      await page.mouse.wheel(0, 2400);
      await expect.poll(() => isHitTarget(submit), { message: 'The submit button must be mouse reachable after scrolling' }).toBe(true);
      await expect.poll(() => isHitTarget(cancel), { message: 'The cancel button must be mouse reachable after scrolling' }).toBe(true);
      await page.screenshot({ path: info.outputPath('bitwarden-wheel.png') });
    } finally {
      await context.close();
    }
  });
}

const providerCases = [
  { provider: 'Bitwarden', close: '关闭', submit: '登录并连接' },
  { provider: 'KeePass', close: '关闭 KeePass 设置', submit: '解锁并连接' }
];

for (const { provider, close, submit } of providerCases) {
  test(`${provider} Tab reaches both footer actions and wraps only at the boundaries`, async ({}, info) => {
    const { context, page } = await providerPage(info.outputPath('profile'), { width: 1440, height: 900 });
    try {
      await enterProviders(page);
      const opener = page.getByRole('button', { name: new RegExp(`连接 ${provider}`) });
      await opener.click();
      const dialog = dialogContent(page, { name: `连接 ${provider}`, exact: true });
      const closeButton = dialog.getByRole('button', { name: close, exact: true });
      const cancelButton = dialog.getByRole('button', { name: '取消', exact: true });
      const submitButton = dialog.getByRole('button', { name: submit, exact: true });
      await closeButton.focus();
      await expect.poll(() => isFocused(closeButton)).toBe(true);
      let reachedCancel = false, reachedSubmit = false, wrapped = false;
      for (let index = 0; index < 36; index++) {
        await page.keyboard.press('Tab');
        expect(await isFocused(dialog), `Focus left the ${provider} dialog on Tab ${index + 1}`).toBe(true);
        reachedCancel ||= await isFocused(cancelButton);
        reachedSubmit ||= await isFocused(submitButton);
        if (await isFocused(closeButton)) {
          wrapped = true;
          break;
        }
      }
      expect({ reachedCancel, reachedSubmit, wrapped }).toEqual({ reachedCancel: true, reachedSubmit: true, wrapped: true });
      await page.keyboard.press('Shift+Tab');
      await expect.poll(() => isFocused(submitButton)).toBe(true);
      await page.keyboard.press('Shift+Tab');
      await expect.poll(() => isFocused(cancelButton)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => isFocused(opener)).toBe(true);
    } finally {
      await context.close();
    }
  });
}
