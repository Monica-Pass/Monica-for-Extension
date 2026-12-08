<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { tr } from '../i18n';
import { CLIPBOARD_DELAYS, CLIPBOARD_PERMISSIONS, CLIPBOARD_PREFERENCES_KEY, clipboardPreferences } from '../security/clipboard-lifecycle';
import M3eIconBadge from './M3eIconBadge.vue';

const enabled = ref(false), seconds = ref(60), busy = ref(false), error = ref('');

async function load() {
  try {
    const stored = await chrome.storage.local.get(CLIPBOARD_PREFERENCES_KEY);
    const value = clipboardPreferences(stored[CLIPBOARD_PREFERENCES_KEY]);
    enabled.value = value.enabled && await chrome.permissions.contains({ permissions: [...CLIPBOARD_PERMISSIONS] });
    seconds.value = value.seconds;
  } catch { error.value = tr('未能保存剪贴板设置，请重试。'); }
}
function permissionChanged() { void load(); }
function changed(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area === 'local' && changes[CLIPBOARD_PREFERENCES_KEY]) void load();
}
onMounted(() => {
  void load();
  chrome.storage.onChanged.addListener(changed);
  chrome.permissions.onRemoved.addListener(permissionChanged);
});
onUnmounted(() => {
  chrome.storage.onChanged.removeListener(changed);
  chrome.permissions.onRemoved.removeListener(permissionChanged);
});

async function toggle() {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try {
    const next = !enabled.value;
    // Request directly in the user's gesture before asynchronous storage reads.
    if (next && !await chrome.permissions.request({ permissions: [...CLIPBOARD_PERMISSIONS] })) {
      error.value = tr('未授予剪贴板权限，自动清理仍关闭。'); return;
    }
    await chrome.storage.local.set({ [CLIPBOARD_PREFERENCES_KEY]: { enabled: next, seconds: seconds.value } });
    if (!next) await chrome.permissions.remove({ permissions: [...CLIPBOARD_PERMISSIONS] });
    await load();
  } catch { error.value = tr('未能保存剪贴板设置，请重试。'); }
  finally { busy.value = false; }
}

async function updateDelay(value: number) {
  if (busy.value || !CLIPBOARD_DELAYS.includes(value as 60) || seconds.value === value) return;
  busy.value = true; error.value = '';
  try {
    await chrome.storage.local.set({ [CLIPBOARD_PREFERENCES_KEY]: { enabled: enabled.value, seconds: value } });
    await load();
  } catch { error.value = tr('未能保存剪贴板设置，请重试。'); }
  finally { busy.value = false; }
}
</script>

<template>
  <section class="clipboard-settings" aria-labelledby="clipboard-settings-title">
    <header class="clipboard-head">
      <M3eIconBadge
        class="clipboard-badge"
        :tone="enabled ? 'tertiary' : 'surface'"
        :active="enabled"
        size="38px"
        icon-size="20px"
        :animate-on-hover="false"
        aria-hidden="true"
      >
        <m3e-icon name="content_paste_off" />
      </M3eIconBadge>
      <div class="clipboard-copy">
        <h2 id="clipboard-settings-title">{{ tr('自动清理复制的内容') }}</h2>
        <p id="clipboard-settings-description">{{ tr('密码与验证码到期清理，锁库时提前清理') }}</p>
      </div>
      <m3e-switch
        class="clipboard-switch"
        :checked.prop="enabled"
        :disabled="busy"
        aria-labelledby="clipboard-settings-title"
        aria-describedby="clipboard-settings-description"
        @beforeinput.prevent="toggle"
      />
    </header>

    <div v-if="enabled" class="clipboard-delay-well">
      <div class="clipboard-delay-head">
        <span class="clipboard-delay-label">{{ tr('清理时间') }}</span>
        <span class="clipboard-delay-pill">{{ tr('{0} 秒', { 0: seconds }) }}</span>
      </div>
      <div class="clipboard-delay-chips" role="group" :aria-label="tr('清理时间')">
        <m3e-filter-chip
          v-for="delay in CLIPBOARD_DELAYS"
          :key="delay"
          role="button"
          variant="outlined"
          :disabled="busy"
          :selected.prop="seconds === delay"
          @beforeinput.prevent
          @click="updateDelay(delay)"
        >
          {{ tr('{0} 秒', { 0: delay }) }}
        </m3e-filter-chip>
      </div>
    </div>

    <p v-if="error" class="form-error clipboard-error" role="alert">{{ error }}</p>

    <m3e-expansion-panel class="protection-disclosure">
      <span slot="header" class="protection-disclosure-header">
        <m3e-icon name="info" aria-hidden="true" />
        <span>{{ tr('清理范围说明') }}</span>
      </span>
      <p class="protection-disclosure-text">{{ tr('只清理仍与 Monica 上次复制一致的文本。浏览器退出、权限失效或系统休眠可能延后或阻止清理；系统剪贴板历史和跨设备副本无法保证清除。') }}</p>
    </m3e-expansion-panel>
  </section>
</template>

<style scoped>
.clipboard-settings {
  display: grid;
  gap: 12px;
  min-width: 0;
}
h2, p {
  margin: 0;
}
.clipboard-head {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.clipboard-copy {
  min-width: 0;
  display: grid;
  gap: 2px;
}
.clipboard-copy h2 {
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.clipboard-copy p {
  font-size: .82rem;
  color: var(--md-sys-color-on-surface-variant);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.clipboard-switch {
  justify-self: end;
}
.clipboard-delay-well {
  display: grid;
  gap: 10px;
  min-width: 0;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
}
.clipboard-delay-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.clipboard-delay-label {
  font-size: .8125rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant);
}
.clipboard-delay-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
  font-size: .78rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.clipboard-delay-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.clipboard-delay-chips m3e-filter-chip {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  --m3e-chip-container-height: 38px;
  --m3e-chip-container-shape: 999px;
  --m3e-chip-selected-container-shape: 12px;
}
.clipboard-error {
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
@media (max-width: 420px) {
  .clipboard-head {
    grid-template-columns: 38px minmax(0, 1fr);
  }
  .clipboard-switch {
    grid-column: 1 / -1;
    justify-self: end;
  }
}
</style>
