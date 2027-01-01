<script setup lang="ts">
import { writeSecretClipboard } from '../lib/secret-clipboard';
import { CARD_NAMES, PROFILE_NAMES, PROFILE_EXTRAS, ADDRESS_EXTRAS, PROFILE_LABELS } from "../core/profile-fields";
import { BILLING_ADDRESS_FIELDS, readBillingAddress, type BillingAddressField } from "../core/billing-address";
import PasskeyBindings from "./PasskeyBindings.vue";
import { tr, locale } from '../i18n';
import { translateRuntimeError } from '../i18n/runtime';

import { computed, reactive, ref, useId } from "vue";
import type { LoginItem, ProviderAccount, TotpItem, VaultItem } from "../core/model";
import { findBoundTotpItem } from "../core/login-otp";
import { itemIcon, itemKindLabel } from "../manager/item-metadata";
import PasskeyStatus from './PasskeyStatus.vue';
import { parseSshKeyMetadata, parseWifiMetadata } from "../core/special-login";
import { wifiAdvancedDetailFields } from "../core/wifi-settings";
import PasswordTags from './PasswordTags.vue';
import { nativeKeePassTags, passwordProjectTags } from '../core/password-tags';
import TotpCodeCell from "./TotpCodeCell.vue";
import WebsiteIcon from "./WebsiteIcon.vue";
import M3eIconBadge from "./M3eIconBadge.vue";
import { vaultItemTone } from "../lib/m3e-icon-tones";
import ProtectedValue from "./ProtectedValue.vue";
import AttachmentPreview from "./AttachmentPreview.vue";
import WalletCardFace from "./WalletCardFace.vue";
import { resolveBoundNote } from "../core/bound-notes";
import { resolveSsoAccount } from "../core/sso-links";
import PasswordContentDetail from "./PasswordContentDetail.vue";
import { contentRank, isContentMetadata } from "../core/password-content";
import { readGpgFields, isCredentialMetadata } from "../core/credential-fields";
import { passwordGroupMembers } from "../core/password-groups";
import { passwordProjectGroups } from "../core/password-project-view";
import ProjectCredentialNavigation from './ProjectCredentialNavigation.vue';
import PasswordHistoryDetail from './PasswordHistoryDetail.vue';
import { readProjectCredential } from '../core/project-credentials';
import { effectiveLoginUriRules } from '../core/url-rules';
import { WALLET_TEMPLATE_LABELS, WALLET_PASS_FIELD_LABELS, isWalletPass } from '../core/wallet-pass';

const props = defineProps<{
  item: VaultItem;
  items: VaultItem[];
  providers: ProviderAccount[];
  consumeOtp: (item: LoginItem | TotpItem) => Promise<void>;
  readOnly?: boolean;
  draft?: boolean;
  sideSheet?: boolean;
  initialFocus?: 'otp' | 'passkey';
  attachmentOwner?: VaultItem;
  deleteHistory?: (item: LoginItem, index: number) => Promise<void>;
}>();
const emit = defineEmits<{ close: []; edit: [item: VaultItem]; open: [item: VaultItem]; detach: [item: LoginItem] }>();

interface DetailField {
  id?: string;
  label: string;
  value: string;
  secret?: boolean;
  showLastFour?: boolean;
  href?: string;
  mono?: boolean;
  otp?: boolean;
  custom?: boolean;
  compact?: boolean;
  secondary?: boolean;
  section?: string;
}

const revealed = reactive(new Set<string>());
const status = ref("");

const editable = computed(() => !props.readOnly && !props.item.deletedAt && props.item.kind !== "passkey" && props.item.kind !== "opaque");
const members = computed(() => props.item.kind === "login" ? passwordGroupMembers(props.item, props.items) : []);
const projectGroups = computed(() => passwordProjectGroups(members.value));
const selectedPasswordLabel = computed(() => {
  const groupIndex = projectGroups.value?.findIndex(group => group.rows.some(row => row.item.id === props.item.id)) ?? -1;
  if (groupIndex < 0) return tr('主要信息');
  const group = projectGroups.value![groupIndex];
  return tr('{0} · 密码 {1}', {0: group.label || tr('凭据组 {0}', {0: groupIndex + 1}), 1: group.rows.findIndex(row => row.item.id === props.item.id) + 1});
});
const canDetach = computed(() => editable.value && members.value.length > 1 && props.item.providerRefs.every(ref => props.providers.some(provider => provider.id === ref.providerId && ["local", "mdbx2", "monica-webdav"].includes(provider.kind))));
const cardFace = computed(() => ["card","identity","billing-address"].includes(props.item.kind) ? (props.item as import('../core/model').CardItem).cardFace : undefined);
const linkedNote = computed(() => props.item.kind === "login" ? resolveBoundNote(props.item, props.items) : undefined);
const noteOpen = ref(false);
const nestedTitleId = `vault-detail-title-${useId()}`;
const titleId = computed(() => props.readOnly ? nestedTitleId : "vault-detail-title");
const rank = (token: string) => props.item.kind === "login" ? contentRank(props.item.customFields, token) : 0;
const safeHref = (href: string) => { try { return /^https?:$/.test(new URL(href).protocol); } catch { return false; } };
const providerName = computed(() => {
  const provider = props.providers.find((candidate) => candidate.id === props.item.providerRefs[0]?.providerId);
  return provider && provider.kind !== 'local' ? provider.name || tr('Monica 本地库') : tr('Monica 本地库');
});
const stateLabel = computed(() => props.item.deletedAt ? tr('在回收站') : props.item.archivedAt ? tr('已归档') : props.item.favorite ? tr('已收藏') : '');
const detailType = computed(() => props.item.kind === 'identity' && isWalletPass(props.item) ? tr(WALLET_TEMPLATE_LABELS[props.item.walletTemplate!] ?? '卡包') : props.item.kind === "login" ? ({ WIFI: "Wi-Fi", SSH_KEY: tr('SSH 密钥'), GPG_KEY: tr('GPG 密钥'), API_KEY: "API Key", BARCODE: tr('条码') } as Record<string, string>)[props.item.loginType || ""] || itemKindLabel(props.item.kind) : itemKindLabel(props.item.kind));
const detailIcon = computed(() => props.item.kind === "login" ? ({ WIFI: "wifi", SSH_KEY: "terminal", BARCODE: "qr_code_2" } as Record<string, string>)[props.item.loginType || ""] || itemIcon(props.item.kind) : itemIcon(props.item.kind));
const tags = computed(() => props.item.kind === 'login' ? passwordProjectTags(members.value) : nativeKeePassTags(props.item));
const detailTone = computed(() => vaultItemTone(props.item.kind, props.item.kind === "totp" && props.item.otpType === "STEAM"));
const isFavoriteBadge = computed(() => !props.item.deletedAt && !props.item.archivedAt && Boolean(props.item.favorite));
const otpSource = computed(() => props.item.kind === "totp" ? props.item : props.item.kind === "login" ? findBoundTotpItem(props.item, props.items) || props.item : undefined);

