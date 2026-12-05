<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { tr } from "../i18n";

export interface VaultContextMenuAction {
  id: string;
  label: string;
  icon: string;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  run: () => void;
}

const props = defineProps<{
  open: boolean;
  x: number;
  y: number;
  title: string;
  subtitle?: string;
  actions: VaultContextMenuAction[];
}>();

const emit = defineEmits<{
  close: [restoreFocus: boolean];
}>();

const menuEl = ref<HTMLElement>();
const pos = ref({ left: 8, top: 8 });

function dismiss(restoreFocus: boolean) {
  if (!props.open) return;
  emit("close", restoreFocus);
}

function updatePosition() {
  const el = menuEl.value;
  if (!el) return;
  const margin = 8;
  // Layout size stays stable while the entrance animation scales the surface.
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = props.x;
  let top = props.y;
  if (left + width > vw - margin) {
    left = Math.max(margin, vw - width - margin);
  }
  if (left < margin) left = margin;
  if (top + height > vh - margin) {
    const flipped = props.y - height;
    top = flipped >= margin ? flipped : Math.max(margin, vh - height - margin);
  }
  if (top < margin) top = margin;
  pos.value = { left: Math.round(left), top: Math.round(top) };
}

function enabledButtons(): HTMLButtonElement[] {
  if (!menuEl.value) return [];
  return [...menuEl.value.querySelectorAll<HTMLButtonElement>("button.vault-ctx-item:not(:disabled)")];
}

function onKeydown(event: KeyboardEvent) {
  if (!props.open) return;
  if (event.key === "Escape" || event.key === "Tab") {
    event.preventDefault();
    event.stopPropagation();
    dismiss(true);
    return;
  }
  const buttons = enabledButtons();
  if (!buttons.length) return;
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (event.key === "ArrowDown") {
    event.preventDefault();
    buttons[(current + 1) % buttons.length]?.focus();
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    buttons[(current - 1 + buttons.length) % buttons.length]?.focus();
  } else if (event.key === "Home") {
    event.preventDefault();
    buttons[0]?.focus();
  } else if (event.key === "End") {
    event.preventDefault();
    buttons[buttons.length - 1]?.focus();
  }
}

function onWindowClose() {
  dismiss(false);
}

function onScroll(event: Event) {
  if (menuEl.value && event.target instanceof Node && menuEl.value.contains(event.target)) return;
  dismiss(false);
}

function runAction(action: VaultContextMenuAction) {
  if (action.disabled) return;
  // Restore the stable trigger before a dialog captures its return-focus target.
  emit("close", true);
  action.run();
}

function attachListeners() {
  window.addEventListener("resize", onWindowClose);
  window.addEventListener("blur", onWindowClose);
  window.addEventListener("scroll", onScroll, true);
}

function detachListeners() {
  window.removeEventListener("resize", onWindowClose);
  window.removeEventListener("blur", onWindowClose);
  window.removeEventListener("scroll", onScroll, true);
}

watch(
  () => [props.open, props.x, props.y, props.actions.length] as const,
  async ([isOpen]) => {
    if (isOpen) {
      attachListeners();
      pos.value = { left: props.x, top: props.y };
      await nextTick();
      updatePosition();
      enabledButtons()[0]?.focus({ preventScroll: true });
    } else {
      detachListeners();
    }
  }
);

onBeforeUnmount(() => {
  detachListeners();
});
</script>

