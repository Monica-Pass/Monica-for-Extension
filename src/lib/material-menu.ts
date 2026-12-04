import type { M3eMenuElement } from "@m3e/web/menu";

// M3E closes its menu on Escape but lets the event reach the parent dialog.
// Handle that key in capture so only the menu closes and restores its trigger.
export function containMenuEscape(event: KeyboardEvent, menu?: M3eMenuElement) {
  if (event.key !== "Escape" || event.shiftKey || event.ctrlKey || !menu?.isOpen) return;
  event.preventDefault();
  event.stopPropagation();
  void menu.hide(true);
}
