import { elementByIdInRoot } from './composed-dom';

type Kind = 'password' | 'totp';
function groupFor(input: HTMLInputElement) {
  return input.closest('fieldset,[role="group"]') ?? input.parentElement;
}

export function labelledSegmentKind(input: HTMLInputElement): Kind | undefined {
  if (input.maxLength !== 1) return;
  const group = groupFor(input);
  if (!group?.matches('fieldset,[role="group"]')) return;
  const label = (group.getAttribute('aria-label') || group.querySelector(':scope > legend')?.textContent
    || (group.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => elementByIdInRoot(group, id)?.textContent ?? '').join(' '));
  const name = label.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  if (/^(otp|totp|verificationcode|authenticationcode|onetimecode|验证码|动态验证码|一次性验证码)$/.test(name)
    && ['numeric','decimal','tel'].includes(input.inputMode)) return 'totp';
  if (/^(password|currentpassword|loginpassword|登录密码|当前密码|密码)$/.test(name) && input.type === 'password') return 'password';
}

export function segmentedFields(anchor: HTMLInputElement, kind: Kind): HTMLInputElement[] | undefined {
  const group = groupFor(anchor);
  if (anchor.maxLength !== 1 || !group || group === anchor.ownerDocument.body || group === anchor.ownerDocument.documentElement) return;
  const cells = Array.from(group.querySelectorAll('input')).filter(el => el.type !== 'hidden');
  const token = kind === 'totp' ? 'one-time-code' : 'current-password';
  if (!cells.includes(anchor) || cells.length < (kind === 'totp' ? 6 : 2) || cells.length > (kind === 'totp' ? 8 : 64)) return;
  return cells.every(cell => cell.maxLength === 1 && groupFor(cell) === group
    && cell.form === anchor.form && cell.getRootNode() === anchor.getRootNode()
    && cell.autocomplete === anchor.autocomplete && (cell.autocomplete.split(/\s+/).includes(token)
      || ['', 'off','on'].includes(cell.autocomplete) && labelledSegmentKind(cell) === kind)
    && (kind === 'password' ? cell.type === 'password' : ['text','tel','password'].includes(cell.type))) ? cells : undefined;
}
