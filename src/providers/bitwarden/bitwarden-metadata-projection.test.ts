import { describe, expect, it } from 'vitest';
import { createSourceRecord } from '../../core/source-records';
import { canAcknowledgeBitwardenMetadata } from './bitwarden-metadata-projection';
import { mergeBitwardenCipherProjection } from './bitwarden-cipher-codec';

const revision = '2026-08-08T01:00:00.0000001Z';
const cipher = { Id: 'login', Type: 1, Name: 'encrypted title', Notes: 'encrypted notes', FolderId: 'work',
  RevisionDate: revision, Login: { Username: 'encrypted username' }, FutureField: { opaque: true } };
const moved = { ...cipher, FolderId: null, RevisionDate: '2026-08-08T01:00:00.0000002Z' };
const source = () => createSourceRecord({ providerId: 'provider', remoteId: cipher.Id, revision, format: 'bitwarden-cipher',
  encoding: 'json', payload: JSON.stringify(cipher) });

describe('Bitwarden metadata acknowledgements', () => {
  it('recognizes the unchanged body in a local write merged with the official PascalCase response', async () => {
    const request = { type: 1, name: cipher.Name, notes: cipher.Notes, login: { username: cipher.Login.Username } };
    const acknowledged = mergeBitwardenCipherProjection(request, cipher);
    const saved = { ...await source(), payload: JSON.stringify(acknowledged) };
    const response = mergeBitwardenCipherProjection(cipher, moved, { folderId: undefined });
    expect(await canAcknowledgeBitwardenMetadata(saved, response, [revision], 'folderId')).toBe(true);
    expect(await canAcknowledgeBitwardenMetadata({ ...saved, payload: JSON.stringify({ ...acknowledged, notes: 'different ciphertext' }) },
      response, [revision], 'folderId')).toBe(false);
  });

  it('accepts the selected metadata change only against the original revision of every sibling', async () => {
    const saved = await source();
    expect(await canAcknowledgeBitwardenMetadata(saved, moved, [revision, revision], 'folderId')).toBe(true);
    expect(await canAcknowledgeBitwardenMetadata(saved, moved, [revision, '2026-08-08T01:00:00.000Z'], 'folderId')).toBe(false);
    expect(await canAcknowledgeBitwardenMetadata(saved, moved, [revision], 'attachments')).toBe(false);
    expect(await canAcknowledgeBitwardenMetadata(saved, { ...moved, RevisionDate: '2026-08-08T01:00:00.000Z' }, [revision], 'folderId')).toBe(false);
  });

  it('accepts omitted versus empty collections on personal attachment readback, but never drops a membership', async () => {
    const saved = { ...await source(), payload: JSON.stringify({ ...cipher, CollectionIds: [] }) };
    const uploaded = { ...cipher, RevisionDate: moved.RevisionDate, Attachments: [{ Id: 'file' }] };
    expect(await canAcknowledgeBitwardenMetadata(saved, uploaded, [revision], 'attachments')).toBe(true);
    expect(await canAcknowledgeBitwardenMetadata(saved, { ...uploaded, CollectionIds: ['team'] }, [revision], 'attachments')).toBe(false);
    expect(await canAcknowledgeBitwardenMetadata(saved, { ...uploaded, OrganizationId: 'another owner' }, [revision], 'attachments')).toBe(false);
  });

  it.each([{ Notes: 'changed remotely' }, { DeletedDate: revision }, { Id: 'different' },
    { FutureField: { opaque: false } }, { Attachments: [{ Id: 'other attachment' }] }])(
    'defers changes outside folder routing to normal sync', async patch => {
      expect(await canAcknowledgeBitwardenMetadata(await source(), { ...moved, ...patch }, [revision], 'folderId')).toBe(false);
    });
});
