import type { SteamInventoryItem } from './steam-market';
import type { SteamConfirmation } from './steam-network';

export function filterSteamInventory(items: SteamInventoryItem[], query: string, tradableOnly: boolean, marketableOnly: boolean) {
  const needle = query.trim().toLocaleLowerCase();
  return items.filter(item => (!tradableOnly || item.tradable) && (!marketableOnly || item.marketable) &&
    (!needle || [item.name, item.marketHashName, item.type, item.exterior, item.wear, item.assetId]
      .some(field => field?.toLocaleLowerCase().includes(needle))));
}

export function steamConfirmationType(row: SteamConfirmation) {
  return row.typeName || row.type || '—';
}

export function filterSteamConfirmations(rows: SteamConfirmation[], query: string, selectedType: string) {
  const needle = query.trim().toLocaleLowerCase();
  const matches = rows.filter(row => !needle || [row.id, row.headline, row.summary, row.type, row.typeName]
    .some(field => field?.toLocaleLowerCase().includes(needle)));
  const counts = new Map<string, number>();
  for (const row of matches) {
    const type = steamConfirmationType(row);
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  const activeType = counts.has(selectedType) ? selectedType : '';
  return {
    counts, activeType, total: matches.length,
    items: activeType ? matches.filter(row => steamConfirmationType(row) === activeType) : matches
  };
}

/** Stop at the first unknown outcome. Never repeat a completed or uncertain write. */
export async function submitSteamReview(rows: SteamConfirmation[], current: () => boolean,
  respond: (row: SteamConfirmation) => Promise<boolean>, completed: (row: SteamConfirmation) => void) {
  for (const row of rows) {
    if (!current() || !await respond(row)) return false;
    completed(row);
  }
  return true;
}
