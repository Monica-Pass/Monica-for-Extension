<script setup lang="ts">
import { computed, markRaw, ref, shallowRef, watch } from "vue";
import type { LoginItem, VaultItem, ProviderAccount } from "../core/model";
import { BASE_CONTENT_ORDER, contentRank, orderedContentTokens, readContentBlocks, readWalletContents, renderQrTemplate, type ContentBlock, type StoredContent, type WalletContent } from "../core/password-content";
import { monicaItemDataToVaultItem } from "../providers/monica-item-data";
import { createQrDataUrl } from "../core/otp-qr";
import VaultItemDetail from "./VaultItemDetail.vue";
import ProtectedValue from "./ProtectedValue.vue";
import AttachmentPreview from "./AttachmentPreview.vue";
import { tr } from "../i18n";
import { translateRuntimeError } from "../i18n/runtime";
const props=defineProps<{item:LoginItem;providers:ProviderAccount[];items:VaultItem[];draft?:boolean}>();
const blocks=shallowRef<StoredContent<ContentBlock>[]>([]), selectedWallet=shallowRef<VaultItem>(), error=ref(""), qr=ref("");
const wallets=computed(()=>readWalletContents(props.item.customFields));let generation=0;
watch(()=>props.item,async item=>{const current=++generation;const result=await readContentBlocks(item.customFields);if(current===generation)blocks.value=markRaw(result);},{immediate:true});
const unknownTokens=computed(()=>orderedContentTokens(props.item.customFields).filter(token=>!BASE_CONTENT_ORDER.includes(token)&&!token.startsWith("BLOCK:")));
// Labels follow the interface language; content titles and values are user data.
const labels=computed<Record<string,string>>(()=>({API_KEY:"API Key",API_TOKEN:"API Token",SSH_KEY:tr("SSH 密钥"),GPG_KEY:tr("GPG 密钥"),QR_CODE:tr("二维码"),BANK_CARD:tr("银行卡副本"),DOCUMENT:tr("证件副本"),ADDRESS:tr("地址副本"),NOTE:tr("完整笔记副本"),key:"Key",token:"Token",provider:tr("服务商"),api_base:tr("API 地址"),url:tr("服务地址"),notes:tr("备注"),publicKey:tr("公钥"),privateKey:tr("私钥"),publicKeyOpenSsh:tr("OpenSSH 公钥"),privateKeyOpenSsh:tr("OpenSSH 私钥"),fingerprint:tr("指纹"),userId:tr("用户身份"),content:tr("二维码内容")}));
const failure=(cause:unknown)=>translateRuntimeError(cause instanceof Error?cause.message:String(cause));
function openWallet(wallet:WalletContent){try{selectedWallet.value=monicaItemDataToVaultItem(({BANK_CARD:"BANK_CARD",DOCUMENT:"DOCUMENT",ADDRESS:"BILLING_ADDRESS",NOTE:"NOTE"}as const)[wallet.kind],wallet.data,{id:wallet.id,title:wallet.title,notes:wallet.notes,favorite:wallet.favorite,createdAt:props.item.createdAt,updatedAt:props.item.updatedAt,providerRefs:props.item.providerRefs});}catch(cause){error.value=failure(cause);}}
async function showQr(block:ContentBlock){try{const content=String(block.data.content||"");qr.value=await createQrDataUrl(block.data.mode==="template"?renderQrTemplate(content,props.item):content);}catch(cause){error.value=failure(cause);}}
</script>
<template>
  <section v-for="block in blocks" :key="block.token" class="detail-section content-card" :style="{order:contentRank(item.customFields,block.token)}">
    <h3 class="content-card-title">{{block.value?.title||labels[block.value?.kind||'']||tr('不可编辑内容')}}</h3>
    <p v-if="!block.value" class="content-card-note">{{translateRuntimeError(block.reason ?? '')}}</p>
    <template v-else>
      <div class="content-values">
        <ProtectedValue v-for="(value,key) in block.value.data" :key="key" :label="labels[key]||String(key)" :value="typeof value==='string'?value:JSON.stringify(value)" :secret="!['publicKey','publicKeyOpenSsh','fingerprint','fingerprintSha256','provider','api_base','url','algorithm','keySize','format','mode','templateVersion'].includes(String(key))"/>
      </div>
      <div v-if="block.value.kind==='QR_CODE'" class="content-card-actions">
        <m3e-button type="button" variant="tonal" @click="showQr(block.value)"><m3e-icon slot="icon" name="qr_code_2" aria-hidden="true" />{{tr('查看二维码')}}</m3e-button>
      </div>
    </template>
    <m3e-expansion-panel class="content-raw-panel"><span slot="header">{{tr('完整原始内容')}}</span><ProtectedValue :label="tr('原始内容')" :value="block.value?JSON.stringify(block.value.raw,null,2):JSON.stringify(block.originalFields,null,2)" secret /></m3e-expansion-panel>
  </section>
  <section v-for="wallet in wallets" :key="wallet.token" class="detail-section content-card" :style="{order:Math.max(0,contentRank(item.customFields,wallet.token))}">
    <h3 class="content-card-title">{{wallet.value?.title||labels[wallet.value?.kind||'']||tr('不可读取副本')}}</h3>
    <template v-if="wallet.value">
      <div class="wallet-copy-summary">
        <span class="wallet-copy-meta">{{labels[wallet.value.kind]}} · {{tr('{0} 个附件',{0:wallet.value.assets.length})}}</span>
        <m3e-button type="button" variant="tonal" @click="openWallet(wallet.value)">{{tr('查看完整副本')}}</m3e-button>
      </div>
      <div v-if="wallet.value.assets.length" class="wallet-copy-assets">
        <template v-if="!draft"><AttachmentPreview v-for="asset in wallet.value.assets" :key="asset.name" :owner="item" :name="asset.name" :label="asset.displayName" :expected="asset"/></template>
        <p v-else v-for="asset in wallet.value.assets" :key="asset.name" class="content-card-note">{{ asset.displayName || asset.name }} · {{ tr('附件请从当前数据库项目查看。') }}</p>
      </div>
    </template>
    <p v-else class="content-card-note">{{translateRuntimeError(wallet.reason ?? '')}}</p>
    <m3e-expansion-panel class="content-raw-panel"><span slot="header">{{tr('完整原始副本')}}</span><ProtectedValue :label="tr('原始副本')" :value="wallet.originalFields.map(field=>field.value).join('\n')" secret /></m3e-expansion-panel>
  </section>
  <section v-for="token in unknownTokens" :key="token" class="detail-section content-card" :style="{order:contentRank(item.customFields,token)}">
    <h3 class="content-card-title">{{tr('未知内容')}} {{token}}</h3>
    <p class="content-card-note">{{tr('顺序标记完整保留。')}}</p>
  </section>
  <p v-if="error" class="content-error" role="alert">{{error}}</p>
  <div v-if="qr" class="modal-backdrop content-qr" @mousedown.self="qr=''"><section class="editor-dialog content-qr-dialog" data-nested-dialog role="dialog" aria-modal="true" :aria-label="tr('二维码')"><div class="content-qr-frame"><img :src="qr" :alt="tr('项目内容二维码')"/></div><m3e-button type="button" data-dialog-close variant="tonal" @click="qr=''">{{tr('关闭二维码')}}</m3e-button></section></div>
  <VaultItemDetail v-if="selectedWallet" :item="selectedWallet" :items="items" :providers="providers" :consume-otp="async()=>{}" :attachment-owner="item" :draft="draft" read-only @close="selectedWallet=undefined"/>
