import { labelledSegmentKind } from './segmented-fields';
import { elementByIdInRoot } from "./composed-dom";
import { isVerificationWidget } from './verification-widget';

export type LoginFieldRole = "username" | "current-password" | "new-password" | "totp" | "other";
export type AutofillFormControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const OTP_HINT = /^(totp|otp|2fa|twofa|mfa)(code|token|input|field|password)?$|^(code|token)(totp|otp|2fa|twofa|mfa)$|^(verification|verify|sms|auth|authentication|login)(code|token)$|^(动态|短信|登录|身份)验证码$/;
const AMBIGUOUS_CODE_HINT = /^(code|token|pin|securitycode|securitytoken|验证码|安全码|校验码)$/;
const OTP_TOKEN = /^(totp|otp|2fa|twofa|mfa|otc)$/;
const OTP_COMPOUND_HINT = /(onetimecode|onetimepassword|twofactorcode|authenticatorcode|一次性验证码|两步验证码|双重验证码)/;
const RECOVERY_TOKEN = /^(recovery|backup)$/;
const RECOVERY_SIGNAL_TOKEN = /^(totp|otp|2fa|twofa|mfa|otc|code|token|pin)$/;
const RECOVERY_EXCLUDE_HINT = /(recoverycode|recoverytoken|backupcode|backuptoken|recoverykey|backupkey|恢复码|备用码|应急码)/;
const OTP_SETUP_SECRET_TOKEN = /^(secret|seed|uri|key)$/;
const OTP_SETUP_EXCLUDE_HINT = /(totpsecret|otpsecret|otpuri|totpseed|otpseed|验证器密钥|动态码密钥)/;
const USERNAME_AUTOCOMPLETE = new Set(["username", "email", "tel"]);
const NEW_PASSWORD_HINT = /(newpassword|confirmpassword|passwordconfirmation|createpassword|setpassword|新密码|确认密码|重复密码)/;
const NEW_PASSWORD_SCOPE = /(signup|sign-up|register|registration|createaccount|resetpassword|forgotpassword|changepassword|注册|创建账户|重置密码|修改密码|设置密码)/;

export function loginFieldRole(input: HTMLInputElement, fallbackRoot: ParentNode = input.ownerDocument, mode: 'fill' | 'policy-v1' = 'fill'): LoginFieldRole {
  if (!['text', 'search', 'email', 'tel', 'url', 'number', 'password'].includes(input.type)) return 'other';
  if (mode === 'fill' && isVerificationWidget(input)) return 'other';
  const autocomplete = autocompleteTokens(input);
  const structuralHints = structuralInputHints(input);
  const hints = inputHints(input, structuralHints);
  if (mode === 'fill' && hints.some(hint => /captcha|图形验证码|图片验证码|人机验证/.test(hint))) return 'other';
  const codeRole = codeFieldRole(input, mode, autocomplete, structuralHints, hints);
  if (codeRole) return codeRole;
  if (mode === 'fill') {
    const segmented = labelledSegmentKind(input);
    // A mistyped hint must not send a secret to a visible email or telephone field.
    if ((input.type === 'email' || input.type === 'text' && hints.some(hint => /^(username|email|emailaddress|phone|mobile|登录名|用户名|邮箱|电子邮箱|账号|手机号)$/.test(hint)))
        && autocomplete.some(token => token === 'new-password' || token === 'current-password')) return 'username';
    if (autocomplete.some(token => token.startsWith('cc-') || token.startsWith('address-') || token.startsWith('bday') || token === 'postal-code')) return 'other';
    if (segmented === 'password' && !autocomplete.includes('new-password') && !hints.some(hint => NEW_PASSWORD_HINT.test(hint))
        && !registrationContext(loginFieldScope(input, fallbackRoot))) return 'current-password';
  }
  if (autocomplete.includes('new-password')) return 'new-password';
  if (autocomplete.includes('current-password') && (input.type === 'password' || mode === 'policy-v1')) return 'current-password';
  if (input.type === "password") {
    if (hints.some((hint) => NEW_PASSWORD_HINT.test(hint)) || likelyNewPasswordScope(loginFieldScope(input, fallbackRoot), mode)) return "new-password";
    return "current-password";
  }
  if (autocomplete.some((token) => token === "username" || token === "email" || token === "tel")) return "username";
  if (input.type === "email" || input.type === "tel") return "username";
  if ((input.type === "text" || input.type === "search") && hints.some((hint) => /(user|login|email|phone|mobile|account|用户名|邮箱|手机|账号)/.test(hint))) return "username";
  if (hints.some((hint) => /(username|loginname|email|emailaddress|phone|phonenumber|mobile|accountname|用户名|邮箱|手机号|账号)/.test(hint))) return "username";
  if (input.type === "text" && isOnlyTextCandidateBeforePassword(input, fallbackRoot, mode)) return "username";
  return "other";
}

