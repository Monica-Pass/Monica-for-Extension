<script setup lang="ts">
import { tr } from '../i18n';
defineEmits<{ close: []; sources: [] }>();
</script>
<template>
  <m3e-dialog v-material-dialog open dismissible class="material-dialog" :close-label="tr('关闭')" @closed.self="$emit('close')">
    <h2 slot="header">{{ tr('如何添加通行密钥') }}</h2>
    <ol>
      <li>{{ tr('打开网站的账号安全设置，选择创建通行密钥。') }}</li>
      <li>{{ tr('在浏览器提示中选择 Monica，并确认保存位置。') }}</li>
      <li>{{ tr('保存成功后，通行密钥会显示在这里。') }}</li>
    </ol>
    <p>{{ tr('已有通行密钥可从支持的密码源同步或导入。普通密码表单不能创建通行密钥。') }}</p>
    <footer slot="actions" end><m3e-button variant="text" @click="$emit('close')">{{ tr('关闭') }}</m3e-button><m3e-button variant="filled" @click="$emit('sources')">{{ tr('管理密码源') }}</m3e-button></footer>
  </m3e-dialog>
</template>
