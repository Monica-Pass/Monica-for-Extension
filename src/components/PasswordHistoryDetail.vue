<script setup lang="ts">
import { writeSecretClipboard } from '../lib/secret-clipboard';
import { computed, nextTick, ref, watch } from 'vue';
import type { LoginItem } from '../core/model';
import { tr, locale } from '../i18n';
const props = defineProps<{ item: LoginItem; localOnly: boolean; remove?: (item: LoginItem, index: number) => Promise<void> }>();
const open = ref(false), revealed = ref<number[]>([]), pending = ref(false), confirmIndex = ref<number>(), status = ref('');
const rootEl = ref<HTMLElement>();
const rows = computed(() => (props.item.passwordHistory || []).map((entry, index) => ({ ...entry, index }))
  .sort((a, b) => Date.parse(b.lastUsedAt) - Date.parse(a.lastUsedAt) || a.index - b.index));
watch(() => [props.item.id, props.item.updatedAt, JSON.stringify(props.item.passwordHistory)], (current, previous) => {
  revealed.value = []; status.value = '';
  // Sync can acknowledge a new revision without changing any historical row.
  // Keep the selected row in that case; a changed list requires a new choice.
  if (current[0] !== previous[0] || current[2] !== previous[2]) confirmIndex.value = undefined;
});
watch(confirmIndex, async (index) => {
  if (index === undefined) return;
  await nextTick();
  const panel = rootEl.value?.querySelector<HTMLElement>('.history-confirm');
  if (!panel) return;
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  panel.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
});
const mountedRows = ref(false);
function toggleOpen() {
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  mountedRows.value = open.value && !reduceMotion;
  open.value = !open.value;
  revealed.value = [];
  confirmIndex.value = undefined;
}
function date(value: string) { return Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(locale.value) : value; }
async function copy(value: string) {
  try { await writeSecretClipboard(value); status.value = tr('已复制历史密码。'); }
  catch { status.value = tr('复制失败，请手动选择内容。'); }
}
async function deleteEntry(index: number) {
  if (!props.remove || pending.value) return;
  pending.value = true;
  try { await props.remove(props.item, index); confirmIndex.value = undefined; status.value = tr('已删除此条密码历史。'); }
  catch (error) { status.value = error instanceof Error ? error.message : tr('删除历史失败，请重试。'); }
  finally { pending.value = false; }
}
</script>

<template>
  <section ref="rootEl" class="detail-section password-history">
    <m3e-button variant="tonal" class="history-heading" :aria-expanded="open" @click="toggleOpen">
      <m3e-icon slot="icon" name="history" />
      <span>{{ tr('密码历史') }} · {{ rows.length }}</span>
      <m3e-icon slot="trailing-icon" :name="open ? 'expand_less' : 'expand_more'" aria-hidden="true" />
    </m3e-button>
    <div class="history-disclosure" :class="{ open }" :inert="!open" :aria-hidden="!open" @transitionend.self="mountedRows = open">
      <div class="history-content">
      <template v-if="open || mountedRows">
      <p v-if="item.passwordHistoryIncomplete" class="supporting history-note">{{ tr('部分历史无法显示，已保留在原密码源。') }}</p>
      <p v-if="localOnly" class="supporting history-note">{{ tr('此密码源的历史仅保存在当前浏览器。') }}</p>
      <p v-if="!rows.length" class="supporting history-empty">{{ tr('暂无密码历史') }}</p>
      <ol v-else class="history-list">
        <li v-for="(entry, position) in rows" :key="entry.index" class="history-row" :class="{ 'is-confirming': confirmIndex === entry.index }">
          <div class="history-row-main">
            <div class="history-row-copy">
              <strong>{{ tr('版本 {0}', { 0: rows.length - position }) }}</strong>
              <time :datetime="entry.lastUsedAt">{{ date(entry.lastUsedAt) }}</time>
              <code :class="{ 'is-revealed': revealed.includes(entry.index) }">{{ revealed.includes(entry.index) ? entry.password : '••••••••' }}</code>
            </div>
            <div class="history-actions">
              <m3e-icon-button :aria-label="tr(revealed.includes(entry.index) ? '隐藏历史密码 {0}' : '显示历史密码 {0}', { 0: position + 1 })" @click="revealed = revealed.includes(entry.index) ? revealed.filter(i => i !== entry.index) : [...revealed, entry.index]"><m3e-icon :name="revealed.includes(entry.index) ? 'visibility_off' : 'visibility'" /></m3e-icon-button>
              <m3e-icon-button :aria-label="tr('复制历史密码 {0}', { 0: position + 1 })" @click="copy(entry.password)"><m3e-icon name="content_copy" /></m3e-icon-button>
              <m3e-icon-button v-if="remove && !item.deletedAt" :disabled="pending" :aria-label="tr('删除历史密码 {0}', { 0: position + 1 })" @click="confirmIndex = entry.index"><m3e-icon name="delete" /></m3e-icon-button>
            </div>
          </div>
          <div v-if="confirmIndex === entry.index" class="history-confirm" role="region" :aria-label="tr('删除这条历史')">
            <div class="history-confirm-copy">
              <m3e-icon name="warning" aria-hidden="true" />
              <p>{{ tr('删除这条历史？当前密码保持不变。') }}</p>
            </div>
            <div class="history-confirm-actions">
              <m3e-button variant="text" :disabled="pending" @click="confirmIndex = undefined">{{ tr('取消') }}</m3e-button>
              <m3e-button variant="filled" class="history-confirm-delete" :disabled="pending" @click="deleteEntry(entry.index)">{{ tr('删除这条历史') }}</m3e-button>
            </div>
          </div>
        </li>
      </ol>
      </template>
      </div>
    </div>
    <p v-if="status" class="history-status" role="status">{{ status }}</p>
  </section>
