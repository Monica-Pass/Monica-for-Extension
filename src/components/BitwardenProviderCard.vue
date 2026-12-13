<script setup lang="ts">
import { tr, locale } from '../i18n';

import { computed, ref } from "vue";
import type { ProviderAccount, ProviderConflictResolution, ProviderConflictSummary } from "../core/model";
import M3eIconBadge from "./M3eIconBadge.vue";
import { bitwardenWebVaultLinks } from '../providers/bitwarden/bitwarden-server';
import { providerTone } from "../lib/m3e-icon-tones";
import type { ProviderQueueStatus } from '../manager/provider-card';

const props = defineProps<{
  provider: ProviderAccount;
  queue?: ProviderQueueStatus;
  conflicts: ProviderConflictSummary[];
  activeSync: boolean;
  busy: boolean;
}>();

const emit = defineEmits<{
  sync: [provider: ProviderAccount];
  cancel: [provider: ProviderAccount];
  emptyRemote: [provider: ProviderAccount];
  resolveConflict: [conflict: ProviderConflictSummary, resolution: ProviderConflictResolution];
  folders: [provider: ProviderAccount];
  transfer: [provider: ProviderAccount];
  collections: [provider: ProviderAccount];
  relogin: [provider: ProviderAccount];
  logout: [provider: ProviderAccount];
  remove: [provider: ProviderAccount];
}>();

const conflictsExpanded = ref(false);

const conflictCount = computed(() => props.conflicts.length);
const compatibilityCount = computed(() => (props.provider.compatibility?.preservedUnsupportedRecords || 0) + (props.provider.compatibility?.unreadableRecords || 0));
const errors = computed(() => {
  const values = [props.provider.lastError, props.queue?.lastError]
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
    .map((value) => value.trim().replace(/\s+/g, " "));
  return [...new Set(values)].map((value) => value.length > 240 ? `${value.slice(0, 237)}…` : value);
});
const queuePending = computed(() => Math.max(0, props.queue?.pending || 0));
const queueFailed = computed(() => Math.max(0, props.queue?.failed || 0));
const queueRecovering = computed(() => Math.max(0, props.queue?.recovering || 0));
const queueHasActivity = computed(() => queuePending.value > 0 || queueFailed.value > 0 || queueRecovering.value > 0);
const webVault = computed(() => bitwardenWebVaultLinks(props.provider.config.vaultUrl));
const authenticated = computed(() => props.provider.config.authenticated === true);
const accountState = computed(() => {
  const value = props.provider.config.accountState;
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
});
const organizationCount = computed(() => Array.isArray(accountState.value?.organizations) ? accountState.value?.organizations.length : 0);
const policyCount = computed(() => Array.isArray(accountState.value?.policies) ? accountState.value?.policies.length : 0);

const stateClass = computed(() => {
  if (!authenticated.value) return "state-attention";
  if (props.activeSync) return "state-local-only";
  if (conflictCount.value > 0) return "state-conflict";
  if (props.provider.requiresEmptyRemoteConfirmation) return "state-attention";
  if (errors.value.length || queueFailed.value > 0) return "state-failed";
  if (compatibilityCount.value > 0 || queueHasActivity.value) return "state-attention";
  return "state-healthy";
});

const stateLabel = computed(() => {
  if (!authenticated.value) return tr('已退出');
  if (props.activeSync) return tr('正在同步');
  if (conflictCount.value > 0) return tr('{0} 个冲突', { 0: conflictCount.value });
  if (props.provider.requiresEmptyRemoteConfirmation) return tr('等待空库确认');
  if (errors.value.length || queueFailed.value > 0) return tr('需要处理');
  if (queueRecovering.value > 0) return tr('正在恢复');
  if (queuePending.value > 0) return tr('{0} 项待同步', { 0: queuePending.value });
  if (compatibilityCount.value > 0) return tr('兼容模式');
  return props.provider.lastSyncAt ? tr('已同步') : tr('已连接');
});

