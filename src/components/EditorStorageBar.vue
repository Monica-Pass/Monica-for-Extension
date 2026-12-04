<script setup lang="ts">
import "@m3e/web/menu";
import type { M3eMenuElement } from "@m3e/web/menu";
import { computed, onBeforeUnmount, onMounted, ref, useId } from "vue";
import type { ProviderAccount } from "../core/model";
import { tr } from "../i18n";
import { providerTone } from "../lib/m3e-icon-tones";
import { containMenuEscape } from "../lib/material-menu";
import M3eIconBadge from "./M3eIconBadge.vue";

const props = defineProps<{
  modelValue: string;
  providers: ProviderAccount[];
  disabled?: boolean;
  hint?: string;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const supportsMenu = typeof HTMLElement.prototype.showPopover === "function";
const menu = ref<M3eMenuElement>();
const trigger = ref<HTMLButtonElement>();
const menuOpen = ref(false);
const menuId = `editor-storage-menu-${useId()}`;

const current = computed(
  () => props.providers.find((provider) => provider.id === props.modelValue)
);
const canChoose = computed(() => !props.disabled && props.providers.length > 0 && (props.providers.length > 1 || !current.value));

function providerLabel(provider?: ProviderAccount) {
  if (!provider) return props.modelValue ? tr("密码源不可用") : tr("选择目标密码库");
  return provider.kind === "local" ? tr("Monica 本地库") : provider.name;
}

function providerIcon(kind?: string) {
  switch (kind) {
    case "mdbx2":
      return "database";
    case "monica-webdav":
    case "webdav":
      return "folder_copy";
    case "bitwarden":
    case "onedrive":
      return "cloud";
    case "keepass":
      return "key";
    default:
      return "shield";
  }
}

function sizeMenu() {
  if (!trigger.value || !menu.value) return;
  const bounds = trigger.value.getBoundingClientRect();
  const above = bounds.top - 12;
  const below = window.innerHeight - bounds.bottom - 12;
  menu.value.positionY = below >= above ? "below" : "above";
  menu.value.style.setProperty("--m3e-menu-container-max-height", `${Math.max(44, Math.max(above, below) - 6)}px`);
}

async function openWithKeyboard(event: KeyboardEvent) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  sizeMenu();
  await menu.value?.show(event.currentTarget as HTMLElement);
}

async function choose(id: string) {
  await menu.value?.hide(true);
  menuOpen.value = false;
  trigger.value?.focus({ preventScroll: true });
  if (id !== props.modelValue) emit("update:modelValue", id);
}

function handleToggle(event: Event) {
  menuOpen.value = (event as ToggleEvent).newState === "open";
}

