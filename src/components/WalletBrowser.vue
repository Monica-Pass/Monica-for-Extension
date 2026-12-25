<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { VaultItem } from '../core/model';
import type { WalletView } from '../core/wallet-order';
import { itemIcon } from '../manager/item-metadata';
import { tr } from '../i18n';

const props = defineProps<{ active: boolean; items: VaultItem[]; view: WalletView; selecting: boolean }>();
const current = defineModel<string>('current', { required: true });
const emit = defineEmits<{ view: [view: WalletView]; move: [from: string, to: string] }>();
const modes = computed(() => [
  { id: 'grid', icon: 'grid_view', label: tr('网格') },
  { id: 'classic', icon: 'view_agenda', label: tr('经典卡叠') },
  { id: 'layered', icon: 'layers', label: tr('层叠') }
] as const);
const mode = computed(() => props.selecting ? 'grid' : props.view);
const index = computed(() => Math.max(0, props.items.findIndex(item => item.id === current.value)));
const dragged = ref('');
const target = ref('');
const list = ref<HTMLElement>();
function resetDrag() { dragged.value = ''; target.value = ''; }
watch(() => [props.items, mode.value, props.active], resetDrag);
function start(event: DragEvent, id: string) {
  if (!event.dataTransfer || props.selecting) return;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', '');
  dragged.value = id;
}
function over(event: DragEvent, id: string) {
  if (!dragged.value) return;
  event.preventDefault();
  target.value = id;
}
function drop(id: string) {
  if (dragged.value) emit('move', dragged.value, id);
  resetDrag();
}
async function step(position: number, delta: number, reorder: boolean) {
  const destination = props.items[position + delta];
  if (!destination) return;
  if (reorder) emit('move', props.items[position].id, destination.id);
  else current.value = destination.id;
  await nextTick();
  list.value?.querySelector('.is-current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function key(event: KeyboardEvent, position: number) {
  if (props.selecting) return;
  const delta = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : 0;
  if (!delta) return;
  event.preventDefault();
  void step(position, delta, true);
}
</script>

<template>
  <div v-if="!active" class="vault-tile-grid">
    <slot v-for="item in items" :key="item.id" :item="item" />
  </div>
  <template v-else>
    <div v-if="!selecting" class="wallet-controls">
      <m3e-button-group variant="connected" size="small" disable-role role="group" :aria-label="tr('卡包视图')">
        <m3e-button v-for="option in modes" :key="option.id" :data-view="option.id" :variant="option.id === mode ? 'filled' : 'tonal'"
          toggle :selected.prop="option.id === mode" @beforeinput.prevent @click="emit('view', option.id)">
          <m3e-icon slot="icon" :name="option.icon" />{{ option.label }}
        </m3e-button>
      </m3e-button-group>
      <div v-if="mode !== 'grid'" class="wallet-position">
        <m3e-icon-button :disabled="index === 0" :aria-label="tr('上一张')" @click="step(index, -1, false)"><m3e-icon name="chevron_left" /></m3e-icon-button>
        <span aria-live="polite">{{ index + 1 }} / {{ items.length }}</span>
        <m3e-icon-button :disabled="index === items.length - 1" :aria-label="tr('下一张')" @click="step(index, 1, false)"><m3e-icon name="chevron_right" /></m3e-icon-button>
      </div>
    </div>
    <div ref="list" class="wallet-browser" :class="[mode, { 'vault-tile-grid vault-tile-grid--wallet': mode === 'grid' }]">
      <div v-for="(item, position) in items" :key="item.id" class="wallet-slot"
        :class="{ 'is-current': index === position, 'is-target': target === item.id }"
        @dragover="over($event, item.id)" @drop.prevent="drop(item.id)" @dragend="resetDrag">
        <div v-if="!selecting && (items.length > 1 || mode !== 'grid')" class="wallet-tab">
          <button v-if="mode !== 'grid'" type="button" class="wallet-jump" :aria-current="index === position" @click="current = item.id">
            <m3e-icon :name="itemIcon(item.kind)" /><strong>{{ item.title }}</strong>
          </button>
          <button v-if="items.length > 1" type="button" class="wallet-grip" draggable="true" :title="tr('拖动或用方向键排序')"
            :aria-label="tr('调整顺序：{0}', { 0: item.title })" @dragstart="start($event, item.id)" @keydown="key($event, position)">
            <m3e-icon name="drag_indicator" />
          </button>
        </div>
        <slot v-if="mode === 'grid' || position === index" :item="item" />
      </div>
    </div>
  </template>
</template>

<style scoped>
.wallet-controls, .wallet-position, .wallet-tab, .wallet-tab button { display: flex; align-items: center; }
.wallet-controls { justify-content: space-between; flex-wrap: wrap; gap: 8px; min-width: 0; }
.wallet-controls m3e-button-group { display: flex; flex-wrap: wrap; max-width: 100%; }
.wallet-position { gap: 6px; font-variant-numeric: tabular-nums; }
.wallet-browser { min-width: 0; }
.wallet-slot { min-width: 0; position: relative; border-radius: 22px; }
.wallet-slot :deep(.vault-tile) { display: block; width: 100%; }
.wallet-slot.is-target { outline: 3px solid var(--md-sys-color-primary); outline-offset: 2px; }
.wallet-tab button { border: 0; color: inherit; background: transparent; font: inherit; min-height: 40px; border-radius: 18px; cursor: pointer; }
.wallet-tab button:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: -2px; }
.wallet-tab .wallet-grip { cursor: grab; justify-content: center; width: 40px; flex: none; }
.wallet-grip:active { cursor: grabbing; }
.wallet-tab button:hover { background: color-mix(in srgb, currentColor 8%, transparent); }
.grid .wallet-tab { position: absolute; inset-inline-end: 6px; bottom: 4px; z-index: 3; }
.grid .wallet-slot:has(.wallet-tab) :deep(.vault-tile-footer) { padding-inline-end: 40px; }
.wallet-jump { flex: 1; min-width: 0; padding: 8px 16px; gap: 12px; text-align: start; }
.wallet-jump strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
.wallet-jump m3e-icon { flex: none; }
.classic, .layered { width: min(100%, 36rem); margin-inline: auto; padding-bottom: 24px; }
.wallet-browser:not(.grid) .wallet-slot { background: var(--md-sys-color-surface-container-high); box-shadow: 0 -2px 10px #0001; }
.wallet-browser:not(.grid) .wallet-slot:nth-child(even) { background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
.wallet-browser:not(.grid) .wallet-slot.is-current { color: var(--md-sys-color-on-primary-container); background: var(--md-sys-color-primary-container); }
.wallet-browser:not(.grid) .wallet-tab { padding: 4px 6px; }
.classic .wallet-slot:not(:last-child) { padding-bottom: 24px; margin-bottom: -20px; }
.layered { display: grid; gap: 8px; }
.layered .wallet-slot { margin-inline: 6%; transition: margin 220ms ease; }
.layered .wallet-slot:has(+ .is-current), .layered .is-current + .wallet-slot { margin-inline: 3%; }
.layered .wallet-slot.is-current { margin-inline: 0; box-shadow: 0 6px 20px #0002; }
@media (prefers-reduced-motion: reduce) { .layered .wallet-slot { transition: none; } }
</style>
