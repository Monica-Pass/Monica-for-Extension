<script setup lang="ts">
import "@m3e/web/progress-indicator";
import { computed, useId } from "vue";
import { tr } from "../i18n";

const props = defineProps<{
  code: string;
  remaining?: number;
  period?: number;
  counter?: string;
}>();

const headingId = useId();
const hasCountdown = computed(() => props.remaining !== undefined && Boolean(props.period));
const isUrgent = computed(
  () =>
    hasCountdown.value &&
    props.remaining! <= Math.min(5, Math.max(1, Math.floor(props.period! / 4))),
);
</script>

<template>
  <section
    class="otp-preview"
    data-editor-otp-preview
    :aria-labelledby="headingId"
  >
    <div class="otp-preview-head">
      <div class="otp-preview-heading">
        <m3e-icon class="otp-preview-icon" name="vpn_key" aria-hidden="true" />
        <span :id="headingId" class="otp-preview-title">{{ tr("验证码预览") }}</span>
      </div>

      <div v-if="hasCountdown || counter" class="otp-preview-meta">
        <span
          v-if="hasCountdown"
          class="otp-preview-pill"
          :class="{ 'otp-preview-pill--urgent': isUrgent }"
        >
          {{ tr("{0} 秒", { 0: remaining }) }}
        </span>
        <span v-if="counter" class="otp-preview-pill">{{ tr("计数 {0}", { 0: counter }) }}</span>
      </div>
    </div>

    <div class="otp-preview-code-surface">
      <span class="otp-preview-code" data-editor-otp-code>{{ code }}</span>
    </div>

    <div v-if="hasCountdown" class="otp-preview-progress">
      <m3e-linear-progress-indicator
        variant="wavy"
        :value.prop="remaining"
        :max.prop="period"
        :aria-label="tr('验证码刷新倒计时')"
        :aria-valuetext="tr('{0} 秒', { 0: remaining })"
      />
    </div>
  </section>
</template>

<style scoped>
.otp-preview {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  min-width: 0;
  max-width: 100%;
  padding: 12px 14px;
  border-radius: 20px;
  box-sizing: border-box;
  background: var(--md-sys-color-surface-container-low, var(--app-surface));
  color: var(--md-sys-color-on-surface, var(--app-text));
}

.otp-preview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  min-width: 0;
}

.otp-preview-heading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.otp-preview-icon {
  flex: 0 0 auto;
  font-size: 18px;
  color: var(--md-sys-color-primary, currentColor);
}

.otp-preview-title {
  font-size: 0.82rem;
  font-weight: 600;
  line-height: 1.35;
  color: var(--md-sys-color-on-surface-variant, var(--app-text));
  overflow-wrap: anywhere;
}

.otp-preview-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}

.otp-preview-pill {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  background: var(
    --md-sys-color-secondary-container,
    var(--md-sys-color-surface-container-high, var(--app-surface))
  );
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  transition: background-color 160ms ease, color 160ms ease;
}

.otp-preview-pill--urgent {
  background: var(
    --md-sys-color-error-container,
    color-mix(in srgb, var(--md-sys-color-error, #b3261e) 14%, transparent)
  );
  color: var(
    --md-sys-color-on-error-container,
    var(--md-sys-color-error, #b3261e)
  );
}

.otp-preview-code-surface {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px 14px;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(
    --md-sys-color-surface-container,
    var(--md-sys-color-surface-container-high, var(--app-surface))
  );
}

.otp-preview-code {
  min-width: 0;
  max-width: 100%;
  font-family: ui-monospace, "Cascadia Mono", "Segoe UI Mono", Consolas, monospace;
  font-size: clamp(1.25rem, 1.1rem + 0.8vw, 1.6rem);
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: 0.14em;
  font-variant-numeric: tabular-nums;
  text-transform: none;
  color: var(--md-sys-color-on-surface, var(--app-text));
  overflow-wrap: anywhere;
  word-break: break-word;
  direction: ltr;
  unicode-bidi: isolate;
}

.otp-preview-progress {
  display: block;
  min-width: 0;
  width: 100%;
}

.otp-preview-progress m3e-linear-progress-indicator {
  display: block;
  width: 100%;
}

@media (max-width: 380px) {
  .otp-preview {
    padding: 10px 12px;
    border-radius: 16px;
  }

  .otp-preview-code-surface {
    padding: 8px 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .otp-preview-pill {
    transition: none;
  }
}

@media (forced-colors: active) {
  .otp-preview,
  .otp-preview-code-surface,
  .otp-preview-pill {
    border: 1px solid CanvasText;
  }
}
</style>
