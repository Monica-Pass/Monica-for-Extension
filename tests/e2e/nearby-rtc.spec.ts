import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createLoginItem } from '../../src/core/model';
import { manualRtc } from '../../src/nearby/rtc';
import { launchEdgeContext } from './fixtures/edge';
import { temporaryNativeHost } from './fixtures/native-host';

// Keep ephemeral offers and confirmation codes out of test traces and assertion output.
test.use({ trace: 'off' });
const masterPassword = 'Synthetic fixture vault only';
async function vault(page: Page, request: object) {
  const result = await page.evaluate(request => chrome.runtime.sendMessage(request), request);
  if (!result.ok) throw Error('Vault operation failed');
  return result.data;
}
async function openPort(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const port = chrome.runtime.connect({ name: 'monica-nearby-manager-v1' });
    let id = 0;
    port.onDisconnect.addListener(() => reject(Error('Manager closed')));
    port.onMessage.addListener(msg => { if (msg.type === 'ready') resolve(); });
    (window as any).rtcCommand = (command: object) => new Promise((done, fail) => {
      const seq = ++id;
      const reply = (msg: any) => {
        if (msg.id !== seq) return;
        port.onMessage.removeListener(reply);
        if (msg.ok) done(msg.data); else fail(Error(msg.error));
      };
      port.onMessage.addListener(reply);
      port.postMessage({ ...command, id: seq });
    });
  }));
}
function command(page: Page, request: object): Promise<any> {
  return page.evaluate(request => (window as any).rtcCommand(request), request);
}
async function until(page: Page, ready: (view: any) => boolean) {
  const end = Date.now() + 50000;
  let state;
  while (Date.now() < end) {
    state = await command(page, { type: 'progress' });
    if (ready(state)) return state;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw Error('Timed out at ' + state?.transport?.stage);
}
const start = { type: 'rtc-connect', rtc: manualRtc(), continuous: false, confirmReceive: false };
async function browser(run: string, name: string, contexts: BrowserContext[], ui = false) {
  const extension = path.resolve('dist');
  const data = path.join(run, name);
  await mkdir(data, { recursive: true });
  const context = await launchEdgeContext(path.join(run, 'profile-' + name), {
    locale: 'zh-CN',
    env: { ...process.env, APPDATA: data, LOCALAPPDATA: data },
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension]
  });
  contexts.push(context);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  await page.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
  await vault(page, { type: 'VAULT_SETUP', masterPassword });
  if (ui) {
    await page.reload();
    await page.getByRole('button', { name: '设置与备份', exact: true }).first().click();
    await page.locator('[data-settings-entry="wifi-sync"]').click();
    await page.locator('[data-nearby-rtc] > summary').click();
  } else await openPort(page);
  return page;
}
async function reopen(page: Page) {
  await vault(page, { type: 'VAULT_LOCK' });
  await vault(page, { type: 'VAULT_UNLOCK', masterPassword });
  await openPort(page);
}
const items = (page: Page) => vault(page, { type: 'VAULT_LIST_ITEMS' });
const synthetic = () => createLoginItem({ title: 'RTC synthetic', username: 'demo', password: 'synthetic', notes: 'round-1' });

async function negotiate(left: Page, right: Page, pairing: boolean, continuous = false, review = false) {
  async function connect(page: Page, invitation?: string) {
    const peer = (await command(page, { type: 'preferences' })).peers.find((p: any) => p.webRtc);
    expect(Boolean(peer)).toBe(!pairing);
    await command(page, { ...start, continuous, confirmReceive: review && page === right, ...(peer ? { peerId: peer.deviceId } : {}), ...(invitation ? { invitation } : {}) });
  }
  await connect(left);
  const offer = await until(left, v => v.rtc?.answer);
  await connect(right, offer.rtc.code);
  const answer = await until(right, v => v.rtc?.code);
  await command(left, { type: 'rtc-answer', code: answer.rtc.code, operationId: offer.operationId });
  return [left, right];
}
async function exchange(left: Page, right: Page, pairing: boolean, continuous = false) {
  const pages = await negotiate(left, right, pairing, continuous);
  if (pairing) {
    const checks = await Promise.all(pages.map(p => until(p, v => v.rtc?.digits)));
    expect(checks[0].rtc.digits === checks[1].rtc.digits).toBe(true);
    for (const [i, page] of pages.entries()) {
      expect(await items(right)).toHaveLength(0);
      await command(page, { type: 'rtc-confirm', operationId: checks[i].operationId, digits: checks[i].rtc.digits });
    }
  }
  await Promise.all(pages.map(p => until(p, v => continuous ? v.rtc?.idle : v.phase === 'completed')));
}

