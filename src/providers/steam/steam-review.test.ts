import { expect, it } from 'vitest';
import { parseSteamInventoryPage } from './steam-market';
import { steamConfirmationText, type SteamConfirmation } from './steam-network';
import { filterSteamConfirmations, filterSteamInventory, submitSteamReview } from './steam-review';

const rows: SteamConfirmation[] = ['Trade', 'Market', 'Market'].map((type, i) => ({
  id: String(i), nonce: 'fixture', type, headline: 'Example', summary: 'Fixture', imageUrl: '', creationTime: 0
}));

it('matches wear by asset, preserves decimals and omits malformed or unrelated values', () => {
  const { items } = parseSteamInventoryPage({
    descriptions: [{ classid: '5', instanceid: '0', name: 'Example', tradable: 1, marketable: 0 }],
    assets: [1, 2, 3].map(assetid => ({ appid: assetid === 3 ? 440 : 730, contextid: '2', classid: '5', instanceid: '0', assetid: String(assetid) })),
    asset_properties: ['3', '2', '1'].map(assetid => ({ assetid, properties: [{ propertyid: 2, float_value: assetid === '2' ? '1.1' : '0.0023001' }] }))
  });
  expect(items.map(row => row.wear)).toEqual(['0.0023001', undefined, undefined]);
  expect(filterSteamInventory(items, '0023001', true, false)).toEqual([items[0]]);
  expect(filterSteamInventory(items, '', false, true)).toEqual([]);
});

it('extracts bounded plain text and excludes active markup', () => {
  expect(steamConfirmationText('<body><p>Offer</p><script>skip()</script><div>A &amp; B</div></body>')).toBe('Offer\nA & B');
  expect(steamConfirmationText('<p>' + 'a'.repeat(32001) + '</p>')).toBeUndefined();
  expect(steamConfirmationText('<body><form>hidden</form></body>')).toBeUndefined();
});

it('reviews only the matching type and stops on an uncertain decision or a closed view', async () => {
  expect(filterSteamConfirmations(rows, 'example', 'Market').items).toEqual(rows.slice(1));
  const attempted: string[] = [], completed: string[] = [];
  const respond = async (row: SteamConfirmation) => { attempted.push(row.id); return row !== rows[1]; };
  const done = (row: SteamConfirmation) => completed.push(row.id);
  expect(await submitSteamReview(rows, () => true, respond, done)).toBe(false);
  expect(await submitSteamReview(rows, () => false, respond, done)).toBe(false);
  expect(attempted).toEqual(['0', '1']);
  expect(completed).toEqual(['0']);
});
