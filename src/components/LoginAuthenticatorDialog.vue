<script setup lang="ts">
import { computed, ref } from "vue";
import type { OtpAlgorithm, OtpType } from "../core/totp";
import type { LoginAuthenticatorDraft } from "../manager/login-authenticator-draft";
import { materialOptionTag, materialSelectTag } from "../lib/material-controls";
import { tr } from "../i18n";
import EditorIconTile from "./EditorIconTile.vue";

const props = defineProps<{
  busy?: boolean;
  error?: string;
  status?: string;
  bound?: boolean;
  editing?: boolean;
}>();
const draft = defineModel<LoginAuthenticatorDraft>("draft", { required: true });

const emit = defineEmits<{
  typeChange: [type: OtpType];
  importValue: [value: string];
  importImage: [file: File];
  apply: [];
  close: [];
}>();

const importUri = ref("");
const revealSecret = ref(false);
const revealPin = ref(false);
const revealImportUri = ref(false);
const qrFile = ref<HTMLInputElement>();

function updateField<K extends keyof LoginAuthenticatorDraft>(key: K, value: LoginAuthenticatorDraft[K]) {
  draft.value = { ...draft.value, [key]: value };
}
function modelField<K extends keyof LoginAuthenticatorDraft>(key: K) {
  return computed({ get: () => draft.value[key], set: value => updateField(key, value) });
}
const secret = modelField("secret");
const counter = modelField("counter");
const pin = modelField("pin");
const pinLength = modelField("pinLength");
const issuer = modelField("issuer");
const account = modelField("accountName");
const digits = modelField("digits");
const period = modelField("period");

const dialogTitle = computed(() =>
  props.editing ? tr("编辑内嵌验证器") : tr("添加内嵌验证器"),
);

const secretLabel = computed(() => {
  if (draft.value.otpType === "STEAM") return `${tr("Steam 共享密钥")} *`;
  if (draft.value.otpType === "MOTP") return `${tr("mOTP 原始密钥")} *`;
  return `${tr("Base32 密钥")} *`;
});

const pinLabel = computed(() => {
  if (draft.value.otpType === "YANDEX") return `PIN ${tr("（4-16 位数字）")}`;
  return "PIN *";
});

const applyLabel = computed(() =>
  props.bound ? tr("改用内嵌验证器") : tr("使用此验证器"),
);

const isStandardOtp = computed(
  () => draft.value.otpType === "TOTP" || draft.value.otpType === "HOTP",
);

const canParseUri = computed(
  () => !props.busy && importUri.value.trim().length > 0,
);

function onTypeChange(event: Event) {
  const next = (event.target as HTMLElement & { value?: OtpType }).value;
  if (next && next !== draft.value.otpType) {
    emit("typeChange", next);
  }
}

function onSecretEncodingChange(event: Event) {
  const next = (
    event.target as HTMLElement & { value?: "base32" | "base64" }
  ).value;
  if (next === "base32" || next === "base64") {
    updateField("secretEncoding", next);
  }
}

function onAlgorithmChange(event: Event) {
  const next = (event.target as HTMLElement & { value?: OtpAlgorithm }).value;
  if (next === "SHA1" || next === "SHA256" || next === "SHA512") {
    updateField("algorithm", next);
  }
}

function submitImportUri() {
  if (!canParseUri.value) return;
  emit("importValue", importUri.value);
}

function onUriKey(event: KeyboardEvent) {
  if (event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  submitImportUri();
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file && !props.busy) {
    emit("importImage", file);
  }
  input.value = "";
}

function containKey(event: KeyboardEvent) {
  event.stopPropagation();
  if (
    event.key === "Enter" &&
    event.target instanceof HTMLInputElement &&
    event.target.type !== "file" &&
    !event.isComposing
  ) {
    event.preventDefault();
  }
}
</script>

