<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PasskeyItem, ProviderAccount } from '../core/model';
import { capabilityLabel, capabilityReasonText, passkeyCapability, type KeyCapability } from '../passkey/capability';
import { managerPasskeyInspector } from '../manager/passkey-capability';
import { tr } from '../i18n';
import { PASSKEY_REFRESH_GUIDANCE, PASSKEY_WEBSITE_GUIDANCE } from '../passkey/diagnostics';

const props = defineProps<{item: PasskeyItem; providers: ProviderAccount[]; detail?: boolean}>();
const key = ref<KeyCapability>('checking');
watch(() => [props.item.id, props.item.privateKeyPkcs8, props.item.algorithm] as const, async (_, __, onCleanup) => {
  let active = true;
  onCleanup(() => { active = false; });
  key.value = managerPasskeyInspector.peek(props.item) ?? 'checking';
  const result = await managerPasskeyInspector.inspect(props.item);
  if (active) key.value = result;
}, {immediate:true});
const status = computed(() => passkeyCapability(props.item,key.value,props.providers));
const label = computed(() => tr(capabilityLabel(status.value)));
const reasonTexts = computed(() => status.value.reasons
  .filter(reason => reason !== 'missing' || !status.value.reasons.includes('metadata'))
  .filter(reason => reason !== 'metadata' || !status.value.reasons.includes('device-reference'))
  .map(reason => tr(capabilityReasonText[reason])));
const tone = computed(() => status.value.browser === 'unavailable' ? 'error' : status.value.browser !== 'available' ? 'neutral' : status.value.transfer === 'restricted' ? 'limited' : 'ready');
const icon = computed(() => tone.value === 'error' ? 'warning' : tone.value === 'ready' ? 'check' : 'info');
const transferStatus = computed(() => {
  if (status.value.transfer === 'original-device') return tr('仅原设备密钥');
  if (status.value.transfer === 'restricted') return tr('存在兼容限制，请查看下方原因。');
  if (status.value.transfer !== 'portable') return tr('暂不能确认可跨端使用');
  return status.value.extensions.bundled ? tr('可用 Monica 加密备份、KeePass 或 MDBX 保存。Bitwarden 不支持此凭据的扩展数据。')
    : tr('可经 MDBX、KDBX 或 Bitwarden 保存密钥，再在支持的客户端使用。');
});
</script>

<template>
  <section v-if="detail" class="passkey-capability-detail" :data-capability="tone" :aria-label="tr('Passkey 使用状态')">
    <div class="passkey-capability-heading"><m3e-icon :name="icon" aria-hidden="true" /><div><h3>{{ tr('使用状态') }}</h3><strong>{{ label }}</strong></div><span v-if="status.extensions.prf" class="passkey-status-badge passkey-prf-badge" data-capability="neutral" :title="tr('支持 PRF；不可转移到 Bitwarden。')">PRF</span></div>
    <dl class="passkey-capability-facts">
      <div><dt>{{ tr('浏览器登录') }}</dt><dd>{{ status.browser === 'available' ? tr('密钥可用于签名；登录结果仍由网站验证。') : status.browser === 'unavailable' ? tr('当前不可用') : label }}</dd></div>
      <div><dt>{{ tr('跨端保存') }}</dt><dd>{{ transferStatus }}</dd></div>
    </dl>
    <ul v-if="reasonTexts.length" class="passkey-capability-reasons"><li v-for="reason in reasonTexts" :key="reason">{{ reason }}</li></ul>
    <p v-if="status.extensions.bundled && status.transfer !== 'portable'" class="passkey-capability-storage">{{ tr('Bitwarden 不支持此凭据的扩展数据。') }}</p>
    <p v-if="status.localStorageOnly" class="passkey-capability-storage">{{ tr('当前保存在 Monica 本地库，尚未连接同步；这不代表密钥只能在本机使用。') }}</p>
    <details class="passkey-capability-guidance"><summary><m3e-icon name="help" aria-hidden="true" /><span>{{ tr('登录失败时可以怎么做？') }}</span></summary><p>{{ tr(PASSKEY_REFRESH_GUIDANCE) }}</p><p>{{ tr(PASSKEY_WEBSITE_GUIDANCE) }}</p></details>
  </section>
  <span v-else class="passkey-status-badges" :title="reasonTexts.join('\n') || tr('密钥可用于签名；登录结果仍由网站验证。')">
    <span class="passkey-status-badge" :data-capability="tone"><m3e-icon :name="icon" aria-hidden="true" />{{ label }}</span>
    <span v-if="status.extensions.prf" class="passkey-status-badge" data-capability="neutral" :title="tr('支持 PRF；不可转移到 Bitwarden。')">PRF</span>
    <span v-if="status.transfer === 'original-device'" class="passkey-status-badge" data-capability="neutral">{{ tr('仅原设备') }}</span>
  </span>
