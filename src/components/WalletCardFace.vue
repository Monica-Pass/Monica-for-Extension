<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { VaultItem } from "../core/model";
import { resolveCardFaceConfig } from "../core/card-face";
import { maskedSuffix, itemIcon } from "../manager/item-metadata";
import { readVerifiedAttachment } from "../manager/attachment-reader";
import { cardFaceImageType } from "../manager/card-face-images";
import { vaultClient } from "../runtime/client";
import { tr } from "../i18n";
import CardFacePatternLayer, {
  defaultPatternForItem,
  isCardFacePatternId,
  resolveCardFaceVisualTheme,
} from "./CardFacePatternLayer.vue";

const props = defineProps<{ item: VaultItem; owner?: VaultItem; eager?: boolean }>();

const rawFace = computed(() => ("cardFace" in props.item ? props.item.cardFace : undefined));
const resolved = computed(() => resolveCardFaceConfig(rawFace.value));
const mode = computed(() => resolved.value.displayMode);
const layout = computed(() => resolved.value.layout);

const patternId = computed(() => {
  const raw = rawFace.value as Record<string, unknown> | null | undefined;
  return isCardFacePatternId(raw?.pattern) ? raw.pattern : defaultPatternForItem(props.item);
});

const visualTheme = computed(() =>
  resolveCardFaceVisualTheme(props.item, resolved.value.autoMatch, patternId.value),
);

const content = computed(() => {
  const item = props.item;
  if (item.kind === "card") {
    return {
      subtitle: item.bankName || "",
      identifier: maskedSuffix(item.number),
      start: item.cardholderName,
      end: [item.expiryMonth, item.expiryYear].filter(Boolean).join(" / "),
      brand: item.brand || "",
    };
  }
  if (item.kind === "identity") {
    return {
      subtitle: item.issuedBy || "",
      identifier: maskedSuffix(item.documentNumber),
      start: item.fullName || [item.firstName, item.lastName].filter(Boolean).join(" "),
      end: item.expiryDate || "",
      brand: "",
    };
  }
  if (item.kind === "billing-address") {
    return {
      subtitle: item.fullName,
      identifier: [item.streetAddress, item.apartment].filter(Boolean).join(" "),
      start: [item.city, item.stateProvince].filter(Boolean).join(" "),
      end: [item.postalCode, item.country].filter(Boolean).join(" "),
      brand: "",
    };
  }
  return { subtitle: "", identifier: "", start: "", end: "", brand: "" };
});

// Strict DOM visibility gates: hidden elements must never enter the DOM.
const showContent = computed(() => mode.value !== "HIDDEN");
const showHeader = computed(() => mode.value === "ALL");
const showSubtitle = computed(() => showHeader.value && !resolved.value.hideSubtitle && Boolean(content.value.subtitle));
const showFooterStart = computed(() => showHeader.value && !resolved.value.hideFooterStart && Boolean(content.value.start));
const showFooterEnd = computed(() => showHeader.value && !resolved.value.hideFooterEnd && Boolean(content.value.end));
const showBrand = computed(() => showContent.value && resolved.value.showBrandIcon && Boolean(content.value.brand));
const showTicketStub = computed(() => layout.value === "Ticket" && showHeader.value);
const showMainFooter = computed(() => showFooterStart.value || (showFooterEnd.value && !showTicketStub.value));
const showRail = computed(() => layout.value === "Rail" && showHeader.value);
const showBankChip = computed(() => layout.value === "Bank" && showHeader.value && props.item.kind !== "billing-address");

const safeBrightness = computed(() => resolved.value.brightness);
const safeBlur = computed(() => resolved.value.blur / 5);
const safeWeight = computed(() => resolved.value.weight);
const safeWidth = computed(() => resolved.value.width);

const faceStyle = computed<Record<string, string>>(() => ({
  "--cf-weight": String(Math.round(safeWeight.value)),
  "--cf-title-weight": String(Math.min(900, Math.round(safeWeight.value + 80))),
  "--cf-meta-weight": String(Math.max(300, Math.round(safeWeight.value - 80))),
  "--cf-width": `${safeWidth.value}%`,
  "--cf-width-num": String(safeWidth.value),
  "--cf-tracking": `${((safeWidth.value - 100) * 0.0028).toFixed(4)}em`,
}));

