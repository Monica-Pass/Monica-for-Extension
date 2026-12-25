<script setup lang="ts">
import { cardFaceImageType } from "../manager/card-face-images";
import { editCardFaceConfig, readCardFaceConfig } from '../core/card-face';
import { computed, markRaw, nextTick, reactive, ref, shallowRef, watch } from "vue";
import type { SecureCustomField, VaultItem, ProviderAccount } from "../core/model";
import { BLOCK_EDITABLE_KEYS, BASE_CONTENT_ORDER, contentRank, createContentBlock, createWalletContent, editContentBlock, editWalletContent, orderedContentTokens, putContentBlock, putWalletContent, readContentBlocks, readWalletContents, removeContentBlock, moveContentToken, withContentOrder, type ContentBlock, type ContentBlockKind, type StoredContent, type WalletContent, type WalletKind } from "../core/password-content";
import { monicaItemDataToVaultItem, vaultItemToMonicaItemData } from "../providers/monica-item-data";
import { parseLosslessJson } from "../core/lossless-json";
import VaultItemEditor from "./VaultItemEditor.vue";
import WalletAssetEditor from "./WalletAssetEditor.vue";
import AttachmentPreview from "./AttachmentPreview.vue";
import ContentOrderList from "./ContentOrderList.vue";
import EditorContentSection from "./EditorContentSection.vue";
import EditorIcon from "./EditorIcon.vue";
import EditorIconTile from "./EditorIconTile.vue";
import { resolveEditorIcon } from "../lib/editor-icons";
import { tr } from "../i18n";
import { translateRuntimeError } from "../i18n/runtime";
import type { WalletAsset } from "../core/password-content";
import { readVerifiedAttachment } from "../manager/attachment-reader";
import { vaultClient } from "../runtime/client";

const props = defineProps<{ fields: SecureCustomField[]; providers: ProviderAccount[]; providerId: string; owner?: VaultItem; projectTokens?: string[]; credentialLabels?: Record<string, string> }>();
const emit = defineEmits<{ update: [fields: SecureCustomField[]] }>();
const blocks = shallowRef<StoredContent<ContentBlock>[]>([]);
const wallets = computed(() => readWalletContents(props.fields));
const error = ref(""); const busy = ref(false); const selectedKind = ref<ContentBlockKind>("API_KEY");
const activeBlock = shallowRef<ContentBlock>(); const activeWallet = shallowRef<WalletContent>(); const walletItem = shallowRef<VaultItem>();
const blockTitle = ref(""); const blockFields = reactive<Record<string, string>>({}); const showSecrets = ref(false);
const orderOpen = ref(false);

// Labels follow the interface language; content titles and values are user data.
const labels = computed<Record<string, string>>(() => ({ TAGS: tr("标签"), AUTHENTICATOR: tr("验证码与 Passkey"), PAYMENT: tr("银行卡与支付"), CONTACT: tr("证件与个人信息"), ADDRESS: tr("地址"), NOTES: tr("笔记与恢复备注"), CUSTOM_FIELDS: tr("自定义字段"), ATTACHMENTS: tr("附件"), API_KEY: "API Key", API_TOKEN: "API Token", SSH_KEY: tr("SSH 密钥"), GPG_KEY: tr("GPG 密钥"), QR_CODE: tr("二维码"), key: "Key", url: tr("服务地址"), provider: tr("服务商"), api_base: tr("API 地址"), token: "Token", notes: tr("备注"), algorithm: tr("算法"), keySize: tr("密钥位数"), format: tr("格式"), publicKeyOpenSsh: tr("OpenSSH 公钥"), privateKeyOpenSsh: tr("OpenSSH 私钥"), fingerprintSha256: tr("SHA-256 指纹"), comment: tr("注释"), publicKey: tr("公钥"), privateKey: tr("私钥"), fingerprint: tr("指纹"), userId: tr("用户身份"), content: tr("二维码内容"), mode: tr("二维码模式"), templateVersion: tr("模板版本") }));
const failure = (cause: unknown) => translateRuntimeError(cause instanceof Error ? cause.message : String(cause));
const tokens = computed(() => props.projectTokens ?? orderedContentTokens(props.fields));
const unknownTokens = computed(() => tokens.value.filter(token => !BASE_CONTENT_ORDER.includes(token) && !token.startsWith("BLOCK:") && !props.credentialLabels?.[token]));
const hasContent = computed(() => blocks.value.length > 0 || wallets.value.length > 0 || unknownTokens.value.length > 0 || Boolean(error.value && !activeBlock.value));
const walletKinds: WalletKind[] = ["BANK_CARD", "DOCUMENT", "ADDRESS", "NOTE"];
const walletLabels = computed<Record<WalletKind, string>>(() => ({ BANK_CARD: tr("银行卡副本"), DOCUMENT: tr("证件副本"), ADDRESS: tr("地址副本"), NOTE: tr("完整笔记副本") }));
const icons: Record<string, string> = { API_KEY: 'api-key', API_TOKEN: 'api-token', SSH_KEY: 'ssh-terminal', GPG_KEY: 'gpg-seal', QR_CODE: 'qr-matrix', BANK_CARD: 'copy-card', DOCUMENT: 'copy-id', ADDRESS: 'copy-address', NOTE: 'copy-note' };
const blockFieldKeys = computed(() => Object.keys(blockFields));
const isSecretBlockKey = (key: string) => /^(key|token|privateKey|privateKeyOpenSsh|content)$/.test(key);
const isMonospaceBlockKey = (key: string) => /^(key|token|privateKey|privateKeyOpenSsh|publicKey|publicKeyOpenSsh|fingerprint|fingerprintSha256|content|url|api_base)$/.test(key);

