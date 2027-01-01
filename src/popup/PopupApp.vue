<script setup lang="ts">
import { writeSecretClipboard } from '../lib/secret-clipboard';
import { materialSelectTag, materialOptionTag } from "../lib/material-controls";
import { tr } from '../i18n';
import { createLoginSummaryMatcher } from '../autofill/login-search';

import "@m3e/web/theme";
import "@m3e/web/button";
import "@m3e/web/icon";
import "@m3e/web/icon-button";
import ListPagination from "../components/ListPagination.vue";
import CapsLockHint from "../components/CapsLockHint.vue";
import PopupLoginRow from "./PopupLoginRow.vue";
import { openVaultSidePanel } from "./side-panel";
import { firefoxSidebar } from '../runtime/browser-platform';
import WebsiteIcon from "../components/WebsiteIcon.vue";
import { websiteIconCache } from "../lib/website-icon-cache";
import { useListPagination } from "../lib/list-pagination";
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { connectLiveVault } from "../runtime/live-vault";
import { normalizeHost } from "../core/matching";
import { activeScheme, themeColor, themeVariant } from "../lib/theme";
import { useMaterialThemePreferences } from "../lib/material-theme";
import M3eIconBadge from "../components/M3eIconBadge.vue";
import { vaultItemTone, type IconTone } from "../lib/m3e-icon-tones";
import { ExtensionRuntimeError, vaultClient } from "../runtime/client";
import type { LoginMatchSummary, PasskeyMatchSummary, VaultWindowsHelloUnlockState, WalletFillKind, WalletMatchSummary } from "../runtime/messages";
import type { VaultLifecycleStatus } from "../security/secure-vault-service";
import type { AutofillFieldContext } from "../content/field-signature";
import { isVerificationDocument } from "../content/verification-widget";

interface PageScan {
  ok: boolean;
  url: string;
  origin: string;
  host: string;
  title: string;
  hasUsernameField: boolean;
  hasPasswordField: boolean;
  hasTotpField: boolean;
  walletKinds: WalletFillKind[];
  hasFocusedLoginField: boolean;
  frameId: number;
  documentId: string;
  currentField?: AutofillFieldContext;
}

const loading = ref(true);
const matchesLoading = ref(false);
const unlocking = ref(false);
const helloUnlocking = ref(false);
const helloState = shallowRef<VaultWindowsHelloUnlockState | null>(null);
const fillingId = ref<string | null>(null);
const status = ref("");
const supplementError = ref('');
const loginPageError = ref('');
const error = ref("");
const runtimeReloadRequired = ref(false);
const recoveryRequired = ref(false);
const masterPassword = ref("");
const showMasterPassword = ref(false);
const showUnlockHelp = ref(false);
const showLockedMatchesHelp = ref(false);
const showPasskeyHelp = ref(false);
const lifecycle = ref<VaultLifecycleStatus>("locked");
const tabId = ref<number | null>(null);
const windowId = ref<number | null>(null);
const sidePanelAvailable = typeof chrome.sidePanel?.open === "function" || Boolean(firefoxSidebar());
const tabUrl = ref("");
const tabTitle = ref("");
const scans = shallowRef<PageScan[]>([]);
const selectedFrameId = ref(0);
const matches = shallowRef<LoginMatchSummary[]>([]);
const passkeys = shallowRef<PasskeyMatchSummary[]>([]);
const walletItems = shallowRef<WalletMatchSummary[]>([]);
const allLogins = shallowRef<LoginMatchSummary[]>([]);
const loginTotal = ref(0);
const loginPage = ref(1);
const loginQueryLoading = ref(false);
const search = ref("");
const otherLoginsOpen = ref(false);
const pageUnsupported = ref(false);
const currentFieldBlocked = ref(false);
const canBrowseOthers = computed(() => !currentFieldBlocked.value && lifecycle.value === 'unlocked');
const needsLoginPage = computed(() => canBrowseOthers.value &&
  (!matches.value.length || Boolean(search.value.trim()) || otherLoginsOpen.value));
const fieldPolicyBusy = ref(false);
let initializeRevision = 0;
let matchRevision = 0;
let helloRevision = 0;
let helloPollTimer: ReturnType<typeof setTimeout> | undefined;
let loginQueryRevision = 0;
let loginQueryTimer: ReturnType<typeof setTimeout> | undefined;
let liveVault: ReturnType<typeof connectLiveVault> | undefined;

useMaterialThemePreferences();

watch(masterPassword, (next) => {
  if (!next) showMasterPassword.value = false;
});

const scan = computed(() => scans.value.find((candidate) => candidate.frameId === selectedFrameId.value) || scans.value[0] || null);
const fillTargets = computed(() => scans.value.filter((candidate) => candidate.hasUsernameField || candidate.hasPasswordField || candidate.hasTotpField || candidate.walletKinds.length));
const normalizedSiteHost = computed(() => normalizeHost(scan.value?.url || tabUrl.value));
const fillPageAllowed = computed(() => isSensitivePageAllowed(scan.value?.url || tabUrl.value));
const canFill = computed(() => !pageUnsupported.value && fillPageAllowed.value && !currentFieldBlocked.value && Boolean(scan.value));
const readyPasskeys = computed(() => passkeys.value.filter((item) => item.availability === "ready"));
const helloDirectUnlock = computed(() => Boolean(helloState.value?.unlockAvailable || helloState.value?.pending));
const helloBusy = computed(() => helloUnlocking.value || Boolean(helloState.value?.pending));
const capabilityLabel = computed(() => lifecycle.value === "locked" && matches.value.length ? tr('免解锁填写') : matches.value.length || walletItems.value.length ? tr('可选择填充') : readyPasskeys.value.length ? tr('Passkey 已保存') : "");

// Smart deduplicated site heading & subheading so browser/blank pages never repeat "当前页面 / 当前页面".
const siteHeading = computed(() => {
  if (normalizedSiteHost.value) return normalizedSiteHost.value;
  const trimmedTitle = tabTitle.value.trim();
  if (trimmedTitle && trimmedTitle !== tr('当前页面')) return trimmedTitle;
  return tr('当前页面');
});

