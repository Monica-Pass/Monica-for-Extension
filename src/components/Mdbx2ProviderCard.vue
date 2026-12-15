<script setup lang="ts">
import { computed } from 'vue';
import { tr } from '../i18n';
import type { ProviderAccount, ProviderConflictSummary, ProviderConflictResolution } from '../core/model';
import { queueState, type ProviderQueueStatus, type SourceState } from '../manager/provider-card';
import ProviderSourceCard from './ProviderSourceCard.vue';
import type { Mdbx2VaultRuntimeStatus } from '../providers/mdbx2/native-contract';
import type { Mdbx2ManagerSyncStatus } from '../runtime/messages';

const props = defineProps<{
  provider: ProviderAccount;
  conflicts: ProviderConflictSummary[];
  queue?: ProviderQueueStatus;
  activeSync: boolean;
  busy: boolean;
  hostReady: boolean;
  runtime?: Mdbx2VaultRuntimeStatus;
  syncStatus?: Mdbx2ManagerSyncStatus;
  operation: '' | 'export' | 'lock';
  active: boolean;
}>();
const emit = defineEmits<{
  sync: [];
  cancel: [];
  edit: [];
  remove: [];
  inspect: [conflict: ProviderConflictSummary];
  resolve: [conflict: ProviderConflictSummary, resolution: ProviderConflictResolution];
  transfer: [];
  lock: [];
  export: [];
  cancelExport: [];
}>();

const canSync = computed(() => props.runtime?.open && (!props.provider.config.webDavBaseUrl || props.syncStatus?.initialized));
const state = computed<SourceState>(() => {
  const { provider, runtime, syncStatus: sync, queue, conflicts } = props;
  if (provider.lastError || conflicts.length || sync?.blockedStreamCount) return { label: tr('需要处理'), tone: 'attention' };
  if (!props.hostReady || !runtime) return { label: tr('数据库暂不可用'), tone: 'attention' };
  if (!runtime.available) return { label: tr('本机副本缺失'), tone: 'attention' };
  if (!runtime.open) return { label: tr('已锁定'), tone: 'local-only' };
  if (props.activeSync) return { label: tr('正在同步'), tone: 'local-only' };
  const queued = queueState(queue);
  if (queued) return queued;
  if (!sync) return { label: tr('需要处理'), tone: 'attention' };
  if (!sync.initialized) return sync.configured
    ? { label: tr('待发布'), tone: 'attention' } : { label: tr('仅本机'), tone: 'local-only' };
  if (sync.hasLocalChanges || sync.pendingSegment || sync.pendingRemoteAcknowledgement) {
    return { label: tr('待同步'), tone: 'attention' };
  }
  return { label: provider.lastSyncAt ? tr('已同步') : tr('已连接'), tone: 'healthy' };
});
</script>

<template>
  <ProviderSourceCard :provider="provider" :queue :conflicts="conflicts" :state="state"
    @inspect="emit('inspect', $event)" @resolve="(conflict, resolution) => emit('resolve', conflict, resolution)"
    icon="database" :subtitle="String(provider.config.remotePath || tr('本机加密工作副本'))" :busy="busy || Boolean(operation)"
    :remote-label="tr('采用 MDBX2 版本')" :delete-label="tr('接受远端删除')">
    <p v-if="provider.lastError" class="form-error">{{ provider.lastError }}</p>
    <div class="mdbx2-card-facts" :aria-label="tr('MDBX2 状态摘要')">
      <span><strong>{{ !runtime ? '—' : runtime?.open ? tr('已解锁') : tr('已锁定') }}</strong><small>{{ tr('本机副本') }}</small></span>
      <span><strong>Schema {{ String(provider.config.schemaVersion ?? '—') }}</strong><small>{{ provider.config.formatVersion }}</small></span>
      <span><strong>{{ syncStatus?.remoteStreamCount ?? '—' }}</strong><small>{{ tr('远端 stream') }}</small></span>
      <span><strong>{{ syncStatus?.blockedStreamCount ?? '—' }}</strong><small>{{ tr('受阻 stream') }}</small></span>
    </div>
    <p v-if="syncStatus?.hasLocalChanges" class="supporting">{{ tr('本机存在尚未发布的 Commit 或 state delta。') }}</p>
    <div v-if="syncStatus?.blockedStreamCount" class="provider-conflict"><strong>{{ tr('远端 stream 已受阻') }}</strong><p>{{ tr('检测到序号缺口、摘要碰撞、缺失父 Commit 或 Blob 未完成。同步不会跳过该位置，也不会静默覆盖。') }}</p></div>
    <template #before-first-sync>
      <p v-if="syncStatus" class="supporting">{{ syncStatus.initialized ? tr('增量同步已注册，尚未执行首次同步。') : tr('尚未发布或注册 WebDAV bootstrap。') }}</p>
    </template>
    <template #actions>
      <m3e-button v-if="activeSync" variant="text" @click="emit('cancel')">
        <m3e-icon slot="icon" name="cancel" />{{ tr('取消同步') }}
      </m3e-button>
      <m3e-button v-else-if="canSync" variant="filled" :disabled="busy || Boolean(operation)" @click="emit('sync')">
        <m3e-icon slot="icon" name="sync" />{{ queue?.failed ? tr('重试同步') : tr('立即同步') }}
      </m3e-button>
      <m3e-button v-else variant="filled" :disabled="Boolean(operation)" @click="emit('edit')">
        <m3e-icon slot="icon" :name="runtime?.open ? 'cloud_upload' : 'lock_open'" />{{ runtime?.open ? tr('配置并发布') : tr('解锁并设置') }}
      </m3e-button>
      <m3e-button variant="text" :disabled="!runtime?.open || Boolean(operation)" @click="emit('transfer')">
        <m3e-icon slot="icon" name="drive_file_move" />{{ tr('批量传输') }}
      </m3e-button>
      <m3e-button v-if="runtime?.open" variant="text" :disabled="Boolean(operation)" @click="emit('lock')">
        <m3e-icon slot="icon" name="lock" />{{ active && operation === 'lock' ? tr('锁定中…') : tr('锁定') }}
      </m3e-button>
      <m3e-button v-if="runtime?.open" variant="text" :disabled="Boolean(operation) || busy" @click="emit('export')">
        <m3e-icon slot="icon" name="download" />{{ tr('导出 MDBX2 完整备份') }}
      </m3e-button>
      <m3e-button v-if="operation === 'export' && active" variant="text" @click="emit('cancelExport')">{{ tr('取消导出') }}</m3e-button>
      <m3e-icon-button :aria-label="tr('管理 MDBX2')" @click="emit('edit')"><m3e-icon name="settings" /></m3e-icon-button>
      <m3e-icon-button :aria-label="tr('移除 MDBX2')" @click="emit('remove')"><m3e-icon name="delete" /></m3e-icon-button>
    </template>
    <template #notes>
      <m3e-expansion-panel class="source-note-disclosure">
        <span slot="header" class="source-note-header"><m3e-icon name="info" aria-hidden="true" /><span>{{ tr('备份与同步说明') }}</span></span>
        <p class="source-note-body">{{ tr('含外部附件时导出完整备份 ZIP，可在插件中直接打开。Android 暂不支持直接恢复此 ZIP，请保留完整备份。') }}</p>
      </m3e-expansion-panel>
    </template>
  </ProviderSourceCard>
</template>
