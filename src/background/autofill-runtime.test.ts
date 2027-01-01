import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createAutofillRuntime } from './autofill-runtime';
import { createLoginItem } from '../core/model';

const root = 'chrome-extension://synthetic/';
const sender = { id: 'synthetic', url: root + 'index.html', origin: root.slice(0, -1) };
const url = 'https://login.example.test/';
const documentId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
let sendMessage: Mock;
beforeEach(() => {
  sendMessage = vi.fn(async (_tab: number, _message: unknown) => ({ ok: false }));
  vi.stubGlobal('chrome', { runtime: { id: 'synthetic', getURL: (name: string) => root + name },
    tabs: { get: vi.fn(async () => ({ active: true })), sendMessage },
    webNavigation: { getFrame: vi.fn(async () => ({ url, documentId, documentLifecycle: 'active' })) } });
});
afterEach(() => vi.unstubAllGlobals());

describe('bounded explicit popup reads', () => {
  it('keeps ordinary popup fill restricted to matching websites', async () => {
    const item = createLoginItem({ title: 'Unrelated', password: 'synthetic', uris: ['https://different.example.net'] });
    const service = { readAutofillContext: vi.fn(async () => ({ items: [item], locked: false, blockedHosts: [], blockedFieldSignatures: [] })),
      dispatchAutofill: vi.fn() };
    const runtime = createAutofillRuntime({ service } as unknown as Parameters<typeof createAutofillRuntime>[0]);
    await expect(runtime.handlers.VAULT_FILL_LOGIN({ type: 'VAULT_FILL_LOGIN', itemId: item.id, tabId: 4, documentId }, sender, false)).rejects.toThrow('不匹配');
    expect(service.dispatchAutofill).not.toHaveBeenCalled();
  });
  it.each([false, true])('reads only the selected login and rejects archived rows: %s', async archived => {
    const item = { ...createLoginItem({ title: 'Synthetic', password: 'synthetic', uris: [url] }), ...(archived ? { archivedAt: '2026-11-12T00:00:00.000Z' } : {}) };
    const service = { getItem: vi.fn(async () => item), listItems: vi.fn(async () => [item]) };
    const runtime = createAutofillRuntime({ service } as unknown as Parameters<typeof createAutofillRuntime>[0]);
    const result = runtime.handlers.VAULT_LOGIN_SECRET({ type: 'VAULT_LOGIN_SECRET', itemId: item.id, field: 'password' }, sender, false);
    if (archived) await expect(result).rejects.toThrow();
    else await expect(result).resolves.toEqual({ value: 'synthetic' });
    expect(service.getItem).toHaveBeenCalledWith(item.id);
    expect(service.listItems).not.toHaveBeenCalled();
  });
  it('returns an empty wallet selection without copying the complete vault', async () => {
    const service = { listItems: vi.fn(async () => []) };
    const runtime = createAutofillRuntime({ service, autofillBlocked: async () => false } as unknown as Parameters<typeof createAutofillRuntime>[0]);
    await expect(runtime.handlers.VAULT_LIST_WALLET_ITEMS({ type: 'VAULT_LIST_WALLET_ITEMS', kinds: [], pageUrl: url }, sender, false)).resolves.toEqual([]);
    expect(service.listItems).not.toHaveBeenCalled();
  });
});

