<script lang="ts">
import type { CardFaceConfig, CardFaceLayout } from "../core/model";
import { tr } from "../i18n";
import type { CardFacePatternId } from "./CardFacePatternLayer.vue";

export type CardFaceDisplayMode = NonNullable<CardFaceConfig["displayMode"]>;

export interface CardFaceDraftState {
  enabled: boolean;
  autoMatch: boolean;
  pattern: CardFacePatternId;
  imageAttachmentName: string | null;
  layout: CardFaceLayout;
  displayMode: CardFaceDisplayMode;
  showBrandIcon: boolean;
  hideSubtitle: boolean;
  hideFooterStart: boolean;
  hideFooterEnd: boolean;
  brightness: number;
  blur: number;
  weight: number;
  width: number;
}

export function cardFaceLayoutLabel(layout: CardFaceLayout): string {
  switch (layout) {
    case "Brand": return tr("品牌");
    case "Bank": return tr("银行卡");
    case "Ticket": return tr("票据");
    case "Poster": return tr("海报");
    case "Badge": return tr("徽章");
    case "Rail": return tr("侧栏");
  }
}
</script>

<script setup lang="ts">
import "@m3e/web/slider";
import { CARD_FACE_LAYOUTS } from "../core/card-face";
import { computed, ref, useId, watch } from "vue";
import type { ProviderAccount, VaultItem } from "../core/model";
import { materialOptionTag, materialSelectTag } from "../lib/material-controls";
import CardFaceImagePicker from "./CardFaceImagePicker.vue";
import CardFacePatternLayer, {
  CARD_FACE_PATTERNS,
  cardFacePatternLabel,
  resolveAutoMatchTheme,
  type CardFaceVisualTheme,
} from "./CardFacePatternLayer.vue";
import CardFaceStackPreview from "./CardFaceStackPreview.vue";
import M3eIconBadge from "./M3eIconBadge.vue";
import WalletCardFace from "./WalletCardFace.vue";

type BackgroundSource = "auto" | "pattern" | "image";

const props = defineProps<{
  modelValue: CardFaceDraftState;
  previewItem?: VaultItem;
  owner?: VaultItem;
  providers: ProviderAccount[];
  disabled?: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: CardFaceDraftState];
}>();

const uid = useId();
const enableLabelId = `cf-enable-label-${uid}`;
const enableDescId = `cf-enable-desc-${uid}`;

const previewMode = ref<"single" | "stack">("single");
const layoutPickedManually = ref(false);

function deriveSource(state: CardFaceDraftState): BackgroundSource {
  if (state.imageAttachmentName) return "image";
  return state.autoMatch ? "auto" : "pattern";
}

const sourceTab = ref<BackgroundSource>(deriveSource(props.modelValue));

watch(
  () => [props.modelValue.imageAttachmentName, props.modelValue.autoMatch] as const,
  ([imageName, autoMatch]) => {
    if (imageName) sourceTab.value = "image";
    else if (autoMatch && sourceTab.value !== "image") sourceTab.value = "auto";
    else if (!autoMatch && sourceTab.value === "auto") sourceTab.value = "pattern";
  },
);

const displayModes = ["ALL", "CARD_NUMBER_ONLY", "HIDDEN"] as const;
const displayModeLabels = computed<Record<CardFaceDisplayMode, string>>(() => ({
  ALL: tr("显示全部"),
  CARD_NUMBER_ONLY: tr("只显示卡号"),
  HIDDEN: tr("隐藏信息"),
}));

const autoMatchInfo = computed(() =>
  props.previewItem ? resolveAutoMatchTheme(props.previewItem) : undefined,
);

const hasCustomTuning = computed(
  () =>
    props.modelValue.brightness !== 100 ||
    props.modelValue.blur !== 0 ||
    props.modelValue.weight !== 550 ||
    props.modelValue.width !== 100,
);

const stageStatusText = computed(() => {
  if (!props.modelValue.enabled) return tr("默认自动匹配");
  const layoutText = cardFaceLayoutLabel(props.modelValue.layout);
  const bgText = props.modelValue.imageAttachmentName
    ? tr("自选图片")
    : props.modelValue.autoMatch
      ? tr("自动匹配")
      : tr("内置图案");
  return `${layoutText} · ${bgText}`;
});

