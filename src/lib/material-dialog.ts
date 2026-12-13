import { M3eInteractivityChecker } from "@m3e/web/core/a11y";
import { M3eDialogElement } from "@m3e/web/dialog";
import { css } from "lit";
import type { App, ObjectDirective } from "vue";

// Dialog has no padding/close-button parts. Bound that geometry in pixels so
// enlarging text does not also double the chrome and push actions offscreen.
// Keep the library's native modal, scroll container, surface and transitions.
M3eDialogElement.elementStyles = [...M3eDialogElement.elementStyles, css`
  .base {
    box-sizing: border-box;
    max-height: calc(100dvh - 24px);
    --m3e-scrollbar-width: thin;
    --m3e-scrollbar-thumb-color: var(--md-sys-color-outline-variant, var(--app-outline));
    --m3e-scrollbar-track-color: transparent;
  }
  :host(.material-editor-dialog) .base {
    border: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent);
  }
  .header { padding: 20px 24px 16px; align-items: center; gap: 12px; min-width: 0; }
  ::slotted([slot="header"]) { min-width: 0; overflow-wrap: anywhere; }
  .content {
    min-width: 0;
    min-height: 0;
    flex: 1 1 auto;
    padding-inline: 24px;
    --m3e-scrollbar-width: thin;
    --m3e-scrollbar-thumb-color: var(--md-sys-color-outline-variant, var(--app-outline));
    --m3e-scrollbar-track-color: transparent;
  }
  .actions {
    flex: none;
    padding: 14px 24px 20px;
  }
  :host(.material-editor-dialog) .actions {
    border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 45%, transparent);
  }
  .close {
    width: 44px; height: 44px; min-width: 44px; min-height: 44px; flex: 0 0 44px;
    --m3e-icon-button-container-height: 44px;
    --m3e-icon-button-default-leading-space: 10px;
    --m3e-icon-button-default-trailing-space: 10px;
    --m3e-icon-button-icon-size: 24px;
  }
  /* The native modal still owns the scrim, scroll lock and focus. Only the
     primary vault editors use the workspace's right-side motion. */
  :host(.workspace-sheet) :is(.header, .actions) {
    border: 0;
    background: var(--workspace-sheet-chrome, var(--md-sys-color-surface-container-high));
  }
  :host(.workspace-sheet) .content { padding-block-start: 16px; }
  :host(.workspace-sheet) .base[open] {
    opacity: 1;
    transform: translateX(0);
  }
  :host(.workspace-sheet) .base:not([open]) {
    transform: translateX(var(--workspace-sheet-travel, 36px));
  }
  @media (prefers-reduced-motion: no-preference) {
    :host(.workspace-sheet) .base[open] {
      transition: opacity 200ms ease-out,
                  transform var(--workspace-sheet-enter, 260ms) var(--workspace-sheet-ease, cubic-bezier(.2, .7, .2, 1));
    }
    @starting-style {
      :host(.workspace-sheet) .base[open] {
        opacity: 0;
        transform: translateX(var(--workspace-sheet-travel, 36px));
      }
    }
  }
  @media (min-width: 581px) {
    :host(.workspace-sheet) .base {
      inset: var(--workspace-sheet-inset, 14px) var(--workspace-sheet-inset, 14px) var(--workspace-sheet-inset, 14px) auto;
      margin: 0;
      inline-size: var(--workspace-sheet-width, 620px);
      min-inline-size: 0;
      max-inline-size: 100%;
      block-size: auto;
      max-block-size: none;
      border-radius: var(--workspace-sheet-shape, 28px);
    }
    :host(.workspace-sheet) .base { border: 0; }
    :host(.workspace-sheet) .header {
      border-start-start-radius: var(--workspace-sheet-shape, 28px);
      border-start-end-radius: var(--workspace-sheet-shape, 28px);
    }
    :host(.workspace-sheet) .actions {
      border-end-start-radius: var(--workspace-sheet-shape, 28px);
      border-end-end-radius: var(--workspace-sheet-shape, 28px);
    }
  }
  @media (forced-colors: active) {
    :host(.workspace-sheet) .base { border: 1px solid CanvasText; }
  }
  @media (max-width: 600px), (max-height: 600px) {
    .header { padding: 16px 16px 12px; }
    .content { padding-inline: 16px; }
    .actions { padding: 12px 16px 16px; }
  }
  @media (max-width: 580px), (max-height: 540px) {
    :host(.material-editor-dialog) .base {
      overflow: hidden;
    }
    :host(.material-editor-dialog) .container {
      overflow-y: auto;
      overscroll-behavior: contain;
      scroll-padding-bottom: 120px;
      background-color: var(--m3e-dialog-container-color, var(--md-sys-color-surface-container-low));
    }
    :host(.material-editor-dialog) .header {
      padding: 10px 16px 8px;
      gap: 8px;
      align-items: flex-start;
    }
    :host(.material-editor-dialog) .close {
      margin-inline-start: 0;
    }
    :host(.material-editor-dialog) .content {
      min-height: min(180px, 42dvh);
    }
    :host(.workspace-sheet) .content {
      padding-block-start: 8px;
    }
    :host(.material-editor-dialog) .actions {
      position: sticky;
      bottom: 0;
      z-index: 2;
      max-height: 45dvh;
      overflow-y: auto;
      padding: 8px 16px max(8px, env(safe-area-inset-bottom));
      background: var(--m3e-dialog-container-color, var(--md-sys-color-surface-container-low));
    }
    :host(.workspace-sheet) .actions {
      background: var(--workspace-sheet-chrome, var(--md-sys-color-surface-container-high));
    }
  }
  @media (max-width: 580px) {
    :host(.material-editor-dialog) .base {
      inset: 0; margin: 0; width: 100%; min-width: 0; max-width: 100%;
      height: 100dvh; max-height: 100dvh; border-radius: 0; border: 0;
    }
    :host(.material-editor-dialog) .header {
      position: relative;
      padding: 8px 12px;
      gap: 6px;
      align-items: flex-start;
    }
    :host(.material-editor-dialog) .close {
      position: absolute;
      inset-block-start: 6px;
      inset-inline-end: 6px;
      margin: 0;
    }
    :host(.material-editor-dialog) ::slotted([slot="header"]) {
      padding-inline-end: 48px;
      box-sizing: border-box;
      min-height: 40px;
    }
    :host(.material-editor-dialog) ::slotted(.editor-dialog-heading--desktop) {
      padding-inline-end: 0;
    }
    :host(.material-editor-dialog) .content { padding-inline: 12px; }
    :host(.material-editor-dialog) .actions { padding: 8px 10px max(8px, env(safe-area-inset-bottom)); }
  }
`];

