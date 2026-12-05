<script setup lang="ts">
import type { EditorIconTone } from "../lib/editor-icons";

withDefaults(
  defineProps<{
    tone?: EditorIconTone;
    size?: string;
    iconSize?: string;
    radius?: string;
  }>(),
  {
    tone: "primary",
    size: "36px",
    iconSize: "20px",
    radius: "11px",
  }
);
</script>

<template>
  <span
    class="editor-icon-tile"
    :class="`editor-icon-tile--${tone}`"
    :style="{
      '--tile-size': size,
      '--tile-icon-size': iconSize,
      '--tile-radius': radius,
    }"
    aria-hidden="true"
  >
    <slot />
  </span>
</template>

<style scoped>
.editor-icon-tile {
  --tile-surface: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: 0 0 var(--tile-size);
  width: var(--tile-size);
  height: var(--tile-size);
  border-radius: var(--tile-radius);
  background: var(--tile-bg);
  color: var(--tile-fg);
  box-shadow: inset 0 0 0 1px var(--tile-border);
  transition:
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    box-shadow 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    transform 200ms cubic-bezier(0.32, 0.72, 0, 1);
}

.editor-icon-tile > :deep(.editor-icon) {
  --editor-icon-size: var(--tile-icon-size);
}

.editor-icon-tile--primary {
  --tile-bg: color-mix(in srgb, var(--md-sys-color-primary-container, var(--app-selected)) 90%, var(--tile-surface));
  --tile-fg: var(--md-sys-color-on-primary-container, var(--app-primary));
  --tile-border: color-mix(in srgb, var(--md-sys-color-on-primary-container, var(--app-primary)) 16%, transparent);
}

.editor-icon-tile--secondary {
  --tile-bg: color-mix(
    in srgb,
    var(--md-sys-color-secondary-container, var(--app-selected)) 76%,
    var(--md-sys-color-surface-container-high, var(--app-surface-high))
  );
  --tile-fg: var(--md-sys-color-on-secondary-container, var(--app-text));
  --tile-border: color-mix(in srgb, var(--md-sys-color-on-secondary-container, var(--app-text)) 14%, transparent);
}

.editor-icon-tile--tertiary {
  --tile-bg: color-mix(in srgb, var(--md-sys-color-tertiary-container, var(--app-selected)) 90%, var(--tile-surface));
  --tile-fg: var(--md-sys-color-on-tertiary-container, var(--app-text));
  --tile-border: color-mix(in srgb, var(--md-sys-color-on-tertiary-container, var(--app-text)) 16%, transparent);
}

.editor-icon-tile--neutral {
  --tile-bg: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  --tile-fg: var(--md-sys-color-on-surface-variant, var(--app-muted));
  --tile-border: color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 62%, transparent);
}

:global(:root[data-theme="dark"]) .editor-icon-tile--primary {
  --tile-bg: color-mix(
    in srgb,
    var(--md-sys-color-primary-container, var(--app-selected)) 88%,
    var(--md-sys-color-surface-container-high, var(--app-surface-high))
  );
  --tile-fg: var(--md-sys-color-on-primary-container, var(--app-primary));
  --tile-border: color-mix(in srgb, var(--md-sys-color-on-primary-container, var(--app-primary)) 22%, transparent);
}

:global(:root[data-theme="dark"]) .editor-icon-tile--secondary {
  --tile-bg: color-mix(
    in srgb,
    var(--md-sys-color-secondary-container, var(--app-selected)) 82%,
    var(--md-sys-color-surface-container-high, var(--app-surface-high))
  );
  --tile-fg: var(--md-sys-color-on-secondary-container, var(--app-text));
  --tile-border: color-mix(in srgb, var(--md-sys-color-on-secondary-container, var(--app-text)) 20%, transparent);
}

:global(:root[data-theme="dark"]) .editor-icon-tile--tertiary {
  --tile-bg: color-mix(
    in srgb,
    var(--md-sys-color-tertiary-container, var(--app-selected)) 88%,
    var(--md-sys-color-surface-container-high, var(--app-surface-high))
  );
  --tile-fg: var(--md-sys-color-on-tertiary-container, var(--app-text));
  --tile-border: color-mix(in srgb, var(--md-sys-color-on-tertiary-container, var(--app-text)) 22%, transparent);
}

:global(:root[data-theme="dark"]) .editor-icon-tile--neutral {
  --tile-bg: color-mix(
    in srgb,
    var(--md-sys-color-surface-container-highest, var(--app-surface-high)) 88%,
    transparent
  );
  --tile-fg: var(--md-sys-color-on-surface-variant, var(--app-muted));
  --tile-border: color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent);
}

@media (prefers-reduced-motion: reduce) {
  .editor-icon-tile {
    transition: none;
  }
}

@media (forced-colors: active) {
  .editor-icon-tile {
    box-shadow: none;
    border: 1px solid CanvasText;
    background: Canvas;
    color: CanvasText;
  }
}
</style>