function onSelectFallback(event: Event) {
  const next = (event.target as HTMLSelectElement).value;
  if (next && next !== props.modelValue) emit("update:modelValue", next);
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
  <div class="editor-storage" data-editor-storage @keydown.capture="containMenuEscape($event, menu)">
    <template v-if="canChoose && supportsMenu">
      <button
        ref="trigger"
        type="button"
        class="editor-storage-bar is-interactive"
        :class="{ 'is-open': menuOpen }"
        :aria-label="`${tr('存储位置')}：${providerLabel(current)}`"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        data-editor-storage-trigger
        @click.capture="sizeMenu"
        @keydown="openWithKeyboard"
      >
        <M3eIconBadge
          class="editor-storage-badge"
          :tone="providerTone(current?.kind || 'local')"
          size="30px"
          icon-size="16px"
          :animate-on-hover="false"
          aria-hidden="true"
        >
          <m3e-icon :name="providerIcon(current?.kind)" aria-hidden="true" />
        </M3eIconBadge>
        <span class="editor-storage-meta">
          <span class="editor-storage-label">{{ tr('存储位置') }}</span>
          <span class="editor-storage-value">{{ providerLabel(current) }}</span>
        </span>
        <m3e-icon class="editor-storage-chevron" :class="{ 'is-open': menuOpen }" name="expand_more" aria-hidden="true" />
        <m3e-menu-trigger :for="menuId" />
      </button>

      <m3e-menu
        :id="menuId"
        ref="menu"
        class="editor-storage-menu"
        position-x="before"
        :aria-label="tr('保存到')"
        @toggle="handleToggle"
      >
        <m3e-menu-item
          v-for="provider in providers"
          :key="provider.id"
          :aria-label="providerLabel(provider)"
          :aria-current="provider.id === current?.id ? 'true' : undefined"
          :data-provider-option="provider.id"
          @click="choose(provider.id)"
        >
          <m3e-icon slot="icon" :name="providerIcon(provider.kind)" />
          {{ providerLabel(provider) }}
          <m3e-icon v-if="provider.id === current?.id" slot="trailing-icon" name="check" />
        </m3e-menu-item>
      </m3e-menu>
    </template>

    <label v-else-if="canChoose" class="editor-storage-bar is-interactive editor-storage-native">
      <M3eIconBadge
        class="editor-storage-badge"
        :tone="providerTone(current?.kind || 'local')"
        size="30px"
        icon-size="16px"
        :animate-on-hover="false"
        aria-hidden="true"
      >
        <m3e-icon :name="providerIcon(current?.kind)" aria-hidden="true" />
      </M3eIconBadge>
      <span class="editor-storage-meta">
        <span class="editor-storage-label">{{ tr('存储位置') }}</span>
        <select :aria-label="tr('保存到')" :value="modelValue" @change="onSelectFallback">
          <option v-if="!current" :value="modelValue" disabled>{{ providerLabel() }}</option>
          <option v-for="provider in providers" :key="provider.id" :value="provider.id">
            {{ providerLabel(provider) }}
          </option>
        </select>
      </span>
      <m3e-icon class="editor-storage-chevron" name="expand_more" aria-hidden="true" />
    </label>

    <div v-else class="editor-storage-bar is-readonly" role="group" :aria-label="`${tr('存储位置')}：${providerLabel(current)}`">
      <M3eIconBadge
        class="editor-storage-badge"
        :tone="providerTone(current?.kind || 'local')"
        size="30px"
        icon-size="16px"
        :animate-on-hover="false"
        aria-hidden="true"
      >
        <m3e-icon :name="providerIcon(current?.kind)" aria-hidden="true" />
      </M3eIconBadge>
      <span class="editor-storage-meta">
        <span class="editor-storage-label">{{ tr('存储位置') }}</span>
        <span class="editor-storage-value">{{ providerLabel(current) }}</span>
      </span>
    </div>

    <p v-if="hint" class="editor-storage-hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.editor-storage {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.editor-storage-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 6px 12px 6px 8px;
  border: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 62%, transparent);
  border-radius: 22px;
  background: transparent;
  color: var(--md-sys-color-on-surface, var(--app-text));
  font: inherit;
  text-align: start;
  transition:
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    border-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1);
}

.editor-storage-bar.is-readonly {
  border-color: color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 40%, transparent);
}

.editor-storage-bar.is-interactive {
  cursor: pointer;
}

.editor-storage-bar.is-interactive:hover {
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  border-color: var(--md-sys-color-outline-variant, var(--app-outline));
}

.editor-storage-bar.is-interactive.is-open {
  background: color-mix(in srgb, var(--md-sys-color-primary-container, var(--app-selected)) 28%, transparent);
  border-color: color-mix(in srgb, var(--md-sys-color-primary, var(--app-primary)) 55%, transparent);
}

.editor-storage-bar.is-interactive:focus-visible {
  outline: 2px solid var(--md-sys-color-primary, var(--app-primary));
  outline-offset: 2px;
}

.editor-storage-badge {
  flex: 0 0 auto;
}

.editor-storage-meta {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 8px;
  row-gap: 1px;
}

.editor-storage-label {
  flex: 0 0 auto;
  font-size: 0.75rem;
  font-weight: 500;
  line-height: 1.35;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}

.editor-storage-value {
  flex: 1 1 8rem;
  min-width: 0;
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.35;
  color: var(--md-sys-color-on-surface, var(--app-text));
  overflow-wrap: anywhere;
}

.editor-storage-chevron {
  flex: 0 0 auto;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  --m3e-icon-size: 20px;
  transition:
    transform 200ms cubic-bezier(0.32, 0.72, 0, 1),
    color 160ms cubic-bezier(0.2, 0.7, 0.2, 1);
}

.editor-storage-chevron.is-open {
  transform: rotate(180deg);
  color: var(--md-sys-color-primary, var(--app-primary));
}

.editor-storage-native select {
  flex: 1 1 8rem;
  min-width: 0;
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--md-sys-color-on-surface, var(--app-text));
  font: 500 0.875rem/1.35 var(--font-ui);
  cursor: pointer;
}

.editor-storage-hint {
  margin: 2px 10px 0;
  font-size: 0.75rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}

@media (prefers-reduced-motion: reduce) {
  .editor-storage-bar,
  .editor-storage-chevron {
    transition: none;
  }
  .editor-storage-chevron.is-open {
    transform: none;
  }
}
</style>
