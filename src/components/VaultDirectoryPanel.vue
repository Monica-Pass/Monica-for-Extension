<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { locale, tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import {
  chooseVaultDirectory,
  discardDirectorySelection,
  requestVaultDirectoryPermission,
  supportsVaultDirectory,
  type VaultDirectoryStatus
} from '../security/vault-directory';
import { MIN_MASTER_PASSWORD_LENGTH } from '../security/master-password-policy';
import type { IconTone } from '../lib/m3e-icon-tones';
import M3eIconBadge from './M3eIconBadge.vue';
import SettingsPasswordField from './SettingsPasswordField.vue';

const props = defineProps<{
  mode: 'master-password' | 'device-key' | 'unknown';
  helloAvailable: boolean;
}>();

const headingId = useId();
const formId = useId();
const supported = supportsVaultDirectory();

const status = ref<VaultDirectoryStatus>();
const busyAction = ref<'' | 'load' | 'configure' | 'regrant' | 'flush' | 'disable'>('');
const configuring = ref(false);
const confirmingDisable = ref(false);
const confirmed = ref(false);

const masterPassword = ref('');
const backupPassword = ref('');
const backupConfirmation = ref('');

const error = ref('');
const notice = ref('');
let active = true;

const busy = computed(() => busyAction.value !== '');
const enabled = computed(() => Boolean(status.value?.enabled));
const problem = computed(() => (enabled.value ? status.value?.problem : undefined));
const healthyEnabled = computed(() => enabled.value && !problem.value);

const canAuthenticate = computed(() => {
  if (props.mode === 'master-password') return masterPassword.value.length > 0;
  if (props.mode === 'device-key') return props.helloAvailable;
  return false;
});

const canSubmitConfigure = computed(
  () =>
    supported &&
    canAuthenticate.value &&
    confirmed.value &&
    backupPassword.value.length > 0 &&
    backupConfirmation.value.length > 0
);

const badgeTone = computed<IconTone>(() => {
  if (!supported) return 'surface';
  if (problem.value === 'permission' || problem.value === 'conflict' || problem.value === 'reconnect') {
    return 'error';
  }
  if (problem.value === 'pending') return 'tertiary';
  if (enabled.value) return 'primary';
  return 'secondary';
});

const badgeIcon = computed(() => {
  if (!supported) return 'folder_off';
  if (problem.value === 'permission' || problem.value === 'conflict' || problem.value === 'reconnect') {
    return 'warning';
  }
  if (problem.value === 'pending') return 'schedule';
  return 'folder_managed';
});

const statusPillTone = computed<'neutral' | 'active' | 'warning' | 'error'>(() => {
  if (!supported || !status.value || !enabled.value) return 'neutral';
  if (problem.value === 'pending') return 'warning';
  if (problem.value) return 'error';
  return 'active';
});

const statusPillLabel = computed(() => {
  if (!supported) return tr('当前环境不支持');
  if (!status.value) return tr('正在检查…');
  if (!enabled.value) return tr('未配置');
  switch (problem.value) {
    case 'permission':
      return tr('需要授权');
    case 'conflict':
      return tr('冲突');
    case 'pending':
      return tr('等待写入');
    case 'reconnect':
      return tr('需要重连');
    default:
      return tr('已启用');
  }
});

const problemMessage = computed(() => {
  switch (problem.value) {
    case 'permission':
      return tr('目录写入权限已失效，请重新授权以继续自动写入。');
    case 'conflict':
      return tr('目录中的加密文件与当前工作副本存在冲突，请检查外部文件后再写入或更换目录。');
    case 'pending':
      return tr('有未写入外部目录的更改，点击立即写入以重试。');
    case 'reconnect':
      return tr('无法访问原目录，请重新选择目录以恢复连接。');
    default:
      return '';
  }
});

const formattedSavedAt = computed(() => {
  const raw = status.value?.savedAt;
  if (!raw) return tr('尚未写入');
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? raw : parsed.toLocaleString(locale.value);
});

function wipePasswords() {
  masterPassword.value = '';
  backupPassword.value = '';
  backupConfirmation.value = '';
}

function errorName(cause: unknown): string {
  if (cause instanceof DOMException) return cause.name;
  if (typeof cause === 'object' && cause !== null && 'name' in cause) {
    const candidate = (cause as { name?: unknown }).name;
    return typeof candidate === 'string' ? candidate : '';
  }
  return '';
}

function isAbortError(cause: unknown): boolean {
  return errorName(cause) === 'AbortError';
}

function isPermissionError(cause: unknown): boolean {
  const name = errorName(cause);
  return name === 'NotAllowedError' || name === 'SecurityError';
}

function openConfigure() {
  if (busy.value || !supported) return;
  confirmingDisable.value = false;
  configuring.value = true;
  confirmed.value = false;
  error.value = '';
  notice.value = '';
  wipePasswords();
}

function closeConfigure() {
  configuring.value = false;
  confirmed.value = false;
  error.value = '';
  wipePasswords();
}

function openDisableConfirm() {
  if (busy.value || !supported || !enabled.value) return;
  closeConfigure();
  confirmingDisable.value = true;
  error.value = '';
  notice.value = '';
}

async function loadStatus() {
  if (!supported || busy.value) return;
  busyAction.value = 'load';
  error.value = '';
  try {
    const next = await vaultClient.vaultDirectoryStatus();
    if (active) {
      status.value = next;
      if (!next.enabled) confirmingDisable.value = false;
    }
  } catch {
    if (active) error.value = tr('读取外部目录状态失败，请刷新重试。');
  } finally {
    if (active) busyAction.value = '';
  }
}

async function submitConfigure() {
  if (busy.value || !supported || !canSubmitConfigure.value) return;
  error.value = '';
  notice.value = '';
  if (backupPassword.value.length < MIN_MASTER_PASSWORD_LENGTH) {
    error.value = tr('独立备份密码至少需要 {0} 个字符。', { 0: MIN_MASTER_PASSWORD_LENGTH });
    return;
  }
  if (backupPassword.value !== backupConfirmation.value) {
    error.value = tr('两次输入的备份密码不一致。');
    return;
  }

  const credentials = {
    backupPassword: backupPassword.value,
    masterPassword: props.mode === 'master-password' ? masterPassword.value : undefined
  };
  wipePasswords();
  busyAction.value = 'configure';

  let token: string | undefined;
  try {
    token = await chooseVaultDirectory();
    if (!active) return;
    const next = await vaultClient.setVaultDirectory(
      token,
      credentials.backupPassword,
      credentials.masterPassword
    );
    if (!active) return;
    status.value = next;
    configuring.value = false;
    confirmed.value = false;
    if (!next.problem) notice.value = tr('已启用外部加密目录。');
  } catch (cause) {
    if (!active) return;
    if (isAbortError(cause)) {
      notice.value = tr('已取消选择目录。');
    } else if (isPermissionError(cause)) {
      error.value = tr('未获得目录写入权限，请点击按钮重新授权。');
    } else {
      error.value = tr('配置外部目录失败，请确认身份验证与目录权限后重试。');
    }
  } finally {
    if (token) void discardDirectorySelection(token).catch(() => undefined);
    credentials.backupPassword = '';
    credentials.masterPassword = undefined;
    if (active) busyAction.value = '';
  }
}

async function regrantAndFlush() {
  if (busy.value || !supported) return;
  error.value = '';
  notice.value = '';
  busyAction.value = 'regrant';
  try {
    await requestVaultDirectoryPermission();
    if (!active) return;
    const next = await vaultClient.flushVaultDirectory();
    if (!active) return;
    status.value = next;
    if (!next.problem) notice.value = tr('已写入外部加密目录。');
  } catch (cause) {
    if (!active) return;
    if (isAbortError(cause) || isPermissionError(cause)) {
      error.value = tr('未获得目录写入权限，请点击按钮重新授权。');
    } else {
      error.value = tr('写入外部目录失败，请检查目录权限与磁盘空间后重试。');
    }
  } finally {
    if (active) busyAction.value = '';
  }
}

async function flushNow() {
  if (busy.value || !supported) return;
  error.value = '';
  notice.value = '';
  busyAction.value = 'flush';
  try {
    const next = await vaultClient.flushVaultDirectory();
    if (!active) return;
    status.value = next;
    if (!next.problem) notice.value = tr('已写入外部加密目录。');
  } catch (cause) {
    if (!active) return;
    if (isPermissionError(cause)) {
      error.value = tr('未获得目录写入权限，请点击按钮重新授权。');
    } else {
      error.value = tr('写入外部目录失败，请检查目录权限与磁盘空间后重试。');
    }
  } finally {
    if (active) busyAction.value = '';
  }
}

async function disableDirectory() {
  if (busy.value || !supported) return;
  error.value = '';
  notice.value = '';
  busyAction.value = 'disable';
  try {
    await vaultClient.disableVaultDirectory();
    if (!active) return;
    confirmingDisable.value = false;
    configuring.value = false;
    confirmed.value = false;
    wipePasswords();
    status.value = { enabled: false };
    notice.value = tr('已停用外部加密目录，外部文件已保留。');
  } catch {
    if (active) error.value = tr('操作失败，请重试。');
  } finally {
    if (active) busyAction.value = '';
  }
}

watch(
  () => props.mode,
  () => {
    masterPassword.value = '';
  }
);

onMounted(() => {
  if (supported) void loadStatus();
});

onBeforeUnmount(() => {
  active = false;
  wipePasswords();
  status.value = undefined;
});
</script>

<template>
  <section class="settings-content vault-directory-panel" :aria-labelledby="headingId">
    <header class="dir-head">
      <M3eIconBadge
        class="dir-badge"
        :tone="badgeTone"
        :active="healthyEnabled"
        size="40px"
        icon-size="20px"
        :animate-on-hover="false"
        aria-hidden="true"
      >
        <m3e-icon :name="badgeIcon" />
      </M3eIconBadge>
      <div class="dir-copy">
        <div class="dir-title-row">
          <h2 :id="headingId">{{ tr('外部加密目录') }}</h2>
          <span class="dir-pill" :class="`is-${statusPillTone}`" role="status">
            {{ statusPillLabel }}
          </span>
        </div>
        <p>{{ tr('自动保存加密文件和最多 3 份历史备份。浏览器保留工作副本。') }}</p>
      </div>
      <m3e-icon-button
        v-if="supported"
        class="dir-refresh-btn"
        :class="{ 'is-spinning': busyAction === 'load' }"
        type="button"
        :aria-label="tr('刷新状态')"
        :title="tr('刷新状态')"
        :disabled="busy"
        @click="loadStatus"
      >
        <m3e-icon name="refresh" aria-hidden="true" />
      </m3e-icon-button>
    </header>

    <div v-if="!supported" class="dir-callout dir-callout--info" role="status">
      <m3e-icon name="info" aria-hidden="true" />
      <p>{{ tr('当前浏览器不支持选择本地目录，请使用统一加密备份。') }}</p>
    </div>

    <template v-else>
      <div v-if="enabled && status" class="dir-metrics" aria-live="polite">
        <div class="dir-metric" :class="{ 'is-active': healthyEnabled, 'is-error': Boolean(problem && problem !== 'pending') }">
          <span class="dir-metric-label">
            <m3e-icon name="folder_open" aria-hidden="true" />
            <small>{{ tr('文件夹') }}</small>
          </span>
          <strong>{{ status.name || tr('未知') }}</strong>
          <small v-if="status.fileName" class="dir-metric-sub">{{ status.fileName }}</small>
        </div>
        <div class="dir-metric">
          <span class="dir-metric-label">
            <m3e-icon name="schedule" aria-hidden="true" />
            <small>{{ tr('最近写入') }}</small>
          </span>
          <strong>{{ formattedSavedAt }}</strong>
        </div>
      </div>

      <div
        v-if="problemMessage"
        class="dir-callout"
        :class="problem === 'pending' ? 'dir-callout--warning' : 'dir-callout--error'"
        :role="problem === 'pending' ? 'status' : 'alert'"
      >
        <m3e-icon :name="problem === 'pending' ? 'schedule' : 'warning'" aria-hidden="true" />
        <p>{{ problemMessage }}</p>
      </div>

      <div v-if="status && !configuring && !confirmingDisable" class="dir-actions">
        <template v-if="!enabled">
          <m3e-button
            variant="filled"
            type="button"
            :disabled="busy"
            :aria-controls="formId"
            :aria-expanded="configuring"
            @click="openConfigure"
          >
            <m3e-icon slot="icon" name="folder_open" aria-hidden="true" />
            {{ tr('配置外部目录') }}
          </m3e-button>
        </template>
        <template v-else>
          <m3e-button
            v-if="problem === 'permission'"
            variant="filled"
            type="button"
            :disabled="busy"
            @click="regrantAndFlush"
          >
            <m3e-icon slot="icon" name="key" aria-hidden="true" />
            {{ busyAction === 'regrant' ? tr('正在处理…') : tr('重新授权并写入') }}
          </m3e-button>
          <m3e-button
            v-else-if="problem === 'reconnect'"
            variant="filled"
            type="button"
            :disabled="busy"
            :aria-controls="formId"
            :aria-expanded="configuring"
            @click="openConfigure"
          >
            <m3e-icon slot="icon" name="folder_open" aria-hidden="true" />
            {{ tr('重新连接') }}
          </m3e-button>
          <m3e-button
            v-else
            :variant="problem ? 'filled' : 'tonal'"
            type="button"
            :disabled="busy"
            @click="flushNow"
          >
            <m3e-icon slot="icon" name="sync" aria-hidden="true" />
            {{ busyAction === 'flush' ? tr('正在处理…') : tr('立即写入') }}
          </m3e-button>

          <m3e-button
            v-if="problem !== 'reconnect'"
            variant="tonal"
            type="button"
            :disabled="busy"
            :aria-controls="formId"
            :aria-expanded="configuring"
            @click="openConfigure"
          >
            <m3e-icon slot="icon" name="folder_open" aria-hidden="true" />
            {{ tr('更换目录') }}
          </m3e-button>

          <m3e-button variant="text" type="button" :disabled="busy" @click="openDisableConfirm">
            <m3e-icon slot="icon" name="link_off" aria-hidden="true" />
            {{ tr('停用外部目录') }}
          </m3e-button>
        </template>
      </div>

      <form
        v-if="configuring"
        :id="formId"
        class="dir-form-well"
        @submit.prevent="submitConfigure"
      >
        <fieldset :disabled="busy" class="dir-fieldset">
          <div v-if="mode === 'master-password'" class="dir-auth-block">
            <SettingsPasswordField
              v-model="masterPassword"
              :label="tr('当前主密码')"
              autocomplete="current-password"
            />
          </div>
          <div v-else-if="mode === 'device-key' && helloAvailable" class="dir-hello-note">
            <m3e-icon name="fingerprint" aria-hidden="true" />
            <span>{{ tr('此密码库未设置主密码，请使用 Windows Hello 验证身份。') }}</span>
          </div>
          <div v-else class="dir-callout dir-callout--error" role="alert">
            <m3e-icon name="warning" aria-hidden="true" />
            <p>
              {{
                mode === 'device-key'
                  ? tr('请先设置主密码或注册 Windows Hello，再验证导出。')
                  : tr('请先确认当前密码库保护方式后再配置外部目录。')
              }}
            </p>
          </div>

          <div class="dir-password-pair">
            <SettingsPasswordField
              v-model="backupPassword"
              :label="tr('备份密码 *')"
              :hint="tr('独立备份密码至少需要 {0} 个字符。', { 0: MIN_MASTER_PASSWORD_LENGTH })"
              :minlength="MIN_MASTER_PASSWORD_LENGTH"
              autocomplete="new-password"
            />
            <SettingsPasswordField
              v-model="backupConfirmation"
              :label="tr('确认备份密码 *')"
              :minlength="MIN_MASTER_PASSWORD_LENGTH"
              autocomplete="new-password"
            />
          </div>

          <p class="supporting">{{ tr('仅保存扩展密码库。请单独备份已连接的本地库文件。恢复时选择加密 JSON 文件并输入备份密码。') }}</p>

          <label v-choice-label class="dir-confirm-check">
            <m3e-checkbox
              :checked.prop="confirmed"
              :disabled="busy"
              @input="confirmed = ($event.target as HTMLElement & { checked: boolean }).checked"
            />
            <span>
              {{
                tr('我已保存独立备份密码，恢复文件时需要它。')
              }}
            </span>
          </label>
        </fieldset>

        <div class="dir-form-actions">
          <m3e-button variant="text" type="button" :disabled="busy" @click="closeConfigure">
            {{ tr('取消') }}
          </m3e-button>
          <m3e-button variant="filled" type="submit" :disabled="busy || !canSubmitConfigure">
            <m3e-icon slot="icon" name="folder_open" aria-hidden="true" />
            {{ busyAction === 'configure' ? tr('正在验证…') : tr('选择目录并启用') }}
          </m3e-button>
        </div>
      </form>

      <div
        v-if="confirmingDisable"
        class="dir-disable-well"
        role="group"
        :aria-label="tr('确认停用')"
      >
        <p>{{ tr('停用后将停止自动写入，但会保留目录中已有的加密文件和历史备份。确认停用？') }}</p>
        <div class="dir-disable-actions">
          <m3e-button variant="text" type="button" :disabled="busy" @click="confirmingDisable = false">
            {{ tr('取消') }}
          </m3e-button>
          <m3e-button variant="filled" type="button" :disabled="busy" @click="disableDirectory">
            {{ busyAction === 'disable' ? tr('正在处理…') : tr('确认停用') }}
          </m3e-button>
        </div>
      </div>

      <p v-if="error" class="form-error dir-feedback dir-feedback--error" role="alert">
        <m3e-icon name="error" aria-hidden="true" />
        <span>{{ error }}</span>
      </p>
      <p v-if="notice" class="dir-feedback dir-feedback--notice" role="status">
        <m3e-icon name="check_circle" aria-hidden="true" />
        <span>{{ notice }}</span>
      </p>
    </template>
  </section>
</template>

<style scoped>
.vault-directory-panel {
  display: grid;
  gap: 14px;
  min-width: 0;
}

h2,
p {
  margin: 0;
}

.dir-head {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) auto;
  align-items: start;
  gap: 12px;
  min-width: 0;
}

