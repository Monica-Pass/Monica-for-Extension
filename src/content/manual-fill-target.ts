import { AUTOFILL_PICKER_TTL_MS, AUTOFILL_PICKER_EXPIRED } from '../autofill/picker-contract';
import { queryComposedAll } from './composed-dom';
import { createFieldContext } from './field-signature';
import { isVerificationWidget } from './verification-widget';
import { fillCredential, currentInputGuard, type FillCredentialInput } from './dom';
import { inputHints, loginFieldRole, loginFieldScope, type AutofillFormControl } from './login-field-role';

/** Keeps DOM identities, never account data. Window blur is allowed; replacement,
 * changed form controls, navigation and expiry are not. */
export function captureManualFillTarget(input: HTMLInputElement, root: Document) {
  const view = root.defaultView!;
  const url = view.location.href;
  const role = loginFieldRole(input, root);
  const scope = loginFieldScope(input, root);
  const expiresAt = Date.now() + AUTOFILL_PICKER_TTL_MS;
  let consumed = false;
  const controls = () => [...new Set([
    ...queryComposedAll<AutofillFormControl>(scope, 'input,textarea,select'),
    ...Array.from(input.form?.elements || []).filter((element): element is AutofillFormControl =>
      element instanceof view.HTMLInputElement || element instanceof view.HTMLTextAreaElement || element instanceof view.HTMLSelectElement)
  ])].filter(control => !isVerificationWidget(control));
  const original = controls();
  // Ignore cosmetic blur/focus classes used by form frameworks. Bind the
  // attributes that identify or change the meaning/destination of a control.
  const identity = (control: AutofillFormControl) => JSON.stringify([
    ...['id', 'name', 'type', 'autocomplete', 'form', 'disabled', 'readonly', 'hidden', 'inputmode'].map(name => control.getAttribute(name)),
    inputHints(control), control instanceof view.HTMLSelectElement ? Array.from(control.options, option => [option.value, option.disabled]) : null
  ]);
  // Keep ordinary hidden controls in the identity, excluding verification responses.
  const snapshots = original.map(control => ({ control, form: control.form, value: control.value, checked: control instanceof view.HTMLInputElement ? control.checked : undefined,
    attributes: identity(control),
    action: control.form?.action, method: control.form?.method }));
  const inputCurrent = currentInputGuard(input, root);
  const valid = () => !consumed && Date.now() < expiresAt && root.visibilityState !== 'hidden'
    && view.location.href === url && inputCurrent() && loginFieldScope(input, root) === scope
    && loginFieldRole(input, root) === role && original.length <= 512
    && controls().length === original.length && controls().every((control, index) => control === original[index])
    && snapshots.every(({ control, form, value, checked, attributes, action, method }) => control.isConnected && control.form === form
      && control.value === value && (!(control instanceof view.HTMLInputElement) || control.checked === checked) && control.form?.action === action && control.form?.method === method
      && identity(control) === attributes);
  return {
    valid,
    async context() {
      if (!valid()) return undefined;
      const context = await createFieldContext(input, root, view.location);
      return valid() ? context : undefined;
    },
    apply(credential: FillCredentialInput) {
      if (!valid()) return { ok: false, error: AUTOFILL_PICKER_EXPIRED };
      input.focus({ preventScroll: true });
      // Page focus handlers can replace a field synchronously.
      let focused = root.activeElement;
      while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
      if (!valid() || focused !== input) return { ok: false, error: AUTOFILL_PICKER_EXPIRED };
      consumed = true;
      return fillCredential(role === 'totp' ? { totpCode: credential.totpCode } : credential, root);
    }
  };
}
