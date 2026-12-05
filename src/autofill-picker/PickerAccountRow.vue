<script setup lang="ts">
import { computed } from "vue";
import WebsiteIcon from "../components/WebsiteIcon.vue";
import { formatAutofillCredential } from "../autofill/credential-identity";
import { tr } from "../i18n";
import type { LoginMatchSummary } from "../runtime/messages";
import { splitBreakableText } from "./picker-client";

const props = defineProps<{
  item: LoginMatchSummary;
  selected: boolean;
  filling: boolean;
  disabled: boolean;
  tabIndex: number;
}>();

const emit = defineEmits<{
  select: [item: LoginMatchSummary];
  navigate: [direction: "prev" | "next" | "first" | "last"];
}>();

const displayUsername = computed(() => props.item.username.trim() || tr("无用户名"));
const usernameSegments = computed(() => splitBreakableText(displayUsername.value));
const credentialLabel = computed(() => formatAutofillCredential(props.item.credentialIdentity, tr));
const hostHint = computed(() => {
  const raw = props.item.iconOrigin?.trim();
  if (!raw) return "";
  try {
    const host = new URL(raw).host.replace(/^www\./i, "");
    const titleLower = props.item.title.toLowerCase();
    const userLower = props.item.username.toLowerCase();
    if (!host || titleLower.includes(host.toLowerCase()) || userLower.includes(host.toLowerCase())) return "";
    return host;
  } catch {
    return "";
  }
});
const hostSegments = computed(() => splitBreakableText(hostHint.value));

const accessibleLabel = computed(() => [
  props.item.title,
  displayUsername.value,
  credentialLabel.value,
  hostHint.value,
  props.item.hasTotp ? tr("含验证码") : ""
].filter(Boolean).join(" · "));

function onClick() {
  if (!props.disabled) emit("select", props.item);
}

function onKeydown(event: KeyboardEvent) {
  if (props.disabled) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    emit("navigate", "next");
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    emit("navigate", "prev");
  } else if (event.key === "Home") {
    event.preventDefault();
    emit("navigate", "first");
  } else if (event.key === "End") {
    event.preventDefault();
    emit("navigate", "last");
  }
}
</script>

<template>
  <button
    type="button"
    role="radio"
    class="picker-row"
    :class="{ 'is-selected': selected, 'is-filling': filling }"
    :aria-checked="selected"
    :aria-busy="filling || undefined"
    :aria-label="accessibleLabel"
    :tabindex="tabIndex"
    :disabled="disabled"
    @click="onClick"
    @keydown="onKeydown"
  >
    <span class="picker-row-avatar" :class="{ 'is-selected': selected || filling }" aria-hidden="true">
      <WebsiteIcon class="picker-row-icon" :item="item" fallback="language" />
    </span>

    <span class="picker-row-copy">
      <span class="picker-row-head">
        <span class="picker-row-title" :title="item.title">{{ item.title }}</span>
        <span v-if="item.hasTotp" class="picker-row-totp" :title="tr('含验证码')" aria-hidden="true">
          <m3e-icon name="timer" />
        </span>
        <span v-if="credentialLabel" class="picker-row-identity" :title="credentialLabel">
          {{ credentialLabel }}
        </span>
      </span>

      <span class="picker-row-meta">
        <span class="picker-row-username" :title="displayUsername"><template v-for="(seg, idx) in usernameSegments" :key="idx">{{ seg }}<wbr v-if="idx < usernameSegments.length - 1" /></template></span>
        <span v-if="hostHint" class="picker-row-sep" aria-hidden="true">·</span>
        <span v-if="hostHint" class="picker-row-host" :title="hostHint"><template v-for="(seg, idx) in hostSegments" :key="idx">{{ seg }}<wbr v-if="idx < hostSegments.length - 1" /></template></span>
      </span>
    </span>

    <span class="picker-row-indicator" aria-hidden="true">
      <m3e-loading-indicator v-if="filling" class="inline-loading-indicator" />
      <m3e-icon v-else-if="selected" class="picker-row-check picker-row-check--selected" name="check_circle" />
      <m3e-icon v-else class="picker-row-radio" name="radio_button_unchecked" />
    </span>
  </button>
</template>
