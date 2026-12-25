<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import type { VaultItem } from "../core/model";
import type { WalletAsset } from "../core/password-content";
import { vaultClient } from "../runtime/client";
import { cardFaceImageType } from "../manager/card-face-images";
import { attachmentSha256, PREVIEW_MAX_BYTES, readVerifiedAttachment } from "../manager/attachment-reader";
import { materialSelectTag, materialOptionTag } from "../lib/material-controls";
import type { EditorIconName } from "../lib/editor-icons";
import EditorIcon from "./EditorIcon.vue";
import EditorIconTile from "./EditorIconTile.vue";
import { tr } from "../i18n";
const props = defineProps<{ owner?: VaultItem }>();
const emit = defineEmits<{ added: [asset: WalletAsset] }>();
const role = ref<WalletAsset["role"]>("ATTACHMENT"), busy = ref(false), error = ref(""), notice = ref("");
const file = ref<File>(); const fileInput = ref<HTMLInputElement>();
const roleOptions = computed<Record<WalletAsset["role"], string>>(() => ({
  ATTACHMENT: tr("普通附件"),
  CARD_FACE: tr("卡面"),
  FRONT: tr("正面"),
  BACK: tr("背面"),
  INLINE_IMAGE: tr("笔记图片"),
}));
const roleIcon = computed<EditorIconName>(() => {
  if (role.value === "CARD_FACE") return "card-face";
  if (role.value === "FRONT" || role.value === "BACK" || role.value === "INLINE_IMAGE") return "project-image";
  return "field-note";
});
function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}
let controller: AbortController | undefined;
onBeforeUnmount(() => controller?.abort());
async function upload() {
  const selected = file.value, providerId = props.owner?.providerRefs[0]?.providerId || "local";
  if (!selected || !props.owner || busy.value) return;
  if (selected.size > PREVIEW_MAX_BYTES) { error.value = tr("附件最大为 64 MiB。"); return; }
  if (role.value === "CARD_FACE" && !/^image\/(png|jpeg|webp|gif)$/.test(selected.type)) { error.value = tr("卡面请选择 PNG、JPEG、WebP 或 GIF 图片。"); return; }
  if (!window.confirm(tr("文件将立即添加为当前项目的独立附件。取消后续编辑不会删除它，可在附件管理中移除。继续上传？"))) return;
  const request = controller = new AbortController(); const check = () => { if (request.signal.aborted) throw new DOMException("上传已取消。", "AbortError"); };
  busy.value = true; error.value = ""; notice.value = ""; let transferId: string | undefined; let committed = false; let bytes: Uint8Array | undefined;
  try {
    bytes = new Uint8Array(await selected.arrayBuffer()); check();
    if (role.value === "CARD_FACE" && cardFaceImageType(bytes) !== selected.type) {
      throw new Error(tr("卡面请选择 PNG、JPEG、WebP 或 GIF 图片。"));
    }
    const asset: WalletAsset = { name: `wallet-${crypto.randomUUID()}`, displayName: selected.name, mimeType: selected.type || "application/octet-stream", role: role.value, size: bytes.length, sha256: await attachmentSha256(bytes) }; check();
    const operationId = crypto.randomUUID();
    const start = await vaultClient.beginProviderAttachmentUpload(providerId, props.owner.id, { fileName: asset.name, mediaType: asset.mimeType, sizeBytes: asset.size, sha256: asset.sha256, replaceExisting: false, operationId }); transferId = start.transferId; check();
    if (start.nextOffset !== 0 || !Number.isSafeInteger(start.maxChunkBytes) || start.maxChunkBytes < 1 || start.maxChunkBytes > 256 * 1024) throw new Error(tr("上传会话无效，未修改副本。"));
    for (let offset = 0; offset < bytes.length;) {
      const chunk = bytes.slice(offset, offset + start.maxChunkBytes);
      const result = await vaultClient.sendProviderAttachmentChunk(providerId, transferId, offset, chunk); chunk.fill(0); check();
      if (result.nextOffset <= offset || result.nextOffset !== Math.min(offset + start.maxChunkBytes, bytes.length)) throw new Error(tr("上传分段校验失败。"));
      offset = result.nextOffset;
    }
    await vaultClient.finishProviderAttachmentUpload(providerId, props.owner.id, transferId, operationId); committed = true; check();
    const verified = await readVerifiedAttachment(vaultClient, providerId, props.owner.id, asset.name, asset, request.signal); verified.bytes.fill(0); check();
    emit("added", asset); file.value = undefined; if (fileInput.value) fileInput.value.value = "";
    notice.value = tr("附件已上传并校验。请保存整个项目以提交副本引用。");
  } catch (cause) { if (!request.signal.aborted) error.value = `${cause instanceof Error ? cause.message : tr("附件上传失败。")} ${committed ? tr("文件已上传但未加入副本，请在附件管理核对。") : tr("副本未改变。")}`; }
  finally { bytes?.fill(0); if (transferId && !committed) await vaultClient.abortProviderAttachmentUpload(providerId, transferId).catch(() => undefined); busy.value = false; }
}
</script>
<template>
  <div class="wallet-asset-editor">
    <div v-if="!owner?.providerRefs.length" class="wallet-asset-callout">
      <EditorIconTile tone="neutral" size="32px" icon-size="18px" radius="10px">
        <EditorIcon name="ui-info" />
      </EditorIconTile>
      <p>{{ tr('先保存项目到支持附件的密码源，再重新编辑以添加副本附件。文件和副本引用不会凭空创建。') }}</p>
    </div>

    <div v-else class="wallet-asset-panel">
      <div class="editor-connected-fields wallet-asset-stack">
        <m3e-form-field
          v-field-label
          variant="filled"
          hide-required-marker
          hide-subscript="always"
          class="editor-connected-item is-first wallet-asset-role"
        >
          <label slot="label">{{ tr('副本附件用途') }}</label>
          <component :is="materialSelectTag" :disabled="busy" @input="role = ($event.target as any).value">
            <component
              :is="materialOptionTag"
              v-for="(label, value) in roleOptions"
              :key="value"
              :value="value"
              :selected.prop="role === value"
            >
              {{ label }}
            </component>
          </component>
        </m3e-form-field>

        <label class="wallet-file-picker" :class="{ 'is-selected': Boolean(file), 'is-disabled': busy }">
          <EditorIconTile
            class="wallet-file-badge"
            :tone="file ? 'secondary' : 'neutral'"
            size="34px"
            icon-size="18px"
            radius="10px"
          >
            <EditorIcon :name="roleIcon" />
          </EditorIconTile>
          <span class="wallet-file-copy">
            <span class="wallet-file-label">{{ tr('选择副本附件') }}</span>
            <span v-if="file" class="wallet-file-meta">{{ file.name }} · {{ formatSize(file.size) }}</span>
          </span>
          <EditorIcon class="wallet-file-trailing" :name="file ? 'ui-check' : 'ui-plus'" />
          <input
            ref="fileInput"
            type="file"
            :aria-label="tr('选择副本附件')"
            :disabled="busy"
            @change="file = ($event.target as HTMLInputElement).files?.[0]"
          />
        </label>
      </div>

      <div class="wallet-asset-actions">
        <m3e-button
          type="button"
          variant="tonal"
          class="wallet-asset-upload"
          :disabled="busy || !file"
          @click="upload"
        >
          <m3e-icon slot="icon" name="upload_file" aria-hidden="true" />
          {{ busy ? tr('正在上传并校验…') : tr('上传副本附件') }}
        </m3e-button>
        <m3e-button
          v-if="busy"
          type="button"
          variant="text"
          class="wallet-asset-cancel"
          @click="controller?.abort()"
        >
          {{ tr('取消上传') }}
        </m3e-button>
      </div>
    </div>

    <p v-if="notice" role="status" class="wallet-asset-status wallet-asset-status--notice">
      <EditorIcon class="wallet-asset-status-icon" name="ui-check" />
      <span>{{ notice }}</span>
    </p>
    <p v-if="error" role="alert" class="form-error wallet-asset-status wallet-asset-status--error">
      <EditorIcon class="wallet-asset-status-icon" name="ui-info" />
      <span>{{ error }}</span>
    </p>
  </div>
