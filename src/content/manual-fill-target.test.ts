import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureManualFillTarget } from './manual-fill-target';

let dom: JSDOM;
beforeEach(() => {
  dom = new JSDOM('<form id="one"><input id="user" autocomplete="username"><input id="pass" type="password" autocomplete="current-password"></form><form id="other"><input id="other-user" autocomplete="username"><input id="other-pass" type="password"></form>', { url: 'https://login.example.test/', pretendToBeVisual: true });
  vi.spyOn(dom.window.HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 200, height: 40 } as DOMRect);
  Object.defineProperty(dom.window.HTMLElement.prototype, 'checkVisibility', { configurable: true, value: () => true });
});
afterEach(() => { dom.window.close(); vi.restoreAllMocks(); vi.useRealTimers(); });
const input = (id: string) => dom.window.document.getElementById(id) as HTMLInputElement;

describe('retained field across a chooser window', () => {
  it('restores original form focus and fills it once only', async () => {
    input('user').focus();
    const target = captureManualFillTarget(input('user'), dom.window.document);
    input('user').blur();
    expect(await target.context()).toMatchObject({ role: 'username' });
    expect(target.apply({ username: 'alice', password: 'synthetic' })).toMatchObject({ ok: true, filledPassword: true });
    expect(input('user').value).toBe('alice');
    expect(input('pass').value).toBe('synthetic');
    expect(input('other-pass').value).toBe('');
    expect(target.apply({ password: 'second' }).ok).toBe(false);
  });
  it('tolerates a framework adding cosmetic blur classes', () => {
    input('user').focus();
    const target = captureManualFillTarget(input('user'), dom.window.document);
    input('user').className = 'touched'; input('pass').setAttribute('aria-invalid', 'false');
    expect(target.apply({ username: 'alice', password: 'synthetic' }).ok).toBe(true);
  });
  it.each(['replacement', 'password-replacement', 'form-action', 'form-method', 'value-edit', 'role', 'disabled', 'new-control', 'navigation', 'expired', 'focus-hijack'])('fails closed when %s changes', async variant => {
    const user = input('user'); user.focus();
    const target = captureManualFillTarget(user, dom.window.document);
    user.blur();
    if (variant === 'replacement') user.replaceWith(user.cloneNode());
    if (variant === 'password-replacement') input('pass').replaceWith(input('pass').cloneNode());
    if (variant === 'form-action') user.form!.action = 'https://other.example.test';
    if (variant === 'form-method') user.form!.method = 'post';
    if (variant === 'value-edit') user.value = 'changed';
    if (variant === 'role') user.autocomplete = 'one-time-code';
    if (variant === 'disabled') user.disabled = true;
    if (variant === 'new-control') user.form!.append(dom.window.document.createElement('input'));
    if (variant === 'navigation') dom.window.history.pushState({}, '', '/different');
    if (variant === 'expired') { vi.useFakeTimers(); vi.setSystemTime(Date.now() + 121_000); }
    if (variant === 'focus-hijack') user.addEventListener('focus', () => input('other-user').focus());
    expect(target.apply({ username: 'secret-user', password: 'secret' }).ok).toBe(false);
    expect(input('pass').value).toBe(''); expect(input('other-pass').value).toBe('');
  });
});
