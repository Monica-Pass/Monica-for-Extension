import { encode } from 'cborg';
import { parseLosslessJson } from '../../core/lossless-json';
import { field } from './bitwarden-account-keys';
import { check, decodeKey, DOCUMENT, DOCUMENT_KEY, encodeKey, freshKey, keyHex, LEGACY_KEY, open, seal, unpack, XAES } from './bitwarden-cose';
import { decryptBitwardenBytes, decryptBitwardenString, encryptBitwardenBytes, encryptBitwardenString, type BitwardenSymmetricKey as Key } from './bitwarden-crypto';

type Row = Record<string, unknown>;
const sections = ['', 'login', 'secureNote', 'card', 'identity', 'sshKey'];
const sensitive = ['name', 'notes', 'fields', 'passwordHistory', ...sections.slice(1)];
const textFields = ['', 'username password totp', '', 'cardholderName brand number expMonth expYear code',
  'title firstName middleName lastName address1 address2 address3 city state postalCode country company email phone ssn username passportNumber licenseNumber', 'privateKey publicKey fingerprint'];
const fido = 'credentialId keyType keyAlgorithm keyCurve keyValue rpId userHandle userName rpName userDisplayName creationDate counter discoverable';
function row(value: unknown): Row {
  check(value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Uint8Array));
  return value as Row;
}
function plain(value: unknown, depth = 0): unknown {
  check(depth < 32);
  if (value instanceof Map) return Object.fromEntries(Array.from(value, ([k, v]) => {
    check(typeof k === 'string' && !['__proto__', 'constructor', 'prototype'].includes(k));
    return [k, plain(v, depth + 1)];
  }));
  if (Array.isArray(value)) return value.map(v => plain(v, depth + 1));
  check(value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isSafeInteger(value));
  return value;
}
function rows(value: unknown) {
  if (value == null) return [];
  check(Array.isArray(value));
  return value.map(row);
}
async function wrap(key: Key, owner: Key) {
  const bytes = encodeKey(key, !!owner.modern);
  try { return owner.modern ? await seal(bytes, owner, 101) : await encryptBitwardenBytes(bytes, owner); }
  finally { bytes.fill(0); }
}
export async function readDocument(value: string, key: Key) {
  check(value.length <= 2 * 1024 * 1024);
  const container = row(parseLosslessJson(value));
  const { format_version, wrapped_cek, envelope } = container;
  check(Object.keys(container).length === 3 && format_version === 1 && typeof wrapped_cek === 'string' && typeof envelope === 'string');
  const opened = wrapped_cek.startsWith('7.') ? await open(wrapped_cek, key, 101, LEGACY_KEY) : undefined;
  const raw = opened?.bytes ?? await decryptBitwardenBytes(wrapped_cek, key);
  try {
    const cek = decodeKey(raw, opened?.format === 101, true);
    try {
      const data = await open(envelope, cek, DOCUMENT);
      try {
        const document = row(plain(unpack(data.bytes)));
        check(document.version === '1' && typeof row(document.content).name === 'string');
        return document;
      } finally { data.bytes.fill(0); }
    } finally { cek.encKey.fill(0); cek.macKey.fill(0); }
  } finally { raw.fill(0); }
}
export async function writeDocument(document: Row, key: Key) {
  const cek = freshKey(DOCUMENT_KEY), encoded = encode(document);
  try {
    const envelope = await seal(encoded, cek, DOCUMENT);
    check(cek.modern);
    cek.modern.operations = [4];
    return JSON.stringify({ format_version: 1, wrapped_cek: await wrap(cek, key), envelope });
  } finally { cek.encKey.fill(0); encoded.fill(0); }
}
// Keep the field codec as the single mapper for vault models. The projection is
// local to this call. Only the authenticated sealed document goes to the server.
async function transform(input: Row, type: number, key: Key, reading: boolean, previous: Row = {}) {
  const section = sections[type];
  check(section);
  const data = row(input[reading ? 'typeData' : section]);
  const original = row(previous.typeData ?? {});
  const output = { ...previous }, detail: Row = { ...original };
  if (reading) check(data.type === section);
  else detail.type = section;
  async function text(value: unknown) {
    if (value == null) return null;
    check(typeof value === 'string');
    return reading ? encryptBitwardenString(value, key) : decryptBitwardenString(value, key);
  }
  output.name = await text(input.name); output.notes = await text(input.notes);
  check(typeof output.name === 'string');
  for (const name of textFields[type].split(' ').filter(Boolean)) {
    const legacy = name === 'fingerprint' ? 'keyFingerprint' : name;
    detail[reading ? legacy : name] = await text(data[reading ? name : legacy]);
  }
  if (type === 2) {
    check(data[reading ? 'secureNoteType' : 'type'] === 0);
    detail[reading ? 'type' : 'secureNoteType'] = 0;
  }
  async function list(source: unknown, old: unknown, identity: string, names: string, copied: string[]) {
    const remaining = rows(old);
    const known = [...names.split(' '), ...copied];
    const opaque = (entry: Row) => Object.keys(entry).some(n => !known.includes(n));
    const result: Row[] = [];
    for (const entry of rows(source)) {
      const mapped: Row = {};
      for (const name of names.split(' ')) {
        const value = entry[name];
        if (name === 'counter' || name === 'discoverable') {
          const scalar = reading ? value : await text(value);
          if (name === 'counter') check((reading ? Number.isSafeInteger(scalar) : typeof scalar === 'string' && /^\d+$/.test(scalar)) && Number(scalar) >= 0 && Number(scalar) <= 0xffffffff);
          else check(reading ? typeof scalar === 'boolean' : scalar === 'true' || scalar === 'false');
          mapped[name] = reading ? await text(String(scalar)) : name === 'counter' ? Number(scalar) : scalar === 'true';
        } else if (!reading && name === 'creationDate' && typeof value === 'string' && Number.isFinite(Date.parse(value))) mapped[name] = value;
        else mapped[name] = await text(value);
      }
      for (const name of copied) mapped[name] = entry[name] ?? null;
      if (identity === 'name') check([0, 1, 2, 3].includes(mapped.type as number));
      const matches = remaining.filter(r => r[identity] === mapped[identity]);
      check(matches.length <= 1 || !matches.some(opaque));
      if (matches.length) remaining.splice(remaining.indexOf(matches[0]), 1);
      result.push({ ...matches[0], ...mapped });
    }
    check(!remaining.some(opaque));
    return result;
  }
  if (type === 1) {
    detail.passwordRevisionDate = data.passwordRevisionDate ?? null;
    detail.uris = await list(data.uris, original.uris, 'uri', 'uri', ['match']);
    detail.fido2Credentials = await list(data.fido2Credentials, original.fido2Credentials, 'credentialId', fido, []);
  }
  output[reading ? section : 'typeData'] = detail;
  output.fields = await list(input.fields, previous.fields, 'name', 'name value', ['type', 'linkedId']);
  output.passwordHistory = await list(input.passwordHistory, previous.passwordHistory, 'lastUsedDate', 'password', ['lastUsedDate']);
  return output;
}
// Cross-vault projection cannot carry unknown document-only attributes. Reject
// them before preparing a write, while normal edits merge them in place.
function assertPortable(document: Row, type: number) {
  function only(value: Row, names: string) {
    const allowed = new Set(names.split(' '));
    check(Object.keys(value).every(name => allowed.has(name)));
  }
  only(document, 'version content');
  const content = row(document.content), detail = row(content.typeData);
  only(content, 'name notes typeData fields passwordHistory');
  only(detail, `type ${textFields[type]} ` + (type === 1
    ? 'passwordRevisionDate uris fido2Credentials autofillOnPageLoad httpAuthenticationEnabled'
    : type === 2 ? 'secureNoteType' : ''));
  for (const name of ['autofillOnPageLoad', 'httpAuthenticationEnabled']) check(detail[name] == null || detail[name] === false);
  for (const entry of rows(content.fields)) only(entry, 'name value type linkedId');
  for (const entry of rows(content.passwordHistory)) only(entry, 'password lastUsedDate');
  for (const entry of rows(detail.uris)) only(entry, 'uri match');
  for (const entry of rows(detail.fido2Credentials)) only(entry, fido);
}
// Older Vaultwarden responses duplicate the typed section and common fields
// in Data. Never interpret that copy as a second source of credentials or
// echo stale ciphertext on edit. A sealed document has no outer name.
export function withoutLegacyMirror(raw: Row): Row {
  const data = field(raw, 'data');
  check(field(raw, 'partialData') == null);
  if (data == null || field(raw, 'name') == null) return raw;
  const type = field(raw, 'type');
  check(typeof type === 'number' && Number.isInteger(type) && type > 0 && type < sections.length);
  const section = sections[type];
  for (const other of sections.slice(1)) if (other !== section) check(field(raw, other) == null);
  const detail = row(field(raw, section));
  if (typeof data === 'string') check(data.length <= 2 * 1024 * 1024);
  const mirror = row(typeof data === 'string' ? parseLosslessJson(data) : data);
  const name = field(mirror, 'name');
  check(typeof name === 'string' && name.length > 0 && name === field(raw, 'name'));
  const expected = new Map<string, unknown>();
  for (const key of ['name', 'notes', 'fields', 'passwordHistory']) expected.set(key.toLowerCase(), field(raw, key));
  for (const [key, value] of Object.entries(detail)) {
    const lower = key.toLowerCase();
    check(!expected.has(lower));
    expected.set(lower, value);
  }
  const seen = new Set<string>();
  for (const [key, value] of Object.entries(mirror)) {
    const lower = key.toLowerCase();
    check(!seen.has(lower) && !['format_version', 'wrapped_cek', 'envelope'].includes(lower));
    seen.add(lower);
    const original = expected.get(lower);
    check(original !== undefined && JSON.stringify(value) === JSON.stringify(original));
  }
  return Object.fromEntries(Object.entries(raw).filter(([key]) => key.toLowerCase() !== 'data'));
}