const siteSubheading = computed(() => {
  if (loading.value) return tr('正在读取当前页面');
  if (scan.value?.frameId) {
    const frameTitle = (scan.value.title || tabTitle.value || "").trim();
    const kind = scan.value.hasPasswordField || scan.value.hasTotpField ? tr('嵌入登录框') : tr('嵌入填充框');
    return frameTitle && frameTitle !== siteHeading.value ? `${kind} · ${frameTitle}` : kind;
  }
  if (pageUnsupported.value) return tr('暂不可自动填充');
  if (!fillPageAllowed.value) return tr('非 HTTPS 页面');
  const trimmedTitle = tabTitle.value.trim();
  if (!trimmedTitle || trimmedTitle === siteHeading.value || trimmedTitle === tr('当前页面')) return "";
  return trimmedTitle;
});

const siteBadgeTone = computed<IconTone>(() => {
  if (loading.value || pageUnsupported.value) return "surface";
  if (!fillPageAllowed.value) return "error";
  return "primary";
});

const siteFallbackIcon = computed(() => {
  if (pageUnsupported.value) return "extension";
  if (!fillPageAllowed.value) return "gpp_maybe";
  return "language";
});

const showSiteContext = computed(() => !loading.value && !error.value && lifecycle.value !== "uninitialized");

const vaultPill = computed<{ icon: string; label: string; unlocked: boolean } | null>(() => {
  if (loading.value || error.value || lifecycle.value === "uninitialized") return null;
  return lifecycle.value === "unlocked"
    ? { icon: "lock_open", label: tr('已解锁'), unlocked: true }
    : { icon: "lock", label: tr('已锁定'), unlocked: false };
});

onMounted(() => {
  (window as unknown as { __monicaPopupRefresh?: () => Promise<void> }).__monicaPopupRefresh = initialize;
  void initialize();
  chrome.storage.onChanged.addListener(onSessionChanged);
  liveVault = connectLiveVault(async () => {
    if (lifecycle.value === "unlocked" && !loading.value) await loadMatches();
  });
});
onUnmounted(() => {
  liveVault?.disconnect();
  initializeRevision += 1;
  matchRevision += 1;
  helloRevision += 1;
  clearHelloPoll();
  loginQueryRevision += 1;
  if (loginQueryTimer !== undefined) clearTimeout(loginQueryTimer);
  chrome.storage.onChanged.removeListener(onSessionChanged);
});

function clearHelloPoll() {
  if (helloPollTimer !== undefined) {
    clearTimeout(helloPollTimer);
    helloPollTimer = undefined;
  }
}

async function loadHelloUnlockState() {
  clearHelloPoll();
  const revision = ++helloRevision;
  const initRevision = initializeRevision;
  try {
    const next = await vaultClient.windowsHelloUnlockState();
    if (revision !== helloRevision || initRevision !== initializeRevision || lifecycle.value !== 'locked') return;
    helloState.value = next;
    if (!next.pending && next.lastError && !status.value && !unlocking.value) {
      status.value = next.lastError.message;
    } else if (next.vaultEnrolled && !next.bindingConsistent && !status.value) {
      status.value = tr('Windows Hello 绑定不可用。');
    } else if (next.vaultEnrolled && !next.unlockAvailable && !next.pending && !status.value) {
      status.value = tr('Windows Hello 暂不可用。');
    }
    if (next.pending && !helloUnlocking.value) {
      // Wait for an in-flight background Hello prompt started before focus loss.
      helloPollTimer = setTimeout(() => { void loadHelloUnlockState(); }, 1_000);
    }
  } catch {
    if (revision === helloRevision && initRevision === initializeRevision) helloState.value = null;
  }
}

function onSessionChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area !== "session" || !Object.values(changes).some((change) => {
    const previous = change.oldValue as { rawKey?: unknown } | undefined;
    const next = change.newValue as { rawKey?: unknown } | undefined;
    return previous?.rawKey !== next?.rawKey;
  })) return;
  matchRevision += 1;
  helloRevision += 1;
  clearHelloPoll();
  helloState.value = null;
  helloUnlocking.value = false;
  clearMatches();
  status.value = '';
  search.value = "";
  masterPassword.value = "";
  showMasterPassword.value = false;
  showUnlockHelp.value = false;
  lifecycle.value = "locked";
  websiteIconCache.clear();
  void initialize(true);
}

async function scanTab(tab: number, url = ""): Promise<PageScan[]> {
  if (!/^https?:\/\//i.test(url) || isVerificationDocument(url)) return [];
  const frames = await chrome.webNavigation.getAllFrames({ tabId: tab });
  const targets = (frames || []).filter(frame => /^https?:\/\//i.test(frame.url) && !isVerificationDocument(frame.url));
  // One unresponsive document must not block the popup. Only publish a
  // snapshot, never change the chosen frame after the user starts interacting.
  const scans = new Map<number, PageScan>();
  const pending = targets.map(async frame => {
    try {
      const result = await chrome.tabs.sendMessage(tab, { type: "MONICA_SCAN_PAGE" }, { documentId: frame.documentId });
      if (result?.ok && Array.isArray(result.walletKinds)) {
        scans.set(frame.frameId, { ...result, url: frame.url, origin: new URL(frame.url).origin, frameId: frame.frameId, documentId: frame.documentId });
      }
    } catch { /* A frame can navigate or disappear during discovery. */ }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const completed = await Promise.race([
      Promise.all(pending).then(() => true),
      new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 800); })
    ]);
    // Don't default to a different embedded origin when the intended frame is unknown.
    if (!completed) return scans.has(0) ? [scans.get(0)!] : [];
    return targets.flatMap(frame => scans.get(frame.frameId) ?? []);
  } finally { clearTimeout(timer); }
}