<template>
  <m3e-dialog
    v-material-dialog
    open
    dismissible
    class="material-dialog material-editor-dialog editor-content-dialog login-authenticator-dialog"
    data-login-authenticator-dialog
    :close-label="tr('取消')"
    @keydown="containKey"
    @submit.prevent
    @closed.self="emit('close')"
  >
    <div slot="header" class="editor-dialog-heading auth-dialog-heading">
      <EditorIconTile tone="primary" size="38px" icon-size="21px" radius="12px"><m3e-icon name="vpn_key" aria-hidden="true" /></EditorIconTile>
      <h2>{{ dialogTitle }}</h2>
    </div>

    <div class="editor-fields structured-editor editor-content-fields auth-dialog-flow">
      <div
        v-if="bound"
        class="auth-scope-banner"
      >
        <m3e-icon
          class="auth-banner-icon"
          name="link"
          aria-hidden="true"
        />
        <p class="auth-scope-text">
          {{ tr("原独立验证器仍保留。") }}
        </p>
      </div>

      <section class="auth-card" data-authenticator-manual>
        <div class="auth-card-head">
          <m3e-icon name="vpn_key" aria-hidden="true" />
          <h3>{{ tr("手动输入") }}</h3>
        </div>

        <div class="auth-field-grid">
          <m3e-form-field
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field auth-field"
            :class="{ 'field-wide': draft.otpType !== 'STEAM' }"
          >
            <label slot="label">{{ tr("验证码类型") }}</label>
            <component
              :is="materialSelectTag"
              data-authenticator-type
              :disabled="busy"
              @input="onTypeChange"
              @change="onTypeChange"
            >
              <component
                :is="materialOptionTag"
                :selected.prop="draft.otpType === 'TOTP'"
                value="TOTP"
              >
                TOTP
              </component>
              <component
                :is="materialOptionTag"
                :selected.prop="draft.otpType === 'HOTP'"
                value="HOTP"
              >
                HOTP
              </component>
              <component
                :is="materialOptionTag"
                :selected.prop="draft.otpType === 'STEAM'"
                value="STEAM"
              >
                Steam Guard
              </component>
              <component
                :is="materialOptionTag"
                :selected.prop="draft.otpType === 'YANDEX'"
                value="YANDEX"
              >
                Yandex
              </component>
              <component
                :is="materialOptionTag"
                :selected.prop="draft.otpType === 'MOTP'"
                value="MOTP"
              >
                mOTP
              </component>
            </component>
          </m3e-form-field>

          <m3e-form-field
            v-if="draft.otpType === 'STEAM'"
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field auth-field"
          >
            <label slot="label">{{ tr("Steam 密钥编码") }}</label>
            <component
              :is="materialSelectTag"
              data-authenticator-secret-encoding
              :disabled="busy"
              @input="onSecretEncodingChange"
              @change="onSecretEncodingChange"
            >
              <component
                :is="materialOptionTag"
                :selected.prop="draft.secretEncoding === 'base64'"
                value="base64"
              >
                Base64
              </component>
              <component
                :is="materialOptionTag"
                :selected.prop="draft.secretEncoding === 'base32'"
                value="base32"
              >
                Base32
              </component>
            </component>
          </m3e-form-field>

          <m3e-form-field
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field field-wide auth-field"
          >
            <label slot="label">{{ secretLabel }}</label>
            <m3e-icon slot="prefix" name="vpn_key" aria-hidden="true" />
            <input
              v-model="secret"
              data-authenticator-secret
              class="auth-mono-input"
              :type="revealSecret ? 'text' : 'password'"
              :disabled="busy"
              autocomplete="new-password"
              spellcheck="false"
            />
            <m3e-icon-button
              slot="suffix"
              type="button"
              data-authenticator-toggle-secret
              :aria-label="revealSecret ? tr('隐藏密钥') : tr('显示密钥')"
              :aria-pressed="revealSecret"
              :disabled="busy"
              @click="revealSecret = !revealSecret"
            >
              <m3e-icon
                :name="revealSecret ? 'visibility_off' : 'visibility'"
                aria-hidden="true"
              />
            </m3e-icon-button>
          </m3e-form-field>

          <m3e-form-field
            v-if="draft.otpType === 'HOTP'"
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field field-wide auth-field"
          >
            <label slot="label">{{ tr("计数器") }}</label>
            <input
              v-model="counter"
              data-authenticator-counter
              type="text"
              inputmode="numeric"
              pattern="[0-9]+"
              :disabled="busy"
                autocomplete="new-password"
            />
          </m3e-form-field>

          <m3e-form-field
            v-if="draft.otpType === 'MOTP' || draft.otpType === 'YANDEX'"
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field auth-field"
            :class="{ 'field-wide': draft.otpType === 'MOTP' }"
          >
            <label slot="label">{{ pinLabel }}</label>
            <input
              v-model="pin"
              data-authenticator-pin
              :type="revealPin ? 'text' : 'password'"
              inputmode="numeric"
              :disabled="busy"
              autocomplete="off"
            />
            <m3e-icon-button
              slot="suffix"
              type="button"
              data-authenticator-toggle-pin
              :aria-label="revealPin ? tr('隐藏 PIN') : tr('显示 PIN')"
              :aria-pressed="revealPin"
              :disabled="busy"
              @click="revealPin = !revealPin"
            >
              <m3e-icon
                :name="revealPin ? 'visibility_off' : 'visibility'"
                aria-hidden="true"
              />
            </m3e-icon-button>
          </m3e-form-field>

          <m3e-form-field
            v-if="draft.otpType === 'YANDEX'"
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field auth-field"
          >
            <label slot="label">{{ tr("PIN 长度") }}</label>
            <input
              v-model="pinLength"
              data-authenticator-pin-length
              type="text"
              inputmode="numeric"
              :disabled="busy"
              autocomplete="off"
            />
          </m3e-form-field>
        </div>
      </section>

      <section class="auth-card" data-authenticator-import>
        <div class="auth-card-head">
          <m3e-icon name="qr_code_scanner" aria-hidden="true" />
          <h3>{{ tr("二维码与 URI") }}</h3>
        </div>

        <div class="auth-import-stack">
          <m3e-form-field
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field field-wide auth-field"
          >
            <label slot="label">OTP URI</label>
            <m3e-icon slot="prefix" name="link" aria-hidden="true" />
            <input
              v-model="importUri"
              data-authenticator-uri-input
              class="auth-mono-input"
              :type="revealImportUri ? 'text' : 'password'"
              placeholder="otpauth://…"
              :disabled="busy"
              autocomplete="new-password"
              spellcheck="false"
              @keydown="onUriKey"
            />
            <m3e-icon-button
              slot="suffix"
              type="button"
              data-authenticator-toggle-uri
              :aria-label="revealImportUri ? tr('隐藏 URI') : tr('显示 URI')"
              :aria-pressed="revealImportUri"
              :disabled="busy"
              @click="revealImportUri = !revealImportUri"
            >
              <m3e-icon
                :name="revealImportUri ? 'visibility_off' : 'visibility'"
                aria-hidden="true"
              />
            </m3e-icon-button>
          </m3e-form-field>

          <div class="auth-import-actions">
            <m3e-button
              variant="tonal"
              type="button"
              data-authenticator-parse-uri
              :disabled="!canParseUri"
              @click="submitImportUri"
            >
              <m3e-icon slot="icon" name="link" aria-hidden="true" />
              {{ tr("解析 URI") }}
            </m3e-button>

            <m3e-button variant="tonal" type="button" :disabled="busy" @click="qrFile?.click()">
              <m3e-icon slot="icon" name="upload_file" aria-hidden="true" />
              {{ tr("识别二维码图片") }}
            </m3e-button>
            <input ref="qrFile" type="file" accept="image/*" hidden data-authenticator-qr-input :disabled="busy" @change="onFileChange" />
          </div>

          <p
            v-if="status"
            role="status"
            aria-live="polite"
            class="auth-status-banner"
            data-authenticator-status
          >
            <m3e-icon name="check" aria-hidden="true" />
            <span>{{ status }}</span>
          </p>
        </div>
      </section>

      <m3e-expansion-panel
        class="editor-disclosure auth-disclosure"
        data-authenticator-advanced
      >
        <span slot="header" class="editor-disclosure-head auth-disclosure-head">
          <m3e-icon name="edit" aria-hidden="true" />
          <span>{{ tr("验证器高级设置") }}</span>
        </span>
        <div class="editor-disclosure-body auth-field-grid">
          <m3e-form-field
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field auth-field"
          >
            <label slot="label">{{ tr("签发方") }}</label>
            <input
              v-model="issuer"
              data-authenticator-issuer
              :disabled="busy"
              autocomplete="off"
            />
          </m3e-form-field>

          <m3e-form-field
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field auth-field"
          >
            <label slot="label">{{ tr("账户") }}</label>
            <input
              v-model="account"
              data-authenticator-account
              :disabled="busy"
              autocomplete="off"
            />
          </m3e-form-field>

          <m3e-form-field
            v-if="isStandardOtp"
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field auth-field"
          >
            <label slot="label">{{ tr("算法") }}</label>
            <component
              :is="materialSelectTag"
              data-authenticator-algorithm
              :disabled="busy"
              @input="onAlgorithmChange"
              @change="onAlgorithmChange"
            >
              <component
                :is="materialOptionTag"
                :selected.prop="draft.algorithm === 'SHA1'"
                value="SHA1"
              >
                SHA1
              </component>
              <component
                :is="materialOptionTag"
                :selected.prop="draft.algorithm === 'SHA256'"
                value="SHA256"
              >
                SHA256
              </component>
              <component
                :is="materialOptionTag"
                :selected.prop="draft.algorithm === 'SHA512'"
                value="SHA512"
              >
                SHA512
              </component>
            </component>
          </m3e-form-field>

          <m3e-form-field
            v-if="isStandardOtp"
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field auth-field"
          >
            <label slot="label">{{ tr("位数") }}</label>
            <input
              v-model="digits"
              data-authenticator-digits
              type="text"
              inputmode="numeric"
              :disabled="busy"
            />
          </m3e-form-field>

          <m3e-form-field
            v-if="draft.otpType === 'TOTP'"
            v-field-label
            variant="filled"
            hide-required-marker
            hide-subscript="always"
            class="field auth-field"
          >
            <label slot="label">{{ tr("周期（秒）") }}</label>
            <input
              v-model="period"
              data-authenticator-period
              type="text"
              inputmode="numeric"
              :disabled="busy"
            />
          </m3e-form-field>
        </div>
      </m3e-expansion-panel>
    </div>

    <footer slot="actions" end class="auth-dialog-actions">
      <p
        v-if="error"
        role="alert"
        class="form-error editor-footer-status auth-error-banner"
        data-authenticator-error
      >
        <span>{{ error }}</span>
      </p>
      <m3e-button
        type="button"
        variant="text"
        data-authenticator-cancel
        @click="emit('close')"
      >
        {{ tr("取消") }}
      </m3e-button>
      <m3e-button
        type="button"
        variant="filled"
        data-authenticator-apply
        :disabled="busy"
        @click="emit('apply')"
      >
        <m3e-icon slot="icon" name="check" aria-hidden="true" />
        {{ applyLabel }}
      </m3e-button>
    </footer>
  </m3e-dialog>
