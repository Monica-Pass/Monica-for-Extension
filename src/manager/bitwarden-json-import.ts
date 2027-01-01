import { assertWritableBitwardenPasskey, bitwardenMatchType, isStandardBitwardenUrlField } from '../providers/bitwarden/bitwarden-cipher-codec';
import { ANDROID_URL_RULE_FIELD } from '../core/url-rules';
import { bitwardenAlgorithm, bitwardenPrivateKey, assertBitwardenPasskeyPublicKey } from '../providers/bitwarden/bitwarden-passkey-public-key';
import { bitwardenCurve } from '../passkey/registration-policy';
import { decodeBitwardenCredentialId, toBitwardenCredentialId } from '../passkey/source-policy';
import { parsePortablePasskeyPrivateKey } from '../passkey/private-key-portability';
import type { PasskeyItem, VaultItem } from "../core/model";
import { normalizeImportedVaultItem } from "./import-items";

type JsonRecord = Record<string, unknown>;

/**
 * Converts Bitwarden's unencrypted JSON export into ordinary Monica items.
 * The export is intentionally detached from Bitwarden: imported items are
 * local records and must never inherit a provider reference or remote ID.
 */
export function isPlainBitwardenExport(value: unknown): value is JsonRecord & { items: unknown[] } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const root = value as JsonRecord;
  return root.encrypted === false && Array.isArray(root.items) && root.items.some(isBitwardenCipher);
}

export async function importPlainBitwardenJson(value: JsonRecord) {
  const items: VaultItem[] = [];
  let skipped = 0, skippedPasskeys = 0;
  if (!isPlainBitwardenExport(value)) return { items, skipped, skippedPasskeys };
  const folders = new Map<string, string>();
  for (const folder of asArray(value.folders)) {
    const record = asRecord(folder);
    const id = text(record.id);
    const name = text(record.name).trim();
    if (id && name) folders.set(id, name);
  }

  for (const entry of value.items) {
    const raw = asRecord(entry);
    if (!isBitwardenCipher(raw)) { skipped++; continue; }
    const normalized = normalizeImportedVaultItem(toMonicaItem(raw, folders));
    if (!normalized || normalized.kind === 'opaque') { skipped++; continue; }
    const fido = asRecord(raw.login).fido2Credentials;
    if (fido == null || Array.isArray(fido) && !fido.length) { items.push(normalized); continue; }
    // A passkey-only export has an empty login wrapper, not a second account.
    if (normalized.kind !== 'login' || normalized.username || normalized.password || normalized.notes || normalized.totpSecret
      || normalized.customFields.length || normalized.uris.length || normalized.sshKeyData) items.push(normalized);
    if (normalized.kind !== 'login' || !Array.isArray(fido)) { skippedPasskeys++; continue; }
    for (const credential of fido) {
      try {
        const item = fromFido(asRecord(credential), normalized);
        await assertBitwardenPasskeyPublicKey(item.publicKey, item);
        items.push(item);
      } catch {
        skippedPasskeys++;
      }
    }
  }
  if (!items.length && skippedPasskeys) throw invalid();
  return { items, skipped, skippedPasskeys };
}

function isBitwardenCipher(value: unknown): value is JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const raw = value as JsonRecord;
  const type = Number(raw.type);
  return Number.isInteger(type) && type >= 1 && type <= 5 && typeof raw.name === "string";
}