const mediaStyle = computed<Record<string, string>>(() => {
  const filters: string[] = [];
  if (safeBrightness.value !== 100) filters.push(`brightness(${safeBrightness.value}%)`);
  if (safeBlur.value > 0) filters.push(`blur(${safeBlur.value}px)`);
  const style: Record<string, string> = {};
  if (filters.length) style.filter = filters.join(" ");
  if (safeBlur.value > 0) style.transform = `scale(${(1 + safeBlur.value * 0.012).toFixed(3)})`;
  return style;
});

const host = ref<HTMLElement>();
const visible = ref(Boolean(props.eager));
const imageUrl = ref("");
const failed = ref(false);
const busy = ref(false);
let observer: IntersectionObserver | undefined;
let request: AbortController | undefined;

const isLightSurface = computed(() => !imageUrl.value && visualTheme.value.light);

function clear() {
  request?.abort();
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
  imageUrl.value = "";
}

watch(
  [
    visible,
    () => (props.owner || props.item).id,
    () => (props.owner || props.item).updatedAt,
    () => (props.owner || props.item).providerRefs[0]?.providerId,
    () => resolved.value.imageAttachmentName,
  ],
  async () => {
    clear();
    failed.value = false;
    busy.value = false;
    const owner = props.owner || props.item;
    const name = resolved.value.imageAttachmentName;
    if (!visible.value || !name) return;
    const providerId = owner.providerRefs[0]?.providerId || "local";
    const current = (request = new AbortController());
    busy.value = true;
    try {
      const result = await readVerifiedAttachment(vaultClient, providerId, owner.id, name, undefined, current.signal);
      try {
        if (current.signal.aborted) return;
        const mediaType = cardFaceImageType(result.bytes);
        if (!mediaType) throw new Error("Unsupported image");
        imageUrl.value = URL.createObjectURL(new Blob([result.bytes], { type: mediaType }));
      } finally {
        result.bytes.fill(0);
      }
    } catch {
      if (!current.signal.aborted) failed.value = true;
    } finally {
      if (!current.signal.aborted) busy.value = false;
    }
  },
  { immediate: true },
);

onMounted(() => {
  if (visible.value) return;
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        visible.value = true;
        observer?.disconnect();
      }
    },
    { rootMargin: "120px" },
  );
  if (host.value) observer.observe(host.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  clear();
});

function imageFailed() {
  clear();
  failed.value = true;
}
</script>

