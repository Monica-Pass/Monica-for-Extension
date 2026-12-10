import { chromium, expect, test } from '@playwright/test';
import path from 'node:path';

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`M3E icon circles and shadow animations respect ${reducedMotion}`, async ({}, info) => {
    const extension = path.resolve('dist');
    const context = await chromium.launchPersistentContext(info.outputPath('profile'), {
      channel: 'chromium', headless: true, locale: 'en-US', reducedMotion,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
    });
    try {
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
      const page = await context.newPage();
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      const action = page.locator('.first-run-actions > button').first();
      const shape = action.locator('m3e-shape');
      await expect(shape).toHaveAttribute('name', 'circle');
      const restingClip = await shape.evaluate(el => getComputedStyle(el.shadowRoot!.querySelector('.wrapper')!).clipPath);
      expect(restingClip).toMatch(/^polygon\(/);
      await action.hover();
      await expect(shape).toHaveAttribute('name', 'circle');
      await action.focus();
      expect(await shape.evaluate(el => getComputedStyle(el.shadowRoot!.querySelector('.wrapper')!).clipPath)).toBe(restingClip);
      // Probe the registered loading component inside the real app theme. Startup
      // loading is too brief to reliably sample its Shadow DOM across machines.
      await page.locator('.first-run-start').evaluate(el => {
        const indicator = document.createElement('m3e-loading-indicator');
        indicator.className = 'inline-loading-indicator';
        indicator.setAttribute('aria-hidden', 'true');
        el.append(indicator);
      });
      const indicator = page.locator('.first-run-start m3e-loading-indicator');
      await expect(indicator.locator('.container')).toHaveClass(/animate/);
      const motion = await indicator.evaluate(el => {
        const active = el.shadowRoot!.querySelector('.active-indicator')!;
        const wrapper = el.shadowRoot!.querySelector('.active-indicator-wrapper')!;
        return {
          active: getComputedStyle(active).animationName,
          wrapper: getComputedStyle(wrapper).animationName,
          transition: getComputedStyle(active).transitionDuration,
          size: el.getBoundingClientRect().width
        };
      });
      expect(motion.size).toBe(20);
      if (reducedMotion === 'reduce') {
        expect(motion).toMatchObject({ active: 'none', wrapper: 'none', transition: '0s' });
        expect(await action.evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0s');
      } else {
        expect(motion.active.split(',').map(name => name.trim())).toEqual(expect.arrayContaining(['morph', 'rotate-inner']));
        expect(motion.wrapper).toBe('rotate-outer');
        expect(await action.evaluate(el => getComputedStyle(el).transitionDuration)).not.toBe('0s');
      }
    } finally {
      await context.close();
    }
  });
}

test('locking removes a revealed detail on the first locked frame with motion enabled', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await chromium.launchPersistentContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'en-US', reducedMotion: 'no-preference',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const secret = 'synthetic-motion-revealed-secret';
    expect(await page.evaluate(async password => {
      const setup = await chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: 'Synthetic motion test master password' });
      if (!setup.ok) return setup;
      const now = new Date().toISOString();
      return chrome.runtime.sendMessage({ type: 'VAULT_UPSERT_ITEM', item: {
        id: 'motion-login', kind: 'login', title: 'Motion security fixture', username: 'fixture@example.test', password,
        uris: ['https://motion.example.test'], favorite: false, notes: '', providerRefs: [], customFields: [], createdAt: now, updatedAt: now
      } });
    }, secret)).toMatchObject({ ok: true });
    await page.reload();
    await page.getByRole('button', { name: 'View details for Motion security fixture', exact: true }).click();
    const detail = page.locator('.detail-dialog');
    await expect(detail).toBeVisible();
    await detail.getByRole('button', { name: /Show.*Password/i }).click();
    await expect(detail.getByText(secret, { exact: true })).toBeVisible();
    const firstLockedFrame = await page.evaluate(async password => {
      const observation = new Promise<{ detailCount: number; secretPresent: boolean }>((resolve, reject) => {
        const timeout = setTimeout(() => { observer.disconnect(); reject(new Error('Locked view never appeared')); }, 5000);
        const observer = new MutationObserver(() => {
          if (!document.querySelector('.vault-auth')) return;
          observer.disconnect();
          requestAnimationFrame(() => {
            clearTimeout(timeout);
            resolve({ detailCount: document.querySelectorAll('.detail-dialog').length, secretPresent: document.body.textContent?.includes(password) ?? false });
          });
        });
        observer.observe(document.body, { childList: true, subtree: true });
      });
      const locked = await chrome.runtime.sendMessage({ type: 'VAULT_LOCK' });
      if (!locked.ok) throw new Error('Synthetic lock failed');
      return observation;
    }, secret);
    expect(firstLockedFrame).toEqual({ detailCount: 0, secretPresent: false });
    await expect(page.locator('.vault-auth')).toBeVisible();
    await expect(detail).toHaveCount(0);
  } finally {
    await context.close();
  }
});
