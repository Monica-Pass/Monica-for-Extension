import { expect, test as base, type BrowserContext, type Page, type Worker } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';
import { projectLogins } from './fixtures/project-logins';

const host = '#monica-inline-autofill-host';
const destination = 'https://manual.example.test/login?private-token=not-to-save#form';
const html = `<!doctype html><meta charset="utf-8"><style>body{font:16px system-ui;padding:24px}form{display:grid;gap:12px;max-width:320px;margin:20px}input{height:40px}iframe{width:380px;height:440px}</style>
<form id="untouched"><input id="other-user" autocomplete="username"><input id="other-pass" type="password" autocomplete="current-password"></form>
<form id="target"><input id="user" autocomplete="username"><input id="pass" type="password" autocomplete="current-password"></form>`;
interface App { context: BrowserContext; manager: Page; worker: Worker; extensionId: string; }
const test = base.extend<{ app: App }>({
  app: async ({}, use, info) => {
    const extension = path.resolve('dist');
    const context = await launchTestContext(info.outputPath('p'), { channel: 'chromium', headless: true, locale: 'zh-CN', viewport: { width: 1000, height: 900 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
    try {
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
      const extensionId = new URL(worker.url()).host;
      const manager = await context.newPage();
      await manager.goto(`chrome-extension://${extensionId}/index.html`);
      expect(await manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: 'Manual synthetic password' }))).toMatchObject({ ok: true });
      const now = new Date().toISOString();
      const rows = Array.from({ length: 24 }, (_, index) => ({ id: `manual-${index}`, kind: 'login', title: `Unmatched account ${String(index).padStart(2, '0')}`,
        username: `alice${index}@example.test`, password: `manual-synthetic-${index}`, uris: ['https://original.example.org'], notes: 'Private synthetic note', favorite: false,
        createdAt: now, updatedAt: now, providerRefs: [], customFields: [] }));
      const projects = projectLogins('https://original.example.org').map(item => ({ ...item, uris: ['https://original.example.org'] }));
      expect(await manager.evaluate(items => chrome.runtime.sendMessage({ type: 'VAULT_IMPORT_ITEMS', items }), [...rows, ...projects])).toMatchObject({ ok: true });
      await context.route('https://manual.example.test/**', route => route.fulfill({ contentType: 'text/html', body: html }));
      await context.route('https://frame.example.net/**', route => route.fulfill({ contentType: 'text/html', body: html }));
      await use({ context, manager, worker, extensionId });
    } finally { await context.close(); }
  }
});

interface DomNode { nodeId: number; attributes?: string[]; children?: DomNode[]; shadowRoots?: DomNode[]; }
function flatten(node: DomNode): DomNode[] { return [node, ...(node.children || []).flatMap(flatten), ...(node.shadowRoots || []).flatMap(flatten)]; }
async function menu(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const document = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const node = flatten(document.root).find(node => node.attributes?.includes('monica-inline-autofill-host'));
    expect(node?.shadowRoots?.[0]).toBeTruthy();
    const resolved = await cdp.send('DOM.resolveNode', { nodeId: node!.shadowRoots![0].nodeId });
    const result = await cdp.send('Runtime.callFunctionOn', { objectId: resolved.object.objectId, returnByValue: true,
      functionDeclaration: `function(){return {text:this.textContent,buttons:[...this.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return {text:b.textContent,x:r.x+r.width/2,y:r.y+r.height/2}})}}` });
    return result.result.value as { text: string; buttons: Array<{ text: string; x: number; y: number }> };
  } finally { await cdp.detach(); }
}
async function target(app: App) {
  const page = await app.context.newPage();
  await page.goto(destination);
  return page;
}
async function chooser(app: App, page: Page) {
  await page.bringToFront();
  await page.locator('#user').click();
  await expect(page.locator(host)).toBeVisible();
  expect((await menu(page)).text).not.toContain('Unmatched account');
  const action = (await menu(page)).buttons.find(button => button.text === '选择其他账号');
  expect(action).toBeDefined();
  const created = app.context.waitForEvent('page');
  await page.mouse.click(action!.x, action!.y);
  const picker = await created;
  await picker.waitForURL('**/autofill-picker.html?request=*');
  await expect(picker.locator('.picker-destination-origin[title="https://manual.example.test"]')).toBeVisible();
  return picker;
}
async function chooseAccount(picker: Page, title: string) {
  await picker.getByRole('radio').filter({ hasText: title }).click();
  await picker.getByRole('button', { name: '填充', exact: true }).click();
}

