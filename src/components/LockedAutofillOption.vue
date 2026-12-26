<script setup lang="ts">
import { tr } from "../i18n";

const enabled = defineModel<boolean>({ required: true });
</script>

<template>
  <label v-choice-label class="locked-autofill-option">
    <m3e-checkbox :checked.prop="enabled" @input="enabled = ($event.target as HTMLElement & { checked: boolean }).checked" />
    <span>
      <strong>{{ tr('允许免解锁填写') }}</strong>
      <small>{{ tr('在此浏览器保存独立加密副本。锁定后，使用此浏览器的人仍可点击填写该账号的用户名和密码；验证码和 Passkey 仍需解锁。') }}</small>
    </span>
  </label>
</template>
