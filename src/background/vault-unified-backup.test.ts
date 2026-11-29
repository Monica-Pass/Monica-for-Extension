import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createVaultRuntime } from './vault-runtime';
beforeEach(() => vi.stubGlobal('chrome', { runtime: { id: 'backup-test', getURL: (p: string) => `chrome-extension://backup-test/${p}` } }));
afterEach(() => vi.unstubAllGlobals());
it('allows only the manager to validate an authenticated backup lease', async () => {
  const checkUnifiedBackup = vi.fn().mockResolvedValue(true);
  const runtime = createVaultRuntime({ service: { checkUnifiedBackup } } as unknown as Parameters<typeof createVaultRuntime>[0]);
  const input = { type: 'VAULT_UNIFIED_BACKUP_CHECK' as const, token: 'synthetic-token' };
  for (const url of ['https://example.test/', 'chrome-extension://backup-test/popup.html'])
    await expect(runtime.handlers.VAULT_UNIFIED_BACKUP_CHECK(input, { id: 'backup-test', url }, false)).rejects.toThrow();
  expect(checkUnifiedBackup).not.toHaveBeenCalled();
  await expect(runtime.handlers.VAULT_UNIFIED_BACKUP_CHECK(input, { id: 'backup-test', url: 'chrome-extension://backup-test/index.html' }, false)).resolves.toBe(true);
});
