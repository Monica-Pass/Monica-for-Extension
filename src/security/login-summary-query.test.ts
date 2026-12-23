import { afterEach, expect, it, vi } from 'vitest';
import { createLoginItem, type TotpItem } from '../core/model';
import { createLoginIndex } from '../autofill/login-summaries';
import { createAutofillRuntime } from '../background/autofill-runtime';
import { SecureVaultService } from './secure-vault-service';
import { MemoryVaultStorage } from './vault-storage';
import { MemoryVaultSessionStore } from './vault-session';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('matches a fresh index after edits, group changes, narrowing, backspacing and switching sites', () => {
  const rows = ['Alpha', 'Alpine', 'Beta', 'Other'].map((title, i) => ({
    ...createLoginItem({ title, username: 'shared', uris: ['https://old.test'] }),
    passwordGroupId: i < 2 ? 'a' : 'b', updatedAt: '2026-01-01T00:00:00.000Z'
  }));
  const index = createLoginIndex(rows);
  const verify = () => {
    const fresh = createLoginIndex(rows);
    for (const url of ['https://old.test', 'https://new.test']) expect(index.site(url)).toEqual(fresh.site(url));
    expect(index.identities).toEqual(fresh.identities);
    for (const query of [{ text: 'Al' }, { text: 'Alpha' }, { text: 'Al' }, { text: 'Al', excludeIds: [rows[1].id] },
      { text: 'Alp', excludeMatchingUrl: 'https://old.test' }, { text: 'Alph', excludeMatchingUrl: 'https://new.test' },
      { text: 'Password 2', passwordLabel: 'Password {0}' }, { text: '' }]) {
      expect(index.select(query)).toEqual(createLoginIndex(rows).select(query));
    }
  };
  verify();
  const edited = { ...rows[0], title: 'Alpha edited', uris: ['https://new.test'], uriRules: [],
    passwordGroupId: 'b', favorite: true };
  expect(index.replace(rows[0], edited)).toBe(true);
  rows[0] = edited;
  verify();
  const renamed = { ...rows[1], title: 'Renamed', favorite: true };
  expect(index.replace(rows[1], renamed)).toBe(true);
  rows[1] = renamed;
  verify();
});
async function fixture() {
  vi.stubGlobal('chrome', { runtime: { id: 'synthetic', getURL: (name: string) => `chrome-extension://synthetic/${name}` } });
  const storage = new MemoryVaultStorage(), sessions = new MemoryVaultSessionStore();
  const vault = new SecureVaultService(storage, sessions);
  await vault.setup('');
  const items = Array.from({ length: 61 }, (_, i) => ({ ...createLoginItem({ title: `Café work ${String(i).padStart(3, '0')}`,
    username: `alice-${i}`, password: 'secret-must-stay-in-worker', notes: 'private-note-no-search',
    uris: [i === 0 ? 'https://login.example.test' : 'https://unrelated.invalid'] }), id: `row-${i}`,
    updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() }));
  await vault.importItems(items);
  const runtime = createAutofillRuntime({ service: vault } as unknown as Parameters<typeof createAutofillRuntime>[0]);
  const sender = { id: 'synthetic', url: 'chrome-extension://synthetic/popup.html', origin: 'chrome-extension://synthetic' };
  const query = (params: Record<string, unknown>, source = sender) => runtime.handlers.VAULT_LIST_LOGIN_SUMMARIES(
    { type: 'VAULT_LIST_LOGIN_SUMMARIES', query: params } as any, source, false) as Promise<any>;
  return { storage, sessions, vault, items, query };
}

it('isolates manager snapshots from the live vault and refuses reads after lock', async () => {
  const { vault } = await fixture();
  const snapshot = await vault.itemSnapshot();
  expect(Object.keys(snapshot).sort()).toEqual(['items', 'lockedAutofillIds']);
  const title = snapshot.items[0].title;
  snapshot.items[0].title = 'caller mutation';
  snapshot.lockedAutofillIds.push('row-0');
  const next = await vault.itemSnapshot();
  expect(next.items[0].title).toBe(title);
  expect(next.lockedAutofillIds).toEqual([]);
  await vault.lock();
  await expect(vault.itemSnapshot()).rejects.toThrow();
});

