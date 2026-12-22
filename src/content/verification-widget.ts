// A response field can sit directly in a login form. Only exclude the marked
// subtree, using public metadata without reading the response value.
const WIDGET_SELECTOR = [
  '.cf-turnstile',
  '[id="cf-turnstile" i]', '[id^="cf-turnstile-" i]',
  '[name="cf-turnstile" i]', '[name^="cf-turnstile-" i]',
  '[id="cf-chl-widget" i]', '[id^="cf-chl-widget-" i]',
  '[name="cf-chl-widget" i]', '[name^="cf-chl-widget-" i]',
  '[id="g-recaptcha-response" i]', '[name="g-recaptcha-response" i]',
  '[id="h-captcha-response" i]', '[name="h-captcha-response" i]'
].join(',');

export function isVerificationDocument(url: string): boolean {
  const parsed = URL.parse(url);
  return !!parsed && (parsed.hostname === 'challenges.cloudflare.com'
    || parsed.pathname.startsWith('/cdn-cgi/challenge-platform/'));
}

export function isVerificationWidget(element: Element | null): boolean {
  if (element?.tagName === 'IFRAME' && isVerificationDocument((element as HTMLIFrameElement).src)) return true;
  while (element) {
    if (element.closest(WIDGET_SELECTOR)) return true;
    const root = element.getRootNode();
    element = root.nodeType === root.DOCUMENT_FRAGMENT_NODE ? (root as ShadowRoot).host : null;
  }
  return false;
}

export function verificationFocused(doc: Document): boolean {
  let active = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return isVerificationWidget(active);
}