function isHidden(field: DetailField): boolean {
  return Boolean(field.secret) && !revealed.has(field.id || field.label);
}

function maskedDisplay(field: DetailField): string {
  if (!field.showLastFour) return "••••••••";
  const compact = field.value.replace(/\s+/g, "");
  const suffix = compact.slice(-4);
  return suffix ? `•••••••• ${suffix}` : "••••••••";
}

function toggleSecret(field: DetailField) {
  const key = field.id || field.label;
  if (revealed.has(key)) revealed.delete(key);
  else revealed.add(key);
}

async function copyField(field: DetailField) {
  try {
    await writeSecretClipboard(field.value);
    status.value = tr('已复制{0}。', { 0: field.label });
  } catch {
    status.value = tr('复制失败，请手动选择内容。');
  }
}

function formatDateTime(value: string | undefined): string {
  return value ? new Date(value).toLocaleString(locale.value, { dateStyle: "medium", timeStyle: "short" }) : "";
}

function cardAddressFields(value: string | undefined): DetailField[] {
  if (!value) return [];
  const address = readBillingAddress(value);
  const rows: DetailField[] = address.editable ? (Object.keys(BILLING_ADDRESS_FIELDS) as BillingAddressField[]).filter(key => address.fields[key] !== "").map(key => ({secondary:true,label:`${tr('账单地址')} · ${tr(BILLING_ADDRESS_FIELDS[key])}`,value:address.fields[key]})) : [];
  rows.push({secondary:true,label:tr('账单地址 JSON'),value,secret:true,mono:true});
  return rows;
}

