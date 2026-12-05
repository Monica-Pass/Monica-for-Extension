<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { tr } from "../i18n";
import type { ProviderAccount } from "../core/model";
import type { OneDriveItem } from "../providers/onedrive/onedrive-graph-client";
import type { OneDriveBrowserPage, OneDriveLoginSummary } from "../providers/onedrive/onedrive-session";
import type { KeePassOneDriveConnectResult } from "../background/onedrive-keepass-connection";
import { vaultClient } from "../runtime/client";
import { bytesToBase64 } from "../security/encoding";
import { MONICA_ONEDRIVE_CLIENT_ID } from "../providers/onedrive/onedrive-auth";
import M3eIconBadge from "./M3eIconBadge.vue";

const props = defineProps<{ provider?: ProviderAccount }>();
const emit = defineEmits<{ close: []; connected: [result: KeePassOneDriveConnectResult]; changed: [] }>();
const name = ref(props.provider?.name || "KeePass OneDrive");
const password = ref("");
const keyFile = ref<File>();
const revealPassword = ref(false);
const nameEdited = ref(Boolean(props.provider));
const defaultTarget = ref(props.provider?.isDefaultSaveTarget || false);
const clientId = ref(String(props.provider?.config.oneDriveClientId || MONICA_ONEDRIVE_CLIENT_ID));
const login = ref<OneDriveLoginSummary>();
const page = ref<OneDriveBrowserPage>();
const selected = ref<OneDriveItem | undefined>(props.provider ? {
  driveId: String(props.provider.config.oneDriveDriveId), itemId: String(props.provider.config.oneDriveItemId),
  name: String(props.provider.config.fileName || props.provider.name), kind: "file", size: 0
} : undefined);
const folders = ref<Array<{ id: string; name: string }>>([]);
const query = ref("");
const busy = ref<"" | "login" | "browse" | "connect">("");
const error = ref("");
const loginHandle = ref("");
let generation = 0;
const items = computed(() => (page.value?.items || []).filter(item => item.name.toLocaleLowerCase().includes(query.value.toLocaleLowerCase())));
const accountLabel = computed(() => login.value?.profile.username || login.value?.profile.displayName || props.provider?.config.oneDriveUsername || props.provider?.config.oneDriveDisplayName || "");
/** The picked file decides the kind: .mdbx connects an MDBX2 vault, everything selectable otherwise is KDBX. */
const selectedKind = computed<"keepass" | "mdbx2" | undefined>(() => {
  if (!selected.value) return undefined;
  return selected.value.name.toLowerCase().endsWith(".mdbx") ? "mdbx2" : "keepass";
});
const selectedPath = computed(() => selected.value ? [...folders.value.map(folder => folder.name), selected.value.name].join("/") : "");
const canConnect = computed(() => !busy.value && !!selected.value && (!!login.value || (!!props.provider && selectedKind.value === "keepass")));
const redirectUri = typeof chrome !== "undefined" && chrome.identity ? chrome.identity.getRedirectURL("onedrive") : "";

function invalidateLogin() {
  generation++;
  const handle = loginHandle.value;
  loginHandle.value = "";
  if (handle) void vaultClient.cancelOneDriveLogin(handle).catch(() => undefined);
}
function close() {
  if (busy.value === "connect") return;
  invalidateLogin(); password.value = ""; keyFile.value = undefined;
  emit("close");
}
onBeforeUnmount(() => { invalidateLogin(); password.value = ""; keyFile.value = undefined; });

async function signIn() {
  if (busy.value) return;
  invalidateLogin();
  login.value = undefined; page.value = undefined; folders.value = []; query.value = "";
  if (!props.provider) selected.value = undefined;
  const revision = generation;
  const handle = crypto.randomUUID(); loginHandle.value = handle;
  busy.value = "login"; error.value = "";
  try {
    const result = await vaultClient.loginOneDrive(handle, clientId.value);
    if (revision !== generation) return;
    login.value = result;
    if (!props.provider) await browse([]);
  } catch (cause) {
    if (revision === generation) error.value = cause instanceof Error ? cause.message : tr("OneDrive 登录未完成，请重试。");
  } finally { if (revision === generation) busy.value = ""; }
}