function patch(updates: Partial<CardFaceDraftState>) {
  emit("update:modelValue", { ...props.modelValue, ...updates });
}

function toggleEnabled() {
  if (props.disabled) return;
  patch({ enabled: !props.modelValue.enabled });
}

function selectSource(next: BackgroundSource) {
  sourceTab.value = next;
  if (next === "auto") {
    const updates: Partial<CardFaceDraftState> = { autoMatch: true, imageAttachmentName: null };
    if (!layoutPickedManually.value && props.modelValue.imageAttachmentName && props.modelValue.layout === "Bank") {
      updates.layout = "Brand";
    }
    patch(updates);
  } else if (next === "pattern") {
    const updates: Partial<CardFaceDraftState> = { autoMatch: false, imageAttachmentName: null };
    if (!layoutPickedManually.value && props.modelValue.imageAttachmentName && props.modelValue.layout === "Bank") {
      updates.layout = "Brand";
    }
    patch(updates);
  } else {
    patch({ autoMatch: false });
  }
}

function selectPattern(pattern: CardFacePatternId) {
  sourceTab.value = "pattern";
  patch({ autoMatch: false, imageAttachmentName: null, pattern });
}

function selectImage(name: string) {
  const cleaned = name.trim() || null;
  sourceTab.value = "image";
  const updates: Partial<CardFaceDraftState> = {
    autoMatch: false,
    imageAttachmentName: cleaned,
  };
  if (cleaned && !layoutPickedManually.value && props.modelValue.layout === "Brand") {
    updates.layout = "Bank";
  }
  patch(updates);
}

function selectLayout(layout: CardFaceLayout) {
  layoutPickedManually.value = true;
  patch({ layout });
}

function resetTuning() {
  patch({ brightness: 100, blur: 0, weight: 550, width: 100 });
}

function patternTheme(spec: (typeof CARD_FACE_PATTERNS)[number]): CardFaceVisualTheme {
  return { colors: spec.colors, motif: spec.motif, light: spec.light };
}
</script>

