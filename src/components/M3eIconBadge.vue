<script setup lang="ts">
import type { ShapeName } from "@m3e/web/shape";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { IconTone } from "../lib/m3e-icon-tones";

const props = withDefaults(defineProps<{
  active?: boolean;
  animateOnHover?: boolean;
  tone?: IconTone;
  shape?: ShapeName;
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
const hovered = ref(false);
const focused = ref(false);
const restingShapes: Record<IconTone, ShapeName> = {
  primary: "6-sided-cookie",
  secondary: "4-sided-cookie",
  tertiary: "flower",
  surface: "circle",
  error: "soft-burst"
};
const shapeName = computed<ShapeName>(() => {
  if (props.active) return "12-sided-cookie";
  const resting = props.shape ?? restingShapes[props.tone];
  if (!hovered.value && !focused.value) return resting;
  return resting === "circle" ? "flower" : "circle";
});

const INTERACTIVE_HOST = "button, article.item-card, m3e-card.vault-tile, .settings-control, .login-row, .site-summary, .source-card, .wallet-row, .passkey-card, .generator-result";

let hostEl: Element | null = null;
const enter = () => { hovered.value = true; };
const leave = () => { hovered.value = false; };
const focusIn = () => { focused.value = true; };
const focusOut = (event: Event) => {
  const related = (event as FocusEvent).relatedTarget as Node | null;
  if (!hostEl || !related || !hostEl.contains(related)) focused.value = false;
};

onMounted(() => {
  if (!props.animateOnHover || !badgeEl.value) return;
  hostEl = badgeEl.value.closest(INTERACTIVE_HOST) ?? badgeEl.value;
  hostEl.addEventListener("pointerenter", enter, { passive: true });
  hostEl.addEventListener("pointerleave", leave, { passive: true });
  hostEl.addEventListener("focusin", focusIn, { passive: true });
  hostEl.addEventListener("focusout", focusOut, { passive: true });
});

onBeforeUnmount(() => {
  if (!hostEl) return;
  hostEl.removeEventListener("pointerenter", enter);
  hostEl.removeEventListener("pointerleave", leave);
  hostEl.removeEventListener("focusin", focusIn);
  hostEl.removeEventListener("focusout", focusOut);
  hostEl = null;
});
</script>

<template>
  <span
    ref="badgeEl"
    class="m3e-icon-badge"
    :class="[`m3e-icon-badge--${tone}`, { 'is-active': active }]"
    :style="{ '--badge-size': size, ...(iconSize ? { '--badge-icon-size': iconSize } : {}) }"
  >
    <m3e-shape class="m3e-icon-badge__bg" :name="shapeName" aria-hidden="true" />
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
  transition: color var(--md-sys-motion-spring-fast-effects);
}
.m3e-icon-badge.is-active {
  --badge-bg: var(--md-sys-color-primary);
  --badge-fg: var(--md-sys-color-on-primary);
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
  --m3e-shape-transition: clip-path var(--badge-motion, var(--md-sys-motion-spring-fast-spatial)),
    background-color var(--md-sys-motion-spring-fast-effects);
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
</style>
