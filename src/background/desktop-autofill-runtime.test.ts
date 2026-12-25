import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAutofillRuntime } from './autofill-runtime';
import { createLoginItem } from '../core/model';
import { DesktopBridgeError } from './desktop-bridge-client';
import type { InlineAutofillResult } from '../autofill/inline-contract';

type Dependencies = Parameters<typeof createAutofillRuntime>[0];
const url = 'https://login.example.test/sign-in';
const origin = new URL(url).origin;
const documentId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const sessionId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const signature = 'a'.repeat(64);
const manager = { id: 'synthetic', url: 'chrome-extension://synthetic/index.html', origin: 'chrome-extension://synthetic' };
const content = { id: 'synthetic', url, origin, tab: { id: 4, url }, frameId: 0, documentId, documentLifecycle: 'active' } as chrome.runtime.MessageSender;
const credential = { id: '7', title: 'Desktop account', username: 'desktop@example.test', password: 'desktop-secret', website: 'https://example.test' };
const match = { type: 'DESKTOP_MATCH_LOGINS', tabId: 4, frameId: 0, documentId, expectedOrigin: origin, fieldSignature: signature } as const;
const fill = { type: 'DESKTOP_FILL_LOGIN', credentialId: '7', tabId: 4, frameId: 0, documentId, expectedOrigin: origin } as const;

function fixture() {
  const state = { url, documentId, frameId: 0, active: true, locked: false, signature, role: 'username',
    blockedHosts: [] as string[], blockedFields: [] as string[],
    localItems: [createLoginItem({ title: 'Local account', username: 'local@example.test', password: 'local-secret', uris: [origin] })] };
  const context = () => ({ locked: state.locked, items: [], blockedHosts: state.blockedHosts, blockedFieldSignatures: state.blockedFields });
  const service = {
    status: vi.fn(async () => state.locked ? 'locked' : 'unlocked'),
    readAutofillPolicyContext: vi.fn(async () => context()),
    dispatchAutofill: vi.fn(async (_context: unknown, work: () => Promise<unknown>) => work()),
    isAutofillFieldSignatureBlocked: vi.fn(async (value: string) => state.blockedFields.includes(value)),
    readInlineSuggestions: vi.fn(async (_page: string, project: Parameters<Dependencies['service']['readInlineSuggestions']>[1]) => project({
      ...context(), items: state.locked ? [] : state.localItems, allowedIds: [], credentialIdentities: {}, totpLoginIds: new Set()
    } as unknown as Parameters<typeof project>[0]))
  };
  const desktopBridge = {
    revision: 1,
    query: vi.fn(async () => [credential]),
    read: vi.fn(async (_origin: string, id: string) => id === credential.id ? credential : undefined),
    assertCurrent: vi.fn((revision: number) => { if (revision !== desktopBridge.revision) throw new Error('Desktop pairing changed'); }),
    requireCurrentSession: vi.fn(async () => undefined)
  };
  const sendMessage = vi.fn(async (_tabId: number, message: { type: string }) => message.type.includes('FIELD_CONTEXT')
    ? { ok: true, context: { signature: state.signature, hostname: new URL(state.url).hostname, frameScope: state.frameId === 0 ? 'top-level' : 'frame', role: state.role, hints: [state.role] } }
    : { ok: true, filledUsername: true, filledPassword: true });
  vi.stubGlobal('chrome', { runtime: { id: 'synthetic', getURL: (name: string) => `chrome-extension://synthetic/${name}` },
    storage: { local: { get: vi.fn(async () => ({})) } },
    tabs: { get: vi.fn(async () => ({ active: state.active })), sendMessage },
    webNavigation: { getFrame: vi.fn(async () => ({ url: state.url, documentId: state.documentId, documentLifecycle: 'active' })) } });
  const runtime = createAutofillRuntime({ service, desktopBridge,
    autofillBlocked: async () => state.blockedHosts.includes(new URL(state.url).hostname) } as unknown as Dependencies);
  const deliveries = () => sendMessage.mock.calls.filter(([, message]) => message.type === 'MONICA_FILL_CREDENTIAL' || message.type === 'MONICA_FILL_INLINE_CREDENTIAL');
  return { state, service, desktopBridge, sendMessage, handlers: runtime.handlers, deliveries };
}

afterEach(() => vi.unstubAllGlobals());

