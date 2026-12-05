<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import { UNIFIED_BACKUP_MAX_BYTES } from '../security/unified-backup';
import { createUnifiedBackup, openUnifiedBackup, unifiedBackupIsPartial, type OpenUnifiedBackup, type UnifiedBackupManifest, type UnifiedBackupSource } from '../manager/unified-backup';
import { restoreUnifiedMdbx } from '../manager/unified-backup-restore';
import type { Mdbx2VaultCredential } from '../providers/mdbx2/native-contract';
import { bytesToBase64 } from '../security/encoding';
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
      <header>
        <div class="backup-dialog-heading">
          <span class="backup-dialog-icon" aria-hidden="true"><m3e-icon name="backup" /></span>
          <h2 id="unified-backup-title">{{ tr('备份全部数据与恢复') }}</h2>
        </div>
        <m3e-icon-button :aria-label="tr('关闭')" @click="close"><m3e-icon name="close" /></m3e-icon-button>
      </header>
      <div class="stack backup-content">
        <fieldset :disabled="busy" class="stack">
          <template v-if="initialized && !chosen && !opened && !output">
            <h3>{{ tr('生成统一备份') }}</h3>
            <SettingsPasswordField v-if="mode === 'master-password'" v-model="masterPassword" :label="tr('当前主密码')" autocomplete="current-password" />
            <p v-else-if="mode === 'device-key' && helloAvailable" class="supporting">{{ tr('继续后，Windows Hello 将验证你的身份。') }}</p>
            <p v-else class="form-error" role="alert">{{ tr('请先在解锁与保护中设置主密码或注册 Windows Hello，再验证导出。') }}</p>
            <SettingsPasswordField v-model="backupPassword" :label="tr('备份密码 *')" autocomplete="new-password" />
            <SettingsPasswordField v-model="confirmation" :label="tr('确认备份密码 *')" autocomplete="new-password" />
            <m3e-button variant="filled" type="button" :disabled="busy || !backupPassword || !confirmation || mode === 'unknown' || mode === 'master-password' && !masterPassword || mode === 'device-key' && !helloAvailable" @click="generate">{{ tr('验证并生成备份') }}</m3e-button>
          </template>
          <div class="backup-restore-bar">
            <label class="file-action"><m3e-icon name="upload" /><span>{{ chosen?.name || tr('选择统一备份') }}</span><input data-unified-file type="file" accept=".monica-backup" @change="select" /></label>
            <m3e-button v-if="chosen" variant="text" type="button" :disabled="busy" @click="cancel">{{ tr('取消') }}</m3e-button>
          </div>
          <template v-if="chosen && !opened"><SettingsPasswordField v-model="backupPassword" :label="tr('备份密码')" autocomplete="current-password" /><m3e-button variant="tonal" type="button" :disabled="!backupPassword" @click="preview">{{ tr('解密并核对备份') }}</m3e-button></template>
        </fieldset>
        <m3e-expansion-panel class="backup-scope-disclosure">
          <span slot="header" class="backup-scope-header"><m3e-icon name="info" aria-hidden="true" /><span>{{ tr('备份范围与限制') }}</span></span>
          <div class="backup-scope-body">
            <p class="supporting">{{ tr('逐来源打包扩展状态、可读恢复副本及完整 MDBX / KDBX。各库为独立时间点，最多 256 MiB。') }}</p>
            <p class="settings-safety-note">{{ tr('云端及其他外部来源、Wi-Fi 传输暂存和硬件密钥不包含。原生库仍需原解锁凭据。') }}</p>
          </div>
        </m3e-expansion-panel>
        <section v-if="manifest" class="stack" data-unified-inventory>
          <h3>{{ tr(unifiedBackupIsPartial(manifest) ? '部分备份，请核对缺失内容' : '已包含当前支持范围内的内容') }}</h3>
          <p>{{ tr('扩展条目、连接配置、本地附件和操作记录已包含。') }}</p>
          <p>{{ tr('恢复副本：{0} / {1}', { 0: manifest.recoveryCopies.filter(row => row.file).length, 1: manifest.recoveryCopies.length }) }}</p>
          <p v-if="manifest.recoveryRecords" class="settings-safety-note">{{ tr('存在 {0} 条保留操作记录，需要原环境核对；此处不恢复扩展状态。', { 0: manifest.recoveryRecords }) }}</p>
          <article v-for="source in manifest.sources" :key="source.id" class="backup-source">
            <strong>{{ source.name }}</strong><span>{{ sourceKindLabel(source.kind) }}</span>
            <p>{{ tr(source.status === 'included' ? source.file ? '已包含完整原生库、历史及随库附件。' : '已包含在扩展状态中。' : source.status === 'missing' ? '原生库缺失：请解锁来源、检查可用空间后重新备份。' : '仅包含扩展已有内容与配置，不含完整外部库。') }}</p>
            <p v-if="sourceResults[source.id]" role="status">{{ sourceResults[source.id] }}</p>
            <m3e-button v-if="opened && source.file" type="button" variant="text" :disabled="busy" @click="extract(source)">{{ tr('另存原生加密文件') }}</m3e-button>
          </article>
          <template v-if="output"><m3e-button type="button" variant="filled" @click="save">{{ tr(unifiedBackupIsPartial(manifest) ? '确认保存部分备份' : '保存统一备份') }}</m3e-button><m3e-button type="button" variant="text" @click="cancel">{{ tr('重新生成') }}</m3e-button></template>
          <template v-if="opened">
            <p class="supporting">{{ tr('扩展状态只恢复到空配置；旧连接停用，接收授权需要重新确认。原备份与原始库保持保留。') }}</p>
            <template v-if="!initialized && !manifest.recoveryRecords">
              <SettingsPasswordField v-model="backupPassword" :label="tr('再次输入备份密码')" autocomplete="current-password" />
              <m3e-button type="button" variant="tonal" :disabled="busy || !backupPassword" @click="confirmationAction = 'extension'">{{ tr('恢复到此浏览器') }}</m3e-button>
            </template>
            <template v-if="initialized && available.length">
              <label class="stack"><span>{{ tr('接入独立 MDBX 副本') }}</span><select v-model="selectedSource" :disabled="busy"><option v-for="source in available" :key="source.id" :value="source.id">{{ source.name }}</option></select></label>
              <label class="stack"><span>{{ tr('解锁方式') }}</span><select v-model="unlockMethod" :disabled="busy"><option value="password">{{ tr('密码') }}</option><option value="security-key">{{ tr('安全密钥') }}</option><option value="password-security-key">{{ tr('密码与安全密钥') }}</option></select></label>
              <SettingsPasswordField v-if="unlockMethod !== 'security-key'" v-model="vaultPassword" :label="tr('原 MDBX 密码')" autocomplete="current-password" />
              <label v-if="unlockMethod !== 'password'" class="file-action"><span>{{ tr('选择安全密钥文件') }}</span><input type="file" :disabled="busy" @change="keyFile = ($event.target as HTMLInputElement).files?.[0]" /></label>
              <m3e-button type="button" variant="tonal" :disabled="busy" @click="confirmationAction = 'source'">{{ tr('接入所选独立副本') }}</m3e-button>
            </template>
            <p v-if="!initialized && manifest.recoveryRecords" class="supporting">{{ tr('可以先创建空的扩展库，再从此备份接入原生库副本。操作记录仍保留在原备份中。') }}</p>
            <p class="supporting">{{ tr('KDBX 可另存原生加密文件，再通过“打开已有的密码库”接入。') }}</p>
            <template v-for="copy in opened.manifest.recoveryCopies" :key="copy.id"><m3e-button v-if="copy.file" type="button" variant="text" @click="download(opened.files[copy.file.path], `monica-recovery-${copy.id}.json`)">{{ tr('另存加密恢复副本') }}</m3e-button></template>
          </template>
        </section>
        <section v-if="confirmationAction" class="backup-confirm stack" role="group" :aria-label="tr('确认恢复')">
          <p>{{ tr(confirmationAction === 'extension' ? '确认恢复到空配置，使用备份密码保护扩展库。' : '确认创建独立工作副本。首次读取未完成时保留已接入来源，可用同一备份重试。') }}</p>
          <m3e-button type="button" variant="filled" :disabled="busy" @click="confirmationAction === 'extension' ? restoreExtension() : restoreSource()">{{ tr('确认恢复') }}</m3e-button>
          <m3e-button type="button" variant="text" :disabled="busy" @click="confirmationAction = ''">{{ tr('返回') }}</m3e-button>
        </section>
        <m3e-button v-if="extensionRestored" variant="filled" :disabled="busy" @click="emit('enterVault')">{{ tr('进入密码库') }}</m3e-button>
        <p v-if="busy" role="status">{{ tr('正在处理…') }}</p><p v-if="error" role="alert" class="form-error">{{ error }}</p><p v-if="status" role="status">{{ status }}</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.unified-backup-dialog{width:min(42rem,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;border-radius:28px}
.unified-backup-dialog header{display:flex;justify-content:space-between;align-items:center;gap:12px}
.backup-dialog-heading{display:flex;align-items:center;gap:12px;min-width:0}
.backup-dialog-icon{width:38px;height:38px;flex:0 0 38px;border-radius:999px;display:grid;place-items:center;background:var(--md-sys-color-tertiary-container,var(--app-selected));color:var(--md-sys-color-on-tertiary-container,var(--app-primary))}
.backup-dialog-icon m3e-icon{--m3e-icon-size:20px}
.backup-content{padding:16px 20px 20px;overflow-wrap:anywhere}.backup-content fieldset{border:0;padding:0;min-width:0}
.backup-content h3{margin:0;font-size:.92rem;font-weight:600;color:var(--md-sys-color-primary,var(--app-primary))}
.backup-restore-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding-top:12px;border-top:1px solid color-mix(in srgb,var(--md-sys-color-outline-variant,var(--app-outline)) 55%,transparent)}
.backup-scope-disclosure{background:transparent;--m3e-expansion-panel-container-color:transparent;--m3e-expansion-panel-shape:12px;--m3e-expansion-panel-open-shape:12px;--m3e-expansion-panel-header-padding:6px 2px;--m3e-expansion-panel-content-padding:4px 2px 6px;border-top:1px solid color-mix(in srgb,var(--md-sys-color-outline-variant,var(--app-outline)) 45%,transparent)}
.backup-scope-header{display:inline-flex;align-items:center;gap:8px;font-size:.82rem;font-weight:500;color:var(--md-sys-color-on-surface-variant,var(--app-muted))}
.backup-scope-header m3e-icon{--m3e-icon-size:18px;flex:0 0 auto}
.backup-scope-body{display:grid;gap:8px;font-size:.82rem;line-height:1.5}
.backup-scope-body p{margin:0}
.backup-source,.backup-confirm{padding:14px 16px;border-radius:18px;background:var(--md-sys-color-surface-container-low,var(--app-surface))}
.backup-source>span{display:block;font-size:.82rem;color:var(--md-sys-color-on-surface-variant,var(--app-muted))}.backup-content select{max-width:100%;padding:12px;font:inherit;color:inherit;background:var(--md-sys-color-surface-container-low,var(--app-surface));border:1px solid var(--md-sys-color-outline-variant,var(--app-outline));border-radius:14px}
</style>
