<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import M3eIconBadge from "../components/M3eIconBadge.vue";
import WebsiteIcon from "../components/WebsiteIcon.vue";
import { LOGIN_SUMMARY_PAGE_SIZE } from "../autofill/login-summaries";
import { INLINE_AUTOFILL_ENABLED_KEY } from "../autofill/inline-preferences";
import { AUTOFILL_PICKER_EXPIRED, type AutofillPickerFillResult } from "../autofill/picker-contract";
import { locale, tr } from "../i18n";
import { translateRuntimeError } from "../i18n/runtime";
import { activeScheme, themeColor, themeVariant } from "../lib/theme";
import { useMaterialThemePreferences } from "../lib/material-theme";
import { websiteIconCache } from "../lib/website-icon-cache";
import type { LoginMatchSummary } from "../runtime/messages";
import PickerAccountRow from "./PickerAccountRow.vue";
import {
  autofillPickerClient,
  formatFilledFieldsSummary,
  parsePickerRequestId,
  PickerRuntimeError,
  splitBreakableText,
  splitOriginDisplay
} from "./picker-client";

type ViewState =
  | "picker-loading"
  | "picker-ready"
  | "picker-filling"
  | "picker-partial"
  | "picker-error";

type ErrorKind = "expired-req" | "vault-lock" | "fill-fail" | "reload-ext" | "generic-err";

const SESSION_STORAGE_KEY = "monica.secureVault.session.v1";

useMaterialThemePreferences();

const requestId = parsePickerRequestId(window.location.href);

const viewState = ref<ViewState>("picker-loading");
const queryLoading = ref(false);
const closing = ref(false);

const origin = ref("");
const topOrigin = ref("");
const expiresAt = ref(0);
const remainingSeconds = ref<number | null>(null);

const items = shallowRef<LoginMatchSummary[]>([]);
const total = ref(0);
const page = ref(1);
const search = ref("");
const selectedItemId = ref<string | null>(null);
const fillingItemId = ref<string | null>(null);
const associateOrigin = ref(false);

const errorKind = ref<ErrorKind>("generic-err");
const errorMessage = ref("");
const partialFilledTitle = ref("");
const partialFilledFields = ref<string[]>([]);
const partialAssociationError = ref("");

const searchInputRef = ref<HTMLInputElement | null>(null);
const listContainerRef = ref<HTMLElement | null>(null);
const terminalActionRef = ref<HTMLElement | null>(null);

let queryRevision = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let countdownTimer: ReturnType<typeof setInterval> | undefined;
let validationTimer: ReturnType<typeof setInterval> | undefined;
let validationPending = false;
let disposed = false;

const originParts = computed(() => splitOriginDisplay(origin.value));
const originAuthoritySegments = computed(() => splitBreakableText(originParts.value.authority));
const isCrossOriginFrame = computed(() => Boolean(origin.value && topOrigin.value && origin.value !== topOrigin.value));
const topOriginParts = computed(() => splitOriginDisplay(topOrigin.value));
const topOriginSegments = computed(() => splitBreakableText(topOriginParts.value.authority || topOrigin.value));
const frameLabelParts = computed(() => {
  const placeholder = "\u0000";
  const parts = tr("嵌入页面：{0}", { 0: placeholder }).split(placeholder);
  return { prefix: parts[0] ?? "", suffix: parts[1] ?? "" };
});
const selectedItem = computed(() => items.value.find((candidate) => candidate.id === selectedItemId.value) ?? null);
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / LOGIN_SUMMARY_PAGE_SIZE)));
const interactionDisabled = computed(() => viewState.value !== "picker-ready" || closing.value);
const canSubmitFill = computed(() => !interactionDisabled.value && !queryLoading.value && Boolean(selectedItem.value));
const showCountdownBadge = computed(() =>
  viewState.value === "picker-ready" && remainingSeconds.value !== null && remainingSeconds.value > 0 && remainingSeconds.value <= 30
);

const errorIcon = computed(() => {
  switch (errorKind.value) {
    case "vault-lock": return "lock";
    case "expired-req": return "schedule";
    case "reload-ext": return "restart_alt";
    default: return "error";
  }
});