describe('autofill HOTP acknowledgements after partial page success', () => {
  function fixture(filledTotp: boolean, consumed = true) {
    const item = { ...createLoginItem({ title: 'Fixture', username: 'alice', password: 'password', uris: [url] }),
      totpSecret: 'otpauth://hotp/Fixture?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&counter=7' };
    const events: string[] = [];
    const service = { readAutofillContext: vi.fn(async () => ({ items: [item], locked: false, blockedHosts: [], blockedFieldSignatures: [] })),
      dispatchAutofill: vi.fn(async (_context, work: () => Promise<unknown>) => work()),
      consumeHotp: vi.fn(async () => { events.push('consume'); return consumed; }) };
    sendMessage.mockImplementation(async (_tab, message) => {
      if ((message as { type?: string }).type === 'MONICA_GET_FIELD_CONTEXT') return { ok: false };
      events.push('fill'); return { ok: false, error: 'custom control failed', filledTotp };
    });
    const afterRuntimeRequest = vi.fn(async () => { events.push('notify'); });
    const dismissInlineMenus = vi.fn(async () => undefined);
    const runtime = createAutofillRuntime({ service, afterRuntimeRequest, dismissInlineMenus, autofillBlocked: async () => false } as unknown as Parameters<typeof createAutofillRuntime>[0]);
    const request = { type: 'VAULT_FILL_LOGIN', itemId: item.id, tabId: 4, documentId, expectedOrigin: new URL(url).origin } as const;
    return { events, service, runtime, request, afterRuntimeRequest, dismissInlineMenus };
  }
  it('consumes a code already delivered to the field and notifies before reporting another field failure', async () => {
    const f = fixture(true);
    await expect(f.runtime.handlers.VAULT_FILL_LOGIN(f.request, sender, false)).rejects.toThrow('custom control failed');
    expect(f.events).toEqual(['fill', 'consume', 'notify']);
    expect(f.service.consumeHotp).toHaveBeenCalledOnce();
    expect(f.afterRuntimeRequest).toHaveBeenCalledWith(expect.objectContaining({ type: 'VAULT_CONSUME_HOTP' }));
    expect(f.dismissInlineMenus).toHaveBeenCalledOnce();
  });
  it('does not consume or notify when the page did not acknowledge the code field', async () => {
    const f = fixture(false);
    await expect(f.runtime.handlers.VAULT_FILL_LOGIN(f.request, sender, false)).rejects.toThrow();
    expect(f.service.consumeHotp).not.toHaveBeenCalled();
    expect(f.afterRuntimeRequest).not.toHaveBeenCalled();
  });
  it('does not emit a duplicate mutation notification when the code was already consumed', async () => {
    const f = fixture(true, false);
    await expect(f.runtime.handlers.VAULT_FILL_LOGIN(f.request, sender, false)).rejects.toThrow();
    expect(f.service.consumeHotp).toHaveBeenCalledOnce();
    expect(f.afterRuntimeRequest).not.toHaveBeenCalled();
  });
  it('rejects a replaced document before reading or sending credentials', async () => {
    const f = fixture(true);
    await expect(f.runtime.handlers.VAULT_FILL_LOGIN({ ...f.request, documentId: 'obsolete' }, sender, false)).rejects.toThrow('页面已变化');
    expect(f.service.readAutofillContext).not.toHaveBeenCalled();
    expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
  });
});

