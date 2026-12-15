import { expect, it, vi } from 'vitest';
import { createLoginItem } from '../core/model';
import { indexPasswordGroups } from '../core/password-groups';
import { createItemSearchText, createSectionSearch } from './item-search';

it('updates only the affected groups when a member moves or leaves the active list', () => {
  const [a, b, c, d] = ['one', 'one', 'two', 'three'].map((passwordGroupId, sortOrder) =>
    ({ ...createLoginItem({ title: String(sortOrder) }), passwordGroupId, sortOrder }));
  const index = indexPasswordGroups([a, b, c, d]);
  const untouched = index.byId.get(d.id);
  const moved = { ...a, passwordGroupId: 'two' };
  index.replace(a, moved);
  expect(index.byId.get(b.id)).toEqual([b]);
  expect(index.byId.get(c.id)).toEqual([moved, c]);
  index.replace(moved, { ...moved, archivedAt: moved.updatedAt });
  expect(index.byId.get(c.id)).toEqual([c]);
  expect(index.byId.has(a.id)).toBe(false);
  expect(index.byId.get(d.id)).toBe(untouched);
});

it('narrows and broadens grouped searches in vault order using only eligible members', () => {
  const member = { ...createLoginItem({ title: 'Café Nord' }), passwordGroupId: 'group', sortOrder: 2 };
  const first = createLoginItem({ title: 'Café Sud' });
  const cover = { ...createLoginItem({ title: 'Excluded' }), passwordGroupId: 'group', sortOrder: 1 };
  const rows = [member, first, cover];
  const text = vi.fn(createItemSearchText());
  const search = createSectionSearch(rows, item => item !== cover, indexPasswordGroups(rows).byId, text);
  expect(search('cafe')).toEqual([first, cover]);
  expect(search('cafe n')).toEqual([cover]);
  text.mockClear();
  expect(search('cafe nord')).toEqual([cover]);
  expect(text).toHaveBeenCalledTimes(1);
  expect(search('cafe')).toEqual([first, cover]);
  expect(search('excluded')).toEqual([]);
  expect(search('')).toEqual([first, cover]);
});