let generation = 0;
watch(() => props.fields, async fields => { const current = ++generation; const result = await readContentBlocks(fields); if (generation === current) blocks.value = markRaw(result); }, { deep: true, immediate: true });
function tokenLabel(token: string) { return props.credentialLabels?.[token] || labels.value[token] || blocks.value.find(block => block.token === token)?.value?.title || labels.value[blocks.value.find(block => block.token === token)?.value?.kind || ""] || token; }
function reorder(token: string, target: string, after: boolean) { try {
  if (token === target || !tokens.value.includes(token) || !tokens.value.includes(target)) return;
  const source = props.projectTokens ? withContentOrder(props.fields, tokens.value) : props.fields;
  const fields = moveContentToken(source, token, target, after); if (fields !== source) emit("update", fields);
} catch (cause) { error.value = failure(cause); } }
function openBlock(block = createContentBlock(selectedKind.value)) { activeBlock.value = markRaw(block); blockTitle.value = block.title; for (const key of Object.keys(blockFields)) delete blockFields[key]; for (const key of BLOCK_EDITABLE_KEYS[block.kind]) blockFields[key] = typeof block.data[key] === "string" ? block.data[key] as string : ""; if (block.kind === "QR_CODE") { blockFields.mode = String(block.data.mode || "literal"); blockFields.templateVersion = String(block.data.templateVersion || "1"); } showSecrets.value = false; error.value = ""; }
async function saveBlock() { if (!activeBlock.value || busy.value) return; busy.value = true; try { const patch = Object.fromEntries(Object.entries(blockFields).filter(([key, value]) => value !== (activeBlock.value!.data[key] ?? ""))); emit("update", await putContentBlock(props.fields, editContentBlock(activeBlock.value, blockTitle.value, patch))); activeBlock.value = undefined; } catch (cause) { error.value = failure(cause); } finally { busy.value = false; } }
async function removeBlock(token: string) { if (!window.confirm(tr("删除这个内容块？只有保存整个项目后才会写入数据库。"))) return; try { emit("update", await removeContentBlock(props.fields, token)); } catch (cause) { error.value = failure(cause); } }
function openWallet(wallet: WalletContent) {
  try { const type = ({ BANK_CARD: "BANK_CARD", DOCUMENT: "DOCUMENT", ADDRESS: "BILLING_ADDRESS", NOTE: "NOTE" } as const)[wallet.kind];
    const now = new Date().toISOString(); const item = monicaItemDataToVaultItem(type, wallet.data, { id: wallet.id, title: wallet.title, notes: wallet.notes, favorite: wallet.favorite, createdAt: now, updatedAt: now, providerRefs: props.providerId ? [{ providerId: props.providerId }] : [] });
    if (!item) throw new Error(tr("副本字段暂不能编辑。")); activeWallet.value = markRaw(wallet); walletItem.value = item; error.value = "";
  } catch (cause) { error.value = failure(cause); }
}
function newWallet(kind: WalletKind) { const existing = wallets.value.find(wallet => wallet.value?.kind === kind); if (existing?.value) return openWallet(existing.value); if (wallets.value.some(wallet => wallet.originalFields.some(field => field.name.endsWith("." + kind.toLowerCase())))) { error.value = tr("已有未知或损坏副本，不能覆盖。"); return; } openWallet(createWalletContent(kind, "", {})); }
async function saveWallet(item: VaultItem) {
  if (!activeWallet.value) return;
  if ('cardFace' in item && item.cardFace?.imageAttachmentName && item.cardFace.imageAttachmentName !== (walletItem.value && 'cardFace' in walletItem.value ? walletItem.value.cardFace?.imageAttachmentName : undefined)) {
    const asset = activeWallet.value.assets.find(asset => asset.name === item.cardFace!.imageAttachmentName);
    const providerId = props.owner?.providerRefs[0]?.providerId || "local";
    if (!asset || !props.owner) throw new Error(tr("请先为此副本上传卡面附件，再选择其名称。原副本未修改。"));
    const checked = await readVerifiedAttachment(vaultClient, providerId, props.owner.id, asset.name, asset);
    const imageType = cardFaceImageType(checked.bytes);
    checked.bytes.fill(0);
    if (!imageType) throw new Error(tr("卡面附件必须是可安全显示的图片。"));
  }
  const raw = vaultItemToMonicaItemData(item, JSON.stringify(activeWallet.value.data), walletItem.value); if (!raw) throw new Error(tr("不支持的副本类型。"));
  const wallet = editWalletContent(activeWallet.value, { title: item.title, notes: item.notes, favorite: item.favorite, data: parseLosslessJson(raw) as Record<string, unknown> }); emit("update", putWalletContent(props.fields, wallet)); activeWallet.value = undefined; walletItem.value = undefined;
}
function addAsset(wallet: WalletContent, asset: WalletAsset) {
  try {
    const current = readWalletContents(props.fields).find(entry => entry.value?.id === wallet.id)?.value;
    if (!current) throw(new Error(tr("副本已变化；附件仍在附件管理中，未覆盖草稿。")));
    const data = asset.role === 'CARD_FACE' ? { ...current.data,
      cardFace: editCardFaceConfig(readCardFaceConfig(current.data.cardFace), { imageAttachmentName: asset.name, autoMatch: false })
    } : current.data;
    emit('update', putWalletContent(props.fields, editWalletContent(current, { data, assets: [...current.raw.assets as WalletAsset[], asset] })));
  } catch (cause) { error.value = failure(cause); }
}
async function chooseBlock(kind: ContentBlockKind) { await nextTick(); selectedKind.value = kind; openBlock(); }
async function chooseWallet(kind: WalletKind) { await nextTick(); newWallet(kind); }
function openOrder() { orderOpen.value = true; }
function containKey(event: KeyboardEvent) {
  event.stopPropagation();
  if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.isComposing) event.preventDefault();
}

