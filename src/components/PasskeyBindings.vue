<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import { addPasskeyBinding, PASSKEY_BINDING_FIELDS, patchPasskeyBinding, readPasskeyBindings, removePasskeyBinding } from "../core/passkey-bindings";
import ProtectedValue from "./ProtectedValue.vue";
import { tr } from "../i18n";
import { translateRuntimeError } from "../i18n/runtime";
const props = defineProps<{ raw: string; editable?: boolean }>();
const emit = defineEmits<{ update: [value: string] }>();
const error = ref("");
const expanded = ref<Record<number, boolean>>({});
const labels = computed(() => ({ credentialId: tr("凭据 ID"), rpId: tr("网站域名（RP ID）"), rpName: tr("网站名称"), userName: tr("账号"), userDisplayName: tr("显示名称") }));
const failure = (cause: unknown) => translateRuntimeError(cause instanceof Error ? cause.message : String(cause));
// Only project strings into Vue reactivity: raw JSON numbers must never be proxied.
const parsed = computed(() => { try { return { rows: readPasskeyBindings(props.raw).map(binding => Object.fromEntries(PASSKEY_BINDING_FIELDS.map(key => [key, binding[key] || ""]))), reason: "" }; } catch (cause) { return { rows: [], reason: failure(cause) }; } });
const editing = ref<number>(); const draft = reactive<Record<string, string>>({});
function open(index: number) { Object.assign(draft, parsed.value.rows[index]); editing.value = index; }
function save() { if (editing.value === undefined) return; try { emit("update", patchPasskeyBinding(props.raw, editing.value, draft)); editing.value = undefined; } catch (cause) { error.value = failure(cause); } }
function add() { try { const index = parsed.value.rows.length; emit("update", addPasskeyBinding(props.raw)); expanded.value[index] = true; } catch (cause) { error.value = failure(cause); } }
function remove(index: number) { if (!window.confirm(tr("移除这条绑定元数据？这不会撤销网站上的 Passkey，也不会删除设备私钥。"))) return; try { emit("update", removePasskeyBinding(props.raw, index)); editing.value = undefined; } catch (cause) { error.value = failure(cause); } }
</script>
<template>
  <div class="passkey-bindings">
    <p class="bindings-note"><m3e-icon name="info" aria-hidden="true" /><span>{{ tr('这里只管理绑定元数据，不创建签名凭据。Android 设备私钥不会迁出；可签名 Passkey 请由网站注册流程创建。') }}</span></p>
    <p v-if="parsed.reason" class="bindings-status" role="status">{{ parsed.reason }}</p>
    <details v-for="(row,index) in parsed.rows" :key="index" class="binding-row" :open="expanded[index]" @toggle="expanded[index] = ($event.target as HTMLDetailsElement).open">
      <summary class="binding-row-head">
        <span class="binding-row-icon" aria-hidden="true"><m3e-icon name="key_vertical" /></span>
        <span class="binding-summary"><strong>{{ row.rpName || row.rpId || tr('绑定 {0}', { 0: index + 1 }) }}</strong><small v-if="row.userName || row.userDisplayName">{{ row.userName || row.userDisplayName }}</small></span>
        <m3e-icon class="binding-chevron" name="expand_more" aria-hidden="true" />
      </summary>
      <!-- Unmount displayed secrets on collapse; the edit draft stays in this component. -->
      <div v-if="expanded[index]" class="binding-body">
        <template v-if="editing===index">
          <div class="binding-edit-fields">
            <m3e-form-field v-for="key in PASSKEY_BINDING_FIELDS" :key="key" v-field-label variant="filled"><label slot="label">{{labels[key]}}</label><input v-model="draft[key]" autocomplete="off" :type="key==='credentialId'?'password':'text'" /></m3e-form-field>
          </div>
          <div class="binding-actions">
            <m3e-button type="button" variant="text" @click="editing=undefined">{{ tr('取消绑定编辑') }}</m3e-button>
            <m3e-button type="button" variant="filled" @click="save">{{ tr('保存绑定草稿') }}</m3e-button>
          </div>
        </template>
        <template v-else>
          <div class="binding-values">
            <ProtectedValue v-for="key in PASSKEY_BINDING_FIELDS" :key="key" :label="labels[key]" :value="row[key]" :secret="key==='credentialId'"/>
          </div>
          <div v-if="editable" class="binding-actions">
            <m3e-button type="button" variant="tonal" @click="open(index)">{{ tr('编辑绑定元数据') }}</m3e-button>
            <m3e-button type="button" variant="text" @click="remove(index)">{{ tr('移除绑定') }}</m3e-button>
          </div>
        </template>
      </div>
    </details>
    <div v-if="editable && !parsed.reason" class="bindings-add-row">
      <m3e-button type="button" variant="tonal" @click="add"><m3e-icon slot="icon" name="add" aria-hidden="true" />{{ tr('添加绑定元数据') }}</m3e-button>
    </div>
    <p v-if="error" class="bindings-error" role="alert">{{error}}</p>
    <m3e-expansion-panel v-if="raw" class="bindings-raw"><span slot="header">{{ tr('完整绑定元数据') }}</span><ProtectedValue :label="tr('完整绑定元数据')" :value="raw" secret /></m3e-expansion-panel>
  </div>
