<script setup lang="ts">
import { materialSelectTag, materialOptionTag } from "../lib/material-controls";
import { tr, locale } from '../i18n';

import { computed, onBeforeUnmount, ref, watch } from "vue";
import { filterSteamConfirmations, filterSteamInventory, steamConfirmationType, submitSteamReview } from '../providers/steam/steam-review';
import type { TotpItem } from "../core/model";
import { resolveSteamSellerReceive, type SteamBatchPriceMode } from "../providers/steam/steam-market";
import { vaultClient } from "../runtime/client";
import type { SteamAuthorizedDevice, SteamConfirmation, SteamInventoryOverview, SteamInventoryPage, SteamMarketListingsPage, SteamMarketQuote, SteamMiniProfileBackground, SteamPendingLogin } from "../runtime/messages";
import TotpCodeCell from "./TotpCodeCell.vue";
import { parseSteamQrChallenge } from "../core/steam-qr";

export type SteamTab = "approvals" | "inventory" | "market" | "devices";
type InventoryItem = SteamInventoryPage["items"][number];
type MarketListing = SteamMarketListingsPage["items"][number];

const props = defineProps<{ item: TotpItem; query?: string; compactHeader?: boolean }>();
const activeTab = defineModel<SteamTab>("activeTab", { default: "approvals" });
const busy = ref("");
const writing = computed(() => ["decision", "sell", "cancel-listings"].includes(busy.value) || busy.value.startsWith("revoke:"));
const error = ref("");
const notice = ref("");

const confirmations = ref<SteamConfirmation[]>([]);
const pendingLogins = ref<SteamPendingLogin[]>([]);
const approvalsLoaded = ref(false);

const devices = ref<SteamAuthorizedDevice[]>([]);
const devicesLoaded = ref(false);

const inventoryOverview = ref<SteamInventoryOverview>();
const inventoryItems = ref<InventoryItem[]>([]);
const inventoryLoaded = ref(false);
const selectedGameKey = ref("");
const inventoryCursor = ref<string>();
const inventoryHasMore = ref(false);
const selectedAssetIds = ref<string[]>([]);
const quotes = ref<Record<string, SteamMarketQuote>>({});
const priceMode = ref<SteamBatchPriceMode>("lowest-listing");
const manualReceive = ref<number>();
const autoConfirm = ref(false);

const listings = ref<MarketListing[]>([]);
const listingsLoaded = ref(false);
const listingsStart = ref(0);
const listingsHasMore = ref(false);
const selectedListingIds = ref<string[]>([]);
const profileBackground = ref<SteamMiniProfileBackground>();
const profileLoaded = ref(false);
const revokeTarget = ref<SteamAuthorizedDevice>();
const revokeAccountName = ref(props.item.accountName || "");
const revokePassword = ref("");
const search = ref('');
const tradableOnly = ref(false);
const marketableOnly = ref(false);
const inventoryStale = ref(false);
const listingsStale = ref(false);
const confirmationsStale = ref(false);
const loginStatus = ref('');
const loginFailed = ref(false);
const confirmationType = ref('');
const selectedConfirmations = ref<string[]>([]);
const reviewRows = ref<SteamConfirmation[]>([]);
const loginReview = ref<Pick<SteamPendingLogin, 'clientId' | 'version'> & Partial<SteamPendingLogin>>();
const rememberDevice = ref(false);
const details = ref('');
const loadingDetails = ref(false);
let reviewRevision = 0;
let active = true;

const needle = computed(() => (search.value || props.query || '').trim().toLocaleLowerCase());
const selectedGame = computed(() => inventoryOverview.value?.games.find((game) => gameKey(game.appId, game.contextId) === selectedGameKey.value));
const selectedInventoryItems = computed(() => filteredInventory.value.filter(item => item.marketable && selectedAssetIds.value.includes(item.assetId)));
const confirmationResults = computed(() => filterSteamConfirmations(confirmations.value, needle.value, confirmationType.value));
const filteredConfirmations = computed(() => confirmationResults.value.items);
const selectedRows = computed(() => filteredConfirmations.value.filter(row => selectedConfirmations.value.includes(row.id)));
const reviewing = computed(() => Boolean(loginReview.value || reviewRows.value.length));
const accountLabel = computed(() => [props.item.accountName || props.item.title, props.item.steamId].filter(Boolean).join(' · '));
const filteredLogins = computed(() => pendingLogins.value.filter((entry) => matches(`${entry.deviceName} ${entry.ip} ${entry.city} ${entry.country}`)));
const filteredDevices = computed(() => devices.value.filter((entry) => matches(`${entry.description} ${entry.firstSeen?.location || ""} ${entry.lastSeen?.location || ""}`)));
const filteredInventory = computed(() => filterSteamInventory(inventoryItems.value, needle.value, tradableOnly.value, marketableOnly.value));
const filteredListings = computed(() => listings.value.filter((entry) => matches(`${entry.name} ${entry.marketHashName} ${entry.listingId}`)));

function matches(value: string): boolean {
  return !needle.value || value.toLocaleLowerCase().includes(needle.value);
}

function gameKey(appId: number, contextId: string): string {
  return `${appId}:${contextId}`;
}

function closeReview() {
  reviewRevision++;
  loginReview.value = undefined;
  reviewRows.value = [];
  details.value = '';
  loadingDetails.value = rememberDevice.value = false;
}

function clearSelection() {
  selectedConfirmations.value = [];
  selectedListingIds.value = [];
  selectedAssetIds.value = [];
  autoConfirm.value = false;
  closeReview();
}

watch([needle, confirmationType, tradableOnly, marketableOnly], clearSelection, { flush: 'sync' });
watch(needle, () => { confirmationType.value = ''; });
onBeforeUnmount(() => {
  active = false;
  clearSelection();
  closeDeviceRevocation();
});

function selectTab(tab: SteamTab) {
  if (busy.value || tab === activeTab.value) return;
  clearSelection();
  closeDeviceRevocation();
  activeTab.value = tab;
  clearFeedback();
  loadTab(tab);
}

function loadTab(tab: SteamTab) {
  if (!active || busy.value) return;
  if (tab === 'approvals' && (!approvalsLoaded.value || confirmationsStale.value)) void loadApprovals();
  if (tab === 'inventory' && (!inventoryLoaded.value || inventoryStale.value)) void loadInventoryOverview();
  if (tab === 'market' && (!listingsLoaded.value || listingsStale.value)) void loadListings(true);
  if (tab === 'devices' && !devicesLoaded.value) void loadDevices();
}

defineExpose({ writing, loadActiveTab: () => loadTab(activeTab.value) });

