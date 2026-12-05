<script setup lang="ts">
import { materialSelectTag, materialOptionTag } from "../lib/material-controls";
import { tr } from '../i18n';

import { computed, nextTick, onMounted, ref } from "vue";
import type { ProviderAccount, VaultItem } from "../core/model";
import type { BitwardenFolderMutationResult, BitwardenFolderSummary } from "../providers/bitwarden/bitwarden-folders";
import { vaultClient } from "../runtime/client";
import M3eIconBadge from "./M3eIconBadge.vue";

const props = defineProps<{ provider: ProviderAccount; items: VaultItem[] }>();
const emit = defineEmits<{
  close: [];
  changed: [];
  notice: [message: string];
}>();

type FolderMode = "" | "rename" | "delete";

const folders = ref<BitwardenFolderSummary[]>([]);
const nextCursor = ref<string | undefined>();
const loaded = ref(false);
const busy = ref("");
const error = ref("");
const status = ref("");
const search = ref("");
const selectedFolderId = ref("");
const mode = ref<FolderMode>("");
const createOpen = ref(false);
const createName = ref("");
const renameName = ref("");
const moveItemId = ref("");
const moveTargetId = ref("");
const dialogRoot = ref<HTMLElement | null>(null);
const createNameInput = ref<HTMLInputElement | null>(null);
let loadGeneration = 0;

const interactionLocked = computed(() => Boolean(busy.value));
const selectedFolder = computed(() => folders.value.find((folder) => folder.folderId === selectedFolderId.value));
const displayedFolders = computed(() => {
  const needle = search.value.trim().toLocaleLowerCase();
  return needle ? folders.value.filter((folder) => folder.name.toLocaleLowerCase().includes(needle)) : folders.value;
});
const folderById = computed(() => new Map(folders.value.map((folder) => [folder.folderId, folder])));
const moveItems = computed(() => props.items
  .filter((item) => item.kind !== "passkey")
  .flatMap((item) => {
    const reference = item.providerRefs.find((candidate) => candidate.providerId === props.provider.id);
    const remoteId = reference?.remoteId?.split("#fido2:")[0];
    return remoteId ? [{ item, reference, remoteId }] : [];
  }));
const selectedMoveItem = computed(() => moveItems.value.find((entry) => entry.item.id === moveItemId.value));
const selectedMoveFolder = computed(() => moveTargetId.value ? folderById.value.get(moveTargetId.value) : undefined);

onMounted(() => loadFolders(true));

async function loadFolders(reset: boolean) {
  const generation = ++loadGeneration;
  busy.value = "list";
  if (reset) {
    folders.value = [];
    nextCursor.value = undefined;
    loaded.value = false;
  }
  try {
    const page = await vaultClient.listBitwardenFolders(props.provider.id, {
      pageSize: 100,
      cursor: reset ? undefined : nextCursor.value
    });
    if (generation !== loadGeneration) return;
    folders.value = reset ? page.items : appendUnique(folders.value, page.items);
    nextCursor.value = page.nextCursor;
    loaded.value = true;
    error.value = "";
    if (selectedFolderId.value && !folders.value.some((folder) => folder.folderId === selectedFolderId.value)) clearSelection();
    if (moveTargetId.value && !folders.value.some((folder) => folder.folderId === moveTargetId.value)) moveTargetId.value = "";
  } catch (cause) {
    if (generation === loadGeneration) error.value = errorMessage(cause);
  } finally {
    if (generation === loadGeneration) busy.value = "";
  }
}

async function openCreate() {
  createOpen.value = true;
  createName.value = "";
  mode.value = "";
  error.value = "";
  await nextTick();
  createNameInput.value?.focus();
}

function selectFolder(folder: BitwardenFolderSummary) {
  selectedFolderId.value = selectedFolderId.value === folder.folderId ? "" : folder.folderId;
  mode.value = "";
  renameName.value = folder.readable ? folder.name : "";
  error.value = "";
}

async function showMode(next: FolderMode) {
  if (!selectedFolder.value) return;
  mode.value = next;
  error.value = "";
  if (next === "rename" && selectedFolder.value.readable) renameName.value = selectedFolder.value.name;
  await nextTick();
  const selector = next === "delete" ? "[data-confirm-folder-delete]" : `[data-folder-mode="${next}"] input`;
  dialogRoot.value?.querySelector<HTMLElement>(selector)?.focus();
}