<template>
  <div
    ref="host"
    class="wallet-card-face"
    :class="[
      `wallet-card-face--layout-${layout.toLowerCase()}`,
      {
        'wallet-card-face--image': Boolean(imageUrl),
        'wallet-card-face--light': isLightSurface,
        'wallet-card-face--address': item.kind === 'billing-address',
        'wallet-card-face--number-only': mode === 'CARD_NUMBER_ONLY',
      },
    ]"
    :style="faceStyle"
    :data-display-mode="mode"
    :data-layout="layout"
    :aria-busy="busy"
  >
    <img
      v-if="imageUrl"
      class="wallet-card-media"
      :src="imageUrl"
      :alt="tr('卡面')"
      :style="mediaStyle"
      @error="imageFailed"
    />
    <div v-else class="wallet-card-media wallet-card-media--pattern" :style="mediaStyle" aria-hidden="true">
      <CardFacePatternLayer :theme="visualTheme" />
    </div>

    <div v-if="showContent" class="wallet-card-scrim" :class="{ 'wallet-card-scrim--image': Boolean(imageUrl) }" aria-hidden="true" />

    <div v-if="showContent" class="wallet-card-body">
      <aside v-if="showRail" class="wallet-card-rail" aria-hidden="true">
        <span class="wallet-card-rail-badge">
          <m3e-icon :name="itemIcon(item.kind)" />
        </span>
        <span class="wallet-card-rail-bar" />
      </aside>

      <div class="wallet-card-main">
        <div v-if="layout === 'Badge' && showHeader" class="wallet-card-badge-slot" aria-hidden="true" />

        <div v-if="showHeader" class="wallet-card-top">
          <header class="wallet-card-header">
            <span v-if="!showRail && (layout === 'Brand' || layout === 'Badge' || !content.brand)" class="wallet-card-icon-chip" aria-hidden="true">
              <m3e-icon :name="itemIcon(item.kind)" />
            </span>
            <div class="wallet-card-titles">
              <strong>{{ item.title }}</strong>
              <small v-if="showSubtitle">{{ content.subtitle }}</small>
            </div>
          </header>
          <span v-if="showBrand && (layout === 'Brand' || layout === 'Poster' || layout === 'Badge' || layout === 'Rail')" class="wallet-card-brand wallet-card-brand--pill">
            {{ content.brand }}
          </span>
        </div>

        <div class="wallet-card-mid">
          <svg
            v-if="showBankChip"
            class="wallet-card-chip-svg"
            viewBox="0 0 40 30"
            aria-hidden="true"
          >
            <rect x="1" y="1" width="38" height="28" rx="6" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.2" />
            <path d="M1 11 H14 M1 19 H14 M26 11 H39 M26 19 H39 M14 1 V29 M26 1 V29" fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.1" />
          </svg>
          <div class="wallet-card-identifier">{{ content.identifier }}</div>
        </div>

        <div v-if="showMainFooter || (showBrand && (layout === 'Bank' || !showHeader) && !showTicketStub)" class="wallet-card-bottom">
          <footer v-if="showMainFooter" class="wallet-card-footer">
            <span v-if="showFooterStart" class="wallet-card-footer-start">{{ content.start }}</span>
            <span v-if="showFooterEnd && !showTicketStub" class="wallet-card-footer-end">{{ content.end }}</span>
          </footer>
          <span
            v-if="showBrand && (layout === 'Bank' || !showHeader) && !showTicketStub"
            class="wallet-card-brand"
          >
            {{ content.brand }}
          </span>
        </div>
      </div>

      <div v-if="showTicketStub" class="wallet-card-stub">
        <svg class="wallet-card-stub-bars" viewBox="0 0 28 76" aria-hidden="true">
          <rect x="2" y="2" width="24" height="3" rx="1.5" fill="currentColor" fill-opacity="0.55" />
          <rect x="2" y="9" width="24" height="6" rx="1.5" fill="currentColor" fill-opacity="0.35" />
          <rect x="2" y="19" width="24" height="2.5" rx="1.25" fill="currentColor" fill-opacity="0.55" />
          <rect x="2" y="25" width="24" height="5" rx="1.5" fill="currentColor" fill-opacity="0.42" />
          <rect x="2" y="34" width="24" height="3" rx="1.5" fill="currentColor" fill-opacity="0.55" />
          <rect x="2" y="41" width="24" height="7" rx="1.5" fill="currentColor" fill-opacity="0.32" />
          <rect x="2" y="52" width="24" height="3" rx="1.5" fill="currentColor" fill-opacity="0.55" />
          <rect x="2" y="59" width="24" height="5" rx="1.5" fill="currentColor" fill-opacity="0.42" />
          <rect x="2" y="68" width="24" height="4" rx="1.5" fill="currentColor" fill-opacity="0.48" />
        </svg>
        <span v-if="showFooterEnd" class="wallet-card-stub-end">{{ content.end }}</span>
        <span v-if="showBrand" class="wallet-card-brand wallet-card-brand--stub">{{ content.brand }}</span>
      </div>
    </div>

    <span v-if="failed" class="wallet-card-image-error" role="status">
      <m3e-icon name="image_not_supported" />{{ tr('附件读取失败。') }}
    </span>
  </div>
</template>

<style scoped>
.wallet-card-face {
  position: relative;
  isolation: isolate;
  aspect-ratio: 1.586;
  min-width: 0;
  overflow: hidden;
  border-radius: 24px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface));
  color: #ffffff;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.34);
  container: card-face / inline-size;
  font-family: var(--font-ui);
  font-stretch: var(--cf-width, 100%);
  font-variation-settings: "wght" var(--cf-weight, 550), "wdth" var(--cf-width-num, 100);
}

