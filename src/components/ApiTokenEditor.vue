<script setup lang="ts">
import { computed, nextTick, reactive, ref, toRaw } from "vue";
import { useDraftClose } from "../manager/draft-close";
import DiscardChangesDialog from "./DiscardChangesDialog.vue";
import EditorContentSection from "./EditorContentSection.vue";
import EditorStorageBar from "./EditorStorageBar.vue";
import EditorHeaderTypeMenu, { type HeaderTypeOption } from "./EditorHeaderTypeMenu.vue";
import { CREDENTIAL_CREATE_TYPES, credentialCreateOptions, type ApiTokenDraft, type CredentialCreateType } from "../manager/editor-types";
import { tr } from "../i18n";
import type { ApiTokenItem, ProviderAccount, VaultItem } from "../core/model";
import { apiTokenValidationError, serializeApiTokenMetadata, serializeApiTokenPayload } from "../core/api-token";

const props = defineProps<{ item?: ApiTokenItem; initialDraft?: ApiTokenDraft; inheritedChanges?: boolean; providers: ProviderAccount[]; saveItem: (item: VaultItem) => Promise<void> }>();
const emit = defineEmits<{ cancel: []; switchType: [type: CredentialCreateType, draft: ApiTokenDraft, changed: boolean] }>();
const providers = computed(() => props.providers.filter((provider) => provider.enabled && ["local", "mdbx2"].includes(provider.kind)));
const defaultProvider = providers.value.find((provider) => provider.isDefaultSaveTarget) || providers.value.find((provider) => provider.kind === "local") || providers.value[0];
const fields = reactive<ApiTokenDraft>({
  title: props.item?.title || "",
  provider: props.item?.provider || "",
  apiBase: props.item?.apiBase || "",
  token: props.item?.token || "",
  notes: props.item?.notes || "",
  favorite: props.item?.favorite || false,
  customFields: (props.item?.customFields || []).map((field) => ({ ...field })) as ApiTokenItem["customFields"],
  providerId: props.item?.providerRefs[0]?.providerId || defaultProvider?.id || "",
});
if (!props.item && props.initialDraft) {
  Object.assign(fields, structuredClone(toRaw(props.initialDraft)));
  if (!providers.value.some((provider) => provider.id === fields.providerId)) fields.providerId = defaultProvider?.id || "";
}

const typeIcons: Record<CredentialCreateType, string> = {
  PASSWORD: "login-password",
  API_KEY: "api-key",
  WIFI: "wifi-signal",
  SSH_KEY: "ssh-terminal",
  BARCODE: "qr-matrix",
  "api-token": "api-token",
  GPG_KEY: "gpg-seal",
};
const headerTypeOptions = computed<HeaderTypeOption[]>(() =>
  props.item
    ? [{ value: "api-token", label: tr("API 令牌"), icon: "api-token" }]
    : credentialCreateOptions().map((option) => ({ value: option.value, label: option.label, icon: typeIcons[option.value] }))
);

function switchType(value: string) {
  const type = value as CredentialCreateType;
  if (!props.item && !saving.value && type !== "api-token" && CREDENTIAL_CREATE_TYPES.includes(type)) {
    emit("switchType", type, structuredClone(toRaw(fields)), draftClose.needsConfirmation());
  }
}

const reveal = ref(false);
const error = ref("");
const saving = ref(false);
const customAdded = ref(false);
const customDialogOpen = ref(false);
const showCustomFields = computed(() => fields.customFields.length > 0 || customAdded.value || customDialogOpen.value);

async function openCustomFields() {
  customAdded.value = true;
  if (!fields.customFields.length) addField();
  await nextTick();
  customDialogOpen.value = true;
}

function addField() {
  // New fields take the next unused negative ID, as serializeApiTokenMetadata does. Existing IDs
  // may be 64-bit strings, so compare them as text instead of with Math.min.
  const used = new Set(fields.customFields.map((field) => String(field.id)));
  let id = -1;
  while (used.has(String(id))) id--;
  fields.customFields.push({ id, name: "", value: "", protected: true });
}

