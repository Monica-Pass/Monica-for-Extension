<script setup lang="ts">
import { materialSelectTag, materialOptionTag } from "./lib/material-controls";
import { containTab, tabStops } from "./lib/material-dialog";
import { tr, locale } from './i18n';
import { createTextMatcher } from './autofill/login-search';
import { useDraftClose } from './manager/draft-close';
import DiscardChangesDialog from './components/DiscardChangesDialog.vue';
import PasskeyGuide from './components/PasskeyGuide.vue';
const passkeyGuideOpen = ref(false);

import "@m3e/web/theme";
import "@m3e/web/button";
import "@m3e/web/card";
import "@m3e/web/icon";
import "@m3e/web/icon-button";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, defineAsyncComponent, watch, toRaw, type ComputedRef } from "vue";
import KeePassSourceStatus from './components/KeePassSourceStatus.vue';
import NativeRecoveryActions from './components/NativeRecoveryActions.vue';
const UnifiedBackupDialog = defineAsyncComponent(() => import('./components/UnifiedBackupDialog.vue'));
const unifiedBackupIntent = ref<'create' | 'restore'>();
const ImportExportSettings = defineAsyncComponent(() => import('./components/ImportExportSettings.vue'));
import KeePassProjectConflicts from './components/KeePassProjectConflicts.vue';
import OneDriveKeePassDialog from './components/OneDriveKeePassDialog.vue';
import { isRemoteKeePassSource, hasLocalKeePassWorkingCopy } from './providers/keepass/keepass-source';
import type { KeePassOneDriveConnectResult } from './background/onedrive-keepass-connection';
import LanguagePicker from "./components/LanguagePicker.vue";
import ListPagination from "./components/ListPagination.vue";
import WebsiteIcon from "./components/WebsiteIcon.vue";
import { websiteIconCache } from "./lib/website-icon-cache";
import { useListPagination } from "./lib/list-pagination";
import AppearancePanel from "./components/AppearancePanel.vue";
import DisplayModePicker from "./components/DisplayModePicker.vue";
import SettingsPasswordField from "./components/SettingsPasswordField.vue";
import AutofillSitePolicyPage from "./components/AutofillSitePolicyPage.vue";
import SettingsNavigation from "./components/SettingsNavigation.vue";
import GroupedSettingsList from "./components/GroupedSettingsList.vue";
import NearbySyncSettings from "./components/NearbySyncSettings.vue";
import InlineAutofillSettings from "./components/InlineAutofillSettings.vue";
import AutomaticSyncSettings from "./components/AutomaticSyncSettings.vue";
import PasskeyPrfSettings from "./components/PasskeyPrfSettings.vue";
import AuthenticatedExportDialog from './components/AuthenticatedExportDialog.vue';
import ClipboardSettings from './components/ClipboardSettings.vue';
import AutoLockSettings from './components/AutoLockSettings.vue';
import ProtectionModeCard from './components/ProtectionModeCard.vue';
import WindowsHelloCard from './components/WindowsHelloCard.vue';
import VaultStoragePanel from './components/VaultStoragePanel.vue';
import RuntimeDiagnostics from './components/RuntimeDiagnostics.vue';
import ExtensionUpdates from './components/ExtensionUpdates.vue';
import { RELEASE_CODENAME, runtimeInfo } from './runtime/version';
import { writeSecretClipboard } from './lib/secret-clipboard';
import type { VaultExportResult } from './security/authenticated-export';
import { connectLiveVault } from "./runtime/live-vault";
import BitwardenCollectionsDialog from "./components/BitwardenCollectionsDialog.vue";
import BitwardenFoldersDialog from "./components/BitwardenFoldersDialog.vue";
import BitwardenProviderCard from "./components/BitwardenProviderCard.vue";
const BitwardenSendsPanel = defineAsyncComponent(() => import("./components/BitwardenSendsPanel.vue"));
const GeneratorPanel = defineAsyncComponent(() => import("./components/GeneratorPanel.vue"));
import KeePassGroupsDialog from "./components/KeePassGroupsDialog.vue";
const KeePassHistoryDialog = defineAsyncComponent(() => import('./components/KeePassHistoryDialog.vue'));
import Mdbx2BatchTransferDialog from "./components/Mdbx2BatchTransferDialog.vue";
import Mdbx2PendingMoves from "./components/Mdbx2PendingMoves.vue";
const Mdbx2SourceDialog = defineAsyncComponent(() => import('./components/Mdbx2SourceDialog.vue'));
import FirstRunMdbxImport from "./components/FirstRunMdbxImport.vue";
const ProviderAttachmentsDialog = defineAsyncComponent(() => import('./components/ProviderAttachmentsDialog.vue'));
import M3eConfirmationDialog from "./components/ProviderConfirmationDialog.vue";
const SteamAccountDialog = defineAsyncComponent(() => import("./components/SteamAccountDialog.vue"));
import VaultItemTile from "./components/VaultItemTile.vue";
import PasskeyStatus from './components/PasskeyStatus.vue';
import { managerPasskeyInspector } from './manager/passkey-capability';
import OtpTileCountdown from "./components/OtpTileCountdown.vue";
import TotpCodeCell from "./components/TotpCodeCell.vue";
import { selectAuthenticatorItems } from './manager/authenticator-items';
import VaultItemDetail from "./components/VaultItemDetail.vue";
import type { EditableVaultKind } from './components/VaultItemEditor.vue';
const VaultItemEditor = defineAsyncComponent(() => import('./components/VaultItemEditor.vue'));
import LoginEditorFields from "./components/LoginEditorFields.vue";
import EditorHeaderTypeMenu, { type HeaderTypeOption } from "./components/EditorHeaderTypeMenu.vue";
import PasswordProjectPendingRemovals from './components/PasswordProjectPendingRemovals.vue';
import PasswordProjectPendingRestores from './components/PasswordProjectPendingRestores.vue';
import PasswordProjectRestoreDialog from './components/PasswordProjectRestoreDialog.vue';
import { deletedPasswordCohort } from './manager/project-restore';
import { keePassRestoreProject } from './core/keepass-project-restore';
import { projectRemovalRows, removedProjectItemIds, omitUnsavedProjectPasswords } from './manager/project-removal-form';
import type { PasswordProjectRemovalRequest } from './background/password-project-removal';
import type { KeePassProjectRemovalRequest } from './background/keepass-project-removal';
import { saveProjectRemoval, saveKeePassProjectRemoval } from './manager/project-removal-save';
import { applyBoundNoteChoice } from "./core/bound-notes";
import { applySsoAccountChoice } from "./core/sso-links";
import { withLoginDraftSource } from "./manager/login-source-scope";
import { putApiKeyFields, putGpgFields, readGpgFields } from "./core/credential-fields";
import { createProjectPassword } from "./manager/project-password-create";
import { groupedPasswords, passwordGroupKey, passwordGroupMembers } from "./core/password-groups";
import type { M3eListActionElement } from '@m3e/web/list';
import { readVerifiedAttachment } from "./manager/attachment-reader";
import { readVerifiedMdbxExport } from "./manager/mdbx-export-reader";
import { preserveLoginFormSource } from "./manager/login-edit-projection";
import { effectiveLoginUriRules, hasAndroidUrlRules, readAndroidUrlRules, writeAndroidUrlRules } from './core/url-rules';
import { createSecureCustomFieldEditor } from "./core/secure-custom-field-editor";
import { vaultRowDomId } from "./core/dom-id";
import CreateItemDialog from "./components/CreateItemDialog.vue";
import CreateSplitButton from "./components/CreateSplitButton.vue";
import { createItemGroups, type CreateItemType } from "./manager/create-items";
import { WALLET_TEMPLATES, type WalletTemplate } from './core/wallet-pass';
import { VAULT_SELECTION_LIMIT, vaultSelectionMembers, type VaultBatchRequest } from './core/vault-batch';
import { vItemSelection, type ItemSelectionBinding } from './lib/item-selection';
import ItemSelectionCheck from './components/ItemSelectionCheck.vue';
import ItemSelectionToolbar from './components/ItemSelectionToolbar.vue';
import VaultItemContextMenu, { type VaultContextMenuAction } from './components/VaultItemContextMenu.vue';
import ApiTokenEditor from "./components/ApiTokenEditor.vue";
import { CREDENTIAL_CREATE_TYPES, type CredentialCreateType, type ApiTokenDraft } from './manager/editor-types';
import type { LoginForm } from "./manager/login-form";
import { createLoginItem, isLoginItem, type ApiTokenItem, type LoginItem, type ProviderAccount, type ProviderConflictResolution, type ProviderConflictSummary, type SecureCustomField, type TotpItem, type VaultItem, type VaultItemKind } from "./core/model";
import { createQrDataUrl } from "./core/otp-qr";
import { hotpUsageFromItem, findBoundTotpItem, parametersFromItem } from "./core/login-otp";
import { otpSecondsRemaining } from "./core/totp";
import { createCode128DataUrl } from "./core/barcode";
import { buildWifiQrPayload, parseSshKeyMetadata, parseWifiMetadata, serializeSshKeyMetadata, serializeWifiMetadata } from "./core/special-login";
import { activeScheme, paletteId, themeColor, themeVariant } from "./lib/theme";
import { useMaterialThemePreferences } from "./lib/material-theme";
import M3eIconBadge from "./components/M3eIconBadge.vue";
import { emptyStateTone, providerTone, settingsEntryTone, vaultItemTone } from "./lib/m3e-icon-tones";
import { homeItemSummary, itemCarriesAuthenticator, itemIcon, itemKindLabel, itemMatchesManagerSection, itemSearchText, itemSection, type VaultManagerSection } from "./manager/item-metadata";
import { homeSourceIds } from "./manager/home-catalog";
import { managerFolders, matchesManagerFolder, readManagerScope, type ManagerScope } from './manager/folder-scope';
import FolderScopeList from './components/FolderScopeList.vue';
import { projectSteamItem } from "./core/steam-item";
import { isLocalTrashItem, isLocalOnlyVaultItem } from "./core/local-trash";
import { presentKeePassRemoteError, type KeePassRemoteErrorPresentation } from "./providers/keepass/keepass-remote-status";
import type { Mdbx2HostStatus, Mdbx2VaultRuntimeStatus } from "./providers/mdbx2/native-contract";
import type { MonicaWebDavConfig } from "./providers/webdav/monica-webdav-provider";
import { ExtensionRuntimeError, vaultClient } from "./runtime/client";
import type { KeePassRemoteManagerStatus, KeePassSessionSummary, Mdbx2ManagerSyncStatus, VaultWindowsHelloStatus } from "./runtime/messages";
import { MIN_MASTER_PASSWORD_LENGTH } from "./security/master-password-policy";
import type { EncryptedVaultBackup, VaultLifecycleStatus } from "./security/secure-vault-service";

type Section = "vault" | VaultManagerSection | "steam" | "sends" | "archive" | "trash" | "generator" | "providers" | "settings";
type LoginType = NonNullable<LoginItem["loginType"]>;
type KeePassSourceMode = "local-file" | "webdav";

interface KeePassFormState {
  sourceMode: KeePassSourceMode;
  name: string;
  password: string;
  currentFileName: string;
  baseUrl: string;
  username: string;
  webDavPassword: string;
  remotePath: string;
  webDavPasswordConfigured: boolean;
  databaseCredentialStored: boolean;
  keyFileConfigured: boolean;
  isDefaultSaveTarget: boolean;
}

interface PendingConfirmationAction {
  kind: "bitwarden-empty-remote" | "provider-conflict" | "provider-remove" | "windows-hello-enroll" | "windows-hello-revoke" | "password-detach";
  passwordSnapshot?: LoginItem;
  providerId?: string;
  conflictId?: string;
  resolution?: ProviderConflictResolution;
  title: string;
  message: string;
  context: string;
  confirmLabel: string;
  tone: "attention" | "danger";
}

const vaultItems = shallowRef<VaultItem[]>([]);
let vaultViewRevision = 0;
const vaultSelectors = new Set<ComputedRef<unknown>>();
function vaultDerived<T>(getter: () => T): ComputedRef<T> {
  const selector = computed(getter);
  vaultSelectors.add(selector);
  return selector;
}
const lockedAutofillIds = ref<string[]>([]);
const archivedItems = shallowRef<VaultItem[]>([]);
const unarchivingItemIds = ref<string[]>([]);
const emptyingTrash = ref(false);
const deletedItems = shallowRef<VaultItem[]>([]);
const restoringProject = shallowRef<{ items: LoginItem[]; anchorItemId: string; sourceName: string; keepassProject?: LoginItem[] }>();
const providers = ref<ProviderAccount[]>([]);
const providerQueues = ref<Array<{ providerId: string; pending: number; failed: number; recovering?: number; maxAttempts: number; lastError?: string }>>([]);
const providerConflicts = ref<ProviderConflictSummary[]>([]);
const lifecycle = ref<VaultLifecycleStatus>("locked");
const activeSection = ref<Section>("vault");
const query = ref("");
const managerSearch = vaultDerived(() => createTextMatcher(query.value));
type AndroidQuickFilter = "favorite" | "two-fa" | "notes" | "passkey" | "uncategorized" | "local-only" | "attachments";
const activeQuickFilters = ref<AndroidQuickFilter[]>([]);
const managerScopes = ref<Record<string,ManagerScope>>({});
let managerScopesRestored = false;
const databaseSourceFilter = ref('all');
const folderFilter = ref('all');
const kindFilter = ref<VaultItemKind>();
const selectingItems = ref(false);
const selectedItemIds = ref(new Set<string>());
const selectionBusy = ref(false);
const pendingSelectionTrash = shallowRef<VaultBatchRequest>();
const currentCreateType = computed<CreateItemType | undefined>(() => {
  switch (activeSection.value) {
    case "passwords": return "PASSWORD";
    case "api-tokens": return "api-token";
    case "notes": return "secure-note";
    case "totp": return "totp";
    case "wallet": return kindFilter.value && ["card", "identity", "billing-address"].includes(kindFilter.value)
      ? kindFilter.value as CreateItemType : "card";
    case "vault": return kindFilter.value === "login" ? "PASSWORD"
      : kindFilter.value === "payment-account" ? "card"
      : kindFilter.value && kindFilter.value !== "passkey" && kindFilter.value !== "opaque" ? kindFilter.value : undefined;
    default: return undefined;
  }
});
const createButtonLabel = computed(() => activeSection.value === "wallet" ? tr('添加钱包项目')
  : activeSection.value === "notes" ? tr('添加安全笔记')
  : activeSection.value === "totp" ? tr('添加验证码') : tr('新建'));

const loading = ref(true);
const authBusy = ref(false);
const authError = ref("");
const startupFailed = ref(false);
type FirstRunAction = "start" | "create" | "mdbx" | "restore" | "wifi";
const firstRunWifi = ref(new URL(location.href).searchParams.get("onboarding") === "wifi");
const authAction = ref<FirstRunAction>("start");
const firstRunImportBusy = ref(false);
const runtimeReloadRequired = ref(false);
const mobileNavOpen = ref(false);
let navigationOpener: HTMLElement | undefined;
const navigationMedia = window.matchMedia("(max-width: 900px)");
const narrowNavigation = ref(navigationMedia.matches);
const filterDialogOpen = ref(false);
const editorOpen = ref(false);
const credentialSaving = ref(false);
const removalReview = ref(false), removalRevision = ref(0);
const removalRequest = shallowRef<PasswordProjectRemovalRequest | KeePassProjectRemovalRequest>();
const keePassEditorBinding = shallowRef<{ itemId: string; providerId: string; ready: Promise<string | undefined> }>();
const removalSelection = computed(() => projectRemovalRows(form).filter(row => row.removed));
const removalLabel = (row: ReturnType<typeof projectRemovalRows>[number]) => tr('{0} · 密码 {1}', {0: row.groupLabel || tr('凭据组 {0}', {0: row.groupIndex + 1}), 1: row.passwordIndex + 1});
const createDialogOpen = ref(false);
const apiTokenEditorOpen = ref(false);
const apiTokenEditorItem = shallowRef<ApiTokenItem>();
const apiTokenCreateDraft = shallowRef<ApiTokenDraft>();
const inheritedDraftChanges = ref(false);
const vaultEditorOpen = ref(false);
const vaultEditorItem = ref<VaultItem | undefined>();
const vaultEditorKind = ref<EditableVaultKind>("card");
const vaultEditorTemplate = ref<WalletTemplate>();
const vaultDetailItem = ref<VaultItem | undefined>();
const nativeReviewDraft = ref<VaultItem[]>([]);
const nativeReviewDraftItem = ref<VaultItem>();
const steamAccountId = ref<string>();
const editingId = ref<string | null>(null);
const editingCredentialSnapshot = shallowRef<LoginItem>();
let editingCredentialFormSnapshot = "";
const specialQrDataUrl = ref("");
let specialQrRevision = 0;
const specialQrError = ref("");
const barcodeRenderMode = ref<"qr" | "code128">("qr");
const missingLoginName = Symbol("missingLoginName");
const formError = ref<string | typeof missingLoginName>("");
const formErrorMessage = computed(() => formError.value === missingLoginName ? tr('请输入登录项名称。') : formError.value);
const notice = ref("");
const webDavBusy = ref<"" | "test" | "save" | "sync" | "remove" | "logout">("");
const activeSyncProviderId = ref("");
let syncSequence = 0;
const syncingAllBitwarden = ref(false);
const diagnosticBusy = ref(false);
const webDavError = ref("");
const editingWebDavId = ref<string | undefined>();
const webDavDialogOpen = ref(false);
const bitwardenDialogOpen = ref(false);
const bitwardenBusy = ref(false);
const bitwardenError = ref("");
const editingBitwardenId = ref<string | undefined>();
const bitwardenTwoFactorProviders = ref<number[]>([]);
const bitwardenTwoFactorProviderData = ref<Record<string, unknown> | undefined>();
const bitwardenDeviceVerificationRequired = ref(false);
const bitwardenFoldersProvider = ref<ProviderAccount | undefined>();
const bitwardenCollectionsProvider = ref<ProviderAccount | undefined>();
const confirmationDialog = ref<PendingConfirmationAction | null>(null);
const confirmationBusy = ref(false);
const confirmationError = ref("");
const keePassDialogOpen = ref(false);
const oneDriveDialogOpen = ref(false);
const editingOneDriveProvider = ref<ProviderAccount>();
const keePassBusy = ref<"" | "test" | "open" | "export" | "lock" | "restore">("");
const activeKeePassProviderId = ref("");
const keePassError = ref("");
const keePassDialogNotice = ref("");
const editingKeePassId = ref<string | undefined>();
const keePassDatabaseFile = ref<File | null>(null);
const keePassKeyFile = ref<File | null>(null);
const keePassFileInput = ref<HTMLInputElement | null>(null);
const keePassKeyFileInput = ref<HTMLInputElement | null>(null);
const revealKeePassPassword = ref(false);
const keePassSessions = ref<Record<string, KeePassSessionSummary>>({});
const keePassRemoteStatuses = ref<Record<string, KeePassRemoteManagerStatus>>({});
const keePassCardErrors = ref<Record<string, { message: string; code?: string }>>({});
const keePassGroupsProvider = ref<ProviderAccount | undefined>();
const mdbx2DialogOpen = ref(false);
const mdbx2BatchTransferDialogOpen = ref(false);
const mdbx2BatchTransferTargetProviderId = ref<string | undefined>();
const batchTransferScope = ref<{ label: string; itemIds: string[]; preselect?: boolean }>();
const mdbx2DialogMode = ref<"create" | "local" | "remote">("create");
const editingMdbx2Id = ref<string | undefined>();
const mdbx2HostStatus = ref<Mdbx2HostStatus | null>(null);
const mdbx2HostStatuses = ref<Record<string, Mdbx2HostStatus>>({});
const mdbx2RuntimeStatuses = ref<Record<string, Mdbx2VaultRuntimeStatus>>({});
const mdbx2SyncStatuses = ref<Record<string, Mdbx2ManagerSyncStatus>>({});
const mdbx2Busy = ref<"" | "lock" | "export">("");
let mdbxExportAbort: AbortController | undefined;
const activeMdbx2ProviderId = ref("");
const securityBusy = ref<"" | "password" | "export" | "restore">("");
const securityError = ref("");
const settingsPage = ref('home');
const settingsChildBusy = ref(false);
const autofillSitePolicy = ref<{ blockedHosts: string[]; saveBlockedHosts: string[] }>({ blockedHosts: [], saveBlockedHosts: [] });
const selectedEncryptedBackup = ref<EncryptedVaultBackup | null>(null);
const selectedEncryptedBackupName = ref("");
const exportBackupDialogOpen = ref(false);
const exportFormat = ref<'plaintext' | 'encrypted'>('encrypted');
const exportRecoveryId = ref<string>();
const attachmentDialogOpen = ref(false);
const attachmentDialogItem = ref<VaultItem | undefined>();
const attachmentDialogProviders = ref<ProviderAccount[]>([]);
const keePassHistoryItem = ref<VaultItem | undefined>();
const keePassHistoryProviders = ref<ProviderAccount[]>([]);
// protectionMode drives currentPassword validation when replacing the live vault.
// It is a best-effort UI hint persisted alongside the session; the runtime still
// authoritatively re-derives the envelope key, so a stale value can never weaken
// the actual cryptographic check.
const protectionMode = ref<"master-password" | "device-key" | "unknown">("unknown");
const windowsHelloStatus = ref<VaultWindowsHelloStatus | null>(null);
const windowsHelloBusy = ref<"" | "status" | "verify" | "enroll" | "revoke">("");
let windowsHelloStatusRevision = 0;
const windowsHelloError = ref("");
const windowsHelloProtectionMode = computed(() => {
  const runtimeMode = windowsHelloStatus.value?.protectionMode;
  return runtimeMode && runtimeMode !== "unknown" ? runtimeMode : protectionMode.value;
});

const auth = reactive({ masterPassword: "", confirmation: "" });
const passwordChange = reactive({ currentPassword: "", newPassword: "", confirmation: "" });
const restoreForm = reactive({ backupPassword: "", currentPassword: "" });
const settingsGroups = computed(() => [
  {id: 'general', title: tr('通用')},
  {id: 'filling', title: tr('同步与填充')},
  {id: 'vault', title: tr('密码库与安全')}
]);
const paletteNames: Record<string, string> = {nothing: 'Nothing', monica: 'Monica', ocean: '海洋', forest: '森林', sakura: '樱花', amber: '琥珀'};
const settingsEntries = computed(() => [
  {id: 'wifi-sync', group: 'filling', title: tr('Wi-Fi 同步'), description: tr('附近设备配对、加密传输与同步状态'), icon: 'wifi'},
  {id: 'appearance', group: 'general', title: tr('配色'), description: tr(paletteNames[paletteId.value]), icon: 'palette'},
  {id: 'exclusions', group: 'filling', title: tr('自动填充排除项'), description: tr('自动填充 {0} 个 · 保存提示 {1} 个', {0: autofillSitePolicy.value.blockedHosts.length, 1: autofillSitePolicy.value.saveBlockedHosts.length}), icon: 'domain_disabled'},
  {id: 'protection', group: 'vault', title: tr('解锁与保护'), description: (windowsHelloProtectionMode.value === 'device-key' ? tr('设备密钥') : tr('主密码')) + ' · Windows Hello ' + (windowsHelloStatus.value?.vaultEnrolled ? tr('已注册') : tr('未注册')), icon: 'key_vertical'},
  {id: 'transfer', group: 'vault', title: tr('导入与导出'), description: tr('Android 备份、KeePass、JSON、CSV 与验证器'), icon: 'swap_vert'},
  {id: 'backup', group: 'vault', title: tr('加密备份与恢复'), description: tr('备份全部数据，并核对各密码库的包含范围。'), icon: 'encrypted'},
  {id: 'diagnostics', group: 'general', title: tr('运行诊断'), description: tr('检查构建与组件状态，下载脱敏报告'), icon: 'info'},
  {id: 'updates', group: 'general', title: tr('检查更新'), description: `${tr('当前版本 {0}', {0: runtimeInfo.version})} · ${RELEASE_CODENAME}`, icon: 'download'}
]);
watch(settingsPage, (_page, previous) => {
  securityError.value = '';
  if (previous === 'protection') { passwordChange.currentPassword = ''; passwordChange.newPassword = ''; passwordChange.confirmation = ''; }
  if (previous === 'backup') { restoreForm.backupPassword = ''; restoreForm.currentPassword = ''; selectedEncryptedBackup.value = null; selectedEncryptedBackupName.value = ''; }
});


const PROTECTION_MODE_STORAGE_KEY = "monica.ui.protectionMode.v1";
const form = reactive<LoginForm>(emptyLoginForm());
watch(() => form.name, name => {
  if (formError.value === missingLoginName && name.trim()) formError.value = "";
});
const loginClose = useDraftClose(() => ({ ...form, iconBusy: undefined }), () => editorOpen.value, () => credentialSaving.value, () => { editorOpen.value = false; }, () => inheritedDraftChanges.value);
function requestLoginClose(event?: Event) {
  // A staged removal is already durable. Closing leaves its recovery workflow
  // intact; it must not be described as discarding an unsaved draft.
  if (removalRequest.value && !credentialSaving.value) {
    if (!event) editorOpen.value = false;
    return;
  }
  if (event) loginClose.closing(event);
  else loginClose.request();
}
const loginCustomFieldEditor = createSecureCustomFieldEditor({ normalizeTypes: false });
const loginEditorTypeLabel = computed(() => createItemGroups().flatMap(group => group.items).find(item => item.kind === (form.loginType === "SSO" ? "PASSWORD" : form.loginType))?.label || tr('密码'));
const loginEditorIcon = computed(() => {
  switch (form.loginType) {
    case "SSO": return "login-sso";
    case "WIFI": return "wifi-signal";
    case "SSH_KEY": return "ssh-terminal";
    case "GPG_KEY": return "gpg-seal";
    case "API_KEY": return "api-key";
    case "BARCODE": return "qr-matrix";
    default: return "login-password";
  }
});
const loginHeaderTypeOptions = computed<HeaderTypeOption[]>(() => {
  if (!editingId.value) {
    return [
      { value: "PASSWORD", label: tr("密码登录"), icon: "login-password" },
      { value: "SSO", label: tr("第三方登录"), icon: "login-sso" },
      { value: "API_KEY", label: "API Key", icon: "api-key" },
      { value: "api-token", label: tr("API 令牌"), icon: "api-token" },
      { value: "WIFI", label: "Wi-Fi", icon: "wifi-signal" },
      { value: "SSH_KEY", label: tr("SSH 密钥"), icon: "ssh-terminal" },
      { value: "GPG_KEY", label: tr("GPG 密钥"), icon: "gpg-seal" },
      { value: "BARCODE", label: tr("条码"), icon: "qr-matrix" },
    ];
  }
  if (form.loginType === "PASSWORD" || form.loginType === "SSO") {
    return [
      { value: "PASSWORD", label: tr("密码登录"), icon: "login-password" },
      { value: "SSO", label: tr("第三方登录"), icon: "login-sso" },
    ];
  }
  return [{ value: form.loginType, label: loginEditorTypeLabel.value, icon: loginEditorIcon.value }];
});
function selectLoginHeaderType(value: string) {
  if (credentialSaving.value) return;
  if (value === "api-token") {
    void switchCredentialCreate("api-token");
    return;
  }
  form.loginType = value as LoginForm["loginType"];
  clearSpecialQr();
}
const webDavForm = reactive({ name: "Monica Android WebDAV", baseUrl: "", username: "", password: "", backupPassword: "", passwordConfigured: false, backupPasswordConfigured: false, isDefaultSaveTarget: false });
const bitwardenForm = reactive({ name: "Bitwarden", vaultUrl: "https://vault.bitwarden.com", email: "", masterPassword: "", twoFactorCode: "", twoFactorProvider: 0, rememberTwoFactor: false, newDeviceOtp: "", ssoOrganizationIdentifier: "", isDefaultSaveTarget: false });
const bitwardenCustomServerUrl = ref("");
const bitwardenServerRegion = computed(() => {
  const url = bitwardenForm.vaultUrl.trim().replace(/\/+$/, "").toLowerCase();
  return url === "https://vault.bitwarden.com" ? "us" : url === "https://vault.bitwarden.eu" ? "eu" : "custom";
});
function selectBitwardenServerRegion(region: string) {
  if (bitwardenServerRegion.value === "custom") bitwardenCustomServerUrl.value = bitwardenForm.vaultUrl;
  if (region === "us") bitwardenForm.vaultUrl = "https://vault.bitwarden.com";
  else if (region === "eu") bitwardenForm.vaultUrl = "https://vault.bitwarden.eu";
  else if (region === "custom") bitwardenForm.vaultUrl = bitwardenCustomServerUrl.value;
}
watch(() => [bitwardenForm.vaultUrl, bitwardenForm.email, bitwardenForm.masterPassword], () => {
  // Verification belongs to the submitted server/account, not whatever the form now contains.
  bitwardenDeviceVerificationRequired.value = false;
  bitwardenTwoFactorProviders.value = [];
  bitwardenTwoFactorProviderData.value = undefined;
  bitwardenForm.newDeviceOtp = bitwardenForm.twoFactorCode = "";
  bitwardenError.value = "";
});
const keePassForm = reactive<KeePassFormState>({
  sourceMode: "local-file",
  name: "KeePass",
  password: "",
  currentFileName: "",
  baseUrl: "",
  username: "",
  webDavPassword: "",
  remotePath: "",
  webDavPasswordConfigured: false,
  databaseCredentialStored: false,
  keyFileConfigured: false,
  isDefaultSaveTarget: false
});

useMaterialThemePreferences();

const credentials = vaultDerived(() => vaultItems.value.filter(isLoginItem));
const allCredentialGroups = computed(() => groupedPasswords(credentials.value));
const credentialGroupSizes = computed(() => new Map(allCredentialGroups.value.flatMap(group => group.map(item => [item.id, group.length] as const))));
const credentialGroupSize = (item: LoginItem) => credentialGroupSizes.value.get(item.id) || 0;
const walletItems = vaultDerived(() => vaultItems.value.filter((item) => itemSection(item) === "wallet"));
const noteItems = vaultDerived(() => vaultItems.value.filter((item) => itemSection(item) === "notes"));
const totpItems = vaultDerived(() => vaultItems.value.filter((item): item is TotpItem => item.kind === "totp"));
const authenticatorCount = vaultDerived(() => selectAuthenticatorItems(vaultItems.value, providers.value).length);
const steamItems = vaultDerived(() => vaultItems.value.flatMap((item) => {
  const projected = item.kind === "login" ? projectSteamItem(item) : undefined;
  return projected ? [projected] : item.kind === "totp" && item.otpType === "STEAM" ? [item] : [];
}));
const selectedSteamItem = computed(() => steamItems.value.find(item => item.id === steamAccountId.value));
watch(selectedSteamItem, item => { if (!item) steamAccountId.value = undefined; });
const passkeyItems = vaultDerived(() => vaultItems.value.filter((item) => itemSection(item) === "passkeys"));
const databaseFolders = vaultDerived(() => managerFolders(vaultItems.value, providers.value, databaseSourceFilter.value));
const sourceNames = computed(() => Object.fromEntries([['local',tr('Monica 本地库')],...providers.value.map(provider=>[provider.id,provider.kind === 'local' ? tr('Monica 本地库') : provider.name])]));
watch(databaseSourceFilter, () => { folderFilter.value = 'all'; }, {flush:'sync'});
watch([databaseSourceFilter,folderFilter], ([source,folder]) => {
  if (!managerScopesRestored || !filterableSection.value) return;
  const section = activeSection.value, previous = managerScopes.value[section];
  if (previous?.source === source && previous.folder === folder) return;
  managerScopes.value[section] = {source,folder};
  void vaultClient.setHomePreferences({managerScopes:{[section]:{source,folder}}}).catch(error=>showNotice(errorMessage(error)));
});
const databaseSources = vaultDerived(() => providers.value.filter((provider) => provider.kind !== "local"));
const filterableSection = computed(() => ["vault", "passwords", "wallet", "notes", "totp", "api-tokens", "steam", "passkeys", "archive", "trash"].includes(activeSection.value));
const filteredSteamItems = vaultDerived(() => steamItems.value.filter(matchesManagerFilters));
const archivedCredentials = vaultDerived(() => archivedItems.value.filter(isLoginItem));
const credentialById = vaultDerived(() => new Map([...credentials.value, ...archivedCredentials.value].map((item) => [item.id, item])));
const filteredArchiveItems = vaultDerived(() => filterManagerItems(archivedItems.value));
const filteredDeletedItems = vaultDerived(() => filterManagerItems(deletedItems.value));
const removableTrashItems = vaultDerived(() => deletedItems.value.filter(item => isLocalTrashItem(item, providers.value)));
const restoreCohortLeaders = vaultDerived(() => {
  const result = new Map<string, LoginItem[]>(), seen = new Set<string>();
  const allItems = [...vaultItems.value, ...archivedItems.value, ...deletedItems.value];
  for (const item of filteredDeletedItems.value) {
    const members = deletedPasswordCohort(item, allItems, providers.value);
    if (members.length < 2 || members.length > 50 || seen.has(members[0].id)) continue;
    seen.add(members[0].id); result.set(item.id, members);
  }
  return result;
});
const filteredSectionItems = vaultDerived(() => {
  if (!["vault", "passwords", "wallet", "notes", "totp", "api-tokens", "passkeys"].includes(activeSection.value)) return [];
  const matching = vaultItems.value.filter((item) => itemMatchesManagerSection(item, activeSection.value) && matchesManagerFilters(item));
  if (activeSection.value === 'totp') return selectAuthenticatorItems(matching, providers.value);
  if (activeSection.value !== "vault" && activeSection.value !== "passwords") return matching;
  const ids = new Set(matching.map(item => item.id));
  const representatives = new Map(allCredentialGroups.value.filter(group => group.some(item => ids.has(item.id))).map(group => [group[0].id, group[0]]));
  return vaultItems.value.filter(item => item.kind === "login" ? representatives.has(item.id) : ids.has(item.id));
});
const webDavProviders = vaultDerived(() => providers.value.filter((provider) => provider.kind === "monica-webdav"));
const bitwardenProviders = vaultDerived(() => providers.value.filter((provider) => provider.kind === "bitwarden"));
const syncableBitwardenProviders = vaultDerived(() => bitwardenProviders.value.filter((provider) => provider.enabled && provider.config.authenticated === true));
const keePassProviders = vaultDerived(() => providers.value.filter((provider) => provider.kind === "keepass"));
const editingKeePassProvider = vaultDerived(() => providers.value.find((provider) => provider.id === editingKeePassId.value && provider.kind === "keepass"));
const mdbx2Providers = vaultDerived(() => providers.value.filter((provider) => provider.kind === "mdbx2"));
const editingMdbx2Provider = vaultDerived(() => providers.value.find((provider) => provider.id === editingMdbx2Id.value && provider.kind === "mdbx2"));
const attachmentProviderById = vaultDerived(() => new Map(providers.value
  .filter((provider) => provider.kind === 'local' || provider.kind === "keepass" || provider.kind === "mdbx2" || provider.kind === "bitwarden" || provider.kind === "monica-webdav")
  .map((provider) => [provider.id, provider])));
const keePassHistoryProviderById = vaultDerived(() => new Map(keePassProviders.value
  .filter((provider) => Boolean(keePassSessions.value[provider.id]))
  .map((provider) => [provider.id, provider])));