test('WebRTC enrolls once, persists a real edit and exchanges further manual rounds', async ({}, info) => {
  test.skip(process.platform !== 'win32', 'Installed Edge and Native Messaging');
  test.setTimeout(200000);
  const contexts: BrowserContext[] = [];
  const run = info.outputPath('rtc');
  let host: Awaited<ReturnType<typeof temporaryNativeHost>> | undefined;
  try {
    const a = await browser(run, 'left', contexts);
    host = await temporaryNativeHost(new URL(a.url()).host, path.join(run, 'host'));
    const b = await browser(run, 'right', contexts);
    const first = synthetic();
    await vault(a, { type: 'VAULT_IMPORT_ITEMS', items: [first] });
    await command(a, { type: 'rtc-ice', rtc: manualRtc() });
    await until(a, v => v.phase === 'completed');
    await exchange(a, b, true);
    await reopen(b);
    const received = await items(b);
    expect(received).toHaveLength(1);
    expect(received[0].notes).toBe('round-1');
    await vault(b, { type: 'VAULT_UPSERT_ITEM', item: { ...received[0], notes: 'round-2' } });
    await exchange(b, a, false);
    await reopen(a);
    expect(await items(a)).toMatchObject([{ id: first.id, notes: 'round-2' }]);
    await exchange(a, b, false, true);
    for (const page of [a, b]) expect(await items(page)).toHaveLength(1);
    const idleRound = (await command(a, { type: 'status' })).operationId;
    await Promise.all([a,b].map(p => until(p, v => v.rtc?.idle && !v.result)));
    expect((await command(a, { type: 'status' })).operationId).not.toBe(idleRound);
    await vault(a, { type: 'VAULT_IMPORT_ITEMS', items: [createLoginItem({ title: 'Additional', password: 'test' })] });
    await Promise.all([a,b].map(p => until(p, v => v.rtc?.idle && v.result)));
    expect(await items(b)).toHaveLength(2);
    // Lock the receiving vault during the live session. A late round must not
    // write a third item, even after a new manager lease is opened.
    await vault(b, { type: 'VAULT_LOCK' });
    await vault(a, { type: 'VAULT_IMPORT_ITEMS', items: [createLoginItem({ title: 'After lock' })] });
    const afterLock = await until(a, v => !v.rtc?.idle).catch((error: Error) => {
      if (!/connection-closed|transfer-failed|connection-failed/.test(error.message)) throw error;
      return { phase: 'failed' };
    });
    expect(afterLock.phase).not.toBe('completed');
    // A disconnected peer can remain pending until the ICE timeout. End the
    // sender's manager lease before explicitly reconnecting both vaults.
    await reopen(a);
    await vault(b, { type: 'VAULT_UNLOCK', masterPassword });
    await openPort(b);
    expect(await items(b)).toHaveLength(2);
    await exchange(a, b, false);
    expect(await items(b)).toHaveLength(3);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
    await host?.restore();
  }
});

test('manager scans the invitation image, checks digits, saves and hides connection codes', async ({}, info) => {
  test.skip(process.platform !== 'win32', 'Installed Edge and Native Messaging');
  test.setTimeout(120000);
  const contexts: BrowserContext[] = [];
  const run = info.outputPath('ui');
  let host: Awaited<ReturnType<typeof temporaryNativeHost>> | undefined;
  try {
    const a = await browser(run, 'left', contexts, true);
    host = await temporaryNativeHost(new URL(a.url()).host, path.join(run, 'host'));
    const b = await browser(run, 'right', contexts, true);
    await vault(a, { type: 'VAULT_IMPORT_ITEMS', items: [synthetic()] });
    const panel = (page: Page) => page.locator('[data-nearby-rtc]');
    const connect = (page: Page) => panel(page).getByRole('button', { name: '连接设备', exact: true }).click({ timeout: 15000 });
    await a.setViewportSize({ width: 380, height: 850 });
    await connect(a);
    const image = await panel(a).locator('img').getAttribute('src', { timeout: 15000 });
    if (!image) throw Error('Missing offer image');
    await panel(b).locator('input[type=file]').setInputFiles({ name: 'invite.png', mimeType: 'image/png', buffer: Buffer.from(image.split(',')[1], 'base64') });
    await expect.poll(async () => (await panel(b).locator('textarea').inputValue()).startsWith('MRTC1:P:')).toBe(true);
    await connect(b);
    const answer = await panel(b).locator('textarea[readonly]').inputValue({ timeout: 15000 });
    await panel(a).locator('textarea:not([readonly])').fill(answer);
    await connect(a);
    const digits = await Promise.all([a,b].map(p => panel(p).locator('.verify strong').innerText({ timeout: 15000 })));
    expect(digits[0] === digits[1] && /^\d{6}$/.test(digits[0])).toBe(true);
    for (const page of [a,b]) {
      await expect(panel(page).locator('textarea[readonly], img')).toHaveCount(0);
      await panel(page).getByRole('button', { name: '数字一致' }).click();
    }
    await expect.poll(async () => (await items(b)).length, { timeout: 30000 }).toBe(1);
    await expect(panel(b).locator('.verify')).toHaveCount(0);
    await a.locator('.nearby-result-dialog').getByRole('button', { name: '知道了' }).click({ timeout: 20000 });
    await expect(panel(a).locator('select')).toBeVisible();
    await connect(a);
    await expect(panel(a).locator('img')).toBeVisible({ timeout: 15000 });
    await vault(a, { type: 'VAULT_LOCK' });
    await expect(panel(a)).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
    await host?.restore();
  }
});


