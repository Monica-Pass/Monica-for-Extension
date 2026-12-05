<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { ProviderAccount } from '../core/model';
import type { Mdbx2VaultRuntimeStatus } from '../providers/mdbx2/native-contract';
import type { PasswordProjectRemovalStatus } from '../background/password-project-removal';
import { vaultClient } from '../runtime/client';
import { tr } from '../i18n';
import M3eIconBadge from './M3eIconBadge.vue';

const props = defineProps<{ providers: ProviderAccount[]; runtimeStatuses: Record<string, Mdbx2VaultRuntimeStatus>; revision: number }>();
const emit = defineEmits<{ completed: []; unlock: [provider: ProviderAccount] }>();
type RemovalRow = PasswordProjectRemovalStatus & { backend?: 'keepass' };
const operations = ref<RemovalRow[]>([]), busy = ref(''), loading = ref(false), error = ref(''), notice = ref('');
const root = ref<HTMLElement>();
let disposed = false, loadToken = 0;
onBeforeUnmount(() => { disposed = true; loadToken++; });
const connectionState = computed(() => JSON.stringify([props.revision, props.providers.map(p => [p.id, p.enabled, p.config.authenticated,
  props.runtimeStatuses[p.id]?.open, props.runtimeStatuses[p.id]?.available])]));
watch(connectionState, () => { void refresh(); }, { immediate: true });
function source(row: RemovalRow) { return props.providers.find(p => p.id === row.providerId); }
function locked(row: RemovalRow) {
  if (source(row)?.kind === 'bitwarden') return !source(row)?.enabled || !source(row)?.config.authenticated;
  if (row.backend === 'keepass') return !source(row)?.enabled;
  return !!row.providerId && (!source(row)?.enabled || !props.runtimeStatuses[row.providerId]?.open || !props.runtimeStatuses[row.providerId]?.available);
}
function status(row: RemovalRow) {
  if (row.preparationRecovery) return tr('正在核对操作结果…');
  if (row.backend === 'keepass') return tr('正在核对操作结果…');
  if (row.status === 'preparing' && row.passkeyPreservation) return tr('正在保留 Passkey');
  return row.status === 'preparing' ? tr('正在保留共享内容与附件') : row.status === 'restoring' ? tr('正在恢复密码与附件') : tr('正在完成移除');
}
async function refresh() {
  const token = ++loadToken; loading.value = true;
  try {
    const [rows, keepass] = await Promise.all([vaultClient.listPasswordProjectRemovals(), vaultClient.listKeePassProjectRemovals()]);
    if (!disposed && token === loadToken) operations.value = [...rows, ...keepass.map(row => ({
      operationId: row.operationId, providerId: row.providerId, title: row.title, backend: 'keepass' as const,
      status: row.phase,
      removedItemIds: row.removedItemIds, retainedItemIds: [], pendingRestoreItemIds: [], canCancel: row.canCancel, supported: true
    }))];
  }
  catch (cause) { if (!disposed && token === loadToken) error.value = cause instanceof Error ? tr(cause.message) : tr('操作失败'); }
  finally { if (!disposed && token === loadToken) loading.value = false; }
}
async function run(row: RemovalRow, cancel: boolean) {
  if (busy.value || !row.supported || cancel && !row.canCancel || !cancel && locked(row)) return;
  busy.value = row.operationId; error.value = ''; notice.value = '';
  try {
    // Lazy thunks keep method-call form (this-binding) and call exactly one client method, as before.
    const calls = row.backend === 'keepass'
      ? { cancel: () => vaultClient.cancelKeePassProjectRemoval(row.operationId), resume: () => vaultClient.resumeKeePassProjectRemoval(row.operationId) }
      : { cancel: () => vaultClient.cancelPasswordProjectRemoval(row.operationId), resume: () => vaultClient.resumePasswordProjectRemoval(row.operationId) };
    const result = await (cancel ? calls.cancel : calls.resume)();
    if (disposed) return;
    notice.value = result.status === 'cancelled' ? tr('已取消这次移除，其他编辑已保留。') : result.status === 'completed' ? tr('密码移除已完成。') : tr('操作尚未完成，可以继续重试。');
    const copies = 'passkeyPreservation' in result ? result.passkeyPreservation : undefined;
    if (result.status === 'cancelled' && copies && (copies.verified || copies.uncertain))
      notice.value += ' ' + tr('已创建或尚未确认的独立 Passkey 副本会保留在 Bitwarden，请同步后检查。');
  } catch (cause) { if (!disposed) error.value = cause instanceof Error ? tr(cause.message) : tr('操作失败'); }
  finally {
    if (!disposed) {
      busy.value = ''; emit('completed'); await refresh(); await nextTick();
      root.value?.querySelector<HTMLElement>('[data-removal-refresh]')?.focus();
    }
  }
}
</script>
<template>
  <section v-if="operations.length || error || notice" ref="root" class="pending-removals" data-pending-removals aria-labelledby="pending-removals-title" :aria-busy="Boolean(busy) || loading">
    <header class="pending-head">
      <div class="pending-title-row">
        <M3eIconBadge tone="tertiary" size="34px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="pending_actions" /></M3eIconBadge>
        <h2 id="pending-removals-title">{{ tr('未完成的密码移除') }}</h2>
      </div>
      <m3e-icon-button data-removal-refresh :aria-label="tr('刷新')" :disabled="Boolean(busy) || loading" @click="error = ''; refresh()"><m3e-icon name="refresh" /></m3e-icon-button>
    </header>
    <p v-if="error" class="form-error pending-error-banner" role="alert"><m3e-icon name="error" aria-hidden="true" /><span>{{ error }}</span></p>
    <p v-if="notice || busy" class="pending-status-banner" role="status">{{ busy ? tr('正在核对操作结果…') : notice }}</p>
    <article v-for="row in operations" :key="row.operationId" :data-removal-operation="row.operationId">
      <div class="joined">
        <div class="pending-row"><m3e-icon name="key" aria-hidden="true" /><div><strong>{{ row.title || tr('未命名项目') }}</strong><small>{{ row.providerId ? source(row)?.name || tr('密码源不可用') : tr('Monica 本地库') }} · {{ tr('移除 {0} 个密码', {0: row.removedItemIds.length}) }}</small></div></div>
        <div class="pending-row"><m3e-icon :class="{ 'is-locked': locked(row) }" :name="locked(row) ? 'lock' : 'pending_actions'" aria-hidden="true" /><div><span>{{ status(row) }}</span><small v-if="locked(row)">{{ source(row)?.kind === 'bitwarden' ? tr('请登录原 Bitwarden 账号后继续。') : tr('请先解锁密码库以继续。') }}</small><small v-if="row.passkeyPreservation">{{ tr('已核对 {0} / {1} 个独立 Passkey 副本', {0: row.passkeyPreservation.verified, 1: row.passkeyPreservation.total}) }}</small></div></div>
      </div>
      <p v-if="!row.supported" class="pending-unsupported">{{ tr('此来源的移除操作暂不受支持，原始内容已保留。') }}</p>
      <div class="actions">
        <m3e-button v-if="locked(row)" variant="tonal" :disabled="Boolean(busy) || !source(row) || !row.supported" @click="emit('unlock', source(row)!)"><m3e-icon slot="icon" name="lock_open" />{{ source(row)?.kind === 'bitwarden' ? tr('重新登录') : tr('解锁并设置') }}</m3e-button>
        <m3e-button v-else variant="tonal" :disabled="Boolean(busy) || !row.supported" data-removal-resume @click="run(row, false)"><m3e-icon slot="icon" name="restore" />{{ tr('核对并继续') }}</m3e-button>
        <m3e-button v-if="row.canCancel" variant="text" :disabled="Boolean(busy)" data-removal-cancel @click="run(row, true)"><m3e-icon slot="icon" name="undo" />{{ tr('取消这次移除') }}</m3e-button>
      </div>
    </article>
  </section>
