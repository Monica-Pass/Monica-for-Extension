<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { tr } from '../i18n';

const props = defineProps<{ tags: string[]; compact?: boolean; selected?: string[]; removable?: boolean }>();
const emit = defineEmits<{ toggle: [tag: string] }>();
const expanded = ref(false);
const shown = computed(() => props.compact && !expanded.value ? props.tags.slice(0, 2) : props.tags);
watch(() => props.tags, () => { expanded.value = false; });
function tone(tag: string) {
  let hash = 0;
  for (const char of tag) hash = (31 * hash + char.charCodeAt(0)) >>> 0;
  return ['primary', 'secondary', 'tertiary'][hash % 3];
}
</script>

<template>
  <span v-if="tags.length" class="password-tags" :class="{ compact }" data-selection-ignore>
    <template v-for="tag in shown" :key="tag">
      <button v-if="selected || removable" type="button" :class="tone(tag)" :title="tag"
        :aria-pressed="selected?.includes(tag)" :aria-label="removable ? tr('移除标签 {0}', { 0: tag }) : tag"
        @click.stop="emit('toggle', tag)">
        <m3e-icon v-if="selected?.includes(tag)" name="check" />
        <span>{{ tag }}</span><m3e-icon v-if="removable" name="close" />
      </button>
      <span v-else :class="tone(tag)" :title="tag"><span>{{ tag }}</span></span>
    </template>
    <button v-if="compact && tags.length > 2" type="button" :aria-expanded="expanded" :aria-label="expanded ? tr('收起标签') : tr('展开标签')"
      @click.stop="expanded = !expanded" @keydown.stop>{{ expanded ? tr('收起') : '+' + (tags.length - 2) }}</button>
  </span>
</template>

<style scoped>
.password-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.password-tags > * { display: inline-flex; gap: 4px; align-items: center; max-width: 100%; padding: 4px 10px; border: 0; border-radius: 12px; font: 500 .8rem/1.4 var(--font-ui); background: var(--md-sys-color-surface-container-high); color: var(--app-text); }
.primary { background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); }
.secondary { background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
.tertiary { background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container); }
.password-tags button { min-height: 34px; cursor: pointer; }
.password-tags button[aria-pressed=false] { background: transparent; color: var(--app-text); box-shadow: inset 0 0 0 1px var(--md-sys-color-outline-variant); }
.password-tags button:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; }
.password-tags > * > span { overflow-wrap: anywhere; min-width: 0; }
.password-tags m3e-icon { --m3e-icon-size: 16px; }
.compact { gap: 4px; margin-block: 2px; }
.compact > * { min-height: 22px; padding: 2px 8px; font-size: .74rem; }
.compact > * > span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; max-width: 16ch; }
</style>
