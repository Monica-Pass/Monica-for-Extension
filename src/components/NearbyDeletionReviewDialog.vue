<script setup lang="ts">
import { tr } from '../i18n';
import M3eIconBadge from './M3eIconBadge.vue';

defineProps<{ count: number; peerName?: string; busy: boolean; incoming?: boolean }>();
const emit = defineEmits<{ choose: [choice: 'omit' | 'include']; cancel: [] }>();
</script>

<template>
  <m3e-dialog v-material-dialog open class="material-dialog deletion-review-dialog" :close-label="tr('取消同步')" @closed.self="emit('cancel')">
    <div slot="header" class="deletion-review-header">
      <M3eIconBadge class="deletion-review-badge" tone="error" size="38px" icon-size="20px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon name="delete_history" />
      </M3eIconBadge>
      <h2>{{ tr('发现历史删除记录') }}</h2>
    </div>
    <div class="deletion-review" data-nearby-deletion-review>
      <p v-if="peerName" class="deletion-review-peer"><m3e-icon name="devices" aria-hidden="true" /><span>{{ tr(incoming ? '来自：{0}' : '发送到：{0}', { 0: peerName }) }}</span></p>
      <div class="deletion-review-callout">
        <m3e-icon name="warning" aria-hidden="true" />
        <p>{{ tr(incoming ? '收到 {0} 条历史删除记录。尚未修改本机内容，请选择本次如何处理。' : '待发送内容中有 {0} 条历史删除记录。尚未开始传输，请选择本次如何处理。', { 0: count }) }}</p>
      </div>
      <p class="deletion-review-note">{{ tr(incoming ? '跳过删除可保留本机内容；包含删除可能将本机对应的密码或验证码移入回收站。此选择仅对本次同步有效。' : '跳过删除可保留另一端的内容；包含删除可能将另一端对应的密码或验证码移入回收站。此选择仅对本次同步有效。') }}</p>
    </div>
    <div slot="actions" class="deletion-review-actions">
      <m3e-button variant="filled" :disabled="busy" @click="emit('choose', 'omit')">{{ tr('跳过删除，继续同步') }}</m3e-button>
      <m3e-button variant="tonal" class="deletion-include-btn" :disabled="busy" @click="emit('choose', 'include')">{{ tr('本次包含删除') }}</m3e-button>
      <m3e-button variant="text" :disabled="busy" @click="emit('cancel')">{{ tr('取消同步') }}</m3e-button>
    </div>
  </m3e-dialog>
</template>

<style scoped>
.deletion-review-dialog {
  --m3e-dialog-max-width: min(460px, calc(100vw - 24px));
  --m3e-dialog-container-color: var(--md-sys-color-surface-container-low, var(--app-surface));
}
.deletion-review-header { display: flex; align-items: center; gap: 12px; min-width: 0; }
.deletion-review-header h2 { margin: 0; font-size: clamp(1.05rem, 0.95rem + 0.35vw, 1.2rem); font-weight: 600; line-height: 1.3; letter-spacing: -0.015em; overflow-wrap: anywhere; }
.deletion-review { display: grid; gap: 10px; }
.deletion-review p { margin: 0; line-height: 1.5; overflow-wrap: anywhere; }
.deletion-review-peer {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  max-width: 100%;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--md-sys-color-surface-container-highest, var(--app-surface-high));
  color: var(--md-sys-color-on-surface);
  font-size: .82rem;
  font-weight: 500;
}
.deletion-review-peer m3e-icon { --m3e-icon-size: 16px; color: var(--md-sys-color-primary); flex: 0 0 auto; }
.deletion-review-callout {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-size: .86rem;
  font-weight: 500;
}
.deletion-review-callout m3e-icon { --m3e-icon-size: 18px; margin-top: 2px; }
.deletion-review-note {
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: .82rem;
}
.deletion-review-actions { display: grid; gap: 8px; width: 100%; }
.deletion-review-actions m3e-button { width: 100%; }
.deletion-include-btn {
  --m3e-tonal-button-container-color: var(--md-sys-color-error-container, #ffdad6);
  --m3e-tonal-button-label-text-color: var(--md-sys-color-on-error-container, #410002);
}
@media (max-width: 380px) {
  .deletion-review-badge { display: none; }
}
</style>