async function loadApprovals(checkLoginOnly = false) {
  if (busy.value) return;
  busy.value = checkLoginOnly ? 'login-status' : 'approvals';
  clearFeedback();
  clearSelection();
  try {
    // Read independently: an OTP item may support login checks but lack mobile confirmations.
    try {
      pendingLogins.value = await vaultClient.listSteamPendingLogins(props.item.id);
      loginStatus.value = tr('已登录');
      loginFailed.value = false;
    } catch (cause) {
      pendingLogins.value = [];
      loginFailed.value = true;
      loginStatus.value = cause instanceof Error && [tr('Steam 登录已过期，请重新登录。'), tr('此验证器没有 Steam 登录会话。')].includes(cause.message)
        ? cause.message : tr('无法验证 Steam 登录状态，请检查网络后重试。');
    }
    if (!active || checkLoginOnly) return;
    confirmations.value = await vaultClient.listSteamConfirmations(props.item.id);
    confirmationsStale.value = false;
    confirmationType.value = '';
    approvalsLoaded.value = true;
  } catch (cause) {
    confirmationsStale.value = confirmations.value.length > 0;
    setError(cause, tr('无法读取 Steam 待批准操作。'));
  } finally { busy.value = ''; }
}

function toggleConfirmation(id: string) {
  selectedConfirmations.value = selectedConfirmations.value.includes(id)
    ? selectedConfirmations.value.filter(value => value !== id) : [...selectedConfirmations.value, id];
}

async function reviewConfirmations(rows: SteamConfirmation[]) {
  if (busy.value || confirmationsStale.value || !rows.length) return;
  closeReview();
  clearFeedback();
  reviewRows.value = [...rows];
  if (rows.length !== 1) return;
  const revision = reviewRevision;
  loadingDetails.value = true;
  try {
    const text = await vaultClient.getSteamConfirmationDetails(props.item.id, rows[0].id);
    if (revision === reviewRevision) details.value = text || '';
  } catch {
    // Keep the authenticated list summary visible when Steam has no readable detail page.
  } finally {
    if (revision === reviewRevision) loadingDetails.value = false;
  }
}

async function decideReview(accept: boolean) {
  if (busy.value || loadingDetails.value || !reviewing.value) return;
  const { id: itemId, steamId } = props.item;
  const rows = reviewRows.value;
  const login = loginReview.value;
  const revision = reviewRevision;
  const current = () => active && revision === reviewRevision && itemId === props.item.id && steamId === props.item.steamId;
  if (!login && (confirmationsStale.value || !rows.every(row => filteredConfirmations.value.includes(row)))) return;
  const count = login ? 1 : rows.length;
  const prompt = accept ? tr('确定批准账号 {0} 的 {1} 项请求吗？', { 0: accountLabel.value, 1: count })
    : tr('确定拒绝账号 {0} 的 {1} 项请求吗？', { 0: accountLabel.value, 1: count });
  if (!window.confirm(prompt) || !current()) return;
  busy.value = 'decision';
  clearFeedback();
  let completed = 0;
  try {
    if (login) {
      const input = { clientId: login.clientId, version: login.version };
      if (!await vaultClient.respondSteamLogin(itemId, input, accept, accept && rememberDevice.value)) {
        throw new Error(tr('Steam 没有接受该登录操作。'));
      }
      pendingLogins.value = pendingLogins.value.filter(row => row.clientId !== login.clientId);
      notice.value = accept ? tr('登录请求已批准。') : tr('登录请求已拒绝。');
    } else {
      const success = await submitSteamReview(rows, current,
        row => vaultClient.respondSteamConfirmation(itemId, row, accept),
        row => {
          confirmations.value = confirmations.value.filter(entry => entry.id !== row.id);
          completed++;
        });
      if (!success) throw new Error(tr('Steam 没有接受该确认操作。'));
      notice.value = tr('已处理 {0} 项 Steam 确认。', { 0: completed });
    }
  } catch (cause) {
    if (login) {
      pendingLogins.value = [];
      setError(cause, tr('Steam 登录操作失败。'));
    } else {
      confirmationsStale.value = true;
      notice.value = tr('已处理 {0} 项 Steam 确认。', { 0: completed });
      setError(cause, tr('Steam 交易操作失败。'));
    }
  } finally {
    if (current()) clearSelection();
    busy.value = '';
  }
}

function reviewLogin(login: Pick<SteamPendingLogin, 'clientId' | 'version'> & Partial<SteamPendingLogin>) {
  clearSelection();
  clearFeedback();
  loginReview.value = login;
}

function approveQrLogin() {
  const raw = window.prompt(tr('粘贴 Steam 登录二维码链接'));
  if (!raw?.trim()) return;
  const challenge = parseSteamQrChallenge(raw);
  if (!challenge) return void (error.value = tr('无法识别 Steam 登录二维码链接。'));
  const pending = pendingLogins.value.find(row => row.clientId === challenge.clientId && row.version === challenge.version);
  reviewLogin(pending ?? challenge);
}

async function loadDevices() {
  busy.value = "devices";
  clearFeedback();
  try {
    devices.value = await vaultClient.listSteamAuthorizedDevices(props.item.id);
    devicesLoaded.value = true;
  } catch (cause) { setError(cause, tr('无法读取 Steam 授权设备。')); }
  finally { busy.value = ""; }
}

async function loadInventoryOverview() {
  busy.value = 'inventory-overview';
  clearFeedback();
  clearSelection();
  quotes.value = {};
  try {
    const overview = await vaultClient.getSteamInventoryOverview(props.item.id);
    if (!active) return;
    const game = overview.games.find(row => gameKey(row.appId, row.contextId) === selectedGameKey.value) ?? overview.games[0];
    const key = game ? gameKey(game.appId, game.contextId) : '';
    if (key !== selectedGameKey.value || !game) resetInventory();
    inventoryOverview.value = overview;
    selectedGameKey.value = key;
    inventoryLoaded.value = true;
    if (game) await loadInventoryItems(true);
  } catch (cause) {
    inventoryStale.value = inventoryLoaded.value;
    setError(cause, tr('无法读取 Steam 库存。'));
  } finally { busy.value = ''; }
}

function resetInventory() {
  clearSelection();
  quotes.value = {};
  inventoryItems.value = [];
  inventoryStale.value = inventoryHasMore.value = false;
  inventoryCursor.value = undefined;
}

async function changeInventoryGame(event: Event) {
  if (busy.value) return;
  selectedGameKey.value = (event.target as HTMLSelectElement).value;
  resetInventory();
  await loadInventoryItems(true);
}

