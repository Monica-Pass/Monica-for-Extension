import { expect, test } from '@playwright/test';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { launchEdgeContext } from './fixtures/edge';
import { createEmptyVaultState, createLoginItem, type ProviderAccount, type VaultItem } from '../../src/core/model';
import { createWalletContent, editWalletContent, putWalletContent } from '../../src/core/password-content';
import { deriveVaultKey, encryptVaultState } from '../../src/security/vault-crypto';
import type { Mdbx2LocalWrite } from '../../src/providers/mdbx2/local-write-journal';

for (const reviewed of [false, true]) test(`retained drafts never generate OTP or read current attachments, including nested details (reviewed=${reviewed})`, async ({}, info) => {
  test.setTimeout(120_000);
  const state = createEmptyVaultState(), id = randomUUID(), handle = randomUUID(), vaultId = randomUUID();
  const account: ProviderAccount = { id: 'draft-source', kind: 'mdbx2', name: 'Synthetic draft source', enabled: true,
    isDefaultSaveTarget: false, config: { vaultHandle: handle, nativeVaultId: vaultId, runtimeBackend: 'browser' } };
  state.providers.push(account);
  const base = createLoginItem({ title: 'Draft bound login', password: 'synthetic-draft-secret', providerRefs: [{ providerId: account.id }] });
  const common = { favorite: false, notes: '', createdAt: base.createdAt, updatedAt: base.updatedAt, providerRefs: base.providerRefs };
  const totp: VaultItem = { ...common, id: randomUUID(), kind: 'totp', title: 'Draft TOTP', secret: 'JBSWY3DPEHPK3PXP', issuer: 'Synthetic', accountName: 'synthetic', digits: 6, period: 30, algorithm: 'SHA1', otpType: 'TOTP' };
  const hotp: VaultItem = { ...totp, id: randomUUID(), title: 'Draft HOTP', otpType: 'HOTP', counter: '7' };
  const faceName = 'wallet-draft-face';
  const card: VaultItem = { ...common, id: randomUUID(), kind: 'card', title: 'Draft card', number: '4111111111111111', cardholderName: 'Synthetic', expiryMonth: '12', expiryYear: '2030', securityCode: '123',
    cardFace: { imageAttachmentName: faceName, displayMode: 'ALL', showBrandIcon: true } };
  const note: VaultItem = { ...common, id: randomUUID(), kind: 'secure-note', title: 'Draft linked note', content: 'Synthetic note', tags: [], isMarkdown: false };
  const nestedCard = createWalletContent('BANK_CARD', 'Draft nested card', { cardNumber: card.number });
  const wallet = editWalletContent(nestedCard, {
    data: { cardFace: card.cardFace },
    assets: [{ name: faceName, displayName: 'Synthetic face.png', mimeType: 'image/png', size: 123, role: 'CARD_FACE', sha256: 'a'.repeat(64) }]
  });
  const login = { ...base, boundTotpItemId: hotp.id, boundNoteEntryId: `note:${note.id}`, customFields: putWalletContent([], wallet) };
  const drafts: VaultItem[] = [login, totp, hotp, card, note];
  const journal: Mdbx2LocalWrite = { version: reviewed ? 2 : 1, id, phase: reviewed ? 'reviewed' : 'needs-review', createdAt: base.createdAt,
    ...(reviewed ? { terminalMissing: [{ providerId: account.id, itemId: login.id }] } : {}),
    items: drafts.map(after => ({ after })), queueBefore: [], queueAfter: [], fields: [], observations: [],
    groups: [{ account, vaultId, scope: 'b'.repeat(64), expired: true,
      local: { method: 'object.localBatch', version: 1, epoch: randomUUID(), revision: { vaultId, revisionSha256: 'c'.repeat(64) } },
      entries: drafts.map(item => ({ itemId: item.id, mutation: { kind: 'upsert', logicalObjectId: `password:${item.id}`, objectTypeId: 'login', title: item.title, payloadJson: '{}' } })) }] };
  state.schemaVersion = 3; state.mdbx2LocalWrites = [journal];
  state.items.push(createLoginItem({ title: 'Unrelated saved item', password: 'synthetic-original' }));
  const password = 'Synthetic draft review master password', { key, kdf } = await deriveVaultKey(password);
  const backup = { magic: 'MONICA_EXTENSION_BACKUP', version: 1, exportedAt: base.createdAt, envelope: await encryptVaultState(state, key, kdf) };
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1100, height: 950 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    await context.addInitScript(() => {
      const audit = { otpSigns: 0, copies: 0, attachments: 0, counters: 0 };
      Object.assign(window, { draftAudit: audit });
      const sign = crypto.subtle.sign.bind(crypto.subtle);
      crypto.subtle.sign = async (...args) => { if (String(typeof args[0] === 'string' ? args[0] : args[0].name).toUpperCase() === 'HMAC') audit.otpSigns++; return sign(...args); };
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { audit.copies++; } } });
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = ((message: { type?: string }, ...args: unknown[]) => {
        if (/ATTACHMENT/.test(message.type || '')) audit.attachments++;
        if (/HOTP/.test(message.type || '')) audit.counters++;
        return (send as (...args: unknown[]) => unknown)(message, ...args);
      }) as typeof chrome.runtime.sendMessage;
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); page.setDefaultTimeout(15_000); const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
    await page.goto(url);
    expect(await page.evaluate(({ backup, password }) => chrome.runtime.sendMessage({ type: 'VAULT_RESTORE_ENCRYPTED', backup, backupPassword: password }), { backup, password })).toMatchObject({ ok: true });
    await page.reload(); await page.getByRole('button', { name: '密码源', exact: true }).click();
    await page.getByRole('button', { name: '查看保留草稿', exact: true }).click();
    await expect(page.locator('[data-draft-otp-disabled]')).toBeVisible();
    for (const title of ['Draft TOTP', 'Draft HOTP', 'Draft bound login']) {
      await page.locator('[data-native-draft]').getByRole('button', { name: title, exact: true }).click();
      await expect(page.locator('[data-draft-otp-disabled]')).toBeVisible();
      await expect(page.locator('.detail-otp')).toHaveCount(0);
    }
    await page.getByRole('button', { name: '查看完整副本', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Draft nested card', exact: true, level: 2 })).toBeVisible();
    await expect(page.locator('.wallet-card-face')).toHaveCount(0);
    await page.getByRole('dialog').last().getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '查看关联笔记', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Draft linked note', exact: true })).toBeVisible();
    await page.getByRole('dialog').last().getByRole('button', { name: '关闭', exact: true }).click();
    await page.locator('[data-native-draft]').getByRole('button', { name: 'Draft card', exact: true }).click();
    await expect(page.locator('.wallet-card-face')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '打开卡面图片', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { draftAudit: object }).draftAudit)).toEqual({ otpSigns: 0, copies: 0, attachments: 0, counters: 0 });
    await page.screenshot({ path: info.outputPath('draft-readonly.png') });
    if (reviewed) {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      for (const locale of ['zh-CN', 'en', 'ja', 'ko', 'de', 'es', 'ru', 'vi']) {
        const dictionary = locale === 'zh-CN' ? {} : JSON.parse(await readFile(locale === 'en' ? 'src/i18n/ui-en.json' : `public/locales/ui-${locale}.json`, 'utf8'));
        await page.evaluate(locale => chrome.storage.local.set({ 'monica.locale': locale }), locale);
        await page.emulateMedia({ colorScheme: ['en', 'ko', 'es', 'vi'].includes(locale) ? 'dark' : 'light' });
        await expect(page.locator('[data-native-draft] h3')).toHaveText(dictionary['保留草稿（只读）'] || '保留草稿（只读）');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await expect(page.locator('[data-native-draft]').getByRole('button', { name: 'Draft card', exact: true })).toBeVisible();
        await page.screenshot({ path: info.outputPath(`draft-${locale}-large.png`), fullPage: true });
      }
      await page.evaluate(() => chrome.storage.local.set({ 'monica.locale': 'zh-CN' }));
      await page.setViewportSize({ width: 1100, height: 950 });
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    }
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LOCK' }))).toMatchObject({ ok: true });
    await expect(page.locator('[data-native-draft]')).toHaveCount(0);
    expect(await page.evaluate(conflictId => chrome.runtime.sendMessage({ type: 'PROVIDER_CONFLICT_RESOLVE', conflictId, resolution: 'inspect-draft' }), `${id}:${account.id}`)).toMatchObject({ ok: false });
    if (reviewed) {
      expect(await page.evaluate(masterPassword => chrome.runtime.sendMessage({ type: 'VAULT_UNLOCK', masterPassword }), password)).toMatchObject({ ok: true });
      await page.reload(); await page.getByRole('button', { name: '密码源', exact: true }).click();
      await page.getByRole('button', { name: '删除草稿', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('此操作无法撤销');
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
      await expect(page.getByRole('button', { name: '查看保留草稿', exact: true })).toBeVisible();
      await page.getByRole('button', { name: '删除草稿', exact: true }).click();
      await dialog.getByRole('button', { name: '删除草稿', exact: true }).click();
      await expect(page.getByRole('button', { name: '查看保留草稿', exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LIST_ITEMS' }))).toMatchObject({ ok: true, data: [expect.objectContaining({ title: 'Unrelated saved item' })] });
    }
  } finally { await context.close(); }
});