</template>

<style scoped>
.auth-dialog-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.auth-dialog-heading h2 {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}

.auth-dialog-flow {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
  padding-bottom: 4px;
}

.auth-scope-banner {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  min-width: 0;
  padding: 10px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-secondary-container, var(--app-surface));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  font-size: 0.85rem;
  line-height: 1.45;
}

.auth-banner-icon {
  margin-top: 2px;
  font-size: 18px;
}

.auth-scope-text {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}

.auth-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
  padding: 14px;
  border-radius: 20px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface));
}

.auth-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--md-sys-color-on-surface, var(--app-text));
}

.auth-card-head h3 {
  margin: 0;
  font-size: 0.92rem;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.auth-field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  min-width: 0;
}

.auth-field {
  min-width: 0;
  max-width: 100%;
  --m3e-form-field-container-shape: 18px;
}

.field-wide {
  grid-column: 1 / -1;
}

.auth-mono-input {
  font-family: ui-monospace, "Cascadia Mono", "Segoe UI Mono", Consolas, monospace;
  font-size: 0.875rem;
}

.auth-import-stack {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  min-width: 0;
}

.auth-import-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.auth-status-banner {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-tertiary-container, var(--app-surface));
  color: var(--md-sys-color-on-tertiary-container, var(--app-text));
  font-size: 0.84rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.auth-disclosure {
  min-width: 0;
  border-radius: 20px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface));
}

.auth-disclosure-head {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.auth-dialog-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
}

.auth-error-banner {
  flex: 1 0 100%;
  margin: 0;
  padding: 10px 14px;
  border-radius: 14px;
  box-sizing: border-box;
  text-align: start;
  font-size: 0.84rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
  background: var(
    --md-sys-color-error-container,
    color-mix(in srgb, var(--md-sys-color-error, #b3261e) 14%, transparent)
  );
  color: var(
    --md-sys-color-on-error-container,
    var(--md-sys-color-error, #b3261e)
  );
}

@media (max-width: 560px) {
  .auth-field-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .auth-card {
    padding: 12px;
  }

  .auth-scope-banner,
  .auth-error-banner {
    padding: 8px 12px;
  }
}

@media (forced-colors: active) {
  .auth-scope-banner,
  .auth-card,
  .auth-status-banner,
  .auth-error-banner {
    border: 1px solid CanvasText;
  }
}
</style>
