<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId } from "vue";
import { DEFAULT_KEEPASS_PASSKEY_SUFFIX, isValidKeePassPasskeySuffix } from "../core/home-preferences";
import { tr } from "../i18n";
import { vaultClient } from "../runtime/client";

const id = useId();
const labelId = `${id}-label`;
const descriptionId = `${id}-description`;
const suffixDescriptionId = `${id}-suffix-description`;

const enabled = ref(false);
const ready = ref(false);
const saving = ref(false);
const error = ref<"load" | "save" | null>(null);
const suffix = ref("");
const savedSuffix = ref<string>();
const suffixBusy = ref<"load" | "save" | null>(null);
const suffixError = ref<"load" | "save" | null>(null);
const suffixInvalid = computed(() => !isValidKeePassPasskeySuffix(suffix.value));
const canSaveSuffix = computed(() => savedSuffix.value !== undefined && suffix.value !== savedSuffix.value
  && !suffixBusy.value && !suffixInvalid.value);
let active = true;

onMounted(async () => {
  try {
    const value = await vaultClient.getPasskeyPrfCreationEnabled();
    if (!active) return;
    enabled.value = Boolean(value);
    ready.value = true;
  } catch {
    if (active) error.value = "load";
  }
});

onMounted(() => updateSuffix("load"));

onUnmounted(() => {
  active = false;
});

async function updateSuffix(action: "load" | "save"): Promise<void> {
  if (suffixBusy.value || (action === "save" && !canSaveSuffix.value)) return;
  suffixBusy.value = action;
  suffixError.value = null;
  try {
    const preferences = action === "load"
      ? await vaultClient.getHomePreferences()
      : await vaultClient.setHomePreferences({ keePassPasskeyTitleSuffix: suffix.value });
    if (!active) return;
    savedSuffix.value = preferences.keePassPasskeyTitleSuffix ?? DEFAULT_KEEPASS_PASSKEY_SUFFIX;
    suffix.value = savedSuffix.value;
  } catch {
    if (active) suffixError.value = action;
  } finally {
    if (active) suffixBusy.value = null;
  }
}

function onSuffixEnter(event: KeyboardEvent): void {
  if (event.isComposing) return;
  event.preventDefault();
  void updateSuffix("save");
}

async function toggle(): Promise<void> {
  if (!ready.value || saving.value) return;
  const next = !enabled.value;
  saving.value = true;
  error.value = null;
  try {
    const persisted = await vaultClient.setPasskeyPrfCreationEnabled(next);
    if (!active) return;
    enabled.value = Boolean(persisted);
  } catch {
    if (active) error.value = "save";
  } finally {
    if (active) saving.value = false;
  }
}
</script>

<template>
  <div class="passkey-prf-setting">
    <section class="passkey-prf-row" :aria-labelledby="labelId">
      <strong :id="labelId">{{ tr('为新 Passkey 启用 PRF') }}</strong>
      <m3e-switch
        :checked.prop="enabled"
        :disabled="!ready"
        :aria-busy="saving"
        :aria-labelledby="labelId"
        :aria-describedby="descriptionId"
        @beforeinput.prevent="toggle"
      ></m3e-switch>
      <p :id="descriptionId">{{ tr('仅适用于支持 PRF 的网站和密码库。现有 Passkey 不受影响。') }}</p>
    </section>
    <p v-if="error" class="form-error" role="alert">
      {{ error === 'load' ? tr('未能读取 PRF 设置。') : tr('未能保存 PRF 设置，请重试。') }}
    </p>
    <div class="passkey-suffix-row">
      <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="field">
        <label slot="label">{{ tr('KeePass Passkey 标题后缀') }}</label>
        <input
          v-model="suffix"
          type="text"
          autocomplete="off"
          :aria-label="tr('KeePass Passkey 标题后缀')"
          :aria-describedby="suffixDescriptionId"
          :aria-invalid="suffixInvalid"
          :disabled="savedSuffix === undefined || !!suffixBusy"
          @input="suffixError = null"
          @keydown.enter.stop="onSuffixEnter"
        />
      </m3e-form-field>
      <m3e-button v-if="suffixError === 'load'" type="button" variant="tonal" @click.stop="updateSuffix('load')">
        {{ tr('重试') }}
      </m3e-button>
      <m3e-button v-else type="button" variant="tonal" :disabled="!canSaveSuffix" @click.stop="updateSuffix('save')">
        {{ suffixBusy === 'save' ? tr('保存中…') : tr('保存') }}
      </m3e-button>
    </div>
    <div :id="suffixDescriptionId">
      <p class="passkey-suffix-hint">{{ tr('仅用于新建的 KDBX 条目。留空可取消后缀，开头的空格会保留。') }}</p>
      <p v-if="suffixInvalid" class="form-error" role="alert">
        {{ tr('后缀最多 64 个字符，不能包含花括号、控制字符或换行符。') }}
      </p>
      <p v-else-if="suffixError" class="form-error" role="alert">
        {{ suffixError === 'load' ? tr('未能读取标题后缀。') : tr('未能保存标题后缀，请重试。') }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.passkey-prf-setting {
  min-width: 0;
}
/* The switch renders its own rounded Material focus ring. */
.passkey-prf-setting m3e-switch:focus-visible {
  outline: none;
}
.passkey-prf-setting m3e-switch[aria-busy="true"] {
  cursor: progress;
}
.passkey-prf-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 16px;
  row-gap: 0;
}
.passkey-prf-row > strong {
  grid-column: 1;
  grid-row: 1;
  font-size: .95rem;
  line-height: 1.35;
  font-weight: 600;
  color: var(--md-sys-color-on-surface, var(--app-text));
  overflow-wrap: anywhere;
}
.passkey-prf-row > p, .passkey-suffix-hint {
  margin: 2px 0 0;
  font-size: .82rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}
.passkey-prf-row > p {
  grid-column: 1;
  grid-row: 2;
}
.passkey-suffix-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin: 16px 0 4px;
}
.passkey-suffix-row .field {
  flex: 1 1 14rem;
  min-width: 0;
}
.passkey-suffix-row input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}
.passkey-suffix-row m3e-button {
  margin-inline-start: auto;
}
.passkey-prf-row > m3e-switch {
  grid-column: 2;
  grid-row: 1 / span 2;
  align-self: center;
}
.form-error {
  margin: 6px 0 0;
  font-size: .82rem;
  line-height: 1.45;
  color: var(--md-sys-color-error, var(--app-error));
  font-weight: 500;
  overflow-wrap: anywhere;
}
@media (max-width: 300px) {
  .passkey-prf-row {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 8px;
  }
  .passkey-prf-row > m3e-switch {
    grid-column: 1;
    grid-row: 3;
    justify-self: end;
  }
}
</style>
