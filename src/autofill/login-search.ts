import type { LoginMatchSummary } from '../runtime/messages';

export const normalizeSearchText = (value: string) => /[^\u0000-\u007f·\u4e00-\u9fff]/.test(value)
  ? value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  : value.toLowerCase();

export const normalizeSearchQuery = (query: string) => normalizeSearchText(query.trim());

/** Both the query and candidate text are already normalized. */
export function normalizedTextMatcher(normalizedQuery: string) {
  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  if (!terms.length) return undefined;
  return (text: string) => {
    for (const term of terms) if (!text.includes(term)) return false;
    return true;
  };
}

export function createTextMatcher(query: string) {
  const matches = normalizedTextMatcher(normalizeSearchQuery(query));
  return matches && ((value: string) => matches(normalizeSearchText(value)));
}

type SearchableLogin = Pick<LoginMatchSummary, 'title' | 'username' | 'uris' | 'credentialIdentity'>;
export function loginSummaryText(item: SearchableLogin, passwordLabel: string) {
  const identity = item.credentialIdentity;
  return [item.title, item.username, ...item.uris, identity?.groupLabel || '',
    identity?.passwordNumber ? passwordLabel.replace('{0}', String(identity.passwordNumber)) : ''].join('\n');
}

/** Search display fields only; never include notes, passwords or protected metadata. */
export function createLoginSummaryMatcher(query: string, passwordLabel = '{0}') {
  const matches = createTextMatcher(query);
  return (item: SearchableLogin): boolean => !matches || matches(loginSummaryText(item, passwordLabel));
}