async function createFolder() {
  const name = createName.value.trim();
  if (!name) return focusError(tr('请输入文件夹名称。'), createNameInput.value);
  await runMutation("create", () => vaultClient.createBitwardenFolder(props.provider.id, name), (result) => result.folder ? tr('{0} 已创建。', { 0: result.folder.name }) : tr('文件夹已创建。'));
  if (!error.value) {
    createOpen.value = false;
    createName.value = "";
  }
}

async function renameFolder() {
  const folder = selectedFolder.value;
  const name = renameName.value.trim();
  if (!folder) return;
  if (!folder.readable) return focusError(tr('此文件夹名称无法解密，不能安全重命名。'), dialogRoot.value?.querySelector<HTMLInputElement>('[data-folder-mode="rename"] input'));
  if (!name) return focusError(tr('请输入新的文件夹名称。'), dialogRoot.value?.querySelector<HTMLInputElement>('[data-folder-mode="rename"] input'));
  await runMutation("rename", () => vaultClient.renameBitwardenFolder(props.provider.id, folder.folderId, name, folder.revision), () => tr('{0} 已重命名为 {1}。', { 0: folder.name, 1: name }));
}

async function deleteFolder() {
  const folder = selectedFolder.value;
  if (!folder) return;
  await runMutation("delete", () => vaultClient.deleteBitwardenFolder(props.provider.id, folder.folderId, folder.revision), () => tr('{0} 已删除；其中项目已回到无文件夹。', { 0: folder.name }));
}

async function moveCipher() {
  const selected = selectedMoveItem.value;
  if (!selected) return focusError(tr('请选择要移动的项目。'), dialogRoot.value?.querySelector<HTMLElement>("[data-move-item]"));
  const target = selectedMoveFolder.value;
  if (target && !target.readable) return focusError(tr('目标文件夹名称无法解密，不能安全移动。'), dialogRoot.value?.querySelector<HTMLElement>("[data-move-target]"));
  const currentFolderId = selected.reference.remoteFolderId || "";
  const targetId = moveTargetId.value || undefined;
  if (currentFolderId === (targetId || "")) {
    status.value = tr('项目已经位于所选位置。');
    return;
  }
  await runMutation("move", () => vaultClient.moveBitwardenCipherToFolder(
    props.provider.id,
    selected.item.id,
    targetId,
    selected.reference.revision,
    target?.revision
  ), () => tr('{0} 已移动到 {1}。', { 0: selected.item.title, 1: target?.name || tr('无文件夹') }));
}

async function runMutation(
  action: string,
  mutate: () => Promise<{ changed: boolean }>,
  successMessage: (result: BitwardenFolderMutationResult) => string
) {
  busy.value = action;
  error.value = "";
  status.value = "";
  try {
    const result = await mutate();
    mode.value = "";
    createOpen.value = false;
    status.value = successMessage(result);
    emit("notice", status.value);
    if (result.changed) emit("changed");
    await loadFolders(true);
  } catch (cause) {
    error.value = tr('{0} 请刷新后重试；未确认的操作不会被当作成功。', { 0: errorMessage(cause) });
  } finally {
    busy.value = "";
  }
}

function clearSelection() {
  selectedFolderId.value = "";
  mode.value = "";
}

function focusError(message: string, target?: HTMLElement | null) {
  error.value = message;
  void nextTick(() => target?.focus());
}

function appendUnique(current: BitwardenFolderSummary[], incoming: BitwardenFolderSummary[]) {
  const next = new Map(current.map((folder) => [folder.folderId, folder]));
  for (const folder of incoming) next.set(folder.folderId, folder);
  return [...next.values()];
}

