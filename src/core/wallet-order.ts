export const walletKinds = ['card', 'identity', 'billing-address', 'payment-account'] as const;
export type WalletKind = typeof walletKinds[number];
export type WalletView = 'grid' | 'classic' | 'layered';

export function walletKind(value: unknown): WalletKind | undefined {
  return walletKinds.find(kind => kind === value);
}

export function orderedWallet<T extends { id: string }>(items: T[], order: readonly string[]) {
  if (!order.length) return items;
  const positions = new Map(order.map((id, index) => [id, index]));
  return [...items].sort((a, b) => (positions.get(a.id) ?? order.length) - (positions.get(b.id) ?? order.length));
}

/** Only the slots occupied by the displayed page participate in a move. */
export function reorderWallet(order: string[], visible: string[], from: string, to: string) {
  const slots = new Set(visible);
  const before = order.filter(id => slots.has(id));
  if (from === to || !slots.has(from) || !slots.has(to) || before.length !== visible.length
    || before.some((id, index) => id !== visible[index])) return order;
  const moved = [...visible];
  moved.splice(visible.indexOf(from), 1);
  moved.splice(visible.indexOf(to), 0, from);
  let index = 0;
  return order.map(id => slots.has(id) ? moved[index++] : id);
}
