import type { HomePreferences } from "./home-preferences";
import { DEFAULT_AUTO_LOCK_MINUTES } from './auto-lock';

export type VaultItemKind =
  | "login"
  | "secure-note"
  | "totp"
  | "card"
  | "identity"
  | "billing-address"
  | "payment-account"
  | "api-token"
  | "opaque"
  | "passkey";

export type ProviderKind = "local" | "monica-webdav" | "bitwarden" | "mdbx2" | "mdbx-legacy" | "keepass";

export interface ProviderReference {
  providerId: string;
  remoteId?: string;
  remoteFolderId?: string;
  /** Bitwarden organization Ciphers can belong to more than one Collection. */
  remoteCollectionIds?: string[];
  /** Native labels on non-login KDBX entries, scoped to this source. */
  keepassTags?: string[];
  revision?: string;
  etag?: string;
}

export type LoginUriMatchType = "default" | "base-domain" | "host" | "domain" | "starts-with" | "exact" | "regex" | "never";

export interface LoginUriRule {
  uri: string;
  matchType: LoginUriMatchType;
}

export interface SecureCustomField {
  name: string;
  value: string;
  protected: boolean;
  fieldType?: "TEXT" | "HIDDEN" | "BOOLEAN";
  type?: "text" | "hidden" | "boolean";
}

/**
 * Verbatim copy of the remote record an item came from, so fields Monica has no model for survive a
 * local edit. `format` and `encoding` are open strings on purpose: a build that predates a provider
 * must still carry that provider's envelopes through untouched rather than drop them.
 */
export interface ProviderSourceRecord {
  providerId: string;
  itemId?: string;
  remoteId: string;
  revision?: string;
  format: string;
  encoding: string;
  payload: string;
  contentHash: string;
}

export interface VaultItemBase {
  id: string;
  kind: VaultItemKind;
  title: string;
  favorite: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  archivedAt?: string;
  categoryId?: number;
  categoryName?: string;
  sortOrder?: number;
  imagePaths?: string[];
  boundNoteId?: number;
  /** Android native note logical ID; Room IDs must never be used across vaults. */
  boundNoteEntryId?: string;
  replicaGroupId?: string;
  keepassDatabaseId?: number;
  keepassGroupPath?: string;
  keepassEntryUuid?: string;
  keepassGroupUuid?: string;
  mdbxDatabaseId?: number;
  mdbxFolderId?: string;
  providerRefs: ProviderReference[];
}

export interface LoginItem extends VaultItemBase {
  /** Read-only summary of a native credential sharing this KeePass entry. */
  keepassPasskey?: Pick<PasskeyItem, 'rpId' | 'rpName' | 'userName' | 'userDisplayName' | 'algorithm'>;
  kind: "login";
  username: string;
  password: string;
  uris: string[];
  uriRules?: LoginUriRule[];
  totpSecret?: string;
  /** Android boundPasswordId resolves to this link; empty means explicitly unlinked, absent permits legacy lookup. */
  boundTotpItemId?: string;
  customFields: SecureCustomField[];
  /** Encrypted local marker: this Bitwarden Cipher completed the Android-compatible field adapter. */
  bitwardenCustomFieldsVersion?: 1;
  /** Derived from an acknowledged Bitwarden response; local item IDs may stay unchanged. */
  bitwardenCipherId?: string;
  /** Derived encrypted marker for truthful SSH UI and format-preserving writes. */
  bitwardenSshKeyMode?: "native" | "fallback";
  loginType?: "PASSWORD" | "SSO" | "WIFI" | "SSH_KEY" | "GPG_KEY" | "API_KEY" | "BARCODE" | "STEAM_MAFILE";
  /** Explicit Android membership, scoped to the source vault; never inferred from content. */
  passwordGroupId?: string;
  /** Android display-stack cover; never establishes password-project membership. */
  isGroupCover?: boolean;
  ssoProvider?: string;
  ssoRefEntryId?: number;
  /** Stable password logical identity; numeric ssoRefEntryId is only a Room projection. */
  ssoRefLogicalId?: string;
  appPackageName?: string;
  appName?: string;
  email?: string;
  phone?: string;
  addressLine?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  country?: string;
  creditCardNumber?: string;
  creditCardHolder?: string;
  creditCardExpiry?: string;
  creditCardCVV?: string;
  passkeyBindings?: string;
  sshKeyData?: string;
  wifiMetadata?: string;
  barcodeData?: string;
  customIconType?: string;
  customIconValue?: string;
  customIconUpdatedAt?: number;
  /** Android Bitwarden Steam carrier metadata, decrypted from its marked maFile attachment. */
  steamAccountName?: string;
  steamDisplayName?: string;
  steamDeviceId?: string;
  steamSharedSecretBase64?: string;
  steamId?: string;
  steamAccessToken?: string;
  steamRefreshToken?: string;
  steamLoginSecure?: string;
  steamRevocationCode?: string;
  steamIdentitySecret?: string;
  steamTokenGid?: string;
  steamRawJson?: string;
  /** Android password_history.json entries, encrypted with the containing Monica vault. */
  passwordHistory?: PasswordHistoryRecord[];
  /** The source retains history rows this client cannot project or decrypt. */
  passwordHistoryIncomplete?: boolean;
}

