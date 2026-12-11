import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVaultRuntime } from '../background/vault-runtime';
import { createPasskey } from '../passkey/webauthn-core';
import { MemoryVaultStorage } from './vault-storage';
import { MemoryVaultSessionStore } from './vault-session';
import { MemoryVaultDeviceKeyStore } from './vault-device-key';
import { SecureVaultService, VaultLockedError } from './secure-vault-service';
import type { PasskeyItem } from '../core/model';

const root = 'chrome-extension://synthetic/';
const manager = { id: 'synthetic', url: root + 'index.html' };
const get = { type: 'VAULT_PASSKEY_PRF_CREATION_GET' } as const;
const set = (enabled: boolean) => ({ type: 'VAULT_PASSKEY_PRF_CREATION_SET', enabled } as const);
beforeEach(() => vi.stubGlobal('chrome', { runtime: { id: 'synthetic', getURL: (path: string) => root + path } }));
afterEach(() => vi.unstubAllGlobals());

async function fixture() {
  const storage = new MemoryVaultStorage(), sessions = new MemoryVaultSessionStore(), keys = new MemoryVaultDeviceKeyStore();
  const open = () => new SecureVaultService(storage, sessions, Date.now, keys);
  const service = open();
  await service.setup('');
  const runtime = createVaultRuntime({ service } as unknown as Parameters<typeof createVaultRuntime>[0]);
  return { service, storage, open, runtime };
}

describe('trusted Passkey PRF opt-in', () => {
  it('defaults off, ignores unauthorized clients, and stores only a strict encrypted boolean', async () => {
    const { service, storage, open, runtime } = await fixture();
    const { VAULT_PASSKEY_PRF_CREATION_GET: read, VAULT_PASSKEY_PRF_CREATION_SET: write } = runtime.handlers;
    expect(await read(get, manager, false)).toBe(false);
    const before = await storage.read();
    for (const url of ['https://passkey.example.test/', root + 'popup.html', 'chrome-extension://other/index.html']) {
      await expect(read(get, { ...manager, url }, false)).rejects.toThrow();
      await expect(write(set(true), { ...manager, url }, false)).rejects.toThrow();
    }
    await expect(write(set('true' as unknown as boolean), manager, false)).rejects.toBeInstanceOf(TypeError);
    expect(await storage.read()).toEqual(before);
    expect(await write(set(true), manager, false)).toBe(true);
    expect(JSON.stringify(await storage.read())).not.toContain('passkeyPrfCreationEnabled');
    await service.lock();
    await expect(read(get, manager, false)).rejects.toBeInstanceOf(VaultLockedError);
    await expect(write(set(false), manager, false)).rejects.toBeInstanceOf(VaultLockedError);
    const reopened = open(); await reopened.unlock('');
    expect(await reopened.getPasskeyPrfCreationEnabled()).toBe(true);
    await reopened.setPasskeyPrfCreationEnabled(false);
    expect(await reopened.getPasskeyPrfCreationEnabled()).toBe(false);
  });

  it('rejects a staged registration after revocation, target replacement or a new session', async () => {
    const { service } = await fixture();
    await service.setPasskeyPrfCreationEnabled(true);
    const target = (await service.readPasskeyContext()).providers.find(provider => provider.kind === 'local')!;
    const input = { origin: 'https://passkey.example.test', rpName: 'Synthetic PRF', userId: 'AQ', userName: 'fixture', userDisplayName: 'Fixture',
      challenge: Buffer.alloc(32, 7).toString('base64url'), algorithms: [-7], excludeCredentialIds: [], prf: {}, allowPrf: true, userVerified: true };
    const created = await createPasskey(input);
    const now = new Date().toISOString();
    const item: PasskeyItem = { id: crypto.randomUUID(), kind: 'passkey', title: input.rpName, favorite: false, notes: '',
      createdAt: now, updatedAt: now, providerRefs: [], credentialId: created.credentialId, rpId: created.rpId, rpName: input.rpName,
      userHandle: input.userId, userName: input.userName, userDisplayName: input.userDisplayName, algorithm: -7,
      publicKey: created.publicKeySpki, privateKeyPkcs8: created.privateKeyPkcs8, signCount: 0, discoverable: true, sourceMode: 'browser-local' };
    const sessionId = (await service.passkeySessionId())!;
    const registration = { target, sessionId, prfEnabled: true };
    const save = (policy = registration) => service.upsertItem(item, undefined, undefined, undefined, policy);
    await expect(save({ ...registration, target: { ...target, id: 'different' } })).rejects.toThrow();
    await service.setPasskeyPrfCreationEnabled(false);
    await expect(save()).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(await service.getItem(item.id)).toBeUndefined();
    await service.setPasskeyPrfCreationEnabled(true);
    await service.lock(); await service.unlock('');
    await expect(save()).rejects.toBeInstanceOf(VaultLockedError);
    const saved = await save({ ...registration, sessionId: (await service.passkeySessionId())! });
    await service.setPasskeyPrfCreationEnabled(false);
    expect((await service.getItem(saved.id))).toMatchObject({ privateKeyPkcs8: created.privateKeyPkcs8 });
  });
});