async function submit() {
  if (saving.value) return;
  error.value = "";
  const now = new Date().toISOString();
  const item: ApiTokenItem = {
    ...props.item,
    id: props.item?.id || crypto.randomUUID(),
    kind: "api-token",
    title: fields.title.trim(),
    provider: fields.provider.trim(),
    apiBase: fields.apiBase.trim(),
    token: fields.token,
    notes: fields.notes,
    favorite: fields.favorite,
    customFields: fields.customFields.map((field) => ({ ...field, name: field.name.trim() })).filter((field) => field.name || field.value),
    createdAt: props.item?.createdAt || now,
    updatedAt: now,
    providerRefs: props.item?.providerRefs || (providers.value.find((provider) => provider.id === fields.providerId)?.kind === "mdbx2" ? [{ providerId: fields.providerId }] : []),
  };
  const invalid = apiTokenValidationError(item);
  if (invalid) {
    error.value = tr(invalid);
    return;
  }
  if (!props.item && !providers.value.some((provider) => provider.id === fields.providerId)) {
    error.value = tr("请选择可用的密码源。");
    return;
  }
  saving.value = true;
  try {
    item.apiTokenPayload = serializeApiTokenPayload(item);
    item.apiTokenMetadata = serializeApiTokenMetadata(item);
    await props.saveItem(item);
  } catch (failure) {
    error.value = failure instanceof Error ? tr(failure.message) : tr("保存失败，请重试。");
  } finally {
    saving.value = false;
  }
}

const draftClose = useDraftClose(() => fields, () => true, () => saving.value, () => emit("cancel"), () => Boolean(props.inheritedChanges));
</script>