</template>
<style scoped>
.wallet-asset-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  min-width: 0;
  max-width: 100%;
}

.wallet-asset-callout {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  min-width: 0;
  padding: 12px 14px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container, var(--app-surface));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent);
}

.wallet-asset-callout p {
  margin: 0;
  min-width: 0;
  font-size: 0.84rem;
  line-height: 1.5;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}

.wallet-asset-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  min-width: 0;
  padding: 12px;
  border-radius: 22px;
  background: var(--md-sys-color-surface-container, var(--app-surface));
  box-sizing: border-box;
}

.wallet-asset-stack {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 3px;
  min-width: 0;
}

.wallet-asset-role {
  min-width: 0;
  max-width: 100%;
  --m3e-form-field-container-shape: 22px 22px 6px 6px;
}

.wallet-file-picker {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 54px;
  padding: 10px 14px;
  border-radius: 6px 6px 22px 22px;
  background: var(--editor-field-surface, var(--md-sys-color-surface-container-lowest, var(--app-surface)));
  color: var(--md-sys-color-on-surface, var(--app-text));
  cursor: pointer;
  transition:
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    border-radius 220ms cubic-bezier(0.32, 0.72, 0, 1);
}

.wallet-file-picker:not(.is-disabled):hover {
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  border-radius: 14px;
}

