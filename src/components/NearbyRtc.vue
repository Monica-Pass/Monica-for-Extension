<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import QRCode from 'qrcode';
import { scanQrImage } from '../core/code-image';
import { tr } from '../i18n';
import { manualRtc, validRtcCode, validRtcSettings, type RtcSettings } from '../nearby/rtc';
import type { NearbyCoordinatorView } from '../nearby/local-coordinator';
import type { NearbyPreferencesView } from '../nearby/preferences';
import type { NearbyManagerCommand } from '../nearby/manager-client';
import M3eIconBadge from './M3eIconBadge.vue';

const props = defineProps<{ preferences: NearbyPreferencesView; view: NearbyCoordinatorView; editable: boolean; busy: boolean; receiveOnly: boolean }>();
const emit = defineEmits<{ command: [command: NearbyManagerCommand]; cancel: [] }>();
const panel = ref<HTMLDetailsElement>();
const rtc = ref(manualRtc()), peer = ref(''), input = ref(''), qr = ref(''), error = ref('');
const continuous = ref(false), copied = ref(false), file = ref<HTMLInputElement>(), video = ref<HTMLVideoElement>();
const state = computed(() => props.view.rtc);
const peers = computed(() => props.preferences.peers.filter(p => p.webRtc));
const active = computed(() => !!state.value && props.view.phase !== 'completed');
const manual = computed(() => rtc.value.mode === 'manual');
const cameraActive = ref(false);
let generation = 0, stream: MediaStream | undefined, frame: ReturnType<typeof setTimeout> | undefined;
let nextSync = 0, inputExpiry = 0;
function stop() {
  generation++;
  clearTimeout(frame);
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  cameraActive.value = false;
}
function select(deviceId: string) {
  peer.value = deviceId;
  input.value = '';
  if (panel.value) { panel.value.open = true; panel.value.scrollIntoView({ block: 'nearest' }); }
}
defineExpose({ select });
function iceOnly(): RtcSettings {
  const { stun, turn, turn_user, turn_password, relay_only } = rtc.value;
  return { ...manualRtc(), stun, turn, turn_user, turn_password, relay_only };
}
function submit(automatic = false) {
  stop();
  error.value = '';
  if (props.busy || document.hidden) return;
  const code = input.value.trim();
  if (state.value?.answer) {
    if (!validRtcCode(code, 'A')) { error.value = tr('连接码无效或已过期。'); return; }
    emit('command', { type: 'rtc-answer', operationId: props.view.operationId!, code });
  } else {
    if (!validRtcSettings(rtc.value)) { error.value = tr('请检查连接设置。'); return; }
    if (code && !validRtcCode(code, peer.value ? 'T' : 'P', manual.value)) { error.value = tr('连接码无效或已过期。'); return; }
    emit('command', { type: 'rtc-connect', rtc: { ...rtc.value }, continuous: continuous.value && manual.value,
      confirmReceive: props.receiveOnly, ...(automatic ? { automatic: true } : {}),
      ...(peer.value ? { peerId: peer.value } : {}), ...(code ? { invitation: code } : {}) });
  }
  input.value = '';
}
function scanned(value?: string) {
  stop();
  if (!value || !validRtcCode(value, state.value?.answer ? 'A' : peer.value ? 'T' : 'P', manual.value)) {
    error.value = tr('连接码无效或已过期。'); return;
  }
  input.value = value;
  error.value = '';
}
async function readFile(event: Event) {
  stop();
  const element = event.target as HTMLInputElement, image = element.files?.[0], current = generation;
  element.value = '';
  if (!image) return;
  const code = await scanQrImage(image).catch(() => undefined);
  if (current === generation) scanned(code);
}
async function toggleCamera() {
  if (cameraActive.value) { stop(); return; }
  const current = ++generation;
  cameraActive.value = true;
  try {
    const { default: decode } = await import('jsqr');
    if (generation !== current) return;
    const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
    if (current !== generation || !video.value) { media.getTracks().forEach(track => track.stop()); return; }
    stream = media;
    const player = video.value;
    player.srcObject = media;
    await player.play();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const read = () => {
      if (generation !== current) return;
      if (player.videoWidth && player.videoHeight) {
        canvas.width = player.videoWidth; canvas.height = player.videoHeight;
        ctx.drawImage(player, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = decode(pixels.data, pixels.width, pixels.height);
        if (code) { scanned(code.data); return; }
      }
      frame = setTimeout(read, 220);
    };
    read();
  } catch { if (current === generation) { stop(); error.value = tr('无法读取二维码图片。'); } }
}
async function copy() {
  const code = state.value?.code;
  if (!code) return;
  try { await navigator.clipboard.writeText(code); copied.value = true; }
  catch { error.value = tr('复制失败，请选择邀请文本手动复制。'); }
}
watch(() => state.value?.code, async code => {
  qr.value = ''; copied.value = false;
  if (!code) return;
  const data = await QRCode.toDataURL(code, { errorCorrectionLevel: 'L', margin: 4, scale: 5 }).catch(() => '');
  if (state.value?.code === code) qr.value = data;
});
watch(() => rtc.value.mode, () => {
  stop(); input.value = ''; continuous.value = false;
  rtc.value = { ...iceOnly(), mode: rtc.value.mode };
});
// Editing a server or its credentials requires a fresh explicit connection.
watch(rtc, () => { nextSync = 0; }, { deep: true, flush: 'sync' });
watch(peer, () => { stop(); input.value = ''; nextSync = 0; }, { flush: 'sync' });
watch(input, value => {
  if (!value) { inputExpiry = 0; return; }
  const expires = /^MRTC1:P:(\d{1,12}):/.exec(value.trim());
  inputExpiry = Math.min(Date.now() + 180000, expires ? Number(expires[1]) * 1000 : Infinity);
});
watch(() => state.value?.answer, () => { stop(); input.value = ''; });
watch(peers, list => { if (!list.some(p => p.deviceId === peer.value)) peer.value = ''; });
watch(() => props.view.phase, phase => {
  if (phase === 'idle') nextSync = 0;
  if (phase === 'failed') { stop(); input.value = ''; nextSync = 0; }
  if (phase !== 'completed' || !state.value || state.value.ice) return;
  if (props.view.peerId) peer.value = props.view.peerId;
  nextSync = Date.now() + Math.max(30, props.preferences.intervalSeconds) * 1000;
});
function onToggle() {
  if (panel.value?.open) return;
  if (active.value) emit('cancel');
  stop(); input.value = ''; error.value = ''; rtc.value = manualRtc(); continuous.value = false; nextSync = 0;
}
const automaticTimer = setInterval(() => {
  if (inputExpiry && Date.now() >= inputExpiry) { input.value = ''; error.value = tr('连接码无效或已过期。'); }
  if (!nextSync || Date.now() < nextSync || !continuous.value || manual.value || !peer.value || !props.editable
    || !panel.value?.open || document.hidden || input.value || cameraActive.value || props.receiveOnly) return;
  nextSync = Date.now() + Math.max(30, props.preferences.intervalSeconds) * 1000;
  submit(true);
}, 1000);
onUnmounted(() => { stop(); clearInterval(automaticTimer); });
</script>

<template>
  <details ref="panel" class="rtc" data-nearby-rtc @toggle="onToggle">
    <summary><M3eIconBadge tone="tertiary" size="40px" icon-size="22px"><m3e-icon name="language" /></M3eIconBadge>
      <strong>{{ tr('跨网络同步') }} · WebRTC</strong><m3e-icon name="expand_more" /></summary>
    <div class="body">
      <template v-if="!active">
        <div class="modes" role="group" aria-label="WebRTC">
          <button v-for="mode in (['manual','dav','ws'] as const)" :key="mode" type="button" :aria-pressed="rtc.mode===mode" :disabled="!editable" @click="rtc.mode=mode">{{ mode==='manual' ? tr('手动') : mode==='dav' ? 'WebDAV' : 'WebSocket' }}</button>
        </div>
        <label>{{ tr('设备') }}<select v-model="peer" :disabled="!editable"><option value="">{{ tr('配对新设备') }}</option><option v-for="p in peers" :key="p.deviceId" :value="p.deviceId">{{ p.name }}</option></select></label>
        <template v-if="!manual">
          <label>{{ tr('地址') }}<input v-model.trim="rtc.endpoint" :placeholder="rtc.mode==='dav'?'https://…/':'wss://…/rtc'" maxlength="2048" spellcheck="false" autocomplete="off"></label>
          <label v-if="rtc.mode==='dav'">{{ tr('用户名') }}<input v-model="rtc.username" maxlength="512" autocomplete="off"></label>
          <label>{{ rtc.mode==='dav' ? tr('密码') : 'Bearer' }}<input v-model="rtc.password" type="password" maxlength="2048" autocomplete="new-password"></label>
          <label v-if="rtc.mode==='dav'">{{ tr('轮询间隔（秒）') }}<input v-model.number="rtc.poll" type="number" min="3" max="60"></label>
        </template>
        <details class="advanced"><summary>STUN / TURN<m3e-icon name="expand_more" /></summary>
          <label>STUN · UDP<input v-model.trim="rtc.stun" maxlength="4096" placeholder="stun:…:3478" spellcheck="false"></label>
          <label>TURN · UDP<input v-model.trim="rtc.turn" maxlength="4096" placeholder="turn:…:3478?transport=udp" spellcheck="false"></label>
          <label>TURN · {{ tr('用户名') }}<input v-model="rtc.turn_user" maxlength="512" autocomplete="off"></label>
          <label>TURN · {{ tr('密码') }}<input v-model="rtc.turn_password" type="password" maxlength="2048" autocomplete="new-password"></label>
          <label class="check"><input v-model="rtc.relay_only" type="checkbox">{{ tr('仅通过 TURN 中继') }}</label>
          <m3e-button variant="tonal" :disabled="!editable" @click="emit('command', { type:'rtc-ice', rtc:iceOnly() })">{{ tr('测试连接') }} · ICE</m3e-button>
          <p v-if="state?.ice && view.phase==='completed'" role="status">{{ tr('本机 ICE 候选采集成功。') }}</p>
        </details>
        <label v-if="!receiveOnly" class="check"><input v-model="continuous" type="checkbox">{{ tr('在本页自动同步') }}</label>
        <p v-if="manual || !peer">{{ tr('留空以发起连接，或扫描、粘贴对方的邀请。') }}</p>
      </template>
      <div v-if="state?.digits" class="verify">
        <p>{{ tr('核对两台设备上的六位数字，完全一致后在两端确认。') }}</p>
        <strong>{{ state.digits }}</strong>
        <m3e-button variant="filled" :disabled="busy" @click="emit('command',{type:'rtc-confirm',operationId:view.operationId!,digits:state.digits})">{{ tr('数字一致') }}</m3e-button>
      </div>
      <template v-if="state?.code">
        <img v-if="qr" :src="qr" :alt="tr('二维码')">
        <p v-else>{{ tr('二维码生成失败，请复制下方配对邀请。') }}</p>
        <label>{{ state.code.startsWith('MRTC1:A:') ? tr('返回码') : tr('本次配对邀请') }}<textarea :value="state.code" readonly spellcheck="false" rows="2" /></label>
        <m3e-button variant="tonal" @click="copy">{{ copied ? tr('已复制') : tr('复制') }}</m3e-button>
      </template>
      <template v-if="(!active && (manual || !peer)) || state?.answer">
        <label>{{ state?.answer ? tr('返回码') : tr('配对邀请') }}<textarea v-model="input" rows="2" :aria-invalid="input.length>32768" spellcheck="false" autocomplete="off" placeholder="MRTC1:…" /></label>
        <video v-if="cameraActive" ref="video" muted playsinline />
        <div class="actions">
          <m3e-button variant="tonal" @click="toggleCamera">{{ cameraActive ? tr('停止扫描') : tr('扫描二维码') }}</m3e-button>
          <m3e-button variant="text" @click="file?.click()">{{ tr('识别二维码图片') }}</m3e-button>
          <input ref="file" type="file" hidden accept="image/png,image/jpeg,image/webp" @change="readFile">
        </div>
      </template>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-if="state?.idle" role="status">{{ tr('已连接') }} · {{ tr('自动同步') }}</p>
      <div class="actions">
        <m3e-button v-if="!active || state?.answer" variant="filled" :disabled="state?.answer ? busy || !input.trim() : !editable || (!peer && preferences.peers.length>=8)" @click="submit()">{{ tr('连接设备') }}</m3e-button>
        <m3e-button v-if="active" variant="tonal" @click="emit('cancel')">{{ tr('取消同步') }}</m3e-button>
      </div>
    </div>
  </details>
</template>

<style scoped>
.rtc { min-width:0; border-radius:24px; background:var(--md-sys-color-surface-container-low); overflow-wrap:anywhere; }
summary,.actions,.modes,.check { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
summary { cursor:pointer; padding:14px 16px; gap:12px; }
summary strong { flex:1; min-width:0; }
summary>m3e-icon { margin-inline-start:auto; }
details[open]>summary>m3e-icon { transform:rotate(180deg); }
.body,.advanced[open],label,.verify { display:grid; min-width:0; gap:10px; }
.body { padding:0 16px 16px; grid-template-columns:minmax(0,1fr); }
.advanced { background:var(--md-sys-color-surface-container); border-radius:16px; padding:0 12px 12px; }
.advanced:not([open]) { padding-bottom:0; }
.advanced summary { padding-inline:0; }
label { font-size:.875rem; gap:4px; }
input:not([type=checkbox]),textarea,select { box-sizing:border-box; min-width:0; width:100%; background:var(--md-sys-color-surface-container-highest); color:inherit; font:inherit; border:0; border-radius:14px; padding:12px; }
.check { display:flex; gap:8px; min-height:40px; }
input[type=checkbox] { accent-color:var(--md-sys-color-primary); width:20px; height:20px; }
.modes { gap:3px; }
.modes button { flex:1 1 auto; border:0; border-radius:6px; padding:12px; background:var(--md-sys-color-secondary-container); color:var(--md-sys-color-on-secondary-container); font:inherit; cursor:pointer; }
.modes button:first-child { border-start-start-radius:24px; border-end-start-radius:24px; }
.modes button:last-child { border-start-end-radius:24px; border-end-end-radius:24px; }
.modes button[aria-pressed=true] { border-radius:32px; background:var(--md-sys-color-primary); color:var(--md-sys-color-on-primary); }
.modes button:active { border-radius:10px; }
@media (prefers-reduced-motion:no-preference) { .modes button { transition:border-radius .32s var(--md-sys-motion-easing-emphasized, ease), background .18s; } summary>m3e-icon { transition:transform .25s ease; } }
img,video { width:min(100%,360px); justify-self:center; border-radius:14px; }
.verify { background:var(--md-sys-color-tertiary-container); color:var(--md-sys-color-on-tertiary-container); border-radius:28px; text-align:center; padding:18px; justify-items:center; }
.verify strong { font-size:clamp(1.25rem,9cqi,2.5rem); letter-spacing:.1em; font-variant-numeric:tabular-nums; }
p { margin:0; font-size:.875rem; }
</style>