async function loadInventoryItems(reset: boolean) {
  const game = selectedGame.value;
  if (!game) return;
  busy.value = 'inventory-items';
  clearFeedback();
  try {
    const page = await vaultClient.listSteamInventoryItems(props.item.id, {
      appId: game.appId,
      contextId: game.contextId,
      language: locale.value,
      startAssetId: reset ? undefined : inventoryCursor.value,
      count: 100
    });
    if (!active || game !== selectedGame.value) return;
    inventoryItems.value = mergeInventoryItems(reset ? [] : inventoryItems.value, page.items);
    inventoryCursor.value = page.lastAssetId;
    inventoryHasMore.value = page.hasMore;
    inventoryStale.value = false;
  } catch (cause) {
    inventoryStale.value = Boolean(inventoryItems.value.length);
    clearSelection();
    setError(cause, tr('无法读取 Steam 库存项目。'));
  } finally { busy.value = ''; }
}

function mergeInventoryItems(existing: InventoryItem[], incoming: InventoryItem[]): InventoryItem[] {
  const known = new Set(existing.map((entry) => entry.assetId));
  const result = [...existing];
  for (const item of incoming) {
    if (!known.has(item.assetId)) result.push(item);
    known.add(item.assetId);
  }
  return result;
}

function toggleAsset(assetId: string) {
  selectedAssetIds.value = selectedAssetIds.value.includes(assetId) ? selectedAssetIds.value.filter((value) => value !== assetId) : [...selectedAssetIds.value, assetId];
}

async function loadSelectedQuotes() {
  if (busy.value || inventoryStale.value) return;
  const wallet = inventoryOverview.value?.wallet;
  if (!wallet || !selectedInventoryItems.value.length) return void (error.value = tr('请先选择可出售的库存项目。'));
  busy.value = "quotes";
  clearFeedback();
  try {
    for (const item of selectedInventoryItems.value) {
      if (!active) return;
      quotes.value = { ...quotes.value, [item.assetId]: await vaultClient.getSteamMarketQuote(props.item.id, { appId: item.appId, marketHashName: item.marketHashName, currency: wallet.currency }) };
    }
    notice.value = tr('已读取 {0} 项市场报价。', { 0: selectedInventoryItems.value.length });
  } catch (cause) { setError(cause, tr('无法读取所选项目的市场报价。')); }
  finally { busy.value = ""; }
}

async function sellSelectedItems() {
  if (busy.value || inventoryStale.value) return;
  const wallet = inventoryOverview.value?.wallet;
  if (!wallet || !selectedInventoryItems.value.length) return void (error.value = tr('请先选择可出售的库存项目。'));
  const entries = selectedInventoryItems.value.flatMap((item) => {
    const priceReceive = resolveSteamSellerReceive(priceMode.value, quotes.value[item.assetId], wallet, item.publisherFeePercent, manualReceive.value);
    return priceReceive ? [{ appId: item.appId, contextId: item.contextId, assetId: item.assetId, priceReceive }] : [];
  });
  if (entries.length !== selectedInventoryItems.value.length) return void (error.value = priceMode.value === "manual" ? tr('请输入有效的卖家实收金额。') : tr('请先读取全部所选项目的市场报价。'));
  const autoConfirmText = autoConfirm.value ? tr('，并自动批准本次新增的市场挂单确认') : "";
  if (!window.confirm(tr('确定出售 {0} 个 Steam 库存项目{1}吗？', { 0: entries.length, 1: autoConfirmText }))) return;
  busy.value = "sell";
  clearFeedback();
  try {
    const result = await vaultClient.sellSteamMarketItems(props.item.id, entries, autoConfirm.value);
    listingsStale.value = listingsLoaded.value;
    confirmationsStale.value = approvalsLoaded.value;
    const succeeded = new Set(result.items.filter((entry) => entry.success).map((entry) => entry.assetId));
    inventoryItems.value = inventoryItems.value.filter((entry) => !succeeded.has(entry.assetId));
    selectedAssetIds.value = selectedAssetIds.value.filter((assetId) => !succeeded.has(assetId));
    const failed = result.items.length - succeeded.size;
    notice.value = tr('已提交 {0} 项出售{1}。', { 0: succeeded.size, 1: result.approvedConfirmationIds.length ? tr('，自动批准 {0} 项市场确认', { 0: result.approvedConfirmationIds.length }) : "" });
    if (failed) error.value = tr('{0} 项出售失败，请检查价格或重新加载库存。', { 0: failed });
  } catch (cause) {
    inventoryStale.value = true;
    clearSelection();
    setError(cause, tr('Steam 批量出售失败。'));
  }
  finally { busy.value = ""; }
}

async function loadListings(reset: boolean) {
  if (reset) selectedListingIds.value = [];
  busy.value = "listings";
  clearFeedback();
  try {
    const page = await vaultClient.listSteamMarketListings(props.item.id, { start: reset ? 0 : listingsStart.value, language: locale.value, count: 100 });
    listingsStale.value = false;
    listings.value = reset ? page.items : [...listings.value, ...page.items.filter((entry) => !listings.value.some((known) => known.listingId === entry.listingId))];
    listingsStart.value = page.nextStart;
    listingsHasMore.value = page.hasMore;
    listingsLoaded.value = true;
  } catch (cause) {
    listingsStale.value = listingsLoaded.value;
    selectedListingIds.value = [];
    setError(cause, tr('无法读取 Steam 市场挂单。'));
  }
  finally { busy.value = ""; }
}

function toggleListing(listingId: string) {
  selectedListingIds.value = selectedListingIds.value.includes(listingId) ? selectedListingIds.value.filter((value) => value !== listingId) : [...selectedListingIds.value, listingId];
}

async function cancelSelectedListings() {
  if (busy.value || listingsStale.value || !selectedListingIds.value.length) return;
  const { id: itemId, steamId } = props.item;
  const requestedCount = selectedListingIds.value.length;
  if (!window.confirm(tr('确定撤销 {0} 个 Steam 市场挂单吗？', { 0: requestedCount }))) return;
  busy.value = "cancel-listings";
  clearFeedback();
  try {
    const cancelled: string[] = [];
    for (const listingId of selectedListingIds.value) {
      if (!active || itemId !== props.item.id || steamId !== props.item.steamId) return;
      if (await vaultClient.cancelSteamMarketListing(itemId, listingId)) cancelled.push(listingId);
    }
    inventoryStale.value = inventoryLoaded.value;
    listings.value = listings.value.filter((entry) => !cancelled.includes(entry.listingId));
    selectedListingIds.value = selectedListingIds.value.filter((listingId) => !cancelled.includes(listingId));
    notice.value = tr('已撤销 {0} 个市场挂单。', { 0: cancelled.length });
    if (cancelled.length < requestedCount) error.value = tr('部分挂单撤销失败，请刷新后重试。');
  } catch (cause) {
    listingsStale.value = true;
    selectedListingIds.value = [];
    setError(cause, tr('Steam 挂单撤销失败。'));
  }
  finally { busy.value = ""; }
}

