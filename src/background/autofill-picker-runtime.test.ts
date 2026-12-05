import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutofillPickerRuntime } from './autofill-picker-runtime';
import { createLoginItem } from '../core/model';
import { selectLoginSummaries } from '../autofill/login-summaries';

const root = 'chrome-extension://synthetic/';
const url = 'https://unmatched.example.test/sign-in?private-token=do-not-save#fragment';
const documentId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const sessionId = '11111111-2222-4333-8444-555555555555';
const signature = 'a'.repeat(64);
const key = 'monica.secureVault.session.v1';

function fixture() {
  const item = createLoginItem({ title: 'Unrelated account', username: 'alice', password: 'synthetic-secret', uris: ['https://original.example.test'], notes: 'retain note' });
  const session = { id: 'unlock-generation-1', expiresAt: Date.now() + 600_000 };
  const field = { signature, hostname: 'unmatched.example.test', frameScope: 'top-level', role: 'username', hints: ['username', 'current-password'] };
  const context = { locked: false, items: [item], blockedHosts: [] as string[], blockedFieldSignatures: [] as string[], credentialIdentities: {}, allowedIds: [] };
  let pickerUrl = '';
  const chromeMock = {
    runtime: { id: 'synthetic', getURL: (name: string) => root + name },
    storage: { local: { get: vi.fn(async () => ({})) }, session: { get: vi.fn(async () => ({ [key]: session })) } },
    tabs: {
      get: vi.fn(async () => ({ active: true, windowId: 7 })),
      update: vi.fn(async (_id: number, update: { url?: string }) => { pickerUrl = update.url || pickerUrl; }),
      sendMessage: vi.fn(async (_tab: number, message: { type: string }) => {
        if (message.type.endsWith('CONTEXT')) return { ok: true, context: field };
        if (message.type === 'MONICA_FILL_PICKER_CREDENTIAL') return { ok: true, filledUsername: true, filledPassword: true };
        return { ok: true };
      })
    },
    webNavigation: { getFrame: vi.fn(async () => ({ url, documentId, documentLifecycle: 'active' })) },
    windows: { create: vi.fn(async () => ({ id: 8, tabs: [{ id: 30 }] })), update: vi.fn(async () => ({})), remove: vi.fn(async () => undefined) }
  };
  vi.stubGlobal('chrome', chromeMock);
  const service = {
    status: vi.fn(async () => 'unlocked'),
    readAutofillContext: vi.fn(async () => context),
    dispatchAutofill: vi.fn(async (_context: unknown, action: () => Promise<unknown>) => action()),
    listLoginSummaries: vi.fn(async query => selectLoginSummaries([item], query)),
    consumeHotp: vi.fn(async () => true), getItem: vi.fn(async () => structuredClone(item)),
    upsertItem: vi.fn(async (value, _allow, _expected, guard) => { await guard?.(); return value; })
  };
  const afterRuntimeRequest = vi.fn(async () => undefined);
  const runtime = createAutofillPickerRuntime({ service, afterRuntimeRequest } as unknown as Parameters<typeof createAutofillPickerRuntime>[0]);
  const source = { id: 'synthetic', url, origin: new URL(url).origin, tab: { id: 10, windowId: 7 }, frameId: 0, documentId } as chrome.runtime.MessageSender;
  async function open() {
    await runtime.handlers.AUTOFILL_PICKER_OPEN({ type: 'AUTOFILL_PICKER_OPEN', sessionId }, source, false);
    const requestId = new URL(pickerUrl).searchParams.get('request')!;
    const sender = { id: 'synthetic', url: pickerUrl, frameId: 0, tab: { id: 30, windowId: 8 } } as chrome.runtime.MessageSender;
    return { requestId, sender };
  }
  const fills = () => chromeMock.tabs.sendMessage.mock.calls.filter(([, message]) => message.type === 'MONICA_FILL_PICKER_CREDENTIAL');
  return { runtime, source, open, chromeMock, service, context, session, field, item, afterRuntimeRequest, fills };
}
beforeEach(() => vi.useRealTimers());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('one-shot manual account chooser', () => {
  it('validates a live window without returning account data or extending expiry', async () => {
    const f = fixture(), p = await f.open();
    const request = { type: 'AUTOFILL_PICKER_CHECK', requestId: p.requestId } as const;
    const first = await f.runtime.handlers.AUTOFILL_PICKER_CHECK(request, p.sender, false);
    expect(first).toEqual({ expiresAt: expect.any(Number) });
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + 20_000);
    expect(await f.runtime.handlers.AUTOFILL_PICKER_CHECK(request, p.sender, false)).toEqual(first);
    expect(f.service.listLoginSummaries).not.toHaveBeenCalled();
    f.runtime.navigationCommitted({ tabId: 10, frameId: 0 });
    await expect(f.runtime.handlers.AUTOFILL_PICKER_CHECK(request, p.sender, false)).rejects.toThrow();
  });
  it('lists bounded summaries and fills an unrelated account only into the bound document', async () => {
    const f = fixture(), p = await f.open();
    const page = await f.runtime.handlers.AUTOFILL_PICKER_LIST({ type: 'AUTOFILL_PICKER_LIST', requestId: p.requestId, query: { text: 'alice' } }, p.sender, false);
    expect(page).toMatchObject({ total: 1, origin: 'https://unmatched.example.test', items: [{ id: f.item.id }] });
    expect(JSON.stringify(page)).not.toContain('synthetic-secret');
    expect(JSON.stringify(page)).not.toContain('private-token');
    const request = { type: 'AUTOFILL_PICKER_FILL', requestId: p.requestId, itemId: f.item.id, associateOrigin: false } as const;
    await expect(f.runtime.handlers.AUTOFILL_PICKER_FILL(request, p.sender, false)).resolves.toMatchObject({ filledPassword: true, associated: false });
    expect(f.fills()).toHaveLength(1);
    expect(f.chromeMock.tabs.sendMessage).toHaveBeenCalledWith(10, expect.objectContaining({ expectedOrigin: new URL(url).origin, sessionId }), { documentId });
    expect(f.service.upsertItem).not.toHaveBeenCalled();
    await expect(f.runtime.handlers.AUTOFILL_PICKER_FILL(request, p.sender, false)).rejects.toThrow();
  });
  it('appends only origin using current revision and preserves other account fields', async () => {
    const f = fixture(), p = await f.open();
    await expect(f.runtime.handlers.AUTOFILL_PICKER_FILL({ type: 'AUTOFILL_PICKER_FILL', requestId: p.requestId, itemId: f.item.id, associateOrigin: true }, p.sender, false)).resolves.toMatchObject({ associated: true });
    expect(f.service.upsertItem).toHaveBeenCalledWith({ ...f.item, uris: [...f.item.uris, 'https://unmatched.example.test'] }, undefined, f.item.updatedAt, expect.any(Function));
    expect(f.afterRuntimeRequest).toHaveBeenCalledWith(expect.objectContaining({ type: 'VAULT_UPSERT_ITEM' }));
  });
  it('reports successful fill separately from a failed/stale association write', async () => {
    const f = fixture(), p = await f.open();
    f.service.upsertItem.mockRejectedValueOnce(new Error('revision conflict'));
    await expect(f.runtime.handlers.AUTOFILL_PICKER_FILL({ type: 'AUTOFILL_PICKER_FILL', requestId: p.requestId, itemId: f.item.id, associateOrigin: true }, p.sender, false)).resolves.toMatchObject({ filledPassword: true, associated: false, associationError: expect.any(String) });
    expect(f.fills()).toHaveLength(1);
  });
  it.each(['content', 'manager', 'other-tab', 'other-window', 'subframe', 'wrong-request', 'copied-url'])('rejects %s as chooser sender', async variant => {
    const f = fixture(), p = await f.open();
    const sender = structuredClone(p.sender);
    if (variant === 'content') Object.assign(sender, f.source);
    if (variant === 'manager') sender.url = root + 'index.html';
    if (variant === 'other-tab') sender.tab!.id = 31;
    if (variant === 'other-window') sender.tab!.windowId = 9;
    if (variant === 'subframe') sender.frameId = 1;
    if (variant === 'copied-url') sender.url += '&fake=1';
    await expect(f.runtime.handlers.AUTOFILL_PICKER_FILL({ type: 'AUTOFILL_PICKER_FILL', requestId: variant === 'wrong-request' ? sessionId : p.requestId, itemId: f.item.id, associateOrigin: false }, sender, false)).rejects.toThrow();
    expect(f.fills()).toHaveLength(0);
  });
  it.each(['lock', 'relock', 'disabled', 'expired', 'document', 'same-origin-url', 'field', 'inactive', 'blocked-site', 'blocked-field', 'deleted', 'archived', 'cancel', 'close', 'navigation', 'tab-switch', 'restart'])('rejects revoked or changed target: %s', async variant => {
    const f = fixture(), p = await f.open();
    if (variant === 'lock') f.context.locked = true;
    if (variant === 'relock') f.session.id = 'unlock-generation-2';
    if (variant === 'disabled') f.chromeMock.storage.local.get.mockResolvedValue({ 'monica.autofill.inline.enabled': false });
    if (variant === 'expired') { vi.useFakeTimers(); vi.setSystemTime(Date.now() + 121_000); }
    if (variant === 'document') f.chromeMock.webNavigation.getFrame.mockResolvedValue({ url, documentId: 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee', documentLifecycle: 'active' });
    if (variant === 'same-origin-url') f.chromeMock.webNavigation.getFrame.mockResolvedValue({ url: url + 'changed', documentId, documentLifecycle: 'active' });
    if (variant === 'field') f.field.signature = 'b'.repeat(64);
    if (variant === 'inactive') f.chromeMock.tabs.get.mockResolvedValue({ active: false, windowId: 7 });
    if (variant === 'blocked-site') f.context.blockedHosts.push('unmatched.example.test');
    if (variant === 'blocked-field') f.context.blockedFieldSignatures.push(signature);
    if (variant === 'deleted') f.item.deletedAt = new Date().toISOString();
    if (variant === 'archived') f.item.archivedAt = new Date().toISOString();
    if (variant === 'cancel') await f.runtime.handlers.AUTOFILL_PICKER_CANCEL({ type: 'AUTOFILL_PICKER_CANCEL', requestId: p.requestId }, p.sender, false);
    if (variant === 'close') f.runtime.tabRemoved(30);
    if (variant === 'navigation') f.runtime.navigationCommitted({ tabId: 10, frameId: 0 });
    if (variant === 'tab-switch') f.runtime.tabActivated({ tabId: 11, windowId: 7 });
    const runtime = variant === 'restart' ? createAutofillPickerRuntime({ service: f.service } as unknown as Parameters<typeof createAutofillPickerRuntime>[0]) : f.runtime;
    await expect(runtime.handlers.AUTOFILL_PICKER_FILL({ type: 'AUTOFILL_PICKER_FILL', requestId: p.requestId, itemId: f.item.id, associateOrigin: true }, p.sender, false)).rejects.toThrow();
    expect(f.fills()).toHaveLength(0);
    expect(f.service.upsertItem).not.toHaveBeenCalled();
  });
  it('rejects a second click while the first awaits target validation', async () => {
    const f = fixture(), p = await f.open();
    const request = { type: 'AUTOFILL_PICKER_FILL', requestId: p.requestId, itemId: f.item.id, associateOrigin: false } as const;
    const first = f.runtime.handlers.AUTOFILL_PICKER_FILL(request, p.sender, false);
    await expect(f.runtime.handlers.AUTOFILL_PICKER_FILL(request, p.sender, false)).rejects.toThrow();
    await first;
    expect(f.fills()).toHaveLength(1);
  });
  it('rechecks revocation at dispatch after OTP/target awaits', async () => {
    const f = fixture(), p = await f.open();
    f.service.dispatchAutofill.mockImplementationOnce(async (_context, action) => {
      f.runtime.storageChanged({ [key]: { oldValue: f.session, newValue: undefined } }, 'session');
      return action();
    });
    await expect(f.runtime.handlers.AUTOFILL_PICKER_FILL({ type: 'AUTOFILL_PICKER_FILL', requestId: p.requestId, itemId: f.item.id, associateOrigin: false }, p.sender, false)).rejects.toThrow();
    expect(f.fills()).toHaveLength(0);
  });
  it('rejects insecure HTTP before opening a chooser', async () => {
    const f = fixture();
    f.chromeMock.webNavigation.getFrame.mockResolvedValue({ url: 'http://unmatched.example.test/', documentId, documentLifecycle: 'active' });
    await expect(f.open()).rejects.toThrow();
    expect(f.chromeMock.windows.create).not.toHaveBeenCalled();
  });
  it('requires a content-held trusted action before creating the picker', async () => {
    const f = fixture();
    const send = f.chromeMock.tabs.sendMessage.getMockImplementation()!;
    f.chromeMock.tabs.sendMessage.mockImplementation(async (tab, message) => message.type === 'MONICA_INLINE_HOLD' ? { ok: false } : send(tab, message));
    await expect(f.open()).rejects.toThrow();
    expect(f.chromeMock.windows.create).not.toHaveBeenCalled();
  });
  it('never associates after a rejected field delivery', async () => {
    const f = fixture(), p = await f.open();
    const send = f.chromeMock.tabs.sendMessage.getMockImplementation()!;
    f.chromeMock.tabs.sendMessage.mockImplementation(async (tab, message) => message.type === 'MONICA_FILL_PICKER_CREDENTIAL' ? { ok: false } : send(tab, message));
    await expect(f.runtime.handlers.AUTOFILL_PICKER_FILL({ type: 'AUTOFILL_PICKER_FILL', requestId: p.requestId, itemId: f.item.id, associateOrigin: true }, p.sender, false)).rejects.toThrow();
    expect(f.service.upsertItem).not.toHaveBeenCalled();
  });
  it('does not overwrite the account if the session changes at association commit', async () => {
    const f = fixture(), p = await f.open();
    f.service.upsertItem.mockImplementationOnce(async (_value, _allow, _expected, guard) => { f.session.id = 'new-generation'; await guard(); });
    await expect(f.runtime.handlers.AUTOFILL_PICKER_FILL({ type: 'AUTOFILL_PICKER_FILL', requestId: p.requestId, itemId: f.item.id, associateOrigin: true }, p.sender, false)).resolves.toMatchObject({ filledPassword: true, associated: false, associationError: expect.any(String) });
    expect(f.afterRuntimeRequest).not.toHaveBeenCalled();
  });
  it('discards a list response when locking during the summary read', async () => {
    const f = fixture(), p = await f.open();
    f.service.listLoginSummaries.mockImplementationOnce(async query => { f.session.id = 'new-generation'; return selectLoginSummaries([f.item], query); });
    await expect(f.runtime.handlers.AUTOFILL_PICKER_LIST({ type: 'AUTOFILL_PICKER_LIST', requestId: p.requestId }, p.sender, false)).rejects.toThrow();
  });
  it('requires a secure embedding page even for a secure target frame', async () => {
    const f = fixture(); f.source.frameId = 2; f.field.frameScope = 'frame';
    const read = f.chromeMock.webNavigation.getFrame;
    read.mockImplementation(async (...args: unknown[]) => ({ url: (args[0] as { frameId: number }).frameId === 0 ? 'http://outer.example.test/' : url, documentId, documentLifecycle: 'active' }));
    await expect(f.open()).rejects.toThrow();
    expect(f.chromeMock.windows.create).not.toHaveBeenCalled();
  });
});
