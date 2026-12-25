<script lang="ts">
import type { VaultItem } from "../core/model";
import { tr } from "../i18n";

export type CardFacePatternId =
  | "aurora"
  | "obsidian"
  | "topography"
  | "guilloche"
  | "prism"
  | "botanical"
  | "sunset"
  | "frost";

export type CardFaceMotif =
  | "ribbon"
  | "obsidian"
  | "topo"
  | "guilloche"
  | "prism"
  | "botanical"
  | "glow"
  | "frost";

export interface CardFacePatternSpec {
  id: CardFacePatternId;
  colors: readonly [string, string, string];
  motif: CardFaceMotif;
  light: boolean;
}

export interface CardFaceVisualTheme {
  colors: readonly [string, string, string];
  motif: CardFaceMotif;
  light: boolean;
  matchedLabel?: () => string;
}

export const CARD_FACE_PATTERNS: readonly CardFacePatternSpec[] = [
  { id: "aurora", colors: ["#1B2A6B", "#4C3596", "#38BDF8"], motif: "ribbon", light: false },
  { id: "obsidian", colors: ["#16181F", "#282C38", "#E8C478"], motif: "obsidian", light: false },
  { id: "topography", colors: ["#123842", "#1B5E6E", "#67E8F9"], motif: "topo", light: false },
  { id: "guilloche", colors: ["#3E1428", "#6E1D40", "#F5B76E"], motif: "guilloche", light: false },
  { id: "prism", colors: ["#2A1C54", "#4F46E5", "#F472B6"], motif: "prism", light: false },
  { id: "botanical", colors: ["#0D3B2E", "#16654E", "#6EE7B7"], motif: "botanical", light: false },
  { id: "sunset", colors: ["#6B2118", "#C2410C", "#FDBA74"], motif: "glow", light: false },
  { id: "frost", colors: ["#E9EDF5", "#D4DCEB", "#64748B"], motif: "frost", light: true },
] as const;

export function cardFacePatternLabel(id: CardFacePatternId): string {
  switch (id) {
    case "aurora": return tr("极光流彩");
    case "obsidian": return tr("曜石金纹");
    case "topography": return tr("等高地形");
    case "guilloche": return tr("经典雕纹");
    case "prism": return tr("棱镜几何");
    case "botanical": return tr("森屿柔波");
    case "sunset": return tr("晚霞暖焰");
    case "frost": return tr("钛银雾面");
  }
}

const PATTERN_MAP: Record<CardFacePatternId, CardFacePatternSpec> = Object.fromEntries(
  CARD_FACE_PATTERNS.map((spec) => [spec.id, spec]),
) as Record<CardFacePatternId, CardFacePatternSpec>;

export function isCardFacePatternId(value: unknown): value is CardFacePatternId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PATTERN_MAP, value);
}

interface AutoMatchRule {
  keywords: readonly string[];
  theme: CardFaceVisualTheme;
}