const errorTitle = computed(() => {
  switch (errorKind.value) {
    case "vault-lock": return tr("密码库已锁定");
    case "expired-req": return tr("填写请求已失效");
    case "fill-fail": return tr("无法完成填充");
    case "reload-ext": return tr("重新加载扩展");
    default: return tr("无法加载账号列表");
  }
});

const showReturnGuidance = computed(() => {
  if (errorKind.value === "reload-ext") return false;
  const guidance = tr("请返回网页重新选择输入框。");
  return !errorMessage.value.includes(guidance);
});

watch(locale, () => {
  document.title = `Monica · ${tr("选择其他账号")}`;
});

watch(search, () => {
  if (viewState.value !== "picker-ready") return;
  queryRevision += 1;
  clearSearchTimer();
  items.value = [];
  total.value = 0;
  page.value = 1;
  selectedItemId.value = null;
  queryLoading.value = true;
  searchTimer = setTimeout(() => {
    searchTimer = undefined;
    void loadPage(1);
  }, 100);
}, { flush: "sync" });

function clearSearchTimer() {
  if (searchTimer !== undefined) {
    clearTimeout(searchTimer);
    searchTimer = undefined;
  }
}

function clearExpiryTimers() {
  if (expiryTimer !== undefined) {
    clearTimeout(expiryTimer);
    expiryTimer = undefined;
  }
  if (countdownTimer !== undefined) {
    clearInterval(countdownTimer);
    countdownTimer = undefined;
  }
  remainingSeconds.value = null;
}

function clearListData() {
  items.value = [];
  total.value = 0;
  selectedItemId.value = null;
  websiteIconCache.clear();
}

function scheduleExpiry(deadline: number) {
  clearExpiryTimers();
  if (!deadline || !Number.isFinite(deadline)) return;
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    enterErrorState("expired-req", translateRuntimeError(AUTOFILL_PICKER_EXPIRED));
    return;
  }
  remainingSeconds.value = Math.ceil(remainingMs / 1000);
  expiryTimer = setTimeout(() => {
    if (viewState.value === "picker-ready" || viewState.value === "picker-loading") {
      enterErrorState("expired-req", translateRuntimeError(AUTOFILL_PICKER_EXPIRED));
    }
  }, remainingMs);
  countdownTimer = setInterval(() => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    remainingSeconds.value = left;
    if (left <= 0 && (viewState.value === "picker-ready" || viewState.value === "picker-loading")) {
      enterErrorState("expired-req", translateRuntimeError(AUTOFILL_PICKER_EXPIRED));
    }
  }, 1000);
}

function classifyError(cause: unknown, fromFill: boolean): { kind: ErrorKind; message: string } {
  const code = cause instanceof PickerRuntimeError ? cause.code : undefined;
  const rawMessage = cause instanceof Error && cause.message ? cause.message : tr("插件后台没有返回有效响应。");
  const translated = translateRuntimeError(rawMessage);
  if (code === "RUNTIME_RELOAD_REQUIRED") return { kind: "reload-ext", message: translated };
  if (code === "VAULT_LOCKED" || code === "VAULT_HELLO_REQUIRED") return { kind: "vault-lock", message: translated };
  if (translated === translateRuntimeError(AUTOFILL_PICKER_EXPIRED)) return { kind: "expired-req", message: translated };
  if (fromFill) return { kind: "fill-fail", message: translated };
  return { kind: "generic-err", message: translated };
}

function enterErrorState(kind: ErrorKind, message: string) {
  queryRevision += 1;
  clearSearchTimer();
  clearExpiryTimers();
  clearListData();
  partialFilledTitle.value = "";
  partialFilledFields.value = [];
  partialAssociationError.value = "";
  queryLoading.value = false;
  fillingItemId.value = null;
  errorKind.value = kind;
  errorMessage.value = message;
  viewState.value = "picker-error";
  void nextTick(() => {
    terminalActionRef.value?.focus();
  });
}