.wallet-file-picker.is-selected {
  background: color-mix(
    in srgb,
    var(--md-sys-color-secondary-container, var(--app-selected)) 52%,
    var(--editor-field-surface, var(--md-sys-color-surface-container-lowest, var(--app-surface)))
  );
  border-radius: 14px;
}

.wallet-file-picker:has(input:focus-visible) {
  outline: 2px solid var(--md-sys-color-primary, var(--app-primary));
  outline-offset: -2px;
  border-radius: 14px;
}

.wallet-file-picker.is-disabled {
  cursor: default;
  opacity: 0.65;
}

.wallet-file-picker input {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.wallet-file-picker.is-disabled input {
  cursor: default;
  pointer-events: none;
}

.wallet-file-copy {
  display: grid;
  gap: 2px;
  flex: 1 1 auto;
  min-width: 0;
}

.wallet-file-label {
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.wallet-file-meta {
  font-size: 0.78rem;
  line-height: 1.35;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}

.wallet-file-trailing {
  flex: 0 0 auto;
  --editor-icon-size: 18px;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  transition: color 160ms cubic-bezier(0.2, 0.7, 0.2, 1);
}

.wallet-file-picker.is-selected .wallet-file-trailing,
.wallet-file-picker:not(.is-disabled):hover .wallet-file-trailing {
  color: var(--md-sys-color-primary, var(--app-primary));
}

.wallet-asset-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.wallet-asset-upload,
.wallet-asset-cancel {
  max-width: 100%;
  white-space: normal;
}

.wallet-asset-status {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  margin: 0;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 14px;
  font-size: 0.84rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.wallet-asset-status-icon {
  --editor-icon-size: 18px;
  margin-top: 1px;
  color: currentColor;
}

.wallet-asset-status--notice {
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
}

.wallet-asset-status--error {
  background: var(--md-sys-color-error-container, color-mix(in srgb, var(--md-sys-color-error, #b3261e) 14%, transparent));
  color: var(--md-sys-color-on-error-container, var(--md-sys-color-error, #b3261e));
}

@media (max-width: 420px) {
  .wallet-asset-panel {
    padding: 10px;
  }
  .wallet-file-picker {
    gap: 10px;
    padding: 10px 12px;
  }
  .wallet-asset-callout,
  .wallet-asset-status {
    padding: 8px 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .wallet-file-picker,
  .wallet-file-trailing {
    transition: none;
  }
}

@media (forced-colors: active) {
  .wallet-asset-callout,
  .wallet-asset-panel,
  .wallet-file-picker,
  .wallet-asset-status {
    box-shadow: none;
    border: 1px solid CanvasText;
  }
  .wallet-file-picker.is-selected {
    outline: 2px solid Highlight;
  }
}
</style>