it.each(['lock', 'reunlock', 'policy'] as const)('desktop policy snapshots exclude vault contents and revoke delivery after %s', async change => {
  const f = await fixture();
  await f.vault.setAutofillSitePolicy({ blockedHosts: ['example.test'], saveBlockedHosts: [] });
  const context = await f.vault.readAutofillPolicyContext();
  expect(context).toMatchObject({ locked: false, items: [], credentialIdentities: {}, allowedIds: [], blockedHosts: ['example.test'] });
  expect(JSON.stringify(context)).not.toContain('secret-must-stay-in-worker');
  expect(JSON.stringify(context)).not.toContain('private-note-no-search');
  context.blockedHosts.push('caller-change.invalid');
  const current = await f.vault.readAutofillPolicyContext();
  expect(current.blockedHosts).toEqual(['example.test']);
  if (change === 'policy') await f.vault.setAutofillSitePolicy({ blockedHosts: [], saveBlockedHosts: [] });
  else {
    await f.vault.lock();
    if (change === 'reunlock') await f.vault.unlock('');
  }
  let delivered = false;
  await expect(f.vault.dispatchAutofill(current, async () => { delivered = true; })).rejects.toThrow();
  expect(delivered).toBe(false);
  await f.vault.lock();
});

it('cancels a desktop fill when the extension locks and unlocks during the desktop query', async () => {
  const f = await fixture();
  const documentId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const sendMessage = vi.fn(async (_tab: number, message: { type: string }) => message.type === 'MONICA_GET_FIELD_CONTEXT'
    ? { ok: false } : { ok: true, filledUsername: true, filledPassword: true });
  vi.stubGlobal('chrome', { runtime: chrome.runtime,
    tabs: { get: vi.fn(async () => ({ active: true })), sendMessage },
    webNavigation: { getFrame: vi.fn(async () => ({ url: 'https://login.example.test', documentId, documentLifecycle: 'active' })) } });
  const desktopBridge = { revision: 1, assertCurrent: vi.fn(), requireCurrentSession: vi.fn(async () => undefined),
    read: vi.fn(async () => {
      await f.vault.lock();
      await f.vault.unlock('');
      return { username: 'alice', password: 'desktop-secret' };
    }) };
  const runtime = createAutofillRuntime({ service: f.vault, desktopBridge } as unknown as Parameters<typeof createAutofillRuntime>[0]);
  const sender = { id: 'synthetic', url: 'chrome-extension://synthetic/popup.html', origin: 'chrome-extension://synthetic' };
  await expect(runtime.handlers.DESKTOP_FILL_LOGIN({ type: 'DESKTOP_FILL_LOGIN', credentialId: '7', tabId: 4, frameId: 0,
    documentId, expectedOrigin: 'https://login.example.test' }, sender, false)).rejects.toThrow();
  expect(desktopBridge.read).toHaveBeenCalledOnce();
  expect(sendMessage.mock.calls.some(([, message]) => message.type === 'MONICA_FILL_CREDENTIAL')).toBe(false);
  await f.vault.lock();
});

it('returns only the requested summary page and searches the whole vault across fields', async () => {
  const f = await fixture();
  const fullRead = vi.spyOn(f.vault, 'listItems');
  const page = await f.query({ page: 2, text: '', passwordLabel: 'Password {0}', excludeMatchingUrl: 'https://login.example.test' });
  expect(page).toMatchObject({ page: 2, total: 60 });
  expect(page.items).toHaveLength(20);
  expect(JSON.stringify(page)).not.toMatch(/secret-must|private-note/);
  expect(fullRead).not.toHaveBeenCalled();
  const found = await f.query({ page: 1, text: 'alice-7 cafe', passwordLabel: 'Password {0}' });
  expect(found.items.map((row: any) => row.id)).toEqual(['row-7']);
  expect((await f.query({ page: 99, text: '' })).page).toBe(4);
  expect((await f.query({ page: 1, text: 'private-note-no-search' })).total).toBe(0);
  await f.vault.lock();
});

