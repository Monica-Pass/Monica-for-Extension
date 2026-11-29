<script setup lang="ts">
import { tr } from '../i18n';
defineEmits<{ continueEditing: []; discard: [] }>();
</script>
<template>
  <m3e-dialog v-material-dialog open class="material-dialog" data-discard-dialog @keydown.stop @closed.self="$emit('continueEditing')">
    <h2 slot="header">{{ tr('放弃未保存的修改？') }}</h2>
    <p>{{ tr('这次输入尚未保存。继续编辑可以保留当前内容。') }}</p>
    <footer slot="actions" end>
      <m3e-button type="button" variant="text" @click="$emit('discard')">{{ tr('放弃修改') }}</m3e-button>
      <m3e-button type="button" variant="filled" autofocus @click="$emit('continueEditing')">{{ tr('继续编辑') }}</m3e-button>
    </footer>
  </m3e-dialog>
</template>
