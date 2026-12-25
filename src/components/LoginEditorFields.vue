<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from "vue";
import InlinePasswordGenerator from "./InlinePasswordGenerator.vue";
import EditorStorageBar from "./EditorStorageBar.vue";
import EditorIcon from "./EditorIcon.vue";
import EditorIconTile from "./EditorIconTile.vue";
import WebsiteIcon from "./WebsiteIcon.vue";
import type { EditorIconName, EditorIconTone } from "../lib/editor-icons";
import { materialSelectTag, materialOptionTag } from "../lib/material-controls";
import { tr } from "../i18n";
import { translateRuntimeError } from "../i18n/runtime";
import type { LoginUriMatchType, ProviderAccount, SecureNoteItem, TotpItem, VaultItem } from "../core/model";
import type { LoginForm } from "../manager/login-form";
import ProjectCredentialEditor from "./ProjectCredentialEditor.vue";
import LoginAuthenticatorSetup from "./LoginAuthenticatorSetup.vue";
import EditorCodeImageAction from "./EditorCodeImageAction.vue";
import { supportsProjectMemberRemoval } from "../manager/project-removal-form";
import PasswordTags from './PasswordTags.vue';
import { parsePasswordTags } from '../core/password-tags';
import { readProjectPasswordTags, setProjectPasswordTags, projectCredentialFormGroups, startProjectCredentialGroups, projectCredentialContentTokens, updateProjectContentFields, projectCredentialRowBindingId, setProjectCredentialAuthenticator } from "../manager/project-credential-form";
import PasswordContentEditor from "./PasswordContentEditor.vue";
import EditorContentSection from "./EditorContentSection.vue";
import PasskeyBindings from "./PasskeyBindings.vue";
import CustomIconPicker from "./CustomIconPicker.vue";
import SsoAccountPicker from "./SsoAccountPicker.vue";
import WifiAdvancedFields from "./WifiAdvancedFields.vue";
import { boundNoteCandidates, boundNoteLogicalId } from "../core/bound-notes";
import { contentRank, isContentMetadata, type ContentBlockKind, type WalletKind } from "../core/password-content";
import { isCredentialMetadata } from "../core/credential-fields";
import { hasAndroidUrlRules, readAndroidUrlRules } from "../core/url-rules";
import { decodeBarcodeImage } from "../core/barcode-image";
import { scanQrImage } from "../core/code-image";
import { parseWifiQrPayload } from "../core/special-login";

type OptionalSectionKey = "TAGS" | "PAYMENT" | "CONTACT" | "ADDRESS" | "AUTHENTICATOR" | "BOUND_NOTE" | "CUSTOM_FIELDS" | "MORE_OPTIONS";

const props = defineProps<{
  form: LoginForm;
  editing: boolean;
  saving: boolean;
  owner?: VaultItem;
  providers: ProviderAccount[];
  totpItems: TotpItem[];
  items?: VaultItem[];
  sshFormatHint: string;
  nativeBitwardenSsh: boolean;
  qrDataUrl: string;
  qrError: string;
}>();
const emit = defineEmits<{ applyRaw: []; copyPayload: []; generateQr: []; clearQr: [] }>();
const barcodeMode = defineModel<"qr" | "code128">("barcodeMode", { required: true });

const form = props.form;
const linkedAuthenticator = (id?: string) => props.totpItems.find(item => item.id === id && !item.deletedAt && !item.archivedAt);
const otpUri = computed(() => form.uriRules.find(rule => rule.uri.trim())?.uri);
const imageScan = reactive({ busy: false, error: "", status: "" });
let imageScanRevision = 0;
function resetImageScan() {
  imageScanRevision++;
  imageScan.busy = false;
  imageScan.error = imageScan.status = "";
}
watch(() => [form.loginType, form.providerId, props.saving], resetImageScan, { flush: "sync" });
onBeforeUnmount(resetImageScan);

async function readWifiImage(file: File) {
  const code = await scanQrImage(file);
  if (!code) throw new Error("图片中没有识别到二维码。");
  const network = parseWifiQrPayload(code);
  if (!network) throw new Error("这不是 Wi-Fi 二维码。");
  return network;
}

async function importCodeImage(file: File) {
  const kind = form.loginType;
  if (props.saving || imageScan.busy || (kind !== "WIFI" && kind !== "BARCODE")) return;
  const fields = () => kind === "WIFI" ? [form.name, form.wifi.ssid, form.wifi.security, form.wifiPassword, form.username, form.wifi.hiddenNetwork]
    : [form.name, form.barcodeContent];
  const original = fields();
  const request = ++imageScanRevision;
  imageScan.busy = true;
  imageScan.error = imageScan.status = "";
  try {
    const parsed = kind === "WIFI" ? await readWifiImage(file) : await decodeBarcodeImage(file);
    if (request !== imageScanRevision) return;
    if (fields().some((value, index) => value !== original[index])) {
      imageScan.error = "表单已更改，请重新选择图片。";
      return;
    }
    if ("ssid" in parsed) {
      if (!form.name.trim() || form.name === form.wifi.ssid) form.name = parsed.ssid;
      form.wifi.ssid = parsed.ssid;
      form.wifi.security = parsed.security;
      form.wifi.hiddenNetwork = parsed.hiddenNetwork;
      form.wifiPassword = parsed.password;
      if (parsed.identity !== undefined) form.username = parsed.identity;
    } else {
      form.barcodeContent = parsed.text;
      if (!form.name.trim()) form.name = tr("条码");
      barcodeMode.value = parsed.mode;
    }
    emit("clearQr");
    imageScan.status = "已填入表单。";
  } catch (error) {
    if (request === imageScanRevision) imageScan.error = error instanceof Error && /^[\u3400-\u9fff]/.test(error.message)
      ? error.message : "无法识别这张图片。";
  } finally {
    if (request === imageScanRevision) imageScan.busy = false;
  }
}
const reveal = ref(false);
const revealOtp = ref(false);
const revealSsh = ref(false);
const passwordGenOpen = ref(false);
const wifiGenOpen = ref(false);
const memberReveal = reactive<Record<string, boolean>>({});
const memberGenOpen = reactive<Record<string, boolean>>({});
const expandedUriRule = ref<number | null>(null);
const appFieldsOpen = ref(false);
const iconDialogOpen = ref(false);
const contentPickerOpen = ref(false);
const addedSections = ref<Set<OptionalSectionKey>>(new Set());
const openSectionDialogs = reactive<Record<OptionalSectionKey, boolean>>({
  TAGS: false,
  PAYMENT: false,
  CONTACT: false,
  ADDRESS: false,
  AUTHENTICATOR: false,
  BOUND_NOTE: false,
  CUSTOM_FIELDS: false,
  MORE_OPTIONS: false,
});
const contentEditorRef = ref<InstanceType<typeof PasswordContentEditor>>();

watch(() => form.loginType, () => {
  reveal.value = false;
  revealOtp.value = false;
  revealSsh.value = false;
  passwordGenOpen.value = false;
  wifiGenOpen.value = false;
  for (const key of Object.keys(memberReveal)) delete memberReveal[key];
  for (const key of Object.keys(memberGenOpen)) delete memberGenOpen[key];
  expandedUriRule.value = null;
});

const projectGroups = computed(() => (form.loginType === "PASSWORD" ? projectCredentialFormGroups(form) : undefined));
const extraProjectGroups = computed(() => projectGroups.value?.filter((group) => !group.primary) ?? []);
const projectTokens = computed(() => (projectGroups.value ? projectCredentialContentTokens(form) : undefined));
const credentialLabels = computed(() =>
  Object.fromEntries(projectGroups.value?.map((group, index) => [`CREDENTIAL:${group.id}`, group.label || tr("凭据组 {0}", { 0: index + 1 })]) ?? [])
);
const canEditProject = computed(
  () => !form.providerId || props.providers.some((p) => p.id === form.providerId && ["local", "mdbx2", "monica-webdav", "bitwarden", "keepass"].includes(p.kind))
);
const canRemoveOriginal = computed(() => supportsProjectMemberRemoval(form, props.owner?.kind === "login" ? props.owner : undefined, props.providers));
const isKeePass = computed(() => props.providers.some((provider) => provider.id === form.providerId && provider.kind === "keepass"));
const projectContentError = ref("");
function updateContent(fields: LoginForm["customFields"]) {
  try {
    updateProjectContentFields(form, fields);
    projectContentError.value = "";
  } catch (cause) {
    projectContentError.value = cause instanceof Error ? cause.message : String(cause);
  }
}

