<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { tr } from '../i18n';
import M3eIconBadge from './M3eIconBadge.vue';
import SettingsPasswordField from './SettingsPasswordField.vue';

const props = defineProps<{
  mode: 'master-password' | 'device-key' | 'unknown';
  minLength: number;
  busy: boolean;
  saving: boolean;
  error: string;
}>();

const emit = defineEmits<{ submit: []; dismiss: [] }>();

const currentPassword = defineModel<string>('currentPassword', { required: true });
const newPassword = defineModel<string>('newPassword', { required: true });
const confirmation = defineModel<string>('confirmation', { required: true });
const expanded = ref(false);
const formId = useId();
const deviceKey = computed(() => props.mode === 'device-key');

function submit() {
  if (!props.busy && (!deviceKey.value || newPassword.value)) emit('submit');
}

function toggleChange() {
  if (props.busy) return;
  expanded.value = !expanded.value;
  if (expanded.value) return;
  currentPassword.value = newPassword.value = confirmation.value = '';
  emit('dismiss');
}

const badgeTone = computed(() => props.mode === 'device-key' ? 'secondary' : 'primary');
const badgeIcon = computed(() => props.mode === 'device-key' ? 'devices' : 'shield_lock');
const modeLabel = computed(() =>
  props.mode === 'device-key' ? tr('设备密钥') : props.mode === 'master-password' ? tr('主密码') : tr('未知')
);
</script>

<template>
  <section class="settings-content protection-mode-card" aria-labelledby="settings-protection-heading">
    <header class="protection-card-head">
      <M3eIconBadge class="protection-card-badge" :tone="badgeTone" size="38px" icon-size="20px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon :name="badgeIcon" />
      </M3eIconBadge>
      <div class="protection-card-copy">
        <h2 id="settings-protection-heading">{{ tr('保护方式') }}</h2>
        <p class="protection-mode-pill" :class="`is-${mode}`">{{ modeLabel }}</p>
      </div>
      <m3e-button class="protection-change-button" type="button" :variant="expanded ? 'text' : 'tonal'" :disabled="busy" :aria-controls="formId" :aria-expanded="expanded" @click="toggleChange">
        {{ expanded ? tr('取消') : tr('更改保护方式') }}
      </m3e-button>
    </header>

    <div :id="formId" :hidden="!expanded">
    <form v-if="expanded" class="protection-form-well" @submit.prevent="submit">
      <SettingsPasswordField
        v-if="!deviceKey"
        v-model="currentPassword"
        :label="tr('当前主密码')"
        :hint="mode === 'unknown' ? tr('设备密钥模式可留空解锁。') : undefined"
        autocomplete="current-password"
      />
      <div class="protection-password-pair">
        <SettingsPasswordField
          v-model="newPassword"
          :label="tr(deviceKey ? '新主密码' : '新主密码（可选）')"
          :hint="deviceKey ? undefined : tr('留空新主密码并保存可切换为设备密钥模式。')"
          :minlength="newPassword ? minLength : undefined"
          autocomplete="new-password"
        />
        <SettingsPasswordField
          v-model="confirmation"
          :label="tr('确认新主密码')"
          :minlength="confirmation ? minLength : undefined"
          autocomplete="new-password"
        />
      </div>
      <div class="protection-form-actions">
        <m3e-button type="submit" variant="filled" :disabled="busy || deviceKey && !newPassword" @click.prevent="submit">
          <m3e-icon slot="icon" name="key_vertical" aria-hidden="true" />
          {{ saving ? tr('正在重新加密…') : tr('保存保护方式') }}
        </m3e-button>
      </div>
      <p v-if="error" class="form-error protection-error-banner" role="alert"><m3e-icon name="error" aria-hidden="true" /><span>{{ error }}</span></p>
    </form>
    </div>

    <m3e-expansion-panel class="protection-disclosure">
      <span slot="header" class="protection-disclosure-header">
        <m3e-icon name="info" aria-hidden="true" />
        <span>{{ tr('保护方式说明') }}</span>
      </span>
      <div class="protection-disclosure-body">
        <p>{{ tr('建议使用长而独立的主密码；设备密钥模式依赖浏览器与操作系统保护。') }}</p>
      </div>
    </m3e-expansion-panel>
  </section>
</template>

<style scoped>
.protection-mode-card {
  display: grid;
  gap: 14px;
  min-width: 0;
}
h2, p {
  margin: 0;
}
.protection-card-head {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.protection-card-copy {
  min-width: 0;
  display: grid;
  justify-items: start;
  gap: 4px;
}
.protection-card-copy h2 {
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.protection-mode-pill {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  max-width: 100%;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: .76rem;
  font-weight: 600;
  line-height: 1.4;
  overflow-wrap: anywhere;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.protection-mode-pill.is-master-password {
  background: var(--md-sys-color-primary-container, var(--app-selected));
  color: var(--md-sys-color-on-primary-container, var(--app-text));
}
.protection-mode-pill.is-device-key {
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
}
.protection-change-button {
  justify-self: start;
  min-width: 0;
  max-width: 100%;
}
.protection-form-well {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: 4px 0 0;
  border-radius: 0;
  background: transparent;
}
.protection-password-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 12px;
  min-width: 0;
}
.protection-form-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding-top: 2px;
}
.protection-form-actions m3e-button {
  max-width: 100%;
}
.protection-error-banner {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-size: .84rem;
  line-height: 1.45;
  font-weight: 500;
}
.protection-error-banner m3e-icon {
  --m3e-icon-size: 18px;
  margin-top: 1px;
  flex: 0 0 auto;
}
.protection-disclosure {
  border: 0;
  border-radius: 18px;
  background: transparent;
  --m3e-expansion-panel-container-color: transparent;
  --m3e-expansion-panel-shape: 18px;
  --m3e-expansion-panel-open-shape: 20px;
  --m3e-expansion-header-collapsed-height: auto;
  --m3e-expansion-header-expanded-height: auto;
  --m3e-expansion-header-padding-left: 8px;
  --m3e-expansion-header-padding-right: 12px;
  --m3e-expansion-panel-content-padding: 0 12px 12px;
}
.protection-disclosure[open] {
  --m3e-expansion-panel-container-color: var(--md-sys-color-surface-container, var(--app-surface-low));
}
.protection-disclosure-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: .84rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant);
}
.protection-disclosure-header m3e-icon {
  --m3e-icon-size: 18px;
  flex: 0 0 auto;
}
.protection-disclosure-body {
  display: grid;
  gap: 6px;
}
.protection-disclosure-body p {
  font-size: .82rem;
  line-height: 1.55;
  color: var(--md-sys-color-on-surface-variant);
  overflow-wrap: anywhere;
}
@media (max-width: 620px) {
  .protection-password-pair {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 520px) {
  .protection-card-head {
    grid-template-columns: 38px minmax(0, 1fr);
  }
  .protection-change-button {
    grid-column: 1 / -1;
  }
  .protection-form-actions m3e-button {
    width: 100%;
  }
}
@media (forced-colors: active) {
  .protection-mode-pill,
  .protection-error-banner,
  .protection-disclosure[open] {
    border: 1px solid CanvasText;
  }
}
</style>