</template>

<style scoped>
.password-history { display: grid; gap: 10px; min-width: 0; }
.history-heading { max-width: 100%; justify-self: start; }
.history-disclosure { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 220ms ease; }
.history-disclosure.open { grid-template-rows: 1fr; }
.history-row-copy strong { font-size: .8125rem; color: var(--md-sys-color-primary); }
.history-content { min-height: 0; overflow: hidden; display: grid; gap: 8px; min-width: 0; }
.history-note, .history-empty { margin: 0; font-size: 0.8125rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.history-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 3px; }
.history-row { display: grid; gap: 10px; padding: 10px 14px; border-radius: 6px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); min-width: 0; transition: border-radius var(--m3e-spring-spatial, 240ms cubic-bezier(0.32, 0.72, 0, 1)), background-color var(--m3e-ease-effects, 160ms ease); }
.history-row:first-child { border-start-start-radius: 18px; border-start-end-radius: 18px; }
.history-row:last-child { border-end-start-radius: 18px; border-end-end-radius: 18px; }
.history-row.is-confirming { border-radius: 16px; background: var(--md-sys-color-surface-container, var(--app-surface-2)); }
.history-row-main { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; min-width: 0; }
.history-row-copy { flex: 1 1 160px; min-width: 0; display: grid; gap: 2px; }
.history-row time { display: block; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: 0.75rem; }
.history-row code { display: block; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; font-size: 0.875rem; letter-spacing: 0.04em; color: var(--md-sys-color-on-surface, var(--app-text)); }
.history-row code.is-revealed { letter-spacing: 0; }
.history-actions { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; flex: 0 0 auto; }
.history-actions m3e-icon-button { min-width: 40px; min-height: 40px; }
.history-confirm { display: grid; gap: 10px; padding: 12px 14px; border-radius: 14px; background: var(--md-sys-color-error-container, #ffdad6); color: var(--md-sys-color-on-error-container, #410002); scroll-margin-bottom: 24px; }
.history-confirm-copy { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.history-confirm-copy m3e-icon { flex: 0 0 auto; margin-top: 1px; --m3e-icon-size: 18px; }
.history-confirm-copy p { margin: 0; font-size: 0.8125rem; line-height: 1.45; overflow-wrap: anywhere; }
.history-confirm-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.history-confirm-delete { --m3e-filled-button-container-color: var(--md-sys-color-error, #ba1a1a); --m3e-filled-button-label-text-color: var(--md-sys-color-on-error, #ffffff); }
.history-status { margin: 0; font-size: 0.8125rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
@media (prefers-reduced-motion: reduce) {
  .history-row, .history-disclosure { transition: none; }
}
</style>
