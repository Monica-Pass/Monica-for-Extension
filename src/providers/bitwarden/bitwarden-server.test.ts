import { describe, expect, it } from 'vitest';
import { bitwardenWebVaultLinks } from './bitwarden-server';

describe('Web vault account links', () => {
  it.each([
    ['https://vault.bitwarden.com/', 'https://vault.bitwarden.com'],
    ['https://vault.bitwarden.eu/identity', 'https://vault.bitwarden.eu'],
    ['https://bw.example.test:8443/my/Vault/api/', 'https://bw.example.test:8443/my/Vault'],
    ['http://[::1]:8000/vault/', 'http://[::1]:8000/vault']
  ])('keeps the selected server and path for %s', (server, base) => {
    expect(bitwardenWebVaultLinks(server)).toEqual({
      register: `${base}/#/register`,
      password: `${base}/#/settings/security/password`,
      kdf: `${base}/#/settings/security/security-keys`
    });
  });

  it.each([undefined, false, '', ' ', 'https://', 'http://bw.example.test', 'javascript:void(0)',
    'https://user:pass@bw.example.test', 'https://bw.example.test/?query', 'https://bw.example.test/#fragment',
    'https://vault.bitwarden.eu:8443', 'https:///bw.example.test', 'https://bw.example.test\\other',
    'https://vault.bitwarden.eu/other', 'https://@bw.example.test'
  ])('does not link an invalid or ambiguous server %s', server => {
    expect(bitwardenWebVaultLinks(server)).toBeUndefined();
  });
});
