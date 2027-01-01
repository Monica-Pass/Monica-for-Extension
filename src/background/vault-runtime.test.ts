import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVaultRuntime } from './vault-runtime';
import { SecureVaultService, VaultLockedError } from '../security/secure-vault-service';
import { MemoryVaultStorage } from '../security/vault-storage';
import { MemoryVaultSessionStore } from '../security/vault-session';
import { MemoryVaultDeviceKeyStore } from '../security/vault-device-key';
import { MDBX2_WINDOWS_HELLO_PROTOCOL_VERSION, MDBX2_WINDOWS_HELLO_RP_ID, Mdbx2NativeHostError } from '../providers/mdbx2/native-contract';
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
    revokeWindowsHello: vi.fn(async () => true),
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
    windowsHelloNativeClient
  });
  return { service, storage, deviceKeys, runtime, windowsHelloNativeClient, enrolledBindingId };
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
    expect(f.windowsHelloNativeClient.close).toHaveBeenCalledOnce();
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
      lastError: { message: 'Windows Hello 被取消。', code: 'hello-cancelled' }
    });
    await f.runtime.handlers.VAULT_LOCK({ type: 'VAULT_LOCK' }, popupSender, false);
    const cleared = await f.runtime.handlers.VAULT_HELLO_UNLOCK_STATE({ type: 'VAULT_HELLO_UNLOCK_STATE' }, popupSender, false) as VaultWindowsHelloUnlockState;
    expect(cleared.lastError).toBeUndefined();
  });
});
