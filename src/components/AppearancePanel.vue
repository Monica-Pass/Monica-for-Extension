<script setup lang="ts">
import { tr } from '../i18n';
import { paletteId, palettes, setPalette, type ThemePaletteId } from '../lib/theme';

const paletteLabels: Record<ThemePaletteId, string> = { nothing: 'Nothing', monica: 'Monica', get ocean() { return tr('海洋'); }, get forest() { return tr('森林'); }, get sakura() { return tr('樱花'); }, get amber() { return tr('琥珀'); } };
</script>

<template>
  <section class="appearance-page">
        <div class="appearance-controls">
          <section>
            <m3e-radio-group class="palette-list" :aria-label="tr('配色')">
              <label v-choice-label v-for="item in palettes" :key="item.id" class="palette-option" :class="{ selected: item.id === paletteId }">
                <span class="swatch" :style="{ '--swatch': item.color, '--secondary': item.darkColor, '--accent': item.accent }" aria-hidden="true"><span /><span /><span /></span>
                <span class="palette-label">{{ paletteLabels[item.id] }}</span>
                <m3e-radio :value="item.id" :checked.prop="item.id === paletteId" @input="setPalette(item.id)" />
              </label>
            </m3e-radio-group>
          </section>
        </div>
  </section>
</template>

<style scoped>
.appearance-page { min-width: 0; }
.appearance-controls { display: grid; gap: 24px; }
.appearance-controls section { min-width: 0; }
.appearance-controls h3 { margin: 0 0 12px; font-size: .875rem; font-weight: 500; color: var(--md-sys-color-on-surface-variant); }
.palette-list { display: grid; gap: 4px; }
.palette-option { display: grid; grid-template-columns: 36px minmax(0, 1fr) auto; align-items: center; gap: 12px; min-height: 58px; padding: 6px 14px; border-radius: 6px; background: var(--md-sys-color-surface-container-lowest, var(--app-surface)); cursor: pointer; transition: border-radius 220ms cubic-bezier(0.32, 0.72, 0, 1), background-color 180ms cubic-bezier(0.32, 0.72, 0, 1); }
.palette-option:first-child { border-start-start-radius: 22px; border-start-end-radius: 22px; }
.palette-option:last-child { border-end-start-radius: 22px; border-end-end-radius: 22px; }
.palette-option:hover { background: var(--md-sys-color-surface-container-high, var(--app-surface-high)); border-radius: 16px; }
.palette-option.selected { background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); border-radius: 16px; }
.palette-label { font-weight: 500; overflow-wrap: anywhere; }
.swatch { width: 32px; height: 32px; border-radius: 50%; display: flex; overflow: hidden; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--md-sys-color-outline-variant, currentColor) 45%, transparent); transition: transform 200ms cubic-bezier(0.32, 0.72, 0, 1); }
.palette-option.selected .swatch { transform: scale(1.06); box-shadow: 0 0 0 2px var(--md-sys-color-primary); }
.swatch > span { flex: 1; height: 100%; }
.swatch > span:first-child { background: var(--swatch); }
.swatch > span:nth-child(2) { background: var(--secondary); }
.swatch > span:last-child { background: var(--accent); }
@media (prefers-reduced-motion: reduce) {
  .palette-option, .swatch { transition: none; }
  .palette-option.selected .swatch { transform: none; }
}
</style>
