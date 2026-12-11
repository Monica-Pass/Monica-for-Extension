import { parseLosslessJson } from '../../core/lossless-json';
import type { ProviderSourceRecord } from '../../core/model';
import { laterBitwardenRevision, sameBitwardenRevision } from './bitwarden-revision';
import { bitwardenProjectionBodySha256 } from './bitwarden-transfer-cipher';

export type BitwardenMetadataField = 'attachments' | 'folderId' | 'collectionIds';

/** A metadata response is not a read of the decrypted body. Advance the local
 * baseline only if its saved source and the server still agree on that body. */
export async function canAcknowledgeBitwardenMetadata(
  source: ProviderSourceRecord | undefined, raw: Record<string, unknown>,
  revisions: readonly (string | undefined)[], field: BitwardenMetadataField
): Promise<boolean> {
  if (source?.format !== 'bitwarden-cipher' || source.encoding !== 'json' || !revisions.length
    || !revisions.every(revision => sameBitwardenRevision(revision, source.revision))
    || !laterBitwardenRevision(raw.RevisionDate ?? raw.revisionDate, source.revision)) return false;
  try {
    const previous = parseLosslessJson(source.payload);
    if (!previous || typeof previous !== 'object' || Array.isArray(previous)) return false;
    const baseline = previous as Record<string, unknown>;
    if (!sameBitwardenRevision(baseline.RevisionDate ?? baseline.revisionDate, source.revision)
      || (raw.Id ?? raw.id) !== source.remoteId || (baseline.Id ?? baseline.id) !== source.remoteId
      || raw.DeletedDate || raw.deletedDate || baseline.DeletedDate || baseline.deletedDate) return false;
    const body = (cipher: Record<string, unknown>) => {
      const value = { ...cipher };
      // Personal ciphers have no collection memberships. A merged move response
      // records [] even when a later details response omits the nullable list.
      if (value.OrganizationId == null && value.organizationId == null &&
        [value.CollectionIds, value.collectionIds].every(ids => ids == null || Array.isArray(ids) && ids.length === 0)) {
        delete value.CollectionIds;
        delete value.collectionIds;
      }
      // API response discriminator and request-only echoes carry no item content.
      for (const name of [field, 'object', 'lastKnownRevisionDate', 'encryptedFor']) {
        delete value[name];
        delete value[name[0].toUpperCase() + name.slice(1)];
      }
      return bitwardenProjectionBodySha256(value);
    };
    return await body(baseline) === await body(raw);
  } catch {
    // Ambiguous, unsupported, or incomplete source: leave it to normal sync.
    return false;
  }
}
