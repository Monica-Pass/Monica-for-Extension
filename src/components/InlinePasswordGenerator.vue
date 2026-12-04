<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { generatePassword } from '../core/credential-generator';
import { tr } from '../i18n';

const props = defineProps<{ hideTrigger?: boolean }>();
const emit = defineEmits<{ use: [password: string] }>();
const opened = defineModel<boolean>('open', { default: false });
const length = ref(20), candidate = ref(''), error = ref('');
const opener = ref<HTMLElement>();
let externalOpener: HTMLElement | undefined;

function generate() {
  try { candidate.value = generatePassword({ length: length.value }); error.value = ''; }
  catch (cause) { candidate.value = ''; error.value = cause instanceof Error ? tr(cause.message) : tr('无法生成。'); }
}

watch(opened, (isOpen) => {
  if (isOpen) {
    // The compact form owns its refresh button. Remember that focus position
    // before the generated fields mount, including a button inside a dialog.
    let focused = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    externalOpener = focused instanceof HTMLElement ? focused : undefined;
    if (!candidate.value) generate();
  } else {
    candidate.value = '';
    error.value = '';
  }
}, { immediate: true });

function openGenerator() { opened.value = true; }
async function cancel() {
  opened.value = false;
  candidate.value = '';
  error.value = '';
  await nextTick();
  const target = props.hideTrigger ? externalOpener : opener.value;
  if (target?.isConnected) target.focus({ preventScroll: true });
  externalOpener = undefined;
}
function usePassword() {
  if (candidate.value) {
    emit('use', candidate.value);
    void cancel();
  }
}
onBeforeUnmount(() => { candidate.value = ''; });
</script>
<template>
  <div v-if="!hideTrigger || opened" class="inline-password-generator" :class="{ 'is-embedded': hideTrigger }">
    <m3e-button v-if="!hideTrigger" ref="opener" class="inline-generator-trigger" type="button" variant="tonal" :aria-expanded="opened" @click="opened ? cancel() : openGenerator()"><m3e-icon slot="icon" name="refresh" />{{ tr('生成密码') }}</m3e-button>
    <section v-if="opened" class="inline-generator-options" :aria-label="tr('生成密码')">
      <m3e-form-field v-field-label variant="filled" hide-subscript="always"><label slot="label">{{ tr('密码长度') }}</label><input v-model.number="length" type="number" min="1" max="128" @keydown.enter.prevent @input="generate" /></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-subscript="always"><label slot="label">{{ tr('生成结果') }}</label><textarea :value="candidate" readonly rows="2" autocomplete="off" spellcheck="false" /></m3e-form-field>
      <p v-if="error" role="alert" class="form-error">{{ error }}</p>
      <div class="inline-generator-actions"><m3e-button type="button" variant="text" @click="cancel">{{ tr('取消') }}</m3e-button><m3e-button type="button" variant="tonal" @click="generate">{{ tr('重新生成') }}</m3e-button><m3e-button type="button" variant="filled" :disabled="!candidate" @click="usePassword">{{ tr('使用此密码') }}</m3e-button></div>
    </section>
  </div>
</template>
<style scoped>
.inline-password-generator { grid-column: 1 / -1; min-width: 0; display: grid; gap: 8px; }
.inline-generator-trigger { justify-self: start; }
.inline-generator-options {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
}
.is-embedded .inline-generator-options {
  border-radius: 8px;
}
.inline-generator-options m3e-form-field { min-width: 0; width: 100%; --m3e-form-field-container-shape: 14px; }
.inline-generator-options textarea { overflow-wrap: anywhere; resize: vertical; font-family: var(--font-data); }
.inline-generator-actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
</style>
