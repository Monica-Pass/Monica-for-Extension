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

type ListName = keyof ItemLists;
function listName(item: VaultItem): ListName {
  return item.deletedAt ? 'deleted' : item.archivedAt ? 'archived' : 'active';
}

// Save replies and snapshots are separate copies. Compare the entire plain
// record without serializing secrets or treating a timestamp as a revision.
function sameSnapshotValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length
      && left.every((value, i) => sameSnapshotValue(value, right[i]));
  }
  if (Object.getPrototypeOf(left) !== Object.prototype || Object.getPrototypeOf(right) !== Object.prototype) return false;
  const keys = Object.keys(left), other = Object.keys(right);
  return keys.length === other.length && keys.every((key, i) => key === other[i]
    && sameSnapshotValue((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]));
}

/** Positions stay valid across same-list replacements. A move shifts only two lists. */
export function indexItemLists(lists: ItemLists, order: string[]) {
  const positions = new Map<string, { list: ListName; index: number }>();
  const rank = new Map(order.map((id, i) => [id, i]));
  function track(key: ListName, rows: VaultItem[], start: number) {
    for (let i = start; i < rows.length; i++) positions.set(rows[i].id, { list: key, index: i });
  }
  for (const key of ['active', 'archived', 'deleted'] as const) track(key, lists[key], 0);
  if (positions.size !== order.length || rank.size !== order.length) return undefined;
  return (current: ItemLists, changes: VaultItem[]) => {
    const next = { ...current };
    function writable(key: ListName) {
      if (next[key] === current[key]) next[key] = current[key].slice();
      return next[key];
    }
    const edits: { before: VaultItem; after: VaultItem }[] = [];
    for (const after of changes) {
      const position = positions.get(after.id);
      if (!position) return undefined;
      const { list, index } = position;
      const before = next[list][index];
      if (before?.id !== after.id) return undefined;
      if (before.updatedAt === after.updatedAt && sameSnapshotValue(before, after)) continue;
      const target = listName(after);
      if (target === list) writable(list)[index] = after;
      else {
        const origin = writable(list), destination = writable(target);
        origin.splice(index, 1);
        let lo = 0, hi = destination.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (rank.get(destination[mid].id)! < rank.get(after.id)!) lo = mid + 1;
          else hi = mid;
        }
        destination.splice(lo, 0, after);
        track(list, origin, index);
        track(target, destination, lo);
      }
      edits.push({ before, after });
    }
    return { lists: next, edits };
  };
}

export function applyItemSnapshot(snapshot: ItemSnapshot, order: string[], current: ItemLists): ItemLists | undefined {
  const next: ItemLists = { active: [], archived: [], deleted: [] };
  function append(item: VaultItem) {
    next[listName(item)].push(item);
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
  const pending = new Map<string, number>();

  // Advance only across committed, position-preserving edits of the known base.
  function edited(before: { id: string }[], after: { id: string }[], index: number, id: string) {
    if (!current.has(before) || before.length !== after.length || versions.get(id) !== before[index]?.id) return;
    versions.set(id, after[index].id);
    pending.set(id, index);
    current = new WeakSet([after]);
  }
  function read(items: VaultItem[], leaves: { id: string }[], since: string, lockedAutofillIds: string[]): ItemSnapshot {
    if (current.has(leaves)) {
      const delta = revision === since;
      const changed = Array.from(pending.values(), index => items[index]);
      if (pending.size) revision = crypto.randomUUID();
      pending.clear();
      return delta ? { items: changed, lockedAutofillIds, revision, delta: true } : { items, lockedAutofillIds, revision };
    }
    // A batch write may follow an edit before a view has consumed it.
    for (const id of pending.keys()) versions.set(id, '');
    pending.clear();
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
  }
  return Object.assign(read, { edited });
}
