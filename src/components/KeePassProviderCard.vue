<script setup lang="ts">
import { computed } from 'vue';
import { tr, locale } from '../i18n';
import type { ProviderAccount, ProviderConflictSummary, ProviderConflictResolution } from '../core/model';
import { queueState, type ProviderQueueStatus, type SourceState } from '../manager/provider-card';
import ProviderSourceCard from './ProviderSourceCard.vue';
import type { VaultItem } from '../core/model';
import type { KeePassRemoteManagerStatus, KeePassSessionSummary } from '../runtime/messages';
import { presentKeePassRemoteError, type KeePassRemoteErrorPresentation } from '../providers/keepass/keepass-remote-status';
import { isRemoteKeePassSource, hasLocalKeePassWorkingCopy } from '../providers/keepass/keepass-source';
import KeePassProjectConflicts from './KeePassProjectConflicts.vue';
import KeePassSourceStatus from './KeePassSourceStatus.vue';

const props = defineProps<{
  provider: ProviderAccount;
  conflicts: ProviderConflictSummary[];
  queue?: ProviderQueueStatus;
  activeSync: boolean;
  busy: boolean;
  remoteStatus?: KeePassRemoteManagerStatus;
  session?: KeePassSessionSummary;
  cardError?: { code?: string; message: string };
  items: VaultItem[];
  revision: number;
  active: boolean;
  operation: '' | 'test' | 'open' | 'export' | 'lock' | 'restore';
  protectionLabel: string;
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
  groups: [];
  restore: [];
  recover: [presentation: KeePassRemoteErrorPresentation];
  completed: [];
}>();

const remote = computed(() => isRemoteKeePassSource(props.provider.config.sourceMode));
const oneDrive = computed(() => props.provider.config.sourceMode === 'onedrive');
const subtitle = computed(() => {
  const config = props.provider.config;
  if (oneDrive.value) return String(config.fileName || 'OneDrive KDBX');
  return String(remote.value ? config.remotePath || 'WebDAV KDBX' : config.fileName || tr('请选择 .kdbx 文件'));
});
const remoteError = computed(() => {
  if (!remote.value) return;
  const mode = props.provider.config.sourceMode;
  if (props.remoteStatus?.lastError) return presentKeePassRemoteError(props.remoteStatus.lastError, mode);
  if (!props.cardError) return;
  return presentKeePassRemoteError({
    code: (props.cardError.code || 'unknown') as NonNullable<KeePassRemoteManagerStatus['lastError']>['code'],
    retryable: false,
    at: new Date().toISOString()
  }, mode);
});
const state = computed<SourceState>(() => {
  const { provider, conflicts, cardError, session, remoteStatus: status } = props;
  if (provider.lastError || conflicts.length || cardError || remoteError.value) return { label: tr('需要处理'), tone: 'attention' };
  if (props.activeSync) return { label: tr('正在同步'), tone: 'local-only' };
  if (!remote.value) {
    if (!session) return { label: tr('已锁定'), tone: 'local-only' };
    if (session.dirty) return { label: tr('待导出'), tone: 'attention' };
  } else {
    if (!status) return { label: tr('正在检查'), tone: 'local-only' };
    if (status.publicationState === 'pending-confirmation') return { label: tr('结果待确认'), tone: 'attention' };
    if (status.workingCopyState === 'missing' || status.sessionState === 'reconnect-required') {
      return { label: tr('需要重新连接'), tone: 'attention' };
    }
    if (status.sessionState === 'restorable') {
      return { label: tr('可恢复'), tone: status.publicationState === 'clean' ? 'local-only' : 'attention' };
    }
    if (status.publicationState === 'local-changes') return { label: tr('待上传'), tone: 'attention' };
  }
  return queueState(props.queue) ?? { label: tr('已解锁'), tone: session?.dirty ? 'attention' : 'healthy' };
});
</script>

