import { expect, it, vi } from 'vitest';
import { createLoginItem } from '../core/model';
import { groupedPasswords } from '../core/password-groups';
import { createItemSearchText, createSectionSearch } from './item-search';

it('narrows and broadens grouped searches in vault order using only eligible members', () => {
  const member = { ...createLoginItem({ title: 'Café Nord' }), passwordGroupId: 'group', sortOrder: 2 };
  const first = createLoginItem({ title: 'Café Sud' });
  const cover = { ...createLoginItem({ title: 'Excluded' }), passwordGroupId: 'group', sortOrder: 1 };
  const rows = [member, first, cover];
  const text = vi.fn(createItemSearchText());
  const search = createSectionSearch(rows, item => item !== cover, groupedPasswords(rows), text);
  expect(search('cafe')).toEqual([first, cover]);
  expect(search('cafe n')).toEqual([cover]);
  text.mockClear();
  expect(search('cafe nord')).toEqual([cover]);
  expect(text).toHaveBeenCalledTimes(1);
  expect(search('cafe')).toEqual([first, cover]);
  expect(search('excluded')).toEqual([]);
  expect(search('')).toEqual([first, cover]);
});