<template>
  <div class="card-face-dialog-layout">
    <section class="card-face-preview-stage" :aria-label="tr('卡面预览')">
      <div class="card-face-stage-bar">
        <span class="card-face-stage-pill">{{ stageStatusText }}</span>
        <div class="card-face-view-switch" role="group" :aria-label="tr('预览方式')">
          <button
            type="button"
            class="card-face-pill-btn"
            :class="{ 'is-active': previewMode === 'single' }"
            :aria-pressed="previewMode === 'single'"
            @click="previewMode = 'single'"
          >
            <m3e-icon name="credit_card" aria-hidden="true" />
            <span>{{ tr('单卡预览') }}</span>
          </button>
          <button
            type="button"
            class="card-face-pill-btn"
            :class="{ 'is-active': previewMode === 'stack' }"
            :aria-pressed="previewMode === 'stack'"
            @click="previewMode = 'stack'"
          >
            <m3e-icon name="layers" aria-hidden="true" />
            <span>{{ tr('堆叠预览') }}</span>
          </button>
        </div>
      </div>

      <div v-if="previewItem" class="card-face-stage-canvas">
        <CardFaceStackPreview v-if="previewMode === 'stack'">
          <WalletCardFace class="card-face-preview-card" :item="previewItem" :owner="owner" eager />
        </CardFaceStackPreview>
        <WalletCardFace v-else class="card-face-preview-card" :item="previewItem" :owner="owner" eager />
      </div>
    </section>

    <div class="card-face-control-stack">
      <section class="card-face-control-card card-face-enable-card">
        <div class="card-face-switch-row">
          <M3eIconBadge tone="primary" size="34px" icon-size="18px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon name="style" aria-hidden="true" />
          </M3eIconBadge>
          <div class="card-face-switch-copy">
            <strong :id="enableLabelId">{{ tr('启用自定义卡面') }}</strong>
            <small :id="enableDescId">{{ tr('无需图片也可保存，支持排版、内置图案、自动匹配与字形调整。') }}</small>
          </div>
          <m3e-switch
            :checked.prop="modelValue.enabled"
            :disabled="disabled"
            :aria-labelledby="enableLabelId"
            :aria-describedby="enableDescId"
            @beforeinput.prevent="toggleEnabled"
          />
        </div>
      </section>

      <template v-if="modelValue.enabled">
        <section class="card-face-control-card card-face-options-card">
          <div class="card-face-group-head">
            <M3eIconBadge tone="secondary" size="30px" icon-size="16px" :animate-on-hover="false" aria-hidden="true">
              <m3e-icon name="wallpaper" aria-hidden="true" />
            </M3eIconBadge>
            <h3>{{ tr('卡面背景') }}</h3>
          </div>

          <div class="card-face-source-tabs" role="group" :aria-label="tr('卡面背景')">
            <button
              type="button"
              class="card-face-source-btn"
              :class="{ 'is-active': sourceTab === 'auto' }"
              :aria-pressed="sourceTab === 'auto'"
              @click="selectSource('auto')"
            >
              <m3e-icon name="auto_awesome" aria-hidden="true" />
              <span>{{ tr('自动匹配') }}</span>
            </button>
            <button
              type="button"
              class="card-face-source-btn"
              :class="{ 'is-active': sourceTab === 'pattern' }"
              :aria-pressed="sourceTab === 'pattern'"
              @click="selectSource('pattern')"
            >
              <m3e-icon name="texture" aria-hidden="true" />
              <span>{{ tr('内置图案') }}</span>
            </button>
            <button
              type="button"
              class="card-face-source-btn"
              :class="{ 'is-active': sourceTab === 'image' }"
              :aria-pressed="sourceTab === 'image'"
              @click="selectSource('image')"
            >
              <m3e-icon name="image" aria-hidden="true" />
              <span>{{ tr('自选图片') }}</span>
            </button>
          </div>

          <div v-if="sourceTab === 'auto'" class="card-face-auto-callout">
            <m3e-icon name="auto_awesome" aria-hidden="true" />
            <span>
              {{
                autoMatchInfo?.matchedLabel
                  ? tr('已根据卡片信息自动匹配：{0}', { 0: autoMatchInfo.matchedLabel() })
                  : tr('将根据卡片名称、银行或证件类型自动匹配配色与纹理。')
              }}
            </span>
          </div>

          <div v-else-if="sourceTab === 'pattern'" class="card-face-pattern-grid" role="group" :aria-label="tr('内置图案')">
            <button
              v-for="spec in CARD_FACE_PATTERNS"
              :key="spec.id"
              type="button"
              class="card-face-pattern-swatch"
              :class="{ 'is-selected': modelValue.pattern === spec.id }"
              :aria-pressed="modelValue.pattern === spec.id"
              @click="selectPattern(spec.id)"
            >
              <span class="card-face-pattern-thumb">
                <CardFacePatternLayer :theme="patternTheme(spec)" />
                <span v-if="modelValue.pattern === spec.id" class="card-face-swatch-check" aria-hidden="true">
                  <m3e-icon name="check" />
                </span>
              </span>
              <span class="card-face-pattern-name">{{ cardFacePatternLabel(spec.id) }}</span>
            </button>
          </div>

          <div v-else class="card-face-image-panel">
            <CardFaceImagePicker
              :model-value="modelValue.imageAttachmentName ?? ''"
              :owner="owner"
              :providers="providers"
              @update:model-value="selectImage"
            />
          </div>
        </section>

        <section class="card-face-control-card card-face-options-card">
          <div class="card-face-group-head">
            <M3eIconBadge tone="tertiary" size="30px" icon-size="16px" :animate-on-hover="false" aria-hidden="true">
              <m3e-icon name="grid_view" aria-hidden="true" />
            </M3eIconBadge>
            <h3>{{ tr('卡面排版') }}</h3>
          </div>

          <div class="card-face-layout-grid" role="group" :aria-label="tr('卡面排版')">
            <button
              v-for="layoutId in CARD_FACE_LAYOUTS"
              :key="layoutId"
              type="button"
              class="card-face-layout-card"
              :class="{ 'is-selected': modelValue.layout === layoutId }"
              :data-layout-option="layoutId"
              :aria-pressed="modelValue.layout === layoutId"
              @click="selectLayout(layoutId)"
            >
              <svg class="card-face-layout-wireframe" viewBox="0 0 88 56" aria-hidden="true">
                <rect x="1.5" y="1.5" width="85" height="53" rx="9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.24" stroke-width="1.5" />
                <template v-if="layoutId === 'Brand'">
                  <rect x="8" y="8" width="11" height="11" rx="3.5" fill="currentColor" fill-opacity="0.45" />
                  <rect x="23" y="9" width="28" height="4" rx="2" fill="currentColor" fill-opacity="0.55" />
                  <rect x="23" y="15" width="18" height="3" rx="1.5" fill="currentColor" fill-opacity="0.3" />
                  <rect x="64" y="9" width="15" height="6" rx="3" fill="currentColor" fill-opacity="0.32" />
                  <rect x="8" y="30" width="44" height="5" rx="2.5" fill="currentColor" fill-opacity="0.65" />
                  <rect x="8" y="43" width="24" height="3.5" rx="1.75" fill="currentColor" fill-opacity="0.34" />
                  <rect x="61" y="43" width="18" height="3.5" rx="1.75" fill="currentColor" fill-opacity="0.34" />
                </template>
                <template v-else-if="layoutId === 'Bank'">
                  <rect x="8" y="8" width="32" height="4" rx="2" fill="currentColor" fill-opacity="0.5" />
                  <rect x="8" y="14" width="20" height="3" rx="1.5" fill="currentColor" fill-opacity="0.28" />
                  <rect x="8" y="22" width="12" height="9" rx="2.5" fill="currentColor" fill-opacity="0.42" />
                  <rect x="8" y="34" width="48" height="4.5" rx="2.25" fill="currentColor" fill-opacity="0.68" />
                  <rect x="8" y="44" width="24" height="3" rx="1.5" fill="currentColor" fill-opacity="0.34" />
                  <rect x="37" y="44" width="14" height="3" rx="1.5" fill="currentColor" fill-opacity="0.34" />
                  <rect x="65" y="42" width="14" height="6" rx="3" fill="currentColor" fill-opacity="0.48" />
                </template>
                <template v-else-if="layoutId === 'Ticket'">
                  <line x1="63" y1="6" x2="63" y2="50" stroke="currentColor" stroke-opacity="0.38" stroke-width="1.3" stroke-dasharray="3 2.5" />
                  <rect x="8" y="9" width="34" height="4" rx="2" fill="currentColor" fill-opacity="0.55" />
                  <rect x="8" y="15" width="22" height="3" rx="1.5" fill="currentColor" fill-opacity="0.3" />
                  <rect x="8" y="29" width="42" height="5" rx="2.5" fill="currentColor" fill-opacity="0.65" />
                  <rect x="8" y="43" width="28" height="3.5" rx="1.75" fill="currentColor" fill-opacity="0.34" />
                  <rect x="70" y="11" width="10" height="22" rx="2" fill="currentColor" fill-opacity="0.35" />
                  <rect x="69" y="41" width="12" height="4" rx="2" fill="currentColor" fill-opacity="0.45" />
                </template>
                <template v-else-if="layoutId === 'Poster'">
                  <rect x="62" y="8" width="17" height="6" rx="3" fill="currentColor" fill-opacity="0.34" />
                  <rect x="2" y="25" width="84" height="29" rx="7" fill="currentColor" fill-opacity="0.16" />
                  <rect x="8" y="30" width="48" height="6" rx="2.5" fill="currentColor" fill-opacity="0.7" />
                  <rect x="8" y="39" width="32" height="3.5" rx="1.75" fill="currentColor" fill-opacity="0.45" />
                  <rect x="8" y="46" width="24" height="3" rx="1.5" fill="currentColor" fill-opacity="0.32" />
                  <rect x="60" y="46" width="19" height="3" rx="1.5" fill="currentColor" fill-opacity="0.32" />
                </template>
                <template v-else-if="layoutId === 'Badge'">
                  <rect x="35" y="5" width="18" height="3" rx="1.5" fill="currentColor" fill-opacity="0.38" />
                  <rect x="8" y="13" width="15" height="15" rx="5" fill="currentColor" fill-opacity="0.48" />
                  <rect x="27" y="14" width="32" height="4.5" rx="2" fill="currentColor" fill-opacity="0.6" />
                  <rect x="27" y="21" width="20" height="3" rx="1.5" fill="currentColor" fill-opacity="0.32" />
                  <rect x="8" y="32" width="36" height="6" rx="3" fill="currentColor" fill-opacity="0.28" />
                  <line x1="8" y1="42" x2="80" y2="42" stroke="currentColor" stroke-opacity="0.22" stroke-width="1" />
                  <rect x="8" y="45" width="24" height="3" rx="1.5" fill="currentColor" fill-opacity="0.36" />
                  <rect x="61" y="45" width="19" height="3" rx="1.5" fill="currentColor" fill-opacity="0.36" />
                </template>
                <template v-else>
                  <rect x="2" y="2" width="15" height="52" rx="7" fill="currentColor" fill-opacity="0.18" />
                  <circle cx="9.5" cy="13" r="4" fill="currentColor" fill-opacity="0.52" />
                  <rect x="8.5" y="30" width="2" height="16" rx="1" fill="currentColor" fill-opacity="0.34" />
                  <rect x="23" y="9" width="34" height="4.5" rx="2" fill="currentColor" fill-opacity="0.58" />
                  <rect x="23" y="16" width="22" height="3" rx="1.5" fill="currentColor" fill-opacity="0.3" />
                  <rect x="23" y="29" width="44" height="5" rx="2.5" fill="currentColor" fill-opacity="0.68" />
                  <rect x="23" y="43" width="24" height="3.5" rx="1.75" fill="currentColor" fill-opacity="0.34" />
                  <rect x="62" y="43" width="18" height="3.5" rx="1.75" fill="currentColor" fill-opacity="0.34" />
                </template>
              </svg>
              <span class="card-face-layout-name">{{ cardFaceLayoutLabel(layoutId) }}</span>
            </button>
          </div>
        </section>

        <section class="card-face-control-card card-face-options-card">
          <div class="card-face-group-head">
            <M3eIconBadge tone="primary" size="30px" icon-size="16px" :animate-on-hover="false" aria-hidden="true">
              <m3e-icon name="visibility" aria-hidden="true" />
            </M3eIconBadge>
            <h3>{{ tr('信息显示') }}</h3>
          </div>

          <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="field">
            <label slot="label">{{ tr('卡面显示模式') }}</label>
            <component
              :is="materialSelectTag"
              @input="patch({ displayMode: ($event.target as HTMLElement & { value: CardFaceDisplayMode }).value })"
            >
              <component
                :is="materialOptionTag"
                v-for="mode in displayModes"
                :key="mode"
                :value="mode"
                :selected.prop="modelValue.displayMode === mode"
              >{{ displayModeLabels[mode] }}</component>
            </component>
          </m3e-form-field>

          <div class="card-face-visibility-grid">
            <label v-choice-label class="card-face-choice-row">
              <m3e-checkbox
                :checked.prop="modelValue.showBrandIcon"
                :disabled="modelValue.displayMode === 'HIDDEN'"
                @input="patch({ showBrandIcon: ($event.target as HTMLElement & { checked: boolean }).checked })"
              />
              <span>{{ tr('显示卡组织图标') }}</span>
            </label>

            <label v-choice-label class="card-face-choice-row">
              <m3e-checkbox
                :checked.prop="modelValue.hideSubtitle"
                :disabled="modelValue.displayMode !== 'ALL'"
                @input="patch({ hideSubtitle: ($event.target as HTMLElement & { checked: boolean }).checked })"
              />
              <span>{{ tr('隐藏副标题') }}</span>
            </label>

            <label v-choice-label class="card-face-choice-row">
              <m3e-checkbox
                :checked.prop="modelValue.hideFooterStart"
                :disabled="modelValue.displayMode !== 'ALL'"
                @input="patch({ hideFooterStart: ($event.target as HTMLElement & { checked: boolean }).checked })"
              />
              <span>{{ tr('隐藏左下角信息') }}</span>
            </label>

            <label v-choice-label class="card-face-choice-row">
              <m3e-checkbox
                :checked.prop="modelValue.hideFooterEnd"
                :disabled="modelValue.displayMode !== 'ALL'"
                @input="patch({ hideFooterEnd: ($event.target as HTMLElement & { checked: boolean }).checked })"
              />
              <span>{{ tr('隐藏右下角信息') }}</span>
            </label>
          </div>
          <p v-if="modelValue.displayMode !== 'ALL'" class="card-face-subtle-hint">
            {{ tr('副标题与页脚开关仅在“显示全部”模式下生效；隐藏字段不会渲染到卡面中。') }}
          </p>
        </section>

        <section class="card-face-control-card card-face-options-card">
          <div class="card-face-group-head card-face-group-head--split">
            <div class="card-face-group-head-lead">
              <M3eIconBadge tone="secondary" size="30px" icon-size="16px" :animate-on-hover="false" aria-hidden="true">
                <m3e-icon name="tune" aria-hidden="true" />
              </M3eIconBadge>
              <h3>{{ tr('画面与字形') }}</h3>
            </div>
            <m3e-button v-if="hasCustomTuning" type="button" variant="text" class="card-face-reset-btn" @click="resetTuning">
              <m3e-icon slot="icon" name="restart_alt" />
              {{ tr('重置默认') }}
            </m3e-button>
          </div>

          <div class="card-face-slider-grid">
            <div class="card-face-slider-field">
              <div class="card-face-slider-head">
                <span>{{ tr('亮度') }}</span>
                <output>{{ modelValue.brightness }}%</output>
              </div>
              <m3e-slider labelled :min.prop="50" :max.prop="150" :step.prop="5">
                <m3e-slider-thumb
                  :value.prop="modelValue.brightness"
                  :aria-label="tr('亮度')"
                  @input="patch({ brightness: Number(($event.target as HTMLElement & { value: number }).value) })"
                />
              </m3e-slider>
            </div>

            <div class="card-face-slider-field">
              <div class="card-face-slider-head">
                <span>{{ tr('模糊') }}</span>
                <output>{{ modelValue.blur }}%</output>
              </div>
              <m3e-slider labelled :min.prop="0" :max.prop="100" :step.prop="1">
                <m3e-slider-thumb
                  :value.prop="modelValue.blur"
                  :aria-label="tr('模糊')"
                  @input="patch({ blur: Number(($event.target as HTMLElement & { value: number }).value) })"
                />
              </m3e-slider>
            </div>

            <div class="card-face-slider-field">
              <div class="card-face-slider-head">
                <span>{{ tr('字重') }}</span>
                <output>{{ modelValue.weight }}</output>
              </div>
              <m3e-slider labelled :min.prop="300" :max.prop="900" :step.prop="50">
                <m3e-slider-thumb
                  :value.prop="modelValue.weight"
                  :aria-label="tr('字重')"
                  @input="patch({ weight: Number(($event.target as HTMLElement & { value: number }).value) })"
                />
              </m3e-slider>
            </div>

            <div class="card-face-slider-field">
              <div class="card-face-slider-head">
                <span>{{ tr('字宽') }}</span>
                <output>{{ modelValue.width }}%</output>
              </div>
              <m3e-slider labelled :min.prop="50" :max.prop="150" :step.prop="5">
                <m3e-slider-thumb
                  :value.prop="modelValue.width"
                  :aria-label="tr('字宽')"
                  @input="patch({ width: Number(($event.target as HTMLElement & { value: number }).value) })"
                />
              </m3e-slider>
            </div>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.card-face-dialog-layout {
  --card-face-card-bg: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  --card-face-field-bg: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  display: grid;
  gap: 14px;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

:global(:root[data-theme='dark']) .card-face-dialog-layout {
  --card-face-card-bg: var(--md-sys-color-surface-container, var(--app-surface-mid));
  --card-face-field-bg: var(--md-sys-color-surface-container-high, var(--app-surface-high));
}

.card-face-preview-stage {
  display: grid;
  gap: 14px;
  min-width: 0;
  padding: 16px;
  border-radius: 24px;
  background: radial-gradient(
      circle at 85% 15%,
      color-mix(in srgb, var(--md-sys-color-primary-container, var(--app-selected)) 34%, transparent),
      transparent 58%
    ),
    var(--md-sys-color-surface-container, var(--app-surface-mid));
}

.card-face-stage-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.card-face-stage-pill {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 500;
  overflow-wrap: anywhere;
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  background: var(--md-sys-color-secondary-container, var(--app-selected));
}

.card-face-view-switch {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 3px;
  border-radius: 999px;
  max-width: 100%;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
}

.card-face-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 4px 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font: 500 0.8rem/1.3 var(--font-ui);
  cursor: pointer;
  max-width: 100%;
  overflow-wrap: anywhere;
  transition: background-color 160ms ease, color 160ms ease;
}

