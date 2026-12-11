import { captureCredentialInput } from './credential-capture';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { fillCredential, scanPage } from './dom';
import { fillWallet } from './wallet-dom';

function form(markup: string) {
  const dom = new JSDOM(markup, { url: 'https://checkout.example.test', pretendToBeVisual: true });
  const doc = dom.window.document;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
    const size = this.closest('[hidden]') ? 0 : 30;
    return { width: size, height: size, top: 0, left: 0, x: 0, y: 0, right: size, bottom: size, toJSON: () => ({}) };
  };
  return doc;
}
const inputs = (doc: Document) => [...doc.querySelectorAll('input')];
const values = (doc: Document) => inputs(doc).map(el => el.value);

describe('user-selected form fills', () => {
  it('splits an explicitly grouped code, leaving focus to the site', () => {
    const doc = form('<form><fieldset>' + '<input autocomplete="one-time-code" inputmode="numeric" maxlength="1">'.repeat(6) + '</fieldset></form>');
    const cells = inputs(doc), events: number[] = [];
    cells.forEach((cell, i) => cell.addEventListener('input', () => { events.push(i); cells[i + 1]?.focus(); }));
    cells[2].focus();
    expect(fillCredential({ totpCode: '246801' }, doc)).toMatchObject({ ok: true, filledTotp: true });
    expect(values(doc)).toEqual([...'246801']);
    expect(events).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('fills and saves the entire labelled password or offers no update when a cell is empty', () => {
    const doc = form('<form><input autocomplete=username><fieldset><legend>登录密码</legend>' + '<input type=password maxlength=1>'.repeat(8) + '</fieldset></form>');
    expect(fillCredential({username:'sample',password:'testtest'}, doc).filledPassword).toBe(true);
    expect(values(doc)).toEqual(['sample', ...'testtest']);
    const capture = () => captureCredentialInput(doc.forms[0], doc, doc.defaultView!.location);
    expect(capture()?.password).toBe('testtest');
    inputs(doc)[5].value = '';
    expect(capture()).toBeNull();
    doc.forms[0].id = 'registration';
    inputs(doc).forEach(el => { el.value = ''; });
    expect(fillCredential({ password: 'testtest' }, doc).filledPassword).toBeFalsy();
    expect(values(doc).every(v => v === '')).toBe(true);
  });
  it('refuses the whole credential when a short or incomplete password cannot hold it', () => {
    for (const group of ['<input type=password maxlength=3>', '<fieldset>' + '<input type=password maxlength=1 autocomplete=current-password>'.repeat(4) + '</fieldset>']) {
      const doc = form('<form><input autocomplete=username>' + group + '</form>');
      expect(fillCredential({ username: 'sample', password: 'sixsix' }, doc)).toMatchObject({ ok: false });
      expect(values(doc).every(v => v === '')).toBe(true);
    }
  });
  it('separates the login identifier from password and card autocomplete mistakes', () => {
    const doc = form('<form><label>Email<input type=text autocomplete=new-password></label><input type=password autocomplete=username></form><form><label>Phone<input type=text autocomplete=cc-number></label></form>');
    inputs(doc)[0].focus();
    expect(fillCredential({ username: 'sample', password: 'example' }, doc)).toMatchObject({ ok: true, filledUsername: true, filledPassword: true });
    expect(values(doc)).toEqual(['sample','example','']);
    inputs(doc)[2].focus();
    expect(fillWallet({ kind: 'card', fields: { cardNumber: '4242424242424242' } }, doc).ok).toBe(false);
    expect(inputs(doc)[2].value).toBe('');
  });
  it('leaves a human verification field empty while filling the actual login', () => {
    const doc = form('<form><input autocomplete=username><input type=password autocomplete=current-password><label>图片验证码<input type=password name=captcha autocomplete=one-time-code></label></form>');
    inputs(doc)[0].focus();
    expect(fillCredential({ username: 'example', password: 'sample', totpCode: '123456' }, doc)).toMatchObject({ ok: true, filledTotp: false });
    expect(values(doc)).toEqual(['example', 'sample', '']);
    inputs(doc)[1].value = '';
    inputs(doc)[2].value = 'manual';
    expect(captureCredentialInput(doc.forms[0], doc, doc.defaultView!.location)).toBeNull();
  });
  it('fills four card groups, reflects website spacing, and leaves an incomplete group alone', () => {
    const part = '<input type=tel autocomplete=cc-number maxlength=4>';
    const doc = form('<form>'+part.repeat(4)+'</form><form>'+part.repeat(3)+'</form>');
    inputs(doc)[2].focus();
    expect(fillWallet({ kind:'card',fields:{cardNumber:'1234567812345678'} }, doc).filledCount).toBe(4);
    expect(values(doc)).toEqual(['1234','5678','1234','5678','','','']);
    inputs(doc)[4].focus();
    expect(fillWallet({ kind:'card',fields:{cardNumber:'1234567812345678'} }, doc).ok).toBe(false);
  });
  it('selects birthday parts independently of their order and ignores invalid calendar dates', () => {
    const doc = form('<form>'+['day','year','month'].map((part,i)=>'<select autocomplete="bday-'+part+'"><option></option><option>'+['3','2000','12'][i]+'</option></select>').join('')+'</form>');
    expect(fillWallet({kind:'identity',fields:{birthDate:'2001-02-29'}},doc).ok).toBe(false);
    expect(fillWallet({kind:'identity',fields:{birthDate:'2000-12-03'}},doc).filledCount).toBe(3);
    expect([...doc.querySelectorAll('select')].map(el=>el.value)).toEqual(['3','2000','12']);
  });
  it('selects a unique country through the focused combobox and lets the site update its value', () => {
    const doc = form('<form><button type=button role=combobox aria-controls=countries aria-label=Country aria-expanded=false>Choose</button><ul role=listbox id=countries hidden><li role=option>Canada</li><li role=option>United States</li></ul><input type=hidden></form>');
    const combo = doc.querySelector('button')!, list = doc.querySelector('ul')!, options = [...doc.querySelectorAll('li')];
    combo.onclick = () => { combo.setAttribute('aria-expanded','true'); list.hidden=false; };
    const clicks: number[] = [];
    options.forEach((o,i) => o.onclick = () => { clicks.push(i); inputs(doc)[0].value = i===1?'US':'CA'; combo.textContent=o.textContent; list.hidden=true; combo.setAttribute('aria-expanded','false'); });
    combo.focus();
    expect(scanPage(doc,doc.defaultView!.location).walletKinds).toContain('billing-address');
    expect(fillWallet({kind:'billing-address',fields:{country:'US'}},doc).ok).toBe(true);
    expect(values(doc)).toEqual(['US']);
    expect(clicks).toEqual([1]);
    combo.textContent='Choose';
    inputs(doc)[0].value='';
    options[0].textContent='United States';
    expect(fillWallet({kind:'billing-address',fields:{country:'US'}},doc).ok).toBe(false);
    expect(clicks).toEqual([1]);
    expect(values(doc)).toEqual(['']);
  });
});
