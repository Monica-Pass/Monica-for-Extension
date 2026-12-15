<script setup lang="ts">
import { tr } from '../i18n';
import { TRANSFER_CATEGORIES, type TransferCategory } from '../core/transfer-categories';
const props = defineProps<{ modelValue: readonly TransferCategory[]; legend: string; disabled?: boolean; counts?: Partial<Record<TransferCategory, number>> }>();
const emit = defineEmits<{ 'update:modelValue': [TransferCategory[]] }>();
const labels = () => ({ logins: tr('登录项'), otp: tr('动态验证码'), passkeys: 'Passkey', wallet: tr('钱包与身份'),
  notes: tr('安全笔记'), tokens: tr('API 密钥'), other: tr('其他项目') });
function toggle(category: TransferCategory, checked: boolean) {
  emit('update:modelValue', TRANSFER_CATEGORIES.filter(key => key === category ? checked : props.modelValue.includes(key)));
}
</script>
<template>
  <fieldset class="transfer-categories" :disabled="disabled"><legend>{{ legend }}</legend>
    <label v-for="key in TRANSFER_CATEGORIES.filter(k => !counts || counts[k])" :key="key">
      <input type="checkbox" :data-transfer-category="key" :checked="modelValue.includes(key)" @change="toggle(key, ($event.target as HTMLInputElement).checked)" />
      <span>{{ labels()[key] }}</span><span v-if="counts" class="category-count">{{ counts[key] }}</span>
    </label>
  </fieldset>
</template>
<style scoped>
.transfer-categories { display: flex; flex-wrap: wrap; gap: .25rem .75rem; border: 0; margin: 0; padding: 0; min-inline-size: 0; }
.transfer-categories legend { font-weight: 600; margin-block-end: .25rem; padding: 0; }
.transfer-categories label { display: inline-flex; align-items: center; gap: .45rem; min-height: 2.75rem; cursor: pointer; overflow-wrap: anywhere; }
.transfer-categories input { accent-color: var(--md-sys-color-primary); width: 1.125rem; height: 1.125rem; flex-shrink: 0; }
.category-count { font-variant-numeric: tabular-nums; color: var(--md-sys-color-on-surface-variant); }
</style>
