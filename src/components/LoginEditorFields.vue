<script setup lang="ts">
import InlinePasswordGenerator from "./InlinePasswordGenerator.vue";
import M3eIconBadge from "./M3eIconBadge.vue";
import { materialSelectTag, materialOptionTag } from "../lib/material-controls";
import { computed, ref } from "vue";
import { tr } from "../i18n";
import { translateRuntimeError } from "../i18n/runtime";
import type { LoginUriMatchType, ProviderAccount, SecureNoteItem, TotpItem, VaultItem } from "../core/model";
import type { LoginForm } from "../manager/login-form";
import ProjectCredentialEditor from "./ProjectCredentialEditor.vue";
import { supportsProjectMemberRemoval } from '../manager/project-removal-form';
import { projectCredentialFormGroups, startProjectCredentialGroups, projectCredentialContentTokens, updateProjectContentFields } from "../manager/project-credential-form";
import PasswordContentEditor from "./PasswordContentEditor.vue";
import EditorContentSection from "./EditorContentSection.vue";
import PasskeyBindings from "./PasskeyBindings.vue";
import CustomIconPicker from './CustomIconPicker.vue';
import CredentialTypeSelect from './CredentialTypeSelect.vue';
import type { CredentialCreateType } from '../manager/editor-types';
import SsoAccountPicker from './SsoAccountPicker.vue';
import WifiAdvancedFields from "./WifiAdvancedFields.vue";
import { boundNoteCandidates, boundNoteLogicalId } from "../core/bound-notes";
import { contentRank, isContentMetadata } from "../core/password-content";
import { isCredentialMetadata } from "../core/credential-fields";
import { hasAndroidUrlRules, readAndroidUrlRules } from '../core/url-rules';

const props = defineProps<{
  form: LoginForm;
  editing: boolean;
  owner?: VaultItem;
  providers: ProviderAccount[];
  totpItems: TotpItem[];
  items?: VaultItem[];
  sshFormatHint: string;
  nativeBitwardenSsh: boolean;
  qrDataUrl: string;
  qrError: string;
}>();
const emit = defineEmits<{ applyRaw: []; copyPayload: []; generateQr: []; clearQr: []; switchType: [type: CredentialCreateType] }>();
const barcodeMode = defineModel<"qr" | "code128">("barcodeMode", { required: true });
const reveal = ref(false);
const revealSsh = ref(false);
const form = props.form;
const projectGroups = computed(() => form.loginType === "PASSWORD" ? projectCredentialFormGroups(form) : undefined);
const projectTokens = computed(() => projectGroups.value ? projectCredentialContentTokens(form) : undefined);
const credentialLabels = computed(() => Object.fromEntries(projectGroups.value?.map((group, index) => [`CREDENTIAL:${group.id}`, group.label || tr('凭据组 {0}', {0: index + 1})]) ?? []));
const canEditProject = computed(() => !form.providerId || props.providers.some(p => p.id === form.providerId && ['local','mdbx2','monica-webdav','bitwarden','keepass'].includes(p.kind)));
const canRemoveOriginal = computed(() => supportsProjectMemberRemoval(form, props.owner?.kind === 'login' ? props.owner : undefined, props.providers));
const projectContentError = ref('');
function updateContent(fields: LoginForm['customFields']) {
  try { updateProjectContentFields(form, fields); projectContentError.value = ''; }
  catch (cause) { projectContentError.value = cause instanceof Error ? cause.message : String(cause); }
}
const noteLinkSupported = computed(() => props.providers.some(provider => provider.id === form.providerId && ['local','mdbx2','monica-webdav'].includes(provider.kind)));
const noteChoices = computed(() => boundNoteCandidates(props.owner || {providerRefs: props.providers.find(provider => provider.id === form.providerId)?.kind === 'local' ? [] : [{providerId:form.providerId}]}, props.items || []));
const selectedNote = computed(() => noteChoices.value.find(note => boundNoteLogicalId(note) === form.boundNoteEntryId));
const noteExcerpt = (note: SecureNoteItem) => {
  const text = note.content.replace(/\s+/g, ' ').trim();
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
};
function noteOptionLabel(note: SecureNoteItem) {
  if (noteChoices.value.filter(candidate => candidate.title === note.title).length < 2) return note.title;
  const excerpt = noteExcerpt(note);
  return excerpt ? `${note.title} · ${excerpt.slice(0, 56)}${excerpt.length > 56 ? '…' : ''}` : note.title;
}
function chooseNote(value: string) { form.boundNoteEntryId = value; form.boundNoteEdited = true; }
const webLogin = computed(() => form.loginType === "PASSWORD" || form.loginType === "SSO");
const entryType = computed({ get: () => webLogin.value ? "PASSWORD" : form.loginType, set: (value: LoginForm["loginType"]) => { form.loginType = value; reveal.value = false; emit("clearQr"); } });
function selectCredentialType(value: CredentialCreateType) {
  if (props.editing) return;
  if (value === 'api-token') emit('switchType', value);
  else entryType.value = value;
}
const urlRulesReadOnly = computed(() => hasAndroidUrlRules(form.customFields) && !readAndroidUrlRules(form.customFields));
const matchTypes = computed<LoginUriMatchType[]>(() => ['default', 'base-domain', 'host', ...(form.uriRules.some(rule => rule.matchType === 'domain') ? ['domain' as const] : []), 'starts-with', 'exact', 'regex', 'never']);
const matchLabel = (type: LoginUriMatchType) => ({ default: tr('默认'), "base-domain": tr('基础域名'), host: tr('完整主机名'), domain: tr('主机及子域（旧规则）'), "starts-with": tr('以此开头'), exact: tr('完全匹配'), regex: tr('正则表达式'), never: tr('从不匹配') })[type];
const ssoProviders = ["GOOGLE", "APPLE", "MICROSOFT", "GITHUB", "FACEBOOK", "TWITTER", "WECHAT", "QQ", "WEIBO", "OTHER"];
const rank = (token: string) => projectTokens.value?.indexOf(token) ?? contentRank(form.customFields, token);
const groupStartError = ref('');
const addGroupMember = () => {
  if ((!props.editing || props.providers.some(provider => provider.id === form.providerId && provider.kind === 'bitwarden')) && form.loginType === 'PASSWORD' && !form.groupMembers.length) {
    try { startProjectCredentialGroups(form); groupStartError.value = ''; }
    catch (cause) { groupStartError.value = cause instanceof Error ? cause.message : String(cause); }
  } else form.groupMembers.push({id:crypto.randomUUID(),username:"",password:""});
};
const ordinaryFields = computed(() => form.customFields.map((field,index)=>({field,index})).filter(({field}) => !isContentMetadata(field.name) && !isCredentialMetadata(field.name)));
const supplemental = [{ token: "PAYMENT", label: "银行卡与支付", fields: [["creditCardNumber","卡号"],["creditCardHolder","持卡人"],["creditCardExpiry","有效期"],["creditCardCVV","安全码"]] }, { token: "CONTACT", label: "个人信息", fields: [["email","邮箱"],["phone","电话"]] }, { token:"ADDRESS",label:"地址",fields:[["addressLine","街道地址"],["city","城市"],["state","州 / 省"],["zipCode","邮编"],["country","国家"]]}];
</script>