const defaultProviderId = computed(() => providers.value.find((provider) => provider.isDefaultSaveTarget)?.id || providers.value.find((provider) => provider.kind === "local")?.id || "");
const nativeBitwardenSshEdit = computed(() => credentialById.value.get(editingId.value || "")?.bitwardenSshKeyMode === "native");
const sshBitwardenFormatHint = computed(() => {
  if (form.loginType !== "SSH_KEY") return "";
  const existing = credentialById.value.get(editingId.value || "");
  const providerId = existing?.providerRefs[0]?.providerId || form.providerId;
  if (providers.value.find((provider) => provider.id === providerId)?.kind !== "bitwarden") return "";
  if (existing?.bitwardenSshKeyMode === "native") return tr('Bitwarden 原生 SSH Cipher（Type 5）：公钥、私钥和指纹同步；算法按公钥识别，位数、注释、格式与未来 Android 元数据只保留在当前扩展的加密库。');
  return existing
    ? tr('Monica Android 兼容格式（Type 1 + 加密字段）：适用于官方 Bitwarden 与 Vaultwarden。')
    : tr('保存到 Bitwarden 时将使用 Monica Android 兼容格式（Type 1 + 加密字段）。');
});
const restoreCurrentPasswordHint = computed(() => protectionMode.value === "master-password" ? undefined : tr('设备密钥模式可留空解锁。'));
const keePassProtectionPreview = computed(() => {
  if (keePassKeyFile.value && keePassForm.password) return tr('密码 + 密钥文件');
  if (keePassKeyFile.value) return tr('仅密钥文件');
  if (keePassForm.password) return tr('仅密码');
  if (keePassForm.sourceMode === "webdav" && editingKeePassProvider.value) return keePassProtectionLabel(editingKeePassProvider.value);
  return tr('空密码');
});
const keePassDialogTitle = computed(() => editingKeePassId.value ? tr('管理 KeePass') : tr('连接 KeePass'));

const listTotal = computed(() => {
  switch (activeSection.value) {
    case "steam": return filteredSteamItems.value.length;
    case "archive": return filteredArchiveItems.value.length;
    case "trash": return filteredDeletedItems.value.length;
    case "vault": case "passwords": case "wallet": case "notes": case "totp": case "api-tokens": case "passkeys": return filteredSectionItems.value.length;
    default: return 0;
  }
});
// Shared by pagination reset and selection clearing so new filter dimensions only extend one key.
const managerFilterKey = () => JSON.stringify([activeSection.value, query.value, databaseSourceFilter.value, folderFilter.value, activeQuickFilters.value, kindFilter.value]);
const listPagination = useListPagination(() => listTotal.value, managerFilterKey);
const visibleTileItems = computed(() => listPagination.slice(activeSection.value === "steam" ? filteredSteamItems.value : filteredSectionItems.value));
const selectionAvailable = computed(() => ['vault', 'passwords', 'wallet', 'notes', 'totp', 'api-tokens', 'steam', 'passkeys'].includes(activeSection.value));
const selectionViewItems = computed(() => activeSection.value === 'steam' ? filteredSteamItems.value : filteredSectionItems.value);
const selectablePageItems = computed(() => listPagination.slice(selectionViewItems.value).filter(item => item.kind !== 'opaque'));
const allSelectionPageItems = computed(() => selectablePageItems.value.length > 0 && selectablePageItems.value.every(item => selectedItemIds.value.has(item.id)));
watch(managerFilterKey, () => clearItemSelection(), { flush: 'sync' });
watch(vaultItems, items => {
  const available = new Set(items.filter(item => item.kind !== 'opaque').map(item => item.id));
  selectedItemIds.value = new Set([...selectedItemIds.value].filter(id => available.has(id)));
});
const tileOtpPeriod = computed(() => {
  const periods = new Set<number>();
  for (const item of visibleTileItems.value) {
    if (!itemCarriesAuthenticator(item)) continue;
    try {
      const parameters = parametersFromItem(item);
      if (parameters.otpType === "HOTP") continue;
      periods.add(otpSecondsRemaining(parameters, 0));
    } catch { /* Invalid entries render their own unavailable state. */ }
  }
  // Share a countdown only when every timed tile follows the same window.
  // Mixed periods retain their individual timers, including Steam/mOTP rules.
  return periods.size === 1 ? [...periods][0] : undefined;
});
onMounted(initialize);
let liveVault: ReturnType<typeof connectLiveVault> | undefined;
let retryItemRefresh = false;
watch(editorOpen, open => { if (!open) { editingCredentialSnapshot.value = undefined; editingCredentialFormSnapshot = ""; removalRequest.value = undefined; removalReview.value = false; keePassEditorBinding.value = undefined; } });
onMounted(() => {
  liveVault = connectLiveVault(async () => {
    if (lifecycle.value !== "unlocked" || loading.value) return;
    const revision = vaultViewRevision;
    await Promise.all([refreshItems().then(() => { if (revision === vaultViewRevision) retryItemRefresh = false; }).catch(error => {
      if (revision !== vaultViewRevision) return;
      if (retryItemRefresh && !(error instanceof ExtensionRuntimeError && error.code)) {
        retryItemRefresh = false;
        liveVault?.invalidate();
      }
      throw error;
    }), refreshProviders()]);
    if (revision !== vaultViewRevision) return;
    removalRevision.value++;
  }, error => {
    if (error instanceof ExtensionRuntimeError && error.code === "VAULT_LOCKED") clearVaultView();
  });
});
function finishWifiImport(files = false) {
  firstRunWifi.value = false;
  const url = new URL(location.href);
  url.searchParams.delete("onboarding");
  history.replaceState(null, "", url);
  navigate(files ? "settings" : "vault");
  if (files) settingsPage.value = "transfer";
}

watch(lifecycle, (status) => {
  if (status === 'unlocked' && firstRunWifi.value) {
    activeSection.value = 'settings';
    settingsPage.value = 'wifi-sync';
  }
  if (status !== 'unlocked') clearItemSelection();
  if (status !== "unlocked") { closeNativeDraft(); mobileNavOpen.value = false; websiteIconCache.clear(); managerPasskeyInspector.clear(); }
});
onMounted(() => {
  navigationMedia.addEventListener("change", updateNavigationLayout);
  document.addEventListener("keydown", handleNavigationKeydown, true);
  chrome.storage.onChanged.addListener(onVaultSessionChanged);
});
onBeforeUnmount(() => {
  managerPasskeyInspector.clear();
  mdbxExportAbort?.abort();
  liveVault?.disconnect();
  navigationMedia.removeEventListener("change", updateNavigationLayout);
  document.removeEventListener("keydown", handleNavigationKeydown, true);
  chrome.storage.onChanged.removeListener(onVaultSessionChanged);
});

function onVaultSessionChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  const session = changes["monica.secureVault.session.v1"];
  const previous = session?.oldValue as { rawKey?: unknown } | undefined;
  const next = session?.newValue as { rawKey?: unknown } | undefined;
  if (area === "session" && previous?.rawKey && !next?.rawKey) clearVaultView();
}

function updateNavigationLayout(event: MediaQueryListEvent) {
  narrowNavigation.value = event.matches;
  if (!event.matches && mobileNavOpen.value) {
    mobileNavOpen.value = false;
    void nextTick(() => document.querySelector<HTMLElement>(".nav-item.selected")?.focus({ preventScroll: true }));
  }
}

function openNavigation(event?: Event) {
  navigationOpener = event?.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
  mobileNavOpen.value = true;
  void nextTick(() => document.querySelector<HTMLElement>(".nav-item.selected")?.focus());
}

function closeNavigation(focusMain = false) {
  mobileNavOpen.value = false;
  void nextTick(() => {
    const opener = navigationOpener?.isConnected && navigationOpener.getClientRects().length ? navigationOpener : undefined;
    (focusMain ? document.querySelector<HTMLElement>("#main-content") : opener ?? document.querySelector<HTMLElement>(".mobile-menu"))?.focus({ preventScroll: true });
    navigationOpener = undefined;
  });
}

function handleNavigationKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && selectingItems.value && !hasOpenDialog.value && !selectionBusy.value) {
    event.preventDefault(); event.stopImmediatePropagation(); exitItemSelection(); return;
  }
  if (!narrowNavigation.value || !mobileNavOpen.value) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopImmediatePropagation();
    closeNavigation();
    return;
  }
  if (event.key !== "Tab") return;
  const navigation = document.querySelector<HTMLElement>("#primary-navigation");
  if (navigation) containTab(event, navigation);
}

const hasOpenDialog = computed(() => passkeyGuideOpen.value || Boolean(unifiedBackupIntent.value) || Boolean(pendingSelectionTrash.value) || Boolean(restoringProject.value) || createDialogOpen.value || apiTokenEditorOpen.value || filterDialogOpen.value || editorOpen.value || vaultEditorOpen.value || Boolean(vaultDetailItem.value) || Boolean(nativeReviewDraftItem.value) || Boolean(selectedSteamItem.value) || mdbx2DialogOpen.value || mdbx2BatchTransferDialogOpen.value || webDavDialogOpen.value || bitwardenDialogOpen.value || keePassDialogOpen.value || oneDriveDialogOpen.value || Boolean(bitwardenFoldersProvider.value) || Boolean(bitwardenCollectionsProvider.value) || Boolean(keePassGroupsProvider.value) || Boolean(keePassHistoryItem.value) || exportBackupDialogOpen.value || attachmentDialogOpen.value || Boolean(confirmationDialog.value));
let dialogTrigger: HTMLElement | null = null;
let pendingPasswordDetailFocusId: string | undefined;

watch(hasOpenDialog, async (open, wasOpen) => {
  if (open && !wasOpen) {
    dialogTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.addEventListener("keydown", handleDialogKeydown, true);
    await nextTick();
    const dialog = activeDialog();
    const target = dialog?.querySelector<HTMLElement>("[autofocus]") || (dialog && tabStops(dialog)[0]);
    target?.focus();
  } else if (!open && wasOpen) {
    document.removeEventListener("keydown", handleDialogKeydown, true);
    await nextTick();
    if (!document.querySelector('.dialog-leave-active')) restoreDialogFocus();
  }
});

onBeforeUnmount(() => document.removeEventListener("keydown", handleDialogKeydown, true));

function restoreDialogFocus() {
  if (hasOpenDialog.value) return;
  dialogTrigger?.focus({ preventScroll: true });
  dialogTrigger = null;
}

async function focusActiveDialog() {
  const dialog = activeDialog();
  const passwordId = pendingPasswordDetailFocusId;
  pendingPasswordDetailFocusId = undefined;
  if (dialog && passwordId && vaultDetailItem.value?.id === passwordId) {
    const action = [...dialog.querySelectorAll<M3eListActionElement>('[data-project-navigation] [data-password-member-id]')]
      .find(element => element.dataset.passwordMemberId === passwordId);
    if (action) {
      await action.updateComplete;
      if (activeDialog() === dialog && vaultDetailItem.value?.id === passwordId) { action.focus(); return; }
    }
  }
  if (dialog && !dialog.contains(document.activeElement)) {
    (dialog.querySelector<HTMLElement>('[autofocus]') || tabStops(dialog)[0])?.focus();
  }
}

function activeDialog(): HTMLElement | null {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], m3e-dialog[open]')).filter(dialog => !dialog.closest('.dialog-leave-active'));
  return dialogs[dialogs.length - 1] || null;
}

function handleDialogKeydown(event: KeyboardEvent) {
  if (CSS.supports('selector(select:open)') && document.querySelector('select:open')) return;
  if (CSS.supports('selector(:popover-open)') && document.querySelector('m3e-menu:popover-open, m3e-option-panel:popover-open')) return;
  const dialog = activeDialog();
  if (!dialog) return;
  if (dialog.localName === "m3e-dialog") return;
  if (event.key === "Escape") {
    event.preventDefault();
    if (dialog.hasAttribute("data-nested-dialog")) {
      // The enclosing M3E dialog also handles Escape; keep this key scoped to
      // the top nested panel so the underlying editor draft stays open.
      event.stopImmediatePropagation();
      dialog.querySelector<HTMLElement>("[data-dialog-close]")?.click(); return;
    }
    if (unifiedBackupIntent.value) unifiedBackupIntent.value = undefined;
    else if (restoringProject.value) dialog.querySelector<HTMLElement>('[data-dialog-close]')?.click();
    else if (filterDialogOpen.value) filterDialogOpen.value = false;
    else if (confirmationDialog.value) dialog.querySelector<HTMLElement>("[data-dialog-close]")?.click();
    else if (keePassHistoryItem.value) dialog.querySelector<HTMLElement>("[data-dialog-close]")?.click();
    else if (attachmentDialogOpen.value) dialog.querySelector<HTMLElement>("[data-dialog-close]")?.click();
    else if (mdbx2BatchTransferDialogOpen.value) dialog.querySelector<HTMLElement>("[data-dialog-close]")?.click();
    else if (bitwardenCollectionsProvider.value) dialog.querySelector<HTMLElement>("[data-dialog-close]")?.click();
    else if (bitwardenFoldersProvider.value) dialog.querySelector<HTMLElement>("[data-dialog-close]")?.click();
    else if (keePassGroupsProvider.value) dialog.querySelector<HTMLElement>("[data-dialog-close]")?.click();
    else if (exportBackupDialogOpen.value) closeExportBackupDialog();
    else if (mdbx2DialogOpen.value) dialog.querySelector<HTMLElement>("[data-dialog-close]")?.click();
    else if (keePassDialogOpen.value) closeKeePassDialog();
    else if (oneDriveDialogOpen.value) dialog.querySelector<HTMLElement>('[data-dialog-close]')?.click();
    else if (bitwardenDialogOpen.value) closeBitwardenDialog();
    else if (webDavDialogOpen.value) closeWebDavDialog();
    else if (nativeReviewDraftItem.value) closeNativeDraft();
    else if (vaultDetailItem.value) vaultDetailItem.value = undefined;
    else if (createDialogOpen.value) createDialogOpen.value = false;
    else if (apiTokenEditorOpen.value) dialog.querySelector<HTMLElement>('[data-dialog-close]')?.click();
    else if (vaultEditorOpen.value) dialog.querySelector<HTMLElement>('[data-dialog-close]')?.click();
    else if (!credentialSaving.value) {
      if (removalReview.value && !removalRequest.value) void setRemovalReview(false);
      else requestLoginClose();
    }
    return;
  }
  containTab(event, dialog);
}

async function initialize() {
  const revision = vaultViewRevision;
  runtimeReloadRequired.value = false;
  authError.value = "";
  startupFailed.value = false;
  readPersistedProtectionMode();
  loading.value = true;
  try {
    const status = await vaultClient.status();
    if (revision !== vaultViewRevision) return;
    void vaultClient.recoverMdbx2Imports().catch(() => undefined);
    // Native capability discovery must not block access to the encrypted vault.
    // Its own controls remain busy until the native host responds.
    void refreshWindowsHelloStatus();
    if (status === "unlocked") await Promise.all([refreshItems(), refreshProviders(), refreshAutofillSitePolicy()]);
    if (revision !== vaultViewRevision) return;
    // A session alone does not prove that its vault contents were read. Never
    // expose the empty initial arrays as a successfully loaded password vault.
    lifecycle.value = status;
  } catch (error) {
    if (revision !== vaultViewRevision) return;
    clearVaultView();
    startupFailed.value = true;
    handleAuthError(error);
  } finally {
    loading.value = false;
  }
}

function readPersistedProtectionMode() {
  try {
    const value = localStorage.getItem(PROTECTION_MODE_STORAGE_KEY);
    if (value === "master-password" || value === "device-key") protectionMode.value = value;
    else protectionMode.value = "unknown";
  } catch {
    protectionMode.value = "unknown";
  }
}

function rememberProtectionMode(mode: "master-password" | "device-key") {
  protectionMode.value = mode;
  try {
    localStorage.setItem(PROTECTION_MODE_STORAGE_KEY, mode);
  } catch {
    // Storage may be unavailable in private mode; the runtime still validates.
  }
}

async function chooseFirstRunAction(action: FirstRunAction) {
  if (lifecycle.value !== 'uninitialized' || authBusy.value || securityBusy.value || firstRunImportBusy.value) return;
  auth.masterPassword = auth.confirmation = '';
  restoreForm.backupPassword = restoreForm.currentPassword = '';
  authError.value = securityError.value = '';
  authAction.value = action;
  await nextTick();
  document.querySelector<HTMLElement>(action === 'start' ? '.first-run-actions button' : '.auth-step-heading')?.focus();
}

function submitAuthForm() {
  if (lifecycle.value === "uninitialized") {
    if (authAction.value === "create" || authAction.value === "wifi") return setupVault();
    return;
  }
  return unlockVault();
}

async function setupVault() {
  authError.value = "";
  if (authAction.value !== "create" && authAction.value !== "wifi") return;
  if (auth.masterPassword && auth.masterPassword.length < MIN_MASTER_PASSWORD_LENGTH) {
    authError.value = tr('主密码至少需要 {0} 个字符。', { 0: MIN_MASTER_PASSWORD_LENGTH });
    return;
  }
  if (auth.masterPassword !== auth.confirmation) {
    authError.value = tr('两次输入的主密码不一致。');
    return;
  }
  if (authAction.value === "wifi") {
    const url = new URL(location.href);
    url.searchParams.set("onboarding", "wifi");
    history.replaceState(null, "", url);
    firstRunWifi.value = true;
  }
  await authenticate(() => vaultClient.setup(auth.masterPassword));
}

async function finishFirstRunMdbx(items: VaultItem[], protection: "master-password" | "device-key") {
  vaultItems.value = items;
  lifecycle.value = "unlocked";
  rememberProtectionMode(protection);
  auth.masterPassword = "";
  auth.confirmation = "";
  authError.value = "";
  await Promise.all([refreshItems(), refreshProviders()]);
}

async function unlockVault() {
  authError.value = "";
  await authenticate(() => vaultClient.unlock(auth.masterPassword));
}

async function authenticate(action: () => Promise<VaultItem[]>) {
  if (runtimeReloadRequired.value) return;
  const revision = vaultViewRevision;
  authBusy.value = true;
  try {
    const items = await action();
    if (revision !== vaultViewRevision) return;
    vaultItems.value = items;
    await Promise.all([refreshItems(), refreshProviders()]);
    if (revision !== vaultViewRevision) return;
    lifecycle.value = "unlocked";
    rememberProtectionMode(auth.masterPassword ? "master-password" : "device-key");
    auth.masterPassword = "";
    auth.confirmation = "";
  } catch (error) {
    handleAuthError(error);
  } finally {
    authBusy.value = false;
  }
}

async function lockVault() {
  const hasLocalKeePassChanges = Object.entries(keePassSessions.value).some(([providerId, session]) =>
    session.dirty && !isRemoteKeePassSource(providers.value.find((provider) => provider.id === providerId)?.config.sourceMode)
      && !hasLocalKeePassWorkingCopy(providers.value.find((provider) => provider.id === providerId)?.config || {}));
  if (hasLocalKeePassChanges && !window.confirm(tr('KeePass 数据库还有未导出的修改。现在锁定会丢失这些内存中的 KDBX 改动，仍要继续吗？'))) return;
  try {
    await vaultClient.lock();
  } catch (error) {
    showNotice(errorMessage(error));
    return;
  }
  clearVaultView();
  void refreshWindowsHelloStatus();
}

function clearVaultView() {
  retryItemRefresh = false;
  inheritedDraftChanges.value = false;
  managerScopesRestored = false; managerScopes.value = {};
  mdbxExportAbort?.abort();
  editingCredentialFormSnapshot = "";
  vaultViewRevision++;
  notice.value = webDavError.value = webDavBusy.value = activeSyncProviderId.value = "";
  syncingAllBitwarden.value = false;
  keePassBusy.value = mdbx2Busy.value = "";
  activeKeePassProviderId.value = activeMdbx2ProviderId.value = "";
  mdbx2HostStatuses.value = {};
  unifiedBackupIntent.value = undefined;
  vaultItems.value = [];
  archivedItems.value = [];
  deletedItems.value = [];
  restoringProject.value = undefined;
  lifecycle.value = "locked";
  loading.value = false;
  providers.value = [];
  providerQueues.value = [];
  providerConflicts.value = [];
  lockedAutofillIds.value = [];
  vaultDetailItem.value = undefined;
  vaultEditorItem.value = undefined;
  steamAccountId.value = undefined;
  apiTokenEditorItem.value = undefined;
  apiTokenCreateDraft.value = undefined;
  apiTokenEditorOpen.value = false;
  createDialogOpen.value = false;
  credentialSaving.value = false;
  removalRequest.value = undefined; removalReview.value = false;
  editingId.value = null;
  editingCredentialSnapshot.value = undefined;
  filterDialogOpen.value = false;
  settingsPage.value = 'home';
  selectedEncryptedBackup.value = null;
  selectedEncryptedBackupName.value = "";
  query.value = "";
  clearManagerFilters();
  Object.assign(form, emptyLoginForm());
  Object.assign(passwordChange, { currentPassword: "", newPassword: "", confirmation: "" });
  Object.assign(restoreForm, { backupPassword: "", currentPassword: "" });
  auth.masterPassword = auth.confirmation = "";
  webDavForm.password = webDavForm.backupPassword = "";
  bitwardenForm.masterPassword = bitwardenForm.twoFactorCode = bitwardenForm.newDeviceOtp = "";
  clearSpecialQr();
  closeExportBackupDialog();
  activeSection.value = "vault";
  editorOpen.value = false;
  vaultEditorOpen.value = false;
  webDavDialogOpen.value = false;
  bitwardenDialogOpen.value = false;
  confirmationDialog.value = null;
  passkeyGuideOpen.value = false;
  confirmationBusy.value = false;
  confirmationError.value = "";
  closeBitwardenFolders();
  closeBitwardenCollections();
  mdbx2DialogOpen.value = false;
  mdbx2BatchTransferDialogOpen.value = false;
  mdbx2BatchTransferTargetProviderId.value = undefined;
  editingMdbx2Id.value = undefined;
  batchTransferScope.value = undefined;
  closeAttachmentDialog();
  closeKeePassHistory();
  closeKeePassGroups();
  closeKeePassDialog();
  oneDriveDialogOpen.value = false;
  editingOneDriveProvider.value = undefined;
  keePassSessions.value = {};
  keePassRemoteStatuses.value = {};
  keePassCardErrors.value = {};
  mdbx2RuntimeStatuses.value = {};
  mdbx2SyncStatuses.value = {};
  // A dirty Vue computed keeps its previous value until read again. Refresh
  // these snapshots after clearing the inputs, before the locked UI stops using them.
  for (const selector of vaultSelectors) void selector.value;
}

async function refreshAutofillSitePolicy() {
  autofillSitePolicy.value = await vaultClient.getAutofillSitePolicy();
}

async function refreshWindowsHelloStatus() {
  const requestRevision = ++windowsHelloStatusRevision, revision = vaultViewRevision;
  const current = () => requestRevision === windowsHelloStatusRevision && revision === vaultViewRevision;
  windowsHelloBusy.value = "status";
  windowsHelloError.value = "";
  try {
    const status = await vaultClient.windowsHelloStatus();
    if (!current()) return;
    windowsHelloStatus.value = status;
    if (windowsHelloStatus.value.protectionMode !== "unknown") rememberProtectionMode(windowsHelloStatus.value.protectionMode);
  } catch (error) {
    if (current()) { windowsHelloStatus.value = null; windowsHelloError.value = errorMessage(error); }
  } finally {
    if (requestRevision === windowsHelloStatusRevision && windowsHelloBusy.value === "status") windowsHelloBusy.value = "";
  }
}

async function unlockVaultWithWindowsHello() {
  windowsHelloBusy.value = "verify";
  authError.value = "";
  windowsHelloError.value = "";
  try {
    vaultItems.value = await vaultClient.unlockWithWindowsHello();
    lifecycle.value = "unlocked";
    rememberProtectionMode("device-key");
    await Promise.all([refreshItems(), refreshProviders(), refreshWindowsHelloStatus()]);
  } catch (error) {
    handleAuthError(error);
  } finally {
    windowsHelloBusy.value = "";
  }
}

function enrollWindowsHello() {
  confirmationError.value = "";
  confirmationDialog.value = {
    kind: "windows-hello-enroll",
    title: tr('注册 Windows Hello？'),
    message: tr('Windows 将显示系统验证界面，并为 Monica 创建专用平台凭据。'),
    context: tr('注册后，设备密钥解锁将要求 Windows Hello。私钥始终留在 Windows；取消、超时或失败不会改变当前解锁方式，主密码恢复路径继续保留。'),
    confirmLabel: tr('确认注册 Windows Hello'),
    tone: "attention"
  };
}

async function applyWindowsHelloEnrollment() {
  windowsHelloBusy.value = "enroll";
  windowsHelloError.value = "";
  try {
    await vaultClient.enrollWindowsHello();
    await refreshWindowsHelloStatus();
    showNotice(tr('Windows Hello 已注册；下次设备密钥解锁将要求系统验证。'));
  } catch (error) {
    windowsHelloError.value = errorMessage(error);
    throw error;
  } finally {
    windowsHelloBusy.value = "";
  }
}

function revokeWindowsHello() {
  confirmationError.value = "";
  confirmationDialog.value = {
    kind: "windows-hello-revoke",
    title: tr('撤销本机 Windows Hello 绑定？'),
    message: tr('此操作会删除 Monica 在当前 Windows 用户下的平台凭据绑定。'),
    context: tr('加密密码库和设备密钥不会被删除。撤销后，设备密钥解锁不再要求 Windows Hello；主密码恢复路径保持不变。'),
    confirmLabel: tr('确认撤销本机绑定'),
    tone: "danger"
  };
}

async function applyWindowsHelloRevocation() {
  windowsHelloBusy.value = "revoke";
  windowsHelloError.value = "";
  try {
    await vaultClient.revokeWindowsHello();
    await refreshWindowsHelloStatus();
    showNotice(tr('Windows Hello 本机绑定已撤销。'));
  } catch (error) {
    windowsHelloError.value = errorMessage(error);
    throw error;
  } finally {
    windowsHelloBusy.value = "";
  }
}

let itemRefreshRevision = 0;
async function refreshItems() {
  const revision = vaultViewRevision;
  const requestRevision = ++itemRefreshRevision;
  const [snapshot, displayPreferences] = await Promise.all([vaultClient.itemSnapshot(), managerScopesRestored ? undefined : vaultClient.getHomePreferences()]);
  if (revision !== vaultViewRevision || requestRevision !== itemRefreshRevision) return;
  const active = snapshot.items.filter(item => !item.deletedAt && !item.archivedAt);
  const archived = snapshot.items.filter(item => !item.deletedAt && Boolean(item.archivedAt));
  const deleted = snapshot.items.filter(item => Boolean(item.deletedAt));
  vaultItems.value = active;
  if (!managerScopesRestored && displayPreferences) {
    managerScopes.value = displayPreferences.managerScopes || {};
    const scope = readManagerScope(managerScopes.value,activeSection.value);
    databaseSourceFilter.value = scope.source; folderFilter.value = scope.folder;
    managerScopesRestored = true;
  }
  archivedItems.value = archived;
  deletedItems.value = deleted;
  lockedAutofillIds.value = snapshot.lockedAutofillIds;
  const detailId = vaultDetailItem.value?.id;
  if (detailId) vaultDetailItem.value = active.find(item => item.id === detailId) || archived.find(item => item.id === detailId) || deleted.find(item => item.id === detailId);
}

function reflectSavedItems(saved: VaultItem[], allowLockedAutofill?: boolean) {
  itemRefreshRevision++;
  retryItemRefresh = true;
  liveVault?.invalidate();
  const changes = new Map(saved.map(item => [item.id, item]));
  const merge = (current: VaultItem[], incoming: VaultItem[]) => {
    const existing = new Set(current.map(item => item.id));
    const replacements = new Map(incoming.map(item => [item.id, item]));
    return [...incoming.filter(item => !existing.has(item.id)),
      ...current.filter(item => !changes.has(item.id) || replacements.has(item.id)).map(item => replacements.get(item.id) ?? item)];
  };
  vaultItems.value = merge(vaultItems.value, saved.filter(item => !item.archivedAt && !item.deletedAt));
  archivedItems.value = merge(archivedItems.value, saved.filter(item => item.archivedAt && !item.deletedAt));
  if (vaultDetailItem.value) vaultDetailItem.value = changes.get(vaultDetailItem.value.id) ?? vaultDetailItem.value;
  if (allowLockedAutofill !== undefined && saved.length) {
    const ids = new Set(lockedAutofillIds.value);
    if (allowLockedAutofill) ids.add(saved[0].id);
    else ids.delete(saved[0].id);
    lockedAutofillIds.value = [...ids];
  }
}

let providerRefreshRevision = 0;
async function refreshProviders() {
  const revision = vaultViewRevision;
  const requestRevision = ++providerRefreshRevision;
  const [nextProviders, nextQueues, nextConflicts] = await Promise.all([
    vaultClient.listProviders(),
    vaultClient.providerQueueStatus(),
    vaultClient.listProviderConflicts()
  ]);
  if (revision !== vaultViewRevision || requestRevision !== providerRefreshRevision) return;
  providers.value = nextProviders;
  providerQueues.value = nextQueues;
  providerConflicts.value = nextConflicts;
  await Promise.all([refreshKeePassSessions(nextProviders), refreshMdbx2Statuses(nextProviders)]);
}

let keePassRefreshRevision = 0;
async function refreshKeePassSessions(accounts = providers.value) {
  const revision = vaultViewRevision, request = ++keePassRefreshRevision;
  const entries = await Promise.all(accounts.filter((provider) => provider.kind === "keepass").map(async (provider) => {
    if (isRemoteKeePassSource(provider.config.sourceMode)) {
      try {
        const remote = await vaultClient.keePassRemoteStatus(provider.id);
        const session = remote.sessionState === "unlocked" ? await vaultClient.keePassStatus(provider.id) : undefined;
        return { providerId: provider.id, remote, session };
      } catch (error) {
        return { providerId: provider.id, error };
      }
    }
    try {
      return { providerId: provider.id, session: await vaultClient.keePassStatus(provider.id) };
    } catch (error) {
      return { providerId: provider.id, error };
    }
  }));
  if (revision !== vaultViewRevision || request !== keePassRefreshRevision) return;
  keePassSessions.value = Object.fromEntries(entries.flatMap((entry) => entry.session ? [[entry.providerId, entry.session]] : []));
  keePassRemoteStatuses.value = Object.fromEntries(entries.flatMap((entry) => entry.remote ? [[entry.providerId, entry.remote]] : []));
  const nextErrors = { ...keePassCardErrors.value };
  for (const entry of entries) {
    if (entry.error) nextErrors[entry.providerId] = { message: errorMessage(entry.error), code: errorCode(entry.error) };
    else delete nextErrors[entry.providerId];
  }
  keePassCardErrors.value = nextErrors;
}

let mdbxRefreshRevision = 0;
async function refreshMdbx2Statuses(accounts = providers.value) {
  const revision = vaultViewRevision, request = ++mdbxRefreshRevision;
  const mdbx2Accounts = accounts.filter((provider) => provider.kind === "mdbx2");
  if (!mdbx2Accounts.length) {
    mdbx2HostStatuses.value = {};
    mdbx2RuntimeStatuses.value = {};
    mdbx2SyncStatuses.value = {};
    return;
  }
  const entries = await Promise.all(mdbx2Accounts.map(async (provider) => {
    const host = await vaultClient.mdbx2HostStatus(provider.id).catch(() => undefined);
    if (!host || host.availability !== "ready") return { providerId: provider.id, host };
    const [runtime, sync] = await Promise.all([
      vaultClient.mdbx2VaultStatus(provider.id).catch(() => undefined),
      vaultClient.mdbx2SyncStatus(provider.id).catch(() => undefined)
    ]);
    return { providerId: provider.id, runtime, sync, host };
  }));
  if (revision !== vaultViewRevision || request !== mdbxRefreshRevision) return;
  mdbx2HostStatuses.value = Object.fromEntries(entries.flatMap(entry => entry.host ? [[entry.providerId, entry.host]] : []));
  mdbx2RuntimeStatuses.value = Object.fromEntries(entries.flatMap((entry) => entry.runtime ? [[entry.providerId, entry.runtime]] : []));
  mdbx2SyncStatuses.value = Object.fromEntries(entries.flatMap((entry) => entry.sync ? [[entry.providerId, entry.sync]] : []));
}

function queueFor(providerId: string) {
  return providerQueues.value.find((queue) => queue.providerId === providerId);
}

function conflictsFor(providerId: string) {
  return providerConflicts.value.filter((conflict) => conflict.providerId === providerId);
}

function conflictTitle(conflict: ProviderConflictSummary) {
  return conflict.local?.title || conflict.remote?.title || tr('密码源级冲突');
}

function webDavEndpointLabel(provider: ProviderAccount): string {
  const raw = typeof provider.config.baseUrl === "string" ? provider.config.baseUrl.trim() : "";
  if (!raw) return tr('WebDAV 服务器');
  try {
    const url = new URL(raw);
    return url.host || tr('WebDAV 服务器');
  } catch {
    return tr('WebDAV 服务器地址已配置');
  }
}

function navigate(section: Section) {
  settingsPage.value = 'home';
  if (section !== activeSection.value) kindFilter.value = undefined;
  if (section !== activeSection.value) {
    const scope = readManagerScope(managerScopes.value, section);
    databaseSourceFilter.value = scope.source;
    folderFilter.value = scope.folder;
  }
  activeSection.value = section;
  if (mobileNavOpen.value) closeNavigation(true);
  void nextTick(() => window.scrollTo({ top: 0, behavior: "instant" }));
  if (section === "providers") void refreshProviders();
  if (section === "settings") void Promise.all([refreshWindowsHelloStatus(), refreshAutofillSitePolicy()]);
}

function clearManagerFilters() {
  databaseSourceFilter.value = "all";
  folderFilter.value = "all";
  activeQuickFilters.value = [];
  kindFilter.value = undefined;
}

function sectionTitle(section: Section): string {
  return ({ vault: tr('全部项目'), 'api-tokens': tr('API 密钥'), passwords: tr('登录项'), wallet: tr('钱包与身份'), notes: tr('安全笔记'), totp: tr('动态验证码'), steam: "Steam", passkeys: "Passkey", sends: tr('安全发送'), archive: tr('归档'), trash: tr('回收站'), generator: tr('生成器'), providers: tr('密码源'), settings: tr('设置与备份') } as const)[section];
}

const sectionLead = computed(() => {
  switch (activeSection.value) {
    case "passkeys": return tr('查看 Passkey 来源与使用状态；私钥始终保持隐藏。');
    case "archive": return tr('归档项目从普通分类、自动填充和 Passkey 候选中隐藏，取消归档后恢复使用。');
    case "trash": return tr('已删除的项目可在此恢复，不会自动永久删除。');
    default: return "";
  }
});

function filterManagerItems(items: VaultItem[]): VaultItem[] {
  return items.filter(matchesManagerFilters);
}

function isLocalItem(item: VaultItem): boolean {
  return homeSourceIds(item, providers.value).every(id => id === "local");
}

function toggleAndroidQuickFilter(filter: AndroidQuickFilter): void {
  activeQuickFilters.value = activeQuickFilters.value.includes(filter)
    ? activeQuickFilters.value.filter((value) => value !== filter)
    : [...activeQuickFilters.value, filter];
}