test('WebRTC rejects mismatched digits, conflicting directions, stale reviews and revoked trust', async ({}, info) => {
  test.skip(process.platform !== 'win32', 'Installed Edge and Native Messaging');
  test.setTimeout(180000);
  const contexts: BrowserContext[] = [];
  const run = info.outputPath('directions');
  let host: Awaited<ReturnType<typeof temporaryNativeHost>> | undefined;
  try {
    const a = await browser(run, 'left', contexts);
    host = await temporaryNativeHost(new URL(a.url()).host, path.join(run, 'host'));
    const b = await browser(run, 'right', contexts);
    const change = async (page: Page, change: object) => {
      const { epoch } = await command(page, { type: 'preferences' });
      return command(page, { type: 'update', epoch, change });
    };
    const mode = (page: Page, mode: string) => change(page, { kind: 'preferences', mode });
    const first = synthetic();
    first.totpSecret = 'JBSWY3DPEHPK3PXP';
    first.customFields = [{ name: 'private', value: 'synthetic field', protected: true }];
    first.passwordHistory = [{ password: 'synthetic old', lastUsedAt: '2026-04-01T00:00:00.000Z' }];
    await vault(a, { type: 'VAULT_IMPORT_ITEMS', items: [first] });
    await negotiate(a, b, true);
    const check = await until(a, v => v.rtc?.digits);
    const wrong = check.rtc.digits === '000000' ? '000001' : '000000';
    await expect(command(a, { type: 'rtc-confirm', operationId: check.operationId, digits: wrong })).rejects.toThrow(/not-ready/);
    await reopen(b);
    for (const page of [a,b]) expect((await command(page, { type: 'preferences' })).peers).toHaveLength(0);
    await mode(a, 'send_only');
    await mode(b, 'receive_only');
    await exchange(a, b, true);
    await reopen(b);
    const received = await items(b);
    expect(received).toHaveLength(1);
    expect(received[0].totpSecret === first.totpSecret).toBe(true);
    expect(received[0].customFields).toMatchObject(first.customFields);
    expect(received[0].passwordHistory).toMatchObject(first.passwordHistory);
    await vault(b, { type: 'VAULT_IMPORT_ITEMS', items: [createLoginItem({ title: 'Local only' })] });
    await exchange(b, a, false);
    expect(await items(a)).toHaveLength(1);
    await mode(b, 'send_only');
    const pages = await negotiate(a, b, false);
    const failed = await Promise.allSettled(pages.map(p => until(p, v => v.phase === 'completed')));
    expect(failed.every(r => r.status === 'rejected')).toBe(true);
    expect(failed.some(r => r.status === 'rejected' && String(r.reason).includes('sync-direction-conflict'))).toBe(true);
    await mode(b, 'receive_only');
    await vault(a, { type: 'VAULT_IMPORT_ITEMS', items: [createLoginItem({ title: 'Pending' })] });
    await negotiate(a, b, false, false, true);
    const [review] = await Promise.all([until(b, v => v.receiveReview), until(a, v => v.phase === 'confirming')]);
    await vault(b, { type: 'VAULT_IMPORT_ITEMS', items: [createLoginItem({ title: 'New local edit' })] });
    await expect(command(b, { type: 'confirm-receive', reviewId: review.receiveReview.id })).rejects.toThrow(/source-changed/);
    await expect(until(a, v => v.phase === 'completed')).rejects.toThrow();
    await reopen(b);
    expect((await items(b)).some((row: any) => row.title === 'Pending')).toBe(false);
    await negotiate(a, b, false);
    const [retry] = await Promise.all([until(b, v => v.receiveReview), until(a, v => v.phase === 'confirming')]);
    await command(b, { type: 'confirm-receive', reviewId: retry.receiveReview.id });
    await Promise.all(pages.map(p => until(p, v => v.phase === 'completed')));
    expect((await items(b)).filter((row: any) => row.title === 'Pending')).toHaveLength(1);
    const peerId = (await command(b, { type: 'preferences' })).peers[0].deviceId;
    await expect(change(b, { kind: 'source', providerId: (await command(b, { type: 'preferences' })).localProviderId })).rejects.toThrow(/source-paired/);
    await command(b, { ...start, peerId });
    await until(b, v => v.rtc?.answer);
    await change(b, { kind: 'forget', deviceId: peerId });
    await expect(command(b, { ...start, peerId })).rejects.toThrow(/peer-forgotten/);
    expect((await command(b, { type: 'preferences' })).peers).toHaveLength(0);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
    await host?.restore();
  }
});
