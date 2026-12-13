import type { LoginMatchSummary } from '../runtime/messages';

const normalize = (value: string) => /[^\u0000-\u007f·\u4e00-\u9fff]/.test(value)
  ? value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  : value.toLowerCase();

export function createTextMatcher(query: string) {
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length) return undefined;
  return (value: string) => {
    const text = normalize(value);
    for (const term of terms) if (!text.includes(term)) return false;
    return true;
  };
}

/** Search display fields only; never include notes, passwords or protected metadata. */
export function createLoginSummaryMatcher(query: string, passwordLabel = '{0}') {
  const matches = createTextMatcher(query);
  return (item: Pick<LoginMatchSummary, 'title' | 'username' | 'uris' | 'credentialIdentity'>): boolean => {
    if (!matches) return true;
    const identity = item.credentialIdentity;
    return matches([item.title, item.username, ...item.uris, identity?.groupLabel || '',
      identity?.passwordNumber ? passwordLabel.replace('{0}', String(identity.passwordNumber)) : ''].join('\n'));
  };
}