.card-face-pill-btn m3e-icon {
  --m3e-icon-size: 16px;
  flex: none;
}

.card-face-pill-btn.is-active {
  background: var(--md-sys-color-primary, var(--app-primary));
  color: var(--md-sys-color-on-primary, var(--app-on-primary));
}

.card-face-pill-btn:focus-visible {
  outline: 2px solid var(--md-sys-color-primary, var(--app-primary));
  outline-offset: 2px;
}

.card-face-stage-canvas {
  display: grid;
  place-items: center;
  width: 100%;
  min-width: 0;
}

.card-face-preview-card {
  width: 100%;
  max-width: 340px;
  box-shadow: 0 8px 24px color-mix(in srgb, #000 18%, transparent);
}

.card-face-control-stack {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.card-face-control-card {
  display: grid;
  gap: 14px;
  min-width: 0;
  padding: 16px;
  border-radius: 6px;
  background: var(--card-face-card-bg);
}

.card-face-control-card:first-child {
  border-radius: 22px 22px 6px 6px;
}

.card-face-control-card:last-child {
  border-radius: 6px 6px 22px 22px;
}

.card-face-control-card:only-child {
  border-radius: 22px;
}

.card-face-options-card {
  --editor-field-surface: var(--card-face-field-bg);
  animation: card-face-reveal 180ms cubic-bezier(0.32, 0.72, 0, 1);
}

.card-face-options-card :deep(m3e-form-field) {
  width: 100%;
  min-width: 0;
  --m3e-form-field-container-shape: 18px;
}

.card-face-switch-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.card-face-switch-row m3e-switch:focus-visible {
  outline: none;
}

.card-face-switch-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.card-face-switch-copy strong {
  font-size: 0.94rem;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.card-face-switch-copy small {
  font-size: 0.8rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}

.card-face-group-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.card-face-group-head--split {
  justify-content: space-between;
  flex-wrap: wrap;
}

.card-face-group-head-lead {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.card-face-group-head h3 {
  margin: 0;
  font: 600 0.9rem/1.35 var(--font-ui);
  color: var(--md-sys-color-on-surface, var(--app-text));
  overflow-wrap: anywhere;
}

.card-face-reset-btn {
  --m3e-button-container-height: 32px;
}

.card-face-source-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  min-width: 0;
}

.card-face-source-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  min-height: 40px;
  padding: 6px 10px;
  border: 0;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font: 500 0.84rem/1.3 var(--font-ui);
  cursor: pointer;
  overflow-wrap: anywhere;
  transition: background-color 160ms ease, color 160ms ease, border-radius 200ms cubic-bezier(0.32, 0.72, 0, 1);
}

.card-face-source-btn m3e-icon {
  --m3e-icon-size: 18px;
  flex: none;
}

.card-face-source-btn.is-active {
  border-radius: 999px;
  background: var(--md-sys-color-primary-container, var(--app-selected));
  color: var(--md-sys-color-on-primary-container, var(--app-text));
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--md-sys-color-primary, var(--app-primary)) 45%, transparent);
}