const noteLinkSupported = computed(() => props.providers.some((provider) => provider.id === form.providerId && ["local", "mdbx2", "monica-webdav"].includes(provider.kind)));
const noteChoices = computed(() =>
  boundNoteCandidates(
    props.owner || { providerRefs: props.providers.find((provider) => provider.id === form.providerId)?.kind === "local" ? [] : [{ providerId: form.providerId }] },
    props.items || []
  )
);
const selectedNote = computed(() => noteChoices.value.find((note) => boundNoteLogicalId(note) === form.boundNoteEntryId));
const noteExcerpt = (note: SecureNoteItem) => {
  const text = note.content.replace(/\s+/g, " ").trim();
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
};
function noteOptionLabel(note: SecureNoteItem) {
  if (noteChoices.value.filter((candidate) => candidate.title === note.title).length < 2) return note.title;
  const excerpt = noteExcerpt(note);
  return excerpt ? `${note.title} · ${excerpt.slice(0, 56)}${excerpt.length > 56 ? "…" : ""}` : note.title;
}
function chooseNote(value: string) {
  form.boundNoteEntryId = value;
  form.boundNoteEdited = true;
}

const webLogin = computed(() => form.loginType === "PASSWORD" || form.loginType === "SSO");
const sectionEyebrow = computed(() => {
  switch (form.loginType) {
    case "WIFI":
      return tr("Wi-Fi 配置");
    case "SSH_KEY":
      return tr("SSH 密钥");
    case "GPG_KEY":
      return tr("GPG 密钥");
    case "API_KEY":
      return "API Key";
    case "BARCODE":
      return tr("条码内容");
    default:
      return tr("凭据");
  }
});
const titleFallbackIcon = computed(() => {
  switch (form.loginType) {
    case "WIFI":
      return "wifi";
    case "SSH_KEY":
      return "terminal";
    case "GPG_KEY":
    case "API_KEY":
      return "key";
    case "BARCODE":
      return "qr_code_2";
    default:
      return "image";
  }
});
const iconPreviewItem = computed(() => ({
  kind: "login" as const,
  loginType: form.loginType,
  customIconType: form.customIconType,
  customIconValue: form.customIconValue,
  uris: form.uriRules.map((rule) => rule.uri.trim()).filter(Boolean),
}));

const urlRulesReadOnly = computed(() => hasAndroidUrlRules(form.customFields) && !readAndroidUrlRules(form.customFields));
const matchTypes = computed<LoginUriMatchType[]>(() => [
  "default",
  "base-domain",
  "host",
  ...(form.uriRules.some((rule) => rule.matchType === "domain") ? (["domain"] as const) : []),
  "starts-with",
  "exact",
  "regex",
  "never",
]);
const matchLabel = (type: LoginUriMatchType) =>
  ({
    default: tr("默认"),
    "base-domain": tr("基础域名"),
    host: tr("完整主机名"),
    domain: tr("主机及子域（旧规则）"),
    "starts-with": tr("以此开头"),
    exact: tr("完全匹配"),
    regex: tr("正则表达式"),
    never: tr("从不匹配"),
  })[type];

function addUriRule() {
  if (urlRulesReadOnly.value) return;
  form.uriRules.push({ uri: "", matchType: "base-domain" });
}
function removeUriRule(index: number) {
  if (urlRulesReadOnly.value) return;
  form.uriRules.splice(index, 1);
  if (expandedUriRule.value === index) expandedUriRule.value = null;
  else if (expandedUriRule.value !== null && expandedUriRule.value > index) expandedUriRule.value--;
}
function toggleUriRuleOptions(index: number) {
  expandedUriRule.value = expandedUriRule.value === index ? null : index;
}

const appSectionVisible = computed(() => appFieldsOpen.value || Boolean(form.appName.trim() || form.appPackageName.trim()));
function toggleAppSection() {
  appFieldsOpen.value = !appSectionVisible.value;
}

const ssoProviders = ["GOOGLE", "APPLE", "MICROSOFT", "GITHUB", "FACEBOOK", "TWITTER", "WECHAT", "QQ", "WEIBO", "OTHER"];
const rank = (token: string) => projectTokens.value?.indexOf(token) ?? contentRank(form.customFields, token);
const groupStartError = ref("");
const addGroupMember = () => {
  if ((!props.editing || props.providers.some((provider) => provider.id === form.providerId && provider.kind === "bitwarden")) && form.loginType === "PASSWORD" && !form.groupMembers.length) {
    try {
      startProjectCredentialGroups(form);
      groupStartError.value = "";
    } catch (cause) {
      groupStartError.value = cause instanceof Error ? cause.message : String(cause);
    }
  } else {
    form.groupMembers.push({ id: crypto.randomUUID(), username: "", password: "" });
  }
};

const ordinaryFields = computed(() =>
  form.customFields.map((field, index) => ({ field, index })).filter(({ field }) => !isContentMetadata(field.name) && !isCredentialMetadata(field.name))
);

const supplemental = [
  {
    token: "PAYMENT" as const,
    label: "银行卡与支付",
    icon: "field-card" as EditorIconName,
    tone: "tertiary" as EditorIconTone,
    fields: [
      ["creditCardNumber", "卡号"],
      ["creditCardHolder", "持卡人"],
      ["creditCardExpiry", "有效期"],
      ["creditCardCVV", "安全码"],
    ] as const,
  },
  {
    token: "CONTACT" as const,
    label: "个人信息",
    icon: "field-contact" as EditorIconName,
    tone: "primary" as EditorIconTone,
    fields: [
      ["email", "邮箱"],
      ["phone", "电话"],
    ] as const,
  },
  {
    token: "ADDRESS" as const,
    label: "地址",
    icon: "field-address" as EditorIconName,
    tone: "secondary" as EditorIconTone,
    fields: [
      ["addressLine", "街道地址"],
      ["city", "城市"],
      ["state", "州 / 省"],
      ["zipCode", "邮编"],
      ["country", "国家"],
    ] as const,
  },
];

const projectTags = computed(() => readProjectPasswordTags(form));
const tagInput = ref('');
function commitTags() {
  const tags = parsePasswordTags(tagInput.value);
  if (tags.length) setProjectPasswordTags(form, [...new Set([...projectTags.value, ...tags])], isKeePass.value);
  tagInput.value = '';
}
function removeTag(tag: string) {
  setProjectPasswordTags(form, projectTags.value.filter(value => value !== tag), isKeePass.value);
}
function hasSectionData(key: OptionalSectionKey): boolean {
  switch (key) {
    case "TAGS": return projectTags.value.length > 0;
    case "PAYMENT":
      return Boolean(form.creditCardNumber || form.creditCardHolder || form.creditCardExpiry || form.creditCardCVV);
    case "CONTACT":
      return Boolean(form.email || form.phone);
    case "ADDRESS":
      return Boolean(form.addressLine || form.city || form.state || form.zipCode || form.country);
    case "AUTHENTICATOR":
      return Boolean(form.boundTotpItemId || form.passkeyBindings);
    case "BOUND_NOTE":
      return Boolean(form.boundNoteEntryId || (props.owner?.kind === "login" && (props.owner.boundNoteEntryId || props.owner.boundNoteId != null)));
    case "CUSTOM_FIELDS":
      return ordinaryFields.value.length > 0;
    case "MORE_OPTIONS":
      return Boolean(form.allowLockedAutofill || form.archived);
  }
}

function showSection(key: OptionalSectionKey): boolean {
  return hasSectionData(key) || addedSections.value.has(key) || openSectionDialogs[key];
}

