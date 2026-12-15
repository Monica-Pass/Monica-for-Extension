import type { LoginItem, VaultItem } from "./model";
import { readProjectCredential } from "./project-credentials";

function orderMembers(items: LoginItem[]): LoginItem[] {
  if (items.length < 2) return items;
  const metadata = items.map(item => readProjectCredential(item.customFields));
  // Keep legacy/unknown/mixed groups stable. Metadata never establishes membership.
  const known = metadata.every(value => value !== undefined)
    && new Set(metadata.map(value => value?.passwordId)).size === items.length;
  const byId = new Map(items.map((item, index) => [item.id, metadata[index]]));
  return [...items].sort((a, b) => {
    const left = byId.get(a.id); const right = byId.get(b.id);
    const credentialOrder = known && left && right
      ? left.groupOrder - right.groupOrder || left.passwordOrder - right.passwordOrder : 0;
    return credentialOrder || (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
      || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  });
}

/** The scope is the database, never title/account/URL or the storage folder. */
export function passwordGroupKey(item: LoginItem): string {
  if (!item.passwordGroupId) return `item:${item.id}`;
  const scope = item.providerRefs.map(ref => ref.providerId).sort().join("\u0000") || "local";
  return JSON.stringify([scope, item.mdbxDatabaseId ?? null, item.keepassDatabaseId ?? null, item.passwordGroupId]);
}
export function passwordGroupsByKey(items: LoginItem[], selected?: ReadonlySet<string>) {
  const groups = new Map<string, LoginItem[]>();
  for (const item of items) {
    const key = passwordGroupKey(item);
    if (selected && !selected.has(key)) continue;
    const group = groups.get(key) || [];
    group.push(item); groups.set(key, group);
  }
  for (const [key, members] of groups) groups.set(key, orderMembers(members));
  return groups;
}
export function groupedPasswords(items: LoginItem[]): LoginItem[][] {
  return [...passwordGroupsByKey(items).values()];
}

/** A manager view holds one ordered member list per active password group. */
export function indexPasswordGroups(items: LoginItem[]) {
  const groups = passwordGroupsByKey(items);
  const byId = new Map<string, LoginItem[]>();
  for (const members of groups.values()) for (const item of members) byId.set(item.id, members);
  function put(key: string, members: LoginItem[]) {
    if (!members.length) { groups.delete(key); return; }
    groups.set(key, members);
    for (const item of members) byId.set(item.id, members);
  }
  function replace(before: VaultItem, after: VaultItem) {
    const next = after.kind === 'login' && !after.deletedAt && !after.archivedAt ? after : undefined;
    const nextKey = next && passwordGroupKey(next);
    if (before.kind === 'login' && !before.deletedAt && !before.archivedAt) {
      const key = passwordGroupKey(before);
      const remaining = (byId.get(before.id) ?? []).filter(item => item.id !== before.id);
      byId.delete(before.id);
      if (next && key === nextKey) {
        remaining.push(next);
        put(key, orderMembers(remaining));
        return;
      }
      put(key, orderMembers(remaining));
    }
    if (next && nextKey) {
      put(nextKey, orderMembers([...(groups.get(nextKey) ?? []), next]));
    }
  }
  return { groups, byId, replace };
}
export function passwordGroupMembers(item: LoginItem, items: readonly VaultItem[]): LoginItem[] {
  const key = passwordGroupKey(item);
  return orderMembers(items.filter((candidate): candidate is LoginItem => candidate.kind === "login" && !candidate.deletedAt && passwordGroupKey(candidate) === key));
}
export function expandPasswordGroupSelection(ids: string[], items: VaultItem[]): string[] {
  const selected = new Set(ids); const keys = new Set(items.filter((item): item is LoginItem => selected.has(item.id) && item.kind === "login").map(passwordGroupKey));
  return items.filter(item => selected.has(item.id) || item.kind === "login" && !item.deletedAt && keys.has(passwordGroupKey(item))).map(item => item.id);
}