export interface PasswordHistoryRecord {
  password: string;
  lastUsedAt: string;
}

export interface SecureNoteItem extends VaultItemBase {
  kind: "secure-note";
  content: string;
  tags?: string[];
  isMarkdown?: boolean;
  customFields?: SecureCustomField[];
}

/** Android native `api-token` objects. Payload and label extensions stay encrypted verbatim. */
export interface ApiTokenItem extends VaultItemBase {
  kind: "api-token";
  provider: string;
  apiBase: string;
  token: string;
  customFields: Array<SecureCustomField & { id?: number | string }>;
  apiTokenPayload?: string;
  apiTokenMetadata?: string;
}

export interface TotpItem extends VaultItemBase {
  kind: "totp";
  secret: string;
  issuer?: string;
  accountName?: string;
  /** Monica Android's OTP discriminator. STEAM uses the Steam Guard alphabet. */
  otpType?: "TOTP" | "HOTP" | "STEAM" | "YANDEX" | "MOTP";
  counter?: number | string;
  pin?: string;
  pinLength?: number;
  link?: string;
  associatedApp?: string;
  customIconType?: string;
  customIconValue?: string;
  customIconUpdatedAt?: number;
  boundPasswordId?: number;
  categoryId?: number;
  keepassDatabaseId?: number;
  steamFingerprint?: string;
  steamDeviceId?: string;
  steamSerialNumber?: string;
  steamSharedSecretBase64?: string;
  steamId?: string;
  steamAccessToken?: string;
  steamRefreshToken?: string;
  steamLoginSecure?: string;
  steamRevocationCode?: string;
  steamIdentitySecret?: string;
  steamTokenGid?: string;
  steamRawJson?: string;
  algorithm: "SHA1" | "SHA256" | "SHA512";
  digits: number;
  period: number;
}

export interface CardItem extends VaultItemBase {
  kind: "card";
  cardholderName: string;
  cardholderFirstName?: string;
  cardholderMiddleName?: string;
  cardholderLastName?: string;
  number: string;
  expiryMonth: string;
  expiryYear: string;
  securityCode: string;
  brand?: string;
  billingAddressId?: string;
  bankName?: string;
  cardType?: "CREDIT" | "DEBIT" | "PREPAID";
  billingAddress?: string;
  nickname?: string;
  validFromMonth?: string;
  validFromYear?: string;
  pin?: string;
  iban?: string;
  swiftBic?: string;
  routingNumber?: string;
  accountNumber?: string;
  branchCode?: string;
  currency?: string;
  customerServicePhone?: string;
  customFields?: SecureCustomField[];
  cardFace?: CardFaceConfig | null;
  /** Android wallet presentation metadata; retain unknown section keys and their order. */
  editorSectionOrder?: string[];
}

