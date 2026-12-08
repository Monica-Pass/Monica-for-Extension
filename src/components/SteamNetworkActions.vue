<script setup lang="ts">
import { materialSelectTag, materialOptionTag } from "../lib/material-controls";
import { tr, locale } from '../i18n';

import { computed, ref } from "vue";
import type { TotpItem } from "../core/model";
import { resolveSteamSellerReceive, type SteamBatchPriceMode } from "../providers/steam/steam-market";
import { vaultClient } from "../runtime/client";
import type { SteamAuthorizedDevice, SteamConfirmation, SteamInventoryOverview, SteamInventoryPage, SteamMarketListingsPage, SteamMarketQuote, SteamMiniProfileBackground, SteamPendingLogin } from "../runtime/messages";
import TotpCodeCell from "./TotpCodeCell.vue";
import { parseSteamQrChallenge } from "../core/steam-qr";

type SteamTab = "approvals" | "inventory" | "market" | "devices";
type InventoryItem = SteamInventoryPage["items"][number];
type MarketListing = SteamMarketListingsPage["items"][number];

const props = defineProps<{ item: TotpItem; query?: string; compactHeader?: boolean }>();
const activeTab = ref<SteamTab>("approvals");
const busy = ref("");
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
const qrBusy = ref(false);

const needle = computed(() => (props.query || "").trim().toLocaleLowerCase());
const selectedGame = computed(() => inventoryOverview.value?.games.find((game) => gameKey(game.appId, game.contextId) === selectedGameKey.value));
const selectedInventoryItems = computed(() => inventoryItems.value.filter((item) => selectedAssetIds.value.includes(item.assetId)));
const filteredConfirmations = computed(() => confirmations.value.filter((entry) => matches(`${entry.headline} ${entry.summary} ${entry.type}`)));
const filteredLogins = computed(() => pendingLogins.value.filter((entry) => matches(`${entry.deviceName} ${entry.ip} ${entry.city} ${entry.country}`)));
const filteredDevices = computed(() => devices.value.filter((entry) => matches(`${entry.description} ${entry.firstSeen?.location || ""} ${entry.lastSeen?.location || ""}`)));
const filteredInventory = computed(() => inventoryItems.value.filter((entry) => matches(`${entry.name} ${entry.marketHashName} ${entry.type}`)));
const filteredListings = computed(() => listings.value.filter((entry) => matches(`${entry.name} ${entry.marketHashName} ${entry.listingId}`)));

function matches(value: string): boolean {
  return !needle.value || value.toLocaleLowerCase().includes(needle.value);
}

function gameKey(appId: number, contextId: string): string {
  return `${appId}:${contextId}`;
}

function selectTab(tab: SteamTab) {
  activeTab.value = tab;
  error.value = "";
  notice.value = "";
  if (tab === "approvals" && !approvalsLoaded.value) void loadApprovals();
  if (tab === "inventory" && !inventoryLoaded.value) void loadInventoryOverview();
  if (tab === "market" && !listingsLoaded.value) void loadListings(true);
  if (tab === "devices" && !devicesLoaded.value) void loadDevices();
}

async function loadApprovals() {
  busy.value = "approvals";
  clearFeedback();
  try {
    confirmations.value = await vaultClient.listSteamConfirmations(props.item.id);
    pendingLogins.value = await vaultClient.listSteamPendingLogins(props.item.id);
    approvalsLoaded.value = true;
  } catch (cause) { setError(cause, tr('无法读取 Steam 待批准操作。')); }
  finally { busy.value = ""; }
}

async function respondConfirmation(confirmation: SteamConfirmation, accept: boolean) {
  busy.value = `confirmation:${confirmation.id}`;
  clearFeedback();
  try {
    if (!await vaultClient.respondSteamConfirmation(props.item.id, confirmation, accept)) throw new Error(tr('Steam 没有接受该确认操作。'));
    confirmations.value = confirmations.value.filter((entry) => entry.id !== confirmation.id);
    notice.value = accept ? tr('交易确认已允许。') : tr('交易确认已取消。');
  } catch (cause) { setError(cause, tr('Steam 交易操作失败。')); }
  finally { busy.value = ""; }
}

async function respondLogin(login: SteamPendingLogin, approve: boolean) {
  busy.value = `login:${login.clientId}`;
  clearFeedback();
  try {
    if (!await vaultClient.respondSteamLogin(props.item.id, { clientId: login.clientId, version: login.version }, approve)) throw new Error(tr('Steam 没有接受该登录操作。'));
    pendingLogins.value = pendingLogins.value.filter((entry) => entry.clientId !== login.clientId);
    notice.value = approve ? tr('登录请求已批准。') : tr('登录请求已拒绝。');
  } catch (cause) { setError(cause, tr('Steam 登录操作失败。')); }
  finally { busy.value = ""; }
}