function sectionSummary(key: OptionalSectionKey): string {
  switch (key) {
    case "TAGS": return projectTags.value.join(" · ");
    case "PAYMENT": {
      const digits = form.creditCardNumber.replace(/\D/g, "");
      if (form.creditCardHolder && digits.length >= 4) return `${form.creditCardHolder} · •••• ${digits.slice(-4)}`;
      if (digits.length >= 4) return `•••• ${digits.slice(-4)}`;
      if (form.creditCardHolder) return form.creditCardHolder;
      return hasSectionData("PAYMENT") ? tr("已配置") : "";
    }
    case "CONTACT": {
      const parts = [form.email.trim(), form.phone.trim()].filter(Boolean);
      return parts.join(" · ");
    }
    case "ADDRESS": {
      const parts = [form.addressLine.trim(), form.city.trim(), form.country.trim()].filter(Boolean);
      return parts.join(", ");
    }
    case "AUTHENTICATOR": {
      const bound = props.totpItems.find((item) => item.id === form.boundTotpItemId);
      const parts = [bound ? bound.title : "", form.passkeyBindings ? "Passkey" : ""].filter(Boolean);
      return parts.join(" · ") || (hasSectionData("AUTHENTICATOR") ? tr("已配置") : "");
    }
    case "BOUND_NOTE":
      return selectedNote.value?.title || (form.boundNoteEntryId || (props.owner?.kind === "login" && props.owner.boundNoteId != null) ? tr("当前关联（尚未找到）") : "");
    case "CUSTOM_FIELDS":
      return ordinaryFields.value.length ? tr("{0} 项", { 0: ordinaryFields.value.length }) : "";
    case "MORE_OPTIONS": {
      const parts = [
        form.allowLockedAutofill && form.loginType === "PASSWORD" && !form.archived ? tr("允许免解锁填写") : "",
        form.archived ? tr("归档并停止自动填充") : "",
      ].filter(Boolean);
      return parts.join(" · ");
    }
  }
}

const hasActiveContent = computed(
  () =>
    Boolean(projectContentError.value) ||
    extraProjectGroups.value.length > 0 ||
    Boolean(contentEditorRef.value?.hasContent) ||
    (["TAGS", "PAYMENT", "CONTACT", "ADDRESS", "AUTHENTICATOR", "BOUND_NOTE", "CUSTOM_FIELDS", "MORE_OPTIONS"] as OptionalSectionKey[]).some(showSection)
);

async function openOptionalSection(key: OptionalSectionKey) {
  contentPickerOpen.value = false;
  if (!addedSections.value.has(key)) {
    addedSections.value = new Set([...addedSections.value, key]);
  }
  await nextTick();
  openSectionDialogs[key] = true;
}

async function pickBlock(kind: ContentBlockKind) {
  contentPickerOpen.value = false;
  await nextTick();
  await contentEditorRef.value?.chooseBlock(kind);
}

async function pickWallet(kind: WalletKind) {
  contentPickerOpen.value = false;
  await nextTick();
  await contentEditorRef.value?.chooseWallet(kind);
}

async function pickOrder() {
  contentPickerOpen.value = false;
  await nextTick();
  contentEditorRef.value?.openOrder();
}

function pickAddAccount() {
  contentPickerOpen.value = false;
  addGroupMember();
}

const blockPickerItems = computed<Array<{ kind: ContentBlockKind; label: string; icon: EditorIconName }>>(() => [
  { kind: "API_KEY", label: "API Key", icon: "api-key" },
  { kind: "API_TOKEN", label: "API Token", icon: "api-token" },
  { kind: "SSH_KEY", label: tr("SSH 密钥"), icon: "ssh-terminal" },
  { kind: "GPG_KEY", label: tr("GPG 密钥"), icon: "gpg-seal" },
  { kind: "QR_CODE", label: tr("二维码"), icon: "qr-matrix" },
]);

const walletPickerItems = computed<Array<{ kind: WalletKind; label: string; icon: EditorIconName }>>(() => [
  { kind: "BANK_CARD", label: tr("银行卡副本"), icon: "copy-card" },
  { kind: "DOCUMENT", label: tr("证件副本"), icon: "copy-id" },
  { kind: "ADDRESS", label: tr("地址副本"), icon: "copy-address" },
  { kind: "NOTE", label: tr("完整笔记副本"), icon: "copy-note" },
]);

function containKey(event: KeyboardEvent) {
  event.stopPropagation();
  if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.isComposing) event.preventDefault();
}
</script>

