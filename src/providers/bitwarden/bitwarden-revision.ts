/** SQL-backed Bitwarden timestamps are UTC even when the database serializer omits Z.
 * Date handles timezone offsets; retain the fraction separately so a 100 ns edit is visible. */
export function bitwardenRevision(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)?$/i.exec(raw);
  if (!match) return undefined;
  const instant = Date.parse(match[1] + (match[3] || 'Z'));
  if (!Number.isFinite(instant)) return undefined;
  const fraction = (match[2] || '').replace(/0+$/, '').padEnd(3, '0');
  return new Date(instant).toISOString().replace('.000Z', '.' + fraction + 'Z');
}

export function sameBitwardenRevision(left: unknown, right: unknown): boolean {
  const normalized = bitwardenRevision(left);
  return normalized !== undefined && normalized === bitwardenRevision(right);
}

/** Fixed fraction width preserves time ordering for revisions within one millisecond. */
export function laterBitwardenRevision(next: unknown, previous: unknown): boolean {
  const key = (raw: unknown) => bitwardenRevision(raw)?.replace(/\.(\d+)Z$/, (_, digits: string) => '.' + digits.padEnd(9, '0') + 'Z');
  const a = key(next), b = key(previous);
  return a !== undefined && b !== undefined && a > b;
}
