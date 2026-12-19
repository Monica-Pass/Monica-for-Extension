<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { tr } from '../i18n';
import type { VaultItem } from '../core/model';
import { vaultClient } from '../runtime/client';
import { createTransferExport, exportableItems, hasExportablePrfPasskey, isKeePassImport, MAX_IMPORT_BYTES, PRF_EXPORT_REQUIRES_ENCRYPTION, previewImport, type ExportFormat, type FileImportPreview, type TransferFormat } from '../manager/file-transfer';
import type { KeePassPreviewResponse } from '../manager/keepass-preview.worker';
import type { VaultExportResult } from '../security/authenticated-export';
import { importCategory, selectedFileItems, TRANSFER_CATEGORIES, type TransferCategory } from '../core/transfer-categories';
import TransferCategoryPicker from './TransferCategoryPicker.vue';
import AuthenticatedExportDialog from './AuthenticatedExportDialog.vue';
import EditorIcon from './EditorIcon.vue';
import M3eIconBadge from './M3eIconBadge.vue';
import SettingsPasswordField from './SettingsPasswordField.vue';
import type { AndroidBackupEncryptionFormat } from '../providers/webdav/android-backup-crypto';

const props = defineProps<{ items: VaultItem[]; mode: 'master-password' | 'device-key' | 'unknown'; helloAvailable: boolean }>();
const emit = defineEmits<{ imported: []; busy: [value: boolean]; backup: []; mdbx: [] }>();
const file = shallowRef<File>(), keyFile = shallowRef<File>();
const sourceFormat = ref<TransferFormat>('auto'), destinationFormat = ref<ExportFormat | ''>('');
const password = ref(''), exportPassword = ref(''), exportConfirmation = ref('');
const backupEncryptionFormat = ref<AndroidBackupEncryptionFormat>('v1');
const preview = shallowRef<FileImportPreview>();
const skipInvalidPasskeys = ref(false);
const categories = ref<TransferCategory[]>([...TRANSFER_CATEGORIES]);
const counts = computed(() => {
  const result: Partial<Record<TransferCategory, number>> = {};
  for (const item of preview.value?.items ?? []) { const key = importCategory(item); result[key] = (result[key] ?? 0) + 1; }
  return result;
});
const selectedItems = computed(() => selectedFileItems(preview.value?.items ?? [], categories.value));
const canImport = computed(() => selectedItems.value.length > 0 && (!preview.value?.skippedPasskeys || skipInvalidPasskeys.value));
const operation = ref<'read' | 'import' | 'export' | null>(null);
const busy = computed(() => operation.value !== null);
const importError = ref(''), importAlert = ref<HTMLElement>();
const error = ref(''), status = ref(''), authenticating = ref(false);
const reader = shallowRef<Worker>();
let active = true;
const formats: { value: ExportFormat; label: string; hint: string }[] = [
  { value: 'zip', label: 'Monica ZIP', hint: '用于交换项目，不是完整备份；不含附件和连接配置。'  },
  { value: 'kdbx', label: 'KeePass KDBX', hint: '加密数据库，需要设置文件密码。' },
  { value: 'bitwarden', label: 'Bitwarden JSON (Passkey)', hint: '仅导出 ES256 和 ES384 Passkey，文件包含明文私钥。' },
  { value: 'json', label: 'Monica JSON', hint: '全部项目，保留插件字段。' },
  { value: 'csv', label: '密码 CSV', hint: '仅登录项：标题、网址、账号、密码、备注、OTP 与分类。' },
  { value: 'aegis', label: 'Aegis JSON', hint: '仅 TOTP / HOTP 验证器，明文文件。' },
  { value: 'stratum', label: 'Stratum JSON', hint: '仅 TOTP / HOTP 验证器，明文文件。' },
  { value: 'otp', label: 'OTP URI', hint: '验证器 URI 列表，包含密钥与 OTP 参数。' },
  { value: 'steam', label: 'Steam maFile', hint: '仅 Steam 账户；多个账户打包为 ZIP。' }
];
const selectedFormat = computed(() => formats.find(format => format.value === destinationFormat.value));
const containsPrf = computed(() => hasExportablePrfPasskey(props.items));
const exportPreview = computed(() => {
  const format = destinationFormat.value;
  if (!format) return { count: 0, error: '' };
  if (format === 'json' && containsPrf.value) return { count: 0, error: tr(PRF_EXPORT_REQUIRES_ENCRYPTION) };
  try { return { count: exportableItems(props.items, format).length, error: '' }; }
  catch { return { count: 0, error: tr('当前库中有此格式不支持的项目。') }; }
});
const count = computed(() => exportPreview.value.count);
const canExport = computed(() => Boolean(destinationFormat.value && count.value));
const canOfferJson = computed(() => {
  if (!exportPreview.value.error || destinationFormat.value === 'json' || containsPrf.value) return false;
  try { return exportableItems(props.items, 'json').length > 0; }
  catch { return false; }
});
const total = computed(() => props.items.filter(item => !item.deletedAt && !item.archivedAt).length);
const protectedFile = computed(() => ['zip', 'kdbx'].includes(destinationFormat.value));
const plaintextExport = computed(() => !protectedFile.value || destinationFormat.value === 'zip' && backupEncryptionFormat.value === 'v1' && !exportPassword.value);
const exportPasswordLabel = computed(() => destinationFormat.value === 'kdbx' ? 'KDBX 文件密码'
  : backupEncryptionFormat.value === 'v2' ? 'ZIP 文件密码（增强 V2 必填）' : containsPrf.value ? 'ZIP 文件密码（必填）' : '文件密码（留空导出明文 ZIP）');