export async function project(raw: Row, key: Key, transferFieldKey?: Key) {
  raw = withoutLegacyMirror(raw);
  const data = field(raw, 'data');
  if (data == null) return { raw };
  check(typeof data === 'string' && sensitive.every(n => field(raw, n) == null));
  const document = await readDocument(data, key);
  if (transferFieldKey) assertPortable(document, Number(field(raw, 'type')));
  const outer = Object.fromEntries(Object.entries(raw).filter(([name]) => ![...sensitive, 'data'].some(n => n.toLowerCase() === name.toLowerCase())));
  return { raw: { ...outer, ...await transform(row(document.content), Number(field(raw, 'type')), transferFieldKey ?? key, true) }, document };
}
export async function encodeProjected(key: Key, preserved: Row | undefined, encodeFields: (raw?: Row) => Promise<Row>) {
  const create = !preserved && key.modern?.algorithm === XAES;
  const source = preserved && await project(preserved, key);
  const request = await encodeFields(source?.raw);
  if (!create && !source?.document) return request;
  if (source?.document) check(request.type === field(preserved!, 'type'));
  return sealProjected(request, key, key, source?.document);
}

export async function sealProjected(request: Row, fieldKey: Key, key: Key, previous?: Row) {
  const create = !previous;
  const document = previous ?? { version: '1', content: {} };
  const content = await transform(request, Number(request.type), fieldKey, false, row(document.content));
  for (const name of sensitive) delete request[name];
  const item = create ? freshKey() : key;
  try {
    if (create) {
      request.key = await wrap(item, key);
      request.encryptedByKeyId = await keyHex(key);
    }
    request.data = await writeDocument({ ...document, content }, item);
    return request;
  } finally { if (create) item.encKey.fill(0); }
}