async function initialize(preserveTarget = false) {
  runtimeReloadRequired.value = false;
  recoveryRequired.value = false;
  const revision = ++initializeRevision;
  matchRevision += 1;
  helloRevision += 1;
  clearHelloPoll();
  helloState.value = null;
  clearMatches();
  matchesLoading.value = false;
  loading.value = true;
  error.value = "";
  try {
    const tab = preserveTarget && tabId.value !== null
      ? await chrome.tabs.get(tabId.value)
      : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    if (!tab?.id) throw new Error(tr('无法读取当前标签页。'));
    const [nextLifecycle, nextScans] = await Promise.all([vaultClient.status(), scanTab(tab.id, tab.url)]);
    if (revision !== initializeRevision) return;
    tabId.value = tab.id;
    windowId.value = tab.windowId;
    tabUrl.value = tab.url || "";
    tabTitle.value = tab.title || tr('当前页面');
    scans.value = nextScans;
    pageUnsupported.value = !nextScans.length;
    selectedFrameId.value = fillTargets.value.find((candidate) => candidate.hasFocusedLoginField)?.frameId
      ?? fillTargets.value.find((candidate) => candidate.hasPasswordField || candidate.hasTotpField)?.frameId
      ?? fillTargets.value[0]?.frameId ?? nextScans[0]?.frameId ?? 0;
    lifecycle.value = nextLifecycle;
    if (lifecycle.value === "locked") void loadHelloUnlockState();
    if (lifecycle.value !== "uninitialized") await loadMatches(() => {
      if (revision === initializeRevision) loading.value = false;
    });
  } catch (cause) {
    if (revision === initializeRevision) {
      if (showRecovery(cause)) return;
      runtimeReloadRequired.value = cause instanceof ExtensionRuntimeError && cause.code === "RUNTIME_RELOAD_REQUIRED";
      if (runtimeReloadRequired.value) {
        masterPassword.value = "";
        showMasterPassword.value = false;
      }
      error.value = errorMessage(cause, tr('无法连接当前页面，请刷新网页后重试。'));
    }
  } finally {
    if (revision === initializeRevision) loading.value = false;
  }
}

async function unlock() {
  if (unlocking.value || helloBusy.value) return;
  const revision = initializeRevision;
  unlocking.value = true;
  status.value = "";
  try {
    await vaultClient.unlock(masterPassword.value);
    if (revision !== initializeRevision) return;
    masterPassword.value = "";
    showMasterPassword.value = false;
    showUnlockHelp.value = false;
    await initialize(true);
  } catch (cause) {
    if (revision !== initializeRevision || showRecovery(cause)) return;
    if (cause instanceof ExtensionRuntimeError && cause.code === "RUNTIME_RELOAD_REQUIRED") {
      masterPassword.value = "";
      showMasterPassword.value = false;
      runtimeReloadRequired.value = true;
      error.value = cause.message;
    } else status.value = errorMessage(cause, tr('解锁失败。'));
  } finally {
    if (revision === initializeRevision) unlocking.value = false;
  }
}

async function unlockWithHello() {
  if (unlocking.value || helloBusy.value) return;
  const revision = initializeRevision;
  helloUnlocking.value = true;
  clearHelloPoll();
  status.value = "";
  try {
    await vaultClient.unlockWithWindowsHello();
    if (revision !== initializeRevision) return;
    masterPassword.value = "";
    showMasterPassword.value = false;
    showUnlockHelp.value = false;
    await initialize(true);
  } catch (cause) {
    if (revision !== initializeRevision || showRecovery(cause)) return;
    if (cause instanceof ExtensionRuntimeError && cause.code === "RUNTIME_RELOAD_REQUIRED") {
      masterPassword.value = "";
      showMasterPassword.value = false;
      runtimeReloadRequired.value = true;
      error.value = cause.message;
    } else {
      status.value = errorMessage(cause, tr('Windows Hello 用户验证未完成。'));
      void loadHelloUnlockState();
    }
  } finally {
    if (revision === initializeRevision) helloUnlocking.value = false;
  }
}

function showRecovery(cause: unknown): boolean {
  if (!(cause instanceof ExtensionRuntimeError) || cause.code !== 'VAULT_RECOVERY_REQUIRED') return false;
  matchRevision++;
  helloRevision++;
  clearHelloPoll();
  helloState.value = null;
  helloUnlocking.value = false;
  clearMatches();
  matchesLoading.value = false;
  lifecycle.value = 'locked';
  status.value = masterPassword.value = search.value = '';
  showMasterPassword.value = false;
  websiteIconCache.clear();
  recoveryRequired.value = true;
  error.value = tr('检测到原密码库缺失或损坏，请检查恢复选项。');
  return true;
}

function clearMatches() {
  supplementError.value = loginPageError.value = '';
  matches.value = [];
  passkeys.value = [];
  walletItems.value = [];
  otherLoginsOpen.value = false;
  resetLoginPage();
}

function resetLoginPage() {
  loginPageError.value = '';
  allLogins.value = [];
  loginTotal.value = 0;
  loginPage.value = 1;
  loginQueryRevision += 1;
  loginQueryLoading.value = false;
  if (loginQueryTimer !== undefined) clearTimeout(loginQueryTimer);
}

function invalidatesMatches(cause: unknown) {
  return !(cause instanceof ExtensionRuntimeError) || Boolean(cause.code && !['PASSKEY_UNAVAILABLE', 'PASSKEY_EXCLUDED'].includes(cause.code));
}

function failMatches(cause: unknown) {
  if (showRecovery(cause)) return;
  matchRevision++;
  clearMatches();
  matchesLoading.value = false;
  status.value = masterPassword.value = '';
  showMasterPassword.value = false;
  runtimeReloadRequired.value = cause instanceof ExtensionRuntimeError && cause.code === 'RUNTIME_RELOAD_REQUIRED';
  if (cause instanceof ExtensionRuntimeError && ['VAULT_LOCKED', 'VAULT_HELLO_REQUIRED'].includes(cause.code || '')) {
    lifecycle.value = 'locked';
    search.value = '';
    websiteIconCache.clear();
    return;
  }
  error.value = errorMessage(cause, tr('无法连接当前页面，请刷新网页后重试。'));
}

async function loadLoginPage(page = loginPage.value) {
  if (loginQueryTimer !== undefined) clearTimeout(loginQueryTimer);
  const revision = ++loginQueryRevision, refresh = matchRevision;
  const current = () => revision === loginQueryRevision && refresh === matchRevision && needsLoginPage.value;
  if (!current()) return;
  loginPageError.value = '';
  loginQueryLoading.value = true;
  try {
    const pageUrl = scan.value?.url || tabUrl.value;
    const result = await vaultClient.queryLoginSummaries({ page, text: search.value,
      passwordLabel: tr('密码 {0}', { 0: '{0}' }),
      excludeIds: matches.value.length <= 100 ? matches.value.map(item => item.id) : undefined,
      excludeMatchingUrl: matches.value.length > 100 && isSensitivePageAllowed(pageUrl) && !pageUnsupported.value && !currentFieldBlocked.value ? pageUrl : undefined });
    if (!current()) return;
    allLogins.value = result.items;
    loginTotal.value = result.total;
    loginPage.value = result.page;
  } catch (cause) {
    if (!current()) return;
    allLogins.value = [];
    loginTotal.value = 0;
    if (invalidatesMatches(cause)) failMatches(cause);
    else loginPageError.value = errorMessage(cause, tr('无法连接当前页面，请刷新网页后重试。'));
  } finally {
    if (current()) loginQueryLoading.value = false;
  }
}

