<script setup lang="ts">
import type { TotpItem } from "../core/model";
import { tr } from "../i18n";
import M3eIconBadge from "./M3eIconBadge.vue";
import SteamNetworkActions from "./SteamNetworkActions.vue";

defineProps<{ item: TotpItem }>();
const emit = defineEmits<{ close: []; details: [] }>();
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
    </div>
    <SteamNetworkActions :key="item.id" :item="item" compact-header />
    <footer slot="actions" class="steam-dialog-actions">
      <m3e-button variant="tonal" @click="emit('details')">{{ tr('查看详情') }}</m3e-button>
      <m3e-button variant="text" @click="emit('close')">{{ tr('关闭') }}</m3e-button>
    </footer>
  </m3e-dialog>
</template>

<style scoped>
.steam-dialog-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.steam-dialog-copy {
  min-width: 0;
  flex: 1 1 auto;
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