async function browse(path: Array<{ id: string; name: string }>) {
  if (!login.value) return;
  const revision = generation;
  busy.value = "browse"; error.value = "";
  try {
    const result = await vaultClient.browseOneDrive({ loginId: login.value.loginId, parentId: path[path.length - 1]?.id, extensions: [".kdbx", ".mdbx"] });
    if (revision !== generation) return;
    page.value = result; folders.value = path; query.value = "";
  } catch (cause) {
    if (revision === generation) error.value = cause instanceof Error ? cause.message : tr("无法读取 OneDrive 文件，请重试。");
  } finally { if (revision === generation) busy.value = ""; }
}

function choose(item: OneDriveItem) {
  if (busy.value) return;
  if (item.kind === "folder") void browse([...folders.value, { id: item.itemId, name: item.name }]);
  else {
    selected.value = item;
    if (!nameEdited.value) name.value = item.name.replace(/\.(?:kdbx|mdbx)$/i, "") || (item.name.toLowerCase().endsWith(".mdbx") ? "MDBX2 OneDrive" : "KeePass OneDrive");
  }
}

async function connect() {
  if (!canConnect.value) return;
  const revision = generation;
  busy.value = "connect"; error.value = "";
  try {
    if (selectedKind.value === "mdbx2") {
      await connectMdbx2(revision);
    } else {
      await connectKeePass(revision);
    }
  } catch (cause) {
    if (revision === generation) error.value = cause instanceof Error ? cause.message : tr("无法连接数据库，请重试。");
  } finally { if (revision === generation) busy.value = ""; }
}

async function connectKeePass(revision: number): Promise<void> {
  let encodedKey: string | undefined;
  try {
    if (keyFile.value) {
      if (keyFile.value.size > 16 * 1024 * 1024) throw new Error(tr("密钥文件过大，请选择小于 16 MB 的文件。"));
      const bytes = new Uint8Array(await keyFile.value.arrayBuffer());
      try { encodedKey = bytesToBase64(bytes); } finally { bytes.fill(0); }
    }
    if (revision !== generation) return;
    const result = await vaultClient.openKeePassOneDrive({ providerId: props.provider?.id, loginId: login.value?.loginId,
      driveId: selected.value!.driveId, itemId: selected.value!.itemId, name: name.value,
      databasePassword: password.value, keyFile: encodedKey, isDefaultSaveTarget: defaultTarget.value });
    if (revision !== generation) return;
    loginHandle.value = "";
    password.value = ""; keyFile.value = undefined;
    emit("connected", result); emit("close");
  } finally {
    // eslint-disable-next-line no-useless-assignment -- deliberate wipe of the key-file bytes to shorten memory retention
    encodedKey = undefined;
  }
}

/** Downloads the portable bootstrap, imports it as the local working copy, then binds OneDrive sync. */
async function connectMdbx2(revision: number): Promise<void> {
  const loginId = login.value?.loginId;
  if (!loginId) throw new Error(tr("请先登录 OneDrive。"));
  const remotePath = selectedPath.value;
  const finished = await vaultClient.downloadMdbx2Bootstrap({ transport: "onedrive", driveId: selected.value!.driveId, remotePath, loginId });
  try {
    if (revision !== generation) return;
    const opened = await vaultClient.openMdbx2Vault({ name: name.value, source: { kind: "file", handle: finished.fileHandle },
      credential: { method: "password", password: password.value }, isDefaultSaveTarget: defaultTarget.value });
    await vaultClient.saveMdbx2OneDrive(opened.account.id, name.value, { remotePath, loginId }, defaultTarget.value);
    await vaultClient.registerMdbx2Bootstrap(opened.account.id);
    await vaultClient.syncProvider(opened.account.id);
    if (revision !== generation) return;
    loginHandle.value = "";
    password.value = "";
    emit("changed"); emit("close");
  } catch (cause) {
    // The staged import is consumed by a successful open; otherwise release it.
    await vaultClient.releaseMdbx2File(finished.fileHandle).catch(() => undefined);
    throw cause;
  }
}
</script>

