<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { tr } from '../i18n';
import GroupedSettingsList from './GroupedSettingsList.vue';
import M3eIconBadge from './M3eIconBadge.vue';
import { settingsEntryTone } from '../lib/m3e-icon-tones';

export interface SettingsEntry { id: string; group: string; title: string; description: string; icon: string }
const props = defineProps<{ modelValue: string; entries: SettingsEntry[]; groups: {id: string; title: string}[]; busy?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [page: string] }>();
const root = ref<HTMLElement>();
const heading = ref<HTMLElement>();
const selected = computed(() => props.entries.find(entry => entry.id === props.modelValue));
let homeScroll = 0;
function open(id: string) {
  if (props.busy) return;
  if (!selected.value) homeScroll = window.scrollY;
  emit('update:modelValue', id);
}
watch(() => props.modelValue, async (page, previous) => {
  await nextTick();
  if (page === 'home') {
    root.value?.querySelector<HTMLElement>(`[data-settings-entry="${previous}"]`)?.focus({preventScroll: true});
    window.scrollTo({top: homeScroll, behavior: 'instant'});
  } else {
    window.scrollTo({top: 0, behavior: 'instant'});
    heading.value?.focus({preventScroll: true});
  }
});
</script>

<template>
  <section ref="root" class="settings-page settings-navigation" :data-settings-page="modelValue" aria-labelledby="settings-page-heading">
    <header class="settings-page-header">
      <m3e-icon-button v-if="selected" :aria-label="tr('返回')" :disabled="busy" data-settings-back @click="open('home')"><m3e-icon name="arrow_back" /></m3e-icon-button>
      <M3eIconBadge class="settings-subpage-badge" :tone="selected ? settingsEntryTone(selected.id) : 'secondary'"
        :shape="selected ? undefined : '12-sided-cookie'" :animate-on-hover="false" size="48px" icon-size="24px" aria-hidden="true">
        <m3e-icon :name="selected?.icon || 'settings'" />
      </M3eIconBadge>
      <div><h1 id="settings-page-heading" ref="heading" tabindex="-1">{{ selected?.title || tr('设置与备份') }}</h1></div>
    </header>
    <div v-if="!selected" class="settings-home">
      <section v-for="group in groups" :key="group.id" class="settings-group" :aria-labelledby="`settings-group-${group.id}`">
        <h2 :id="`settings-group-${group.id}`">{{ group.title }}</h2>
        <GroupedSettingsList>
          <slot :name="`home-${group.id}`" />
      <button v-for="entry in entries.filter(item => item.group === group.id)" :key="entry.id" class="settings-nav-entry" type="button" :disabled="busy" :data-settings-entry="entry.id" @click="open(entry.id)">
        <M3eIconBadge class="settings-nav-icon" :tone="settingsEntryTone(entry.id)" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon :name="entry.icon" /></M3eIconBadge>
        <span class="settings-nav-copy"><strong>{{ entry.title }}</strong><small>{{ entry.description }}</small></span>
        <m3e-icon class="settings-nav-chevron" name="chevron_right" aria-hidden="true" />
      </button>
        </GroupedSettingsList>
      </section>
    </div>
    <div v-else :key="selected.id" class="settings-detail"><slot :name="selected.id" /></div>
  </section>
</template>

<style scoped>
.settings-navigation { width: 100%; max-width: 900px; min-width: 0; padding-bottom: 24px; }
.settings-page-header { display: flex; align-items: center; gap: 12px; padding: 16px 0 20px; }
@media (max-width: 900px) {
  .settings-page-header { padding: 4px 0 10px; gap: 10px; }
}
.settings-page-header > div { min-width: 0; display: grid; gap: 2px; }
.settings-page-header h1 { margin: 0; font-size: clamp(1.5rem, 2.5vw, 2rem); font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; outline: none; }
.settings-page-header m3e-icon-button { flex: 0 0 auto; }
.settings-home { display: grid; gap: 20px; }
.settings-group { min-width: 0; }
.settings-group h2 { margin: 0 14px 6px; font-size: .82rem; font-weight: 600; letter-spacing: .01em; color: var(--md-sys-color-primary, var(--md-sys-color-on-surface-variant)); }
.settings-detail { display: grid; gap: 14px; min-width: 0; }
.settings-detail > :deep(:not(.nearby-settings, .transfer-settings)) { padding: 20px 22px; background: var(--md-sys-color-surface-container-lowest, var(--md-sys-color-surface-container-low)); border-radius: 24px; }
.settings-detail :deep(.settings-content) { display: grid; gap: 12px; min-width: 0; }
.settings-detail :deep(h2) { font-size: 1rem; margin: 0; font-weight: 600; }
.settings-detail :deep(.settings-safety-note) { margin: 0; line-height: 1.55; color: var(--md-sys-color-on-surface-variant); font-size: .84rem; }
.settings-detail :deep(p) { overflow-wrap: anywhere; }
.settings-detail :deep(.settings-content > p) { margin: 0; }
.settings-detail :deep(.settings-content > m3e-button) { justify-self: start; max-width: 100%; }
@media (max-width: 480px) {
  .settings-page-header { padding: 2px 0 8px; gap: 8px; }
  .settings-page-header h1 { font-size: 1.18rem; line-height: 1.25; }
  .settings-detail { gap: 12px; }
  .settings-detail > :deep(:not(.nearby-settings, .transfer-settings)) { padding: 14px 16px; }
  .settings-detail :deep(.settings-content > m3e-button) { width: 100%; justify-self: stretch; }
}
@media (forced-colors: active) {
  .settings-detail > :deep(:not(.nearby-settings, .transfer-settings)) {
    border: 1px solid CanvasText;
  }
}
</style>