// @m3e/web 2.6.1's focus trap skips slots directly inside a shadow root,
// including dialog content. Preserve its modal and focus behavior, correcting
// only Tab at either boundary with the actual composed-tree order.
export function tabStops(root: Element | ShadowRoot, parents: Element[] = []): HTMLElement[] {
  const stops: HTMLElement[] = [];
  const assigned = root instanceof HTMLSlotElement ? root.assignedElements({ flatten: true }) : [];
  const children = assigned.length ? assigned : [...root.children];
  for (const element of children) {
    if (element.matches("[inert], [aria-hidden='true']")) continue;
    if (element instanceof HTMLElement && element.tabIndex >= 0 && M3eInteractivityChecker.isFocusable(element, parents)) stops.push(element);
    stops.push(...tabStops(element.shadowRoot ?? element, [...parents, element]));
  }
  return stops;
}

/** Let the browser traverse intermediate controls. A focused descendant can
 * be inside a shadow tree or use tabindex=-1, and is not a wrap boundary. */
export function containTab(event: KeyboardEvent, root: HTMLElement) {
  if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const stops = tabStops(root);
  const first = stops[0];
  const last = stops[stops.length - 1];
  const path = event.composedPath();
  const focused = path.find((node) => node instanceof HTMLElement && stops.includes(node));
  const outside = !path.includes(root);
  const destination = event.shiftKey
    ? (outside || focused === first ? last : undefined)
    : (outside || focused === last ? first : undefined);
  if (destination || !stops.length) event.preventDefault();
  destination?.focus();
}

function wrapDialogFocus(event: KeyboardEvent) {
  if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const dialog = event.currentTarget as HTMLElement;
  const surface = dialog.shadowRoot?.querySelector("dialog[open]");
  if (!surface) return;
  const stops = tabStops(surface);
  const first = stops[0];
  const last = stops[stops.length - 1];
  const focused = event.composedPath()[0];
  const destination = event.shiftKey && focused === first ? last : !event.shiftKey && focused === last ? first : undefined;
  if (!destination) return;
  event.preventDefault();
  destination.focus();
}

const titleObservers = new WeakMap<HTMLElement, MutationObserver>();
async function connectDialog(dialog: M3eDialogElement) {
  dialog.addEventListener("keydown", wrapDialogFocus);
  await dialog.updateComplete;
  if (!dialog.isConnected) return;
  const title = dialog.querySelector(":scope > .editor-dialog-heading--desktop > h2");
  const surface = dialog.shadowRoot?.querySelector("dialog");
  if (!title || !surface) return;
  // The library labels its native dialog with the entire header slot. These
  // headers also hold type/favorite controls; use only the changing title.
  const updateTitle = () => {
    surface.removeAttribute("aria-labelledby");
    surface.setAttribute("aria-label", title.textContent?.trim() || "");
  };
  updateTitle();
  const observer = new MutationObserver(updateTitle);
  observer.observe(title, { childList: true, characterData: true, subtree: true });
  titleObservers.set(dialog, observer);
}

const materialDialog: ObjectDirective<M3eDialogElement> = {
  mounted: dialog => { void connectDialog(dialog); },
  beforeUnmount: dialog => {
    dialog.removeEventListener("keydown", wrapDialogFocus);
    titleObservers.get(dialog)?.disconnect();
    titleObservers.delete(dialog);
  }
};

export function installMaterialDialogs(app: App) {
  app.directive("material-dialog", materialDialog);
}