function hasAndroidFilter(filter: AndroidQuickFilter): boolean {
  return activeQuickFilters.value.includes(filter);
}

const hasActiveManagerFilter = computed(() => databaseSourceFilter.value !== "all" || folderFilter.value !== "all" || activeQuickFilters.value.length > 0 || Boolean(kindFilter.value));
const searchableSection = computed(() => filterableSection.value || activeSection.value === "sends");
const externalProviderCount = computed(() => providers.value.filter((provider) => provider.kind !== "local" && provider.enabled).length);
const providerAttentionCount = computed(() => providerConflicts.value.length + providers.value.filter((provider) => provider.enabled && Boolean(provider.lastError)).length);
const managerQuickFilterOptions = computed((): Array<{ key: AndroidQuickFilter; label: string; icon: string }> => [
  { key: 'favorite', label: tr('收藏'), icon: 'star' },
  { key: 'two-fa', label: tr('验证码'), icon: 'security' },
  { key: 'notes', label: tr('笔记'), icon: 'description' },
  { key: 'passkey', label: 'Passkey', icon: 'key_vertical' },
  { key: 'uncategorized', label: tr('未分类'), icon: 'folder_off' },
  { key: 'local-only', label: tr('仅本地'), icon: 'key' },
  { key: 'attachments', label: tr('附件'), icon: 'attach_file' }
]);
const activeFilterChips = computed(() => {
  const chips: Array<{ id: string; label: string; icon: string; clear: () => void }> = [];
  if (databaseSourceFilter.value !== "all") {
    const label = sourceNames.value[databaseSourceFilter.value];
    if (label) chips.push({ id: `db:${databaseSourceFilter.value}`, label, icon: "database", clear: () => { databaseSourceFilter.value = "all"; } });
  }
  if (kindFilter.value) {
    chips.push({ id: `kind:${kindFilter.value}`, label: itemKindLabel(kindFilter.value), icon: itemIcon(kindFilter.value), clear: () => { kindFilter.value = undefined; } });
  }
  if (folderFilter.value !== "all") {
    const label = folderFilter.value === "uncategorized" ? tr("未分类") : databaseFolders.value.find((folder) => folder.key === folderFilter.value)?.label;
    if (label) chips.push({ id: `folder:${folderFilter.value}`, label, icon: "folder", clear: () => { folderFilter.value = "all"; } });
  }
  for (const option of managerQuickFilterOptions.value) {
    if (hasAndroidFilter(option.key)) {
      chips.push({ id: `quick:${option.key}`, label: option.label, icon: option.icon, clear: () => toggleAndroidQuickFilter(option.key) });
    }
  }
  return chips;
});
const managerFilterSummary = computed(() => activeFilterChips.value.map((chip) => chip.label).join(' · '));

function matchesManagerFilters(item: VaultItem): boolean {
  if (kindFilter.value && item.kind !== kindFilter.value) return false;
  if (managerSearch.value && !managerSearch.value(itemSearchText(item))) return false;
  if (!matchesManagerFolder(item, folderFilter.value, databaseSourceFilter.value, providers.value)) return false;
  if (hasAndroidFilter("favorite") && !item.favorite) return false;
  if (hasAndroidFilter("two-fa") && !itemCarriesAuthenticator(item)) return false;
  if (hasAndroidFilter("notes") && itemSection(item) !== "notes") return false;
  if (hasAndroidFilter("passkey") && itemSection(item) !== "passkeys") return false;
  if (hasAndroidFilter("uncategorized") && !matchesManagerFolder(item, "uncategorized", databaseSourceFilter.value, providers.value)) return false;
  if (hasAndroidFilter("local-only") && !isLocalItem(item)) return false;
  if (hasAndroidFilter("attachments") && !(item.imagePaths?.length || item.boundNoteId !== undefined || item.boundNoteEntryId)) return false;
  return true;
}

function providerName(item: VaultItem): string {
  const reference = item.providerRefs[0];
  if (!reference) return tr('Monica 本地库');
  const provider = providers.value.find((candidate) => candidate.id === reference.providerId);
  return provider?.kind === 'local' ? tr('Monica 本地库') : provider?.name || tr('外部密码源');
}

function providerDisplayName(provider: ProviderAccount): string {
  if (provider.kind !== "bitwarden") return provider.name;
  const email = typeof provider.config.email === "string" ? provider.config.email.trim() : "";
  return email ? `${provider.name} · ${email}` : provider.name;
}

function attachmentProvidersFor(item: VaultItem): ProviderAccount[] {
  if (!item.providerRefs.length) return [...attachmentProviderById.value.values()].filter(provider => provider.kind === 'local' && provider.enabled);
  const seen = new Set<string>();
  return item.providerRefs.flatMap((reference) => {
    const provider = attachmentProviderById.value.get(reference.providerId);
    if (!provider || seen.has(provider.id)) return [];
    seen.add(provider.id);
    return [provider];
  });
}

function openAttachmentDialog(item: VaultItem) {
  const candidates = attachmentProvidersFor(item);
  if (!candidates.length) return;
  attachmentDialogItem.value = item;
  attachmentDialogProviders.value = candidates;
  attachmentDialogOpen.value = true;
}

function closeAttachmentDialog() {
  attachmentDialogOpen.value = false;
  attachmentDialogItem.value = undefined;
  attachmentDialogProviders.value = [];
}

function keePassHistoryProvidersFor(item: VaultItem): ProviderAccount[] {
  const seen = new Set<string>();
  return item.providerRefs.flatMap((reference) => {
    const provider = keePassHistoryProviderById.value.get(reference.providerId);
    if (!provider || seen.has(provider.id)) return [];
    seen.add(provider.id);
    return [provider];
  });
}

function openKeePassHistory(item: VaultItem) {
  const candidates = keePassHistoryProvidersFor(item);
  if (!candidates.length) return;
  keePassHistoryItem.value = item;
  keePassHistoryProviders.value = candidates;
}

function closeKeePassHistory() {
  keePassHistoryItem.value = undefined;
  keePassHistoryProviders.value = [];
}

async function handleKeePassHistoryChanged() {
  await Promise.all([refreshKeePassSessions(), refreshItems()]);
}

function openBitwardenFolders(provider: ProviderAccount) {
  bitwardenFoldersProvider.value = provider;
}

function closeBitwardenFolders() {
  bitwardenFoldersProvider.value = undefined;
}

function openBitwardenCollections(provider: ProviderAccount) {
  bitwardenCollectionsProvider.value = provider;
}

function closeBitwardenCollections() {
  bitwardenCollectionsProvider.value = undefined;
}

async function handleBitwardenFoldersChanged() {
  await Promise.all([refreshItems(), refreshProviders()]);
}

function vaultItemStatus(item: VaultItem): string {
  if (item.deletedAt) return tr('回收站');
  if (item.archivedAt) return tr('已归档');
  if (item.kind === "passkey") return item.userName || item.rpId || "Passkey";
  if (item.kind === "totp" && item.otpType === "STEAM") return "Steam Guard";
  return tr('敏感字段已遮罩');
}

async function removeVaultItem(item: VaultItem) {
  if (item.kind === "login") return removeCredential(item);
  if (item.kind === "opaque" && !isLocalOnlyVaultItem(item, providers.value)) { showNotice(item.readOnlyReason); return; }
  if (!window.confirm(tr('将“{0}”移到回收站？可在回收站恢复。{1}', { 0: item.title, 1: isLocalOnlyVaultItem(item, providers.value) ? '' : tr('删除也会同步到关联的密码源。') }))) return;
  try {
    await vaultClient.deleteItem(item.id);
    await refreshItems();
    showNotice(tr('已移到回收站，可在回收站恢复。'));
  } catch (error) {
    showNotice(errorMessage(error));
  }
}

async function deletePasswordHistory(item: LoginItem, index: number) {
  const updated = await vaultClient.deletePasswordHistory(item.id, index, item.updatedAt);
  if (vaultDetailItem.value?.id === item.id) vaultDetailItem.value = updated;
  await refreshItems();
}

async function unarchiveItem(item: VaultItem) {
  if (unarchivingItemIds.value.includes(item.id)) return;
  unarchivingItemIds.value = [...unarchivingItemIds.value, item.id];
  try {
    await vaultClient.unarchiveItem(item.id, item.updatedAt);
    await refreshItems();
    showNotice(tr('{0}已取消归档。', { 0: itemKindLabel(item.kind) }));
  } catch (error) {
    showNotice(error instanceof Error ? error.message : tr('恢复失败，请重试。'));
  } finally {
    unarchivingItemIds.value = unarchivingItemIds.value.filter(id => id !== item.id);
  }
}

async function restoreDeletedItem(item: VaultItem) {
  try {
    await vaultClient.restoreItem(item.id);
    await refreshItems();
    showNotice(tr('{0}已从回收站恢复。', { 0: itemKindLabel(item.kind) }));
  } catch (error) {
    showNotice(error instanceof Error ? error.message : tr('恢复失败，请重试。'));
  }
}

async function emptyTrash() {
  if (emptyingTrash.value) return;
  if (!removableTrashItems.value.length) {
    showNotice(tr('没有可清空的本地项目；其他密码源项目请在对应密码源中删除。'));
    return;
  }
  if (!window.confirm(tr('永久删除回收站中的 {0} 个本地项目？其他密码源项目会保留。', { 0: removableTrashItems.value.length }))) return;
  if (!window.confirm(tr('再次确认：此操作无法撤销。这些项目会从本机永久删除。Wi-Fi 同步的「只同步新增和修改」开启时（默认），删除不会发送到 Android；关闭该开关后，Android 会在下次允许发送的同步中删除对应项目。'))) return;
  emptyingTrash.value = true;
  try {
    const result = await vaultClient.emptyLocalTrash();
    await refreshItems();
    showNotice(result.retained
      ? tr('已永久删除 {0} 个本地项目；{1} 个其他密码源项目保留在回收站。', { 0: result.removed, 1: result.retained })
      : tr('已永久删除 {0} 个本地项目。', { 0: result.removed }));
  } catch (error) {
    showNotice(error instanceof Error ? tr(error.message) : tr('清空回收站失败，请重试。'));
  } finally {
    emptyingTrash.value = false;
  }
}

function openProjectRestore(item: VaultItem) {
  const members = restoreCohortLeaders.value.get(item.id);
  if (!members) return;
  const project = keePassRestoreProject(item, [...vaultItems.value, ...archivedItems.value, ...deletedItems.value], providers.value);
  restoringProject.value = { items: structuredClone(members), anchorItemId: item.id, sourceName: providerName(item),
    ...(project.length ? { keepassProject: structuredClone(project) } : {}) };
}
function showPendingRestores() { restoringProject.value = undefined; navigate('providers'); removalRevision.value++; }
async function projectRestoreCompleted() {
  const queued = Boolean(restoringProject.value?.keepassProject);
  restoringProject.value = undefined; await refreshItems(); removalRevision.value++;
  showNotice(tr(queued ? '密码项目已在本机恢复，并加入同步队列。' : '密码项目已恢复。'));
  await nextTick(); document.querySelector<HTMLInputElement>('input[aria-label="' + tr('搜索密码库') + '"]')?.focus();
}

function openCreateDialog() {
  createDialogOpen.value = true;
}

async function selectCreateType(type: CreateItemType) {
  createDialogOpen.value = false;
  if (type === "api-token") {
    openCreate();
    editorOpen.value = false;
    apiTokenEditorItem.value = undefined;
    apiTokenEditorOpen.value = true;
  } else if (["PASSWORD", "WIFI", "SSH_KEY", "GPG_KEY", "API_KEY", "BARCODE"].includes(type)) {
    openCreate();
    form.loginType = type as LoginType;
  } else {
    vaultEditorItem.value = undefined;
    vaultEditorTemplate.value = WALLET_TEMPLATES.find(template => template === type);
    vaultEditorKind.value = vaultEditorTemplate.value ? 'identity' : type as EditableVaultKind;
    vaultEditorOpen.value = true;
  }
  await nextTick();
  activeDialog()?.querySelector<HTMLElement>("[autofocus]")?.focus();
}

function openCreate() {
  inheritedDraftChanges.value = false;
  apiTokenCreateDraft.value = undefined;
  keePassEditorBinding.value = undefined;
  editingCredentialFormSnapshot = "";
  editingId.value = null;
  editingCredentialSnapshot.value = undefined;
  Object.assign(form, emptyLoginForm(defaultProviderId.value));
  formError.value = "";
  clearSpecialQr();
  barcodeRenderMode.value = "qr";
  editorOpen.value = true;
}

async function switchCredentialCreate(type: CredentialCreateType, tokenDraft?: ApiTokenDraft, changed = loginClose.needsConfirmation()) {
  if (editingId.value || apiTokenEditorItem.value || credentialSaving.value || !CREDENTIAL_CREATE_TYPES.includes(type)) return;
  inheritedDraftChanges.value = changed;
  if (tokenDraft) {
    apiTokenCreateDraft.value = tokenDraft;
    Object.assign(form, { name: tokenDraft.title, notes: tokenDraft.notes, favorite: tokenDraft.favorite, providerId: tokenDraft.providerId });
  }
  if (type === 'api-token') {
    apiTokenCreateDraft.value = {
      provider: '', apiBase: '', token: '', customFields: [], ...apiTokenCreateDraft.value,
      title: form.name, notes: form.notes, favorite: form.favorite, providerId: form.providerId
    };
  } else form.loginType = type;
  editorOpen.value = type !== 'api-token';
  apiTokenEditorOpen.value = type === 'api-token';
  clearSpecialQr();
  await nextTick();
  activeDialog()?.querySelector<HTMLElement>('[autofocus]')?.focus();
}

watch([editorOpen, apiTokenEditorOpen], ([loginOpen, tokenOpen]) => {
  if (!loginOpen && !tokenOpen) {
    apiTokenCreateDraft.value = undefined;
    inheritedDraftChanges.value = false;
  }
});

function openEdit(item: LoginItem) {
  keePassEditorBinding.value = undefined;
  const source = providers.value.find(provider => provider.id === item.providerRefs[0]?.providerId);
  if (source?.kind === 'keepass' && (isRemoteKeePassSource(source.config.sourceMode) || hasLocalKeePassWorkingCopy(source.config))) {
    keePassEditorBinding.value = { itemId: item.id, providerId: source.id,
      ready: vaultClient.keePassProjectSourceToken(source.id).catch(() => undefined) };
  }
  editingId.value = item.id;
  editingCredentialSnapshot.value = structuredClone(toRaw(item));
  let gpg = { publicKey: "", fingerprint: "", userId: "" }; let gpgError = "";
  if (item.loginType === "GPG_KEY") { try { gpg = readGpgFields(item.customFields); } catch (cause) { gpgError = String(cause); } }
  Object.assign(form, {
    name: item.title,
    username: item.username,
    appName: item.appName ?? "",
    boundNoteEntryId: item.boundNoteEntryId || "", boundNoteEdited: false,
    appPackageName: item.appPackageName ?? "",
    customIconType: item.customIconType,
    customIconValue: item.customIconValue,
    password: item.password,
    wifiPassword: item.password,
    barcodeContent: item.password,
    notes: item.notes,
    favorite: item.favorite,
    archived: Boolean(item.archivedAt),
    allowLockedAutofill: lockedAutofillIds.value.includes(item.id),
    providerId: item.providerRefs[0]?.providerId || providers.value.find((provider) => provider.kind === "local")?.id || "",
    loginType: item.loginType === ("SSH" as LoginType) ? "SSH_KEY" : item.loginType || "PASSWORD",
    ssoProvider: item.ssoProvider || "",
    ssoRefEntryId: item.ssoRefEntryId == null ? "" : String(item.ssoRefEntryId),
    ssoRefLogicalId: item.ssoRefLogicalId || "", ssoRefEdited: false,
    totpSecret: item.totpSecret || "",
    boundTotpItemId: item.boundTotpItemId ?? findBoundTotpItem(item, vaultItems.value)?.id ?? "",
    uriRules: effectiveLoginUriRules(item).map((rule) => ({ ...rule })),
    customFields: item.customFields.map((field) => loginCustomFieldEditor.draft(toRaw(field))),
    passwordGroupId: item.passwordGroupId || "",
    removedPasswordIds: [],
    groupMembers: passwordGroupMembers(item, vaultItems.value).filter(member => member.id !== item.id).map(member => ({ id: member.id, username: member.username, password: member.password, original: structuredClone(toRaw(member)) })),
    passkeyBindings: item.passkeyBindings || "",
    apiKeyUrl: item.customFields.find(field => field.name === "monica_api_key_url")?.value || "",
    gpgPublicKey: gpg.publicKey, gpgFingerprint: gpg.fingerprint, gpgUserId: gpg.userId, gpgError,
    email: item.email || "", phone: item.phone || "", addressLine: item.addressLine || "", city: item.city || "", state: item.state || "", zipCode: item.zipCode || "", country: item.country || "",
    creditCardNumber: item.creditCardNumber || "", creditCardHolder: item.creditCardHolder || "", creditCardExpiry: item.creditCardExpiry || "", creditCardCVV: item.creditCardCVV || "",
    wifiMetadataRaw: item.wifiMetadata || "",
    wifi: parseWifiMetadata(item.wifiMetadata),
    sshKeyDataRaw: item.sshKeyData || "",
    sshKey: parseSshKeyMetadata(item.sshKeyData)
  });
  editingCredentialFormSnapshot = JSON.stringify(toRaw(form));
  formError.value = "";
  clearSpecialQr();
  barcodeRenderMode.value = "qr";
  editorOpen.value = true;
}

function openVaultCreate(section: "wallet" | "notes" | "totp") {
  vaultEditorItem.value = undefined;
  vaultEditorTemplate.value = undefined;
  vaultEditorKind.value = kindFilter.value && kindFilter.value !== "login" && kindFilter.value !== "passkey" && kindFilter.value !== "api-token" && kindFilter.value !== "payment-account" && kindFilter.value !== "opaque"
    ? kindFilter.value : section === "wallet" ? "card" : section === "totp" ? "totp" : "secure-note";
  vaultEditorOpen.value = true;
}

function openVaultEdit(item: VaultItem) {
  if (item.kind === "api-token") {
    apiTokenEditorItem.value = item;
    apiTokenEditorOpen.value = true;
    return;
  }
  if (!isEditableVaultItem(item)) return;
  vaultEditorItem.value = item;
  vaultEditorTemplate.value = undefined;
  vaultEditorKind.value = item.kind;
  vaultEditorOpen.value = true;
}

function openVaultDetail(item: VaultItem) {
  const previous = vaultDetailItem.value;
  const switchingPassword = previous?.kind === 'login' && item.kind === 'login'
    && previous.id !== item.id && passwordGroupKey(previous) === passwordGroupKey(item);
  // The out-in transition creates the new detail after the old one has left.
  // Its after-enter hook restores focus after resetting the revealed secrets.
  pendingPasswordDetailFocusId = switchingPassword ? item.id : undefined;
  vaultDetailItem.value = item;
}

function runTileAction(action: "details" | "edit" | "remove" | "attachments" | "history", item: VaultItem) {
  // Steam tiles may be projections of Android/Bitwarden logins. Editing and
  // deletion must target the canonical item, never persist the display shape.
  const source = vaultItems.value.find(source => source.id === item.id);
  if (!source) return;
  switch (action) {
    case "details": return openVaultDetail(source);
    case "edit": return source.kind === "login" ? openEdit(source) : openVaultEdit(source);
    case "remove": return removeVaultItem(source);
    case "attachments": return openAttachmentDialog(source);
    case "history": return openKeePassHistory(source);
  }
}

function openTile(item: VaultItem) {
  if (activeSection.value === "steam") steamAccountId.value = item.id;
  else runTileAction("details", item);
}

function clearItemSelection() {
  selectingItems.value = false;
  selectedItemIds.value = new Set();
  pendingSelectionTrash.value = undefined;
}

function exitItemSelection() {
  clearItemSelection();
  void nextTick(() => document.querySelector<HTMLElement>('[data-enter-selection]')?.focus());
}

const contextMenu = ref<{
  item: VaultItem;
  x: number;
  y: number;
  section: Section;
  trigger?: HTMLElement | null;
} | null>(null);

function closeItemContextMenu(restoreFocus = false) {
  const trigger = contextMenu.value?.trigger;
  contextMenu.value = null;
  if (restoreFocus && trigger?.isConnected) {
    trigger.focus({ preventScroll: true });
  }
}

function openItemContextMenu(item: VaultItem, x: number, y: number, trigger?: HTMLElement | null) {
  if (lifecycle.value !== 'unlocked' || selectingItems.value || hasOpenDialog.value) return;
  // Tiles can be projections (for example Steam); actions need the canonical row.
  const source = [...vaultItems.value, ...archivedItems.value, ...deletedItems.value].find(source => source.id === item.id);
  if (!source) return;
  contextMenu.value = { item: source, x, y, section: activeSection.value, trigger: trigger ?? null };
}

function openItemMoreMenu(event: MouseEvent, item: VaultItem) {
  const target = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  if (contextMenu.value?.item.id === item.id) {
    closeItemContextMenu(false);
    return;
  }
  const rect = target?.getBoundingClientRect();
  openItemContextMenu(item, rect ? rect.right : event.clientX, rect ? rect.bottom + 4 : event.clientY, target);
}

function handleItemRowKeydown(event: KeyboardEvent, item: VaultItem) {
  if (selectingItems.value) return;
  if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
    event.preventDefault();
    event.stopPropagation();
    const row = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    const focusTarget = (document.activeElement instanceof HTMLElement ? document.activeElement : null) ?? row;
    const rect = row?.getBoundingClientRect();
    openItemContextMenu(item, rect ? rect.right - 24 : 24, rect ? rect.top + rect.height / 2 : 24, focusTarget);
  }
}

async function copyContextLoginSecret(item: LoginItem, field: "username" | "password") {
  if (lifecycle.value !== "unlocked") return;
  const revision = vaultViewRevision;
  try {
    const { value } = await vaultClient.loginSecret(item.id, field);
    if (revision !== vaultViewRevision || lifecycle.value !== "unlocked") return;
    if (!value) {
      showNotice(field === "password" ? tr('此登录项没有保存密码。') : tr('此登录项没有用户名。'));
      return;
    }
    await writeSecretClipboard(value);
    showNotice(tr('已复制{0}（{1}），剪贴板请妥善保管。', { 0: field === "password" ? tr('密码') : tr('用户名'), 1: item.title }));
  } catch (cause) {
    if (revision !== vaultViewRevision) return;
    showNotice(cause instanceof Error ? cause.message : tr('复制失败。'));
  }
}

const contextMenuSubtitle = computed(() => {
  const state = contextMenu.value;
  if (!state) return "";
  const { item } = state;
  const dateText = new Date(item.deletedAt || item.archivedAt || item.updatedAt).toLocaleDateString(locale.value);
  return `${itemKindLabel(item.kind)} · ${providerName(item)} · ${dateText}`;
});

const contextMenuActions = computed<VaultContextMenuAction[]>(() => {
  const state = contextMenu.value;
  if (!state) return [];
  const { item, section } = state;
  const actions: VaultContextMenuAction[] = [
    { id: "details", label: tr('查看详情'), icon: "visibility", run: () => openVaultDetail(item) }
  ];
  const hasCopy = item.kind === "login" && section !== "trash";
  if (hasCopy) {
    if (item.username?.trim()) {
      actions.push({ id: "copy-username", label: tr('复制用户名'), icon: "person", run: () => void copyContextLoginSecret(item, "username") });
    }
    if (item.password) {
      actions.push({ id: "copy-password", label: tr('复制密码'), icon: "password", run: () => void copyContextLoginSecret(item, "password") });
    }
  }
  if (section === "archive") {
    if (item.kind === "login" || isEditableVaultItem(item)) {
      actions.push({ id: "edit", label: tr('编辑'), icon: "edit", separatorBefore: hasCopy, run: () => (item.kind === "login" ? openEdit(item) : openVaultEdit(item)) });
    }
    actions.push({ id: "unarchive", label: tr('取消归档'), icon: "unarchive", disabled: unarchivingItemIds.value.includes(item.id), run: () => void unarchiveItem(item) });
    if (item.kind !== "opaque" || isLocalOnlyVaultItem(item, providers.value)) {
      actions.push({ id: "delete", label: tr('删除'), icon: "delete", danger: true, separatorBefore: true, run: () => void removeVaultItem(item) });
    }
    return actions;
  }
  if (section === "trash") {
    if (item.kind !== "opaque" || isLocalOnlyVaultItem(item, providers.value)) {
      actions.push({ id: "restore", label: tr('恢复'), icon: "restore", separatorBefore: true, run: () => void restoreDeletedItem(item) });
    }
    return actions;
  }
  let addedManagement = false;
  if (item.kind === "login" || isEditableVaultItem(item)) {
    actions.push({
      id: "edit",
      label: item.kind === "login" ? tr('编辑登录项') : tr('编辑{0}', { 0: itemKindLabel(item.kind) }),
      icon: "edit",
      separatorBefore: hasCopy,
      run: () => (item.kind === "login" ? openEdit(item) : openVaultEdit(item))
    });
    addedManagement = true;
  }
  if (attachmentProvidersFor(item).length) {
    actions.push({
      id: "attachments",
      label: tr('管理附件'),
      icon: "attach_file",
      separatorBefore: !addedManagement && hasCopy,
      run: () => openAttachmentDialog(item)
    });
    addedManagement = true;
  }
  if (keePassHistoryProvidersFor(item).length) {
    actions.push({
      id: "history",
      label: tr('KeePass 历史'),
      icon: "history",
      separatorBefore: !addedManagement && hasCopy,
      run: () => openKeePassHistory(item)
    });
  }
  if (selectionAvailable.value && item.kind !== "opaque" && !selectionBusy.value) {
    actions.push({
      id: "select",
      label: tr('多选此项'),
      icon: "checklist",
      separatorBefore: true,
      run: () => itemSelection(item).enter()
    });
  }
  if (item.kind !== "opaque" || isLocalOnlyVaultItem(item, providers.value)) {
    actions.push({
      id: "delete",
      label: item.kind === "login" ? tr('删除登录项') : tr('删除{0}', { 0: itemKindLabel(item.kind) }),
      icon: "delete",
      danger: true,
      separatorBefore: true,
      run: () => void removeVaultItem(item)
    });
  }
  return actions;
});

watch([activeSection, selectingItems, lifecycle, hasOpenDialog, mobileNavOpen], () => {
  if (contextMenu.value) closeItemContextMenu(false);
});
watch([vaultItems, archivedItems, deletedItems], () => {
  const state = contextMenu.value;
  if (!state) return;
  const items = state.section === 'archive' ? archivedItems.value : state.section === 'trash' ? deletedItems.value : vaultItems.value;
  const current = items.find(item => item.id === state.item.id);
  // An unchanged refresh must not dismiss a menu opened just after unlock.
  if (!current || current.updatedAt !== state.item.updatedAt) closeItemContextMenu(false);
});

function itemSelection(item: VaultItem): ItemSelectionBinding {
  const disabled = !selectionAvailable.value || lifecycle.value !== 'unlocked' || item.kind === 'opaque' || selectionBusy.value || hasOpenDialog.value;
  return {
    active: selectingItems.value,
    disabled,
    enter: () => {
      if (disabled) return;
      closeItemContextMenu(false);
      selectingItems.value = true;
      if (!selectedItemIds.value.has(item.id)) toggleItemSelection(item.id);
    },
    toggle: () => { if (!disabled) toggleItemSelection(item.id); },
    onContextMenu: (event: MouseEvent) => {
      if (lifecycle.value !== 'unlocked' || hasOpenDialog.value || selectingItems.value) return;
      const row = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      openItemContextMenu(item, event.clientX, event.clientY, row?.querySelector<HTMLElement>('.item-card-more, .vault-tile-menu-trigger') ?? row);
    }
  };
}

function toggleItemSelection(id: string) {
  const next = new Set(selectedItemIds.value);
  if (next.has(id)) next.delete(id);
  else if (next.size < VAULT_SELECTION_LIMIT) next.add(id);
  else showNotice(tr('一次最多选择 {0} 个项目。', {0: VAULT_SELECTION_LIMIT}));
  selectedItemIds.value = next;
}

function selectCurrentPage() {
  const next = new Set(selectedItemIds.value);
  if (allSelectionPageItems.value) selectablePageItems.value.forEach(item => next.delete(item.id));
  else for (const item of selectablePageItems.value) {
    if (next.has(item.id)) continue;
    if (next.size >= VAULT_SELECTION_LIMIT) { showNotice(tr('一次最多选择 {0} 个项目。', {0: VAULT_SELECTION_LIMIT})); break; }
    next.add(item.id);
  }
  selectedItemIds.value = next;
}

function selectionRequest(action: VaultBatchRequest['action']): VaultBatchRequest {
  const anchorIds = [...selectedItemIds.value];
  const members = vaultSelectionMembers(anchorIds, [...vaultItems.value, ...archivedItems.value]);
  return { anchorIds, action, expected: Object.fromEntries(members.map(item => [item.id, item.updatedAt])) };
}

function requestSelectionTrash() {
  try { pendingSelectionTrash.value = selectionRequest('trash'); }
  catch (cause) { showNotice(cause instanceof Error ? tr(cause.message) : tr('批量操作失败，请重试。')); }
}

async function mutateSelection(action: 'favorite' | 'unfavorite' | 'trash') {
  if (selectionBusy.value || !selectedItemIds.value.size) return;
  const revision = vaultViewRevision;
  selectionBusy.value = true;
  try {
    const request = action === 'trash' ? pendingSelectionTrash.value : selectionRequest(action);
    if (!request) return;
    const result = await vaultClient.batchMutateItems({ ...request, ...(action === 'trash' ? { confirmed: true as const } : {}) });
    if (revision !== vaultViewRevision) return;
    await refreshItems();
    if (revision !== vaultViewRevision) return;
    clearItemSelection();
    showNotice(tr('批量操作完成：已更新 {0} 条记录。', {0: result.affected}));
  } catch (cause) {
    if (revision === vaultViewRevision) showNotice(cause instanceof Error ? tr(cause.message) : tr('批量操作失败，请重试。'));
  } finally { selectionBusy.value = false; }
}

function transferSelection() {
  if (!selectedItemIds.value.size || selectionBusy.value) return;
  batchTransferScope.value = { label: tr('已选项目'), itemIds: [...selectedItemIds.value], preselect: true };
  mdbx2BatchTransferTargetProviderId.value = undefined;
  mdbx2BatchTransferDialogOpen.value = true;
}

function showSteamItemDetails() {
  const item = selectedSteamItem.value;
  steamAccountId.value = undefined;
  if (item) runTileAction("details", item);
}

function editFromDetail(item: VaultItem) {
  vaultDetailItem.value = undefined;
  if (item.kind === "login") openEdit(item);
  else openVaultEdit(item);
}

async function inspectNativeDraft(conflict: ProviderConflictSummary) {
  const attempt = ++nativeDraftAttempt;
  try {
    const items = await vaultClient.inspectNativeDraft(conflict.id);
    if (attempt !== nativeDraftAttempt || lifecycle.value !== 'unlocked') return;
    nativeReviewDraft.value = items;
    nativeReviewDraftItem.value = items[0];
  } catch (error) { if (attempt === nativeDraftAttempt) showNotice(error instanceof Error ? error.message : String(error)); }
}

let nativeDraftAttempt = 0;
function closeNativeDraft() {
  nativeDraftAttempt++;
  nativeReviewDraft.value = [];
  nativeReviewDraftItem.value = undefined;
}
async function refuseDraftOtp() { throw new Error(tr('草稿中的验证码不可使用，请打开当前已保存项目。')); }

async function saveVaultItem(item: VaultItem) {
  const revision = vaultViewRevision;
  const original = item.kind === "api-token" ? apiTokenEditorItem.value : vaultEditorItem.value;
  if ('cardFace' in item && item.cardFace?.imageAttachmentName && item.cardFace.imageAttachmentName !== (original && 'cardFace' in original ? original.cardFace?.imageAttachmentName : undefined)) {
    const providerId = original?.providerRefs[0]?.providerId;
    if (!original || !providerId) throw new Error("请先保存项目并上传卡面附件，再重新编辑选择附件名称。");
    const checked = await readVerifiedAttachment(vaultClient, providerId, original.id, item.cardFace.imageAttachmentName);
    if (!/^image\/(png|jpeg|webp|gif)$/.test(checked.mediaType)) { checked.bytes.fill(0); throw new Error("卡面附件必须是可安全显示的图片。"); }
    checked.bytes.fill(0);
  }
  if (revision !== vaultViewRevision) return;
  const saved = await vaultClient.upsertItem(item, undefined, original?.id === item.id ? original.updatedAt : undefined);
  if (revision !== vaultViewRevision) return;
  vaultEditorOpen.value = false;
  apiTokenEditorOpen.value = false;
  apiTokenEditorItem.value = undefined;
  showNotice(tr('{0}已加密保存。', { 0: itemKindLabel(item.kind) }));
  reflectSavedItems([saved]);
}

async function advanceHotpItem(item: LoginItem | TotpItem) {
  const usage = await hotpUsageFromItem(item);
  if (!usage) return;
  await vaultClient.consumeHotp(usage);
  await refreshItems();
  showNotice(tr('HOTP 已复制，计数器已安全前进。'));
}

function isEditableVaultItem(item: VaultItem): item is VaultItem & { kind: EditableVaultKind | "api-token" } {
  return item.kind === "api-token" || item.kind === "card" || item.kind === "identity" || item.kind === "billing-address" || item.kind === "payment-account" || item.kind === "secure-note" || item.kind === "totp";
}

async function setRemovalReview(open: boolean) {
  if (credentialSaving.value || removalRequest.value) return;
  removalReview.value = open;
  await nextTick();
  document.querySelector<HTMLElement>(open ? '[data-removal-review-title]' : '[data-credential-save]')?.focus();
}

async function runCredentialRemoval() {
  const request = removalRequest.value;
  if (!request || credentialSaving.value) return;
  credentialSaving.value = true; formError.value = '';
  try {
    const result = 'sourceToken' in request ? await saveKeePassProjectRemoval(vaultClient, request) : await saveProjectRemoval(vaultClient, request);
    // Locking or closing the editor invalidates the captured UI context.
    if (removalRequest.value !== request) return;
    if (result.status !== 'completed' && result.status !== 'cancelled') throw new Error('操作尚未完成，可以继续重试。');
    liveVault?.invalidate();
    showNotice(result.status === 'cancelled' ? tr('已取消这次移除，其他编辑已保留。') : tr('密码移除已完成。'));
    editorOpen.value = false;
  } catch (cause) {
    if (removalRequest.value === request) {
      formError.value = cause instanceof Error ? tr(cause.message) : tr('保存失败，请重试。');
      if (cause instanceof ExtensionRuntimeError && cause.code === 'password-project-removal-not-staged') {
        removalRequest.value = undefined; credentialSaving.value = false;
        await setRemovalReview(false);
      }
    }
  } finally { if (removalRequest.value === request) credentialSaving.value = false; removalRevision.value++; }
}

function showPendingRemovals() { editorOpen.value = false; navigate('providers'); removalRevision.value++; }

