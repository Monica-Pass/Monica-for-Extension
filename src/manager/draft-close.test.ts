// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, nextTick, reactive, ref, type App } from 'vue';
import { useDraftClose } from './draft-close';

let app: App;
afterEach(() => app?.unmount());
function fixture() {
  const draft = reactive({ password: 'saved', notes: '' });
  const active = ref(true), busy = ref(false), close = vi.fn(() => { active.value = false; });
  let guard!: ReturnType<typeof useDraftClose>;
  app = createApp({ setup() { guard = useDraftClose(() => draft, () => active.value, () => busy.value, close); return () => null; } });
  app.mount(document.createElement('div'));
  return { draft, active, busy, close, guard };
}
it('requires confirmation for a changed secret and allows reverting to the saved value', () => {
  const { draft, guard, close } = fixture();
  draft.password = 'edited';
  const event = new Event('closing', { cancelable: true }); guard.closing(event);
  expect(event.defaultPrevented).toBe(true); expect(guard.pending.value).toBe(true); expect(close).not.toHaveBeenCalled();
  guard.pending.value = false; expect(draft.password).toBe('edited');
  draft.password = 'saved'; guard.request(); expect(close).toHaveBeenCalledOnce();
});
it('blocks all close and discard actions while saving', () => {
  const { draft, busy, guard, close } = fixture(); draft.notes = 'edited'; busy.value = true;
  const event = new Event('closing', { cancelable: true }); guard.closing(event); guard.request(); guard.discard();
  expect(event.defaultPrevented).toBe(true); expect(guard.pending.value).toBe(false); expect(close).not.toHaveBeenCalled();
});
it('clears pending confirmation on lock and does not discard a later editing session', async () => {
  const { draft, active, guard, close } = fixture(); draft.notes = 'edited'; guard.request();
  active.value = false; draft.password = ''; draft.notes = ''; await nextTick();
  expect(guard.pending.value).toBe(false); guard.discard(); expect(close).not.toHaveBeenCalled();
  active.value = true; await nextTick(); guard.request(); expect(close).toHaveBeenCalledOnce();
});