defineExpose({
  chooseBlock,
  chooseWallet,
  openOrder,
  hasContent,
  blockKinds: Object.keys(BLOCK_EDITABLE_KEYS) as ContentBlockKind[],
  walletKinds,
  labels,
  walletLabels,
  icons,
});
</script>

<template>
  <p v-if="error && !activeBlock" role="alert" class="form-error" style="order:-1">{{ error }}</p>
  <EditorContentSection v-for="block in blocks" :key="block.token" :style="{order:contentRank(fields,block.token)}"
    :title="block.value ? block.value.title || labels[block.value.kind] : tr('不可编辑内容')" :icon="icons[block.value?.kind || ''] || 'ui-info'" tone="tertiary"
    :summary="block.value ? labels[block.value.kind] + ' · ' + tr('内容默认隐藏') : translateRuntimeError(block.reason ?? '')" :disabled="!block.value" @activate="block.value && openBlock(block.value)">
    <template v-if="block.value" #actions><m3e-icon-button type="button" :aria-label="tr('删除内容')" @click="removeBlock(block.token)"><m3e-icon name="delete" /></m3e-icon-button></template>
  </EditorContentSection>
  <EditorContentSection v-for="wallet in wallets" :key="wallet.token" :style="{order:Math.max(0,contentRank(fields,wallet.token))}"
    :title="wallet.value ? wallet.value.title || walletLabels[wallet.value.kind] : tr('不可编辑副本')" :icon="icons[wallet.value?.kind || ''] || 'ui-info'" tone="secondary"
    :summary="wallet.value ? walletLabels[wallet.value.kind] : translateRuntimeError(wallet.reason ?? '')" :disabled="!wallet.value">
    <template v-if="wallet.value">
      <m3e-button variant="tonal" type="button" @click="openWallet(wallet.value)">{{ tr('编辑完整副本') }}</m3e-button>
      <template v-if="owner"><AttachmentPreview v-for="asset in wallet.value.assets" :key="asset.name" :owner="owner" :name="asset.name" :expected="asset" :label="asset.displayName"/></template>
      <h3>{{ tr('添加副本附件或卡面') }}</h3><WalletAssetEditor :owner="owner" @added="addAsset(wallet.value!, $event)"/>
    </template>
  </EditorContentSection>
  <EditorContentSection v-for="token in unknownTokens" :key="token" :style="{order:contentRank(fields,token)}" :title="tr('未知内容')" icon="ui-info" tone="neutral" :summary="token" disabled />
  <m3e-dialog v-if="orderOpen" v-material-dialog open dismissible class="material-dialog material-editor-dialog editor-content-dialog" :close-label="tr('返回')" @keydown="containKey" @closed.self="orderOpen = false">
    <div slot="header" class="editor-dialog-heading">
      <EditorIconTile class="dialog-header-badge" tone="primary" size="38px" icon-size="21px" radius="12px">
        <EditorIcon name="sort-order" />
      </EditorIconTile>
      <h2>{{ tr('内容顺序') }}</h2>
    </div>
    <div class="editor-fields structured-editor editor-content-fields">
      <ContentOrderList :tokens="tokens" :label="tokenLabel" @move="reorder" />
    </div>
    <footer slot="actions" end><m3e-button type="button" variant="filled" @click="orderOpen = false">{{ tr('完成') }}</m3e-button></footer>
  </m3e-dialog>
  <m3e-dialog v-if="activeBlock" v-material-dialog open dismissible class="material-dialog material-editor-dialog editor-content-dialog" :close-label="tr('取消内容编辑')" @keydown="containKey" @closed.self="activeBlock=undefined">
    <div slot="header" class="editor-dialog-heading">
      <EditorIconTile class="dialog-header-badge" tone="tertiary" size="38px" icon-size="21px" radius="12px">
        <EditorIcon :name="resolveEditorIcon(icons[activeBlock.kind])" />
      </EditorIconTile>
      <h2>{{ labels[activeBlock.kind] }}</h2>
    </div>
    <div class="editor-fields structured-editor editor-content-fields block-editor-flow">
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-pill-field block-title-field">
        <label slot="label">{{ tr('内容名称') }}</label>
        <input v-model="blockTitle" autocomplete="off" />
      </m3e-form-field>

      <div class="block-secret-bar">
        <m3e-button
          type="button"
          class="block-secret-toggle"
          :variant="showSecrets ? 'tonal' : 'outlined'"
          :aria-pressed="showSecrets"
          @click="showSecrets = !showSecrets"
        >
          <m3e-icon slot="icon" :name="showSecrets ? 'visibility_off' : 'visibility'" aria-hidden="true" />
          {{ showSecrets ? tr('隐藏敏感内容') : tr('显示敏感内容') }}
        </m3e-button>
      </div>

      <div class="editor-connected-fields block-fields-stack">
        <m3e-form-field
          v-for="(key, index) in blockFieldKeys"
          :key="key"
          v-field-label
          variant="filled"
          hide-required-marker
          hide-subscript="always"
          class="field editor-connected-item block-field-item"
          :class="{
            'is-first': index === 0 && blockFieldKeys.length > 1,
            'is-last': index === blockFieldKeys.length - 1 && blockFieldKeys.length > 1,
            'is-only': blockFieldKeys.length === 1,
          }"
        >
          <label slot="label">{{ labels[key] || key }}</label>
          <textarea
            v-model="blockFields[key]"
            :class="{
              'concealed-secret': !showSecrets && isSecretBlockKey(key),
              'block-mono-input': isMonospaceBlockKey(key),
            }"
            :aria-label="labels[key] || key"
            rows="3"
            autocomplete="off"
            spellcheck="false"
          />
        </m3e-form-field>
      </div>

      <div v-if="activeBlock.kind === 'QR_CODE'" class="block-hint-banner">
        <EditorIcon class="block-hint-icon" name="ui-info" />
        <p class="editor-hint">{{ tr('literal 为普通内容；template 与版本 1 使用 %ACCOUNT%、%PASSWORD% 等字段占位符，查看时临时展开。') }}</p>
      </div>
    </div>
    <footer slot="actions" end>
      <p v-if="error" role="alert" class="form-error editor-footer-status block-error-banner">
        <EditorIcon class="block-error-icon" name="ui-info" />
        <span>{{ error }}</span>
      </p>
      <m3e-button type="button" variant="text" @click="activeBlock = undefined">{{ tr('取消') }}</m3e-button>
      <m3e-button type="button" variant="filled" :disabled="busy" @click="saveBlock">{{ tr('保存内容草稿') }}</m3e-button>
    </footer>
  </m3e-dialog>
  <VaultItemEditor v-if="activeWallet && walletItem" :key="activeWallet.id" nested :attachment-owner="owner" :item="walletItem" :initial-kind="walletItem.kind as any" :providers="providers" :save-item="saveWallet" @cancel="activeWallet=undefined;walletItem=undefined" />