</template>
<style scoped>
.pending-removals {
  display: grid;
  gap: 12px;
  min-width: 0;
  margin: 0 0 16px;
  padding: 14px 16px;
  border-radius: 22px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 48%, transparent);
}
.pending-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.pending-title-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
h2 { margin: 0; font-size: .98rem; font-weight: 600; letter-spacing: -0.01em; overflow-wrap: anywhere; }
article { display: grid; gap: 10px; min-width: 0; }
article + article { padding-top: 10px; border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 45%, transparent); }
.joined { display: grid; gap: 3px; }
.pending-row {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 10px 14px;
  min-height: 50px;
  box-sizing: border-box;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
  border-radius: 6px;
}
.pending-row:first-child { border-radius: 18px 18px 6px 6px; }
.pending-row:last-child { border-radius: 6px 6px 18px 18px; }
.pending-row > div { display: grid; gap: 2px; min-width: 0; }
.pending-row strong { font-size: .9rem; font-weight: 600; }
.pending-row > span, .pending-row > div > span { font-size: .86rem; }
.pending-row m3e-icon { color: var(--md-sys-color-primary); --m3e-icon-size: 20px; flex: 0 0 auto; }
.pending-row m3e-icon.is-locked { color: var(--md-sys-color-error); }
p, strong, small, span { overflow-wrap: anywhere; margin: 0; }
small { font-size: .78rem; color: var(--md-sys-color-on-surface-variant); }
.pending-unsupported { font-size: .82rem; color: var(--md-sys-color-on-surface-variant); }
.pending-error-banner {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-size: .82rem;
  font-weight: 500;
  white-space: pre-wrap;
}
.pending-error-banner m3e-icon { --m3e-icon-size: 18px; margin-top: 1px; }
.pending-status-banner {
  padding: 8px 12px;
  border-radius: 12px;
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-size: .82rem;
  font-weight: 500;
}
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
@media (max-width: 600px) { .actions { display: grid; } .actions m3e-button { width: 100%; } }
</style>