async function loadProfileBackground() {
  busy.value = "profile";
  clearFeedback();
  try {
    profileBackground.value = await vaultClient.getSteamMiniProfileBackground(props.item.id);
    profileLoaded.value = true;
    if (!profileBackground.value) notice.value = tr('该 Steam 账号没有可用的迷你资料背景。');
  } catch (cause) { setError(cause, tr('无法读取 Steam 迷你资料背景。')); }
  finally { busy.value = ""; }
}

function openDeviceRevocation(device: SteamAuthorizedDevice) {
  if (device.isCurrent) return;
  clearFeedback();
  revokeTarget.value = device;
  revokeAccountName.value = props.item.accountName || revokeAccountName.value;
  revokePassword.value = "";
}

function closeDeviceRevocation() {
  revokeTarget.value = undefined;
  revokePassword.value = "";
}

async function submitDeviceRevocation() {
  const target = revokeTarget.value;
  const accountName = revokeAccountName.value.trim();
  let password = revokePassword.value;
  if (!target || !accountName || !password) return void (error.value = tr('请输入 Steam 账号名和密码。'));
  if (!window.confirm(tr('确定撤销“{0}”的 Steam 授权吗？', { 0: target.description || tr('设备 …{0}', { 0: target.tokenId.slice(-6) }) }))) return;
  busy.value = `revoke:${target.tokenId}`;
  clearFeedback();
  revokePassword.value = "";
  try {
    await vaultClient.revokeSteamAuthorizedDevice(props.item.id, { tokenId: target.tokenId, accountName, password });
    devices.value = devices.value.filter((device) => device.tokenId !== target.tokenId);
    revokeTarget.value = undefined;
    notice.value = tr('Steam 授权设备已撤销。');
  } catch (cause) { setError(cause, tr('Steam 授权设备撤销失败。')); }
  finally {
    // eslint-disable-next-line no-useless-assignment -- deliberate wipe of the plaintext password to shorten memory retention
    password = "";
    revokePassword.value = "";
    busy.value = "";
  }
}

function clearFeedback() {
  error.value = "";
  notice.value = "";
}

function setError(cause: unknown, fallback: string) {
  error.value = cause instanceof Error ? cause.message : fallback;
}

function formatDeviceTime(seconds?: number): string {
  return seconds ? new Date(seconds * 1000).toLocaleString(locale.value) : tr('未知时间');
}
</script>

