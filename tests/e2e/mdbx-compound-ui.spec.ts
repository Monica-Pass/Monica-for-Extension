import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { launchEdgeContext } from './fixtures/edge';
import { dialogContent } from './fixtures/material';
import { createLoginItem, type LoginItem } from '../../src/core/model';
import { PROJECT_CREDENTIAL_FIELD } from '../../src/core/project-credentials';

async function send(page: Page, input: object) {
  const response = await page.evaluate(input => chrome.runtime.sendMessage(input), input);
  expect(response.ok, response.error).toBe(true); return response.data;
}

test('website save prompt persists a new MDBX login before it closes without explicit sync', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const manager = await context.newPage(); await manager.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await send(manager, { type: 'VAULT_SETUP', masterPassword: 'Synthetic website save master' });
    await manager.evaluate(() => chrome.storage.local.set({ 'monica.sync.preferences.v1': { enabled: false } }));
    const { account } = await send(manager, { type: 'MDBX2_VAULT_CREATE', input: { name: 'Website native target', password: 'Synthetic native password', isDefaultSaveTarget: true } });
    await context.route('https://mdbx-save.example.test/**', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><form><input id="username" autocomplete="username"><input id="password" type="password" autocomplete="current-password"><button>Sign in</button></form><script>document.querySelector('form').onsubmit=e=>e.preventDefault()</script>` }));
    const page = await context.newPage(); await page.goto('https://mdbx-save.example.test/login');
    await page.locator('#username').fill('synthetic@example.test'); await page.locator('#password').fill('synthetic website secret');
    await page.locator('button').click();
    const prompt = page.locator('#monica-save-prompt-host'); await expect(prompt).toHaveCount(1);
    await expect.poll(() => prompt.evaluate(host => document.activeElement === host)).toBe(true);
    await page.keyboard.press('Enter'); await expect(prompt).toHaveCount(0);
    const saved: LoginItem[] = await send(manager, { type: 'VAULT_LIST_ITEMS' }); expect(saved).toHaveLength(1);
    expect(saved[0].providerRefs[0].providerId).toBe(account.id);
    const record = await send(manager, { type: 'MDBX2_OBJECT_REVEAL', providerId: account.id, objectId: saved[0].providerRefs[0].remoteId });
    expect(record.payloadJson).toContain('synthetic website secret'); expect(record.headCommitId).toBe(saved[0].providerRefs[0].revision);
  } finally { await context.close(); }
});

test('actual MDBX project editor adds credentials in one native commit and retains them after cold reopen', async ({}, info) => {
  test.setTimeout(120_000);
  const extension = path.resolve('dist'), masterPassword = 'Synthetic compound editor master', password = 'Synthetic compound MDBX';
  const launch = () => launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1180, height: 950 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  let context = await launch();
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
    let page = await context.newPage(); page.setDefaultTimeout(15_000); await page.goto(url);
    await send(page, { type: 'VAULT_SETUP', masterPassword });
    await page.evaluate(() => chrome.storage.local.set({ 'monica.sync.preferences.v1': { enabled: false } }));
    const { account } = await send(page, { type: 'MDBX2_VAULT_CREATE', input: { name: 'Synthetic compound source', password } });
    const projectId = randomUUID(), groupId = randomUUID();
    const items = [0, 1].map(index => ({ ...createLoginItem({ title: 'Compound native project', username: 'original', password: `synthetic original ${index}`, providerRefs: [{ providerId: account.id }] }),
      passwordGroupId: projectId, sortOrder: index, customFields: [{ name: PROJECT_CREDENTIAL_FIELD, protected: true, value: JSON.stringify({ version: 1,
        projectId, groupId, passwordId: randomUUID(), label: 'Primary', primary: true, groupOrder: 0, passwordOrder: index }) }] }));
    await send(page, { type: 'VAULT_SAVE_PASSWORD_GROUP', items, expected: {} });
    await page.reload(); await page.locator('button.nav-item').filter({ hasText: '登录项' }).click();
    await page.getByRole('button', { name: '查看Compound native project详情', exact: true }).click();
    await dialogContent(page, { name: /Compound native project/ }).getByRole('button', { name: '编辑', exact: true }).click();
    const editor = dialogContent(page, { name: '编辑密码', exact: true }), groups = editor.locator('[data-credential-group]');
    await expect(groups).toHaveCount(1);
    await groups.first().getByLabel('用户名', { exact: true }).fill('edited primary');
    await groups.first().getByRole('button', { name: '添加密码', exact: true }).click();
    await groups.first().getByLabel('密码 3', { exact: true }).fill('synthetic third password');
    await editor.getByRole('button', { name: '添加凭据组', exact: true }).click();
    // Secondary groups live in their own optional-content dialog.
    await editor.locator('[data-content-section]').filter({ hasText: '账号信息' }).locator('[data-content-open]').click();
    const secondary = page.locator('.editor-content-dialog'), secondaryGroup = secondary.locator('[data-credential-group]');
    await secondaryGroup.getByLabel('凭据组名称', { exact: true }).fill('Recovery');
    await secondaryGroup.getByLabel('用户名', { exact: true }).fill('recovery user');
    await secondaryGroup.getByLabel('密码 1', { exact: true }).fill('synthetic recovery password');
    await page.setViewportSize({ width: 320, height: 950 });
    await secondaryGroup.scrollIntoViewIfNeeded();
    expect(await secondaryGroup.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath('compound-edit-320.png') });
    await secondary.getByRole('button', { name: '完成', exact: true }).click(); await expect(secondary).toHaveCount(0);
    await editor.getByRole('button', { name: '加密保存', exact: true }).click(); await expect(editor).toHaveCount(0);
    const saved: LoginItem[] = await send(page, { type: 'VAULT_LIST_ITEMS' });
    expect(saved).toHaveLength(4); expect(new Set(saved.map(item => item.passwordGroupId))).toEqual(new Set([projectId]));
    expect(saved.map(item => item.password).sort()).toEqual([...items.map(item => item.password), 'synthetic third password', 'synthetic recovery password'].sort());
    const revisions = new Set<string>();
    for (const item of saved) {
      const native = await send(page, { type: 'MDBX2_OBJECT_REVEAL', providerId: account.id, objectId: item.providerRefs[0].remoteId });
      expect(native.payloadJson).toContain(item.password); expect(native.headCommitId).toBe(item.providerRefs[0].revision); revisions.add(native.headCommitId);
    }
    expect(revisions.size).toBe(1);
    await context.close(); context = await launch(); page = await context.newPage(); await page.goto(url);
    await send(page, { type: 'VAULT_UNLOCK', masterPassword });
    await send(page, { type: 'MDBX2_VAULT_OPEN', input: { providerId: account.id, name: account.name, source: { kind: 'vault', handle: account.config.vaultHandle }, credential: { method: 'password', password } } });
    for (const item of saved) {
      const current = await send(page, { type: 'VAULT_GET_ITEM', itemId: item.id });
      expect(current.password).toBe(item.password); expect(current.providerRefs).toEqual(item.providerRefs);
    }
    await writeFile(info.outputPath('evidence.json'), JSON.stringify({ passed: true, ordinaryEditor: true, nativeObjects: saved.length, oneCommit: revisions.size === 1, noExplicitSyncBeforeSuccess: true, coldReopen: true }));
  } finally { await context.close(); }
});