function closeDialog() {
  if (!interactionLocked.value) emit("close");
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
</script>

<template>
  <div class="modal-backdrop bitwarden-folders-backdrop" role="presentation" @mousedown.self="closeDialog">
    <section ref="dialogRoot" class="editor-dialog bitwarden-folders-dialog" role="dialog" aria-modal="true" aria-labelledby="bitwarden-folders-title">
      <header class="bw-dialog-header">
        <div class="bw-dialog-heading">
          <M3eIconBadge tone="primary" size="44px" icon-size="22px" :animate-on-hover="false" aria-hidden="true">
            <m3e-icon name="folder_managed" />
          </M3eIconBadge>
          <div class="bw-dialog-title-copy">
            <h2 id="bitwarden-folders-title">{{ tr('Bitwarden 文件夹 · {0}', { 0: provider.name }) }}</h2>
            <p>{{ tr('名称按 Bitwarden 用户密钥加密；组织项目不放入个人文件夹，Collection 会在后续权限界面中管理。') }}</p>
          </div>
        </div>
        <m3e-icon-button data-dialog-close :aria-label="tr('关闭 Bitwarden 文件夹管理')" :disabled="interactionLocked" @click="closeDialog"><m3e-icon name="close"></m3e-icon></m3e-icon-button>
      </header>

      <div class="bitwarden-folders-boundary"><m3e-icon name="encrypted"></m3e-icon><span>{{ tr('仅管理页可以读取文件夹名称和项目路由；Popup、内容脚本和网页无法调用这些接口。') }}</span></div>

      <div class="bitwarden-folders-toolbar">
        <m3e-form-field v-field-label variant="filled" hide-required-marker><label slot="label">{{ tr('搜索 Bitwarden 文件夹') }}</label><m3e-icon slot="prefix" name="search"></m3e-icon><input v-model="search" type="search" autocomplete="off" :placeholder="tr('搜索文件夹')" /></m3e-form-field>
        <m3e-button variant="filled" type="button" :disabled="interactionLocked" @click="openCreate"><m3e-icon slot="icon" name="create_new_folder"></m3e-icon>{{ tr('新建文件夹') }}</m3e-button>
      </div>

      <form v-if="createOpen" class="bitwarden-folder-create" @submit.prevent="createFolder">
        <span class="bitwarden-folder-form-icon"><m3e-icon name="create_new_folder"></m3e-icon></span>
        <m3e-form-field v-field-label variant="filled" hide-required-marker><label slot="label">{{ tr('文件夹名称') }}</label><input ref="createNameInput" v-model="createName" autocomplete="off" maxlength="256" :disabled="interactionLocked" /></m3e-form-field>
        <div><m3e-button variant="text" type="button" :disabled="interactionLocked" @click="createOpen = false">{{ tr('取消') }}</m3e-button><m3e-button variant="tonal" type="submit" :disabled="interactionLocked">{{ busy === 'create' ? tr('创建中…') : tr('创建') }}</m3e-button></div>
      </form>

      <div v-if="error" class="bitwarden-folders-error" role="alert"><m3e-icon name="error"></m3e-icon><span>{{ error }}</span></div>
      <p class="bitwarden-folders-status" aria-live="polite">{{ status }}</p>

      <section class="bitwarden-folders-list-shell" aria-labelledby="bitwarden-folders-list-title">
        <div class="bitwarden-folders-list-heading"><div><strong id="bitwarden-folders-list-title">{{ tr('个人文件夹') }}</strong><small>{{ tr('{0} 个已加载', { 0: displayedFolders.length }) }}<template v-if="nextCursor"> {{ tr('· 尚有更多') }}</template></small></div><m3e-icon-button :aria-label="tr('刷新 Bitwarden 文件夹')" :disabled="interactionLocked" @click="loadFolders(true)"><m3e-icon name="refresh"></m3e-icon></m3e-icon-button></div>
        <div v-if="busy === 'list' && !loaded" class="bitwarden-folders-empty" role="status"><m3e-icon name="progress_activity"></m3e-icon><span>{{ tr('正在读取加密文件夹摘要…') }}</span></div>
        <div v-else-if="loaded && !displayedFolders.length" class="bitwarden-folders-empty"><m3e-icon name="folder_off"></m3e-icon><span>{{ search ? tr('没有匹配的文件夹。') : tr('当前密码库还没有个人文件夹。') }}</span></div>
        <ul v-else class="bitwarden-folders-list">
          <li v-for="folder in displayedFolders" :key="folder.folderId">
            <m3e-list-action role="presentation" class="bitwarden-folder-row" :class="{ selected: selectedFolderId === folder.folderId }" v-list-action="{ expanded: selectedFolderId === folder.folderId }" @click="selectFolder(folder)">
              <span slot="leading" class="bitwarden-folder-icon" aria-hidden="true" :class="{ unreadable: !folder.readable }"><m3e-icon :name="folder.readable ? 'folder' : 'folder_off'"></m3e-icon></span>
              <strong>{{ folder.name }}</strong><span slot="supporting-text" class="bitwarden-folder-copy"><small>{{ tr('{0} 个项目', { 0: folder.cipherCount }) }}<template v-if="!folder.readable"> {{ tr('· 名称无法解密') }}</template></small></span>
              <m3e-icon slot="trailing" name="expand_more"></m3e-icon>
            </m3e-list-action>
            <div v-if="selectedFolderId === folder.folderId" class="bitwarden-folder-detail">
              <p v-if="!folder.readable" class="bitwarden-folder-warning"><m3e-icon name="warning"></m3e-icon><span>{{ tr('此文件夹不能安全编辑。请使用拥有相同 Vault key 的 Bitwarden 客户端修复后再同步。') }}</span></p>
              <div v-if="!mode" class="bitwarden-folder-actions"><m3e-button variant="text" type="button" :disabled="interactionLocked || !folder.readable" @click="showMode('rename')"><m3e-icon slot="icon" name="edit"></m3e-icon>{{ tr('重命名') }}</m3e-button><m3e-button class="bitwarden-folder-delete-action" variant="text" type="button" :disabled="interactionLocked" @click="showMode('delete')"><m3e-icon slot="icon" name="delete"></m3e-icon>{{ tr('删除') }}</m3e-button></div>
              <form v-else-if="mode === 'rename'" data-folder-mode="rename" class="bitwarden-folder-action-form" @submit.prevent="renameFolder"><m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="never"><label slot="label">{{ tr('新名称') }}</label><input v-model="renameName" autocomplete="off" maxlength="256" :disabled="interactionLocked" /><small slot="hint">{{ tr('保存前会再次检查文件夹 RevisionDate，过期选择会停止写入。') }}</small></m3e-form-field><div><m3e-button variant="text" type="button" :disabled="interactionLocked" @click="mode = ''">{{ tr('取消') }}</m3e-button><m3e-button variant="tonal" type="submit" :disabled="interactionLocked">{{ busy === 'rename' ? tr('保存中…') : tr('保存名称') }}</m3e-button></div></form>
              <div v-else class="bitwarden-folder-delete-confirmation"><m3e-icon name="warning"></m3e-icon><span><strong>{{ tr('删除“{0}”？', { 0: folder.name }) }}</strong><small>{{ folder.cipherCount ? tr('{0} 个项目会回到无文件夹；Cipher、附件、Passkey 和未知字段不会删除。', { 0: folder.cipherCount }) : tr('文件夹为空；此操作不可恢复。') }}</small></span><div><m3e-button variant="text" type="button" :disabled="interactionLocked" @click="mode = ''">{{ tr('取消') }}</m3e-button><m3e-button data-confirm-folder-delete class="bitwarden-folder-confirm-delete" variant="tonal" type="button" :disabled="interactionLocked" @click="deleteFolder">{{ busy === 'delete' ? tr('删除中…') : tr('确认删除') }}</m3e-button></div></div>
            </div>
          </li>
        </ul>
        <div v-if="nextCursor" class="bitwarden-folders-more"><m3e-button variant="text" type="button" :disabled="interactionLocked" @click="loadFolders(false)">{{ tr('加载更多文件夹') }}</m3e-button></div>
      </section>

      <section class="bitwarden-folder-routing" aria-labelledby="bitwarden-folder-routing-title">
        <div class="bitwarden-folders-list-heading"><div><strong id="bitwarden-folder-routing-title">{{ tr('项目归类') }}</strong><small>{{ tr('只显示个人 Cipher；组织项目请使用 Collection。') }}</small></div><m3e-icon name="drive_file_move"></m3e-icon></div>
        <form class="bitwarden-folder-move-form" @submit.prevent="moveCipher">
          <m3e-form-field v-field-label variant="filled" hide-required-marker><label slot="label">{{ tr('项目') }}</label><component :is="materialSelectTag" @input="moveItemId = ($event.target as HTMLElement &amp; { value: string }).value" data-move-item  :disabled="interactionLocked"><component :is="materialOptionTag" :selected.prop="String(moveItemId ?? '') === String('')" value="">{{ tr('选择项目') }}</component><component :is="materialOptionTag" :selected.prop="String(moveItemId ?? '') === String(entry.item.id)" v-for="entry in moveItems" :key="entry.item.id" :value="entry.item.id">{{ entry.item.title }}</component></component></m3e-form-field>
          <m3e-form-field v-field-label variant="filled" hide-required-marker><label slot="label">{{ tr('目标文件夹') }}</label><component :is="materialSelectTag" @input="moveTargetId = ($event.target as HTMLElement &amp; { value: string }).value" data-move-target  :disabled="interactionLocked"><component :is="materialOptionTag" :selected.prop="String(moveTargetId ?? '') === String('')" value="">{{ tr('无文件夹') }}</component><component :is="materialOptionTag" :selected.prop="String(moveTargetId ?? '') === String(folder.folderId)" v-for="folder in folders" :key="folder.folderId" :value="folder.folderId" :disabled="!folder.readable">{{ folder.name }}{{ folder.readable ? '' : tr('（无法解密）') }}</component></component></m3e-form-field>
          <m3e-button variant="tonal" type="submit" :disabled="interactionLocked || !moveItemId">{{ busy === 'move' ? tr('移动中…') : tr('移动项目') }}</m3e-button>
        </form>
      </section>

      <footer><span>{{ tr('移动与文件夹变更会写回 Bitwarden；冲突时保持原路由并要求刷新。') }}</span><m3e-button variant="text" type="button" :disabled="interactionLocked" @click="closeDialog">{{ tr('关闭') }}</m3e-button></footer>
    </section>
  </div>
</template>

<style scoped>
.bitwarden-folders-dialog { width: min(100%, 780px); overflow-x: hidden; border-radius: 28px; }
.bitwarden-folders-dialog :deep(m3e-icon) { --m3e-icon-size: 20px; }
.bitwarden-folders-dialog :deep(m3e-icon-button) { --m3e-icon-button-icon-size: 20px; }
.bitwarden-folders-dialog :deep(m3e-button) { --m3e-button-icon-size: 20px; min-height: 44px; }
.bitwarden-folders-dialog > header, .bitwarden-folders-dialog > header > div { min-width: 0; overflow-x: clip; }
.bw-dialog-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.bw-dialog-heading { display: flex; align-items: flex-start; gap: 14px; min-width: 0; flex: 1 1 auto; }
.bw-dialog-title-copy { min-width: 0; }
.bw-dialog-title-copy h2 { margin: 0; font-size: 1.25rem; line-height: 1.3; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.bw-dialog-title-copy p { margin: 4px 0 0; font-size: 0.84375rem; line-height: 1.45; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); overflow-wrap: anywhere; }
.bitwarden-folders-boundary { display: flex; align-items: center; gap: 8px; padding: 8px 12px; margin-bottom: 12px; border-radius: 14px; background: var(--md-sys-color-surface-container-low, var(--app-surface-2)); font-size: .8rem; line-height: 1.45; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.bitwarden-folders-boundary > m3e-icon { --m3e-icon-size: 18px; flex: 0 0 auto; }
.bitwarden-folders-error, .bitwarden-folder-warning { min-height: 44px; border-radius: 16px; display: grid; grid-template-columns: 24px minmax(0, 1fr); align-items: center; gap: 10px; padding: 10px 14px; margin-bottom: 12px; line-height: 1.5; color: var(--md-sys-color-on-error-container, var(--app-text)); background: var(--md-sys-color-error-container, var(--app-surface-high)); }
.bitwarden-folders-toolbar { min-width: 0; display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.bitwarden-folders-toolbar m3e-form-field { flex: 1 1 auto; min-width: 0; }
.bitwarden-folder-create { border: 0; border-radius: 20px; display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; align-items: end; gap: 12px; padding: 14px 16px; margin-bottom: 12px; background: var(--md-sys-color-surface-container-low, var(--app-selected)); }
.bitwarden-folder-form-icon, .bitwarden-folder-icon { width: 40px; height: 40px; border-radius: 999px; display: grid; place-items: center; color: var(--md-sys-color-on-secondary-container, var(--app-primary)); background: var(--md-sys-color-secondary-container, var(--app-surface-high)); }
.bitwarden-folder-icon.unreadable { color: var(--md-sys-color-on-error-container, var(--app-primary)); background: var(--md-sys-color-error-container, var(--app-surface-high)); }
.bitwarden-folder-create m3e-form-field, .bitwarden-folder-action-form m3e-form-field, .bitwarden-folder-move-form m3e-form-field { width: 100%; min-width: 0; }
.bitwarden-folder-create > div, .bitwarden-folder-action-form > div, .bitwarden-folder-delete-confirmation > div { display: flex; justify-content: flex-end; gap: 8px; }
.bitwarden-folders-status { min-height: 24px; margin: 0 0 8px; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.bitwarden-folders-list-shell, .bitwarden-folder-routing { border: 0; border-radius: 20px; overflow: hidden; background: var(--md-sys-color-surface-container-low, var(--app-surface)); }
.bitwarden-folder-routing { margin-top: 12px; }
.bitwarden-folders-list-heading { min-height: 56px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px 10px 16px; }
.bitwarden-folders-list-heading > div, .bitwarden-folder-copy, .bitwarden-folder-delete-confirmation > span { min-width: 0; display: grid; gap: 2px; }
.bitwarden-folders-list-heading small, .bitwarden-folder-copy small, .bitwarden-folder-detail small, .bitwarden-folder-action-form small, .bitwarden-folder-delete-confirmation small, .bitwarden-folder-move-form small { color: var(--md-sys-color-on-surface-variant, var(--app-muted)); overflow-wrap: anywhere; }
.bitwarden-folders-list, .bitwarden-folder-routing { list-style: none; margin: 0; padding: 0; }
.bitwarden-folders-list { border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent); }
.bitwarden-folders-list > li + li { border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent); }
.bitwarden-folder-row { min-width: 0; width: 100%; --m3e-list-item-two-line-height: 72px; }
.bitwarden-folder-row > strong { font-weight: 500; overflow-wrap: anywhere; }
.bitwarden-folder-row.selected {  --m3e-list-item-container-color: var(--md-sys-color-secondary-container, var(--app-selected));  }
.bitwarden-folder-copy strong { overflow-wrap: anywhere; }
.bitwarden-folder-detail { border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent); display: grid; gap: 12px; padding: 12px 16px; background: var(--md-sys-color-surface-container, var(--app-surface)); }
.bitwarden-folder-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.bitwarden-folder-delete-action, .bitwarden-folder-confirm-delete { color: var(--md-sys-color-error, var(--app-primary)); }
.bitwarden-folder-action-form { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 12px; }
.bitwarden-folder-delete-confirmation { border: 0; border-radius: 16px; display: grid; grid-template-columns: 24px minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 12px 14px; color: var(--md-sys-color-on-error-container, var(--app-text)); background: var(--md-sys-color-error-container, var(--app-surface-high)); }
.bitwarden-folders-empty { min-height: 104px; border-top: 1px solid var(--md-sys-color-outline-variant, var(--app-outline)); display: flex; align-items: center; justify-content: center; gap: 8px; padding: 16px; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); text-align: center; }
.bitwarden-folders-more { border-top: 1px solid var(--md-sys-color-outline-variant, var(--app-outline)); display: flex; justify-content: center; padding: 4px 12px; }
.bitwarden-folder-move-form { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; align-items: end; gap: 12px; padding: 0 16px 16px; }
.bitwarden-folders-dialog > footer { min-height: 60px; display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 12px; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 700px) {
  .bitwarden-folders-backdrop { align-items: center; padding: 8px; }
  .bitwarden-folders-dialog { max-height: calc(100dvh - 16px); border-radius: 16px; padding: 16px; }
  .bitwarden-folders-toolbar { align-items: stretch; flex-direction: column; }
  .bitwarden-folders-toolbar > m3e-button { width: 100%; }
  .bitwarden-folder-create, .bitwarden-folder-action-form, .bitwarden-folder-delete-confirmation, .bitwarden-folder-move-form { grid-template-columns: minmax(0, 1fr); align-items: stretch; }
  .bitwarden-folder-create > span, .bitwarden-folder-create > div, .bitwarden-folder-action-form > div, .bitwarden-folder-delete-confirmation > div, .bitwarden-folder-move-form > m3e-button { grid-column: 1 / -1; }
  .bitwarden-folder-delete-confirmation > div, .bitwarden-folder-actions { flex-direction: column; align-items: stretch; }
  .bitwarden-folders-dialog > footer { align-items: stretch; flex-direction: column; }
}
@media (max-width: 420px) {
  .bitwarden-folders-dialog { padding: 12px; }
  .bitwarden-folder-row, .bitwarden-folders-list-heading, .bitwarden-folder-detail { padding-inline: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .bitwarden-folders-dialog * { scroll-behavior: auto !important; transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
}
</style>