async function loadPage(requestedPage: number, initial = false) {
  if (disposed || closing.value) return;
  if (!requestId) {
    enterErrorState("expired-req", translateRuntimeError(AUTOFILL_PICKER_EXPIRED));
    return;
  }
  if (!initial && viewState.value !== "picker-ready" && viewState.value !== "picker-loading") return;

  clearSearchTimer();
  const revision = ++queryRevision;
  items.value = [];
  selectedItemId.value = null;
  if (initial || !origin.value) {
    viewState.value = "picker-loading";
  } else {
    queryLoading.value = true;
  }

  try {
    const response = await autofillPickerClient.list(requestId, {
      page: requestedPage,
      text: search.value,
      passwordLabel: tr("密码 {0}", { 0: "{0}" })
    });
    if (disposed || revision !== queryRevision) return;
    if (viewState.value === "picker-filling" || viewState.value === "picker-partial") return;

    origin.value = response.origin;
    topOrigin.value = response.topOrigin;
    expiresAt.value = response.expiresAt;
    items.value = response.items;
    total.value = response.total;
    page.value = response.page;
    queryLoading.value = false;
    viewState.value = "picker-ready";
    scheduleExpiry(response.expiresAt);

    await nextTick();
    if (initial) {
      searchInputRef.value?.focus();
    } else if (listContainerRef.value) {
      listContainerRef.value.scrollTop = 0;
    }
  } catch (cause) {
    if (disposed || revision !== queryRevision) return;
    if (viewState.value === "picker-filling" || viewState.value === "picker-partial") return;
    const classified = classifyError(cause, false);
    enterErrorState(classified.kind, classified.message);
  }
}

function flushSearch() {
  if (interactionDisabled.value) return;
  if (searchTimer !== undefined) {
    clearSearchTimer();
    void loadPage(1);
  }
}

function clearSearch() {
  if (interactionDisabled.value) return;
  search.value = "";
  void nextTick(() => searchInputRef.value?.focus());
}

function changePage(nextPage: number) {
  if (interactionDisabled.value) return;
  const bounded = Math.max(1, Math.min(pageCount.value, nextPage));
  if (bounded === page.value) return;
  void loadPage(bounded);
}

function selectItem(item: LoginMatchSummary) {
  if (interactionDisabled.value) return;
  selectedItemId.value = item.id;
}

function rowTabIndex(item: LoginMatchSummary, index: number): number {
  if (selectedItemId.value) return selectedItemId.value === item.id ? 0 : -1;
  return index === 0 ? 0 : -1;
}

function focusRowAt(index: number) {
  const buttons = listContainerRef.value?.querySelectorAll<HTMLButtonElement>("button.picker-row:not(:disabled)");
  if (!buttons?.length) return;
  const bounded = Math.max(0, Math.min(buttons.length - 1, index));
  const candidate = items.value[bounded];
  if (candidate) selectedItemId.value = candidate.id;
  const target = buttons[bounded];
  target?.focus();
  target?.scrollIntoView({ block: "nearest" });
}

function focusFirstRow() {
  if (items.value.length && !interactionDisabled.value) {
    focusRowAt(0);
  }
}

function navigateRows(currentIndex: number, direction: "prev" | "next" | "first" | "last") {
  const lastIndex = items.value.length - 1;
  if (lastIndex < 0) return;
  if (direction === "first") {
    focusRowAt(0);
  } else if (direction === "last") {
    focusRowAt(lastIndex);
  } else if (direction === "next") {
    focusRowAt(currentIndex >= lastIndex ? 0 : currentIndex + 1);
  } else {
    focusRowAt(currentIndex <= 0 ? lastIndex : currentIndex - 1);
  }
}

function onAssociateInput(event: Event) {
  if (interactionDisabled.value) return;
  associateOrigin.value = Boolean((event.target as HTMLElement & { checked?: boolean }).checked);
}

