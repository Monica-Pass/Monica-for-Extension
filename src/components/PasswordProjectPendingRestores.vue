<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { ProviderAccount } from '../core/model';
import type { Mdbx2VaultRuntimeStatus } from '../providers/mdbx2/native-contract';
import type { PasswordProjectRestoreStatus } from '../background/password-project-restore';
import { vaultClient } from '../runtime/client';
import { tr } from '../i18n';
import M3eIconBadge from './M3eIconBadge.vue';
const props = defineProps<{ providers: ProviderAccount[]; runtimeStatuses: Record<string, Mdbx2VaultRuntimeStatus>; revision: number }>();
const emit = defineEmits<{ completed: []; unlock: [provider: ProviderAccount] }>();
const operations = ref<PasswordProjectRestoreStatus[]>([]), busy = ref(''), error = ref(''), notice = ref(''), root = ref<HTMLElement>();
let disposed = false, token = 0;
onBeforeUnmount(() => { disposed = true; token++; });
const connection = computed(() => JSON.stringify([props.revision, props.providers.map(p => [p.id, p.enabled, props.runtimeStatuses[p.id]?.open])]));
watch(connection, () => { void refresh(); }, { immediate: true });
function source(row: PasswordProjectRestoreStatus) { return props.providers.find(p => p.id === row.providerId); }
function locked(row: PasswordProjectRestoreStatus) { return !source(row)?.enabled || !props.runtimeStatuses[row.providerId]?.open || !props.runtimeStatuses[row.providerId]?.available; }
async function refresh() {
  const current = ++token;
  try { const rows = await vaultClient.listPasswordProjectRestores(); if (!disposed && current === token) operations.value = rows; }
  catch (cause) { if (!disposed && current === token) error.value = cause instanceof Error ? tr(cause.message) : tr('操作失败'); }
}
async function run(row: PasswordProjectRestoreStatus) {
  if (busy.value || locked(row)) return;
  busy.value = row.operationId; error.value = ''; notice.value = '';
  try {
    const result = await vaultClient.resumePasswordProjectRestore(row.operationId);
    if (!disposed) notice.value = result.status === 'completed' ? tr('密码项目已恢复。') : tr('操作尚未完成，可以继续重试。');
  } catch (cause) { if (!disposed) error.value = cause instanceof Error ? tr(cause.message) : tr('操作失败'); }
  finally { if (!disposed) { busy.value = ''; emit('completed'); await refresh(); await nextTick(); root.value?.querySelector<HTMLElement>('[data-restores-refresh]')?.focus(); } }
}
</script>
<template>
  <section v-if="operations.length || error || notice" ref="root" class="pending-restores" data-pending-restores aria-labelledby="pending-restores-title" :aria-busy="Boolean(busy)">
    <header class="pending-head">
      <div class="pending-title-row">
        <M3eIconBadge tone="secondary" size="34px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="restore" /></M3eIconBadge>
        <h2 id="pending-restores-title">{{ tr('未完成的密码恢复') }}</h2>
      </div>
      <m3e-icon-button data-restores-refresh :aria-label="tr('刷新')" :disabled="Boolean(busy)" @click="error = ''; refresh()"><m3e-icon name="refresh" /></m3e-icon-button>
    </header>
    <p v-if="error" class="form-error pending-error-banner" role="alert"><m3e-icon name="error" aria-hidden="true" /><span>{{ error }}</span></p>
    <p v-if="notice || busy" class="pending-status-banner" role="status">{{ busy ? tr('正在核对操作结果…') : notice }}</p>
    <article v-for="row in operations" :key="row.operationId" :data-restore-operation="row.operationId">
      <div class="joined">
        <div class="pending-row"><m3e-icon name="key" aria-hidden="true" /><div><strong>{{ row.title || tr('未命名项目') }}</strong><small>{{ source(row)?.name || tr('密码源不可用') }} · {{ tr('{0} 个密码', {0: row.memberIds.length}) }}</small></div></div>
        <div class="pending-row"><m3e-icon :class="{ 'is-locked': locked(row) }" :name="locked(row) ? 'lock' : 'pending_actions'" aria-hidden="true" /><span>{{ locked(row) ? tr('请先解锁密码库以继续。') : tr('等待恢复完成') }}</span></div>
      </div>
      <div class="actions">
        <m3e-button v-if="locked(row)" variant="tonal" :disabled="Boolean(busy) || !source(row)" @click="emit('unlock', source(row)!)"><m3e-icon slot="icon" name="lock_open" />{{ tr('解锁并设置') }}</m3e-button>
        <m3e-button v-else variant="tonal" :disabled="Boolean(busy)" data-restore-resume @click="run(row)"><m3e-icon slot="icon" name="restore" />{{ tr('核对并继续') }}</m3e-button>
      </div>
    </article>
  </section>
</template>
<style scoped>
.pending-restores {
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
.pending-row > span { font-size: .86rem; }
.pending-row m3e-icon { color: var(--md-sys-color-primary); --m3e-icon-size: 20px; flex-shrink: 0; }
.pending-row m3e-icon.is-locked { color: var(--md-sys-color-error); }
p, strong, small, span { overflow-wrap: anywhere; margin: 0; }
small { font-size: .78rem; color: var(--md-sys-color-on-surface-variant); }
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
