<script setup lang="ts">
import type { ProviderAccount, ProviderConflictResolution, ProviderConflictSummary } from '../core/model';
import { locale, tr } from '../i18n';
import { providerTone } from '../lib/m3e-icon-tones';
import { conflictTitle, type ProviderQueueStatus, type SourceState } from '../manager/provider-card';
import M3eIconBadge from './M3eIconBadge.vue';
import NativeRecoveryActions from './NativeRecoveryActions.vue';

defineProps<{
  provider: ProviderAccount;
  icon: string;
  subtitle: string;
  state: SourceState;
  queue?: ProviderQueueStatus;
  conflicts: ProviderConflictSummary[];
  busy: boolean;
  remoteLabel: string;
  deleteLabel: string;
}>();
const emit = defineEmits<{
  inspect: [conflict: ProviderConflictSummary];
  resolve: [conflict: ProviderConflictSummary, resolution: ProviderConflictResolution];
}>();
</script>

<template>
  <m3e-card variant="filled" class="motion-card source-card" :data-home-provider-id="provider.id" tabindex="-1">
    <div slot="content" class="stack" :aria-busy="busy">
      <div class="source-card-head">
        <div class="source-title">
          <M3eIconBadge class="source-icon" :tone="providerTone(provider.kind)" size="44px" icon-size="22px" aria-hidden="true">
            <m3e-icon :name="icon" />
          </M3eIconBadge>
          <div><h2>{{ provider.name }}</h2><p>{{ subtitle }}</p></div>
        </div>
        <span class="state" :class="`state-${state.tone}`" aria-live="polite">{{ state.label }}</span>
      </div>
      <slot />
      <p v-if="queue && (provider.kind !== 'mdbx2' || queue.pending || queue.failed || queue.recovering)" class="supporting">
        {{ tr('同步队列：{0} 项', { 0: queue.pending }) }}
        <span v-if="queue.recovering">{{ tr('· {0} 项正在恢复远端结果', { 0: queue.recovering }) }}</span>
        <span v-if="queue.failed">{{ tr('· {0} 项失败 · 已尝试 {1}/5 次', { 0: queue.failed, 1: queue.maxAttempts }) }}</span>
      </p>
      <div v-for="conflict in conflicts" :key="conflict.id" class="provider-conflict">
        <strong>{{ conflictTitle(conflict) }}</strong>
        <p>{{ tr(conflict.reason) }}</p>
        <small><time :datetime="conflict.detectedAt">{{ new Date(conflict.detectedAt).toLocaleString(locale) }}</time></small>
        <NativeRecoveryActions v-if="conflict.nativeReview" :conflict="conflict" :busy="busy"
          @inspect="emit('inspect', conflict)" @resolve="emit('resolve', conflict, $event)" />
        <div v-else-if="conflict.local || conflict.remote" class="conflict-actions">
          <m3e-button v-if="conflict.local" variant="tonal" :disabled="busy" @click="emit('resolve', conflict, 'keep-local')">
            {{ tr('保留浏览器版本') }}
          </m3e-button>
          <m3e-button variant="text" :disabled="busy" @click="emit('resolve', conflict, 'use-remote')">
            {{ conflict.remote ? remoteLabel : deleteLabel }}
          </m3e-button>
        </div>
      </div>
      <p v-if="provider.lastSyncAt" class="supporting">
        {{ tr('上次同步：{0}', { 0: new Date(provider.lastSyncAt).toLocaleString(locale) }) }}
      </p>
      <slot v-else name="before-first-sync" />
      <div class="source-actions"><slot name="actions" /></div>
      <slot name="notes" />
    </div>
  </m3e-card>
</template>