.wallet-card-face--light {
  color: #161b26;
  text-shadow: 0 1px 1px rgba(255, 255, 255, 0.45);
}

.wallet-card-face--image {
  color: #ffffff;
  text-shadow: 0 1px 5px rgba(0, 0, 0, 0.72);
}

.wallet-card-media,
.wallet-card-scrim {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: -1;
}

.wallet-card-media {
  object-fit: cover;
  display: block;
  transition: filter 180ms ease, transform 180ms ease;
}

.wallet-card-media--pattern {
  overflow: hidden;
}

.wallet-card-scrim {
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.14), transparent 42%, rgba(0, 0, 0, 0.24));
}

.wallet-card-face--light .wallet-card-scrim {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.12), transparent 45%, rgba(15, 23, 42, 0.08));
}

.wallet-card-scrim--image {
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.44), rgba(0, 0, 0, 0.08) 42%, rgba(0, 0, 0, 0.62));
}

.wallet-card-body {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  min-width: 0;
}

.wallet-card-main {
  flex: 1;
  min-width: 0;
  height: 100%;
  box-sizing: border-box;
  padding: 7.5% 6.5%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 4%;
}

.wallet-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.wallet-card-header {
  display: flex;
  align-items: center;
  gap: clamp(6px, 2.8cqi, 12px);
  min-width: 0;
  flex: 1;
}

.wallet-card-icon-chip {
  flex: none;
  display: grid;
  place-items: center;
  width: clamp(24px, 9.5cqi, 38px);
  height: clamp(24px, 9.5cqi, 38px);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.16);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2);
}

.wallet-card-face--light .wallet-card-icon-chip {
  background: rgba(15, 23, 42, 0.08);
  box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.12);
}

.wallet-card-icon-chip m3e-icon {
  --m3e-icon-size: clamp(14px, 5.2cqi, 21px);
}

.wallet-card-titles {
  min-width: 0;
  flex: 1;
}

.wallet-card-titles strong,
.wallet-card-titles small {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  letter-spacing: var(--cf-tracking, 0em);
}

.wallet-card-titles strong {
  font-size: clamp(0.9rem, 5cqi, 1.32rem);
  line-height: 1.28;
  font-weight: var(--cf-title-weight, 630);
  font-variation-settings: "wght" var(--cf-title-weight, 630), "wdth" var(--cf-width-num, 100);
}

.wallet-card-titles small {
  margin-top: 1px;
  font-size: clamp(0.68rem, 3.2cqi, 0.84rem);
  line-height: 1.35;
  font-weight: var(--cf-meta-weight, 470);
  font-variation-settings: "wght" var(--cf-meta-weight, 470), "wdth" var(--cf-width-num, 100);
  opacity: 0.86;
}

.wallet-card-mid {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: clamp(4px, 2cqi, 9px);
  min-width: 0;
  margin-block: auto;
}

.wallet-card-chip-svg {
  width: clamp(26px, 10.5cqi, 40px);
  height: auto;
  flex: none;
  opacity: 0.9;
}