<template>
  <div v-if="open" class="vault-ctx-layer">
    <div class="vault-ctx-backdrop" aria-hidden="true" @click="dismiss(false)" @contextmenu.prevent="dismiss(false)" />
    <div
      ref="menuEl"
      class="vault-ctx-menu"
      role="menu"
      :aria-label="tr('{0} 的操作菜单', { 0: title })"
      :style="{ left: `${pos.left}px`, top: `${pos.top}px` }"
      @keydown="onKeydown"
    >
      <div class="vault-ctx-header">
        <strong :title="title">{{ title }}</strong>
        <small v-if="subtitle" :title="subtitle">{{ subtitle }}</small>
      </div>
      <template v-for="action in actions" :key="action.id">
        <div v-if="action.separatorBefore" class="vault-ctx-separator" role="separator" />
        <button
          type="button"
          role="menuitem"
          class="vault-ctx-item"
          :class="{ 'vault-ctx-item--danger': action.danger }"
          :data-context-action="action.id"
          :disabled="action.disabled"
          @click="runAction(action)"
        >
          <m3e-icon :name="action.icon" aria-hidden="true" />
          <span>{{ action.label }}</span>
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.vault-ctx-layer {
  position: fixed;
  inset: 0;
  z-index: 70;
  pointer-events: none;
}

.vault-ctx-backdrop {
  position: fixed;
  inset: 0;
  pointer-events: auto;
  background: transparent;
}

.vault-ctx-menu {
  position: fixed;
  pointer-events: auto;
  box-sizing: border-box;
  min-width: min(220px, calc(100vw - 16px));
  max-width: min(296px, calc(100vw - 16px));
  max-height: calc(100dvh - 16px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  color: var(--md-sys-color-on-surface, var(--app-text));
  border: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 68%, transparent);
  box-shadow: 0 12px 32px rgb(0 0 0 / 24%), 0 2px 6px rgb(0 0 0 / 12%);
  display: flex;
  flex-direction: column;
  gap: 2px;
  animation: vault-ctx-in 140ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.vault-ctx-header {
  padding: 8px 12px 9px;
  margin-bottom: 2px;
  border-bottom: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 52%, transparent);
}

.vault-ctx-header strong {
  display: block;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--md-sys-color-on-surface, var(--app-text));
}

.vault-ctx-header small {
  display: block;
  margin-top: 2px;
  font-size: 0.75rem;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}

.vault-ctx-separator {
  height: 1px;
  margin: 4px 8px;
  background: color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 52%, transparent);
}

.vault-ctx-item {
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--md-sys-color-on-surface, var(--app-text));
  font: 500 0.875rem/1.35 var(--font-ui);
  text-align: start;
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  transition: background-color 140ms ease;
}

.vault-ctx-item m3e-icon {
  --m3e-icon-size: 20px;
  width: 20px;
  height: 20px;
  font-size: 20px;
  flex: 0 0 20px;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}

.vault-ctx-item > span {
  min-width: 0;
  flex: 1 1 auto;
  overflow-wrap: anywhere;
}

.vault-ctx-item:hover:not(:disabled),
.vault-ctx-item:focus-visible:not(:disabled) {
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  outline: none;
}

.vault-ctx-item:hover:not(:disabled) m3e-icon,
.vault-ctx-item:focus-visible:not(:disabled) m3e-icon {
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
}

.vault-ctx-item:focus-visible {
  box-shadow: inset 0 0 0 2px var(--md-sys-color-primary, var(--app-primary));
}

.vault-ctx-item:disabled {
  opacity: 0.45;
  cursor: default;
}

.vault-ctx-item--danger {
  color: var(--md-sys-color-error, #ba1a1a);
}

.vault-ctx-item--danger m3e-icon {
  color: var(--md-sys-color-error, #ba1a1a);
}

.vault-ctx-item--danger:hover:not(:disabled),
.vault-ctx-item--danger:focus-visible:not(:disabled) {
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}

.vault-ctx-item--danger:hover:not(:disabled) m3e-icon,
.vault-ctx-item--danger:focus-visible:not(:disabled) m3e-icon {
  color: var(--md-sys-color-on-error-container, #410002);
}

@keyframes vault-ctx-in {
  from {
    opacity: 0;
    transform: scale(0.96);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .vault-ctx-menu {
    animation: none;
  }
  .vault-ctx-item {
    transition: none;
  }
}

@media (forced-colors: active) {
  .vault-ctx-menu {
    border: 1px solid CanvasText;
  }
  .vault-ctx-item:focus-visible {
    outline: 2px solid Highlight;
  }
}
</style>
