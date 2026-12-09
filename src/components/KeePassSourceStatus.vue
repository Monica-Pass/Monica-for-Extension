<script setup lang="ts">
import { computed } from 'vue';
import { tr } from '../i18n';
import type { KeePassRemoteManagerStatus } from '../providers/keepass/keepass-remote-session';
const props = defineProps<{ status?: KeePassRemoteManagerStatus }>();
const rows = computed(() => {
  const status = props.status;
  return [
    { label: '连接状态', icon: status?.sessionState === 'unlocked' ? 'lock_open' : 'lock', value: status?.sessionState === 'unlocked' ? '已解锁' : status?.sessionState === 'restorable' ? '可恢复' : '需重新连接' },
    { label: '离线访问', icon: 'offline_pin', value: status?.workingCopyState === 'ready' && status.sessionState !== 'reconnect-required' ? '可用' : '需重新连接' },
    { label: '云端保存', icon: status?.publicationState === 'clean' && status.remoteBaselineState === 'available' ? 'cloud_done' : 'cloud_upload', value: status?.publicationState === 'pending-confirmation' ? '结果待确认' : status?.publicationState === 'local-changes' ? '本机有修改' : status?.remoteBaselineState === 'available' && status.workingCopyState === 'ready' ? '已同步' : '尚未同步' }
  ];
});
</script>

<template>
  <dl class="keepass-source-status" :aria-label="status?.sourceMode === 'onedrive' ? tr('KeePass OneDrive 状态摘要') : tr('KeePass WebDAV 状态摘要')" aria-live="polite">
    <div v-for="row in rows" :key="row.label" class="keepass-source-status-row">
      <dt><m3e-icon :name="row.icon" aria-hidden="true" /><span>{{ tr(row.label) }}</span></dt>
      <dd>{{ tr(row.value) }}</dd>
    </div>
  </dl>
</template>

<style scoped>
.keepass-source-status {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 14px;
  margin: 0;
  padding-block: 10px;
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent);
}
.keepass-source-status-row {
  display: grid;
  align-items: center;
  grid-template-columns: 32px minmax(0, 1fr);
  column-gap: 10px;
  min-width: 0;
  padding: 2px 0;
  background: transparent;
}
dt { display: contents; font-size: .75rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
dt > m3e-icon {
  grid-column: 1;
  grid-row: 1 / 3;
  box-sizing: content-box;
  padding: 7px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  --m3e-icon-size: 18px;
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  background: var(--md-sys-color-secondary-container, var(--app-selected));
}
dt > span, dd { grid-column: 2; overflow-wrap: anywhere; }
dd { margin: 1px 0 0; font-size: .875rem; font-weight: 600; line-height: 1.3; }
@media (max-width: 560px) {
  .keepass-source-status { grid-template-columns: minmax(0, 1fr); gap: 10px; }
}
</style>
