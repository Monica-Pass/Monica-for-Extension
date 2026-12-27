import { isLoginItem, type LoginItem, type VaultItem } from '../core/model';
import { customIconProjection } from '../core/custom-icon';
import { loginIdsWithOtp } from '../core/login-otp';
import { loginWebsiteOrigin } from '../core/website-icon';
import { createSiteMatcher } from '../core/matching';
import { passwordGroupKey } from '../core/password-groups';
import { autofillCredentialIdentities } from './credential-identity';
import { loginSummaryText, normalizedTextMatcher, normalizeSearchQuery, normalizeSearchText } from './login-search';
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

export function toMatchSummary(item: LoginItem, credentialIdentity: LoginMatchSummary['credentialIdentity'], hasTotp: boolean): LoginMatchSummary {
  return { id: item.id, title: item.title, username: item.username, favorite: item.favorite, uris: item.uris,
    loginType: item.loginType, iconOrigin: loginWebsiteOrigin(item), ...customIconProjection(item),
    hasTotp, ...(credentialIdentity ? { credentialIdentity } : {}) };
}

/** Runs inside the authenticated read projection. Only the result leaves the vault cache. */
export function createLoginIndex(items: VaultItem[]) {
  const identities = autofillCredentialIdentities(items);
  const totpLoginIds = loginIdsWithOtp(items);
  const active = items.filter((item): item is LoginItem => isLoginItem(item) && !item.deletedAt && !item.archivedAt);
  const positions = new Map(active.map((item, index) => [item.id, index]));
  const groups = new Map<string, Set<LoginItem>>();
  function addMember(item: LoginItem) {
    if (!item.passwordGroupId) return;
    const key = passwordGroupKey(item);
    const members = groups.get(key) ?? new Set<LoginItem>();
    members.add(item);
    groups.set(key, members);
  }
  active.forEach(addMember);
  let match: ReturnType<typeof createSiteMatcher> | undefined;
  let sorted: LoginItem[] | undefined;
  let last: { scope: string; text: string; rows: LoginItem[] } | undefined;
  const texts = new Map<LoginItem, string>();
  let label = '{0}';

  function compare(left: LoginItem, right: LoginItem) {
    return Number(right.favorite) - Number(left.favorite) || right.updatedAt.localeCompare(left.updatedAt)
      || positions.get(left.id)! - positions.get(right.id)!;
  }
  function insertionPoint(rows: LoginItem[], item: LoginItem) {
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compare(rows[mid], item) < 0) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function replace(before: VaultItem, after: VaultItem) {
    if (positions.size !== active.length || before.id !== after.id || !isLoginItem(after)) return false;
    const position = positions.get(after.id);
    if (position === undefined) return Boolean(after.deletedAt || after.archivedAt);
    if (active[position] !== before || after.deletedAt || after.archivedAt) return false;
    const prior = active[position];
    if (prior.totpSecret !== after.totpSecret || prior.boundTotpItemId !== after.boundTotpItemId
      // Only the provider and remote IDs participate in reverse OTP binding.
      || prior.providerRefs.length !== after.providerRefs.length
      || prior.providerRefs.some((ref, i) => ref.providerId !== after.providerRefs[i].providerId
        || ref.remoteId !== after.providerRefs[i].remoteId)) return false;
    if (sorted) {
      const old = insertionPoint(sorted, prior);
      if (sorted[old] !== prior) return false;
      sorted.splice(old, 1);
      sorted.splice(insertionPoint(sorted, after), 0, after);
    }
    if (match) match.replace(position, after);
    else active[position] = after;
    texts.delete(prior);
    last = undefined;
    if (prior.passwordGroupId || after.passwordGroupId) {
      const oldKey = passwordGroupKey(prior);
      const previous = groups.get(oldKey);
      previous?.delete(prior);
      if (!previous?.size) groups.delete(oldKey);
      addMember(after);
      const affected = [...new Set([oldKey, passwordGroupKey(after)])].flatMap(key => [...(groups.get(key) ?? [])]);
      delete identities[prior.id];
      for (const item of affected) {
        texts.delete(item);
        delete identities[item.id];
      }
      const refreshed = autofillCredentialIdentities(affected);
      for (const [id, identity] of Object.entries(refreshed)) {
        Object.defineProperty(identities, id, { value: identity, configurable: true, enumerable: true, writable: true });
      }
    }
    return true;
  }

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
  function hasTotp(id: string) { return totpLoginIds.has(id); }
  function summary(item: LoginItem) { return toMatchSummary(item, identities[item.id], hasTotp(item.id)); }
  function select(query?: LoginSummaryQuery): LoginMatchSummary[] | LoginSummaryPage {
    sorted ??= [...active].sort(compare);
    if (!query) return sorted.map(summary);
    const { text = '', passwordLabel = '{0}', excludeMatchingUrl, excludeIds } = query;
    const scope = JSON.stringify([passwordLabel, excludeMatchingUrl, excludeIds]);
    const next = normalizeSearchQuery(text);
    if (last?.scope !== scope || last.text !== next) {
      if (label !== passwordLabel) { texts.clear(); label = passwordLabel; }
      const narrow = last?.scope === scope && next.startsWith(last.text) ? last.rows : undefined;
      const excluded = new Set(narrow ? undefined : excludeIds);
      const siteMatches = !narrow && excludeMatchingUrl ? new Set(site(excludeMatchingUrl)) : undefined;
      const matches = normalizedTextMatcher(next);
      const candidates = narrow ?? sorted;
      const rows = !excluded.size && !siteMatches && !matches ? candidates : candidates.filter(item =>
        (!excluded.size || !excluded.has(item.id)) && !siteMatches?.has(item) && (!matches || matches(searchText(item))));
      last = { scope, text: next, rows };
    }
    const total = last.rows.length;
    const page = Math.min(query.page || 1, Math.max(1, Math.ceil(total / LOGIN_SUMMARY_PAGE_SIZE)));
    return { page, total, items: last.rows.slice((page - 1) * LOGIN_SUMMARY_PAGE_SIZE, page * LOGIN_SUMMARY_PAGE_SIZE).map(summary) };
  }
  return { identities, hasTotp, site, select, replace };
}

export function selectLoginSummaries(items: VaultItem[], query?: LoginSummaryQuery) {
  return createLoginIndex(items).select(query);
}