.wallet-card-identifier {
  min-width: 0;
  font-family: var(--font-data);
  font-size: clamp(0.95rem, 5.8cqi, 1.46rem);
  line-height: 1.25;
  font-weight: var(--cf-weight, 550);
  font-stretch: var(--cf-width, 100%);
  font-variation-settings: "wght" var(--cf-weight, 550), "wdth" var(--cf-width-num, 100);
  font-variant-numeric: tabular-nums;
  letter-spacing: calc(0.04em + var(--cf-tracking, 0em));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wallet-card-face--address .wallet-card-identifier {
  font-family: var(--font-ui);
  letter-spacing: var(--cf-tracking, 0em);
  font-size: clamp(0.88rem, 4.8cqi, 1.2rem);
}

.wallet-card-bottom {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.wallet-card-footer {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: nowrap;
  gap: 10px;
  padding: 0;
  margin: 0;
  border: 0;
  font-size: clamp(0.7rem, 3.3cqi, 0.86rem);
  line-height: 1.35;
  font-weight: var(--cf-meta-weight, 470);
  font-variation-settings: "wght" var(--cf-meta-weight, 470), "wdth" var(--cf-width-num, 100);
  letter-spacing: var(--cf-tracking, 0em);
}

.wallet-card-footer span {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.wallet-card-footer-end {
  flex: none;
  margin-inline-start: auto;
  font-variant-numeric: tabular-nums;
}

.wallet-card-brand {
  flex: none;
  max-width: 30%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: clamp(0.74rem, 3.6cqi, 0.98rem);
  line-height: 1.25;
  font-weight: 700;
  font-style: italic;
  letter-spacing: calc(0.02em + var(--cf-tracking, 0em));
}

.wallet-card-brand--pill {
  padding: 3px 9px;
  border-radius: 999px;
  font-style: normal;
  font-size: clamp(0.64rem, 2.8cqi, 0.78rem);
  background: rgba(255, 255, 255, 0.16);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22);
}

.wallet-card-face--light .wallet-card-brand--pill {
  background: rgba(15, 23, 42, 0.08);
  box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.14);
}

/* Number-only mode keeps identifier and optional brand balanced cleanly */
.wallet-card-face--number-only .wallet-card-main {
  justify-content: flex-end;
  gap: 8%;
}

.wallet-card-face--number-only .wallet-card-mid {
  margin-block: auto 0;
}

.wallet-card-face--number-only .wallet-card-bottom {
  justify-content: flex-end;
}

/* ---------------- Layout: Bank ---------------- */
.wallet-card-face--layout-bank .wallet-card-titles strong {
  font-size: clamp(0.86rem, 4.5cqi, 1.18rem);
}

/* ---------------- Layout: Ticket ---------------- */
.wallet-card-face--layout-ticket .wallet-card-stub {
  position: relative;
  flex: 0 0 25%;
  min-width: 0;
  padding: 7.5% 4.5%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  border-inline-start: 1.5px dashed rgba(255, 255, 255, 0.38);
  background: rgba(0, 0, 0, 0.14);
}

.wallet-card-face--light.wallet-card-face--layout-ticket .wallet-card-stub {
  border-inline-start-color: rgba(15, 23, 42, 0.25);
  background: rgba(15, 23, 42, 0.05);
}

.wallet-card-face--layout-ticket .wallet-card-stub::before,
.wallet-card-face--layout-ticket .wallet-card-stub::after {
  content: "";
  position: absolute;
  left: -8px;
  width: 15px;
  height: 15px;
  border-radius: 999px;
  background: var(--md-sys-color-surface-container, rgba(0, 0, 0, 0.35));
}

.wallet-card-face--layout-ticket .wallet-card-stub::before {
  top: -8px;
}

.wallet-card-face--layout-ticket .wallet-card-stub::after {
  bottom: -8px;
}

.wallet-card-stub-bars {
  width: clamp(16px, 6.5cqi, 26px);
  height: auto;
  flex: 1 1 auto;
  max-height: 58%;
  opacity: 0.78;
}

.wallet-card-stub-end {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: clamp(0.62rem, 2.8cqi, 0.78rem);
  font-variant-numeric: tabular-nums;
  font-weight: var(--cf-meta-weight, 500);
}

.wallet-card-brand--stub {
  max-width: 100%;
  font-size: clamp(0.62rem, 2.7cqi, 0.76rem);
  font-style: normal;
  opacity: 0.92;
}

/* ---------------- Layout: Poster ---------------- */
.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-main {
  padding: 0;
  justify-content: flex-end;
  gap: 0;
}

.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-top {
  padding: 6% 6.5% 2%;
  margin-top: auto;
  background: linear-gradient(180deg, transparent, rgba(0, 0, 0, 0.42) 38%, rgba(0, 0, 0, 0.62));
}

.wallet-card-face--light.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-top {
  background: linear-gradient(180deg, transparent, rgba(255, 255, 255, 0.56) 40%, rgba(255, 255, 255, 0.78));
}

.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-titles strong {
  font-size: clamp(1.05rem, 6.6cqi, 1.62rem);
  line-height: 1.15;
}

.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-mid {
  margin-block: 0;
  padding: 0 6.5% 2%;
  background: rgba(0, 0, 0, 0.62);
}

.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-mid:last-child {
  padding-bottom: 6%;
}

.wallet-card-face--light.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-mid {
  background: rgba(255, 255, 255, 0.78);
}

.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-identifier {
  font-size: clamp(0.82rem, 4.2cqi, 1.06rem);
  opacity: 0.92;
}

.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-bottom {
  padding: 0 6.5% 6%;
  background: rgba(0, 0, 0, 0.62);
}

.wallet-card-face--light.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-bottom {
  background: rgba(255, 255, 255, 0.78);
}

.wallet-card-face--layout-poster:not(.wallet-card-face--number-only) .wallet-card-brand--pill {
  position: absolute;
  top: 7%;
  right: 6%;
}

/* ---------------- Layout: Badge ---------------- */
.wallet-card-badge-slot {
  align-self: center;
  width: clamp(32px, 14cqi, 52px);
  height: 5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.34);
  margin-top: -2%;
  flex: none;
}

