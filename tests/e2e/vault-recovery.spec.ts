import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { createLoginItem } from '../../src/core/model';
import { decryptVaultState, deriveVaultKey } from '../../src/security/vault-crypto';
import { launchTestContext } from './fixtures/edge';

const masterPassword = 'Synthetic local vault password';
const backupPassword = 'Synthetic portable backup password';
const item = createLoginItem({ title: 'Offline only', password: 'Synthetic item password', uris: ['https://local.example.test'] });

async function openManager(profile: string) {
  const root = path.resolve('dist');
  const context = await launchTestContext(profile, {
    channel: 'chromium', headless: true, locale: 'zh-CN',
    args: ['--disable-extensions-except=' + root, '--load-extension=' + root]
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  await page.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
  await expect(page.locator('#first-run-title')).toBeVisible();
  expect(await page.evaluate(() => chrome.permissions.contains({ permissions: ['unlimitedStorage'] }))).toBe(true);
  return page;
}

async function request(page: Page, type: string, fields = {}) {
  return page.evaluate(input => chrome.runtime.sendMessage(input), { type, ...fields });
}

async function send(page: Page, type: string, fields = {}) {
  const response = await request(page, type, fields);
  expect(response.ok, response.error).toBe(true);
  return response.data;
}

test('orphaned records block stale setup and restore only after authenticated confirmation', async ({}, info) => {
  const page = await openManager(info.outputPath('profile'));
  try {
    await send(page, 'VAULT_SETUP', { masterPassword });
    await send(page, 'VAULT_UPSERT_ITEM', { item });
    const inspect = (damage = false) => page.evaluate(async remove => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('monica-extension-secure-vault');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const tx = db.transaction('vault', 'readwrite');
      const store = tx.objectStore('vault');
      if (remove) {
        store.delete('primary');
        store.delete('records-active');
      }
      const keys = store.getAllKeys();
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      db.close();
      return keys.result;
    }, damage);
    const portable = await send(page, 'VAULT_AUTHENTICATED_EXPORT', {
      input: { format: 'encrypted', confirmed: true, masterPassword, backupPassword }
    });
    await send(page, 'VAULT_LOCK');
    expect((await request(page, 'VAULT_UNLOCK', { masterPassword: 'incorrect' })).ok).toBe(false);
    expect((await request(page, 'VAULT_RECOVERY_OPTIONS')).ok).toBe(false);
    const before = await inspect(true);
    expect(before).toContain('recovery');
    expect(before.some(k => Array.isArray(k) && k[0] === 'block')).toBe(true);
    expect((await request(page, 'VAULT_SETUP', { masterPassword })).ok).toBe(false);
    expect((await request(page, 'VAULT_RESTORE_ENCRYPTED', { backup: portable.backup, backupPassword })).ok).toBe(false);
    await page.reload();
    await expect(page.locator('#recovery-title')).toBeVisible();
    await expect(page.locator('#first-run-title')).toHaveCount(0);
    const { choices, empty } = await send(page, 'VAULT_RECOVERY_OPTIONS');
    expect(empty).toBe(false);
    expect(choices.length).toBeGreaterThan(0);
    for (const source of [{ empty: true }, { id: choices[0].id, password: 'incorrect' }]) {
      expect((await request(page, 'VAULT_RECOVER', { source, confirmed: true })).ok).toBe(false);
    }
    expect(await inspect()).toEqual(before);
    const source = { backup: portable.backup, password: backupPassword };
    expect((await request(page, 'VAULT_RECOVER', { source })).ok).toBe(false);
    await send(page, 'VAULT_RECOVER', { source, confirmed: true });
    expect((await send(page, 'VAULT_LIST_ITEMS')).map((row: { id: string }) => row.id)).toContain(item.id);
    const retained = (await inspect()).filter(key => Array.isArray(key) && key[0] === 'retained');
    expect(retained.map(key => key[2])).toEqual(before);
    expect((await request(page, 'VAULT_RECOVER', { source, confirmed: true })).ok).toBe(false);
  } finally { await page.context().close(); }
});

test('a missing activation marker can be repaired from the latest authenticated primary', async ({}, info) => {
  const page = await openManager(info.outputPath('profile'));
  try {
    await send(page, 'VAULT_SETUP', { masterPassword });
    await send(page, 'VAULT_UPSERT_ITEM', { item });
    await send(page, 'VAULT_LOCK');
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('monica-extension-secure-vault');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('vault', 'readwrite');
        tx.objectStore('vault').delete('records-active');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        db.close();
      };
    }));
    await page.reload();
    await expect(page.locator('#recovery-title')).toBeVisible();
    await expect(page.getByRole('radio', { name: /当前密码库/ })).toBeChecked();
    await page.locator('.vault-recovery input[type=password]').fill(masterPassword);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '恢复并解锁' }).click();
    await expect(page.getByText(item.title, { exact: true }).first()).toBeVisible();
    await send(page, 'VAULT_LOCK');
    await send(page, 'VAULT_UNLOCK', { masterPassword });
    expect((await send(page, 'VAULT_GET_ITEM', { itemId: item.id })).password).toBe(item.password);
  } finally { await page.context().close(); }
});

