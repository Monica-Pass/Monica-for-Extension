<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import { UNIFIED_BACKUP_MAX_BYTES } from '../security/unified-backup';
import { createUnifiedBackup, openUnifiedBackup, unifiedBackupIsPartial, type OpenUnifiedBackup, type UnifiedBackupManifest, type UnifiedBackupSource } from '../manager/unified-backup';
import { restoreUnifiedMdbx } from '../manager/unified-backup-restore';
import type { Mdbx2VaultCredential } from '../providers/mdbx2/native-contract';
import { bytesToBase64 } from '../security/encoding';
import EditorIcon from './EditorIcon.vue';
import M3eIconBadge from './M3eIconBadge.vue';
import SettingsPasswordField from './SettingsPasswordField.vue';

defineProps<{ mode: 'master-password' | 'device-key' | 'unknown'; helloAvailable: boolean; initialized: boolean }>();
const emit = defineEmits<{ close: []; restored: []; enterVault: [] }>();
const masterPassword = ref(''), backupPassword = ref(''), confirmation = ref('');
const vaultPassword = ref(''), keyFile = shallowRef<File>(), unlockMethod = ref<'password' | 'security-key' | 'password-security-key'>('password');
const chosen = shallowRef<File>(), opened = shallowRef<OpenUnifiedBackup>();
const output = shallowRef<{ bytes: Uint8Array; manifest: UnifiedBackupManifest }>();
const selectedSource = ref(''), confirmationAction = ref<'extension' | 'source' | ''>('');
const busy = ref(false), error = ref(''), status = ref('');
const sourceResults = ref<Record<string, string>>({});
const extensionRestored = ref(false);
const sourceKindLabel = (kind: string) => ({ local: tr('Monica 本地库'), mdbx2: 'MDBX', keepass: 'KeePass', bitwarden: 'Bitwarden', 'monica-webdav': 'Monica WebDAV' } as Record<string, string>)[kind] || kind;
watch([selectedSource, unlockMethod], () => { confirmationAction.value = ''; vaultPassword.value = ''; keyFile.value = undefined; });
const manifest = computed(() => opened.value?.manifest ?? output.value?.manifest);
const available = computed(() => opened.value?.manifest.sources.filter(row => row.kind === 'mdbx2' && row.file) ?? []);
let controller = new AbortController(), epoch = 0, alive = true;
function clearSecrets() { masterPassword.value = backupPassword.value = confirmation.value = vaultPassword.value = ''; keyFile.value = undefined; }
function clearFiles() {
  if (opened.value) for (const bytes of Object.values(opened.value.files)) bytes.fill(0);
  output.value?.bytes.fill(0); output.value = undefined; opened.value = undefined; chosen.value = undefined;
  selectedSource.value = ''; confirmationAction.value = ''; sourceResults.value = {}; extensionRestored.value = false;
}
function cancel() { epoch++; controller.abort(); clearSecrets(); clearFiles(); error.value = status.value = ''; }
function close() { cancel(); emit('close'); }
function hidden() { if (document.hidden) { cancel(); status.value = tr('页面已隐藏，备份内容已清除。'); } }
document.addEventListener('visibilitychange', hidden);
onBeforeUnmount(() => { alive = false; cancel(); document.removeEventListener('visibilitychange', hidden); });
async function run(work: (current: () => boolean, signal: AbortSignal) => Promise<void>) {
  if (busy.value) return;
  busy.value = true; error.value = status.value = ''; controller = new AbortController();
  const stamp = ++epoch, current = () => alive && stamp === epoch && !controller.signal.aborted;
  try { await work(current, controller.signal); }
  catch (cause) { if (current()) error.value = cause instanceof Error ? tr(cause.message) : tr('备份操作失败，请保留原始文件后重试。'); }
  finally { clearSecrets(); busy.value = false; }
}
function generate() {
  if (backupPassword.value !== confirmation.value) { error.value = tr('两次输入的备份密码不一致。'); return; }
  const input = { format: 'encrypted' as const, masterPassword: masterPassword.value, backupPassword: backupPassword.value, confirmed: true as const };
  clearSecrets(); clearFiles();
  void run(async (current, signal) => {
    try {
      const result = await createUnifiedBackup(vaultClient, input, signal);
      if (current()) output.value = result; else result.bytes.fill(0);
    } finally { input.masterPassword = input.backupPassword = ''; }
  });
}
function select(event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0]; input.value = '';
  cancel(); error.value = status.value = '';
  if (file && file.size > UNIFIED_BACKUP_MAX_BYTES + 84) { error.value = tr('统一备份超过 256 MiB 上限，请按库分别备份。'); return; }
  chosen.value = file;
}
function preview() {
  if (!chosen.value) return;
  const file = chosen.value, secret = backupPassword.value;
  void run(async current => {
    const result = await openUnifiedBackup(new Uint8Array(await file.arrayBuffer()), secret);
    if (current()) { opened.value = result; selectedSource.value = result.manifest.sources.find(row => row.kind === 'mdbx2' && row.file)?.id ?? ''; }
    else for (const bytes of Object.values(result.files)) bytes.fill(0);
  });
}
function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function save() {
  if (!output.value) return;
  download(output.value.bytes, `monica-unified-${new Date().toISOString().slice(0, 10)}.monica-backup`);
  status.value = tr('备份文件已生成，请保留文件并验证独立恢复。');
}
function extract(source: UnifiedBackupSource) {
  if (opened.value && source.file) download(opened.value.files[source.file.path], `monica-source-${opened.value.manifest.sources.indexOf(source)}.${source.format === 'zip' ? 'mdbx-backup.zip' : source.format}`);
}
function restoreExtension() {
  if (!opened.value) return;
  const backup = opened.value.backup, secret = backupPassword.value;
  confirmationAction.value = '';
  void run(async current => {
    await vaultClient.restoreIndependentBackup(backup, secret);
    if (current()) { emit('restored'); extensionRestored.value = true; status.value = opened.value?.manifest.sources.some(source => source.kind !== 'local') ? tr('扩展状态已恢复；外部连接已停用，请逐个接入独立库副本。') : tr('密码库已恢复，可以进入查看。'); }
  });
}
function restoreSource() {
  const archive = opened.value, source = available.value.find(row => row.id === selectedSource.value);
  if (!archive || !source) return;
  const password = vaultPassword.value, key = keyFile.value, method = unlockMethod.value;
  confirmationAction.value = '';
  void run(async (current, signal) => {
    if (method !== 'password' && (!key || key.size > 64 * 1024)) throw new Error('所选解锁方式需要安全密钥文件。');
    const keyMaterialBase64 = key ? bytesToBase64(new Uint8Array(await key.arrayBuffer())) : '';
    const credential: Mdbx2VaultCredential = method === 'password' ? { method, password } : method === 'security-key' ? { method, keyMaterialBase64 } : { method, password, keyMaterialBase64 };
    try {
      const result = await restoreUnifiedMdbx(vaultClient, archive, source, credential, signal);
      if (current()) { sourceResults.value[source.id] = result.stage === 'completed' ? tr('已接入独立副本') : tr('已接入，首次读取尚未完成，请在密码源中重试。'); emit('restored'); }
    } finally { if ('password' in credential) credential.password = ''; if ('keyMaterialBase64' in credential) credential.keyMaterialBase64 = ''; }
  });
}
</script>