</template>

<style scoped>
.passkey-status-badges{display:inline-flex;flex-wrap:wrap;gap:4px;max-width:100%}
.passkey-status-badge{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:0.71875rem;font-weight:600;line-height:1.4;white-space:normal}
[data-capability="error"]{--status-bg:var(--md-sys-color-error-container);--status-fg:var(--md-sys-color-on-error-container)}
[data-capability="limited"]{--status-bg:var(--md-sys-color-tertiary-container);--status-fg:var(--md-sys-color-on-tertiary-container)}
[data-capability="ready"]{--status-bg:var(--md-sys-color-secondary-container);--status-fg:var(--md-sys-color-on-secondary-container)}
[data-capability="neutral"]{--status-bg:var(--md-sys-color-surface-container-high);--status-fg:var(--md-sys-color-on-surface-variant)}
.passkey-status-badge{background:var(--status-bg);color:var(--status-fg)}
.passkey-prf-badge{margin-inline-start:auto;flex:none}
.passkey-status-badge m3e-icon{font-size:0.875rem;flex:none}
.passkey-capability-detail{order:-3;min-width:0;margin-bottom:14px;display:grid;gap:3px}
.passkey-capability-heading{display:flex;align-items:center;gap:12px;background:var(--status-bg);color:var(--status-fg);padding:14px 16px;border-radius:20px 20px 6px 6px}
.passkey-capability-heading m3e-icon{flex:none;font-size:1.375rem}
.passkey-capability-detail h3{font-size:0.75rem;margin:0 0 2px;font-weight:600;opacity:0.85}
.passkey-capability-detail strong{font-size:0.96875rem;line-height:1.3}
.passkey-capability-facts{margin:0;display:grid;gap:3px}
.passkey-capability-facts>div{background:var(--md-sys-color-surface-container-low,var(--md-sys-color-surface-container));padding:12px 16px;border-radius:6px}
.passkey-capability-facts>div:last-child{border-radius:6px 6px 20px 20px}
.passkey-capability-facts dt{font-size:0.75rem;font-weight:600;color:var(--md-sys-color-on-surface-variant);margin-bottom:4px}
.passkey-capability-facts dd{margin:0;font-size:0.84375rem;line-height:1.5;overflow-wrap:anywhere}
.passkey-capability-reasons{margin:8px 0 0;padding:10px 14px 10px 28px;border-radius:14px;background:var(--md-sys-color-surface-container-low,var(--app-surface-2));line-height:1.55;font-size:0.8125rem;overflow-wrap:anywhere}
.passkey-capability-reasons li+li{margin-top:6px}
.passkey-capability-storage{font-size:0.78125rem;line-height:1.5;color:var(--md-sys-color-on-surface-variant);margin:8px 2px 0}
.passkey-capability-guidance{margin:8px 0 0;padding:10px 14px;border-radius:16px;background:var(--md-sys-color-surface-container-low,var(--app-surface-2));font-size:0.8125rem;line-height:1.55;color:var(--md-sys-color-on-surface-variant)}
.passkey-capability-guidance summary{display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:600;color:var(--md-sys-color-on-surface,var(--app-text));min-height:36px}
.passkey-capability-guidance summary m3e-icon{--m3e-icon-size:18px;color:var(--md-sys-color-primary,var(--app-primary));flex:none}
.passkey-capability-guidance p{margin:8px 0 0;overflow-wrap:anywhere}
</style>
