import type { LoginItem, ProviderAccount, VaultItem } from '../core/model';
import { passwordGroupKey } from '../core/password-groups';
import type { Mdbx2RestoreBatchRequest } from '../core/mdbx2-restore-batch-journal';
import type { PasswordProjectRestoreStatus, PasswordProjectRestoreRequest } from '../background/password-project-restore';
import { readKeePassProjectRestoreRequest } from '../core/keepass-project-restore';

export function deletedPasswordCohorts(items: VaultItem[], providers: ProviderAccount[]) {
  const kinds = new Map(providers.map(provider => [provider.id, provider.kind]));
  const groups = new Map<string, { count: number; deleted: LoginItem[] }>();
  for (const item of items) {
    if (item.kind !== 'login' || !item.passwordGroupId || item.providerRefs.length !== 1) continue;
    const kind = kinds.get(item.providerRefs[0].providerId);
    if (kind !== 'keepass' && (kind !== 'mdbx2' || !item.deletedAt)) continue;
    // KeePass checks the complete project size. MDBX2 restores one deletion batch.
    const key = kind === 'keepass' ? passwordGroupKey(item) : JSON.stringify([passwordGroupKey(item), item.deletedAt]);
    const group = groups.get(key) ?? { count: 0, deleted: [] };
    group.count++;
    if (item.deletedAt) group.deleted.push(item);
    groups.set(key, group);
  }
  const byId = new Map<string, LoginItem[]>();
  for (const { count, deleted } of groups.values()) {
    if (count > 100) continue;
    deleted.sort((a, b) => a.id.localeCompare(b.id));
    for (const item of deleted) byId.set(item.id, deleted);
  }
  return byId;
}

export function projectRestoreRequest(items: LoginItem[], anchorItemId: string): Mdbx2RestoreBatchRequest;
export function projectRestoreRequest(items: LoginItem[], anchorItemId: string, keepass: true, project: LoginItem[]): PasswordProjectRestoreRequest;
export function projectRestoreRequest(items: LoginItem[], anchorItemId: string, keepass?: true, project?: LoginItem[]): PasswordProjectRestoreRequest {
  if (keepass) return readKeePassProjectRestoreRequest({ backend: 'keepass', operationId: crypto.randomUUID(), anchorItemId,
    providerId: items[0].providerRefs[0].providerId, expected: Object.fromEntries(project!.map(item => [item.id, item.updatedAt])), restoreIds: items.map(item => item.id) });
  return { operationId: crypto.randomUUID(), anchorItemId, providerId: items[0].providerRefs[0].providerId, deletedAt: items[0].deletedAt!,
    expected: Object.fromEntries(items.map(item => [item.id, item.updatedAt])) };
}

interface RestoreClient {
  restorePasswordProject(input: PasswordProjectRestoreRequest, confirmed: true): Promise<PasswordProjectRestoreStatus>;
  listPasswordProjectRestores(operationId?: string): Promise<PasswordProjectRestoreStatus[]>;
}
/** A terminal receipt settles response loss. Missing status never authorizes a new request. */
export async function saveProjectRestore(client: RestoreClient, request: PasswordProjectRestoreRequest): Promise<PasswordProjectRestoreStatus> {
  try { return await client.restorePasswordProject(request, true); }
  catch (cause) {
    const receipts = await client.listPasswordProjectRestores(request.operationId).catch(() => undefined);
    const completed = receipts?.find(row => row.operationId === request.operationId && row.status === 'completed');
    if (completed) return completed;
    throw cause;
  }
}