async function submitCredential() {
  if (credentialSaving.value) return;
  if (removalRequest.value) return runCredentialRemoval();
  if (form.iconBusy) return void (formError.value = tr('正在处理图片…'));
  if (!form.name.trim()) {
    formError.value = missingLoginName;
    await nextTick();
    const input = document.querySelector<HTMLInputElement>('[data-login-name]');
    input?.focus(); input?.scrollIntoView({ block: 'center' });
    return;
  }
  if (removalSelection.value.length && !removalReview.value) return setRemovalReview(true);
  if (form.loginType === "WIFI" && !validJsonObject(form.wifiMetadataRaw)) return void (formError.value = tr('Wi-Fi Android 元数据必须是有效的 JSON 对象。'));
  if (form.loginType === "SSH_KEY" && !validJsonObject(form.sshKeyDataRaw)) return void (formError.value = tr('SSH Android 元数据必须是有效的 JSON 对象。'));
  const uriRules = form.uriRules.map((rule) => ({ ...rule })).filter((rule) => Boolean(rule.uri.trim()));
  const uris = uriRules.map((rule) => rule.uri);
  let customFields: SecureCustomField[];
  try {
    customFields = loginCustomFieldEditor.serialize(form.customFields.map(field => toRaw(field)));
    const rulesChanged = !editingCredentialFormSnapshot || JSON.stringify(JSON.parse(editingCredentialFormSnapshot).uriRules) !== JSON.stringify(form.uriRules);
    if ((!hasAndroidUrlRules(customFields) || readAndroidUrlRules(customFields)) && (rulesChanged || hasAndroidUrlRules(customFields)))
      customFields = writeAndroidUrlRules(customFields, uriRules);
    if (form.loginType === "GPG_KEY" && !form.gpgError) customFields = putGpgFields(customFields, { publicKey: form.gpgPublicKey, fingerprint: form.gpgFingerprint, userId: form.gpgUserId });
    if (form.loginType === "API_KEY") customFields = putApiKeyFields(customFields, form.apiKeyUrl);
  } catch (cause) { formError.value = cause instanceof Error ? tr(cause.message) : String(cause); return; }
  const ssoRefEntryId = form.ssoRefEntryId.trim() ? Number(form.ssoRefEntryId) : undefined;
  if (ssoRefEntryId !== undefined && (!Number.isSafeInteger(ssoRefEntryId) || ssoRefEntryId < 0)) return void (formError.value = tr('SSO 引用条目 ID 必须是非负整数。'));

  const revision = vaultViewRevision;
  const existing = editingCredentialSnapshot.value;
  const wifiMetadata = form.loginType === "WIFI"
    ? serializeWifiMetadata(form.wifiMetadataRaw, toRaw(form.wifi))
    : existing?.wifiMetadata;
  const sshKeyData = form.loginType === "SSH_KEY"
    ? serializeSshKeyMetadata(form.sshKeyDataRaw, toRaw(form.sshKey))
    : existing?.sshKeyData;
  const shared = {
    title: form.name,
    username: form.username,
    appName: form.appName === (existing?.appName ?? "") ? existing?.appName : form.appName,
    appPackageName: form.appPackageName === (existing?.appPackageName ?? "") ? existing?.appPackageName : form.appPackageName,
    customIconType: form.customIconType,
    customIconValue: form.customIconValue,
    customIconUpdatedAt: form.customIconType === existing?.customIconType && form.customIconValue === existing?.customIconValue ? existing?.customIconUpdatedAt : Date.now(),
    password: form.loginType === "WIFI" || form.loginType === "BARCODE" ? (form.loginType === "WIFI" ? form.wifiPassword : form.barcodeContent) : form.password,
    uris,
    uriRules,
    notes: form.notes,
    favorite: form.favorite,
    loginType: form.loginType,
    ssoProvider: form.loginType === "SSO" ? form.ssoProvider.trim() : "",
    ssoRefEntryId: form.loginType === "SSO" ? ssoRefEntryId : undefined,
    totpSecret: form.totpSecret,
    boundTotpItemId: form.boundTotpItemId,
    passkeyBindings: form.passkeyBindings || undefined,
    passwordGroupId: form.passwordGroupId || undefined,
    email: form.email, phone: form.phone, addressLine: form.addressLine, city: form.city, state: form.state, zipCode: form.zipCode, country: form.country,
    creditCardNumber: form.creditCardNumber, creditCardHolder: form.creditCardHolder, creditCardExpiry: form.creditCardExpiry, creditCardCVV: form.creditCardCVV,
    customFields,
    wifiMetadata,
    sshKeyData,
    archivedAt: form.archived ? existing?.archivedAt || new Date().toISOString() : undefined
  };
  let item: LoginItem = existing
    ? { ...existing, ...shared }
    : { ...createLoginItem({
        title: form.name,
        username: form.username,
        password: form.loginType === "WIFI" || form.loginType === "BARCODE" ? (form.loginType === "WIFI" ? form.wifiPassword : form.barcodeContent) : form.password,
        uris,
        notes: form.notes,
        favorite: form.favorite,
        providerRefs: providers.value.find((provider) => provider.id === form.providerId)?.kind === "local" || !form.providerId ? [] : [{ providerId: form.providerId }]
      }), ...shared };
  if (!existing) item = withLoginDraftSource(item, providers.value.find(provider => provider.id === form.providerId));
  if (existing && editingCredentialFormSnapshot) item = preserveLoginFormSource(existing, item, editingCredentialFormSnapshot, toRaw(form));
  let saved: VaultItem[];
  const allowLockedAutofill = form.allowLockedAutofill && form.loginType === "PASSWORD" && !form.archived;
  credentialSaving.value = true;
  try {
    if (providers.value.find(provider => provider.id === form.providerId)?.kind === 'keepass') {
      const { nativeKeePassIcon } = await import('./manager/keepass-icon-image');
      Object.assign(item, await nativeKeePassIcon(item));
    }
    if (revision !== vaultViewRevision) return;
    if (form.boundNoteEdited) item = applyBoundNoteChoice(item, form.boundNoteEntryId || "", vaultItems.value);
    if (form.ssoRefEdited) item = applySsoAccountChoice(item, form.ssoRefLogicalId || "", vaultItems.value);
    if (form.groupMembers.length || item.passwordGroupId && (!form.providerId || providers.value.some(provider => provider.id === form.providerId && ['local', 'mdbx2', 'monica-webdav', 'bitwarden', 'keepass'].includes(provider.kind)))) {
      const passwordGroupId = item.passwordGroupId || crypto.randomUUID();
      const members = [{ ...item, passwordGroupId }, ...form.groupMembers.map(member => ({
        ...(member.original || (member.customFields ? createProjectPassword({ ...item, passwordGroupId }, member)
          : createLoginItem({ title: item.title, providerRefs: item.providerRefs.map(ref => ({ providerId: ref.providerId })) }))),
        id: member.id, username: member.username, password: member.password, passwordGroupId,
        ...(member.customFields ? { customFields: member.customFields } : {}),
        ...(member.totpSecret !== undefined ? { totpSecret: member.totpSecret } : {}),
        ...(member.boundTotpItemId !== undefined ? { boundTotpItemId: member.boundTotpItemId } : {}),
      }))];
      const expected = Object.fromEntries([...(existing ? [[existing.id,existing.updatedAt]] : []), ...form.groupMembers.flatMap(member => member.original ? [[member.id,member.original.updatedAt]] : [])]);
      const removedItemIds = removedProjectItemIds(form, members);
      const originals = [...(existing ? [existing] : []), ...form.groupMembers.flatMap(member => member.original ? [member.original] : [])];
      if (removedItemIds.some(id => Object.prototype.hasOwnProperty.call(expected, id))) {
        // Chrome messaging uses JSON; freeze exactly that wire representation.
        const source = providers.value.find(provider => provider.id === form.providerId);
        if (source?.kind === 'keepass') {
          const binding = keePassEditorBinding.value;
          const token = await binding?.ready;
          if (!binding || !token || binding !== keePassEditorBinding.value || binding.itemId !== existing?.id || binding.providerId !== form.providerId)
            throw new Error('密码源绑定已失效，请重新打开项目编辑器。');
          removalRequest.value = JSON.parse(JSON.stringify({ operationId: crypto.randomUUID(), sourceToken: token,
            draft: { providerId: source.id, anchorItemId: binding.itemId, originals, items: members, removedItemIds, allowLockedAutofill } }));
        } else removalRequest.value = JSON.parse(JSON.stringify({ operationId: crypto.randomUUID(), items: members, expected, removedItemIds, allowLockedAutofill }));
        credentialSaving.value = false;
        await runCredentialRemoval();
        return;
      }
      saved = await vaultClient.savePasswordGroup(removedItemIds.length ? omitUnsavedProjectPasswords(members, originals, removedItemIds) : members, expected, allowLockedAutofill);
    } else {
      const committed = await vaultClient.upsertItem(item, allowLockedAutofill, existing?.updatedAt);
      saved = [committed];
    }
  } catch (cause) {
    if (revision === vaultViewRevision) formError.value = cause instanceof Error ? cause.message : tr('保存失败，请重试。');
    return;
  } finally { if (revision === vaultViewRevision) credentialSaving.value = false; }
  if (revision !== vaultViewRevision) return;
  editorOpen.value = false;
  showNotice(existing ? tr('登录项已加密更新。') : tr('登录项已加密保存。'));
  reflectSavedItems(saved, allowLockedAutofill);
}

function emptyLoginForm(providerId = ""): LoginForm {
  return {
    customIconType: undefined, customIconValue: undefined,
    name: "", username: "", boundNoteEntryId: "", boundNoteEdited: false, appName: "", appPackageName: "", password: "", wifiPassword: "", barcodeContent: "", notes: "", favorite: false, archived: false, allowLockedAutofill: false, providerId,
    loginType: "PASSWORD", ssoProvider: "", ssoRefEntryId: "", ssoRefLogicalId: "", ssoRefEdited: false, totpSecret: "", boundTotpItemId: "",
    uriRules: [{ uri: "", matchType: "base-domain" }], customFields: [],
    wifiMetadataRaw: "", wifi: parseWifiMetadata(undefined),
    sshKeyDataRaw: "", sshKey: parseSshKeyMetadata(undefined)
    ,passwordGroupId: "", groupMembers: [], removedPasswordIds: [], passkeyBindings: "", apiKeyUrl: "", gpgPublicKey: "", gpgFingerprint: "", gpgUserId: "", gpgError: "",
    email: "", phone: "", addressLine: "", city: "", state: "", zipCode: "", country: "", creditCardNumber: "", creditCardHolder: "", creditCardExpiry: "", creditCardCVV: ""
  };
}

function applySpecialRaw(): void {
  if (form.loginType === "WIFI") {
    if (!validJsonObject(form.wifiMetadataRaw)) return void (formError.value = tr('Wi-Fi Android 元数据必须是有效的 JSON 对象。'));
    Object.assign(form.wifi, parseWifiMetadata(form.wifiMetadataRaw));
  } else if (form.loginType === "SSH_KEY") {
    if (!validJsonObject(form.sshKeyDataRaw)) return void (formError.value = tr('SSH Android 元数据必须是有效的 JSON 对象。'));
    Object.assign(form.sshKey, parseSshKeyMetadata(form.sshKeyDataRaw));
  }
  formError.value = "";
  clearSpecialQr();
}

async function refreshSpecialQr(): Promise<void> {
  clearSpecialQr();
  const request = specialQrRevision;
  try {
    const image = form.loginType === "BARCODE" && barcodeRenderMode.value === "code128"
      ? await createCode128DataUrl(specialPayloadValue())
      : await createQrDataUrl(specialPayloadValue());
    if (request === specialQrRevision) specialQrDataUrl.value = image;
  } catch (cause) {
    if (request === specialQrRevision) specialQrError.value = cause instanceof Error ? cause.message : tr('无法生成条码。');
  }
}

async function copySpecialPayload(): Promise<void> {
  const payload = specialPayloadValue();
  if (!payload.trim()) return void (specialQrError.value = tr('没有可复制的内容。'));
  await writeSecretClipboard(payload);
  showNotice(tr('内容已复制到剪贴板。'));
}

function clearSpecialQr(): void {
  specialQrRevision++;
  specialQrDataUrl.value = "";
  specialQrError.value = "";
}

function specialPayloadValue(): string {
  if (form.loginType === "WIFI") return form.wifi.ssid.trim() ? buildWifiQrPayload(form.wifi, form.wifiPassword, form.username) : "";
  if (form.loginType === "SSH_KEY") return form.sshKey.publicKeyOpenSsh.trim();
  if (form.loginType === "BARCODE") return form.barcodeContent;
  return "";
}

function validJsonObject(raw: string): boolean {
  if (!raw.trim()) return true;
  try {
    const value = JSON.parse(raw);
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  } catch {
    return false;
  }
}

async function removeCredential(item: LoginItem) {
  const members = passwordGroupMembers(item, [...vaultItems.value, ...archivedItems.value]);
  if (item.passwordGroupId) {
    if (!window.confirm(tr('将项目“{0}”中的 {1} 条密码移到回收站？', {0: item.title, 1: members.length}))) return;
    try {
      await vaultClient.deletePasswordGroup(item.id, Object.fromEntries(members.map(member => [member.id, member.updatedAt])));
      await refreshItems();
      showNotice(tr('已将 {0} 条密码移到回收站。', {0: members.length}));
    } catch (cause) { showNotice(cause instanceof Error ? cause.message : tr("删除失败，原账号保留。")); }
    return;
  }
  if (!window.confirm(tr('将“{0}”移到回收站？可在回收站恢复。{1}', { 0: item.title, 1: isLocalOnlyVaultItem(item, providers.value) ? '' : tr('删除也会同步到关联的密码源。') }))) return;
  try {
    await vaultClient.deleteItem(item.id);
    await refreshItems();
    showNotice(tr('已移到回收站，可在回收站恢复。'));
  } catch (error) {
    showNotice(errorMessage(error));
  }
}

function openMdbx2Dialog(provider?: ProviderAccount, mode: "create" | "local" | "remote" = "create") {
  editingMdbx2Id.value = provider?.id;
  mdbx2DialogMode.value = mode;
  mdbx2DialogOpen.value = true;
}

function openProjectRemovalSource(provider: ProviderAccount) {
  if (provider.kind === 'keepass') openKeePassDialog(provider);
  else if (provider.kind === 'mdbx2') openMdbx2Dialog(provider);
  else if (provider.kind === 'bitwarden') openBitwarden(provider);
}

function closeMdbx2Dialog() {
  mdbx2DialogOpen.value = false;
  editingMdbx2Id.value = undefined;
}

function openMdbx2BatchTransfer(provider?: ProviderAccount) {
  batchTransferScope.value = undefined;
  mdbx2BatchTransferTargetProviderId.value = provider?.id;
  mdbx2BatchTransferDialogOpen.value = true;
}

function openSectionBatchTransfer() {
  const steam = activeSection.value === 'steam';
  const items = steam ? filteredSteamItems.value : filteredSectionItems.value;
  batchTransferScope.value = { label: steam ? 'Steam' : 'Passkey', itemIds: items.map(item => item.id) };
  mdbx2BatchTransferTargetProviderId.value = undefined;
  mdbx2BatchTransferDialogOpen.value = true;
}

function closeMdbx2BatchTransfer() {
  batchTransferScope.value = undefined;
  mdbx2BatchTransferDialogOpen.value = false;
  mdbx2BatchTransferTargetProviderId.value = undefined;
}

async function handleMdbx2BatchTransferCompleted() {
  await Promise.all([refreshItems(), refreshProviders()]);
}

async function handleMdbx2Changed() {
  await Promise.all([refreshItems(), refreshProviders()]);
}

function mdbx2RuntimeFor(providerId: string): Mdbx2VaultRuntimeStatus | undefined {
  return mdbx2RuntimeStatuses.value[providerId];
}

function mdbx2SyncFor(providerId: string): Mdbx2ManagerSyncStatus | undefined {
  return mdbx2SyncStatuses.value[providerId];
}

function mdbx2StateLabel(provider: ProviderAccount): string {
  const runtime = mdbx2RuntimeFor(provider.id);
  const sync = mdbx2SyncFor(provider.id);
  if (provider.lastError || conflictsFor(provider.id).length || sync?.blockedStreamCount) return tr('需要处理');
  if (mdbx2HostStatuses.value[provider.id]?.availability !== "ready") return tr('数据库暂不可用');
  if (!runtime) return tr('数据库暂不可用');
  if (!runtime.available) return tr('本机副本缺失');
  if (!runtime.open) return tr('已锁定');
  if (queueFor(provider.id)?.pending) return tr('待同步');
  if (!sync) return tr('需要处理');
  if (!sync.initialized) return sync.configured ? tr('待发布') : tr('仅本机');
  if (sync.hasLocalChanges || sync.pendingSegment || sync.pendingRemoteAcknowledgement) return tr('待同步');
  return provider.lastSyncAt ? tr('已同步') : tr('已连接');
}

function mdbx2StateClass(provider: ProviderAccount): string {
  const state = mdbx2StateLabel(provider);
  if (state === tr('已同步') || state === tr('已连接')) return "state-healthy";
  if (state === tr('已锁定') || state === tr('仅本机')) return "state-local-only";
  return "state-attention";
}

function mdbx2CanSync(provider: ProviderAccount): boolean {
  return Boolean(mdbx2RuntimeFor(provider.id)?.open && (!provider.config.webDavBaseUrl || mdbx2SyncFor(provider.id)?.initialized));
}

function requestPasswordDetach(item: LoginItem) {
  if (!item.passwordGroupId || passwordGroupMembers(item, [...vaultItems.value, ...archivedItems.value]).length < 2) return;
  confirmationError.value = "";
  confirmationDialog.value = {
    kind: "password-detach", passwordSnapshot: structuredClone(toRaw(item)),
    title: tr('拆分为独立密码？'),
    message: tr('只解除当前账号的分组关系。'),
    context: tr('密码、内容、附件和其他账号均保留。'),
    confirmLabel: tr('确认拆分'), tone: "attention"
  };
}

async function exportMdbx2(provider: ProviderAccount) {
  if (mdbx2Busy.value || webDavBusy.value) return;
  mdbx2Busy.value = "export";
  activeMdbx2ProviderId.value = provider.id;
  const abort = new AbortController(); mdbxExportAbort = abort;
  const revision = vaultViewRevision;
  try {
    // Flush the existing mutation queue through its normal CAS/retry path first.
    const synced = await syncProvider(provider);
    if (!synced || abort.signal.aborted) return;
    const exported = await readVerifiedMdbxExport(vaultClient, provider.id, abort.signal);
    if (abort.signal.aborted || lifecycle.value !== "unlocked") return;
    const url = URL.createObjectURL(new Blob([exported.bytes], { type: exported.format === "zip" ? "application/zip" : "application/octet-stream" }));
    const link = document.createElement("a"); link.href = url; link.download = exported.fileName;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showNotice(exported.format === "zip"
      ? tr('完整备份已导出并校验，包含数据库和附件。恢复时使用原数据库密码。')
      : tr('MDBX2 加密副本已导出并校验；恢复时使用原数据库密码。'));
  } catch (error) {
    if (!abort.signal.aborted) showNotice(errorMessage(error));
  } finally {
    if (mdbxExportAbort === abort) mdbxExportAbort = undefined;
    if (revision === vaultViewRevision) { mdbx2Busy.value = ""; activeMdbx2ProviderId.value = ""; }
  }
}

async function lockMdbx2(provider: ProviderAccount) {
  mdbx2Busy.value = "lock";
  activeMdbx2ProviderId.value = provider.id;
  const revision = vaultViewRevision;
  try {
    await vaultClient.lockMdbx2Vault(provider.id);
    if (revision !== vaultViewRevision) return;
    await refreshMdbx2Statuses();
    if (revision !== vaultViewRevision) return;
    showNotice(tr('{0} 已锁定；本机工作副本仍保持 MDBX2 加密。', { 0: provider.name }));
  } catch (error) {
    if (revision === vaultViewRevision) showNotice(errorMessage(error));
  } finally {
    if (revision === vaultViewRevision) { mdbx2Busy.value = ""; activeMdbx2ProviderId.value = ""; }
  }
}

function newWebDav() {
  editingWebDavId.value = undefined;
  Object.assign(webDavForm, { name: "Monica Android WebDAV", baseUrl: "", username: "", password: "", backupPassword: "", passwordConfigured: false, backupPasswordConfigured: false, isDefaultSaveTarget: false });
  webDavError.value = "";
  webDavDialogOpen.value = true;
}

function editWebDav(provider: ProviderAccount) {
  const config = provider.config as Partial<MonicaWebDavConfig>;
  editingWebDavId.value = provider.id;
  Object.assign(webDavForm, {
    name: provider.name,
    baseUrl: typeof config.baseUrl === "string" ? config.baseUrl : "",
    username: typeof config.username === "string" ? config.username : "",
    password: "",
    backupPassword: "",
    passwordConfigured: config.passwordConfigured === true,
    backupPasswordConfigured: config.backupPasswordConfigured === true,
    isDefaultSaveTarget: provider.isDefaultSaveTarget
  });
  webDavError.value = "";
  webDavDialogOpen.value = true;
}

function closeWebDavDialog() {
  webDavDialogOpen.value = false;
  webDavForm.password = "";
  webDavForm.backupPassword = "";
  webDavError.value = "";
}

function webDavConfig(): MonicaWebDavConfig {
  return {
    baseUrl: webDavForm.baseUrl.trim(),
    username: webDavForm.username.trim(),
    password: webDavForm.password,
    backupPassword: webDavForm.backupPassword || undefined
  };
}

async function testWebDav() {
  await runWebDavAction("test", async () => {
    await vaultClient.testWebDav(webDavConfig(), editingWebDavId.value);
    showNotice(tr('WebDAV 连接成功，Monica_Backups 目录可访问。'));
  });
}

async function saveWebDav() {
  await runWebDavAction("save", async () => {
    const saved = await vaultClient.saveWebDav(webDavForm.name, webDavConfig(), editingWebDavId.value, webDavForm.isDefaultSaveTarget);
    editingWebDavId.value = saved.id;
    await refreshProviders();
    showNotice(tr('WebDAV 密码源已保存到加密密码库。'));
    closeWebDavDialog();
  });
}

// A completed write and a subsequent view read have independent outcomes.
// Retry only the read through the existing coalesced refresh path.
async function refreshAfterSync(revision: number, message: string) {
  if (revision !== vaultViewRevision) return;
  showNotice(message);
  try {
    await Promise.all([refreshProviders(), refreshItems()]);
  } catch (error) {
    if (revision !== vaultViewRevision) return;
    if (errorCode(error) === 'VAULT_LOCKED') return clearVaultView();
    showNotice(`${message} ${errorMessage(error)}`);
    liveVault?.invalidate();
  }
}

async function syncProvider(provider: ProviderAccount, allowEmptyRemote = false): Promise<boolean> {
  if (webDavBusy.value || (provider.kind === "bitwarden" && syncingAllBitwarden.value) || lifecycle.value !== 'unlocked') return false;
  const revision = vaultViewRevision;
  syncSequence++;
  activeSyncProviderId.value = provider.id;
  try {
    return await runWebDavAction("sync", async () => {
      let result: Awaited<ReturnType<typeof vaultClient.syncProvider>>;
      try {
        result = await vaultClient.syncProvider(provider.id, allowEmptyRemote);
      } catch (error) {
        if (revision !== vaultViewRevision) return;
        if (errorCode(error) === 'VAULT_LOCKED') return clearVaultView();
        if (provider.kind === "keepass" && errorCode(error) !== 'cancelled') {
          keePassCardErrors.value = {
            ...keePassCardErrors.value,
            [provider.id]: { message: errorMessage(error), code: errorCode(error) }
          };
        }
        liveVault?.invalidate();
        throw error;
      }
      if (revision !== vaultViewRevision) return;
      if (provider.kind === "keepass") delete keePassCardErrors.value[provider.id];
      const details = result.conflicts ? tr('发现 {0} 个冲突，未覆盖远端数据。', { 0: result.conflicts }) : result.warnings[0] || tr('同步完成。');
      await refreshAfterSync(revision, details);
    });
  } finally {
    if (revision === vaultViewRevision) activeSyncProviderId.value = "";
  }
}

async function syncAllBitwarden(): Promise<void> {
  if (webDavBusy.value || syncingAllBitwarden.value || syncableBitwardenProviders.value.length < 2) return;
  const revision = vaultViewRevision;
  syncingAllBitwarden.value = true;
  webDavError.value = "";
  try {
    const results = await vaultClient.syncAllBitwarden();
    const succeeded = results.filter((result) => result.ok).length;
    const failed = results.length - succeeded;
    const conflicts = results.reduce((total, result) => total + result.conflicts, 0);
    const parts = [tr('{0} 个账户已同步', { 0: succeeded })];
    if (failed) parts.push(tr('{0} 个失败', { 0: failed }));
    if (conflicts) parts.push(tr('{0} 个冲突', { 0: conflicts }));
    if (results.some(result => result.warnings)) parts.push(tr('需要处理'));
    await refreshAfterSync(revision, parts.join(" · "));
  } catch (error) {
    if (revision !== vaultViewRevision) return;
    if (errorCode(error) === 'VAULT_LOCKED') return clearVaultView();
    showNotice(errorMessage(error));
    liveVault?.invalidate();
  } finally {
    if (revision === vaultViewRevision) syncingAllBitwarden.value = false;
  }
}

function confirmBitwardenEmptyRemote(provider: ProviderAccount) {
  if (provider.kind !== "bitwarden") return;
  confirmationError.value = "";
  confirmationDialog.value = {
    kind: "bitwarden-empty-remote",
    providerId: provider.id,
    title: tr('采用服务器空密码库？'),
    message: tr('此操作会采用已认证同步返回的空结果。只有确认服务器确实被清空后才能继续。'),
    context: tr('“{0}”的本地活动项目将按空库结果移除；未同步修改仍受冲突保护，回收站墓碑和加密来源记录按同步结果保留。', { 0: provider.name }),
    confirmLabel: tr('确认采用空库'),
    tone: "danger"
  };
}

async function cancelProviderSync(provider: ProviderAccount) {
  const sequence = syncSequence;
  const current = () => sequence === syncSequence && activeSyncProviderId.value === provider.id;
  if (!current()) return;
  try {
    const result = await vaultClient.cancelProviderSync(provider.id);
    if (result.cancelled && current()) showNotice(tr('正在取消 {0} 同步…', { 0: provider.name }));
  } catch (error) {
    if (current()) showNotice(errorMessage(error));
  }
}

function resolveProviderConflict(conflict: ProviderConflictSummary, resolution: ProviderConflictResolution) {
  const provider = providers.value.find((candidate) => candidate.id === conflict.providerId);
  const title = conflictTitle(conflict);
  const remoteLabel = providerConflictRemoteLabel(provider?.kind);
  confirmationError.value = "";
  if (resolution === 'stop-recovery') {
    confirmationDialog.value = { kind: 'provider-conflict', providerId: conflict.providerId, conflictId: conflict.id, resolution,
      title: tr('停止原操作？'), message: tr('只停止原副本中尚未执行的请求。已提交部分不会撤销，其他副本已传播的结果不受此操作影响。'),
      context: tr('先保存停止决定，再核对各来源。未知结果仍保留原库和草稿；重启后只允许查询或重试停止，不会继续旧删除。'),
      confirmLabel: tr('确认停止未执行部分'), tone: 'attention' };
    return;
  }
  if (resolution === 'discard-draft') {
    confirmationDialog.value = { kind: 'provider-conflict', providerId: conflict.providerId, conflictId: conflict.id, resolution,
      title: tr('删除保留草稿？'), message: tr('只删除这次操作保留的草稿和审阅记录。已写入各数据库的项目保持不变。'),
      context: tr('请先确认草稿中需要的内容已经另行保存。此操作无法撤销。'), confirmLabel: tr('删除草稿'), tone: 'danger' };
    return;
  }
  confirmationDialog.value = {
    kind: "provider-conflict",
    providerId: conflict.providerId,
    conflictId: conflict.id,
    resolution,
    title: resolution === 'review-project' ? tr('重新审阅完整项目') : resolution === "keep-local" ? tr('保留浏览器版本？') : conflict.remote ? tr('采用{0}？', { 0: remoteLabel }) : tr('接受远端删除？'),
    message: resolution === 'review-project' ? tr('重新读取所有来源的当前项目，保留已保存部分。旧操作的后续删除和移动不会继续。') : resolution === "keep-local" ? tr('下次同步会把浏览器版本写回“{0}”。', { 0: provider?.name || tr('远端密码源') }) : conflict.remote ? tr('此操作会丢弃当前浏览器修改，并采用{0}。', { 0: remoteLabel }) : tr('此操作会接受服务器端删除结果。'),
    context: resolution === 'review-project' ? tr('原草稿继续加密保留。不同来源分别显示；请重新编辑并确认任何删除、移动或附件归属变更。') : resolution === "keep-local" ? tr('“{0}”的{1}将在下次同步时被浏览器版本替换；未知字段仍按当前密码源的保留规则处理。', { 0: title, 1: remoteLabel }) : conflict.remote ? tr('“{0}”将使用{1}；用户名、密码、备注和自定义字段不会进入确认界面。', { 0: title, 1: remoteLabel }) : tr('“{0}”将从当前活动列表移除，删除状态继续由当前密码源的加密记录保存。', { 0: title }),
    confirmLabel: resolution === 'review-project' ? tr('读取当前项目') : resolution === "keep-local" ? tr('确认保留浏览器版本') : conflict.remote ? tr('确认采用{0}', { 0: remoteLabel }) : tr('确认接受远端删除'),
    tone: resolution === "keep-local" || resolution === 'review-project' ? "attention" : "danger"
  };
}

function providerConflictRemoteLabel(kind: ProviderAccount["kind"] | undefined): string {
  return ({
    bitwarden: tr(' Bitwarden 版本'),
    mdbx2: tr(' MDBX2 版本'),
    "mdbx-legacy": tr('旧 MDBX1 版本'),
    keepass: tr(' KDBX 版本'),
    "monica-webdav": tr(' Android 版本'),
    local: tr('远端版本')
  } as Record<ProviderAccount["kind"], string>)[kind || "local"];
}

async function applyProviderConflictResolution(conflict: ProviderConflictSummary, resolution: ProviderConflictResolution) {
  let reviewed;
  try { reviewed = await vaultClient.resolveProviderConflict(conflict.id, resolution); }
  catch (error) {
    // Stop intent may already be durable even if a source could not reply.
    // Refresh the card so the next action remains query/retry-stop.
    if (resolution === 'stop-recovery') await refreshProviders();
    throw error;
  }
  await Promise.all([refreshItems(), refreshProviders()]);
  if (resolution === 'stop-recovery') { showNotice(tr('已核对停止结果，原草稿保留，请重新审阅当前项目。')); return; }
  if (resolution === 'discard-draft') { closeNativeDraft(); showNotice(tr('草稿已删除，数据库项目保持不变。')); return; }
  if (resolution === 'review-project') {
    const item = reviewed?.[0] && await vaultClient.getItem(reviewed[0]);
    showNotice(tr('当前来源已重新读取，旧草稿仍加密保留。'));
    if (item) editFromDetail(item);
    return;
  }
  showNotice(tr('同步冲突已原子解决。'));
}

function closeConfirmationDialog() {
  if (confirmationBusy.value) return;
  confirmationDialog.value = null;
  confirmationError.value = "";
}

async function submitConfirmationAction() {
  const action = confirmationDialog.value;
  const revision = vaultViewRevision;
  if (!action || confirmationBusy.value) return;
  confirmationBusy.value = true;
  confirmationError.value = "";
  try {
    if (action.kind === "bitwarden-empty-remote") {
      const provider = providers.value.find((candidate) => candidate.id === action.providerId && candidate.kind === "bitwarden");
      if (!provider) throw new Error(tr('Bitwarden 密码源已不存在，请关闭对话框后刷新页面。'));
      const completed = await syncProvider(provider, true);
      if (!completed) throw new Error(webDavError.value || tr('空库确认同步未完成，请检查网络后重试。'));
    } else if (action.kind === "provider-conflict") {
      const conflict = providerConflicts.value.find((candidate) => candidate.id === action.conflictId && candidate.providerId === action.providerId);
      if (!conflict || !action.resolution) throw new Error(tr('此冲突已变化，请关闭对话框并刷新最新状态。'));
      await applyProviderConflictResolution(conflict, action.resolution);
    } else if (action.kind === "provider-remove") {
      const provider = providers.value.find((candidate) => candidate.id === action.providerId);
      if (!provider) throw new Error(tr('密码源已不存在，请关闭对话框后刷新页面。'));
      await applyProviderRemoval(provider);
    } else if (action.kind === "password-detach") {
      const snapshot = action.passwordSnapshot;
      if (!snapshot?.passwordGroupId) throw new Error(tr('分组成员已变化，请重新打开整个项目。'));
      await vaultClient.upsertItem({ ...snapshot, passwordGroupId: undefined }, undefined, snapshot.updatedAt);
      await refreshItems();
      showNotice(tr('已拆分为独立密码。'));
    } else if (action.kind === "windows-hello-enroll") {
      await applyWindowsHelloEnrollment();
    } else {
      await applyWindowsHelloRevocation();
    }
    if (revision === vaultViewRevision) confirmationDialog.value = null;
  } catch (error) {
    if (revision === vaultViewRevision) confirmationError.value = errorMessage(error);
  } finally {
    if (revision === vaultViewRevision) confirmationBusy.value = false;
  }
}

async function exportProviderDiagnostics() {
  diagnosticBusy.value = true;
  try {
    const diagnostics = await vaultClient.exportProviderDiagnostics();
    downloadJsonFile(`monica-provider-diagnostics-${new Date().toISOString().slice(0, 10)}.json`, diagnostics);
    showNotice(tr('已导出 {0} 条脱敏诊断；文件不包含凭据或密码库内容。', { 0: diagnostics.summary.total }));
  } catch (error) {
    showNotice(errorMessage(error));
  } finally {
    diagnosticBusy.value = false;
  }
}

function removeProvider(provider: ProviderAccount) {
  const remoteName = { bitwarden: tr('Bitwarden 密码库'), mdbx2: tr('MDBX2 保险库'), "mdbx-legacy": tr('旧 MDBX1 数据库'), keepass: tr('KeePass 数据库') }[provider.kind as string] || tr('WebDAV 文件');
  const remoteKeePassStatus = provider.kind === "keepass" ? keePassRemoteStatusFor(provider.id) : undefined;
  const unsavedWarning = provider.kind === "keepass" && isRemoteKeePass(provider) && remoteKeePassStatus && remoteKeePassStatus.publicationState !== "clean"
    ? tr('此数据库的本机工作副本还有待上传或待确认修改，移除后这些本机修改会丢失。')
    : provider.kind === "keepass" && keePassSessionFor(provider.id)?.dirty
      ? tr('此数据库还有未导出的内存修改，移除后这些修改会丢失。')
      : "";
  confirmationError.value = "";
  confirmationDialog.value = {
    kind: "provider-remove",
    providerId: provider.id,
    title: tr('移除“{0}”？', { 0: provider.name }),
    message: tr('此操作只移除 Monica Extension 中的密码源连接和本地缓存。'),
    context: tr('{0}远端 {1} 不会被删除。重新连接前，此密码源不再参与同步、保存目标选择或管理操作。', { 0: unsavedWarning ? `${unsavedWarning} ` : "", 1: remoteName }),
    confirmLabel: tr('确认移除密码源'),
    tone: "danger"
  };
}

