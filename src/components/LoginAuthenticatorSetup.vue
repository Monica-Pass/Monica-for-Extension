<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { decodeOtpQrImage } from "../core/otp-qr";
import type { TotpItem } from "../core/model";
import type { OtpType } from "../core/totp";
import { tr } from "../i18n";
import {
  changeLoginAuthenticatorType, emptyLoginAuthenticatorDraft, readLoginAuthenticatorDraft, serializeLoginAuthenticatorDraft,
  type LoginAuthenticatorDraft, type OriginalLoginAuthenticator,
} from "../manager/login-authenticator-draft";
import LoginAuthenticatorDialog from "./LoginAuthenticatorDialog.vue";
import LoginAuthenticatorDraftPreview from "./LoginAuthenticatorDraftPreview.vue";

const props = defineProps<{ modelValue: string; issuer: string; accountName: string; uri?: string; bound?: boolean; boundItem?: TotpItem; ambiguousPreview?: boolean }>();
const emit = defineEmits<{ apply: [value: string] }>();
const opener = ref<HTMLElement>();
const session = ref<{
  draft: LoginAuthenticatorDraft;
  original?: OriginalLoginAuthenticator;
  busy: boolean;
  error: string;
  status: string;
}>();

function context() { return { issuer: props.issuer.trim(), accountName: props.accountName.trim() }; }

function open() {
  const next: NonNullable<typeof session.value> = {
    draft: emptyLoginAuthenticatorDraft(context()), busy: false, error: "", status: "",
  };
  if (props.modelValue.trim()) {
    try {
      next.original = readLoginAuthenticatorDraft(props.modelValue, context());
      next.draft = { ...next.original.fields };
    } catch {
      next.error = "无法读取原有验证码密钥。";
    }
  }
  session.value = next;
}

function reset() { session.value = undefined; }
async function close() {
  reset();
  await nextTick();
  if (!session.value && opener.value?.isConnected) opener.value.focus();
}
watch(() => [props.modelValue, props.bound], reset, { flush: "sync" });
onBeforeUnmount(reset);

function updateType(type: OtpType) {
  if (!session.value || session.value.busy) return;
  changeLoginAuthenticatorType(session.value.draft, type);
  session.value.status = session.value.error = "";
}

async function run(action: (current: NonNullable<typeof session.value>) => Promise<void>) {
  const current = session.value;
  if (!current || current.busy) return;
  current.busy = true;
  current.error = current.status = "";
  try {
    await action(current);
  } catch (error) {
    if (session.value === current) current.error = error instanceof Error && /[\u3400-\u9fff]/.test(error.message)
      ? error.message : "无法读取验证码密钥。";
  } finally {
    if (session.value === current) current.busy = false;
  }
}

function importValue(value: string) {
  return run(current => readImport(current, value));
}
function importImage(file: File) {
  return run(async current => {
    const value = await decodeOtpQrImage(file);
    if (session.value === current) await readImport(current, value);
  });
}
async function readImport(current: NonNullable<typeof session.value>, value: string) {
  if (!/^(?:otpauth(?:-migration)?|motp|steam):\/\//i.test(value.trim())) throw new Error("请输入有效的 OTP 链接。");
  let imported: OriginalLoginAuthenticator;
  try {
    imported = readLoginAuthenticatorDraft(value.trim(), context());
  } catch (error) {
    if (error instanceof Error && error.message === "OTP 内容必须只包含一个验证器。") throw error;
    current.error = "请输入有效的 OTP 链接。";
    return;
  }
  // Some vendor QR codes omit the PIN. Let the user complete those drafts manually.
  if (imported.fields.otpType !== "YANDEX" && imported.fields.otpType !== "MOTP") {
    await serializeLoginAuthenticatorDraft(imported.fields);
  }
  if (session.value !== current) return;
  current.draft = { ...imported.fields };
  current.original = imported;
  current.status = "已导入验证器参数。";
}
function apply() {
  return run(async current => {
    const value = await serializeLoginAuthenticatorDraft(current.draft, current.original);
    if (session.value !== current) return;
    emit("apply", value);
    await close();
  });
}
</script>

<template>
  <div class="login-authenticator-setup">
    <m3e-button ref="opener" type="button" variant="text" data-login-authenticator-open aria-haspopup="dialog" @click="open">
      <m3e-icon slot="icon" :name="modelValue.trim() ? 'edit' : 'add'" aria-hidden="true" />
      {{ modelValue.trim() ? tr('编辑验证器') : tr('添加验证器') }}
    </m3e-button>
    <LoginAuthenticatorDraftPreview v-if="!session && !ambiguousPreview && (boundItem || modelValue.trim())"
      :value="modelValue" :title="issuer" :username="accountName" :uri="uri" :bound-item="boundItem" />
    <LoginAuthenticatorDialog
      v-if="session"
      v-model:draft="session.draft"
      :busy="session.busy"
      :error="session.error && tr(session.error)"
      :status="session.status && tr(session.status)"
      :bound="bound"
      :editing="Boolean(modelValue.trim())"
      @type-change="updateType"
      @import-value="importValue"
      @import-image="importImage"
      @apply="apply"
      @close="close"
    />
  </div>
</template>
