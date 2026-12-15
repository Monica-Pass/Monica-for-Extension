import { expect, it } from 'vitest';
import { createLoginItem } from './model';
import { applyItemSnapshot, createSnapshotReader, indexItemLists } from './item-snapshot';

it('coalesces committed edits and preserves them across an intervening batch reorder', () => {
  const read = createSnapshotReader();
  const a = createLoginItem({ title: 'A' }), b = createLoginItem({ title: 'B' });
  const before = [{ id: 'a' }, { id: 'b' }];
  const first = read([a, b], before, '', []);
  const once = [{ id: 'a1' }, before[1]], twice = [{ id: 'a2' }, before[1]];
  read.edited(before, once, 0, a.id);
  read.edited(once, twice, 0, a.id);
  const edited = { ...a, title: 'A2' };
  const delta = read([edited, b], twice, first.revision!, []);
  expect(delta.items).toEqual([edited]);
  expect(delta.delta).toBe(true);
  expect(read([edited, b], twice, first.revision!, []).items).toEqual([edited, b]);
  const third = [{ id: 'a3' }, before[1]];
  read.edited(twice, third, 0, a.id);
  const latest = { ...a, title: 'A3' };
  const reordered = read([b, latest], [before[1], third[0]], delta.revision!, []);
  expect(reordered.items).toEqual([latest]);
  expect(reordered.order).toEqual([b.id, a.id]);
});

it('patches same-list edits and moves in original vault order without changing the prior view', () => {
  const [a, b, c] = ['A', 'B', 'C'].map(title => createLoginItem({ title }));
  const lists = { active: [a, b, c], archived: [], deleted: [] };
  const patch = indexItemLists(lists, [a.id, b.id, c.id])!;
  const edited = { ...b, title: 'edited' };
  const first = patch(lists, [edited])!.lists;
  expect(first.active).toEqual([a, edited, c]);
  expect(first.archived).toBe(lists.archived);
  expect(lists.active[1]).toBe(b);
  const moved = patch(first, [c, a].map(row => ({ ...row, deletedAt: row.updatedAt })))!.lists;
  expect(moved.deleted.map(item => item.id)).toEqual([a.id, c.id]);
  expect(patch(moved, [c, a])!.lists).toEqual(first);
});

it('reuses confirmed saves but applies concurrent changes even with the same timestamp', () => {
  const a = createLoginItem({ title: 'A' }), b = createLoginItem({ title: 'B' });
  const lists = { active: [a, b], archived: [], deleted: [] };
  const patch = indexItemLists(lists, [a.id, b.id])!;
  const saved = { ...a, providerRefs: [{ providerId: 'source', revision: '1' }] };
  const current = patch(lists, [saved])!.lists;
  const confirmed = patch(current, [structuredClone(saved)])!;
  expect(confirmed.edits).toEqual([]);
  expect(confirmed.lists.active).toBe(current.active);
  const changed = { ...b, archivedAt: b.updatedAt };
  const mixed = patch(current, [structuredClone(saved), changed])!;
  expect(mixed.edits).toEqual([{ before: b, after: changed }]);
  expect(mixed.lists.active[0]).toBe(saved);
  expect(mixed.lists.archived).toEqual([changed]);
  const newer = structuredClone(saved);
  newer.providerRefs[0].revision = '2';
  expect(patch(mixed.lists, [newer])!.lists.active[0]).toBe(newer);
});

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
