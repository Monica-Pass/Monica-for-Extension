import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { launchEdgeContext } from './fixtures/edge';

async function send(page: Page, message: Record<string, unknown>) {
  const result = await page.evaluate(input => chrome.runtime.sendMessage(input), message);
  expect(result.ok, result.error).toBe(true);
  return result.data;
}

test('production conflict comparison masks values, merges, copies, rejects stale choices and clears on lock', async ({}, info) => {
  const fixtureRoot = process.env.MONICA_CONFLICT_FIXTURE_DIR;
  test.skip(!fixtureRoot, 'Generate synthetic encrypted snapshots with the native conflict_review_production_contract_and_export_fixture test.');
  test.setTimeout(180_000);
  const fixture = JSON.parse(await readFile(path.join(fixtureRoot!, 'fixture.json'), 'utf8'));
  const bytes = await readFile(path.join(fixtureRoot!, 'synthetic-conflicts.zip'));
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1100, height: 950 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); page.setDefaultTimeout(15_000);
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const master = 'Synthetic conflict review master password';
    await send(page, { type: 'VAULT_SETUP', masterPassword: master });
    await page.evaluate(() => chrome.storage.local.set({ 'monica.sync.preferences.v1': { enabled: false } }));
    const transfer = await send(page, { type: 'MDBX2_TRANSFER_BEGIN', sizeBytes: bytes.length, sha256: fixture.sha256 });
    for (let offset = 0; offset < bytes.length; offset += transfer.maxChunkBytes) {
      await send(page, { type: 'MDBX2_TRANSFER_CHUNK', transferId: transfer.transferId, offset, dataBase64: bytes.subarray(offset, offset + transfer.maxChunkBytes).toString('base64') });
    }
    const file = await send(page, { type: 'MDBX2_TRANSFER_FINISH', transferId: transfer.transferId });
    const operationId = randomUUID(), name = 'Synthetic conflict source';
    await send(page, { type: 'MDBX2_IMPORT_PREPARE', operationId, source: { kind: 'file', handle: file.fileHandle },
      credential: { method: 'password', password: fixture.password }, name, kind: 'mdbx-complete-backup-zip' });
    await send(page, { type: 'MDBX2_IMPORT_COMMIT', operationId, name });
    const provider = (await send(page, { type: 'PROVIDER_LIST' })).find((p: { name: string }) => p.name === name);
    expect(provider.config.runtimeBackend).toBe('browser');
    const providerId = provider.id;
    await page.reload(); await page.getByRole('button', { name: '密码源', exact: true }).click();
    await page.locator(`[data-home-provider-id="${providerId}"]`).getByRole('button', { name: '管理 MDBX2', exact: true }).click();
    const dialog = page.locator('.mdbx2-dialog[role="dialog"]');
    // Opening settings may use the existing session or request a database password.
    if (await dialog.getByRole('button', { name: '解锁本机副本', exact: true }).isVisible()) {
      await dialog.getByLabel('保险库密码（可留空）', { exact: true }).fill(fixture.password);
      await dialog.getByRole('button', { name: '解锁本机副本', exact: true }).click();
    }
    await dialog.getByRole('tab', { name: '冲突与历史', exact: true }).click();
    // Opening an unlocked source already loads conflicts; refresh that section.
    await expect(dialog.locator('.mdbx2-conflict-row')).toHaveCount(3);
    await dialog.locator('.mdbx2-conflict-header').getByRole('button', { name: '刷新', exact: true }).click();
    const select = async (title: string) => {
      await dialog.locator('.mdbx2-conflict-row').filter({ hasText: title }).click();
      await dialog.getByRole('button', { name: '授权读取双方内容', exact: true }).click();
      await expect(dialog.locator('[data-conflict-review] .comparison-field')).not.toHaveCount(0);
    };
    await select('Synthetic merge');
    const review = dialog.locator('[data-conflict-review]');
    await expect(review).not.toContainText('local-secret');
    await expect(review).not.toContainText('remote-secret');
    const passwordRow = review.locator('.comparison-field').filter({ has: page.locator('.field-heading strong', { hasText: /^密码$/ }) });
    await passwordRow.getByRole('button', { name: '显示这一项', exact: true }).click();
    await expect(passwordRow).toContainText('local-secret'); await expect(passwordRow).toContainText('remote-secret');
    await passwordRow.getByRole('button', { name: '合并时保留本机值', exact: true }).click();
    await review.getByRole('button', { name: '合并所选字段', exact: true }).click();
    await expect(review).not.toContainText('local-secret');
    await review.getByRole('button', { name: '返回比较', exact: true }).click();
    await expect(review).not.toContainText('local-secret');
    await review.getByRole('button', { name: '合并所选字段', exact: true }).click();
    await review.getByRole('button', { name: '确认保存', exact: true }).click();
    await expect(dialog.locator('.mdbx2-conflict-row').filter({ hasText: 'Synthetic merge' })).toHaveCount(0);
    const read = (objectId: string) => send(page, { type: 'MDBX2_OBJECT_REVEAL', providerId, objectId });
    expect(JSON.parse((await read(fixture.conflicts[0].objectId)).payloadJson)).toMatchObject({ username: 'local-user', password_plain: 'remote-secret' });

    await select('Synthetic copy');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
    for (const locale of ['zh-CN', 'en', 'ja', 'ko', 'de', 'es', 'ru', 'vi']) {
      const dictionary = locale === 'zh-CN' ? {} : JSON.parse(await readFile(locale === 'en' ? 'src/i18n/ui-en.json' : `public/locales/ui-${locale}.json`, 'utf8'));
      await page.evaluate(locale => chrome.storage.local.set({ 'monica.locale': locale }), locale);
      await page.emulateMedia({ colorScheme: ['en', 'ko', 'es', 'vi'].includes(locale) ? 'dark' : 'light' });
      await expect(review.getByRole('button', { name: dictionary['保留两份'] || '保留两份', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await review.locator('.comparison-field').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`comparison-${locale}.png`) });
      await review.getByRole('button', { name: dictionary['保留两份'] || '保留两份', exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`actions-${locale}.png`) });
    }
    await page.evaluate(() => chrome.storage.local.set({ 'monica.locale': 'zh-CN' }));
    await review.getByRole('button', { name: '保留两份', exact: true }).click();
    await review.getByRole('button', { name: '确认保存', exact: true }).click();
    await expect(dialog.locator('.mdbx2-conflict-row').filter({ hasText: 'Synthetic copy' })).toHaveCount(0);
    expect(JSON.parse((await read(fixture.conflicts[1].objectId)).payloadJson).password_plain).toBe('local-secret');
    const originalCopy = await read(fixture.conflicts[1].objectId);
    const objects = await send(page, { type: 'MDBX2_OBJECT_LIST', providerId, collectionId: originalCopy.collectionId, pageSize: 100 });
    const copies = objects.items.filter((item: { title: string }) => item.title === 'Synthetic copy');
    expect(copies).toHaveLength(2);
    const copy = copies.find((item: { objectId: string }) => item.objectId !== fixture.conflicts[1].objectId);
    const copied = JSON.parse((await read(copy.objectId)).payloadJson);
    expect(copied).toMatchObject({ monica_entry_id: copy.objectId, password_plain: 'remote-secret' });

    await select('Synthetic stale');
    const comparison = await send(page, { type: 'MDBX2_CONFLICT_REVIEW', providerId, conflictId: fixture.conflicts[2].conflictId });
    const current = await read(fixture.conflicts[2].objectId);
    await send(page, { type: 'MDBX2_OBJECT_UPSERT', providerId, operationId: randomUUID(), input: {
      logicalObjectId: `native:${current.objectId}`, collectionId: current.collectionId, expectedHeadCommitId: current.headCommitId,
      objectTypeId: 'login', title: 'Later edit', payloadJson: current.payloadJson } });
    const stale = await page.evaluate(input => chrome.runtime.sendMessage(input), { type: 'MDBX2_CONFLICT_REVIEW_RESOLVE', providerId,
      decision: { operationId: randomUUID(), conflictId: comparison.conflictId, token: comparison.token, choice: 'incoming-wins', incomingFields: [] } });
    expect(stale.ok).toBe(false); expect((await read(current.objectId)).title).toBe('Later edit');
    await review.getByRole('button', { name: '显示这一项', exact: true }).first().click();
    await send(page, { type: 'MDBX2_VAULT_LOCK', providerId });
    await expect(page.locator('[data-conflict-review]')).toHaveCount(0);
    const sourceDenied = await page.evaluate(input => chrome.runtime.sendMessage(input), { type: 'MDBX2_CONFLICT_REVIEW', providerId, conflictId: comparison.conflictId });
    expect(sourceDenied.ok).toBe(false);
    await send(page, { type: 'VAULT_LOCK' });
    await expect(page.locator('[data-conflict-review]')).toHaveCount(0);
    const denied = await page.evaluate(input => chrome.runtime.sendMessage(input), { type: 'MDBX2_CONFLICT_REVIEW', providerId, conflictId: comparison.conflictId });
    expect(denied.ok).toBe(false);
  } finally { await context.close(); }
});
