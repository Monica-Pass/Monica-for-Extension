<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { LoginItem } from '../core/model';
import { passwordProjectGroups } from '../core/password-project-view';
import { projectRestoreRequest, saveProjectRestore } from '../manager/project-restore';
import { vaultClient } from '../runtime/client';
import { tr } from '../i18n';
import M3eIconBadge from './M3eIconBadge.vue';

const props = defineProps<{ items: LoginItem[]; anchorItemId: string; sourceName: string; keepassProject?: LoginItem[] }>();
const emit = defineEmits<{ close: []; completed: []; changed: []; pending: [] }>();
const request = props.keepassProject ? projectRestoreRequest(props.items, props.anchorItemId, true, props.keepassProject)
  : projectRestoreRequest(props.items, props.anchorItemId);
const busy = ref(false), error = ref(''), attempted = ref(false), unstaged = ref(false);
let disposed = false;
onBeforeUnmount(() => { disposed = true; });
const groups = computed(() => passwordProjectGroups(props.items));
async function restore() {
  if (busy.value) return;
  busy.value = true; error.value = ''; attempted.value = true;
  try {
    const result = await saveProjectRestore(vaultClient, request);
    if (disposed) return;
    if (result.status === 'completed') emit('completed');
    else error.value = tr('操作尚未完成，可以继续重试。');
  } catch (cause) {
    if (disposed) return;
    error.value = cause instanceof Error ? tr(cause.message) : tr('恢复失败，请重试。');
    unstaged.value = (cause as { code?: string })?.code === 'password-project-restore-not-staged';
  } finally { if (!disposed) { busy.value = false; emit('changed'); } }
}
</script>
<template>
  <div class="modal-backdrop" role="presentation" @mousedown.self="!busy && emit('close')">
    <section class="editor-dialog project-restore-dialog" role="dialog" aria-modal="true" aria-labelledby="project-restore-title" :aria-busy="busy" data-project-restore-dialog>
      <header class="restore-dialog-header">
        <div class="restore-dialog-heading">
          <M3eIconBadge class="restore-dialog-badge" tone="primary" size="36px" icon-size="19px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="restore" /></M3eIconBadge>
          <h2 id="project-restore-title">{{ tr('恢复整个密码项目') }}</h2>
        </div>
        <m3e-icon-button data-dialog-close :aria-label="tr('关闭确认对话框')" :disabled="busy" @click="emit('close')"><m3e-icon name="close" /></m3e-icon-button>
      </header>
      <div class="restore-dialog-body">
        <div class="restore-project-row restore-project-hero">
          <M3eIconBadge tone="secondary" size="34px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="key" /></M3eIconBadge>
          <div><strong>{{ items[0].title }}</strong><small>{{ sourceName }}</small></div>
        </div>
        <p class="restore-summary">{{ tr(keepassProject ? '恢复此项目回收站中的 {0} 个密码。' : '恢复本次删除的 {0} 个密码。', {0: items.length}) }}</p>
        <div class="restore-members" data-restore-members>
          <div v-for="(group, index) in groups || []" :key="group.id" class="restore-project-row"><m3e-icon name="person" aria-hidden="true" /><div><strong>{{ group.label || tr('凭据组 {0}', {0: index + 1}) }}</strong><small>{{ tr('{0} 个密码', {0: group.rows.length}) }}</small></div></div>
          <div v-if="!groups" class="restore-project-row"><m3e-icon name="password" aria-hidden="true" /><span>{{ tr('{0} 个密码', {0: items.length}) }}</span></div>
        </div>
        <p class="restore-explanation">{{ tr(keepassProject ? '包含此项目较早删除的成员。原始内容、分组和附件会保留；确认后加入同步队列。' : '原始内容、分组和附件会保留；较早删除的成员不包含在本次恢复中。') }}</p>
        <p v-if="error" class="form-error restore-error-banner" role="alert"><m3e-icon name="error" aria-hidden="true" /><span>{{ error }}</span></p>
        <p v-if="busy" class="restore-status-banner" role="status">{{ tr('正在核对操作结果…') }}</p>
        <m3e-button v-if="error" class="restore-pending-btn" variant="text" :disabled="busy" data-restore-pending @click="emit('pending')">{{ unstaged || keepassProject ? tr('打开密码源') : tr('查看待处理操作') }}</m3e-button>
      </div>
      <footer class="restore-dialog-footer">
        <m3e-button variant="text" data-dialog-close autofocus :disabled="busy" @click="emit('close')">{{ attempted ? tr('关闭') : tr('取消') }}</m3e-button>
        <m3e-button variant="filled" :disabled="busy" data-confirm-project-restore @click="restore">{{ busy ? tr('正在处理…') : attempted ? tr('重试这次恢复') : tr('确认整组恢复') }}</m3e-button>
      </footer>
    </section>
  </div>