async function approveQrLogin() {
  const raw = window.prompt(tr('粘贴 Steam 登录二维码链接'));
  if (!raw?.trim()) return;
  const challenge = parseSteamQrChallenge(raw);
  if (!challenge) return void (error.value = tr('无法识别 Steam 登录二维码链接。'));
  if (!window.confirm(tr('批准 Steam 登录请求（客户端 {0}）吗？', { 0: challenge.clientId }))) return;
  qrBusy.value = true;
  clearFeedback();
  try {
    if (!await vaultClient.respondSteamLogin(props.item.id, challenge, true)) throw new Error(tr('Steam 没有接受该登录操作。'));
    notice.value = tr('二维码登录请求已批准。');
    if (approvalsLoaded.value) await loadApprovals();
  } catch (cause) { setError(cause, tr('Steam 二维码登录操作失败。')); }
  finally { qrBusy.value = false; }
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
  busy.value = "inventory-overview";
  clearFeedback();
  try {
    inventoryOverview.value = await vaultClient.getSteamInventoryOverview(props.item.id);
    inventoryLoaded.value = true;
    const first = inventoryOverview.value.games[0];
    selectedGameKey.value = first ? gameKey(first.appId, first.contextId) : "";
    if (first) await loadInventoryItems(true);
  } catch (cause) { setError(cause, tr('无法读取 Steam 库存。')); }
  finally { busy.value = ""; }
}

async function changeInventoryGame() {
  selectedAssetIds.value = [];
  quotes.value = {};
  await loadInventoryItems(true);
}

async function loadInventoryItems(reset: boolean) {
  const game = selectedGame.value;
  if (!game) return;
  busy.value = "inventory-items";
  clearFeedback();
  try {
    const page = await vaultClient.listSteamInventoryItems(props.item.id, {
      appId: game.appId,
      contextId: game.contextId,
      startAssetId: reset ? undefined : inventoryCursor.value,
      count: 100
    });
    inventoryItems.value = reset ? page.items : mergeInventoryItems(inventoryItems.value, page.items);
    inventoryCursor.value = page.lastAssetId;
    inventoryHasMore.value = page.hasMore;
  } catch (cause) { setError(cause, tr('无法读取 Steam 库存项目。')); }
  finally { busy.value = ""; }
}

function mergeInventoryItems(existing: InventoryItem[], incoming: InventoryItem[]): InventoryItem[] {
  const known = new Set(existing.map((entry) => entry.assetId));
  return [...existing, ...incoming.filter((entry) => !known.has(entry.assetId))];
}

function toggleAsset(assetId: string) {
  selectedAssetIds.value = selectedAssetIds.value.includes(assetId) ? selectedAssetIds.value.filter((value) => value !== assetId) : [...selectedAssetIds.value, assetId];
}

async function loadSelectedQuotes() {
  const wallet = inventoryOverview.value?.wallet;
  if (!wallet || !selectedInventoryItems.value.length) return void (error.value = tr('请先选择可出售的库存项目。'));
  busy.value = "quotes";
  clearFeedback();
  try {
    for (const item of selectedInventoryItems.value) {
      quotes.value = { ...quotes.value, [item.assetId]: await vaultClient.getSteamMarketQuote(props.item.id, { appId: item.appId, marketHashName: item.marketHashName, currency: wallet.currency }) };
    }
    notice.value = tr('已读取 {0} 项市场报价。', { 0: selectedInventoryItems.value.length });
  } catch (cause) { setError(cause, tr('无法读取所选项目的市场报价。')); }
  finally { busy.value = ""; }
}

async function sellSelectedItems() {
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
    const succeeded = new Set(result.items.filter((entry) => entry.success).map((entry) => entry.assetId));
    inventoryItems.value = inventoryItems.value.filter((entry) => !succeeded.has(entry.assetId));
    selectedAssetIds.value = selectedAssetIds.value.filter((assetId) => !succeeded.has(assetId));
    const failed = result.items.length - succeeded.size;
    notice.value = tr('已提交 {0} 项出售{1}。', { 0: succeeded.size, 1: result.approvedConfirmationIds.length ? tr('，自动批准 {0} 项市场确认', { 0: result.approvedConfirmationIds.length }) : "" });
    if (failed) error.value = tr('{0} 项出售失败，请检查价格或重新加载库存。', { 0: failed });
  } catch (cause) { setError(cause, tr('Steam 批量出售失败。')); }
  finally { busy.value = ""; }
}

