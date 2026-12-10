<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { loginOtpParameters, parametersFromItem } from "../core/login-otp";
import type { TotpItem } from "../core/model";
import { generateOtpWithParameters, otpSecondsRemaining } from "../core/totp";
import { subscribeForegroundClock } from "../lib/foreground-clock";
import EditorAuthenticatorPreview from "./EditorAuthenticatorPreview.vue";

const props = defineProps<{ value: string; title: string; username: string; uri?: string; boundItem?: TotpItem }>();
const now = ref<number | null>(null);
const code = ref("");
const stopClock = subscribeForegroundClock(value => { now.value = value; });
onBeforeUnmount(stopClock);

const config = computed(() => {
  try {
    const parameters = props.boundItem ? parametersFromItem(props.boundItem) : loginOtpParameters({
      totpSecret: props.value, title: props.title, username: props.username, uris: props.uri ? [props.uri] : [],
    });
    return { parameters, period: otpSecondsRemaining(parameters, 0) };
  } catch { return undefined; }
});
const step = computed(() => {
  if (now.value === null || !config.value) return null;
  return config.value.period ? Math.floor(now.value / (config.value.period * 1000)) : 0;
});
const remaining = computed(() => now.value !== null && config.value?.period
  ? config.value.period - Math.floor(now.value / 1000) % config.value.period : undefined);

watch([config, step], async ([resolved, tick], _, onCleanup) => {
  code.value = "";
  if (!resolved || tick === null) return;
  let active = true;
  onCleanup(() => { active = false; });
  try {
    // A draft preview does not issue the use acknowledgement that advances persisted HOTP.
    const result = await generateOtpWithParameters(resolved.parameters, tick * resolved.period * 1000);
    if (active) code.value = result;
  } catch { /* Leave the preview hidden while the draft is incomplete. */ }
}, { immediate: true, flush: "sync" });
</script>

<template>
  <EditorAuthenticatorPreview v-if="code && config" :code="code"
    :remaining="remaining" :period="config.period || undefined"
    :counter="config.period ? undefined : String(config.parameters.counter ?? 0)" />
</template>