async function logoutBitwarden(provider: ProviderAccount) {
  if (provider.kind !== "bitwarden") return;
  if (!window.confirm(tr('退出“{0}”吗？已同步的本地项目会保留，访问令牌和本地 Vault 密钥会立即清除。', { 0: provider.name }))) return;
  await runWebDavAction("logout", async () => {
    await vaultClient.logoutBitwarden(provider.id);
    await refreshProviders();
    showNotice(tr('{0} 已退出；本地缓存仍保留，重新登录后可继续同步。', { 0: provider.name }));
  });
}

async function applyProviderRemoval(provider: ProviderAccount) {
  const completed = await runWebDavAction("remove", async () => {
    await vaultClient.removeProvider(provider.id);
    await Promise.all([refreshItems(), refreshProviders()]);
    if (editingWebDavId.value === provider.id) closeWebDavDialog();
    if (editingBitwardenId.value === provider.id) closeBitwardenDialog();
    if (bitwardenFoldersProvider.value?.id === provider.id) closeBitwardenFolders();
    if (bitwardenCollectionsProvider.value?.id === provider.id) closeBitwardenCollections();
    if (editingKeePassId.value === provider.id) closeKeePassDialog();
    if (keePassGroupsProvider.value?.id === provider.id) closeKeePassGroups();
    if (keePassHistoryProviders.value.some((candidate) => candidate.id === provider.id)) closeKeePassHistory();
    if (editingMdbx2Id.value === provider.id) closeMdbx2Dialog();
    if (provider.kind === "keepass") {
      const next = { ...keePassSessions.value };
      delete next[provider.id];
      keePassSessions.value = next;
      const nextRemote = { ...keePassRemoteStatuses.value };
      delete nextRemote[provider.id];
      keePassRemoteStatuses.value = nextRemote;
      const nextErrors = { ...keePassCardErrors.value };
      delete nextErrors[provider.id];
      keePassCardErrors.value = nextErrors;
    }
    if (provider.kind === "mdbx2") {
      const nextRuntime = { ...mdbx2RuntimeStatuses.value };
      const nextSync = { ...mdbx2SyncStatuses.value };
      delete nextRuntime[provider.id];
      delete nextSync[provider.id];
      mdbx2RuntimeStatuses.value = nextRuntime;
      mdbx2SyncStatuses.value = nextSync;
    }
    showNotice(tr('{0} 已从插件中移除，远端数据未改动。', { 0: provider.name }));
  });
  if (!completed) throw new Error(webDavError.value || tr('密码源移除未完成，请重试。'));
}

async function runWebDavAction(kind: typeof webDavBusy.value, action: () => Promise<void>): Promise<boolean> {
  webDavError.value = "";
  const revision = vaultViewRevision;
  webDavBusy.value = kind;
  try {
    await action();
    return revision === vaultViewRevision;
  } catch (error) {
    if (revision !== vaultViewRevision) return false;
    webDavError.value = errorMessage(error);
    if (kind === 'sync') showNotice(webDavError.value);
    return false;
  } finally {
    if (revision === vaultViewRevision) webDavBusy.value = "";
  }
}

function openKeePassDialog(provider?: ProviderAccount) {
  if (provider?.config.sourceMode === "onedrive") { openOneDriveDialog(provider); return; }
  editingKeePassId.value = provider?.id;
  const sourceMode: KeePassSourceMode = provider?.config.sourceMode === "webdav" ? "webdav" : "local-file";
  Object.assign(keePassForm, {
    sourceMode,
    name: provider?.name || "KeePass",
    password: "",
    currentFileName: typeof provider?.config.fileName === "string" ? provider.config.fileName : "",
    baseUrl: sourceMode === "webdav" && typeof provider?.config.webDavBaseUrl === "string" ? provider.config.webDavBaseUrl : "",
    username: sourceMode === "webdav" && typeof provider?.config.webDavUsername === "string" ? provider.config.webDavUsername : "",
    webDavPassword: "",
    remotePath: sourceMode === "webdav" && typeof provider?.config.remotePath === "string" ? provider.config.remotePath : "",
    webDavPasswordConfigured: provider?.config.webDavPasswordConfigured === true,
    databaseCredentialStored: provider?.config.databaseCredentialStored === true,
    keyFileConfigured: provider?.config.keyFileConfigured === true,
    isDefaultSaveTarget: provider?.isDefaultSaveTarget || false
  });
  keePassDatabaseFile.value = null;
  keePassKeyFile.value = null;
  revealKeePassPassword.value = false;
  keePassError.value = "";
  keePassDialogNotice.value = "";
  if (keePassFileInput.value) keePassFileInput.value.value = "";
  if (keePassKeyFileInput.value) keePassKeyFileInput.value.value = "";
  keePassDialogOpen.value = true;
}

function closeKeePassDialog() {
  if (keePassBusy.value === "open") return;
  keePassDialogOpen.value = false;
  editingKeePassId.value = undefined;
  keePassForm.password = "";
  keePassForm.webDavPassword = "";
  keePassDatabaseFile.value = null;
  keePassKeyFile.value = null;
  revealKeePassPassword.value = false;
  keePassError.value = "";
  keePassDialogNotice.value = "";
  if (keePassFileInput.value) keePassFileInput.value.value = "";
  if (keePassKeyFileInput.value) keePassKeyFileInput.value.value = "";
}

function openKeePassGroups(provider: ProviderAccount) {
  if (!keePassSessionFor(provider.id)) return;
  keePassGroupsProvider.value = provider;
}

function closeKeePassGroups() {
  keePassGroupsProvider.value = undefined;
}

async function handleKeePassGroupsChanged() {
  await Promise.all([refreshKeePassSessions(), refreshItems()]);
}

function selectKeePassDatabase(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0] || null;
  keePassDatabaseFile.value = file;
  keePassError.value = "";
  if (file && keePassForm.name === "KeePass") keePassForm.name = file.name.replace(/\.kdbx$/i, "") || "KeePass";
}

function selectKeePassKeyFile(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  keePassKeyFile.value = input.files?.[0] || null;
  keePassError.value = "";
}

async function connectKeePass() {
  if (keePassForm.sourceMode === "webdav") {
    await connectKeePassWebDav();
    return;
  }
  const databaseFile = keePassDatabaseFile.value;
  if (!databaseFile) return void (keePassError.value = tr('请选择要打开的 .kdbx 数据库文件。每次浏览器后台重启后都需要重新选择。'));
  if (!databaseFile.name.toLocaleLowerCase().endsWith(".kdbx")) return void (keePassError.value = tr('KeePass 数据库文件必须使用 .kdbx 扩展名。'));
  if (editingKeePassId.value && keePassSessionFor(editingKeePassId.value)?.dirty &&
      !hasLocalKeePassWorkingCopy(providers.value.find(provider => provider.id === editingKeePassId.value)?.config || {}) &&
      !window.confirm(tr('当前 KeePass 会话还有未导出的修改。重新解锁会用所选文件替换内存会话并丢失这些修改，仍要继续吗？'))) return;
  keePassBusy.value = "open";
  activeKeePassProviderId.value = editingKeePassId.value || "new";
  keePassError.value = "";
  const revision = vaultViewRevision;
  try {
    const [file, keyFile] = await Promise.all([
      fileAsBase64(databaseFile),
      keePassKeyFile.value ? fileAsBase64(keePassKeyFile.value) : Promise.resolve(undefined)
    ]);
    if (revision !== vaultViewRevision) return;
    const opened = await vaultClient.openKeePass({
      providerId: editingKeePassId.value,
      name: keePassForm.name,
      fileName: databaseFile.name,
      file,
      password: keePassForm.password,
      keyFile,
      isDefaultSaveTarget: keePassForm.isDefaultSaveTarget
    });
    if (revision !== vaultViewRevision) return;
    keePassSessions.value = { ...keePassSessions.value, [opened.account.id]: opened.session };
    await refreshProviders();
    if (revision !== vaultViewRevision) return;
    keePassBusy.value = "";
    activeKeePassProviderId.value = "";
    closeKeePassDialog();
    showNotice(tr('已解锁 {0}（{1} 个项目）；点击“立即同步”导入或写回修改。', { 0: opened.session.databaseName, 1: opened.session.itemCount }));
  } catch (error) {
    if (revision !== vaultViewRevision) return;
    keePassError.value = errorMessage(error);
  } finally {
    if (revision === vaultViewRevision) { keePassBusy.value = ""; activeKeePassProviderId.value = ""; }
  }
}

async function testKeePassWebDav() {
  const error = validateKeePassRemoteForm();
  if (error) return void (keePassError.value = error);
  keePassBusy.value = "test";
  keePassError.value = "";
  keePassDialogNotice.value = "";
  const revision = vaultViewRevision;
  try {
    const result = await vaultClient.testKeePassWebDav({
      providerId: editingKeePassId.value,
      baseUrl: keePassForm.baseUrl,
      username: keePassForm.username,
      webDavPassword: keePassForm.webDavPassword,
      remotePath: keePassForm.remotePath
    });
    if (revision !== vaultViewRevision) return;
    keePassDialogNotice.value = result.file
      ? tr('连接成功，远端文件可读取。')
      : tr('连接成功，但远端位置没有可读取的 KDBX 文件。');
  } catch (error) {
    if (revision !== vaultViewRevision) return;
    keePassError.value = errorMessage(error);
  } finally {
    if (revision === vaultViewRevision) keePassBusy.value = "";
  }
}

async function connectKeePassWebDav() {
  const validationError = validateKeePassRemoteForm();
  if (validationError) return void (keePassError.value = validationError);
  const currentStatus = editingKeePassId.value ? keePassRemoteStatusFor(editingKeePassId.value) : undefined;
  if (editingKeePassId.value && currentStatus && currentStatus.publicationState !== "clean" &&
    !window.confirm(tr('当前本机工作副本存在待上传或待确认修改。重新连接会以远端文件建立新的工作副本，仍要继续吗？'))) return;
  keePassBusy.value = "open";
  activeKeePassProviderId.value = editingKeePassId.value || "new";
  keePassError.value = "";
  keePassDialogNotice.value = "";
  const revision = vaultViewRevision;
  try {
    const keyFile = keePassKeyFile.value ? await fileAsBase64(keePassKeyFile.value) : undefined;
    if (revision !== vaultViewRevision) return;
    const opened = await vaultClient.openKeePassWebDav({
      providerId: editingKeePassId.value,
      name: keePassForm.name,
      baseUrl: keePassForm.baseUrl,
      username: keePassForm.username,
      webDavPassword: keePassForm.webDavPassword,
      remotePath: keePassForm.remotePath,
      databasePassword: keePassForm.password,
      keyFile,
      isDefaultSaveTarget: keePassForm.isDefaultSaveTarget
    });
    if (revision !== vaultViewRevision) return;
    keePassSessions.value = { ...keePassSessions.value, [opened.account.id]: opened.session };
    delete keePassCardErrors.value[opened.account.id];
    await refreshProviders();
    if (revision !== vaultViewRevision) return;
    keePassBusy.value = "";
    activeKeePassProviderId.value = "";
    closeKeePassDialog();
    showNotice(tr('已连接 {0}；加密工作副本可在浏览器后台重启后恢复。', { 0: opened.session.databaseName }));
  } catch (error) {
    if (revision !== vaultViewRevision) return;
    keePassError.value = errorMessage(error);
  } finally {
    if (revision === vaultViewRevision) { keePassBusy.value = ""; activeKeePassProviderId.value = ""; }
  }
}

function validateKeePassRemoteForm(): string | undefined {
  if (!keePassForm.baseUrl.trim()) return tr('请填写 WebDAV 地址。');
  if (!keePassForm.remotePath.trim()) return tr('请填写远端 .kdbx 位置。');
  if (!keePassForm.remotePath.trim().toLocaleLowerCase().endsWith(".kdbx")) return tr('远端 KeePass 文件必须使用 .kdbx 扩展名。');
  return undefined;
}

function keePassSessionFor(providerId: string): KeePassSessionSummary | undefined {
  return keePassSessions.value[providerId];
}

function keePassRemoteStatusFor(providerId: string): KeePassRemoteManagerStatus | undefined {
  return keePassRemoteStatuses.value[providerId];
}

function isRemoteKeePass(provider: ProviderAccount): boolean {
  return isRemoteKeePassSource(provider.config.sourceMode);
}

function openOneDriveDialog(provider?: ProviderAccount) {
  editingOneDriveProvider.value = provider;
  oneDriveDialogOpen.value = true;
}

async function connectedOneDrive(result: KeePassOneDriveConnectResult) {
  keePassSessions.value = { ...keePassSessions.value, [result.account.id]: result.session };
  delete keePassCardErrors.value[result.account.id];
  showNotice(tr('已连接 {0}；自动同步开启时会同步到 OneDrive。', { 0: result.account.name }));
  try { await refreshProviders(); } catch (error) { showNotice(errorMessage(error)); }
}

function keePassRemoteErrorPresentationFor(provider: ProviderAccount): KeePassRemoteErrorPresentation | undefined {
  if (!isRemoteKeePass(provider)) return undefined;
  const statusError = keePassRemoteStatusFor(provider.id)?.lastError;
  if (statusError) return presentKeePassRemoteError(statusError, provider.config.sourceMode);
  const local = keePassCardErrors.value[provider.id];
  if (!local) return undefined;
  return presentKeePassRemoteError({
    code: (local.code || "unknown") as NonNullable<KeePassRemoteManagerStatus["lastError"]>["code"],
    retryable: false,
    at: new Date().toISOString()
  }, provider.config.sourceMode);
}

function keePassStateLabel(provider: ProviderAccount): string {
  if (provider.lastError || conflictsFor(provider.id).length || keePassCardErrors.value[provider.id] || keePassRemoteErrorPresentationFor(provider)) return tr('需要处理');
  if (isRemoteKeePass(provider)) {
    const status = keePassRemoteStatusFor(provider.id);
    if (!status) return tr('正在检查');
    if (status.publicationState === "pending-confirmation") return tr('结果待确认');
    if (status.workingCopyState === "missing" || status.sessionState === "reconnect-required") return tr('需要重新连接');
    if (status.sessionState === "restorable") return tr('可恢复');
    if (status.publicationState === "local-changes") return tr('待上传');
    return tr('已解锁');
  }
  const session = keePassSessionFor(provider.id);
  if (!session) return tr('已锁定');
  return session.dirty ? tr('待导出') : tr('已解锁');
}

function keePassStateClass(provider: ProviderAccount): string {
  if (provider.lastError || conflictsFor(provider.id).length || keePassCardErrors.value[provider.id] || keePassRemoteErrorPresentationFor(provider) || keePassSessionFor(provider.id)?.dirty) return "state-attention";
  if (isRemoteKeePass(provider)) {
    const status = keePassRemoteStatusFor(provider.id);
    if (!status || status.publicationState !== "clean") return "state-attention";
    return status.sessionState === "unlocked" ? "state-healthy" : "state-local-only";
  }
  return keePassSessionFor(provider.id) ? "state-healthy" : "state-local-only";
}

function keePassProtectionLabel(provider: ProviderAccount): string {
  return ({
    password: tr('仅密码'),
    "key-file": tr('仅密钥文件'),
    "password-and-key-file": tr('密码 + 密钥文件'),
    empty: tr('空密码')
  } as Record<string, string>)[String(provider.config.protectionMode || "")] || tr('保护方式未记录');
}

async function exportKeePass(provider: ProviderAccount) {
  keePassBusy.value = "export";
  activeKeePassProviderId.value = provider.id;
  const revision = vaultViewRevision;
  try {
    const exported = await vaultClient.exportKeePassFile(provider.id);
    if (revision !== vaultViewRevision) return;
    downloadBase64File(exported.fileName, exported.file, "application/octet-stream");
    await refreshKeePassSessions();
    if (revision !== vaultViewRevision) return;
    showNotice(isRemoteKeePass(provider)
      ? provider.config.sourceMode === 'onedrive' ? tr('KDBX 加密副本已导出；OneDrive 同步状态保持不变。') : tr('KDBX 加密副本已导出；WebDAV 发布状态保持不变。')
      : tr('KDBX 已导出。请确认下载完成后手动覆盖原文件；浏览器不会直接改写所选文件。'));
  } catch (error) {
    if (revision === vaultViewRevision) showNotice(errorMessage(error));
  } finally {
    if (revision === vaultViewRevision) { keePassBusy.value = ""; activeKeePassProviderId.value = ""; }
  }
}

async function lockKeePass(provider: ProviderAccount) {
  const revision = vaultViewRevision;
  const session = keePassSessionFor(provider.id);
  if (!isRemoteKeePass(provider) && !hasLocalKeePassWorkingCopy(provider.config) && session?.dirty && !window.confirm(tr('此 KeePass 数据库还有未导出的修改。锁定后这些内存修改会丢失，仍要继续吗？'))) return;
  keePassBusy.value = "lock";
  activeKeePassProviderId.value = provider.id;
  try {
    await vaultClient.lockKeePass(provider.id);
    if (revision !== vaultViewRevision) return;
    const next = { ...keePassSessions.value };
    delete next[provider.id];
    keePassSessions.value = next;
    await refreshKeePassSessions();
    if (revision !== vaultViewRevision) return;
    if (keePassHistoryProviders.value.some((candidate) => candidate.id === provider.id)) closeKeePassHistory();
    showNotice(isRemoteKeePass(provider)
      ? tr('{0} 已锁定；解锁对象已清除，加密工作副本仍可恢复。', { 0: provider.name })
      : tr('{0} 已锁定；密码、密钥文件和解锁后的数据库对象均已从后台会话中清除。', { 0: provider.name }));
  } catch (error) {
    if (revision === vaultViewRevision) showNotice(errorMessage(error));
  } finally {
    if (revision === vaultViewRevision) { keePassBusy.value = ""; activeKeePassProviderId.value = ""; }
  }
}

async function restoreKeePassRemoteSession(provider: ProviderAccount) {
  keePassBusy.value = "restore";
  activeKeePassProviderId.value = provider.id;
  const nextErrors = { ...keePassCardErrors.value };
  delete nextErrors[provider.id];
  keePassCardErrors.value = nextErrors;
  const revision = vaultViewRevision;
  try {
    const session = await vaultClient.restoreKeePassRemote(provider.id);
    if (revision !== vaultViewRevision) return;
    keePassSessions.value = { ...keePassSessions.value, [provider.id]: session };
    await refreshProviders();
    if (revision !== vaultViewRevision) return;
    showNotice(tr('{0} 已从本机加密工作副本恢复，无需重新下载 WebDAV 文件。', { 0: provider.name }));
  } catch (error) {
    if (revision !== vaultViewRevision) return;
    keePassCardErrors.value = {
      ...keePassCardErrors.value,
      [provider.id]: { message: errorMessage(error), code: errorCode(error) }
    };
  } finally {
    if (revision === vaultViewRevision) { keePassBusy.value = ""; activeKeePassProviderId.value = ""; }
  }
}

async function handleKeePassRecoveryAction(provider: ProviderAccount, presentation: KeePassRemoteErrorPresentation | undefined) {
  if (!presentation) return;
  if (presentation.action === "reconnect") {
    openKeePassDialog(provider);
    return;
  }
  if (presentation.action === "retry") await syncProvider(provider);
}

function fileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error(tr('无法读取文件：{0}', { 0: file.name })));
    reader.onload = () => {
      if (typeof reader.result !== "string") return void reject(new Error(tr('无法读取文件：{0}', { 0: file.name })));
      const separator = reader.result.indexOf(",");
      if (separator < 0) return void reject(new Error(tr('文件编码无效：{0}', { 0: file.name })));
      resolve(reader.result.slice(separator + 1));
    };
    reader.readAsDataURL(file);
  });
}