<template>
  <div class="modal-backdrop" role="presentation" @mousedown.self="close">
    <section class="editor-dialog provider-dialog onedrive-dialog" role="dialog" aria-modal="true" aria-labelledby="onedrive-title">
      <header class="onedrive-header">
        <div class="onedrive-heading">
          <M3eIconBadge tone="tertiary" size="44px" icon-size="22px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon name="cloud" />
          </M3eIconBadge>
          <div class="dialog-header-body">
            <h2 id="onedrive-title">{{ provider ? tr('管理 OneDrive 数据库') : tr('连接 OneDrive 数据库') }}</h2>
            <p>{{ tr('登录 Microsoft 账号，选择与 Android 共用的 KDBX 或 MDBX 文件。') }}</p>
          </div>
        </div>
        <m3e-icon-button data-dialog-close :aria-label="tr('关闭 OneDrive 设置')" :disabled="busy === 'connect'" @click="close">
          <m3e-icon name="close" />
        </m3e-icon-button>
      </header>
      <form class="onedrive-form" @submit.prevent="connect">
        <section class="onedrive-account" :aria-label="tr('Microsoft 账号')">
          <M3eIconBadge tone="secondary" size="42px" icon-size="22px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon name="cloud" />
          </M3eIconBadge>
          <div class="account-copy">
            <strong>{{ accountLabel || tr('尚未登录') }}</strong>
            <p>{{ login ? tr('已登录，选择数据库后保存连接。') : provider ? tr('重新登录会保留本机未同步的修改。') : tr('连接后可自动同步密码、Passkey 和附件。') }}</p>
          </div>
          <m3e-button class="account-action" variant="filled" type="button" :disabled="Boolean(busy)" @click="signIn">{{ busy === 'login' ? tr('正在登录…') : provider ? tr('重新登录') : login ? tr('切换账号') : tr('登录 Microsoft') }}</m3e-button>
        </section>

        <section v-if="login && !provider" class="onedrive-browser" :aria-label="tr('选择 OneDrive 数据库')" :aria-busy="busy === 'browse'">
          <div class="onedrive-path">
            <m3e-icon-button :aria-label="tr('上一级文件夹')" :disabled="Boolean(busy) || !folders.length" @click="browse(folders.slice(0, -1))"><m3e-icon name="arrow_back" /></m3e-icon-button>
            <strong>{{ folders[folders.length - 1]?.name || tr('我的文件') }}</strong>
            <m3e-icon-button :aria-label="tr('刷新文件列表')" :disabled="Boolean(busy)" @click="browse(folders)"><m3e-icon name="refresh" /></m3e-icon-button>
          </div>
          <m3e-form-field v-field-label variant="filled" hide-subscript="always">
            <label slot="label">{{ tr('搜索当前文件夹') }}</label>
            <m3e-icon slot="leading-icon" name="search" />
            <input v-model="query" type="search" :disabled="Boolean(busy)" />
          </m3e-form-field>
          <p v-if="busy === 'browse'" class="onedrive-loading" role="status">{{ tr('正在读取文件…') }}</p>
          <div v-else class="onedrive-files" role="group" :aria-label="tr('文件夹与 KDBX/MDBX 文件')">
            <button v-for="item in items" :key="item.itemId" class="onedrive-file" type="button" :disabled="Boolean(busy)" :aria-pressed="item.kind === 'file' ? selected?.itemId === item.itemId : undefined" @click="choose(item)">
              <span class="onedrive-file-icon" :class="item.kind === 'folder' ? 'is-folder' : 'is-file'" aria-hidden="true">
                <m3e-icon :name="item.kind === 'folder' ? 'folder' : item.name.toLowerCase().endsWith('.mdbx') ? 'database' : 'key'" />
              </span>
              <span class="onedrive-file-name">{{ item.name }}</span>
              <m3e-icon class="onedrive-file-trailing" :name="item.kind === 'folder' ? 'chevron_right' : selected?.itemId === item.itemId ? 'check_circle' : 'radio_button_unchecked'" aria-hidden="true" />
            </button>
            <p v-if="!items.length" class="onedrive-empty">{{ query ? tr('没有匹配的文件。') : tr('此文件夹中没有可选择的 KDBX 或 MDBX 文件或文件夹。') }}</p>
          </div>
        </section>

        <div v-if="selected" class="onedrive-selection" role="status">
          <M3eIconBadge :tone="selectedKind === 'mdbx2' ? 'primary' : 'tertiary'" size="40px" icon-size="20px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon :name="selectedKind === 'mdbx2' ? 'database' : 'encrypted'" />
          </M3eIconBadge>
          <div class="selection-copy">
            <strong>{{ tr('已选数据库') }}</strong>
            <p>{{ selectedKind === 'mdbx2' ? selectedPath : selected.name }}</p>
          </div>
        </div>
        <section v-if="selected" class="onedrive-config-card">
          <m3e-form-field v-field-label variant="filled" hide-subscript="always">
            <label slot="label">{{ tr('密码源名称') }}</label>
            <input v-model="name" :disabled="Boolean(busy)" maxlength="256" @input="nameEdited = true" />
          </m3e-form-field>
          <template v-if="selectedKind === 'keepass'">
            <m3e-form-field v-field-label variant="filled" hide-subscript="never">
              <label slot="label">{{ tr('数据库密码（可留空）') }}</label>
              <input v-model="password" :disabled="Boolean(busy)" :type="revealPassword ? 'text' : 'password'" autocomplete="current-password" :placeholder="provider?.config.databaseCredentialStored ? tr('已加密保存；留空保持不变') : ''" />
              <m3e-button slot="suffix" variant="text" type="button" @click="revealPassword = !revealPassword">{{ revealPassword ? tr('隐藏') : tr('显示') }}</m3e-button>
              <small slot="hint">{{ tr('使用这个 KDBX 文件的密码。登录凭据和数据库密码会加密保存。') }}</small>
            </m3e-form-field>
            <label class="onedrive-keyfile">
              <span class="onedrive-keyfile-label">{{ tr('密钥文件（可选）') }}</span>
              <input type="file" :disabled="Boolean(busy)" @change="keyFile = ($event.target as HTMLInputElement).files?.[0]" />
              <small v-if="provider?.config.keyFileConfigured">{{ tr('已加密保存；选择新文件可替换') }}</small>
            </label>
          </template>
          <m3e-form-field v-else v-field-label variant="filled" hide-subscript="never">
            <label slot="label">{{ tr('保险库密码（可留空）') }}</label>
            <input v-model="password" :disabled="Boolean(busy)" :type="revealPassword ? 'text' : 'password'" autocomplete="current-password" />
            <m3e-button slot="suffix" variant="text" type="button" @click="revealPassword = !revealPassword">{{ revealPassword ? tr('隐藏') : tr('显示') }}</m3e-button>
            <small slot="hint">{{ tr('密码只用于解锁导入后的本机副本，不会上传到 OneDrive。') }}</small>
          </m3e-form-field>
          <label class="onedrive-default">
            <input v-model="defaultTarget" type="checkbox" :disabled="Boolean(busy)" />
            <span>{{ tr('设为默认保存位置') }}</span>
          </label>
        </section>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <p v-if="selected && !login && !provider" class="onedrive-pending-hint" role="status">{{ tr('请先登录 Microsoft 账号，再连接所选文件。') }}</p>
        <details v-if="error" class="onedrive-help">
          <summary>{{ tr('OneDrive 登录设置') }}</summary>
          <p>{{ tr('若 Microsoft 提示重定向地址未注册，请由应用管理员将下方地址添加为 SPA 重定向地址。') }}</p>
          <code>{{ redirectUri }}</code>
          <m3e-form-field v-field-label variant="filled" hide-subscript="never">
            <label slot="label">{{ tr('Microsoft 应用 ID') }}</label>
            <input v-model="clientId" :disabled="Boolean(busy) || Boolean(provider)" />
            <small slot="hint">{{ tr('使用自己的应用注册时可在此填写公共应用 ID，无需客户端密钥。') }}</small>
          </m3e-form-field>
        </details>
        <footer>
          <m3e-button variant="text" type="button" :disabled="busy === 'connect'" @click="close">{{ tr('取消') }}</m3e-button>
          <m3e-button variant="filled" type="submit" :disabled="!canConnect">{{ busy === 'connect' ? (selectedKind === 'mdbx2' ? tr('正在下载并导入…') : tr('正在验证并解锁…')) : provider ? tr('保存并继续同步') : tr('连接并解锁') }}</m3e-button>
        </footer>
      </form>
    </section>
  </div>