function toMonicaItem(raw: JsonRecord, folders: Map<string, string>): JsonRecord {
  const type = Number(raw.type);
  const now = new Date().toISOString();
  const createdAt = date(raw.creationDate, now);
  const updatedAt = date(raw.revisionDate, createdAt);
  const base: JsonRecord = {
    id: crypto.randomUUID(),
    title: text(raw.name).trim() || "未命名导入项目",
    favorite: raw.favorite === true,
    notes: text(raw.notes),
    createdAt,
    updatedAt,
    deletedAt: optionalDate(raw.deletedDate),
    categoryName: folders.get(text(raw.folderId)),
    providerRefs: []
  };

  if (type === 1) {
    const login = asRecord(raw.login);
    const uriRules = asArray(login.uris).flatMap((entry) => {
      const uri = asRecord(entry);
      const value = text(uri.uri).trim();
      return value ? [{ uri: value, matchType: bitwardenMatchType(uri.match) }] : [];
    });
    const fields = asArray(raw.fields).map(asRecord);
    const carriers = fields.filter(field => text(field.name).trim() === ANDROID_URL_RULE_FIELD);
    const redundant = carriers.length === 1 && isStandardBitwardenUrlField(carriers[0], text(carriers[0].value));
    return {
      ...base,
      kind: "login",
      username: text(login.username),
      password: text(login.password),
      uris: uriRules.map((rule) => rule.uri),
      uriRules,
      totpSecret: optional(login.totp),
      customFields: customFields(redundant ? fields.filter(field => field !== carriers[0]) : fields),
      ...sshMetadata(login)
    };
  }

  if (type === 2) {
    return { ...base, kind: "secure-note", content: text(raw.notes), customFields: customFields(raw.fields) };
  }

  if (type === 3) {
    const card = asRecord(raw.card);
    return {
      ...base,
      kind: "card",
      cardholderName: text(card.cardholderName),
      number: text(card.number),
      expiryMonth: text(card.expMonth),
      expiryYear: text(card.expYear),
      securityCode: text(card.code),
      brand: optional(card.brand),
      cardType: "CREDIT",
      customFields: customFields(raw.fields)
    };
  }

  if (type === 4) {
    const identity = asRecord(raw.identity);
    const passportNumber = optional(identity.passportNumber);
    const licenseNumber = optional(identity.licenseNumber);
    const ssn = optional(identity.ssn);
    const firstName = text(identity.firstName);
    const middleName = text(identity.middleName);
    const lastName = text(identity.lastName);
    const fullName = [firstName, middleName, lastName].filter(Boolean).join(" ");
    return {
      ...base,
      kind: "identity",
      documentType: passportNumber ? "PASSPORT" : licenseNumber ? "DRIVER_LICENSE" : ssn ? "SOCIAL_SECURITY" : "OTHER",
      documentNumber: passportNumber || licenseNumber || ssn || "",
      firstName,
      middleName,
      lastName,
      fullName,
      documentTitle: optional(identity.title),
      company: optional(identity.company),
      username: optional(identity.username),
      email: optional(identity.email),
      phone: optional(identity.phone),
      ssn,
      passportNumber,
      licenseNumber,
      address: {
        fullName,
        company: text(identity.company),
        streetAddress: text(identity.address1),
        apartment: text(identity.address2),
        city: text(identity.city),
        stateProvince: text(identity.state),
        postalCode: text(identity.postalCode),
        country: text(identity.country),
        phone: text(identity.phone),
        email: text(identity.email)
      },
      customFields: customFields(raw.fields)
    };
  }

  const ssh = asRecord(raw.sshKey || raw.SshKey);
  return {
    ...base,
    kind: "login",
    username: "",
    password: "",
    uris: [],
    uriRules: [],
    customFields: customFields(raw.fields),
    loginType: "SSH_KEY",
    sshKeyData: JSON.stringify({
      algorithm: inferSshAlgorithm(text(ssh.publicKey)),
      keySize: 0,
      publicKeyOpenSsh: text(ssh.publicKey),
      privateKeyOpenSsh: text(ssh.privateKey),
      fingerprintSha256: text(ssh.keyFingerprint || ssh.fingerprint),
      comment: "",
      format: "OPENSSH"
    })
  };
}

function customFields(value: unknown): JsonRecord[] {
  return asArray(value).flatMap((entry) => {
    const field = asRecord(entry);
    const name = text(field.name).trim() || "未命名字段";
    const type = Number(field.type);
    return [{ name, value: text(field.value), protected: type === 1, ...(type === 2 ? { fieldType: "BOOLEAN" } : {}) }];
  });
}

