<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue';
import { generatePassword } from '../core/credential-generator';
import { tr } from '../i18n';
const emit = defineEmits<{ use: [password: string] }>();
const opened = ref(false), length = ref(20), candidate = ref(''), error = ref('');
const opener = ref<HTMLElement>();
function generate() {
  try { candidate.value = generatePassword({ length: length.value }); error.value = ''; }
  catch (cause) { candidate.value = ''; error.value = cause instanceof Error ? tr(cause.message) : tr('无法生成。'); }
}
function open() { opened.value = true; generate(); }
async function cancel() { opened.value = false; candidate.value = ''; error.value = ''; await nextTick(); opener.value?.focus(); }
function usePassword() { if (candidate.value) { emit('use', candidate.value); void cancel(); } }
onBeforeUnmount(() => { candidate.value = ''; });
</script>
<template>
  <div class="inline-password-generator">
    <m3e-button ref="opener" class="inline-generator-trigger" type="button" variant="tonal" :aria-expanded="opened" @click="opened ? cancel() : open()"><m3e-icon slot="icon" name="refresh" />{{ tr('生成密码') }}</m3e-button>
    <section v-if="opened" class="inline-generator-options" :aria-label="tr('生成密码')">
      <m3e-form-field v-field-label variant="filled" hide-subscript="always"><label slot="label">{{ tr('密码长度') }}</label><input v-model.number="length" type="number" min="1" max="128" @keydown.enter.prevent @input="generate" /></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-subscript="always"><label slot="label">{{ tr('生成结果') }}</label><textarea :value="candidate" readonly rows="2" autocomplete="off" spellcheck="false" /></m3e-form-field>
      <p v-if="error" role="alert" class="form-error">{{ error }}</p>
      <div class="inline-generator-actions"><m3e-button type="button" variant="text" @click="cancel">{{ tr('取消') }}</m3e-button><m3e-button type="button" variant="tonal" @click="generate">{{ tr('重新生成') }}</m3e-button><m3e-button type="button" variant="filled" :disabled="!candidate" @click="usePassword">{{ tr('使用此密码') }}</m3e-button></div>
    </section>
  </div>
</template>
<style scoped>
.inline-password-generator { grid-column: 1 / -1; min-width: 0; display: grid; gap: 10px; }
.inline-generator-trigger { justify-self: start; }
.inline-generator-options {
  display: grid;
  gap: 12px;
  padding: 14px;
  border-radius: 20px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
}
.inline-generator-options m3e-form-field { min-width: 0; width: 100%; }
.inline-generator-options textarea { overflow-wrap: anywhere; resize: vertical; }
.inline-generator-actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
</style>