<template>
  <div class="desktop-editor-flow">
    <!-- 1. Compact single-row Storage Location bar -->
    <EditorStorageBar v-model="form.providerId" :providers="providers" :disabled="editing" />

    <!-- 2. Section eyebrow + Title row with circular Icon Picker -->
    <div class="editor-eyebrow">{{ sectionEyebrow }}</div>
    <div class="editor-title-row">
      <button
        type="button"
        class="editor-icon-trigger"
        data-editor-icon-trigger
        :aria-label="tr('项目图标')"
        :title="tr('项目图标')"
        @click="iconDialogOpen = true"
      >
        <WebsiteIcon :item="iconPreviewItem" :fallback="titleFallbackIcon" />
      </button>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-pill-field">
        <label slot="label">{{ tr('名称 *') }}</label>
        <input v-model="form.name" data-login-name autofocus autocomplete="off" :placeholder="tr('为这个项目起个名称')" />
      </m3e-form-field>
    </div>

    <!-- 3. Web Login: URL rows + inline Add URL / Associated App actions -->
    <template v-if="webLogin">
      <div v-if="form.uriRules.length" class="editor-connected-fields editor-url-stack">
        <div v-for="(rule, index) in form.uriRules" :key="index" class="editor-url-item">
          <m3e-form-field
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field editor-connected-item"
            :class="{
              'is-first': index === 0,
              'is-last': index === form.uriRules.length - 1 && expandedUriRule !== index,
              'is-only': form.uriRules.length === 1 && expandedUriRule !== index,
            }"
          >
            <m3e-icon slot="prefix" name="language" aria-hidden="true" />
            <label slot="label">{{ form.uriRules.length > 1 ? tr('网址 {0}', { 0: index + 1 }) : tr('网站/网址') }}</label>
            <input
              v-model="rule.uri"
              :disabled="urlRulesReadOnly"
              :aria-label="tr('网址 {0}', { 0: index + 1 })"
              placeholder="https://example.com"
              autocomplete="off"
            />
            <span slot="suffix" class="editor-field-suffix">
              <button
                v-if="rule.matchType !== 'base-domain' && rule.matchType !== 'default'"
                type="button"
                class="editor-rule-badge"
                :disabled="urlRulesReadOnly"
                @click="toggleUriRuleOptions(index)"
              >{{ matchLabel(rule.matchType) }}</button>
              <m3e-icon-button
                type="button"
                :aria-label="tr('网址 {0} 匹配方式', { 0: index + 1 })"
                :aria-expanded="expandedUriRule === index"
                :disabled="urlRulesReadOnly"
                @click="toggleUriRuleOptions(index)"
              >
                <m3e-icon name="more_vert" />
              </m3e-icon-button>
            </span>
          </m3e-form-field>
          <div
            v-if="expandedUriRule === index"
            class="editor-url-rule-panel"
            :class="{ 'is-last': index === form.uriRules.length - 1 }"
          >
            <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field">
              <label slot="label">{{ tr('网址 {0} 匹配方式', { 0: index + 1 }) }}</label>
              <component
                :is="materialSelectTag"
                :disabled.prop="urlRulesReadOnly"
                :aria-label="tr('网址 {0} 匹配方式', { 0: index + 1 })"
                @input="rule.matchType = ($event.target as HTMLElement & { value: LoginUriMatchType }).value"
              >
                <component
                  :is="materialOptionTag"
                  v-for="type in matchTypes"
                  :key="type"
                  :value="type"
                  :selected.prop="String(rule.matchType ?? '') === String(type)"
                >{{ matchLabel(type) }}</component>
              </component>
            </m3e-form-field>
            <m3e-button type="button" variant="text" :disabled="urlRulesReadOnly" :aria-label="tr('删除网址 {0}', { 0: index + 1 })" @click="removeUriRule(index)">
              <m3e-icon slot="icon" name="delete" />{{ tr('删除') }}
            </m3e-button>
          </div>
        </div>
      </div>
      <p v-if="urlRulesReadOnly" role="status" class="editor-hint editor-inline-hint">{{ tr('网址匹配规则暂不支持，原始数据已保留且不会自动推荐。') }}</p>

      <div class="editor-inline-action-pair">
        <m3e-button variant="text" type="button" :disabled="urlRulesReadOnly" @click="addUriRule">
          <m3e-icon slot="icon" name="add" />{{ tr('添加网址') }}
        </m3e-button>
        <m3e-button variant="text" type="button" :aria-expanded="appSectionVisible" @click="toggleAppSection">
          <m3e-icon slot="icon" name="apps" />{{ tr('关联应用') }}
        </m3e-button>
      </div>

      <!-- On-demand App Association -->
      <div v-if="appSectionVisible" class="editor-connected-fields">
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-first">
          <m3e-icon slot="prefix" name="apps" aria-hidden="true" />
          <label slot="label">{{ tr('应用名称') }}</label>
          <input v-model="form.appName" autocomplete="off" />
        </m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-last">
          <m3e-icon slot="prefix" name="android" aria-hidden="true" />
          <label slot="label">{{ tr('应用包名') }}</label>
          <input v-model="form.appPackageName" autocomplete="off" spellcheck="false" placeholder="com.example.app" />
        </m3e-form-field>
      </div>

      <!-- 4. Core Credential Connected Field Stack -->
      <ProjectCredentialEditor
        v-if="projectGroups"
        :form="form"
        :items="items || []"
        :groups="projectGroups.filter((group) => group.primary)"
        :group-labels="credentialLabels"
        :can-add="canEditProject"
        :can-remove-original="canRemoveOriginal"
        :editing="editing"
      />
      <div v-else class="editor-connected-fields">
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-first">
          <m3e-icon slot="prefix" name="person" aria-hidden="true" />
          <label slot="label">{{ tr('用户名') }}</label>
          <input v-model="form.username" autocomplete="off" placeholder="name@example.com" />
        </m3e-form-field>

        <template v-if="form.loginType === 'PASSWORD'">
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item">
            <m3e-icon slot="prefix" name="lock" aria-hidden="true" />
            <label slot="label">{{ tr('密码') }}</label>
            <input v-model="form.password" :aria-label="tr('密码')" :type="reveal ? 'text' : 'password'" autocomplete="new-password" />
            <span slot="suffix" class="editor-field-suffix">
              <m3e-icon-button type="button" toggle :selected.prop="reveal" :aria-label="reveal ? tr('隐藏') : tr('显示')" @beforeinput.prevent @click="reveal = !reveal">
                <m3e-icon :name="reveal ? 'visibility_off' : 'visibility'" />
              </m3e-icon-button>
              <m3e-icon-button type="button" :aria-label="tr('生成密码')" :aria-expanded="passwordGenOpen" @click="passwordGenOpen = !passwordGenOpen">
                <m3e-icon name="refresh" />
              </m3e-icon-button>
            </span>
          </m3e-form-field>
          <InlinePasswordGenerator v-model:open="passwordGenOpen" hide-trigger @use="form.password = $event" />
        </template>

        <template v-else-if="form.loginType === 'SSO'">
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item">
            <m3e-icon slot="prefix" name="login" aria-hidden="true" />
            <label slot="label">{{ tr('SSO 提供商') }}</label>
            <input v-model="form.ssoProvider" list="sso-providers" autocomplete="off" placeholder="GOOGLE" />
            <datalist id="sso-providers"><option v-for="provider in ssoProviders" :key="provider" :value="provider" /></datalist>
          </m3e-form-field>
          <div class="editor-connected-embed">
            <SsoAccountPicker :form="form" :owner="owner" :items="items || []" :providers="providers" />
          </div>
        </template>

        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item">
          <label slot="label">{{ tr('OTP 密钥') }}</label>
          <input v-model="form.totpSecret" :type="revealOtp ? 'text' : 'password'" autocomplete="new-password" :placeholder="tr('Base32 或 otpauth URI')" />
          <span slot="suffix" class="editor-field-suffix">
            <m3e-icon-button type="button" toggle :selected.prop="revealOtp" :aria-label="revealOtp ? tr('隐藏') : tr('显示')" @beforeinput.prevent @click="revealOtp = !revealOtp">
              <m3e-icon :name="revealOtp ? 'visibility_off' : 'visibility'" />
            </m3e-icon-button>
            <m3e-icon-button type="button" :aria-label="tr('两步验证')" @click="openOptionalSection('AUTHENTICATOR')">
              <m3e-icon name="more_vert" />
            </m3e-icon-button>
          </span>
        </m3e-form-field>

        <LoginAuthenticatorSetup :model-value="form.totpSecret" :issuer="form.name" :account-name="form.username" :uri="otpUri"
          :bound="Boolean(form.boundTotpItemId)" :bound-item="linkedAuthenticator(form.boundTotpItemId)"
          @apply="setProjectCredentialAuthenticator(form, [-1], $event, items || [])" />

        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-last">
          <m3e-icon slot="prefix" name="notes" aria-hidden="true" />
          <label slot="label">{{ tr('备注') }}</label>
          <textarea v-model="form.notes" rows="2" :placeholder="tr('可选备注')" />
        </m3e-form-field>
      </div>

      <!-- Legacy non-project additional accounts (shown only if added) -->
      <template v-if="!projectGroups">
        <div v-for="(member, index) in form.groupMembers" :key="member.id" class="editor-connected-fields editor-member-stack">
          <div class="editor-member-head">
            <span>{{ tr('账号 {0}', { 0: index + 2 }) }}</span>
            <m3e-button v-if="!member.original" type="button" variant="text" @click="form.groupMembers.splice(index, 1)">{{ tr('取消新增成员') }}</m3e-button>
          </div>
          <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="field editor-connected-item is-first">
            <m3e-icon slot="prefix" name="person" aria-hidden="true" />
            <label slot="label">{{ tr('账号 {0}', { 0: index + 2 }) }}</label>
            <input v-model="member.username" autocomplete="off" />
          </m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="field editor-connected-item is-last">
            <m3e-icon slot="prefix" name="lock" aria-hidden="true" />
            <label slot="label">{{ tr('密码 {0}', { 0: index + 2 }) }}</label>
            <input v-model="member.password" :type="memberReveal[member.id] ? 'text' : 'password'" autocomplete="new-password" />
            <span slot="suffix" class="editor-field-suffix">
              <m3e-icon-button type="button" toggle :selected.prop="Boolean(memberReveal[member.id])" :aria-label="memberReveal[member.id] ? tr('隐藏') : tr('显示')" @beforeinput.prevent @click="memberReveal[member.id] = !memberReveal[member.id]">
                <m3e-icon :name="memberReveal[member.id] ? 'visibility_off' : 'visibility'" />
              </m3e-icon-button>
              <m3e-icon-button type="button" :aria-label="tr('生成密码')" :aria-expanded="Boolean(memberGenOpen[member.id])" @click="memberGenOpen[member.id] = !memberGenOpen[member.id]">
                <m3e-icon name="refresh" />
              </m3e-icon-button>
            </span>
          </m3e-form-field>
          <InlinePasswordGenerator v-model:open="memberGenOpen[member.id]" hide-trigger @use="member.password = $event" />
          <LoginAuthenticatorSetup v-if="form.loginType === 'PASSWORD'" :model-value="member.totpSecret ?? member.original?.totpSecret ?? ''"
            :issuer="form.name" :account-name="member.username" :uri="otpUri"
            :bound="Boolean(projectCredentialRowBindingId(form, index, items || []))"
            :bound-item="linkedAuthenticator(projectCredentialRowBindingId(form, index, items || []))"
            @apply="setProjectCredentialAuthenticator(form, [index], $event, items || [])" />
        </div>

        <div v-if="canEditProject" class="editor-centered-action">
          <m3e-button type="button" variant="text" @click="addGroupMember">
            <m3e-icon slot="icon" name="add" />{{ !editing && form.loginType === 'PASSWORD' ? tr('添加凭据组') : tr('添加另一个账号') }}
          </m3e-button>
        </div>
        <p v-if="groupStartError" role="alert" class="form-error">{{ tr(groupStartError) }}</p>
      </template>

      <!-- Notes field when in project mode (primary credential group has credential note; item-level notes stay accessible!) -->
      <div v-if="projectGroups" class="editor-connected-fields">
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-only">
          <m3e-icon slot="prefix" name="notes" aria-hidden="true" />
          <label slot="label">{{ tr('恢复备注与笔记') }}</label>
          <textarea v-model="form.notes" rows="2" :placeholder="tr('可选备注')" />
        </m3e-form-field>
      </div>
    </template>

    <!-- Special Type: WI-FI -->
    <template v-else-if="form.loginType === 'WIFI'">
      <EditorCodeImageAction kind="WIFI" :busy="imageScan.busy" :error="imageScan.error && tr(imageScan.error)"
        :status="imageScan.status && tr(imageScan.status)" @select="importCodeImage" />
      <div class="editor-connected-fields">
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-first">
          <m3e-icon slot="prefix" name="wifi" aria-hidden="true" />
          <label slot="label">SSID</label>
          <input v-model="form.wifi.ssid" autocomplete="off" />
        </m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item">
          <m3e-icon slot="prefix" name="security" aria-hidden="true" />
          <label slot="label">{{ tr('安全类型') }}</label>
          <component :is="materialSelectTag" @input="form.wifi.security = ($event.target as HTMLElement & { value: LoginForm['wifi']['security'] }).value">
            <component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === 'NONE'" value="NONE">{{ tr('开放网络') }}</component>
            <component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === 'WEP'" value="WEP">WEP</component>
            <component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === 'WPA_WPA2'" value="WPA_WPA2">WPA/WPA2</component>
            <component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === 'WPA2_WPA3'" value="WPA2_WPA3">WPA2/WPA3</component>
            <component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === 'WPA3'" value="WPA3">WPA3</component>
            <component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === 'WPA2_ENTERPRISE'" value="WPA2_ENTERPRISE">{{ tr('WPA2 企业') }}</component>
            <component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === 'WPA3_ENTERPRISE'" value="WPA3_ENTERPRISE">{{ tr('WPA3 企业') }}</component>
          </component>
        </m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item">
          <m3e-icon slot="prefix" name="lock" aria-hidden="true" />
          <label slot="label">{{ tr('Wi-Fi 密码') }}</label>
          <input v-model="form.wifiPassword" :aria-label="tr('Wi-Fi 密码')" :type="reveal ? 'text' : 'password'" autocomplete="new-password" />
          <span slot="suffix" class="editor-field-suffix">
            <m3e-icon-button type="button" toggle :selected.prop="reveal" :aria-label="reveal ? tr('隐藏') : tr('显示')" @beforeinput.prevent @click="reveal = !reveal">
              <m3e-icon :name="reveal ? 'visibility_off' : 'visibility'" />
            </m3e-icon-button>
            <m3e-icon-button type="button" :aria-label="tr('生成密码')" :aria-expanded="wifiGenOpen" @click="wifiGenOpen = !wifiGenOpen">
              <m3e-icon name="refresh" />
            </m3e-icon-button>
          </span>
        </m3e-form-field>
        <InlinePasswordGenerator v-model:open="wifiGenOpen" hide-trigger @use="form.wifiPassword = $event" />
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-last">
          <m3e-icon slot="prefix" name="notes" aria-hidden="true" />
          <label slot="label">{{ tr('备注') }}</label>
          <textarea v-model="form.notes" rows="2" :placeholder="tr('可选备注')" />
        </m3e-form-field>
      </div>
      <m3e-expansion-panel class="editor-disclosure">
        <span slot="header" class="editor-disclosure-head"><m3e-icon name="tune" aria-hidden="true" /><span>{{ tr('更多网络设置') }}</span></span>
        <div class="editor-disclosure-body editor-field-grid">
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('企业身份（Identity）') }}</label><input v-model="form.username" autocomplete="off" /></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">BSSID</label><input v-model="form.wifi.bssid" autocomplete="off" /></m3e-form-field>
          <label v-choice-label class="favorite-row field-wide"><m3e-checkbox :checked.prop="form.wifi.hiddenNetwork" @input="form.wifi.hiddenNetwork = ($event.target as HTMLElement & { checked: boolean }).checked" /><span>{{ tr('隐藏网络') }}</span></label>
          <WifiAdvancedFields :wifi="form.wifi" />
          <m3e-expansion-panel class="special-advanced field-wide"><span slot="header">{{ tr('Android 原始元数据') }}</span><m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="never" class="field"><label slot="label">JSON</label><textarea v-model="form.wifiMetadataRaw" rows="6" spellcheck="false" /><small slot="hint">{{ tr('代理、静态 IP、EAP 和未来字段保留在此对象中；应用后同步到上方已知字段。') }}</small></m3e-form-field><m3e-button variant="tonal" type="button" @click="emit('applyRaw')">{{ tr('应用原始元数据') }}</m3e-button></m3e-expansion-panel>
        </div>
      </m3e-expansion-panel>
    </template>

    <!-- Special Type: SSH KEY -->
    <template v-else-if="form.loginType === 'SSH_KEY'">
      <div class="editor-connected-fields">
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-first">
          <m3e-icon slot="prefix" name="terminal" aria-hidden="true" />
          <label slot="label">{{ tr('OpenSSH 公钥') }}</label>
          <textarea v-model="form.sshKey.publicKeyOpenSsh" rows="3" spellcheck="false" autocomplete="off" />
        </m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item">
          <m3e-icon slot="prefix" name="key" aria-hidden="true" />
          <label slot="label">{{ tr('OpenSSH 私钥') }}</label>
          <textarea v-model="form.sshKey.privateKeyOpenSsh" :aria-label="tr('OpenSSH 私钥')" :class="{ 'concealed-secret': !revealSsh }" rows="5" spellcheck="false" autocomplete="off" />
          <m3e-icon-button slot="suffix" type="button" toggle :selected.prop="revealSsh" :aria-label="revealSsh ? tr('隐藏') : tr('显示')" @beforeinput.prevent @click="revealSsh = !revealSsh">
            <m3e-icon :name="revealSsh ? 'visibility_off' : 'visibility'" />
          </m3e-icon-button>
        </m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-last">
          <m3e-icon slot="prefix" name="notes" aria-hidden="true" />
          <label slot="label">{{ tr('备注') }}</label>
          <textarea v-model="form.notes" rows="2" :placeholder="tr('可选备注')" />
        </m3e-form-field>
      </div>
      <m3e-expansion-panel class="editor-disclosure">
        <span slot="header" class="editor-disclosure-head"><m3e-icon name="tune" aria-hidden="true" /><span>{{ tr('密钥信息与高级设置') }}</span></span>
        <div class="editor-disclosure-body editor-field-grid">
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('算法') }}</label><input v-model="form.sshKey.algorithm" list="ssh-algorithms" autocomplete="off" :readonly="nativeBitwardenSsh" /><datalist id="ssh-algorithms"><option value="ED25519" /><option value="RSA" /></datalist></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('密钥位数') }}</label><input v-model.number="form.sshKey.keySize" type="number" min="0" step="1" inputmode="numeric" /></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field field-wide"><label slot="label">{{ tr('SHA-256 指纹') }}</label><input v-model="form.sshKey.fingerprintSha256" autocomplete="off" /></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('注释') }}</label><input v-model="form.sshKey.comment" autocomplete="off" /></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('格式') }}</label><input v-model="form.sshKey.format" autocomplete="off" /></m3e-form-field>
          <p v-if="sshFormatHint" class="editor-hint field-wide">{{ sshFormatHint }}</p>
          <m3e-expansion-panel class="special-advanced field-wide"><span slot="header">{{ tr('Android 原始元数据') }}</span><m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="never" class="field"><label slot="label">JSON</label><textarea v-model="form.sshKeyDataRaw" rows="6" spellcheck="false" /><small slot="hint">{{ tr('未知字段逐项保留；应用后同步到上方已知字段。') }}</small></m3e-form-field><m3e-button variant="tonal" type="button" @click="emit('applyRaw')">{{ tr('应用原始元数据') }}</m3e-button></m3e-expansion-panel>
        </div>
      </m3e-expansion-panel>
    </template>

    <!-- Special Type: GPG KEY / API KEY -->
    <template v-else-if="form.loginType === 'GPG_KEY' || form.loginType === 'API_KEY'">
      <p v-if="form.gpgError" role="alert" class="form-error">{{ translateRuntimeError(form.gpgError) }} {{ tr('原始字段保留；请不要修改不支持的公钥数据。') }}</p>
      <div class="editor-connected-fields">
        <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="field editor-connected-item is-first">
          <m3e-icon slot="prefix" name="key" aria-hidden="true" />
          <label slot="label">{{ form.loginType === 'GPG_KEY' ? tr('GPG 私钥') : 'API Key' }}</label>
          <textarea v-model="form.password" :class="{ 'concealed-secret': !reveal }" :rows="form.loginType === 'GPG_KEY' ? 5 : 2" autocomplete="off" spellcheck="false" />
          <m3e-icon-button slot="suffix" type="button" toggle :selected.prop="reveal" :aria-label="reveal ? tr('隐藏') : tr('显示')" @beforeinput.prevent @click="reveal = !reveal">
            <m3e-icon :name="reveal ? 'visibility_off' : 'visibility'" />
          </m3e-icon-button>
        </m3e-form-field>
        <template v-if="form.loginType === 'GPG_KEY'">
          <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="field editor-connected-item">
            <label slot="label">{{ tr('GPG 公钥') }}</label>
            <textarea v-model="form.gpgPublicKey" :readonly="Boolean(form.gpgError)" rows="5" spellcheck="false" />
          </m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="field editor-connected-item">
            <label slot="label">{{ tr('指纹') }}</label>
            <input v-model="form.gpgFingerprint" :readonly="Boolean(form.gpgError)" />
          </m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="field editor-connected-item">
            <label slot="label">{{ tr('用户身份') }}</label>
            <input v-model="form.gpgUserId" :readonly="Boolean(form.gpgError)" />
          </m3e-form-field>
        </template>
        <m3e-form-field v-else v-field-label variant="filled" hide-subscript="always" class="field editor-connected-item">
          <m3e-icon slot="prefix" name="language" aria-hidden="true" />
          <label slot="label">{{ tr('API 地址') }}</label>
          <input v-model="form.apiKeyUrl" placeholder="https://example.test/api" />
        </m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-last">
          <m3e-icon slot="prefix" name="notes" aria-hidden="true" />
          <label slot="label">{{ tr('备注') }}</label>
          <textarea v-model="form.notes" rows="2" :placeholder="tr('可选备注')" />
        </m3e-form-field>
      </div>
    </template>

    <!-- Special Type: BARCODE -->
    <template v-else-if="form.loginType === 'BARCODE'">
      <EditorCodeImageAction kind="BARCODE" :busy="imageScan.busy" :error="imageScan.error && tr(imageScan.error)"
        :status="imageScan.status && tr(imageScan.status)" @select="importCodeImage" />
      <div class="editor-connected-fields">
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-first">
          <m3e-icon slot="prefix" name="qr_code_2" aria-hidden="true" />
          <label slot="label">{{ tr('条码内容') }}</label>
          <textarea v-model="form.barcodeContent" rows="4" autocomplete="off" spellcheck="false" />
        </m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-connected-item is-last">
          <m3e-icon slot="prefix" name="notes" aria-hidden="true" />
          <label slot="label">{{ tr('备注') }}</label>
          <textarea v-model="form.notes" rows="2" :placeholder="tr('可选备注')" />
        </m3e-form-field>
      </div>
    </template>

    <!-- Compact copy/QR bar for special non-web login types -->
    <div v-if="!webLogin" class="special-transfer-bar">
      <m3e-radio-group v-if="form.loginType === 'BARCODE'" class="barcode-render-modes" :aria-label="tr('条码显示方式')">
        <label v-choice-label><m3e-radio :checked.prop="barcodeMode === 'qr'" value="qr" @input="barcodeMode = 'qr'" @change="emit('clearQr')" /><span>QR</span></label>
        <label v-choice-label><m3e-radio :checked.prop="barcodeMode === 'code128'" value="code128" @input="barcodeMode = 'code128'" @change="emit('clearQr')" /><span>Code 128</span></label>
      </m3e-radio-group>
      <div class="special-transfer-actions">
        <m3e-button variant="tonal" type="button" @click="emit('copyPayload')"><m3e-icon slot="icon" name="content_copy" />{{ tr('复制') }}</m3e-button>
        <m3e-button variant="text" type="button" @click="emit('generateQr')"><m3e-icon slot="icon" name="qr_code_2" />{{ form.loginType === 'BARCODE' && barcodeMode === 'code128' ? tr('生成条码') : tr('生成二维码') }}</m3e-button>
      </div>
      <img
        v-if="qrDataUrl"
        :class="{ 'barcode-linear-preview': form.loginType === 'BARCODE' && barcodeMode === 'code128' }"
        :src="qrDataUrl"
        :alt="form.loginType === 'BARCODE' ? `BARCODE ${barcodeMode === 'code128' ? tr('Code 128 条码') : tr('QR 二维码')}` : tr('{0} 二维码', { 0: form.loginType })"
        width="240"
        :height="form.loginType === 'BARCODE' && barcodeMode === 'code128' ? 96 : 240"
      />
      <p v-if="qrError" class="form-error" role="alert">{{ qrError }}</p>
    </div>

    <!-- 5. Prominent Full-Width Add Content Pill (Desktop anchor) -->
    <m3e-button class="editor-add-content-btn" variant="tonal" type="button" data-editor-add-content @click="contentPickerOpen = true">
      <m3e-icon slot="icon" name="add" />{{ tr('添加内容') }}
    </m3e-button>

    <!-- 6. Active / Populated Content List (ONLY visible when non-empty; dialogs stay mounted outside display:none) -->
    <section class="editor-active-content" :class="{ 'is-empty': !hasActiveContent }" :aria-label="hasActiveContent ? tr('已添加内容') : undefined">
      <div v-if="hasActiveContent" class="editor-active-content-head">
        <h3>{{ tr('已添加内容') }}</h3>
        <m3e-button variant="text" type="button" class="editor-order-trigger" @click="pickOrder">
          <m3e-icon slot="icon" name="swap_vert" />{{ tr('内容顺序') }}
        </m3e-button>
      </div>
      <div class="editor-content-list editor-connected-content-list">
        <PasswordContentEditor
          ref="contentEditorRef"
          :fields="form.customFields"
          :providers="providers"
          :provider-id="form.providerId"
          :owner="owner"
          :project-tokens="projectTokens"
          :credential-labels="credentialLabels"
          @update="updateContent"
        />
        <p v-if="projectContentError" role="alert" class="form-error" style="order:-1">{{ tr(projectContentError) }}</p>

        <EditorContentSection
          v-for="group in extraProjectGroups"
          :key="group.id"
          :style="{ order: rank(`CREDENTIAL:${group.id}`) }"
          :title="credentialLabels[`CREDENTIAL:${group.id}`] || tr('凭据组')"
          icon="group-accounts"
          tone="primary"
          :summary="group.rows[0]?.username || tr('账号信息')"
        >
          <ProjectCredentialEditor :form="form" :items="items || []" :groups="[group]" :group-labels="credentialLabels" :can-add="canEditProject" :can-remove-original="canRemoveOriginal" :editing="editing" hide-add-group />
        </EditorContentSection>

        <template v-for="section in supplemental" :key="section.token">
          <EditorContentSection
            v-if="showSection(section.token)"
            v-model:open="openSectionDialogs[section.token]"
            :style="{ order: rank(section.token) }"
            :title="tr(section.label)"
            :icon="section.icon"
            :tone="section.tone"
            :summary="sectionSummary(section.token)"
          >
            <div class="editor-disclosure-body editor-field-grid">
              <m3e-form-field v-for="[key, label] in section.fields" :key="key" v-field-label variant="filled" hide-required-marker hide-subscript="always">
                <label slot="label">{{ tr(label) }}</label>
                <input v-model="(form as any)[key]" :type="key === 'creditCardCVV' || key === 'creditCardNumber' ? 'password' : 'text'" autocomplete="off" />
              </m3e-form-field>
            </div>
          </EditorContentSection>
        </template>

        <EditorContentSection
          v-if="showSection('AUTHENTICATOR')"
          v-model:open="openSectionDialogs.AUTHENTICATOR"
          :style="{ order: rank('AUTHENTICATOR') }"
          :title="tr('两步验证')"
          icon="field-2fa"
          tone="primary"
          :summary="sectionSummary('AUTHENTICATOR')"
        >
          <div class="editor-disclosure-body editor-field-grid">
            <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field">
              <label slot="label">{{ tr('绑定独立验证器') }}</label>
              <component :is="materialSelectTag" @input="form.boundTotpItemId = ($event.target as HTMLElement & { value: string }).value">
                <component :is="materialOptionTag" :selected.prop="String(form.boundTotpItemId ?? '') === ''" value="">{{ tr('不绑定独立项目') }}</component>
                <component :is="materialOptionTag" v-for="item in totpItems" :key="item.id" :value="item.id" :selected.prop="String(form.boundTotpItemId ?? '') === String(item.id)">{{ item.title }} · {{ item.otpType || 'TOTP' }}</component>
              </component>
            </m3e-form-field>
            <m3e-form-field v-if="!projectGroups" v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field">
              <label slot="label">{{ tr('内嵌验证码密钥') }}</label>
              <input v-model="form.totpSecret" type="password" autocomplete="new-password" :placeholder="tr('Base32 或 otpauth URI')" />
            </m3e-form-field>
            <p v-if="form.boundTotpItemId && form.totpSecret" class="editor-hint field-wide">{{ tr('优先使用已绑定的验证器。') }}</p>
            <div class="field-wide">
              <h3>{{ tr('Passkey 绑定') }}</h3>
              <PasskeyBindings :raw="form.passkeyBindings" editable @update="form.passkeyBindings = $event" />
            </div>
          </div>
        </EditorContentSection>

        <EditorContentSection
          v-if="showSection('BOUND_NOTE')"
          v-model:open="openSectionDialogs.BOUND_NOTE"
          :style="{ order: rank('NOTES') }"
          :title="tr('关联笔记')"
          icon="field-note"
          tone="secondary"
          :summary="sectionSummary('BOUND_NOTE')"
        >
          <section class="bound-note-section">
            <m3e-form-field v-if="noteLinkSupported" v-field-label variant="filled" hide-subscript="always">
              <label slot="label">{{ tr('选择关联笔记') }}</label>
              <component :is="materialSelectTag" @input="chooseNote(($event.target as HTMLElement & { value: string }).value)">
                <component :is="materialOptionTag" value="" :selected.prop="!form.boundNoteEntryId">{{ !form.boundNoteEntryId && owner?.kind === 'login' && owner.boundNoteId != null && !form.boundNoteEdited ? tr('当前关联（尚未找到）') : tr('不关联笔记') }}</component>
                <component v-if="form.boundNoteEntryId && !noteChoices.some((note) => boundNoteLogicalId(note) === form.boundNoteEntryId)" :is="materialOptionTag" :value="form.boundNoteEntryId" :selected.prop="true">{{ tr('当前关联（尚未找到）') }}</component>
                <component v-for="note in noteChoices" :is="materialOptionTag" :key="note.id" :class="{ 'bound-note-choice': Boolean(note.content) }" :value="boundNoteLogicalId(note)" :selected.prop="form.boundNoteEntryId === boundNoteLogicalId(note)">
                  <span v-if="materialOptionTag === 'm3e-option' && note.content" class="bound-note-option-text"><span class="bound-note-option-title">{{ note.title }}</span> <span class="bound-note-option-excerpt">{{ noteExcerpt(note) }}</span></span>
                  <template v-else>{{ noteOptionLabel(note) }}</template>
                </component>
              </component>
            </m3e-form-field>
            <div v-if="selectedNote" class="bound-note-preview">
              <m3e-icon name="note" aria-hidden="true" />
              <div><strong>{{ selectedNote.title }}</strong><p v-if="selectedNote.content">{{ noteExcerpt(selectedNote) }}</p></div>
            </div>
            <m3e-button v-if="noteLinkSupported && (form.boundNoteEntryId || (owner?.kind === 'login' && owner.boundNoteId != null))" type="button" variant="text" @click="chooseNote('')">{{ tr('解除笔记关联') }}</m3e-button>
            <p v-if="!noteLinkSupported" class="editor-hint">{{ tr('此来源暂不支持修改笔记关联，原有关联已保留。') }}</p>
          </section>
        </EditorContentSection>

        <EditorContentSection v-if="showSection('TAGS')" v-model:open="openSectionDialogs.TAGS"
          :style="{ order: rank('TAGS') }" :title="tr('标签')" icon="label" :summary="sectionSummary('TAGS')">
          <div class="editor-disclosure-body">
            <PasswordTags :tags="projectTags" removable @toggle="removeTag" />
            <m3e-form-field v-field-label variant="filled" hide-required-marker>
              <label slot="label">{{ tr('添加标签') }}</label>
              <textarea v-model="tagInput" rows="2" :aria-label="tr('添加标签')" autocomplete="off" spellcheck="false"
                @keydown.enter="event => { if (!event.isComposing) { event.preventDefault(); commitTags(); } }" @blur="commitTags" />
            </m3e-form-field>
            <p class="editor-hint">{{ tr('用逗号、分号或换行分隔多个标签。') }}</p>
            <m3e-button type="button" variant="tonal" @click="commitTags">{{ tr('添加标签') }}</m3e-button>
          </div>
        </EditorContentSection>

        <EditorContentSection
          v-if="showSection('CUSTOM_FIELDS')"
          v-model:open="openSectionDialogs.CUSTOM_FIELDS"
          :style="{ order: rank('CUSTOM_FIELDS') }"
          :title="tr('自定义字段')"
          icon="field-custom"
          tone="neutral"
          :summary="sectionSummary('CUSTOM_FIELDS')"
        >
          <div class="editor-disclosure-body">
            <div v-for="{ field, index } in ordinaryFields" :key="index" class="custom-field-row">
              <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><label slot="label">{{ tr('自定义字段 {0} 名称', { 0: index + 1 }) }}</label><input v-model="field.name" :aria-label="tr('自定义字段 {0} 名称', { 0: index + 1 })" :placeholder="tr('字段名称')" /></m3e-form-field>
              <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><label slot="label">{{ tr('自定义字段 {0} 值', { 0: index + 1 }) }}</label><input v-model="field.value" :type="field.protected ? 'password' : 'text'" :aria-label="tr('自定义字段 {0} 值', { 0: index + 1 })" :placeholder="tr('字段值')" autocomplete="off" /></m3e-form-field>
              <label v-choice-label class="compact-check"><m3e-checkbox :checked.prop="field.protected" @input="field.protected = ($event.target as HTMLElement & { checked: boolean }).checked" /><span>{{ tr('隐藏') }}</span></label>
              <m3e-icon-button type="button" :aria-label="tr('删除自定义字段 {0}', { 0: index + 1 })" @click="form.customFields.splice(index, 1)"><m3e-icon name="close" /></m3e-icon-button>
            </div>
            <m3e-button variant="text" class="editor-text-action" type="button" @click="form.customFields.push({ name: '', value: '', protected: false })"><m3e-icon slot="icon" name="add" />{{ tr('添加字段') }}</m3e-button>
          </div>
        </EditorContentSection>

        <EditorContentSection
          v-if="showSection('MORE_OPTIONS')"
          v-model:open="openSectionDialogs.MORE_OPTIONS"
          :style="{ order: 9000 }"
          :title="tr('更多选项')"
          icon="field-options"
          tone="neutral"
          :summary="sectionSummary('MORE_OPTIONS')"
        >
          <div class="editor-disclosure-body">
            <label v-choice-label v-if="form.loginType === 'PASSWORD' && !form.archived" class="locked-autofill-option">
              <m3e-checkbox :checked.prop="form.allowLockedAutofill" @input="form.allowLockedAutofill = ($event.target as HTMLElement & { checked: boolean }).checked" />
              <span><strong>{{ tr('允许免解锁填写') }}</strong><small>{{ tr('在此浏览器保存独立加密副本。锁定后，使用此浏览器的人仍可点击填写该账号的用户名和密码；验证码和 Passkey 仍需解锁。') }}</small></span>
            </label>
            <label v-choice-label class="favorite-row">
              <m3e-checkbox :checked.prop="form.archived" @input="form.archived = ($event.target as HTMLElement & { checked: boolean }).checked" />
              <span>{{ tr('归档并停止自动填充') }}</span>
            </label>
          </div>
        </EditorContentSection>
      </div>
    </section>

    <!-- Icon Picker Modal (opened from circular icon next to Title) -->
    <m3e-dialog v-if="iconDialogOpen" v-material-dialog open dismissible class="material-dialog material-editor-dialog editor-content-dialog" :close-label="tr('关闭')" @keydown="containKey" @closed.self="iconDialogOpen = false">
      <div slot="header" class="editor-dialog-heading">
        <EditorIconTile class="dialog-header-badge" tone="primary" size="38px" icon-size="21px" radius="12px">
          <EditorIcon name="project-image" />
        </EditorIconTile>
        <h2>{{ tr('项目图标') }}</h2>
      </div>
      <div class="editor-fields structured-editor editor-content-fields">
        <CustomIconPicker :form="form" :keepass="isKeePass" always-open />
      </div>
      <footer slot="actions" end><m3e-button type="button" variant="filled" @click="iconDialogOpen = false">{{ tr('完成') }}</m3e-button></footer>
    </m3e-dialog>

    <!-- Unified On-Demand Add Content Picker Dialog -->
    <m3e-dialog v-if="contentPickerOpen" v-material-dialog open dismissible class="material-dialog editor-content-picker-dialog" :close-label="tr('关闭')" @keydown="containKey" @closed.self="contentPickerOpen = false">
      <div slot="header" class="editor-dialog-heading">
        <EditorIconTile class="dialog-header-badge" tone="primary" size="38px" icon-size="21px" radius="12px">
          <EditorIcon name="add-blocks" />
        </EditorIconTile>
        <h2>{{ tr('添加内容') }}</h2>
      </div>
      <div class="content-picker-body">
        <section class="content-picker-group">
          <h3>{{ tr('补充信息') }}</h3>
          <div class="content-picker-list">
            <button type="button" class="content-picker-item" data-pick-section="CONTACT" @click="openOptionalSection('CONTACT')">
              <EditorIconTile tone="primary" size="36px" icon-size="20px" radius="11px"><EditorIcon name="field-contact" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ tr('个人信息') }}</strong><small>{{ tr('邮箱与电话') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
            <button type="button" class="content-picker-item" data-pick-section="ADDRESS" @click="openOptionalSection('ADDRESS')">
              <EditorIconTile tone="secondary" size="36px" icon-size="20px" radius="11px"><EditorIcon name="field-address" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ tr('地址') }}</strong><small>{{ tr('街道与邮编') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
            <button type="button" class="content-picker-item" data-pick-section="PAYMENT" @click="openOptionalSection('PAYMENT')">
              <EditorIconTile tone="tertiary" size="36px" icon-size="20px" radius="11px"><EditorIcon name="field-card" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ tr('银行卡与支付') }}</strong><small>{{ tr('卡号与持卡人') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
            <button type="button" class="content-picker-item" data-pick-section="TAGS" @click="openOptionalSection('TAGS')">
              <m3e-icon name="label" />
              <span class="content-picker-copy"><strong>{{ tr('标签') }}</strong><small>{{ tr('添加标签') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
            <button type="button" class="content-picker-item" data-pick-section="CUSTOM_FIELDS" @click="openOptionalSection('CUSTOM_FIELDS')">
              <EditorIconTile tone="neutral" size="36px" icon-size="20px" radius="11px"><EditorIcon name="field-custom" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ tr('自定义字段') }}</strong><small>{{ tr('文本或隐藏字段') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
            <button type="button" class="content-picker-item" data-pick-section="AUTHENTICATOR" @click="openOptionalSection('AUTHENTICATOR')">
              <EditorIconTile tone="primary" size="36px" icon-size="20px" radius="11px"><EditorIcon name="field-2fa" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ tr('两步验证') }}</strong><small>{{ tr('独立验证器与 Passkey') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
            <button v-if="noteLinkSupported || owner?.kind === 'login' && (owner.boundNoteEntryId || owner.boundNoteId != null)" type="button" class="content-picker-item" data-pick-section="BOUND_NOTE" @click="openOptionalSection('BOUND_NOTE')">
              <EditorIconTile tone="secondary" size="36px" icon-size="20px" radius="11px"><EditorIcon name="field-note" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ tr('关联笔记') }}</strong><small>{{ tr('关联现有安全笔记') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
            <button type="button" class="content-picker-item" data-pick-section="MORE_OPTIONS" @click="openOptionalSection('MORE_OPTIONS')">
              <EditorIconTile tone="neutral" size="36px" icon-size="20px" radius="11px"><EditorIcon name="field-options" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ tr('更多选项') }}</strong><small>{{ tr('免解锁填写与归档') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
          </div>
        </section>

        <section class="content-picker-group">
          <h3>{{ tr('密钥与内容块') }}</h3>
          <div class="content-picker-list">
            <button v-for="item in blockPickerItems" :key="item.kind" type="button" class="content-picker-item" :data-pick-block="item.kind" @click="pickBlock(item.kind)">
              <EditorIconTile tone="tertiary" size="36px" icon-size="20px" radius="11px"><EditorIcon :name="item.icon" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ item.label }}</strong></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
          </div>
        </section>

        <section class="content-picker-group">
          <h3>{{ tr('独立完整副本') }}</h3>
          <div class="content-picker-list">
            <button v-for="item in walletPickerItems" :key="item.kind" type="button" class="content-picker-item" :data-pick-wallet="item.kind" @click="pickWallet(item.kind)">
              <EditorIconTile tone="secondary" size="36px" icon-size="20px" radius="11px"><EditorIcon :name="item.icon" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ item.label }}</strong><small>{{ tr('添加完整副本') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
          </div>
          <p class="editor-hint">{{ tr('副本独立保存，不会修改原银行卡、证件或笔记。已有卡面与附件引用会完整保留。') }}</p>
        </section>

        <section class="content-picker-group">
          <h3>{{ tr('凭据与排序') }}</h3>
          <div class="content-picker-list">
            <button v-if="webLogin && !projectGroups && canEditProject" type="button" class="content-picker-item" @click="pickAddAccount">
              <EditorIconTile tone="primary" size="36px" icon-size="20px" radius="11px"><EditorIcon name="group-accounts" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ !editing && form.loginType === 'PASSWORD' ? tr('添加凭据组') : tr('添加另一个账号') }}</strong></span>
              <EditorIcon class="content-picker-add" name="ui-plus" />
            </button>
            <button type="button" class="content-picker-item" @click="pickOrder">
              <EditorIconTile tone="neutral" size="36px" icon-size="20px" radius="11px"><EditorIcon name="sort-order" /></EditorIconTile>
              <span class="content-picker-copy"><strong>{{ tr('内容顺序') }}</strong><small>{{ tr('拖动手柄调整顺序，也可使用上下方向键。') }}</small></span>
              <EditorIcon class="content-picker-add" name="ui-chevron-right" />
            </button>
          </div>
        </section>
      </div>
    </m3e-dialog>
  </div>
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

