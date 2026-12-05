<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import M3eIconBadge from './M3eIconBadge.vue';
import SettingsPasswordField from './SettingsPasswordField.vue';
import { MIN_MASTER_PASSWORD_LENGTH } from '../security/master-password-policy';
import type { VaultExportResult } from '../security/authenticated-export';

const props = defineProps<{ format: 'plaintext' | 'encrypted'; mode: 'master-password' | 'device-key' | 'unknown'; helloAvailable: boolean; count: number; recoveryId?: string; title?: string; description?: string }>();
const emit = defineEmits<{ close: []; exported: [value: VaultExportResult] }>();
const password = ref(''), backupPassword = ref(''), confirmation = ref(''), error = ref(''), busy = ref(false);
let active = true;
function close() { active = false; password.value = backupPassword.value = confirmation.value = ''; emit('close'); }
onBeforeUnmount(() => { active = false; password.value = backupPassword.value = confirmation.value = ''; });
async function submit() {
  if (busy.value) return;
  error.value = '';
  if (props.mode === 'device-key' && !props.helloAvailable) return;
  if (props.format === 'encrypted' && backupPassword.value !== confirmation.value) { error.value = tr('两次输入的备份密码不一致。'); return; }
  busy.value = true;
  const input = { format: props.format, masterPassword: password.value, backupPassword: props.format === 'encrypted' ? backupPassword.value : undefined, recoveryId: props.recoveryId, confirmed: true as const };
  password.value = backupPassword.value = confirmation.value = '';
  try {
    const result = await vaultClient.authenticatedExport(input);
    if (active) { emit('exported', result); close(); }
  } catch (cause) { if (active) error.value = cause instanceof Error ? cause.message : tr('导出失败，请重试。'); }
  finally { input.masterPassword = ''; input.backupPassword = undefined; busy.value = false; }
}
</script>

<template>
  <div class="modal-backdrop" role="presentation" @mousedown.self="close">
    <section class="editor-dialog backup-password-dialog" role="dialog" aria-modal="true" aria-labelledby="authenticated-export-title">
      <header class="export-dialog-header">
        <div class="export-dialog-heading">
          <M3eIconBadge class="export-dialog-badge" :tone="format === 'encrypted' ? 'tertiary' : 'primary'" size="36px" icon-size="19px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon :name="format === 'encrypted' ? 'encrypted' : 'download'" />
          </M3eIconBadge>
          <h2 id="authenticated-export-title">{{ title || tr(format === 'plaintext' ? '导出明文 JSON' : '导出加密整库备份') }}</h2>
        </div>
        <m3e-icon-button :aria-label="tr('关闭')" @click="close"><m3e-icon name="close" /></m3e-icon-button>
      </header>
      <form class="editor-form export-dialog-form" @submit.prevent="submit">
        <div class="export-dialog-body">
          <div class="export-context-card" :class="{ 'is-plaintext': format === 'plaintext' }">
            <m3e-icon :name="format === 'plaintext' ? 'warning' : 'info'" aria-hidden="true" />
            <div class="export-context-copy">
              <p class="export-context-lead">{{ tr('每次导出都需要重新验证身份。') }}</p>
              <p v-if="format === 'plaintext'" class="settings-safety-note">{{ description || tr('导出全部 {0} 个未归档项目，包含密码等敏感信息；不含回收站、附件文件与连接配置。', {0: count}) }}</p>
              <p v-else class="supporting">{{ recoveryId ? tr('导出选中的历史恢复副本。不会替换当前库，也不会撤回远端已完成的修改。') : tr('完整备份包含项目、连接配置与本地附件。独立备份密码用于恢复，与当前主密码互不影响。') }}</p>
            </div>
          </div>
          <div class="export-fields-well">
            <SettingsPasswordField v-if="mode === 'master-password'" v-model="password" :label="tr('当前主密码')" autocomplete="current-password" />
            <p v-else-if="helloAvailable" class="export-hello-note"><m3e-icon name="fingerprint" aria-hidden="true" /><span>{{ tr('继续后，Windows Hello 将验证你的身份。') }}</span></p>
            <p v-else class="form-error export-error-banner" role="alert"><m3e-icon name="error" aria-hidden="true" /><span>{{ tr('请先在解锁与保护中设置主密码或注册 Windows Hello，再验证导出。') }}</span></p>
            <template v-if="format === 'encrypted'">
              <SettingsPasswordField v-model="backupPassword" :label="tr('备份密码 *')" :minlength="MIN_MASTER_PASSWORD_LENGTH" autocomplete="new-password" />
              <SettingsPasswordField v-model="confirmation" :label="tr('确认备份密码 *')" :minlength="MIN_MASTER_PASSWORD_LENGTH" autocomplete="new-password" />
            </template>
          </div>
          <p v-if="error" class="form-error export-error-banner" role="alert"><m3e-icon name="error" aria-hidden="true" /><span>{{ error }}</span></p>
        </div>
        <footer class="export-dialog-footer">
          <m3e-button variant="text" type="button" @click="close">{{ tr('取消') }}</m3e-button>
          <m3e-button variant="filled" type="submit" :disabled="busy || mode === 'unknown' || mode === 'device-key' && !helloAvailable || mode === 'master-password' && !password || format === 'encrypted' && (!backupPassword || !confirmation)">
            <m3e-icon slot="icon" name="fingerprint" aria-hidden="true" />
            {{ busy ? tr('正在验证…') : tr('验证并导出') }}
          </m3e-button>
        </footer>
      </form>
    </section>
  </div>
