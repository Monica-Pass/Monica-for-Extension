import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDesktopBridgeSettingsRuntime } from './desktop-bridge-settings-runtime';
import type { DesktopBridgeClient } from './desktop-bridge-client';

const requests = [
  { type: 'DESKTOP_BRIDGE_STATE' },
  { type: 'DESKTOP_BRIDGE_PAIR', port: 49152, token: 'a'.repeat(43) },
  { type: 'DESKTOP_BRIDGE_CHECK' },
  { type: 'DESKTOP_BRIDGE_DISCONNECT' }
] as const;

afterEach(() => vi.unstubAllGlobals());
describe('desktop pairing authority', () => {
  it.each(['https://example.test', 'chrome-extension://synthetic/popup.html', 'chrome-extension://foreign/index.html'])('rejects settings operations from %s before accessing the token or bridge', async url => {
      vi.stubGlobal('chrome', { runtime: { id: 'synthetic', getURL: (name: string) => `chrome-extension://synthetic/${name}` } });
      const state = vi.fn(), pair = vi.fn(), check = vi.fn(), disconnect = vi.fn();
      const client = { state, pair, check, disconnect } as unknown as DesktopBridgeClient;
      const runtime = createDesktopBridgeSettingsRuntime({ desktopBridge: client });
      for (const request of requests) {
        await expect(runtime.handlers[request.type](request as never, { id: 'synthetic', url, origin: new URL(url).origin }, false)).rejects.toThrow();
      }
      expect(state).not.toHaveBeenCalled();
      expect(pair).not.toHaveBeenCalled();
      expect(check).not.toHaveBeenCalled();
      expect(disconnect).not.toHaveBeenCalled();
    });
});
