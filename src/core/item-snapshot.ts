import type { VaultItem } from './model';

export interface ItemSnapshot {
  items: VaultItem[];
  lockedAutofillIds: string[];
  revision?: string;
  delta?: boolean;
  order?: string[];
}

export interface ItemLists {
  active: VaultItem[];
  archived: VaultItem[];
  deleted: VaultItem[];
}

export function applyItemSnapshot(snapshot: ItemSnapshot, order: string[], current: ItemLists): ItemLists | undefined {
  const next: ItemLists = { active: [], archived: [], deleted: [] };
  function append(item: VaultItem) {
    if (item.deletedAt) next.deleted.push(item);
    else if (item.archivedAt) next.archived.push(item);
    else next.active.push(item);
  }
  if (snapshot.delta) {
    const byId = new Map<string, VaultItem>();
    for (const list of [current.active, current.archived, current.deleted, snapshot.items]) {
      for (const item of list) byId.set(item.id, item);
    }
    for (const id of snapshot.order ?? order) {
      const item = byId.get(id);
      if (!item) return undefined;
      append(item);
    }
  } else {
    for (const item of snapshot.items) append(item);
  }
  for (const key of ['active', 'archived', 'deleted'] as const) {
    if (current[key].length === next[key].length && next[key].every((item, i) => item === current[key][i])) {
      next[key] = current[key];
    }
  }
  return next;
}

/** Keep only the last ordered set of item and record IDs, never old item contents. */
export function createSnapshotReader() {
  let revision = '';
  let versions = new Map<string, string>();
  let current = new WeakSet<object>();
  return (items: VaultItem[], leaves: { id: string }[], since: string, lockedAutofillIds: string[]): ItemSnapshot => {
    if (current.has(leaves)) {
      return revision === since ? { items: [], lockedAutofillIds, revision, delta: true } : { items, lockedAutofillIds, revision };
    }
    const next = new Map<string, string>();
    const changed: VaultItem[] = [];
    const previousOrder = versions.keys();
    let reordered = versions.size !== items.length;
    for (const [index, item] of items.entries()) {
      const version = leaves[index].id;
      next.set(item.id, version);
      if (versions.get(item.id) !== version) changed.push(item);
      if (previousOrder.next().value !== item.id) reordered = true;
    }
    if (next.size !== items.length) {
      revision = '';
      versions.clear();
      current = new WeakSet();
      return { items, lockedAutofillIds };
    }
    const delta = Boolean(revision && revision === since);
    if (!revision || reordered || changed.length) revision = crypto.randomUUID();
    versions = next;
    current = new WeakSet([leaves]);
    if (!delta) return { items, lockedAutofillIds, revision };
    return { items: changed, lockedAutofillIds, revision, delta: true, ...(reordered ? { order: [...next.keys()] } : {}) };
  };
}
