<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import type { VaultItem } from "../core/model";
import type { WalletAsset } from "../core/password-content";
import { vaultClient } from "../runtime/client";
import { readVerifiedAttachment } from "../manager/attachment-reader";
import { cardFaceImageType } from "../manager/card-face-images";
import { tr } from "../i18n";
import { translateRuntimeError } from "../i18n/runtime";
const props = defineProps<{ owner: VaultItem; name: string; label?: string; expected?: WalletAsset }>();
const busy=ref(false), error=ref(""), url=ref(""), text=ref(""), visible=ref(false), mime=ref("");
let generation=0; let controller: AbortController | undefined;
function close(){generation++; controller?.abort(); visible.value=false; if(url.value) URL.revokeObjectURL(url.value); url.value="";text.value="";}
onBeforeUnmount(close);
async function open(){ if(busy.value)return;close();busy.value=true;error.value=""; const current=++generation; const request=controller=new AbortController(); let providerId:string|undefined;
  try { providerId=props.owner.providerRefs[0]?.providerId || 'local';
    const result=await readVerifiedAttachment(vaultClient,providerId,props.owner.id,props.name,props.expected,request.signal); const bytes=result.bytes;
    if(current!==generation)return;
    const rasterType=cardFaceImageType(bytes);
    mime.value=rasterType || result.mediaType;
    // Never embed HTML, SVG, scripts or unknown active media in the extension origin.
    const safeImage=Boolean(rasterType);
    if(!safeImage && /^image\//i.test(mime.value))mime.value='application/octet-stream';
    if(/^text\/plain(?:;|$)/.test(mime.value))text.value=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    url.value=URL.createObjectURL(new Blob([bytes],{type:safeImage?mime.value:"application/octet-stream"}));visible.value=true;
  }catch(cause){if(!request.signal.aborted)error.value=cause instanceof Error?translateRuntimeError(cause.message):tr("无法读取附件。");}finally{busy.value=false;}}
</script>
<template>
  <div class="attachment-preview">
    <div class="attachment-trigger-row">
      <m3e-button type="button" variant="tonal" :disabled="busy" @click="open">
        <m3e-icon slot="icon" name="attach_file" />
        {{ busy ? tr('正在校验…') : label || name }}
      </m3e-button>
      <m3e-button v-if="busy" type="button" variant="text" @click="close">{{ tr('取消读取') }}</m3e-button>
    </div>
    <p v-if="error" class="attachment-error" role="alert">{{ error }}</p>
    <div v-if="visible" class="modal-backdrop attachment-viewer" @mousedown.self="close">
      <section class="editor-dialog attachment-viewer-dialog" data-nested-dialog role="dialog" aria-modal="true" :aria-label="tr('附件预览')">
        <header class="attachment-viewer-header">
          <div class="attachment-viewer-title">
            <span class="attachment-viewer-icon" aria-hidden="true"><m3e-icon name="attach_file" /></span>
            <h3>{{ label || name }}</h3>
          </div>
          <m3e-button type="button" data-dialog-close variant="text" @click="close">{{ tr('关闭附件') }}</m3e-button>
        </header>
        <div class="attachment-body">
          <img v-if="/^image\/(png|jpeg|webp|gif)$/.test(mime)" :src="url" :alt="label || name" />
          <pre v-else-if="text">{{ text }}</pre>
          <p v-else class="attachment-fallback">{{ tr('此类型仅提供下载，不在拓展页面执行。') }}</p>
        </div>
        <footer class="attachment-viewer-footer">
          <a class="attachment-download-link" :href="url" :download="expected?.displayName || name">
            <m3e-icon name="download" aria-hidden="true" />
            <span>{{ tr('下载已校验附件') }}</span>
          </a>
        </footer>
      </section>
    </div>
  </div>
</template>
<style scoped>
.attachment-preview { display: grid; gap: 6px; min-width: 0; }
.attachment-trigger-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.attachment-error { margin: 0; padding: 8px 12px; border-radius: 12px; font-size: 0.8125rem; background: var(--md-sys-color-error-container, #ffdad6); color: var(--md-sys-color-on-error-container, #410002); overflow-wrap: anywhere; }
.attachment-viewer { z-index: 1600; }
.attachment-viewer-dialog { display: flex; flex-direction: column; gap: 12px; max-height: 90dvh; width: min(820px, calc(100vw - 24px)); padding: 20px; border-radius: 24px; }
.attachment-viewer-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--md-sys-color-outline-variant, var(--app-outline)); }
.attachment-viewer-title { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 180px; }
.attachment-viewer-icon { width: 36px; height: 36px; border-radius: 999px; display: grid; place-items: center; flex: 0 0 auto; background: var(--md-sys-color-secondary-container, var(--app-selected)); color: var(--md-sys-color-on-secondary-container, var(--app-primary)); --m3e-icon-size: 18px; }
.attachment-viewer-title h3 { margin: 0; font-size: 1rem; line-height: 1.35; overflow-wrap: anywhere; }
.attachment-body { padding: 14px; border-radius: 16px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); overflow: auto; min-height: 80px; }
.attachment-body img { display: block; margin-inline: auto; max-width: 100%; height: auto; border-radius: 12px; }
.attachment-body pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.8125rem; line-height: 1.5; }
.attachment-fallback { margin: 0; font-size: 0.84375rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); overflow-wrap: anywhere; }
.attachment-viewer-footer { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: 10px; padding-top: 6px; }
.attachment-download-link { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 18px; border-radius: 999px; background: var(--md-sys-color-primary, var(--app-primary)); color: var(--md-sys-color-on-primary, #ffffff); text-decoration: none; font-size: 0.875rem; font-weight: 600; }
.attachment-download-link m3e-icon { --m3e-icon-size: 18px; }
.attachment-download-link:focus-visible { outline: 3px solid var(--md-sys-color-primary); outline-offset: 2px; }
</style>
