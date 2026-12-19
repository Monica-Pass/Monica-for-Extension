import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';

const officialOrigin = 'chrome-extension://lebnfedmijifofonogjdphpojihgohmc';
const siteOrigin = 'https://desktop.example.test';
const password = 'Synthetic desktop-only password';
const html = '<!doctype html><meta charset="utf-8"><style>body{font:16px system-ui;padding:24px}form{display:grid;gap:16px;max-width:320px}label{display:grid;gap:6px}input{height:42px}iframe{width:400px;height:420px}</style>'
  + '<form><label>Username<input id=user autocomplete=username></label><label>Password<input id=pass type=password autocomplete=current-password></label><button>Sign in</button></form>'
  + '<script>document.querySelector("form").addEventListener("submit",e=>{e.preventDefault();document.body.dataset.submitted="yes"})</script>';
interface App {
  context: BrowserContext;
  manager: Page;
  extensionOrigin: string;
  bridge: { token: string; port: number; mode: 'ready' | 'expired' | 'legacy'; requests: Array<{ path?: string; caller?: string; origin?: string; id?: number }> };
  stopBridge(): Promise<void>;
}
const test = base.extend<{ app: App }>({
  app: async ({}, use, info) => {
    // This socket fixture exercises actual extension fetch/CORS. The .NET
    // BrowserBridgeServiceTests independently cover the production HTTP host.
    const bridge: App['bridge'] = { token: randomBytes(32).toString('base64url'), port: 0, mode: 'ready', requests: [] };
    const server = createServer((request, response) => {
      const caller = request.headers.origin;
      if (caller !== officialOrigin) { response.writeHead(403); response.end(); return; }
      response.setHeader('Access-Control-Allow-Origin', caller);
      response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      response.setHeader('Vary', 'Origin');
      response.setHeader('Cache-Control', 'no-store');
      if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
      response.setHeader('Content-Type', 'application/json');
      if (bridge.mode === 'expired' || request.headers.authorization !== `Bearer ${bridge.token}`) {
        response.writeHead(401); response.end('{"error":"unauthorized"}'); return;
      }
      let body = '';
      request.on('data', chunk => { body += String(chunk); });
      request.on('end', () => {
        const input = body ? JSON.parse(body) as { origin?: string; id?: number } : {};
        bridge.requests.push({ path: request.url, caller, origin: input.origin, id: input.id });
        const account = { id: 7, title: 'Desktop account', username: 'desktop@example.test', website: siteOrigin };
        if (bridge.mode === 'legacy') { response.writeHead(404); response.end('{}'); return; }
        if (request.url === '/v2/session/check') response.end('{"ready":true,"protocolVersion":2}');
        else if (request.url === '/v2/credentials/query') response.end(JSON.stringify({ items: input.origin === siteOrigin
          ? [account, { ...account, id: 8, title: 'Unselected account', username: 'other@example.test' }] : [] }));
        else if (request.url === '/v2/credentials/read') response.end(JSON.stringify({ items: input.origin === siteOrigin && input.id === account.id
          ? [{ ...account, password }] : [] }));
        else { response.writeHead(404); response.end('{"error":"not_found"}'); }
      });
    });
    const listening = Promise.withResolvers<void>();
    server.once('error', listening.reject);
    server.listen(0, '127.0.0.1', listening.resolve);
    await listening.promise;
    server.removeListener('error', listening.reject);
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing loopback fixture port');
    bridge.port = address.port;
    const stopBridge = async () => {
      if (!server.listening) return;
      const stopped = Promise.withResolvers<void>();
      server.close(error => error ? stopped.reject(error) : stopped.resolve());
      await stopped.promise;
    };
    const extension = path.resolve('dist');
    let context: BrowserContext | undefined;
    try {
      context = await launchTestContext(info.outputPath('profile'), { channel: 'chromium', headless: true, locale: 'zh-CN', viewport: { width: 1180, height: 950 },
        args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
      await context.route(`${siteOrigin}/**`, route => route.fulfill({ contentType: 'text/html', body: html }));
      await context.route('https://shell.example.test/**', route => route.fulfill({ contentType: 'text/html', body: `<iframe src="${siteOrigin}/login"></iframe>` }));
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
      const extensionOrigin = `chrome-extension://${new URL(worker.url()).host}`;
      expect(extensionOrigin).toBe(officialOrigin);
      const manager = await context.newPage();
      await manager.goto(`${extensionOrigin}/index.html`);
      await send(manager, { type: 'VAULT_SETUP', masterPassword: 'Synthetic browser vault password' });
      const now = new Date().toISOString();
      await send(manager, { type: 'VAULT_UPSERT_ITEM', item: { id: 'desktop-fixture-local', kind: 'login', title: 'Local account', username: 'local@example.test',
        password: 'Synthetic local password', uris: [siteOrigin], notes: '', favorite: false, createdAt: now, updatedAt: now, providerRefs: [], customFields: [] } });
      await manager.reload();
      await manager.getByRole('button', { name: '设置与备份', exact: true }).click();
      await manager.locator('[data-settings-entry="desktop-bridge"]').click();
      await expect(manager.locator('.bridge-state')).toHaveText('未配对');
      await use({ context, manager, extensionOrigin, bridge, stopBridge });
    } finally { await context?.close(); await stopBridge(); }
  }
});
async function send(page: Page, request: object) {
  const result = await page.evaluate(message => chrome.runtime.sendMessage(message), request);
  expect(result.ok, result.error).toBe(true);
  return result.data;
}
async function pair(app: App) {
  await app.manager.bringToFront();
  await app.manager.getByLabel('端口', { exact: true }).fill(String(app.bridge.port));
  await app.manager.getByLabel('临时令牌', { exact: true }).fill(app.bridge.token);
  await app.manager.getByRole('button', { name: '连接', exact: true }).click();
  await expect(app.manager.locator('.bridge-state')).toHaveText('已连接');
  await expect(app.manager.getByLabel('临时令牌', { exact: true })).toHaveValue('');
}
interface DomNode { nodeId: number; attributes?: string[]; children?: DomNode[]; shadowRoots?: DomNode[]; }
function flatten(node: DomNode): DomNode[] { return [node, ...(node.children || []).flatMap(flatten), ...(node.shadowRoots || []).flatMap(flatten)]; }
async function menu(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const document = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const host = flatten(document.root).find(node => node.attributes?.includes('monica-inline-autofill-host'));
    expect(host?.shadowRoots?.[0]).toBeTruthy();
    const root = await cdp.send('DOM.resolveNode', { nodeId: host!.shadowRoots![0].nodeId });
    const result = await cdp.send('Runtime.callFunctionOn', { objectId: root.object.objectId, returnByValue: true,
      functionDeclaration: `function(){return {text:this.textContent,buttons:[...this.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return {text:b.textContent,x:r.x+r.width/2,y:r.y+r.height/2}})}}` });
    return result.result.value as { text: string; buttons: Array<{ text: string; x: number; y: number }> };
  } finally { await cdp.detach(); }
}
async function openInline(page: Page) {
  await page.bringToFront();
  await page.locator('#user').click();
  await expect(page.locator('#monica-inline-autofill-host')).toBeVisible();
}

test('desktop pairing and inline choice keep secrets out of UI/storage and fill only on click', async ({ app }, info) => {
  await pair(app);
  const stored = await app.manager.evaluate(async () => ({ local: await chrome.storage.local.get(null), session: await chrome.storage.session.get(null),
    state: await chrome.runtime.sendMessage({ type: 'DESKTOP_BRIDGE_STATE' }) }));
  expect(JSON.stringify(stored.local)).not.toContain(app.bridge.token);
  expect(JSON.stringify(stored.state)).not.toContain(app.bridge.token);
  expect(JSON.stringify(stored)).not.toContain(password);
  await app.manager.setViewportSize({ width: 320, height: 950 });
  await app.manager.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  expect(await app.manager.locator('.desktop-bridge-settings').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await app.manager.screenshot({ path: info.outputPath('desktop-pairing-320-200.png'), fullPage: true });
  const page = await app.context.newPage();
  await page.goto(`${siteOrigin}/login?private-query=not-for-desktop#form`);
  await openInline(page);
  const panel = await menu(page);
  expect(panel.text).toContain('Desktop account');
  expect(panel.text).toContain('桌面端');
  expect(panel.text).not.toContain(password);
  await expect(page.locator('#pass')).toHaveValue('');
  expect(app.bridge.requests.some(request => request.path === '/v2/credentials/read')).toBe(false);
  const selected = panel.buttons.find(button => button.text.includes('Desktop account'));
  expect(selected).toBeDefined();
  await page.mouse.click(selected!.x, selected!.y);
  await expect(page.locator('#user')).toHaveValue('desktop@example.test');
  await expect(page.locator('#pass')).toHaveValue(password);
  await expect(page.locator('body')).not.toHaveAttribute('data-submitted');
  expect(app.bridge.requests).toContainEqual({ path: '/v2/credentials/query', caller: officialOrigin, origin: siteOrigin, id: undefined });
  expect(app.bridge.requests.filter(request => request.path === '/v2/credentials/read')).toEqual([
    { path: '/v2/credentials/read', caller: officialOrigin, origin: siteOrigin, id: 7 }
  ]);
  const local = await send(app.manager, { type: 'VAULT_LIST_LOGIN_SUMMARIES' });
  expect(local.map((item: { id: string }) => item.id)).toEqual(['desktop-fixture-local']);
});

test('desktop popup chooses the verified cross-origin login frame', async ({ app }, info) => {
  await pair(app);
  const page = await app.context.newPage();
  await page.goto('https://shell.example.test/login');
  await expect(page.frameLocator('iframe').locator('#user')).toBeVisible();
  const popup = await app.context.newPage();
  await page.bringToFront();
  await popup.goto(`${app.extensionOrigin}/popup.html`);
  const row = popup.locator('.login-row').filter({ hasText: 'Desktop account' });
  await expect(row).toContainText('桌面端');
  await expect(row.locator('.row-actions')).toHaveCount(0);
  expect(await popup.locator('body').innerText()).not.toContain(password);
  await popup.screenshot({ path: info.outputPath('desktop-popup-frame.png') });
  expect(app.bridge.requests.some(request => request.path === '/v2/credentials/read')).toBe(false);
  await row.locator('.login-row-main').click();
  await expect(page.frameLocator('iframe').locator('#pass')).toHaveValue(password);
  expect(app.bridge.requests.filter(request => request.path === '/v2/credentials/read').map(request => request.id)).toEqual([7]);
  await expect(page.frameLocator('iframe').locator('#user')).toHaveValue('desktop@example.test');
});

test('legacy desktop prompts for an update without requesting credentials', async ({ app }) => {
  app.bridge.mode = 'legacy';
  await app.manager.getByLabel('端口', { exact: true }).fill(String(app.bridge.port));
  await app.manager.getByLabel('临时令牌', { exact: true }).fill(app.bridge.token);
  await app.manager.getByRole('button', { name: '连接', exact: true }).click();
  await expect(app.manager.locator('.bridge-state')).toHaveText('协议不兼容');
  expect(app.bridge.requests.map(request => request.path)).toEqual(['/v2/session/check']);
});

test('desktop expiry and offline errors preserve local inline matches and clear revoked tokens', async ({ app }) => {
  await pair(app);
  app.bridge.mode = 'expired';
  await app.manager.getByRole('button', { name: '检查连接', exact: true }).click();
  await expect(app.manager.locator('.bridge-state')).toHaveText('令牌已失效');
  const revoked = await app.manager.evaluate(() => chrome.storage.session.get(null));
  expect(JSON.stringify(revoked)).not.toContain(app.bridge.token);
  const page = await app.context.newPage();
  await page.goto(`${siteOrigin}/login`);
  await openInline(page);
  expect((await menu(page)).text).toContain('Local account');
  expect((await menu(page)).text).not.toContain('Desktop account');
  app.bridge.mode = 'ready';
  app.bridge.token = randomBytes(32).toString('base64url');
  await pair(app);
  await app.stopBridge();
  await app.manager.getByRole('button', { name: '检查连接', exact: true }).click();
  await expect(app.manager.locator('.bridge-state')).toHaveText('桌面端不可用');
  await page.reload();
  await openInline(page);
  expect((await menu(page)).text).toContain('Local account');
  expect((await menu(page)).text).not.toContain('Desktop account');
  await expect(page.locator('#pass')).toHaveValue('');
});
