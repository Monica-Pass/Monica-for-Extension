<script setup lang="ts">
import { materialSelectTag, materialOptionTag } from "../lib/material-controls";
import { tr } from '../i18n';

import { onMounted, onBeforeUnmount, ref, watch } from "vue";
import { vaultClient } from "../runtime/client";
import { normalizeSitePolicyHost, type AutofillSitePolicy } from "../autofill/site-policy";
import type { BlockedFieldSignatureRecord } from "../autofill/field-policy";

const emit = defineEmits<{ close: []; saved: []; busy: [value: boolean] }>();
const policy = ref<AutofillSitePolicy>({ blockedHosts: [], saveBlockedHosts: [] });
const input = ref("");
const target = ref<"blockedHosts" | "saveBlockedHosts">("blockedHosts");
const busy = ref(false);
watch(busy, value => emit('busy', value), {flush: 'sync'});
onBeforeUnmount(() => emit('busy', false));
const error = ref("");
const blockedFields = ref<BlockedFieldSignatureRecord[]>([]);

onMounted(async () => {
  error.value = "";
  input.value = "";
  try { [policy.value, blockedFields.value] = await Promise.all([vaultClient.getAutofillSitePolicy(), vaultClient.listAutofillBlockedFields()]); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : tr('无法读取排除项。'); }
});

function addHost() {
  error.value = "";
  try {
    const host = normalizeSitePolicyHost(input.value);
    if (!policy.value[target.value].includes(host)) policy.value[target.value] = [...policy.value[target.value], host].sort();
    input.value = "";
  } catch (cause) { error.value = cause instanceof Error ? cause.message : tr('网站域名无效。'); }
}

function removeHost(key: "blockedHosts" | "saveBlockedHosts", host: string) {
  policy.value[key] = policy.value[key].filter((item) => item !== host);
}

async function removeField(signature: string) {
  busy.value = true; error.value = "";
  try { await vaultClient.removeAutofillBlockedField(signature); blockedFields.value = blockedFields.value.filter((item) => item.signature !== signature); emit("saved"); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : tr('恢复字段失败。'); }
  finally { busy.value = false; }
}

function roleLabel(role: BlockedFieldSignatureRecord["role"]) {
  return ({ username: tr('用户名'), "current-password": tr('密码'), "new-password": tr('新密码'), totp: tr('验证码'), wallet: tr('证件或支付') } as const)[role];
}

async function save() {
  busy.value = true; error.value = "";
  try { policy.value = await vaultClient.setAutofillSitePolicy(policy.value); emit("saved"); emit("close"); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : tr('保存排除项失败。'); }
  finally { busy.value = false; }
}
</script>

