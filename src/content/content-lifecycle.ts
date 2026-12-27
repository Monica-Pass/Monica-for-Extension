import type { CredentialCaptureInput } from "../runtime/messages";
import { captureCredentialInput, captureRootForEvent, captureUsernameInput } from "./credential-capture";
import { directShadowRoots } from "./composed-dom";
import { isVerificationWidget, verificationFocused } from './verification-widget';
import { OPEN_SHADOW_ROOT_EVENT } from "./shadow-bridge";

export { OPEN_SHADOW_ROOT_EVENT } from "./shadow-bridge";

const USERNAME_CONTEXT_TTL_MS = 5 * 60 * 1_000;
const MONICA_UI_HOST_IDS = new Set(["monica-save-prompt-host", "monica-passkey-prompt-host", "monica-inline-autofill-host"]);

interface CaptureOptions {
  rootDocument?: Document;
  pageLocation?: Location;
  onCandidate: (candidate: CredentialCaptureInput, root: ParentNode) => void | Promise<void>;
  onUsernameContext?: (username: string) => void | Promise<void>;
  now?: () => number;
  usernameContextTtlMs?: number;
}

interface UsernameContext {
  origin: string;
  value: string;
  expiresAt: number;
  published: boolean;
}

export function installCredentialCapture(options: CaptureOptions): () => void {
  const rootDocument = options.rootDocument || document;
  const pageLocation = options.pageLocation || location;
  const view = rootDocument.defaultView;
  if (!view) return () => undefined;
  const now = options.now || Date.now;
  const usernameTtlMs = options.usernameContextTtlMs ?? USERNAME_CONTEXT_TTL_MS;
  const roots = new Set<Document | ShadowRoot>();
  const observers = new Map<Document | ShadowRoot, MutationObserver>();
  const handledEvents = new WeakSet<Event>();
  const clickTimers = new WeakMap<ParentNode, number>();
  const activeTimers = new Set<number>();
  let usernameContext: UsernameContext | undefined;
  let stopped = false;

  const rememberUsername = (root: ParentNode): void => {
    const value = captureUsernameInput(root);
    if (!value) return;
    const timestamp = now();
    if (usernameContext?.origin === pageLocation.origin && usernameContext.value === value && usernameContext.expiresAt >= timestamp) return;
    usernameContext = { origin: pageLocation.origin, value, expiresAt: timestamp + usernameTtlMs, published: false };
  };

  const recentUsername = (): string => {
    if (!usernameContext || usernameContext.origin !== pageLocation.origin || usernameContext.expiresAt < now()) {
      usernameContext = undefined;
      return "";
    }
    return usernameContext.value;
  };

  const capture = (root: ParentNode): void => {
    if (verificationFocused(rootDocument)) return;
    rememberUsername(root);
    const candidate = captureCredentialInput(root, rootDocument, pageLocation, recentUsername());
    if (candidate) {
      usernameContext = undefined;
      void options.onCandidate(candidate, root);
    } else if (usernameContext && !usernameContext.published) {
      usernameContext.published = true;
      void options.onUsernameContext?.(usernameContext.value);
    }
  };

  const clearClickFallback = (root: ParentNode): void => {
    const timer = clickTimers.get(root);
    if (timer === undefined) return;
    view.clearTimeout(timer);
    activeTimers.delete(timer);
    clickTimers.delete(root);
  };

  const onSubmit = (event: Event): void => {
    if (handledEvents.has(event)) return;
    if (isMonicaUiEvent(event, view)) {
      handledEvents.add(event);
      return;
    }
    handledEvents.add(event);
    const target = deepestEventElement(event, view);
    if (isVerificationWidget(target) || isVerificationWidget((event as SubmitEvent).submitter)) return;
    const root = captureRootForEvent(target, rootDocument);
    clearClickFallback(root);
    capture(root);
  };

  const onClick = (event: Event): void => {
    if (handledEvents.has(event)) return;
    if (isMonicaUiEvent(event, view)) {
      handledEvents.add(event);
      return;
    }
    if (verificationFocused(rootDocument) || isVerificationWidget(deepestEventElement(event, view))) return;
    const target = submissionControl(event, view);
    if (!target || !isCredentialSubmissionControl(target)) return;
    handledEvents.add(event);
    const root = captureRootForEvent(target, rootDocument);
    rememberUsername(root);
    clearClickFallback(root);
    const timer = view.setTimeout(() => {
      activeTimers.delete(timer);
      clickTimers.delete(root);
      if (!stopped && !isVerificationWidget(target)) capture(root);
    }, 0);
    clickTimers.set(root, timer);
    activeTimers.add(timer);
  };

  const registerRoot = (root: Document | ShadowRoot): void => {
    if (stopped || roots.has(root) || (root instanceof view.ShadowRoot && (!root.host.isConnected || isVerificationWidget(root.host)))) return;
    roots.add(root);
    root.addEventListener("submit", onSubmit, true);
    root.addEventListener("click", onClick, true);
    const observer = new view.MutationObserver((records) => {
      // Text replacements cannot disconnect a shadow host.
      if (roots.size > 1 && records.some(record => {
        for (let i = 0; i < record.removedNodes.length; i++) {
          if (record.removedNodes[i].nodeType !== view.Node.TEXT_NODE) return true;
        }
        return false;
      })) {
        for (const tracked of roots) {
          if (tracked instanceof view.ShadowRoot && !tracked.host.isConnected) {
            tracked.removeEventListener("submit", onSubmit, true);
            tracked.removeEventListener("click", onClick, true);
            observers.get(tracked)?.disconnect();
            observers.delete(tracked);
            roots.delete(tracked);
          }
        }
      }
      // SPA renders often insert a container and then populate it in the same
      // tick. Scan only the outermost added subtrees in their final locations.
      // A single replacement is common in virtual lists. It cannot overlap
      // another added subtree and needs neither a Set nor an ancestor walk.
      if (records.length === 1 && records[0].addedNodes.length <= 1) {
        const node = records[0].addedNodes[0];
        if (node instanceof view.Element && node.isConnected) registerDescendantRoots(node);
        return;
      }
      let added: Set<Element> | undefined;
      for (const record of records) {
        const nodes = record.addedNodes;
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i];
          if (node instanceof view.Element && node.isConnected) (added ??= new Set()).add(node);
        }
      }
      if (!added) return;
      // Siblings share the same ancestors, even when posted as separate
      // mutation records. Reuse the decision for consecutive siblings.
      let lastParent: Element | null | undefined, covered = false;
      for (const node of added) {
        let parent = node.parentElement;
        if (parent !== lastParent) {
          lastParent = parent;
          while (added.size > 1 && parent && !added.has(parent)) parent = parent.parentElement;
          covered = added.size > 1 && !!parent;
        }
        if (!covered) registerDescendantRoots(node);
      }
    });
    observer.observe(root, { childList: true, subtree: true });
    observers.set(root, observer);
    registerDescendantRoots(root);
  };

  const registerDescendantRoots = (root: ParentNode): void => {
    for (const shadowRoot of directShadowRoots(root)) registerRoot(shadowRoot);
  };

  const onOpenShadowRoot = (event: Event): void => {
    const host = deepestEventElement(event, view);
    if (host?.shadowRoot) registerRoot(host.shadowRoot);
  };

  rootDocument.addEventListener(OPEN_SHADOW_ROOT_EVENT, onOpenShadowRoot, true);
  registerRoot(rootDocument);

  return () => {
    if (stopped) return;
    stopped = true;
    rootDocument.removeEventListener(OPEN_SHADOW_ROOT_EVENT, onOpenShadowRoot, true);
    for (const root of roots) {
      root.removeEventListener("submit", onSubmit, true);
      root.removeEventListener("click", onClick, true);
    }
    for (const observer of observers.values()) observer.disconnect();
    for (const timer of activeTimers) view.clearTimeout(timer);
    roots.clear();
    observers.clear();
    activeTimers.clear();
    usernameContext = undefined;
  };
}

function deepestEventElement(event: Event, view: Window & typeof globalThis): Element | null {
  return event.composedPath().find((node): node is Element => node instanceof view.Element)
    || (event.target instanceof view.Element ? event.target : null);
}

function submissionControl(event: Event, view: Window & typeof globalThis): Element | null {
  for (const node of event.composedPath()) {
    if (!(node instanceof view.Element)) continue;
    const control = node.closest('button,input[type="submit"],input[type="button"]');
    if (control) return control;
  }
  return event.target instanceof view.Element
    ? event.target.closest('button,input[type="submit"],input[type="button"]')
    : null;
}

function isCredentialSubmissionControl(target: Element): boolean {
  const type = target.getAttribute("type")?.toLowerCase();
  if (target.tagName === "INPUT") return type === "submit";
  if (!type || type === "submit") return true;
  const label = `${target.textContent || ""} ${target.getAttribute("aria-label") || ""}`.toLowerCase();
  return /sign.?in|log.?in|登录|登入|继续|continue|submit|save|保存|更新/.test(label);
}

function isMonicaUiEvent(event: Event, view: Window & typeof globalThis): boolean {
  return event.composedPath().some((node) => node instanceof view.Element && MONICA_UI_HOST_IDS.has(node.id));
}
