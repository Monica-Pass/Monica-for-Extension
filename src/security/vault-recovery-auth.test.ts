import { expect, it, vi } from 'vitest';
import { SecureVaultService, VaultLockedError } from './secure-vault-service';
import { MemoryVaultDeviceKeyStore } from './vault-device-key';
import { MemoryVaultSessionStore } from './vault-session';
import { MemoryVaultStorage, VaultRecoveryRequiredError } from './vault-storage';

it('checks Hello before reading a bound recovery key and cancels a late response on lock', async () => {
  const storage = new MemoryVaultStorage();
  const sessions = new MemoryVaultSessionStore();
  const keys = new MemoryVaultDeviceKeyStore();
  const service = new SecureVaultService(storage, sessions, Date.now, keys);
  await service.setup('');
  const binding = await service.enrollWindowsHello(async bindingId => ({
    version: 1, bindingId, rpId: 'monica-extension.local', enrolledAtUnixSeconds: 1_785_600_000, verified: true
  }));
  await service.lock();
  const copy = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), envelope: storage.envelope! };
  const recover = vi.fn();
  Object.assign(storage, {
    inspectDamage: async () => ({ count: 1, copies: [copy] }), recover
  });
  const read = vi.spyOn(keys, 'read');
  const damaged = vi.spyOn(storage, 'read').mockRejectedValue(new VaultRecoveryRequiredError());
  expect((await service.recoveryOptions()).choices).toEqual([
    { id: copy.id, createdAt: copy.createdAt, hello: true, device: true }
  ]);
  const source = { id: copy.id, password: '' };
  const cancel = vi.fn().mockRejectedValue(new Error('cancelled'));
  await expect(service.recoverVault(source, cancel)).rejects.toThrow('cancelled');
  expect(cancel).toHaveBeenCalledWith(binding.bindingId, expect.any(String));
  let locking: Promise<void> | undefined;
  await expect(service.recoverVault(source, async () => {
    damaged.mockRestore();
    locking = service.lock();
  })).rejects.toBeInstanceOf(VaultLockedError);
  await locking;
  expect(read).not.toHaveBeenCalled();
  expect(recover).not.toHaveBeenCalled();
  expect(await sessions.read()).toBeNull();
});