<template>
  <section class="site-policy-page" :aria-busy="busy">
        <p class="site-policy-hint">{{ tr('只保存网站域名，不保存路径或浏览记录。') }}</p>
        <div class="site-policy-form">
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><label slot="label">{{ tr('排除类型') }}</label><component :is="materialSelectTag" @input="target = ($event.target as HTMLElement &amp; { value: 'blockedHosts' | 'saveBlockedHosts' }).value"  :aria-label="tr('排除类型')"><component :is="materialOptionTag" :selected.prop="String(target ?? '') === String('blockedHosts')" value="blockedHosts">{{ tr('禁止自动填充') }}</component><component :is="materialOptionTag" :selected.prop="String(target ?? '') === String('saveBlockedHosts')" value="saveBlockedHosts">{{ tr('禁止保存提示') }}</component></component></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><label slot="label">{{ tr('网站域名') }}</label><input v-model="input" placeholder="example.com" autocomplete="off" @keydown.enter.prevent="addHost" /></m3e-form-field>
          <m3e-button variant="tonal" type="button" @click="addHost"><m3e-icon slot="icon" name="add" aria-hidden="true"></m3e-icon>{{ tr('添加') }}</m3e-button>
        </div>
        <div class="site-policy-lists">
          <div class="site-policy-group"><div class="site-policy-group-head"><strong>{{ tr('禁止自动填充') }}</strong><span class="site-policy-count" aria-hidden="true">{{ policy.blockedHosts.length }}</span></div><span v-if="!policy.blockedHosts.length" class="empty">{{ tr('暂无') }}</span><ul v-else><li v-for="host in policy.blockedHosts" :key="'a-' + host"><span>{{ host }}</span><m3e-icon-button :aria-label="tr('删除网站')" @click="removeHost('blockedHosts', host)"><m3e-icon name="delete"></m3e-icon></m3e-icon-button></li></ul></div>
          <div class="site-policy-group"><div class="site-policy-group-head"><strong>{{ tr('禁止保存提示') }}</strong><span class="site-policy-count" aria-hidden="true">{{ policy.saveBlockedHosts.length }}</span></div><span v-if="!policy.saveBlockedHosts.length" class="empty">{{ tr('暂无') }}</span><ul v-else><li v-for="host in policy.saveBlockedHosts" :key="'s-' + host"><span>{{ host }}</span><m3e-icon-button :aria-label="tr('删除网站')" @click="removeHost('saveBlockedHosts', host)"><m3e-icon name="delete"></m3e-icon></m3e-icon-button></li></ul></div>
          <div class="site-policy-group"><div class="site-policy-group-head"><strong>{{ tr('字段级排除') }}</strong><span class="site-policy-count" aria-hidden="true">{{ blockedFields.length }}</span></div><span v-if="!blockedFields.length" class="empty">{{ tr('暂无') }}</span><ul v-else><li v-for="field in blockedFields" :key="field.signature"><span><b>{{ field.hostname }}</b><small>{{ roleLabel(field.role) }} · {{ field.frameScope === 'frame' ? tr('嵌入框') : tr('主页面') }}</small></span><m3e-icon-button :aria-label="tr('恢复 {0} 的{1}字段', { 0: field.hostname, 1: roleLabel(field.role) })" :disabled="busy" @click="removeField(field.signature)"><m3e-icon name="restart_alt"></m3e-icon></m3e-icon-button></li></ul></div>
        </div>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <footer><m3e-button variant="text" type="button" :disabled="busy" @click="emit('close')">{{ tr('取消') }}</m3e-button><m3e-button variant="filled" type="button" :disabled="busy" @click="save">{{ busy ? tr('保存中…') : tr('保存') }}</m3e-button></footer>
  </section>
</template>

<style scoped>
.site-policy-page { display: grid; gap: 16px; min-width: 0; }
.site-policy-hint { margin: 0; font-size: .875rem; line-height: 1.5; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
footer { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 4px; }
.site-policy-form { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr) auto; align-items: center; gap: 10px; }
.site-policy-form m3e-form-field { --m3e-form-field-container-shape: 18px; }
.site-policy-lists {
  display: grid;
  gap: 0;
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent);
}
.site-policy-group {
  padding: 12px 2px;
  border-bottom: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 45%, transparent);
  background: transparent;
}
.site-policy-group:last-child { border-bottom: 0; padding-bottom: 4px; }
.site-policy-group-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.site-policy-group-head strong { font-size: .9rem; font-weight: 600; }
.site-policy-count {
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
.site-policy-lists ul { display: grid; gap: 2px; margin: 8px 0 0; padding: 0; list-style: none; }
.site-policy-lists li { min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.site-policy-lists li > span { min-width: 0; overflow-wrap: anywhere; }
.site-policy-lists li b, .site-policy-lists li small { display: block; }
.site-policy-lists li small { margin-top: 2px; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: .75rem; }
.site-policy-lists .empty { display: block; min-height: 0; margin-top: 6px; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: .84rem; }
.form-error { color: var(--app-error); margin: 0; }
@media (max-width: 560px) { .site-policy-form { grid-template-columns: minmax(0, 1fr); } .site-policy-form > m3e-button { width: 100%; } }
</style>
