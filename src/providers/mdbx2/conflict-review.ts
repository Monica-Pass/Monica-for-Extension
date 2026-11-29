import type { Mdbx2ConflictDecision, Mdbx2ConflictReview, Mdbx2ReviewedConflictResult } from './native-contract';

const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const token = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const fail = (): never => { throw new Error('MDBX conflict review response is invalid.'); };
const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : fail();

export function readConflictReview(input: unknown, conflictId: string): Mdbx2ConflictReview {
  const value = record(input);
  if (JSON.stringify(value).length > 512 * 1024 || value.version !== 1 || value.conflictId !== conflictId || !uuid(value.objectId) || !token(value.token)
    || typeof value.canMerge !== 'boolean' || typeof value.canKeepBoth !== 'boolean' || !Array.isArray(value.fields) || value.fields.length > 133) fail();
  const seen = new Set<string>();
  const fields = (value.fields as unknown[]).map(raw => {
    const field = record(raw);
    if (typeof field.id !== 'string' || !field.id.length || field.id.length > 520 || seen.has(field.id) || typeof field.mergeable !== 'boolean') fail();
    const id = field.id as string; seen.add(id);
    const json = (v: unknown): string | null => {
      if (v === null) return null;
      if (typeof v !== 'string' || v.length > 256 * 1024) return fail();
      // Validate for display, retain exact encoded text (including large numbers).
      try { JSON.parse(v); } catch { return fail(); }
      return v;
    };
    return { id, localJson: json(field.localJson), incomingJson: json(field.incomingJson), mergeable: field.mergeable as boolean };
  });
  return { version:1, conflictId, objectId:value.objectId as string, token:value.token as string, fields,
    canMerge:value.canMerge as boolean, canKeepBoth:value.canKeepBoth as boolean };
}
export function snapshotConflictDecision(input: Mdbx2ConflictDecision): Mdbx2ConflictDecision {
  if (!input || !uuid(input.operationId) || !uuid(input.conflictId) || !token(input.token)
    || !['local-wins','incoming-wins','merge','keep-both'].includes(input.choice) || !Array.isArray(input.incomingFields)
    || input.incomingFields.length > 129 || new Set(input.incomingFields).size !== input.incomingFields.length
    || input.incomingFields.some(f => typeof f !== 'string' || !f.length || f.length > 520)
    || input.choice !== 'merge' && input.incomingFields.length) fail();
  return { operationId:input.operationId, conflictId:input.conflictId, token:input.token, choice:input.choice, incomingFields:[...input.incomingFields] };
}
export function readReviewedConflictResult(input: unknown, decision: Mdbx2ConflictDecision): Mdbx2ReviewedConflictResult {
  const value = record(input);
  if (value.resolved !== true || typeof value.alreadyResolved !== 'boolean' || value.conflictId !== decision.conflictId
    || (decision.choice === 'keep-both' ? value.duplicateObjectId !== decision.operationId : value.duplicateObjectId !== null)) fail();
  return { resolved:true, alreadyResolved:value.alreadyResolved as boolean, conflictId:decision.conflictId, duplicateObjectId:value.duplicateObjectId as string | null };
}