</template>
<style scoped>
.project-restore-dialog {
  width: min(32rem, calc(100vw - 16px));
  max-height: calc(100dvh - 16px);
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 26px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
}
.restore-dialog-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0;
  padding: 14px 16px 12px 20px;
  border-bottom: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 48%, transparent);
}
.restore-dialog-heading { display: flex; align-items: center; gap: 10px; min-width: 0; }
.restore-dialog-heading h2 { margin: 0; font-size: clamp(1rem, 0.92rem + 0.35vw, 1.18rem); font-weight: 600; line-height: 1.25; letter-spacing: -0.015em; overflow-wrap: anywhere; }
.restore-dialog-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: grid;
  align-content: start;
  gap: 10px;
  padding: 12px 20px 14px;
}
.restore-summary { font-size: .88rem; font-weight: 600; color: var(--md-sys-color-on-surface); }
.restore-members { display: grid; gap: 3px; }
.restore-project-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 50px;
  padding: 10px 14px;
  box-sizing: border-box;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
  min-width: 0;
}
.restore-project-hero {
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
}
.restore-project-hero small { color: inherit; opacity: .85; }
.restore-members .restore-project-row { border-radius: 6px; }
.restore-members .restore-project-row:first-child { border-radius: 18px 18px 6px 6px; }
.restore-members .restore-project-row:last-child { border-radius: 6px 6px 18px 18px; }
.restore-members .restore-project-row:only-child { border-radius: 18px; }
.restore-project-row > div { display: grid; gap: 2px; min-width: 0; }
.restore-project-row strong { font-size: .9rem; font-weight: 600; }
.restore-project-row > m3e-icon { color: var(--md-sys-color-primary); --m3e-icon-size: 20px; flex-shrink: 0; }
strong, small, p { overflow-wrap: anywhere; margin: 0; }
small { font-size: .8rem; color: var(--md-sys-color-on-surface-variant); }
.restore-explanation {
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
  color: var(--md-sys-color-on-surface-variant);
  font-size: .8rem;
  line-height: 1.45;
}
.restore-error-banner {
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
.restore-error-banner m3e-icon { --m3e-icon-size: 18px; margin-top: 1px; }
.restore-status-banner {
  padding: 8px 12px;
  border-radius: 12px;
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-size: .82rem;
  font-weight: 500;
}
.restore-pending-btn { justify-self: start; }
.restore-dialog-footer {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 20px 14px;
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 48%, transparent);
}
@media (max-width: 480px) {
  .project-restore-dialog { border-radius: 22px; }
  .restore-dialog-header { padding: 10px 12px 8px 14px; }
  .restore-dialog-body { padding: 10px 14px; }
  .restore-dialog-footer { padding: 8px 14px 12px; }
  .restore-dialog-footer m3e-button { flex: 1 1 auto; }
}
@media (max-width: 380px) {
  .restore-dialog-badge { display: none; }
}
</style>
