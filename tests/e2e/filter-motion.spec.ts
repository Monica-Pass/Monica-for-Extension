import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { launchTestContext } from './fixtures/edge';
import { dialogContent, dialogSurface } from './fixtures/material';

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`quick filter press and selection keep the dialog stable with motion ${reducedMotion}`, async ({}, info) => {
    const extension = resolve('dist');
    const context = await launchTestContext(info.outputPath('profile'), { channel: 'chromium', headless: true,
      locale: 'zh-CN', viewport: { width: 1280, height: 900 }, reducedMotion,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
    try {
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
      const page = await context.newPage(); await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: 'Synthetic filter motion master password' }))).toMatchObject({ ok: true });
      await page.reload(); await page.getByRole('button', { name: '筛选', exact: true }).click();
      await page.evaluate(() => document.fonts.ready);
      const dialog = dialogContent(page, { name: '筛选密码库', exact: true });
      const surface = dialogSurface(dialog), row = dialog.locator('.filter-chip-row');
      for (const [width, height] of [[1280, 900], [1226, 442], [720, 900], [360, 900]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(large => { document.documentElement.style.fontSize = large ? '200%' : ''; }, width === 360);
        for (const label of ['笔记', 'Passkey', '收藏']) {
          const option = row.getByRole('button', { name: label, exact: true }).or(row.getByRole('checkbox', { name: label, exact: true }));
          await option.hover();
          // Let the entrance finish before measuring a separate press interaction.
          await page.waitForTimeout(300);
          const baseline = await surface.boundingBox();
          const rowBefore = await row.boundingBox();
          const wasSelected = await option.getAttribute('aria-pressed');
          await page.mouse.down();
          await page.waitForTimeout(120);
          const pressed = await surface.boundingBox(), rowPressed = await row.boundingBox();
          await page.mouse.up();
          await page.waitForTimeout(300);
          const released = await surface.boundingBox(), rowReleased = await row.boundingBox();
          await expect(option).toHaveAttribute('aria-pressed', String(wasSelected !== 'true'));
          await expect(option).toHaveJSProperty('selected', wasSelected !== 'true');
          expect(baseline!.height).toBeGreaterThan(0);
          await info.attach(`${width}-${label}-geometry`, { contentType: 'application/json', body: JSON.stringify({ baseline, pressed, released, rowBefore, rowPressed, rowReleased }) });
          for (const actual of [pressed, released]) {
            expect(Math.abs(actual!.y - baseline!.y), `${label}: dialog must not jump`).toBeLessThanOrEqual(1);
            expect(Math.abs(actual!.height - baseline!.height), `${label}: dialog must not resize`).toBeLessThanOrEqual(1);
          }
          for (const actual of [rowPressed, rowReleased]) expect(Math.abs(actual!.height - rowBefore!.height)).toBeLessThanOrEqual(1);
          expect(await row.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
        }
      }
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
      const chips = row.getByRole('button');
      await dialog.getByRole('button', { name: '关闭筛选', exact: true }).focus();
      for (const chip of await chips.all()) {
        await page.keyboard.press('Tab');
        await expect(chip).toBeFocused();
        const selected = await chip.getAttribute('aria-pressed');
        await page.keyboard.press('Space');
        await expect(chip).toHaveAttribute('aria-pressed', String(selected !== 'true'));
        await page.keyboard.press('Enter');
        await expect(chip).toHaveAttribute('aria-pressed', selected!);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole('button', { name: '筛选', exact: true })).toBeFocused();
      await page.getByRole('button', { name: '筛选', exact: true }).click();
      await expect(page.locator('.shell')).toHaveAttribute('inert', '');
      const firstLockedFrame = await page.evaluate(async () => {
        const observation = new Promise<number>((resolve, reject) => {
          const timeout = setTimeout(() => { observer.disconnect(); reject(new Error('Locked view never appeared')); }, 5000);
          const observer = new MutationObserver(() => {
            if (!document.querySelector('.vault-auth')) return;
            observer.disconnect();
            requestAnimationFrame(() => { clearTimeout(timeout); resolve(document.querySelectorAll('.filter-dialog').length); });
          });
          observer.observe(document.body, { childList: true, subtree: true });
        });
        const locked = await chrome.runtime.sendMessage({ type: 'VAULT_LOCK' });
        if (!locked.ok) throw new Error('Synthetic lock failed');
        return observation;
      });
      expect(firstLockedFrame).toBe(0);
    } finally { await context.close(); }
  });
}