.editor-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.editor-icon-trigger {
  width: 52px;
  height: 52px;
  flex: 0 0 52px;
  display: inline-grid;
  place-items: center;
  border: 0;
  border-radius: 999px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  cursor: pointer;
  transition:
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    transform 200ms cubic-bezier(0.32, 0.72, 0, 1);
}

.editor-icon-trigger:hover {
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  transform: scale(1.04);
}

.editor-icon-trigger:focus-visible {
  outline: 2px solid var(--md-sys-color-primary, var(--app-primary));
  outline-offset: 2px;
}

.editor-pill-field {
  flex: 1 1 auto;
  min-width: 0;
  --m3e-form-field-container-shape: 24px;
}

.editor-url-item {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.editor-url-rule-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  border-radius: 6px;
}

.editor-url-rule-panel.is-last {
  border-radius: 6px 6px 22px 22px;
}

.editor-url-rule-panel > m3e-form-field {
  flex: 1 1 12rem;
  min-width: 0;
  --m3e-form-field-container-shape: 14px;
}

.editor-rule-badge {
  border: 0;
  border-radius: 999px;
  padding: 3px 9px;
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  font: 500 0.72rem/1.3 var(--font-ui);
  cursor: pointer;
  white-space: nowrap;
}

.editor-inline-action-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-block: -4px;
}