<template>
  <div class="modal-backdrop" @mousedown.self="close">
    <section class="editor-dialog unified-backup-dialog" role="dialog" aria-modal="true" aria-labelledby="unified-backup-title" data-unified-backup>
      <header class="backup-dialog-header">
        <div class="backup-dialog-heading">
          <M3eIconBadge class="backup-dialog-badge" tone="tertiary" size="36px" icon-size="19px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="backup" /></M3eIconBadge>
          <h2 id="unified-backup-title">{{ tr('备份全部数据与恢复') }}</h2>
        </div>
        <m3e-icon-button :aria-label="tr('关闭')" @click="close"><m3e-icon name="close" /></m3e-icon-button>
      </header>
      <div class="backup-content">
        <fieldset :disabled="busy" class="backup-fieldset">
          <div v-if="initialized && !chosen && !opened && !output" class="backup-create-section">
            <h3>{{ tr('生成统一备份') }}</h3>
            <SettingsPasswordField v-if="mode === 'master-password'" v-model="masterPassword" :label="tr('当前主密码')" autocomplete="current-password" />
            <p v-else-if="mode === 'device-key' && helloAvailable" class="supporting">{{ tr('继续后，Windows Hello 将验证你的身份。') }}</p>
            <p v-else class="form-error backup-error-banner" role="alert"><m3e-icon name="error" aria-hidden="true" /><span>{{ tr('请先在解锁与保护中设置主密码或注册 Windows Hello，再验证导出。') }}</span></p>
            <div class="backup-password-pair">
              <SettingsPasswordField v-model="backupPassword" :label="tr('备份密码 *')" autocomplete="new-password" />
              <SettingsPasswordField v-model="confirmation" :label="tr('确认备份密码 *')" autocomplete="new-password" />
            </div>
            <m3e-button class="backup-primary-btn" variant="filled" type="button" :disabled="busy || !backupPassword || !confirmation || mode === 'unknown' || mode === 'master-password' && !masterPassword || mode === 'device-key' && !helloAvailable" @click="generate">{{ tr('验证并生成备份') }}</m3e-button>
          </div>
          <div class="backup-restore-bar">
            <label class="file-action backup-file-picker"><m3e-icon name="upload" aria-hidden="true" /><span>{{ chosen?.name || tr('选择统一备份') }}</span><input data-unified-file type="file" accept=".monica-backup" @change="select" /></label>
            <m3e-button v-if="chosen" variant="text" type="button" :disabled="busy" @click="cancel">{{ tr('取消') }}</m3e-button>
          </div>
          <div v-if="chosen && !opened" class="backup-create-section">
            <SettingsPasswordField v-model="backupPassword" :label="tr('备份密码')" autocomplete="current-password" />
            <m3e-button class="backup-primary-btn" variant="tonal" type="button" :disabled="!backupPassword" @click="preview">{{ tr('解密并核对备份') }}</m3e-button>
          </div>
        </fieldset>
        <m3e-expansion-panel class="backup-scope-disclosure">
          <span slot="header" class="backup-scope-header"><m3e-icon name="info" aria-hidden="true" /><span>{{ tr('备份范围与限制') }}</span></span>
          <div class="backup-scope-body">
            <p class="supporting">{{ tr('逐来源打包扩展状态、可读恢复副本及完整 MDBX / KDBX。各库为独立时间点，最多 256 MiB。') }}</p>
            <p class="settings-safety-note">{{ tr('云端及其他外部来源、Wi-Fi 传输暂存和硬件密钥不包含。原生库仍需原解锁凭据。') }}</p>
          </div>
        </m3e-expansion-panel>
        <section v-if="manifest" class="backup-inventory" data-unified-inventory>
          <div class="backup-inventory-summary" :class="{ 'is-partial': unifiedBackupIsPartial(manifest) }">
            <h3>{{ tr(unifiedBackupIsPartial(manifest) ? '部分备份，请核对缺失内容' : '已包含当前支持范围内的内容') }}</h3>
            <p>{{ tr('扩展条目、连接配置、本地附件和操作记录已包含。') }}</p>
            <p class="backup-inventory-count">{{ tr('恢复副本：{0} / {1}', { 0: manifest.recoveryCopies.filter(row => row.file).length, 1: manifest.recoveryCopies.length }) }}</p>
            <p v-if="manifest.recoveryRecords" class="settings-safety-note">{{ tr('存在 {0} 条保留操作记录，需要原环境核对；此处不恢复扩展状态。', { 0: manifest.recoveryRecords }) }}</p>
          </div>
          <div class="backup-sources-list">
            <article v-for="source in manifest.sources" :key="source.id" class="backup-source" :class="{ 'is-missing': source.status === 'missing' }">
              <div class="backup-source-head">
                <strong>{{ source.name }}</strong>
                <span class="backup-source-kind">{{ sourceKindLabel(source.kind) }}</span>
              </div>
              <p>{{ tr(source.status === 'included' ? source.file ? '已包含完整原生库、历史及随库附件。' : '已包含在扩展状态中。' : source.status === 'missing' ? '原生库缺失：请解锁来源、检查可用空间后重新备份。' : '仅包含扩展已有内容与配置，不含完整外部库。') }}</p>
              <p v-if="sourceResults[source.id]" class="backup-source-status" role="status">{{ sourceResults[source.id] }}</p>
              <m3e-button v-if="opened && source.file" type="button" variant="text" :disabled="busy" @click="extract(source)"><m3e-icon slot="icon" name="download" aria-hidden="true" />{{ tr('另存原生加密文件') }}</m3e-button>
            </article>
          </div>
          <div v-if="output" class="backup-action-row">
            <m3e-button type="button" variant="filled" @click="save">{{ tr(unifiedBackupIsPartial(manifest) ? '确认保存部分备份' : '保存统一备份') }}</m3e-button>
            <m3e-button type="button" variant="text" @click="cancel">{{ tr('重新生成') }}</m3e-button>
          </div>
          <div v-if="opened" class="backup-opened-section">
            <p class="supporting">{{ tr('扩展状态只恢复到空配置；旧连接停用，接收授权需要重新确认。原备份与原始库保持保留。') }}</p>
            <div v-if="!initialized && !manifest.recoveryRecords" class="backup-create-section">
              <SettingsPasswordField v-model="backupPassword" :label="tr('再次输入备份密码')" autocomplete="current-password" />
              <m3e-button class="backup-primary-btn" type="button" variant="tonal" :disabled="busy || !backupPassword" @click="confirmationAction = 'extension'">{{ tr('恢复到此浏览器') }}</m3e-button>
            </div>
            <div v-if="initialized && available.length" class="backup-create-section">
              <label class="backup-select-label">
                <span>{{ tr('接入独立 MDBX 副本') }}</span>
                <span class="backup-select-shell">
                  <select v-model="selectedSource" :disabled="busy"><option v-for="source in available" :key="source.id" :value="source.id">{{ source.name }}</option></select>
                  <EditorIcon class="backup-select-chevron" name="ui-chevron-down" />
                </span>
              </label>
              <label class="backup-select-label">
                <span>{{ tr('解锁方式') }}</span>
                <span class="backup-select-shell">
                  <select v-model="unlockMethod" :disabled="busy"><option value="password">{{ tr('密码') }}</option><option value="security-key">{{ tr('安全密钥') }}</option><option value="password-security-key">{{ tr('密码与安全密钥') }}</option></select>
                  <EditorIcon class="backup-select-chevron" name="ui-chevron-down" />
                </span>
              </label>
              <SettingsPasswordField v-if="unlockMethod !== 'security-key'" v-model="vaultPassword" :label="tr('原 MDBX 密码')" autocomplete="current-password" />
              <label v-if="unlockMethod !== 'password'" class="file-action backup-file-picker"><m3e-icon name="key" aria-hidden="true" /><span>{{ keyFile?.name || tr('选择安全密钥文件') }}</span><input type="file" :disabled="busy" @change="keyFile = ($event.target as HTMLInputElement).files?.[0]" /></label>
              <m3e-button class="backup-primary-btn" type="button" variant="tonal" :disabled="busy" @click="confirmationAction = 'source'">{{ tr('接入所选独立副本') }}</m3e-button>
            </div>
            <p v-if="!initialized && manifest.recoveryRecords" class="supporting">{{ tr('可以先创建空的扩展库，再从此备份接入原生库副本。操作记录仍保留在原备份中。') }}</p>
            <p class="supporting">{{ tr('KDBX 可另存原生加密文件，再通过“打开已有的密码库”接入。') }}</p>
            <div v-if="opened.manifest.recoveryCopies.some(copy => copy.file)" class="backup-action-row">
              <template v-for="copy in opened.manifest.recoveryCopies" :key="copy.id"><m3e-button v-if="copy.file" type="button" variant="text" @click="download(opened.files[copy.file.path], `monica-recovery-${copy.id}.json`)">{{ tr('另存加密恢复副本') }}</m3e-button></template>
            </div>
          </div>
        </section>
        <section v-if="confirmationAction" class="backup-confirm" role="group" :aria-label="tr('确认恢复')">
          <p>{{ tr(confirmationAction === 'extension' ? '确认恢复到空配置，使用备份密码保护扩展库。' : '确认创建独立工作副本。首次读取未完成时保留已接入来源，可用同一备份重试。') }}</p>
          <div class="backup-action-row">
            <m3e-button type="button" variant="filled" :disabled="busy" @click="confirmationAction === 'extension' ? restoreExtension() : restoreSource()">{{ tr('确认恢复') }}</m3e-button>
            <m3e-button type="button" variant="text" :disabled="busy" @click="confirmationAction = ''">{{ tr('返回') }}</m3e-button>
          </div>
        </section>
        <m3e-button v-if="extensionRestored" class="backup-primary-btn" variant="filled" :disabled="busy" @click="emit('enterVault')">{{ tr('进入密码库') }}</m3e-button>
        <p v-if="busy" class="backup-status-banner" role="status">{{ tr('正在处理…') }}</p>
        <p v-if="error" role="alert" class="form-error backup-error-banner"><m3e-icon name="error" aria-hidden="true" /><span>{{ error }}</span></p>
        <p v-if="status" class="backup-status-banner" role="status"><m3e-icon name="check_circle" aria-hidden="true" /><span>{{ status }}</span></p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.unified-backup-dialog {
  width: min(40rem, calc(100vw - 16px));
  max-height: calc(100dvh - 16px);
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 26px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
}
.backup-dialog-header {
  flex: 0 0 auto;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  margin: 0;
  padding: 14px 16px 12px 20px;
  border-bottom: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 48%, transparent);
}
.backup-dialog-heading {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.backup-dialog-heading h2 {
  margin: 0;
  font-size: clamp(1rem, 0.92rem + 0.35vw, 1.18rem);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.backup-content {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: grid;
  align-content: start;
  gap: 12px;
  padding: 14px 20px 18px;
  overflow-wrap: anywhere;
}
.backup-fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
  display: grid;
  gap: 10px;
}
.backup-create-section {
  display: grid;
  gap: 9px;
  min-width: 0;
  padding: 12px 14px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
}
.backup-create-section h3,
.backup-inventory-summary h3 {
  margin: 0;
  font-size: .88rem;
  font-weight: 600;
  color: var(--md-sys-color-primary, var(--app-primary));
}
.backup-password-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 10px;
  min-width: 0;
}
.backup-primary-btn { justify-self: start; }
.backup-restore-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
}
.backup-file-picker {
  min-height: 44px;
  padding: 8px 14px;
  border-radius: 14px;
  justify-content: flex-start;
  font-size: .86rem;
  max-width: 100%;
}
.backup-file-picker > span { min-width: 0; overflow-wrap: anywhere; }
.backup-scope-disclosure {
  background: transparent;
  --m3e-expansion-panel-container-color: transparent;
  --m3e-expansion-panel-shape: 12px;
  --m3e-expansion-panel-open-shape: 12px;
  --m3e-expansion-header-collapsed-height: auto;
  --m3e-expansion-header-expanded-height: auto;
  --m3e-expansion-header-padding-left: 4px;
  --m3e-expansion-header-padding-right: 10px;
  --m3e-expansion-panel-content-padding: 4px 4px 6px;
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 45%, transparent);
}
.backup-scope-header { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; white-space: normal; overflow-wrap: anywhere; font-size: .82rem; font-weight: 500; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.backup-scope-header m3e-icon { --m3e-icon-size: 18px; flex: 0 0 auto; }
.backup-scope-body { display: grid; gap: 6px; font-size: .8rem; line-height: 1.45; }
.backup-scope-body p, .backup-inventory p { margin: 0; }
.backup-inventory { display: grid; gap: 10px; min-width: 0; }
.backup-inventory-summary {
  display: grid;
  gap: 4px;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-size: .82rem;
  line-height: 1.45;
}
.backup-inventory-summary.is-partial {
  background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
}
.backup-inventory-summary h3 { color: inherit; }
.backup-inventory-count { font-weight: 600; font-variant-numeric: tabular-nums; }
.backup-sources-list { display: grid; gap: 3px; min-width: 0; }
.backup-source {
  display: grid;
  gap: 4px;
  padding: 10px 14px;
  border-radius: 6px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-low));
  font-size: .82rem;
  line-height: 1.45;
}
.backup-source:first-child { border-start-start-radius: 18px; border-start-end-radius: 18px; }
.backup-source:last-child { border-end-start-radius: 18px; border-end-end-radius: 18px; }
.backup-source:only-child { border-radius: 18px; }
.backup-source.is-missing {
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}
.backup-source-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; }
.backup-source-head strong { font-size: .88rem; font-weight: 600; }
.backup-source-kind {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--md-sys-color-surface-container-highest, var(--app-surface-high));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: .74rem;
  font-weight: 600;
}
.backup-source-status { font-weight: 600; color: var(--md-sys-color-primary); }
.backup-source > m3e-button { justify-self: start; }
.backup-opened-section { display: grid; gap: 10px; min-width: 0; }
.backup-select-label {
  display: grid;
  gap: 4px;
  font-size: .8125rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant);
  min-width: 0;
}
.backup-select-label > span:first-child { padding-inline: 2px; }
.backup-select-shell { position: relative; display: block; min-width: 0; }
.backup-content select {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  min-height: 44px;
  padding: 9px 40px 9px 14px;
  font: inherit;
  font-size: .9rem;
  font-weight: 400;
  color: var(--md-sys-color-on-surface);
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  border: 1px solid color-mix(in srgb, var(--md-sys-color-outline, var(--app-outline-strong)) 65%, transparent);
  border-radius: 14px;
}
.backup-select-chevron {
  position: absolute;
  inset-inline-end: 12px;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
  color: var(--md-sys-color-on-surface-variant);
  --editor-icon-size: 18px;
}
.backup-confirm {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 18px;
  background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
  font-size: .84rem;
  line-height: 1.45;
}
.backup-confirm p { margin: 0; }
.backup-action-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.backup-status-banner {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-size: .82rem;
  font-weight: 500;
}
.backup-status-banner m3e-icon,
.backup-error-banner m3e-icon { --m3e-icon-size: 18px; flex: 0 0 auto; }
.backup-error-banner {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-size: .82rem;
  line-height: 1.4;
  font-weight: 500;
}
.supporting { margin: 0; font-size: .8rem; line-height: 1.45; color: var(--md-sys-color-on-surface-variant); }
@media (max-width: 560px) {
  .backup-password-pair { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 480px) {
  .unified-backup-dialog { border-radius: 22px; }
  .backup-dialog-header { padding: 10px 12px 8px 14px; }
  .backup-content { padding: 10px 14px 14px; gap: 10px; }
  .backup-create-section { padding: 10px 12px; gap: 8px; }
  .backup-primary-btn, .backup-file-picker { width: 100%; justify-self: stretch; }
  .backup-action-row m3e-button { flex: 1 1 auto; }
}
@media (max-width: 380px) {
  .backup-dialog-badge { display: none; }
}
</style>
