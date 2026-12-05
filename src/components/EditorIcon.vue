<script setup lang="ts">
import type { EditorIconName } from "../lib/editor-icons";

defineProps<{
  name: EditorIconName;
}>();
</script>

<template>
  <svg
    class="editor-icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.85"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <!-- Header & Credential Types -->
    <template v-if="name === 'login-password'">
      <rect class="ei-fill" x="5" y="10.5" width="14" height="10" rx="3" />
      <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
      <rect x="5" y="10.5" width="14" height="10" rx="3" />
      <circle class="ei-solid" cx="12" cy="14.75" r="1.35" />
      <path d="M12 15.8v2.1" />
    </template>

    <template v-else-if="name === 'login-sso'">
      <circle class="ei-fill" cx="9.25" cy="8.5" r="3.25" />
      <path class="ei-fill" d="M3.5 19c0-2.9 2.55-4.75 5.75-4.75s5.75 1.85 5.75 4.75Z" />
      <circle cx="9.25" cy="8.5" r="3.25" />
      <path d="M3.5 19c0-2.9 2.55-4.75 5.75-4.75 2.05 0 3.85.75 4.85 2" />
      <path d="M15.5 12H21m-2.5-2.5L21 12l-2.5 2.5" />
    </template>

    <template v-else-if="name === 'api-key'">
      <circle class="ei-fill" cx="8.5" cy="8.5" r="4.25" />
      <circle cx="8.5" cy="8.5" r="4.25" />
      <circle class="ei-solid" cx="8.5" cy="8.5" r="1.2" />
      <path d="M11.6 11.6 19.5 19.5" />
      <path d="M16.1 16.1 18.6 13.6M18.5 18.5 20.5 16.5" />
    </template>

    <template v-else-if="name === 'api-token'">
      <circle class="ei-fill" cx="12" cy="12" r="8.25" />
      <circle cx="12" cy="12" r="8.25" />
      <path d="M12 7.4 16.6 12 12 16.6 7.4 12 12 7.4Z" />
      <circle class="ei-solid" cx="12" cy="12" r="1.35" />
    </template>

    <template v-else-if="name === 'wifi-signal'">
      <path class="ei-fill" d="M3.5 9.8a12.5 12.5 0 0 1 17 0L12 18.75Z" />
      <path d="M3.5 9.75a12.5 12.5 0 0 1 17 0" />
      <path d="M6.75 13a8 8 0 0 1 10.5 0" />
      <path d="M9.75 16a3.5 3.5 0 0 1 4.5 0" />
      <circle class="ei-solid" cx="12" cy="18.75" r="1.35" />
    </template>

    <template v-else-if="name === 'ssh-terminal'">
      <rect class="ei-fill" x="3.5" y="4.75" width="17" height="14.5" rx="3.25" />
      <rect x="3.5" y="4.75" width="17" height="14.5" rx="3.25" />
      <path d="M7.75 9.25 11 12l-3.25 2.75M13 14.75h3.5" />
    </template>

    <template v-else-if="name === 'gpg-seal'">
      <circle class="ei-fill" cx="12" cy="9.5" r="5.5" />
      <circle cx="12" cy="9.5" r="5.5" />
      <circle class="ei-solid" cx="12" cy="8.7" r="1.25" />
      <path d="M12 9.85v2.05" />
      <path d="M8.75 14.1 7.25 20.5 12 18.4l4.75 2.1-1.5-6.4" />
    </template>

    <template v-else-if="name === 'qr-matrix'">
      <rect class="ei-fill" x="4" y="4" width="6" height="6" rx="1.2" />
      <rect class="ei-fill" x="14" y="4" width="6" height="6" rx="1.2" />
      <rect class="ei-fill" x="4" y="14" width="6" height="6" rx="1.2" />
      <rect x="4" y="4" width="6" height="6" rx="1.2" />
      <rect x="14" y="4" width="6" height="6" rx="1.2" />
      <rect x="4" y="14" width="6" height="6" rx="1.2" />
      <rect class="ei-solid" x="14" y="14" width="2.4" height="2.4" rx="0.55" />
      <rect class="ei-solid" x="17.8" y="14" width="2.4" height="2.4" rx="0.55" />
      <rect class="ei-solid" x="14" y="17.8" width="2.4" height="2.4" rx="0.55" />
      <rect class="ei-solid" x="17.8" y="17.8" width="2.4" height="2.4" rx="0.55" />
    </template>

    <!-- Storage Providers -->
    <template v-else-if="name === 'vault-local'">
      <rect class="ei-fill" x="4" y="4.25" width="16" height="15" rx="3.25" />
      <rect x="4" y="4.25" width="16" height="15" rx="3.25" />
      <path d="M7.5 19.25v1.25M16.5 19.25v1.25" />
      <circle cx="12" cy="11.75" r="3.25" />
      <circle class="ei-solid" cx="12" cy="11.75" r="1.15" />
      <path d="M12 8.5V7.35M15.25 11.75h1.15M12 15v1.15" />
    </template>

    <template v-else-if="name === 'vault-db'">
      <ellipse class="ei-fill" cx="12" cy="6.5" rx="7" ry="2.75" />
      <ellipse cx="12" cy="6.5" rx="7" ry="2.75" />
      <path d="M5 6.5v11c0 1.52 3.13 2.75 7 2.75s7-1.23 7-2.75v-11" />
      <path d="M5 12c0 1.52 3.13 2.75 7 2.75s7-1.23 7-2.75" />
    </template>

    <template v-else-if="name === 'vault-webdav'">
      <path class="ei-fill" d="M3.75 8.25a2 2 0 0 1 2-2h4.1l1.8 2h6.6a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2Z" />
      <path d="M3.75 8.25a2 2 0 0 1 2-2h4.1l1.8 2h6.6a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2Z" />
      <path d="M9 14h6m-2-2 2 2-2 2" />
    </template>

    <template v-else-if="name === 'vault-cloud'">
      <path class="ei-fill" d="M7.25 18.5h9.75a3.75 3.75 0 0 0 .5-7.46 5.25 5.25 0 0 0-10.1-1.34A3.75 3.75 0 0 0 7.25 18.5Z" />
      <path d="M7.25 18.5h9.75a3.75 3.75 0 0 0 .5-7.46 5.25 5.25 0 0 0-10.1-1.34A3.75 3.75 0 0 0 7.25 18.5Z" />
    </template>

    <template v-else-if="name === 'vault-keepass'">
      <circle class="ei-fill" cx="8.25" cy="12" r="3.75" />
      <circle cx="8.25" cy="12" r="3.75" />
      <circle class="ei-solid" cx="8.25" cy="12" r="1.15" />
      <path d="M12 12h8.25M17.5 12v2.75M14.75 12v2" />
    </template>

    <!-- Supplemental Content Sections -->
    <template v-else-if="name === 'field-contact'">
      <circle class="ei-fill" cx="12" cy="8.25" r="3.5" />
      <path class="ei-fill" d="M5.25 19.5c0-3.35 3.02-5.25 6.75-5.25s6.75 1.9 6.75 5.25Z" />
      <circle cx="12" cy="8.25" r="3.5" />
      <path d="M5.25 19.5c0-3.35 3.02-5.25 6.75-5.25s6.75 1.9 6.75 5.25" />
    </template>

    <template v-else-if="name === 'field-address'">
      <path class="ei-fill" d="M12 20.5s6.25-5.2 6.25-10.25a6.25 6.25 0 1 0-12.5 0C5.75 15.3 12 20.5 12 20.5Z" />
      <path d="M12 20.5s6.25-5.2 6.25-10.25a6.25 6.25 0 1 0-12.5 0C5.75 15.3 12 20.5 12 20.5Z" />
      <circle cx="12" cy="10.25" r="2.25" />
    </template>

    <template v-else-if="name === 'field-card'">
      <rect class="ei-fill" x="3.25" y="5.75" width="17.5" height="12.5" rx="2.75" />
      <rect x="3.25" y="5.75" width="17.5" height="12.5" rx="2.75" />
      <path d="M3.5 10h17" />
      <rect class="ei-solid" x="6.5" y="13.25" width="3.5" height="2.2" rx="0.6" />
      <path d="M13.5 14.35h3.5" />
    </template>

    <template v-else-if="name === 'field-custom'">
      <path class="ei-fill" d="M5.5 4.5H16a2 2 0 0 1 2 2v4l-6.5 6.5V19.5H5.5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z" />
      <path d="M18 9.75V6.5a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h4.25" />
      <path d="M7.25 9h7M7.25 13h4" />
      <path d="m13 20 .85-3.15 4.6-4.6a1.65 1.65 0 0 1 2.3 2.3l-4.6 4.6L13 20Z" />
    </template>

    <template v-else-if="name === 'field-2fa'">
      <path class="ei-fill" d="M12 3.5 19 6.25v5.1c0 4.55-3 8.1-7 9.4-4-1.3-7-4.85-7-9.4v-5.1L12 3.5Z" />
      <path d="M12 3.5 19 6.25v5.1c0 4.55-3 8.1-7 9.4-4-1.3-7-4.85-7-9.4v-5.1L12 3.5Z" />
      <path d="m9 12.1 2.1 2.1 4.15-4.4" />
    </template>

    <template v-else-if="name === 'field-note'">
      <path class="ei-fill" d="M6 4h8.25L18.5 8.25V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
      <path d="M6 4h8.25L18.5 8.25V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
      <path d="M14 4v4.25h4.25" />
      <path d="M7.75 11.75h7.25M7.75 15.25h5" />
    </template>

    <template v-else-if="name === 'field-options'">
      <path d="M4 8.25h4.25M13.75 8.25H20" />
      <circle class="ei-fill" cx="11" cy="8.25" r="2.65" />
      <circle cx="11" cy="8.25" r="2.65" />
      <path d="M4 15.75h6.75M16.25 15.75H20" />
      <circle class="ei-fill" cx="13.5" cy="15.75" r="2.65" />
      <circle cx="13.5" cy="15.75" r="2.65" />
    </template>

    <template v-else-if="name === 'field-totp'">
      <circle class="ei-fill" cx="12" cy="13.25" r="6.5" />
      <circle cx="12" cy="13.25" r="6.5" />
      <path d="M9.5 4h5M12 4v2.75M12 13.25V9.75m0 3.5 2.4 1.6" />
    </template>

    <!-- Standalone Copies -->
    <template v-else-if="name === 'copy-card'">
      <path d="M6.75 7.25V6a1.85 1.85 0 0 1 1.85-1.85h9.8A1.85 1.85 0 0 1 20.25 6v7.15a1.85 1.85 0 0 1-1.85 1.85H18" />
      <rect class="ei-fill" x="3.5" y="8.25" width="14.5" height="10.75" rx="2.25" />
      <rect x="3.5" y="8.25" width="14.5" height="10.75" rx="2.25" />
      <path d="M3.75 12h14M6.5 15.35h3.5" />
    </template>

    <template v-else-if="name === 'copy-id'">
      <path d="M6.75 7.25V6a1.85 1.85 0 0 1 1.85-1.85h9.8A1.85 1.85 0 0 1 20.25 6v7.5a1.85 1.85 0 0 1-1.85 1.85H18" />
      <rect class="ei-fill" x="3.5" y="8" width="14.5" height="11.25" rx="2.25" />
      <rect x="3.5" y="8" width="14.5" height="11.25" rx="2.25" />
      <circle class="ei-solid" cx="7.75" cy="12.25" r="1.35" />
      <path d="M6.25 15.85h3M11.75 11.9h3.5M11.75 15.25h2.5" />
    </template>

    <template v-else-if="name === 'copy-address'">
      <path class="ei-fill" d="M9.25 4.5 14.75 6.5v13l-5.5-2Z" />
      <path d="M3.75 6.5 9.25 4.5l5.5 2 5.5-2v13l-5.5 2-5.5-2-5.5 2v-13Z" />
      <path d="M9.25 4.5v13M14.75 6.5v13" />
    </template>

    <template v-else-if="name === 'copy-note'">
      <path d="M8.5 5.75V5A1.75 1.75 0 0 1 10.25 3.25h7.5A1.75 1.75 0 0 1 19.5 5v10.25A1.75 1.75 0 0 1 17.75 17H16.5" />
      <rect class="ei-fill" x="4.5" y="6.5" width="12" height="14" rx="2" />
      <rect x="4.5" y="6.5" width="12" height="14" rx="2" />
      <path d="M7.75 10.75h5.5M7.75 14h5.5M7.75 17.25h3.5" />
    </template>

    <!-- Groups, Ordering & Dialog Headers -->
    <template v-else-if="name === 'group-accounts'">
      <circle class="ei-fill" cx="9.25" cy="8.5" r="3" />
      <path class="ei-fill" d="M3.5 19c0-2.85 2.45-4.75 5.75-4.75S15 16.15 15 19Z" />
      <circle cx="9.25" cy="8.5" r="3" />
      <path d="M3.5 19c0-2.85 2.45-4.75 5.75-4.75S15 16.15 15 19" />
      <path d="M15.25 6.1a2.75 2.75 0 0 1 0 5.1M16.75 14.4c2.1.45 3.75 1.85 3.75 4.6" />
    </template>

    <template v-else-if="name === 'sort-order'">
      <path d="M8.25 19V5m0 0-3 3m3-3 3 3M15.75 5v14m0 0-3-3m3 3 3-3" />
    </template>

    <template v-else-if="name === 'add-blocks'">
      <rect class="ei-fill" x="4" y="4" width="6.5" height="6.5" rx="1.75" />
      <rect class="ei-fill" x="4" y="13.5" width="6.5" height="6.5" rx="1.75" />
      <rect class="ei-fill" x="13.5" y="13.5" width="6.5" height="6.5" rx="1.75" />
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.75" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.75" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.75" />
      <path d="M16.75 4.5V10M14 7.25h5.5" />
    </template>

    <template v-else-if="name === 'project-image'">
      <rect class="ei-fill" x="4" y="4.5" width="16" height="15" rx="3" />
      <rect x="4" y="4.5" width="16" height="15" rx="3" />
      <circle class="ei-solid" cx="9.25" cy="9.25" r="1.4" />
      <path d="m5 17 4.25-4.25 3.1 2.9 2.4-2.4 4.25 3.75" />
    </template>

    <template v-else-if="name === 'card-face'">
      <rect class="ei-fill" x="3.5" y="5.5" width="17" height="13" rx="2.75" />
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.75" />
      <path d="M3.75 15c3.5-2.75 6.75-2.75 10.25-.25 2 1.4 4.2 1.25 6.25-.5" />
      <circle class="ei-solid" cx="8.25" cy="9.75" r="1.35" />
    </template>

    <!-- Wallet Types -->
    <template v-else-if="name === 'wallet-id'">
      <rect class="ei-fill" x="3.5" y="5.25" width="17" height="13.5" rx="2.5" />
      <rect x="3.5" y="5.25" width="17" height="13.5" rx="2.5" />
      <circle cx="8.5" cy="10.25" r="1.65" />
      <path d="M6.25 14.85a2.5 2.5 0 0 1 4.5 0" />
      <path d="M13 10h4.5M13 13.75h3.25" />
    </template>

    <template v-else-if="name === 'wallet-membership'">
      <rect class="ei-fill" x="4" y="5" width="16" height="14" rx="2.75" />
      <rect x="4" y="5" width="16" height="14" rx="2.75" />
      <path d="M9.75 8h4.5" />
      <path d="m12 10.6 2.65 2.65L12 15.9l-2.65-2.65L12 10.6Z" />
    </template>

    <template v-else-if="name === 'wallet-rewards'">
      <path class="ei-fill" d="m12 3.75 2.55 5.15 5.7.83-4.12 4.02.97 5.68L12 16.75l-5.1 2.68.97-5.68-4.12-4.02 5.7-.83L12 3.75Z" />
      <path d="m12 3.75 2.55 5.15 5.7.83-4.12 4.02.97 5.68L12 16.75l-5.1 2.68.97-5.68-4.12-4.02 5.7-.83L12 3.75Z" />
    </template>

    <template v-else-if="name === 'wallet-travel'">
      <path class="ei-fill" d="M4 7.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2.25a2.25 2.25 0 0 0 0 4.5v2.25a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2.25a2.25 2.25 0 0 0 0-4.5V7.5Z" />
      <path d="M4 7.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2.25a2.25 2.25 0 0 0 0 4.5v2.25a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2.25a2.25 2.25 0 0 0 0-4.5V7.5Z" />
      <path d="M14.25 6.75v10.5M7.5 10.25h3.75M7.5 13.75h2.75" />
    </template>

    <template v-else-if="name === 'wallet-home'">
      <path class="ei-fill" d="M5.75 10.25 12 4.75l6.25 5.5V18a1.75 1.75 0 0 1-1.75 1.75h-9A1.75 1.75 0 0 1 5.75 18Z" />
      <path d="M3.75 11 12 4.25 20.25 11" />
      <path d="M6 9.5V18a1.75 1.75 0 0 0 1.75 1.75h8.5A1.75 1.75 0 0 0 18 18V9.5" />
      <path d="M10 19.75v-4.75h4v4.75" />
    </template>

    <!-- UI Utility Indicators -->
    <template v-else-if="name === 'ui-chevron-down'">
      <path d="m6.75 9.5 5.25 5.25 5.25-5.25" />
    </template>

    <template v-else-if="name === 'ui-chevron-right'">
      <path d="m9.5 6.75 5.25 5.25-5.25 5.25" />
    </template>

    <template v-else-if="name === 'ui-plus'">
      <path d="M12 6.25v11.5M6.25 12h11.5" />
    </template>

    <template v-else-if="name === 'ui-check'">
      <path d="m5.75 12.5 4.25 4.25 8.5-9" />
    </template>

    <template v-else>
      <circle class="ei-fill" cx="12" cy="12" r="8.25" />
      <circle cx="12" cy="12" r="8.25" />
      <path d="M12 11.25v4.5" />
      <circle class="ei-solid" cx="12" cy="8.25" r="1.05" />
    </template>
  </svg>
</template>

<style scoped>
.editor-icon {
  display: block;
  width: var(--editor-icon-size, 1em);
  height: var(--editor-icon-size, 1em);
  flex: 0 0 auto;
  overflow: visible;
}

.ei-fill {
  fill: currentColor;
  fill-opacity: var(--editor-icon-fill-opacity, 0.14);
  stroke: none;
}

.ei-solid {
  fill: currentColor;
  stroke: none;
}

:global(:root[data-theme="dark"]) .ei-fill {
  fill-opacity: var(--editor-icon-fill-opacity, 0.2);
}

@media (forced-colors: active) {
  .ei-fill {
    fill-opacity: 0;
  }
}
</style>
