import { afterEach, expect, it, vi } from 'vitest';
import { extensionContextUnavailable, isInvalidatedExtensionError, passkeyFailureGuidance } from './diagnostics';

afterEach(() => vi.unstubAllGlobals());
it('distinguishes context invalidation from a temporary transport failure', () => {
  vi.stubGlobal('chrome', { runtime: { id: 'live' } });
  expect(extensionContextUnavailable()).toBe(false);
  expect(isInvalidatedExtensionError(new Error('Message port closed'))).toBe(false);
  expect(isInvalidatedExtensionError(new Error('Extension context invalidated.'))).toBe(true);
  vi.stubGlobal('chrome', { runtime: {} });
  expect(extensionContextUnavailable()).toBe(true);
});
it('uses static advice, preserves unknown commits and never echoes unknown error text', () => {
  expect(passkeyFailureGuidance('PASSKEY_COMMIT_UNKNOWN')).toContain('不要删除记录或重复注册');
  expect(passkeyFailureGuidance('PASSKEY_EXCLUDED')).toContain('已有 Passkey');
  expect(passkeyFailureGuidance('VAULT_LOCKED')).toContain('已解锁');
  expect(passkeyFailureGuidance('secret-challenge')).not.toContain('secret-challenge');
});
