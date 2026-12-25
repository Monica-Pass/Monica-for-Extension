import type { LoginItem, SecureCustomField, VaultItem } from './model';
import { CONTENT_ORDER } from './password-content';

export const PASSWORD_TAGS_FIELD = 'monica.content.tags.v1';
const prefix = 'tags:';

/** Android PasswordTags.parse uses case-sensitive, first-occurrence order. */
export function parsePasswordTags(text: string): string[] {
  return [...new Set(text.split(/[,，;；\n\r]/).map(tag => tag.trim()).filter(Boolean))];
}

/** A same-named user field or an unsupported payload is never ours to replace. */
export function decodePasswordTags(value: unknown): string[] | undefined {
  if (typeof value !== 'string' || !value.startsWith(prefix)) return;
  try {
    const tags: unknown = JSON.parse(value.slice(prefix.length));
    if (Array.isArray(tags) && tags.every(tag => typeof tag === 'string' && tag.trim())) return tags;
  } catch { /* Preserve opaque custom fields. */ }
}

export function isPasswordTagsField(field: Pick<SecureCustomField, 'name' | 'value'>): boolean {
  return field.name === PASSWORD_TAGS_FIELD && decodePasswordTags(field.value) !== undefined;
}

export function readPasswordTags(fields: readonly SecureCustomField[]): string[] {
  return [...new Set(fields.flatMap(field => field.name === PASSWORD_TAGS_FIELD ? decodePasswordTags(field.value) ?? [] : []))];
}

export function nativeKeePassTags(item: VaultItem): string[] {
  if (!item.keepassEntryUuid) return [];
  return item.providerRefs.find(ref => ref.remoteId === item.keepassEntryUuid)?.keepassTags ?? [];
}

/** Callers supply the members of one explicit, vault-scoped password group. */
export function passwordProjectTags(members: readonly Pick<LoginItem, 'customFields'>[]): string[] {
  if (members.length === 1) return members[0].customFields?.length ? readPasswordTags(members[0].customFields) : [];
  return [...new Set(members.flatMap(member => readPasswordTags(member.customFields ?? [])))];
}

export function putPasswordTags(fields: readonly SecureCustomField[], tags: readonly string[], clearNative = false): SecureCustomField[] {
  const distinct = [...new Set(tags.filter(tag => tag.trim()))];
  const previous = fields.find(isPasswordTagsField);
  const result = fields.filter(field => !isPasswordTagsField(field)).flatMap(field => {
    if (distinct.length || field.name !== CONTENT_ORDER) return [field];
    const order = field.value.split(',');
    if (!order.includes('TAGS')) return [field];
    const value = order.filter(token => token !== 'TAGS').join(',');
    return value.trim() ? [{ ...field, value }] : [];
  });
  // A missing field leaves native KeePass properties alone. Only [] clears them.
  if (!distinct.length && !clearNative) return result;
  const updated: SecureCustomField = { ...previous, name: PASSWORD_TAGS_FIELD, value: prefix + JSON.stringify(distinct), protected: true };
  if (updated.fieldType !== undefined) updated.fieldType = 'HIDDEN';
  if (updated.type !== undefined) updated.type = 'hidden';
  result.push(updated);
  return result;
}
