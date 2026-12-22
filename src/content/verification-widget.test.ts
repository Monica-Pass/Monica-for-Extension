import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import { installCredentialCapture } from './content-lifecycle';
import { captureCredentialInput } from './credential-capture';
import { fillCredential, scanPage } from './dom';
import { createCurrentFieldContext } from './field-signature';
import { captureManualFillTarget } from './manual-fill-target';
import { isVerificationDocument } from './verification-widget';
import { fillWallet } from './wallet-dom';

function page(widget: string) {
  const dom = new JSDOM('<form>' + widget + '<input id="user" autocomplete="username"><input id="pass" type="password"></form>',
    { url: 'https://login.example.test', pretendToBeVisual: true });
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => new dom.window.DOMRect(0, 0, 200, 30);
  return dom.window.document;
}

describe('verification widgets sharing a login page', () => {
  it('matches the exact challenge host and reserved path only', () => {
    expect(isVerificationDocument('https://challenges.cloudflare.com/widget')).toBe(true);
    expect(isVerificationDocument('https://login.example.test/cdn-cgi/challenge-platform/test')).toBe(true);
    expect(isVerificationDocument('https://challenges.cloudflare.com.example.test/login')).toBe(false);
    expect(isVerificationDocument('https://login.example.test/?next=/cdn-cgi/challenge-platform/test')).toBe(false);
  });

  it('leaves verification fields alone during login, custom field, wallet and save operations', async () => {
    const doc = page('<div class="box cf-turnstile"><input type=email autocomplete=email><input type=password>' +
      '<input autocomplete=one-time-code><input name=tenant></div><textarea name=g-recaptcha-response></textarea>' +
      '<input id=h-captcha-response autocomplete=username><input name=cf-turnstile-response type=hidden>');
    const controls = [...doc.querySelectorAll('input,textarea')].slice(0, -2);
    const read = vi.fn(() => 'widget');
    for (const control of controls) Object.defineProperty(control, 'value', { get: read });
    const user = doc.querySelector<HTMLInputElement>('#user')!;
    user.focus();
    expect(scanPage(doc, doc.location)).toMatchObject({ hasPasswordField: true, hasTotpField: false, walletKinds: [] });
    expect(fillWallet({ kind: 'identity', fields: { email: 'test@example.test' } }, doc).ok).toBe(false);
    const picker = captureManualFillTarget(user, doc);
    expect(await picker.context()).toMatchObject({role: 'username'});
    expect(picker.apply({ username: 'sample', password: 'synthetic', totpCode: '123456',
      customFields: [{ name: 'tenant', value: 'test' }, { name: 'g-recaptcha-response', value: 'test' }] }))
      .toMatchObject({ ok: true, filledUsername: true, filledPassword: true, filledTotp: false, filledCustomFields: 0 });
    expect(captureCredentialInput(doc.forms[0], doc, doc.location)).toMatchObject({username: 'sample', password: 'synthetic'});
    expect(read).not.toHaveBeenCalled();
  });

  it('suspends fallback and pending picker delivery when verification takes focus, including open shadow roots', async () => {
    const doc = page('<div id=cf-chl-widget-demo></div><iframe src="https://challenges.cloudflare.com/widget"></iframe>');
    const shadow = doc.querySelector('div')!.attachShadow({mode: 'open'});
    shadow.innerHTML = '<input autocomplete=username>';
    const user = doc.querySelector<HTMLInputElement>('#user')!;
    for (const target of [shadow.querySelector('input')!, doc.querySelector('iframe')!]) {
      user.focus();
      const picker = captureManualFillTarget(user, doc);
      target.focus();
      expect(await createCurrentFieldContext(doc, doc.location)).toBeUndefined();
      expect(scanPage(doc, doc.location)).toMatchObject({ hasUsernameField: false, hasPasswordField: false });
      expect(fillCredential({password: 'synthetic', customFields: [{ name: 'user', value: 'test' }]}, doc).ok).toBe(false);
      expect(picker.apply({ username: 'sample' }).ok).toBe(false);
      expect(user.value).toBe('');
    }
    user.focus();
    expect(fillCredential({username: 'sample'}, doc).ok).toBe(true);
  });

  it('ignores widget clicks and submits, then captures a real login once', async () => {
    const doc = page('<div class=cf-turnstile><button type=button>Continue</button></div>');
    const onCandidate = vi.fn();
    const stop = installCredentialCapture({ rootDocument: doc, pageLocation: doc.location, onCandidate });
    const button = doc.querySelector('button')!;
    doc.querySelector<HTMLInputElement>('#pass')!.value = 'synthetic';
    button.click();
    await new Promise(resolve => doc.defaultView!.setTimeout(resolve, 5));
    doc.forms[0].dispatchEvent(new doc.defaultView!.SubmitEvent('submit', {submitter: button}));
    expect(onCandidate).not.toHaveBeenCalled();
    doc.forms[0].dispatchEvent(new doc.defaultView!.SubmitEvent('submit'));
    expect(onCandidate).toHaveBeenCalledTimes(1);
    stop();
  });

  it('rechecks widget membership between synchronous input handlers', () => {
    const doc = page('<div></div>');
    const password = doc.querySelector<HTMLInputElement>('#pass')!;
    doc.querySelector('#user')!.addEventListener('input', () => { password.name = 'cf-turnstile-response'; });
    expect(fillCredential({ username: 'sample', password: 'synthetic' }, doc).ok).toBe(false);
    expect(password.value).toBe('');
  });
});
