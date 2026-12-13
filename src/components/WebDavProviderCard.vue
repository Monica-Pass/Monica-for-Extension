<script setup lang="ts">
import { computed } from 'vue';
import { tr } from '../i18n';
import type { ProviderAccount, ProviderConflictSummary, ProviderConflictResolution } from '../core/model';
import { queueState, type ProviderQueueStatus, type SourceState } from '../manager/provider-card';
import ProviderSourceCard from './ProviderSourceCard.vue';

const props = defineProps<{
  provider: ProviderAccount;
  conflicts: ProviderConflictSummary[];
  queue?: ProviderQueueStatus;
  activeSync: boolean;
  busy: boolean;
}>();
const emit = defineEmits<{
  sync: [];
  cancel: [];
  edit: [];
  remove: [];
  inspect: [conflict: ProviderConflictSummary];
  resolve: [conflict: ProviderConflictSummary, resolution: ProviderConflictResolution];
}>();

function webDavEndpointLabel(provider: ProviderAccount): string {
  const raw = typeof provider.config.baseUrl === "string" ? provider.config.baseUrl.trim() : "";
  if (!raw) return tr('WebDAV 服务器');
  try {
    const url = new URL(raw);
    return url.host || tr('WebDAV 服务器');
  } catch {
    return tr('WebDAV 服务器地址已配置');
  }
}

const state = computed<SourceState>(() => {
  const { provider, conflicts, queue } = props;
  if (conflicts.length) return { label: tr('{0} 个冲突', { 0: conflicts.length }), tone: 'attention' };
  if (provider.lastError) return { label: tr('需要处理'), tone: 'attention' };
  if (props.activeSync) return { label: tr('正在同步'), tone: 'local-only' };
  return queueState(queue) ?? { label: provider.lastSyncAt ? tr('已同步') : tr('已连接'), tone: 'healthy' };
});
</script>

<template>
  <ProviderSourceCard :provider="provider" :queue :conflicts="conflicts" :state="state"
    @inspect="emit('inspect', $event)" @resolve="(conflict, resolution) => emit('resolve', conflict, resolution)"
    icon="folder_copy" :subtitle="webDavEndpointLabel(provider)" :busy="busy"
    :remote-label="tr('采用 Android 版本')" :delete-label="tr('接受远端删除')">
    <p v-if="provider.lastError" class="form-error">{{ provider.lastError }}</p>
    <template #actions>
      <m3e-button v-if="activeSync" variant="text" @click="emit('cancel')">
        <m3e-icon slot="icon" name="cancel" />{{ tr('取消同步') }}
      </m3e-button>
      <m3e-button v-else variant="filled" :disabled="busy" @click="emit('sync')">
        <m3e-icon slot="icon" name="sync" />{{ queue?.failed ? tr('重试同步') : tr('立即同步') }}
      </m3e-button>
      <m3e-icon-button :aria-label="tr('编辑 WebDAV')" @click="emit('edit')"><m3e-icon name="edit" /></m3e-icon-button>
      <m3e-icon-button :aria-label="tr('移除 WebDAV')" @click="emit('remove')"><m3e-icon name="delete" /></m3e-icon-button>
    </template>
  </ProviderSourceCard>
</template>