</template>

<style scoped>
.backup-password-dialog {
  width: min(34rem, calc(100vw - 16px));
  max-height: calc(100dvh - 16px);
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 26px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
}
.export-dialog-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0;
  padding: 14px 16px 12px 20px;
  border-bottom: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 48%, transparent);
}
.export-dialog-heading {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.export-dialog-heading h2 {
  margin: 0;
  font-size: clamp(1rem, 0.92rem + 0.35vw, 1.18rem);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.export-dialog-form {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  gap: 0;
}
.export-dialog-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: grid;
  align-content: start;
  gap: 10px;
  padding: 12px 20px 14px;
}
.export-context-card {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.export-context-card.is-plaintext {
  background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
}
.export-context-card > m3e-icon {
  --m3e-icon-size: 18px;
  margin-top: 1px;
  color: var(--md-sys-color-primary);
}
.export-context-card.is-plaintext > m3e-icon {
  color: inherit;
}
.export-context-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.export-context-copy p {
  margin: 0;
  font-size: .8rem;
  line-height: 1.4;
}
.export-context-lead {
  font-weight: 600;
  color: var(--md-sys-color-on-surface);
}
.export-context-card.is-plaintext .export-context-lead,
.export-context-card.is-plaintext .settings-safety-note {
  color: inherit;
}
.export-fields-well {
  display: grid;
  gap: 8px;
  min-width: 0;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
}
.export-hello-note {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: .84rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface-variant);
}
.export-hello-note m3e-icon { --m3e-icon-size: 18px; color: var(--md-sys-color-primary); flex: 0 0 auto; }
.export-error-banner {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-size: .82rem;
  line-height: 1.4;
  font-weight: 500;
}
.export-error-banner m3e-icon { --m3e-icon-size: 18px; margin-top: 1px; }
.export-dialog-footer {
  flex: 0 0 auto;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 20px 14px;
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 48%, transparent);
}
@media (max-width: 480px) {
  .backup-password-dialog { border-radius: 22px; }
  .export-dialog-header { padding: 10px 12px 8px 14px; }
  .export-dialog-body { padding: 10px 14px; gap: 8px; }
  .export-fields-well { padding: 10px 12px; }
  .export-dialog-footer { padding: 8px 14px 12px; }
  .export-dialog-footer m3e-button { flex: 1 1 auto; }
}
@media (max-width: 380px) {
  .export-dialog-badge { display: none; }
}
</style>
