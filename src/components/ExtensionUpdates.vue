<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { tr } from '../i18n';
import { RELEASE_CODENAME, runtimeInfo } from '../runtime/version';
import { checkGitHubUpdate, GITHUB_RELEASES_URL, GitHubUpdateError, type GitHubUpdateResult, type UpdateFailure } from '../runtime/github-update';
import M3eIconBadge from './M3eIconBadge.vue';
import { isFirefoxExtension } from '../runtime/browser-platform';

const busy = ref(false), failure = ref<UpdateFailure>();
const result = shallowRef<GitHubUpdateResult>();
const extensionId = typeof chrome !== 'undefined' ? chrome.runtime?.id : '';
const firefox = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.getURL) && isFirefoxExtension();
const actionError = ref('');
// A newer development build may share the current stable version number. Offer
// a download only for a strictly newer release, avoiding an accidental downgrade.
const downloadUrl = computed(() => result.value?.kind === 'available' ? result.value.downloadUrl : undefined);
let request: AbortController | undefined;
const status = computed(() => {
  if (busy.value) return tr('正在检查 GitHub 更新…');
  if (failure.value === 'rate-limit') return tr('GitHub 请求过于频繁，请稍后重试。');
  if (failure.value === 'timeout') return tr('检查更新超时，请稍后重试。');
  if (failure.value === 'invalid') return tr('无法识别 GitHub 发布信息，请打开发布页查看。');
  if (failure.value) return tr('无法连接 GitHub，请检查网络后重试。');
  if (result.value?.kind === 'available') return tr('发现新版本 {0}', { 0: result.value.version });
  if (result.value?.kind === 'current') return tr('未发现更新（GitHub 最新发布 {0}）。', { 0: result.value.version });
  if (result.value?.kind === 'none') return tr('GitHub 暂无正式发布版本。');
  return tr('点击检查 GitHub 正式发布');
});
async function check() {
  if (busy.value) return;
  const current = request = new AbortController();
  busy.value = true; failure.value = undefined; result.value = undefined;
  try {
    const response = await checkGitHubUpdate(runtimeInfo.version, current.signal);
    if (!current.signal.aborted) result.value = response;
  } catch (error) {
    if (!current.signal.aborted) failure.value = error instanceof GitHubUpdateError ? error.code : 'network';
  } finally { if (!current.signal.aborted) busy.value = false; }
}
onBeforeUnmount(() => request?.abort());
async function openExtensions() {
  actionError.value = '';
  try { await chrome.tabs.create({ url: firefox ? 'about:addons' : `chrome://extensions/?id=${extensionId}` }); }
  catch { actionError.value = tr('无法打开扩展管理页，请从浏览器菜单打开扩展。'); }
}
function reload() {
  if (!window.confirm(tr('重新加载会关闭所有 Monica 页面，未保存的编辑会丢失。确认已完成原目录覆盖并保存编辑后继续？'))) return;
  actionError.value = '';
  try { chrome.runtime.reload(); }
  catch { actionError.value = tr('未能重新加载扩展，请打开扩展管理页重试。'); }
}
</script>

