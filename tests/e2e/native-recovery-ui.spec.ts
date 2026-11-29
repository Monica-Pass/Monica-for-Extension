import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { launchEdgeContext } from './fixtures/edge';
import { createEmptyVaultState, createLoginItem, type ProviderAccount } from '../../src/core/model';
import { deriveVaultKey, encryptVaultState, decryptVaultState } from '../../src/security/vault-crypto';
import type { Mdbx2LocalWrite } from '../../src/providers/mdbx2/local-write-journal';

test('production recovery retains unavailable sources, persists stop, rejects old readers and clears UI on lock', async ({}, info) => {
  test.setTimeout(180_000);
  const state = createEmptyVaultState(), password = 'Synthetic recovery UI master password';
  const account: ProviderAccount = { id: 'recovery-source', kind: 'mdbx2', name: 'Synthetic unavailable source', enabled: true,
    isDefaultSaveTarget: false, config: { vaultHandle: randomUUID(), nativeVaultId: randomUUID(), runtimeBackend: 'browser' } };
  state.providers.push(account);
  const original = createLoginItem({ title: 'Unrelated retained item', password: 'synthetic original' }); state.items.push(original);
  const draft = createLoginItem({ title: 'Retained recovery draft', password: 'synthetic draft', providerRefs: [{ providerId: account.id }] });
  const journal: Mdbx2LocalWrite = { version: 1, id: randomUUID(), createdAt: draft.createdAt, items: [{ after: draft }],
    queueBefore: [], queueAfter: [], fields: [], groups: [{ account, vaultId: String(account.config.nativeVaultId), scope: 'a'.repeat(64),
      local: { method: 'object.localBatch', version: 1, epoch: randomUUID(), revision: { vaultId: String(account.config.nativeVaultId), revisionSha256: 'b'.repeat(64) } },
      entries: [{ itemId: draft.id, mutation: { kind: 'upsert', logicalObjectId: `password:${draft.id}`, objectTypeId: 'login', title: draft.title, payloadJson: '{}' } }] }] };
  state.schemaVersion = 3; state.mdbx2LocalWrites = [journal];
  const { key, kdf } = await deriveVaultKey(password);
  const initial = { magic: 'MONICA_EXTENSION_BACKUP', version: 1, exportedAt: draft.createdAt, envelope: await encryptVaultState(state, key, kdf) };
  const contexts: BrowserContext[] = [];
  const open = async (name: string, extension = path.resolve('dist')) => {
    const context = await launchEdgeContext(info.outputPath(name), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1100, height: 950 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] }); contexts.push(context);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); page.setDefaultTimeout(15_000);
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`); return page;
  };
  const send = async (page: Page, message: object) => {
    const result = await page.evaluate(message => chrome.runtime.sendMessage(message), message);
    expect(result.ok, JSON.stringify(result.error)).toBe(true); return result.data;
  };
  const exported = async (page: Page) => (await send(page, { type: 'VAULT_AUTHENTICATED_EXPORT', input: {
    format: 'encrypted', masterPassword: password, backupPassword: password, confirmed: true
  } })).backup;
  const decrypt = async (backup: any) => decryptVaultState(backup.envelope, (await deriveVaultKey(password, backup.envelope.kdf)).key);
  try {
    let page = await open('current');
    await send(page, { type: 'VAULT_RESTORE_ENCRYPTED', backup: initial, backupPassword: password });
    await page.reload(); await page.getByRole('button', { name: '密码源', exact: true }).click();
    const recovery = () => page.locator('.native-recovery');
    await expect(recovery()).toHaveCount(1);
    await recovery().getByRole('button', { name: '只读核对来源', exact: true }).click();
    await expect(recovery()).toContainText('来源暂不可用，请解锁后重试');
    expect((await decrypt(await exported(page))).mdbx2LocalWrites).toEqual([journal]);
    await recovery().getByRole('button', { name: '停止原操作', exact: true }).click();
    const dialog = () => page.getByRole('dialog');
    await expect(dialog()).toContainText('已提交部分不会撤销');
    await dialog().getByRole('button', { name: '取消', exact: true }).click();
    expect((await decrypt(await exported(page))).mdbx2LocalWrites).toEqual([journal]);
    await recovery().getByRole('button', { name: '停止原操作', exact: true }).click();
    await dialog().getByRole('button', { name: '确认停止未执行部分', exact: true }).click();
    await expect(dialog().getByRole('alert')).toBeVisible();
    await expect(dialog()).toContainText('停止决定已保存');
    await expect(dialog()).not.toContainText('曾确认缺失');
    await dialog().getByRole('button', { name: '取消', exact: true }).click();
    await expect(recovery().getByRole('button', { name: '重试停止', exact: true })).toBeVisible();
    const backup = await exported(page), stoppedState = await decrypt(backup);
    expect(stoppedState.mdbx2LocalWrites?.[0]).toMatchObject({ version: 3, stopRequested: true, items: journal.items });
    expect(stoppedState.items).toEqual([original]);

    // Every supported locale uses the actual component at narrow viewport and
    // enlarged font. Translation completeness has a separate unit gate.
    const languages = ['zh-CN', 'en', 'de', 'es', 'ja', 'ko', 'ru', 'vi'];
    for (const locale of languages) {
      const strings = locale === 'zh-CN' ? {} : JSON.parse(await readFile(locale === 'en' ? 'src/i18n/ui-en.json' : `public/locales/ui-${locale}.json`, 'utf8'));
      await page.evaluate(locale => chrome.storage.local.set({ 'monica.locale': locale }), locale);
      const retry = locale === 'zh-CN' ? '重试停止' : strings['重试停止'];
      await expect(recovery().getByRole('button', { name: retry, exact: true })).toBeVisible();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
      expect(await recovery().evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    }
    await page.evaluate(() => chrome.storage.local.set({ 'monica.locale': 'zh-CN' }));
    await recovery().scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('recovery-narrow.png'), fullPage: true });
    await recovery().screenshot({ path: info.outputPath('recovery-actions.png') });
    await page.evaluate(() => {
      const originalSend = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (async (message: { type?: string; resolution?: string }) => {
        const result = await originalSend(message);
        if (message.type === 'PROVIDER_CONFLICT_RESOLVE' && message.resolution === 'query-recovery') {
          await new Promise<void>(resolve => { Object.assign(window, { releaseRecoveryQuery: resolve }); });
        }
        return result;
      }) as typeof chrome.runtime.sendMessage;
    });
    await recovery().getByRole('button', { name: '只读核对来源', exact: true }).click();
    await page.waitForFunction(() => Boolean((window as any).releaseRecoveryQuery));
    await send(page, { type: 'VAULT_LOCK' });
    await expect(recovery()).toHaveCount(0);
    await page.evaluate(() => (window as any).releaseRecoveryQuery());
    await expect(recovery()).toHaveCount(0); expect(await page.locator('body').innerText()).not.toContain(draft.title);
    await page.context().close(); page = await open('current');
    expect(await send(page, { type: 'VAULT_STATUS' })).toBe('locked');
    await send(page, { type: 'VAULT_UNLOCK', masterPassword: password }); await page.reload();
    await page.getByRole('button', { name: '密码源', exact: true }).click();
    await expect(recovery().getByRole('button', { name: '重试停止', exact: true })).toBeVisible();
    expect((await decrypt(await exported(page))).mdbx2LocalWrites).toEqual(stoppedState.mdbx2LocalWrites);

    const previous = process.env.MONICA_E2E_PREVIOUS_DIST;
    if (previous) {
    const old = await open('old-reader', path.resolve(previous));
    await send(old, { type: 'VAULT_SETUP', masterPassword: password });
    await send(old, { type: 'VAULT_IMPORT_ITEMS', items: [original] });
    const rejected = await old.evaluate(({ backup, password }) => chrome.runtime.sendMessage({ type: 'VAULT_RESTORE_ENCRYPTED', backup,
      backupPassword: password, replaceExisting: true, currentPassword: password }), { backup, password });
    expect(rejected.ok).toBe(false);
    expect(await send(old, { type: 'VAULT_LIST_ITEMS' })).toMatchObject([{ id: original.id, password: original.password }]);
    }
    await writeFile(info.outputPath('recovery-ui.json'), JSON.stringify({ languages, stopPersistedBeforeUnavailableReply: true, coldReopenRetained: true,
      oldReaderRejected: Boolean(previous), oldDataRetained: Boolean(previous), realNativeSourceInThisUiTest: false }, null, 2));
  } finally { for (const context of contexts) await context.close(); }
});