function downloadBase64File(fileName: string, value: string, type: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function openBitwarden(provider?: ProviderAccount) {
  editingBitwardenId.value = provider?.id;
  const config = provider?.config || {};
  Object.assign(bitwardenForm, {
    name: provider?.name || "Bitwarden",
    vaultUrl: typeof config.vaultUrl === "string" ? config.vaultUrl : "https://vault.bitwarden.com",
    email: typeof config.email === "string" ? config.email : "",
    masterPassword: "",
    twoFactorCode: "",
    twoFactorProvider: 0,
    rememberTwoFactor: false,
    newDeviceOtp: "",
    ssoOrganizationIdentifier: "",
    isDefaultSaveTarget: provider?.isDefaultSaveTarget || false
  });
  bitwardenTwoFactorProviders.value = [];
  bitwardenTwoFactorProviderData.value = undefined;
  bitwardenDeviceVerificationRequired.value = false;
  bitwardenError.value = "";
  bitwardenDialogOpen.value = true;
}

function closeBitwardenDialog() {
  bitwardenDialogOpen.value = false;
  bitwardenForm.masterPassword = "";
  bitwardenForm.twoFactorCode = "";
  bitwardenForm.newDeviceOtp = "";
  bitwardenForm.ssoOrganizationIdentifier = "";
  bitwardenTwoFactorProviders.value = [];
  bitwardenTwoFactorProviderData.value = undefined;
  bitwardenDeviceVerificationRequired.value = false;
  bitwardenError.value = "";
}

async function connectBitwarden() {
  if (!bitwardenForm.masterPassword) return void (bitwardenError.value = tr('请输入 Bitwarden 主密码。'));
  if (bitwardenDeviceVerificationRequired.value && !bitwardenForm.newDeviceOtp.trim()) return void (bitwardenError.value = tr('请输入 Bitwarden 新设备验证码。'));
  if (bitwardenTwoFactorProviders.value.length && ![2, 4, 5].includes(bitwardenForm.twoFactorProvider) && !bitwardenForm.twoFactorCode.trim()) return void (bitwardenError.value = tr('请输入两步验证代码。'));
  bitwardenBusy.value = true;
  bitwardenError.value = "";
  try {
    const result = await vaultClient.loginBitwarden({
      providerId: editingBitwardenId.value,
      name: bitwardenForm.name,
      vaultUrl: bitwardenForm.vaultUrl,
      email: bitwardenForm.email,
      masterPassword: bitwardenForm.masterPassword,
      twoFactorCode: bitwardenForm.twoFactorCode || undefined,
      twoFactorProvider: bitwardenTwoFactorProviders.value.length ? bitwardenForm.twoFactorProvider : undefined,
      twoFactorProviderData: bitwardenForm.twoFactorProvider === 5 ? bitwardenTwoFactorProviderData.value : undefined,
      rememberTwoFactor: bitwardenForm.rememberTwoFactor,
      // Like the official password-token request, retain the verified device code
      // while completing any subsequent two-factor challenge in this dialog.
      newDeviceOtp: bitwardenForm.newDeviceOtp || undefined,
      ssoOrganizationIdentifier: bitwardenForm.ssoOrganizationIdentifier.trim() || undefined,
      isDefaultSaveTarget: bitwardenForm.isDefaultSaveTarget
    });
    if (result.status === "device-verification-required") {
      const submittedCode = bitwardenDeviceVerificationRequired.value && Boolean(bitwardenForm.newDeviceOtp.trim());
      bitwardenDeviceVerificationRequired.value = true;
      bitwardenError.value = submittedCode ? tr('Bitwarden 新设备验证码错误或已过期，请获取新验证码后重试。') : "";
      return;
    }
    if (result.status === "sso-required") {
      bitwardenForm.ssoOrganizationIdentifier = result.organizationIdentifier;
      bitwardenTwoFactorProviders.value = [];
      bitwardenError.value = tr('此账号需要组织 SSO。确认组织标识后再次提交，将打开安全登录窗口。');
      return;
    }
    if (result.status === "two-factor-required") {
      const submittedCode = bitwardenTwoFactorProviders.value.length > 0 && Boolean(bitwardenForm.twoFactorCode.trim());
      const previousProvider = bitwardenForm.twoFactorProvider;
      bitwardenDeviceVerificationRequired.value = false;
      const supported = result.providers.filter((provider) => provider === 0 || provider === 1 || provider === 2 || provider === 3 || provider === 4 || provider === 5);
      if (!supported.length) {
        bitwardenError.value = tr('此账号只启用了当前浏览器无法完成的两步验证方式。');
        return;
      }
      bitwardenTwoFactorProviders.value = supported;
      bitwardenTwoFactorProviderData.value = result.providerData;
      bitwardenForm.twoFactorProvider = supported.find(provider => provider === previousProvider) ?? (supported.includes(0) ? 0 : supported[0]);
      if (submittedCode) bitwardenError.value = tr('Bitwarden 两步验证码错误或已过期，请获取新验证码后重试。');
      else showNotice(bitwardenForm.twoFactorProvider === 5 ? tr('Bitwarden 需要 WebAuthn 验证，请继续完成硬件密钥或 Passkey 验证。') : bitwardenForm.twoFactorProvider === 2 || bitwardenForm.twoFactorProvider === 4 ? tr('Bitwarden 需要 Duo 验证，请在安全窗口中批准登录。') : tr('Bitwarden 需要两步验证，请输入代码后继续。'));
      return;
    }
    await refreshProviders();
    closeBitwardenDialog();
    if (activeSection.value === 'sends') {
      await nextTick();
      document.getElementById('main-content')?.focus({ preventScroll: true });
      showNotice(tr('Bitwarden 已连接。'));
    } else {
      showNotice(tr('Bitwarden 已连接；点击立即同步导入密码库。'));
    }
  } catch (error) {
    bitwardenError.value = errorMessage(error);
  } finally {
    bitwardenBusy.value = false;
  }
}

async function sendBitwardenEmailCode() {
  bitwardenBusy.value = true;
  bitwardenError.value = "";
  try {
    await vaultClient.sendBitwardenEmailCode(bitwardenForm.vaultUrl, bitwardenForm.email, bitwardenForm.masterPassword, editingBitwardenId.value);
    showNotice(tr('Bitwarden 邮箱验证码已发送。'));
  } catch (error) {
    bitwardenError.value = errorMessage(error);
  } finally {
    bitwardenBusy.value = false;
  }
}

function twoFactorName(provider: number): string {
  return ({ 0: tr('身份验证器'), 1: tr('邮箱'), 2: "Duo", 3: "YubiKey", 4: tr('Duo（组织）'), 5: "WebAuthn" } as Record<number, string>)[provider] || tr('方式 {0}', { 0: provider });
}

function downloadJsonFile(fileName: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function openExportBackupDialog() {
  exportRecoveryId.value = undefined;
  exportFormat.value = 'encrypted';
  exportBackupDialogOpen.value = true;
  void refreshWindowsHelloStatus();
}

function closeExportBackupDialog() {
  exportBackupDialogOpen.value = false;
}

function exportRecoveryCopy(id: string) {
  openExportBackupDialog();
  exportRecoveryId.value = id;
}

function finishAuthenticatedExport(result: VaultExportResult) {
  if (lifecycle.value !== 'unlocked' || !exportBackupDialogOpen.value) return;
  if (result.format === 'plaintext') {
    downloadJsonFile(`monica-extension-export-${new Date().toISOString().slice(0, 10)}.json`, { version: 1, items: result.items });
    showNotice(tr('已导出明文项目，请妥善保管文件。'));
  } else {
    downloadJsonFile(`monica-extension-encrypted-${new Date().toISOString().slice(0, 10)}.json`, result.backup);
    showNotice(tr('已导出可移植的加密整库备份；恢复时需要此独立备份密码。'));
  }
}

async function selectEncryptedBackup(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  securityError.value = "";
  if (!file) return;
  if (file.size > 96 * 1024 * 1024) return void (securityError.value = tr('加密备份文件过大。'));
  try {
    const parsed = JSON.parse(await file.text()) as EncryptedVaultBackup;
    if (parsed.magic !== "MONICA_EXTENSION_BACKUP" || parsed.version !== 1 || !parsed.envelope) throw new Error(tr('格式无效'));
    selectedEncryptedBackup.value = parsed;
    selectedEncryptedBackupName.value = file.name;
    restoreForm.backupPassword = "";
    restoreForm.currentPassword = "";
  } catch {
    selectedEncryptedBackup.value = null;
    selectedEncryptedBackupName.value = "";
    securityError.value = tr('所选文件不是受支持的 Monica 加密整库备份。');
  }
}

async function restoreEncryptedVault() {
  if (!selectedEncryptedBackup.value) return void (securityError.value = tr('请先选择加密整库备份。'));
  if (!restoreForm.backupPassword) return void (securityError.value = tr('请输入备份时使用的独立备份密码。'));
  const replacing = lifecycle.value !== "uninitialized";
  // DEVICE-KEY vaults do not have a master password, so an empty currentPassword
  // must not be blocked here. The runtime re-derives the device key and rejects
  // invalid input authoritatively. Master-password vaults still need UI validation
  // so the user gets an immediate, clear error before the destructive replace.
  if (replacing && protectionMode.value === "master-password" && !restoreForm.currentPassword) {
    return void (securityError.value = tr('替换当前主密码库需要验证当前主密码。'));
  }
  if (replacing && !window.confirm(tr('恢复会完整替换当前本地密码库。确定继续吗？'))) return;
  securityBusy.value = "restore";
  securityError.value = "";
  try {
    vaultItems.value = await vaultClient.restoreEncryptedBackup(selectedEncryptedBackup.value, restoreForm.backupPassword, replacing, replacing ? restoreForm.currentPassword : undefined);
    lifecycle.value = "unlocked";
    // New portable backups are password-derived. Legacy DEVICE-KEY envelopes may
    // still restore on the same device and must keep that protection mode.
    const restoredMode = selectedEncryptedBackup.value.envelope.kdf.name === "DEVICE-KEY" ? "device-key" : "master-password";
    rememberProtectionMode(restoredMode);
    selectedEncryptedBackup.value = null;
    selectedEncryptedBackupName.value = "";
    restoreForm.backupPassword = "";
    restoreForm.currentPassword = "";
    auth.masterPassword = "";
    auth.confirmation = "";
    await Promise.all([refreshItems(), refreshProviders()]);
    showNotice(tr('加密整库备份已完成原子恢复。'));
  } catch (error) {
    securityError.value = errorMessage(error);
  } finally {
    securityBusy.value = "";
  }
}

async function changeMasterPassword() {
  securityError.value = "";
  if (passwordChange.newPassword && passwordChange.newPassword.length < MIN_MASTER_PASSWORD_LENGTH) return void (securityError.value = tr('新主密码至少需要 {0} 个字符，或留空改为设备密钥。', { 0: MIN_MASTER_PASSWORD_LENGTH }));
  if (passwordChange.newPassword !== passwordChange.confirmation) return void (securityError.value = tr('两次输入的新主密码不一致。'));
  const requestedMode = passwordChange.newPassword ? "master-password" : "device-key";
  securityBusy.value = "password";
  try {
    await vaultClient.changeMasterPassword(passwordChange.currentPassword, passwordChange.newPassword);
    rememberProtectionMode(requestedMode);
    if (windowsHelloStatus.value) windowsHelloStatus.value = { ...windowsHelloStatus.value, protectionMode: requestedMode };
    void refreshWindowsHelloStatus();
    passwordChange.currentPassword = "";
    passwordChange.newPassword = "";
    passwordChange.confirmation = "";
    settingsPage.value = 'home';
    showNotice(tr('主密码已更改，密码库已使用新盐重新加密。'));
  } catch (error) {
    securityError.value = errorMessage(error);
  } finally {
    securityBusy.value = "";
  }
}

function showNotice(message: string) {
  notice.value = message;
  window.setTimeout(() => {
    if (notice.value === message) notice.value = "";
  }, 3500);
}

function handleAuthError(error: unknown) {
  if (errorCode(error) === "RUNTIME_RELOAD_REQUIRED") {
    clearVaultView();
    runtimeReloadRequired.value = true;
  }
  if (errorCode(error) === 'RUNTIME_UNAVAILABLE') {
    clearVaultView();
    auth.masterPassword = auth.confirmation = "";
    startupFailed.value = true;
  }
  authError.value = errorMessage(error);
}

function reloadRuntime() {
  auth.masterPassword = auth.confirmation = "";
  chrome.runtime.reload();
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : tr('操作失败，请重试。');
}

function errorCode(error: unknown): string | undefined {
  return error instanceof ExtensionRuntimeError ? error.code : undefined;
}
</script>

<template>
  <m3e-theme :color="themeColor" :scheme="activeScheme" :variant="themeVariant" :motion="themeVariant === 'monochrome' ? 'standard' : 'expressive'" strong-focus>
    <div v-if="loading" class="loading">
      <img class="brand-logo" src="/icons/logo-256.png" width="48" height="48" alt="" />
      <m3e-loading-indicator variant="contained" aria-hidden="true"></m3e-loading-indicator>
      <h1>Monica</h1><p>{{ tr('正在检查加密密码库…') }}</p>
    </div>

    <section v-else-if="lifecycle !== 'unlocked'" class="login vault-auth">
      <m3e-card variant="filled" class="login-card">
        <div slot="content" class="stack login-stack">
          <div class="login-brand"><img class="brand-logo" src="/icons/logo-256.png" width="48" height="48" alt="" /><span class="login-brand-copy">Monica<small>{{ tr('浏览器插件') }}</small></span></div>
          <div v-if="runtimeReloadRequired" class="stack runtime-reload" role="alert">
            <h1>{{ tr('重新加载扩展') }}</h1>
            <p class="supporting">{{ tr('Monica 已更新，请重新加载扩展后再解锁。') }}</p>
            <p class="supporting">{{ tr('请先保存其他 Monica 窗口中的修改。重新加载后，再打开 Monica。') }}</p>
            <m3e-button variant="filled" type="button" @click="reloadRuntime">{{ tr('重新加载扩展') }}</m3e-button>
          </div>
          <div v-else-if="startupFailed" class="stack vault-startup-error" role="alert">
            <h1>{{ tr('操作失败，请重试。') }}</h1>
            <p class="supporting">{{ authError }}</p>
            <m3e-button variant="filled" type="button" @click="initialize">{{ tr('重试') }}</m3e-button>
          </div>
          <section v-else-if="lifecycle === 'uninitialized' && authAction === 'start'" class="stack first-run-start" aria-labelledby="first-run-title">
            <div class="login-heading"><h1 id="first-run-title">{{ tr('首次使用') }}</h1></div>
            <div class="first-run-actions">
              <button type="button" @click="chooseFirstRunAction('create')"><M3eIconBadge class="first-run-icon" tone="primary" size="40px" icon-size="22px" aria-hidden="true"><m3e-icon name="add" /></M3eIconBadge><span>{{ tr('创建密码库') }}</span><m3e-icon name="chevron_right" aria-hidden="true" /></button>
              <button type="button" @click="chooseFirstRunAction('mdbx')"><M3eIconBadge class="first-run-icon" tone="secondary" size="40px" icon-size="22px" aria-hidden="true"><m3e-icon name="folder_open" /></M3eIconBadge><span>{{ tr('打开已有的密码库') }}</span><m3e-icon name="chevron_right" aria-hidden="true" /></button>
              <button type="button" @click="chooseFirstRunAction('wifi')"><M3eIconBadge class="first-run-icon" tone="tertiary" size="40px" icon-size="22px" aria-hidden="true"><m3e-icon name="wifi" /></M3eIconBadge><span>{{ tr('通过 Wi-Fi 导入') }}</span><m3e-icon name="chevron_right" aria-hidden="true" /></button>
              <button type="button" @click="chooseFirstRunAction('restore')"><M3eIconBadge class="first-run-icon" tone="tertiary" size="40px" icon-size="22px" aria-hidden="true"><m3e-icon name="restore" /></M3eIconBadge><span>{{ tr('恢复备份') }}</span><m3e-icon name="chevron_right" aria-hidden="true" /></button>
            </div>
          </section>
          <form v-else class="stack auth-form" @submit.prevent="submitAuthForm">
          <button v-if="lifecycle === 'uninitialized'" type="button" class="auth-back" :disabled="authBusy || Boolean(securityBusy) || firstRunImportBusy" @click="chooseFirstRunAction('start')"><m3e-icon name="arrow_back" aria-hidden="true" />{{ tr('返回') }}</button>
          <div class="login-heading"><h1 class="auth-step-heading" tabindex="-1">{{ lifecycle === 'uninitialized' ? authAction === 'wifi' ? tr('通过 Wi-Fi 导入') : authAction === 'create' ? tr('创建加密密码库') : authAction === 'mdbx' ? tr('打开已有的密码库') : tr('恢复备份') : tr('解锁 Monica') }}</h1><p v-if="lifecycle === 'uninitialized' && authAction !== 'create'" class="supporting">{{ authAction === 'wifi' ? tr('先设置本机保护，再从另一台设备接收。Wi-Fi 导入需要本机通信组件；取消或失败会保留已创建的密码库。') : authAction === 'mdbx' ? tr('打开已有的 MDBX、KDBX 或完整备份，并同时选择插件保护方式。') : tr('选择备份并核对内容，再确认恢复。原文件会保留。') }}</p></div>
          <template v-if="lifecycle !== 'uninitialized' || authAction === 'create' || authAction === 'wifi'">
          <m3e-form-field v-field-label variant="filled" hide-subscript="always" hide-required-marker class="field auth-password-field"><label slot="label">{{ lifecycle === 'uninitialized' || protectionMode === 'device-key' ? tr('主密码（可选）') : tr('主密码') }}</label><input v-model="auth.masterPassword" :aria-label="tr('主密码')" type="password" :minlength="auth.masterPassword ? MIN_MASTER_PASSWORD_LENGTH : undefined" autocomplete="current-password" autofocus /></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-subscript="always" hide-required-marker v-if="lifecycle === 'uninitialized'" class="field auth-password-field"><label slot="label">{{ tr('确认主密码') }}</label><input v-model="auth.confirmation" type="password" :minlength="auth.confirmation ? MIN_MASTER_PASSWORD_LENGTH : undefined" autocomplete="new-password" /></m3e-form-field>
          <p v-if="lifecycle === 'uninitialized'" class="settings-safety-note">{{ auth.masterPassword ? tr('主密码保护：每次解锁需要主密码。请保存独立加密备份，忘记密码后无法直接找回。') : tr('设备密钥保护：依赖当前浏览器与操作系统，使用此浏览器配置的人可解锁。创建后可绑定 Windows Hello；请保存独立加密备份以便迁移或恢复。') }}</p>
          </template>
          <div v-if="lifecycle === 'locked' && windowsHelloStatus?.unlockAvailable" class="hello-unlock-action">
            <m3e-button variant="tonal" type="button" :disabled="Boolean(windowsHelloBusy) || authBusy" @click="unlockVaultWithWindowsHello"><m3e-icon slot="icon" name="fingerprint"></m3e-icon>{{ windowsHelloBusy === 'verify' ? tr('正在等待 Windows Hello…') : tr('使用 Windows Hello 解锁') }}</m3e-button>
          </div>
          <p v-else-if="lifecycle === 'locked' && windowsHelloStatus?.vaultEnrolled && !windowsHelloStatus.bindingConsistent" class="supporting hello-status-note">{{ tr('Windows Hello 绑定不可用。') }}</p>
          <p v-else-if="lifecycle === 'locked' && windowsHelloStatus?.vaultEnrolled && !windowsHelloStatus.native.available" class="supporting hello-status-note">{{ tr('Windows Hello 暂不可用。') }}</p>
          <p v-else-if="lifecycle === 'locked' && windowsHelloError" class="supporting hello-status-note">{{ tr('Windows Hello 状态检查失败。') }}</p>
          <p v-if="authError" class="form-error" role="alert">{{ authError }}</p>
          <p v-if="authError && lifecycle === 'locked'" class="supporting">{{ tr('请先检查输入法、大小写和主密码后重试。若仍无法解锁，可展开备份恢复；恢复前请保留当前数据与原始备份。') }}</p>
          <m3e-button v-if="lifecycle !== 'uninitialized' || authAction === 'create' || authAction === 'wifi'" variant="filled" type="submit" :disabled="authBusy">{{ authBusy ? tr('处理中…') : lifecycle === 'uninitialized' ? authAction === 'wifi' ? tr('继续到 Wi-Fi 接收') : tr('创建并解锁') : tr('解锁') }}</m3e-button>
          <FirstRunMdbxImport v-if="lifecycle === 'uninitialized' && authAction === 'mdbx'" @completed="finishFirstRunMdbx" @busy-change="firstRunImportBusy = $event" />
          <div v-if="lifecycle === 'uninitialized' && authAction === 'restore' || lifecycle === 'locked' && (windowsHelloStatus?.vaultEnrolled || authError)" class="recovery-panel stack">
            <m3e-button v-if="lifecycle === 'uninitialized'" variant="filled" type="button" @click="unifiedBackupIntent = 'restore'"><m3e-icon slot="icon" name="restore" aria-hidden="true" />{{ tr('选择备份并恢复') }}</m3e-button>
            <details class="legacy-backup-options legacy-backup-card"><summary class="legacy-backup-summary"><m3e-icon name="restore_page" aria-hidden="true" /><span>{{ tr('旧版整库备份恢复') }}</span></summary><div class="legacy-backup-inner"><p class="supporting">{{ tr('用于恢复旧版 JSON 备份。请保留原文件，确认后才会写入。') }}</p>
            <label class="file-action"><m3e-icon name="upload" aria-hidden="true"></m3e-icon><span>{{ tr('选择加密整库备份') }}</span><input type="file" :aria-label="tr('选择加密整库备份')" accept="application/json,.json" @change="selectEncryptedBackup" /></label>
            <template v-if="selectedEncryptedBackup">
              <p class="supporting legacy-backup-picked">{{ tr('已选择：{0}', { 0: selectedEncryptedBackupName }) }}</p>
              <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('备份密码') }}</label><input v-model="restoreForm.backupPassword" type="password" autocomplete="current-password" /></m3e-form-field>
              <m3e-button variant="tonal" type="button" :disabled="Boolean(securityBusy)" @click="restoreEncryptedVault">{{ securityBusy === 'restore' ? tr('正在恢复…') : lifecycle === 'locked' ? tr('验证备份并替换恢复') : tr('恢复并解锁') }}</m3e-button>
            </template>
            <p v-if="securityError" class="form-error" role="alert">{{ securityError }}</p></div></details>
          </div>
          </form>
        </div>
      </m3e-card>
    </section>

    <div v-else class="shell" :class="{ 'nav-open': mobileNavOpen }" :inert="filterDialogOpen">
      <a class="skip-link" href="#main-content">{{ tr('跳到主内容') }}</a>
      <div v-if="narrowNavigation && mobileNavOpen" class="navigation-scrim" aria-hidden="true" @click="closeNavigation()"></div>
      <aside id="primary-navigation" class="sidebar" :inert="narrowNavigation && !mobileNavOpen" :aria-hidden="narrowNavigation && !mobileNavOpen ? true : undefined" :role="narrowNavigation && mobileNavOpen ? 'dialog' : undefined" :aria-modal="narrowNavigation && mobileNavOpen ? true : undefined" :aria-label="narrowNavigation && mobileNavOpen ? tr('主导航') : undefined">
        <div class="brand sidebar-brand"><img class="brand-logo" src="/icons/logo-256.png" width="40" height="40" alt="" /><span class="sidebar-wordmark">Monica<small>{{ tr('浏览器插件') }}</small></span><m3e-icon-button class="navigation-close" :aria-label="tr('关闭导航')" @click="closeNavigation()"><m3e-icon name="close"></m3e-icon></m3e-icon-button></div>
        <nav :aria-label="tr('主导航')">
          <section>
            <p class="nav-title">{{ tr('密码库') }}</p>
            <button class="nav-item" :class="{ selected: activeSection === 'vault' }" :aria-current="activeSection === 'vault' ? 'page' : undefined" type="button" @click="navigate('vault')"><m3e-icon name="list"></m3e-icon><span>{{ tr('全部项目') }}</span><span class="nav-count" :class="{ 'nav-count--zero': vaultItems.length - credentials.length + allCredentialGroups.length === 0 }">{{ vaultItems.length - credentials.length + allCredentialGroups.length }}</span></button>
            <button class="nav-item" :class="{ selected: activeSection === 'passwords' }" :aria-current="activeSection === 'passwords' ? 'page' : undefined" type="button" @click="navigate('passwords')"><m3e-icon name="password"></m3e-icon><span>{{ tr('登录项') }}</span><span class="nav-count" :class="{ 'nav-count--zero': allCredentialGroups.length === 0 }">{{ allCredentialGroups.length }}</span></button>
            <button class="nav-item" :class="{ selected: activeSection === 'wallet' }" :aria-current="activeSection === 'wallet' ? 'page' : undefined" type="button" @click="navigate('wallet')"><m3e-icon name="wallet"></m3e-icon><span>{{ tr('钱包与身份') }}</span><span class="nav-count" :class="{ 'nav-count--zero': walletItems.length === 0 }">{{ walletItems.length }}</span></button>
            <button class="nav-item" :class="{ selected: activeSection === 'notes' }" :aria-current="activeSection === 'notes' ? 'page' : undefined" type="button" @click="navigate('notes')"><m3e-icon name="note_stack"></m3e-icon><span>{{ tr('安全笔记') }}</span><span class="nav-count" :class="{ 'nav-count--zero': noteItems.length === 0 }">{{ noteItems.length }}</span></button>
            <button class="nav-item" :class="{ selected: activeSection === 'totp' }" :aria-current="activeSection === 'totp' ? 'page' : undefined" type="button" @click="navigate('totp')"><m3e-icon name="timer"></m3e-icon><span>{{ tr('动态验证码') }}</span><span class="nav-count" :class="{ 'nav-count--zero': authenticatorCount === 0 }">{{ authenticatorCount }}</span></button>
          </section>
          <section>
            <p class="nav-title">{{ tr('专项凭据') }}</p>
            <button class="nav-item" :class="{ selected: activeSection === 'passkeys' }" :aria-current="activeSection === 'passkeys' ? 'page' : undefined" type="button" @click="navigate('passkeys')"><m3e-icon name="key_vertical"></m3e-icon><span>Passkey</span><span class="nav-count" :class="{ 'nav-count--zero': passkeyItems.length === 0 }">{{ passkeyItems.length }}</span></button>
            <button class="nav-item" :class="{ selected: activeSection === 'steam' }" :aria-current="activeSection === 'steam' ? 'page' : undefined" type="button" @click="navigate('steam')"><m3e-icon name="sports_esports"></m3e-icon><span>Steam</span><span class="nav-count" :class="{ 'nav-count--zero': steamItems.length === 0 }">{{ steamItems.length }}</span></button>
            <button class="nav-item" :class="{ selected: activeSection === 'sends' }" :aria-current="activeSection === 'sends' ? 'page' : undefined" type="button" @click="navigate('sends')"><m3e-icon name="send"></m3e-icon><span>{{ tr('安全发送') }}</span></button>
          </section>
          <section>
            <p class="nav-title">{{ tr('来源与整理') }}</p>
            <button class="nav-item" :class="{ selected: activeSection === 'providers' }" :aria-current="activeSection === 'providers' ? 'page' : undefined" type="button" @click="navigate('providers')"><m3e-icon name="cloud_sync"></m3e-icon><span>{{ tr('密码源') }}</span><span v-if="providerAttentionCount" class="nav-status-dot nav-status-dot--attention" aria-hidden="true"></span><span v-else-if="externalProviderCount" class="nav-status-dot" aria-hidden="true"></span></button>
            <button class="nav-item" :class="{ selected: activeSection === 'archive' }" :aria-current="activeSection === 'archive' ? 'page' : undefined" type="button" @click="navigate('archive')"><m3e-icon name="archive"></m3e-icon><span>{{ tr('归档') }}</span><span class="nav-count" :class="{ 'nav-count--zero': archivedItems.length === 0 }">{{ archivedItems.length }}</span></button>
            <button class="nav-item" :class="{ selected: activeSection === 'trash' }" :aria-current="activeSection === 'trash' ? 'page' : undefined" type="button" @click="navigate('trash')"><m3e-icon name="delete"></m3e-icon><span>{{ tr('回收站') }}</span><span class="nav-count" :class="{ 'nav-count--zero': deletedItems.length === 0 }">{{ deletedItems.length }}</span></button>
          </section>
          <section>
            <p class="nav-title">{{ tr('工具与设置') }}</p>
            <button class="nav-item" :class="{ selected: activeSection === 'generator' }" :aria-current="activeSection === 'generator' ? 'page' : undefined" type="button" @click="navigate('generator')"><m3e-icon name="tune"></m3e-icon><span>{{ tr('生成器') }}</span></button>
            <button class="nav-item" :class="{ selected: activeSection === 'settings' }" :aria-current="activeSection === 'settings' ? 'page' : undefined" type="button" @click="navigate('settings')"><m3e-icon name="settings"></m3e-icon><span>{{ tr('设置与备份') }}</span></button>
          </section>
        </nav>
        <div class="sidebar-footer">
          <div class="local-badge"><m3e-icon name="encrypted"></m3e-icon><span>{{ tr('密码库已加密并解锁') }}</span></div>
          <m3e-button variant="tonal" @click="lockVault"><m3e-icon slot="icon" name="lock"></m3e-icon>{{ tr('立即锁定') }}</m3e-button>
        </div>
      </aside>

      <main id="main-content" :class="{ 'settings-main': activeSection === 'settings', 'item-selection-page': selectionAvailable && selectingItems }" :inert="narrowNavigation && mobileNavOpen" tabindex="-1">
        <header class="page-appbar" :class="{ 'page-appbar--settings': activeSection === 'settings' || activeSection === 'generator' || (activeSection === 'providers' && syncableBitwardenProviders.length <= 1), 'page-appbar--no-search': !searchableSection && activeSection !== 'settings' }">
          <m3e-icon-button class="mobile-menu" :aria-label="tr('打开导航')" aria-controls="primary-navigation" :aria-expanded="mobileNavOpen" @click="openNavigation"><m3e-icon name="menu"></m3e-icon></m3e-icon-button>
          <div v-if="activeSection !== 'settings'" class="appbar-trailing">
            <m3e-search-bar v-if="searchableSection" class="appbar-search" clearable :clear-label="tr('清除搜索')" @clear="query = ''"><m3e-icon slot="leading" name="search"></m3e-icon><input slot="input" v-model="query" type="search" autocomplete="off" :spellcheck="false" :aria-label="tr('搜索密码库')" :placeholder="tr('搜索')" /></m3e-search-bar>
            <div class="appbar-actions">
              <m3e-button v-if="activeSection === 'providers' && syncableBitwardenProviders.length > 1" variant="tonal" :disabled="syncingAllBitwarden || Boolean(webDavBusy)" @click="syncAllBitwarden"><m3e-icon slot="icon" name="sync"></m3e-icon>{{ syncingAllBitwarden ? tr('正在同步') : tr('同步全部') }}</m3e-button>
              <m3e-button v-if="filterableSection" class="appbar-filter" variant="tonal" :title="managerFilterSummary || tr('筛选')" :aria-label="tr('筛选')" @click="filterDialogOpen = true"><m3e-icon slot="icon" name="tune"></m3e-icon><span class="appbar-action-label">{{ tr('筛选') }}</span><span v-if="hasActiveManagerFilter" class="filter-count">{{ (databaseSourceFilter !== 'all' ? 1 : 0) + (folderFilter !== 'all' ? 1 : 0) + activeQuickFilters.length + (kindFilter ? 1 : 0) }}</span></m3e-button>
              <m3e-button v-if="activeSection === 'passkeys'" variant="filled" @click="passkeyGuideOpen = true"><m3e-icon slot="icon" name="help" />{{ tr('如何添加通行密钥') }}</m3e-button>
              <CreateSplitButton v-else-if="filterableSection" :context="activeSection" :current-type="currentCreateType" :label="createButtonLabel" @primary="selectCreateType(currentCreateType ?? 'PASSWORD')" @browse="openCreateDialog" @select="selectCreateType" />
            </div>
          </div>
        </header>

        <div :key="activeSection" class="page-view">
        <h1 v-if="activeSection === 'passwords'" class="visually-hidden">{{ sectionTitle(activeSection) }}</h1>
        <div v-else-if="activeSection !== 'settings'" class="page-heading">
          <div><h1>{{ sectionTitle(activeSection) }}</h1><p v-if="sectionLead">{{ sectionLead }}</p></div>
        </div>
        <p class="sr-status" aria-live="polite">{{ notice }}</p>
        <div v-if="filterableSection" class="vault-browse-bar" :inert="filterDialogOpen">
          <m3e-button v-if="selectionAvailable && !selectingItems" data-enter-selection variant="text" :title="tr('长按或从项目菜单进入多选')" @click="selectingItems = true">{{ tr('多选') }}</m3e-button>
          <m3e-button v-if="activeSection === 'passkeys' || activeSection === 'steam'" variant="tonal" @click="openSectionBatchTransfer"><m3e-icon slot="icon" name="drive_file_move" />{{ tr('批量传输') }}</m3e-button>
          <p class="vault-result-count" role="status">{{ tr('{0} 个结果', { 0: listTotal }) }}</p>
        </div>
        <div v-if="filterableSection && activeFilterChips.length && !selectingItems" class="active-filter-strip" role="region" :aria-label="tr('当前筛选')" :inert="filterDialogOpen">
          <span class="active-filter-label">{{ tr('当前筛选') }}</span>
          <div class="active-filter-chips">
            <button v-for="chip in activeFilterChips" :key="chip.id" type="button" class="active-filter-chip" :aria-label="tr('移除筛选：{0}', { 0: chip.label })" @click="chip.clear()">
              <m3e-icon :name="chip.icon" aria-hidden="true" />
              <span>{{ chip.label }}</span>
              <m3e-icon class="active-filter-chip-close" name="close" aria-hidden="true" />
            </button>
          </div>
          <m3e-button class="active-filter-clear" variant="text" @click="clearManagerFilters()">{{ tr('清除筛选') }}</m3e-button>
        </div>

        <section v-if="activeSection === 'wallet' || activeSection === 'totp' || activeSection === 'steam'" class="tile-page" :aria-label="sectionTitle(activeSection)">
          <m3e-button-group v-if="activeSection === 'wallet'" class="wallet-kind-filter" variant="connected" size="small" disable-role role="group" :aria-label="tr('项目类型')">
            <m3e-button :variant="!kindFilter ? 'filled' : 'tonal'" toggle :selected.prop="!kindFilter" @beforeinput.prevent @click="kindFilter = undefined">{{ tr('全部类型') }}</m3e-button>
            <m3e-button v-for="kind in (['card','identity','billing-address','payment-account'] as VaultItemKind[])" :key="kind" :variant="kindFilter === kind ? 'filled' : 'tonal'" toggle :selected.prop="kindFilter === kind" @beforeinput.prevent @click="kindFilter = kind">{{ itemKindLabel(kind) }}</m3e-button>
          </m3e-button-group>
          <OtpTileCountdown v-if="tileOtpPeriod" :period="tileOtpPeriod" />
          <div v-if="visibleTileItems.length" class="vault-tile-grid" :class="{ 'vault-tile-grid--wallet': activeSection === 'wallet' }">
            <VaultItemTile v-for="item in visibleTileItems" :key="item.id" :item="item" :selection="itemSelection(item)" :selected="selectedItemIds.has(item.id)" :group-size="item.kind==='login'?credentialGroupSize(item):undefined" :provider-label="providerName(item)" :shared-period="tileOtpPeriod" :has-attachments="Boolean(attachmentProvidersFor(item).length)" :has-history="Boolean(keePassHistoryProvidersFor(item).length)" :consume-otp="advanceHotpItem" @open="openTile(item)" @details="runTileAction('details', item)" @edit="runTileAction('edit', item)" @remove="runTileAction('remove', item)" @attachments="runTileAction('attachments', item)" @history="runTileAction('history', item)" />
          </div>
          <div v-else class="empty-state tile-page-empty"><M3eIconBadge class="empty-state-badge" :tone="emptyStateTone(activeSection)" size="72px" icon-size="32px" aria-hidden="true"><m3e-icon :name="activeSection === 'steam' ? 'sports_esports' : activeSection === 'wallet' ? 'wallet' : 'timer'" /></M3eIconBadge><h2>{{ query || hasActiveManagerFilter ? tr('没有匹配项目') : activeSection === 'steam' ? tr('还没有 Steam 验证器') : tr('还没有{0}', { 0: sectionTitle(activeSection) }) }}</h2><p>{{ query ? tr('换一个关键词试试。') : hasActiveManagerFilter ? tr('调整分类或快捷筛选条件。')  : tr('从密码源同步，或使用右上角的添加操作。') }}</p><m3e-button v-if="activeSection === 'steam' && !query && !hasActiveManagerFilter" variant="filled" :aria-label="tr('添加 Steam Guard 验证器')" @click="openVaultCreate('totp')">{{ tr('添加 Steam') }}</m3e-button></div>
        </section>
        <GeneratorPanel v-else-if="activeSection === 'generator'" :providers="webDavProviders" />

        <BitwardenSendsPanel v-else-if="activeSection === 'sends'" :providers="providers" :query="query" @connect="openBitwarden()" />

        <section v-else-if="activeSection === 'archive' || activeSection === 'trash'" class="content-grid lifecycle-page">
          <PasswordProjectPendingRestores v-if="activeSection === 'trash'" :providers="providers" :runtime-statuses="mdbx2RuntimeStatuses" :revision="removalRevision" @unlock="openMdbx2Dialog" @completed="handleMdbx2BatchTransferCompleted" />
          <div v-if="activeSection === 'trash' && deletedItems.length" class="lifecycle-toolbar">
            <m3e-button variant="text" class="danger-action" data-empty-trash :disabled="emptyingTrash" @click="emptyTrash"><m3e-icon slot="icon" name="delete_sweep"></m3e-icon>{{ tr('清空回收站') }}</m3e-button>
          </div>
          <m3e-card variant="filled" class="data-card vault-list-card motion-card">
            <div v-if="(activeSection === 'archive' ? filteredArchiveItems : filteredDeletedItems).length" slot="content" class="item-grid">
              <article v-for="item in listPagination.slice((activeSection === 'archive' ? filteredArchiveItems : filteredDeletedItems))" :key="item.id" :data-item-id="item.id" class="item-card row-clickable" :class="{ 'item-card--menu-open': contextMenu?.item.id === item.id }" @click="openVaultDetail(item)" @contextmenu.prevent="openItemContextMenu(item, $event.clientX, $event.clientY, ($event.currentTarget as HTMLElement)?.querySelector<HTMLElement>('.item-card-more') ?? ($event.currentTarget as HTMLElement))" @keydown="handleItemRowKeydown($event, item)">
                <m3e-focus-ring :for="vaultRowDomId(item.id)" class="vault-row-focus" inward />
                <m3e-list-action :id="vaultRowDomId(item.id)" role="presentation" class="item-card-main" v-list-action="tr('查看{0}详情', { 0: item.title })" @click.stop="openVaultDetail(item)"><M3eIconBadge slot="leading" class="vault-row-badge" :tone="vaultItemTone(item.kind, item.kind === 'totp' && item.otpType === 'STEAM')" size="38px" icon-size="20px"><WebsiteIcon class="row-icon" :item="item" :fallback="itemIcon(item.kind)" /></M3eIconBadge><strong :title="item.title">{{ item.title }}</strong><small slot="supporting-text" class="item-supporting-desktop">{{ item.kind === 'passkey' ? vaultItemStatus(item) : itemKindLabel(item.kind) }}</small><small slot="supporting-text" class="item-supporting-narrow">{{ item.kind === 'passkey' ? vaultItemStatus(item) : (homeItemSummary(item) || itemKindLabel(item.kind)) }}</small></m3e-list-action>
                <div class="item-card-summary"><span class="item-summary-text" :title="homeItemSummary(item)">{{ homeItemSummary(item) }}</span></div>
                <div class="item-card-meta"><PasskeyStatus v-if="item.kind === 'passkey'" :item="item" :providers="providers" /><span :title="providerName(item)">{{ providerName(item) }}</span><time :datetime="item.deletedAt || item.archivedAt || item.updatedAt">{{ new Date(item.deletedAt || item.archivedAt || item.updatedAt).toLocaleDateString(locale) }}</time></div>
                <m3e-button v-if="activeSection === 'trash' && restoreCohortLeaders.has(item.id)" variant="tonal" class="restore-project-action" data-restore-project :aria-label="tr('整组恢复 {0}', {0: item.title})" @click.stop="openProjectRestore(item)"><m3e-icon slot="icon" name="restore" />{{ tr('整组恢复 · {0} 个密码', {0: restoreCohortLeaders.get(item.id)!.length}) }}</m3e-button>
                <div class="item-card-actions" @click.stop><m3e-icon-button class="item-card-more" type="button" :aria-label="tr('更多操作：{0}', { 0: item.title })" :title="tr('更多操作')" aria-haspopup="menu" :aria-expanded="contextMenu?.item.id === item.id" @click="openItemMoreMenu($event, item)"><m3e-icon name="more_vert"></m3e-icon></m3e-icon-button></div>
              </article>
            </div>
            <div v-else class="empty-state" slot="content"><M3eIconBadge class="empty-state-badge" :tone="emptyStateTone(activeSection)" size="72px" icon-size="32px" aria-hidden="true"><m3e-icon :name="activeSection === 'archive' ? 'archive' : 'delete'" /></M3eIconBadge><h2>{{ query || hasActiveManagerFilter ? tr('没有匹配项目') : activeSection === 'archive' ? tr('还没有归档项目') : tr('回收站为空') }}</h2><p>{{ query ? tr('换一个关键词试试。') : hasActiveManagerFilter ? tr('调整分类或快捷筛选条件。') : activeSection === 'archive' ? tr('归档项目会从普通列表和自动填充候选中隐藏。') : tr('Bitwarden 软删除项目会保留在这里，恢复前不会永久清除。') }}</p></div>
          </m3e-card>
        </section>

        <section v-else-if="activeSection === 'vault' || activeSection === 'passwords' || activeSection === 'api-tokens' || activeSection === 'notes' || activeSection === 'passkeys'" class="content-grid">
          <m3e-card variant="filled" class="data-card vault-list-card motion-card">
            <div v-if="filteredSectionItems.length" slot="content" class="item-grid">
              <article v-for="item in listPagination.slice(filteredSectionItems)" :key="item.id" v-item-selection="itemSelection(item)" :data-item-id="item.id" class="item-card row-clickable" :class="{ 'item-selection-active': selectingItems, 'item-selected': selectedItemIds.has(item.id), 'item-card--menu-open': contextMenu?.item.id === item.id, 'item-card--has-otp': itemCarriesAuthenticator(item) }" @click="openVaultDetail(item)" @keydown="handleItemRowKeydown($event, item)">
                <m3e-focus-ring :for="vaultRowDomId(item.id)" class="vault-row-focus" inward />
                <m3e-list-action :id="vaultRowDomId(item.id)" role="presentation" class="item-card-main" v-list-action="selectingItems ? tr('选择或取消选择 {0}', {0: item.title}) : tr('查看{0}详情', { 0: item.title })" @click.stop="openVaultDetail(item)"><M3eIconBadge slot="leading" class="vault-row-badge" :tone="vaultItemTone(item.kind, item.kind === 'totp' && item.otpType === 'STEAM')" :active="selectedItemIds.has(item.id)" size="38px" icon-size="20px"><WebsiteIcon class="row-icon" :item="item" :fallback="itemIcon(item.kind)" /></M3eIconBadge><strong :title="item.title">{{ item.title }}</strong><small slot="supporting-text" class="item-supporting-desktop">{{ item.kind === 'passkey' ? vaultItemStatus(item) : itemKindLabel(item.kind) }}<template v-if="item.kind === 'login' && credentialGroupSize(item) > 1"> · {{ tr('{0} 条密码', { 0: credentialGroupSize(item) }) }}</template><template v-if="item.favorite"> · {{ tr('已收藏') }}</template></small><small slot="supporting-text" class="item-supporting-narrow">{{ item.kind === 'passkey' ? vaultItemStatus(item) : (homeItemSummary(item) || itemKindLabel(item.kind)) }}<template v-if="item.kind === 'login' && credentialGroupSize(item) > 1"> · {{ tr('{0} 条密码', { 0: credentialGroupSize(item) }) }}</template></small><span v-if="item.kind === 'login' && lockedAutofillIds.includes(item.id)" slot="supporting-text" class="locked-autofill-badge"><m3e-icon name="lock_open" />{{ tr('免解锁填写') }}</span></m3e-list-action>
                <div class="item-card-summary" :class="{ 'item-card-summary--otp': itemCarriesAuthenticator(item) }"><template v-if="itemCarriesAuthenticator(item)"><span class="item-card-otp" data-selection-ignore :inert="selectingItems" @click.stop><TotpCodeCell :item="item" allow-use :consume-code="advanceHotpItem" /></span></template><span v-else class="item-summary-text" :title="homeItemSummary(item)">{{ homeItemSummary(item) }}</span></div>
                <div class="item-card-meta"><PasskeyStatus v-if="item.kind === 'passkey'" :item="item" :providers="providers" /><span :title="providerName(item)">{{ providerName(item) }}</span><time :datetime="item.updatedAt">{{ new Date(item.updatedAt).toLocaleDateString(locale) }}</time></div>
                <ItemSelectionCheck v-if="selectingItems" :title="item.title" :selected="selectedItemIds.has(item.id)" :disabled="item.kind === 'opaque' || selectionBusy" />
                <div v-else class="item-card-actions" @click.stop><m3e-icon-button class="item-card-more" type="button" :aria-label="tr('更多操作：{0}', { 0: item.title })" :title="tr('更多操作')" aria-haspopup="menu" :aria-expanded="contextMenu?.item.id === item.id" @click="openItemMoreMenu($event, item)"><m3e-icon name="more_vert"></m3e-icon></m3e-icon-button></div>
              </article>
            </div>
            <div v-else class="empty-state" slot="content"><M3eIconBadge class="empty-state-badge" :tone="emptyStateTone(activeSection)" size="72px" icon-size="32px" aria-hidden="true"><m3e-icon :name="activeSection === 'notes' ? 'note_stack' : 'key_vertical'"></m3e-icon></M3eIconBadge><h2>{{ query || hasActiveManagerFilter ? tr('没有匹配项目') : activeSection === 'vault' ? tr('还没有保存的项目') : tr('还没有{0}', { 0: sectionTitle(activeSection) }) }}</h2><p>{{ query ? tr('换一个关键词试试。') : hasActiveManagerFilter ? tr('调整分类或快捷筛选条件。') : activeSection === 'passkeys' ? tr('在网站的账号安全设置中创建通行密钥，并选择 Monica 保存。') : tr('从密码源同步，或使用右上角的添加操作。') }}</p></div>
          </m3e-card>
        </section>

        <section v-else-if="activeSection === 'providers'" class="provider-page">
          <Mdbx2PendingMoves :providers="providers" :runtime-statuses="mdbx2RuntimeStatuses" @unlock="openMdbx2Dialog" @completed="handleMdbx2BatchTransferCompleted" />
          <PasswordProjectPendingRemovals :providers="providers" :runtime-statuses="mdbx2RuntimeStatuses" :revision="removalRevision" @unlock="openProjectRemovalSource" @completed="handleMdbx2BatchTransferCompleted" />
          <PasswordProjectPendingRestores :providers="providers" :runtime-statuses="mdbx2RuntimeStatuses" :revision="removalRevision" @unlock="openMdbx2Dialog" @completed="handleMdbx2BatchTransferCompleted" />
          <section class="provider-connected-group" aria-labelledby="provider-connected-title">
            <h2 id="provider-connected-title">{{ tr('已连接的密码源') }}</h2>
            <div class="provider-list" :aria-label="tr('已连接的密码源')">
            <m3e-card v-for="provider in mdbx2Providers" :key="provider.id" variant="filled" class="motion-card source-card" :data-home-provider-id="provider.id" tabindex="-1"><div slot="content" class="stack">
              <div class="source-card-head"><div class="source-title"><M3eIconBadge class="source-icon" :tone="providerTone('mdbx2')" size="44px" icon-size="22px" aria-hidden="true"><m3e-icon name="database"></m3e-icon></M3eIconBadge><div><h2>{{ provider.name }}</h2><p>{{ String(provider.config.remotePath || tr('本机加密工作副本')) }}</p></div></div>
              <span class="state" :class="mdbx2StateClass(provider)">{{ mdbx2StateLabel(provider) }}</span></div>
              <p v-if="provider.lastError" class="form-error">{{ provider.lastError }}</p>
              <div class="mdbx2-card-facts" :aria-label="tr('MDBX2 状态摘要')">
                <span><strong>{{ !mdbx2RuntimeFor(provider.id) ? '—' : mdbx2RuntimeFor(provider.id)?.open ? tr('已解锁') : tr('已锁定') }}</strong><small>{{ tr('本机副本') }}</small></span>
                <span><strong>Schema {{ String(provider.config.schemaVersion ?? '—') }}</strong><small>MDBX-2</small></span>
                <span><strong>{{ mdbx2SyncFor(provider.id)?.remoteStreamCount ?? '—' }}</strong><small>{{ tr('远端 stream') }}</small></span>
                <span><strong>{{ mdbx2SyncFor(provider.id)?.blockedStreamCount ?? '—' }}</strong><small>{{ tr('受阻 stream') }}</small></span>
              </div>
              <p v-if="mdbx2SyncFor(provider.id)?.hasLocalChanges" class="supporting">{{ tr('本机存在尚未发布的 Commit 或 state delta。') }}</p>
              <p v-if="queueFor(provider.id)?.pending" class="supporting">{{ tr('同步队列：{0} 项', { 0: queueFor(provider.id)?.pending ?? 0 }) }}</p>
              <div v-if="mdbx2SyncFor(provider.id)?.blockedStreamCount" class="provider-conflict"><strong>{{ tr('远端 stream 已受阻') }}</strong><p>{{ tr('检测到序号缺口、摘要碰撞、缺失父 Commit 或 Blob 未完成。同步不会跳过该位置，也不会静默覆盖。') }}</p></div>
              <div v-for="conflict in conflictsFor(provider.id)" :key="conflict.id" class="provider-conflict"><strong>{{ conflictTitle(conflict) }}</strong><p>{{ tr(conflict.reason) }}</p><small><time :datetime="conflict.detectedAt">{{ new Date(conflict.detectedAt).toLocaleString(locale) }}</time></small><NativeRecoveryActions v-if="conflict.nativeReview" :conflict="conflict" :busy="Boolean(webDavBusy)" @inspect="inspectNativeDraft(conflict)" @resolve="resolveProviderConflict(conflict, $event)" /><div v-else-if="conflict.local || conflict.remote" class="conflict-actions"><m3e-button v-if="conflict.local" variant="tonal" :disabled="Boolean(webDavBusy)" @click="resolveProviderConflict(conflict, 'keep-local')">{{ tr('保留浏览器版本') }}</m3e-button><m3e-button variant="text" :disabled="Boolean(webDavBusy)" @click="resolveProviderConflict(conflict, 'use-remote')">{{ conflict.remote ? tr('采用 MDBX2 版本') : tr('接受远端删除') }}</m3e-button></div></div>
              <p v-if="provider.lastSyncAt || mdbx2SyncFor(provider.id)" class="supporting">{{ provider.lastSyncAt ? tr('上次同步：{0}', { 0: new Date(provider.lastSyncAt).toLocaleString(locale) }) : mdbx2SyncFor(provider.id)?.initialized ? tr('增量同步已注册，尚未执行首次同步。') : tr('尚未发布或注册 WebDAV bootstrap。') }}</p>
              <div class="source-actions">
                <m3e-button v-if="activeSyncProviderId === provider.id" variant="text" @click="cancelProviderSync(provider)"><m3e-icon slot="icon" name="cancel"></m3e-icon>{{ tr('取消同步') }}</m3e-button>
                <m3e-button v-else-if="mdbx2CanSync(provider)" variant="filled" :disabled="Boolean(webDavBusy) || Boolean(mdbx2Busy)" @click="syncProvider(provider)"><m3e-icon slot="icon" name="sync"></m3e-icon>{{ queueFor(provider.id)?.failed ? tr('重试同步') : tr('立即同步') }}</m3e-button>
                <m3e-button v-else variant="filled" :disabled="Boolean(mdbx2Busy)" @click="openMdbx2Dialog(provider)"><m3e-icon slot="icon" :name="mdbx2RuntimeFor(provider.id)?.open ? 'cloud_upload' : 'lock_open'"></m3e-icon>{{ mdbx2RuntimeFor(provider.id)?.open ? tr('配置并发布') : tr('解锁并设置') }}</m3e-button>
                <m3e-button variant="text" :disabled="!mdbx2RuntimeFor(provider.id)?.open || Boolean(mdbx2Busy)" @click="openMdbx2BatchTransfer(provider)"><m3e-icon slot="icon" name="drive_file_move"></m3e-icon>{{ tr('批量传输') }}</m3e-button>
                <m3e-button v-if="mdbx2RuntimeFor(provider.id)?.open" variant="text" :disabled="Boolean(mdbx2Busy)" @click="lockMdbx2(provider)"><m3e-icon slot="icon" name="lock"></m3e-icon>{{ activeMdbx2ProviderId === provider.id && mdbx2Busy === 'lock' ? tr('锁定中…') : tr('锁定') }}</m3e-button>
                <m3e-button v-if="mdbx2RuntimeFor(provider.id)?.open" variant="text" :disabled="Boolean(mdbx2Busy) || Boolean(webDavBusy)" @click="exportMdbx2(provider)"><m3e-icon slot="icon" name="download" />{{ tr('导出 MDBX2 完整备份') }}</m3e-button>
                <m3e-button v-if="mdbx2Busy === 'export' && activeMdbx2ProviderId === provider.id" variant="text" @click="mdbxExportAbort?.abort()">{{ tr('取消导出') }}</m3e-button>
                <m3e-icon-button :aria-label="tr('管理 MDBX2')" @click="openMdbx2Dialog(provider)"><m3e-icon name="settings"></m3e-icon></m3e-icon-button>
                <m3e-icon-button :aria-label="tr('移除 MDBX2')" @click="removeProvider(provider)"><m3e-icon name="delete"></m3e-icon></m3e-icon-button>
              </div>
              <m3e-expansion-panel class="source-note-disclosure">
                <span slot="header" class="source-note-header"><m3e-icon name="info" aria-hidden="true" /><span>{{ tr('备份与同步说明') }}</span></span>
                <p class="source-note-body">{{ tr('含外部附件时导出完整备份 ZIP，可在插件中直接打开。Android 暂不支持直接恢复此 ZIP，请保留完整备份。') }}</p>
              </m3e-expansion-panel>
            </div></m3e-card>
            <m3e-card v-for="provider in webDavProviders" :key="provider.id" variant="filled" class="motion-card source-card" :data-home-provider-id="provider.id" tabindex="-1"><div slot="content" class="stack">
              <div class="source-card-head"><div class="source-title"><M3eIconBadge class="source-icon" :tone="providerTone('webdav')" size="44px" icon-size="22px" aria-hidden="true"><m3e-icon name="folder_copy"></m3e-icon></M3eIconBadge><div><h2>{{ provider.name }}</h2><p>{{ webDavEndpointLabel(provider) }}</p></div></div>
              <span class="state" :class="provider.lastError || conflictsFor(provider.id).length ? 'state-attention' : 'state-healthy'">{{ conflictsFor(provider.id).length ? tr('{0} 个冲突', { 0: conflictsFor(provider.id).length }) : provider.lastError ? tr('需要处理') : provider.lastSyncAt ? tr('已同步') : tr('已连接') }}</span></div>
              <p v-if="provider.lastError" class="form-error">{{ provider.lastError }}</p>
              <p v-if="queueFor(provider.id)" class="supporting">{{ tr('同步队列：{0} 项', { 0: queueFor(provider.id)?.pending ?? 0 }) }}<span v-if="queueFor(provider.id)?.failed">{{ tr('· {0} 项失败 · 已尝试 {1}/5 次', { 0: queueFor(provider.id)?.failed, 1: queueFor(provider.id)?.maxAttempts }) }}</span></p>
              <div v-for="conflict in conflictsFor(provider.id)" :key="conflict.id" class="provider-conflict"><strong>{{ conflictTitle(conflict) }}</strong><p>{{ tr(conflict.reason) }}</p><small><time :datetime="conflict.detectedAt">{{ new Date(conflict.detectedAt).toLocaleString(locale) }}</time></small><NativeRecoveryActions v-if="conflict.nativeReview" :conflict="conflict" :busy="Boolean(webDavBusy)" @inspect="inspectNativeDraft(conflict)" @resolve="resolveProviderConflict(conflict, $event)" /><div v-else-if="conflict.local || conflict.remote" class="conflict-actions"><m3e-button v-if="conflict.local" variant="tonal" :disabled="Boolean(webDavBusy)" @click="resolveProviderConflict(conflict, 'keep-local')">{{ tr('保留浏览器版本') }}</m3e-button><m3e-button variant="text" :disabled="Boolean(webDavBusy)" @click="resolveProviderConflict(conflict, 'use-remote')">{{ conflict.remote ? tr('采用 Android 版本') : tr('接受远端删除') }}</m3e-button></div></div>
              <p v-if="provider.lastSyncAt" class="supporting">{{ tr('上次同步：{0}', { 0: new Date(provider.lastSyncAt).toLocaleString(locale) }) }}</p>
              <div class="source-actions"><m3e-button v-if="activeSyncProviderId === provider.id" variant="text" @click="cancelProviderSync(provider)"><m3e-icon slot="icon" name="cancel"></m3e-icon>{{ tr('取消同步') }}</m3e-button><m3e-button v-else variant="filled" :disabled="Boolean(webDavBusy)" @click="syncProvider(provider)"><m3e-icon slot="icon" name="sync"></m3e-icon>{{ queueFor(provider.id)?.failed ? tr('重试同步') : tr('立即同步') }}</m3e-button><m3e-icon-button :aria-label="tr('编辑 WebDAV')" @click="editWebDav(provider)"><m3e-icon name="edit"></m3e-icon></m3e-icon-button><m3e-icon-button :aria-label="tr('移除 WebDAV')" @click="removeProvider(provider)"><m3e-icon name="delete"></m3e-icon></m3e-icon-button></div>
            </div></m3e-card>
            <m3e-card v-for="provider in keePassProviders" :key="provider.id" variant="filled" class="motion-card source-card" :data-home-provider-id="provider.id" tabindex="-1"><div slot="content" class="stack" :aria-busy="activeKeePassProviderId === provider.id && Boolean(keePassBusy)">
              <div class="source-card-head"><div class="source-title"><M3eIconBadge class="source-icon" :tone="providerTone(provider.config.sourceMode === 'onedrive' ? 'onedrive' : 'keepass')" size="44px" icon-size="22px" aria-hidden="true"><m3e-icon :name="provider.config.sourceMode === 'onedrive' ? 'cloud' : 'key'"></m3e-icon></M3eIconBadge><div><h2>{{ provider.name }}</h2><p>{{ String(provider.config.sourceMode === 'onedrive' ? provider.config.fileName || 'OneDrive KDBX' : isRemoteKeePass(provider) ? provider.config.remotePath || 'WebDAV KDBX' : provider.config.fileName || tr('请选择 .kdbx 文件')) }}</p></div></div>
              <span class="state" :class="keePassStateClass(provider)" aria-live="polite">{{ keePassStateLabel(provider) }}</span></div>

              <template v-if="isRemoteKeePass(provider)">
                <KeePassSourceStatus :status="keePassRemoteStatusFor(provider.id)" />
                <KeePassProjectConflicts :provider="provider" :items="vaultItems" :revision="removalRevision" :disabled="Boolean(webDavBusy) || Boolean(keePassBusy) || !provider.enabled" @completed="handleMdbx2BatchTransferCompleted" />
                <div v-if="keePassRemoteErrorPresentationFor(provider)" class="keepass-remote-error" role="alert">
                  <m3e-icon :name="keePassRemoteErrorPresentationFor(provider)?.icon || 'error'"></m3e-icon>
                  <div><strong>{{ keePassRemoteErrorPresentationFor(provider)?.title }}</strong><p>{{ keePassRemoteErrorPresentationFor(provider)?.message }}</p></div>
                  <m3e-button v-if="keePassRemoteErrorPresentationFor(provider)?.action !== 'none'" variant="tonal" :disabled="Boolean(webDavBusy) || Boolean(keePassBusy)" @click="handleKeePassRecoveryAction(provider, keePassRemoteErrorPresentationFor(provider))">{{ keePassRemoteErrorPresentationFor(provider)?.actionLabel }}</m3e-button>
                </div>
                <div v-if="keePassRemoteStatusFor(provider.id)?.publicationState === 'pending-confirmation'" class="provider-dirty-warning" role="status"><m3e-icon name="pending_actions"></m3e-icon><div><strong>{{ tr('上次结果待确认') }}</strong><p>{{ tr('检测到加密持久操作记录。本机工作副本仍保留，恢复会话或再次同步会复用原操作语义。') }}</p></div></div>
                <div v-else-if="keePassRemoteStatusFor(provider.id)?.publicationState === 'local-changes'" class="provider-dirty-warning" role="status"><m3e-icon name="cloud_upload"></m3e-icon><div><strong>{{ tr('本机工作副本有待上传修改') }}</strong><p>{{ tr('修改已经加密保存，浏览器后台重启不会丢失；同步后其他设备才能读取。') }}</p></div></div>
                <p class="supporting">{{ provider.lastSyncAt ? tr('上次同步：{0}', { 0: new Date(provider.lastSyncAt).toLocaleString(locale) }) : keePassRemoteStatusFor(provider.id)?.updatedAt ? tr('本机副本更新：{0}', { 0: new Date(String(keePassRemoteStatusFor(provider.id)?.updatedAt)).toLocaleString(locale) }) : tr('尚未完成首次同步。') }}</p>
              </template>
              <p v-else-if="provider.lastError" class="form-error">{{ provider.lastError }}</p>

              <details class="source-session-details">
                <summary>{{ tr('数据库信息') }}</summary>
              <div class="provider-session-summary" :class="{ locked: !keePassSessionFor(provider.id) }">
                <template v-if="keePassSessionFor(provider.id)">
                  <span><strong>{{ keePassSessionFor(provider.id)?.itemCount }}</strong><small>{{ tr('项目') }}</small></span>
                  <span><strong>KDBX {{ keePassSessionFor(provider.id)?.versionMajor }}</strong><small>{{ keePassSessionFor(provider.id)?.cipherName || tr('现有加密算法') }}</small></span>
                  <span><strong>{{ keePassProtectionLabel(provider) }}</strong><small>{{ tr('解锁保护') }}</small></span>
                </template>
                <p v-else-if="isRemoteKeePass(provider)"><m3e-icon name="encrypted"></m3e-icon><span>{{ keePassRemoteStatusFor(provider.id)?.sessionState === 'restorable' ? tr('本机加密工作副本可恢复，无需重新下载远端文件。') : tr('请重新连接 WebDAV 文件并验证数据库凭据。') }}</span></p>
                <p v-else><m3e-icon name="lock"></m3e-icon><span>{{ tr('本地文件会话已锁定；需要重新选择文件并解锁。') }}</span></p>
              </div>
              <p class="provider-capability-note"><m3e-icon name="info"></m3e-icon><span>{{ isRemoteKeePass(provider) ? tr('WebDAV 使用本机加密工作副本和精确 ETag 条件写入；并发修改会重组或明确停止，远端文件不会按最后修改时间静默覆盖。') : tr('本机加密副本可在重新解锁后继续编辑；原文件需要导出后自行保存。Twofish KDBX 需先转换为 AES-256。') }}</span></p>
              </details>
              <ul v-if="keePassSessionFor(provider.id)?.warnings.length" class="provider-warning-list" :aria-label="tr('KeePass 兼容性提示')"><li v-for="warning in keePassSessionFor(provider.id)?.warnings" :key="warning">{{ warning }}</li></ul>
              <p v-if="keePassSessionFor(provider.id)?.skipped.length" class="supporting">{{ tr('有 {0} 个本版本无法解析的条目，已保留在 KDBX 中且不会被改写。', { 0: keePassSessionFor(provider.id)?.skipped.length }) }}</p>
              <div v-if="!isRemoteKeePass(provider) && keePassSessionFor(provider.id)?.dirty" class="provider-dirty-warning" role="status"><m3e-icon name="save"></m3e-icon><div><strong>{{ tr('有尚未导出的 KDBX 修改') }}</strong><p>{{ hasLocalKeePassWorkingCopy(provider.config) ? tr('已保存的修改会在本机加密保留。请导出并自行保存原文件；锁定或重启后仍需文件凭据才能继续。') : tr('修改只在内存中。请立即导出并手动覆盖原文件；锁库、关闭浏览器或后台重启都会丢失未导出的文件改动。') }}</p></div></div>
              <div v-for="conflict in conflictsFor(provider.id)" :key="conflict.id" class="provider-conflict"><strong>{{ conflictTitle(conflict) }}</strong><p>{{ tr(conflict.reason) }}</p><small><time :datetime="conflict.detectedAt">{{ new Date(conflict.detectedAt).toLocaleString(locale) }}</time></small><NativeRecoveryActions v-if="conflict.nativeReview" :conflict="conflict" :busy="Boolean(webDavBusy)" @inspect="inspectNativeDraft(conflict)" @resolve="resolveProviderConflict(conflict, $event)" /><div v-else-if="conflict.local || conflict.remote" class="conflict-actions"><m3e-button v-if="conflict.local" variant="tonal" :disabled="Boolean(webDavBusy)" @click="resolveProviderConflict(conflict, 'keep-local')">{{ tr('保留浏览器版本') }}</m3e-button><m3e-button variant="text" :disabled="Boolean(webDavBusy)" @click="resolveProviderConflict(conflict, 'use-remote')">{{ conflict.remote ? tr('采用 KDBX 版本') : tr('接受文件删除') }}</m3e-button></div></div>

              <p v-if="queueFor(provider.id)" class="supporting">{{ tr('同步队列：{0} 项', { 0: queueFor(provider.id)?.pending ?? 0 }) }}<span v-if="queueFor(provider.id)?.recovering">{{ tr('· {0} 项正在恢复远端结果', { 0: queueFor(provider.id)?.recovering }) }}</span><span v-if="queueFor(provider.id)?.failed">{{ tr('· {0} 项失败 · 已尝试 {1}/5 次', { 0: queueFor(provider.id)?.failed, 1: queueFor(provider.id)?.maxAttempts }) }}</span></p>
              <div class="source-actions">
                <m3e-button v-if="activeSyncProviderId === provider.id" variant="text" @click="cancelProviderSync(provider)"><m3e-icon slot="icon" name="cancel"></m3e-icon>{{ tr('取消同步') }}</m3e-button>
                <m3e-button v-else-if="isRemoteKeePass(provider) && keePassRemoteStatusFor(provider.id)?.sessionState === 'restorable'" variant="filled" :disabled="Boolean(keePassBusy) || Boolean(webDavBusy)" @click="restoreKeePassRemoteSession(provider)"><m3e-icon slot="icon" name="restore"></m3e-icon>{{ activeKeePassProviderId === provider.id && keePassBusy === 'restore' ? tr('恢复中…') : tr('恢复本机会话') }}</m3e-button>
                <m3e-button v-else variant="filled" :disabled="!keePassSessionFor(provider.id) || Boolean(keePassBusy) || Boolean(webDavBusy)" @click="syncProvider(provider)"><m3e-icon slot="icon" name="sync"></m3e-icon>{{ queueFor(provider.id)?.failed ? tr('重试同步') : tr('立即同步') }}</m3e-button>
                <m3e-button v-if="keePassSessionFor(provider.id)" variant="text" :disabled="Boolean(keePassBusy)" @click="openKeePassGroups(provider)"><m3e-icon slot="icon" name="folder_managed"></m3e-icon>{{ tr('管理分组') }}</m3e-button>
                <m3e-button variant="text" :disabled="Boolean(keePassBusy)" @click="openMdbx2BatchTransfer(provider)"><m3e-icon slot="icon" name="drive_file_move"></m3e-icon>{{ tr('批量传输') }}</m3e-button>
                <m3e-button v-if="keePassSessionFor(provider.id)" :variant="!isRemoteKeePass(provider) && keePassSessionFor(provider.id)?.dirty ? 'filled' : 'text'" :disabled="Boolean(keePassBusy)" @click="exportKeePass(provider)"><m3e-icon slot="icon" name="download"></m3e-icon>{{ activeKeePassProviderId === provider.id && keePassBusy === 'export' ? tr('导出中…') : isRemoteKeePass(provider) ? tr('导出备份副本') : tr('导出 KDBX') }}</m3e-button>
                <m3e-button v-if="keePassSessionFor(provider.id)" variant="text" :disabled="Boolean(keePassBusy)" @click="lockKeePass(provider)"><m3e-icon slot="icon" name="lock"></m3e-icon>{{ activeKeePassProviderId === provider.id && keePassBusy === 'lock' ? tr('锁定中…') : tr('锁定') }}</m3e-button>
                <m3e-icon-button :aria-label="tr('管理 KeePass')" @click="openKeePassDialog(provider)"><m3e-icon name="settings"></m3e-icon></m3e-icon-button>
                <m3e-icon-button :aria-label="tr('移除 KeePass')" @click="removeProvider(provider)"><m3e-icon name="delete"></m3e-icon></m3e-icon-button>
              </div>
            </div></m3e-card>
            <BitwardenProviderCard
              :data-home-provider-id="provider.id" tabindex="-1"
              v-for="provider in bitwardenProviders"
              :key="provider.id"
              :provider="provider"
              :queue="queueFor(provider.id)"
              :conflicts="conflictsFor(provider.id)"
              :active-sync="activeSyncProviderId === provider.id"
              :busy="Boolean(webDavBusy) || syncingAllBitwarden"
              @sync="syncProvider"
              @cancel="cancelProviderSync"
              @empty-remote="confirmBitwardenEmptyRemote"
              @resolve-conflict="resolveProviderConflict"
              @folders="openBitwardenFolders"
              @transfer="openMdbx2BatchTransfer"
              @collections="openBitwardenCollections"
              @relogin="openBitwarden"
              @logout="logoutBitwarden"
              @remove="removeProvider"
            />
            <m3e-card variant="filled" class="motion-card source-card" data-home-provider-id="local" tabindex="-1"><div slot="content" class="stack"><div class="source-card-head"><div class="source-title"><M3eIconBadge class="source-icon" :tone="providerTone('local')" size="44px" icon-size="22px" aria-hidden="true"><m3e-icon name="database"></m3e-icon></M3eIconBadge><div><h2>{{ tr('Monica 本地库') }}</h2><p>{{ tr('仅保存在此浏览器，内容已加密。') }}</p></div></div><span class="state state-healthy">{{ tr('已连接') }}</span></div><div class="source-actions"><m3e-button variant="tonal" @click="openMdbx2BatchTransfer()"><m3e-icon slot="icon" name="drive_file_move" aria-hidden="true" />{{ tr('批量传输') }}</m3e-button><m3e-button variant="text" :disabled="diagnosticBusy" @click="exportProviderDiagnostics"><m3e-icon slot="icon" name="download" aria-hidden="true"></m3e-icon>{{ diagnosticBusy ? tr('正在导出…') : tr('导出脱敏诊断') }}</m3e-button></div></div></m3e-card>
            </div>
          </section>

          <section class="provider-connection-group" aria-labelledby="provider-connect-title">
            <h2 id="provider-connect-title">{{ tr('添加密码源') }}</h2>
            <GroupedSettingsList class="provider-connect-grid" :aria-label="tr('添加密码源')">
              <button class="settings-nav-entry connect-source connect-source-card" type="button" @click="openMdbx2Dialog()">
                <M3eIconBadge class="settings-nav-icon connect-icon" :tone="providerTone('mdbx2')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="database" /></M3eIconBadge>
                <span class="settings-nav-copy"><strong>{{ tr('连接 MDBX2 保险库') }}</strong><small>{{ tr('直接新建、导入备份或从 WebDAV 加入，无需安装组件') }}</small></span>
                <m3e-icon class="settings-nav-chevron" name="chevron_right" aria-hidden="true" />
              </button>
              <button class="settings-nav-entry connect-source connect-source-card" type="button" @click="newWebDav">
                <M3eIconBadge class="settings-nav-icon connect-icon" :tone="providerTone('webdav')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="folder_copy" /></M3eIconBadge>
                <span class="settings-nav-copy"><strong>{{ tr('连接 Monica Android WebDAV') }}</strong><small>{{ tr('读取并无损写回 Monica_Backups 快照') }}</small></span>
                <m3e-icon class="settings-nav-chevron" name="chevron_right" aria-hidden="true" />
              </button>
              <button class="settings-nav-entry connect-source connect-source-card" type="button" @click="openOneDriveDialog()">
                <M3eIconBadge class="settings-nav-icon connect-icon" :tone="providerTone('onedrive')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="cloud" /></M3eIconBadge>
                <span class="settings-nav-copy"><strong>{{ tr('连接 OneDrive') }}</strong><small>{{ tr('登录 Microsoft 并同步 KDBX 数据库') }}</small></span>
                <m3e-icon class="settings-nav-chevron" name="chevron_right" aria-hidden="true" />
              </button>
              <button class="settings-nav-entry connect-source connect-source-card" type="button" @click="openKeePassDialog()">
                <M3eIconBadge class="settings-nav-icon connect-icon" :tone="providerTone('keepass')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="key" /></M3eIconBadge>
                <span class="settings-nav-copy"><strong>{{ tr('连接 KeePass') }}</strong><small>{{ tr('打开本地 KDBX 或连接 WebDAV 文件') }}</small></span>
                <m3e-icon class="settings-nav-chevron" name="chevron_right" aria-hidden="true" />
              </button>
              <button class="settings-nav-entry connect-source connect-source-card" type="button" @click="openBitwarden()">
                <M3eIconBadge class="settings-nav-icon connect-icon" :tone="providerTone('bitwarden')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="shield" /></M3eIconBadge>
                <span class="settings-nav-copy"><strong>{{ tr('连接 Bitwarden') }}</strong><small>{{ tr('官方 US/EU 或标准自托管服务') }}</small></span>
                <m3e-icon class="settings-nav-chevron" name="chevron_right" aria-hidden="true" />
              </button>
            </GroupedSettingsList>
          </section>
        </section>

        <SettingsNavigation v-else v-model="settingsPage" :entries="settingsEntries" :groups="settingsGroups" :busy="settingsChildBusy || Boolean(securityBusy) || Boolean(windowsHelloBusy && windowsHelloBusy !== 'status')">
          <template #home-general>
            <div class="settings-control"><M3eIconBadge class="settings-control-icon" :tone="settingsEntryTone('language')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="language" /></M3eIconBadge><LanguagePicker :label="tr('界面语言')" /></div>
            <div class="settings-control"><M3eIconBadge class="settings-control-icon" :tone="settingsEntryTone('display-mode')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="palette" /></M3eIconBadge><DisplayModePicker /></div>
          </template>
          <template #home-filling>
            <div class="settings-control"><M3eIconBadge class="settings-control-icon" :tone="settingsEntryTone('auto-sync')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="sync" /></M3eIconBadge><AutomaticSyncSettings /></div>
            <div class="settings-control"><M3eIconBadge class="settings-control-icon" :tone="settingsEntryTone('inline-autofill')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="edit" /></M3eIconBadge><InlineAutofillSettings /></div>
            <div class="settings-control"><M3eIconBadge class="settings-control-icon" :tone="settingsEntryTone('passkey-prf')" size="42px" icon-size="22px" aria-hidden="true"><m3e-icon name="passkey" /></M3eIconBadge><PasskeyPrfSettings /></div>
          </template>
          <template #appearance><AppearancePanel /></template>
          <template #diagnostics><RuntimeDiagnostics /></template>
          <template #updates><ExtensionUpdates /></template>
          <template #wifi-sync>
            <section v-if="firstRunWifi" class="stack" data-first-run-wifi>
              <p>{{ tr('本地密码库已就绪。此引导仅接收，不会自动发送本机项目；可稍后在设置与备份中继续。') }}</p>
              <m3e-button variant="text" @click="finishWifiImport()">{{ tr('稍后处理') }}</m3e-button>
              <m3e-button variant="text" @click="finishWifiImport(true)">{{ tr('导入与导出') }}</m3e-button>
            </section>
            <NearbySyncSettings :receive-only="firstRunWifi" />
          </template>
          <template #transfer><ImportExportSettings :items="vaultItems" :mode="protectionMode" :hello-available="Boolean(windowsHelloStatus?.unlockAvailable)" @imported="refreshItems" @busy="settingsChildBusy = $event" @backup="settingsPage = 'backup'" @mdbx="openMdbx2Dialog(undefined, 'local')" /></template>
          <template #exclusions><AutofillSitePolicyPage @close="settingsPage = 'home'" @saved="refreshAutofillSitePolicy" @busy="settingsChildBusy = $event" /></template>
          <template #protection>
            <ProtectionModeCard
              v-model:current-password="passwordChange.currentPassword"
              v-model:new-password="passwordChange.newPassword"
              v-model:confirmation="passwordChange.confirmation"
              :mode="windowsHelloProtectionMode"
              :min-length="MIN_MASTER_PASSWORD_LENGTH"
              :busy="Boolean(securityBusy)"
              :saving="securityBusy === 'password'"
              :error="securityError"
              @submit="changeMasterPassword"
              @dismiss="securityError = ''"
            />
            <AutoLockSettings @busy="settingsChildBusy = $event" />
            <ClipboardSettings />
            <WindowsHelloCard
              :status="windowsHelloStatus"
              :busy="windowsHelloBusy"
              :error="windowsHelloError"
              @enroll="enrollWindowsHello"
              @revoke="revokeWindowsHello"
              @refresh="refreshWindowsHelloStatus"
            />
          </template>
          <template #backup>
            <section class="settings-content backup-settings-card" aria-labelledby="unified-backup-heading">
              <div class="backup-primary-row">
                <div class="backup-card-copy">
                  <h2 id="unified-backup-heading">{{ tr('统一加密备份') }}</h2>
                </div>
                <div class="backup-entry-actions">
                  <m3e-button variant="filled" type="button" @click="unifiedBackupIntent = 'create'"><m3e-icon slot="icon" name="backup" aria-hidden="true" />{{ tr('创建加密备份') }}</m3e-button>
                  <m3e-button variant="tonal" type="button" @click="unifiedBackupIntent = 'restore'"><m3e-icon slot="icon" name="restore" aria-hidden="true" />{{ tr('从备份恢复') }}</m3e-button>
                </div>
              </div>
              <details class="legacy-backup-options backup-legacy-disclosure">
                <summary><m3e-icon class="backup-disclosure-icon" name="restore_page" aria-hidden="true" /><span>{{ tr('其他备份格式与本机恢复') }}</span><m3e-icon class="backup-disclosure-chevron" name="expand_more" aria-hidden="true" /></summary>
                <div class="backup-legacy-body">
                  <section class="settings-content" aria-labelledby="settings-backup-heading"><h2 id="settings-backup-heading">{{ tr('加密整库备份') }}</h2><p class="supporting">{{ tr('使用独立密码加密备份。') }}</p>
                    <div class="source-actions">
                      <m3e-button variant="tonal" :aria-label="tr('导出加密整库备份')" :disabled="Boolean(securityBusy)" @click="openExportBackupDialog"><m3e-icon slot="icon" name="encrypted" aria-hidden="true"></m3e-icon>{{ securityBusy === 'export' ? tr('正在导出…') : tr('导出备份') }}</m3e-button>
                      <label class="file-action"><m3e-icon name="upload" aria-hidden="true"></m3e-icon><span>{{ tr('选择加密整库备份') }}</span><input type="file" accept="application/json,.json" @change="selectEncryptedBackup" /></label>
                    </div>
                    <template v-if="selectedEncryptedBackup">
                      <p class="supporting">{{ tr('已选择：{0}', { 0: selectedEncryptedBackupName }) }}</p>
                      <SettingsPasswordField v-model="restoreForm.backupPassword" :label="tr('备份密码')" autocomplete="current-password" />
                      <SettingsPasswordField v-model="restoreForm.currentPassword" :label="tr('恢复前的当前主密码')" autocomplete="current-password" :hint="restoreCurrentPasswordHint" />
                      <m3e-button variant="filled" :disabled="Boolean(securityBusy)" @click="restoreEncryptedVault">{{ securityBusy === 'restore' ? tr('正在验证并恢复…') : tr('验证并替换当前密码库') }}</m3e-button>
                    </template><p v-if="securityError" class="form-error" role="alert">{{ securityError }}</p></section>
                  <VaultStoragePanel @export-recovery="exportRecoveryCopy" />
                </div>
              </details>
            </section>
          </template>
        </SettingsNavigation>
        <ListPagination :page="listPagination.page.value" :total="listTotal" target="main-content" @change="listPagination.change" />
        </div>
        <ItemSelectionToolbar v-if="selectionAvailable && selectingItems" :count="selectedItemIds.size" :busy="selectionBusy" :all-on-page="allSelectionPageItems" :inert="mobileNavOpen || hasOpenDialog" @page="selectCurrentPage" @exit="exitItemSelection" @favorite="mutateSelection('favorite')" @unfavorite="mutateSelection('unfavorite')" @transfer="transferSelection" @trash="requestSelectionTrash" />
      </main>
      <m3e-nav-bar v-show="!selectingItems" class="portrait-navigation" mode="compact" :aria-label="tr('主导航')" :inert="mobileNavOpen || hasOpenDialog" :aria-hidden="mobileNavOpen || hasOpenDialog ? true : undefined" @beforeinput.prevent>
        <m3e-nav-item :selected.prop="activeSection === 'passwords'" :aria-label="tr('登录项')" @click="navigate('passwords')"><m3e-icon slot="icon" name="password" /><span class="portrait-navigation-label">{{ tr('登录项') }}</span></m3e-nav-item>
        <m3e-nav-item :selected.prop="activeSection === 'totp'" :aria-label="tr('动态验证码')" @click="navigate('totp')"><m3e-icon slot="icon" name="timer" /><span class="portrait-navigation-label">{{ tr('动态码') }}</span></m3e-nav-item>
        <m3e-nav-item :selected.prop="activeSection === 'wallet'" :aria-label="tr('钱包与身份')" @click="navigate('wallet')"><m3e-icon slot="icon" name="wallet" /><span class="portrait-navigation-label">{{ tr('钱包') }}</span></m3e-nav-item>
        <m3e-nav-item class="portrait-navigation-more" :selected.prop="!['passwords', 'totp', 'wallet'].includes(activeSection)" :aria-label="tr('更多')" aria-controls="primary-navigation" :aria-expanded="mobileNavOpen" @click="openNavigation"><m3e-icon slot="icon" name="menu" /><span class="portrait-navigation-label">{{ tr('更多') }}</span></m3e-nav-item>
      </m3e-nav-bar>
    </div>

    <Transition name="dialog" mode="out-in" :css="lifecycle === 'unlocked'" @after-enter="focusActiveDialog" @after-leave="restoreDialogFocus">
    <m3e-dialog v-if="pendingSelectionTrash" v-material-dialog open class="material-dialog bulk-trash-dialog" :disableClose.prop="selectionBusy" :dismissible="!selectionBusy" :close-label="tr('关闭')" @closed.self="pendingSelectionTrash = undefined">
      <div slot="header" class="embedded-dialog-heading">
        <M3eIconBadge tone="error" size="42px" icon-size="22px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="delete" /></M3eIconBadge>
        <h2>{{ tr('移到回收站') }}</h2>
      </div>
      <div class="bulk-trash-body">
        <p class="bulk-trash-summary">{{ tr('已选择 {0} 个项目，共 {1} 条记录。', {0: pendingSelectionTrash.anchorIds.length, 1: Object.keys(pendingSelectionTrash.expected).length}) }}</p>
        <div class="bulk-trash-notes">
          <p><m3e-icon name="info" aria-hidden="true" /><span>{{ tr('密码项目会包含组内全部密码；其他密码源的删除会进入同步队列。') }}</span></p>
          <p><m3e-icon name="restore_from_trash" aria-hidden="true" /><span>{{ tr('本次只移到回收站，可在回收站中恢复。') }}</span></p>
        </div>
      </div>
      <m3e-button slot="actions" variant="text" :disabled="selectionBusy" autofocus @click="pendingSelectionTrash = undefined">{{ tr('取消') }}</m3e-button>
      <m3e-button slot="actions" variant="filled" class="bulk-trash-confirm" :disabled="selectionBusy" @click="mutateSelection('trash')">{{ tr('确认移到回收站') }}</m3e-button>
    </m3e-dialog>
    <CreateItemDialog v-else-if="createDialogOpen" @cancel="createDialogOpen = false" @select="selectCreateType" />
    <ApiTokenEditor v-else-if="apiTokenEditorOpen" :initial-draft="apiTokenCreateDraft" :inherited-changes="inheritedDraftChanges" @switch-type="switchCredentialCreate" :item="apiTokenEditorItem" :providers="providers" :save-item="saveVaultItem" @cancel="apiTokenEditorOpen = false; apiTokenEditorItem = undefined" />

    <SteamAccountDialog v-else-if="selectedSteamItem" :key="selectedSteamItem.id" :item="selectedSteamItem" @close="steamAccountId = undefined" @details="showSteamItemDetails" />

    <VaultItemDetail v-else-if="nativeReviewDraftItem" :key="'draft:' + nativeReviewDraftItem.id" :item="nativeReviewDraftItem" :items="nativeReviewDraft" :providers="providers" :consume-otp="refuseDraftOtp" draft read-only @close="closeNativeDraft" @open="nativeReviewDraftItem = $event">
      <template #notice><section class="detail-section" data-native-draft><h3>{{ tr('保留草稿（只读）') }}</h3><p>{{ tr('此处显示原草稿，不代表已完整保存。附件请从当前数据库项目查看。') }}</p><div class="conflict-actions"><m3e-button v-for="item in nativeReviewDraft" :key="item.id" variant="text" @click="nativeReviewDraftItem = item">{{ item.title }}</m3e-button></div></section></template>
    </VaultItemDetail>

    <VaultItemDetail v-else-if="vaultDetailItem" :key="vaultDetailItem.id" side-sheet :item="vaultDetailItem" :items="[...vaultItems, ...archivedItems]" :providers="providers" :consume-otp="advanceHotpItem" :delete-history="deletePasswordHistory" @close="vaultDetailItem = undefined" @edit="editFromDetail" @open="openVaultDetail" @detach="requestPasswordDetach" />

    <VaultItemEditor v-else-if="vaultEditorOpen" side-sheet :item="vaultEditorItem" :initial-kind="vaultEditorKind" :initial-wallet-template="vaultEditorTemplate" :providers="providers" :save-item="saveVaultItem" @cancel="vaultEditorOpen = false" />


      <m3e-dialog v-material-dialog v-else-if="editorOpen" open class="material-dialog material-editor-dialog workspace-sheet" :disableClose.prop="credentialSaving" :dismissible="!credentialSaving" :close-label="tr('关闭')" @closing.self="requestLoginClose" @closed.self="editorOpen = false">
