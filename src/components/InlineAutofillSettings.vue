<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { tr } from "../i18n";
import { INLINE_AUTOFILL_ENABLED_KEY, inlineAutofillEnabled, readInlineAutofillEnabled, setInlineAutofillEnabled } from "../autofill/inline-preferences";

const enabled = ref(true);
const ready = ref(false);
const saving = ref(false);
const error = ref(false);
const saved = ref(false);
let revision = 0;
function changed(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area !== "local" || !changes[INLINE_AUTOFILL_ENABLED_KEY]) return;
  revision++;
  enabled.value = inlineAutofillEnabled(changes[INLINE_AUTOFILL_ENABLED_KEY].newValue);
}
onMounted(async () => {
  chrome.storage.onChanged.addListener(changed);
  const current = revision;
  try {
    const value = await readInlineAutofillEnabled();
    if (current === revision) enabled.value = value;
    ready.value = true;
  } catch { error.value = true; }
});
onUnmounted(() => chrome.storage.onChanged.removeListener(changed));
async function toggle() {
  if (!ready.value || saving.value) return;
  const next = !enabled.value;
  saving.value = true;
  error.value = false;
  saved.value = false;
  try {
    await setInlineAutofillEnabled(next);
    enabled.value = next;
    saved.value = true;
  } catch { error.value = true; }
  finally { saving.value = false; }
}
</script>

<template>
  <section class="inline-autofill-setting" aria-labelledby="inline-autofill-label">
    <div class="inline-autofill-setting-row">
      <strong id="inline-autofill-label">{{ tr('表单旁自动填充') }}</strong>
      <m3e-switch :checked.prop="enabled" @beforeinput.prevent="toggle" aria-labelledby="inline-autofill-label" aria-describedby="inline-autofill-description" :disabled="!ready" :aria-busy="saving"></m3e-switch>
      <p id="inline-autofill-description">{{ tr('聚焦登录表单时，在输入框旁显示匹配的登录项。') }}</p>
    </div>
    <p v-if="error" class="form-error" role="alert">{{ tr('未能保存自动填充设置，请重试。') }}</p>
    <p v-else-if="saved" class="inline-autofill-saved" role="status">{{ tr('已保存') }}</p>
  </section>
</template>

<style scoped>
.inline-autofill-setting { min-width: 0; }
/* The component supplies its own rounded keyboard focus indicator. */
.inline-autofill-setting m3e-switch:focus-visible { outline: none; }
.inline-autofill-setting-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 16px; row-gap: 0; align-items: center; }
.inline-autofill-setting-row > p { grid-column: 1; grid-row: 2; }
.inline-autofill-setting strong { font-size: .95rem; line-height: 1.35; font-weight: 600; color: var(--md-sys-color-on-surface, var(--app-text)); overflow-wrap: anywhere; }
.inline-autofill-setting p { margin: 2px 0 0; font-size: .82rem; line-height: 1.45; overflow-wrap: anywhere; }
.inline-autofill-setting p:not(.form-error):not(.inline-autofill-saved) { color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.inline-autofill-saved { margin-top: 6px; font-size: .8rem; font-weight: 500; color: var(--md-sys-color-primary, var(--app-primary)); }
.form-error { margin-top: 6px; color: var(--md-sys-color-error, var(--app-error)); font-weight: 500; }
.inline-autofill-setting-row > m3e-switch { grid-column: 2; grid-row: 1 / span 2; align-self: center; }
</style>
