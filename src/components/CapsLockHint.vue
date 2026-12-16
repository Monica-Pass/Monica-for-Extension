<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { tr } from '../i18n';

const capsLock = ref<boolean>();
const listeners = new AbortController();

function update(event: KeyboardEvent) {
  capsLock.value = event.getModifierState?.('CapsLock');
}

function checkPointer(event: MouseEvent) {
  // Some browsers omit lock flags on mouse events, so false can be inconclusive.
  if (event.getModifierState?.('CapsLock')) capsLock.value = true;
}

function reset() {
  capsLock.value = undefined;
}

onMounted(() => {
  const options = { capture: true, signal: listeners.signal };
  window.addEventListener('keydown', update, options);
  window.addEventListener('keyup', update, options);
  window.addEventListener('mousedown', checkPointer, options);
  window.addEventListener('mouseenter', checkPointer, options);
  window.addEventListener('blur', reset, { signal: listeners.signal });
  document.addEventListener('visibilitychange', reset, { signal: listeners.signal });
});

onBeforeUnmount(() => listeners.abort());
</script>

<template>
  <small class="caps-lock-hint" :class="{ active: capsLock }" role="status" aria-atomic="true">
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" fill-opacity="1">
      <path d="M12 4 4 12l1.41 1.41L12 6.83l6.59 6.58L20 12zm-7 13h14v2H5z" />
    </svg>
    {{ capsLock === undefined ? tr('轻按 Shift 查看大小写锁定状态') : capsLock ? tr('大写锁定已开启') : tr('大写锁定已关闭') }}
  </small>
</template>

<style scoped>
.caps-lock-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-block-start: -4px;
  padding-inline: 12px;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: .8125rem;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.auth-form .caps-lock-hint { margin-block-start: -10px; }
.caps-lock-hint.active {
  color: var(--md-sys-color-primary, var(--app-primary));
  font-weight: 600;
}
svg { flex: none; width: 1.35em; height: 1.35em; }
</style>
