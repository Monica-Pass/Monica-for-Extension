import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesktopBridgeClient, DESKTOP_BRIDGE_SESSION_KEY } from './desktop-bridge-client';
import type { DesktopBridgeRuntime, DesktopBridgeStorage } from './desktop-bridge-client';

const token = 'a'.repeat(43);
const origin = 'https://example.test';
const runtime: DesktopBridgeRuntime = { id: 'lebnfedmijifofonogjdphpojihgohmc', getURL: () => 'chrome-extension://lebnfedmijifofonogjdphpojihgohmc/' };
const summary = { id: 7, title: 'Example', username: 'alice', website: origin };
const credential = { ...summary, password: 'synthetic secret' };
const candidate = { id: expect.stringMatching(/^[a-f0-9-]{36}:7$/), title: summary.title, username: summary.username };
const session = { ready: true, protocolVersion: 2 };
const withUserInfo = new URL(origin);
withUserInfo.username = 'alice';
withUserInfo.password = 'synthetic';
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

// Match the repository's ES2022 test helpers; withResolvers needs ES2024 types.
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function fixture() {
  const values: Record<string, unknown> = {};
  const storage: DesktopBridgeStorage = {
    get: vi.fn(async key => ({ [key]: values[key] })),
    set: vi.fn(async items => { Object.assign(values, structuredClone(items)); }),
    remove: vi.fn(async key => { delete values[key]; })
  };
  const fetcher = vi.fn<typeof fetch>(async input => {
    if (String(input).endsWith('/session/check')) return json(session);
    return json({ items: [String(input).endsWith('/credentials/read') ? credential : summary] });
  });
  return { values, storage, fetcher, client: new DesktopBridgeClient({ storage, fetcher, runtime }) };
}

