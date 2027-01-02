import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVaultRuntime } from './vault-runtime';
import { SecureVaultService, VaultHelloRequiredError, VaultLockedError } from '../security/secure-vault-service';
import { MemoryVaultStorage } from '../security/vault-storage';
import { MemoryVaultSessionStore } from '../security/vault-session';
import { MemoryVaultDeviceKeyStore } from '../security/vault-device-key';
import { MDBX2_NATIVE_PROTOCOL_VERSION, MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION, MDBX2_WINDOWS_HELLO_RP_ID, Mdbx2NativeHostError } from '../providers/mdbx2/native-contract';
import { Mdbx2NativeClient, type Mdbx2NativePort, type Mdbx2NativeRuntime } from '../providers/mdbx2/native-client';
import type { VaultWindowsHelloUnlockState } from '../runtime/messages';

const root = 'chrome-extension://synthetic/';
const origin = 'chrome-extension://synthetic';
const managerSender = { id: 'synthetic', url: root + 'index.html', origin, frameId: 0 } as chrome.runtime.MessageSender;
const sidePanelSender = { id: 'synthetic', url: root + 'index.html?surface=sidepanel', origin, frameId: 0 } as chrome.runtime.MessageSender;
const popupSender = { id: 'synthetic', url: root + 'popup.html', origin, frameId: 0 } as chrome.runtime.MessageSender;