export type CardFaceLayout = 'Brand' | 'Bank' | 'Ticket' | 'Poster' | 'Badge' | 'Rail';

export interface CardFaceConfig {
  imageAttachmentName?: string | null;
  displayMode: "ALL" | "CARD_NUMBER_ONLY" | "HIDDEN";
  showBrandIcon: boolean;
  hideSubtitle?: boolean;
  hideFooterStart?: boolean;
  hideFooterEnd?: boolean;
  autoMatch?: boolean;
  brightness?: number;
  blur?: number;
  layout?: CardFaceLayout;
  weight?: number;
  width?: number;
  [key: string]: unknown;
}

export interface IdentityItem extends VaultItemBase {
  kind: "identity";
  documentType: "ID_CARD" | "PASSPORT" | "DRIVER_LICENSE" | "SOCIAL_SECURITY" | "OTHER";
  documentNumber: string;
  firstName: string;
  middleName: string;
  lastName: string;
  fullName: string;
  district?: string;
  homeEmail?: string;
  homePhone?: string;
  workEmail?: string;
  workPhone?: string;
  /** DocumentData.title is the person's prefix, independent of the record title. */
  documentTitle?: string;
  birthDate?: string;
  issuedDate?: string;
  expiryDate?: string;
  issuedBy?: string;
  nationality?: string;
  additionalInfo?: string;
  company?: string;
  username?: string;
  ssn?: string;
  passportNumber?: string;
  licenseNumber?: string;
  address3?: string;
  email?: string;
  phone?: string;
  address?: Partial<AddressFields>;
  customFields?: SecureCustomField[];
  cardFace?: CardFaceConfig | null;
  /** Android wallet presentation metadata; independent of custom-field ordering. */
  editorSectionOrder?: string[];
  /** Android wallet pass presentation template; unknown values remain editable as metadata. */
  walletTemplate?: string;
  /** Android wallet pass fields, kept as strings so leading zeros and time-zone text survive. */
  walletFields?: Record<string, string>;
}

export interface AddressFields {
  firstName?: string;
  middleName?: string;
  lastName?: string;
  addressLine3?: string;
  district?: string;
  homeEmail?: string;
  homePhone?: string;
  workEmail?: string;
  workPhone?: string;
  fullName: string;
  company: string;
  streetAddress: string;
  apartment: string;
  city: string;
  stateProvince: string;
  postalCode: string;
  country: string;
  phone: string;
  email: string;
}

export interface BillingAddressItem extends VaultItemBase, AddressFields {
  kind: "billing-address";
  isDefault?: boolean;
  customFields?: SecureCustomField[];
  cardFace?: CardFaceConfig | null;
}

export interface PaymentAccountItem extends VaultItemBase {
  kind: "payment-account";
  paymentType: string;
  provider: string;
  accountName: string;
  accountHolderName: string;
  email: string;
  phone: string;
  username: string;
  accountId: string;
  maskedAccountNumber: string;
  linkedCardLast4?: string;
  routingNumber: string;
  iban: string;
  swiftBic: string;
  website: string;
  currency: string;
  billingAddress?: string;
  paymentNotes?: string;
  isDefault?: boolean;
  customFields?: SecureCustomField[];
}