.card-face-source-btn:focus-visible {
  outline: 2px solid var(--md-sys-color-primary, var(--app-primary));
  outline-offset: 2px;
}

.card-face-auto-callout {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 16px;
  background: color-mix(
    in srgb,
    var(--md-sys-color-secondary-container, var(--app-selected)) 42%,
    var(--md-sys-color-surface-container-high, var(--app-surface-high))
  );
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: 0.82rem;
  line-height: 1.5;
  min-width: 0;
  overflow-wrap: anywhere;
}

.card-face-auto-callout m3e-icon {
  --m3e-icon-size: 18px;
  flex: none;
  margin-top: 1px;
  color: var(--md-sys-color-primary, var(--app-primary));
}

.card-face-pattern-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  min-width: 0;
}

.card-face-pattern-swatch {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 6px;
  border: 0;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  color: var(--md-sys-color-on-surface, var(--app-text));
  text-align: center;
  cursor: pointer;
  transition: transform 180ms cubic-bezier(0.32, 0.72, 0, 1), background-color 160ms ease;
}

.card-face-pattern-swatch:hover {
  transform: translateY(-1px);
}

.card-face-pattern-swatch.is-selected {
  background: var(--md-sys-color-primary-container, var(--app-selected));
  box-shadow: inset 0 0 0 2px var(--md-sys-color-primary, var(--app-primary));
}