describe('inline unlock action routing', () => {
  const sessionId = '11111111-2222-4333-8444-555555555555';
  const webSender = { id: 'synthetic', url, origin: new URL(url).origin, tab: { id: 7 }, frameId: 0, documentId } as chrome.runtime.MessageSender;

  function inlineFixture(options: {
    status?: 'uninitialized' | 'locked' | 'unlocked';
    inlineEnabled?: boolean;
    senderWindowId?: number;
    tab?: { active: boolean; windowId?: number };
    secondTab?: { active: boolean; windowId?: number };
    frameSequence?: Array<{ url: string; documentId: string; documentLifecycle?: string }>;
    window?: { type?: string; focused?: boolean };
    secondWindow?: { type?: string; focused?: boolean };
    windowError?: boolean;
    windowsGetMissing?: boolean;
    fieldOk?: boolean;
    openPopup?: () => Promise<void>;
    browserOpenPopup?: () => Promise<void>;
    firefox?: boolean;
  } = {}) {
    const extensionRoot = options.firefox ? 'moz-extension://synthetic-ff/' : root;
    const managerUrl = extensionRoot + 'index.html';
    const tabsCreate = vi.fn(async () => ({ id: 99 }));
    const tabsGet = vi.fn()
      .mockResolvedValueOnce(options.tab ?? { active: true, windowId: 12 })
      .mockResolvedValueOnce(options.secondTab ?? options.tab ?? { active: true, windowId: 12 })
      .mockResolvedValue(options.secondTab ?? options.tab ?? { active: true, windowId: 12 });
    const windowsGet = vi.fn();
    if (options.windowError) {
      windowsGet.mockRejectedValue(new Error('window missing'));
    } else {
      windowsGet
        .mockResolvedValueOnce(options.window ?? { type: 'normal', focused: true })
        .mockResolvedValue(options.secondWindow ?? options.window ?? { type: 'normal', focused: true });
    }
    const defaultFrame = { url, documentId, documentLifecycle: options.firefox ? undefined : 'active' };
    const getFrame = vi.fn();
    if (options.frameSequence?.length) {
      for (const frame of options.frameSequence) getFrame.mockResolvedValueOnce(frame);
      getFrame.mockResolvedValue(options.frameSequence[options.frameSequence.length - 1]);
    } else {
      getFrame.mockResolvedValue(defaultFrame);
    }
    const action = options.openPopup ? { openPopup: options.openPopup } : undefined;
    const browserAction = options.browserOpenPopup ? { openPopup: options.browserOpenPopup } : undefined;
    sendMessage.mockResolvedValue(options.fieldOk === false
      ? { ok: false }
      : { ok: true, context: { role: 'username', hints: ['username'], hostname: 'login.example.test', frameScope: 'top-level', signature: 'a'.repeat(64) } });
    vi.stubGlobal('chrome', {
      runtime: { id: 'synthetic', getURL: (name: string) => extensionRoot + name },
      storage: { local: { get: vi.fn(async () => ({ 'monica.autofill.inline.enabled': options.inlineEnabled ?? true })) } },
      tabs: { get: tabsGet, create: tabsCreate, sendMessage },
      ...(options.windowsGetMissing ? {} : { windows: { get: windowsGet } }),
      webNavigation: { getFrame },
      ...(action ? { action } : {})
    });
    if (browserAction) vi.stubGlobal('browser', { action: browserAction });
    else vi.stubGlobal('browser', undefined);
    const service = { status: vi.fn(async () => options.status ?? 'locked') };
    const runtime = createAutofillRuntime({ service } as unknown as Parameters<typeof createAutofillRuntime>[0]);
    const sender = options.senderWindowId === undefined
      ? webSender
      : { ...webSender, tab: { id: 7, windowId: options.senderWindowId } } as chrome.runtime.MessageSender;
    const invoke = () => runtime.handlers.AUTOFILL_INLINE_OPEN({ type: 'AUTOFILL_INLINE_OPEN', sessionId }, sender, false);
    return { invoke, tabsCreate, tabsGet, windowsGet, getFrame, service, managerUrl, action, browserAction };
  }

  afterEach(() => vi.stubGlobal('browser', undefined));

  it('opens the toolbar popup in the focused source tab window when locked', async () => {
    const openPopup = vi.fn(async (_options?: chrome.action.OpenPopupOptions) => undefined);
    const f = inlineFixture({ status: 'locked', openPopup });
    await expect(f.invoke()).resolves.toEqual({ opened: true });
    expect(openPopup).toHaveBeenCalledWith({ windowId: 12 });
    expect(openPopup.mock.contexts[0]).toBe(f.action);
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });

  it('prefers browser.action.openPopup on Firefox when available', async () => {
    const browserOpenPopup = vi.fn(async (_options?: chrome.action.OpenPopupOptions) => undefined);
    const chromeOpenPopup = vi.fn(async () => undefined);
    const f = inlineFixture({ status: 'locked', firefox: true, browserOpenPopup, openPopup: chromeOpenPopup });
    await expect(f.invoke()).resolves.toEqual({ opened: true });
    expect(browserOpenPopup).toHaveBeenCalledWith({ windowId: 12 });
    expect(browserOpenPopup.mock.contexts[0]).toBe(f.browserAction);
    expect(chromeOpenPopup).not.toHaveBeenCalled();
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });

  it.each(['unlocked', 'uninitialized'] as const)('keeps opening the manager tab when status is %s', async status => {
    const openPopup = vi.fn(async () => undefined);
    const f = inlineFixture({ status, openPopup });
    await expect(f.invoke()).resolves.toEqual({ opened: true });
    expect(openPopup).not.toHaveBeenCalled();
    expect(f.tabsCreate).toHaveBeenCalledWith({ url: f.managerUrl });
  });

  it('falls back to the manager tab in the source window when openPopup rejects while still focused', async () => {
    const openPopup = vi.fn(async () => { throw new Error('Could not find an active browser window.'); });
    const f = inlineFixture({ status: 'locked', openPopup });
    await expect(f.invoke()).resolves.toEqual({ opened: true });
    expect(openPopup).toHaveBeenCalledWith({ windowId: 12 });
    expect(f.tabsCreate).toHaveBeenCalledWith({ url: f.managerUrl, windowId: 12 });
  });

  it('falls back to the manager tab when openPopup is unavailable', async () => {
    const f = inlineFixture({ status: 'locked' });
    await expect(f.invoke()).resolves.toEqual({ opened: true });
    expect(f.tabsCreate).toHaveBeenCalledWith({ url: f.managerUrl, windowId: 12 });
  });

  it('skips openPopup and falls back to a normal manager tab for non-normal windows', async () => {
    const openPopup = vi.fn(async () => undefined);
    const f = inlineFixture({ status: 'locked', window: { type: 'popup', focused: true }, openPopup });
    await expect(f.invoke()).resolves.toEqual({ opened: true });
    expect(openPopup).not.toHaveBeenCalled();
    expect(f.tabsCreate).toHaveBeenCalledWith({ url: f.managerUrl });
  });

  it('fails closed without opening a popup or manager tab when the source window is unfocused', async () => {
    const openPopup = vi.fn(async () => undefined);
    const f = inlineFixture({ status: 'locked', window: { type: 'normal', focused: false }, openPopup });
    await expect(f.invoke()).rejects.toThrow('已失效');
    expect(openPopup).not.toHaveBeenCalled();
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });

  it('does not fall back to the manager tab if focus moved away while openPopup was failing', async () => {
    const openPopup = vi.fn(async () => { throw new Error('unfocused'); });
    const f = inlineFixture({
      status: 'locked',
      window: { type: 'normal', focused: true },
      secondWindow: { type: 'normal', focused: false },
      openPopup
    });
    await expect(f.invoke()).rejects.toThrow('已失效');
    expect(openPopup).toHaveBeenCalledOnce();
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });

  it('does not open a popup or manager tab when the source tab becomes inactive or moved windows', async () => {
    const openPopup = vi.fn(async () => undefined);
    const f = inlineFixture({
      status: 'locked',
      tab: { active: true, windowId: 12 },
      secondTab: { active: false, windowId: 12 },
      openPopup
    });
    await expect(f.invoke()).rejects.toThrow('已阻止向非活动标签页填充敏感信息。');
    expect(openPopup).not.toHaveBeenCalled();
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });

  it('rejects disabled inline autofill, stale field context and spoofed senders before routing', async () => {
    const openPopup = vi.fn(async () => undefined);
    const disabled = inlineFixture({ status: 'locked', inlineEnabled: false, openPopup });
    await expect(disabled.invoke()).rejects.toThrow('已失效');
    expect(openPopup).not.toHaveBeenCalled();
    expect(disabled.tabsCreate).not.toHaveBeenCalled();

    const stale = inlineFixture({ status: 'locked', fieldOk: false, openPopup });
    await expect(stale.invoke()).rejects.toThrow('已失效');
    expect(openPopup).not.toHaveBeenCalled();
    expect(stale.tabsCreate).not.toHaveBeenCalled();

    const f = inlineFixture({ status: 'locked', openPopup });
    const runtime = createAutofillRuntime({ service: f.service } as unknown as Parameters<typeof createAutofillRuntime>[0]);
    await expect(runtime.handlers.AUTOFILL_INLINE_OPEN({ type: 'AUTOFILL_INLINE_OPEN', sessionId }, { ...webSender, origin: 'https://evil.example' }, false)).rejects.toThrow();
    expect(openPopup).not.toHaveBeenCalled();
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });

  it('rejects when the tab moved to a different window before the first tab lookup', async () => {
    const openPopup = vi.fn(async () => undefined);
    const f = inlineFixture({ status: 'locked', senderWindowId: 12, tab: { active: true, windowId: 15 }, openPopup });
    await expect(f.invoke()).rejects.toThrow('已失效');
    expect(openPopup).not.toHaveBeenCalled();
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });

  it('rejects when the frame document changes while awaiting vault status', async () => {
    const openPopup = vi.fn(async () => undefined);
    const f = inlineFixture({
      status: 'locked',
      senderWindowId: 12,
      frameSequence: [
        { url, documentId, documentLifecycle: 'active' },
        { url: 'https://other.example.test/', documentId: 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff', documentLifecycle: 'active' }
      ],
      openPopup
    });
    await expect(f.invoke()).rejects.toThrow('页面已变化');
    expect(openPopup).not.toHaveBeenCalled();
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });

  it('does not fall back to the manager tab when the frame document changes while openPopup fails', async () => {
    const openPopup = vi.fn(async () => { throw new Error('popup rejected'); });
    const f = inlineFixture({
      status: 'locked',
      senderWindowId: 12,
      frameSequence: [
        { url, documentId, documentLifecycle: 'active' },
        { url, documentId, documentLifecycle: 'active' },
        { url: 'https://other.example.test/', documentId: 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff', documentLifecycle: 'active' }
      ],
      openPopup
    });
    await expect(f.invoke()).rejects.toThrow('页面已变化');
    expect(openPopup).toHaveBeenCalledOnce();
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });

  it('fails closed without creating a manager tab when window lookups fail or windows.get is missing', async () => {
    const openPopup = vi.fn(async () => { throw new Error('popup rejected'); });
    const failing = inlineFixture({ status: 'locked', senderWindowId: 12, windowError: true, openPopup });
    await expect(failing.invoke()).rejects.toThrow('已失效');
    expect(openPopup).not.toHaveBeenCalled();
    expect(failing.tabsCreate).not.toHaveBeenCalled();

    const missing = inlineFixture({ status: 'locked', senderWindowId: 12, windowsGetMissing: true, openPopup });
    await expect(missing.invoke()).rejects.toThrow('已失效');
    expect(openPopup).not.toHaveBeenCalled();
    expect(missing.tabsCreate).not.toHaveBeenCalled();
  });

  it('fails closed when no valid source windowId can be confirmed while locked', async () => {
    const openPopup = vi.fn(async () => undefined);
    const f = inlineFixture({ status: 'locked', tab: { active: true, windowId: undefined }, openPopup });
    await expect(f.invoke()).rejects.toThrow('已失效');
    expect(openPopup).not.toHaveBeenCalled();
    expect(f.tabsCreate).not.toHaveBeenCalled();
  });
});
