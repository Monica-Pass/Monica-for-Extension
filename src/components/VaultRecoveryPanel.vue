<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { locale, tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import type { VaultRecoveryOptions, VaultRecoverySource } from '../security/vault-recovery';
import type { EncryptedVaultBackup } from '../security/secure-vault-service';
import SettingsPasswordField from './SettingsPasswordField.vue';

const emit = defineEmits<{ retry: [] }>();
const options = ref<VaultRecoveryOptions>();
const selected = ref('');
const choice = computed(() => options.value?.choices.find(row => row.id === selected.value));
const backup = shallowRef<EncryptedVaultBackup>();
const fileName = ref('');
const password = ref('');
const busy = ref(false);
const error = ref('');
let active = true;

onBeforeUnmount(() => {
  active = false;
  password.value = '';
  backup.value = undefined;
});

onMounted(async () => {
  try {
    options.value = await vaultClient.recoveryOptions();
    selected.value = options.value.choices[0]?.id ?? '';
  } catch { error.value = tr('操作失败，请重试。'); }
});

async function selectFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  backup.value = undefined;
  selected.value = password.value = fileName.value = error.value = '';
  if (file.size > 96 * 1024 * 1024) {
    error.value = tr('加密备份文件过大。');
    return;
  }
  busy.value = true;
  try {
    const parsed = JSON.parse(await file.text());
    if (parsed?.magic !== 'MONICA_EXTENSION_BACKUP' || parsed.version !== 1 || !parsed.envelope) throw new Error();
    backup.value = parsed;
    fileName.value = file.name;
  } catch { error.value = tr('所选文件不是受支持的 Monica 加密整库备份。'); }
  finally { busy.value = false; }
}

async function recover(empty = false) {
  if (busy.value || !options.value) return;
  const confirmation = empty
    ? tr('确认当前浏览器配置中没有原库，继续首次设置？')
    : tr('恢复后将保留原始密文并暂停外部同步。如需继续自动保存，请重新配置外部目录。确定继续吗？');
  if (!window.confirm(confirmation)) return;
  const source: VaultRecoverySource = empty ? { empty: true }
    : choice.value ? { id: choice.value.id, password: password.value }
    : { backup: backup.value!, password: password.value };
  busy.value = true;
  error.value = password.value = '';
  try {
    await vaultClient.recoverVault(source);
    if (active) emit('retry');
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : tr('操作失败，请重试。');
  } finally { busy.value = false; }
}
</script>

<template>
  <section class="stack vault-recovery" aria-labelledby="recovery-title">
    <h1 id="recovery-title">{{ tr('检查密码库') }}</h1>
    <p class="supporting" role="alert">{{ tr('检测到原密码库缺失或损坏，请检查恢复选项。') }}</p>
    <p class="supporting">{{ tr('请先核对浏览器配置和扩展 ID。') }}</p>
    <template v-if="options">
      <fieldset v-if="options.choices.length" class="stack" :disabled="busy">
        <legend>{{ tr('恢复副本') }}</legend>
        <label v-for="row in options.choices" :key="row.id">
          <input v-model="selected" name="copy" type="radio" :value="row.id" @change="password = error = ''" />
          <span>{{ row.id === 'primary' ? tr('当前密码库') : new Date(row.createdAt).toLocaleString(locale) }} ·
            {{ row.hello ? 'Windows Hello' : row.device ? tr('设备密钥') : tr('主密码') }}</span>
        </label>
        <label v-if="backup"><input v-model="selected" type="radio" name="copy" value="" @change="password = error = ''" />{{ fileName }}</label>
      </fieldset>
      <p v-else class="supporting">{{ tr('暂无恢复副本。') }}</p>
      <label class="file-action"><m3e-icon name="upload" aria-hidden="true" />{{ tr('从加密 JSON 文件恢复') }}
        <input type="file" accept="application/json,.json" :disabled="busy" @change="selectFile" />
      </label>
      <p v-if="backup && !options.choices.length" class="supporting">{{ fileName }}</p>
      <form v-if="choice || backup" class="stack" @submit.prevent="recover()">
        <SettingsPasswordField v-if="!choice?.device" v-model="password" :label="choice ? tr('主密码') : tr('备份密码')"
          :hint="choice ? undefined : tr('恢复后，备份密码将成为此密码库的新主密码。')" autocomplete="current-password" />
        <m3e-button variant="filled" type="submit" :disabled="busy || (!choice?.device && !password)">{{ tr('恢复并解锁') }}</m3e-button>
      </form>
      <m3e-button v-if="options.empty" variant="text" type="button" :disabled="busy" @click="recover(true)">{{ tr('继续首次设置') }}</m3e-button>
    </template>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <m3e-button variant="tonal" type="button" :disabled="busy" @click="emit('retry')">{{ tr('重试') }}</m3e-button>
  </section>
</template>

<style scoped>
.vault-recovery { min-width: 0; overflow-wrap: anywhere; }
fieldset { margin: 0; padding: 0; min-width: 0; border: 0; }
fieldset label { display: flex; align-items: center; gap: 8px; min-height: 44px; }
input[type=radio] { flex: none; width: 20px; height: 20px; accent-color: var(--md-sys-color-primary); }
</style>