</template>

<style scoped>
.onedrive-dialog { width: min(620px, 100%); }
.onedrive-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.onedrive-heading { display: flex; align-items: flex-start; gap: 14px; min-width: 0; flex: 1 1 auto; }
.dialog-header-body { min-width: 0; }
.dialog-header-body h2 { margin: 0; font-size: 1.25rem; line-height: 1.3; letter-spacing: -0.01em; }
.dialog-header-body p { margin: 4px 0 0; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: 0.84375rem; line-height: 1.45; }
.onedrive-form { display: grid; gap: 16px; min-width: 0; flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-right: 4px; }
.onedrive-account, .onedrive-selection { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 12px 14px; padding: 14px 16px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); border-radius: 20px; }
.onedrive-account { grid-template-columns: auto minmax(0, 1fr) auto; }
.account-copy, .selection-copy { min-width: 0; }
.account-action { justify-self: end; }
.onedrive-account strong, .onedrive-selection strong, .onedrive-selection p, .onedrive-path strong { overflow-wrap: anywhere; }
.onedrive-account p, .onedrive-selection p { margin: 3px 0 0; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: 0.84375rem; line-height: 1.4; }
.onedrive-browser { display: grid; gap: 10px; min-width: 0; padding: 14px; border-radius: 20px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); }
.onedrive-path { display: grid; grid-template-columns: 40px minmax(0, 1fr) 40px; align-items: center; gap: 6px; padding-inline: 2px; }
.onedrive-path strong { font-size: 0.90625rem; }
.onedrive-loading, .onedrive-empty { margin: 0; padding: 16px 14px; border-radius: 16px; background: var(--md-sys-color-surface-container, var(--app-surface)); color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: 0.84375rem; }
.onedrive-files { display: grid; gap: 3px; max-height: 260px; overflow: auto; border-radius: 18px; }
.onedrive-file { display: grid; grid-template-columns: 36px minmax(0, 1fr) 22px; align-items: center; gap: 12px; min-height: 52px; padding: 9px 14px; border: 0; border-radius: 6px; background: var(--md-sys-color-surface-container-lowest, var(--app-surface)); color: var(--md-sys-color-on-surface, var(--app-text)); text-align: start; font: inherit; cursor: pointer; transition: border-radius var(--m3e-spring-spatial, 240ms cubic-bezier(0.32, 0.72, 0, 1)), background-color var(--m3e-ease-effects, 160ms ease); }
.onedrive-file:first-child { border-start-start-radius: 18px; border-start-end-radius: 18px; }
.onedrive-file:last-child { border-end-start-radius: 18px; border-end-end-radius: 18px; }
.onedrive-file:hover:not(:disabled) { border-radius: 14px; background: var(--md-sys-color-surface-container-highest, var(--app-surface-high)); }
.onedrive-file-icon { width: 36px; height: 36px; border-radius: 999px; display: grid; place-items: center; --m3e-icon-size: 20px; }
.onedrive-file-icon.is-folder { background: var(--md-sys-color-surface-container-high, var(--app-surface-2)); color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.onedrive-file-icon.is-file { background: var(--md-sys-color-primary-container, var(--app-selected)); color: var(--md-sys-color-on-primary-container, var(--app-primary)); }
.onedrive-file-name { overflow-wrap: anywhere; font-size: 0.875rem; font-weight: 500; }
.onedrive-file-trailing { --m3e-icon-size: 20px; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.onedrive-file[aria-pressed="true"] { border-radius: 14px; background: var(--md-sys-color-secondary-container, var(--app-selected)); color: var(--md-sys-color-on-secondary-container, var(--app-text)); }
.onedrive-file[aria-pressed="true"] .onedrive-file-trailing { color: var(--md-sys-color-on-secondary-container, var(--app-primary)); }
.onedrive-file:focus-visible { outline: 3px solid var(--md-sys-color-primary); outline-offset: -3px; }
.onedrive-file:disabled { cursor: default; opacity: .6; }
.onedrive-config-card { display: grid; gap: 14px; min-width: 0; padding: 16px; border-radius: 20px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); }
.onedrive-keyfile { display: grid; gap: 6px; min-width: 0; }
.onedrive-keyfile-label { font-size: 0.8125rem; font-weight: 600; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.onedrive-keyfile small { color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: 0.78125rem; }
.onedrive-keyfile input { min-width: 0; width: 100%; font: inherit; font-size: 0.84375rem; color: var(--md-sys-color-on-surface, var(--app-text)); }
.onedrive-keyfile input::file-selector-button { min-height: 40px; border: 0; border-radius: 999px; padding: 6px 16px; margin-inline-end: 10px; font: inherit; font-weight: 600; background: var(--md-sys-color-secondary-container, var(--app-selected)); color: var(--md-sys-color-on-secondary-container, var(--app-primary)); cursor: pointer; }
.onedrive-default { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 8px 12px; border-radius: 14px; background: var(--md-sys-color-surface-container, var(--app-surface)); cursor: pointer; font-size: 0.875rem; }
.onedrive-default input { width: 20px; height: 20px; accent-color: var(--md-sys-color-primary); flex: 0 0 auto; }
.onedrive-help { min-width: 0; padding: 10px 14px; border-radius: 16px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: 0.84375rem; }
.onedrive-pending-hint { margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--md-sys-color-tertiary-container, var(--app-surface-2)); color: var(--md-sys-color-on-tertiary-container, var(--app-text)); font-size: 0.84375rem; }
.onedrive-help code { display: block; overflow-wrap: anywhere; margin-block: 10px; padding: 8px 10px; border-radius: 10px; background: var(--md-sys-color-surface-container, var(--app-surface)); font-size: 0.78125rem; }
.onedrive-help summary { cursor: pointer; min-height: 40px; display: flex; align-items: center; font-weight: 600; color: var(--md-sys-color-on-surface, var(--app-text)); }
.onedrive-form footer { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; position: sticky; bottom: 0; z-index: 1; padding: 12px 0 0; background: var(--md-sys-color-surface-container-high, var(--app-surface)); border-top: 1px solid var(--md-sys-color-outline-variant, var(--app-outline)); }
.onedrive-form m3e-form-field { min-width: 0; width: 100%; }
@media (max-width: 580px) {
  .onedrive-dialog { padding: 18px 14px; }
  .onedrive-account { grid-template-columns: auto minmax(0, 1fr); }
  .account-action { grid-column: 1 / -1; justify-self: start; }
  .onedrive-form m3e-button { --m3e-button-container-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .onedrive-file { transition: none; }
}
</style>
