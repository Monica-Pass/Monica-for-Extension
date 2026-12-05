<script setup lang="ts">
import { computed } from "vue";
import { tr } from "../i18n";
import { createItemGroups, type CreateItemType } from "../manager/create-items";
import { createItemEditorIcon, createItemEditorTone } from "../lib/editor-icons";
import EditorIcon from "./EditorIcon.vue";
import EditorIconTile from "./EditorIconTile.vue";

const emit = defineEmits<{ cancel: []; select: [kind: CreateItemType] }>();
const groups = computed(createItemGroups);
</script>

<template>
  <m3e-dialog v-material-dialog open class="material-dialog material-editor-dialog create-item-dialog" dismissible :close-label="tr('关闭')" @closed.self="emit('cancel')">
    <div slot="header" class="editor-dialog-heading">
      <EditorIconTile class="dialog-header-badge" tone="primary" size="42px" icon-size="22px" radius="13px">
        <EditorIcon name="add-blocks" />
      </EditorIconTile>
      <div class="editor-dialog-title-copy">
        <h2>{{ tr('新建项目') }}</h2>
      </div>
    </div>
    <p class="editor-dialog-subtitle">{{ tr('选择要保存的内容') }}</p>
    <div class="create-type-groups">
      <section v-for="group in groups" :key="group.label" class="create-type-group">
        <div class="create-type-group-head">
          <h3>{{ group.label }}</h3>
          <span class="create-type-count" aria-hidden="true">{{ group.items.length }}</span>
        </div>
        <div class="create-type-grid">
          <button
            v-for="item in group.items"
            :key="item.kind"
            type="button"
            class="create-type-tile"
            :data-create-type="item.kind"
            @click="emit('select', item.kind as CreateItemType)"
          >
            <EditorIconTile class="create-type-badge" :tone="createItemEditorTone(item.kind)" size="40px" icon-size="21px" radius="12px">
              <EditorIcon :name="createItemEditorIcon(item.kind)" />
            </EditorIconTile>
            <span class="create-type-copy">
              <strong>{{ item.label }}</strong>
              <small>{{ item.description }}</small>
            </span>
          </button>
        </div>
      </section>
    </div>
  </m3e-dialog>
</template>

<style scoped>
.create-type-groups {
  container: create-chooser / inline-size;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
  padding: 4px 0 8px;
}

.create-type-group {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.create-type-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-inline: 4px;
}

.create-type-group-head h3 {
  margin: 0;
  font-size: .8125rem;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--md-sys-color-primary, var(--app-primary));
}

.create-type-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: .75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.create-type-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  min-width: 0;
}

.create-type-tile {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 72px;
  padding: 12px 14px;
  border: 0;
  border-radius: 20px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  color: var(--md-sys-color-on-surface, var(--app-text));
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition:
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    border-radius 220ms cubic-bezier(0.32, 0.72, 0, 1),
    transform 200ms cubic-bezier(0.32, 0.72, 0, 1);
}

.create-type-tile:is(:hover, :focus-visible) {
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  border-radius: 14px;
}

.create-type-tile:active {
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  border-radius: 12px;
  transform: scale(0.985);
}

.create-type-tile:focus-visible {
  outline: 2px solid var(--md-sys-color-primary, var(--app-primary));
  outline-offset: -2px;
}

.create-type-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.create-type-copy strong {
  font-size: .875rem;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}

.create-type-copy small {
  font-size: .75rem;
  line-height: 1.4;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}

.create-type-tile:active .create-type-copy small {
  color: inherit;
  opacity: 0.85;
}

@container create-chooser (max-width: 38rem) {
  .create-type-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container create-chooser (max-width: 21rem) {
  .create-type-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 3px;
  }
  .create-type-tile {
    border-radius: 6px;
    min-height: 64px;
  }
  .create-type-tile:first-child {
    border-start-start-radius: 20px;
    border-start-end-radius: 20px;
  }
  .create-type-tile:last-child {
    border-end-start-radius: 20px;
    border-end-end-radius: 20px;
  }
  .create-type-tile:only-child {
    border-radius: 20px;
  }
  .create-type-tile:is(:hover, :focus-visible) {
    border-radius: 14px;
  }
}

@media (max-width: 660px) {
  .create-type-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 440px) {
  .create-type-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 3px;
  }
  .create-type-tile {
    border-radius: 6px;
    min-height: 64px;
  }
  .create-type-tile:first-child {
    border-start-start-radius: 20px;
    border-start-end-radius: 20px;
  }
  .create-type-tile:last-child {
    border-end-start-radius: 20px;
    border-end-end-radius: 20px;
  }
  .create-type-tile:only-child {
    border-radius: 20px;
  }
  .create-type-tile:is(:hover, :focus-visible) {
    border-radius: 14px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .create-type-tile,
  .create-type-tile:active {
    transition: none;
    transform: none;
  }
}
</style>
