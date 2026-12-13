<script setup lang="ts">
import "@m3e/web/menu";
import type { M3eMenuElement } from "@m3e/web/menu";
import { computed, onBeforeUnmount, onMounted, ref, useId } from "vue";
import { containMenuEscape } from "../lib/material-menu";
import { resolveEditorIcon } from "../lib/editor-icons";
import EditorIcon from "./EditorIcon.vue";

export interface HeaderTypeOption {
  value: string;
  label: string;
  icon?: string;
}

const props = defineProps<{
  value: string;
  options: HeaderTypeOption[];
  controlLabel: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ select: [value: string] }>();

const supportsMenu = typeof HTMLElement.prototype.showPopover === "function";
const menu = ref<M3eMenuElement>();
const trigger = ref<HTMLElement>();
const menuOpen = ref(false);
const menuId = `editor-type-menu-${useId()}`;

const current = computed(
  () => props.options.find((option) => option.value === props.value) || props.options[0]
);
const interactive = computed(() => !props.disabled && props.options.length > 1);

function sizeMenu() {
  if (!trigger.value || !menu.value) return;
  const bounds = trigger.value.getBoundingClientRect();
  const above = bounds.top - 12;
  const below = window.innerHeight - bounds.bottom - 12;
  menu.value.positionY = below >= above ? "below" : "above";
  menu.value.style.setProperty("--m3e-menu-container-max-height", `${Math.max(44, Math.max(above, below) - 4)}px`);
}

async function openWithKeyboard(event: KeyboardEvent) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  sizeMenu();
  await menu.value?.show(event.currentTarget as HTMLElement);
}

async function choose(value: string) {
  await menu.value?.hide(true);
  menuOpen.value = false;
  trigger.value?.focus({ preventScroll: true });
  if (value !== props.value) emit("select", value);
}

function handleToggle(event: Event) {
  menuOpen.value = (event as ToggleEvent).newState === "open";
}

function onSelectFallback(event: Event) {
  const next = (event.target as HTMLSelectElement).value;
  if (next && next !== props.value) emit("select", next);
}

function resizeOpenMenu() {
  if (menu.value?.isOpen) sizeMenu();
}

onMounted(() => window.addEventListener("resize", resizeOpenMenu));
onBeforeUnmount(() => {
  menu.value?.hide();
  window.removeEventListener("resize", resizeOpenMenu);
});
</script>

<template>
  <div v-if="current" class="editor-type-control" @keydown.capture="containMenuEscape($event, menu)">
    <template v-if="interactive && supportsMenu">
      <m3e-button
        ref="trigger"
        type="button"
        variant="tonal"
        size="small"
        class="editor-type-pill"
        :class="{ 'is-open': menuOpen }"
        :aria-label="`${controlLabel}：${current.label}`"
        :title="current.label"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        data-editor-type-trigger
        @click.capture="sizeMenu"
        @keydown="openWithKeyboard"
      >
        <span class="editor-type-text">{{ current.label }}</span>
        <EditorIcon slot="trailing-icon" class="editor-type-chevron" name="ui-chevron-down" />
        <m3e-menu-trigger :for="menuId" />
      </m3e-button>
      <m3e-menu
        :id="menuId"
        ref="menu"
        class="editor-type-menu"
        position-x="before"
        :aria-label="controlLabel"
        @toggle="handleToggle"
      >
        <m3e-menu-item
          v-for="option in options"
          :key="option.value"
          :aria-label="option.label"
          :aria-current="option.value === value ? 'true' : undefined"
          :data-editor-type-option="option.value"
          @click="choose(option.value)"
        >
          <EditorIcon v-if="option.icon" slot="icon" :name="resolveEditorIcon(option.icon)" />
          {{ option.label }}
          <EditorIcon v-if="option.value === value" slot="trailing-icon" name="ui-check" />
        </m3e-menu-item>
      </m3e-menu>
    </template>
    <label v-else-if="interactive" class="editor-type-static is-interactive editor-type-native">
      <EditorIcon v-if="current.icon" class="editor-type-icon" :name="resolveEditorIcon(current.icon)" />
      <select :aria-label="controlLabel" :value="value" @change="onSelectFallback">
        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <EditorIcon class="editor-type-chevron" name="ui-chevron-down" />
    </label>
    <span v-else class="editor-type-static">
      <EditorIcon v-if="current.icon" class="editor-type-icon" :name="resolveEditorIcon(current.icon)" />
      <span class="editor-type-text">{{ current.label }}</span>
    </span>
  </div>
</template>

<style scoped>
.editor-type-control {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
}

.editor-type-pill {
  min-width: 0;
  max-width: 100%;
  min-height: 36px;
  --m3e-button-container-height: 36px;
  --m3e-button-small-container-height: 36px;
  --m3e-button-leading-space: 11px;
  --m3e-button-trailing-space: 9px;
  --m3e-button-icon-size: 18px;
  --m3e-button-small-icon-size: 18px;
}

.editor-type-static {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  min-height: 36px;
  max-width: 100%;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  font: 500 0.8125rem/1.2 var(--font-ui);
  white-space: normal;
}

.editor-type-icon,
.editor-type-chevron {
  flex: 0 0 auto;
  --editor-icon-size: 18px;
}

.editor-type-chevron {
  transition: transform 200ms cubic-bezier(0.32, 0.72, 0, 1);
}

.editor-type-pill.is-open .editor-type-chevron {
  transform: rotate(180deg);
}

.editor-type-text {
  display: block;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

.editor-type-native {
  padding-inline-end: 8px;
  cursor: pointer;
}

.editor-type-native select {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  max-width: 11rem;
}

:global(#root m3e-button.editor-type-pill) {
  --m3e-button-small-leading-space: 10px;
  --m3e-button-small-trailing-space: 10px;
  --m3e-button-small-icon-label-space: 4px;
}

@media (max-width: 580px), (max-height: 540px) {
  .editor-type-static {
    padding: 6px 10px;
    font-size: .8125rem;
    line-height: 1.2;
  }
}

@media (prefers-reduced-motion: reduce) {
  .editor-type-chevron {
    transition: none;
    transform: none;
  }
}
</style>