.dir-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.dir-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  min-width: 0;
}

.dir-title-row h2 {
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}

.dir-copy p {
  font-size: .82rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}

.dir-pill {
  display: inline-flex;
  align-items: center;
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

.dir-pill.is-active {
  background: var(--md-sys-color-primary-container, var(--app-selected));
  color: var(--md-sys-color-on-primary-container, var(--app-text));
}

.dir-pill.is-warning {
  background: var(--md-sys-color-tertiary-container, var(--app-selected));
  color: var(--md-sys-color-on-tertiary-container, var(--app-text));
}

.dir-pill.is-error {
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}

.dir-refresh-btn {
  min-width: 44px;
  min-height: 44px;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}

.dir-refresh-btn.is-spinning m3e-icon {
  animation: dir-spin 900ms linear infinite;
}

@keyframes dir-spin {
  to {
    transform: rotate(360deg);
  }
}

.dir-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  min-width: 0;
}

.dir-metric {
  min-width: 0;
  display: grid;
  align-content: start;
  gap: 4px;
  padding: 12px 14px;
  border-radius: 6px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
  color: var(--md-sys-color-on-surface, var(--app-text));
}

.dir-metric:first-child {
  border-start-start-radius: 18px;
  border-end-start-radius: 18px;
}

.dir-metric:last-child {
  border-start-end-radius: 18px;
  border-end-end-radius: 18px;
}

