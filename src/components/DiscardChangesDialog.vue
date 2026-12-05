<script setup lang="ts">
import { tr } from '../i18n';
import M3eIconBadge from './M3eIconBadge.vue';
defineEmits<{ continueEditing: []; discard: [] }>();
</script>
<template>
  <m3e-dialog v-material-dialog open class="material-dialog discard-changes-dialog" data-discard-dialog @keydown.stop @closed.self="$emit('continueEditing')">
    <div slot="header" class="discard-dialog-header">
      <M3eIconBadge class="discard-dialog-badge" tone="error" size="38px" icon-size="20px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon name="warning" />
      </M3eIconBadge>
      <h2>{{ tr('放弃未保存的修改？') }}</h2>
    </div>
    <div class="discard-dialog-body">
      <p>{{ tr('这次输入尚未保存。继续编辑可以保留当前内容。') }}</p>
    </div>
    <footer slot="actions" end class="discard-dialog-actions">
      <m3e-button type="button" variant="text" class="discard-action-danger" @click="$emit('discard')">{{ tr('放弃修改') }}</m3e-button>
      <m3e-button type="button" variant="filled" autofocus @click="$emit('continueEditing')">{{ tr('继续编辑') }}</m3e-button>
    </footer>
  </m3e-dialog>
</template>
<style scoped>
.discard-changes-dialog {
  --m3e-dialog-min-width: min(360px, calc(100vw - 24px));
  --m3e-dialog-max-width: min(440px, calc(100vw - 24px));
  --m3e-dialog-container-color: var(--md-sys-color-surface-container-low, var(--app-surface));
}
.discard-dialog-header {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.discard-dialog-header h2 {
  margin: 0;
  font-size: clamp(1.05rem, 0.95rem + 0.35vw, 1.2rem);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.discard-dialog-body {
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
}
.discard-dialog-body p {
  margin: 0;
  font-size: .88rem;
  line-height: 1.5;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}
.discard-dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.discard-action-danger {
  --m3e-text-button-label-text-color: var(--md-sys-color-error, #ba1a1a);
  color: var(--md-sys-color-error, #ba1a1a);
}
@media (max-width: 380px) {
  .discard-dialog-badge { display: none; }
  .discard-dialog-actions { width: 100%; }
  .discard-dialog-actions m3e-button { flex: 1 1 auto; }
}
</style>
