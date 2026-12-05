<script setup lang="ts">
import { ref, watch } from "vue";
import { writeSecretClipboard } from '../lib/secret-clipboard';
import { tr } from "../i18n";
const props = defineProps<{ value: string; label: string; secret?: boolean }>();
const revealed = ref(false); const status = ref("");
watch(() => props.value, () => { revealed.value = false; status.value = ""; });
async function copy() { try { await writeSecretClipboard(props.value); status.value = tr("已复制"); } catch { status.value = tr("复制失败"); } }
</script>
<template>
  <div class="protected-value">
    <span class="protected-label">{{ label }}</span>
    <div class="protected-actions">
      <m3e-icon-button v-if="secret" type="button" :aria-label="revealed ? tr('隐藏{0}', { 0: label }) : tr('显示{0}', { 0: label })" :title="revealed ? tr('隐藏{0}', { 0: label }) : tr('显示{0}', { 0: label })" :aria-pressed="revealed" @click="revealed = !revealed">
        <m3e-icon :name="revealed ? 'visibility_off' : 'visibility'" aria-hidden="true" />
      </m3e-icon-button>
      <m3e-icon-button type="button" :aria-label="tr('复制{0}', { 0: label })" :title="tr('复制{0}', { 0: label })" @click="copy">
        <m3e-icon name="content_copy" aria-hidden="true" />
      </m3e-icon-button>
    </div>
    <pre v-if="!secret || revealed">{{ value }}</pre>
    <p v-else class="protected-mask" :aria-label="tr('内容已隐藏')">••••••••</p>
    <small class="protected-status" aria-live="polite">{{ status }}</small>
  </div>
</template>
<style scoped>
.protected-value { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 3px 8px; min-width: 0; padding: 10px 0; }
.protected-label { color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: 0.75rem; line-height: 1.4; overflow-wrap: anywhere; }
.protected-actions { grid-column: 2; grid-row: 1 / span 2; display: flex; align-self: start; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.protected-actions m3e-icon-button { width: 40px; height: 40px; --m3e-icon-size: 20px; }
.protected-value pre, .protected-mask { grid-column: 1; margin: 0; min-width: 0; color: var(--md-sys-color-on-surface, var(--app-text)); font-size: 0.875rem; line-height: 1.5; }
.protected-value pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 50vh; overflow: auto; user-select: text; }
.protected-mask { letter-spacing: 0.08em; }
.protected-status { grid-column: 1 / -1; color: var(--md-sys-color-primary, var(--app-primary)); font-size: 0.75rem; overflow-wrap: anywhere; }
.protected-status:empty { display: none; }
</style>