.dir-metric.is-active {
  background: var(--md-sys-color-primary-container, var(--app-selected));
  color: var(--md-sys-color-on-primary-container, var(--app-text));
}

.dir-metric.is-error {
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}

.dir-metric-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}

.dir-metric.is-active .dir-metric-label,
.dir-metric.is-error .dir-metric-label {
  color: inherit;
  opacity: .84;
}

.dir-metric-label m3e-icon {
  --m3e-icon-size: 16px;
  flex: 0 0 auto;
}

.dir-metric-label small {
  font-size: .76rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.dir-metric strong {
  font-size: .92rem;
  font-weight: 600;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.dir-metric-sub {
  font-family: var(--font-data, ui-monospace, monospace);
  font-size: .76rem;
  line-height: 1.35;
  opacity: .86;
  overflow-wrap: anywhere;
}

.dir-callout {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 16px;
  font-size: .84rem;
  line-height: 1.45;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}

.dir-callout m3e-icon {
  --m3e-icon-size: 20px;
  margin-top: 1px;
  flex: 0 0 auto;
}

.dir-callout p {
  overflow-wrap: anywhere;
}

.dir-callout--warning {
  background: var(--md-sys-color-tertiary-container, var(--app-selected));
  color: var(--md-sys-color-on-tertiary-container, var(--app-text));
}

.dir-callout--error {
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}

.dir-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  min-width: 0;
}

.dir-actions m3e-button {
  min-width: 44px;
  min-height: 44px;
  max-width: 100%;
}

.dir-form-well {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: 14px 16px;
  border-radius: 20px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
}

.dir-fieldset {
  display: grid;
  gap: 12px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.dir-auth-block {
  min-width: 0;
}

.dir-hello-note {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: .84rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}

.dir-hello-note m3e-icon {
  --m3e-icon-size: 18px;
  color: var(--md-sys-color-primary, var(--app-primary));
  flex: 0 0 auto;
}

.dir-password-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 12px;
  min-width: 0;
}

.dir-confirm-check {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  cursor: pointer;
  font-size: .82rem;
  line-height: 1.5;
  color: var(--md-sys-color-on-surface, var(--app-text));
}

.dir-confirm-check m3e-checkbox {
  margin-top: -6px;
}

.dir-confirm-check span {
  overflow-wrap: anywhere;
}

.dir-form-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 8px 10px;
  padding-top: 2px;
}