export function loginFieldScope(input: AutofillFormControl, fallbackRoot: ParentNode = input.ownerDocument): ParentNode {
  if (input.form) return input.form;
  const semantic = input.closest<HTMLElement>('[role="form"],dialog,[aria-modal="true"]');
  if (semantic) return semantic;
  let current = input.parentElement;
  while (current && current !== input.ownerDocument.body) {
    if (current.querySelector('button[type="submit"],input[type="submit"]') && current.querySelector('input[type="password"]')) return current;
    current = current.parentElement;
  }
  return input.getRootNode() as ParentNode || fallbackRoot;
}

function structuralInputHints(input: AutofillFormControl): string[] {
  const labelledBy = (input.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean)
    .map((id) => elementByIdInRoot(input, id)?.textContent);
  return [input.id, input.name, input.getAttribute("aria-label"), ...labelledBy, ...Array.from(input.labels || []).map((label) => label.textContent)]
    .filter((value): value is string => Boolean(value));
}

export function inputHints(input: AutofillFormControl, structuralHints = structuralInputHints(input)): string[] {
  return [...structuralHints, input.getAttribute("placeholder") || ""]
    .map((value) => normalizeHint(value))
    .filter(Boolean);
}

function hintTokens(value: string): string[] {
  return value
    .replace(/([\p{Ll}])([\p{Lu}])/gu, "$1 $2")
    .replace(/([\p{Lu}]+)([\p{Lu}][\p{Ll}])/gu, "$1 $2")
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export function normalizeHint(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function autocompleteTokens(input: HTMLInputElement): string[] {
  return input.autocomplete.toLocaleLowerCase().split(/\s+/).filter(Boolean);
}

function likelyNewPasswordScope(root: ParentNode, mode: 'fill' | 'policy-v1'): boolean {
  const passwords = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="password"]'))
    .filter((input) => (mode === 'policy-v1' || !isVerificationWidget(input)) && !codeFieldRole(input, mode));
  const hasCurrent = passwords.some((input) => autocompleteTokens(input).includes("current-password"));
  if (passwords.length >= 2 && !hasCurrent) return true;
  return registrationContext(root);
}

function registrationContext(root: ParentNode): boolean {
  const ownerDocument = "defaultView" in root ? root as Document : root.ownerDocument;
  const view = ownerDocument?.defaultView;
  const element = view && root instanceof view.Element ? root : undefined;
  const documentPath = ownerDocument?.location?.pathname || "";
  const semantics = [documentPath, element?.id, element?.getAttribute("name"), element?.getAttribute("action"), element?.getAttribute("aria-label")]
    .filter(Boolean).join(" ").toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return NEW_PASSWORD_SCOPE.test(semantics);
}

function isOnlyTextCandidateBeforePassword(input: HTMLInputElement, fallbackRoot: ParentNode, mode: 'fill' | 'policy-v1'): boolean {
  const scope = loginFieldScope(input, fallbackRoot);
  const inputs = Array.from(scope.querySelectorAll<HTMLInputElement>("input"));
  const passwordIndex = inputs.findIndex((candidate) => candidate.type === "password"
    && (mode === 'policy-v1' || !isVerificationWidget(candidate))
    && !autocompleteTokens(candidate).includes("new-password")
    && !codeFieldRole(candidate, mode));
  const inputIndex = inputs.indexOf(input);
  if (passwordIndex < 0 || inputIndex < 0 || inputIndex > passwordIndex) return false;
  const candidates = inputs.slice(0, passwordIndex).filter((candidate) =>
    !candidate.disabled
    && !candidate.readOnly
    && (candidate.type === "text" || candidate.type === "search" || candidate.type === "email" || candidate.type === "tel")
    && (mode === 'policy-v1' || !isVerificationWidget(candidate))
    && isUsernameCandidate(candidate, mode)
  );
  return candidates.length === 1 && candidates[0] === input;
}

function isUsernameCandidate(input: HTMLInputElement, mode: 'fill' | 'policy-v1'): boolean {
  // Policy v1 counted siblings with bare one-time-code autocomplete as text candidates.
  if (mode === 'policy-v1') return !inputHints(input).some(hint => OTP_HINT.test(hint) || AMBIGUOUS_CODE_HINT.test(hint));
  const structuralHints = structuralInputHints(input);
  return !codeFieldRole(input, mode, autocompleteTokens(input), structuralHints)
    && !structuralHints.some(hint => AMBIGUOUS_CODE_HINT.test(normalizeHint(hint)));
}

// Exclude recovery and setup controls from the surrounding login form's password and username counts too.
function codeFieldRole(
  input: HTMLInputElement,
  mode: 'fill' | 'policy-v1',
  autocomplete = autocompleteTokens(input),
  structuralHints = structuralInputHints(input),
  hints = inputHints(input, structuralHints)
): 'totp' | 'other' | undefined {
  if (mode === 'policy-v1') return looksLikeOtpInput(input, autocomplete, hints) ? 'totp' : undefined;
  if (input.type === 'email' || autocomplete.some(token => USERNAME_AUTOCOMPLETE.has(token))) return undefined;
  const normalized = structuralHints.map(normalizeHint).filter(Boolean);
  if (normalized.some(hint => RECOVERY_EXCLUDE_HINT.test(hint) || OTP_SETUP_EXCLUDE_HINT.test(hint))) return 'other';
  const tokens = structuralHints.flatMap(hintTokens);
  if (tokens.some(token => RECOVERY_TOKEN.test(token))
    && (autocomplete.includes('one-time-code') || tokens.some(token => RECOVERY_SIGNAL_TOKEN.test(token)))) return 'other';
  const hasOtpToken = tokens.some(token => OTP_TOKEN.test(token));
  if (hasOtpToken && tokens.some(token => OTP_SETUP_SECRET_TOKEN.test(token))) return 'other';
  const isOtp = hasOtpToken || normalized.some(hint => OTP_COMPOUND_HINT.test(hint))
    || looksLikeOtpInput(input, autocomplete, normalized) || labelledSegmentKind(input) === 'totp';
  if (isOtp) return autocomplete.includes('current-password') || autocomplete.includes('new-password') ? 'other' : 'totp';
}

function looksLikeOtpInput(input: HTMLInputElement, autocomplete = autocompleteTokens(input), hints = inputHints(input)): boolean {
  if (autocomplete.includes("one-time-code") || hints.some((hint) => OTP_HINT.test(hint))) return true;
  if (!hints.some((hint) => AMBIGUOUS_CODE_HINT.test(hint))) return false;
  const numeric = input.inputMode === "numeric"
    || input.inputMode === "decimal"
    || input.inputMode === "tel"
    || /\\d|0-9/.test(input.pattern);
  return numeric && input.maxLength >= 4 && input.maxLength <= 10;
}
