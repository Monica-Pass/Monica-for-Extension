import { isLoginItem, type LoginItem, type VaultItem } from '../core/model';
import { customIconProjection } from '../core/custom-icon';
import { loginWebsiteOrigin } from '../core/website-icon';
import { createSiteMatcher } from '../core/matching';
import { autofillCredentialIdentities } from './credential-identity';
import { loginSummaryText, normalizedTextMatcher, normalizeSearchText } from './login-search';
import type { LoginMatchSummary } from '../runtime/messages';

export interface LoginSummaryQuery {
  page?: number;
  text?: string;
  passwordLabel?: string;
  excludeMatchingUrl?: string;
  /** Reuse a small already-validated match set; large sets use URL exclusion. */
  excludeIds?: string[];
}
export interface LoginSummaryPage { items: LoginMatchSummary[]; page: number; total: number; }
export const LOGIN_SUMMARY_PAGE_SIZE = 20;

export function normalizeLoginSummaryQuery(input: LoginSummaryQuery): LoginSummaryQuery {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('登录查询无效。');
  const { page = 1, text = '', passwordLabel = '{0}', excludeMatchingUrl, excludeIds } = input;
  if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000
    || typeof text !== 'string' || text.length > 1024
    || typeof passwordLabel !== 'string' || passwordLabel.length > 160
    || excludeMatchingUrl !== undefined && (typeof excludeMatchingUrl !== 'string' || excludeMatchingUrl.length > 8192)
    || excludeIds !== undefined && (!Array.isArray(excludeIds) || excludeIds.length > 100 || excludeIds.some(id => typeof id !== 'string' || id.length > 512))) {
    throw new Error('登录查询无效。');
  }
  return { page, text, passwordLabel, excludeMatchingUrl, excludeIds: excludeIds ? [...excludeIds] : undefined };
}

export function toMatchSummary(item: LoginItem, credentialIdentity?: LoginMatchSummary['credentialIdentity']): LoginMatchSummary {
  return { id: item.id, title: item.title, username: item.username, favorite: item.favorite, uris: item.uris,
    loginType: item.loginType, iconOrigin: loginWebsiteOrigin(item), ...customIconProjection(item),
    hasTotp: Boolean(item.totpSecret || item.boundTotpItemId), ...(credentialIdentity ? { credentialIdentity } : {}) };
}

/** Runs inside the authenticated read projection. Only the result leaves the vault cache. */
export function createLoginIndex(items: VaultItem[]) {
  const identities = autofillCredentialIdentities(items);
  const active = items.filter((item): item is LoginItem => isLoginItem(item) && !item.deletedAt && !item.archivedAt);
  let match: ReturnType<typeof createSiteMatcher> | undefined;
  let sorted: LoginItem[] | undefined;
  let last: { key: string; rows: LoginItem[] } | undefined;
  const texts = new Map<LoginItem, string>();
  let label = '{0}';

  function site(url: string) {
    match ??= createSiteMatcher(active);
    return match(url);
  }
  function searchText(item: LoginItem) {
    let text = texts.get(item);
    if (text === undefined) {
      text = normalizeSearchText(loginSummaryText({ title: item.title, username: item.username,
        uris: item.uris, credentialIdentity: identities[item.id] }, label));
      texts.set(item, text);
    }
    return text;
  }
  function summary(item: LoginItem) { return toMatchSummary(item, identities[item.id]); }
  function select(query?: LoginSummaryQuery): LoginMatchSummary[] | LoginSummaryPage {
    sorted ??= [...active].sort((left, right) => Number(right.favorite) - Number(left.favorite) || right.updatedAt.localeCompare(left.updatedAt));
    if (!query) return sorted.map(summary);
    const { text = '', passwordLabel = '{0}', excludeMatchingUrl, excludeIds } = query;
    const key = JSON.stringify([text, passwordLabel, excludeMatchingUrl, excludeIds]);
    if (last?.key !== key) {
      if (label !== passwordLabel) { texts.clear(); label = passwordLabel; }
      const excluded = new Set(excludeIds);
      const siteMatches = excludeMatchingUrl ? new Set(site(excludeMatchingUrl)) : undefined;
      const matches = normalizedTextMatcher(text);
      const rows = !excluded.size && !siteMatches && !matches ? sorted : sorted.filter(item =>
        !excluded.has(item.id) && !siteMatches?.has(item) && (!matches || matches(searchText(item))));
      last = { key, rows };
    }
    const total = last.rows.length;
    const page = Math.min(query.page || 1, Math.max(1, Math.ceil(total / LOGIN_SUMMARY_PAGE_SIZE)));
    return { page, total, items: last.rows.slice((page - 1) * LOGIN_SUMMARY_PAGE_SIZE, page * LOGIN_SUMMARY_PAGE_SIZE).map(summary) };
  }
  return { identities, site, select };
}

export function selectLoginSummaries(items: VaultItem[], query?: LoginSummaryQuery) {
  return createLoginIndex(items).select(query);
}