<div slot="header" class="editor-dialog-heading editor-dialog-heading--desktop">
  <h2 :id="editingId ? 'editor-title-edit' : 'editor-title-new'">{{ editingId ? tr('编辑{0}', { 0: loginEditorTypeLabel }) : tr('添加{0}', { 0: loginEditorTypeLabel }) }}</h2>
  <div v-if="!removalReview && !removalRequest" class="editor-header-controls">
    <EditorHeaderTypeMenu :value="form.loginType" :options="loginHeaderTypeOptions" :control-label="editingId ? tr('登录方式') : tr('项目类型')" :disabled="credentialSaving" @select="selectLoginHeaderType" />
    <m3e-icon-button class="editor-favorite-btn" :class="{ 'is-favorite': form.favorite }" type="button" toggle :selected.prop="form.favorite" :disabled="credentialSaving" :aria-label="form.favorite ? tr('取消收藏') : tr('收藏并优先显示')" @beforeinput.prevent @click="form.favorite = !form.favorite"><m3e-icon name="favorite" /></m3e-icon-button>
  </div>
</div>
<form id="login-item-form" class="material-editor-form editor-form editor-with-actions" @submit.prevent="submitCredential">
            <div v-if="removalReview || removalRequest" class="project-removal-review" data-removal-review>
              <div class="removal-review-head">
                <M3eIconBadge tone="error" size="40px" icon-size="20px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="delete" /></M3eIconBadge>
                <h3 data-removal-review-title tabindex="-1">{{ tr('确认移除密码') }}</h3>
              </div>
              <ul class="removal-review-list"><li v-for="row in removalSelection" :key="row.passwordId"><m3e-icon name="key" aria-hidden="true" /><span>{{ removalLabel(row) }}</span></li></ul>
              <div class="removal-review-facts">
                <p><strong>{{ tr('保留 {0} 个密码', {0: form.groupMembers.length + 1 - removalSelection.length}) }}</strong></p>
                <p>{{ tr('备注、共享内容与附件会保留。') }}</p>
                <p v-if="providers.some(p => p.id === form.providerId && p.kind === 'bitwarden')">{{ tr('原密码中的 Passkey 会先保留为同一账号下的独立项目，再移除密码。') }}</p>
                <p>{{ tr('保存后会同步到此项目的密码库。') }}</p>
              </div>
              <div v-if="removalRequest" class="removal-review-pending">
                <p role="status">{{ tr('这次保存已提交。重试会核对同一次操作，请勿重复新建移除。') }}</p>
                <m3e-button variant="tonal" type="button" :disabled="credentialSaving" @click="showPendingRemovals">{{ tr('查看待处理操作') }}</m3e-button>
              </div>
            </div>
            <div v-show="!removalReview && !removalRequest" :inert="credentialSaving || removalReview || Boolean(removalRequest)" class="editor-fields login-item-form structured-editor"><LoginEditorFields :form="form" :editing="Boolean(editingId)" :saving="credentialSaving" :owner="editingCredentialSnapshot" :providers="providers" :totp-items="totpItems" :items="vaultItems" :ssh-format-hint="sshBitwardenFormatHint" :native-bitwarden-ssh="nativeBitwardenSshEdit" :qr-data-url="specialQrDataUrl" :qr-error="specialQrError" v-model:barcode-mode="barcodeRenderMode" @apply-raw="applySpecialRaw" @copy-payload="copySpecialPayload" @generate-qr="refreshSpecialQr" @clear-qr="clearSpecialQr" /></div>

          </form>