async function loadListings(reset: boolean) {
  busy.value = "listings";
  clearFeedback();
  try {
    const page = await vaultClient.listSteamMarketListings(props.item.id, { start: reset ? 0 : listingsStart.value, count: 100 });
    listings.value = reset ? page.items : [...listings.value, ...page.items.filter((entry) => !listings.value.some((known) => known.listingId === entry.listingId))];
    listingsStart.value = page.nextStart;
    listingsHasMore.value = page.hasMore;
    listingsLoaded.value = true;
  } catch (cause) { setError(cause, tr('无法读取 Steam 市场挂单。')); }
  finally { busy.value = ""; }
}

function toggleListing(listingId: string) {
  selectedListingIds.value = selectedListingIds.value.includes(listingId) ? selectedListingIds.value.filter((value) => value !== listingId) : [...selectedListingIds.value, listingId];
}

async function cancelSelectedListings() {
  if (!selectedListingIds.value.length) return;
  const requestedCount = selectedListingIds.value.length;
  if (!window.confirm(tr('确定撤销 {0} 个 Steam 市场挂单吗？', { 0: requestedCount }))) return;
  busy.value = "cancel-listings";
  clearFeedback();
  try {
    const cancelled: string[] = [];
    for (const listingId of selectedListingIds.value) if (await vaultClient.cancelSteamMarketListing(props.item.id, listingId)) cancelled.push(listingId);
    listings.value = listings.value.filter((entry) => !cancelled.includes(entry.listingId));
    selectedListingIds.value = selectedListingIds.value.filter((listingId) => !cancelled.includes(listingId));
    notice.value = tr('已撤销 {0} 个市场挂单。', { 0: cancelled.length });
    if (cancelled.length < requestedCount) error.value = tr('部分挂单撤销失败，请刷新后重试。');
  } catch (cause) { setError(cause, tr('Steam 挂单撤销失败。')); }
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
      <m3e-tab v-for="tab in ([['approvals', 'approval', '批准'], ['inventory', 'inventory_2', '库存'], ['market', 'storefront', '市场'], ['devices', 'devices', '设备']] as const)" :key="tab[0]" :selected.prop="activeTab === tab[0]" @input="selectTab(tab[0])"><m3e-icon slot="icon" :name="tab[1]"></m3e-icon><span>{{ tr(tab[2]) }}</span></m3e-tab>
    </m3e-tabs>

    <section v-if="activeTab === 'approvals'" class="steam-tab-panel" role="tabpanel">
      <div class="steam-panel-toolbar">
        <div class="steam-toolbar-copy">
          <h3>{{ tr('待批准操作') }}</h3>
          <small>{{ tr('{0} 项交易确认 · {1} 项登录请求', { 0: confirmations.length, 1: pendingLogins.length }) }}</small>
        </div>
        <div class="steam-toolbar-actions">
          <m3e-button class="steam-qr-action" variant="tonal" :disabled="Boolean(busy) || qrBusy" @click="approveQrLogin"><m3e-icon slot="icon" name="qr_code_scanner"></m3e-icon>{{ tr('粘贴二维码') }}</m3e-button>
          <m3e-icon-button :aria-label="tr('刷新待批准操作')" :disabled="Boolean(busy) || qrBusy" @click="loadApprovals"><m3e-icon name="refresh"></m3e-icon></m3e-icon-button>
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
          <ul v-if="filteredConfirmations.length" class="steam-item-list"><li v-for="confirmation in filteredConfirmations" :key="confirmation.id"><span class="steam-list-icon"><m3e-icon name="receipt_long"></m3e-icon></span><span class="steam-list-copy"><strong>{{ confirmation.headline || tr('Steam 交易') }}</strong><small>{{ confirmation.summary || tr('待确认操作') }}</small></span><span class="steam-row-actions"><m3e-button variant="tonal" :disabled="Boolean(busy)" @click="respondConfirmation(confirmation, true)">{{ tr('允许') }}</m3e-button><m3e-button variant="text" :disabled="Boolean(busy)" @click="respondConfirmation(confirmation, false)">{{ tr('取消') }}</m3e-button></span></li></ul>
          <p v-else class="steam-empty">{{ tr('暂无匹配的交易确认') }}</p>
        </section>
        <section class="steam-card-group">
          <header class="steam-card-group-head">
            <m3e-icon name="login" aria-hidden="true" />
            <h4>{{ tr('登录请求') }}</h4>
            <span class="steam-count-pill">{{ filteredLogins.length }}</span>
          </header>
          <ul v-if="filteredLogins.length" class="steam-item-list"><li v-for="login in filteredLogins" :key="login.clientId"><span class="steam-list-icon"><m3e-icon name="login"></m3e-icon></span><span class="steam-list-copy"><strong>{{ login.deviceName || tr('Steam 登录设备') }}</strong><small>{{ [login.ip, login.city, login.country].filter(Boolean).join(' · ') || tr('待批准登录') }}</small></span><span class="steam-row-actions"><m3e-button variant="tonal" :disabled="Boolean(busy)" @click="respondLogin(login, true)">{{ tr('批准') }}</m3e-button><m3e-button variant="text" :disabled="Boolean(busy)" @click="respondLogin(login, false)">{{ tr('拒绝') }}</m3e-button></span></li></ul>
          <p v-else class="steam-empty">{{ tr('暂无匹配的登录请求') }}</p>
        </section>
      </div>
    </section>

    <section v-else-if="activeTab === 'inventory'" class="steam-tab-panel" role="tabpanel">
      <div class="steam-panel-toolbar"><div class="steam-toolbar-copy"><h3>{{ tr('库存') }}</h3><small>{{ tr('{0} 个游戏 · {1} 个已加载项目', { 0: inventoryOverview?.games.length || 0, 1: inventoryItems.length }) }}</small></div><m3e-icon-button :aria-label="tr('刷新 Steam 库存')" :disabled="Boolean(busy)" @click="loadInventoryOverview"><m3e-icon name="refresh"></m3e-icon></m3e-icon-button></div>
      <div v-if="inventoryOverview?.games.length" class="steam-inventory-controls">
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="steam-field"><label slot="label">{{ tr('游戏与库存') }}</label><component :is="materialSelectTag" @input="selectedGameKey = ($event.target as HTMLElement &amp; { value: string }).value"  :disabled="Boolean(busy)" @change="changeInventoryGame"><component :is="materialOptionTag" :selected.prop="String(selectedGameKey ?? '') === String(gameKey(game.appId, game.contextId))" v-for="game in inventoryOverview.games" :key="gameKey(game.appId, game.contextId)" :value="gameKey(game.appId, game.contextId)">{{ game.name }} · {{ game.contextName }}（{{ game.itemCount }}）</component></component></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="steam-field"><label slot="label">{{ tr('定价方式') }}</label><component :is="materialSelectTag" @input="priceMode = ($event.target as HTMLElement &amp; { value: SteamBatchPriceMode }).value"  :disabled="Boolean(busy)"><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('lowest-listing')" value="lowest-listing">{{ tr('最低挂单价') }}</component><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('median')" value="median">{{ tr('中位价') }}</component><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('recent-high')" value="recent-high">{{ tr('近期最高价') }}</component><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('recent-low')" value="recent-low">{{ tr('近期最低价') }}</component><component :is="materialOptionTag" :selected.prop="String(priceMode ?? '') === String('manual')" value="manual">{{ tr('手动实收价') }}</component></component></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker v-if="priceMode === 'manual'" class="steam-field"><label slot="label">{{ tr('卖家实收') }}</label><input v-model.number="manualReceive" type="number" inputmode="numeric" min="1" step="1" /></m3e-form-field>
        <label v-choice-label class="steam-toggle"><m3e-checkbox :checked.prop="autoConfirm" @input="autoConfirm = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   /><span>{{ tr('自动批准新市场确认') }}</span></label>
      </div>
      <div v-if="selectedAssetIds.length" class="steam-selection-bar"><strong>{{ tr('已选择 {0} 项', { 0: selectedAssetIds.length }) }}</strong><span class="steam-row-actions"><m3e-button variant="tonal" :disabled="Boolean(busy)" @click="loadSelectedQuotes"><m3e-icon slot="icon" name="query_stats"></m3e-icon>{{ busy === 'quotes' ? tr('正在报价…') : tr('读取报价') }}</m3e-button><m3e-button variant="filled" :disabled="Boolean(busy)" @click="sellSelectedItems"><m3e-icon slot="icon" name="sell"></m3e-icon>{{ busy === 'sell' ? tr('正在提交…') : tr('出售选中项') }}</m3e-button></span></div>
      <div v-if="busy === 'inventory-overview' || busy === 'inventory-items'" class="steam-loading" aria-live="polite">{{ tr('正在读取 Steam 库存…') }}</div>
      <ul v-else-if="filteredInventory.length" class="steam-item-list steam-inventory-list"><li v-for="entry in filteredInventory" :key="entry.assetId"><label v-choice-label class="steam-select-control"><m3e-checkbox  :checked="selectedAssetIds.includes(entry.assetId)" :disabled="!entry.marketable || Boolean(busy)" :aria-label="tr('选择{0}', { 0: entry.name })" @change="toggleAsset(entry.assetId)" /></label><img v-if="entry.iconUrl" :src="entry.iconUrl" alt="" loading="lazy" width="48" height="48" /><span v-else class="steam-list-icon"><m3e-icon name="category"></m3e-icon></span><span class="steam-list-copy"><strong>{{ entry.name || entry.marketHashName }}</strong><small>{{ [entry.type, entry.amount > 1 ? tr('数量 {0}', { 0: entry.amount }) : '', entry.marketable ? tr('可出售') : tr('不可出售'), entry.tradable ? tr('可交易') : tr('不可交易')].filter(Boolean).join(' · ') }}</small><small v-if="quotes[entry.assetId]?.price">{{ tr('最低 {0} · 中位 {1}', { 0: quotes[entry.assetId].price?.lowestPrice || '—', 1: quotes[entry.assetId].price?.medianPrice || '—' }) }}</small></span></li></ul>
      <p v-else class="steam-empty steam-empty--card">{{ inventoryLoaded ? tr('暂无匹配的库存项目') : tr('选择刷新以读取库存') }}</p>
      <m3e-button v-if="inventoryHasMore" class="steam-load-more" variant="text" :disabled="Boolean(busy)" @click="loadInventoryItems(false)">{{ tr('加载更多库存') }}</m3e-button>
    </section>

    <section v-else-if="activeTab === 'market'" class="steam-tab-panel" role="tabpanel">
      <div class="steam-panel-toolbar"><div class="steam-toolbar-copy"><h3>{{ tr('当前挂单') }}</h3><small>{{ tr('{0} 个已加载挂单', { 0: listings.length }) }}</small></div><m3e-icon-button :aria-label="tr('刷新 Steam 市场挂单')" :disabled="Boolean(busy)" @click="loadListings(true)"><m3e-icon name="refresh"></m3e-icon></m3e-icon-button></div>
      <div v-if="selectedListingIds.length" class="steam-selection-bar"><strong>{{ tr('已选择 {0} 项', { 0: selectedListingIds.length }) }}</strong><m3e-button variant="tonal" :disabled="Boolean(busy)" @click="cancelSelectedListings"><m3e-icon slot="icon" name="remove_shopping_cart"></m3e-icon>{{ busy === 'cancel-listings' ? tr('正在撤销…') : tr('撤销选中挂单') }}</m3e-button></div>
      <div v-if="busy === 'listings'" class="steam-loading" aria-live="polite">{{ tr('正在读取 Steam 市场挂单…') }}</div>
      <ul v-else-if="filteredListings.length" class="steam-item-list"><li v-for="listing in filteredListings" :key="listing.listingId"><label v-choice-label class="steam-select-control"><m3e-checkbox  :checked="selectedListingIds.includes(listing.listingId)" :disabled="Boolean(busy)" :aria-label="tr('选择{0}', { 0: listing.name })" @change="toggleListing(listing.listingId)" /></label><img v-if="listing.iconUrl" :src="listing.iconUrl" alt="" loading="lazy" width="48" height="48" /><span v-else class="steam-list-icon"><m3e-icon name="sell"></m3e-icon></span><span class="steam-list-copy"><strong>{{ listing.name || listing.marketHashName }}</strong><small>{{ tr('实收 {0} · 手续费 {1} · 买家支付 {2}', { 0: listing.sellerReceives, 1: listing.fee, 2: listing.buyerPrice }) }}</small><small>{{ tr('挂单号 {0}', { 0: listing.listingId }) }}</small></span></li></ul>
      <p v-else class="steam-empty steam-empty--card">{{ listingsLoaded ? tr('暂无匹配的市场挂单') : tr('选择刷新以读取市场挂单') }}</p>
      <m3e-button v-if="listingsHasMore" class="steam-load-more" variant="text" :disabled="Boolean(busy)" @click="loadListings(false)">{{ tr('加载更多挂单') }}</m3e-button>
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

    <p v-if="notice" class="steam-notice" aria-live="polite"><m3e-icon name="check_circle"></m3e-icon>{{ notice }}</p>
    <p v-if="error" class="steam-action-error" role="alert"><m3e-icon name="error"></m3e-icon>{{ error }}</p>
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
