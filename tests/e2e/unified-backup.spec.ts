import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { launchEdgeContext } from './fixtures/edge';

async function send(page: Page, input: Record<string, unknown>) {
  const response = await page.evaluate(message => chrome.runtime.sendMessage(message), input);
  expect(response.ok, response.error).toBe(true); return response.data;
}
test('unified production backup restores encrypted native history and attachments in a new profile', async ({}, info) => {
  test.setTimeout(240_000);
  const fixtureRoot = process.env.MONICA_CONFLICT_FIXTURE_DIR;
  test.skip(!fixtureRoot, 'Synthetic native encrypted fixture required.');
  const fixture = JSON.parse(await readFile(path.join(fixtureRoot!, 'fixture.json'), 'utf8'));
  const bytes = await readFile(path.join(fixtureRoot!, 'synthetic-conflicts.zip'));
  const master = 'Synthetic unified current password', backupPassword = 'Synthetic unified portable password';
  const extension = path.resolve(process.env.MONICA_UX_EXTENSION || 'dist'), contexts: BrowserContext[] = [];
  async function launch(label: string) {
    const context = await launchEdgeContext(info.outputPath(label), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1100, height: 950 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] }); contexts.push(context);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); page.setDefaultTimeout(20_000);
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    return page;
  }
  const openSettings = async (page: Page, intent: 'create' | 'restore' = 'create') => {
    await page.getByRole('button', { name: '设置与备份', exact: true }).click();
    await page.locator('[data-settings-entry="backup"]').click();
    await page.getByRole('button', { name: intent === 'create' ? '创建加密备份' : '从备份恢复', exact: true }).click();
    return page.locator('[data-unified-backup]');
  };
  try {
    const source = await launch('source-profile');
    await send(source, { type: 'VAULT_SETUP', masterPassword: master });
    await source.evaluate(() => chrome.storage.local.set({ 'monica.sync.preferences.v1': { enabled: false } }));
    const transfer = await send(source, { type: 'MDBX2_TRANSFER_BEGIN', sizeBytes: bytes.length, sha256: fixture.sha256 });
    for (let offset = 0; offset < bytes.length; offset += transfer.maxChunkBytes)
      await send(source, { type: 'MDBX2_TRANSFER_CHUNK', transferId: transfer.transferId, offset, dataBase64: bytes.subarray(offset, offset + transfer.maxChunkBytes).toString('base64') });
    const file = await send(source, { type: 'MDBX2_TRANSFER_FINISH', transferId: transfer.transferId });
    const operationId = randomUUID(), name = 'Synthetic unified native source';
    await send(source, { type: 'MDBX2_IMPORT_PREPARE', operationId, source: { kind: 'file', handle: file.fileHandle }, credential: { method: 'password', password: fixture.password }, name, kind: 'mdbx-complete-backup-zip' });
    const attached = await send(source, { type: 'MDBX2_IMPORT_COMMIT', operationId, name });
    const providerId = attached.account.id;
    const original = await send(source, { type: 'MDBX2_OBJECT_REVEAL', providerId, objectId: fixture.conflicts[0].objectId });
    const logicalObjectId = 'password:' + randomUUID();
    await send(source, { type: 'MDBX2_OBJECT_UPSERT', providerId, operationId: randomUUID(), input: {
      logicalObjectId, collectionId: original.collectionId, objectTypeId: 'login', title: 'Synthetic attachment source',
      payloadJson: JSON.stringify({ monica_entry_id: logicalObjectId, username: 'synthetic-user', password_plain: 'synthetic-attachment-secret' }) } });
    await send(source, { type: 'PROVIDER_SYNC', providerId });
    const attachmentItem = (await send(source, { type: 'VAULT_LIST_ITEMS' })).find((row: any) => row.title === 'Synthetic attachment source');
    expect(attachmentItem).toBeTruthy();
    const attachment = Buffer.alloc(300_007); for (let i = 0; i < attachment.length; i++) attachment[i] = i % 251;
    const upload = await send(source, { type: 'PROVIDER_ATTACHMENT_UPLOAD_BEGIN', providerId, itemId: attachmentItem.id,
      fileName: 'synthetic.bin', mediaType: 'application/octet-stream', sizeBytes: attachment.length, sha256: createHash('sha256').update(attachment).digest('hex') });
    for (let offset = 0; offset < attachment.length; offset += 32768) await send(source, { type: 'PROVIDER_ATTACHMENT_UPLOAD_CHUNK', providerId,
      transferId: upload.transferId, offset, dataBase64: attachment.subarray(offset, offset + 32768).toString('base64') });
    await send(source, { type: 'PROVIDER_ATTACHMENT_UPLOAD_FINISH', providerId, itemId: attachmentItem.id, transferId: upload.transferId });
    const diagnostics = await send(source, { type: 'MDBX2_VAULT_DIAGNOSTICS', providerId });
    expect(diagnostics.diagnostics.externalAttachmentCount).toBeGreaterThan(0);
    await source.reload();
    const dialog = await openSettings(source);
    await dialog.getByLabel('当前主密码', { exact: true }).fill(master);
    await dialog.getByLabel('备份密码 *', { exact: true }).fill(backupPassword);
    await dialog.getByLabel('确认备份密码 *', { exact: true }).fill(backupPassword);
    await dialog.getByRole('button', { name: '验证并生成备份', exact: true }).click();
    await expect(dialog.locator('[data-unified-inventory]')).toContainText(name);
    await expect(dialog.locator('.backup-source').filter({ hasText: name })).toContainText('已包含完整原生库');
    expect(await dialog.locator('input[type=password]').count()).toBe(0);
    await source.setViewportSize({ width: 390, height: 844 });
    for (const locale of ['zh-CN', 'en', 'ja', 'ko', 'de', 'es', 'ru', 'vi']) {
      await source.evaluate(async value => {
        await chrome.storage.local.set({ 'monica.locale': value });
        document.documentElement.style.fontSize = '150%';
        document.documentElement.style.colorScheme = ['en', 'ko', 'es', 'vi'].includes(value) ? 'dark' : 'light';
      }, locale);
      const dictionary = locale === 'zh-CN' ? {} : JSON.parse(await readFile(locale === 'en' ? 'src/i18n/ui-en.json' : `public/locales/ui-${locale}.json`, 'utf8'));
      await expect(dialog.getByRole('heading', { name: dictionary['创建加密备份'] || '创建加密备份', exact: true })).toBeVisible();
      expect(await source.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await source.screenshot({ path: info.outputPath(`backup-${locale}.png`) });
    }
    await source.evaluate(() => chrome.storage.local.set({ 'monica.locale': 'zh-CN' }));
    const downloading = source.waitForEvent('download');
    await dialog.getByRole('button', { name: /^(保存统一备份|确认保存部分备份)$/ }).click();
    const download = await downloading, archivePath = info.outputPath('synthetic.monica-backup'); await download.saveAs(archivePath);
    const encrypted = await readFile(archivePath); expect(encrypted.subarray(0, Buffer.byteLength('MONICA_ENC_V2')).toString()).toBe('MONICA_ENC_V2');
    expect(encrypted.includes(Buffer.from(master))).toBe(false); expect(encrypted.includes(Buffer.from('local-secret'))).toBe(false);
    await send(source, { type: 'VAULT_LOCK' }); await expect(dialog).toHaveCount(0);

    const target = await launch('target-profile');
    await expect.poll(() => send(target, { type: 'VAULT_STATUS' })).toBe('uninitialized');
    await target.getByRole('button', { name: /恢复备份/ }).click();
    await target.getByRole('button', { name: '选择备份并恢复', exact: true }).click();
    const restore = target.locator('[data-unified-backup]');
    const damaged = Buffer.from(encrypted); damaged[damaged.length - 1] ^= 1;
    await restore.locator('[data-unified-file]').setInputFiles({ name: 'damaged.monica-backup', mimeType: 'application/octet-stream', buffer: damaged });
    await restore.getByLabel('备份密码', { exact: true }).fill(backupPassword);
    await restore.getByRole('button', { name: '解密并核对备份', exact: true }).click();
    await expect(restore.getByRole('alert')).toBeVisible(); expect(await send(target, { type: 'VAULT_STATUS' })).toBe('uninitialized');
    await restore.locator('[data-unified-file]').setInputFiles(archivePath);
    await restore.getByLabel('备份密码', { exact: true }).fill(backupPassword);
    await restore.getByRole('button', { name: '解密并核对备份', exact: true }).click();
    await expect(restore.locator('[data-unified-inventory]')).toContainText(name);
    await restore.getByLabel('再次输入备份密码', { exact: true }).fill(backupPassword);
    await restore.getByRole('button', { name: '恢复到此浏览器', exact: true }).click();
    await restore.getByRole('button', { name: '确认恢复', exact: true }).click();
    await expect(restore).toContainText('扩展状态已恢复');
    const restoredSources = await send(target, { type: 'PROVIDER_LIST' });
    expect(restoredSources.find((row: any) => row.id === providerId).enabled).toBe(false);
    await target.evaluate(() => {
      const originalSend = chrome.runtime.sendMessage.bind(chrome.runtime);
      let interrupt = true;
      chrome.runtime.sendMessage = (async (message: { type?: string }) => {
        const response = await originalSend(message);
        if (message?.type === 'MDBX2_IMPORT_COMMIT' && interrupt) { interrupt = false; throw new Error('Synthetic lost response after durable native import'); }
        return response;
      }) as typeof chrome.runtime.sendMessage;
    });
    await restore.getByLabel('原 MDBX 密码', { exact: true }).fill(fixture.password);
    await restore.getByRole('button', { name: '接入所选独立副本', exact: true }).click();
    await restore.getByRole('button', { name: '确认恢复', exact: true }).click();
    await expect(restore.getByRole('alert')).toContainText('Synthetic lost response');
    await restore.getByRole('button', { name: '接入所选独立副本', exact: true }).click();
    await restore.getByRole('button', { name: '确认恢复', exact: true }).click();
    await expect(restore).toContainText('已接入独立副本');
    const restored = (await send(target, { type: 'PROVIDER_LIST' })).find((row: any) => row.kind === 'mdbx2' && row.id !== providerId);
    expect(restored.config.vaultHandle).not.toBe(attached.account.config.vaultHandle);
    const read = await send(target, { type: 'MDBX2_OBJECT_REVEAL', providerId: restored.id, objectId: original.objectId });
    expect(read.payloadJson).toBe(original.payloadJson);
    const finalDiagnostics = await send(target, { type: 'MDBX2_VAULT_DIAGNOSTICS', providerId: restored.id });
    expect(finalDiagnostics.diagnostics).toEqual(diagnostics.diagnostics);
    const restoredItem = (await send(target, { type: 'VAULT_LIST_ITEMS' })).find((row: any) => row.title === 'Synthetic attachment source' && row.providerRefs.some((ref: any) => ref.providerId === restored.id));
    const catalog = await send(target, { type: 'PROVIDER_ATTACHMENT_LIST', providerId: restored.id, itemId: restoredItem.id });
    expect(catalog.items).toHaveLength(1);
    const reading = await send(target, { type: 'PROVIDER_ATTACHMENT_READ_BEGIN', providerId: restored.id, itemId: restoredItem.id, attachmentId: catalog.items[0].attachmentId });
    const chunks: Buffer[] = [];
    try { for (let offset = 0; offset < reading.sizeBytes;) {
      const chunk = await send(target, { type: 'PROVIDER_ATTACHMENT_READ_CHUNK', providerId: restored.id, readHandle: reading.readHandle, offset });
      chunks.push(Buffer.from(chunk.dataBase64, 'base64')); offset = chunk.nextOffset;
    } } finally { await send(target, { type: 'PROVIDER_ATTACHMENT_READ_RELEASE', providerId: restored.id, readHandle: reading.readHandle }); }
    expect(Buffer.concat(chunks)).toEqual(attachment);
    await restore.getByRole('button', { name: '关闭', exact: true }).click();
    await target.reload();
    const reopened = await openSettings(target, 'restore');
    await reopened.locator('[data-unified-file]').setInputFiles(archivePath);
    await reopened.getByLabel('备份密码', { exact: true }).fill(backupPassword);
    await reopened.getByRole('button', { name: '解密并核对备份', exact: true }).click();
    await expect(reopened.locator('[data-unified-inventory]')).toBeVisible();
    await reopened.getByRole('button', { name: '接入所选独立副本', exact: true }).click();
    await reopened.getByRole('button', { name: '确认恢复', exact: true }).click();
    await expect(reopened).toContainText('已接入独立副本');
    expect((await send(target, { type: 'PROVIDER_LIST' })).filter((row: any) => row.kind === 'mdbx2')).toHaveLength(2);
    await target.screenshot({ path: info.outputPath('independent-restored.png') });
    await send(target, { type: 'VAULT_LOCK' }); await expect(reopened).toHaveCount(0);
    await send(target, { type: 'VAULT_UNLOCK', masterPassword: backupPassword });
    expect((await send(target, { type: 'PROVIDER_LIST' })).some((row: any) => row.id === restored.id)).toBe(true);
    await contexts.pop()!.close();
    const cold = await launch('target-profile');
    await send(cold, { type: 'VAULT_UNLOCK', masterPassword: backupPassword });
    await send(cold, { type: 'MDBX2_VAULT_OPEN', input: { providerId: restored.id, name: restored.name, source: { kind: 'vault', handle: restored.config.vaultHandle }, credential: { method: 'password', password: fixture.password } } });
    expect((await send(cold, { type: 'MDBX2_OBJECT_REVEAL', providerId: restored.id, objectId: original.objectId })).payloadJson).toBe(original.payloadJson);
    expect((await send(cold, { type: 'MDBX2_VAULT_DIAGNOSTICS', providerId: restored.id })).diagnostics).toEqual(diagnostics.diagnostics);

  } finally { for (const context of contexts.reverse()) await context.close(); }
});