const lastSyncLabel = computed(() => {
  if (!props.provider.lastSyncAt) return tr('尚未同步');
  const timestamp = new Date(props.provider.lastSyncAt);
  return Number.isNaN(timestamp.getTime()) ? tr('时间不可用') : timestamp.toLocaleString(locale.value);
});

const serverLabel = computed(() => {
  const raw = typeof props.provider.config.vaultUrl === "string" ? props.provider.config.vaultUrl.trim() : "";
  if (!raw) return tr('Bitwarden 服务');
  try {
    const url = new URL(raw);
    return url.host || tr('Bitwarden 服务');
  } catch {
    return raw.replace(/^https?:\/\//i, "").split("/")[0] || tr('Bitwarden 服务');
  }
});

const emailLabel = computed(() => {
  const value = typeof props.provider.config.email === "string" ? props.provider.config.email.trim() : "";
  return value || tr('未显示账号邮箱');
});

const visibleConflicts = computed(() => conflictsExpanded.value ? props.conflicts : props.conflicts.slice(0, 2));

function queueLabel(): string {
  if (!props.queue) return tr('队列状态不可用');
  if (!queueHasActivity.value) return tr('没有待处理操作');
  const parts: string[] = [];
  if (queuePending.value) parts.push(tr('{0} 待同步', { 0: queuePending.value }));
  if (queueRecovering.value) parts.push(tr('{0} 恢复中', { 0: queueRecovering.value }));
  if (queueFailed.value) parts.push(tr('{0} 失败', { 0: queueFailed.value }));
  return parts.join(" · ");
}

function queueDetail(): string {
  if (!props.queue) return tr('后台未返回队列详情');
  if (queueFailed.value) return tr('失败操作最高已尝试 {0} 次；失败项会保留并等待手动重试，不会静默覆盖远端数据。', { 0: Math.max(1, props.queue.maxAttempts || 1) });
  if (queueRecovering.value) return tr('正在核对远端响应，避免 MV3 Service Worker 重启造成重复写入。');
  if (queuePending.value) return tr('本地修改已加密排队，完成确认前不会宣称同步成功。');
  return tr('队列已清空');
}

function conflictSides(conflict: ProviderConflictSummary): string {
  if (conflict.local && conflict.remote) return tr('浏览器版本与 Bitwarden 版本都存在');
  if (conflict.local && conflict.remoteDeleted) return tr('浏览器版本存在；远端已删除');
  if (conflict.local) return tr('远端状态尚未确认；浏览器版本已保留');
  if (conflict.remote) return tr('Bitwarden 版本存在；浏览器版本已删除');
  return tr('仅保留冲突元数据，无法安全选择版本');
}

function toggleConflicts() {
  conflictsExpanded.value = !conflictsExpanded.value;
}
</script>

<template>
  <section class="motion-card source-card bitwarden-provider-card" :aria-label="tr('{0} Bitwarden 密码源', { 0: provider.name })">
    <div class="stack">
      <div class="bitwarden-source-heading">
        <div class="bitwarden-source-title">
          <M3eIconBadge class="source-icon" :tone="providerTone('bitwarden')" size="48px" icon-size="24px" aria-hidden="true"><m3e-icon name="shield"></m3e-icon></M3eIconBadge>
          <div class="bitwarden-source-copy">
            <h2>{{ provider.name }}</h2>
            <p><span>{{ emailLabel }}</span><span aria-hidden="true"> · </span><span>{{ serverLabel }}</span></p>
          </div>
        </div>
        <span class="state" :class="stateClass" role="status">{{ stateLabel }}</span>
      </div>

      <div class="bitwarden-status-grid" :aria-label="tr('Bitwarden 状态摘要')">
        <div><span>{{ tr('最近同步') }}</span><strong>{{ lastSyncLabel }}</strong></div>
        <div><span>{{ tr('本地队列') }}</span><strong>{{ queueLabel() }}</strong></div>
        <div><span>{{ tr('组织') }}</span><strong>{{ tr('{0} 个', { 0: organizationCount }) }}</strong></div>
        <div><span>{{ tr('策略') }}</span><strong>{{ tr('{0} 个', { 0: policyCount }) }}</strong></div>
      </div>

      <div v-if="errors.length" class="bitwarden-error-panel" role="alert">
        <m3e-icon name="error" aria-hidden="true"></m3e-icon>
        <div><strong>{{ tr('同步需要处理') }}</strong><ul><li v-for="message in errors" :key="message">{{ message }}</li></ul><p>{{ tr('敏感字段、令牌和附件内容不会出现在此状态中。') }}</p></div>
        <m3e-button v-if="!activeSync" variant="tonal" type="button" :disabled="busy" @click="emit('sync', provider)"><m3e-icon slot="icon" name="sync"></m3e-icon>{{ tr('重试同步') }}</m3e-button>
      </div>

      <div v-if="provider.requiresEmptyRemoteConfirmation" class="bitwarden-empty-warning" role="alert">
        <m3e-icon name="cloud_off" aria-hidden="true"></m3e-icon>
        <div><strong>{{ tr('服务器返回空密码库') }}</strong><p>{{ tr('本地已有同步基线。只有确认服务器确实被清空后，才会采用空库结果；未确认前不会移除本地项目。') }}</p></div>
        <m3e-button variant="tonal" type="button" :disabled="busy || activeSync" @click="emit('emptyRemote', provider)">{{ tr('查看并确认空库') }}</m3e-button>
      </div>

      <div v-if="compatibilityCount" class="bitwarden-compatibility-panel" role="status">
        <m3e-icon name="info" aria-hidden="true"></m3e-icon>
        <div><strong>{{ tr('兼容模式保留 {0} 个项目', { 0: compatibilityCount }) }}</strong><p><template v-if="provider.compatibility?.preservedUnsupportedRecords">{{ tr('{0} 个未来类型仅保存原始 Cipher。', { 0: provider.compatibility.preservedUnsupportedRecords }) }}</template><template v-if="provider.compatibility?.unreadableRecords">{{ tr('{0}{1} 个项目暂时无法解密。', { 0: provider.compatibility?.preservedUnsupportedRecords ? ' ' : '', 1: provider.compatibility.unreadableRecords }) }}</template>{{ tr('这些记录不会自动填充或改写。') }}</p></div>
      </div>

      <div v-if="queueHasActivity" class="bitwarden-recovery-panel" :class="{ failed: queueFailed > 0 }" role="status" aria-live="polite">
        <m3e-icon :name="queueFailed ? 'sync_problem' : queueRecovering ? 'restore' : 'sync'" aria-hidden="true"></m3e-icon>
        <div><strong>{{ activeSync ? tr('正在同步 Bitwarden') : queueFailed ? tr('有同步操作需要恢复') : tr('修改正在安全排队') }}</strong><p>{{ queueDetail() }}</p></div>
        <m3e-button v-if="!activeSync" variant="tonal" type="button" :disabled="busy" @click="emit('sync', provider)">{{ queueFailed ? tr('重试失败操作') : tr('立即同步') }}</m3e-button>
        <m3e-button v-else variant="text" type="button" @click="emit('cancel', provider)"><m3e-icon slot="icon" name="cancel"></m3e-icon>{{ tr('取消同步') }}</m3e-button>
      </div>

      <section v-if="conflicts.length" class="bitwarden-conflict-group" :aria-label="tr('{0} 同步冲突', { 0: provider.name })">
        <div class="bitwarden-conflict-heading"><div><strong>{{ tr('同步冲突') }}</strong><p>{{ tr('选择一个明确版本；敏感字段不会在此处显示。') }}</p></div><span class="state state-conflict">{{ tr('{0} 个', { 0: conflicts.length }) }}</span></div>
        <div class="bitwarden-conflict-list">
          <article v-for="conflict in visibleConflicts" :key="conflict.id" class="provider-conflict">
            <div class="bitwarden-conflict-copy"><strong>{{ conflict.local?.title || conflict.remote?.title || tr('密码源级冲突') }}</strong><p>{{ tr(conflict.reason) }}</p><small>{{ tr('{0} · 检测于 {1}', { 0: conflictSides(conflict), 1: new Date(conflict.detectedAt).toLocaleString(locale) }) }}</small></div>
            <div v-if="conflict.local || conflict.remote" class="conflict-actions">
              <m3e-button v-if="conflict.local" variant="tonal" type="button" :disabled="busy || activeSync" @click="emit('resolveConflict', conflict, 'keep-local')">{{ conflict.uploadFailed ? tr('保留并重试上传') : tr('保留浏览器版本') }}</m3e-button>
              <m3e-button v-if="conflict.remote || conflict.remoteDeleted" variant="text" type="button" :disabled="busy || activeSync" @click="emit('resolveConflict', conflict, 'use-remote')">{{ conflict.remote ? tr('采用 Bitwarden 版本') : tr('接受远端删除') }}</m3e-button>
            </div>
          </article>
        </div>
        <m3e-button v-if="conflicts.length > 2" class="bitwarden-conflict-toggle" variant="text" type="button" :aria-expanded="conflictsExpanded" @click="toggleConflicts">{{ conflictsExpanded ? tr('收起其余冲突') : tr('查看其余 {0} 个冲突', { 0: conflicts.length - 2 }) }}</m3e-button>
      </section>

      <m3e-expansion-panel v-if="webVault" class="bitwarden-capability-details bitwarden-account-security">
        <span slot="header"><m3e-icon name="shield" aria-hidden="true" /><span>{{ tr('账号安全') }}</span></span>
        <div class="source-actions-routing">
          <m3e-button variant="text" type="button" :href="webVault.password" target="_blank" rel="noopener noreferrer"><m3e-icon slot="icon" name="open_in_new" />{{ tr('更改主密码') }}</m3e-button>
          <m3e-button variant="text" type="button" :href="webVault.kdf" target="_blank" rel="noopener noreferrer"><m3e-icon slot="icon" name="open_in_new" />{{ tr('KDF 设置') }}</m3e-button>
        </div>
        <p>{{ tr('请先核对网页保险库中的账号，修改后回到这里重新登录。') }}</p>
      </m3e-expansion-panel>

      <m3e-expansion-panel class="bitwarden-capability-details">
        <span slot="header"><m3e-icon name="info" aria-hidden="true"></m3e-icon><span>{{ tr('支持范围与安全边界') }}</span></span>
        <p>{{ tr('支持登录、卡片、身份、笔记、TOTP、Passkey、SSH、加密附件与安全发送；归档和回收站项目不会进入自动填充。Popup 与内容脚本只收到候选摘要，密钥、令牌、原始 Cipher 和附件只在后台管理边界内解密。') }}</p>
      </m3e-expansion-panel>

      <div class="bitwarden-source-actions">
        <div class="source-actions-primary">
          <m3e-button v-if="activeSync" variant="text" type="button" @click="emit('cancel', provider)"><m3e-icon slot="icon" name="cancel"></m3e-icon>{{ tr('取消同步') }}</m3e-button>
          <m3e-button v-else variant="filled" type="button" :disabled="busy || !authenticated" @click="emit('sync', provider)"><m3e-icon slot="icon" name="sync"></m3e-icon>{{ queueFailed ? tr('重试同步') : tr('立即同步') }}</m3e-button>
        </div>
        <div class="source-actions-routing" :aria-label="tr('Bitwarden 路由管理')">
          <m3e-button variant="text" type="button" :disabled="busy || activeSync || !authenticated" @click="emit('transfer', provider)"><m3e-icon slot="icon" name="drive_file_move"></m3e-icon>{{ tr('批量传输') }}</m3e-button>
          <m3e-button variant="text" type="button" :disabled="busy || activeSync" @click="emit('folders', provider)"><m3e-icon slot="icon" name="folder_managed"></m3e-icon>{{ tr('管理文件夹') }}</m3e-button>
          <m3e-button variant="text" type="button" :disabled="busy || activeSync" @click="emit('collections', provider)"><m3e-icon slot="icon" name="folder_shared"></m3e-icon>{{ tr('管理 Collection') }}</m3e-button>
        </div>
        <div class="source-actions-account" :aria-label="tr('Bitwarden 账号操作')">
          <m3e-icon-button :aria-label="tr('重新登录 Bitwarden')" :disabled="activeSync" @click="emit('relogin', provider)"><m3e-icon name="login"></m3e-icon></m3e-icon-button>
          <m3e-icon-button v-if="authenticated" :aria-label="tr('退出 Bitwarden 账户')" :disabled="activeSync" @click="emit('logout', provider)"><m3e-icon name="lock"></m3e-icon></m3e-icon-button>
          <m3e-icon-button :aria-label="tr('移除 Bitwarden')" :disabled="activeSync" @click="emit('remove', provider)"><m3e-icon name="delete"></m3e-icon></m3e-icon-button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.bitwarden-provider-card { min-width: 0; border-radius: 24px; padding: 20px; overflow: hidden; color: var(--md-sys-color-on-surface, var(--app-text)); background: var(--md-sys-color-surface-container-low, var(--app-surface)); }
.bitwarden-provider-card > .stack { min-width: 0; width: 100%; grid-template-columns: minmax(0, 1fr); gap: 14px; }
.bitwarden-source-heading { min-width: 0; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.bitwarden-source-title { min-width: 0; display: flex; align-items: center; gap: 12px; }
.bitwarden-source-copy { min-width: 0; display: grid; gap: 2px; }
.bitwarden-source-copy h2 { margin: 0; font-size: 1.05rem; font-weight: 600; overflow-wrap: anywhere; }
.bitwarden-source-copy p { margin: 0; display: flex; flex-wrap: wrap; gap: 0 4px; font-size: .84rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); line-height: 1.4; }
.bitwarden-source-copy p span { overflow-wrap: anywhere; }
.bitwarden-provider-card :deep(.source-icon) { flex: 0 0 44px; }
.bitwarden-provider-card :deep(.source-icon m3e-icon) { --m3e-icon-size: 22px; }
.bitwarden-provider-card :deep(m3e-icon-button) { --m3e-icon-button-icon-size: 20px; }
.bitwarden-provider-card :deep(m3e-button) { --m3e-button-icon-size: 20px; min-height: 44px; }
.bitwarden-status-grid {
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px 16px;
  padding-block: 10px;
  padding-inline: 12px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container);
}
.bitwarden-status-grid > div { min-width: 0; display: grid; gap: 3px; }
.bitwarden-status-grid span { font-size: .75rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.bitwarden-status-grid strong { font-size: .875rem; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.bitwarden-error-panel, .bitwarden-empty-warning, .bitwarden-compatibility-panel, .bitwarden-recovery-panel { min-width: 0; display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; align-items: start; gap: 10px; border-radius: 16px; padding: 12px 14px; line-height: 1.5; font-size: .84rem; }
.bitwarden-error-panel { color: var(--md-sys-color-on-error-container, var(--app-text)); background: var(--md-sys-color-error-container, var(--app-surface-high)); }
.bitwarden-empty-warning, .bitwarden-recovery-panel { color: var(--md-sys-color-on-tertiary-container, var(--app-text)); background: var(--md-sys-color-tertiary-container, var(--app-surface-high)); }
.bitwarden-compatibility-panel { color: var(--md-sys-color-on-secondary-container, var(--app-text)); background: var(--md-sys-color-secondary-container, var(--app-selected)); }
.bitwarden-recovery-panel.failed { color: var(--md-sys-color-on-error-container, var(--app-text)); background: var(--md-sys-color-error-container, var(--app-surface-high)); }
.bitwarden-error-panel > m3e-icon, .bitwarden-empty-warning > m3e-icon, .bitwarden-compatibility-panel > m3e-icon, .bitwarden-recovery-panel > m3e-icon { --m3e-icon-size: 20px; margin-top: 1px; }
.bitwarden-error-panel > div, .bitwarden-empty-warning > div, .bitwarden-compatibility-panel > div, .bitwarden-recovery-panel > div { min-width: 0; display: grid; gap: 4px; }
.bitwarden-error-panel p, .bitwarden-empty-warning p, .bitwarden-compatibility-panel p, .bitwarden-recovery-panel p { margin: 0; color: inherit; }
.bitwarden-error-panel ul { margin: 0; padding-left: 18px; }
.bitwarden-error-panel li { overflow-wrap: anywhere; }
.bitwarden-conflict-group { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; border-radius: 18px; padding: 14px; background: color-mix(in srgb, var(--md-sys-color-tertiary-container, var(--app-surface-high)) 45%, transparent); }
.bitwarden-conflict-heading { min-width: 0; display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.bitwarden-conflict-heading > div { min-width: 0; display: grid; gap: 2px; }
.bitwarden-conflict-heading p { margin: 0; font-size: .82rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.bitwarden-conflict-list { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.bitwarden-conflict-list .provider-conflict { min-width: 0; grid-template-columns: minmax(0, 1fr); border-radius: 14px; border: 0; background: var(--md-sys-color-surface-container-lowest, var(--app-surface)); }
.bitwarden-conflict-copy { min-width: 0; display: grid; gap: 4px; }
.bitwarden-conflict-copy p, .bitwarden-conflict-copy small { margin: 0; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); overflow-wrap: anywhere; }
.bitwarden-conflict-copy small { line-height: 1.4; }
.bitwarden-conflict-toggle { justify-self: start; }
.bitwarden-capability-details {
  background: transparent;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  --m3e-expansion-panel-container-color: transparent;
  --m3e-expansion-panel-shape: 12px;
  --m3e-expansion-panel-open-shape: 12px;
  --m3e-expansion-header-collapsed-height: auto;
  --m3e-expansion-header-expanded-height: auto;
  --m3e-expansion-header-padding-left: 4px;
  --m3e-expansion-header-padding-right: 10px;
  --m3e-expansion-panel-content-padding: 0 4px 8px;
}
.bitwarden-capability-details p { margin: 0; font-size: .8125rem; line-height: 1.55; }
.bitwarden-source-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; }
.source-actions-primary, .source-actions-routing, .source-actions-account { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.source-actions-account { margin-left: auto; }
@media (max-width: 700px) {
  .bitwarden-source-heading { flex-wrap: wrap; }
  .bitwarden-source-heading > .state { margin-left: 56px; }
  .bitwarden-status-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .bitwarden-error-panel, .bitwarden-empty-warning, .bitwarden-compatibility-panel, .bitwarden-recovery-panel { grid-template-columns: 20px minmax(0, 1fr); }
  .bitwarden-error-panel > m3e-button, .bitwarden-empty-warning > m3e-button, .bitwarden-recovery-panel > m3e-button { grid-column: 1 / -1; width: 100%; }
  .bitwarden-conflict-list .conflict-actions { display: grid; grid-template-columns: minmax(0, 1fr); justify-content: stretch; }
  .bitwarden-conflict-list .conflict-actions m3e-button { min-width: 0; width: 100%; white-space: normal; }
  .bitwarden-source-actions { align-items: stretch; flex-direction: column; }
  .source-actions-primary, .source-actions-routing { width: 100%; }
  .source-actions-primary m3e-button, .source-actions-routing m3e-button { flex: 1 1 160px; }
  .source-actions-account { width: 100%; justify-content: flex-end; margin-left: 0; }
}
@media (max-width: 420px) {
  .bitwarden-source-title { gap: 8px; }
  .bitwarden-provider-card :deep(.source-icon) { flex-basis: 40px; width: 40px; height: 40px; }
  .bitwarden-source-heading > .state { margin-left: 48px; }
  .bitwarden-status-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .bitwarden-provider-card * { transition-duration: .01ms !important; animation-duration: .01ms !important; }
}
</style>