function changeLoginPage(page: number) {
  void loadLoginPage(page);
}

function toggleOtherLogins() {
  otherLoginsOpen.value = !otherLoginsOpen.value;
  resetLoginPage();
  if (otherLoginsOpen.value) void loadLoginPage();
}

watch(search, () => {
  otherLoginsOpen.value = false;
  resetLoginPage();
  loginQueryLoading.value = needsLoginPage.value;
  // Coalesce synchronous changes without adding a fixed delay to a completed query.
  if (loginQueryLoading.value) loginQueryTimer = setTimeout(() => changeLoginPage(1), 0);
}, { flush: 'sync' });

async function loadMatches(primaryReady?: () => void) {
  const revision = ++matchRevision;
  const pageUrl = scan.value?.url || tabUrl.value;
  const target = scan.value;
  const currentTabId = tabId.value;
  const fieldSignature = target?.currentField?.signature;
  const walletKinds = target?.walletKinds || [];
  const allowFill = isSensitivePageAllowed(pageUrl) && !pageUnsupported.value;
  const unlocked = lifecycle.value === "unlocked";
  const current = () => revision === matchRevision && unlocked === (lifecycle.value === 'unlocked');
  supplementError.value = '';
  async function supplement<T>(request: Promise<T[]>, publish: (items: T[]) => void) {
    try {
      const items = await request;
      if (current()) publish(items);
    } catch (cause) {
      if (!current()) return;
      if (invalidatesMatches(cause)) throw cause;
      publish([]);
      supplementError.value = errorMessage(cause, tr('无法连接当前页面，请刷新网页后重试。'));
    }
  }
  matchesLoading.value = true;
  try {
    const blocked = Boolean(fieldSignature && await vaultClient.isAutofillFieldBlocked(fieldSignature));
    if (!current()) return;
    currentFieldBlocked.value = blocked;
    let localMatches: LoginMatchSummary[] = [];
    let desktopMatches: LoginMatchSummary[] = [];
    const publishMatches = () => { matches.value = desktopMatches.length ? [...localMatches, ...desktopMatches] : localMatches; };
    const primary = (allowFill && !blocked ? vaultClient.matchLogins(pageUrl, fieldSignature) : Promise.resolve([])).then(items => {
      if (!current()) return;
      localMatches = items;
      publishMatches();
      primaryReady?.();
    });
    await Promise.all([
      primary,
      supplement(allowFill && unlocked && !blocked && currentTabId !== null && target && target.origin.startsWith('https://')
        ? vaultClient.matchDesktopLogins(currentTabId, target.frameId, target.documentId, target.origin, fieldSignature) : Promise.resolve([]),
        items => { desktopMatches = items; publishMatches(); }),
      supplement(allowFill && unlocked ? vaultClient.matchPasskeys(tabUrl.value) : Promise.resolve([]), items => { passkeys.value = items; }),
      supplement(allowFill && unlocked && !blocked && walletKinds.length ? vaultClient.listWalletItems(walletKinds, pageUrl, fieldSignature) : Promise.resolve([]),
        items => { walletItems.value = items; }),
      // Publish current-site candidates before preparing the full-vault fallback.
      // Every later response still belongs to this exact refresh/lock generation.
      primary.then(async () => {
        if (!unlocked || !current()) return;
        if (needsLoginPage.value) await loadLoginPage();
        else resetLoginPage();
      })
    ]);
  } catch (cause) {
    if (current()) failMatches(cause);
  } finally {
    if (current()) matchesLoading.value = false;
  }
}

const visibleMatches = computed(() => {
  return matches.value.filter(createLoginSummaryMatcher(search.value, tr('密码 {0}', { 0: '{0}' })));
});

// Live vault refreshes replace these arrays; only a different search or item set returns to page 1.
const listKey = (items: readonly { id: string }[]) => `${search.value}\n${items.map((item) => item.id).join("\n")}`;
const matchPagination = useListPagination(() => visibleMatches.value.length, () => listKey(matches.value), 20);
const passkeyPagination = useListPagination(() => passkeys.value.length, () => passkeys.value, 20);
const walletPagination = useListPagination(() => walletItems.value.length, () => walletItems.value, 20);

async function copyLoginSecret(item: LoginMatchSummary, field: "username" | "password") {
  status.value = "";
  try {
    const { value } = await vaultClient.loginSecret(item.id, field);
    if (!value) {
      status.value = field === "password" ? tr('此登录项没有保存密码。') : tr('此登录项没有用户名。');
      return;
    }
    await writeSecretClipboard(value);
    status.value = tr('已复制{0}（{1}），剪贴板请妥善保管。', { 0: field === "password" ? tr('密码') : tr('用户名'), 1: item.title });
  } catch (cause) {
    status.value = errorMessage(cause, tr('复制失败。'));
  }
}

async function setCurrentFieldBlocked(blocked: boolean) {
  if (!tabId.value || !scan.value?.currentField) return;
  fieldPolicyBusy.value = true;
  status.value = "";
  try {
    await vaultClient.setCurrentAutofillFieldBlocked(blocked, tabId.value, selectedFrameId.value, scan.value.documentId, scan.value.origin);
    await initialize(true);
    status.value = blocked ? tr('已禁止此字段自动填充') : tr('已恢复此字段自动填充');
  } catch (cause) {
    status.value = errorMessage(cause, tr('字段排除设置失败。'));
  } finally {
    fieldPolicyBusy.value = false;
  }
}

function fieldRoleLabel() {
  return ({ username: tr('用户名字段'), "current-password": tr('密码字段'), "new-password": tr('新密码字段'), totp: tr('验证码字段'), wallet: tr('证件或支付字段') } as const)[scan.value?.currentField?.role || "username"];
}

function passkeyState(item: PasskeyMatchSummary) {
  return ({
    ready: tr('已保存，等待网站请求'),
    "android-metadata-only": tr('仅兼容保留，不能登录'),
    "missing-private-key": tr('缺少私钥，不能登录'),
    "unsupported-algorithm": tr('当前版本不支持此算法')
  } as const)[item.availability];
}

function passkeySource(item: PasskeyMatchSummary) {
  return item.sourceMode === "bitwarden" ? "Bitwarden" : item.sourceMode === "android-metadata-only" ? "Android" : tr('浏览器本地');
}