const fields = computed<DetailField[]>(() => {
  const item = props.item;
  switch (item.kind) {
    case "opaque": return [];
    case "api-token": return [
      { label: tr('服务商'), value: item.provider },
      { label: tr('API 密钥'), value: item.token, secret: true, mono: true },
      ...(item.apiBase ? [{ label: tr('API 地址'), value: item.apiBase, href: item.apiBase }] : []),
      ...item.customFields.map(field => ({ label: field.name, value: field.value, secret: field.protected, custom: true }))
    ];
    case "login": {
      const rows: DetailField[] = [];
      const wifi = item.loginType === "WIFI" ? parseWifiMetadata(item.wifiMetadata) : undefined;
      const ssh = item.loginType === "SSH_KEY" ? parseSshKeyMetadata(item.sshKeyData) : undefined;
      if (item.loginType === "WIFI") {
        if (wifi?.ssid) rows.push({ label: tr('网络名称'), value: wifi.ssid });
        if (wifi?.security) rows.push({ label: tr('安全类型'), value: wifi.security });
        if (wifi?.bssid) rows.push({ secondary: true, label: "BSSID", value: wifi.bssid, mono: true });
        if (wifi) rows.push({ secondary: true, label: tr('隐藏网络'), value: wifi.hiddenNetwork ? tr('是') : tr('否') });
        if (wifi) rows.push(...wifiAdvancedDetailFields(wifi).map(field => ({ ...field, label: tr(field.label), secondary: true })));
      }
      if (item.loginType !== "BARCODE" && item.loginType !== "SSH_KEY" && item.username) rows.push({ label: tr('用户名'), value: item.username });
      if (item.password) rows.push({ label: item.loginType === "WIFI" ? tr('Wi-Fi 密码') : item.loginType === "BARCODE" ? tr('条码内容') : item.loginType === "GPG_KEY" ? tr('GPG 私钥') : item.loginType === "API_KEY" ? "API Key" : tr('密码'), value: item.password, secret: true, mono: item.loginType === "BARCODE" });
      if (item.loginType === "SSH_KEY") {
        if (ssh?.algorithm) rows.push({ secondary: true, label: tr('算法'), value: ssh.algorithm });
        if (ssh?.keySize) rows.push({ secondary: true, label: tr('密钥位数'), value: String(ssh.keySize) });
        if (ssh?.fingerprintSha256) rows.push({ secondary: true, label: tr('指纹'), value: ssh.fingerprintSha256, mono: true });
        if (ssh?.publicKeyOpenSsh) rows.push({ label: tr('公钥'), value: ssh.publicKeyOpenSsh, mono: true });
        if (ssh?.privateKeyOpenSsh) rows.push({ label: tr('OpenSSH 私钥'), value: ssh.privateKeyOpenSsh, secret: true, mono: true });
        if (ssh?.comment) rows.push({ secondary: true, label: tr('注释'), value: ssh.comment });
      }
      if (item.loginType === "SSO") {
        if (item.ssoProvider) rows.push({ label: tr('SSO 提供商'), value: item.ssoProvider });
        if (item.ssoRefLogicalId || item.ssoRefEntryId != null) {
          const account = resolveSsoAccount(item, props.items);
          rows.push({ label: tr('关联账号'), value: account ? [account.title, account.username].filter(Boolean).join(' · ') : tr('当前关联（尚未找到）') });
        }
      }
      const credentialNote = readProjectCredential(item.customFields)?.note;
      if (credentialNote?.trim()) rows.push({ label: tr('凭据备注'), value: credentialNote });
      if (item.totpSecret || item.boundTotpItemId || otpSource.value?.kind === "totp") rows.push({ label: tr('动态验证码'), value: "", otp: true, section: "AUTHENTICATOR" });
      if (item.loginType === "GPG_KEY") { try { const gpg = readGpgFields(item.customFields); rows.push({label:tr('GPG 公钥'),value:gpg.publicKey,mono:true},{label:tr('指纹'),value:gpg.fingerprint},{label:tr('用户身份'),value:gpg.userId}); } catch { rows.push({label:tr('GPG 公钥状态'),value:tr('分段或版本不受支持；原始字段完整保留。')}); } }
      if (item.loginType === "API_KEY") rows.push({label:"API 地址",value:item.customFields.find(field=>field.name==="monica_api_key_url")?.value||""});
      for (const [key,label,section] of [["email","邮箱","CONTACT"],["phone","电话","CONTACT"],["addressLine","街道地址","ADDRESS"],["city","城市","ADDRESS"],["state","州 / 省","ADDRESS"],["zipCode","邮编","ADDRESS"],["country","国家","ADDRESS"],["creditCardNumber","卡号","PAYMENT"],["creditCardHolder","持卡人","PAYMENT"],["creditCardExpiry","有效期","PAYMENT"],["creditCardCVV","安全码","PAYMENT"]]) { const value = item[key as keyof LoginItem]; if(typeof value === "string" && value) rows.push({label:tr(label),value,section,secret:key==="creditCardNumber"||key==="creditCardCVV"}); }
      for (const rule of effectiveLoginUriRules(item)) rows.push({ label: tr('网址'), value: rule.uri, ...(rule.matchType === 'regex' || rule.matchType === 'never' ? {} : { href: rule.uri }), section: "WEBSITES" });
      if (item.appName) rows.push({ secondary: true, label: tr('应用名称'), value: item.appName });
      if (item.appPackageName) rows.push({ secondary: true, label: tr('应用包名'), value: item.appPackageName, mono: true });
      for (const field of item.customFields.filter(field=>!isContentMetadata(field.name)&&!isCredentialMetadata(field.name))) rows.push({ label: field.name, value: field.value, secret: field.protected, mono: field.fieldType === "HIDDEN", custom: true });
      return rows;
    }
    case "card": {
      const rows = [
        item.cardholderName && { label: tr('持卡人'), value: item.cardholderName },
        ...CARD_NAMES.map(key => item[key] && { secondary: true, label: tr(PROFILE_LABELS[key]), value: item[key] }),
        item.number && { label: tr('卡号'), value: item.number, secret: true, showLastFour: true, mono: true },
        (item.expiryMonth || item.expiryYear) && { label: tr('有效期'), value: [item.expiryMonth, item.expiryYear].filter(Boolean).join(" / ") },
        item.securityCode && { label: tr('安全码'), value: item.securityCode, secret: true, compact: true },
        item.brand && { label: tr('卡组织'), value: item.brand },
        item.bankName && { secondary: true, label: tr('发卡银行'), value: item.bankName },
        item.cardType && { secondary: true, label: tr('卡类型'), value: ({ CREDIT: tr('信用卡'), DEBIT: tr('借记卡'), PREPAID: tr('预付卡') } as Record<string, string>)[item.cardType] || item.cardType },
        item.nickname && { secondary: true, label: tr('昵称'), value: item.nickname },
        (item.validFromMonth || item.validFromYear) && { secondary: true, label: tr('生效日期'), value: [item.validFromMonth, item.validFromYear].filter(Boolean).join(" / ") },
        item.pin && { secondary: true, label: "PIN", value: item.pin, secret: true, compact: true },
        item.iban && { secondary: true, label: "IBAN", value: item.iban, mono: true },
        item.swiftBic && { secondary: true, label: "SWIFT/BIC", value: item.swiftBic, mono: true },
        item.routingNumber && { secondary: true, label: tr('路由号'), value: item.routingNumber, mono: true },
        item.accountNumber && { secondary: true, label: tr('账号'), value: item.accountNumber, secret: true, showLastFour: true, mono: true },
        item.branchCode && { secondary: true, label: tr('分行代码'), value: item.branchCode },
        item.currency && { secondary: true, label: tr('币种'), value: item.currency },
        item.customerServicePhone && { secondary: true, label: tr('客服电话'), value: item.customerServicePhone }
      ].filter(Boolean) as DetailField[];
      rows.push(...cardAddressFields(item.billingAddress));
      for (const field of item.customFields || []) rows.push({ label: field.name, value: field.value, secret: field.protected, custom: true });
      return rows;
    }
    case "identity": {
      if (isWalletPass(item)) return [
        { label: tr('卡包模板'), value: tr(WALLET_TEMPLATE_LABELS[item.walletTemplate!] ?? item.walletTemplate!) },
        { label: tr('卡号或票号'), value: item.documentNumber, secret: true, showLastFour: true, mono: true },
        { label: tr('持有人'), value: item.fullName },
        { label: tr('发行方'), value: item.issuedBy ?? '' },
        { label: tr('有效期至'), value: item.expiryDate ?? '' },
        ...Object.entries(item.walletFields ?? {}).map(([key, value]) => ({ label: tr(WALLET_PASS_FIELD_LABELS[key] ?? key), value })),
        ...(item.customFields ?? []).map(field => ({ label: field.name, value: field.value, secret: field.protected, custom: true }))
      ].filter(field => Boolean(field.value));
      const typeLabels = { ID_CARD: tr('身份证'), PASSPORT: tr('护照'), DRIVER_LICENSE: tr('驾驶证'), SOCIAL_SECURITY: tr('社会保障号'), OTHER: tr('其他证件') } as Record<string, string>;
      const rows = [
        { label: tr('证件类型'), value: typeLabels[item.documentType] || item.documentType },
        item.documentNumber && { label: tr('证件号码'), value: item.documentNumber, secret: true, showLastFour: true, mono: true },
        item.fullName && { label: tr('姓名'), value: item.fullName },
        item.documentTitle && { secondary: true, label: tr('人物称谓'), value: item.documentTitle },
        ...([...PROFILE_NAMES, ...PROFILE_EXTRAS]).map(key => item[key] && { secondary: true, label: tr(PROFILE_LABELS[key]), value: item[key] }),
        item.birthDate && { secondary: true, label: tr('出生日期'), value: item.birthDate },
        item.issuedDate && { secondary: true, label: tr('签发日期'), value: item.issuedDate },
        item.expiryDate && { label: tr('有效期至'), value: item.expiryDate },
        item.issuedBy && { secondary: true, label: tr('签发机关'), value: item.issuedBy },
        item.nationality && { secondary: true, label: tr('国籍'), value: item.nationality },
        item.company && { secondary: true, label: tr('公司'), value: item.company },
        item.username && { secondary: true, label: tr('用户名'), value: item.username },
        item.ssn && { secondary: true, label: "SSN", value: item.ssn, secret: true, mono: true },
        item.passportNumber && { secondary: true, label: tr('护照号'), value: item.passportNumber, secret: true, mono: true },
        item.licenseNumber && { secondary: true, label: tr('驾照号'), value: item.licenseNumber, secret: true, mono: true },
        item.email && { secondary: true, label: tr('邮箱'), value: item.email },
        item.phone && { secondary: true, label: tr('电话'), value: item.phone },
        item.additionalInfo && { secondary: true, label: tr('补充信息'), value: item.additionalInfo }
      ].filter(Boolean) as DetailField[];
      for (const [key, label] of Object.entries(BILLING_ADDRESS_FIELDS)) {
        const value = item.address?.[key as BillingAddressField];
        if (value) rows.push({ section: 'ADDRESS', label: tr(label), value });
        if (key === 'apartment' && item.address3) rows.push({ section: 'ADDRESS', label: tr('地址第三行'), value: item.address3 });
      }
      // Imported identities can carry distinct address contacts. Do not hide
      // them or synthesize them from the person's primary identity fields.
      for (const [key, label] of [['fullName', '姓名'], ['company', '公司'], ['email', '邮箱'], ['phone', '电话']] as const) {
        const value = item.address?.[key];
        if (value && value !== item[key]) rows.push({ section: 'ADDRESS', label: `${tr('地址')} · ${tr(label)}`, value });
      }
      for (const field of item.customFields || []) rows.push({ label: field.name, value: field.value, secret: field.protected, custom: true });
      return rows;
    }
    case "billing-address": {
      const rows = [
        ...ADDRESS_EXTRAS.map(key => item[key] && { secondary: true, label: tr(PROFILE_LABELS[key]), value: item[key] }),
        item.fullName && { label: tr('姓名'), value: item.fullName },
        item.company && { label: tr('公司'), value: item.company },
        item.streetAddress && { label: tr('街道地址'), value: item.streetAddress },
        item.apartment && { label: tr('公寓/单元'), value: item.apartment },
        item.city && { label: tr('城市'), value: item.city },
        item.stateProvince && { label: tr('省/州'), value: item.stateProvince },
        item.postalCode && { label: tr('邮编'), value: item.postalCode, mono: true },
        item.country && { label: tr('国家/地区'), value: item.country },
        item.phone && { label: tr('电话'), value: item.phone },
        item.email && { label: tr('邮箱'), value: item.email }
      ].filter(Boolean) as DetailField[];
      if (item.isDefault) rows.push({ label: tr('默认地址'), value: tr('是') });
      for (const field of item.customFields || []) rows.push({ label: field.name, value: field.value, secret: field.protected, custom: true });
      return rows;
    }
    case "payment-account": {
      const rows = [
        item.paymentType && { label: tr('支付类型'), value: item.paymentType },
        item.provider && { label: tr('服务商'), value: item.provider },
        item.accountName && { label: tr('账户名'), value: item.accountName },
        item.accountHolderName && { label: tr('持有人'), value: item.accountHolderName },
        item.username && { secondary: true, label: tr('用户名'), value: item.username },
        item.accountId && { label: tr('账户 ID'), value: item.accountId, mono: true },
        item.maskedAccountNumber && { label: tr('账号'), value: item.maskedAccountNumber, mono: true },
        item.linkedCardLast4 && { secondary: true, label: tr('关联卡尾号'), value: item.linkedCardLast4, mono: true },
        item.routingNumber && { secondary: true, label: tr('路由号'), value: item.routingNumber, mono: true },
        item.iban && { secondary: true, label: "IBAN", value: item.iban, secret: true, mono: true },
        item.swiftBic && { secondary: true, label: "SWIFT/BIC", value: item.swiftBic, mono: true },
        item.website && { secondary: true, label: tr('网站'), value: item.website, href: item.website },
        item.currency && { secondary: true, label: tr('币种'), value: item.currency },
        item.email && { secondary: true, label: tr('邮箱'), value: item.email },
        item.phone && { secondary: true, label: tr('电话'), value: item.phone }
      ].filter(Boolean) as DetailField[];
      if (item.billingAddress) rows.push({ secondary: true, label: tr('账单地址'), value: item.billingAddress, mono: true });
      if (item.paymentNotes) rows.push({ secondary: true, label: tr('备注'), value: item.paymentNotes });
      if (item.isDefault) rows.push({ secondary: true, label: tr('默认支付'), value: tr('是') });
      for (const field of item.customFields || []) rows.push({ label: field.name, value: field.value, secret: field.protected, custom: true });
      return rows;
    }
    case "secure-note":
      return (item.customFields || []).map(field => ({ label: field.name, value: field.value, secret: field.protected, custom: true }));
    case "totp": {
      const typeLabels = { TOTP: "TOTP", HOTP: "HOTP", STEAM: "Steam Guard", YANDEX: "Yandex Key", MOTP: "mOTP" } as Record<string, string>;
      const rows: DetailField[] = [
        { label: tr('动态验证码'), value: "", otp: true },
        { label: tr('类型'), value: typeLabels[item.otpType || "TOTP"] || item.otpType || "TOTP" },
        item.issuer && { label: tr('签发方'), value: item.issuer },
        item.accountName && { label: tr('账户'), value: item.accountName },
        { secondary: true, label: tr('密钥'), value: item.secret, secret: true, mono: true },
        { secondary: true, label: tr('算法'), value: item.algorithm },
        { secondary: true, label: tr('位数'), value: String(item.digits) },
        item.otpType === "HOTP" ? { secondary: true, label: tr('计数器'), value: String(item.counter ?? 0) } : { secondary: true, label: tr('周期'), value: tr('{0} 秒', { 0: item.period }) },
        item.pin && { secondary: true, label: "PIN", value: item.pin, secret: true }
      ].filter(Boolean) as DetailField[];
      return rows;
    }
    case "passkey": {
      const rows: DetailField[] = [
        item.rpId && { label: tr('网站域名（RP ID）'), value: item.rpId, mono: true },
        item.rpName && { label: tr('站点名称'), value: item.rpName },
        (item.userName || item.userDisplayName) && { label: tr('用户'), value: item.userName || item.userDisplayName },
        item.credentialId && { secondary: true, label: tr('凭证 ID'), value: item.credentialId, mono: true },
        { secondary: true, label: tr('算法'), value: item.keyAlgorithm || String(item.algorithm) },
        item.transports?.length && { secondary: true, label: tr('传输方式'), value: item.transports.join(" · ") },
        item.aaguid && { secondary: true, label: "AAGUID", value: item.aaguid, mono: true },
        item.lastUsedAt && { label: tr('最近使用'), value: formatDateTime(item.lastUsedAt) },
        item.useCount != null && { label: tr('使用次数'), value: String(item.useCount) },
        item.discoverable != null && { secondary: true, label: tr('可发现凭据'), value: item.discoverable ? tr('是') : tr('否') },
        item.userVerificationRequired != null && { secondary: true, label: tr('需要用户验证'), value: item.userVerificationRequired ? tr('是') : tr('否') }
      ].filter(Boolean) as DetailField[];
      return rows;
    }
    default:
      // Unrendered or future item kinds show no detail fields.
      return [];
  }
});

