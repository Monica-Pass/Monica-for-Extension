<script setup lang="ts">
import { onMounted, onUnmounted, ref, useId } from "vue";
import { tr } from "../i18n";
import { vaultClient } from "../runtime/client";

const id = useId();
const labelId = `${id}-label`;
const descriptionId = `${id}-description`;

const enabled = ref(false);
const ready = ref(false);
const saving = ref(false);
const error = ref<"load" | "save" | null>(null);
let active = true;

onMounted(async () => {
  try {
    const value = await vaultClient.getPasskeyPrfCreationEnabled();
    if (!active) return;
    enabled.value = Boolean(value);
    ready.value = true;
  } catch {
    if (active) error.value = "load";
  }
});

onUnmounted(() => {
  active = false;
});

async function toggle(): Promise<void> {
  if (!ready.value || saving.value) return;
  const next = !enabled.value;
  saving.value = true;
  error.value = null;
  try {
    const persisted = await vaultClient.setPasskeyPrfCreationEnabled(next);
    if (!active) return;
    enabled.value = Boolean(persisted);
  } catch {
    if (active) error.value = "save";
  } finally {
    if (active) saving.value = false;
  }
}
</script>

<template>
  <section class="passkey-prf-setting" :aria-labelledby="labelId">
    <div class="passkey-prf-row">
      <strong :id="labelId">{{ tr('为新 Passkey 启用 PRF') }}</strong>
      <m3e-switch
        :checked.prop="enabled"
        :disabled="!ready"
        :aria-busy="saving"
        :aria-labelledby="labelId"
        :aria-describedby="descriptionId"
        @beforeinput.prevent="toggle"
      ></m3e-switch>
      <p :id="descriptionId">{{ tr('仅适用于支持 PRF 的网站和密码库。现有 Passkey 不受影响。') }}</p>
    </div>
    <p v-if="error" class="form-error" role="alert">
      {{ error === 'load' ? tr('未能读取 PRF 设置。') : tr('未能保存 PRF 设置，请重试。') }}
    </p>
  </section>
</template>

<style scoped>
.passkey-prf-setting {
  min-width: 0;
}
/* The switch renders its own rounded Material focus ring. */
.passkey-prf-setting m3e-switch:focus-visible {
  outline: none;
}
.passkey-prf-setting m3e-switch[aria-busy="true"] {
  cursor: progress;
}
.passkey-prf-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 16px;
  row-gap: 0;
}
.passkey-prf-row > strong {
  grid-column: 1;
  grid-row: 1;
  font-size: .95rem;
  line-height: 1.35;
  font-weight: 600;
  color: var(--md-sys-color-on-surface, var(--app-text));
  overflow-wrap: anywhere;
}
.passkey-prf-row > p {
  grid-column: 1;
  grid-row: 2;
  margin: 2px 0 0;
  font-size: .82rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}
.passkey-prf-row > m3e-switch {
  grid-column: 2;
  grid-row: 1 / span 2;
  align-self: center;
}
.form-error {
  margin: 6px 0 0;
  font-size: .82rem;
  line-height: 1.45;
  color: var(--md-sys-color-error, var(--app-error));
  font-weight: 500;
  overflow-wrap: anywhere;
}
@media (max-width: 300px) {
  .passkey-prf-row {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 8px;
  }
  .passkey-prf-row > m3e-switch {
    grid-column: 1;
    grid-row: 3;
    justify-self: end;
  }
}
</style>
