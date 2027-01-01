import type { LoginItem, ProviderAccount } from '../core/model';
import { canonicalJson } from '../core/digest';

function loginContent(item: LoginItem) {
  // Manual import assigns a new ID and save time and detaches Android routing.
  const { id: _id, updatedAt: _saved, providerRefs: _refs, categoryId: _category, replicaGroupId: _replica, ...content } = item;
  return canonicalJson(content);
}

/** Display only. Never join provider references or expand an operation to the other copy. */
export function webDavLoginCopies(items: LoginItem[], providers: ProviderAccount[]) {
  const copies = new Map<string, LoginItem>();
  const sources = new Set(providers.filter(p => p.kind === 'monica-webdav' && p.enabled).map(p => p.id));
  if (!sources.size) return copies;

  const local = new Map<string, LoginItem | null>();
  const synced = new Map<string, LoginItem | null>();
  for (const item of items) {
    if (item.loginType !== 'PASSWORD' || !item.createdAt || item.passwordGroupId || item.deletedAt || item.archivedAt
      || item.passkeyBindings || item.keepassPasskey || item.passwordHistoryIncomplete || item.imagePaths?.length
      || item.boundNoteId != null || item.boundNoteEntryId || item.boundTotpItemId || item.ssoRefEntryId != null || item.ssoRefLogicalId) continue;
    const [ref] = item.providerRefs;
    if (ref && (item.providerRefs.length !== 1 || !sources.has(ref.providerId) || !ref.remoteId
      || item.id !== `android:${ref.providerId}:${ref.remoteId}`)) continue;
    const index = ref ? synced : local;
    const key = JSON.stringify([item.createdAt, item.title, item.username]);
    // A second candidate on either side makes the correspondence ambiguous.
    index.set(key, index.has(key) ? null : item);
  }
  for (const [key, original] of local) {
    const remote = synced.get(key);
    if (original && remote && loginContent(original) === loginContent(remote)) copies.set(original.id, remote);
  }
  return copies;
}