test('locked JSON replacement authenticates the current vault and switches to the backup password', async ({}, info) => {
  const page = await openManager(info.outputPath('profile'));
  try {
    await send(page, 'VAULT_SETUP', { masterPassword });
    await send(page, 'VAULT_UPSERT_ITEM', { item });
    const { backup } = await send(page, 'VAULT_AUTHENTICATED_EXPORT', {
      input: { format: 'encrypted', confirmed: true, masterPassword, backupPassword }
    });
    await send(page, 'VAULT_LOCK');
    await page.reload();
    await page.locator('.auth-password-field input').first().fill('incorrect');
    await page.getByRole('button', { name: '解锁', exact: true }).click();
    await page.locator('.legacy-backup-card summary').click();
    await page.getByLabel('选择加密整库备份', { exact: true }).setInputFiles({
      name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup))
    });
    await page.getByLabel('备份密码', { exact: true }).fill(backupPassword);
    await page.getByLabel('恢复前的当前主密码').fill(masterPassword);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '验证备份并替换恢复' }).click();
    await expect(page.getByText(item.title, { exact: true }).first()).toBeVisible();
    await send(page, 'VAULT_LOCK');
    expect((await request(page, 'VAULT_UNLOCK', { masterPassword })).ok).toBe(false);
    await send(page, 'VAULT_UNLOCK', { masterPassword: backupPassword });
    expect((await send(page, 'VAULT_GET_ITEM', { itemId: item.id })).password).toBe(item.password);
  } finally { await page.context().close(); }
});

test('encrypted folder publishes a portable vault, rotates history and refuses a conflicting file', async ({}, info) => {
  const page = await openManager(info.outputPath('profile'));
  try {
    await send(page, 'VAULT_SETUP', { masterPassword });
    await page.reload();
    // Substitute only the native chooser. IndexedDB handoff, worker I/O and
    // encryption run against a real, isolated browser file system.
    await page.evaluate(() => {
      Object.defineProperty(window, 'showDirectoryPicker', { value: () => navigator.storage.getDirectory() });
    });
    await page.getByRole('button', { name: '设置与备份', exact: true }).click();
    await page.locator('[data-settings-entry="backup"]').click();
    const panel = page.locator('.vault-directory-panel');
    await panel.getByRole('button', { name: '配置外部目录' }).click();
    await panel.getByLabel('当前主密码', { exact: true }).fill(masterPassword);
    await panel.getByLabel('备份密码 *', { exact: true }).fill(backupPassword);
    await panel.getByLabel('确认备份密码 *', { exact: true }).fill(backupPassword);
    await panel.locator('m3e-checkbox').click();
    await panel.getByRole('button', { name: '选择目录并启用' }).click();
    await expect(panel.locator('.dir-metric-sub')).toBeVisible();
    const { fileName } = await send(page, 'VAULT_DIRECTORY_STATUS');
    const readFile = (name: string) => page.evaluate(async file => {
      const folder = await navigator.storage.getDirectory();
      const handle = await folder.getFileHandle(file);
      return (await handle.getFile()).text();
    }, name);
    const first = await readFile(fileName);
    await send(page, 'VAULT_UPSERT_ITEM', { item });
    await expect.poll(() => readFile(fileName)).not.toBe(first);
    const saved = await readFile(fileName);
    for (const secret of [masterPassword, backupPassword, item.password]) expect(saved).not.toContain(secret);
    const { envelope } = JSON.parse(saved);
    const { key } = await deriveVaultKey(backupPassword, envelope.kdf);
    expect((await decryptVaultState(envelope, key)).items[0].id).toBe(item.id);
    expect(await readFile(fileName.slice(0, -5) + '.backup-1.json')).toBe(first);
    await page.evaluate(async name => {
      const directory = await navigator.storage.getDirectory();
      const stream = await (await directory.getFileHandle(name)).createWritable();
      await stream.write('external edit');
      await stream.close();
    }, fileName);
    await send(page, 'VAULT_UPSERT_ITEM', { item: { ...item, notes: 'kept locally' } });
    expect((await send(page, 'VAULT_DIRECTORY_FLUSH')).problem).toBe('conflict');
    expect(await readFile(fileName)).toBe('external edit');
    expect((await request(page, 'VAULT_DIRECTORY_DISABLE')).ok).toBe(false);
    await send(page, 'VAULT_LOCK');
    expect((await request(page, 'VAULT_DIRECTORY_FLUSH')).ok).toBe(false);
    await send(page, 'VAULT_UNLOCK', { masterPassword });
    expect((await send(page, 'VAULT_GET_ITEM', { itemId: item.id })).notes).toBe('kept locally');
    await send(page, 'VAULT_DIRECTORY_DISABLE', { confirmed: true });
    expect((await send(page, 'VAULT_DIRECTORY_STATUS')).enabled).toBe(false);
    expect(await readFile(fileName)).toBe('external edit');
  } finally { await page.context().close(); }
});

