<script setup lang="ts">
import "@m3e/web/progress-indicator";
import { computed, ref } from "vue";
import { tr } from "../i18n";

const props = defineProps<{
  kind: "WIFI" | "BARCODE";
  busy: boolean;
  error?: string;
  status?: string;
}>();

const emit = defineEmits<{
  select: [file: File];
}>();

const fileInput = ref<HTMLInputElement>();

const buttonLabel = computed(() =>
  props.kind === "WIFI" ? tr("识别 Wi-Fi 二维码") : tr("识别条码图片"),
);

const errorText = computed(() => props.error?.trim() ?? "");
const statusText = computed(() => props.status?.trim() ?? "");

function openFilePicker() {
  if (props.busy) return;
  const input = fileInput.value;
  if (!input) return;
  input.value = "";
  input.click();
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file && !props.busy) {
    emit("select", file);
  }
  input.value = "";
}
</script>

<template>
  <div class="code-image-action" :aria-busy="busy ? 'true' : undefined">
    <div class="code-image-control">
      <m3e-button
        class="code-image-button"
        variant="tonal"
        type="button"
        data-editor-code-open
        :disabled="busy"
        @click="openFilePicker"
      >
        <m3e-icon slot="icon" name="qr_code_scanner" aria-hidden="true" />
        {{ buttonLabel }}
      </m3e-button>
      <input
        ref="fileInput"
        type="file"
        accept="image/*"
        hidden
        data-editor-code-file
        :disabled="busy"
        @change="onFileChange"
      />
    </div>

    <m3e-linear-progress-indicator
      v-if="busy"
      class="code-image-progress"
      indeterminate
      aria-hidden="true"
    />

    <p
      v-if="errorText"
      role="alert"
      class="code-image-feedback code-image-feedback--error"
    >
      <span>{{ errorText }}</span>
    </p>
    <p
      v-else-if="statusText"
      role="status"
      aria-live="polite"
      class="code-image-feedback code-image-feedback--status"
    >
      <m3e-icon class="code-image-feedback-icon" name="check" aria-hidden="true" />
      <span>{{ statusText }}</span>
    </p>
  </div>
</template>

<style scoped>
.code-image-action {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

.code-image-control {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
}

.code-image-button {
  max-width: 100%;
  min-width: 0;
}

.code-image-progress {
  display: block;
  width: 100%;
  min-width: 0;
}

.code-image-feedback {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  margin: 0;
  padding: 9px 12px;
  border-radius: 14px;
  box-sizing: border-box;
  font-size: 0.84rem;
  line-height: 1.45;
  min-width: 0;
  overflow-wrap: anywhere;
}

.code-image-feedback--status {
  grid-template-columns: auto minmax(0, 1fr);
  background: var(
    --md-sys-color-tertiary-container,
    var(--md-sys-color-secondary-container, var(--app-surface))
  );
  color: var(
    --md-sys-color-on-tertiary-container,
    var(--md-sys-color-on-secondary-container, var(--app-text))
  );
}

.code-image-feedback--error {
  background: var(
    --md-sys-color-error-container,
    color-mix(in srgb, var(--md-sys-color-error, #b3261e) 14%, transparent)
  );
  color: var(
    --md-sys-color-on-error-container,
    var(--md-sys-color-error, #b3261e)
  );
}

.code-image-feedback-icon {
  margin-top: 1px;
  font-size: 18px;
}

@media (max-width: 380px) {
  .code-image-feedback {
    padding: 8px 10px;
  }
}

@media (forced-colors: active) {
  .code-image-feedback {
    border: 1px solid CanvasText;
  }
}
</style>
