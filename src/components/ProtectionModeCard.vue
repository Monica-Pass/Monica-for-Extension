<script setup lang="ts">
import { computed } from 'vue';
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

const emit = defineEmits<{ submit: [] }>();

const currentPassword = defineModel<string>('currentPassword', { required: true });
const newPassword = defineModel<string>('newPassword', { required: true });
const confirmation = defineModel<string>('confirmation', { required: true });

function submit() {
  if (!props.busy) emit('submit');
}

const badgeTone = computed(() => props.mode === 'device-key' ? 'secondary' : 'primary');
const badgeIcon = computed(() => props.mode === 'device-key' ? 'devices' : 'shield_lock');
const modeLabel = computed(() =>
  props.mode === 'device-key' ? tr('设备密钥') : props.mode === 'master-password' ? tr('主密码') : tr('未知')
);
const subtitle = computed(() =>
  props.mode === 'device-key'
    ? tr('当前为设备密钥保护')
    : props.mode === 'master-password'
      ? tr('当前为主密码保护')
      : tr('管理密码库保护方式')
);
</script>

<template>
  <section class="settings-content protection-mode-card" aria-labelledby="settings-protection-heading">
    <header class="protection-card-head">
      <M3eIconBadge class="protection-card-badge" :tone="badgeTone" size="38px" icon-size="20px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon :name="badgeIcon" />
      </M3eIconBadge>
      <div class="protection-card-copy">
        <h2 id="settings-protection-heading">{{ tr('更改保护方式') }}</h2>
        <p>{{ subtitle }}</p>
      </div>
      <span class="protection-mode-pill" :class="{ 'is-device-key': mode === 'device-key' }">
        <m3e-icon :name="badgeIcon" aria-hidden="true" />
        <span>{{ modeLabel }}</span>
      </span>
    </header>

    <form class="protection-form-well" @submit.prevent="submit">
      <SettingsPasswordField
        v-model="currentPassword"
        :label="tr('当前主密码（设备密钥模式留空）')"
        autocomplete="current-password"
      />
      <div class="protection-password-pair">
        <SettingsPasswordField
          v-model="newPassword"
          :label="tr('新主密码（可选）')"
          :hint="tr('留空新主密码并保存可切换为设备密钥模式。')"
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
        <m3e-button type="submit" variant="filled" :disabled="busy" @click.prevent="submit">
          <m3e-icon slot="icon" name="key_vertical" aria-hidden="true" />
          {{ saving ? tr('正在重新加密…') : tr('更改主密码') }}
        </m3e-button>
      </div>
      <p v-if="error" class="form-error protection-error-banner" role="alert">{{ error }}</p>
    </form>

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
  gap: 12px;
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
  gap: 2px;
}
.protection-card-copy h2 {
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.protection-card-copy p {
  font-size: .82rem;
  color: var(--md-sys-color-on-surface-variant);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.protection-mode-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
  font-size: .78rem;
  font-weight: 600;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.protection-mode-pill m3e-icon {
  --m3e-icon-size: 15px;
  flex: 0 0 auto;
}
.protection-mode-pill.is-device-key {
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
}
.protection-form-well {
  display: grid;
  gap: 10px;
  min-width: 0;
  padding: 14px 16px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
}
.protection-password-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 10px 12px;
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
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-size: .84rem;
  line-height: 1.45;
  font-weight: 500;
}
.protection-disclosure {
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant) 50%, transparent);
  border-radius: 0;
  background: transparent;
  --m3e-expansion-panel-container-color: transparent;
  --m3e-expansion-panel-shape: 12px;
  --m3e-expansion-panel-open-shape: 12px;
  --m3e-expansion-header-collapsed-height: auto;
  --m3e-expansion-header-expanded-height: auto;
  --m3e-expansion-header-padding-left: 4px;
  --m3e-expansion-header-padding-right: 10px;
  --m3e-expansion-panel-content-padding: 0 4px 6px;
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
  .protection-mode-pill {
    grid-column: 1 / -1;
    justify-self: start;
  }
  .protection-form-well {
    padding: 12px;
  }
  .protection-form-actions m3e-button {
    width: 100%;
  }
}
</style>