const noteContent = computed(() => props.item.kind === "secure-note" ? props.item.content : "");
const noteTags = computed(() => props.item.kind === "secure-note" ? props.item.tags || [] : []);
const fieldSections = computed(() => {
  const indexed = fields.value.map((field, index) => ({
    ...field,
    id: `${props.item.id}-${index}`,
    wide: Boolean((field.secret && !field.compact) || field.href || field.otp || field.value.length > 28 || field.value.includes("\n"))
  }));
  return [
    { id: "primary", order: -2, title: selectedPasswordLabel.value, collapsible: false, fields: indexed.filter(field => !field.custom && !field.secondary && !field.section) },
    { id: "websites", order: -1, title: tr('匹配网站'), collapsible: false, fields: indexed.filter(field => field.section === "WEBSITES") },
    { id: "secondary", order: -1, title: tr('更多信息'), collapsible: true, fields: indexed.filter(field => !field.custom && field.secondary && !field.section) },
    { id: "custom", order: rank("CUSTOM_FIELDS"), title: tr('自定义字段'), collapsible: true, fields: indexed.filter(field => field.custom) },
    ...[["AUTHENTICATOR","验证码"],["PAYMENT","支付信息"],["CONTACT","个人信息"],["ADDRESS","地址"]].map(([id,title])=>({id,title:tr(title),order:rank(id),collapsible:false,fields:indexed.filter(field=>field.section===id)}))
  ].filter(section => section.fields.length).map(section => {
    // Keep short fields in pairs without leaving a half-empty row before a wide value.
    let unpaired: (typeof indexed)[number] | undefined;
    for (const field of section.fields) {
      if (field.wide) {
        if (unpaired) unpaired.wide = true;
        unpaired = undefined;
      } else unpaired = unpaired ? undefined : field;
    }
    if (unpaired) unpaired.wide = true;
    return section;
  });
});
</script>