describe('desktop read-only autofill trust boundary', () => {
  it('projects only source-labelled summaries, never a password', async () => {
    const f = fixture();
    const result = await f.handlers.DESKTOP_MATCH_LOGINS(match, manager, false);
    expect(result).toEqual([{ id: 'desktop:7', source: 'desktop', title: credential.title, username: credential.username,
      favorite: false, uris: [origin], iconOrigin: origin, hasTotp: false }]);
    expect(JSON.stringify(result)).not.toContain(credential.password);
    expect(f.desktopBridge.read).not.toHaveBeenCalled();
    expect(f.deliveries()).toEqual([]);
  });

  it('re-reads the selected desktop record and delivers only to the verified document without submitting', async () => {
    const f = fixture();
    await expect(f.handlers.DESKTOP_FILL_LOGIN(fill, manager, false)).resolves.toEqual({ filledUsername: true, filledPassword: true });
    expect(f.desktopBridge.query).not.toHaveBeenCalled();
    expect(f.desktopBridge.read).toHaveBeenCalledWith(origin, credential.id);
    expect(f.desktopBridge.requireCurrentSession).toHaveBeenCalledOnce();
    expect(f.deliveries()).toEqual([[4, { type: 'MONICA_FILL_CREDENTIAL', sessionId: undefined, expectedOrigin: origin,
      credential: { username: credential.username, password: credential.password } }, { documentId }]]);
  });

  it.each(['locked', 'inactive', 'http', 'document', 'origin', 'site', 'field', 'invalid-id', 'deleted'] as const)('refuses %s before delivering any credential', async condition => {
      const f = fixture();
      let request: Parameters<typeof f.handlers.DESKTOP_FILL_LOGIN>[0] = { ...fill };
      if (condition === 'locked') f.state.locked = true;
      if (condition === 'inactive') f.state.active = false;
      if (condition === 'http') { f.state.url = 'http://localhost/sign-in'; request = { ...request, expectedOrigin: 'http://localhost' } as typeof request; }
      if (condition === 'document') f.state.documentId = 'replaced';
      if (condition === 'origin') request = { ...request, expectedOrigin: 'https://attacker.example' } as typeof request;
      if (condition === 'site') f.state.blockedHosts = ['login.example.test'];
      if (condition === 'field') f.state.blockedFields = [signature];
      if (condition === 'invalid-id') request = { ...request, credentialId: 'invalid' } as typeof request;
      if (condition === 'deleted') f.desktopBridge.read.mockResolvedValue(undefined);
      await expect(f.handlers.DESKTOP_FILL_LOGIN(request, manager, false)).rejects.toThrow();
      expect(f.deliveries()).toEqual([]);
    });

  it.each(['lock', 'navigation', 'site', 'field', 'disconnect', 'revocation'] as const)('rechecks %s after querying the desktop', async condition => {
      const f = fixture();
      f.desktopBridge.read.mockImplementation(async () => {
        if (condition === 'lock') f.state.locked = true;
        if (condition === 'navigation') f.state.documentId = 'replaced';
        if (condition === 'site') f.state.blockedHosts = ['login.example.test'];
        if (condition === 'field') f.state.blockedFields = [signature];
        if (condition === 'disconnect') f.desktopBridge.revision++;
        return credential;
      });
      if (condition === 'revocation') f.desktopBridge.requireCurrentSession.mockRejectedValue(new Error('Desktop locked'));
      await expect(f.handlers.DESKTOP_FILL_LOGIN(fill, manager, false)).rejects.toThrow();
      expect(f.deliveries()).toEqual([]);
    });

  it('cancels a queued fill when pairing changes during vault authorization', async () => {
    const f = fixture();
    f.service.dispatchAutofill.mockImplementationOnce(async (_context, dispatch) => {
      f.desktopBridge.revision++;
      return dispatch();
    });
    await expect(f.handlers.DESKTOP_FILL_LOGIN(fill, manager, false)).rejects.toThrow('Desktop pairing changed');
    expect(f.deliveries()).toEqual([]);
  });

  it('binds a selected child frame fill to its document instead of the top-level page', async () => {
    const f = fixture();
    f.state.frameId = 3;
    f.state.documentId = 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff';
    await f.handlers.DESKTOP_FILL_LOGIN({ ...fill, frameId: 3, documentId: f.state.documentId }, manager, false);
    expect(f.deliveries()).toEqual([[4, { type: 'MONICA_FILL_CREDENTIAL', sessionId: undefined, expectedOrigin: origin,
      credential: { username: credential.username, password: credential.password } }, { documentId: f.state.documentId }]]);
  });

  it('does not accept privileged desktop commands from a content script', async () => {
    const f = fixture();
    await expect(f.handlers.DESKTOP_MATCH_LOGINS(match, content, false)).rejects.toThrow();
    await expect(f.handlers.DESKTOP_FILL_LOGIN(fill, content, false)).rejects.toThrow();
    expect(f.desktopBridge.query).not.toHaveBeenCalled();
  });

  it('removes delayed summaries when the page changes', async () => {
    const f = fixture();
    f.desktopBridge.query.mockImplementation(async () => { f.state.documentId = 'replaced'; return [credential]; });
    await expect(f.handlers.DESKTOP_MATCH_LOGINS(match, manager, false)).rejects.toThrow('页面已变化');
    expect(f.deliveries()).toEqual([]);
  });
});

