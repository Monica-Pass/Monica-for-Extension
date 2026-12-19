<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import type { DesktopBridgeState } from '../background/desktop-bridge-client';

const emit = defineEmits<{ busy: [value: boolean] }>();
const DEFAULT_PORT = 49152;
const port = ref<number | string>(DEFAULT_PORT);
const token = ref('');
const state = ref<DesktopBridgeState>({ status: 'unpaired', port: DEFAULT_PORT });
const busy = ref(false);
const feedback = ref('');
const feedbackIsError = ref(false);
let active = true;

function setBusy(value: boolean) {
  busy.value = value;
  emit('busy', value);
}

function statusLabel(value: DesktopBridgeState['status']): string {
  switch (value) {
    case 'unpaired': return tr('未配对');
    case 'ready': return tr('已连接');
    case 'unavailable': return tr('桌面端不可用');
    case 'expired': return tr('令牌已失效');
    case 'incompatible': return tr('协议不兼容');
    case 'unsupported': return tr('当前环境不支持');
    case 'error': return tr('连接错误');
  }
}

function statusDescription(value: DesktopBridgeState['status']): string {
  switch (value) {
    case 'unpaired': return tr('尚未连接 Monica 桌面端。');
    case 'ready': return tr('桌面桥接已就绪，可用于只读自动填充。');
    case 'unavailable': return tr('无法连接桌面端，请确认应用正在运行且桥接已启用。');
    case 'expired': return tr('桌面端锁定或重启后，临时令牌会失效；请重新配对。');
    case 'incompatible': return tr('桌面端桥接协议版本不兼容，请更新桌面端应用。');
    case 'unsupported': return tr('此浏览器或环境不支持桌面端桥接。');
    case 'error': return tr('连接桌面端时发生错误，请检查设置后重试。');
  }
}

function portValue(): number | undefined {
  const value = Number(port.value);
  return Number.isInteger(value) && value >= 1024 && value <= 65535 ? value : undefined;
}

async function loadState() {
  setBusy(true);
  feedback.value = '';
  try {
    const next = await vaultClient.checkDesktopBridge();
    if (active) {
      state.value = next;
      port.value = next.port || DEFAULT_PORT;
    }
  } catch {
    if (active) {
      feedback.value = tr('无法读取桌面桥接状态，请重试。');
      feedbackIsError.value = true;
    }
  } finally {
    if (active) setBusy(false);
  }
}

async function pair() {
  if (busy.value || state.value.status === 'unsupported') return;
  const selectedPort = portValue();
  if (!selectedPort) {
    feedback.value = tr('请输入 1024 到 65535 之间的有效端口。');
    feedbackIsError.value = true;
    return;
  }
  if (!token.value) {
    feedback.value = tr('请输入桌面端提供的临时令牌。');
    feedbackIsError.value = true;
    return;
  }
  const submittedToken = token.value;
  token.value = '';
  port.value = selectedPort;
  setBusy(true);
  feedback.value = '';
  try {
    const next = await vaultClient.pairDesktopBridge(selectedPort, submittedToken);
    if (active) {
      state.value = next;
      feedback.value = next.status === 'ready' ? tr('桌面端已连接。') : statusDescription(next.status);
      feedbackIsError.value = next.status !== 'ready';
    }
  } catch {
    if (active) {
      feedback.value = tr('配对失败。请确认临时令牌和端口正确，并检查桌面端是否已解锁。');
      feedbackIsError.value = true;
    }
  } finally {
    if (active) setBusy(false);
  }
}

async function check() {
  if (busy.value) return;
  setBusy(true);
  feedback.value = '';
  try {
    const next = await vaultClient.checkDesktopBridge();
    if (active) {
      state.value = next;
      feedback.value = statusDescription(next.status);
      feedbackIsError.value = next.status !== 'ready';
    }
  } catch {
    if (active) {
      feedback.value = tr('检查桌面连接失败，请重试。');
      feedbackIsError.value = true;
    }
  } finally {
    if (active) setBusy(false);
  }
}

async function disconnect() {
  if (busy.value) return;
  setBusy(true);
  feedback.value = '';
  try {
    const next = await vaultClient.disconnectDesktopBridge();
    if (active) {
      state.value = next;
      feedback.value = tr('已断开桌面端连接。');
      feedbackIsError.value = false;
    }
  } catch {
    if (active) {
      feedback.value = tr('断开桌面端连接失败，请重试。');
      feedbackIsError.value = true;
    }
  } finally {
    if (active) setBusy(false);
  }
}

