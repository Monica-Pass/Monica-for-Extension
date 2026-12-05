<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { tr } from "../i18n";
import { AUTO_SYNC_PREFERENCES_KEY, readAutomaticSyncEnabled, writeAutomaticSyncEnabled } from "../providers/sync-preferences";

const enabled = ref(true);
const ready = ref(false);
const saving = ref(false);
const failed = ref(false);
let revision = 0;
function changed(changes: Record<string, chrome.storage.StorageChange>, area: string): void {
  if (area !== "local" || !changes[AUTO_SYNC_PREFERENCES_KEY]) return;
  revision += 1;
  enabled.value = (changes[AUTO_SYNC_PREFERENCES_KEY].newValue as { enabled?: unknown } | undefined)?.enabled !== false;
}
onMounted(async () => {
  chrome.storage.onChanged.addListener(changed);
  const current = revision;
  try {
    const value = await readAutomaticSyncEnabled();
    if (current === revision) enabled.value = value;
    ready.value = true;
  } catch { failed.value = true; }
});
onUnmounted(() => chrome.storage.onChanged.removeListener(changed));
async function toggle(): Promise<void> {
  if (!ready.value || saving.value) return;
  saving.value = true;
  failed.value = false;
  try { await writeAutomaticSyncEnabled(!enabled.value); }
  catch { failed.value = true; }
  finally { saving.value = false; }
}
</script>

<template>
    <section class="automatic-sync-setting" aria-labelledby="automatic-sync-label">
      <div class="automatic-sync-row">
        <strong id="automatic-sync-label">{{ tr('自动同步') }}</strong>
        <m3e-switch :checked.prop="enabled" @beforeinput.prevent="toggle"    aria-labelledby="automatic-sync-label" aria-describedby="automatic-sync-description" :disabled="!ready || saving" ></m3e-switch>
        <p id="automatic-sync-description">{{ tr('云端密码源在解锁时由后台同步，锁库后暂停。附近设备同步需保持其设置页打开。关闭后仍可手动同步。') }}</p>
      </div>
      <p v-if="failed" class="form-error" role="alert">{{ tr('未能保存同步设置，请重试。') }}</p>
    </section>
</template>

<style scoped>
.automatic-sync-setting { min-width: 0; }
.automatic-sync-setting m3e-switch:focus-visible { outline: none; }
.automatic-sync-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 16px; row-gap: 0; }
.automatic-sync-row > p { grid-column: 1; grid-row: 2; }
strong { font-size: .95rem; line-height: 1.35; font-weight: 600; color: var(--md-sys-color-on-surface, var(--app-text)); overflow-wrap: anywhere; }
p { margin: 2px 0 0; font-size: .82rem; line-height: 1.45; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); overflow-wrap: anywhere; }
.form-error { margin-top: 6px; color: var(--md-sys-color-error, var(--app-error)); font-weight: 500; }
.automatic-sync-row > m3e-switch { grid-column: 2; grid-row: 1 / span 2; align-self: center; }
</style>
