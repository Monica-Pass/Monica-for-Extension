import { getUiLocale, tr } from '../i18n/runtime';
import { createPromptI18n } from './prompt-i18n';
import { PROMPT_BASE_STYLES } from './prompt-styles';

const HOST_ID = 'monica-passkey-notice-host';
let dismissCurrent: (() => void) | undefined;

/** No credentials, page values, reload action or runtime access in this notice. */
export function renderPasskeyNotice(message: string | readonly string[], rootDocument: Document = document): HTMLElement {
  dismissCurrent?.();
  const previousFocus = rootDocument.activeElement as HTMLElement | null;
  const host = rootDocument.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `<style>${PROMPT_BASE_STYLES}button{min-height:48px} .card{max-height:calc(100dvh - 32px);overflow:auto}</style><section class="card" role="alertdialog" aria-labelledby="notice-title" aria-describedby="notice-body"><strong id="notice-title">Monica Passkey</strong><p id="notice-body"></p><button type="button" class="primary"></button></section>`;
  const i18n = createPromptI18n();
  i18n.attribute(shadow.querySelector('section')!, 'lang', getUiLocale);
  i18n.text(shadow.querySelector('p')!, () => (typeof message === 'string' ? [message] : message).map(text => tr(text)).join(' '));
  const button = shadow.querySelector('button')!;
  i18n.text(button, () => tr('知道了'));
  const close = () => {
    i18n.dispose(); observer?.disconnect(); host.remove();
    rootDocument.removeEventListener('keydown', keydown, true);
    rootDocument.defaultView?.removeEventListener('pagehide', close);
    if (dismissCurrent === close) dismissCurrent = undefined;
    if (previousFocus?.isConnected) previousFocus.focus();
  };
  const keydown = (event: KeyboardEvent) => {
    if (!event.isTrusted) return;
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  };
  button.onclick = event => { if (event.isTrusted) close(); };
  rootDocument.addEventListener('keydown', keydown, true);
  rootDocument.defaultView?.addEventListener('pagehide', close, { once: true });
  rootDocument.documentElement.append(host);
  const Observer = rootDocument.defaultView?.MutationObserver;
  const observer = Observer ? new Observer(() => { if (!host.isConnected) close(); }) : undefined;
  observer?.observe(rootDocument.documentElement, { childList: true, subtree: true });
  dismissCurrent = close;
  button.focus();
  return host;
}