<template>
  <section class="editor-section editor-basics" :aria-label="tr('基本信息')">
    <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field editor-title-field"><label slot="label">{{ tr('名称 *') }}</label><input v-model="form.name" data-login-name autofocus autocomplete="off" :placeholder="tr('为这个项目起个名称')" /></m3e-form-field>
    <div class="editor-meta-grid">
      <CredentialTypeSelect v-if="!editing" :value="entryType" @select="selectCredentialType" />
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('保存到') }}</label><component :is="materialSelectTag" @input="form.providerId = ($event.target as HTMLElement &amp; { value: string }).value"  :disabled="editing"><component :is="materialOptionTag" :selected.prop="String(form.providerId ?? '') === String(provider.id)" v-for="provider in providers" :key="provider.id" :value="provider.id">{{ provider.kind === 'local' ? tr('Monica 本地库') : provider.name }}</component></component></m3e-form-field>
    </div>
  </section>

  <section v-if="webLogin" class="editor-section" :aria-label="tr('账号信息')">
    <div class="editor-section-head">
      <M3eIconBadge tone="primary" size="32px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="person" aria-hidden="true" /></M3eIconBadge>
      <h3>{{ tr('账号信息') }}</h3>
    </div>
    <ProjectCredentialEditor v-if="projectGroups" :form="form" :groups="projectGroups.filter(group => group.primary)" :group-labels="credentialLabels" :can-add="canEditProject" :can-remove-original="canRemoveOriginal" :editing="editing" />
    <div v-else class="editor-field-grid">
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('用户名') }}</label><input v-model="form.username" autocomplete="off" placeholder="name@example.com" /></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('密码') }}</label><input v-model="form.password" :aria-label="tr('密码')" :type="reveal ? 'text' : 'password'" autocomplete="new-password" /><m3e-button slot="suffix" variant="text" type="button" toggle :selected.prop="reveal" @beforeinput.prevent @click="reveal = !reveal">{{ reveal ? tr('隐藏') : tr('显示') }}</m3e-button></m3e-form-field>
      <InlinePasswordGenerator @use="form.password = $event" />
    </div>
    <div class="editor-websites editor-well">
      <div class="editor-well-head">
        <span class="editor-field-label">{{ tr('匹配网站（可选）') }}</span>
        <m3e-button variant="text" class="editor-text-action editor-well-add" type="button" :disabled="urlRulesReadOnly" @click="form.uriRules.push({ uri: '', matchType: 'base-domain' })"><m3e-icon slot="icon" name="add" />{{ tr('添加网址') }}</m3e-button>
      </div>
      <p v-if="urlRulesReadOnly" role="status" class="editor-hint">{{ tr('网址匹配规则暂不支持，原始数据已保留且不会自动推荐。') }}</p>
      <div v-for="(rule, index) in form.uriRules" :key="index" class="uri-rule-row">
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><label slot="label">{{ tr('网址 {0}', { 0: index + 1 }) }}</label><input v-model="rule.uri" :disabled="urlRulesReadOnly" :aria-label="tr('网址 {0}', { 0: index + 1 })" placeholder="https://example.com" autocomplete="off" /></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><label slot="label">{{ tr('网址 {0} 匹配方式', { 0: index + 1 }) }}</label><component :is="materialSelectTag" :disabled.prop="urlRulesReadOnly" @input="rule.matchType = ($event.target as HTMLElement &amp; { value: LoginUriMatchType }).value"  :aria-label="tr('网址 {0} 匹配方式', { 0: index + 1 })"><component :is="materialOptionTag" :selected.prop="String(rule.matchType ?? '') === String(type)" v-for="type in matchTypes" :key="type" :value="type">{{ matchLabel(type) }}</component></component></m3e-form-field>
        <m3e-icon-button type="button" :aria-label="tr('删除网址 {0}', { 0: index + 1 })" :disabled="urlRulesReadOnly" @click="form.uriRules.splice(index, 1)"><m3e-icon name="close" /></m3e-icon-button>
      </div>
      <p class="editor-hint">{{ tr('用户名、密码和网址均可留空。') }}</p>
    </div>
    <m3e-expansion-panel class="editor-disclosure"><span slot="header" class="editor-disclosure-head"><m3e-icon name="apps" aria-hidden="true" /><span>{{ tr('关联应用') }}</span></span><div class="editor-disclosure-body editor-field-grid">
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('应用名称') }}</label><input v-model="form.appName" autocomplete="off" /></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('应用包名') }}</label><input v-model="form.appPackageName" autocomplete="off" spellcheck="false" placeholder="com.example.app" /></m3e-form-field>
    </div></m3e-expansion-panel>
  </section>

  <section v-else-if="form.loginType === 'WIFI'" class="editor-section" :aria-label="tr('Wi-Fi 配置')">
    <div class="editor-section-head">
      <M3eIconBadge tone="secondary" size="32px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="wifi" aria-hidden="true" /></M3eIconBadge>
      <h3>{{ tr('Wi-Fi 配置') }}</h3>
    </div>
    <div class="editor-field-grid">
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">SSID</label><input v-model="form.wifi.ssid" autocomplete="off" /></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('安全类型') }}</label><component :is="materialSelectTag" @input="form.wifi.security = ($event.target as HTMLElement &amp; { value: LoginForm['wifi']['security'] }).value" ><component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === String('NONE')" value="NONE">{{ tr('开放网络') }}</component><component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === String('WEP')" value="WEP">WEP</component><component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === String('WPA_WPA2')" value="WPA_WPA2">WPA/WPA2</component><component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === String('WPA2_WPA3')" value="WPA2_WPA3">WPA2/WPA3</component><component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === String('WPA3')" value="WPA3">WPA3</component><component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === String('WPA2_ENTERPRISE')" value="WPA2_ENTERPRISE">{{ tr('WPA2 企业') }}</component><component :is="materialOptionTag" :selected.prop="String(form.wifi.security ?? '') === String('WPA3_ENTERPRISE')" value="WPA3_ENTERPRISE">{{ tr('WPA3 企业') }}</component></component></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field field-wide"><label slot="label">{{ tr('Wi-Fi 密码') }}</label><input v-model="form.wifiPassword" :aria-label="tr('Wi-Fi 密码')" :type="reveal ? 'text' : 'password'" autocomplete="new-password" /><m3e-button slot="suffix" variant="text" type="button" toggle :selected.prop="reveal" @beforeinput.prevent @click="reveal = !reveal">{{ reveal ? tr('隐藏') : tr('显示') }}</m3e-button></m3e-form-field>
      <InlinePasswordGenerator @use="form.wifiPassword = $event" />
    </div>
    <m3e-expansion-panel class="editor-disclosure"><span slot="header" class="editor-disclosure-head"><m3e-icon name="tune" aria-hidden="true" /><span>{{ tr('更多网络设置') }}</span></span><div class="editor-disclosure-body editor-field-grid">
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('企业身份（Identity）') }}</label><input v-model="form.username" autocomplete="off" /></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">BSSID</label><input v-model="form.wifi.bssid" autocomplete="off" /></m3e-form-field>
      <label v-choice-label class="favorite-row field-wide"><m3e-checkbox :checked.prop="form.wifi.hiddenNetwork" @input="form.wifi.hiddenNetwork = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span>{{ tr('隐藏网络') }}</span></label>
      <WifiAdvancedFields :wifi="form.wifi" />
      <m3e-expansion-panel class="special-advanced field-wide"><span slot="header">{{ tr('Android 原始元数据') }}</span><m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="never" class="field"><label slot="label">JSON</label><textarea v-model="form.wifiMetadataRaw" rows="6" spellcheck="false" /><small slot="hint">{{ tr('代理、静态 IP、EAP 和未来字段保留在此对象中；应用后同步到上方已知字段。') }}</small></m3e-form-field><m3e-button variant="tonal" type="button" @click="emit('applyRaw')">{{ tr('应用原始元数据') }}</m3e-button></m3e-expansion-panel>
    </div></m3e-expansion-panel>
  </section>

  <section v-else-if="form.loginType === 'SSH_KEY'" class="editor-section" :aria-label="tr('SSH 密钥')">
    <div class="editor-section-head">
      <M3eIconBadge tone="tertiary" size="32px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="terminal" aria-hidden="true" /></M3eIconBadge>
      <h3>{{ tr('SSH 密钥') }}</h3>
    </div>
    <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('OpenSSH 公钥') }}</label><textarea v-model="form.sshKey.publicKeyOpenSsh" rows="3" spellcheck="false" autocomplete="off" /></m3e-form-field>
    <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label"><span>{{ tr('OpenSSH 私钥') }}</span></label><m3e-button slot="suffix" variant="text" type="button" class="editor-text-action" toggle :selected.prop="revealSsh" @beforeinput.prevent @click="revealSsh = !revealSsh">{{ revealSsh ? tr('隐藏') : tr('显示') }}</m3e-button><textarea v-model="form.sshKey.privateKeyOpenSsh" :aria-label="tr('OpenSSH 私钥')" :class="{ 'concealed-secret': !revealSsh }" rows="5" spellcheck="false" autocomplete="off" /></m3e-form-field>
    <m3e-expansion-panel class="editor-disclosure"><span slot="header" class="editor-disclosure-head"><m3e-icon name="tune" aria-hidden="true" /><span>{{ tr('密钥信息与高级设置') }}</span></span><div class="editor-disclosure-body editor-field-grid">
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('算法') }}</label><input v-model="form.sshKey.algorithm" list="ssh-algorithms" autocomplete="off" :readonly="nativeBitwardenSsh" /><datalist id="ssh-algorithms"><option value="ED25519" /><option value="RSA" /></datalist></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('密钥位数') }}</label><input v-model.number="form.sshKey.keySize" type="number" min="0" step="1" inputmode="numeric" /></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field field-wide"><label slot="label">{{ tr('SHA-256 指纹') }}</label><input v-model="form.sshKey.fingerprintSha256" autocomplete="off" /></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('注释') }}</label><input v-model="form.sshKey.comment" autocomplete="off" /></m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('格式') }}</label><input v-model="form.sshKey.format" autocomplete="off" /></m3e-form-field>
      <p v-if="sshFormatHint" class="editor-hint field-wide">{{ sshFormatHint }}</p>
      <m3e-expansion-panel class="special-advanced field-wide"><span slot="header">{{ tr('Android 原始元数据') }}</span><m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="never" class="field"><label slot="label">JSON</label><textarea v-model="form.sshKeyDataRaw" rows="6" spellcheck="false" /><small slot="hint">{{ tr('未知字段逐项保留；应用后同步到上方已知字段。') }}</small></m3e-form-field><m3e-button variant="tonal" type="button" @click="emit('applyRaw')">{{ tr('应用原始元数据') }}</m3e-button></m3e-expansion-panel>
    </div></m3e-expansion-panel>
  </section>

  <section v-else-if="form.loginType === 'GPG_KEY' || form.loginType === 'API_KEY'" class="editor-section">
    <div class="editor-section-head">
      <M3eIconBadge tone="tertiary" size="32px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="key" aria-hidden="true" /></M3eIconBadge>
      <h3>{{ form.loginType === 'GPG_KEY' ? tr('GPG 密钥') : 'API Key' }}</h3>
    </div>
    <div class="editor-field-grid">
    <p v-if="form.gpgError" role="alert">{{ translateRuntimeError(form.gpgError) }} {{ tr('原始字段保留；请不要修改不支持的公钥数据。') }}</p>
    <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="field-wide"><label slot="label">{{ form.loginType==='GPG_KEY' ? tr('GPG 私钥') : 'API Key' }}</label><textarea v-model="form.password" :class="{'concealed-secret':!reveal}" :rows="form.loginType==='GPG_KEY'?5:2" autocomplete="off" spellcheck="false" /><m3e-button slot="suffix" type="button" variant="text" @click="reveal=!reveal">{{ reveal ? tr('隐藏') : tr('显示') }}</m3e-button></m3e-form-field>
    <template v-if="form.loginType==='GPG_KEY'"><m3e-form-field v-field-label variant="filled" hide-subscript="always"><label slot="label">{{ tr('GPG 公钥') }}</label><textarea v-model="form.gpgPublicKey" :readonly="Boolean(form.gpgError)" rows="5" spellcheck="false" /></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-subscript="always"><label slot="label">{{ tr('指纹') }}</label><input v-model="form.gpgFingerprint" :readonly="Boolean(form.gpgError)" /></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-subscript="always"><label slot="label">{{ tr('用户身份') }}</label><input v-model="form.gpgUserId" :readonly="Boolean(form.gpgError)" /></m3e-form-field></template>
    <m3e-form-field v-else v-field-label variant="filled" hide-subscript="always" class="field-wide"><label slot="label">{{ tr('API 地址') }}</label><input v-model="form.apiKeyUrl" placeholder="https://example.test/api" /></m3e-form-field>
    </div>
  </section>
  <section v-else-if="form.loginType === 'BARCODE'" class="editor-section">
    <div class="editor-section-head">
      <M3eIconBadge tone="secondary" size="32px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="qr_code_2" aria-hidden="true" /></M3eIconBadge>
      <h3>{{ tr('条码内容') }}</h3>
    </div>
    <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('条码内容') }}</label><textarea v-model="form.barcodeContent" rows="4" autocomplete="off" spellcheck="false" /></m3e-form-field>
  </section>

  <section v-if="webLogin && !projectGroups" class="editor-section editor-group-section">
    <div class="editor-section-head editor-section-head--split">
      <div class="editor-section-head-lead">
        <M3eIconBadge tone="secondary" size="32px" icon-size="18px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="group" aria-hidden="true" /></M3eIconBadge>
        <div class="editor-section-head-copy">
          <h3>{{ tr('同一项目的其他账号') }}</h3>
          <p class="editor-hint">{{ tr('只关联在此明确添加的成员；同标题的独立密码不会自动合并。') }}</p>
        </div>
      </div>
      <m3e-button v-if="canEditProject" type="button" variant="tonal" @click="addGroupMember"><m3e-icon slot="icon" name="add" />{{ !editing && form.loginType === 'PASSWORD' ? tr('添加凭据组') : tr('添加另一个账号') }}</m3e-button>
    </div>
    <div v-for="(member,index) in form.groupMembers" :key="member.id" class="editor-field-grid editor-well"><m3e-form-field v-field-label variant="filled" hide-subscript="always"><label slot="label">{{ tr('账号 {0}', { 0: index + 2 }) }}</label><input v-model="member.username" autocomplete="off" /></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-subscript="always"><label slot="label">{{ tr('密码 {0}', { 0: index + 2 }) }}</label><input v-model="member.password" type="password" autocomplete="new-password" /></m3e-form-field><InlinePasswordGenerator @use="member.password = $event" /><m3e-button v-if="!member.original" type="button" variant="text" @click="form.groupMembers.splice(index,1)">{{ tr('取消新增成员') }}</m3e-button></div>
    <p v-if="groupStartError" role="alert" class="form-error">{{ tr(groupStartError) }}</p>
  </section>
  <section class="editor-section editor-extras editor-content-list" :aria-label="tr('补充信息')">
    <h3 style="order:-2">{{ tr('补充信息') }}</h3>
    <PasswordContentEditor :fields="form.customFields" :providers="providers" :provider-id="form.providerId" :owner="owner" :project-tokens="projectTokens" :credential-labels="credentialLabels" @update="updateContent" />
    <p v-if="projectContentError" role="alert" class="form-error" style="order:-1">{{ tr(projectContentError) }}</p>
    <EditorContentSection v-for="group in projectGroups?.filter(group => !group.primary)" :key="group.id" :style="{order:rank(`CREDENTIAL:${group.id}`)}" :title="credentialLabels[`CREDENTIAL:${group.id}`] || tr('凭据组')" icon="key" :summary="tr('账号信息')">
    <ProjectCredentialEditor :form="form" :groups="[group]" :group-labels="credentialLabels" :can-add="canEditProject" :can-remove-original="canRemoveOriginal" :editing="editing" hide-add-group />
    </EditorContentSection>
    <EditorContentSection v-for="section in supplemental" :key="section.token" :style="{order:rank(section.token)}" :title="tr(section.label)" :icon="({PAYMENT: 'credit_card', CONTACT: 'person', ADDRESS: 'location_on'} as Record<string,string>)[section.token]" :summary="section.fields.some(([key]) => (form as any)[key]) ? tr('已配置') : tr('可选')"><div class="editor-disclosure-body editor-field-grid"><m3e-form-field v-for="[key,label] in section.fields" :key="key" v-field-label variant="filled"><label slot="label">{{ tr(label) }}</label><input v-model="(form as any)[key]" :type="key==='creditCardCVV'||key==='creditCardNumber' ? 'password':'text'" autocomplete="off" /></m3e-form-field></div></EditorContentSection>
    <EditorContentSection :style="{order:rank('AUTHENTICATOR')}" :title="tr('两步验证')" icon="verified_user" :summary="form.boundTotpItemId || form.totpSecret || form.passkeyBindings ? tr('已配置') : tr('可选')"><div class="editor-disclosure-body editor-field-grid">
      <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('绑定独立验证器') }}</label><component :is="materialSelectTag" @input="form.boundTotpItemId = ($event.target as HTMLElement &amp; { value: string }).value" ><component :is="materialOptionTag" :selected.prop="String(form.boundTotpItemId ?? '') === String('')" value="">{{ tr('不绑定独立项目') }}</component><component :is="materialOptionTag" :selected.prop="String(form.boundTotpItemId ?? '') === String(item.id)" v-for="item in totpItems" :key="item.id" :value="item.id">{{ item.title }} · {{ item.otpType || 'TOTP' }}</component></component></m3e-form-field>
      <m3e-form-field v-if="!projectGroups" v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('内嵌验证码密钥') }}</label><input v-model="form.totpSecret" type="password" autocomplete="new-password" :placeholder="tr('Base32 或 otpauth URI')" /></m3e-form-field>
      <p class="editor-hint field-wide">{{ tr('独立验证器优先；内嵌密钥仍完整保留。Passkey 和恢复备注可与验证码共存。') }}</p>
      <div class="field-wide"><h3>{{ tr('Passkey 绑定') }}</h3><PasskeyBindings :raw="form.passkeyBindings" editable @update="form.passkeyBindings=$event" /></div>
    </div></EditorContentSection>
    <EditorContentSection v-if="webLogin" :style="{order:8000}" :title="tr('登录方式')" icon="login" :neutral="form.loginType !== 'SSO'" :summary="form.loginType === 'SSO' ? tr('第三方登录') : tr('密码登录')"><div class="editor-disclosure-body editor-field-grid">
      <m3e-form-field v-field-label variant="filled" hide-required-marker class="field field-wide"><label slot="label">{{ tr('登录方式') }}</label><component :is="materialSelectTag" @input="form.loginType = ($event.target as HTMLElement &amp; { value: LoginForm['loginType'] }).value" ><component :is="materialOptionTag" :selected.prop="String(form.loginType ?? '') === String('PASSWORD')" value="PASSWORD">{{ tr('密码登录') }}</component><component :is="materialOptionTag" :selected.prop="String(form.loginType ?? '') === String('SSO')" value="SSO">{{ tr('第三方登录（SSO）') }}</component></component></m3e-form-field>
      <template v-if="form.loginType === 'SSO'"><m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('SSO 提供商') }}</label><input v-model="form.ssoProvider" list="sso-providers" autocomplete="off" placeholder="GOOGLE" /><datalist id="sso-providers"><option v-for="provider in ssoProviders" :key="provider" :value="provider" /></datalist></m3e-form-field><SsoAccountPicker :form="form" :owner="owner" :items="items || []" :providers="providers" /><p class="editor-hint field-wide">{{ tr('用于记录通过 Google、Apple 等账号登录的网站，与 Android 的第三方登录设置一致。') }}</p></template>
    </div></EditorContentSection>
    <EditorContentSection :style="{order:rank('CUSTOM_FIELDS')}" :title="tr('自定义字段')" icon="edit_note" :summary="ordinaryFields.length ? String(ordinaryFields.length) : tr('可选')"><div class="editor-disclosure-body">
      <div v-for="{field,index} in ordinaryFields" :key="index" class="custom-field-row"><m3e-form-field v-field-label variant="filled" hide-required-marker><label slot="label">{{ tr('自定义字段 {0} 名称', { 0: index + 1 }) }}</label><input v-model="field.name" :aria-label="tr('自定义字段 {0} 名称', { 0: index + 1 })" :placeholder="tr('字段名称')" /></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-required-marker><label slot="label">{{ tr('自定义字段 {0} 值', { 0: index + 1 }) }}</label><input v-model="field.value" :type="field.protected ? 'password' : 'text'" :aria-label="tr('自定义字段 {0} 值', { 0: index + 1 })" :placeholder="tr('字段值')" autocomplete="off" /></m3e-form-field><label v-choice-label class="compact-check"><m3e-checkbox :checked.prop="field.protected" @input="field.protected = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span>{{ tr('隐藏') }}</span></label><m3e-icon-button type="button" :aria-label="tr('删除自定义字段 {0}', { 0: index + 1 })" @click="form.customFields.splice(index, 1)"><m3e-icon name="close" /></m3e-icon-button></div>
      <m3e-button variant="text" class="editor-text-action" type="button" @click="form.customFields.push({ name: '', value: '', protected: false })"><m3e-icon slot="icon" name="add" />{{ tr('添加字段') }}</m3e-button>
    </div></EditorContentSection>
    <EditorContentSection v-if="!webLogin" :style="{order:8000}" :title="form.loginType === 'BARCODE' ? tr('复制与条码') : tr('复制与二维码')" icon="qr_code_2"><div class="editor-disclosure-body special-transfer">
      <m3e-radio-group v-if="form.loginType === 'BARCODE'" class="barcode-render-modes" :aria-label="tr('条码显示方式')"><label v-choice-label><m3e-radio :checked.prop="barcodeMode === 'qr'" @input="barcodeMode = 'qr'"   value="qr" @change="emit('clearQr')" /><span>QR</span></label><label v-choice-label><m3e-radio :checked.prop="barcodeMode === 'code128'" @input="barcodeMode = 'code128'"   value="code128" @change="emit('clearQr')" /><span>Code 128</span></label></m3e-radio-group>
      <div class="special-transfer-actions"><m3e-button variant="tonal" type="button" @click="emit('copyPayload')"><m3e-icon slot="icon" name="content_copy" />{{ tr('复制') }}</m3e-button><m3e-button variant="text" type="button" @click="emit('generateQr')"><m3e-icon slot="icon" name="qr_code_2" />{{ form.loginType === 'BARCODE' && barcodeMode === 'code128' ? tr('生成条码') : tr('生成二维码') }}</m3e-button></div>
      <img v-if="qrDataUrl" :class="{ 'barcode-linear-preview': form.loginType === 'BARCODE' && barcodeMode === 'code128' }" :src="qrDataUrl" :alt="form.loginType === 'BARCODE' ? `BARCODE ${barcodeMode === 'code128' ? tr('Code 128 条码') : tr('QR 二维码')}` : tr('{0} 二维码', { 0: form.loginType })" width="240" :height="form.loginType === 'BARCODE' && barcodeMode === 'code128' ? 96 : 240" />
      <p v-if="qrError" class="form-error" role="alert">{{ qrError }}</p>
    </div></EditorContentSection>
    <EditorContentSection :style="{order:rank('NOTES')}" :title="tr('笔记与恢复备注')" icon="note" :summary="form.notes || form.boundNoteEntryId ? tr('已配置') : tr('可选')">
    <section v-if="noteLinkSupported || owner?.boundNoteEntryId || owner?.boundNoteId != null" class="editor-section bound-note-section" :style="{order:rank('NOTES')}">
      <h3>{{ tr('关联笔记') }}</h3>
      <m3e-form-field v-if="noteLinkSupported" v-field-label variant="filled"><label slot="label">{{ tr('选择关联笔记') }}</label><component :is="materialSelectTag" @input="chooseNote(($event.target as HTMLElement & {value:string}).value)">
        <component :is="materialOptionTag" value="" :selected.prop="!form.boundNoteEntryId">{{ !form.boundNoteEntryId && owner?.boundNoteId != null && !form.boundNoteEdited ? tr('当前关联（尚未找到）') : tr('不关联笔记') }}</component>
        <component v-if="form.boundNoteEntryId && !noteChoices.some(note => boundNoteLogicalId(note) === form.boundNoteEntryId)" :is="materialOptionTag" :value="form.boundNoteEntryId" :selected.prop="true">{{ tr('当前关联（尚未找到）') }}</component>
        <component v-for="note in noteChoices" :is="materialOptionTag" :key="note.id" :class="{'bound-note-choice': Boolean(note.content)}" :value="boundNoteLogicalId(note)" :selected.prop="form.boundNoteEntryId === boundNoteLogicalId(note)">
          <span v-if="materialOptionTag === 'm3e-option' && note.content" class="bound-note-option-text"><span class="bound-note-option-title">{{ note.title }}</span> <span class="bound-note-option-excerpt">{{ noteExcerpt(note) }}</span></span>
          <template v-else>{{ noteOptionLabel(note) }}</template>
        </component>
      </component></m3e-form-field>
      <div v-if="selectedNote" class="bound-note-preview">
        <m3e-icon name="note" aria-hidden="true" />
        <div><strong>{{ selectedNote.title }}</strong><p v-if="selectedNote.content">{{ noteExcerpt(selectedNote) }}</p></div>
      </div>
      <m3e-button v-if="noteLinkSupported && (form.boundNoteEntryId || owner?.boundNoteId != null)" type="button" variant="text" @click="chooseNote('')">{{ tr('解除笔记关联') }}</m3e-button>
      <p v-if="!noteLinkSupported">{{ tr('此来源暂不支持修改笔记关联，原有关联已保留。') }}</p>
    </section>
    <m3e-form-field v-field-label variant="filled" hide-required-marker class="field editor-notes"><label slot="label">{{ tr('恢复备注与笔记') }}</label><textarea v-model="form.notes" rows="3" :placeholder="tr('可选备注')" /></m3e-form-field>
    </EditorContentSection>

    <EditorContentSection :style="{order:8500}" :title="tr('项目图标')" icon="image" :summary="form.customIconType && form.customIconType !== 'NONE' ? tr('已配置') : tr('跟随网站')">
    <CustomIconPicker :form="form" :keepass="providers.some(provider => provider.id === form.providerId && provider.kind === 'keepass')" />
    </EditorContentSection>
    <EditorContentSection :style="{order:9000}" :title="tr('更多选项')" icon="tune" :summary="form.archived ? tr('归档并停止自动填充') : form.favorite ? tr('收藏并优先显示') : tr('可选')"><div class="editor-disclosure-body">
    <label v-choice-label class="favorite-row"><m3e-checkbox :checked.prop="form.favorite" @input="form.favorite = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span>{{ tr('收藏并优先显示') }}</span></label>
      <label v-choice-label v-if="form.loginType === 'PASSWORD' && !form.archived" class="locked-autofill-option"><m3e-checkbox :checked.prop="form.allowLockedAutofill" @input="form.allowLockedAutofill = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span><strong>{{ tr('允许免解锁填写') }}</strong><small>{{ tr('在此浏览器保存独立加密副本。锁定后，使用此浏览器的人仍可点击填写该账号的用户名和密码；验证码和 Passkey 仍需解锁。') }}</small></span></label>
      <label v-choice-label class="favorite-row"><m3e-checkbox :checked.prop="form.archived" @input="form.archived = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span>{{ tr('归档并停止自动填充') }}</span></label>
    </div></EditorContentSection>
  </section>
</template>

<style scoped>
/* Let translated actions wrap below the heading instead of shrinking their labels. */
.editor-section-head--split {
  flex-wrap: wrap;
}
.editor-section-head--split > .editor-section-head-lead {
  flex: 1 1 16rem;
  min-width: 0;
}
.editor-section-head--split > m3e-button {
  flex: 0 0 auto;
  max-width: 100%;
}
@container vault-editor (max-width: 36rem) {
  .editor-section-head--split > m3e-button { flex-basis: 100%; }
}
@media (max-width: 580px) {
  .editor-section-head--split > m3e-button { flex-basis: 100%; }
}
</style>