<template>
  <ProviderSourceCard :provider="provider" :queue :conflicts="conflicts" :state="state"
    @inspect="emit('inspect', $event)" @resolve="(conflict, resolution) => emit('resolve', conflict, resolution)"
    :icon="oneDrive ? 'cloud' : 'key'" :subtitle="subtitle" :busy="busy || Boolean(operation)"
    :remote-label="tr('采用 KDBX 版本')" :delete-label="tr('接受文件删除')">
    <template v-if="remote">
      <KeePassSourceStatus v-if="remoteStatus" :status="remoteStatus" />
      <KeePassProjectConflicts :provider="provider" :items="items" :revision="revision" :disabled="busy || Boolean(operation) || !provider.enabled" @completed="emit('completed')" />
      <div v-if="remoteError" class="keepass-remote-error" role="alert">
        <m3e-icon :name="remoteError.icon || 'error'" />
        <div><strong>{{ remoteError.title }}</strong><p>{{ remoteError.message }}</p></div>
        <m3e-button v-if="remoteError.action !== 'none'" variant="tonal" :disabled="busy || Boolean(operation)" @click="emit('recover', remoteError)">{{ remoteError.actionLabel }}</m3e-button>
      </div>
      <div v-if="remoteStatus?.publicationState === 'pending-confirmation'" class="provider-dirty-warning" role="status">
        <m3e-icon name="pending_actions" />
        <div><strong>{{ tr('上次结果待确认') }}</strong>
          <p>{{ tr('检测到加密持久操作记录。本机工作副本仍保留，恢复会话或再次同步会复用原操作语义。') }}</p>
        </div>
      </div>
      <div v-else-if="remoteStatus?.publicationState === 'local-changes'" class="provider-dirty-warning" role="status">
        <m3e-icon name="cloud_upload" />
        <div><strong>{{ tr('本机工作副本有待上传修改') }}</strong>
          <p>{{ tr('修改已经加密保存，浏览器后台重启不会丢失；同步后其他设备才能读取。') }}</p>
        </div>
      </div>
    </template>
    <p v-else-if="provider.lastError" class="form-error">{{ provider.lastError }}</p>

    <details class="source-session-details">
      <summary>{{ tr('数据库信息') }}</summary>
      <div v-if="!remote || remoteStatus" class="provider-session-summary" :class="{ locked: !session }">
        <template v-if="session">
          <span><strong>{{ session.itemCount }}</strong><small>{{ tr('项目') }}</small></span>
          <span><strong>KDBX {{ session.versionMajor }}</strong><small>{{ session.cipherName || tr('现有加密算法') }}</small></span>
          <span><strong>{{ protectionLabel }}</strong><small>{{ tr('解锁保护') }}</small></span>
        </template>
        <p v-else-if="remote && remoteStatus"><m3e-icon name="encrypted" /><span>{{ remoteStatus.sessionState === 'restorable' ? tr('本机加密工作副本可恢复，无需重新下载远端文件。') : oneDrive ? tr('需要重新连接') : tr('请重新连接 WebDAV 文件并验证数据库凭据。') }}</span></p>
        <p v-else-if="!remote"><m3e-icon name="lock" /><span>{{ tr('本地文件会话已锁定；需要重新选择文件并解锁。') }}</span></p>
      </div>
      <p v-if="!oneDrive" class="provider-capability-note"><m3e-icon name="info" /><span>{{ remote ? tr('WebDAV 使用本机加密工作副本和精确 ETag 条件写入；并发修改会重组或明确停止，远端文件不会按最后修改时间静默覆盖。') : tr('本机加密副本可在重新解锁后继续编辑；原文件需要导出后自行保存。Twofish KDBX 需先转换为 AES-256。') }}</span></p>
    </details>
    <ul v-if="session?.warnings.length" class="provider-warning-list" :aria-label="tr('KeePass 兼容性提示')"><li v-for="warning in session?.warnings" :key="warning">{{ warning }}</li></ul>
    <p v-if="session?.skipped.length" class="supporting">{{ tr('有 {0} 个本版本无法解析的条目，已保留在 KDBX 中且不会被改写。', { 0: session?.skipped.length }) }}</p>
    <div v-if="!remote && session?.dirty" class="provider-dirty-warning" role="status">
      <m3e-icon name="save" />
      <div><strong>{{ tr('有尚未导出的 KDBX 修改') }}</strong>
        <p>{{ hasLocalKeePassWorkingCopy(provider.config) ? tr('已保存的修改会在本机加密保留。请导出并自行保存原文件；锁定或重启后仍需文件凭据才能继续。') : tr('修改只在内存中。请立即导出并手动覆盖原文件；锁库、关闭浏览器或后台重启都会丢失未导出的文件改动。') }}</p>
      </div>
    </div>
    <template #before-first-sync>
      <p v-if="remote && remoteStatus" class="supporting">
        {{ remoteStatus.updatedAt ? tr('本机副本更新：{0}', { 0: new Date(remoteStatus.updatedAt).toLocaleString(locale) }) : tr('尚未完成首次同步。') }}
      </p>
    </template>
    <template #actions>
      <m3e-button v-if="activeSync" variant="text" @click="emit('cancel')">
        <m3e-icon slot="icon" name="cancel" />{{ tr('取消同步') }}
      </m3e-button>
      <m3e-button v-else-if="remote && remoteStatus?.sessionState === 'restorable'" variant="filled" :disabled="Boolean(operation) || busy" @click="emit('restore')">
        <m3e-icon slot="icon" name="restore" />{{ active && operation === 'restore' ? tr('恢复中…') : tr('恢复本机会话') }}
      </m3e-button>
      <m3e-button v-else variant="filled" :disabled="!session || Boolean(operation) || busy" @click="emit('sync')">
        <m3e-icon slot="icon" name="sync" />{{ queue?.failed ? tr('重试同步') : tr('立即同步') }}
      </m3e-button>
      <m3e-button v-if="session" variant="text" :disabled="Boolean(operation)" @click="emit('groups')">
        <m3e-icon slot="icon" name="folder_managed" />{{ tr('管理分组') }}
      </m3e-button>
      <m3e-button variant="text" :disabled="Boolean(operation)" @click="emit('transfer')">
        <m3e-icon slot="icon" name="drive_file_move" />{{ tr('批量传输') }}
      </m3e-button>
      <m3e-button v-if="session" :variant="!remote && session?.dirty ? 'filled' : 'text'" :disabled="Boolean(operation)" @click="emit('export')">
        <m3e-icon slot="icon" name="download" />{{ active && operation === 'export' ? tr('导出中…') : remote ? tr('导出备份副本') : tr('导出 KDBX') }}
      </m3e-button>
      <m3e-button v-if="session" variant="text" :disabled="Boolean(operation)" @click="emit('lock')">
        <m3e-icon slot="icon" name="lock" />{{ active && operation === 'lock' ? tr('锁定中…') : tr('锁定') }}
      </m3e-button>
      <m3e-icon-button :aria-label="tr('管理 KeePass')" @click="emit('edit')"><m3e-icon name="settings" /></m3e-icon-button>
      <m3e-icon-button :aria-label="tr('移除 KeePass')" @click="emit('remove')"><m3e-icon name="delete" /></m3e-icon-button>
    </template>
  </ProviderSourceCard>
</template>
