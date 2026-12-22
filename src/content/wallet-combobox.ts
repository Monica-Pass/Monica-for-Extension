import type { WalletFieldName, WalletFillPayload } from '../runtime/messages';
import { elementByIdInRoot } from './composed-dom';
import { isVerificationWidget, verificationFocused } from './verification-widget';
import { walletBirthPart, walletOptionMatches } from './wallet-values';

const fields: Record<string, WalletFieldName> = {
  country: 'country', 'country-name': 'country', 'address-level1': 'stateProvince',
  'bday-month': 'birthDate', 'bday-day': 'birthDate', 'bday-year': 'birthDate'
};
const names: Record<string, string> = { country: 'country', '国家': 'country', '国家或地区': 'country', state: 'address-level1', province: 'address-level1', '省': 'address-level1' };

function visible(el: HTMLElement) {
  if (isVerificationWidget(el)) return false;
  const rect = el.getBoundingClientRect(), style = el.ownerDocument.defaultView!.getComputedStyle(el);
  return el.isConnected && !el.closest('[inert],[hidden],[aria-hidden="true"],[aria-disabled="true"],:disabled')
    && style.visibility === 'visible' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
}

// Only non-secret choices with an explicit, local accessibility relationship are eligible.
export function walletCombobox(el: Element | null) {
  if (!el?.matches('button[type="button"][role="combobox"],div[role="combobox"][tabindex],span[role="combobox"][tabindex]')) return;
  const button = el as HTMLElement;
  if (!visible(button) || !['true','false'].includes(button.getAttribute('aria-expanded') || '')) return;
  const token = button.getAttribute('autocomplete')?.trim().toLowerCase()
    || names[button.getAttribute('aria-label')?.trim().toLowerCase() || ''];
  const name = token && Object.prototype.hasOwnProperty.call(fields, token) ? fields[token] : undefined;
  const id = button.getAttribute('aria-controls')?.trim();
  if (!name || !token || !id || /\s/.test(id)) return;
  const list = elementByIdInRoot(button,id) as HTMLElement | null;
  if (!list?.matches('[role="listbox"]') || isVerificationWidget(list) || list.closest('form') !== button.closest('form')
      || list.getRootNode() !== button.getRootNode() || list.getAttribute('aria-multiselectable') === 'true') return;
  return { button, list, name, token };
}

export function focusedWalletCombobox(doc: Document) {
  let active = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return walletCombobox(active);
}

export function fillWalletCombobox(combo: NonNullable<ReturnType<typeof walletCombobox>>, payload: WalletFillPayload) {
  const { button, list, name, token } = combo;
  if (payload.kind !== 'identity' && (payload.kind !== 'billing-address' || name === 'birthDate')) return false;
  const raw = payload.fields[name], value = raw && (name === 'birthDate' ? walletBirthPart(raw,token) : raw);
  if (!value) return false;
  const language = button.ownerDocument.documentElement.lang || 'en';
  const matches = (text: string) => walletOptionMatches(name,value,text,language);
  const current = () => { const next = walletCombobox(button); return next?.list === list && next.token === token; };
  if (!current()) return false;
  if (matches(button.textContent || '')) return true;
  if (button.getAttribute('aria-expanded') !== 'true') button.click();
  if (!current() || verificationFocused(button.ownerDocument) || button.getAttribute('aria-expanded') !== 'true' || !visible(list)) return false;
  const options = [...list.querySelectorAll<HTMLElement>('[role="option"]')].filter(option =>
    option.closest('[role="listbox"]') === list && option.matches('li,div,span,button[type="button"]')
    && !option.closest('a,button:not([type="button"])') && !option.querySelector('button,a,input,select,textarea')
    && visible(option) && matches(option.getAttribute('aria-label') || option.textContent || ''));
  if (options.length !== 1) return false;
  const [option] = options;
  option.click();
  return current() && (matches(button.textContent || '') || (list.contains(option) && option.getAttribute('aria-selected') === 'true'));
}