test('no-match chooser searches all records, keeps compact rows and fills the chosen original form without saving URL', async ({ app }, info) => {
  const page = await target(app);
  const picker = await chooser(app, page);
  await picker.setViewportSize({ width: 480, height: 680 });
  await expect(picker.getByRole('radio')).toHaveCount(20);
  const rowHeights = await picker.getByRole('radio').evaluateAll(rows => rows.map(row => row.getBoundingClientRect().height));
  expect(rowHeights.every(height => height >= 44 && height <= 72), JSON.stringify(rowHeights)).toBe(true);
  await picker.screenshot({ path: info.outputPath('manual-picker-normal.png') });
  await picker.setViewportSize({ width: 1000, height: 800 });
  expect(await picker.locator('.picker-footer').evaluate(element => element.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
  await picker.screenshot({ path: info.outputPath('manual-picker-wide.png') });
  await picker.setViewportSize({ width: 440, height: 620 });
  await expect(picker.getByRole('checkbox')).not.toBeChecked();
  await expect(picker.getByRole('radio')).toHaveCount(20);
  await expect(picker.getByRole('radio').filter({ hasText: 'Unmatched account' })).toHaveCount(16);
  await picker.screenshot({ path: info.outputPath('manual-picker-all.png') });
  await picker.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(picker.getByRole('radio').filter({ hasText: 'Unmatched account' })).toHaveCount(8);
  const search = picker.getByRole('searchbox');
  await search.fill('No synthetic account matches this query');
  await expect(picker.getByRole('radio')).toHaveCount(0);
  await expect(picker.locator('.picker-empty-state')).toBeVisible();
  await expect(picker.getByRole('button', { name: '填充', exact: true })).toBeDisabled();
  await picker.screenshot({ path: info.outputPath('manual-picker-no-results.png') });
  await search.fill('alice23');
  await expect(picker.getByRole('radio').filter({ hasText: 'Unmatched account' })).toHaveCount(1);
  expect(await picker.locator('body').innerText()).not.toContain('manual-synthetic-');
  expect(await picker.locator('body').innerText()).not.toContain('Private synthetic note');
  // Cross Chromium's normal 30-second MV3 idle interval while the user decides.
  // The validation heartbeat must preserve this request without resetting search.
  await picker.waitForTimeout(35_000);
  await expect(search).toHaveValue('alice23');
  await chooseAccount(picker, 'Unmatched account 23');
  await expect(page.locator('#user')).toHaveValue('alice23@example.test');
  await expect(page.locator('#pass')).toHaveValue('manual-synthetic-23');
  await expect(page.locator('#other-pass')).toHaveValue('');
  await expect.poll(() => picker.isClosed()).toBe(true);
  const stored = await app.manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_GET_ITEM', itemId: 'manual-23' }));
  expect(stored).toMatchObject({ ok: true, data: { uris: ['https://original.example.org'] } });
});

test('explicit association preserves the record and makes it a subsequent site recommendation', async ({ app }) => {
  const page = await target(app), picker = await chooser(app, page);
  await picker.getByRole('searchbox').fill('alice2@');
  await expect(picker.getByRole('radio').filter({ hasText: 'Unmatched account 02' })).toBeVisible();
  await picker.getByRole('checkbox').check();
  await chooseAccount(picker, 'Unmatched account 02');
  await expect(page.locator('#pass')).toHaveValue('manual-synthetic-2');
  await expect.poll(() => picker.isClosed()).toBe(true);
  const stored = await app.manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_GET_ITEM', itemId: 'manual-2' }));
  expect(stored).toMatchObject({ ok: true, data: { uris: ['https://original.example.org', 'https://manual.example.test'], notes: 'Private synthetic note', password: 'manual-synthetic-2' } });
  await page.reload(); await page.locator('#user').click();
  await expect(page.locator(host)).toBeVisible();
  expect((await menu(page)).text).toContain('Unmatched account 02');
});

test('manual search distinguishes Android project passwords and supports keyboard selection', async ({ app }, info) => {
  const page = await target(app), picker = await chooser(app, page);
  await picker.setViewportSize({ width: 320, height: 640 });
  await picker.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await picker.getByRole('searchbox').fill('密码 2');
  const row = picker.getByRole('radio').filter({ hasText: 'Example Mail' });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('工作账户');
  await picker.screenshot({ path: info.outputPath('manual-picker-dark-320.png'), fullPage: true });
  await picker.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await row.scrollIntoViewIfNeeded();
  const textFits = await row.locator('.picker-row-title, .picker-row-identity, .picker-row-username, .picker-row-host').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1));
  expect(textFits, 'Essential account identity remains readable at 320px and 200% text').toBe(true);
  await picker.screenshot({ path: info.outputPath('manual-picker-project-dark.png'), fullPage: true });
  expect(await picker.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await row.focus(); await picker.keyboard.press('Enter');
  const fill = picker.getByRole('button', { name: '填充', exact: true });
  await fill.focus(); await picker.keyboard.press('Enter');
  await expect(page.locator('#pass')).toHaveValue('project-secret-2');
  await expect(page.locator('#other-pass')).toHaveValue('');
});

test('cancel, relock and form replacement revoke the selection; a manager tab cannot impersonate the picker', async ({ app }, info) => {
  const page = await target(app);
  let picker = await chooser(app, page);
  const requestId = new URL(picker.url()).searchParams.get('request')!;
  expect(await app.manager.evaluate(requestId => chrome.runtime.sendMessage({ type: 'AUTOFILL_PICKER_FILL', requestId, itemId: 'manual-0', associateOrigin: false }), requestId)).toMatchObject({ ok: false });
  // Escape closes this window on keydown; do not send keyup to a closed page.
  await picker.keyboard.down('Escape');
  await expect.poll(() => picker.isClosed()).toBe(true);
  await page.keyboard.up('Escape');
  await expect(page.locator('#pass')).toHaveValue('');
  picker = await chooser(app, page);
  await picker.getByRole('searchbox').fill('alice0@');
  await picker.getByRole('radio').filter({ hasText: 'Unmatched account 00' }).click();
  await page.locator('#pass').evaluate(input => input.replaceWith(input.cloneNode()));
  await picker.getByRole('button', { name: '填充', exact: true }).click();
  await expect(picker.getByRole('alert')).toBeVisible();
  await picker.screenshot({ path: info.outputPath('manual-picker-form-replaced.png') });
  await expect(page.locator('#pass')).toHaveValue('');
  await picker.close();
  picker = await chooser(app, page);
  expect(await app.manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LOCK' }))).toMatchObject({ ok: true });
  await expect(picker.getByRole('radio').filter({ hasText: 'Unmatched account' })).toHaveCount(0);
  await picker.screenshot({ path: info.outputPath('manual-picker-locked.png') });
  expect(await app.manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_UNLOCK', masterPassword: 'Manual synthetic password' }))).toMatchObject({ ok: true });
  const reply = await picker.evaluate(() => chrome.runtime.sendMessage({ type: 'AUTOFILL_PICKER_FILL', requestId: new URL(location.href).searchParams.get('request'), itemId: 'manual-0', associateOrigin: true }));
  expect(reply).toMatchObject({ ok: false });
  await expect(page.locator('#pass')).toHaveValue('');
});

test('locking during a real fill clears summaries and discards a late partial-success response', async ({ app }) => {
  const page = await target(app), picker = await chooser(app, page);
  await picker.getByRole('searchbox').fill('alice0@');
  await picker.getByRole('radio').filter({ hasText: 'Unmatched account 00' }).click();
  await picker.getByRole('checkbox').check();
  await picker.evaluate(() => {
    const send = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = (async (...args: unknown[]) => {
      const response = await Reflect.apply(send, chrome.runtime, args);
      if ((args[0] as { type?: string })?.type === 'AUTOFILL_PICKER_FILL') {
        (window as unknown as { lateFillReceived: boolean }).lateFillReceived = true;
        chrome.runtime.sendMessage = send;
      }
      return response;
    }) as typeof chrome.runtime.sendMessage;
  });
  await app.worker.evaluate(() => {
    const send = chrome.tabs.sendMessage;
    const state = globalThis as unknown as { fillGate: { pending: boolean; release?: () => void } };
    state.fillGate = { pending: false };
    chrome.tabs.sendMessage = (async (...args: unknown[]) => {
      const response = await Reflect.apply(send, chrome.tabs, args);
      if ((args[1] as { type?: string })?.type === 'MONICA_FILL_PICKER_CREDENTIAL') {
        chrome.tabs.sendMessage = send;
        state.fillGate.pending = true;
        await new Promise<void>(resolve => { state.fillGate.release = resolve; });
      }
      return response;
    }) as typeof chrome.tabs.sendMessage;
  });
  await picker.getByRole('button', { name: '填充', exact: true }).click();
  await expect(page.locator('#pass')).toHaveValue('manual-synthetic-0');
  await expect.poll(() => app.worker.evaluate(() => (globalThis as unknown as { fillGate: { pending: boolean } }).fillGate.pending)).toBe(true);
  expect(await app.manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LOCK' }))).toMatchObject({ ok: true });
  await expect(picker.getByRole('alert')).toBeVisible();
  await expect(picker.getByRole('radio')).toHaveCount(0);
  await app.worker.evaluate(() => (globalThis as unknown as { fillGate: { release: () => void } }).fillGate.release());
  await expect.poll(() => picker.evaluate(() => (window as unknown as { lateFillReceived?: boolean }).lateFillReceived)).toBe(true);
  await expect(picker.locator('body')).not.toContainText('Unmatched account 00');
  await expect(picker.locator('body')).not.toContainText('alice0@example.test');
  await expect(picker.getByRole('alert')).toBeVisible();
});

test('cross-origin frame chooser shows the frame destination and fills only that frame', async ({ app }, info) => {
  const page = await target(app);
  await page.evaluate(() => {
    const frame = document.createElement('iframe'); frame.src = 'https://frame.example.net/login'; document.body.append(frame);
  });
  const frame = page.frameLocator('iframe');
  // Like chooser(), activate the target tab before testing focus-bound menus.
  await page.bringToFront();
  await frame.locator('#user').click();
  await expect(frame.locator(host)).toBeVisible();
  const created = app.context.waitForEvent('page');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  const picker = await created;
  await picker.waitForURL('**/autofill-picker.html?request=*');
  await picker.setViewportSize({ width: 480, height: 680 });
  await expect(picker.locator('.picker-destination-origin[title="https://frame.example.net"]')).toBeVisible();
  await expect(picker.locator('.picker-destination-frame[title="https://manual.example.test"]')).toBeVisible();
  await picker.getByRole('searchbox').fill('alice0@');
  await expect(picker.getByRole('radio').filter({ hasText: 'Unmatched account 00' })).toBeVisible();
  const rowBottom = await picker.getByRole('radio').evaluate(row => row.getBoundingClientRect().bottom);
  const actionTop = await picker.getByRole('button', { name: '填充', exact: true }).evaluate(button => button.getBoundingClientRect().top);
  expect(actionTop - rowBottom, 'A single result keeps its actions nearby').toBeLessThan(190);
  await picker.screenshot({ path: info.outputPath('manual-picker-frame.png') });
  for (const [palette, scheme] of [['monica', 'dark'], ['sakura', 'light'], ['nothing', 'dark']] as const) {
    await app.manager.evaluate(({ palette, scheme }) => { localStorage.setItem('monica.palette', palette); localStorage.setItem('monica.scheme', scheme); }, { palette, scheme });
    await expect(picker.locator('html')).toHaveAttribute('data-palette', palette);
    await expect(picker.locator('html')).toHaveAttribute('data-theme', scheme);
    await expect(picker.getByRole('searchbox')).toHaveValue('alice0@');
    await expect(picker.getByRole('radio')).toHaveCount(1);
    await expect(picker.getByRole('checkbox')).not.toBeChecked();
    await picker.screenshot({ path: info.outputPath(`manual-picker-frame-${palette}-${scheme}.png`) });
  }
  await app.manager.evaluate(() => { localStorage.setItem('monica.palette', 'monica'); localStorage.setItem('monica.scheme', 'light'); });
  await picker.getByRole('radio').filter({ hasText: 'Unmatched account 00' }).click();
  await expect(picker.getByRole('button', { name: '填充', exact: true })).toBeEnabled();
  await picker.screenshot({ path: info.outputPath('manual-picker-frame-selected.png') });
  await chooseAccount(picker, 'Unmatched account 00');
  await expect(frame.locator('#pass')).toHaveValue('manual-synthetic-0');
  await expect(frame.locator('#other-pass')).toHaveValue('');
  await expect(page.locator('#pass')).toHaveValue('');
});
