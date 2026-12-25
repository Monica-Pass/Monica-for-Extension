import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { fillCredential, scanPage } from "./dom";

function page(html: string) {
  const dom = new JSDOM(html, { url: "https://accounts.example.com/login", pretendToBeVisual: true });
  return dom;
}

function show(input: HTMLInputElement): HTMLInputElement {
  input.getBoundingClientRect = () => ({ x: 0, y: 0, width: 240, height: 44, top: 0, right: 240, bottom: 44, left: 0, toJSON: () => ({}) });
  return input;
}

function showLightInputs(dom: JSDOM): void {
  for (const input of Array.from(dom.window.document.querySelectorAll<HTMLInputElement>("input"))) show(input);
}

describe("content autofill DOM engine", () => {
  it("does not fill a detached password or report success after synchronous field replacement", () => {
    const dom = page('<form><input id="username" autocomplete="username"><input id="password" type="password" autocomplete="current-password"></form>');
    showLightInputs(dom);
    const oldPassword = dom.window.document.querySelector<HTMLInputElement>('#password')!;
    dom.window.document.querySelector('#username')!.addEventListener('input', () => {
      const replacement = show(oldPassword.cloneNode() as HTMLInputElement);
      oldPassword.replaceWith(replacement);
    }, { once: true });
    const result = fillCredential({ username: 'synthetic', password: 'synthetic-secret' }, dom.window.document);
    expect(result).toMatchObject({ ok: false, filledPassword: false });
    expect(oldPassword.value).toBe('');
    expect(dom.window.document.querySelector<HTMLInputElement>('#password')!.value).toBe('');
    expect(fillCredential({ username: 'synthetic', password: 'synthetic-secret' }, dom.window.document)).toMatchObject({ ok: true, filledPassword: true });
  });

  it("does not treat protected internal content carriers as website custom fields", () => {
    const internal = 'monica.content.block.11111111-1111-4111-8111-111111111111.0000';
    const dom = page(`<form><input autocomplete="username"><input type="password"><input name="tenant"><input name="${internal}"><input name="monica_gpg_private"></form>`);
    showLightInputs(dom);
    const result = fillCredential({ username: 'synthetic', password: 'synthetic-secret', customFields: [{name:'tenant', value:'team'}, {name:internal,value:'SYNTHETIC INTERNAL KEY'}, {name:'monica_gpg_private',value:'SYNTHETIC PRIVATE KEY'}] }, dom.window.document);
    expect(result).toMatchObject({ ok: true, filledCustomFields: 1 });
    expect(dom.window.document.querySelector<HTMLInputElement>('[name="tenant"]')!.value).toBe('team');
    expect(dom.window.document.querySelector<HTMLInputElement>(`[name="${internal}"]`)!.value).toBe('');
    expect(dom.window.document.querySelector<HTMLInputElement>('[name="monica_gpg_private"]')!.value).toBe('');
  });

  it.each(['readOnly', 'action', 'type'] as const)("stops when a username handler changes the remaining field's %s", mutation => {
    const dom = page('<form><input id="username" autocomplete="username"><input id="password" type="password" autocomplete="current-password"></form>');
    showLightInputs(dom);
    const target = dom.window.document.querySelector<HTMLInputElement>('#password')!;
    dom.window.document.querySelector('#username')!.addEventListener('input', () => {
      if (mutation === 'readOnly') target.readOnly = true;
      if (mutation === 'action') target.form!.action = '/changed-submit';
      if (mutation === 'type') target.type = 'text';
    });
    expect(fillCredential({ username: 'synthetic', password: 'synthetic-secret' }, dom.window.document)).toMatchObject({ ok: false, filledPassword: false });
    expect(target.value).toBe('');
  });

  it("scans a login form", () => {
    const dom = page('<form><input type="email"><input type="password"></form>');
    showLightInputs(dom);
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ host: "accounts.example.com", hasUsernameField: true, hasPasswordField: true });
  });

  it("fills only after an explicit invocation", () => {
    const dom = page('<form><input id="username" autocomplete="username"><input id="password" type="password"></form>');
    showLightInputs(dom);
    const username = dom.window.document.querySelector<HTMLInputElement>("#username")!;
    const password = dom.window.document.querySelector<HTMLInputElement>("#password")!;
    expect([username.value, password.value]).toEqual(["", ""]);
    expect(fillCredential({ username: "joy@example.com", password: "correct horse" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: true, filledPassword: true });
    expect([username.value, password.value]).toEqual(["joy@example.com", "correct horse"]);
  });

  it("uses a lone unlabeled text field before a password as the username", () => {
    const dom = page('<form><input id="username"><input id="password" type="password"></form>');
    showLightInputs(dom);
    expect(fillCredential({ username: "joy", password: "secret" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: true, filledPassword: true });
    expect(dom.window.document.querySelector<HTMLInputElement>("#username")!.value).toBe("joy");
  });

  it("does not let an unrelated text field steal an explicitly identified username", () => {
    const dom = page('<form><label>Tenant<input id="tenant"></label><input id="username" autocomplete="username"><input id="password" type="password"></form>');
    showLightInputs(dom);
    expect(fillCredential({ username: "joy", password: "secret" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: true, filledPassword: true });
    expect(dom.window.document.querySelector<HTMLInputElement>("#tenant")!.value).toBe("");
    expect(dom.window.document.querySelector<HTMLInputElement>("#username")!.value).toBe("joy");
  });

  it("fills the login form that currently owns keyboard focus", () => {
    const dom = page(`
      <form id="first"><input autocomplete="username"><input type="password"></form>
      <form id="second"><input id="second-user" autocomplete="username"><input id="second-password" type="password"></form>
    `);
    showLightInputs(dom);
    const focused = dom.window.document.querySelector<HTMLInputElement>("#second-user")!;
    focused.focus();

    expect(fillCredential({ username: "focused-user", password: "focused-secret" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: true, filledPassword: true });
    expect(Array.from(dom.window.document.querySelectorAll<HTMLInputElement>("#first input")).map((input) => input.value)).toEqual(["", ""]);
    expect(focused.value).toBe("focused-user");
    expect(dom.window.document.querySelector<HTMLInputElement>("#second-password")!.value).toBe("focused-secret");
  });

  it("keeps focused-form targeting inside an open shadow root", () => {
    const dom = page('<form id="light"><input autocomplete="username"><input type="password"></form><div id="host"></div>');
    showLightInputs(dom);
    const shadow = dom.window.document.querySelector("#host")!.attachShadow({ mode: "open" });
    shadow.innerHTML = '<form><input id="shadow-user" autocomplete="username"><input id="shadow-password" type="password"></form>';
    const username = show(shadow.querySelector<HTMLInputElement>("#shadow-user")!);
    const password = show(shadow.querySelector<HTMLInputElement>("#shadow-password")!);
    username.focus();

    expect(fillCredential({ username: "shadow-focused", password: "shadow-secret" }, dom.window.document)).toMatchObject({ ok: true });
    expect([username.value, password.value]).toEqual(["shadow-focused", "shadow-secret"]);
    expect(Array.from(dom.window.document.querySelectorAll<HTMLInputElement>("#light input")).map((input) => input.value)).toEqual(["", ""]);
  });

  it("never writes a real password into a masked one-time-code field", () => {
    const dom = page('<form><input id="otp" type="password" autocomplete="one-time-code"></form>');
    const otp = show(dom.window.document.querySelector<HTMLInputElement>("#otp")!);
    const observed: string[] = [];
    otp.addEventListener("input", () => observed.push(otp.value));

    expect(fillCredential({ password: "must-not-leak", totpCode: "123456" }, dom.window.document)).toMatchObject({ ok: true, filledPassword: false, filledTotp: true });
    expect(observed).toEqual(["123456"]);
  });

  it("separates a masked verification code from an unannotated current password", () => {
    const dom = page('<form><input id="password" type="password" name="password"><input id="otp" type="password" name="verification_code" inputmode="numeric" maxlength="6"></form>');
    showLightInputs(dom);
    expect(fillCredential({ password: "must-stay-in-password", totpCode: "654321" }, dom.window.document)).toMatchObject({ ok: true, filledPassword: true, filledTotp: true });
    expect(dom.window.document.querySelector<HTMLInputElement>("#password")!.value).toBe("must-stay-in-password");
    expect(dom.window.document.querySelector<HTMLInputElement>("#otp")!.value).toBe("654321");
  });

  it("does not fill existing secrets into new-password fields", () => {
    const dom = page('<form><input autocomplete="username"><input id="new" type="password" autocomplete="new-password"><input id="confirm" type="password" autocomplete="new-password"></form>');
    showLightInputs(dom);
    expect(fillCredential({ username: "joy", password: "existing-secret" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: true, filledPassword: false });
    expect(dom.window.document.querySelector<HTMLInputElement>("#new")!.value).toBe("");
    expect(dom.window.document.querySelector<HTMLInputElement>("#confirm")!.value).toBe("");
  });

  it("fills only current-password on mixed password-change forms", () => {
    const dom = page('<form><input autocomplete="username"><input id="current" type="password" autocomplete="current-password"><input id="new" type="password" autocomplete="new-password"><input id="confirm" type="password" autocomplete="new-password"></form>');
    showLightInputs(dom);
    expect(fillCredential({ username: "joy", password: "existing-secret" }, dom.window.document)).toMatchObject({ ok: true, filledPassword: true });
    expect(dom.window.document.querySelector<HTMLInputElement>("#current")!.value).toBe("existing-secret");
    expect(dom.window.document.querySelector<HTMLInputElement>("#new")!.value).toBe("");
    expect(dom.window.document.querySelector<HTMLInputElement>("#confirm")!.value).toBe("");
  });

  it("returns a recoverable error without a password field", () => {
    const dom = page('<form><input type="search"></form>');
    showLightInputs(dom);
    expect(fillCredential({ username: "joy@example.com", password: "secret" }, dom.window.document)).toMatchObject({ ok: false });
  });

  it("fills a one-time-code step without requiring a password field", () => {
    const dom = page('<form><input id="otp" autocomplete="one-time-code" inputmode="numeric"></form>');
    showLightInputs(dom);
    const otp = dom.window.document.querySelector<HTMLInputElement>("#otp")!;
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasPasswordField: false, hasTotpField: true });
    expect(fillCredential({ totpCode: "123456" }, dom.window.document)).toMatchObject({ ok: true, filledTotp: true, filledPassword: false });
    expect(otp.value).toBe("123456");
  });

  it("fills custom fields only when their explicit labels match", () => {
    const dom = page('<form><label>用户名<input autocomplete="username"></label><label>租户 ID<input id="tenant"></label><label>无关字段<input id="other"></label></form>');
    showLightInputs(dom);
    const result = fillCredential({ username: "joy", customFields: [{ name: "租户 ID", value: "monica-cn" }, { name: "不存在", value: "must-not-fill" }] }, dom.window.document);
    expect(result).toMatchObject({ ok: true, filledUsername: true, filledCustomFields: 1 });
    expect(dom.window.document.querySelector<HTMLInputElement>("#tenant")!.value).toBe("monica-cn");
    expect(dom.window.document.querySelector<HTMLInputElement>("#other")!.value).toBe("");
  });

  it("recognizes phone-number usernames and explicit 2FA labels", () => {
    const dom = page('<form><label>手机号码<input type="tel"></label><label>2FA 验证码<input aria-label="2FA code"></label></form>');
    showLightInputs(dom);
    const inputs = dom.window.document.querySelectorAll<HTMLInputElement>("input");
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasUsernameField: true, hasTotpField: true });
    expect(fillCredential({ username: "13800000000", totpCode: "654321" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: true, filledTotp: true });
    expect(Array.from(inputs).map((input) => input.value)).toEqual(["13800000000", "654321"]);
  });

  it("does not treat a generic code field as TOTP", () => {
    const dom = page('<form><label>验证码<input name="code"></label></form>');
    showLightInputs(dom);
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasTotpField: false });
    expect(fillCredential({ totpCode: "123456" }, dom.window.document)).toMatchObject({ ok: false });
  });

  it("does not treat a generic code field before a password as the username", () => {
    const dom = page('<form><input id="code" name="code"><input id="password" type="password"></form>');
    showLightInputs(dom);
    expect(fillCredential({ username: "must-not-fill", password: "secret" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: false, filledPassword: true });
    expect(dom.window.document.querySelector<HTMLInputElement>("#code")!.value).toBe("");
  });

  it("rescans late SPA fields and fills username and password steps independently", () => {
    const dom = page('<main id="app"></main>');
    const app = dom.window.document.querySelector("#app")!;
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasUsernameField: false, hasPasswordField: false });

    app.innerHTML = '<form><input id="username" autocomplete="username"></form>';
    const username = show(dom.window.document.querySelector<HTMLInputElement>("#username")!);
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasUsernameField: true, hasPasswordField: false });
    expect(fillCredential({ username: "spa-user" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: true, filledPassword: false });
    expect(username.value).toBe("spa-user");

    app.innerHTML = '<form><input id="password" type="password" autocomplete="current-password"></form>';
    const password = show(dom.window.document.querySelector<HTMLInputElement>("#password")!);
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasUsernameField: false, hasPasswordField: true });
    expect(fillCredential({ password: "spa-secret" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: false, filledPassword: true });
    expect(password.value).toBe("spa-secret");
  });

  it("discovers and fills login fields in nested open shadow roots", () => {
    const dom = page('<div id="outer"></div>');
    const outer = dom.window.document.querySelector("#outer")!.attachShadow({ mode: "open" });
    const innerHost = dom.window.document.createElement("div");
    outer.append(innerHost);
    const inner = innerHost.attachShadow({ mode: "open" });
    inner.innerHTML = '<form><input id="username" autocomplete="username"><input id="password" type="password"><input id="otp" autocomplete="one-time-code"></form>';
    const username = show(inner.querySelector<HTMLInputElement>("#username")!);
    const password = show(inner.querySelector<HTMLInputElement>("#password")!);
    const otp = show(inner.querySelector<HTMLInputElement>("#otp")!);

    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasUsernameField: true, hasPasswordField: true, hasTotpField: true });
    expect(fillCredential({ username: "shadow-user", password: "shadow-secret", totpCode: "123456" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: true, filledPassword: true, filledTotp: true });
    expect([username.value, password.value, otp.value]).toEqual(["shadow-user", "shadow-secret", "123456"]);
  });

  it("fills a login form that only links to register and forgot-password", () => {
    const dom = new JSDOM(`<form>
      <label>Email or Username <input id="user_login" autocomplete="email"></label>
      <input id="password" type="password" name="user[password]">
      <a href="/password/new">Forgot your Password?</a>
      <input type="submit" value="Log in">
      <p>Need an account? <a href="/register">Register here</a></p>
    </form>`, { url: "https://users.nexusmods.com/auth/sign_in", pretendToBeVisual: true });
    showLightInputs(dom);
    expect(fillCredential({ username: "joy@example.com", password: "existing-secret" }, dom.window.document))
      .toMatchObject({ ok: true, filledUsername: true, filledPassword: true });
    expect(dom.window.document.querySelector<HTMLInputElement>("#user_login")!.value).toBe("joy@example.com");
    expect(dom.window.document.querySelector<HTMLInputElement>("#password")!.value).toBe("existing-secret");
  });

  it("still skips an unannotated password on a reset-password path", () => {
    const dom = new JSDOM('<form id="reset-password"><input id="password" type="password"></form>', {
      url: "https://example.test/reset-password", pretendToBeVisual: true
    });
    showLightInputs(dom);
    expect(fillCredential({ password: "existing-secret" }, dom.window.document)).toMatchObject({ ok: false });
    expect(dom.window.document.querySelector<HTMLInputElement>("#password")!.value).toBe("");
  });

  it("does not claim access to a closed shadow root", () => {
    const dom = page('<div id="closed-host"></div>');
    const closed = dom.window.document.querySelector("#closed-host")!.attachShadow({ mode: "closed" });
    closed.innerHTML = '<input id="password" type="password">';
    show(closed.querySelector<HTMLInputElement>("#password")!);

    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasUsernameField: false, hasPasswordField: false, hasTotpField: false });
    expect(fillCredential({ password: "must-not-cross-boundary" }, dom.window.document)).toMatchObject({ ok: false });
    expect(closed.querySelector<HTMLInputElement>("#password")!.value).toBe("");
  });

  it.each([
    ["app_totp without one-time-code", '<form><input id="app_totp" name="app_totp" type="text" inputmode="numeric" autocomplete="off" maxlength="6"></form>'],
    ["hyphenated sms-otp", '<form><input id="sms-otp" name="sms-otp" type="text"></form>'],
    ["prefixed login_2fa", '<form><input id="login_2fa" name="login_2fa" type="text"></form>'],
    ["camelCase twoFactorCode", '<form><input id="twoFactorCode" type="text"></form>'],
    ["Chinese one-time code label", '<form><label>一次性验证码<input id="verify-input" type="text"></label></form>']
  ])("recognizes tokenized and compound OTP fields (%s)", (_, markup) => {
    const dom = page(markup);
    showLightInputs(dom);
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasPasswordField: false, hasTotpField: true });
    expect(fillCredential({ totpCode: "246810" }, dom.window.document)).toMatchObject({ ok: true, filledTotp: true, filledPassword: false });
    expect(dom.window.document.querySelector<HTMLInputElement>("input")!.value).toBe("246810");
  });

  it("keeps a masked app_totp field separate from the current password", () => {
    const dom = page('<form><input id="password" type="password" name="password"><input id="app_totp" type="password" name="app_totp" autocomplete="off"></form>');
    showLightInputs(dom);
    expect(fillCredential({ password: "must-stay-in-password", totpCode: "135790" }, dom.window.document))
      .toMatchObject({ ok: true, filledPassword: true, filledTotp: true });
    expect(dom.window.document.querySelector<HTMLInputElement>("#password")!.value).toBe("must-stay-in-password");
    expect(dom.window.document.querySelector<HTMLInputElement>("#app_totp")!.value).toBe("135790");
  });

  it.each(['otp', 'backup_totp', 'totp_secret'])("skips masked %s controls with conflicting password autocomplete", id => {
    const dom = page('<form><input type="password" autocomplete="current-password" id="' + id + '"></form>');
    showLightInputs(dom);
    expect(fillCredential({ password: "current", totpCode: "135790" }, dom.window.document)).toMatchObject({ ok: false });
    expect(dom.window.document.querySelector('input')!.value).toBe('');
  });

  it("keeps a masked backup code out of current-password detection", () => {
    const dom = page('<form><input id="password" type="password"><input id="backup_totp" type="password"></form>');
    showLightInputs(dom);
    expect(fillCredential({ password: "current", totpCode: "135790" }, dom.window.document))
      .toMatchObject({ ok: true, filledPassword: true, filledTotp: false });
    expect(dom.window.document.querySelector<HTMLInputElement>("#password")!.value).toBe("current");
    expect(dom.window.document.querySelector<HTMLInputElement>("#backup_totp")!.value).toBe("");
  });

  it.each([
    ["recovery code with one-time-code", '<form><input id="recovery_code" name="recovery_code" autocomplete="one-time-code"></form>'],
    ["backup totp field", '<form><input id="backup_totp" name="backup_totp"></form>'],
    ["Chinese backup code label", '<form><label>备用码<input id="code" autocomplete="one-time-code"></label></form>'],
    ["TOTP setup secret field", '<form><input id="totp_secret" name="totp_secret"></form>'],
    ["OTP URI setup field", '<form><input id="otp_uri" name="otp_uri"></form>'],
    ["username with OTP example", '<form><input autocomplete="username" placeholder="OTP"></form>'],
    ["email with OTP label", '<form><input type="email" aria-label="OTP"></form>'],
    ["substring collision hotspot", '<form><input id="hotspot" name="hotspot"></form>'],
    ["substring collision notepad", '<form><input id="notepad" name="notepad"></form>']
  ])("does not misclassify excluded or colliding fields as TOTP (%s)", (_, markup) => {
    const dom = page(markup);
    showLightInputs(dom);
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasTotpField: false });
    expect(fillCredential({ totpCode: "123456" }, dom.window.document)).toMatchObject({ ok: false });
  });

  it("still treats recovery_email inputs as username fields", () => {
    const dom = page('<form><input type="email" id="recovery_email" name="recovery_email"></form>');
    showLightInputs(dom);
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasUsernameField: true, hasTotpField: false });
    expect(fillCredential({ username: "alice@example.test" }, dom.window.document)).toMatchObject({ ok: true, filledUsername: true });
  });

  it("never lets an OTP-like placeholder hijack a username or password field", () => {
    const dom = page('<form><label for="username">用户名</label><input id="username" name="username" type="text" autocomplete="username" placeholder="totp-demo"><input id="password" name="password" type="password" placeholder="Enter your secret"></form>');
    showLightInputs(dom);
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasUsernameField: true, hasPasswordField: true, hasTotpField: false });
    expect(fillCredential({ username: "totp-demo", password: "demo-password", totpCode: "267376" }, dom.window.document))
      .toMatchObject({ ok: true, filledUsername: true, filledPassword: true, filledTotp: false });
    expect(dom.window.document.querySelector<HTMLInputElement>("#username")!.value).toBe("totp-demo");
    expect(dom.window.document.querySelector<HTMLInputElement>("#password")!.value).toBe("demo-password");
  });

  it("ignores OTP tokens in an unannotated username placeholder", () => {
    const dom = page('<form><input id="account" type="text" placeholder="OTP"><input id="password" type="password"></form>');
    showLightInputs(dom);
    expect(scanPage(dom.window.document, dom.window.location)).toMatchObject({ hasUsernameField: true, hasPasswordField: true, hasTotpField: false });
    expect(fillCredential({ username: "totp-demo", password: "demo-password", totpCode: "267376" }, dom.window.document))
      .toMatchObject({ ok: true, filledUsername: true, filledPassword: true, filledTotp: false });
    expect(dom.window.document.querySelector<HTMLInputElement>("#account")!.value).toBe("totp-demo");
  });
});
