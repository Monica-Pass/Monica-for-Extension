import { expect, it } from 'vitest';
import { createLoginItem } from './model';
import { applyItemSnapshot, createSnapshotReader } from './item-snapshot';

it('reuses unchanged rows across edits, reordering, insertions, removals and lifecycle moves', () => {
  const read = createSnapshotReader();
  const a = createLoginItem({ title: 'A' }), b = createLoginItem({ title: 'B' });
  const c = createLoginItem({ title: 'C' }), d = createLoginItem({ title: 'D' });
  const leaves = ['a', 'b', 'c'].map(id => ({ id }));
  const first = read([a, b, c], leaves, '', []);
  const unchanged = read([a, b, c], leaves, first.revision!, [a.id]);
  expect(unchanged).toEqual({ delta: true, items: [], revision: first.revision, lockedAutofillIds: [a.id] });
  const archived = { ...b, archivedAt: b.updatedAt };
  const edit = read([a, archived, c], [leaves[0], { id: 'edited' }, leaves[2]], first.revision!, []);
  expect(edit.items).toEqual([archived]);
  expect(edit.order).toBeUndefined();
  const current = applyItemSnapshot(edit, [a.id, b.id, c.id], { active: [a, b, c], archived: [], deleted: [] })!;
  expect(current.active[0]).toBe(a);
  expect(current.archived).toEqual([archived]);
  const moved = read([c, d, a], [leaves[2], { id: 'd' }, leaves[0]], edit.revision!, []);
  expect(moved.items).toEqual([d]);
  expect(applyItemSnapshot(moved, [], current)).toEqual({ active: [c, d, a], archived: [], deleted: [] });
  expect(applyItemSnapshot(moved, [], { ...current, active: [] })).toBeUndefined();
  const stale = read([c, d, a], [leaves[2], { id: 'd' }, leaves[0]], first.revision!, []);
  expect(stale.delta).toBeUndefined();
  expect(stale.items).toEqual([c, d, a]);
});
