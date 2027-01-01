/** Only the trusted manager and its dedicated port hold connection settings.
 * Credentials and offers are never part of the saved device projection. */
export interface RtcSettings {
  mode: 'manual' | 'dav' | 'ws';
  endpoint: string; username: string; password: string; poll: number;
  stun: string; turn: string; turn_user: string; turn_password: string; relay_only: boolean;
}
export function manualRtc(): RtcSettings {
  return { mode: 'manual', endpoint: '', username: '', password: '', poll: 5,
    stun: '', turn: '', turn_user: '', turn_password: '', relay_only: false };
}
export interface RtcConnect {
  rtc: RtcSettings; peerId?: string; invitation?: string; continuous: boolean; confirmReceive: boolean;
  automatic?: boolean;
}
export interface RtcView {
  code?: string; digits?: string; answer?: boolean; ice?: boolean; idle?: boolean;
}
export function validRtcSettings(value: unknown): value is RtcSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const defaults = manualRtc();
  const rtc = value as RtcSettings;
  if (Object.keys(value).length !== Object.keys(defaults).length) return false;
  for (const key of Object.keys(defaults) as Array<keyof RtcSettings>) {
    const item = rtc[key];
    if (typeof item !== typeof defaults[key] || typeof item === 'string' && new TextEncoder().encode(item).length > 4096) return false;
  }
  if (!Number.isInteger(rtc.poll) || rtc.poll < 3 || rtc.poll > 60) return false;
  if (rtc.mode === 'manual') return !rtc.endpoint && !rtc.username && !rtc.password;
  if (rtc.mode !== 'dav' && rtc.mode !== 'ws') return false;
  try {
    const url = new URL(rtc.endpoint);
    return url.protocol === (rtc.mode === 'dav' ? 'https:' : 'wss:') && !url.username && !url.password
      && !/[?#]/.test(rtc.endpoint) && (rtc.mode === 'dav' || !rtc.username);
  } catch { return false; }
}
export function validRtcCode(value: unknown, kind: 'P' | 'T' | 'A', manual = true): value is string {
  if (typeof value !== 'string' || value.length > 32768 || !value.startsWith('MRTC1:' + kind + ':')) return false;
  if (/[^A-Za-z0-9_:-]/.test(value)) return false;
  const parts = value.split(':');
  const sealed = (s: string) => /^[A-Za-z0-9_-]+$/.test(s);
  if (kind !== 'P') return manual && parts.length === 3 && sealed(parts[2]);
  return parts.length === (manual ? 5 : 4) && /^\d{1,12}$/.test(parts[2]) && Number(parts[2]) >= Math.floor(Date.now() / 1000)
    && /^[A-Za-z0-9_-]{43}$/.test(parts[3]) && (!manual || sealed(parts[4]));
}