watch([busy, authenticating], ([processing, verifying]) => emit('busy', processing || verifying));
watch([sourceFormat, password, keyFile], () => { preview.value = undefined; importError.value = status.value = ''; }, { flush: 'sync' });
watch(importAlert, alert => alert?.scrollIntoView({ block: 'nearest' }));
watch(destinationFormat, () => { exportPassword.value = exportConfirmation.value = ''; backupEncryptionFormat.value = 'v1'; error.value = ''; });
watch(backupEncryptionFormat, () => { error.value = ''; });
onBeforeUnmount(() => { active = false; cancelRead(); password.value = exportPassword.value = exportConfirmation.value = ''; preview.value = undefined; file.value = keyFile.value = undefined; emit('busy', false); });

function selectFile(event: Event, key = false) {
  const input = event.target as HTMLInputElement, chosen = input.files?.[0]; input.value = '';
  if (!chosen) return;
  preview.value = undefined; importError.value = status.value = '';
  if (key) keyFile.value = chosen;
  else { file.value = chosen; password.value = ''; keyFile.value = undefined; }
}
function cancelRead() {
  if (!reader.value) return;
  reader.value.terminate();
  reader.value = undefined;
  operation.value = null;
}
function showPreview(result: FileImportPreview) {
  password.value = '';
  keyFile.value = undefined;
  categories.value = [...TRANSFER_CATEGORIES];
  preview.value = result;
}
async function read() {
  if (busy.value || !file.value) return;
  skipInvalidPasskeys.value = false;
  operation.value = 'read'; importError.value = status.value = ''; preview.value = undefined;
  try {
    if (file.value.size > MAX_IMPORT_BYTES) throw new Error('文件为空或超过 64 MB。');
    if (keyFile.value && keyFile.value.size > 1024 * 1024) throw new Error('密钥文件超过 1 MB。');
    const name = file.value.name, format = sourceFormat.value;
    const bytes = new Uint8Array(await file.value.arrayBuffer());
    const key = keyFile.value ? new Uint8Array(await keyFile.value.arrayBuffer()) : undefined;
    if (!active) return;
    const input = { name, bytes, format, password: password.value, keyFile: key };
    if (isKeePassImport(input)) {
      const worker = new Worker(new URL('../manager/keepass-preview.worker.ts', import.meta.url), { type: 'module' });
      reader.value = worker;
      worker.onmessage = ({ data }: MessageEvent<KeePassPreviewResponse>) => {
        if (reader.value !== worker) return;
        cancelRead();
        if ('error' in data) importError.value = tr(data.error);
        else showPreview(data.preview);
      };
      worker.onerror = worker.onmessageerror = () => {
        if (reader.value !== worker) return;
        cancelRead();
        importError.value = tr('读取失败，请检查文件格式和密码。');
      };
      worker.postMessage(input, key ? [bytes.buffer, key.buffer] : [bytes.buffer]);
      return;
    }
    const result = await previewImport(input);
    if (active) showPreview(result);
  } catch (cause) {
    cancelRead();
    if (active) importError.value = cause instanceof Error ? tr(cause.message) : tr('读取失败，请检查文件格式和密码。');
  } finally {
    if (!reader.value) operation.value = null;
  }
}
async function commit() {
  if (busy.value || !preview.value || !canImport.value) return;
  operation.value = 'import'; importError.value = '';
  try {
    const items = selectedItems.value;
    const count = items.length;
    await vaultClient.importItems(items);
    if (active) { preview.value = undefined; file.value = undefined; status.value = tr('已加密导入 {0} 个密码库项目。', { 0: count }); emit('imported'); }
  } catch { if (active) importError.value = tr('导入失败，当前密码库未完成写入，请重新解锁后重试。'); }
  finally { operation.value = null; }
}
function startExport() {
  error.value = status.value = '';
  if (busy.value || authenticating.value || !canExport.value) return;
  if (protectedFile.value && exportPassword.value !== exportConfirmation.value) { error.value = tr('两次输入的文件密码不一致。'); return; }
  if (destinationFormat.value === 'kdbx' && !exportPassword.value) { error.value = tr('请设置 KDBX 文件密码。'); return; }
  if (destinationFormat.value === 'zip' && containsPrf.value && !exportPassword.value) { error.value = tr(PRF_EXPORT_REQUIRES_ENCRYPTION); return; }
  if (destinationFormat.value === 'zip' && backupEncryptionFormat.value === 'v2' && !exportPassword.value) { error.value = tr('增强 V2 ZIP 导出必须设置文件密码。'); return; }
  authenticating.value = true;
}
function closeAuthentication() {
  authenticating.value = false;
  exportPassword.value = exportConfirmation.value = '';
}
async function finishExport(result: VaultExportResult) {
  const format = destinationFormat.value;
  if (!active || result.format !== 'plaintext' || busy.value || !format) return;
  operation.value = 'export';
  const secret = exportPassword.value, encryptionFormat = backupEncryptionFormat.value;
  exportPassword.value = exportConfirmation.value = '';
  try {
    const output = await createTransferExport(result.items, format, secret, encryptionFormat);
    const lifecycle = await vaultClient.status();
    if (!active) return;
    if (lifecycle !== 'unlocked') { error.value = tr('密码库已锁定，请先解锁 Monica。'); return; }
    const url = URL.createObjectURL(new Blob([output.bytes as BlobPart], { type: 'application/octet-stream' }));
    try {
      const anchor = document.createElement('a'); anchor.href = url;
      anchor.download = `monica-${format}-${new Date().toISOString().slice(0, 10)}.${output.extension}`;
      anchor.click();
      status.value = tr('已导出 {0} 个项目，请妥善保管文件。', { 0: output.count });
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  } catch (cause) { if (active) error.value = cause instanceof Error ? tr(cause.message) : tr('导出失败，请重试。'); }
  finally { operation.value = null; }
}
</script>

<template>
  <div class="transfer-settings">
    <section class="transfer-section" aria-labelledby="transfer-import-title">
      <header class="transfer-heading"><M3eIconBadge tone="primary" size="40px" icon-size="20px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="upload" aria-hidden="true" /></M3eIconBadge><div><h2 id="transfer-import-title">{{ tr('导入文件') }}</h2><p>{{ tr('先读取预览，再导入到 Monica 本地库。已有项目保持不变。') }}</p></div></header>
      <fieldset :disabled="busy" class="transfer-fields">
        <label class="file-action transfer-file-picker" :class="{ 'is-selected': Boolean(file) }"><m3e-icon name="upload_file" aria-hidden="true" /><span>{{ file?.name || tr('选择导入文件') }}</span><input data-transfer-file type="file" accept=".json,.csv,.zip,.kdbx,.txt,.html,.htm,.mafile,.bin,.backup" @change="selectFile($event)" /></label>
        <label class="transfer-select">
          <span>{{ tr('导入格式') }}</span>
          <span class="transfer-select-shell">
            <select v-model="sourceFormat"><option value="auto">{{ tr('自动识别') }}</option><option v-for="format in formats" :key="format.value" :value="format.value">{{ tr(format.label) }}</option></select>
            <EditorIcon class="transfer-select-chevron" name="ui-chevron-down" />
          </span>
        </label>
        <template v-if="file">
          <SettingsPasswordField v-model="password" :label="tr('文件密码（如有）')" autocomplete="off" />
          <label v-if="sourceFormat === 'kdbx' || /\.kdbx$/i.test(file.name)" class="file-action transfer-file-picker" :class="{ 'is-selected': Boolean(keyFile) }"><m3e-icon name="key" aria-hidden="true" /><span>{{ keyFile?.name || tr('选择密钥文件（可选）') }}</span><input data-transfer-key type="file" @change="selectFile($event, true)" /></label>
          <m3e-button v-if="keyFile" variant="text" :disabled="busy" @click="keyFile = undefined">{{ tr('移除密钥文件') }}</m3e-button>
        </template>
      </fieldset>
      <div v-if="file" class="transfer-read-actions">
        <m3e-button variant="tonal" :disabled="busy" @click="read">{{ operation === 'read' ? tr('正在读取…') : tr('读取并预览') }}</m3e-button>
        <m3e-button v-if="reader" variant="text" @click="cancelRead">{{ tr('取消读取') }}</m3e-button>
      </div>
      <div v-if="preview" class="transfer-preview" data-transfer-preview>
        <strong>{{ tr('可导入 {0} 个项目', { 0: preview.items.length }) }}</strong>
        <p>{{ tr('导入到 Monica 本地库，新增独立副本。') }}</p>
        <TransferCategoryPicker v-model="categories" :counts="counts" :disabled="busy" :legend="tr('选择导入的项目类别')" />
        <p>{{ tr('按完整项目选择，登录项自带的备注和验证码随登录项保留。') }}</p>
        <p v-if="preview.skipped">{{ tr('跳过 {0} 个不支持、已归档或已删除的项目。', { 0: preview.skipped }) }}</p>
        <p v-for="warning in preview.warnings" :key="warning">{{ tr(warning) }}</p>
        <label v-if="preview.skippedPasskeys" class="skip-passkeys">
          <input v-model="skipInvalidPasskeys" type="checkbox" :disabled="busy" />
          <span>{{ tr('跳过 {0} 个无效或不兼容的 Passkey，继续导入其余项目。', { 0: preview.skippedPasskeys }) }}</span>
        </label>
        <m3e-button variant="filled" :disabled="busy || !canImport" @click="commit">{{ operation === 'import' ? tr('正在处理…') : tr('导入 {0} 个项目', { 0: selectedItems.length }) }}</m3e-button>
      </div>
      <p v-if="importError" ref="importAlert" class="form-error transfer-error-banner" role="alert"><m3e-icon name="error" aria-hidden="true" /><span>{{ importError }}</span></p>
      <m3e-expansion-panel class="format-guide-disclosure">
        <span slot="header" class="format-guide-header">
          <m3e-icon name="info" aria-hidden="true" />
          <span>{{ tr('支持的格式说明') }}</span>
        </span>
        <div class="format-guide">
          <div><m3e-icon name="archive" aria-hidden="true" /><span><strong>Monica ZIP · KeePass KDBX</strong><small>{{ tr('支持文件密码；KDBX 可使用密钥文件') }}</small></span></div>
          <div><m3e-icon name="table_chart" aria-hidden="true" /><span><strong>JSON · CSV</strong><small>{{ tr('Monica、Bitwarden、KeePass、Chrome、Proton Pass') }}</small></span></div>
          <div><m3e-icon name="security" aria-hidden="true" /><span><strong>Aegis · Stratum · Steam</strong><small>{{ tr('加密或明文验证器备份、OTP URI、明文 maFile') }}</small></span></div>
        </div>
      </m3e-expansion-panel>
    </section>
    <section class="transfer-section" aria-labelledby="transfer-export-title">
      <header class="transfer-heading"><M3eIconBadge tone="tertiary" size="40px" icon-size="20px" :animate-on-hover="false" aria-hidden="true"><m3e-icon name="download" aria-hidden="true" /></M3eIconBadge><div><h2 id="transfer-export-title">{{ tr('导出文件') }}</h2><p>{{ tr('选择适合接收应用的格式。每次导出都需要验证身份。') }}</p></div></header>
      <fieldset :disabled="busy || authenticating" class="transfer-fields">
        <label class="transfer-select">
          <span>{{ tr('导出格式') }}</span>
          <span class="transfer-select-shell">
            <select v-model="destinationFormat" data-transfer-export-format><option value="" disabled>{{ tr('请选择导出格式') }}</option><option v-for="format in formats" :key="format.value" :value="format.value">{{ tr(format.label) }}</option></select>
            <EditorIcon class="transfer-select-chevron" name="ui-chevron-down" />
          </span>
        </label>
        <p v-if="selectedFormat" class="supporting">{{ tr(selectedFormat.hint) }}</p>
        <div v-if="exportPreview.error" class="transfer-incompatibility">
          <p class="form-error transfer-error-banner" data-transfer-export-error role="alert"><m3e-icon name="warning" aria-hidden="true" /><span>{{ exportPreview.error }}</span></p>
          <m3e-button v-if="canOfferJson" variant="tonal" :disabled="busy || authenticating" @click="destinationFormat = 'json'">{{ tr('切换到 Monica JSON') }}</m3e-button>
        </div>
        <p v-else-if="selectedFormat" class="transfer-scope is-active">{{ tr('此格式将导出 {0} / {1} 个项目。', { 0: count, 1: total }) }} {{ tr('不含回收站、附件文件与连接配置。') }}</p>
        <p v-else class="transfer-scope">{{ tr('条目导出不含回收站、附件文件与连接配置。请使用加密备份恢复扩展数据。') }}</p>
        <template v-if="canExport && destinationFormat === 'zip'">
          <label class="transfer-select">
            <span>{{ tr('ZIP 加密格式') }}</span>
            <span class="transfer-select-shell">
              <select v-model="backupEncryptionFormat" data-transfer-encryption-format><option value="v1">V1 · 100k</option><option value="v2">V2 · 600k</option></select>
              <EditorIcon class="transfer-select-chevron" name="ui-chevron-down" />
            </span>
          </label>
          <p class="supporting" data-transfer-encryption-summary>{{ tr(backupEncryptionFormat === 'v2' ? '增强 V2（600,000 次）' : '兼容 V1（100,000 次）') }}</p>
          <p v-if="backupEncryptionFormat === 'v2'" class="supporting">{{ tr('增强 V2 需要支持此格式的接收端；旧备份保持不变。') }}</p>
        </template>
        <template v-if="canExport && protectedFile"><SettingsPasswordField v-model="exportPassword" :label="tr(exportPasswordLabel)" autocomplete="new-password" /><SettingsPasswordField v-if="exportPassword" v-model="exportConfirmation" :label="tr('确认文件密码')" autocomplete="new-password" /></template>
        <p v-if="canExport && plaintextExport" class="settings-safety-note transfer-advisory"><m3e-icon name="warning" aria-hidden="true" /><span>{{ tr('明文文件包含密码等敏感信息，请保存到可信位置。') }}<template v-if="destinationFormat === 'csv'"> {{ tr('CSV 保留原始字段值，请勿在电子表格中执行公式。') }}</template></span></p>
        <m3e-button variant="filled" :disabled="busy || authenticating || !canExport" @click="startExport"><m3e-icon slot="icon" name="fingerprint" aria-hidden="true" />{{ operation === 'export' ? tr('正在导出…') : tr('验证身份并导出') }}</m3e-button>
      </fieldset>
    </section>
    <p v-if="error" class="form-error transfer-error-banner" role="alert"><m3e-icon name="error" aria-hidden="true" /><span>{{ error }}</span></p>
    <p v-if="status" class="transfer-status" role="status"><m3e-icon name="check_circle" aria-hidden="true" /><span>{{ status }}</span></p>
    <div class="transfer-backup-links">
      <button type="button" class="transfer-backup" @click="emit('mdbx')"><M3eIconBadge tone="primary" size="40px" icon-size="20px" aria-hidden="true"><m3e-icon name="database" aria-hidden="true" /></M3eIconBadge><span class="transfer-backup-copy"><strong>{{ tr('打开 MDBX 密码库') }}</strong><small>{{ tr('导入独立 MDBX 或完整备份 ZIP，作为新的密码源。原始文件不会被修改。') }}</small></span><m3e-icon class="transfer-chevron" name="chevron_right" aria-hidden="true" /></button>
      <button type="button" class="transfer-backup" @click="emit('backup')"><M3eIconBadge tone="tertiary" size="40px" icon-size="20px" aria-hidden="true"><m3e-icon name="encrypted" aria-hidden="true" /></M3eIconBadge><span class="transfer-backup-copy"><strong>{{ tr('加密备份与恢复') }}</strong><small>{{ tr('恢复插件状态（条目与密码源配置）。独立 MDBX 数据库需要单独的 MDBX 备份。') }}</small></span><m3e-icon class="transfer-chevron" name="chevron_right" aria-hidden="true" /></button>
    </div>
    <AuthenticatedExportDialog v-if="authenticating && selectedFormat" format="plaintext" :mode="mode" :hello-available="helloAvailable" :count="count" :title="tr('验证身份并导出')" :description="tr('此格式将导出 {0} / {1} 个项目。', { 0: count, 1: total }) + ' ' + tr(selectedFormat.hint)" @close="closeAuthentication" @exported="finishExport" />
  </div>
</template>

<style scoped>
.skip-passkeys { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.skip-passkeys input { width: 18px; height: 18px; flex: none; accent-color: var(--md-sys-color-primary); }
.transfer-settings { display: grid; gap: 14px; min-width: 0; }
.transfer-section {
  display: grid;
  gap: 14px;
  min-width: 0;
  padding: 20px 22px;
  border-radius: 24px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
}
.transfer-heading { display: flex; gap: 12px; align-items: center; min-width: 0; }
.transfer-heading > div { min-width: 0; display: grid; gap: 2px; }
.transfer-heading h2 { margin: 0; font-size: 1rem; font-weight: 600; letter-spacing: -0.015em; }
.transfer-heading p { margin: 0; color: var(--md-sys-color-on-surface-variant); line-height: 1.45; font-size: .82rem; }
.transfer-fields {
  border: 0;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 12px;
  min-width: 0;
  background: transparent;
}
.transfer-fields > m3e-button { justify-self: start; }
.transfer-read-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.transfer-incompatibility { display: grid; gap: 8px; min-width: 0; }
.transfer-incompatibility > m3e-button { justify-self: start; max-width: 100%; }
.transfer-file-picker {
  justify-self: start;
  justify-content: flex-start;
  min-height: 44px;
  max-width: 100%;
  padding: 8px 16px;
  border-radius: 16px;
  font-size: .875rem;
  transition:
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    border-radius 220ms cubic-bezier(0.32, 0.72, 0, 1);
}
.transfer-file-picker m3e-icon {
  --m3e-icon-size: 20px;
  flex: 0 0 auto;
}
.transfer-file-picker.is-selected {
  background: var(--md-sys-color-primary-container, var(--app-selected));
  color: var(--md-sys-color-on-primary-container, var(--app-text));
  border-radius: 14px;
}
.transfer-file-picker:hover:not(:has(input:disabled)) {
  background: color-mix(in srgb, var(--md-sys-color-on-secondary-container, currentColor) 8%, var(--md-sys-color-secondary-container, var(--app-selected)));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
}
.transfer-file-picker.is-selected:hover:not(:has(input:disabled)) {
  background: color-mix(in srgb, var(--md-sys-color-on-primary-container, currentColor) 8%, var(--md-sys-color-primary-container, var(--app-selected)));
  color: var(--md-sys-color-on-primary-container, var(--app-text));
}
.transfer-file-picker:focus-within {
  outline: 2px solid var(--md-sys-color-primary);
  outline-offset: 2px;
}
.transfer-file-picker:has(input:disabled) {
  opacity: .56;
  cursor: not-allowed;
}
.transfer-file-picker > span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.transfer-select {
  display: grid;
  gap: 5px;
  font-size: .8125rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant);
  min-width: 0;
}
.transfer-select > span:first-child { padding-inline: 2px; }
.transfer-select:has(select:disabled) > span:first-child { opacity: .62; }
.transfer-select-shell {
  position: relative;
  display: block;
  min-width: 0;
}
.transfer-select select {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  min-height: 46px;
  padding: 9px 40px 9px 14px;
  border: 2px solid transparent;
  border-radius: 16px;
  font: inherit;
  font-size: .9rem;
  font-weight: 400;
  background: var(--md-sys-color-surface-container-highest, var(--app-surface-high));
  color: var(--md-sys-color-on-surface);
  cursor: pointer;
  transition:
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    border-color 160ms ease;
}
.transfer-select select:hover:not(:disabled) {
  background: color-mix(in srgb, var(--md-sys-color-on-surface) 7%, var(--md-sys-color-surface-container-highest, var(--app-surface-high)));
}
.transfer-select select:focus-visible {
  border-color: var(--md-sys-color-primary);
  outline: none;
}
.transfer-select select:disabled {
  opacity: .56;
  cursor: not-allowed;
}
.transfer-select-chevron {
  position: absolute;
  inset-inline-end: 12px;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
  color: var(--md-sys-color-on-surface-variant);
  --editor-icon-size: 18px;
}
.supporting { margin: 0; font-size: .8rem; line-height: 1.45; color: var(--md-sys-color-on-surface-variant); }
.transfer-scope {
  margin: 0;
  padding: 0;
  font-size: .82rem;
  line-height: 1.5;
  color: var(--md-sys-color-on-surface-variant);
}
.transfer-scope.is-active {
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container, var(--app-surface-low));
  color: var(--md-sys-color-on-surface);
}
.transfer-error-banner {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  margin: 0;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
  font-size: .82rem;
  line-height: 1.45;
  font-weight: 500;
}
.transfer-error-banner m3e-icon { --m3e-icon-size: 18px; margin-top: 1px; flex: 0 0 auto; }
.transfer-advisory {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  margin: 0;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
  font-size: .82rem;
  line-height: 1.45;
}
.transfer-advisory m3e-icon { --m3e-icon-size: 18px; margin-top: 1px; color: inherit; flex: 0 0 auto; }
.transfer-preview {
  display: grid;
  gap: 8px;
  border-radius: 20px;
  padding: 16px 18px;
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
}
.transfer-preview strong { font-size: .95rem; font-weight: 600; }
.transfer-preview p { font-size: .82rem; line-height: 1.45; margin: 0; }
.transfer-preview > m3e-button { justify-self: start; margin-top: 4px; }
.format-guide-disclosure {
  border: 0;
  background: transparent;
  --m3e-expansion-panel-container-color: transparent;
  --m3e-expansion-panel-shape: 16px;
  --m3e-expansion-panel-open-shape: 18px;
  --m3e-expansion-header-collapsed-height: auto;
  --m3e-expansion-header-expanded-height: auto;
  --m3e-expansion-header-padding-left: 8px;
  --m3e-expansion-header-padding-right: 12px;
  --m3e-expansion-panel-content-padding: 4px 0 4px;
}
.format-guide-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: .84rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant);
}
.format-guide-header m3e-icon { --m3e-icon-size: 18px; flex: 0 0 auto; }
.format-guide { display: grid; gap: 3px; }
.format-guide > div {
  display: flex;
  gap: 10px;
  padding: 10px 14px;
  align-items: flex-start;
  border-radius: 6px;
  background: var(--md-sys-color-surface-container, var(--app-surface-low));
}
.format-guide > div:first-child { border-start-start-radius: 16px; border-start-end-radius: 16px; }
.format-guide > div:last-child { border-end-start-radius: 16px; border-end-end-radius: 16px; }
.format-guide > div > m3e-icon { color: var(--md-sys-color-primary); flex: 0 0 auto; --m3e-icon-size: 18px; margin-top: 2px; }
.format-guide span, .transfer-backup-copy { display: grid; gap: 2px; min-width: 0; flex: 1; }
.format-guide strong { font-size: .84rem; font-weight: 600; }
small { color: var(--md-sys-color-on-surface-variant); line-height: 1.4; font-size: .78rem; }
.transfer-status {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  max-width: 100%;
  padding: 12px 16px;
  border-radius: 16px;
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-size: .84rem;
  line-height: 1.45;
  font-weight: 500;
  margin: 0;
}
.transfer-status m3e-icon { --m3e-icon-size: 18px; margin-top: 1px; flex: 0 0 auto; }
.transfer-backup-links {
  display: grid;
  gap: 3px;
}
.transfer-backup {
  display: flex;
  gap: 14px;
  padding: 12px 16px;
  min-height: 64px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  align-items: center;
  border: 0;
  border-radius: 6px;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition:
    background-color 160ms cubic-bezier(0.2, 0.7, 0.2, 1),
    border-radius 220ms cubic-bezier(0.32, 0.72, 0, 1);
}
.transfer-backup:first-child { border-start-start-radius: 24px; border-start-end-radius: 24px; }
.transfer-backup:last-child { border-end-start-radius: 24px; border-end-end-radius: 24px; }
.transfer-backup:is(:hover, :focus-visible) {
  background: var(--md-sys-color-surface-container-high);
  border-radius: 16px;
}
.transfer-backup:active {
  background: var(--md-sys-color-secondary-container);
  border-radius: 14px;
}
.transfer-backup-copy strong { font-size: .92rem; font-weight: 600; }
.transfer-chevron {
  --m3e-icon-size: 22px;
  flex: 0 0 auto;
  color: var(--md-sys-color-on-surface-variant);
  transition: transform 220ms cubic-bezier(0.32, 0.72, 0, 1), color 160ms cubic-bezier(0.2, 0.7, 0.2, 1);
}
.transfer-backup:is(:hover, :focus-visible) .transfer-chevron { transform: translateX(3px); color: var(--md-sys-color-primary); }
.transfer-backup:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; }
@media (max-width: 480px) {
  .transfer-settings { gap: 12px; }
  .transfer-section { padding: 14px 16px; }
  .transfer-file-picker { width: 100%; justify-self: stretch; }
  .transfer-fields > m3e-button { width: 100%; }
  .transfer-read-actions > m3e-button { flex: 1 0 auto; }
  .transfer-backup { padding: 12px 14px; gap: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .transfer-file-picker, .transfer-select select, .transfer-backup, .transfer-chevron { transition: none; transform: none; }
  .transfer-backup:is(:hover, :focus-visible) .transfer-chevron { transform: none; }
}
@media (forced-colors: active) {
  .transfer-section,
  .transfer-file-picker,
  .transfer-preview,
  .transfer-scope.is-active,
  .transfer-advisory,
  .transfer-error-banner,
  .transfer-status,
  .transfer-backup {
    border: 1px solid CanvasText;
  }
  .transfer-select select {
    border-color: CanvasText;
  }
  .transfer-select select:focus-visible {
    border-color: Highlight;
  }
  .transfer-select select:disabled,
  .transfer-file-picker:has(input:disabled) {
    border-color: GrayText;
  }
  .transfer-file-picker:focus-within,
  .transfer-backup:focus-visible {
    outline-color: Highlight;
  }
}
</style>