</template>
<style scoped>
.content-card { display: grid; gap: 10px; min-width: 0; padding: 14px 16px; border-radius: 18px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); }
.content-card-title { margin: 0; font-size: 0.90625rem; font-weight: 600; overflow-wrap: anywhere; }
.content-card-note { margin: 0; font-size: 0.8125rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); overflow-wrap: anywhere; }
.content-values { display: grid; gap: 6px; min-width: 0; }
.content-card-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.wallet-copy-summary { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; }
.wallet-copy-meta { font-size: 0.8125rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); overflow-wrap: anywhere; }
.wallet-copy-assets { display: flex; flex-wrap: wrap; gap: 8px; }
.content-raw-panel { border-radius: 14px; overflow: hidden; }
.content-error { margin: 0; padding: 10px 14px; border-radius: 14px; font-size: 0.8125rem; background: var(--md-sys-color-error-container, #ffdad6); color: var(--md-sys-color-on-error-container, #410002); overflow-wrap: anywhere; }
.content-qr { z-index: 1500; }
.content-qr-dialog { padding: 24px; border-radius: 24px; display: grid; justify-items: center; gap: 16px; width: min(360px, calc(100vw - 24px)); }
.content-qr-frame { padding: 12px; border-radius: 16px; background: #ffffff; }
.content-qr-dialog img { display: block; max-width: 100%; height: auto; }
</style>