export interface PasskeyItem extends VaultItemBase {
  kind: "passkey";
  credentialId: string;
  rpId: string;
  rpName: string;
  userHandle: string;
  userName: string;
  userDisplayName: string;
  /** COSE algorithm identifier. Unknown future values are preserved but never used for signing. */
  algorithm: number;
  /** Original Bitwarden KeyAlgorithm text, retained for lossless round-trips. */
  keyAlgorithm?: string;
  publicKey: string;
  /** PKCS#8, or Android's protected monica-passkey-blobs-v1 bundle. Never unwrap in key-only exporters. */
  privateKeyPkcs8?: string;
  /** Non-secret projection of an unresolved device reference; never grants signing capability. */
  keyMaterialHint?: "device-reference";
  /** Persisted source counter. Independent/file-backed assertions use zero without rewriting it. */
  signCount: number;
  /** Local history of observed counters; an unconfirmed local increment does not advance it. */
  signCountHighWaterMark?: number;
  /** Registration-time backup eligibility must stay stable when a key moves between clients. */
  backupEligible?: boolean;
  backupState?: boolean;
  discoverable: boolean;
  userVerificationRequired?: boolean;
  transports?: string[];
  aaguid?: string;
  /** Installation-local statistics; these do not trigger provider writes. */
  lastUsedAt?: string;
  useCount?: number;
  iconUrl?: string;
  boundPasswordId?: number;
  passkeyMode?: "LEGACY" | "BW_COMPAT" | "KEEPASS_COMPAT";
  sourceMode: "browser-local" | "bitwarden" | "android-metadata-only";
}

/** Protected generic disclosure. It never enters credential or editor adapters. */
export interface OpaqueItem extends VaultItemBase {
  kind: "opaque";
  nativeType: string;
  payloadSchemaVersion: number;
  originalPayload?: string;
  readOnlyReason: string;
}

export type VaultItem = LoginItem | SecureNoteItem | TotpItem | CardItem | IdentityItem | BillingAddressItem | PaymentAccountItem | ApiTokenItem | PasskeyItem | OpaqueItem;

export interface ProviderAccount {
  id: string;
  kind: ProviderKind;
  name: string;
  enabled: boolean;
  isDefaultSaveTarget: boolean;
  config: Record<string, unknown>;
  lastSyncAt?: string;
  lastError?: string;
  /** A successful authenticated sync returned no records while a prior baseline exists. */
  requiresEmptyRemoteConfirmation?: boolean;
  /** Count-only compatibility state; raw provider records remain in encrypted source envelopes. */
  compatibility?: {
    preservedUnsupportedRecords: number;
    unreadableRecords: number;
  };
}

export interface PendingMutation {
  id: string;
  providerId: string;
  itemId: string;
  operation: "create" | "update" | "delete";
  createdAt: string;
  attempts: number;
  lastError?: string;
  /** Explicit user restore of an existing KDBX entry; never inferred from an edit. */
  keepassRestore?: true;
}

export type ProviderMutationReceiptStage = "prepared" | "attempted" | "committed";

/**
 * Encrypted, restart-safe provider write journal. It contains only routing,
 * operation identity and fingerprints; provider tokens, keys and plaintext
 * item payloads remain outside the receipt.
 */
