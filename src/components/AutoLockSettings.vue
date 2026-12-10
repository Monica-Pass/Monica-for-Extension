<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue';
import { tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import { DEFAULT_AUTO_LOCK_MINUTES, MIN_AUTO_LOCK_MINUTES, MAX_AUTO_LOCK_MINUTES, validAutoLockMinutes } from '../core/auto-lock';
import M3eIconBadge from './M3eIconBadge.vue';

const PRESET_MINUTES = [5, 15, 30, 60, 240] as const;

const emit = defineEmits<{ busy: [value: boolean] }>();
const id = useId();
// Vue's number input model returns numbers for numeric values and strings for
// empty/incomplete input. Validate both without losing the empty-input boundary.
const minutes = ref<string | number>(String(DEFAULT_AUTO_LOCK_MINUTES)), saved = ref(DEFAULT_AUTO_LOCK_MINUTES);
const loaded = ref(false), busy = ref(false), error = ref(''), notice = ref('');
const valid = computed(() => String(minutes.value).trim() !== '' && validAutoLockMinutes(Number(minutes.value)));
const dirty = computed(() => Number(minutes.value) !== saved.value);
const selectedPreset = computed(() => valid.value ? Number(minutes.value) : null);

function formatDuration(value: number): string {
  if (value >= 60 && value % 60 === 0) return tr('{0} 小时', { 0: value / 60 });
  return tr('{0} 分钟', { 0: value });
}

function setBusy(value: boolean) { busy.value = value; emit('busy', value); }
function pickPreset(value: number) {
  if (!loaded.value || busy.value) return;
  minutes.value = String(value);
  notice.value = '';
  error.value = '';
}
async function load() {
  if (busy.value) return;
  setBusy(true); error.value = '';
  try {
    saved.value = await vaultClient.getAutoLockMinutes();
    minutes.value = String(saved.value); loaded.value = true;
  } catch (cause) { error.value = cause instanceof Error ? cause.message : tr('未能读取锁定时间，请重试。'); }
  finally { setBusy(false); }
}
async function save() {
  if (!loaded.value || busy.value || !valid.value || !dirty.value) return;
  setBusy(true); error.value = ''; notice.value = '';
  try {
    saved.value = await vaultClient.setAutoLockMinutes(Number(minutes.value));
    minutes.value = String(saved.value); notice.value = tr('锁定时间已保存。');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : tr('未能保存锁定时间，请重试。'); }
  finally { setBusy(false); }
}
onMounted(() => { void load(); });
</script>

<template>
  <section class="auto-lock-settings" :aria-labelledby="`${id}-title`">
    <header class="protection-card-head">
      <M3eIconBadge class="protection-card-badge" tone="secondary" size="38px" icon-size="20px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon name="lock_clock" />
      </M3eIconBadge>
      <div class="protection-card-copy">
        <h2 :id="`${id}-title`">{{ tr('自动锁定') }}</h2>
        <p>{{ tr('无操作超时后自动锁定') }}</p>
      </div>
      <span v-if="loaded" class="protection-status-pill" :class="{ 'is-dirty': dirty }">
        {{ formatDuration(saved) }}
      </span>
    </header>

    <form class="auto-lock-well" @submit.prevent="save">
      <div class="auto-lock-presets" role="group" :aria-label="tr('常用锁定时间')">
        <m3e-filter-chip
          v-for="preset in PRESET_MINUTES"
          :key="preset"
          role="button"
          variant="elevated"
          :disabled="!loaded || busy"
          :selected.prop="selectedPreset === preset"
          @beforeinput.prevent
          @click="pickPreset(preset)"
        >
          {{ formatDuration(preset) }}
        </m3e-filter-chip>
      </div>
      <div class="auto-lock-custom">
        <label class="auto-lock-label" :for="id">{{ tr('自动锁定时间（分钟）') }}</label>
        <div class="auto-lock-controls">
          <m3e-form-field class="auto-lock-field" variant="filled" hide-required-marker hide-subscript="always">
            <input
              :id="id"
              v-model="minutes"
              type="number"
              inputmode="numeric"
              required
              :min="MIN_AUTO_LOCK_MINUTES"
              :max="MAX_AUTO_LOCK_MINUTES"
              step="1"
              :disabled="!loaded || busy"
              :aria-describedby="`${id}-hint${!valid ? ` ${id}-invalid` : ''}`"
              :aria-invalid="!valid"
              @input="notice = ''"
            />
          </m3e-form-field>
          <m3e-button
            class="auto-lock-save"
            type="submit"
            variant="filled"
            :disabled="!loaded || busy || !valid || !dirty"
            @click.prevent="save"
          >
            <m3e-icon slot="icon" name="check" aria-hidden="true" />
            {{ busy && loaded ? tr('正在保存…') : tr('保存锁定时间') }}
          </m3e-button>
        </div>
      </div>
      <p v-if="!valid" :id="`${id}-invalid`" class="form-error auto-lock-error" role="alert">{{ tr('锁定时间必须是 1～1440 分钟的整数。') }}</p>
      <p v-if="notice" class="auto-lock-feedback" role="status">
        <m3e-icon name="check_circle" aria-hidden="true" />
        <span>{{ notice }}</span>
      </p>
      <p v-if="error" class="form-error auto-lock-error" role="alert">{{ error }}</p>
      <m3e-button v-if="!loaded && !busy" class="auto-lock-retry" variant="tonal" type="button" @click="load">
        <m3e-icon slot="icon" name="refresh" aria-hidden="true" />
        {{ tr('重试') }}
      </m3e-button>
    </form>

    <m3e-expansion-panel class="protection-disclosure">
      <span slot="header" class="protection-disclosure-header">
        <m3e-icon name="info" aria-hidden="true" />
        <span>{{ tr('计时说明') }}</span>
      </span>
      <p :id="`${id}-hint`" class="protection-disclosure-text">{{ tr('在所设时长内没有密码库操作时自动锁定。默认 15 分钟，支持 1～1440 分钟；保存后重新开始计时，浏览器退出会结束当前会话。') }}</p>
    </m3e-expansion-panel>
  </section>
</template>

<style scoped>
.auto-lock-settings {
  display: grid;
  gap: 12px;
  min-width: 0;
}
h2, p {
  margin: 0;
}
.protection-card-head {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.protection-card-copy {
  min-width: 0;
  display: grid;
  gap: 2px;
}
.protection-card-copy h2 {
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.protection-card-copy p {
  font-size: .82rem;
  color: var(--md-sys-color-on-surface-variant);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.protection-status-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-size: .78rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  max-width: 100%;
  overflow-wrap: anywhere;
  transition: border-radius var(--m3e-spring-spatial, 240ms cubic-bezier(0.32, 0.72, 0, 1)), background-color var(--m3e-ease-effects, 160ms ease);
}
.protection-status-pill.is-dirty {
  border-radius: 12px;
  background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
}
.auto-lock-well {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: 14px 16px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
}
.auto-lock-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.auto-lock-presets m3e-filter-chip {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  --m3e-chip-container-height: 38px;
  --m3e-chip-container-shape: 999px;
  --m3e-chip-selected-container-shape: 12px;
  --m3e-elevated-chip-container-color: var(--md-sys-color-surface-container-high);
  --m3e-elevated-chip-elevation: 0;
  --m3e-elevated-chip-hover-elevation: 0;
  --m3e-chip-selected-hover-elevation: 0;
}
.auto-lock-custom {
  display: grid;
  gap: 4px;
  padding-top: 10px;
  min-width: 0;
}
.auto-lock-label {
  font-size: .8125rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant);
  line-height: 1.35;
  padding-inline: 2px;
  overflow-wrap: anywhere;
}
.auto-lock-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.auto-lock-field {
  flex: 1 1 140px;
  min-width: 0;
  max-width: 200px;
  --m3e-outlined-form-field-container-shape: 14px;
  --m3e-form-field-container-shape: 14px;
  --m3e-form-field-outline-color: color-mix(in srgb, var(--md-sys-color-outline, var(--app-outline-strong)) 68%, transparent);
  --m3e-form-field-font-size: .9375rem;
  --m3e-form-field-line-height: 1.35;
  --md-sys-density-scale: -2;
}
.auto-lock-field input {
  width: 100%;
  min-width: 0;
  font: inherit;
  font-variant-numeric: tabular-nums;
  color: inherit;
}
.auto-lock-save,
.auto-lock-retry {
  flex: 0 1 auto;
  justify-self: start;
  max-width: 100%;
}
.auto-lock-feedback {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  max-width: 100%;
  padding: 8px 12px;
  border-radius: 12px;
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-size: .84rem;
  font-weight: 500;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.auto-lock-feedback m3e-icon {
  --m3e-icon-size: 18px;
  flex: 0 0 auto;
}
.auto-lock-error {
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-size: .84rem;
  line-height: 1.45;
  font-weight: 500;
}
.protection-disclosure {
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant) 50%, transparent);
  border-radius: 0;
  background: transparent;
  --m3e-expansion-panel-container-color: transparent;
  --m3e-expansion-panel-shape: 12px;
  --m3e-expansion-panel-open-shape: 12px;
  --m3e-expansion-header-collapsed-height: auto;
  --m3e-expansion-header-expanded-height: auto;
  --m3e-expansion-header-padding-left: 4px;
  --m3e-expansion-header-padding-right: 10px;
  --m3e-expansion-panel-content-padding: 0 4px 6px;
}
.protection-disclosure-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: .84rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant);
}
.protection-disclosure-header m3e-icon {
  --m3e-icon-size: 18px;
  flex: 0 0 auto;
}
.protection-disclosure-text {
  font-size: .82rem;
  line-height: 1.55;
  color: var(--md-sys-color-on-surface-variant);
  overflow-wrap: anywhere;
}
@media (max-width: 520px) {
  .protection-card-head {
    grid-template-columns: 38px minmax(0, 1fr);
  }
  .protection-status-pill {
    grid-column: 1 / -1;
    justify-self: start;
  }
  .auto-lock-well {
    padding: 12px;
  }
  .auto-lock-field {
    flex-basis: 100%;
    max-width: none;
  }
  .auto-lock-save {
    width: 100%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .protection-status-pill {
    transition: none;
  }
}
</style>