function sshMetadata(login: JsonRecord): JsonRecord {
  const ssh = asRecord(login.sshKey);
  if (!Object.keys(ssh).length) return {};
  return {
    loginType: "SSH_KEY",
    sshKeyData: JSON.stringify({
      algorithm: inferSshAlgorithm(text(ssh.publicKey)),
      keySize: 0,
      publicKeyOpenSsh: text(ssh.publicKey),
      privateKeyOpenSsh: text(ssh.privateKey),
      fingerprintSha256: text(ssh.keyFingerprint || ssh.fingerprint),
      comment: "",
      format: "OPENSSH"
    })
  };
}

function inferSshAlgorithm(publicKey: string): string {
  const prefix = publicKey.trim().split(/\s+/, 1)[0];
  return prefix === "ssh-rsa" ? "RSA" : prefix === "ssh-ed25519" ? "ED25519" : prefix.startsWith("ecdsa-") ? "ECDSA" : "UNKNOWN";
}

function asArray(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function asRecord(value: unknown): JsonRecord { return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {}; }
function text(value: unknown): string { return value == null ? "" : typeof value === "string" ? value : String(value); }
function optional(value: unknown): string | undefined { const result = text(value); return result ? result : undefined; }
function date(value: unknown, fallback: string): string { const parsed = Date.parse(text(value)); return Number.isNaN(parsed) ? fallback : new Date(parsed).toISOString(); }
function optionalDate(value: unknown): string | undefined { const result = date(value, ""); return result || undefined; }

const invalid = () => new Error('所选 Passkey 没有可用私钥或算法不受支持。');
function fromFido(raw: JsonRecord, parent: VaultItem): PasskeyItem {
  const curve = text(raw.keyCurve);
  const algorithm = bitwardenAlgorithm(text(raw.keyAlgorithm), curve);
  const privateKeyPkcs8 = bitwardenPrivateKey(algorithm, text(raw.keyType), curve, text(raw.keyValue));
  const credentialId = decodeBitwardenCredentialId(text(raw.credentialId)), rpId = text(raw.rpId);
  const signCount = Number(raw.counter ?? 0);
  if (!curve || !credentialId || !rpId || !privateKeyPkcs8 || raw.extensions || raw.fido2_extensions || raw.fido2Extensions
    || raw.backupEligible === false || !Number.isInteger(signCount) || signCount < 0 || signCount > 0xffffffff) throw invalid();
  return { kind: 'passkey', id: crypto.randomUUID(), providerRefs: [], title: text(raw.rpName) || parent.title, notes: '',
    favorite: parent.favorite, createdAt: date(raw.creationDate, parent.createdAt), updatedAt: parent.updatedAt, deletedAt: parent.deletedAt,
    credentialId, rpId, rpName: text(raw.rpName), userName: text(raw.userName), userDisplayName: text(raw.userDisplayName),
    userHandle: text(raw.userHandle), algorithm, keyAlgorithm: 'ECDSA', privateKeyPkcs8, publicKey: text(raw.publicKey),
    signCount, backupEligible: true, backupState: false, discoverable: String(raw.discoverable) !== 'false',
    userVerificationRequired: true, sourceMode: 'browser-local' };
}

export async function exportBitwardenPasskeys(items: VaultItem[]) {
  const rows = [];
  for (const item of items) {
    if (item.kind !== 'passkey') throw invalid();
    assertWritableBitwardenPasskey(item);
    if (item.signCount || item.signCountHighWaterMark) throw new Error('无法无损复制带有正计数的 Passkey。');
    await assertBitwardenPasskeyPublicKey(item.publicKey, item);
    const keyValue = parsePortablePasskeyPrivateKey(item.privateKeyPkcs8)!.pkcs8Base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const credential = { credentialId: toBitwardenCredentialId(item.credentialId), keyType: 'public-key', keyAlgorithm: 'ECDSA',
      keyCurve: bitwardenCurve(item.algorithm), keyValue, rpId: item.rpId, rpName: item.rpName, userHandle: item.userHandle,
      userName: item.userName, userDisplayName: item.userDisplayName, discoverable: String(item.discoverable), counter: '0', creationDate: item.createdAt };
    rows.push({ id: crypto.randomUUID(), type: 1, name: item.title, favorite: item.favorite, creationDate: item.createdAt,
      revisionDate: item.updatedAt, login: { fido2Credentials: [credential] } });
  }
  return { encrypted: false, folders: [], items: rows };
}