.card-face-pattern-swatch:focus-visible {
  outline: 2px solid var(--md-sys-color-primary, var(--app-primary));
  outline-offset: 2px;
}

.card-face-pattern-thumb {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1.586;
  border-radius: 11px;
  overflow: hidden;
}

.card-face-swatch-check {
  position: absolute;
  right: 5px;
  bottom: 5px;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  background: var(--md-sys-color-primary, var(--app-primary));
  color: var(--md-sys-color-on-primary, var(--app-on-primary));
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
}

.card-face-swatch-check m3e-icon {
  --m3e-icon-size: 14px;
}

.card-face-pattern-name {
  font-size: 0.76rem;
  font-weight: 500;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.card-face-image-panel {
  min-width: 0;
}

.card-face-layout-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  min-width: 0;
}

.card-face-layout-card {
  display: grid;
  gap: 7px;
  justify-items: center;
  min-width: 0;
  padding: 10px 8px 9px;
  border: 0;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-high, var(--app-surface-high));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  cursor: pointer;
  transition: background-color 160ms ease, color 160ms ease, transform 180ms cubic-bezier(0.32, 0.72, 0, 1);
}

.card-face-layout-card:hover {
  transform: translateY(-1px);
  color: var(--md-sys-color-on-surface, var(--app-text));
}

