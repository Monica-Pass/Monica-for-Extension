<script setup lang="ts">
import { tr } from '../i18n';
import M3eIconBadge from './M3eIconBadge.vue';
defineEmits<{ close: []; sources: [] }>();
</script>
<template>
  <m3e-dialog v-material-dialog open dismissible class="material-dialog passkey-guide-dialog" :close-label="tr('关闭')" @closed.self="$emit('close')">
    <div slot="header" class="passkey-guide-header">
      <M3eIconBadge tone="primary" size="44px" icon-size="22px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon name="key_vertical" />
      </M3eIconBadge>
      <h2>{{ tr('如何添加通行密钥') }}</h2>
    </div>
    <div class="passkey-guide-body">
      <ol class="passkey-steps">
        <li class="passkey-step">
          <span class="passkey-step-num" aria-hidden="true">1</span>
          <span class="passkey-step-copy">{{ tr('打开网站的账号安全设置，选择创建通行密钥。') }}</span>
        </li>
        <li class="passkey-step">
          <span class="passkey-step-num" aria-hidden="true">2</span>
          <span class="passkey-step-copy">{{ tr('在浏览器提示中选择 Monica，并确认保存位置。') }}</span>
        </li>
        <li class="passkey-step">
          <span class="passkey-step-num" aria-hidden="true">3</span>
          <span class="passkey-step-copy">{{ tr('保存成功后，通行密钥会显示在这里。') }}</span>
        </li>
      </ol>
      <div class="passkey-guide-note">
        <m3e-icon name="info" aria-hidden="true" />
        <p>{{ tr('已有通行密钥可从支持的密码源同步或导入。普通密码表单不能创建通行密钥。') }}</p>
      </div>
    </div>
    <footer slot="actions" end>
      <m3e-button variant="text" @click="$emit('close')">{{ tr('关闭') }}</m3e-button>
      <m3e-button variant="filled" @click="$emit('sources')">{{ tr('管理密码源') }}</m3e-button>
    </footer>
  </m3e-dialog>
</template>

<style scoped>
.passkey-guide-header {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}
.passkey-guide-header h2 {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.3;
  letter-spacing: -0.01em;
}
.passkey-guide-body {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.passkey-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 3px;
}
.passkey-step {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 6px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
  color: var(--md-sys-color-on-surface, var(--app-text));
  font-size: 0.875rem;
  line-height: 1.5;
}
.passkey-step:first-child {
  border-start-start-radius: 18px;
  border-start-end-radius: 18px;
}
.passkey-step:last-child {
  border-end-start-radius: 18px;
  border-end-end-radius: 18px;
}
.passkey-step-num {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  font-size: 0.8125rem;
  font-weight: 700;
  background: var(--md-sys-color-primary-container, var(--app-selected));
  color: var(--md-sys-color-on-primary-container, var(--app-primary));
}
.passkey-step-copy {
  padding-top: 2px;
  overflow-wrap: anywhere;
}
.passkey-guide-note {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-secondary-container, var(--app-surface-2));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  font-size: 0.84375rem;
  line-height: 1.5;
}
.passkey-guide-note m3e-icon {
  margin-top: 2px;
  --m3e-icon-size: 18px;
}
.passkey-guide-note p {
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
