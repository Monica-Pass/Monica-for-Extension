<script setup lang="ts">
import { computed } from 'vue';
import { tr } from '../i18n';
import type { VaultWindowsHelloStatus } from '../runtime/messages';
import M3eIconBadge from './M3eIconBadge.vue';

const props = defineProps<{
  status: VaultWindowsHelloStatus | null;
  busy: '' | 'status' | 'verify' | 'enroll' | 'revoke';
  error: string;
}>();

const emit = defineEmits<{
  enroll: [];
  revoke: [];
  refresh: [];
}>();

const mismatch = computed(() => Boolean(props.status?.vaultEnrolled && !props.status.bindingConsistent));
const enrolled = computed(() => Boolean(props.status?.vaultEnrolled && props.status.bindingConsistent));
const readyToEnroll = computed(() =>
  Boolean(props.status && !props.status.vaultEnrolled && props.status.native.available && props.status.protectionMode === 'device-key')
);

const badgeTone = computed(() => {
  if (mismatch.value) return 'error' as const;
  if (enrolled.value) return 'primary' as const;
  if (readyToEnroll.value) return 'secondary' as const;
  return 'surface' as const;
});

const callout = computed<{ tone: 'error' | 'info'; icon: string; text: string } | null>(() => {
  if (!props.status) return null;
  if (mismatch.value) {
    return {
      tone: 'error',
      icon: 'gpp_bad',
      text: tr('加密密码库记录与 Native Host 本机凭据不一致。当前保持锁定；撤销失效绑定后可重新注册。')
    };
  }
  if (!props.status.native.available) {
    return {
      tone: 'info',
      icon: 'info',
      text: tr('Windows Hello Host 或平台验证器当前不可用。')
    };
  }
  if (props.status.protectionMode === 'master-password') {
    return {
      tone: 'info',
      icon: 'key',
      text: tr('转换为设备密钥后可使用 Windows Hello。')
    };
  }
  return null;
});
</script>

<template>
  <section class="settings-content windows-hello-card" aria-labelledby="settings-hello-heading">
    <header class="hello-head">
      <M3eIconBadge
        class="hello-badge"
        :tone="badgeTone"
        :active="enrolled"
        size="38px"
        icon-size="20px"
        :animate-on-hover="false"
        aria-hidden="true"
      >
        <m3e-icon name="fingerprint" />
      </M3eIconBadge>
      <div class="hello-copy">
        <h2 id="settings-hello-heading">Windows Hello</h2>
        <p>{{ tr('使用 Windows Hello 保护设备密钥；私钥不离开本机。') }}</p>
      </div>
      <m3e-icon-button
        class="hello-refresh-btn"
        :class="{ 'is-spinning': busy === 'status' }"
        type="button"
        :aria-label="tr('刷新状态')"
        :title="tr('刷新状态')"
        :disabled="Boolean(busy)"
        @click="emit('refresh')"
      >
        <m3e-icon name="refresh" aria-hidden="true" />
      </m3e-icon-button>
    </header>

    <div v-if="status" class="hello-metrics" aria-live="polite">
      <div class="hello-metric" :class="{ 'is-positive': status.native.available }">
        <span class="hello-metric-label">
          <m3e-icon :name="status.native.available ? 'check_circle' : 'block'" aria-hidden="true" />
          <small>{{ tr('平台验证器') }}</small>
        </span>
        <strong>{{ status.native.available ? tr('设备可用') : tr('设备不可用') }}</strong>
      </div>
      <div
        class="hello-metric"
        :class="{ 'is-enrolled': enrolled, 'is-mismatch': mismatch }"
      >
        <span class="hello-metric-label">
          <m3e-icon :name="enrolled ? 'verified_user' : mismatch ? 'gpp_bad' : 'lock_open'" aria-hidden="true" />
          <small>{{ tr('当前密码库') }}</small>
        </span>
        <strong>{{ status.vaultEnrolled ? status.bindingConsistent ? tr('已注册') : tr('绑定异常') : tr('未注册') }}</strong>
      </div>
      <div class="hello-metric">
        <span class="hello-metric-label">
          <m3e-icon :name="status.protectionMode === 'device-key' ? 'devices' : 'key'" aria-hidden="true" />
          <small>{{ tr('保护方式') }}</small>
        </span>
        <strong>{{ status.protectionMode === 'device-key' ? tr('设备密钥') : status.protectionMode === 'master-password' ? tr('主密码') : tr('未知') }}</strong>
      </div>
    </div>

    <div v-if="callout" class="hello-callout" :class="`hello-callout--${callout.tone}`">
      <m3e-icon :name="callout.icon" aria-hidden="true" />
      <p>{{ callout.text }}</p>
    </div>

    <div class="hello-actions">
      <m3e-button
        v-if="!status?.vaultEnrolled"
        variant="filled"
        type="button"
        :aria-label="tr('注册 Windows Hello 本机凭据')"
        :disabled="Boolean(busy) || status?.protectionMode !== 'device-key' || !status?.native.available"
        @click="emit('enroll')"
      >
        <m3e-icon slot="icon" name="fingerprint" aria-hidden="true" />
        {{ busy === 'enroll' ? tr('正在注册…') : tr('注册本机凭据') }}
      </m3e-button>
      <m3e-button
        v-else
        variant="tonal"
        type="button"
        class="hello-revoke-btn"
        :disabled="Boolean(busy)"
        @click="emit('revoke')"
      >
        <m3e-icon slot="icon" name="delete" aria-hidden="true" />
        {{ busy === 'revoke' ? tr('正在撤销…') : tr('撤销本机绑定') }}
      </m3e-button>
    </div>

    <p v-if="error" class="form-error hello-error" role="alert">{{ error }}</p>

    <m3e-expansion-panel class="protection-disclosure">
      <span slot="header" class="protection-disclosure-header">
        <m3e-icon name="info" aria-hidden="true" />
        <span>{{ tr('解锁机制说明') }}</span>
      </span>
      <p class="protection-disclosure-text">{{ tr('每次自动锁定后需要重新完成系统验证；取消、超时和 Native Host 异常均保持锁定。') }}</p>
    </m3e-expansion-panel>
  </section>