afterEach(() => vi.useRealTimers());
describe('desktop bridge transport and lifetime', () => {
  it('keeps only a session pairing and sends origin-only requests to fixed loopback without ambient credentials', async () => {
    const f = fixture();
    expect(await f.client.state()).toEqual({ status: 'unpaired', port: 49152 });
    await expect(f.client.pair({ port: 49152, token })).resolves.toEqual({ status: 'ready', port: 49152 });
    expect(await f.client.query(origin)).toEqual([candidate]);
    expect(f.values[DESKTOP_BRIDGE_SESSION_KEY]).toMatchObject({ port: 49152, token });
    expect(JSON.stringify(await f.client.state())).not.toContain(token);
    expect(f.fetcher).toHaveBeenLastCalledWith('http://127.0.0.1:49152/v2/credentials/query', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ origin }), credentials: 'omit', cache: 'no-store', redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    }));
    const restarted = new DesktopBridgeClient({ storage: f.storage, fetcher: f.fetcher, runtime });
    const matches = await restarted.query(origin);
    expect(matches).toEqual([candidate]);
    expect(await restarted.read(origin, matches[0]!.id)).toEqual({ username: credential.username, password: credential.password });
    expect(f.fetcher).toHaveBeenLastCalledWith('http://127.0.0.1:49152/v2/credentials/read', expect.objectContaining({
      body: JSON.stringify({ origin, id: 7 })
    }));
    await restarted.disconnect();
    expect(f.values).toEqual({});
    await expect(restarted.query(origin)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_UNPAIRED' });
  });

  it.each(['query', 'check'] as const)('removes a revoked token after %s and never exposes it in an error', async operation => {
    const f = fixture();
    await f.client.pair({ port: 49152, token });
    f.fetcher.mockResolvedValue(new Response('untrusted exception details', { status: 401 }));
    if (operation === 'query') await expect(f.client.query(origin)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_EXPIRED' });
    else expect(await f.client.check()).toMatchObject({ status: 'expired', port: 49152 });
    expect(f.values).toEqual({});
    expect(await f.client.state()).toMatchObject({ status: 'unpaired' });
  });

  it('does not overwrite a good pairing when a replacement has a bad token', async () => {
    const f = fixture();
    await f.client.pair({ port: 49152, token });
    f.fetcher.mockResolvedValueOnce(new Response('', { status: 401 }));
    await expect(f.client.pair({ port: 49153, token: 'b'.repeat(43) })).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_EXPIRED' });
    expect(f.values[DESKTOP_BRIDGE_SESSION_KEY]).toMatchObject({ port: 49152, token });
    expect(await f.client.query(origin)).toEqual([candidate]);
  });

  it.each([{ ready: true, protocolVersion: 1 }, { ready: false, protocolVersion: 2 }, { ready: true }])('requires the supported ready-session protocol: %j', async body => {
      const f = fixture();
      f.fetcher.mockResolvedValue(json(body));
      await expect(f.client.pair({ port: 49152, token })).resolves.toMatchObject({ status: 'incompatible' });
      expect(f.values).toEqual({});
    });

  it('reports a legacy server without retrying the bulk v1 endpoint', async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await f.client.pair({ port: 49152, token })).toMatchObject({ status: 'incompatible' });
    expect(f.fetcher).toHaveBeenCalledOnce();
    expect(f.values).toEqual({});
  });

  it('rejects an old candidate after pairing again even when the record ID is reused', async () => {
    const f = fixture();
    await f.client.pair({ port: 49152, token });
    const [old] = await f.client.query(origin);
    await f.client.pair({ port: 49153, token: 'b'.repeat(43) });
    f.fetcher.mockClear();
    await expect(f.client.read(origin, old!.id)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_CHANGED' });
    await expect(f.client.read(origin, '7')).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_INVALID_INPUT' });
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it.each(['unreachable', 'timeout'] as const)('reports %s as unavailable without deleting a still-valid pairing', async failure => {
    const f = fixture();
    await f.client.pair({ port: 49152, token });
    if (failure === 'unreachable') f.fetcher.mockRejectedValue(new TypeError('private socket details'));
    else {
      vi.useFakeTimers();
      f.fetcher.mockImplementation(async (_input, init) => {
        const aborted = deferred<Response>();
        init!.signal!.addEventListener('abort', () => aborted.reject(new DOMException('private timeout details', 'AbortError')), { once: true });
        return aborted.promise;
      });
    }
    const checked = f.client.check();
    if (failure === 'timeout') await vi.advanceTimersByTimeAsync(3000);
    const result = await checked;
    expect(result).toMatchObject({ status: 'unavailable', port: 49152 });
    expect(JSON.stringify(result)).not.toContain('private');
    expect(f.values[DESKTOP_BRIDGE_SESSION_KEY]).toMatchObject({ token });
  });

  it('fails closed on session storage errors rather than reporting a successful pair', async () => {
    const f = fixture();
    vi.mocked(f.storage.set).mockRejectedValue(new Error('private storage details'));
    await expect(f.client.pair({ port: 49152, token })).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_STORAGE_ERROR' });
    expect(await f.client.state()).toMatchObject({ status: 'unpaired' });
  });
});

describe('desktop bridge input and response boundaries', () => {
  it.each([
    { id: runtime.id, getURL: () => 'moz-extension://synthetic/' },
    { id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', getURL: () => 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/' }
  ])('refuses unsupported extension identities without touching transport', async environment => {
    const f = fixture();
    const client = new DesktopBridgeClient({ storage: f.storage, fetcher: f.fetcher, runtime: environment });
    expect(await client.state()).toMatchObject({ status: 'unsupported' });
    await expect(client.pair({ port: 49152, token })).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_UNSUPPORTED' });
    await expect(client.query(origin)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_UNSUPPORTED' });
    expect(f.fetcher).not.toHaveBeenCalled();
  });
  it.each([0, 80, 1023, 65536, 49152.5, NaN])('rejects invalid port %s', async port => {
    const f = fixture();
    await expect(f.client.pair({ port, token })).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_INVALID_INPUT' });
    expect(f.fetcher).not.toHaveBeenCalled();
  });
  it.each(['', 'a'.repeat(42), 'a'.repeat(44), '/'.repeat(43), ` ${token}`])('rejects malformed pairing tokens', async input => {
    const f = fixture();
    await expect(f.client.pair({ port: 49152, token: input })).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_INVALID_INPUT' });
    expect(f.fetcher).not.toHaveBeenCalled();
  });
  it.each(['http://example.test', withUserInfo.href, 'https://example.test/path', 'https://example.test?q=private',
    'https://example.test#private', 'https://example.test/', 'invalid'])('rejects non-origin targets %s', async target => {
      const f = fixture();
      await expect(f.client.query(target)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_INVALID_INPUT' });
      expect(f.fetcher).not.toHaveBeenCalled();
    });
  it.each([null, {}, { items: null }, { items: [{ ...summary, id: 0 }] }, { items: [{ ...summary, id: Number.MAX_SAFE_INTEGER + 1 }] },
    { items: [summary, summary] }, { items: [{ ...summary, password: credential.password }] }, { items: [{ ...summary, extra: 'private' }] },
    { items: [{ ...summary, website: 'https://evil-example.test' }] }, { items: [{ ...summary, website: withUserInfo.href }] }])('rejects malformed, duplicate or unrelated credentials', async body => {
      const f = fixture();
      await f.client.pair({ port: 49152, token });
      f.fetcher.mockResolvedValueOnce(json(body));
      await expect(f.client.query(origin)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_INVALID_RESPONSE' });
    });
  it('accepts a stored parent domain but not a sibling domain', async () => {
    const f = fixture();
    await f.client.pair({ port: 49152, token });
    expect(await f.client.query('https://accounts.example.test')).toEqual([candidate]);
    f.fetcher.mockResolvedValueOnce(json({ items: [{ ...summary, website: 'https://accounts.example.test' }] }));
    await expect(f.client.query('https://other.example.test')).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_INVALID_RESPONSE' });
  });
  it.each([[summary], [credential, credential], [{ ...credential, id: 8 }], [{ ...credential, password: 7 }],
    [{ ...credential, website: 'https://other.test' }]])('rejects invalid single-item reads %#', async (...items) => {
      const f = fixture();
      await f.client.pair({ port: 49152, token });
      const [selected] = await f.client.query(origin);
      f.fetcher.mockResolvedValueOnce(json({ items }));
      await expect(f.client.read(origin, selected!.id)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_INVALID_RESPONSE' });
    });
  it.each([false, true])('enforces the inclusive UTF-8 response byte budget with length header=%s', async declared => {
    const f = fixture();
    await f.client.pair({ port: 49152, token });
    const [selected] = await f.client.query(origin);
    const overhead = new TextEncoder().encode(JSON.stringify({ items: [{ ...credential, password: '' }] })).length;
    for (const size of [65535, 65536, 65537]) {
      const body = JSON.stringify({ items: [{ ...credential, password: 'x'.repeat(size - overhead) }] });
      f.fetcher.mockResolvedValueOnce(new Response(body, { headers: declared ? { 'Content-Length': String(size) } : {} }));
      if (size <= 65536) expect((await f.client.read(origin, selected!.id))?.password).toHaveLength(size - overhead);
      else await expect(f.client.read(origin, selected!.id)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_RESPONSE_TOO_LARGE' });
    }
  });
  it('counts streamed bytes rather than trusting a smaller declared length', async () => {
    const f = fixture();
    await f.client.pair({ port: 49152, token });
    const cancelled = vi.fn();
    const stream = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(new Uint8Array(32768)); controller.enqueue(new Uint8Array(32769));
    }, cancel: cancelled });
    f.fetcher.mockResolvedValueOnce(new Response(stream, { headers: { 'Content-Length': '16' } }));
    await expect(f.client.query(origin)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_RESPONSE_TOO_LARGE' });
    expect(cancelled).toHaveBeenCalledOnce();
  });
  it.each([new Uint8Array([0xff]), new TextEncoder().encode('not json')])('rejects invalid UTF-8 and JSON without echoing response text', async bytes => {
    const f = fixture();
    await f.client.pair({ port: 49152, token });
    f.fetcher.mockResolvedValueOnce(new Response(bytes));
    await expect(f.client.query(origin)).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_INVALID_RESPONSE' });
  });
});

describe('desktop bridge asynchronous ordering', () => {
  it.each(['pair', 'query'] as const)('rejects a late %s result after disconnect', async operation => {
    const f = fixture();
    if (operation === 'query') await f.client.pair({ port: 49152, token });
    const started = deferred<void>(), response = deferred<Response>();
    f.fetcher.mockImplementationOnce(async () => { started.resolve(); return response.promise; });
    const pending = operation === 'pair' ? f.client.pair({ port: 49152, token }) : f.client.query(origin);
    const rejected = expect(pending).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_CHANGED' });
    await started.promise;
    await f.client.disconnect();
    response.resolve(json(operation === 'pair' ? session : { items: [credential] }));
    await rejected;
    expect(f.values).toEqual({});
    expect(await f.client.state()).toMatchObject({ status: 'unpaired' });
  });
  it('does not resurrect a pairing from a storage read completed after disconnect', async () => {
    const f = fixture();
    const record = { port: 49152, token, pairingId: crypto.randomUUID() };
    const loaded = deferred<Record<string, unknown>>();
    vi.mocked(f.storage.get).mockReturnValueOnce(loaded.promise);
    const query = f.client.query(origin);
    const rejected = expect(query).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_CHANGED' });
    await f.client.disconnect();
    loaded.resolve({ [DESKTOP_BRIDGE_SESSION_KEY]: record });
    await rejected;
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(await f.client.state()).toMatchObject({ status: 'unpaired' });
  });
  it('coalesces concurrent initial storage reads without dropping a valid pairing', async () => {
    const f = fixture();
    const loaded = deferred<Record<string, unknown>>();
    vi.mocked(f.storage.get).mockReturnValueOnce(loaded.promise);
    const first = f.client.query(origin), second = f.client.query(origin);
    loaded.resolve({ [DESKTOP_BRIDGE_SESSION_KEY]: { port: 49152, token, pairingId: crypto.randomUUID() } });
    const expected = [candidate];
    await expect(first).resolves.toEqual(expected);
    await expect(second).resolves.toEqual(expected);
    expect(f.storage.get).toHaveBeenCalledOnce();
  });
  it('does not let an earlier pairing response overwrite a newer one', async () => {
    const f = fixture();
    const started = deferred<void>(), response = deferred<Response>();
    f.fetcher.mockImplementationOnce(async () => { started.resolve(); return response.promise; });
    const old = f.client.pair({ port: 49152, token });
    const rejected = expect(old).rejects.toMatchObject({ code: 'DESKTOP_BRIDGE_CHANGED' });
    await started.promise;
    await f.client.pair({ port: 49153, token: 'b'.repeat(43) });
    response.resolve(json(session));
    await rejected;
    expect(await f.client.state()).toEqual({ status: 'ready', port: 49153 });
    expect(f.values[DESKTOP_BRIDGE_SESSION_KEY]).toMatchObject({ port: 49153, token: 'b'.repeat(43) });
  });
});
