import type { LoginItem, VaultItem } from '../core/model';
import { normalizedTextMatcher, normalizeSearchQuery, normalizeSearchText } from '../autofill/login-search';
import { itemSearchText } from './item-metadata';

/** Rows are immutable within a manager view. Only memoize ordinary logins without notes. */
export function createItemSearchText() {
  const texts = new WeakMap<LoginItem, string>();
  return (item: VaultItem) => {
    if (item.kind !== 'login' || item.notes || (item.loginType && item.loginType !== 'PASSWORD')) {
      return normalizeSearchText(itemSearchText(item));
    }
    let text = texts.get(item);
    if (text === undefined) {
      text = normalizeSearchText(itemSearchText(item));
      texts.set(item, text);
    }
    return text;
  };
}

/** Preserve vault order even when a group's first credential is later in the vault. */
export function createSectionSearch(items: VaultItem[], eligible: (item: VaultItem) => boolean,
  groups: Map<string, LoginItem[]> | undefined, text: (item: VaultItem) => string) {
  const members = new Map<LoginItem, LoginItem[]>();
  const rows = items.filter(item => {
    if (!groups || item.kind !== 'login') return eligible(item);
    const group = groups.get(item.id);
    if (!group || group[0] !== item) return false;
    if (group.length === 1) return eligible(item);
    const candidates = group.filter(eligible);
    if (candidates.length) members.set(group[0], candidates);
    return candidates.length > 0;
  });
  let previous = '';
  let results = rows;
  return (query: string) => {
    const next = normalizeSearchQuery(query);
    if (next === previous) return results;
    const matches = normalizedTextMatcher(next);
    const candidates = next.startsWith(previous) ? results : rows;
    results = matches ? candidates.filter(item => {
      const group = item.kind === 'login' && members.get(item);
      return group ? group.some(member => matches(text(member))) : matches(text(item));
    }) : rows;
    previous = next;
    return results;
  };
}