</template>

<style scoped>
.block-editor-flow {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
  padding-bottom: 4px;
}

.block-title-field,
.block-fields-stack,
.block-field-item {
  min-width: 0;
  max-width: 100%;
}

.block-title-field {
  --m3e-form-field-container-shape: 24px;
}

.block-secret-bar {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.block-secret-toggle {
  max-width: 100%;
  white-space: normal;
  --m3e-button-container-height: 38px;
  --m3e-button-shape-round: 999px;
}

.block-fields-stack {
  display: grid;
  gap: 3px;
}

.block-field-item {
  --m3e-form-field-container-shape: 6px;
}

.block-field-item.is-first {
  --m3e-form-field-container-shape: 22px 22px 6px 6px;
}

.block-field-item.is-last {
  --m3e-form-field-container-shape: 6px 6px 22px 22px;
}

.block-field-item.is-only {
  --m3e-form-field-container-shape: 22px;
}

.block-mono-input {
  font-family: ui-monospace, 'Cascadia Mono', 'Segoe UI Mono', Consolas, monospace;
  font-size: 0.875rem;
  line-height: 1.5;
}

.block-hint-banner {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  min-width: 0;
  padding: 10px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container, var(--app-surface));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent);
}

.block-hint-icon {
  --editor-icon-size: 18px;
  margin-top: 2px;
  color: var(--md-sys-color-primary, var(--app-primary));
}

.block-hint-banner .editor-hint {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}

.block-error-banner {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  min-width: 0;
  box-sizing: border-box;
  padding: 10px 14px;
  border-radius: 14px;
  text-align: start;
  font-size: 0.84rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
  background: var(--md-sys-color-error-container, color-mix(in srgb, var(--md-sys-color-error, #b3261e) 14%, transparent));
  color: var(--md-sys-color-on-error-container, var(--md-sys-color-error, #b3261e));
}

.block-error-icon {
  --editor-icon-size: 18px;
  margin-top: 1px;
  color: currentColor;
}

@media (max-width: 420px) {
  .block-hint-banner,
  .block-error-banner {
    padding: 8px 12px;
  }
}

@media (forced-colors: active) {
  .block-hint-banner,
  .block-error-banner {
    box-shadow: none;
    border: 1px solid CanvasText;
  }
}
</style>
