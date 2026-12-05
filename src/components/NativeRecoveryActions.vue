<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import type { NativeRecoverySource, ProviderConflictSummary } from '../core/model';

const props = defineProps<{ conflict: ProviderConflictSummary; busy?: boolean }>();
const emit = defineEmits<{ inspect: []; resolve: [resolution: 'stop-recovery' | 'review-project' | 'discard-draft'] }>();
const querying = ref(false), error = ref(''), sources = ref<NativeRecoverySource[]>([]);
let attempt = 0;
watch(() => [props.conflict.id, props.conflict.nativePending, props.conflict.nativeStopped], () => {
  attempt++; querying.value = false; sources.value = []; error.value = '';
});
onBeforeUnmount(() => { attempt++; sources.value = []; });
const labels: Record<NativeRecoverySource['outcome'], string> = {
  committed: '已提交', unchanged: '无需更改', rejected: '原请求已拒绝执行', prepared: '已准备，尚未确认提交',
  unrecorded: '原回执不可用，历史结果未知', retired: '旧请求已过期，历史结果未知', unavailable: '来源暂不可用，请解锁后重试'
};
async function query() {
  const current = ++attempt; querying.value = true; error.value = '';
  try { const rows = await vaultClient.queryNativeRecovery(props.conflict.id); if (current === attempt) sources.value = rows; }
  catch (cause) { if (current === attempt) error.value = cause instanceof Error ? cause.message : String(cause); }
  finally { if (current === attempt) querying.value = false; }
}
</script>

<template>
  <div class="native-recovery">
    <ul v-if="sources.length" aria-live="polite"><li v-for="source in sources" :key="source.providerId"><strong>{{ source.name }}</strong><span>{{ tr(labels[source.outcome]) }}</span></li></ul>
    <p v-if="error" role="alert">{{ tr(error) }}</p>
    <div class="conflict-actions">
      <m3e-button variant="text" @click="emit('inspect')">{{ tr('查看保留草稿') }}</m3e-button>
      <template v-if="conflict.nativePending">
        <m3e-button variant="tonal" :disabled="busy || querying" @click="query">{{ tr('只读核对来源') }}</m3e-button>
        <m3e-button variant="text" :disabled="busy || querying" @click="emit('resolve', 'stop-recovery')">{{ conflict.nativeStopped ? tr('重试停止') : tr('停止原操作') }}</m3e-button>
      </template>
      <m3e-button v-else-if="!conflict.nativeReviewed" variant="tonal" :disabled="busy" @click="emit('resolve', 'review-project')">{{ tr('重新审阅完整项目') }}</m3e-button>
      <m3e-button v-else variant="text" :disabled="busy" @click="emit('resolve', 'discard-draft')">{{ tr('删除草稿') }}</m3e-button>
    </div>
  </div>
</template>

<style scoped>
.native-recovery { display: grid; gap: 10px; min-width: 0; }
.native-recovery ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 3px; }
.native-recovery li { display: grid; gap: 2px; padding: 10px 14px; border-radius: 6px; background: var(--md-sys-color-surface-container-lowest, var(--md-sys-color-surface-container)); overflow-wrap: anywhere; }
.native-recovery li:first-child { border-start-start-radius: 14px; border-start-end-radius: 14px; }
.native-recovery li:last-child { border-end-start-radius: 14px; border-end-end-radius: 14px; }
.native-recovery li span { font-size: .84rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.native-recovery p { margin: 0; padding: 8px 12px; border-radius: 12px; font-size: .84rem; background: var(--md-sys-color-error-container, #ffdad6); color: var(--md-sys-color-on-error-container, #410002); overflow-wrap: anywhere; }
.conflict-actions { display: flex; gap: 8px; flex-wrap: wrap; }
</style>
