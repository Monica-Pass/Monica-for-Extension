<script setup lang="ts">
import { ref } from "vue";
import { tr } from "../i18n";

const tucked = ref(false);
</script>

<template>
  <div class="card-stack-preview" :class="{ 'is-tucked': tucked }">
    <div class="card-stack-deck">
      <div class="card-stack-ghost card-stack-ghost--back" aria-hidden="true">
        <span class="ghost-pill ghost-pill--short" />
        <span class="ghost-dot" />
      </div>

      <div class="card-stack-ghost card-stack-ghost--mid" aria-hidden="true">
        <span class="ghost-pill" />
        <span class="ghost-chip" />
      </div>

      <div class="card-stack-slot">
        <slot />
      </div>

      <button
        v-if="tucked"
        type="button"
        class="card-stack-front-cover"
        :aria-label="tr('点击置顶当前卡面')"
        @click="tucked = false"
      >
        <span class="ghost-cover-head" aria-hidden="true">
          <span class="ghost-cover-badge" />
          <span class="ghost-cover-lines">
            <span class="ghost-pill ghost-pill--wide" />
            <span class="ghost-pill ghost-pill--short" />
          </span>
        </span>
        <span class="ghost-cover-number" aria-hidden="true">•••• 8042</span>
      </button>
    </div>

    <div class="card-stack-actions">
      <m3e-button
        type="button"
        variant="tonal"
        class="card-stack-depth-btn"
        :aria-pressed="tucked"
        @click="tucked = !tucked"
      >
        <m3e-icon slot="icon" :name="tucked ? 'flip_to_front' : 'layers'" />
        {{ tucked ? tr('置顶查看当前卡面') : tr('查看夹层堆叠效果') }}
      </m3e-button>
    </div>
  </div>
</template>

<style scoped>
.card-stack-preview {
  display: grid;
  gap: 12px;
  justify-items: center;
  width: 100%;
  min-width: 0;
}

.card-stack-deck {
  position: relative;
  width: 100%;
  max-width: 340px;
  min-width: 0;
  padding-top: 44px;
  transition: padding 260ms cubic-bezier(0.32, 0.72, 0, 1);
}

.card-stack-preview.is-tucked .card-stack-deck {
  padding-top: 22px;
  padding-bottom: 56px;
}

.card-stack-ghost {
  position: absolute;
  left: 0;
  right: 0;
  aspect-ratio: 1.586;
  border-radius: 24px;
  pointer-events: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 14px 18px;
  box-sizing: border-box;
  transition: transform 260ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms ease;
}

.card-stack-ghost--back {
  top: 0;
  transform: scale(0.9);
  transform-origin: top center;
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--md-sys-color-tertiary-container, #d8c8f2) 86%, var(--md-sys-color-surface-container-highest, #ddd)),
    color-mix(in srgb, var(--md-sys-color-secondary-container, #cdd9f0) 82%, var(--md-sys-color-surface-container-high, #e5e5e5))
  );
  opacity: 0.78;
  box-shadow: 0 4px 12px color-mix(in srgb, #000 10%, transparent);
}

.card-stack-ghost--mid {
  top: 22px;
  transform: scale(0.95);
  transform-origin: top center;
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--md-sys-color-primary-container, #d3e3fd) 90%, var(--md-sys-color-surface-container-highest, #e0e0e0)),
    color-mix(in srgb, var(--md-sys-color-surface-container-highest, #e3e6ed) 90%, var(--md-sys-color-primary, #3f51b5))
  );
  opacity: 0.92;
  box-shadow: 0 6px 16px color-mix(in srgb, #000 12%, transparent);
}

.card-stack-preview.is-tucked .card-stack-ghost--back {
  top: 0;
  transform: scale(0.92);
  opacity: 0.85;
}

.card-stack-preview.is-tucked .card-stack-ghost--mid {
  opacity: 0;
  transform: scale(0.96) translateY(8px);
}

.card-stack-slot {
  position: relative;
  z-index: 2;
  width: 100%;
  min-width: 0;
  transform-origin: top center;
  transition: transform 260ms cubic-bezier(0.32, 0.72, 0, 1);
}

.card-stack-preview.is-tucked .card-stack-slot {
  transform: scale(0.96);
}

.card-stack-front-cover {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 3;
  aspect-ratio: 1.586;
  width: 100%;
  border: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, #cbd5e1) 50%, transparent);
  border-radius: 24px;
  padding: 18px 20px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
  text-align: start;
  cursor: pointer;
  color: var(--md-sys-color-on-surface, var(--app-text));
  background: linear-gradient(
    145deg,
    color-mix(in srgb, var(--md-sys-color-surface-container-high, var(--app-surface-high)) 94%, var(--md-sys-color-primary-container, #d3e3fd)),
    color-mix(in srgb, var(--md-sys-color-surface-container-highest, var(--app-surface-highest)) 92%, var(--md-sys-color-secondary-container, #dbe4ff))
  );
  box-shadow: 0 10px 26px color-mix(in srgb, #000 20%, transparent);
  animation: stack-cover-enter 220ms cubic-bezier(0.32, 0.72, 0, 1);
}

.card-stack-front-cover:focus-visible {
  outline: 2px solid var(--md-sys-color-primary, var(--app-primary));
  outline-offset: 2px;
}

.ghost-cover-head {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
}

.ghost-cover-badge {
  width: 28px;
  height: 28px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--md-sys-color-primary, var(--app-primary)) 22%, transparent);
  flex: none;
}

.ghost-cover-lines {
  display: grid;
  gap: 5px;
  flex: 1;
  min-width: 0;
}

.ghost-pill {
  display: block;
  height: 8px;
  width: 42%;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 18%, transparent);
}

.ghost-pill--wide {
  width: 56%;
  height: 9px;
}

.ghost-pill--short {
  width: 30%;
  height: 7px;
  opacity: 0.7;
}

.ghost-dot {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 14%, transparent);
}

.ghost-chip {
  width: 24px;
  height: 16px;
  border-radius: 5px;
  background: color-mix(in srgb, currentColor 14%, transparent);
}

.ghost-cover-number {
  font: 500 0.85rem/1.3 var(--font-data);
  letter-spacing: 0.08em;
  opacity: 0.45;
}

.card-stack-actions {
  display: flex;
  justify-content: center;
  max-width: 100%;
}

.card-stack-depth-btn {
  max-width: 100%;
  --m3e-button-container-height: 36px;
  --m3e-button-shape-round: 999px;
}

@keyframes stack-cover-enter {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .card-stack-deck,
  .card-stack-ghost,
  .card-stack-slot,
  .card-stack-front-cover {
    transition: none;
    animation: none;
  }
}
</style>