<template>
  <article class="steam-account-panel">
    <header class="steam-account-header" :class="{ 'steam-account-header--compact': compactHeader }">
      <div class="steam-account-identity">
        <span class="steam-account-label">Steam Guard</span>
        <h2 v-if="!compactHeader">{{ item.title }}</h2>
        <small class="steam-account-id">{{ item.steamId || tr('SteamID 未识别') }}</small>
        <div class="steam-row-actions">
          <m3e-button variant="text" :disabled="Boolean(busy) || reviewing" @click="loadApprovals(true)">
            <m3e-icon slot="icon" name="sync" />{{ busy === 'login-status' ? tr('正在检查…') : tr('检查登录状态') }}
          </m3e-button>
          <small v-if="loginStatus" :role="loginFailed ? 'alert' : 'status'">{{ loginStatus }}</small>
        </div>
      </div>
      <div class="steam-account-visual">
        <div class="steam-code-well">
          <TotpCodeCell :item="item" allow-use />
        </div>
        <video v-if="profileBackground" :src="profileBackground.preferredUrl" autoplay muted loop playsinline :aria-label="tr('Steam 迷你资料背景')"></video>
        <m3e-icon-button v-else class="steam-bg-trigger" :aria-label="tr('加载 Steam 迷你资料背景')" :title="tr('加载 Steam 迷你资料背景')" :disabled="Boolean(busy) || profileLoaded" @click="loadProfileBackground"><m3e-icon name="animated_images"></m3e-icon></m3e-icon-button>
      </div>
    </header>

    <m3e-tabs variant="primary" stretch class="steam-tabs-m3" :aria-label="tr('Steam 账号功能')">
      <m3e-tab v-for="tab in ([['approvals', 'approval', '批准'], ['inventory', 'inventory_2', '库存'], ['market', 'storefront', '市场'], ['devices', 'devices', '设备']] as const)" :key="tab[0]" :disabled="Boolean(busy)" :selected.prop="activeTab === tab[0]" @input="selectTab(tab[0])"><m3e-icon slot="icon" :name="tab[1]"></m3e-icon><span>{{ tr(tab[2]) }}</span></m3e-tab>
    </m3e-tabs>

    <m3e-form-field v-if="!reviewing" v-field-label variant="filled" hide-required-marker hide-subscript="always" class="steam-field">
      <label slot="label">{{ tr('搜索当前分类') }}</label>
      <m3e-icon slot="prefix" name="search" aria-hidden="true" />
      <input v-model="search" type="search" autocomplete="off" :disabled="Boolean(busy)" :aria-label="tr('搜索当前分类')" />
    </m3e-form-field>
    <p v-if="notice" class="steam-notice" aria-live="polite"><m3e-icon name="check_circle"></m3e-icon>{{ notice }}</p>
    <p v-if="error && error !== loginStatus" class="steam-action-error" role="alert"><m3e-icon name="error"></m3e-icon>{{ error }}</p>
    <p v-if="activeTab === 'inventory' && inventoryStale || activeTab === 'market' && listingsStale || activeTab === 'approvals' && confirmationsStale"
      class="steam-action-error" role="alert"><m3e-icon name="history" />{{ tr('正在显示旧数据，请刷新后再操作。') }}</p>

    <section v-if="activeTab === 'approvals'" class="steam-tab-panel" role="tabpanel">
      <section v-if="reviewing" class="steam-card-group steam-review" aria-labelledby="steam-review-title">
        <header class="steam-card-group-head">
          <m3e-icon name="verified_user" aria-hidden="true" />
          <h4 id="steam-review-title">{{ loginReview ? tr('登录请求') : tr('核对所选请求') }}</h4>
          <m3e-icon-button :aria-label="tr('关闭')" :disabled="Boolean(busy)" @click="closeReview"><m3e-icon name="close" /></m3e-icon-button>
        </header>
        <strong>{{ accountLabel }}</strong>
        <template v-if="loginReview">
          <span>{{ loginReview.deviceName || tr('Steam 登录设备') }} · #{{ loginReview.clientId }}</span>
          <span v-if="loginReview.ip || loginReview.city || loginReview.country">{{ [loginReview.ip, loginReview.city, loginReview.country].filter(Boolean).join(' · ') }}</span>
          <label v-choice-label class="steam-toggle">
            <m3e-checkbox :checked.prop="rememberDevice" :disabled="Boolean(busy)" @input="rememberDevice = ($event.target as HTMLInputElement).checked" />
            <span>{{ tr('记住此设备') }}</span>
          </label>
        </template>
        <ul v-else class="steam-item-list">
          <li v-for="row in reviewRows" :key="row.id">
            <span class="steam-list-copy">
              <strong>{{ row.headline || tr('待确认操作') }}</strong>
              <small>{{ steamConfirmationType(row) }} · #{{ row.id }} · {{ formatDeviceTime(row.creationTime) }}</small>
              <span v-if="row.summary">{{ row.summary }}</span>
              <template v-if="reviewRows.length === 1">
                <small v-if="loadingDetails" role="status">{{ tr('正在加载…') }}</small>
                <small v-else-if="!details">{{ tr('Steam 暂未提供可显示的详情。') }}</small>
                <span v-else-if="details !== row.summary">{{ details }}</span>
              </template>
            </span>
          </li>
        </ul>
        <small>{{ tr('仅批准你本人发起并已核对的请求。') }}</small>
        <div class="steam-row-actions">
          <m3e-button variant="filled" :disabled="Boolean(busy) || loadingDetails" @click="decideReview(true)">{{ tr('批准请求') }}</m3e-button>
          <m3e-button variant="tonal" :disabled="Boolean(busy) || loadingDetails" @click="decideReview(false)">{{ tr('拒绝') }}</m3e-button>
          <m3e-button variant="text" :disabled="Boolean(busy)" @click="closeReview">{{ tr('取消') }}</m3e-button>
        </div>
      </section>
      <template v-else>
        <div class="steam-panel-toolbar">
          <div class="steam-toolbar-copy">
            <h3>{{ tr('待批准操作') }}</h3>
            <small v-if="approvalsLoaded">{{ tr('{0} 项交易确认 · {1} 项登录请求', { 0: confirmations.length, 1: pendingLogins.length }) }}</small>
          </div>
          <div class="steam-toolbar-actions">
            <m3e-button class="steam-qr-action" variant="tonal" :disabled="Boolean(busy)" @click="approveQrLogin"><m3e-icon slot="icon" name="qr_code_scanner" />{{ tr('粘贴二维码') }}</m3e-button>
            <m3e-icon-button :aria-label="tr('刷新待批准操作')" :disabled="Boolean(busy)" @click="loadApprovals()"><m3e-icon name="refresh" /></m3e-icon-button>
          </div>
        </div>
        <div v-if="busy === 'approvals'" class="steam-loading" aria-live="polite">{{ tr('正在读取 Steam 待批准操作…') }}</div>
        <div v-else class="steam-split-list">
          <section class="steam-card-group">
            <header class="steam-card-group-head">
              <m3e-icon name="receipt_long" aria-hidden="true" />
              <h4>{{ tr('交易确认') }}</h4>
              <span class="steam-count-pill">{{ filteredConfirmations.length }}</span>
            </header>
            <m3e-form-field v-if="confirmations.length" v-field-label variant="filled" hide-required-marker hide-subscript="always" class="steam-field">
              <label slot="label">{{ tr('确认类型') }}</label>
              <component :is="materialSelectTag" :disabled="Boolean(busy)" @change="confirmationType = ($event.target as HTMLSelectElement).value">
                <component :is="materialOptionTag" value="" :selected.prop="!confirmationResults.activeType">{{ tr('全部类型') }} ({{ confirmationResults.total }})</component>
                <component :is="materialOptionTag" v-for="[type, count] in confirmationResults.counts" :key="type" :value="type" :selected.prop="type === confirmationResults.activeType">{{ type }} ({{ count }})</component>
              </component>
            </m3e-form-field>
            <div v-if="filteredConfirmations.length && !confirmationsStale" class="steam-row-actions">
              <m3e-button variant="text" :disabled="Boolean(busy)" @click="selectedConfirmations = selectedRows.length === filteredConfirmations.length ? [] : filteredConfirmations.map(row => row.id)">
                {{ selectedRows.length === filteredConfirmations.length ? tr('取消选择当前结果') : tr('全选当前结果') }}
              </m3e-button>
              <m3e-button v-if="selectedRows.length" variant="tonal" :disabled="Boolean(busy)" @click="reviewConfirmations(selectedRows)">{{ tr('核对所选请求') }} ({{ selectedRows.length }})</m3e-button>
            </div>
            <ul v-if="filteredConfirmations.length" class="steam-item-list">
              <li v-for="row in filteredConfirmations" :key="row.id">
                <label v-choice-label class="steam-select-control">
                  <m3e-checkbox :checked.prop="selectedConfirmations.includes(row.id)" :disabled="Boolean(busy) || confirmationsStale"
                    :aria-label="tr('选择{0}', { 0: row.headline || row.id })" @input="toggleConfirmation(row.id)" />
                </label>
                <span class="steam-list-copy"><strong>{{ row.headline || tr('待确认操作') }}</strong><small>{{ steamConfirmationType(row) }} · {{ row.summary || '#' + row.id }}</small></span>
                <m3e-button variant="tonal" :disabled="Boolean(busy) || confirmationsStale" @click="reviewConfirmations([row])">{{ tr('查看详情') }}</m3e-button>
              </li>
            </ul>
            <p v-else class="steam-empty">{{ approvalsLoaded ? tr('暂无匹配的交易确认') : tr('刷新待批准操作') }}</p>
          </section>
          <section class="steam-card-group">
            <header class="steam-card-group-head">
              <m3e-icon name="login" aria-hidden="true" />
              <h4>{{ tr('登录请求') }}</h4>
              <span class="steam-count-pill">{{ filteredLogins.length }}</span>
            </header>
            <ul v-if="filteredLogins.length" class="steam-item-list">
              <li v-for="login in filteredLogins" :key="login.clientId">
                <span class="steam-list-icon"><m3e-icon name="login" /></span>
                <span class="steam-list-copy"><strong>{{ login.deviceName || tr('Steam 登录设备') }}</strong><small>{{ [login.ip, login.city, login.country].filter(Boolean).join(' · ') || tr('待批准登录') }}</small></span>
                <m3e-button variant="tonal" :disabled="Boolean(busy)" @click="reviewLogin(login)">{{ tr('查看详情') }}</m3e-button>
              </li>
            </ul>
            <p v-else class="steam-empty">{{ !loginStatus || loginFailed ? tr('检查登录状态') : tr('暂无匹配的登录请求') }}</p>
          </section>
        </div>
      </template>
    </section>

    <section v-else-if="activeTab === 'inventory'" class="steam-tab-panel" role="tabpanel">
      <div class="steam-panel-toolbar"><div class="steam-toolbar-copy"><h3>{{ tr('库存') }}</h3><small>{{ tr('{0} 个游戏 · {1} 个已加载项目', { 0: inventoryOverview?.games.length || 0, 1: inventoryItems.length }) }}</small></div><m3e-icon-button :aria-label="tr('刷新 Steam 库存')" :disabled="Boolean(busy)" @click="loadInventoryOverview"><m3e-icon name="refresh"></m3e-icon></m3e-icon-button></div>
      <div v-if="inventoryOverview?.games.length" class="steam-inventory-controls">
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="steam-field">
          <label slot="label">{{ tr('游戏与库存') }}</label>
          <component :is="materialSelectTag" :disabled="Boolean(busy)" @change="changeInventoryGame">
            <component :is="materialOptionTag" v-for="game in inventoryOverview.games" :key="gameKey(game.appId, game.contextId)"
              :selected.prop="selectedGameKey === gameKey(game.appId, game.contextId)" :value="gameKey(game.appId, game.contextId)">
              {{ game.name }} · {{ game.contextName }}（{{ game.itemCount }}）
            </component>
          </component>
        </m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="steam-field"><label slot="label">{{ tr('定价方式') }}</label><component :is="materialSelectTag" @input="priceMode = ($event.target as HTMLElement &amp; { value: SteamBatchPriceMode }).value"  :disabled="Boolean(busy)"><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('lowest-listing')" value="lowest-listing">{{ tr('最低挂单价') }}</component><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('median')" value="median">{{ tr('中位价') }}</component><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('recent-high')" value="recent-high">{{ tr('近期最高价') }}</component><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('recent-low')" value="recent-low">{{ tr('近期最低价') }}</component><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('manual')" value="manual">{{ tr('手动实收价') }}</component></component></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker v-if="priceMode === 'manual'" class="steam-field"><label slot="label">{{ tr('卖家实收') }}</label><input v-model.number="manualReceive" type="number" inputmode="numeric" min="1" step="1" /></m3e-form-field>
        <div class="steam-row-actions steam-inventory-filters">
          <label v-choice-label class="steam-toggle">
            <m3e-checkbox :checked.prop="tradableOnly" :disabled="Boolean(busy)" @input="tradableOnly = ($event.target as HTMLInputElement).checked" />
            <span>{{ tr('可交易') }}</span>
          </label>
          <label v-choice-label class="steam-toggle">
            <m3e-checkbox :checked.prop="marketableOnly" :disabled="Boolean(busy)" @input="marketableOnly = ($event.target as HTMLInputElement).checked" />
            <span>{{ tr('可上架') }}</span>
          </label>
        </div>
        <label v-choice-label class="steam-toggle"><m3e-checkbox :checked.prop="autoConfirm" :disabled="Boolean(busy) || inventoryStale" @input="autoConfirm = ($event.target as HTMLInputElement).checked" /><span>{{ tr('自动批准新市场确认') }}</span></label>
      </div>
      <div v-if="selectedAssetIds.length" class="steam-selection-bar"><strong>{{ tr('已选择 {0} 项', { 0: selectedAssetIds.length }) }}</strong><span class="steam-row-actions"><m3e-button variant="tonal" :disabled="Boolean(busy)" @click="loadSelectedQuotes"><m3e-icon slot="icon" name="query_stats"></m3e-icon>{{ busy === 'quotes' ? tr('正在报价…') : tr('读取报价') }}</m3e-button><m3e-button variant="filled" :disabled="Boolean(busy)" @click="sellSelectedItems"><m3e-icon slot="icon" name="sell"></m3e-icon>{{ busy === 'sell' ? tr('正在提交…') : tr('出售选中项') }}</m3e-button></span></div>
      <div v-if="busy === 'inventory-overview' || busy === 'inventory-items'" class="steam-loading" aria-live="polite">{{ tr('正在读取 Steam 库存…') }}</div>
      <ul v-else-if="filteredInventory.length" class="steam-item-list steam-inventory-list">
        <li v-for="entry in filteredInventory" :key="entry.assetId">
          <label v-choice-label class="steam-select-control">
            <m3e-checkbox :checked.prop="selectedAssetIds.includes(entry.assetId)" :disabled="!entry.marketable || Boolean(busy) || inventoryStale"
              :aria-label="tr('选择{0}', { 0: entry.name || entry.marketHashName })" @change="toggleAsset(entry.assetId)" />
          </label>
          <img v-if="entry.iconUrl" :src="entry.iconUrl" alt="" loading="lazy" width="48" height="48" />
          <span v-else class="steam-list-icon"><m3e-icon name="category" /></span>
          <span class="steam-list-copy">
            <strong>{{ entry.name || entry.marketHashName }}</strong>
            <small>{{ [entry.type, entry.exterior, entry.amount > 1 ? tr('数量 {0}', { 0: entry.amount }) : '', entry.marketable ? tr('可上架') : tr('不可上架'), entry.tradable ? tr('可交易') : tr('不可交易')].filter(Boolean).join(' · ') }}</small>
            <small v-if="entry.wear !== undefined">{{ tr('磨损值 {0}', { 0: entry.wear }) }}</small>
            <small v-if="quotes[entry.assetId]?.price">{{ tr('最低 {0} · 中位 {1}', { 0: quotes[entry.assetId].price?.lowestPrice || '—', 1: quotes[entry.assetId].price?.medianPrice || '—' }) }}</small>
          </span>
        </li>
      </ul>
      <p v-else class="steam-empty steam-empty--card">{{ inventoryLoaded ? tr('暂无匹配的库存项目') : tr('选择刷新以读取库存') }}</p>
      <m3e-button v-if="inventoryHasMore" class="steam-load-more" variant="text" :disabled="Boolean(busy) || inventoryStale" @click="loadInventoryItems(false)">{{ tr('加载更多库存') }}</m3e-button>
    </section>

    <section v-else-if="activeTab === 'market'" class="steam-tab-panel" role="tabpanel">
      <div class="steam-panel-toolbar"><div class="steam-toolbar-copy"><h3>{{ tr('当前挂单') }}</h3><small>{{ tr('{0} 个已加载挂单', { 0: listings.length }) }}</small></div><m3e-icon-button :aria-label="tr('刷新 Steam 市场挂单')" :disabled="Boolean(busy)" @click="loadListings(true)"><m3e-icon name="refresh"></m3e-icon></m3e-icon-button></div>
      <div v-if="selectedListingIds.length" class="steam-selection-bar"><strong>{{ tr('已选择 {0} 项', { 0: selectedListingIds.length }) }}</strong><m3e-button variant="tonal" :disabled="Boolean(busy)" @click="cancelSelectedListings"><m3e-icon slot="icon" name="remove_shopping_cart"></m3e-icon>{{ busy === 'cancel-listings' ? tr('正在撤销…') : tr('撤销选中挂单') }}</m3e-button></div>
      <div v-if="busy === 'listings'" class="steam-loading" aria-live="polite">{{ tr('正在读取 Steam 市场挂单…') }}</div>
      <ul v-else-if="filteredListings.length" class="steam-item-list">
        <li v-for="listing in filteredListings" :key="listing.listingId">
          <label v-choice-label class="steam-select-control">
            <m3e-checkbox :checked.prop="selectedListingIds.includes(listing.listingId)" :disabled="Boolean(busy) || listingsStale" :aria-label="tr('选择{0}', { 0: listing.name })" @change="toggleListing(listing.listingId)" />
          </label>
          <img v-if="listing.iconUrl" :src="listing.iconUrl" alt="" loading="lazy" width="48" height="48" />
          <span v-else class="steam-list-icon"><m3e-icon name="sell" /></span>
          <span class="steam-list-copy">
            <strong>{{ listing.name || listing.marketHashName }}</strong>
            <small>{{ tr('实收 {0} · 手续费 {1} · 买家支付 {2}', { 0: listing.sellerReceives, 1: listing.fee, 2: listing.buyerPrice }) }}</small>
            <small>{{ tr('挂单号 {0}', { 0: listing.listingId }) }}</small>
          </span>
        </li>
      </ul>
      <p v-else class="steam-empty steam-empty--card">{{ listingsLoaded ? tr('暂无匹配的市场挂单') : tr('选择刷新以读取市场挂单') }}</p>
      <m3e-button v-if="listingsHasMore" class="steam-load-more" variant="text" :disabled="Boolean(busy) || listingsStale" @click="loadListings(false)">{{ tr('加载更多挂单') }}</m3e-button>
    </section>

    <section v-else class="steam-tab-panel" role="tabpanel">
      <div class="steam-panel-toolbar"><div class="steam-toolbar-copy"><h3>{{ tr('授权设备') }}</h3><small>{{ tr('{0} 台已授权设备', { 0: devices.length }) }}</small></div><m3e-icon-button :aria-label="tr('刷新 Steam 授权设备')" :disabled="Boolean(busy)" @click="loadDevices"><m3e-icon name="refresh"></m3e-icon></m3e-icon-button></div>
      <div v-if="busy === 'devices'" class="steam-loading" aria-live="polite">{{ tr('正在读取 Steam 授权设备…') }}</div>
      <ul v-else-if="filteredDevices.length" class="steam-item-list"><li v-for="device in filteredDevices" :key="device.tokenId"><span class="steam-list-icon"><m3e-icon :name="device.isCurrent ? 'devices' : 'unknown_med'"></m3e-icon></span><span class="steam-list-copy"><strong>{{ device.description || tr('未命名 Steam 设备') }}<span v-if="device.isCurrent" class="steam-current-badge">{{ tr('当前设备') }}</span></strong><small>{{ device.lastSeen?.location || device.firstSeen?.location || tr('位置未知') }} · {{ device.loggedIn ? tr('已登录') : tr('未登录') }}</small><small>{{ tr('最近使用 {0} · ID …{1}', { 0: formatDeviceTime(device.lastSeen?.timeSeconds), 1: device.tokenId.slice(-6) }) }}</small></span><m3e-button v-if="!device.isCurrent" variant="text" :disabled="Boolean(busy)" @click="openDeviceRevocation(device)">{{ tr('撤销') }}</m3e-button></li></ul>
      <p v-else class="steam-empty steam-empty--card">{{ devicesLoaded ? tr('暂无匹配的授权设备') : tr('选择刷新以读取授权设备') }}</p>
      <form v-if="revokeTarget" class="steam-revoke-panel" @submit.prevent="submitDeviceRevocation">
        <div class="steam-panel-toolbar"><div class="steam-toolbar-copy"><h4>{{ tr('撤销 {0}', { 0: revokeTarget.description || tr('设备 …{0}', { 0: revokeTarget.tokenId.slice(-6) }) }) }}</h4><small>{{ revokeTarget.lastSeen?.location || tr('位置未知') }}</small></div><m3e-icon-button type="button" :aria-label="tr('关闭设备撤销')" :disabled="Boolean(busy)" @click="closeDeviceRevocation"><m3e-icon name="close"></m3e-icon></m3e-icon-button></div>
        <div class="steam-revoke-fields"><m3e-form-field v-field-label variant="filled" hide-required-marker class="steam-field"><label slot="label">{{ tr('Steam 账号名') }}</label><input v-model="revokeAccountName" type="text" maxlength="128" autocomplete="username" required /></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-required-marker class="steam-field"><label slot="label">{{ tr('Steam 密码') }}</label><input v-model="revokePassword" type="password" maxlength="1024" autocomplete="current-password" required /></m3e-form-field></div>
        <div class="steam-row-actions steam-revoke-actions"><m3e-button type="button" variant="text" :disabled="Boolean(busy)" @click="closeDeviceRevocation">{{ tr('取消') }}</m3e-button><m3e-button type="submit" variant="filled" :disabled="Boolean(busy) || !revokeAccountName.trim() || !revokePassword"><m3e-icon slot="icon" name="delete_forever"></m3e-icon>{{ busy.startsWith('revoke:') ? tr('正在撤销…') : tr('撤销设备授权') }}</m3e-button></div>
      </form>
    </section>

  </article>