async function fillWallet(item: WalletMatchSummary) {
  if (!tabId.value) return;
  fillingId.value = item.id;
  status.value = "";
  try {
    const result = await vaultClient.fillWallet(item.id, tabId.value, selectedFrameId.value, scan.value?.documentId, scan.value?.origin);
    status.value = tr('已填充 {0}（{1} 个字段）', { 0: item.title, 1: result.filledCount });
  } catch (cause) {
    status.value = errorMessage(cause, tr('填充失败，请刷新网页后重试。'));
  } finally {
    fillingId.value = null;
  }
}

function walletKindLabel(kind: WalletFillKind) {
  return ({ identity: tr('证件'), "billing-address": tr('地址'), card: tr('银行卡'), "payment-account": tr('支付方式') } as const)[kind];
}

function walletIcon(kind: WalletFillKind) {
  return ({ identity: "badge", "billing-address": "home_pin", card: "credit_card", "payment-account": "account_balance" } as const)[kind];
}

async function fill(item: LoginMatchSummary) {
  if (!tabId.value || !scan.value) return;
  fillingId.value = item.id;
  status.value = "";
  try {
    const target = scan.value;
    const result = item.source === 'desktop'
      ? await vaultClient.fillDesktopLogin(item.id.slice('desktop:'.length), tabId.value, target.frameId, target.documentId, target.origin)
      : await vaultClient.fillLogin(item.id, tabId.value, target.frameId, target.documentId, target.origin);
    const fields = [result.filledUsername && tr('用户名'), result.filledPassword && tr('密码'), 'filledTotp' in result && result.filledTotp && tr('验证码')].filter(Boolean).join("、");
    status.value = tr('已填充 {0}{1}', { 0: item.title, 1: fields ? `（${fields}）` : "" });
  } catch (cause) {
    status.value = errorMessage(cause, tr('填充失败，请刷新网页后重试。'));
  } finally {
    fillingId.value = null;
  }
}

async function selectTarget(event: Event) {
  selectedFrameId.value = Number((event.target as HTMLSelectElement).value);
  status.value = "";
  clearMatches();
  await loadMatches();
}

async function openManager() {
  await chrome.runtime.openOptionsPage();
  window.close();
}

function openSidePanel() {
  void (firefoxSidebar()?.open() ?? openVaultSidePanel(chrome.sidePanel, windowId.value)).then(() => window.close()).catch((cause) => {
    status.value = errorMessage(cause, tr('无法打开侧栏，请重试。'));
  });
}

function reloadRuntime() {
  masterPassword.value = "";
  showMasterPassword.value = false;
  chrome.runtime.reload();
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

function isSensitivePageAllowed(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(url.hostname));
  } catch {
    return false;
  }
}
</script>