describe('desktop inline suggestions', () => {
  const query = { type: 'AUTOFILL_INLINE_QUERY', sessionId } as const;
  it('keeps secrets in the worker and labels the desktop source', async () => {
    const f = fixture();
    const result = await f.handlers.AUTOFILL_INLINE_QUERY(query, content, false) as InlineAutofillResult;
    expect(result).toMatchObject({ status: 'unlocked', total: 2, candidates: [
      { title: 'Local account' }, { id: 'desktop:7', source: 'desktop', title: credential.title, hasTotp: false, allowLockedAutofill: false }
    ] });
    expect(JSON.stringify(result)).not.toContain('desktop-secret');
    expect(JSON.stringify(result)).not.toContain('local-secret');
    expect(f.deliveries()).toEqual([]);
  });
  it.each(['DESKTOP_BRIDGE_UNPAIRED', 'DESKTOP_BRIDGE_UNAVAILABLE', 'DESKTOP_BRIDGE_EXPIRED', 'DESKTOP_BRIDGE_UNSUPPORTED', 'DESKTOP_BRIDGE_CHANGED'] as const)('preserves current local suggestions when desktop reports %s', async code => {
      const f = fixture();
      f.desktopBridge.query.mockRejectedValue(new DesktopBridgeError(code, 'Desktop unavailable'));
      const result = await f.handlers.AUTOFILL_INLINE_QUERY(query, content, false) as InlineAutofillResult;
      expect(result).toMatchObject({ status: 'unlocked', total: 1, candidates: [{ title: 'Local account' }] });
      expect(f.deliveries()).toEqual([]);
    });

  it('bounds the combined menu to twenty while retaining the actual match count', async () => {
    const f = fixture();
    f.desktopBridge.query.mockResolvedValue(Array.from({ length: 24 }, (_, index) => ({ ...credential, id: String(index + 1) })));
    const result = await f.handlers.AUTOFILL_INLINE_QUERY(query, content, false) as InlineAutofillResult;
    expect(result.total).toBe(25);
    expect(result.candidates).toHaveLength(20);
    expect(result.candidates[0]?.title).toBe('Local account');
    expect(result.candidates.filter(item => item.source === 'desktop')).toHaveLength(19);
  });
  it.each(['locked', 'totp', 'site', 'field'] as const)('never queries desktop for %s input', async condition => {
    const f = fixture();
    if (condition === 'locked') f.state.locked = true;
    if (condition === 'totp') f.state.role = 'totp';
    if (condition === 'site') f.state.blockedHosts = ['login.example.test'];
    if (condition === 'field') f.state.blockedFields = [signature];
    const result = await f.handlers.AUTOFILL_INLINE_QUERY(query, content, false) as InlineAutofillResult;
    expect(result.candidates.some(item => item.source === 'desktop')).toBe(false);
    expect(f.desktopBridge.query).not.toHaveBeenCalled();
  });
  it('does not publish old local or desktop summaries after a lock during network I/O', async () => {
    const f = fixture();
    f.desktopBridge.query.mockImplementation(async () => { f.state.locked = true; return [credential]; });
    await expect(f.handlers.AUTOFILL_INLINE_QUERY(query, content, false)).resolves.toMatchObject({ status: 'locked', candidates: [], total: 0 });
  });
  it('rejects a replaced inline field rather than filling a new control', async () => {
    const f = fixture();
    f.desktopBridge.query.mockImplementation(async () => { f.state.signature = 'b'.repeat(64); return [credential]; });
    await expect(f.handlers.AUTOFILL_INLINE_QUERY(query, content, false)).rejects.toThrow('已失效');
    expect(f.deliveries()).toEqual([]);
  });
  it('routes one explicit desktop choice through the document-bound fill path', async () => {
    const f = fixture();
    await f.handlers.AUTOFILL_INLINE_FILL({ type: 'AUTOFILL_INLINE_FILL', sessionId, itemId: 'desktop:7' }, content, false);
    expect(f.deliveries()).toEqual([[4, { type: 'MONICA_FILL_INLINE_CREDENTIAL', sessionId, expectedOrigin: origin,
      credential: { username: credential.username, password: credential.password } }, { documentId }]]);
  });
});
