<script setup lang="ts">
import { nextTick, ref } from "vue";
import type { TotpItem } from "../core/model";
import { tr } from "../i18n";
import { materialOptionTag, materialSelectTag } from "../lib/material-controls";
import M3eIconBadge from "./M3eIconBadge.vue";
import SteamNetworkActions, { type SteamTab } from "./SteamNetworkActions.vue";

const props = defineProps<{ item: TotpItem; accounts: readonly TotpItem[] }>();
const emit = defineEmits<{ close: []; details: []; select: [id: string] }>();
const panel = ref<InstanceType<typeof SteamNetworkActions>>();
const activeTab = ref<SteamTab>("approvals");

async function switchAccount(event: Event) {
  const id = (event.target as HTMLSelectElement).value;
  const account = props.accounts.find(item => item.id === id);
  if (!panel.value || panel.value.writing || id === props.item.id || !account) return;
  const steamId = account.steamId;
  emit("select", id);
  // Only a user selection refreshes the newly mounted panel. Opening the dialog stays local.
  await nextTick();
  if (props.item.id === id && props.item.steamId === steamId) panel.value?.loadActiveTab();
}
</script>

<template>
  <m3e-dialog v-material-dialog open dismissible class="material-dialog steam-account-dialog" :close-label="tr('关闭 Steam 账号')" @closed.self="emit('close')">
    <div slot="header" class="steam-dialog-heading">
      <M3eIconBadge tone="tertiary" size="44px" icon-size="22px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon name="sports_esports" />
      </M3eIconBadge>
      <div class="steam-dialog-copy">
        <h2>{{ item.title }}</h2>
        <p v-if="item.accountName">{{ item.accountName }}</p>
      </div>
      <m3e-form-field v-if="accounts.length > 1" v-field-label variant="filled" hide-subscript="always" class="steam-account-switch">
        <label slot="label">{{ tr('切换账号') }}</label>
        <component :is="materialSelectTag" :disabled="panel?.writing" @input="switchAccount">
          <component :is="materialOptionTag" v-for="account in accounts" :key="account.id" :value="account.id" :selected.prop="account.id === item.id">
            {{ [account.accountName || account.title, account.steamId].filter(Boolean).join(' · ') }}
          </component>
        </component>
      </m3e-form-field>
    </div>
    <SteamNetworkActions ref="panel" :key="JSON.stringify([item.id, item.steamId])" v-model:active-tab="activeTab" :item="item" compact-header />
    <footer slot="actions" class="steam-dialog-actions">
      <m3e-button variant="tonal" @click="emit('details')">{{ tr('查看详情') }}</m3e-button>
      <m3e-button variant="text" @click="emit('close')">{{ tr('关闭') }}</m3e-button>
    </footer>
  </m3e-dialog>
</template>

<style scoped>
.steam-dialog-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.steam-dialog-copy {
  min-width: 0;
  flex: 1 1 10rem;
}
.steam-account-switch {
  flex: 0 1 19rem;
  min-width: 0;
  max-width: 100%;
}
@media (max-width: 560px) {
  .steam-account-switch { flex-basis: 100%; }
}
.steam-dialog-copy h2 {
  margin: 0;
  font-size: clamp(1.05rem, 0.95rem + 0.4vw, 1.25rem);
  line-height: 1.3;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}
.steam-dialog-copy p {
  margin: 2px 0 0;
  font-size: 0.84375rem;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  overflow-wrap: anywhere;
}
.steam-dialog-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px 10px;
}
.steam-dialog-actions m3e-button {
  max-width: 100%;
  white-space: normal;
}
@media (max-width: 380px) {
  .steam-dialog-heading {
    gap: 10px;
  }
}
</style>