const CARD_MATCH_RULES: readonly AutoMatchRule[] = [
  { keywords: ["招商", "cmb"], theme: { colors: ["#6F1320", "#B91C1C", "#FCA5A5"], motif: "ribbon", light: false, matchedLabel: () => tr("招商银行") } },
  { keywords: ["工商", "icbc"], theme: { colors: ["#631217", "#991B1B", "#F5B759"], motif: "guilloche", light: false, matchedLabel: () => tr("工商银行") } },
  { keywords: ["建设", "ccb"], theme: { colors: ["#102B68", "#1D4ED8", "#93C5FD"], motif: "topo", light: false, matchedLabel: () => tr("建设银行") } },
  { keywords: ["农业", "abc"], theme: { colors: ["#064E3B", "#047857", "#6EE7B7"], motif: "botanical", light: false, matchedLabel: () => tr("农业银行") } },
  { keywords: ["中国银行", "boc"], theme: { colors: ["#581020", "#881337", "#FDA4AF"], motif: "guilloche", light: false, matchedLabel: () => tr("中国银行") } },
  { keywords: ["交通", "bocom"], theme: { colors: ["#172554", "#1E3A8A", "#93C5FD"], motif: "ribbon", light: false, matchedLabel: () => tr("交通银行") } },
  { keywords: ["平安", "pingan"], theme: { colors: ["#7C2D12", "#EA580C", "#FDBA74"], motif: "glow", light: false, matchedLabel: () => tr("平安银行") } },
  { keywords: ["邮储", "邮政", "psbc"], theme: { colors: ["#14532D", "#15803D", "#86EFAC"], motif: "botanical", light: false, matchedLabel: () => tr("邮储银行") } },
  { keywords: ["浦发", "spdb", "兴业", "cib", "民生", "cmbc"], theme: { colors: ["#0E3A5D", "#0284C7", "#7DD3FC"], motif: "topo", light: false, matchedLabel: () => tr("银行卡") } },
  { keywords: ["中信", "citic", "广发", "cgb"], theme: { colors: ["#701622", "#BE123C", "#FECDD3"], motif: "prism", light: false, matchedLabel: () => tr("银行卡") } },
  { keywords: ["支付宝", "alipay"], theme: { colors: ["#0B4A9E", "#1677FF", "#93C5FD"], motif: "ribbon", light: false, matchedLabel: () => "Alipay" } },
  { keywords: ["微信", "wechat"], theme: { colors: ["#065F46", "#07C160", "#A7F3D0"], motif: "glow", light: false, matchedLabel: () => "WeChat" } },
  { keywords: ["apple"], theme: { colors: ["#ECEFF4", "#D8DEE9", "#64748B"], motif: "frost", light: true, matchedLabel: () => "Apple" } },
  { keywords: ["chase"], theme: { colors: ["#0A2E5C", "#115293", "#60A5FA"], motif: "ribbon", light: false, matchedLabel: () => "Chase" } },
  { keywords: ["citi"], theme: { colors: ["#0C3B75", "#0369A1", "#F87171"], motif: "ribbon", light: false, matchedLabel: () => "Citi" } },
  { keywords: ["hsbc", "汇丰"], theme: { colors: ["#1F242B", "#374151", "#EF4444"], motif: "prism", light: false, matchedLabel: () => "HSBC" } },
  { keywords: ["revolut", "wise", "stripe", "monzo"], theme: { colors: ["#27246A", "#4F46E5", "#38BDF8"], motif: "prism", light: false, matchedLabel: () => "FinTech" } },
  { keywords: ["unionpay", "银联"], theme: { colors: ["#0B3B49", "#0F766E", "#F87171"], motif: "ribbon", light: false, matchedLabel: () => "UnionPay" } },
  { keywords: ["mastercard", "master", "万事达"], theme: { colors: ["#1B1C24", "#2E272E", "#F59E0B"], motif: "glow", light: false, matchedLabel: () => "Mastercard" } },
  { keywords: ["amex", "american express", "运通"], theme: { colors: ["#0D475E", "#197696", "#7DD3FC"], motif: "guilloche", light: false, matchedLabel: () => "Amex" } },
  { keywords: ["visa"], theme: { colors: ["#102B78", "#1D4ED8", "#F5B731"], motif: "ribbon", light: false, matchedLabel: () => "Visa" } },
  { keywords: ["jcb"], theme: { colors: ["#162447", "#1F4068", "#38BDF8"], motif: "prism", light: false, matchedLabel: () => "JCB" } },
  { keywords: ["discover"], theme: { colors: ["#1F242D", "#363D4A", "#F97316"], motif: "glow", light: false, matchedLabel: () => "Discover" } },
];