<template>
  <m3e-dialog v-material-dialog open class="material-dialog material-editor-dialog workspace-sheet" :disableClose.prop="saving" :dismissible="!saving" :close-label="tr('关闭')" @closing.self="draftClose.closing" @closed.self="emit('cancel')">
    <div slot="header" class="editor-dialog-heading editor-dialog-heading--desktop">
      <h2 id="api-token-editor-title">{{ item ? tr('编辑 API 令牌') : tr('添加 API 令牌') }}</h2>
      <div class="editor-header-controls">
        <EditorHeaderTypeMenu value="api-token" :options="headerTypeOptions" :control-label="tr('项目类型')" :disabled="Boolean(item) || saving" @select="switchType" />
        <m3e-icon-button class="editor-favorite-btn" :class="{ 'is-favorite': fields.favorite }" type="button" toggle :selected.prop="fields.favorite" :disabled="saving" :aria-label="fields.favorite ? tr('取消收藏') : tr('收藏并优先显示')" @beforeinput.prevent @click="fields.favorite = !fields.favorite">
          <m3e-icon name="favorite" />
        </m3e-icon-button>
      </div>
    </div>
    <form id="api-token-form" class="material-editor-form editor-form editor-with-actions" @submit.prevent="submit">
      <div class="editor-fields structured-editor">
        <div class="desktop-editor-flow">
          <EditorStorageBar
            v-model="fields.providerId"
            :providers="providers"
            :disabled="Boolean(item) || saving"
            :hint="tr('与 Android 同步请选择 MDBX2 密码源。API 密钥不会参与网站自动填充。')"
          />

          <div class="editor-eyebrow">{{ tr('密钥信息') }}</div>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-pill-field">
            <label slot="label">{{ tr('名称 *') }}</label>
            <input v-model="fields.title" autofocus autocomplete="off" :placeholder="tr('例如：GitHub 工作密钥')" maxlength="256" />
          </m3e-form-field>

          <div class="editor-connected-fields">
            <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-first">
              <m3e-icon slot="prefix" name="key" aria-hidden="true" />
              <label slot="label">{{ tr('API 密钥 *') }}</label>
              <input v-model="fields.token" :aria-label="tr('API 密钥 *')" :type="reveal ? 'text' : 'password'" autocomplete="new-password" spellcheck="false" />
              <m3e-icon-button slot="suffix" type="button" toggle :selected.prop="reveal" :aria-label="reveal ? tr('隐藏') : tr('显示')" @beforeinput.prevent @click="reveal = !reveal">
                <m3e-icon :name="reveal ? 'visibility_off' : 'visibility'" />
              </m3e-icon-button>
            </m3e-form-field>
            <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item">
              <m3e-icon slot="prefix" name="business" aria-hidden="true" />
              <label slot="label">{{ tr('服务商 *') }}</label>
              <input v-model="fields.provider" list="api-token-providers" autocomplete="off" placeholder="GitHub, GitLab, OpenAI…" maxlength="128" />
              <datalist id="api-token-providers"><option value="github" /><option value="gitlab" /><option value="openai" /><option value="anthropic" /><option value="cloudflare" /></datalist>
            </m3e-form-field>
            <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item">
              <m3e-icon slot="prefix" name="language" aria-hidden="true" />
              <label slot="label">{{ tr('API 地址（可选）') }}</label>
              <input v-model="fields.apiBase" autocomplete="off" spellcheck="false" placeholder="https://api.example.com/" maxlength="2048" />
            </m3e-form-field>
            <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-last">
              <m3e-icon slot="prefix" name="notes" aria-hidden="true" />
              <label slot="label">{{ tr('备注') }}</label>
              <textarea v-model="fields.notes" rows="2" :placeholder="tr('记录用途、权限范围或到期提醒')" />
            </m3e-form-field>
          </div>

          <m3e-button class="editor-add-content-btn" variant="tonal" type="button" @click="openCustomFields">
            <m3e-icon slot="icon" name="add" />{{ tr('添加内容') }}
          </m3e-button>

          <div v-if="showCustomFields" class="editor-content-list editor-connected-content-list">
            <EditorContentSection
              v-model:open="customDialogOpen"
              :title="tr('自定义字段')"
              icon="field-custom"
              tone="neutral"
              :summary="fields.customFields.length ? tr('{0} 项', { 0: fields.customFields.length }) : ''"
            >
              <div class="editor-disclosure-body">
                <div v-for="(field, index) in fields.customFields" :key="field.id" class="custom-field-row">
                  <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><label slot="label">{{ tr('自定义字段 {0} 名称', { 0: index + 1 }) }}</label><input v-model="field.name" :aria-label="tr('自定义字段 {0} 名称', { 0: index + 1 })" :placeholder="tr('字段名称')" /></m3e-form-field>
                  <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><label slot="label">{{ tr('自定义字段 {0} 值', { 0: index + 1 }) }}</label><input v-model="field.value" :type="field.protected ? 'password' : 'text'" :aria-label="tr('自定义字段 {0} 值', { 0: index + 1 })" :placeholder="tr('字段值')" autocomplete="off" /></m3e-form-field>
                  <label v-choice-label class="compact-check"><m3e-checkbox :checked.prop="field.protected" @input="field.protected = ($event.target as HTMLElement & { checked: boolean }).checked" /><span>{{ tr('隐藏') }}</span></label>
                  <m3e-icon-button type="button" :aria-label="tr('删除自定义字段 {0}', { 0: index + 1 })" @click="fields.customFields.splice(index, 1)"><m3e-icon name="close" /></m3e-icon-button>
                </div>
                <m3e-button variant="text" class="editor-text-action" type="button" :disabled="fields.customFields.length >= 128" @click="addField"><m3e-icon slot="icon" name="add" />{{ tr('添加字段') }}</m3e-button>
              </div>
            </EditorContentSection>
          </div>
        </div>
      </div>
    </form>
    <footer slot="actions" end>
      <p v-if="error" class="form-error editor-footer-status" role="alert">{{ error }}</p>
      <m3e-button variant="text" type="button" :disabled="saving" @click="draftClose.request">{{ tr('取消') }}</m3e-button>
      <m3e-button form="api-token-form" variant="filled" type="submit" :disabled="saving">{{ saving ? tr('正在保存…') : tr('加密保存') }}</m3e-button>
    </footer>
    <DiscardChangesDialog v-if="draftClose.pending.value" @continue-editing="draftClose.pending.value = false" @discard="draftClose.discard" />
  </m3e-dialog>
</template>

<style scoped>
.desktop-editor-flow {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.editor-eyebrow {
  margin: 4px 0 -4px 8px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--md-sys-color-primary, var(--app-primary));
  letter-spacing: 0.01em;
}
.editor-pill-field {
  --m3e-form-field-container-shape: 24px;
}
.editor-add-content-btn {
  width: 100%;
  --m3e-button-container-height: 46px;
  --m3e-button-shape-round: 999px;
}
</style>