it('rejects website callers and locked queries, including a previously warm result', async () => {
  const f = await fixture();
  await f.query({ page: 1, text: '' });
  await expect(f.query({ page: 1 }, { id: 'synthetic', url: 'https://login.example.test', origin: 'https://login.example.test' })).rejects.toThrow();
  await f.vault.lock();
  await expect(f.query({ page: 1, text: '' })).rejects.toThrow();
});

it('does not hide matching entries from browse/search when their website is blocked for autofill', async () => {
  const f = await fixture();
  await f.vault.setAutofillSitePolicy({ blockedHosts: ['example.test'], saveBlockedHosts: [] });
  const page = await f.query({ page: 1, text: 'alice-0', excludeMatchingUrl: 'https://login.example.test' });
  expect(page.items.map((row: any) => row.id)).toEqual(['row-0']);
  await f.vault.lock();
});

it('projects before copying, isolates returned rows, and sees later edits without retaining a search cache', async () => {
  const f = await fixture();
  await f.query({ page: 1, text: '' });
  const clone = vi.spyOn(globalThis, 'structuredClone');
  const first = await f.query({ page: 1, text: 'alice-7' });
  expect(clone.mock.calls.some(([value]) => JSON.stringify(value).includes('secret-must-stay-in-worker'))).toBe(false);
  first.items[0].title = 'caller mutation';
  first.items[0].uris.push('https://injected.invalid');
  expect((await f.query({ page: 1, text: 'alice-7' })).items[0].title).not.toBe('caller mutation');
  const item = await f.vault.getItem('row-7');
  await f.vault.upsertItem({ ...item!, title: 'Changed after search' });
  expect((await f.query({ page: 1, text: 'Changed alice-7' })).items).toHaveLength(1);
  await f.vault.lock();
});

it('computes credential numbering before search and excludes archived/deleted entries', async () => {
  const f = await fixture();
  for (const index of [1, 2]) await f.vault.upsertItem({ ...f.items[index], username: 'shared',
    passwordGroupId: '00000000-0000-4000-8000-000000000001' });
  const all = await f.query({ page: 1, text: 'shared' });
  const second = all.items.find((row: any) => row.credentialIdentity?.passwordNumber === 2);
  expect(second).toBeDefined();
  const selected = await f.query({ page: 1, text: `${second.title} Password 2`, passwordLabel: 'Password {0}' });
  expect(selected.items.map((row: any) => row.id)).toEqual([second.id]);
  await f.vault.upsertItem({ ...f.items[3], archivedAt: '2026-11-12T00:00:00.000Z' });
  await f.vault.upsertItem({ ...f.items[4], deletedAt: '2026-11-12T00:00:00.000Z' });
  expect((await f.query({ page: 1, text: 'alice-3' })).items.some((row: any) => row.id === 'row-3')).toBe(false);
  expect((await f.query({ page: 1, text: 'alice-4' })).items.some((row: any) => row.id === 'row-4')).toBe(false);
  await f.vault.lock();
});

it.each([{ page: -1 }, { page: 1.5 }, { page: Infinity }, { text: 'a'.repeat(1025) }, { passwordLabel: 'x'.repeat(161) }, { excludeMatchingUrl: 4 }, { excludeIds: Array(101).fill('id') }, { excludeIds: [1] }])(
  'rejects malformed or unbounded query input %j', async input => {
    const f = await fixture();
    await expect(f.query(input)).rejects.toThrow();
    await f.vault.lock();
  }
);