beforeEach(() => {
  vi.stubGlobal('chrome', {
    runtime: { id: 'synthetic', getURL: (path: string) => root + path },
    storage: { local: { get: vi.fn(async () => ({})), remove: vi.fn(async () => undefined) } }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function fixture(options: { masterPassword?: string; enrollHello?: boolean } = {}) {
  const storage = new MemoryVaultStorage();
  const sessions = new MemoryVaultSessionStore();
  const deviceKeys = new MemoryVaultDeviceKeyStore();
  const service = new SecureVaultService(storage, sessions, () => Date.now(), deviceKeys);
  await service.setup(options.masterPassword ?? '');
  const nowSeconds = Math.floor(Date.now() / 1000);
  const windowsHelloNativeClient = {
    windowsHelloStatus: vi.fn(async (bindingId?: string) => ({
      version: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION as 1,
      supported: true,
      available: true,
      enrolled: Boolean(bindingId),
      bindingIdPresent: Boolean(bindingId),
      rpId: MDBX2_WINDOWS_HELLO_RP_ID as 'monica-extension.local',
      reason: (bindingId ? 'ready' : 'not-enrolled') as 'ready' | 'not-enrolled'
    })),
    enrollWindowsHello: vi.fn(async (bindingId: string) => ({
      version: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION as 1,
      bindingId,
      rpId: MDBX2_WINDOWS_HELLO_RP_ID as 'monica-extension.local',
      enrolledAtUnixSeconds: nowSeconds,
      verified: true as const
    })),
    verifyWindowsHello: vi.fn(async (bindingId: string) => ({
      version: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION as 1,
      verified: true as const,
      bindingId,
      proofId: '11111111-1111-4111-8111-111111111111',
      expiresAtUnixSeconds: nowSeconds + 60
    })),
    revokeWindowsHello: vi.fn(async () => true)
  };
  const helloUnlockNativeClient = {
    verifyWindowsHello: windowsHelloNativeClient.verifyWindowsHello,
    close: vi.fn()
  };
  let enrolledBindingId: string | undefined;
  if (options.enrollHello) {
    enrolledBindingId = (await service.enrollWindowsHello(id => windowsHelloNativeClient.enrollWindowsHello(id))).bindingId;
  }
  await service.lock();
  const noop = () => undefined;
  const asyncNoop = async () => undefined;
  const runtime = createVaultRuntime({
    attachmentRuntime: { clear: noop },
    bitwardenSendRuntime: { clear: noop },
    clearCredentialCaptures: noop,
    clearKeePassPendingPersistence: noop,
    clearPendingPasskeyRequests: asyncNoop,
    clearPendingUsernameContexts: asyncNoop,
    clearTransferSessions: noop,
    clearTransferStatuses: noop,
    clipboardLifecycle: { arm: async () => undefined },
    keePassProvider: { lock: noop },
    keePassRecoveryDownloads: { clear: noop },
    mdbx2LocalFileExports: { clear: asyncNoop },
    mdbx2NativeClient: { close: noop },
    mdbx2Provider: { lock: noop },
    nearbyOwner: { close: noop },
    providerSync: { abortAll: noop },
    service,
    helloUnlockNativeClient,
    windowsHelloNativeClient
  });
  return { service, storage, deviceKeys, runtime, helloUnlockNativeClient, windowsHelloNativeClient, enrolledBindingId };
}

describe('Windows Hello popup unlock sender boundaries and lifecycle', () => {
  it.each([
    ['manager', managerSender],
    ['side panel', sidePanelSender],
    ['toolbar popup', popupSender]
  ])('allows VAULT_UNLOCK_HELLO from %s and passes a bounded timeout', async (_label, sender) => {
    const f = await fixture({ enrollHello: true });
    await expect(f.runtime.handlers.VAULT_UNLOCK_HELLO({ type: 'VAULT_UNLOCK_HELLO' }, sender, false)).resolves.toBe(true);
    expect(f.windowsHelloNativeClient.verifyWindowsHello).toHaveBeenCalledWith(
      f.enrolledBindingId,
      expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      130_000
    );
    await expect(f.service.status()).resolves.toBe('unlocked');
  });

  it('rejects unlock and unlock-state requests from non-unlock pages, iframes and spoofed senders', async () => {
    const f = await fixture({ enrollHello: true });
    const statusSpy = vi.spyOn(f.service, 'windowsHelloBindingIdForRuntime');
    for (const sender of [
      { id: 'synthetic', url: root + 'autofill-picker.html', origin, frameId: 0 },
      { id: 'synthetic', url: root + 'passkey-verify.html', origin, frameId: 0 },
      { id: 'synthetic', url: root + 'mdbx-offscreen.html', origin, frameId: 0 },
      { id: 'synthetic', url: root + 'popup.html', origin, frameId: 1 },
      { id: 'synthetic', url: 'https://login.example.test/', origin: 'https://login.example.test', tab: { id: 1 } as chrome.tabs.Tab, frameId: 0 },
      { id: 'synthetic', url: root + 'popup.html', origin: 'https://evil.example', frameId: 0 },
      { id: 'foreign', url: root + 'popup.html', origin, frameId: 0 }
    ] as chrome.runtime.MessageSender[]) {
      await expect(f.runtime.handlers.VAULT_UNLOCK_HELLO({ type: 'VAULT_UNLOCK_HELLO' }, sender, false)).rejects.toThrow();
      await expect(f.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, sender, false)).rejects.toThrow();
    }
    expect(statusSpy).not.toHaveBeenCalled();
    expect(f.windowsHelloNativeClient.verifyWindowsHello).not.toHaveBeenCalled();
    expect(f.windowsHelloNativeClient.windowsHelloStatus).not.toHaveBeenCalled();
  });

  it('keeps VAULT_HELLO_STATUS, VAULT_HELLO_ENROLL and VAULT_HELLO_REVOKE strictly manager-only', async () => {
    const f = await fixture({ enrollHello: true });
    await expect(f.runtime.handlers.VAULT_HELLO_STATUS({ type: 'VAULT_HELLO_STATUS' }, popupSender, false)).rejects.toThrow('管理页');
    await expect(f.runtime.handlers.VAULT_HELLO_ENROLL({ type: 'VAULT_HELLO_ENROLL' }, popupSender, false)).rejects.toThrow('管理页');
    await expect(f.runtime.handlers.VAULT_HELLO_REVOKE({ type: 'VAULT_HELLO_REVOKE', confirmed: true }, popupSender, false)).rejects.toThrow('管理页');
  });

  it.each([
    ['verified false', (bindingId: string) => ({ version: 1 as const, verified: false as unknown as true, bindingId, proofId: 'proof', expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 60 })],
    ['wrong bindingId', () => ({ version: 1 as const, verified: true as const, bindingId: '22222222-2222-4222-8222-222222222222', proofId: 'proof', expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 60 })],
    ['expired proof', (bindingId: string) => ({ version: 1 as const, verified: true as const, bindingId, proofId: 'proof', expiresAtUnixSeconds: Math.floor(Date.now() / 1000) - 1 })]
  ])('fails closed when Native Host returns %s', async (_label, makeResult) => {
    const f = await fixture({ enrollHello: true });
    f.windowsHelloNativeClient.verifyWindowsHello.mockImplementationOnce(async bindingId => makeResult(bindingId));
    await expect(f.runtime.handlers.VAULT_UNLOCK_HELLO({ type: 'VAULT_UNLOCK_HELLO' }, popupSender, false)).rejects.toThrow();
    await expect(f.service.status()).resolves.toBe('locked');
  });

  it('skips the native host for master-password or unenrolled vaults and never exposes binding identifiers', async () => {
    const passwordVault = await fixture({ masterPassword: 'synthetic master password' });
    await expect(passwordVault.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, popupSender, false)).resolves.toEqual({
      unlockAvailable: false,
      vaultEnrolled: false,
      bindingConsistent: true,
      protectionMode: 'master-password',
      pending: false
    });
    expect(passwordVault.windowsHelloNativeClient.windowsHelloStatus).not.toHaveBeenCalled();

    const unenrolled = await fixture({ enrollHello: false });
    await expect(unenrolled.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, popupSender, false)).resolves.toEqual({
      unlockAvailable: false,
      vaultEnrolled: false,
      bindingConsistent: true,
      protectionMode: 'device-key',
      pending: false
    });
    expect(unenrolled.windowsHelloNativeClient.windowsHelloStatus).not.toHaveBeenCalled();

    const enrolled = await fixture({ enrollHello: true });
    const state = await enrolled.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, popupSender, false);
    expect(state).toEqual({
      unlockAvailable: true,
      vaultEnrolled: true,
      bindingConsistent: true,
      protectionMode: 'device-key',
      pending: false,
      reason: 'ready'
    });
    expect(JSON.stringify(state)).not.toContain(enrolled.enrolledBindingId!);
  });

  it('deduplicates concurrent Hello unlock calls and reports pending without querying the sequential host', async () => {
    const f = await fixture({ enrollHello: true });
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const waiting = new Promise<void>(resolve => { release = resolve; });
    f.windowsHelloNativeClient.verifyWindowsHello.mockImplementationOnce(async bindingId => {
      entered();
      await waiting;
      return {
        version: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION,
        verified: true,
        bindingId,
        proofId: 'proof',
        expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 60
      };
    });
    const first = f.runtime.handlers.VAULT_UNLOCK_HELLO({ type: 'VAULT_UNLOCK_HELLO' }, popupSender, false);
    await ready;
    await expect(f.runtime.handlers.VAULT_UNLOCK_HELLO({ type: 'VAULT_UNLOCK_HELLO' }, popupSender, false)).rejects.toThrow('正在等待 Windows Hello');
    expect(f.windowsHelloNativeClient.verifyWindowsHello).toHaveBeenCalledOnce();
    await expect(f.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, popupSender, false)).resolves.toMatchObject({
      unlockAvailable: true,
      pending: true
    });
    expect(f.windowsHelloNativeClient.windowsHelloStatus).not.toHaveBeenCalled();
    release();
    await expect(first).resolves.toBe(true);
    await expect(f.service.status()).resolves.toBe('unlocked');
  });

  it('cancels an in-flight Hello unlock on VAULT_LOCK, closes the Hello port and ignores a late approval', async () => {
    const f = await fixture({ enrollHello: true });
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const waiting = new Promise<void>(resolve => { release = resolve; });
    f.windowsHelloNativeClient.verifyWindowsHello.mockImplementationOnce(async bindingId => {
      entered();
      await waiting;
      return {
        version: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION,
        verified: true,
        bindingId,
        proofId: 'proof',
        expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 60
      };
    });
    const attempt = f.runtime.handlers.VAULT_UNLOCK_HELLO({ type: 'VAULT_UNLOCK_HELLO' }, popupSender, false);
    await ready;
    await f.runtime.handlers.VAULT_LOCK({ type: 'VAULT_LOCK' }, popupSender, false);
    expect(f.helloUnlockNativeClient.close).toHaveBeenCalledOnce();
    release();
    await expect(attempt).rejects.toBeInstanceOf(VaultLockedError);
    await expect(f.service.status()).resolves.toBe('locked');
    const state = await f.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, popupSender, false) as VaultWindowsHelloUnlockState;
    expect(state.pending).toBe(false);
    expect(state.lastError).toBeUndefined();
  });

  it('surfaces a bounded failure after a background rejection and clears it on lock', async () => {
    const f = await fixture({ enrollHello: true });
    f.windowsHelloNativeClient.verifyWindowsHello.mockRejectedValueOnce(new Mdbx2NativeHostError('hello-cancelled', 'Windows Hello 被取消。', false));
    await expect(f.runtime.handlers.VAULT_UNLOCK_HELLO({ type: 'VAULT_UNLOCK_HELLO' }, popupSender, false)).rejects.toThrow('Windows Hello 被取消。');
    await expect(f.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, popupSender, false)).resolves.toMatchObject({
      pending: false,
      lastError: { message: 'Windows Hello 用户验证未完成。', code: 'hello-cancelled' }
    });
    await f.runtime.handlers.VAULT_LOCK({ type: 'VAULT_LOCK' }, popupSender, false);
    const cleared = await f.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, popupSender, false) as VaultWindowsHelloUnlockState;
    expect(cleared.lastError).toBeUndefined();
  });

  it('redacts arbitrary native error messages and unknown codes from VAULT_HELLO_UNLOCK_STATE', async () => {
    const f = await fixture({ enrollHello: true });
    const leaked = `bindingId=${f.enrolledBindingId} proofId=22222222-2222-4222-8222-222222222222`;
    f.windowsHelloNativeClient.verifyWindowsHello.mockRejectedValueOnce(
      new Mdbx2NativeHostError('synthetic-id-999', leaked, false)
    );
    await expect(f.runtime.handlers.VAULT_UNLOCK_HELLO({ type: 'VAULT_UNLOCK_HELLO' }, popupSender, false)).rejects.toThrow();
    const state = await f.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, popupSender, false) as VaultWindowsHelloUnlockState;
    expect(state.lastError).toEqual({ message: 'Windows Hello 用户验证未完成。' });
    expect(JSON.stringify(state)).not.toContain(f.enrolledBindingId!);
    expect(JSON.stringify(state)).not.toContain('22222222');
    expect(JSON.stringify(state)).not.toContain('synthetic-id-999');
  });

  it('rejects a Hello proof that expires while waiting to re-enter the vault queue', async () => {
    vi.useFakeTimers();
    try {
      const f = await fixture({ enrollHello: true });
      const originalRead = f.storage.read.bind(f.storage);
      let statusEntered!: () => void;
      let releaseStatus!: () => void;
      const statusReady = new Promise<void>(resolve => { statusEntered = resolve; });
      const statusWaiting = new Promise<void>(resolve => { releaseStatus = resolve; });
      let holdNextRead = false;
      f.storage.read = async () => {
        if (holdNextRead) {
          holdNextRead = false;
          statusEntered();
          await statusWaiting;
        }
        return originalRead();
      };
      f.windowsHelloNativeClient.verifyWindowsHello.mockImplementationOnce(async bindingId => {
        const expiresAtUnixSeconds = Math.floor(Date.now() / 1000) + 60;
        holdNextRead = true;
        // Occupy the vault queue right before verification returns.
        void f.service.status();
        await statusReady;
        return {
          version: MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION as 1,
          verified: true as const,
          bindingId,
          proofId: '11111111-1111-4111-8111-111111111111',
          expiresAtUnixSeconds
        };
      });
      const attempt = f.runtime.handlers.VAULT_UNLOCK_HELLO({ type: 'VAULT_UNLOCK_HELLO' }, popupSender, false);
      await vi.waitFor(() => expect(holdNextRead).toBe(false));
      await statusReady;
      await vi.advanceTimersByTimeAsync(65_000);
      releaseStatus();
      await expect(attempt).rejects.toBeInstanceOf(VaultHelloRequiredError);
      await expect(f.service.status()).resolves.toBe('locked');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not abort an in-flight native hello.revoke when VAULT_LOCK runs on a real native client', async () => {
    class FakeEvent<T extends (...args: never[]) => void> {
      private listeners = new Set<T>();
      addListener(listener: T) { this.listeners.add(listener); }
      removeListener(listener: T) { this.listeners.delete(listener); }
      emit(...args: Parameters<T>) { for (const listener of [...this.listeners]) listener(...args); }
    }
    const nativeBindings = new Set<string>();
    const onPost = vi.fn();
    let holdRevokeReply: (() => void) | undefined;
    let revokeSent!: () => void;
    const revokeReady = new Promise<void>(resolve => { revokeSent = resolve; });
    const ports: Array<{ disconnected: boolean; onMessage: FakeEvent<(message: never) => void>; onDisconnect: FakeEvent<() => void> }> = [];
    const makeRuntime = (): Mdbx2NativeRuntime => ({
      connectNative: () => {
        const port: Mdbx2NativePort & { disconnected: boolean; onMessage: FakeEvent<(message: never) => void>; onDisconnect: FakeEvent<() => void> } = {
          disconnected: false,
          onMessage: new FakeEvent(),
          onDisconnect: new FakeEvent(),
          disconnect() { port.disconnected = true; },
          postMessage(raw: unknown) {
            onPost(raw);
            const message = raw as { requestId: string; method: string; params: Record<string, unknown> };
            const reply = (result: unknown) => {
              if (!port.disconnected) port.onMessage.emit({ protocol: MDBX2_NATIVE_PROTOCOL_VERSION, requestId: message.requestId, ok: true, result } as never);
            };
            if (message.method === 'hello.enroll') {
              const id = String(message.params.bindingId);
              nativeBindings.add(id);
              reply({ version: 1, bindingId: id, rpId: MDBX2_WINDOWS_HELLO_RP_ID, enrolledAtUnixSeconds: Math.floor(Date.now() / 1000), verified: true });
            } else if (message.method === 'hello.revoke') {
              const id = String(message.params.bindingId);
              nativeBindings.delete(id);
              holdRevokeReply = () => reply({ version: 1, bindingId: id, revoked: true });
              revokeSent();
            }
          }
        };
        ports.push(port);
        return port;
      },
      disconnectErrorMessage: () => undefined
    });
    const client = new Mdbx2NativeClient(makeRuntime(), undefined, 'com.monica_pass.windows_hello', 'Monica Windows Hello');
    const unlockClient = new Mdbx2NativeClient(makeRuntime(), undefined, 'com.monica_pass.windows_hello', 'Monica Windows Hello');
    const storage = new MemoryVaultStorage();
    const sessions = new MemoryVaultSessionStore();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const service = new SecureVaultService(storage, sessions, () => Date.now(), deviceKeys);
    await service.setup('');
    await service.enrollWindowsHello(id => client.enrollWindowsHello(id));
    const noop = () => undefined;
    const asyncNoop = async () => undefined;
    const runtime = createVaultRuntime({
      attachmentRuntime: { clear: noop },
      bitwardenSendRuntime: { clear: noop },
      clearCredentialCaptures: noop,
      clearKeePassPendingPersistence: noop,
      clearPendingPasskeyRequests: asyncNoop,
      clearPendingUsernameContexts: asyncNoop,
      clearTransferSessions: noop,
      clearTransferStatuses: noop,
      clipboardLifecycle: { arm: async () => undefined },
      keePassProvider: { lock: noop },
      keePassRecoveryDownloads: { clear: noop },
      mdbx2LocalFileExports: { clear: asyncNoop },
      mdbx2NativeClient: { close: noop },
      mdbx2Provider: { lock: noop },
      nearbyOwner: { close: noop },
      providerSync: { abortAll: noop },
      service,
      helloUnlockNativeClient: unlockClient,
      windowsHelloNativeClient: client
    });
    const revoking = runtime.handlers.VAULT_HELLO_REVOKE({ type: 'VAULT_HELLO_REVOKE', confirmed: true }, managerSender, false);
    await revokeReady;
    expect(nativeBindings.size).toBe(0);
    const duplicateRevoke = runtime.handlers.VAULT_HELLO_REVOKE({ type: 'VAULT_HELLO_REVOKE', confirmed: true }, managerSender, false);
    const locking = runtime.handlers.VAULT_LOCK({ type: 'VAULT_LOCK' }, managerSender, false);
    const restoring = runtime.handlers.VAULT_RESTORE_ENCRYPTED({
      type: 'VAULT_RESTORE_ENCRYPTED',
      backup: { magic: 'MONICA_EXTENSION_BACKUP', version: 1, exportedAt: new Date().toISOString(), envelope: storage.envelope! },
      backupPassword: '',
      replaceExisting: false
    }, managerSender, false);
    holdRevokeReply?.();
    await expect(revoking).resolves.toBeUndefined();
    await expect(duplicateRevoke).rejects.toThrow('尚未注册');
    await expect(locking).resolves.toBeUndefined();
    await expect(restoring).rejects.toThrow('替换恢复');
    expect(ports[0]?.disconnected).toBe(false);
    await expect(service.status()).resolves.toBe('locked');
    await expect(service.windowsHelloBindingIdForRuntime()).resolves.toBeUndefined();
    await expect(service.unlock('')).resolves.toBeTruthy();
    await expect(service.status()).resolves.toBe('unlocked');
    unlockClient.close();
    client.close();
  });

  it('retains the vault binding when native hello.revoke fails or times out', async () => {
    for (const code of ['hello-native-error', 'native-request-timeout'] as const) {
      const f = await fixture({ enrollHello: true });
      await f.service.unlockWithWindowsHello(async () => undefined);
      f.windowsHelloNativeClient.revokeWindowsHello.mockRejectedValueOnce(new Mdbx2NativeHostError(code, 'revoke failed', true));
      await expect(f.runtime.handlers.VAULT_HELLO_REVOKE({ type: 'VAULT_HELLO_REVOKE', confirmed: true }, managerSender, false)).rejects.toMatchObject({ code });
      await expect(f.service.windowsHelloBindingIdForRuntime()).resolves.toBe(f.enrolledBindingId);
    }
  });
});