.wallet-card-face--light .wallet-card-badge-slot {
  background: rgba(15, 23, 42, 0.22);
}

.wallet-card-face--layout-badge .wallet-card-icon-chip {
  width: clamp(32px, 12.5cqi, 48px);
  height: clamp(32px, 12.5cqi, 48px);
  border-radius: 16px;
}

.wallet-card-face--layout-badge .wallet-card-icon-chip m3e-icon {
  --m3e-icon-size: clamp(18px, 6.8cqi, 26px);
}

.wallet-card-face--layout-badge:not(.wallet-card-face--number-only) .wallet-card-identifier {
  align-self: flex-start;
  max-width: 100%;
  padding: 4px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.14);
  font-size: clamp(0.84rem, 4.6cqi, 1.18rem);
}

.wallet-card-face--light.wallet-card-face--layout-badge:not(.wallet-card-face--number-only) .wallet-card-identifier {
  background: rgba(15, 23, 42, 0.08);
}

.wallet-card-face--layout-badge:not(.wallet-card-face--number-only) .wallet-card-bottom {
  padding-top: 4%;
  border-top: 1px solid rgba(255, 255, 255, 0.2);
}

.wallet-card-face--light.wallet-card-face--layout-badge:not(.wallet-card-face--number-only) .wallet-card-bottom {
  border-top-color: rgba(15, 23, 42, 0.14);
}

/* ---------------- Layout: Rail ---------------- */
.wallet-card-rail {
  flex: 0 0 15.5%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 7% 2%;
  box-sizing: border-box;
  background: rgba(0, 0, 0, 0.22);
  border-inline-end: 1px solid rgba(255, 255, 255, 0.2);
}

.wallet-card-face--light .wallet-card-rail {
  background: rgba(15, 23, 42, 0.07);
  border-inline-end-color: rgba(15, 23, 42, 0.14);
}

.wallet-card-rail-badge {
  display: grid;
  place-items: center;
  width: clamp(22px, 8cqi, 34px);
  height: clamp(22px, 8cqi, 34px);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
}

.wallet-card-face--light .wallet-card-rail-badge {
  background: rgba(15, 23, 42, 0.1);
}

.wallet-card-rail-badge m3e-icon {
  --m3e-icon-size: clamp(13px, 4.8cqi, 19px);
}

.wallet-card-rail-bar {
  width: 3px;
  height: 36%;
  border-radius: 999px;
  background: currentColor;
  opacity: 0.32;
}

.wallet-card-image-error {
  position: absolute;
  top: 6px;
  right: 10px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.6875rem;
  color: var(--app-muted);
  background: color-mix(in srgb, var(--md-sys-color-surface, #fff) 86%, transparent);
  text-shadow: none;
}

.wallet-card-image-error m3e-icon {
  --m3e-icon-size: 14px;
}

@media (prefers-reduced-motion: reduce) {
  .wallet-card-media {
    transition: none;
  }
}
</style>