.editor-inline-action-pair > m3e-button {
  width: 100%;
  --m3e-button-container-height: 40px;
}

.editor-inline-hint {
  margin-inline: 8px;
}

.editor-connected-embed {
  padding: 10px 12px;
  background: var(--md-sys-color-surface-container, var(--app-surface));
  border-radius: 6px;
}

.editor-member-stack {
  margin-top: 2px;
}

.editor-member-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-inline: 8px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--md-sys-color-primary, var(--app-primary));
}

.editor-centered-action {
  display: flex;
  justify-content: center;
  margin-block: -4px;
}

.editor-add-content-btn {
  width: 100%;
  --m3e-button-container-height: 46px;
  --m3e-button-shape-round: 999px;
}

.editor-active-content {
  display: grid;
  gap: 8px;
  min-width: 0;
  margin-top: 4px;
}

.editor-active-content.is-empty {
  margin-top: 0;
  gap: 0;
}

.editor-active-content-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-inline: 8px 2px;
}

.editor-active-content-head h3 {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--md-sys-color-primary, var(--app-primary));
}

.editor-order-trigger {
  min-height: 36px;
  --m3e-button-container-height: 36px;
}

.special-transfer-bar {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 20px;
  background: var(--md-sys-color-surface-container, var(--app-surface));
}

.special-transfer-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.special-transfer-bar img {
  max-width: 100%;
  justify-self: start;
  border-radius: 12px;
}

.bound-note-section {
  display: grid;
  gap: 12px;
}

@container vault-editor (max-width: 24rem) {
  .editor-inline-action-pair {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 420px) {
  .editor-inline-action-pair {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .editor-icon-trigger {
    transition: none;
    transform: none;
  }
}
</style>
