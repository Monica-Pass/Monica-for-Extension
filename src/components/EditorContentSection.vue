<script setup lang="ts">
import { computed, nextTick, ref, useSlots } from 'vue';
import { tr } from '../i18n';
import { resolveEditorIcon, type EditorIconTone } from '../lib/editor-icons';
import EditorIcon from './EditorIcon.vue';
import EditorIconTile from './EditorIconTile.vue';

const props = defineProps<{ title: string; icon: string; tone?: EditorIconTone; summary?: string; disabled?: boolean; actionLabel?: string; neutral?: boolean }>();
const emit = defineEmits<{ activate: [] }>();
const open = defineModel<boolean>('open', { default: false });
const slots = useSlots();
const opener = ref<HTMLButtonElement>();
const configured = computed(() => !props.neutral && Boolean(props.summary && props.summary !== tr('可选') && props.summary !== tr('跟随网站')));
const resolvedIcon = computed(() => resolveEditorIcon(props.icon));
const badgeTone = computed<EditorIconTone>(() => (configured.value ? (props.tone || 'primary') : 'neutral'));
function activate() {
  if (slots.default) open.value = true;
  else emit('activate');
}
async function close() {
  open.value = false;
  await nextTick();
  opener.value?.focus();
}
function containKey(event: KeyboardEvent) {
  event.stopPropagation();
  // Editing a section must not implicitly save the outer password form.
  if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.isComposing) event.preventDefault();
}
</script>

<template>
  <section class="editor-content-section" :data-content-section="title">
    <div class="editor-content-row" :class="{ 'is-configured': configured, 'is-disabled': disabled }">
      <button ref="opener" type="button" data-content-open class="editor-content-open" :aria-label="actionLabel || title" :disabled="disabled" @click="activate">
        <EditorIconTile class="editor-content-badge" :tone="badgeTone" size="36px" icon-size="20px" radius="11px">
          <EditorIcon :name="resolvedIcon" />
        </EditorIconTile>
        <span class="editor-content-label"><strong>{{ title }}</strong><small v-if="summary !== ''">{{ summary ?? tr('可选') }}</small></span>
        <EditorIcon v-if="!disabled" class="editor-content-chevron" name="ui-chevron-right" />
      </button>
      <div v-if="slots.actions" class="editor-content-actions"><slot name="actions" /></div>
    </div>
    <m3e-dialog v-if="open" v-material-dialog open dismissible class="material-dialog material-editor-dialog editor-content-dialog" :close-label="tr('返回')" @keydown="containKey" @closed.self="close">
      <div slot="header" class="editor-dialog-heading">
        <EditorIconTile class="dialog-header-badge" :tone="tone || 'primary'" size="38px" icon-size="21px" radius="12px">
          <EditorIcon :name="resolvedIcon" />
        </EditorIconTile>
        <h2>{{ title }}</h2>
      </div>
      <div class="editor-fields structured-editor editor-content-fields"><slot /></div>
      <footer slot="actions" end><m3e-button type="button" variant="filled" @click="close">{{ tr('完成') }}</m3e-button></footer>
    </m3e-dialog>
  </section>
</template>

<style scoped>
.editor-content-section { min-width: 0; }
.editor-content-row {
  display: flex;
  align-items: center;
  min-width: 0;
  border-radius: var(--editor-row-radius, 20px);
  background: var(--md-sys-color-surface-container, var(--app-surface));
  transition:
    border-radius 220ms cubic-bezier(0.32, 0.72, 0, 1),
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1);
}
.editor-content-row:not(.is-disabled):is(:hover, :focus-within) {
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  border-radius: 14px;
}
.editor-content-open {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  width: 100%;
  min-width: 0;
  min-height: 56px;
  padding: 9px 14px;
  border: 0;
  border-radius: inherit;
  font: inherit;
  color: var(--md-sys-color-on-surface, var(--app-text));
  background: transparent;
  text-align: start;
  cursor: pointer;
}
.editor-content-open:disabled { cursor: default; opacity: 0.78; }
.editor-content-open:focus-visible { outline: 2px solid var(--md-sys-color-primary, var(--app-primary)); outline-offset: -3px; }
.editor-content-label { display: grid; gap: 2px; flex: 1; min-width: 0; overflow-wrap: anywhere; }
.editor-content-label strong { font-size: .9rem; font-weight: 500; letter-spacing: -0.005em; }
.editor-content-label small { color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: .78rem; line-height: 1.4; }
.editor-content-row.is-configured .editor-content-label small { color: var(--md-sys-color-primary, var(--app-primary)); font-weight: 500; }
.editor-content-chevron {
  flex: none;
  --editor-icon-size: 18px;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  transition: transform 220ms cubic-bezier(0.32, 0.72, 0, 1), color 160ms cubic-bezier(0.2, 0.7, 0.2, 1);
}
.editor-content-open:not(:disabled):is(:hover, :focus-visible) .editor-content-chevron {
  transform: translateX(3px);
  color: var(--md-sys-color-primary, var(--app-primary));
}
.editor-content-actions { flex: none; padding-inline-end: 6px; }
@media (max-width: 420px) { .editor-content-open { gap: 10px; padding: 10px 12px; } }
@media (prefers-reduced-motion: reduce) {
  .editor-content-row,
  .editor-content-chevron { transition: none; transform: none; }
  .editor-content-open:is(:hover, :focus-visible) .editor-content-chevron { transform: none; }
}
</style>
