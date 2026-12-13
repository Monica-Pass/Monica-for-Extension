import { onBeforeUnmount, ref, watch } from 'vue';

/** A memory-only comparison. Closing/locking the owner releases the snapshot. */
export function useDraftClose(draft: () => unknown, active: () => boolean, busy: () => boolean, close: () => void, inheritedChanges: () => boolean = () => false) {
  const pending = ref(false);
  let original = '';
  watch(active, open => {
    pending.value = false;
    original = open ? JSON.stringify(draft()) : '';
  }, { immediate: true });
  onBeforeUnmount(() => { original = ''; pending.value = false; });
  function needsConfirmation() { return active() && (inheritedChanges() || original !== JSON.stringify(draft())); }
  function request() {
    if (busy()) return;
    if (needsConfirmation()) pending.value = true;
    else close();
  }
  function closing(event: Event) {
    if (busy() || needsConfirmation()) {
      event.preventDefault();
      if (!busy()) pending.value = true;
    }
  }
  function discard() {
    if (busy() || !active()) return;
    pending.value = false;
    close();
  }
  return { pending, request, closing, discard, needsConfirmation };
}