</template>

<style scoped>
.windows-hello-card {
  display: grid;
  gap: 12px;
  min-width: 0;
}
h2, p {
  margin: 0;
}
.hello-head {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.hello-copy {
  min-width: 0;
  display: grid;
  gap: 2px;
}
.hello-copy h2 {
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.hello-copy p {
  font-size: .82rem;
  color: var(--md-sys-color-on-surface-variant);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.hello-refresh-btn {
  min-width: 44px;
  min-height: 44px;
  color: var(--md-sys-color-on-surface-variant);
}
.hello-refresh-btn.is-spinning m3e-icon {
  animation: hello-spin 900ms linear infinite;
}
@keyframes hello-spin {
  to { transform: rotate(360deg); }
}

.hello-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  min-width: 0;
}
.hello-metric {
  min-width: 0;
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
  color: var(--md-sys-color-on-surface);
}
.hello-metric:first-child {
  border-start-start-radius: 18px;
  border-end-start-radius: 18px;
}
.hello-metric:last-child {
  border-start-end-radius: 18px;
  border-end-end-radius: 18px;
}
.hello-metric.is-enrolled {
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
}
.hello-metric.is-mismatch {
  background: var(--md-sys-color-error-container);
  color: var(--md-sys-color-on-error-container);
}
.hello-metric-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--md-sys-color-on-surface-variant);
}
.hello-metric.is-enrolled .hello-metric-label,
.hello-metric.is-mismatch .hello-metric-label {
  color: inherit;
  opacity: .84;
}
.hello-metric-label m3e-icon {
  --m3e-icon-size: 16px;
  flex: 0 0 auto;
}
.hello-metric.is-positive .hello-metric-label m3e-icon {
  color: var(--md-sys-color-primary);
}
.hello-metric-label small {
  font-size: .76rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.hello-metric strong {
  font-size: .9rem;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.hello-callout {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-low);
  color: var(--md-sys-color-on-surface-variant);
  font-size: .84rem;
  line-height: 1.45;
}
.hello-callout m3e-icon {
  --m3e-icon-size: 20px;
  margin-top: 1px;
}
.hello-callout--error {
  background: var(--md-sys-color-error-container);
  color: var(--md-sys-color-on-error-container);
}
.hello-callout p {
  overflow-wrap: anywhere;
}

.hello-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.hello-actions m3e-button {
  min-width: 44px;
  min-height: 44px;
  max-width: 100%;
}
.hello-error {
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-size: .84rem;
  line-height: 1.45;
  font-weight: 500;
}

.protection-disclosure {
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant) 50%, transparent);
  border-radius: 0;
  background: transparent;
  --m3e-expansion-panel-container-color: transparent;
  --m3e-expansion-panel-shape: 12px;
  --m3e-expansion-panel-open-shape: 12px;
  --m3e-expansion-header-collapsed-height: auto;
  --m3e-expansion-header-expanded-height: auto;
  --m3e-expansion-header-padding-left: 4px;
  --m3e-expansion-header-padding-right: 10px;
  --m3e-expansion-panel-content-padding: 0 4px 6px;
}
.protection-disclosure-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: .84rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant);
}
.protection-disclosure-header m3e-icon {
  --m3e-icon-size: 18px;
  flex: 0 0 auto;
}
.protection-disclosure-text {
  font-size: .82rem;
  line-height: 1.55;
  color: var(--md-sys-color-on-surface-variant);
  overflow-wrap: anywhere;
}

@media (max-width: 580px) {
  .hello-metrics {
    grid-template-columns: minmax(0, 1fr);
  }
  .hello-metric:first-child {
    border-radius: 18px 18px 6px 6px;
  }
  .hello-metric:last-child {
    border-radius: 6px 6px 18px 18px;
  }
}
@media (max-width: 480px) {
  .hello-actions m3e-button {
    width: 100%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .hello-refresh-btn.is-spinning m3e-icon {
    animation: none;
  }
  .hello-metric {
    transition: none;
  }
}
</style>