const FALLBACK_THEMES: readonly CardFaceVisualTheme[] = [
  { colors: ["#1E2659", "#3B4A9C", "#7DD3FC"], motif: "ribbon", light: false },
  { colors: ["#15383E", "#1F626E", "#5EEAD4"], motif: "topo", light: false },
  { colors: ["#321E4D", "#5B378C", "#D8B4FE"], motif: "prism", light: false },
  { colors: ["#183A2F", "#256651", "#86EFAC"], motif: "botanical", light: false },
  { colors: ["#3D241C", "#7C3F28", "#FDBA74"], motif: "obsidian", light: false },
  { colors: ["#242A38", "#3E4A61", "#93C5FD"], motif: "guilloche", light: false },
];

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function defaultPatternForItem(item?: VaultItem): CardFacePatternId {
  if (!item) return "aurora";
  if (item.kind === "billing-address") return "topography";
  if (item.kind === "identity") {
    if (item.walletTemplate === "MEMBERSHIP") return "obsidian";
    if (item.walletTemplate === "REWARDS") return "sunset";
    if (item.walletTemplate === "TRAVEL") return "topography";
    if (item.documentType === "PASSPORT") return "guilloche";
    return "aurora";
  }
  const index = stableHash(`${item.kind}:${item.title}`) % CARD_FACE_PATTERNS.length;
  return CARD_FACE_PATTERNS[index].id;
}

export function resolveAutoMatchTheme(item: VaultItem): CardFaceVisualTheme {
  if (item.kind === "card") {
    const haystack = [item.bankName, item.brand, item.title, item.nickname].filter(Boolean).join(" ").toLowerCase();
    for (const rule of CARD_MATCH_RULES) {
      if (rule.keywords.some((keyword) => haystack.includes(keyword))) return rule.theme;
    }
    if (item.cardType === "CREDIT") {
      return { colors: ["#1A1F3C", "#313B75", "#E8C478"], motif: "obsidian", light: false };
    }
    if (item.cardType === "PREPAID") {
      return { colors: ["#173B42", "#0F766E", "#67E8F9"], motif: "prism", light: false };
    }
  } else if (item.kind === "identity") {
    if (item.walletTemplate === "MEMBERSHIP") {
      return { colors: ["#1D1A2F", "#342E54", "#F5C469"], motif: "obsidian", light: false, matchedLabel: () => tr("会员卡") };
    }
    if (item.walletTemplate === "REWARDS") {
      return { colors: ["#5E183D", "#A21CAF", "#FDBA74"], motif: "glow", light: false, matchedLabel: () => tr("积分卡") };
    }
    if (item.walletTemplate === "TRAVEL") {
      return { colors: ["#0C4A6E", "#0284C7", "#7DD3FC"], motif: "topo", light: false, matchedLabel: () => tr("旅行票证") };
    }
    if (item.documentType === "PASSPORT") {
      return { colors: ["#4A1024", "#7C1D3A", "#EAB308"], motif: "guilloche", light: false, matchedLabel: () => tr("护照") };
    }
    if (item.documentType === "ID_CARD") {
      return { colors: ["#11385A", "#1E5F8E", "#7DD3FC"], motif: "guilloche", light: false, matchedLabel: () => tr("身份证") };
    }
    if (item.documentType === "DRIVER_LICENSE") {
      return { colors: ["#14433B", "#1F6E5C", "#6EE7B7"], motif: "topo", light: false, matchedLabel: () => tr("驾驶证") };
    }
    if (item.documentType === "SOCIAL_SECURITY") {
      return { colors: ["#1E293B", "#334155", "#94A3B8"], motif: "guilloche", light: false, matchedLabel: () => tr("社会保障号") };
    }
  } else if (item.kind === "billing-address") {
    return { colors: ["#2B2438", "#4A3B63", "#D8B4FE"], motif: "topo", light: false, matchedLabel: () => tr("地址信息") };
  }
  return FALLBACK_THEMES[stableHash(`${item.kind}:${item.title}`) % FALLBACK_THEMES.length];
}

export function resolveCardFaceVisualTheme(
  item: VaultItem,
  autoMatch: boolean,
  patternId?: CardFacePatternId,
): CardFaceVisualTheme {
  if (autoMatch) return resolveAutoMatchTheme(item);
  const spec = patternId && PATTERN_MAP[patternId] ? PATTERN_MAP[patternId] : PATTERN_MAP[defaultPatternForItem(item)];
  return { colors: spec.colors, motif: spec.motif, light: spec.light };
}
</script>