.card-face-layout-card.is-selected {
  background: var(--md-sys-color-primary-container, var(--app-selected));
  color: var(--md-sys-color-on-primary-container, var(--app-text));
  box-shadow: inset 0 0 0 2px var(--md-sys-color-primary, var(--app-primary));
}

.card-face-layout-card:focus-visible {
  outline: 2px solid var(--md-sys-color-primary, var(--app-primary));
  outline-offset: 2px;
}

.card-face-layout-wireframe {
  width: 100%;
  max-width: 88px;
  height: auto;
  display: block;
}

.card-face-layout-name {
  font-size: 0.8rem;
  font-weight: 600;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.card-face-visibility-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 14px;
  min-width: 0;
}

.card-face-choice-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 40px;
  cursor: pointer;
}

.card-face-choice-row > span {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 0.88rem;
  font-weight: 500;
}

.card-face-subtle-hint {
  margin: 0;
  font-size: 0.78rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}

.card-face-slider-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 18px;
  min-width: 0;
}

.card-face-slider-field {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.card-face-slider-field m3e-slider {
  width: 100%;
  min-width: 0;
}

.card-face-slider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
  font-size: 0.84rem;
}

.card-face-slider-head span {
  font-weight: 500;
  color: var(--md-sys-color-on-surface, var(--app-text));
  overflow-wrap: anywhere;
}

.card-face-slider-head output {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.76rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  background: var(--md-sys-color-secondary-container, var(--app-selected));
}

@keyframes card-face-reveal {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@container vault-editor (max-width: 36rem) {
  .card-face-preview-stage {
    padding: 12px;
  }
  .card-face-pattern-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .card-face-layout-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .card-face-visibility-grid,
  .card-face-slider-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 580px) {
  .card-face-preview-stage {
    padding: 10px;
  }
  .card-face-control-card {
    padding: 12px;
  }
  .card-face-source-tabs {
    grid-template-columns: minmax(0, 1fr);
  }
  .card-face-pattern-grid,
  .card-face-layout-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .card-face-visibility-grid,
  .card-face-slider-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .card-face-switch-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .card-face-switch-row > :first-child {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .card-face-options-card,
  .card-face-pill-btn,
  .card-face-source-btn,
  .card-face-pattern-swatch,
  .card-face-layout-card {
    animation: none;
    transition: none;
    transform: none;
  }
}

@media (forced-colors: active) {
  .card-face-source-btn.is-active,
  .card-face-pattern-swatch.is-selected,
  .card-face-layout-card.is-selected {
    box-shadow: none;
    outline: 2px solid Highlight;
  }
}
</style>