async function submitFill() {
  const chosen = selectedItem.value;
  if (!chosen || !requestId || viewState.value !== "picker-ready" || queryLoading.value || closing.value) return;

  // Synchronous one-shot lock prevents duplicate submissions before any await.
  viewState.value = "picker-filling";
  fillingItemId.value = chosen.id;
  const revision = ++queryRevision;
  clearSearchTimer();
  clearExpiryTimers();

  try {
    const result: AutofillPickerFillResult = await autofillPickerClient.fill(
      requestId,
      chosen.id,
      associateOrigin.value
    );
    if (disposed || revision !== queryRevision) return;

    if (result.associationError) {
      clearListData();
      fillingItemId.value = null;
      partialFilledTitle.value = chosen.title;
      partialFilledFields.value = formatFilledFieldsSummary(result, tr);
      partialAssociationError.value = translateRuntimeError(result.associationError);
      viewState.value = "picker-partial";
      await nextTick();
      terminalActionRef.value?.focus();
      return;
    }

    closing.value = true;
    clearListData();
    window.close();
  } catch (cause) {
    if (disposed || revision !== queryRevision) return;
    const classified = classifyError(cause, true);
    enterErrorState(classified.kind, classified.message);
  }
}

async function cancelAndClose() {
  if (closing.value || viewState.value === "picker-filling") return;
  closing.value = true;
  queryRevision += 1;
  clearSearchTimer();
  clearExpiryTimers();
  clearListData();

  const shouldNotifyCancel = Boolean(requestId)
    && viewState.value !== "picker-partial"
    && viewState.value !== "picker-error";

  try {
    if (shouldNotifyCancel) {
      await autofillPickerClient.cancel(requestId);
    }
  } catch {
    // Request may already be expired, cancelled or invalidated.
  } finally {
    window.close();
  }
}

function reloadExtension() {
  if (typeof chrome !== "undefined" && chrome.runtime?.reload) {
    chrome.runtime.reload();
  } else {
    window.close();
  }
}

function invalidateRequest() {
  if (disposed || closing.value) return;
  enterErrorState("expired-req", translateRuntimeError(AUTOFILL_PICKER_EXPIRED));
}

async function validateRequest() {
  if (disposed || closing.value || validationPending || viewState.value !== "picker-ready") return;
  validationPending = true;
  const revision = queryRevision;
  try {
    // Validate without fetching summaries or extending the one-shot deadline.
    await autofillPickerClient.check(requestId);
  } catch (cause) {
    if (!disposed && revision === queryRevision && viewState.value === "picker-ready") {
      const classified = classifyError(cause, false);
      enterErrorState(classified.kind, classified.message);
    }
  } finally {
    validationPending = false;
  }
}

function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area === "session") {
    const sessionChanged = Object.entries(changes).some(([key, change]) => {
      if (key === SESSION_STORAGE_KEY) {
        const previous = change.oldValue as { id?: unknown; rawKey?: unknown } | undefined;
        const next = change.newValue as { id?: unknown; rawKey?: unknown } | undefined;
        return previous?.id !== next?.id || previous?.rawKey !== next?.rawKey || !next;
      }
      const previous = change.oldValue as { rawKey?: unknown } | undefined;
      const next = change.newValue as { rawKey?: unknown } | undefined;
      return previous?.rawKey !== next?.rawKey;
    });
    if (sessionChanged) invalidateRequest();
    return;
  }

  if (area === "local" && changes[INLINE_AUTOFILL_ENABLED_KEY]?.newValue === false) {
    invalidateRequest();
  }
}

function onRuntimeMessage(message: unknown, sender: chrome.runtime.MessageSender) {
  if (sender.id !== chrome.runtime.id || sender.tab || sender.url && !sender.url.startsWith(chrome.runtime.getURL(""))) return;
  if (!message || typeof message !== "object") return;
  const type = (message as { type?: unknown }).type;
  if (type === "VAULT_CHANGED" || type === "vault-changed") {
    invalidateRequest();
  }
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === "Escape" && !event.defaultPrevented) {
    event.preventDefault();
    void cancelAndClose();
  }
}

onMounted(() => {
  document.addEventListener("keydown", onDocumentKeydown);
  chrome.storage?.onChanged?.addListener(onStorageChanged);
  chrome.runtime?.onMessage?.addListener(onRuntimeMessage);
  validationTimer = setInterval(() => { void validateRequest(); }, 15_000);
  void loadPage(1, true);
});

onUnmounted(() => {
  disposed = true;
  queryRevision += 1;
  clearSearchTimer();
  clearExpiryTimers();
  if (validationTimer !== undefined) clearInterval(validationTimer);
  document.removeEventListener("keydown", onDocumentKeydown);
  chrome.storage?.onChanged?.removeListener(onStorageChanged);
  chrome.runtime?.onMessage?.removeListener(onRuntimeMessage);
  websiteIconCache.clear();
});
</script>