<template>
  <div class="modal-backdrop" :class="{ 'workspace-detail-sheet': sideSheet }" role="presentation" @mousedown.self="emit('close')">
    <section class="editor-dialog vault-item-dialog detail-dialog" :data-item-kind="item.kind" :data-nested-dialog="readOnly?'':undefined" role="dialog" aria-modal="true" :aria-labelledby="titleId">
        <header class="detail-header">
          <div class="detail-heading">
            <M3eIconBadge class="detail-hero-badge" shape="12-sided-cookie" :tone="detailTone" size="56px" icon-size="28px">
              <WebsiteIcon class="row-icon" :item="item" :fallback="detailIcon" />
            </M3eIconBadge>
            <div class="detail-title-block">
              <p class="detail-eyebrow">{{ detailType }}</p>
              <h2 :id="titleId">{{ item.title }}</h2>
              <div v-if="stateLabel || item.categoryName" class="detail-badges"><span v-if="stateLabel" :class="{ 'detail-badge--favorite': isFavoriteBadge }">{{ stateLabel }}</span><span v-if="item.categoryName">{{ item.categoryName }}</span></div>
            </div>
          </div>
          <m3e-icon-button data-dialog-close :aria-label="tr('关闭详情')" @click="emit('close')"><m3e-icon name="close"></m3e-icon></m3e-icon-button>
        </header>

      <div class="detail-scroll">
        <slot name="notice" />
        <div class="detail-body">
          <div class="detail-main" style="display:flex;flex-direction:column">
            <PasskeyStatus v-if="item.kind === 'passkey'" :item="item" :providers="providers" detail />
            <section v-if="item.kind==='opaque'" class="detail-section detail-opaque-card"><h3>{{ tr('只读保护') }}</h3><p>{{ translateRuntimeError(item.readOnlyReason) }}</p><p>{{ tr('类型 {0} · 版本 {1}', { 0: item.nativeType, 1: item.payloadSchemaVersion }) }}</p><ProtectedValue v-if="item.originalPayload!==undefined" :label="tr('完整原始内容')" :value="item.originalPayload" secret /></section>
            <ProjectCredentialNavigation v-if="members.length > 1 || projectGroups" :item-id="item.id" :members="members" @open="member => emit('open', member)"><m3e-button v-if="canDetach && item.kind==='login'" type="button" variant="text" @click="emit('detach',item)">{{ tr('拆分为独立密码') }}</m3e-button></ProjectCredentialNavigation>
            <section v-if="item.kind === 'login' && (item.boundNoteEntryId || item.boundNoteId != null)" class="detail-section detail-linked-note" :style="{order:rank('NOTES')}">
              <h3 class="detail-section-title">{{ tr('关联笔记') }}</h3>
              <div v-if="linkedNote" class="detail-linked-note-row"><p>{{ linkedNote.title }}</p><m3e-button type="button" variant="tonal" @click="noteOpen = true"><m3e-icon slot="icon" name="note"/>{{ tr('查看关联笔记') }}</m3e-button></div>
              <p v-else class="detail-empty">{{ tr('暂时找不到关联笔记，原有关联已保留。') }}</p>
            </section>
            <section v-if="['card','identity','billing-address'].includes(item.kind)" class="detail-section detail-card-face" style="order:-3"><template v-if="!draft"><WalletCardFace :item="item" :owner="attachmentOwner"/><AttachmentPreview v-if="cardFace?.imageAttachmentName" :owner="attachmentOwner||item" :name="cardFace.imageAttachmentName" :label="tr('打开卡面图片')"/></template><p v-else-if="cardFace?.imageAttachmentName">{{ cardFace.imageAttachmentName }} · {{ tr('附件请从当前数据库项目查看。') }}</p></section>
            <section v-if="item.kind === 'login' && item.keepassEntryUuid && item.keepassPasskey" class="detail-section detail-passkey"
              :style="{order:rank('AUTHENTICATOR')}" tabindex="-1" :autofocus="initialFocus === 'passkey'" aria-label="Passkey">
              <h3 class="detail-section-title">Passkey</h3>
              <dl class="detail-grid detail-connected-fields">
                <div class="detail-row"><dt>{{ tr('网站域名（RP ID）') }}</dt><dd>{{ item.keepassPasskey.rpId }}</dd></div>
                <div class="detail-row"><dt>{{ tr('站点名称') }}</dt><dd>{{ item.keepassPasskey.rpName }}</dd></div>
                <div class="detail-row"><dt>{{ tr('用户') }}</dt><dd>{{ item.keepassPasskey.userName || item.keepassPasskey.userDisplayName }}</dd></div>
                <div class="detail-row"><dt>{{ tr('算法') }}</dt><dd>{{ item.keepassPasskey.algorithm }}</dd></div>
              </dl>
            </section>
            <section v-if="tags.length" class="detail-section" :style="{order:rank('TAGS')}">
              <h3 class="detail-section-title">{{ tr('标签') }}</h3>
              <PasswordTags :tags="tags" />
            </section>
            <PasswordContentDetail v-if="item.kind==='login'" :item="item" :items="items" :providers="providers" :draft="draft" />
            <section v-if="item.kind==='login' &amp;&amp; item.passkeyBindings" class="detail-section" :style="{order:rank('AUTHENTICATOR')}"><h3>{{ tr('Passkey 绑定') }}</h3><PasskeyBindings :raw="item.passkeyBindings" /></section>
            <m3e-expansion-panel v-if="item.kind==='login' &amp;&amp; item.customFields.some(field=>isContentMetadata(field.name)||isCredentialMetadata(field.name))" class="detail-section" :style="{order:rank('CUSTOM_FIELDS')}"><span slot="header">{{ tr('高级：兼容数据') }}</span><ProtectedValue :label="tr('内部字段')" :value="JSON.stringify(item.customFields.filter(field=>isContentMetadata(field.name)||isCredentialMetadata(field.name)),null,2)" secret /></m3e-expansion-panel>
            <section v-if="item.kind === 'secure-note'" class="detail-section detail-note" aria-labelledby="detail-content-title">
              <div class="detail-section-heading"><h3 id="detail-content-title" class="detail-section-title">{{ tr('内容') }}</h3><m3e-icon-button v-if="noteContent" :aria-label="tr('复制{0}', { 0: tr('内容') })" @click="copyField({ label: tr('内容'), value: noteContent })"><m3e-icon name="content_copy"></m3e-icon></m3e-icon-button></div>
              <pre v-if="noteContent">{{ noteContent }}</pre>
              <p v-else class="detail-empty">{{ tr('暂无内容') }}</p>
              <div v-if="noteTags.length || item.isMarkdown" class="detail-tags">
                <span v-for="tag in noteTags" :key="tag" class="detail-tag">{{ tag }}</span>
                <span v-if="item.isMarkdown" class="detail-tag detail-tag-markdown">Markdown</span>
              </div>
            </section>

            <component :is="section.collapsible ? 'm3e-expansion-panel' : 'section'" v-for="section in fieldSections" :key="section.id" :style="{order:section.order}" class="detail-section" :class="{ 'detail-disclosure': section.collapsible }" :aria-labelledby="`detail-${section.id}-title`">
              <span slot="header" v-if="section.collapsible"><span><span :id="`detail-${section.id}-title`">{{ section.title }}</span><small>{{ section.fields.length }}</small></span></span>
              <h3 v-else :id="`detail-${section.id}-title`" class="detail-section-title">{{ section.title }}</h3>
              <dl class="detail-grid detail-connected-fields">
                <div v-for="field in section.fields" :key="field.id" class="detail-row" :tabindex="field.otp ? -1 : undefined" :autofocus="field.otp && initialFocus === 'otp'" :class="{ 'detail-row-wide': field.wide, 'detail-row-otp': field.otp }">
                  <dt>{{ field.label }}</dt>
                  <dd>
                    <span v-if="field.otp && draft" data-draft-otp-disabled>{{ tr('草稿中的验证码不可使用，请打开当前已保存项目。') }}</span>
                    <TotpCodeCell v-else-if="field.otp && otpSource" :item="otpSource" class="detail-otp" allow-use show-copy-icon :consume-code="item.deletedAt ? undefined : consumeOtp" />
                    <a v-else-if="field.href && safeHref(field.href) && !isHidden(field)" class="detail-field-value" :href="field.href" target="_blank" rel="noreferrer">{{ field.value }}</a>
                    <code v-else-if="field.mono || field.secret" class="detail-field-value">{{ isHidden(field) ? maskedDisplay(field) : field.value }}</code>
                    <span v-else class="detail-field-value">{{ isHidden(field) ? maskedDisplay(field) : field.value }}</span>
                    <span v-if="field.secret || field.value" class="detail-field-actions">
                      <m3e-icon-button v-if="field.secret" :aria-label="`${isHidden(field) ? tr('显示') : tr('隐藏')}${field.label}`" @click="toggleSecret(field)"><m3e-icon :name="isHidden(field) ? 'visibility' : 'visibility_off'"></m3e-icon></m3e-icon-button>
                      <m3e-icon-button v-if="field.value" :aria-label="tr('复制{0}', { 0: field.label })" @click="copyField(field)"><m3e-icon name="content_copy"></m3e-icon></m3e-icon-button>
                    </span>
                  </dd>
                </div>
              </dl>
            </component>

            <PasswordHistoryDetail v-if="item.kind === 'login' && (item.passwordHistory?.length || item.passwordHistoryIncomplete)" :key="item.id" :item="item" :remove="readOnly ? undefined : deleteHistory" :local-only="item.providerRefs.some(ref => providers.some(provider => provider.id === ref.providerId && ['keepass', 'mdbx2'].includes(provider.kind)))" />
            <section v-if="item.notes" :style="{order:rank('NOTES')}" class="detail-section detail-notes" aria-labelledby="detail-notes-title">
              <h3 id="detail-notes-title" class="detail-section-title">{{ tr('备注') }}</h3>
              <p class="detail-notes-line">{{ item.notes }}</p>
            </section>
            <p v-if="!fieldSections.length && item.kind !== 'secure-note' && item.kind !== 'opaque' && !item.notes" class="detail-empty">{{ tr('暂无内容') }}</p>
          </div>

          <aside class="detail-sidebar" :class="{ 'detail-sidebar--disclosure': sideSheet }" :aria-labelledby="titleId + '-metadata'">
            <component :is="sideSheet ? 'm3e-expansion-panel' : 'div'" class="detail-metadata">
              <span v-if="sideSheet" slot="header" class="detail-metadata-summary">
                <m3e-icon name="history" aria-hidden="true" />
                <span class="detail-metadata-label">
                  <strong :id="titleId + '-metadata'">{{ tr('来源与记录') }}</strong>
                  <small>{{ providerName }}</small>
                </span>
              </span>
              <h3 v-else :id="titleId + '-metadata'" class="detail-section-title">{{ tr('来源与记录') }}</h3>
              <dl class="detail-grid detail-meta">
                <div v-if="!sideSheet" class="detail-row"><dt>{{ tr('密码源') }}</dt><dd><span>{{ providerName }}</span></dd></div>
                <div v-if="item.keepassGroupPath" class="detail-row"><dt>{{ tr('KeePass 分组') }}</dt><dd><span>{{ item.keepassGroupPath }}</span></dd></div>
                <div class="detail-row"><dt>{{ tr('创建时间') }}</dt><dd><time :datetime="item.createdAt">{{ formatDateTime(item.createdAt) }}</time></dd></div>
                <div class="detail-row"><dt>{{ tr('更新时间') }}</dt><dd><time :datetime="item.updatedAt">{{ formatDateTime(item.updatedAt) }}</time></dd></div>
              </dl>
            </component>
          </aside>
        </div>
      </div>

      <footer class="detail-actions">
        <p v-if="status" class="detail-status" aria-live="polite">{{ status }}</p>
        <div class="detail-action-buttons">
          <m3e-button variant="text" @click="emit('close')">{{ tr('关闭') }}</m3e-button>
          <m3e-button v-if="editable" variant="filled" @click="emit('edit', item)"><m3e-icon slot="icon" name="edit"></m3e-icon>{{ tr('编辑') }}</m3e-button>
        </div>
      </footer>
    </section>
    <VaultItemDetail v-if="noteOpen && linkedNote" :item="linkedNote" :items="items" :providers="providers" :consume-otp="consumeOtp" :draft="draft" read-only @close="noteOpen = false" />
  </div>
