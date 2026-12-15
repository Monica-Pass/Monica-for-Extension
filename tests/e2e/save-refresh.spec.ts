import { expect, test } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';

test('a rejected save keeps the draft, a rejected refresh never repeats the write', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true, locale: 'zh-CN', reducedMotion: 'reduce',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    await context.setOffline(true);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const root = `chrome-extension://${new URL(worker.url()).host}`;
    const manager = await context.newPage();
    await manager.goto(`${root}/index.html`);
    expect(await manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: '' }))).toMatchObject({ ok: true });
    await manager.reload();
    await manager.getByRole('navigation').getByRole('button', { name: /^登录项/ }).click();
    await manager.getByRole('button', { name: '新建', exact: true }).click();
    const title = manager.locator('[data-login-name]');
    await title.fill('Café Nord Demo');
    await manager.evaluate(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      const counts = { attempts: 0, writes: 0, snapshots: 0, preferences: 0 };
      (window as any).__saveCounts = counts;
      chrome.runtime.sendMessage = (async (request: { type: string }) => {
        if (request.type === 'VAULT_UPSERT_ITEM') {
          if (++counts.attempts === 1) return { ok: false, error: 'Synthetic rejected write' };
          const response = await send(request);
          if (response.ok) counts.writes++;
          return response;
        }
        if (counts.writes && request.type === 'VAULT_HOME_GET') counts.preferences++;
        if (counts.writes && request.type === 'VAULT_ITEM_SNAPSHOT') {
          const read = ++counts.snapshots;
          if (read === 1 || read === 3) return { ok: false, error: 'Synthetic failed read' };
          const response = await send(request);
          (window as any).__savedDelta = { delta: response.data?.delta, count: response.data?.items.length };
          if (read === 2) await new Promise<void>(resolve => { (window as any).__releaseOldRead = resolve; });
          return response;
        }
        return send(request);
      }) as typeof chrome.runtime.sendMessage;
    });
    const save = manager.locator('[data-credential-save]');
    await save.click();
    await expect(manager.getByText('Synthetic rejected write')).toBeVisible();
    await expect(title).toHaveValue('Café Nord Demo');
    await save.click();
    await expect(save).toBeHidden();
    await expect(manager.locator('[data-item-id]')).toHaveCount(1);
    await expect.poll(() => manager.evaluate(() => (window as any).__saveCounts)).toEqual({ attempts: 2, writes: 1, snapshots: 2, preferences: 0 });
    await expect.poll(() => manager.evaluate(() => (window as any).__savedDelta)).toEqual({ delta: true, count: 1 });
    // Let the first save's snapshot finish only after a second write. Its
    // stale success must not consume the second write's single read retry.
    await manager.getByRole('button', { name: '查看Café Nord Demo详情', exact: true }).click();
    await manager.locator('.detail-dialog').getByRole('button', { name: '编辑', exact: true }).click();
    await title.fill('Café Nord Updated');
    await save.click();
    await expect(save).toBeHidden();
    const row = manager.locator('[data-item-id]');
    await expect(row).toContainText('Café Nord Updated');
    await manager.evaluate(() => (window as any).__releaseOldRead());
    await expect.poll(() => manager.evaluate(() => (window as any).__saveCounts)).toEqual({ attempts: 3, writes: 2, snapshots: 4, preferences: 0 });
    await expect(row).toContainText('Café Nord Updated');
    const stored = await manager.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'VAULT_LIST_ITEMS' })).data.map((item: { id: string }) => item.id));
    expect(stored).toHaveLength(1);
    const popup = await context.newPage();
    await popup.goto(`${root}/popup.html`);
    for (const query of ['cafe', 'Nord Café', 'not-a-match']) {
      await manager.getByLabel('搜索密码库', { exact: true }).fill(query);
      await popup.getByRole('searchbox').fill(query);
      const count = query === 'not-a-match' ? 0 : 1;
      await expect(manager.locator('[data-item-id]')).toHaveCount(count);
      await expect(popup.getByText('Café Nord Updated', { exact: true })).toHaveCount(count);
    }
  } finally { await context.close(); }
});