test('initialization history recovers from preference loss and requires confirmation after database loss', async ({}, info) => {
  const page = await openManager(info.outputPath('profile'));
  try {
    await send(page, 'VAULT_SETUP', { masterPassword });
    await send(page, 'VAULT_LOCK');
    const marker = 'monica.vault.initialized.v1';
    await page.evaluate(key => chrome.storage.local.remove(key), marker);
    expect(await send(page, 'VAULT_STATUS')).toBe('locked');
    await expect.poll(() => page.evaluate(async key => (await chrome.storage.local.get(key))[key], marker)).toBe(true);
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const remove = indexedDB.deleteDatabase('monica-extension-secure-vault');
      remove.onsuccess = () => resolve();
      remove.onerror = () => reject(remove.error);
    }));
    await page.reload();
    await expect(page.locator('#recovery-title')).toBeVisible();
    expect((await request(page, 'VAULT_SETUP', { masterPassword })).ok).toBe(false);
    const button = page.getByRole('button', { name: '继续首次设置' });
    page.once('dialog', dialog => dialog.dismiss());
    await button.click();
    expect((await request(page, 'VAULT_STATUS')).code).toBe('VAULT_RECOVERY_REQUIRED');
    page.once('dialog', dialog => dialog.accept());
    await button.click();
    await expect(page.locator('#first-run-title')).toBeVisible();
    expect(await send(page, 'VAULT_STATUS')).toBe('uninitialized');
  } finally { await page.context().close(); }
});

test('an authenticated checkpoint distinguishes a damaged encrypted head from a wrong password', async ({}, info) => {
  const page = await openManager(info.outputPath('profile'));
  try {
    await send(page, 'VAULT_SETUP', { masterPassword });
    await send(page, 'VAULT_UPSERT_ITEM', { item });
    await send(page, 'VAULT_LOCK');
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('monica-extension-secure-vault');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const tx = db.transaction('vault', 'readwrite');
      const store = tx.objectStore('vault');
      const primary = store.get('primary');
      primary.onsuccess = () => {
        const head = primary.result;
        const first = head.ciphertext[0] === 'A' ? 'B' : 'A';
        store.put({ ...head, ciphertext: first + head.ciphertext.slice(1) }, 'primary');
      };
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    });
    expect((await request(page, 'VAULT_UNLOCK', { masterPassword: 'incorrect' })).ok).toBe(false);
    expect((await request(page, 'VAULT_RECOVERY_OPTIONS')).ok).toBe(false);
    await page.reload();
    await page.locator('.auth-password-field input').first().fill(masterPassword);
    await page.getByRole('button', { name: '解锁', exact: true }).click();
    await expect(page.locator('#recovery-title')).toBeVisible();
    const context = page.context();
    const popup = await context.newPage();
    const cdp = await context.newCDPSession(popup);
    const workerUrl = context.serviceWorkers()[0].url();
    let versionId = '';
    cdp.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
      const worker = versions.find(version => version.scriptURL === workerUrl && version.runningStatus === 'running');
      if (worker) versionId = worker.versionId;
    });
    await cdp.send('ServiceWorker.enable');
    await expect.poll(() => versionId).not.toBe('');
    await cdp.send('ServiceWorker.stopWorker', { versionId });
    await cdp.detach();
    await popup.goto(new URL('popup.html', page.url()).href);
    await expect(popup.getByRole('alert')).toContainText('检查密码库');
    await expect(popup.getByRole('alert').getByRole('button', { name: '打开密码库管理' })).toBeVisible();
    expect((await request(popup, 'VAULT_RECOVERY_OPTIONS')).ok).toBe(false);
    await popup.close();
    await page.reload();
    await expect(page.locator('#recovery-title')).toBeVisible();
    await page.locator('.vault-recovery input[type=password]').fill(masterPassword);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '恢复并解锁' }).click();
    await expect(page.locator('#main-content')).toBeVisible();
    expect(await send(page, 'VAULT_STATUS')).toBe('unlocked');
    expect((await request(page, 'VAULT_RECOVERY_OPTIONS')).ok).toBe(false);
  } finally { await page.context().close(); }
});
