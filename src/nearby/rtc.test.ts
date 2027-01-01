import { expect, it, vi } from 'vitest';
import { readNearbyManagerRequest } from './manager-contract';
import { NearbyNativeTransport } from './native-transport';
import { manualRtc, validRtcCode, validRtcSettings } from './rtc';

it('bounds RTC offers independently from legacy invitations and rejects expired or mismatched codes', () => {
  const expiry = Math.floor(Date.now() / 1000) + 180;
  const invite = 'MRTC1:P:' + expiry + ':' + 'a'.repeat(43);
  const long = (invite + ':').padEnd(32768, 'b');
  const command = { id: 1, type: 'rtc-connect', rtc: manualRtc(), continuous: false, confirmReceive: false, invitation: long };
  expect(validRtcCode(long, 'P')).toBe(true);
  expect(validRtcCode(long + 'a', 'P')).toBe(false);
  expect(validRtcCode(long.replace(String(expiry), '1'), 'P')).toBe(false);
  expect(validRtcCode(invite, 'P', false)).toBe(true);
  expect(validRtcCode(invite, 'P')).toBe(false);
  expect(validRtcCode('MRTC1:A:123é', 'A')).toBe(false);
  expect(readNearbyManagerRequest(command).type).toBe('rtc-connect');
  for (const invalid of [{ ...command, peerId: 'other' }, { ...command, handle: 'injected' },
    { ...command, rtc: { ...manualRtc(), unknown: true } }, { id: 1, type: 'pair', invitation: long }]) {
    expect(() => readNearbyManagerRequest(invalid)).toThrow();
  }
});

it('requires a secure endpoint and excludes signaling credentials from diagnostics', () => {
  const rtc = { ...manualRtc(), mode: 'dav', endpoint: 'https://example.test/dir' };
  expect(validRtcSettings(rtc)).toBe(true);
  for (const endpoint of ['http://example.test', 'https://user@example.test', 'https://example.test/?x', 'https://example.test/#y']) {
    expect(validRtcSettings({ ...rtc, endpoint })).toBe(false);
  }
  expect(() => readNearbyManagerRequest({ type: 'rtc-ice', id: 1, rtc })).toThrow();
});

it('old helpers can handle LAN but never receive RTC settings', async () => {
  const request = vi.fn(async (method: string) => method === 'host.hello' ? { nearbyTransportVersion: 2 } : { json: '{}' });
  const transport = new NearbyNativeTransport({ request, close: vi.fn() });
  await transport.call('resume_prune');
  await expect(transport.call('rtc_validate', { rtc: manualRtc() })).rejects.toMatchObject({ code: 'host-update-required' });
  expect(request).toHaveBeenCalledTimes(2);
});
