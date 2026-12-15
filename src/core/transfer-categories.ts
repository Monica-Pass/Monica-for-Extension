import type { VaultItem } from './model';

// Categories select entire records, not individual fields within an accepted record.
export const TRANSFER_CATEGORIES = ['logins', 'otp', 'passkeys', 'wallet', 'notes', 'tokens', 'other'] as const;
export type TransferCategory = typeof TRANSFER_CATEGORIES[number];
export const WIRE_TYPES: Record<TransferCategory, readonly string[]> = {
  logins: ['login', 'ssh-key'], otp: ['totp', 'steam-mafile'], passkeys: ['passkey'],
  wallet: ['card', 'identity', 'document-ref', 'billing-address', 'payment-account'],
  notes: ['note'], tokens: ['api-token'], other: ['folder', 'vault-metadata']
};
export function validCategories(value: unknown): value is TransferCategory[] {
  return Array.isArray(value) && value.length <= TRANSFER_CATEGORIES.length && new Set(value).size === value.length
    && value.every(v => TRANSFER_CATEGORIES.includes(v));
}
export function importCategory(item: VaultItem): TransferCategory {
  switch (item.kind) {
    case 'login': return 'logins';
    case 'totp': return 'otp';
    case 'passkey': return 'passkeys';
    case 'secure-note': return 'notes';
    case 'api-token': return 'tokens';
    case 'card': case 'identity': case 'billing-address': case 'payment-account': return 'wallet';
    case 'opaque': return 'other';
  }
}
export function selectedWireTypes(selection?: readonly TransferCategory[]): string[] | undefined {
  if (!selection || selection.length === TRANSFER_CATEGORIES.length) return undefined;
  return TRANSFER_CATEGORIES.filter(v => selection.includes(v)).flatMap(v => WIRE_TYPES[v]);
}

/** A file preview already holds independent copies. Do not leave a new copy
 * pointing to another preview item that the user chose not to import. */
export function selectedFileItems(items: readonly VaultItem[], selection: readonly TransferCategory[]): VaultItem[] {
  const excluded = new Set(items.filter(item => !selection.includes(importCategory(item))).map(item => item.id));
  return items.filter(item => !excluded.has(item.id)).map(item => {
    if (item.kind !== 'login') return item;
    const links = ['boundTotpItemId', 'boundNoteEntryId', 'ssoRefLogicalId'] as const;
    if (!links.some(key => item[key] && excluded.has(item[key]))) return item;
    const copy = { ...item };
    for (const key of links) if (copy[key] && excluded.has(copy[key])) delete copy[key];
    return copy;
  });
}