</template>
<style scoped>
.passkey-bindings { display: grid; gap: 12px; min-width: 0; }
.bindings-note { display: grid; grid-template-columns: 18px minmax(0, 1fr); align-items: start; gap: 8px; margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: 0.8125rem; line-height: 1.5; }
.bindings-note m3e-icon { --m3e-icon-size: 18px; margin-top: 1px; }
.bindings-note span, .bindings-status, .bindings-error { overflow-wrap: anywhere; }
.bindings-status { margin: 0; padding: 10px 14px; border-radius: 14px; font-size: 0.8125rem; background: var(--md-sys-color-secondary-container, var(--app-surface-2)); color: var(--md-sys-color-on-secondary-container, var(--app-text)); }
.bindings-error { margin: 0; padding: 10px 14px; border-radius: 14px; font-size: 0.8125rem; background: var(--md-sys-color-error-container, #ffdad6); color: var(--md-sys-color-on-error-container, #410002); }
.binding-row { border-radius: 18px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); min-width: 0; }
.binding-row-head { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 12px 14px; cursor: pointer; list-style: none; border-radius: inherit; }
.binding-row-head::-webkit-details-marker { display: none; }
.binding-row-head:focus-visible { outline: 2px solid var(--md-sys-color-primary, var(--app-primary)); outline-offset: 2px; }
.binding-row-head:hover { background: var(--md-sys-color-surface-container, var(--app-surface-2)); }
.binding-summary { display: grid; flex: 1; min-width: 0; gap: 3px; overflow-wrap: anywhere; }
.binding-summary strong { font-size: 0.90625rem; font-weight: 600; }
.binding-summary small { font-size: 0.8125rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.binding-chevron { flex: 0 0 auto; --m3e-icon-size: 20px; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.binding-row[open] .binding-chevron { transform: rotate(180deg); }
.binding-body { display: grid; gap: 12px; padding: 0 14px 14px; }
.binding-row-icon { width: 32px; height: 32px; border-radius: 999px; display: grid; place-items: center; flex: 0 0 auto; background: var(--md-sys-color-primary-container, var(--app-selected)); color: var(--md-sys-color-on-primary-container, var(--app-primary)); --m3e-icon-size: 18px; }
.binding-edit-fields, .binding-values { display: grid; gap: 8px; min-width: 0; }
.binding-values { gap: 0; }
.binding-values :deep(.protected-value + .protected-value) { border-top: 1px solid var(--md-sys-color-outline-variant, var(--app-outline)); }
.binding-edit-fields m3e-form-field { width: 100%; min-width: 0; }
.binding-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.bindings-add-row { display: flex; flex-wrap: wrap; }
.bindings-raw { border-radius: 14px; overflow: hidden; }
</style>
