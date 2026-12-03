<script setup lang="ts">
import {tr} from '../i18n';
import M3eIconBadge from './M3eIconBadge.vue';
defineProps<{modelValue:string; folders:Array<{key:string;label:string;sourceId:string;count:number}>;sourceNames:Record<string,string>;showSource:boolean}>();
defineEmits<{'update:modelValue':[value:string]}>();
</script>
<template>
  <div class="folder-scope-list" role="group" :aria-label="tr('文件夹')">
    <button type="button" :aria-pressed="modelValue==='all'" @click="$emit('update:modelValue','all')">
      <M3eIconBadge class="folder-scope-badge" :tone="modelValue==='all' ? 'primary' : 'surface'" size="36px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="list" aria-hidden="true"/></M3eIconBadge>
      <span class="folder-scope-copy">{{tr('全部文件夹')}}</span>
      <m3e-icon v-if="modelValue==='all'" class="folder-scope-check" name="check" aria-hidden="true"/>
    </button>
    <button type="button" :aria-pressed="modelValue==='uncategorized'" @click="$emit('update:modelValue','uncategorized')">
      <M3eIconBadge class="folder-scope-badge" :tone="modelValue==='uncategorized' ? 'primary' : 'surface'" size="36px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="folder_off" aria-hidden="true"/></M3eIconBadge>
      <span class="folder-scope-copy">{{tr('未分类')}}</span>
      <m3e-icon v-if="modelValue==='uncategorized'" class="folder-scope-check" name="check" aria-hidden="true"/>
    </button>
    <button v-for="folder in folders" :key="folder.key" type="button" :data-folder-key="folder.key" :aria-pressed="modelValue===folder.key" @click="$emit('update:modelValue',folder.key)">
      <M3eIconBadge class="folder-scope-badge" :tone="modelValue===folder.key ? 'primary' : 'surface'" size="36px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="folder" aria-hidden="true"/></M3eIconBadge>
      <span class="folder-scope-copy">{{folder.label || tr('文件夹')}}<small v-if="showSource">{{sourceNames[folder.sourceId] || folder.sourceId}}</small></span>
      <small class="folder-scope-count">{{folder.count}}</small>
      <m3e-icon v-if="modelValue===folder.key" class="folder-scope-check" name="check" aria-hidden="true"/>
    </button>
  </div>
</template>
<style scoped>
.folder-scope-list { display: grid; gap: 3px; min-width: 0; }
button {
  border: 0;
  border-radius: 6px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  color: var(--md-sys-color-on-surface, var(--app-text));
  padding: 10px 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  text-align: start;
  font: inherit;
  cursor: pointer;
  transition:
    border-radius 220ms cubic-bezier(0.32, 0.72, 0, 1),
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    color 160ms cubic-bezier(0.2, 0.7, 0.2, 1);
}
button:first-child { border-radius: 20px 20px 6px 6px; }
button:last-child { border-radius: 6px 6px 20px 20px; }
button:only-child { border-radius: 20px; }
button:hover:not([aria-pressed="true"]) {
  background: var(--md-sys-color-surface-container-highest, var(--app-surface-high));
  border-radius: 14px;
}
button[aria-pressed="true"] {
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  border-radius: 16px;
  font-weight: 600;
}
button:focus-visible { outline: 2px solid var(--md-sys-color-primary, var(--app-primary)); outline-offset: 2px; }
.folder-scope-copy { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.folder-scope-copy small { display: block; margin-top: 2px; font-size: 0.75rem; font-weight: 400; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
button[aria-pressed="true"] .folder-scope-copy small { color: inherit; opacity: 0.82; }
.folder-scope-count {
  flex: none;
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 2px 9px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 10%, transparent);
}
.folder-scope-check { flex: none; --m3e-icon-size: 20px; color: var(--md-sys-color-primary, var(--app-primary)); }
button[aria-pressed="true"] .folder-scope-check { color: inherit; }
@media (prefers-reduced-motion: reduce) {
  button { transition: none; }
}
</style>
