<script setup lang="ts">
import { ref, useId, watch } from 'vue';
import { tr } from '../i18n';

defineProps<{ label: string; autocomplete: string; minlength?: number; hint?: string }>();
const value = defineModel<string>({ required: true });
const id = useId();
const revealed = ref(false);

watch(value, (next) => {
  if (!next) revealed.value = false;
});
</script>

<template>
  <div class="settings-password-field">
    <label :for="id">{{ label }}</label>
    <m3e-form-field class="settings-password-input" variant="filled" hide-required-marker hide-subscript="always">
      <input
        :id="id"
        v-model="value"
        :type="revealed ? 'text' : 'password'"
        :autocomplete="autocomplete"
        :minlength="minlength"
        :aria-describedby="hint ? `${id}-hint` : undefined"
      />
      <m3e-icon-button
        slot="suffix"
        type="button"
        class="settings-password-toggle"
        :aria-label="revealed ? tr('隐藏密码') : tr('显示密码')"
        :aria-pressed="revealed"
        @click="revealed = !revealed"
      >
        <m3e-icon :name="revealed ? 'visibility_off' : 'visibility'" aria-hidden="true" />
      </m3e-icon-button>
    </m3e-form-field>
    <small v-if="hint" :id="`${id}-hint`">{{ hint }}</small>
  </div>
</template>

<style scoped>
.settings-password-field {
  display: grid;
  gap: 5px;
  min-width: 0;
}
.settings-password-input {
  width: 100%;
  min-width: 0;
  --m3e-form-field-container-shape: 16px;
  --m3e-form-field-container-color: var(--settings-field-surface, var(--md-sys-color-surface-container-highest, var(--app-surface-high)));
  --m3e-form-field-font-size: .9375rem;
  --m3e-form-field-line-height: 1.35;
  --md-sys-density-scale: -2;
}
.settings-password-input input {
  width: 100%;
  min-width: 0;
  font: inherit;
  color: inherit;
}
.settings-password-toggle {
  --m3e-icon-button-icon-size: 20px;
}
label, small {
  overflow-wrap: anywhere;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  padding-inline: 2px;
}
label {
  font-size: .8125rem;
  font-weight: 500;
  line-height: 1.35;
}
.settings-password-field:has(input:disabled) label {
  opacity: .62;
}
small {
  font-size: .78rem;
  line-height: 1.4;
}
@media (max-width: 480px) {
  .settings-password-field {
    gap: 4px;
  }
  label {
    font-size: .78rem;
    line-height: 1.3;
  }
}
</style>