export interface ProviderMutationReceipt {
  version: 1;
  providerId: string;
  mutationId: string;
  itemId: string;
  operation: PendingMutation["operation"];
  stage: ProviderMutationReceiptStage;
  intentFingerprint: string;
  /** Absent means the original string-based fingerprint. Never reinterpret an attempted receipt. */
  fingerprintVersion?: 1 | 2;
  remoteId?: string;
  baseRevision?: string;
  attemptCount: number;
  attemptedAt?: string;
  committedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderConflictInput {
  itemId: string;
  reason: string;
  /** Recovery retained data that ordinary refresh must not silently discard. */
  requiresExplicitResolution?: true;
  /** Local write/upload failed and the item was never confirmed on the remote server. */
  uploadFailed?: true;
  /** A complete provider read observed this previously bound remote ID missing. */
  remoteDeletedId?: string;
  nativeReview?: true;
  nativeReviewed?: true;
  nativePending?: true;
  nativeStopped?: true;
  local?: VaultItem;
  remote?: VaultItem;
}

export interface ProviderConflict extends ProviderConflictInput {
  id: string;
  providerId: string;
  detectedAt: string;
}

/**
 * Manager-safe conflict projection. Resolution needs only the opaque conflict
 * identifier; complete local and remote VaultItems stay inside the background.
 */
export interface ProviderConflictSummary {
  id: string;
  providerId: string;
  reason: string;
  uploadFailed?: true;
  /** Revalidated against the current item and pending writes by the vault. */
  remoteDeleted?: true;
  local?: { title: string };
  remote?: { title: string };
  detectedAt: string;
  nativeReview?: true;
  nativeReviewed?: true;
  nativePending?: true;
  nativeStopped?: true;
}

export interface NativeRecoverySource {
  providerId: string;
  name: string;
  outcome: 'committed' | 'unchanged' | 'rejected' | 'prepared' | 'unrecorded' | 'retired' | 'unavailable';
}

export type ProviderConflictResolution = "keep-local" | "use-remote" | "review-project" | "inspect-draft" | "discard-draft" | "query-recovery" | "stop-recovery";

export interface ProviderDiagnostic {
  at: string;
  providerRef: string;
  kind: ProviderKind;
  operation: string;
  outcome: "success" | "conflict" | "failure" | "cancelled";
  code: string;
  status?: number;
  retryable: boolean;
  attempts: number;
  retryAfterMs?: number;
  durationMs?: number;
  conflicts?: number;
  warnings?: number;
  message: string;
}

export interface ProviderDiagnosticExport {
  magic: "MONICA_PROVIDER_DIAGNOSTICS";
  version: 1;
  generatedAt: string;
  summary: {
    total: number;
    successes: number;
    conflicts: number;
    failures: number;
    cancellations: number;
  };
  diagnostics: ProviderDiagnostic[];
}

import type { BlockedFieldSignatureRecord } from "../autofill/field-policy";

export interface VaultState {
  /** Prepared/committed native intents, encrypted with the extension vault. */
  mdbx2LocalWrites?: import('../providers/mdbx2/local-write-journal').Mdbx2LocalWrite[];
  mdbx2LocalWriteAcks?: import('../providers/mdbx2/local-write-journal').Mdbx2LocalWriteAck[];
  /** Local device identity and peer trust; excluded when restoring a portable backup. */
  nearbyPreferences?: import('../nearby/preferences').NearbyPreferences;
  nearbyNativeJournal?: import('../nearby/native-journal').NearbyNativeJournal;
  nearbyReceiveStates?: import('../nearby/receive-state').NearbyReceiveState[];
  /** Encrypted nearby application receipts; never synchronized as item fields. */
  nearbyLocalReceipts?: import('../nearby/local-adoption').NearbyLocalReceipt[];
  /** Lossless nearby folders/root metadata and their encrypted adoption receipts. */
  nearbyLocalMetadata?: import('../nearby/local-metadata').NearbyLocalMetadata[];
  /** Local ids whose records stay live in the native replica after permanent local deletion. */
  nearbyRetainedLocals?: string[];
  /** Local encrypted two-phase password removal, never synchronized as item metadata. */
  passwordProjectRemovals?: import("./password-project-removal-journal").PasswordProjectRemovalRecord[];
  mdbx2Restores?: import('./mdbx2-restore-journal').Mdbx2RestoreRecord[];
  mdbx2RestoreBatches?: import('./mdbx2-restore-batch-journal').Mdbx2RestoreBatchRecord[];
  keepassProjectRestores?: import('./keepass-project-restore').KeePassProjectRestoreReceipt[];
  keepassProjectRemovalIntents?: import('./keepass-project-removal-journal').KeePassProjectRemovalIntent[];
  keepassProjectResolutionIntents?: import('./keepass-project-resolution-journal').KeePassProjectResolutionIntent[];
  mdbx2DeletionCancellations?: import('./mdbx2-deletion-cancellation').Mdbx2DeletionCancellation[];
  /** Local encrypted recovery records, never a provider-synchronized field. */
  mdbx2MoveFinalizations?: import("./mdbx2-move-journal").Mdbx2MoveFinalizationRecord[];
  localTransferReceipts?: import('./local-transfer').LocalTransferReceipt[];
  keepassTransfers?: import('./keepass-transfer-journal').KeePassTransferIntent[];
  bitwardenCipherCopies?: import('./bitwarden-transfer-journal').BitwardenCipherCopyRecord[];
  bitwardenBatchTransfers?: import('./bitwarden-batch-transfer').BitwardenBatchIntent[];
  localTransferFolders?: import('./local-transfer').LocalTransferFolder[];
  localItemAttachments?: import('./local-transfer').LocalItemAttachment[];
  localItemOrigins?: import('./local-transfer').LocalItemOrigin[];
  localAttachmentReceipts?: import('./local-attachments').LocalAttachmentReceipt[];
  magic: "MONICA_EXTENSION_VAULT";
  schemaVersion: 2 | 3;
  createdAt: string;
  updatedAt: string;
  items: VaultItem[];
  providers: ProviderAccount[];
  mutationQueue: PendingMutation[];
  providerMutationReceipts: ProviderMutationReceipt[];
  providerConflicts: ProviderConflict[];
  providerDiagnostics: ProviderDiagnostic[];
  sourceRecords: ProviderSourceRecord[];
  settings: {
    autoLockMinutes: number;
    passkeyPrfCreationEnabled?: boolean;
    defaultProviderId: string;
    protectionMode: "master-password" | "device-key";
    autofillBlockedHosts: string[];
    saveBlockedHosts: string[];
    autofillBlockedFieldSignatures: BlockedFieldSignatureRecord[];
    /** Explicit grants on this installation; never imported from a provider. */
    lockedAutofillItemIds?: string[];
    windowsHello?: WindowsHelloBinding;
    home?: HomePreferences;
  };
}

export interface WindowsHelloBinding {
  version: 1;
  bindingId: string;
  rpId: "monica-extension.local";
  enrolledAt: string;
}

export function createEmptyVaultState(now = new Date().toISOString()): VaultState {
  const localProviderId = crypto.randomUUID();
  return {
    magic: "MONICA_EXTENSION_VAULT",
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now,
    items: [],
    providers: [
      {
        id: localProviderId,
        kind: "local",
        name: "Monica 本地库",
        enabled: true,
        isDefaultSaveTarget: true,
        config: {}
      }
    ],
    mutationQueue: [],
    providerMutationReceipts: [],
    providerConflicts: [],
    providerDiagnostics: [],
    sourceRecords: [],
    settings: {
      autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
      defaultProviderId: localProviderId,
      protectionMode: "master-password",
      autofillBlockedHosts: [],
      saveBlockedHosts: [],
      autofillBlockedFieldSignatures: []
    }
  };
}

export function createLoginItem(input: {
  title: string;
  username?: string;
  password?: string;
  uris?: string[];
  notes?: string;
  favorite?: boolean;
  providerRefs?: ProviderReference[];
}): LoginItem {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    kind: "login",
    title: input.title.trim() || "未命名登录项",
    username: input.username?.trim() || "",
    password: input.password || "",
    uris: normalizeUris(input.uris || []),
    uriRules: normalizeUris(input.uris || []).map((uri) => ({ uri, matchType: "base-domain" })),
    notes: input.notes?.trim() || "",
    favorite: Boolean(input.favorite),
    customFields: [],
    providerRefs: input.providerRefs || [],
    createdAt: now,
    updatedAt: now
  };
}

export function isLoginItem(item: VaultItem): item is LoginItem {
  return item.kind === "login" && !item.deletedAt;
}

export function normalizeUris(uris: string[]): string[] {
  return [...new Set(uris.map((uri) => uri.trim()).filter(Boolean))];
}