<footer slot="actions" end><p v-if="formError" class="form-error editor-footer-status" role="alert">{{ formErrorMessage }}</p><m3e-button v-if="removalReview && !removalRequest" variant="text" type="button" :disabled="credentialSaving" @click="setRemovalReview(false)">{{ tr('返回编辑') }}</m3e-button><m3e-button v-else variant="text" type="button" :disabled="credentialSaving" @click="requestLoginClose()">{{ removalRequest ? tr('关闭') : tr('取消') }}</m3e-button><m3e-button data-credential-save form="login-item-form" variant="filled" type="submit" :disabled="credentialSaving">{{ credentialSaving ? tr('正在保存…') : removalRequest ? tr('重试这次保存') : removalReview ? tr('确认移除并保存') : removalSelection.length ? tr('查看移除并保存') : tr('加密保存') }}</m3e-button></footer>
<DiscardChangesDialog v-if="loginClose.pending.value" @continue-editing="loginClose.pending.value = false" @discard="loginClose.discard" />
</m3e-dialog>

    </Transition>

    <Transition name="dialog" :css="lifecycle === 'unlocked'" @after-enter="focusActiveDialog" @after-leave="restoreDialogFocus">
      <div v-if="filterDialogOpen" class="modal-backdrop filter-modal-backdrop" role="presentation" @mousedown.self="filterDialogOpen = false">
        <section class="filter-dialog" role="dialog" aria-modal="true" aria-labelledby="filter-dialog-title">
          <header class="filter-dialog-header">
            <div class="filter-dialog-heading">
              <M3eIconBadge class="dialog-header-badge" tone="primary" size="42px" icon-size="22px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="tune" aria-hidden="true" /></M3eIconBadge>
              <div class="filter-dialog-title-copy">
                <h2 id="filter-dialog-title">{{ tr('筛选密码库') }}</h2>
                <p class="filter-dialog-summary" :title="managerFilterSummary">{{ managerFilterSummary || tr('快捷筛选') }}</p>
              </div>
            </div>
            <m3e-icon-button :aria-label="tr('关闭筛选')" @click="filterDialogOpen = false"><m3e-icon name="close" /></m3e-icon-button>
          </header>
          <div class="filter-dialog-body">
            <section class="filter-section filter-quick-section" aria-labelledby="filter-quick-title">
              <h3 id="filter-quick-title">{{ tr('快捷筛选') }}</h3>
              <div class="filter-chip-row" role="group" :aria-label="tr('快捷筛选条件')">
                <m3e-filter-chip v-for="option in managerQuickFilterOptions" :key="option.key" role="button" variant="elevated" :selected.prop="hasAndroidFilter(option.key)" @beforeinput.prevent @click="toggleAndroidQuickFilter(option.key)">
                  <m3e-icon slot="icon" :name="option.icon" aria-hidden="true" />{{ option.label }}
                </m3e-filter-chip>
              </div>
            </section>
            <section class="filter-section filter-scope-section">
              <div class="filter-scope-fields">
                <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field filter-kind-field">
                  <label slot="label">{{ tr('项目类型') }}</label>
                  <component :is="materialSelectTag" @input="kindFilter = ($event.target as HTMLElement &amp; { value: string }).value === 'all' ? undefined : ($event.target as HTMLElement &amp; { value: string }).value as VaultItemKind">
                    <component :is="materialOptionTag" :selected.prop="!kindFilter" value="all">{{ tr('全部类型') }}</component>
                    <component :is="materialOptionTag" v-for="kind in (['login','api-token','card','identity','billing-address','payment-account','secure-note','totp','passkey'] as VaultItemKind[])" :key="kind" :selected.prop="kindFilter === kind" :value="kind">{{ itemKindLabel(kind) }}</component>
                  </component>
                </m3e-form-field>
                <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field filter-source-field">
                  <label slot="label">{{ tr('当前数据库') }}</label>
                  <component :is="materialSelectTag" @input="databaseSourceFilter = ($event.target as HTMLElement &amp; { value: string }).value">
                    <component :is="materialOptionTag" :selected.prop="databaseSourceFilter === 'all'" value="all">{{ tr('全部数据库') }}</component>
                    <component :is="materialOptionTag" :selected.prop="databaseSourceFilter === 'local'" value="local">{{ tr('Monica 本地库') }}</component>
                    <component :is="materialOptionTag" v-for="source in databaseSources" :key="source.id" :selected.prop="databaseSourceFilter === source.id" :value="source.id">{{ providerDisplayName(source) }}</component>
                  </component>
                </m3e-form-field>
              </div>
            </section>
            <section class="filter-section filter-folders" aria-labelledby="filter-folders-title">
              <h3 id="filter-folders-title">{{ tr('文件夹') }}</h3>
              <FolderScopeList v-model="folderFilter" :folders="databaseFolders" :source-names="sourceNames" :show-source="databaseSourceFilter === 'all'" />
            </section>
          </div>
          <footer>
            <p class="filter-result-count" role="status">{{ tr('{0} 个结果', { 0: listTotal }) }}</p>
            <div class="filter-footer-actions">
              <m3e-button variant="text" :disabled="!hasActiveManagerFilter" @click="clearManagerFilters()">{{ tr('清除筛选') }}</m3e-button>
              <m3e-button variant="filled" @click="filterDialogOpen = false">{{ tr('完成') }}</m3e-button>
            </div>
          </footer>
        </section>
      </div>
    </Transition>
    <PasskeyGuide v-if="passkeyGuideOpen" @close="passkeyGuideOpen = false" @sources="passkeyGuideOpen = false; navigate('providers')" />

    <Mdbx2BatchTransferDialog
      v-if="mdbx2BatchTransferDialogOpen"
      :items="vaultItems"
      :providers="providers"
      :runtime-statuses="mdbx2RuntimeStatuses"
      :initial-target-provider-id="mdbx2BatchTransferTargetProviderId"
      :scope-item-ids="batchTransferScope?.itemIds"
      :initial-selected-ids="batchTransferScope?.preselect ? batchTransferScope.itemIds : undefined"
      :scope-label="batchTransferScope?.label"
      @close="closeMdbx2BatchTransfer"
      @completed="handleMdbx2BatchTransferCompleted"
      @notice="showNotice"
    />

    <Mdbx2SourceDialog
      v-if="mdbx2DialogOpen"
      :provider="editingMdbx2Provider"
      :initial-mode="mdbx2DialogMode"
      :host-status="mdbx2HostStatus"
      :runtime-status="editingMdbx2Id ? mdbx2RuntimeFor(editingMdbx2Id) : undefined"
      :sync-status="editingMdbx2Id ? mdbx2SyncFor(editingMdbx2Id) : undefined"
      @close="closeMdbx2Dialog"
      @changed="handleMdbx2Changed"
      @notice="showNotice"
      @host-status="mdbx2HostStatus = $event"
    />

    <ProviderAttachmentsDialog
      v-if="attachmentDialogOpen && attachmentDialogItem"
      :key="`${attachmentDialogItem.id}:${attachmentDialogProviders.map((provider) => provider.id).join(',')}`"
      :item="attachmentDialogItem"
      :providers="attachmentDialogProviders"
      @close="closeAttachmentDialog"
      @notice="showNotice"
    />

    <KeePassHistoryDialog
      v-if="keePassHistoryItem"
      :key="`${keePassHistoryItem.id}:${keePassHistoryProviders.map((provider) => provider.id).join(',')}`"
      :item="keePassHistoryItem"
      :providers="keePassHistoryProviders"
      @close="closeKeePassHistory"
      @changed="handleKeePassHistoryChanged"
      @notice="showNotice"
    />

    <KeePassGroupsDialog
      v-if="keePassGroupsProvider"
      :key="keePassGroupsProvider.id"
      :provider="keePassGroupsProvider"
      @close="closeKeePassGroups"
      @changed="handleKeePassGroupsChanged"
      @notice="showNotice"
    />

    <BitwardenFoldersDialog
      v-if="bitwardenFoldersProvider"
      :key="bitwardenFoldersProvider.id"
      :provider="bitwardenFoldersProvider"
      :items="vaultItems"
      @close="closeBitwardenFolders"
      @changed="handleBitwardenFoldersChanged"
      @notice="showNotice"
    />

    <BitwardenCollectionsDialog
      v-if="bitwardenCollectionsProvider"
      :key="bitwardenCollectionsProvider.id"
      :provider="bitwardenCollectionsProvider"
      :items="vaultItems"
      @close="closeBitwardenCollections"
      @changed="handleBitwardenFoldersChanged"
      @notice="showNotice"
    />

    <div v-if="webDavDialogOpen" class="modal-backdrop" role="presentation" @mousedown.self="closeWebDavDialog"><section class="editor-dialog provider-dialog embedded-provider-dialog" role="dialog" aria-modal="true" aria-labelledby="webdav-dialog-title"><header class="embedded-provider-header"><div class="embedded-provider-heading"><M3eIconBadge :tone="providerTone('webdav')" size="44px" icon-size="22px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="folder_copy" /></M3eIconBadge><div class="embedded-provider-title-copy"><h2 id="webdav-dialog-title">{{ editingWebDavId ? tr('编辑 WebDAV') : tr('连接 Monica Android WebDAV') }}</h2><p>{{ tr('读取并无损写回 Android 的 Monica_Backups 快照。') }}</p></div></div><m3e-icon-button :aria-label="tr('关闭 WebDAV 设置')" @click="closeWebDavDialog"><m3e-icon name="close"></m3e-icon></m3e-icon-button></header>
      <form class="provider-form embedded-provider-form" @submit.prevent="saveWebDav">
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field field-wide"><label slot="label">{{ tr('显示名称') }}</label><input v-model="webDavForm.name" autocomplete="off" placeholder="Monica Android WebDAV" /></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="never" class="field field-wide"><label slot="label">{{ tr('WebDAV 地址 *') }}</label><input v-model="webDavForm.baseUrl" type="url" autocomplete="url" placeholder="https://cloud.example.com/remote.php/dav/files/user" required /><small slot="hint">{{ tr('可以填写服务器根路径，也可以直接填写 Monica_Backups 路径。') }}</small></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('用户名') }}</label><input v-model="webDavForm.username" autocomplete="username" /></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('WebDAV 密码') }}</label><input v-model="webDavForm.password" type="password" autocomplete="current-password" :placeholder="webDavForm.passwordConfigured ? tr('已加密保存；留空保持不变') : ''" /></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="never" class="field field-wide"><label slot="label">{{ tr('Android 备份加密密码（可选）') }}</label><input v-model="webDavForm.backupPassword" type="password" autocomplete="new-password" :placeholder="webDavForm.backupPasswordConfigured ? tr('已加密保存；留空保持不变') : tr('留空使用普通 ZIP')" /><small slot="hint">{{ tr('留空时读写普通 ZIP；填写任意长度密码后，后续快照使用 MONICA_ENC_V1。导入加密快照时需要填写对应密码。') }}</small></m3e-form-field>
        <label v-choice-label class="favorite-row field-wide embedded-default-toggle"><m3e-checkbox :checked.prop="webDavForm.isDefaultSaveTarget" @input="webDavForm.isDefaultSaveTarget = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span>{{ tr('设为新项目的默认保存目标') }}</span></label>
        <p v-if="webDavError" class="form-error field-wide" role="alert">{{ webDavError }}</p>
        <footer class="provider-actions field-wide"><m3e-button variant="text" type="button" @click="closeWebDavDialog">{{ tr('取消') }}</m3e-button><m3e-button variant="tonal" type="button" :disabled="Boolean(webDavBusy)" @click="testWebDav">{{ webDavBusy === 'test' ? tr('测试中…') : tr('测试连接') }}</m3e-button><m3e-button variant="filled" type="submit" :disabled="Boolean(webDavBusy)">{{ webDavBusy === 'save' ? tr('保存中…') : tr('加密保存') }}</m3e-button></footer>
      </form>
    </section></div>

    <OneDriveKeePassDialog v-if="oneDriveDialogOpen" :provider="editingOneDriveProvider" @close="oneDriveDialogOpen = false; editingOneDriveProvider = undefined" @connected="connectedOneDrive" @changed="refreshProviders" />
    <div v-if="keePassDialogOpen" class="modal-backdrop" role="presentation" @mousedown.self="closeKeePassDialog"><section class="editor-dialog provider-dialog keepass-provider-dialog embedded-provider-dialog" role="dialog" aria-modal="true" aria-labelledby="keepass-dialog-title"><header class="embedded-provider-header"><div class="embedded-provider-heading"><M3eIconBadge :tone="providerTone('keepass')" size="44px" icon-size="22px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="key" /></M3eIconBadge><div class="embedded-provider-title-copy"><h2 id="keepass-dialog-title">{{ keePassDialogTitle }}</h2><p>{{ keePassForm.sourceMode === 'webdav' ? tr('WebDAV 与 KDBX 凭据会加密保存在 Monica 密码库中，本机工作副本仅保存 KDBX 密文。') : tr('本地文件密码和密钥文件仅用于当前后台会话。') }}</p></div></div><m3e-icon-button :aria-label="tr('关闭 KeePass 设置')" :disabled="keePassBusy === 'open'" @click="closeKeePassDialog"><m3e-icon name="close"></m3e-icon></m3e-icon-button></header>
      <form class="provider-form embedded-provider-form" @submit.prevent="connectKeePass">
        <fieldset v-if="!editingKeePassId" class="login-type-picker keepass-source-picker field-wide"><legend>{{ tr('来源') }}</legend><m3e-radio-group class="login-type-segments keepass-source-segments" :aria-label="tr('来源')"><label v-choice-label><m3e-radio :checked.prop="keePassForm.sourceMode === 'local-file'" @input="keePassForm.sourceMode = 'local-file'"   value="local-file" @change="keePassError = ''; keePassDialogNotice = ''" /><span>{{ tr('本地文件') }}</span></label><label v-choice-label><m3e-radio :checked.prop="keePassForm.sourceMode === 'webdav'" @input="keePassForm.sourceMode = 'webdav'"   value="webdav" @change="keePassError = ''; keePassDialogNotice = ''" /><span>{{ tr('WebDAV 文件') }}</span></label></m3e-radio-group></fieldset>
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('显示名称') }}</label><input v-model="keePassForm.name" autofocus autocomplete="off" placeholder="KeePass" /></m3e-form-field>
        <div class="field keepass-protection-card"><span>{{ tr('当前保护方式') }}</span><div class="protection-preview" aria-live="polite"><m3e-icon :name="keePassKeyFile || keePassForm.keyFileConfigured ? 'key' : 'password'"></m3e-icon><strong>{{ keePassProtectionPreview }}</strong></div><small>{{ tr('密码允许留空；数据库必须与密码和密钥文件组合匹配。') }}</small></div>

        <template v-if="keePassForm.sourceMode === 'local-file'">
          <div class="field field-wide"><span>{{ tr('KeePass 数据库文件 *') }}</span><label class="file-action provider-file-action"><m3e-icon name="folder_open"></m3e-icon><span>{{ keePassDatabaseFile?.name || (keePassForm.currentFileName ? tr('重新选择 ') + keePassForm.currentFileName : tr('选择 .kdbx 文件')) }}</span><input ref="keePassFileInput" type="file" accept=".kdbx,application/octet-stream" :aria-label="tr('KeePass 数据库文件')" @change="selectKeePassDatabase" /></label><small>{{ tr('重启后重新选择原文件或最近导出的文件，可解锁本机保留的修改。') }}</small></div>
        </template>
        <template v-else>
          <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('WebDAV 地址') }}</label><input v-model="keePassForm.baseUrl" autocomplete="off" placeholder="https://dav.example.com/files" /></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('用户名') }}</label><input v-model="keePassForm.username" autocomplete="username" /></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('WebDAV 密码') }}</label><input v-model="keePassForm.webDavPassword" type="password" autocomplete="current-password" :placeholder="keePassForm.webDavPasswordConfigured ? tr('已加密保存；留空保持不变') : ''" /></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('远端 .kdbx 位置') }}</label><input v-model="keePassForm.remotePath" autocomplete="off" placeholder="vaults/main.kdbx" /></m3e-form-field>
        </template>

        <div class="field field-wide"><span>{{ tr('密钥文件（可选）') }}</span><label class="file-action provider-file-action secondary"><m3e-icon name="key"></m3e-icon><span>{{ keePassKeyFile?.name || (keePassForm.sourceMode === 'webdav' && keePassForm.keyFileConfigured ? tr('已加密保存；选择新文件可替换') : tr('选择 .key / .keyx / XML / 二进制密钥文件')) }}</span><input ref="keePassKeyFileInput" type="file" :aria-label="tr('密钥文件（可选）')" @change="selectKeePassKeyFile" /></label></div>
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field field-wide"><label slot="label">{{ tr('数据库密码（可留空）') }}</label><input v-model="keePassForm.password" :type="revealKeePassPassword ? 'text' : 'password'" autocomplete="current-password" :placeholder="keePassForm.sourceMode === 'webdav' && keePassForm.databaseCredentialStored ? tr('已加密保存；留空保持不变') : ''" /><m3e-button slot="suffix" variant="text" type="button" @click="revealKeePassPassword = !revealKeePassPassword">{{ revealKeePassPassword ? tr('隐藏') : tr('显示') }}</m3e-button></m3e-form-field>
        <label v-choice-label class="favorite-row field-wide embedded-default-toggle"><m3e-checkbox :checked.prop="keePassForm.isDefaultSaveTarget" @input="keePassForm.isDefaultSaveTarget = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span>{{ tr('设为新项目的默认保存目标') }}</span></label>
        <m3e-expansion-panel class="source-note-disclosure field-wide" :aria-label="tr('KeePass 浏览器能力边界')">
          <span slot="header" class="source-note-header"><m3e-icon name="info" aria-hidden="true" /><span>{{ tr('兼容性与存储说明') }}</span></span>
          <div class="source-note-body">
            <p>{{ keePassForm.sourceMode === 'webdav' ? tr('远端写入使用精确 ETag；字段或结构冲突会停止覆盖，并保留本机加密工作副本。') : tr('已保存的修改会在本机加密保留。解锁仍需数据库密码或密钥文件，完成后请导出并保存 KDBX。') }}</p>
            <p>{{ tr('兼容 KeePass XML v1/v2、32 字节二进制、64 位十六进制文本及任意文件哈希模式。') }} {{ tr('长度不受限制；编辑远端来源时留空沿用现有加密凭据。') }}</p>
          </div>
        </m3e-expansion-panel>
        <p v-if="keePassDialogNotice" class="keepass-dialog-notice field-wide" role="status" aria-live="polite"><m3e-icon name="check_circle"></m3e-icon><span>{{ keePassDialogNotice }}</span></p>
        <p v-if="keePassError" class="form-error field-wide" role="alert">{{ keePassError }}</p>
        <footer class="provider-actions field-wide"><m3e-button variant="text" type="button" :disabled="keePassBusy === 'open'" @click="closeKeePassDialog">{{ tr('取消') }}</m3e-button><m3e-button v-if="keePassForm.sourceMode === 'webdav'" variant="tonal" type="button" :disabled="Boolean(keePassBusy)" @click="testKeePassWebDav">{{ keePassBusy === 'test' ? tr('测试中…') : tr('测试连接') }}</m3e-button><m3e-button variant="filled" type="submit" :disabled="Boolean(keePassBusy)">{{ keePassBusy === 'open' ? tr('正在验证并解锁…') : keePassForm.sourceMode === 'webdav' ? editingKeePassId ? tr('保存并重新连接') : tr('连接并解锁') : editingKeePassId ? tr('重新选择并解锁') : tr('解锁并连接') }}</m3e-button></footer>
      </form>
    </section></div>



    <div v-if="bitwardenDialogOpen" class="modal-backdrop" role="presentation" @mousedown.self="closeBitwardenDialog"><section class="editor-dialog provider-dialog embedded-provider-dialog" role="dialog" aria-modal="true" aria-labelledby="bitwarden-dialog-title"><header class="embedded-provider-header"><div class="embedded-provider-heading"><M3eIconBadge :tone="providerTone('bitwarden')" size="44px" icon-size="22px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="shield" /></M3eIconBadge><div class="embedded-provider-title-copy"><h2 id="bitwarden-dialog-title">{{ editingBitwardenId ? tr('重新登录 Bitwarden') : tr('连接 Bitwarden') }}</h2><p>{{ tr('主密码只用于本次登录和密钥派生，不会保存。') }}</p></div></div><m3e-icon-button :aria-label="tr('关闭')" @click="closeBitwardenDialog"><m3e-icon name="close"></m3e-icon></m3e-icon-button></header><form class="provider-form embedded-provider-form embedded-bitwarden-form" @submit.prevent="connectBitwarden">
      <div class="embedded-bw-row">
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('显示名称') }}</label><input v-model="bitwardenForm.name" autocomplete="off" /></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('服务区域') }}</label><component :is="materialSelectTag" id="bitwarden-server-region" :disabled="bitwardenBusy" @input="selectBitwardenServerRegion(($event.target as HTMLElement &amp; { value: string }).value)"><component :is="materialOptionTag" value="us" :selected.prop="bitwardenServerRegion === 'us'">{{ tr('美国（bitwarden.com）') }}</component><component :is="materialOptionTag" value="eu" :selected.prop="bitwardenServerRegion === 'eu'">{{ tr('欧洲（bitwarden.eu）') }}</component><component :is="materialOptionTag" value="custom" :selected.prop="bitwardenServerRegion === 'custom'">{{ tr('自托管') }}</component></component></m3e-form-field>
      </div>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="never" class="field"><label slot="label">{{ tr('服务器地址 *') }}</label><input v-model="bitwardenForm.vaultUrl" type="url" autocomplete="url" required :disabled="bitwardenBusy" /><small slot="hint">{{ tr('自托管请填写 Vault 根地址，例如 https://vault.example.com。') }}</small></m3e-form-field>
      <div class="embedded-bw-row">
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('邮箱 *') }}</label><input v-model="bitwardenForm.email" type="email" autocomplete="username" required :disabled="bitwardenBusy" /></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('主密码 *') }}</label><input v-model="bitwardenForm.masterPassword" type="password" autocomplete="current-password" required /></m3e-form-field>
      </div>
      <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="never" v-if="bitwardenDeviceVerificationRequired" class="field"><label slot="label">{{ tr('新设备验证码 *') }}</label><input v-model="bitwardenForm.newDeviceOtp" inputmode="numeric" autocomplete="one-time-code" required autofocus /><small slot="hint">{{ tr('Bitwarden 已向账号邮箱发送新设备验证码，验证后即可连接。') }}</small></m3e-form-field>
      <div v-else-if="bitwardenTwoFactorProviders.length" class="embedded-bw-2fa"><m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('两步验证方式') }}</label><component :is="materialSelectTag" @input="bitwardenForm.twoFactorProvider = Number(($event.target as HTMLElement &amp; { value: string }).value)" ><component :is="materialOptionTag" :selected.prop="String(bitwardenForm.twoFactorProvider ?? '') === String(provider)" v-for="provider in bitwardenTwoFactorProviders" :key="provider" :value="provider">{{ twoFactorName(provider) }}</component></component></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-required-marker v-if="![2, 4, 5].includes(bitwardenForm.twoFactorProvider)" class="field"><label slot="label">{{ tr('验证码 *') }}</label><input v-model="bitwardenForm.twoFactorCode" autocomplete="one-time-code" required autofocus /></m3e-form-field><div v-else class="boundary-row"><m3e-icon name="key"></m3e-icon><span>{{ tr('点击连接后会打开 Bitwarden 安全验证页面，验证结果只在后台转交给登录接口。') }}</span></div><m3e-button v-if="bitwardenForm.twoFactorProvider === 1" variant="tonal" type="button" :disabled="bitwardenBusy" @click="sendBitwardenEmailCode">{{ tr('发送邮箱验证码') }}</m3e-button><label v-choice-label class="favorite-row"><m3e-checkbox :checked.prop="bitwardenForm.rememberTwoFactor" @input="bitwardenForm.rememberTwoFactor = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span>{{ tr('让 Bitwarden 记住此设备') }}</span></label></div>
       <label v-choice-label class="favorite-row embedded-default-toggle"><m3e-checkbox :checked.prop="bitwardenForm.isDefaultSaveTarget" @input="bitwardenForm.isDefaultSaveTarget = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span>{{ tr('设为新项目的默认保存目标') }}</span></label>
      <m3e-expansion-panel class="source-note-disclosure" :open.prop="Boolean(bitwardenForm.ssoOrganizationIdentifier.trim())">
        <span slot="header" class="source-note-header"><m3e-icon name="tune" aria-hidden="true" /><span>{{ tr('企业 SSO 与说明') }}</span></span>
        <div class="source-note-body">
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('组织 SSO 标识（可选）') }}</label><input v-model="bitwardenForm.ssoOrganizationIdentifier" autocomplete="off" :placeholder="tr('仅企业 SSO 账户填写')" /></m3e-form-field>
          <p>{{ tr('支持个人与组织共享 Cipher；缺失组织密钥的项目会保留本地缓存并给出提示。') }}</p>
        </div>
      </m3e-expansion-panel>
      <p v-if="bitwardenError" class="form-error" role="alert">{{ bitwardenError }}</p>
      <footer class="provider-actions"><m3e-button variant="text" type="button" @click="closeBitwardenDialog">{{ tr('取消') }}</m3e-button><m3e-button variant="filled" type="submit" :disabled="bitwardenBusy">{{ bitwardenBusy ? tr('连接中…') : bitwardenDeviceVerificationRequired ? tr('验证新设备并连接') : bitwardenTwoFactorProviders.length ? tr('验证并连接') : bitwardenForm.ssoOrganizationIdentifier.trim() ? tr('打开 SSO 并连接') : tr('登录并连接') }}</m3e-button></footer>
    </form></section></div>

    <PasswordProjectRestoreDialog v-if="restoringProject" :items="restoringProject.items" :anchor-item-id="restoringProject.anchorItemId" :source-name="restoringProject.sourceName" :keepass-project="restoringProject.keepassProject" @close="restoringProject = undefined" @completed="projectRestoreCompleted" @changed="refreshItems" @pending="showPendingRestores" />

    <M3eConfirmationDialog
      v-if="confirmationDialog"
      :title="confirmationDialog.title"
      :message="confirmationDialog.message"
      :context="confirmationDialog.context"
      :confirm-label="confirmationDialog.confirmLabel"
      :tone="confirmationDialog.tone"
      :busy="confirmationBusy"
      :error="confirmationError"
      @close="closeConfirmationDialog"
      @confirm="submitConfirmationAction"
    />

    <UnifiedBackupDialog v-if="unifiedBackupIntent" :intent="unifiedBackupIntent" :mode="protectionMode" :hello-available="Boolean(windowsHelloStatus?.unlockAvailable)" :initialized="lifecycle === 'unlocked'" @close="unifiedBackupIntent = undefined" @enter-vault="unifiedBackupIntent = undefined; navigate('vault')" @restored="finishFirstRunMdbx([], protectionMode === 'device-key' ? 'device-key' : 'master-password')" />
    <AuthenticatedExportDialog v-if="exportBackupDialogOpen && lifecycle === 'unlocked'" :format="exportFormat" :mode="protectionMode" :hello-available="Boolean(windowsHelloStatus?.unlockAvailable)" :count="vaultItems.length" :recovery-id="exportRecoveryId" @close="closeExportBackupDialog" @exported="finishAuthenticatedExport" />
    <VaultItemContextMenu
      :open="Boolean(contextMenu)"
      :x="contextMenu?.x ?? 0"
      :y="contextMenu?.y ?? 0"
      :title="contextMenu?.item.title ?? ''"
      :subtitle="contextMenuSubtitle"
      :actions="contextMenuActions"
      @close="closeItemContextMenu"
    />
  </m3e-theme>
</template>

<style scoped>
.embedded-provider-dialog {
  width: min(640px, 100%);
}
.embedded-provider-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.embedded-provider-heading {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  min-width: 0;
  flex: 1 1 auto;
}
.embedded-provider-title-copy {
  min-width: 0;
}
.embedded-provider-title-copy h2 {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.3;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}
.embedded-provider-title-copy p {
  margin: 4px 0 0;
  font-size: 0.84375rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}
.embedded-default-toggle {
  padding: 8px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
}
.keepass-protection-card {
  padding: 10px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
}
.embedded-bitwarden-form {
  display: grid;
  gap: 14px;
}
.embedded-bw-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  gap: 12px;
  min-width: 0;
}
.embedded-bw-2fa {
  display: grid;
  gap: 12px;
  padding: 14px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
}
.embedded-dialog-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.embedded-dialog-heading h2 {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.3;
}
.bulk-trash-body {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.bulk-trash-summary {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--md-sys-color-on-surface, var(--app-text));
}
.bulk-trash-notes {
  display: grid;
  gap: 3px;
}
.bulk-trash-notes p {
  margin: 0;
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 6px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: 0.84375rem;
  line-height: 1.45;
}
.bulk-trash-notes p:first-child {
  border-start-start-radius: 16px;
  border-start-end-radius: 16px;
}
.bulk-trash-notes p:last-child {
  border-end-start-radius: 16px;
  border-end-end-radius: 16px;
}
.bulk-trash-notes m3e-icon {
  --m3e-icon-size: 18px;
  margin-top: 1px;
  color: var(--md-sys-color-primary, var(--app-primary));
}
.bulk-trash-confirm {
  --m3e-filled-button-container-color: var(--md-sys-color-error, #ba1a1a);
  --m3e-filled-button-label-text-color: var(--md-sys-color-on-error, #ffffff);
}
.project-removal-review {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.removal-review-head {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.removal-review-head h3 {
  margin: 0;
  font-size: 1.0625rem;
  line-height: 1.3;
}
.removal-review-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 3px;
}
.removal-review-list li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 6px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-weight: 500;
  overflow-wrap: anywhere;
}
.removal-review-list li:first-child {
  border-start-start-radius: 16px;
  border-start-end-radius: 16px;
}
.removal-review-list li:last-child {
  border-end-start-radius: 16px;
  border-end-end-radius: 16px;
}
.removal-review-list m3e-icon {
  --m3e-icon-size: 18px;
  flex: 0 0 auto;
}
.removal-review-facts {
  display: grid;
  gap: 6px;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
  font-size: 0.84375rem;
  line-height: 1.5;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.removal-review-facts p {
  margin: 0;
  overflow-wrap: anywhere;
}
.removal-review-facts strong {
  color: var(--md-sys-color-on-surface, var(--app-text));
}
.removal-review-pending {
  display: grid;
  gap: 10px;
  justify-items: start;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-tertiary-container, var(--app-surface-2));
  color: var(--md-sys-color-on-tertiary-container, var(--app-text));
  font-size: 0.84375rem;
}
.removal-review-pending p {
  margin: 0;
}
.legacy-backup-card {
  padding: 10px 14px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
}
.legacy-backup-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  min-height: 40px;
  font-weight: 600;
  font-size: 0.875rem;
}
.legacy-backup-summary m3e-icon {
  --m3e-icon-size: 18px;
  color: var(--md-sys-color-primary, var(--app-primary));
}
.legacy-backup-inner {
  display: grid;
  gap: 12px;
  padding-top: 10px;
}
.legacy-backup-picked {
  margin: 0;
  font-weight: 500;
}
</style>