<script setup lang="ts">
import { computed, useId } from "vue";

const props = defineProps<{
  theme: CardFaceVisualTheme;
}>();

const uid = useId();
const bgGradId = computed(() => `cf-bg-${uid}`);
const glowGradId = computed(() => `cf-glow-${uid}`);
const accentGradId = computed(() => `cf-accent-${uid}`);
const strokeColor = computed(() => (props.theme.light ? "#1E293B" : "#FFFFFF"));
</script>

<template>
  <svg
    class="card-face-pattern-svg"
    viewBox="0 0 380 240"
    preserveAspectRatio="xMidYMid slice"
    aria-hidden="true"
  >
    <defs>
      <linearGradient :id="bgGradId" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" :stop-color="theme.colors[0]" />
        <stop offset="100%" :stop-color="theme.colors[1]" />
      </linearGradient>
      <radialGradient :id="glowGradId" cx="82%" cy="18%" r="68%">
        <stop offset="0%" :stop-color="theme.colors[2]" :stop-opacity="theme.light ? 0.28 : 0.42" />
        <stop offset="55%" :stop-color="theme.colors[2]" :stop-opacity="theme.light ? 0.08 : 0.12" />
        <stop offset="100%" :stop-color="theme.colors[1]" stop-opacity="0" />
      </radialGradient>
      <linearGradient :id="accentGradId" x1="0%" y1="100%" x2="100%" y2="0%">
        <stop offset="0%" :stop-color="theme.colors[2]" stop-opacity="0" />
        <stop offset="50%" :stop-color="theme.colors[2]" :stop-opacity="theme.light ? 0.22 : 0.34" />
        <stop offset="100%" :stop-color="strokeColor" stop-opacity="0.16" />
      </linearGradient>
    </defs>

    <rect width="380" height="240" :fill="`url(#${bgGradId})`" />
    <rect width="380" height="240" :fill="`url(#${glowGradId})`" />

    <g v-if="theme.motif === 'ribbon'">
      <path d="M-20 175 C 75 95, 195 215, 400 72 L 400 132 C 210 250, 95 148, -20 220 Z" :fill="`url(#${accentGradId})`" />
      <path d="M-10 42 C 110 120, 225 -10, 395 58" fill="none" :stroke="strokeColor" stroke-opacity="0.18" stroke-width="1.5" />
      <circle cx="318" cy="48" r="76" :fill="theme.colors[2]" fill-opacity="0.12" />
      <circle cx="64" cy="206" r="54" :fill="strokeColor" fill-opacity="0.06" />
    </g>

    <g v-else-if="theme.motif === 'obsidian'">
      <path d="M-30 198 L 290 -20 L 340 -20 L 20 240 Z" :fill="`url(#${accentGradId})`" />
      <line x1="0" y1="210" x2="310" y2="-10" :stroke="theme.colors[2]" stroke-opacity="0.45" stroke-width="1.2" />
      <line x1="36" y1="240" x2="346" y2="20" :stroke="theme.colors[2]" stroke-opacity="0.22" stroke-width="0.9" />
      <circle cx="316" cy="186" r="92" fill="none" :stroke="theme.colors[2]" stroke-opacity="0.16" stroke-width="1.2" />
      <circle cx="316" cy="186" r="64" fill="none" :stroke="theme.colors[2]" stroke-opacity="0.12" stroke-width="1" />
    </g>

    <g v-else-if="theme.motif === 'topo'" fill="none" :stroke="strokeColor">
      <path d="M-20 56 C 48 26, 98 96, 178 68 C 258 40, 302 104, 400 62" stroke-opacity="0.2" stroke-width="1.2" />
      <path d="M-20 96 C 60 66, 114 134, 194 106 C 274 78, 316 142, 400 102" stroke-opacity="0.17" stroke-width="1.2" />
      <path d="M-20 138 C 72 108, 128 176, 208 148 C 288 120, 328 184, 400 146" stroke-opacity="0.14" stroke-width="1.2" />
      <path d="M-20 182 C 82 152, 140 214, 224 188 C 302 164, 340 218, 400 190" stroke-opacity="0.11" stroke-width="1.2" />
      <ellipse cx="304" cy="54" rx="54" ry="34" :stroke="theme.colors[2]" stroke-opacity="0.34" stroke-width="1.3" />
      <ellipse cx="304" cy="54" rx="28" ry="18" :stroke="theme.colors[2]" stroke-opacity="0.24" stroke-width="1.1" />
    </g>

    <g v-else-if="theme.motif === 'guilloche'" fill="none">
      <circle cx="306" cy="120" r="118" :stroke="theme.colors[2]" stroke-opacity="0.2" stroke-width="1.1" />
      <circle cx="306" cy="120" r="96" :stroke="strokeColor" stroke-opacity="0.14" stroke-width="1" stroke-dasharray="4 4" />
      <circle cx="306" cy="120" r="74" :stroke="theme.colors[2]" stroke-opacity="0.24" stroke-width="1.1" />
      <circle cx="306" cy="120" r="52" :stroke="strokeColor" stroke-opacity="0.16" stroke-width="1" />
      <path d="M-10 194 Q 95 148, 190 194 T 390 194" :stroke="theme.colors[2]" stroke-opacity="0.28" stroke-width="1.2" />
      <path d="M-10 206 Q 95 160, 190 206 T 390 206" :stroke="strokeColor" stroke-opacity="0.14" stroke-width="1" />
    </g>

    <g v-else-if="theme.motif === 'prism'">
      <polygon points="210,0 380,0 380,150 264,112" :fill="theme.colors[2]" fill-opacity="0.18" />
      <polygon points="264,112 380,150 380,240 192,240" :fill="strokeColor" fill-opacity="0.08" />
      <polygon points="0,156 140,240 0,240" :fill="theme.colors[2]" fill-opacity="0.15" />
      <path d="M210 0 L 264 112 L 192 240" fill="none" :stroke="strokeColor" stroke-opacity="0.2" stroke-width="1.2" />
    </g>

    <g v-else-if="theme.motif === 'botanical'">
      <path d="M242 240 C 234 156, 294 82, 380 42 L 380 240 Z" :fill="theme.colors[2]" fill-opacity="0.16" />
      <path d="M286 240 C 282 178, 326 126, 380 100" fill="none" :stroke="strokeColor" stroke-opacity="0.22" stroke-width="1.4" />
      <path d="M-10 24 C 66 16, 126 62, 134 128 C 72 134, 18 96, -10 24 Z" :fill="strokeColor" fill-opacity="0.07" />
      <circle cx="72" cy="186" r="46" :fill="theme.colors[2]" fill-opacity="0.1" />
    </g>

    <g v-else-if="theme.motif === 'glow'">
      <circle cx="310" cy="46" r="98" :fill="theme.colors[2]" fill-opacity="0.24" />
      <circle cx="242" cy="86" r="68" :fill="strokeColor" fill-opacity="0.08" />
      <circle cx="62" cy="212" r="84" :fill="theme.colors[2]" fill-opacity="0.14" />
      <path d="M-10 162 C 102 128, 224 198, 390 132" fill="none" :stroke="strokeColor" stroke-opacity="0.18" stroke-width="1.3" />
    </g>

    <g v-else>
      <path d="M-20 186 L 268 -20 L 352 -20 L 64 240 Z" fill="#FFFFFF" fill-opacity="0.34" />
      <circle cx="318" cy="52" r="82" :fill="theme.colors[2]" fill-opacity="0.09" />
      <path d="M-10 202 C 110 176, 240 218, 390 174" fill="none" :stroke="strokeColor" stroke-opacity="0.12" stroke-width="1.1" />
    </g>
  </svg>
</template>

<style scoped>
.card-face-pattern-svg {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
