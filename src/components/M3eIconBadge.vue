<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import type { IconTone } from "../lib/m3e-icon-tones";

const props = withDefaults(defineProps<{
  active?: boolean;
  animateOnHover?: boolean;
  tone?: IconTone;
  size?: string;
  iconSize?: string;
}>(), {
  active: false,
  animateOnHover: true,
  tone: "primary",
  size: "40px",
  iconSize: ""
});

const badgeEl = ref<HTMLElement>();
const engaged = ref(false);
// Icon backplates remain circular in every state, per the design preference.
// Expressive movement belongs to controls and loading indicators.

const INTERACTIVE_HOST = "button, article.item-card, m3e-card.vault-tile, .settings-control, .login-row, .site-summary, .source-card, .wallet-row, .passkey-card, .generator-result";

let hostEl: Element | null = null;
const enter = () => { engaged.value = true; };
const leave = () => { engaged.value = false; };
const focusOut = (event: Event) => {
  const related = (event as FocusEvent).relatedTarget as Node | null;
  if (!hostEl || !related || !hostEl.contains(related)) engaged.value = false;
};

onMounted(() => {
  if (!props.animateOnHover || !badgeEl.value) return;
  hostEl = badgeEl.value.closest(INTERACTIVE_HOST) ?? badgeEl.value;
  hostEl.addEventListener("pointerenter", enter, { passive: true });
  hostEl.addEventListener("pointerleave", leave, { passive: true });
  hostEl.addEventListener("focusin", enter, { passive: true });
  hostEl.addEventListener("focusout", focusOut, { passive: true });
});

onBeforeUnmount(() => {
  if (!hostEl) return;
  hostEl.removeEventListener("pointerenter", enter);
  hostEl.removeEventListener("pointerleave", leave);
  hostEl.removeEventListener("focusin", enter);
  hostEl.removeEventListener("focusout", focusOut);
  hostEl = null;
});
</script>

<template>
  <span
    ref="badgeEl"
    class="m3e-icon-badge"
    :class="[`m3e-icon-badge--${tone}`, { 'is-active': active || engaged }]"
    :style="{ '--badge-size': size, ...(iconSize ? { '--badge-icon-size': iconSize } : {}) }"
  >
    <m3e-shape class="m3e-icon-badge__bg" name="circle" aria-hidden="true" />
    <span class="m3e-icon-badge__content"><slot /></span>
  </span>
</template>

<style scoped>
.m3e-icon-badge {
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: 0 0 var(--badge-size);
  width: var(--badge-size);
  height: var(--badge-size);
  color: var(--badge-fg);
  border-radius: 0;
  background: transparent !important;
  transition: transform 240ms cubic-bezier(0.32, 0.72, 0, 1);
}
.m3e-icon-badge.is-active {
  transform: scale(1.045);
}
.m3e-icon-badge--primary {
  --badge-bg: var(--md-sys-color-primary-container, var(--app-selected));
  --badge-fg: var(--md-sys-color-on-primary-container, var(--app-primary));
}
.m3e-icon-badge--secondary {
  --badge-bg: var(--md-sys-color-secondary-container, var(--app-selected));
  --badge-fg: var(--md-sys-color-on-secondary-container, var(--app-text));
}
.m3e-icon-badge--tertiary {
  --badge-bg: var(--md-sys-color-tertiary-container, var(--app-selected));
  --badge-fg: var(--md-sys-color-on-tertiary-container, var(--app-text));
}
.m3e-icon-badge--surface {
  --badge-bg: var(--md-sys-color-surface-container-highest, var(--app-surface-high));
  --badge-fg: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.m3e-icon-badge--error {
  --badge-bg: var(--md-sys-color-error-container, #ffdad6);
  --badge-fg: var(--md-sys-color-on-error-container, #410002);
}
.m3e-icon-badge__bg {
  grid-area: 1 / 1;
  width: 100%;
  height: 100%;
  --m3e-shape-size: var(--badge-size);
  --m3e-shape-container-color: var(--badge-bg);
  --m3e-shape-transition: clip-path var(--md-sys-motion-spring-default-spatial, 420ms cubic-bezier(0.32, 0.72, 0, 1)), background-color 180ms cubic-bezier(0.32, 0.72, 0, 1);
  pointer-events: none;
}
.m3e-icon-badge__content {
  grid-area: 1 / 1;
  position: relative;
  z-index: 1;
  display: inline-grid;
  place-items: center;
  width: 100%;
  height: 100%;
  color: inherit;
}
.m3e-icon-badge__content > :deep(m3e-icon),
.m3e-icon-badge__content :deep(.website-icon__fallback) {
  --m3e-icon-size: var(--badge-icon-size, 22px);
  color: inherit;
}
.m3e-icon-badge__content :deep(.website-icon),
.m3e-icon-badge__content :deep(.row-icon),
.m3e-icon-badge__content :deep(.credential-icon),
.m3e-icon-badge__content :deep(.site-icon),
.m3e-icon-badge__content :deep(.vault-tile-icon) {
  background: transparent !important;
  border: 0 !important;
  border-radius: 0 !important;
  color: inherit;
  width: 100%;
  height: 100%;
}
@media (prefers-reduced-motion: reduce) {
  .m3e-icon-badge,
  .m3e-icon-badge.is-active {
    transition: none !important;
    transform: none !important;
  }
}
</style>