it('reflects bound standalone authenticators and deleted targets consistently in summaries and totp inline queries', async () => {
  const pageUrl = 'https://otp.example.test/verify';
  const documentId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const sessionId = '11111111-2222-4333-8444-555555555555';
  const signature = 'a'.repeat(64);
  const root = 'chrome-extension://synthetic/';
  vi.stubGlobal('chrome', {
    runtime: { id: 'synthetic', getURL: (name: string) => root + name },
    storage: { local: { get: vi.fn(async () => ({})) } },
    tabs: {
      get: vi.fn(async () => ({ active: true })),
      sendMessage: vi.fn(async () => ({ ok: true, context: { signature, hostname: 'otp.example.test', frameScope: 'top-level', role: 'totp', hints: ['totp'] } }))
    },
    webNavigation: { getFrame: vi.fn(async () => ({ url: pageUrl, documentId, documentLifecycle: 'active' })) }
  });
  const vault = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
  await vault.setup('');
  await vault.upsertProvider({ id: 'dav', kind: 'monica-webdav', name: 'Synthetic', enabled: true, isDefaultSaveTarget: false, config: {} });
  const androidBound = {
    ...createLoginItem({ title: 'Android bound', username: 'alice', password: 'secret', uris: [pageUrl] }),
    id: 'login-android-bound',
    providerRefs: [{ providerId: 'dav', remoteId: 'folders/_root/passwords/password_77_1700000000000.json' }]
  };
  const baseTotp: Omit<TotpItem, 'id' | 'title'> = {
    kind: 'totp',
    favorite: false,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    providerRefs: [],
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    otpType: 'TOTP',
    counter: 0
  };
  const androidTotp: TotpItem = {
    ...baseTotp,
    id: 'totp-android-bound',
    title: 'Android OTP',
    boundPasswordId: 77,
    providerRefs: [{ providerId: 'dav' }]
  };
  const deletedTotp: TotpItem = {
    ...baseTotp,
    id: 'totp-deleted',
    title: 'Deleted OTP',
    deletedAt: '2026-01-01T00:00:00.000Z'
  };
  const staleBound = {
    ...createLoginItem({ title: 'Stale bound', username: 'bob', password: 'secret', uris: [pageUrl] }),
    id: 'login-stale-bound',
    boundTotpItemId: deletedTotp.id
  };
  await vault.importItems([androidBound, androidTotp, deletedTotp, staleBound]);
  const desktopBridge = { revision: 1, query: vi.fn(async () => []), read: vi.fn(), assertCurrent: vi.fn(), requireCurrentSession: vi.fn() };
  const runtime = createAutofillRuntime({
    service: vault,
    desktopBridge,
    autofillBlocked: async () => false,
    dismissInlineMenus: async () => undefined,
    afterRuntimeRequest: async () => undefined
  } as unknown as Parameters<typeof createAutofillRuntime>[0]);
  const popupSender = { id: 'synthetic', url: root + 'popup.html', origin: root.slice(0, -1) };
  const pageSender = { id: 'synthetic', url: pageUrl, origin: 'https://otp.example.test', tab: { id: 4 }, frameId: 0, documentId } as unknown as chrome.runtime.MessageSender;

  const matched = await runtime.handlers.VAULT_MATCH_LOGINS({ type: 'VAULT_MATCH_LOGINS', pageUrl }, popupSender, false) as Array<{ id: string; hasTotp: boolean }>;
  expect(matched.find(row => row.id === androidBound.id)?.hasTotp).toBe(true);
  expect(matched.find(row => row.id === staleBound.id)?.hasTotp).toBe(false);

  const inline = await runtime.handlers.AUTOFILL_INLINE_QUERY({ type: 'AUTOFILL_INLINE_QUERY', sessionId }, pageSender, false) as { candidates: Array<{ id: string; hasTotp: boolean }> };
  expect(inline.candidates.map(row => ({ id: row.id, hasTotp: row.hasTotp }))).toEqual([{ id: androidBound.id, hasTotp: true }]);

  const listed = await runtime.handlers.VAULT_LIST_LOGIN_SUMMARIES({ type: 'VAULT_LIST_LOGIN_SUMMARIES', query: { page: 1, text: '' } }, popupSender, false) as { items: Array<{ id: string; hasTotp: boolean }> };
  expect(listed.items.find(row => row.id === androidBound.id)?.hasTotp).toBe(true);
  expect(listed.items.find(row => row.id === staleBound.id)?.hasTotp).toBe(false);

  // Deleting the linked authenticator must invalidate the cached login index immediately.
  await vault.upsertItem({ ...androidTotp, deletedAt: '2026-01-02T00:00:00.000Z' });
  const afterDelete = await runtime.handlers.AUTOFILL_INLINE_QUERY({ type: 'AUTOFILL_INLINE_QUERY', sessionId }, pageSender, false) as { candidates: Array<{ id: string }> };
  expect(afterDelete.candidates).toEqual([]);
  await vault.lock();
});