.dir-form-actions m3e-button {
  min-height: 44px;
  max-width: 100%;
}

.dir-disable-well {
  display: grid;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 18px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}

.dir-disable-well p {
  font-size: .85rem;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.dir-disable-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.dir-feedback {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 16px;
  font-size: .84rem;
  line-height: 1.45;
  font-weight: 500;
}

.dir-feedback m3e-icon {
  --m3e-icon-size: 18px;
  margin-top: 1px;
  flex: 0 0 auto;
}

.dir-feedback span {
  overflow-wrap: anywhere;
}

.dir-feedback--error {
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}

.dir-feedback--notice {
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
}

@media (max-width: 620px) {
  .dir-password-pair {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 580px) {
  .dir-metrics {
    grid-template-columns: minmax(0, 1fr);
  }

  .dir-metric:first-child {
    border-radius: 18px 18px 6px 6px;
  }

  .dir-metric:last-child {
    border-radius: 6px 6px 18px 18px;
  }
}

@media (max-width: 480px) {
  .dir-head {
    grid-template-columns: 40px minmax(0, 1fr);
  }

  .dir-refresh-btn {
    grid-column: 2;
    justify-self: end;
  }

  .dir-actions m3e-button,
  .dir-form-actions m3e-button,
  .dir-disable-actions m3e-button {
    width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .dir-refresh-btn.is-spinning m3e-icon {
    animation: none;
  }
}

@media (forced-colors: active) {
  .dir-pill,
  .dir-metric,
  .dir-callout,
  .dir-form-well,
  .dir-disable-well,
  .dir-feedback {
    border: 1px solid CanvasText;
  }
}
</style>