</template>

<style scoped>
.detail-metadata {
  display: block;
  min-width: 0;
  --m3e-expansion-panel-container-color: var(--md-sys-color-surface-container);
  --m3e-expansion-panel-shape: 20px;
  --m3e-expansion-panel-open-shape: 20px;
  --m3e-expansion-header-collapsed-height: auto;
  --m3e-expansion-header-expanded-height: auto;
  --m3e-expansion-panel-content-padding: 0 16px 16px;
}
.detail-metadata-summary { display: flex; align-items: center; min-height: 56px; min-width: 0; gap: 10px; padding-block: 8px; }
.detail-metadata-summary > m3e-icon { flex: none; --m3e-icon-size: 22px; color: var(--md-sys-color-primary); }
.detail-metadata-label { display: grid; min-width: 0; overflow-wrap: anywhere; }
.detail-metadata-label strong { font-weight: 600; }
.detail-metadata-label small { color: var(--md-sys-color-on-surface-variant); }

.detail-opaque-card,
.detail-linked-note {
  display: grid;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
}
.detail-opaque-card h3,
.detail-opaque-card p {
  margin: 0;
  overflow-wrap: anywhere;
}
.detail-linked-note-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 12px;
}
.detail-linked-note-row p {
  margin: 0;
  font-weight: 500;
  overflow-wrap: anywhere;
}
</style>