<template>
  <m3e-theme :color="themeColor" :scheme="activeScheme" :variant="themeVariant" :motion="themeVariant === 'monochrome' ? 'standard' : 'expressive'" strong-focus>
    <main class="popup-shell">
      <header class="popup-header">
        <div class="popup-brand">
          <img class="brand-logo" src="/icons/logo-256.png" width="28" height="28" alt="" />
          <strong class="popup-wordmark">Monica</strong>
          <span v-if="vaultPill" class="popup-vault-pill" :class="{ 'popup-vault-pill-unlocked': vaultPill.unlocked }">
            <m3e-icon :name="vaultPill.icon" aria-hidden="true" />
            <span>{{ vaultPill.label }}</span>
          </span>
        </div>
        <m3e-icon-button class="popup-settings-btn" variant="tonal" :aria-label="tr('打开密码库管理')" :title="tr('打开密码库管理')" @click="openManager">
          <m3e-icon name="settings" aria-hidden="true" />
        </m3e-icon-button>
      </header>

      <section v-if="showSiteContext" class="site-summary" :aria-label="tr('当前网站')">
        <M3eIconBadge class="popup-site-badge" :active="fillPageAllowed && Boolean(capabilityLabel)" :tone="siteBadgeTone" size="36px" icon-size="18px" :animate-on-hover="false">
          <WebsiteIcon class="site-icon" :url="scan?.url || tabUrl" :fallback="siteFallbackIcon" />
        </M3eIconBadge>
        <div class="site-summary-copy">
          <strong :title="siteHeading">{{ siteHeading }}</strong>
          <small v-if="siteSubheading" :title="siteSubheading">{{ siteSubheading }}</small>
        </div>
        <span v-if="fillPageAllowed && capabilityLabel" class="ready-badge">
          <m3e-icon name="check_circle" aria-hidden="true" />
          <span>{{ capabilityLabel }}</span>
        </span>
      </section>

      <div v-if="loading" class="popup-state" aria-live="polite">
        <m3e-loading-indicator variant="contained" aria-hidden="true" />
        <strong>{{ tr('正在检查页面与密码库…') }}</strong>
        <small>{{ tr('敏感数据尚未发送到网页') }}</small>
      </div>

      <div v-else-if="error" class="popup-state error-state" :class="{ 'runtime-reload': runtimeReloadRequired }" role="alert">
        <M3eIconBadge class="popup-state-badge" tone="error" size="52px" icon-size="24px" :animate-on-hover="false" aria-hidden="true">
          <m3e-icon :name="runtimeReloadRequired ? 'restart_alt' : 'block'" />
        </M3eIconBadge>
        <strong v-if="recoveryRequired">{{ tr('检查密码库') }}</strong>
        <strong v-else>{{ runtimeReloadRequired ? tr('重新加载扩展') : tr('当前页面不可用') }}</strong>
        <small>{{ runtimeReloadRequired ? tr('Monica 已更新，请重新加载扩展后再解锁。') : error }}</small>
        <div v-if="recoveryRequired" class="popup-state-actions">
          <m3e-button variant="filled" type="button" @click="openManager">
            <m3e-icon slot="icon" name="restore" aria-hidden="true" />
            {{ tr('打开密码库管理') }}
          </m3e-button>
        </div>
        <template v-else-if="runtimeReloadRequired">
          <small>{{ tr('请先保存其他 Monica 窗口中的修改。重新加载后，再打开 Monica。') }}</small>
          <div class="popup-state-actions">
            <m3e-button variant="filled" type="button" @click="reloadRuntime">
              <m3e-icon slot="icon" name="refresh" aria-hidden="true" />
              {{ tr('重新加载扩展') }}
            </m3e-button>
          </div>
        </template>
        <div v-else class="popup-state-actions">
          <m3e-button variant="tonal" type="button" @click="initialize(true)">
            <m3e-icon slot="icon" name="refresh" aria-hidden="true" />
            {{ tr('重试') }}
          </m3e-button>
        </div>
      </div>

      <div v-else-if="lifecycle === 'uninitialized'" class="popup-state">
        <M3eIconBadge class="popup-state-badge" shape="flower" tone="primary" size="72px" icon-size="24px" :animate-on-hover="false" aria-hidden="true">
          <m3e-icon name="shield_lock" />
        </M3eIconBadge>
        <strong>{{ tr('尚未创建加密密码库') }}</strong>
        <small>{{ tr('先在管理页设置主密码，再连接 WebDAV 或 Bitwarden。') }}</small>
        <div class="popup-state-actions">
          <m3e-button variant="filled" type="button" @click="openManager">
            {{ tr('开始设置') }}
            <m3e-icon slot="trailing-icon" name="arrow_forward" aria-hidden="true" />
          </m3e-button>
        </div>
      </div>

      <template v-else-if="lifecycle === 'locked'">
        <section v-if="matches.length" id="popup-locked-matches" tabindex="-1" class="match-section locked-autofill-section" :aria-label="tr('免解锁填写')">
          <div class="section-title">
            <div class="section-title-group">
              <h2>{{ tr('免解锁填写') }}</h2>
              <span class="section-count">{{ matches.length }}</span>
            </div>
            <m3e-icon-button
              class="section-help-btn"
              type="button"
              :aria-label="tr('免解锁填写说明')"
              :aria-expanded="showLockedMatchesHelp"
              :title="tr('免解锁填写说明')"
              @click="showLockedMatchesHelp = !showLockedMatchesHelp"
            >
              <m3e-icon name="info" aria-hidden="true" />
            </m3e-icon-button>
          </div>
          <p v-if="showLockedMatchesHelp" class="popup-disclosure-well">
            <span>{{ tr('仅显示你在此浏览器标记的匹配账号，密码库保持锁定。') }}</span>
          </p>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" v-if="fillTargets.length > 1" class="frame-picker">
            <label slot="label">{{ tr('填充目标') }}</label>
            <component :is="materialSelectTag" @change="selectTarget">
              <component :is="materialOptionTag" :selected.prop="String(selectedFrameId ?? '') === String(target.frameId)" v-for="target in fillTargets" :key="target.frameId" :value="target.frameId">{{ target.frameId === 0 ? tr('主页面') : tr('嵌入框：{0}', { 0: normalizeHost(target.url) }) }}</component>
            </component>
          </m3e-form-field>
          <m3e-list class="match-list">
            <PopupLoginRow v-for="item in matchPagination.slice(matches)" :key="item.id" :item="item" :can-fill="canFill" :busy="Boolean(fillingId)" :filling="fillingId === item.id" :show-totp="false" fallback="lock_open" @fill="fill" />
          </m3e-list>
          <ListPagination :page="matchPagination.page.value" :total="matches.length" :page-size="20" target="popup-locked-matches" @change="matchPagination.change" />
        </section>

        <div class="popup-unlock-stack" :class="{ 'popup-unlock-stack-compact': matches.length > 0 }">
          <form class="popup-unlock" :class="{ 'popup-unlock-compact': matches.length > 0 }" @submit.prevent="unlock">
            <div class="popup-unlock-head">
              <M3eIconBadge class="unlock-icon" tone="primary" :shape="showUnlockHelp ? 'flower' : '9-sided-cookie'" :active="unlocking" :size="matches.length ? '36px' : '48px'" :icon-size="matches.length ? '18px' : '20px'" :animate-on-hover="false" aria-hidden="true">
                <m3e-icon name="lock" />
              </M3eIconBadge>
              <div class="popup-unlock-copy">
                <strong>{{ tr('密码库已锁定') }}</strong>
              </div>
              <m3e-icon-button
                class="popup-help-toggle"
                type="button"
                :aria-label="tr('解锁说明')"
                :aria-expanded="showUnlockHelp"
                aria-controls="popup-unlock-help"
                :title="tr('解锁说明')"
                @click="showUnlockHelp = !showUnlockHelp"
              >
                <m3e-icon name="info" aria-hidden="true" />
              </m3e-icon-button>
            </div>
            <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="auth-password-field">
              <label slot="label">{{ tr('主密码') }}</label>
              <input
                v-model="masterPassword"
                :aria-label="tr('主密码')"
                aria-describedby="unlock-caps-lock"
                :type="showMasterPassword ? 'text' : 'password'"
                autocomplete="current-password"
                :autofocus="!matches.length"
              />
              <m3e-icon-button
                slot="suffix"
                type="button"
                class="popup-password-toggle"
                :aria-label="showMasterPassword ? tr('隐藏密码') : tr('显示密码')"
                toggle
                :selected.prop="showMasterPassword"
                @beforeinput.prevent
                @click="showMasterPassword = !showMasterPassword"
              >
                <m3e-icon :name="showMasterPassword ? 'visibility_off' : 'visibility'" aria-hidden="true" />
              </m3e-icon-button>
            </m3e-form-field>
            <CapsLockHint id="unlock-caps-lock" />
            <m3e-button variant="filled" type="submit" :disabled="unlocking || helloBusy">
              <m3e-icon v-if="!unlocking" slot="icon" name="lock_open" aria-hidden="true" />
              {{ unlocking ? tr('解锁中…') : tr('解锁') }}
            </m3e-button>
            <p v-show="showUnlockHelp" id="popup-unlock-help" class="popup-disclosure-well">
              <span>{{ matches.length ? tr('解锁可使用验证码、Passkey 和其他项目。') : tr('仅解锁当前浏览器会话。') }}</span>
              <span>{{ tr('解锁以使用密码库，或先在管理页为该账号开启免解锁填写。') }}</span>
              <span>{{ tr('设备密钥模式可留空解锁。') }}</span>
              <span v-if="!helloDirectUnlock">{{ tr('Windows Hello 仅在管理页验证') }}</span>
            </p>
          </form>

          <div class="popup-manager-handoff">
            <m3e-button
              v-if="helloDirectUnlock"
              variant="tonal"
              size="small"
              type="button"
              class="popup-hello-button"
              :disabled="unlocking || helloBusy"
              :aria-label="tr('使用 Windows Hello 解锁')"
              @click="unlockWithHello"
            >
              <m3e-icon slot="icon" name="fingerprint" aria-hidden="true" />
              {{ helloBusy ? tr('正在等待 Windows Hello…') : tr('使用 Windows Hello 解锁') }}
            </m3e-button>
            <m3e-button
              v-else
              variant="tonal"
              size="small"
              type="button"
              class="popup-hello-button"
              :disabled="unlocking || helloBusy"
              :aria-label="tr('在管理页使用 Windows Hello')"
              @click="openManager"
            >
              <m3e-icon slot="icon" name="fingerprint" aria-hidden="true" />
              Windows Hello
              <m3e-icon slot="trailing-icon" name="open_in_new" aria-hidden="true" />
            </m3e-button>
          </div>
        </div>
      </template>

      <template v-else>
        <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" v-if="fillTargets.length > 1" class="frame-picker">
          <label slot="label">{{ tr('填充目标') }}</label>
          <component :is="materialSelectTag" @change="selectTarget">
            <component :is="materialOptionTag" :selected.prop="String(selectedFrameId ?? '') === String(target.frameId)" v-for="target in fillTargets" :key="target.frameId" :value="target.frameId">{{ target.frameId === 0 ? tr('主页面') : tr('嵌入框：{0}', { 0: normalizeHost(target.url) }) }}{{ target.hasTotpField && !target.hasPasswordField ? tr('（验证码）') : '' }}</component>
          </component>
        </m3e-form-field>

        <div v-if="pageUnsupported" class="inline-warning">
          <M3eIconBadge tone="surface" size="30px" icon-size="16px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon name="info" />
          </M3eIconBadge>
          <span>{{ tr('此浏览器页面不允许自动填充；可搜索密码库并复制账号密码。') }}</span>
        </div>
        <div v-else-if="!fillPageAllowed" class="inline-warning danger-warning">
          <M3eIconBadge tone="error" size="30px" icon-size="16px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon name="gpp_bad" />
          </M3eIconBadge>
          <span>{{ tr('当前页面不是安全 HTTPS，已禁用密码、证件与支付信息填充。') }}</span>
        </div>
        <div v-else-if="currentFieldBlocked" class="field-policy-row">
          <span class="field-policy-lead">
            <M3eIconBadge tone="error" size="32px" icon-size="18px" :animate-on-hover="false" aria-hidden="true">
              <m3e-icon name="block" />
            </M3eIconBadge>
            <span class="field-policy-copy">
              <strong>{{ tr('此字段已排除') }}</strong>
              <small>{{ fieldRoleLabel() }}</small>
            </span>
          </span>
          <m3e-button variant="tonal" type="button" :disabled="fieldPolicyBusy" @click="setCurrentFieldBlocked(false)">{{ tr('恢复填充') }}</m3e-button>
        </div>
        <div v-else-if="scan?.currentField" class="field-policy-bar">
          <span class="field-policy-lead">
            <m3e-icon class="field-policy-role-icon" name="target" aria-hidden="true" />
            <span class="field-policy-role-label">{{ fieldRoleLabel() }}</span>
          </span>
          <m3e-button variant="text" class="field-policy-action" type="button" :disabled="fieldPolicyBusy" @click="setCurrentFieldBlocked(true)">
            <m3e-icon slot="icon" name="do_not_disturb_on" aria-hidden="true" />
            <span>{{ tr('此字段不再填充') }}</span>
          </m3e-button>
        </div>
        <div v-else-if="!scan?.hasPasswordField && !scan?.hasTotpField && !scan?.hasUsernameField && !scan?.walletKinds.length && !passkeys.length" class="inline-warning">
          <M3eIconBadge tone="surface" size="30px" icon-size="16px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon name="info" />
          </M3eIconBadge>
          <span>{{ tr('当前目标暂未检测到可安全填充的字段。') }}</span>
        </div>

        <m3e-search-bar class="popup-search-bar" clearable :clear-label="tr('清除搜索')" @clear="search = ''">
          <m3e-icon slot="leading" name="search" aria-hidden="true" />
          <input slot="input" v-model="search" type="search" :placeholder="tr('搜索全部登录项')" :aria-label="tr('搜索全部登录项')" />
        </m3e-search-bar>

        <section v-if="visibleMatches.length" id="popup-matches" tabindex="-1" class="match-section">
          <div class="section-title">
            <div class="section-title-group">
              <h2>{{ tr('匹配的登录项') }}</h2>
              <span class="section-count">{{ visibleMatches.length }}</span>
            </div>
          </div>
          <m3e-list class="match-list">
            <PopupLoginRow v-for="item in matchPagination.slice(visibleMatches)" :key="item.id" :item="item" :can-fill="canFill" :busy="Boolean(fillingId)" :filling="fillingId === item.id" :fallback="item.hasTotp && scan?.hasTotpField ? 'timer' : 'language'" @fill="fill" />
          </m3e-list>
          <ListPagination :page="matchPagination.page.value" :total="visibleMatches.length" :page-size="20" target="popup-matches" @change="matchPagination.change" />
        </section>

        <m3e-button v-if="canBrowseOthers && matches.length && !search.trim()" class="other-logins-toggle" variant="tonal" type="button" :aria-expanded="otherLoginsOpen" @click="toggleOtherLogins">
          <m3e-icon slot="icon" name="key" aria-hidden="true" />
          {{ tr('选择其他账号') }}
          <m3e-icon slot="trailing-icon" :name="otherLoginsOpen ? 'expand_less' : 'expand_more'" aria-hidden="true" />
        </m3e-button>
        <span v-if="otherLoginsOpen && !loginQueryLoading && !loginPageError && !loginTotal" class="section-title" role="status">{{ tr('没有匹配的登录项') }}</span>
        <section v-if="needsLoginPage && loginTotal" id="popup-login-results" tabindex="-1" class="match-section">
          <div class="section-title">
            <div class="section-title-group">
              <h2>{{ search.trim() ? tr('搜索结果') : tr('全部登录项') }}</h2>
              <span class="section-count">{{ loginTotal }}</span>
            </div>
          </div>
          <m3e-list class="match-list">
            <PopupLoginRow v-for="item in allLogins" :key="item.id" :item="item" :can-fill="canFill" :busy="Boolean(fillingId)" :filling="fillingId === item.id" copy-actions @fill="fill" @copy="copyLoginSecret" />
          </m3e-list>
          <ListPagination :page="loginPage" :total="loginTotal" :page-size="20" target="popup-login-results" @change="changeLoginPage" />
        </section>

        <section v-if="passkeys.length" id="popup-passkeys" tabindex="-1" class="match-section">
          <div class="section-title">
            <div class="section-title-group">
              <h2>Passkey</h2>
              <span class="section-count">{{ passkeys.length }}</span>
            </div>
            <m3e-icon-button
              class="section-help-btn"
              type="button"
              :aria-label="tr('Passkey 说明')"
              :aria-expanded="showPasskeyHelp"
              :title="tr('Passkey 说明')"
              @click="showPasskeyHelp = !showPasskeyHelp"
            >
              <m3e-icon name="info" aria-hidden="true" />
            </m3e-icon-button>
          </div>
          <p v-if="showPasskeyHelp" class="popup-disclosure-well">
            <span>{{ tr('网站发起后 Monica 会显示已验证的 RP ID；要求系统级用户验证的请求会交还浏览器处理。') }}</span>
          </p>
          <m3e-list class="match-list" variant="segmented">
            <m3e-list-item v-for="item in passkeyPagination.slice(passkeys)" :key="item.id" class="passkey-card">
              <M3eIconBadge slot="leading" class="popup-row-badge" :tone="vaultItemTone('passkey')" size="40px" icon-size="20px" aria-hidden="true">
                <m3e-icon name="passkey" />
              </M3eIconBadge>
              <span class="popup-item-title">{{ item.title }}</span>
              <span slot="supporting-text" class="popup-passkey-support">
                <span class="popup-passkey-meta">{{ item.userName || tr('无用户名') }} · {{ passkeySource(item) }}</span>
                <span class="passkey-state" :class="{ ready: item.availability === 'ready' }">
                  <m3e-icon aria-hidden="true" :name="item.availability === 'ready' ? 'check_circle' : 'info'" />
                  <span>{{ passkeyState(item) }}</span>
                </span>
              </span>
            </m3e-list-item>
          </m3e-list>
          <ListPagination :page="passkeyPagination.page.value" :total="passkeys.length" :page-size="20" target="popup-passkeys" @change="passkeyPagination.change" />
        </section>

        <section v-if="walletItems.length" id="popup-wallet" tabindex="-1" class="match-section">
          <div class="section-title">
            <div class="section-title-group">
              <h2>{{ tr('证件与支付方式') }}</h2>
              <span class="section-count">{{ walletItems.length }}</span>
            </div>
          </div>
          <m3e-action-list class="match-list" variant="segmented">
            <m3e-list-action v-for="item in walletPagination.slice(walletItems)" :key="item.id" v-list-action="`${tr('填充')} · ${item.title} · ${walletKindLabel(item.kind)}`" class="wallet-row" :disabled="Boolean(fillingId) || !canFill" @click="!fillingId && canFill && fillWallet(item)">
              <M3eIconBadge slot="leading" class="popup-row-badge" :tone="vaultItemTone(item.kind)" :active="fillingId === item.id" size="40px" icon-size="20px" aria-hidden="true">
                <m3e-icon :name="walletIcon(item.kind)" />
              </M3eIconBadge>
              <span class="popup-item-title">{{ item.title }}</span>
              <span slot="supporting-text" class="popup-wallet-support">{{ walletKindLabel(item.kind) }} · {{ item.subtitle }}{{ item.sensitive ? tr(' · 点击后填充敏感信息') : '' }}</span>
              <span slot="trailing" class="fill-action">
                <span>{{ fillingId === item.id ? tr('填充中') : tr('填充') }}</span>
                <m3e-icon name="arrow_forward" aria-hidden="true" />
              </span>
            </m3e-list-action>
          </m3e-action-list>
          <ListPagination :page="walletPagination.page.value" :total="walletItems.length" :page-size="20" target="popup-wallet" @change="walletPagination.change" />
        </section>

        <div v-if="matchesLoading || loginQueryLoading" class="popup-supplement-loading" role="status">
          <m3e-loading-indicator class="inline-loading-indicator" aria-hidden="true" />
          <span>{{ tr('正在加载…') }}</span>
        </div>

        <div v-else-if="!currentFieldBlocked && !supplementError && !loginPageError && !visibleMatches.length && !passkeys.length && !walletItems.length && !loginTotal" class="popup-state empty-popup">
          <M3eIconBadge class="popup-state-badge" :shape="search ? 'circle' : 'flower'" tone="secondary" size="64px" icon-size="24px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon :name="search.trim() ? 'search_off' : 'key_off'" />
          </M3eIconBadge>
          <strong>{{ search.trim() ? tr('没有匹配的登录项') : tr('密码库还是空的') }}</strong>
          <small>{{ search.trim() ? tr('换个关键词试试。') : tr('请在密码库中添加当前页面可使用的登录、Passkey、证件、地址或支付项目。') }}</small>
          <div class="popup-state-actions">
            <m3e-button v-if="search.trim()" variant="tonal" type="button" @click="search = ''">
              <m3e-icon slot="icon" name="clear" aria-hidden="true" />
              {{ tr('清除搜索') }}
            </m3e-button>
            <m3e-button variant="filled" type="button" @click="openManager">
              <m3e-icon slot="icon" name="add" aria-hidden="true" />
              {{ tr('打开密码库') }}
            </m3e-button>
          </div>
        </div>
      </template>

      <p class="popup-status" aria-live="polite">{{ status || loginPageError || supplementError }}</p>

      <footer v-if="sidePanelAvailable" class="popup-footer">
        <m3e-button-group variant="connected" size="small" disable-role>
          <m3e-button class="popup-dock-btn" variant="tonal" type="button" @click="openManager">
            <m3e-icon slot="icon" name="database" aria-hidden="true" />
            {{ tr('管理密码库') }}
          </m3e-button>
          <m3e-button class="popup-dock-btn" variant="tonal" type="button" :disabled="windowId === null" :aria-label="tr('在侧栏打开密码库')" @click="openSidePanel">
            <m3e-icon slot="icon" name="browse" aria-hidden="true" />
            {{ tr('打开侧栏') }}
          </m3e-button>
        </m3e-button-group>
      </footer>
      <footer v-else class="popup-footer popup-footer-single">
        <m3e-button class="popup-dock-btn" variant="tonal" type="button" @click="openManager">
          <m3e-icon slot="icon" name="database" aria-hidden="true" />
          {{ tr('管理密码库') }}
        </m3e-button>
        <span class="popup-footer-note">{{ tr('仅点击后填充') }}</span>
      </footer>
    </main>
  </m3e-theme>
</template>