onMounted(() => { void loadState(); });
onBeforeUnmount(() => {
  active = false;
  token.value = '';
  emit('busy', false);
});
</script>

<template>
  <section class="settings-content desktop-bridge-settings" aria-labelledby="desktop-bridge-heading">
    <header class="bridge-heading">
      <div><h2 id="desktop-bridge-heading">{{ tr('连接 Monica 桌面端') }}</h2><p>{{ tr('Windows 上的 Chrome 和 Edge') }}</p></div>
      <span class="bridge-state" :data-status="state.status" role="status">{{ statusLabel(state.status) }}</span>
    </header>
    <p class="settings-safety-note">{{ tr('本机连接仅在桌面端与扩展端都已解锁时可用。') }}</p>
    <p class="settings-safety-note">{{ tr('在桌面端设置中启用浏览器扩展桥接并复制临时令牌；锁定或重启桌面端后令牌失效，需重新配对。') }}</p>
    <p class="settings-safety-note">{{ tr('仅从桌面端读取用户名和密码用于自动填充；不会同步或回写数据。') }}</p>
    <p v-if="state.status === 'unsupported'" class="settings-safety-note" role="status">{{ statusDescription(state.status) }}</p>
    <form class="bridge-form" @submit.prevent="pair">
      <m3e-form-field v-field-label variant="filled" hide-subscript="always" hide-required-marker>
        <label slot="label">{{ tr('端口') }}</label>
        <input v-model="port" type="number" inputmode="numeric" min="1024" max="65535" step="1" autocomplete="off" :aria-label="tr('端口')" :disabled="busy || state.status === 'unsupported'" />
      </m3e-form-field>
      <m3e-form-field v-field-label variant="filled" hide-subscript="always" hide-required-marker>
        <label slot="label">{{ tr('临时令牌') }}</label>
        <input v-model="token" type="password" autocomplete="off" :aria-label="tr('临时令牌')" :placeholder="tr('粘贴桌面端显示的临时令牌')" :disabled="busy || state.status === 'unsupported'" />
      </m3e-form-field>
      <div class="bridge-actions">
        <m3e-button variant="filled" type="submit" :disabled="busy || state.status === 'unsupported'"><m3e-icon slot="icon" name="link" aria-hidden="true" />{{ busy ? tr('正在连接…') : tr('连接') }}</m3e-button>
        <m3e-button variant="tonal" type="button" :disabled="busy" @click="check"><m3e-icon slot="icon" name="refresh" aria-hidden="true" />{{ busy ? tr('正在检查…') : tr('检查连接') }}</m3e-button>
        <m3e-button variant="text" type="button" :disabled="busy || state.status === 'unpaired'" @click="disconnect"><m3e-icon slot="icon" name="link_off" aria-hidden="true" />{{ tr('断开连接') }}</m3e-button>
      </div>
    </form>
    <p v-if="feedback.length > 0" class="bridge-feedback" :class="{ 'bridge-feedback-error': feedbackIsError }" :role="feedbackIsError ? 'alert' : 'status'">{{ feedback }}</p>
  </section>
</template>

<style scoped>
.desktop-bridge-settings { width: 100%; max-width: 560px; min-width: 0; }
.bridge-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; min-width: 0; }
.bridge-heading > div { min-width: 0; }
.bridge-heading p { margin: 4px 0 0; color: var(--md-sys-color-on-surface-variant); }
.bridge-state { flex: 0 0 auto; max-width: 45%; padding: 5px 9px; border-radius: 999px; background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); font-size: .82rem; text-align: center; overflow-wrap: anywhere; }
.bridge-form { display: grid; gap: 12px; min-width: 0; }
.bridge-form m3e-form-field, .bridge-form input { width: 100%; min-width: 0; box-sizing: border-box; }
.bridge-actions { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; }
.bridge-actions m3e-button { max-width: 100%; }
.bridge-feedback { margin: 0; color: var(--md-sys-color-primary); line-height: 1.5; overflow-wrap: anywhere; }
.bridge-feedback-error { color: var(--md-sys-color-error); }
:deep(input:focus-visible), :deep(m3e-button:focus-visible) { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; }
@media (max-width: 480px) {
  .bridge-heading { flex-wrap: wrap; }
  .bridge-state { max-width: 100%; }
  .bridge-actions { display: grid; grid-template-columns: minmax(0, 1fr); }
  .bridge-actions m3e-button { width: 100%; }
}
</style>