<template>
  <section class="settings-content extension-updates" :aria-label="tr('Monica 浏览器扩展')" data-extension-updates>
    <div class="update-version">
      <M3eIconBadge tone="primary" size="38px" icon-size="20px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon name="extension" aria-hidden="true" />
      </M3eIconBadge>
      <div>
        <strong>{{ tr('当前版本 {0}', {0: runtimeInfo.version}) }} · {{ RELEASE_CODENAME }}</strong>
        <small>{{ tr('构建标识：{0}', {0: runtimeInfo.buildId}) }}</small>
        <small v-if="extensionId">{{ tr('扩展 ID：{0}', {0: extensionId}) }}</small>
      </div>
    </div>

    <div class="update-status" :class="{'update-available': result?.kind === 'available', 'update-failed': failure}" role="status" aria-live="polite" aria-atomic="true" :aria-busy="busy">
      <m3e-icon :name="result?.kind === 'available' ? 'download' : failure ? 'error' : 'info'" aria-hidden="true" />
      <p>{{ status }}</p>
    </div>

    <div class="update-actions">
      <m3e-button variant="filled" :disabled="busy" @click="check">{{ busy ? tr('正在检查…') : tr('检查更新') }}</m3e-button>
      <a v-if="downloadUrl && !firefox" :href="downloadUrl" target="_blank" rel="noopener noreferrer" data-update-download>{{ tr('下载扩展 ZIP') }}<m3e-icon name="download" aria-hidden="true" /></a>
      <a :href="result?.kind === 'available' ? result.url : GITHUB_RELEASES_URL" target="_blank" rel="noopener noreferrer">{{ result?.kind === 'available' ? tr('查看新版本') : tr('打开 GitHub 发布页') }}<m3e-icon name="open_in_new" aria-hidden="true" /></a>
    </div>

    <section v-if="!firefox" class="update-unpacked" aria-labelledby="unpacked-update-title">
      <div class="update-unpacked-head">
        <h3 id="unpacked-update-title">{{ tr('更新已解压的扩展') }}</h3>
        <div class="update-actions">
          <m3e-button variant="tonal" @click="openExtensions">{{ tr('打开扩展管理页') }}</m3e-button>
          <m3e-button variant="outlined" @click="reload">{{ tr('已覆盖，重新加载扩展') }}</m3e-button>
        </div>
      </div>
      <p v-if="actionError" role="alert" class="form-error">{{ actionError }}</p>
      <m3e-expansion-panel class="update-disclosure">
        <span slot="header" class="update-disclosure-header">
          <m3e-icon name="info" aria-hidden="true" />
          <span>{{ tr('手动更新步骤') }}</span>
        </span>
        <div class="update-guide">
          <p class="supporting">{{ tr('仅在点击时检查正式发布版本，不会上传密码库内容。更新需从 GitHub 下载后手动安装。') }}</p>
          <ol>
            <li>{{ tr('把新版 ZIP 解压到临时目录，找到包含 manifest.json 的文件夹。') }}</li>
            <li>{{ tr('完整覆盖浏览器当前加载的原目录。不要卸载扩展，也不要清除浏览器数据。') }}</li>
            <li>{{ tr('保存编辑后重新加载扩展，再用原 Monica 主密码解锁。重新加载不等于退出 Bitwarden。') }}</li>
          </ol>
          <p class="supporting">{{ tr('如果覆盖后仍显示旧版，请确认没有多套一层文件夹，并核对扩展 ID 和当前构建标识。') }}</p>
        </div>
      </m3e-expansion-panel>
    </section>
    <p v-else class="supporting">{{ tr('仅在点击时检查正式发布版本，不会上传密码库内容。更新需从 GitHub 下载后手动安装。') }}</p>
  </section>
</template>

<style scoped>
.extension-updates { min-width: 0; grid-template-columns: minmax(0, 1fr); overflow-wrap: anywhere; }
.update-version { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
.update-version > div { min-width: 0; display: grid; gap: 3px; }
.update-version strong { font-size: .98rem; font-weight: 600; }
.update-version small { font-size: .8rem; color: var(--md-sys-color-on-surface-variant); overflow-wrap: anywhere; }
.update-status {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-low);
}
.update-status > m3e-icon { flex: 0 0 20px; --m3e-icon-size: 20px; color: var(--md-sys-color-primary); }
.update-status p { margin: 0; font-size: .875rem; line-height: 1.45; overflow-wrap: anywhere; }
.extension-updates .update-status.update-available { background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
.update-failed > m3e-icon { color: var(--md-sys-color-error); }
.update-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; min-width: 0; }
.update-actions m3e-button { min-width: 0; max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
.update-actions a { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; max-width: 100%; color: var(--md-sys-color-primary); font-size: .875rem; text-underline-offset: 4px; overflow-wrap: anywhere; }
.update-actions a m3e-icon { flex-shrink: 0; --m3e-icon-size: 18px; }
.update-actions a:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: 4px; border-radius: 4px; }
.update-unpacked {
  display: grid;
  gap: 10px;
  padding-top: 14px;
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant) 55%, transparent);
  min-width: 0;
}
.update-unpacked-head { display: grid; gap: 10px; }
.update-unpacked h3 { margin: 0; font-size: .92rem; font-weight: 600; color: var(--md-sys-color-on-surface-variant); }
.update-disclosure {
  background: transparent;
  --m3e-expansion-panel-container-color: transparent;
  --m3e-expansion-panel-shape: 12px;
  --m3e-expansion-panel-open-shape: 12px;
  --m3e-expansion-panel-header-padding: 6px 4px;
  --m3e-expansion-panel-content-padding: 4px 4px 8px;
}
.update-disclosure-header {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: .84rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant);
}
.update-disclosure-header m3e-icon { --m3e-icon-size: 18px; flex: 0 0 auto; }
.update-guide { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; min-width: 0; overflow-wrap: anywhere; font-size: .84rem; }
.update-guide > * { min-width: 0; }
.update-guide p, .update-guide ol { margin: 0; }
.update-guide ol { padding-inline-start: 20px; display: grid; gap: 8px; line-height: 1.55; color: var(--md-sys-color-on-surface-variant); }
.update-guide li { padding-inline-start: 4px; overflow-wrap: anywhere; }
@media (max-width: 480px) { .update-actions { align-items: stretch; flex-direction: column; } }
</style>