<template>
  <m3e-theme
    :color="themeColor"
    :scheme="activeScheme"
    :variant="themeVariant"
    :motion="themeVariant === 'monochrome' ? 'standard' : 'expressive'"
    strong-focus
  >
    <div class="picker-viewport">
      <div
        class="picker-shell"
        :class="{
          'picker-shell--terminal': viewState === 'picker-loading' || viewState === 'picker-partial' || viewState === 'picker-error',
          'picker-shell--scrollable': viewState === 'picker-ready' && !queryLoading && items.length > 5
        }"
      >
        <header class="picker-top">
          <div class="picker-header">
            <div class="picker-brand">
              <img class="picker-logo" src="/icons/logo-256.png" width="24" height="24" alt="" />
              <h1 class="picker-title">{{ tr("选择其他账号") }}</h1>
            </div>
            <div class="picker-header-trailing">
              <span
                v-if="showCountdownBadge"
                class="picker-expiry-pill"
                role="status"
                aria-live="polite"
              >
                <m3e-icon name="schedule" aria-hidden="true" />
                <span>{{ tr("{0} 秒后失效", { 0: remainingSeconds }) }}</span>
              </span>
              <m3e-icon-button
                class="picker-close-btn"
                type="button"
                :disabled="viewState === 'picker-filling' || closing"
                :aria-label="tr('关闭')"
                :title="tr('关闭')"
                @click="cancelAndClose"
              >
                <m3e-icon name="close" aria-hidden="true" />
              </m3e-icon-button>
            </div>
          </div>

          <section
            v-if="origin && viewState !== 'picker-error'"
            class="picker-destination"
            :class="{ 'picker-destination--frame': isCrossOriginFrame }"
            :aria-label="tr('目标网站')"
          >
            <div class="picker-destination-row">
              <M3eIconBadge
                class="picker-destination-badge"
                :tone="isCrossOriginFrame ? 'tertiary' : 'primary'"
                size="36px"
                icon-size="18px"
                :animate-on-hover="false"
                aria-hidden="true"
              >
                <WebsiteIcon class="picker-destination-icon" :url="origin" fallback="shield_lock" />
              </M3eIconBadge>
              <div class="picker-destination-copy">
                <span class="picker-destination-tag">{{ tr("填充目标") }}</span>
                <p class="picker-destination-origin" :title="origin">
                  <span v-if="originParts.scheme" class="picker-origin-scheme">{{ originParts.scheme }}<wbr /></span><strong class="picker-origin-authority"><template v-for="(seg, idx) in originAuthoritySegments" :key="idx">{{ seg }}<wbr v-if="idx < originAuthoritySegments.length - 1" /></template></strong>
                </p>
              </div>
            </div>
            <p v-if="isCrossOriginFrame" class="picker-destination-frame" :title="topOrigin">
              <m3e-icon name="warning" aria-hidden="true" />
              <span class="picker-destination-frame-copy">{{ frameLabelParts.prefix }}<span class="picker-frame-authority"><template v-for="(seg, idx) in topOriginSegments" :key="idx">{{ seg }}<wbr v-if="idx < topOriginSegments.length - 1" /></template></span>{{ frameLabelParts.suffix }}</span>
            </p>
          </section>

          <div
            v-if="viewState === 'picker-ready' || viewState === 'picker-filling'"
            class="picker-search-section"
          >
            <div class="picker-search-field" :class="{ 'is-disabled': interactionDisabled }">
              <m3e-icon class="picker-search-icon" name="search" aria-hidden="true" />
              <input
                ref="searchInputRef"
                v-model="search"
                type="search"
                class="picker-search-input"
                :disabled="interactionDisabled"
                :placeholder="tr('搜索全部登录项')"
                :aria-label="tr('搜索全部登录项')"
                autocomplete="off"
                spellcheck="false"
                @keydown.enter.prevent="flushSearch"
                @keydown.down.prevent="focusFirstRow"
              />
              <button
                v-if="search"
                type="button"
                class="picker-search-clear"
                :disabled="interactionDisabled"
                :aria-label="tr('清除搜索')"
                :title="tr('清除搜索')"
                @click="clearSearch"
              >
                <m3e-icon name="close" aria-hidden="true" />
              </button>
            </div>

            <div class="picker-ledger-bar">
              <span class="picker-ledger-status" role="status" aria-live="polite">
                <template v-if="queryLoading">{{ tr("正在加载…") }}</template>
                <template v-else>{{ search.trim() ? tr("找到 {0} 个登录项", { 0: total }) : tr("共 {0} 个登录项", { 0: total }) }}</template>
              </span>
              <span v-if="!queryLoading && pageCount > 1" class="picker-ledger-page">
                {{ tr("第 {0} / {1} 页", { 0: page, 1: pageCount }) }}
              </span>
            </div>
          </div>
        </header>

        <main class="picker-main">
          <div v-if="viewState === 'picker-loading'" class="picker-stage" role="status" aria-live="polite">
            <m3e-loading-indicator variant="contained" aria-hidden="true" />
            <strong class="picker-stage-heading">{{ tr("正在加载…") }}</strong>
            <p class="picker-stage-copy">{{ tr("敏感数据尚未发送到网页") }}</p>
          </div>

          <section
            v-else-if="viewState === 'picker-partial'"
            class="picker-stage picker-stage--partial"
            role="status"
            aria-live="polite"
          >
            <M3eIconBadge tone="tertiary" size="50px" icon-size="24px" :animate-on-hover="false" aria-hidden="true">
              <m3e-icon name="check_circle" />
            </M3eIconBadge>
            <h2 class="picker-stage-heading">{{ tr("账号已填写，但未能关联网站") }}</h2>
            <p v-if="partialFilledTitle" class="picker-partial-summary">
              <span>{{ partialFilledTitle }}</span>
              <span v-if="partialFilledFields.length" class="picker-partial-fields">
                {{ partialFilledFields.join(" · ") }}
              </span>
            </p>
            <p class="picker-stage-copy">{{ partialAssociationError }}</p>
            <div class="picker-stage-actions">
              <m3e-button ref="terminalActionRef" variant="filled" type="button" @click="cancelAndClose">
                {{ tr("关闭") }}
              </m3e-button>
            </div>
          </section>

          <section
            v-else-if="viewState === 'picker-error'"
            class="picker-stage picker-stage--error"
            role="alert"
          >
            <M3eIconBadge tone="error" size="50px" icon-size="24px" :animate-on-hover="false" aria-hidden="true">
              <m3e-icon :name="errorIcon" />
            </M3eIconBadge>
            <h2 class="picker-stage-heading">{{ errorTitle }}</h2>
            <p class="picker-stage-copy">{{ errorMessage }}</p>
            <p v-if="showReturnGuidance" class="picker-stage-guidance">{{ tr("请返回网页重新选择输入框。") }}</p>
            <div class="picker-stage-actions">
              <m3e-button
                v-if="errorKind === 'reload-ext'"
                ref="terminalActionRef"
                variant="filled"
                type="button"
                @click="reloadExtension"
              >
                <m3e-icon slot="icon" name="refresh" aria-hidden="true" />
                {{ tr("重新加载扩展") }}
              </m3e-button>
              <m3e-button
                v-else
                ref="terminalActionRef"
                variant="filled"
                type="button"
                @click="cancelAndClose"
              >
                {{ tr("关闭") }}
              </m3e-button>
            </div>
          </section>

          <div
            v-else
            id="picker-account-ledger"
            ref="listContainerRef"
            tabindex="-1"
            class="picker-ledger"
          >
            <div v-if="queryLoading" class="picker-skeleton-list" aria-hidden="true">
              <div v-for="slot in 3" :key="slot" class="picker-skeleton-row">
                <span class="picker-skeleton-avatar" />
                <span class="picker-skeleton-lines">
                  <span class="picker-skeleton-bar picker-skeleton-bar--title" />
                  <span class="picker-skeleton-bar picker-skeleton-bar--meta" />
                </span>
              </div>
            </div>

            <div
              v-else-if="items.length === 0"
              class="picker-empty-state"
              role="status"
            >
              <M3eIconBadge tone="surface" size="46px" icon-size="22px" :animate-on-hover="false" aria-hidden="true">
                <m3e-icon :name="search.trim() ? 'search_off' : 'key_off'" />
              </M3eIconBadge>
              <strong class="picker-stage-heading">
                {{ search.trim() ? tr("没有匹配的登录项") : tr("密码库中没有可用的登录项") }}
              </strong>
              <p class="picker-stage-copy">
                {{ search.trim() ? tr("换个关键词试试。") : tr("请先在 Monica 中添加登录账号，再返回网页重新选择输入框。") }}
              </p>
              <m3e-button v-if="search.trim()" variant="tonal" type="button" :disabled="interactionDisabled" @click="clearSearch">
                <m3e-icon slot="icon" name="clear" aria-hidden="true" />
                {{ tr("清除搜索") }}
              </m3e-button>
            </div>

            <template v-else>
              <div
                class="picker-list"
                role="radiogroup"
                :aria-label="tr('选择要填写的账号')"
              >
                <PickerAccountRow
                  v-for="(item, index) in items"
                  :key="item.id"
                  :item="item"
                  :selected="selectedItemId === item.id"
                  :filling="fillingItemId === item.id"
                  :disabled="interactionDisabled"
                  :tab-index="rowTabIndex(item, index)"
                  @select="selectItem"
                  @navigate="navigateRows(index, $event)"
                />
              </div>

              <nav
                v-if="pageCount > 1"
                class="picker-pagination"
                :aria-label="tr('分页')"
              >
                <button
                  type="button"
                  class="picker-page-btn"
                  :disabled="interactionDisabled || page <= 1"
                  @click="changePage(page - 1)"
                >
                  <m3e-icon name="arrow_back" aria-hidden="true" />
                  <span>{{ tr("上一页") }}</span>
                </button>
                <span class="picker-page-status" role="status">
                  {{ tr("第 {0} / {1} 页", { 0: page, 1: pageCount }) }}
                </span>
                <button
                  type="button"
                  class="picker-page-btn"
                  :disabled="interactionDisabled || page >= pageCount"
                  @click="changePage(page + 1)"
                >
                  <span>{{ tr("下一页") }}</span>
                  <m3e-icon name="arrow_forward" aria-hidden="true" />
                </button>
              </nav>
            </template>
          </div>
        </main>

        <footer
          v-if="viewState === 'picker-ready' || viewState === 'picker-filling'"
          class="picker-footer"
        >
          <label
            v-choice-label
            class="picker-associate-toggle"
            :class="{ 'is-checked': associateOrigin, 'is-disabled': interactionDisabled }"
          >
            <m3e-checkbox
              :checked.prop="associateOrigin"
              :disabled="interactionDisabled"
              @input="onAssociateInput"
              @change="onAssociateInput"
            />
            <span class="picker-associate-copy">
              <span class="picker-associate-label">{{ tr("同时关联此网站") }}</span>
              <span class="picker-associate-hint">{{ tr("填充成功后将此网站保存到所选账号") }}</span>
            </span>
          </label>

          <div class="picker-footer-bar">
            <p v-if="selectedItem" class="picker-selection-summary" :title="selectedItem.title">
              <span class="picker-selection-dot" aria-hidden="true" />
              <span class="picker-selection-name">{{ tr("已选择：{0}", { 0: selectedItem.title }) }}</span>
            </p>
            <div class="picker-footer-actions">
              <m3e-button
                variant="text"
                type="button"
                class="picker-cancel-btn"
                :disabled="viewState === 'picker-filling' || closing"
                @click="cancelAndClose"
              >
                {{ tr("取消") }}
              </m3e-button>
              <m3e-button
                variant="filled"
                type="button"
                class="picker-fill-btn"
                :disabled="!canSubmitFill"
                @click="submitFill"
              >
                <m3e-loading-indicator
                  v-if="viewState === 'picker-filling'"
                  slot="icon"
                  class="inline-loading-indicator"
                  aria-hidden="true"
                />
                <m3e-icon v-else slot="icon" name="arrow_forward" aria-hidden="true" />
                {{ viewState === "picker-filling" ? tr("填充中") : tr("填充") }}
              </m3e-button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  </m3e-theme>
</template>
