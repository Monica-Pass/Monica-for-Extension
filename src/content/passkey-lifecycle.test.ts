import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('./content-lifecycle', () => ({ installCredentialCapture: vi.fn() }));
vi.mock('./wallet-dom', () => ({ installWalletFocusTracking: vi.fn(), fillWallet: vi.fn() }));
vi.mock('./inline-autofill', () => ({ installInlineAutofill: () => ({ dismiss: vi.fn() }) }));
vi.mock('./passkey-prompt', () => ({ closePasskeyPrompt: vi.fn(), renderPasskeyPrompt: vi.fn() }));
vi.mock('./passkey-notice', () => ({ renderPasskeyNotice: vi.fn() }));
vi.mock('../i18n/runtime', () => ({ initializeUiLocale: vi.fn().mockResolvedValue(undefined), translateRuntimeError: (s: string) => s, tr: (s: string) => s }));

let dom: JSDOM;
let runtime: { id?: string; sendMessage: ReturnType<typeof vi.fn>; onMessage: { addListener: ReturnType<typeof vi.fn> } };
beforeEach(async () => {
  vi.resetModules(); vi.clearAllMocks();
  dom = new JSDOM('<!doctype html><body></body>', { url: 'https://passkey.example.test' });
  vi.stubGlobal('window', dom.window); vi.stubGlobal('document', dom.window.document); vi.stubGlobal('location', dom.window.location);
  runtime = { id: 'extension', sendMessage: vi.fn().mockResolvedValue({ ok: true, data: null }), onMessage: { addListener: vi.fn() } };
  vi.stubGlobal('chrome', { runtime });
  await import('./index');
  await new Promise(resolve => setTimeout(resolve, 0));
  runtime.sendMessage.mockClear();
});
afterEach(() => { dom.window.close(); vi.unstubAllGlobals(); });

function dispatch(source: string, origin = dom.window.location.origin, requestId = 'bounded-id') {
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', { source: dom.window as unknown as Window, origin, data: { source, requestId, request: { operation: 'get' } } }));
}

it('rejects an invalidated page before readiness or a credential request, without retry or native fallback', async () => {
  runtime.id = undefined;
  const post = vi.spyOn(dom.window, 'postMessage');
  const { renderPasskeyNotice } = await import('./passkey-notice');
  dispatch('monica-passkey-ready-check'); dispatch('monica-passkey-page');
  expect(runtime.sendMessage).not.toHaveBeenCalled();
  expect(renderPasskeyNotice).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(2);
  for (const [response, origin] of post.mock.calls) {
    expect(response).toMatchObject({ name: 'NotAllowedError', requestId: 'bounded-id', error: expect.stringContaining('刷新当前网站页面') });
    expect(response).not.toHaveProperty('ready'); expect(response).not.toHaveProperty('result');
    expect(origin).toBe(dom.window.location.origin);
  }
});

it('rejects wrong-origin and oversized messages without showing a notice', async () => {
  runtime.id = undefined;
  const post = vi.spyOn(dom.window, 'postMessage');
  dispatch('monica-passkey-ready-check', 'https://other.example.test');
  dispatch('monica-passkey-ready-check', undefined, 'x'.repeat(129));
  expect(post).not.toHaveBeenCalled();
  expect((await import('./passkey-notice')).renderPasskeyNotice).not.toHaveBeenCalled();
});

it('preserves readiness for a live context and handles invalidation while beginning', async () => {
  const post = vi.spyOn(dom.window, 'postMessage');
  dispatch('monica-passkey-ready-check');
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ ready: true }), dom.window.location.origin);
  runtime.sendMessage.mockRejectedValueOnce(new Error('Extension context invalidated.'));
  dispatch('monica-passkey-page');
  await vi.waitFor(() => expect(post).toHaveBeenCalledWith(expect.objectContaining({ name: 'NotAllowedError', error: expect.stringContaining('刷新当前网站页面') }), dom.window.location.origin));
  expect(runtime.sendMessage).toHaveBeenCalledTimes(1);
});

it('keeps a parallel request from starting a second ceremony', async () => {
  const post = vi.spyOn(dom.window, 'postMessage');
  let reject!: (error: Error) => void;
  runtime.sendMessage.mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail; }));
  dispatch('monica-passkey-page');
  await vi.waitFor(() => expect(runtime.sendMessage).toHaveBeenCalledTimes(1));
  dispatch('monica-passkey-page', undefined, 'second');
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'second', name: 'NotAllowedError', error: expect.stringContaining('另一个') }), dom.window.location.origin);
  expect(runtime.sendMessage).toHaveBeenCalledTimes(1);
  reject(new Error('Extension context invalidated.'));
  await vi.waitFor(() => expect(post).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'bounded-id', name: 'NotAllowedError' }), dom.window.location.origin));
});

it('keeps an interrupted acceptance explicitly unconfirmed without retrying the credential', async () => {
  runtime.sendMessage.mockResolvedValueOnce({ ok: true, data: { candidateId: 'pending', expiresAt: Date.now() + 60_000, operation: 'create' } });
  const { renderPasskeyPrompt } = await import('./passkey-prompt');
  dispatch('monica-passkey-page');
  await vi.waitFor(() => expect(renderPasskeyPrompt).toHaveBeenCalledOnce());
  runtime.sendMessage.mockRejectedValueOnce(new Error('Extension context invalidated.'));
  await vi.mocked(renderPasskeyPrompt).mock.calls[0][1]();
  expect(runtime.sendMessage).toHaveBeenCalledTimes(2);
  expect((await import('./passkey-notice')).renderPasskeyNotice).toHaveBeenCalledWith([
    expect.stringContaining('刷新当前网站页面'), expect.stringContaining('不要删除记录或重复注册')
  ]);
});