</template>

<style scoped>
.steam-account-panel {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.steam-account-panel .steam-account-header,
.steam-account-panel .steam-account-header.steam-account-header--compact {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 16px;
  padding: 14px 16px;
  border-radius: 22px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 35%, transparent);
  min-width: 0;
}
.steam-account-panel .steam-account-identity {
  display: grid;
  align-content: start;
  justify-items: start;
  gap: 4px;
  min-width: 0;
  flex: 1 1 160px;
}
.steam-account-panel .steam-account-label {
  display: inline-flex;
  align-items: center;
  align-self: start;
  justify-self: start;
  width: fit-content;
  max-width: 100%;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 0.71875rem;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  background: var(--md-sys-color-tertiary-container, var(--app-selected));
  color: var(--md-sys-color-on-tertiary-container, var(--app-text));
}
.steam-account-panel .steam-account-identity h2 {
  margin: 2px 0 0;
  font-size: 1.125rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.steam-account-panel .steam-account-id {
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: 0.78125rem;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.steam-account-panel .steam-account-visual {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px 10px;
  min-width: 0;
}
.steam-code-well {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  padding: 4px 12px 4px 6px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 42%, transparent);
}
.steam-code-well :deep(.totp-code-cell) {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  min-width: 0;
  max-width: 100%;
}
.steam-code-well :deep(.otp-copy-button) {
  min-height: 38px;
  --m3e-button-container-shape: 12px;
}
.steam-code-well :deep(.otp-copy-button strong) {
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: 1.125rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.steam-code-well :deep(.otp-remaining) {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.steam-code-well :deep(.otp-expiring .otp-remaining) {
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}
.steam-code-well :deep(.otp-copy-status:not(:empty)) {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--md-sys-color-primary, var(--app-primary));
}
.steam-bg-trigger {
  flex: 0 0 auto;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.steam-account-panel .steam-account-visual video {
  width: 64px;
  height: 36px;
  border-radius: 10px;
  object-fit: cover;
  flex: 0 0 auto;
}
.steam-account-panel .steam-tabs-m3 {
  margin-bottom: 0;
  border-radius: 18px;
  overflow: hidden;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
  --m3e-tab-padding-start: 0.75rem;
  --m3e-tab-padding-end: 0.75rem;
  --m3e-tab-icon-size: 1.25rem;
  --m3e-tab-font-size: 0.8125rem;
  --m3e-tab-line-height: 1.15rem;
  --m3e-tabs-paginator-button-icon-size: 1.25rem;
}
.steam-tab-panel {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.steam-account-panel .steam-panel-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 12px 14px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
  min-width: 0;
}
.steam-account-panel .steam-toolbar-copy {
  display: grid;
  align-content: start;
  gap: 2px;
  min-width: 0;
  flex: 1 1 150px;
}
.steam-toolbar-copy h3,
.steam-toolbar-copy h4 {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.steam-toolbar-copy small {
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: 0.78125rem;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.steam-toolbar-actions,
.steam-row-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.steam-toolbar-actions m3e-button,
.steam-row-actions m3e-button,
.steam-selection-bar m3e-button,
.steam-load-more {
  max-width: 100%;
  white-space: normal;
}
.steam-qr-action {
  max-width: 100%;
  white-space: normal;
}
.steam-account-panel .steam-split-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
  gap: 12px;
  min-width: 0;
}
.steam-card-group {
  display: grid;
  align-content: start;
  gap: 10px;
  padding: 14px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
  min-width: 0;
}
.steam-card-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.steam-card-group-head m3e-icon {
  --m3e-icon-size: 18px;
  color: var(--md-sys-color-primary, var(--app-primary));
  flex: 0 0 auto;
}
.steam-card-group-head h4 {
  margin: 0;
  font-size: 0.875rem;
  font-weight: 600;
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}
.steam-count-pill {
  flex: 0 0 auto;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  background: var(--md-sys-color-surface-container-highest, var(--app-surface-high));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.steam-loading,
.steam-empty {
  margin: 0;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container, var(--app-surface));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: 0.84375rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.steam-empty--card {
  padding: 16px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
}
.steam-account-panel .steam-item-list {
  list-style: none;
  margin: 0;
  padding: 0;
  border-block: 0;
  display: grid;
  gap: 3px;
}
.steam-account-panel .steam-item-list > li {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 12px;
  padding: 10px 12px;
  border-radius: 6px;
  border-bottom: 0;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  min-width: 0;
}
.steam-account-panel .steam-item-list > li:first-child {
  border-start-start-radius: 16px;
  border-start-end-radius: 16px;
}
.steam-account-panel .steam-item-list > li:last-child {
  border-end-start-radius: 16px;
  border-end-end-radius: 16px;
}
.steam-list-icon {
  width: 36px;
  height: 36px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-primary));
  --m3e-icon-size: 18px;
}
.steam-account-panel .steam-list-copy {
  display: grid;
  gap: 2px;
  flex: 1 1 140px;
  min-width: 0;
}
.steam-list-copy strong {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.steam-list-copy small {
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: 0.78125rem;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.steam-review {
  overflow-wrap: anywhere;
  font-size: .9rem;
}
.steam-review .steam-list-copy {
  white-space: pre-line;
  unicode-bidi: plaintext;
}
.steam-inventory-filters {
  grid-column: 1 / -1;
  gap: 12px;
}
.steam-account-panel .steam-inventory-controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
  gap: 10px;
  padding: 12px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
}
.steam-field {
  min-width: 0;
  width: 100%;
}
.steam-toggle {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.84375rem;
  min-width: 0;
}
.steam-toggle span {
  overflow-wrap: anywhere;
}
.steam-account-panel .steam-selection-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 10px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
}
.steam-current-badge {
  display: inline-block;
  margin-inline-start: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 0.6875rem;
  font-weight: 700;
  background: var(--md-sys-color-primary-container, var(--app-selected));
  color: var(--md-sys-color-on-primary-container, var(--app-primary));
}
.steam-revoke-panel {
  display: grid;
  gap: 12px;
  padding: 14px;
  border-radius: 18px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}
.steam-account-panel .steam-revoke-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr));
  gap: 10px;
}
.steam-revoke-actions {
  justify-content: flex-end;
}
.steam-notice,
.steam-action-error {
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 14px;
  font-size: 0.84375rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.steam-notice {
  background: var(--md-sys-color-secondary-container, var(--app-surface-2));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
}
.steam-action-error {
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}
.steam-notice m3e-icon,
.steam-action-error m3e-icon {
  flex: 0 0 auto;
  --m3e-icon-size: 18px;
}
@media (max-width: 560px) {
  .steam-account-panel .steam-account-header,
  .steam-account-panel .steam-account-header.steam-account-header--compact {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 20px;
  }
  .steam-account-panel .steam-account-identity {
    flex: 0 0 auto;
    width: 100%;
  }
  .steam-account-panel .steam-account-header--compact .steam-account-identity {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 10px;
  }
  .steam-account-panel .steam-account-visual {
    width: 100%;
    justify-content: space-between;
  }
  .steam-code-well {
    flex: 1 1 auto;
    justify-content: space-between;
  }
  .steam-account-panel .steam-account-visual video {
    width: 56px;
    height: 32px;
  }
  .steam-account-panel .steam-panel-toolbar {
    align-items: flex-start;
  }
  .steam-account-panel .steam-selection-bar {
    flex-direction: column;
    align-items: stretch;
  }
}
@media (max-width: 480px) {
  .steam-account-panel .steam-tabs-m3 {
    border-radius: 16px;
    --m3e-tab-padding-start: 0.25rem;
    --m3e-tab-padding-end: 0.25rem;
    --m3e-tab-icon-size: 1.125rem;
    --m3e-tab-font-size: 0.75rem;
    --m3e-tab-line-height: 1.05rem;
  }
  .steam-card-group {
    padding: 12px;
    border-radius: 16px;
  }
  .steam-account-panel .steam-panel-toolbar {
    padding: 10px 12px;
    border-radius: 16px;
  }
  .steam-toolbar-actions {
    width: 100%;
    justify-content: space-between;
  }
  .steam-qr-action {
    flex: 1 1 auto;
  }
}
</style>
