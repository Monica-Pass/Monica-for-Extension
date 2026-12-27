import { sha256Hex } from "../../core/digest";
import type {
  BillingAddressItem,
  CardItem,
  IdentityItem,
  LoginItem,
  OpaqueItem,
  PasskeyItem,
  PaymentAccountItem,
  ProviderSourceRecord,
  SecureCustomField,
  SecureNoteItem,
  TotpItem,
  VaultItem
} from "../../core/model";
import { passkeyKeyMaterialHint } from "../../passkey/private-key-portability";
import type { MonicaCloudItemRecord } from "./monica-cloud-client";

export const MONICA_CLOUD_SOURCE_FORMAT = "monica-cloud-v1";
export const MONICA_CLOUD_SOURCE_ENCODING = "json";

export interface MonicaCloudPayload {
  v?: number;
  name?: string;
  notes?: string;
  fields?: Array<{ name?: string; value?: string; hidden?: boolean }>;
  uris?: string[];
  login?: {
    username?: string;
    password?: string;
    totp?: string;
    loginType?: string;
    ssoProvider?: string;
  };
  card?: {
    holder?: string;
    number?: string;
    expiry?: string;
    cvv?: string;
    brand?: string;
  };
  document?: {
    kind?: string;
    number?: string;
    holder?: string;
    issuedBy?: string;
    expiry?: string;
  };
  totp?: {
    secret?: string;
    issuer?: string;
    account?: string;
    digits?: number;
    period?: number;
    algorithm?: string;
    otpType?: string;
  };
  passkey?: {
    credentialId?: string;
    keyType?: string;
    keyAlgorithm?: string;
    keyCurve?: string;
    keyValue?: string;
    rpId?: string;
    rpName?: string;
    userHandle?: string;
    userName?: string;
    userDisplayName?: string;
    counter?: number;
    discoverable?: boolean;
    creationDate?: string;
  };
  wifi?: {
    ssid?: string;
    password?: string;
    security?: string;
    hidden?: boolean;
  };
  sshKey?: {
    privateKey?: string;
    publicKey?: string;
    fingerprint?: string;
  };
  address?: {
    fullName?: string;
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    zip?: string;
    country?: string;
    phone?: string;
    email?: string;
  };
  payment?: {
    provider?: string;
    account?: string;
    holder?: string;
    secret?: string;
  };
  passwordHistory?: Array<{ password?: string; lastUsedAt?: string }>;
  monica?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface DecodedCloudItemResult {
  item: VaultItem;
  sourceRecord: ProviderSourceRecord;
}

export async function decodeMonicaCloudItem(
  providerId: string,
  localItemId: string,
  record: MonicaCloudItemRecord,
  payload: MonicaCloudPayload,
  folderName?: string
): Promise<DecodedCloudItemResult> {
  const base = {
    id: localItemId,
    title: payload.name ?? "",
    favorite: record.favorite,
    notes: payload.notes ?? "",
    createdAt: record.creationDate,
    updatedAt: record.revisionDate,
    ...(record.deletedDate ? { deletedAt: record.deletedDate } : {}),
    ...(record.archivedDate ? { archivedAt: record.archivedDate } : {}),
    ...(folderName ? { categoryName: folderName } : {}),
    providerRefs: [
      {
        providerId,
        remoteId: record.id,
        ...(record.folderId ? { remoteFolderId: record.folderId } : {}),
        revision: record.revisionDate
      }
    ]
  };

  const customFields = mapFieldsToLocal(payload.fields);
  const item = mapPayloadToVaultItem(record.type, base, payload, customFields);
  const serialized = JSON.stringify({ type: record.type, payload });
  const sourceRecord: ProviderSourceRecord = {
    providerId,
    itemId: localItemId,
    remoteId: record.id,
    revision: record.revisionDate,
    format: MONICA_CLOUD_SOURCE_FORMAT,
    encoding: MONICA_CLOUD_SOURCE_ENCODING,
    payload: serialized,
    contentHash: await sha256Hex(serialized)
  };
  return { item, sourceRecord };
}

export function encodeMonicaCloudItem(
  item: VaultItem,
  priorSource?: ProviderSourceRecord
): { type: number; payload: MonicaCloudPayload } {
  const prior = priorSource?.itemId === item.id && item.providerRefs?.some((ref) =>
    ref.providerId === priorSource.providerId && ref.remoteId === priorSource.remoteId
  ) ? parsePriorPayload(priorSource) : undefined;

  if (item.kind === "opaque") {
    if (!prior || item.nativeType !== `monica-cloud:${prior.type}` || (prior.type >= 1 && prior.type <= 10)) {
      throw new Error("An unsupported Monica Cloud item requires its original source record.");
    }
    return prior;
  }

  const payload: MonicaCloudPayload = {
    ...(prior?.payload ?? {}),
    v: 1,
    name: item.title,
    notes: item.notes
  };

  if (item.kind === "login") {
    const customFields = mapFieldsToCloud(item.customFields);
    if (customFields.length > 0) payload.fields = customFields;
    else delete payload.fields;

    if (item.loginType === "WIFI") {
      const wifi = parseJsonObject(item.wifiMetadata);
      payload.wifi = {
        ...(payload.wifi ?? {}),
        ssid: typeof wifi.ssid === "string" ? wifi.ssid : item.username,
        password: item.password,
        ...(typeof wifi.security === "string" ? { security: wifi.security } : {}),
        ...(typeof wifi.hidden === "boolean" ? { hidden: wifi.hidden } : {})
      };
      return { type: 7, payload };
    }

    if (item.loginType === "SSH_KEY") {
      const ssh = parseJsonObject(item.sshKeyData);
      payload.sshKey = {
        ...(payload.sshKey ?? {}),
        privateKey: typeof ssh.privateKey === "string" ? ssh.privateKey : item.password,
        ...(typeof ssh.publicKey === "string" ? { publicKey: ssh.publicKey } : {}),
        ...(typeof ssh.fingerprint === "string" ? { fingerprint: ssh.fingerprint } : {})
      };
      return { type: 8, payload };
    }

    payload.uris = item.uris;
    payload.login = {
      ...(payload.login ?? {}),
      username: item.username,
      password: item.password,
      totp: item.totpSecret || undefined,
      ...(item.loginType === "SSO" || item.loginType === "PASSWORD" ? { loginType: item.loginType } : {}),
      ...(item.ssoProvider ? { ssoProvider: item.ssoProvider } : {})
    };
    if (item.passwordHistory && item.passwordHistory.length > 0) {
      payload.passwordHistory = item.passwordHistory.map((h) => ({
        password: h.password,
        lastUsedAt: h.lastUsedAt
      }));
    } else if (item.passwordHistory !== undefined) {
      delete payload.passwordHistory;
    }
    return { type: 1, payload };
  }

  if (item.kind === "secure-note") {
    const customFields = mapFieldsToCloud(item.customFields);
    payload.notes = item.content;
    if (customFields.length > 0) payload.fields = customFields;
    else delete payload.fields;
    return { type: 2, payload };
  }

  if (item.kind === "card") {
    const customFields = mapFieldsToCloud(item.customFields);
    if (customFields.length > 0) payload.fields = customFields;
    else delete payload.fields;
    const expiry =
      item.expiryMonth && item.expiryYear
        ? `${item.expiryMonth.padStart(2, "0")}/${item.expiryYear.slice(-2)}`
        : "";
    payload.card = {
      ...(payload.card ?? {}),
      holder: item.cardholderName,
      number: item.number,
      expiry,
      cvv: item.securityCode,
      ...(item.brand ? { brand: item.brand } : {})
    };
    return { type: 3, payload };
  }

  if (item.kind === "identity") {
    const customFields = mapFieldsToCloud(item.customFields);
    if (customFields.length > 0) payload.fields = customFields;
    else delete payload.fields;
    payload.document = {
      ...(payload.document ?? {}),
      kind: item.documentType,
      number: item.documentNumber,
      holder: item.fullName,
      ...(item.issuedBy ? { issuedBy: item.issuedBy } : {}),
      ...(item.expiryDate ? { expiry: item.expiryDate } : {})
    };
    return { type: 4, payload };
  }

  if (item.kind === "totp") {
    payload.totp = {
      ...(payload.totp ?? {}),
      secret: item.secret,
      issuer: item.issuer ?? "",
      account: item.accountName ?? "",
      digits: item.digits,
      period: item.period,
      algorithm: item.algorithm,
      ...(item.otpType ? { otpType: item.otpType } : {})
    };
    return { type: 5, payload };
  }

  if (item.kind === "passkey") {
    const deviceBound = payload.monica?.passkeyDeviceBound === true || item.keyMaterialHint === "device-reference"
      || passkeyKeyMaterialHint(item.privateKeyPkcs8) === "device-reference";
    if (deviceBound) payload.monica = { ...payload.monica, passkeyDeviceBound: true };
    payload.passkey = {
      ...(payload.passkey ?? {}),
      credentialId: item.credentialId,
      keyType: "public-key",
      keyAlgorithm: item.keyAlgorithm ?? "ECDSA",
      keyCurve: payload.passkey?.keyCurve ?? "P-256",
      keyValue: item.privateKeyPkcs8,
      rpId: item.rpId,
      rpName: item.rpName,
      userHandle: item.userHandle,
      userName: item.userName,
      userDisplayName: item.userDisplayName,
      counter: Math.max(cloudPasskeyCounter(item.signCount), cloudPasskeyCounter(payload.passkey?.counter)),
      discoverable: item.discoverable,
      creationDate: item.createdAt
    };
    if (deviceBound || !item.privateKeyPkcs8) delete payload.passkey.keyValue;
    return { type: 6, payload };
  }

  if (item.kind === "billing-address") {
    const customFields = mapFieldsToCloud(item.customFields);
    if (customFields.length > 0) payload.fields = customFields;
    else delete payload.fields;
    payload.address = {
      ...(payload.address ?? {}),
      fullName: item.fullName,
      line1: item.streetAddress,
      line2: item.apartment,
      city: item.city,
      state: item.stateProvince,
      zip: item.postalCode,
      country: item.country,
      phone: item.phone,
      email: item.email
    };
    return { type: 9, payload };
  }

  if (item.kind === "payment-account") {
    const customFields = mapFieldsToCloud(item.customFields);
    if (customFields.length > 0) payload.fields = customFields;
    else delete payload.fields;
    payload.payment = {
      ...(payload.payment ?? {}),
      provider: item.provider,
      account: item.accountId,
      holder: item.accountHolderName
    };
    return { type: 10, payload };
  }

  return { type: prior?.type ?? 2, payload };
}

function mapPayloadToVaultItem(
  type: number,
  base: Omit<LoginItem, "kind" | "username" | "password" | "uris" | "customFields">,
  payload: MonicaCloudPayload,
  customFields: SecureCustomField[]
): VaultItem {
  switch (type) {
    case 1: {
      const login: LoginItem = {
        ...base,
        kind: "login",
        username: payload.login?.username ?? "",
        password: payload.login?.password ?? "",
        uris: payload.uris ?? [],
        ...(payload.login?.totp ? { totpSecret: payload.login.totp } : {}),
        ...(payload.login?.loginType === "SSO" || payload.login?.loginType === "PASSWORD"
          ? { loginType: payload.login.loginType }
          : {}),
        ...(payload.login?.ssoProvider ? { ssoProvider: payload.login.ssoProvider } : {}),
        ...(payload.passwordHistory
          ? {
              passwordHistory: payload.passwordHistory
                .filter((h) => typeof h.password === "string" && typeof h.lastUsedAt === "string")
                .map((h) => ({ password: h.password!, lastUsedAt: h.lastUsedAt! }))
            }
          : {}),
        customFields
      };
      return login;
    }
    case 2: {
      const note: SecureNoteItem = {
        ...base,
        kind: "secure-note",
        content: payload.notes ?? "",
        customFields
      };
      return note;
    }
    case 3: {
      const [mm = "", yy = ""] = (payload.card?.expiry ?? "").split("/");
      const card: CardItem = {
        ...base,
        kind: "card",
        cardholderName: payload.card?.holder ?? "",
        number: payload.card?.number ?? "",
        expiryMonth: mm,
        expiryYear: yy.length === 2 ? `20${yy}` : yy,
        securityCode: payload.card?.cvv ?? "",
        ...(payload.card?.brand ? { brand: payload.card.brand } : {}),
        customFields
      };
      return card;
    }
    case 4: {
      const rawKind = payload.document?.kind ?? "OTHER";
      const documentType: IdentityItem["documentType"] =
        rawKind === "ID_CARD" ||
        rawKind === "PASSPORT" ||
        rawKind === "DRIVER_LICENSE" ||
        rawKind === "SOCIAL_SECURITY"
          ? rawKind
          : "OTHER";
      const fullName = payload.document?.holder ?? "";
      const identity: IdentityItem = {
        ...base,
        kind: "identity",
        documentType,
        documentNumber: payload.document?.number ?? "",
        firstName: "",
        middleName: "",
        lastName: "",
        fullName,
        ...(payload.document?.issuedBy ? { issuedBy: payload.document.issuedBy } : {}),
        ...(payload.document?.expiry ? { expiryDate: payload.document.expiry } : {}),
        customFields
      };
      return identity;
    }
    case 5: {
      const algoRaw = (payload.totp?.algorithm ?? "SHA1").toUpperCase().replace("-", "");
      const algorithm: TotpItem["algorithm"] =
        algoRaw === "SHA256" || algoRaw === "HMACSHA256"
          ? "SHA256"
          : algoRaw === "SHA512" || algoRaw === "HMACSHA512"
            ? "SHA512"
            : "SHA1";
      const otpTypeRaw = payload.totp?.otpType?.toUpperCase();
      const otpType: TotpItem["otpType"] =
        otpTypeRaw === "TOTP" ||
        otpTypeRaw === "HOTP" ||
        otpTypeRaw === "STEAM" ||
        otpTypeRaw === "YANDEX" ||
        otpTypeRaw === "MOTP"
          ? otpTypeRaw
          : undefined;
      const totp: TotpItem = {
        ...base,
        kind: "totp",
        secret: payload.totp?.secret ?? "",
        ...(payload.totp?.issuer ? { issuer: payload.totp.issuer } : {}),
        ...(payload.totp?.account ? { accountName: payload.totp.account } : {}),
        ...(otpType ? { otpType } : {}),
        algorithm,
        digits: payload.totp?.digits ?? 6,
        period: payload.totp?.period ?? 30
      };
      return totp;
    }
    case 6: {
      const deviceBound = payload.monica?.passkeyDeviceBound === true
        || passkeyKeyMaterialHint(payload.passkey?.keyValue) === "device-reference";
      const passkey: PasskeyItem = {
        ...base,
        kind: "passkey",
        credentialId: payload.passkey?.credentialId ?? "",
        rpId: payload.passkey?.rpId ?? "",
        rpName: payload.passkey?.rpName ?? "",
        userHandle: payload.passkey?.userHandle ?? "",
        userName: payload.passkey?.userName ?? "",
        userDisplayName: payload.passkey?.userDisplayName ?? "",
        algorithm: -7,
        ...(payload.passkey?.keyAlgorithm ? { keyAlgorithm: payload.passkey.keyAlgorithm } : {}),
        publicKey: "",
        ...(deviceBound || !payload.passkey?.keyValue ? {} : { privateKeyPkcs8: payload.passkey.keyValue }),
        ...(deviceBound ? { keyMaterialHint: "device-reference" as const } : {}),
        signCount: cloudPasskeyCounter(payload.passkey?.counter),
        backupEligible: true,
        backupState: true,
        discoverable: payload.passkey?.discoverable ?? true,
        sourceMode: deviceBound ? "android-metadata-only" : "bitwarden"
      };
      return passkey;
    }
    case 7: {
      const wifi: LoginItem = {
        ...base,
        kind: "login",
        username: payload.wifi?.ssid ?? "",
        password: payload.wifi?.password ?? "",
        uris: payload.uris ?? [],
        loginType: "WIFI",
        wifiMetadata: JSON.stringify(payload.wifi ?? {}),
        customFields
      };
      return wifi;
    }
    case 8: {
      const ssh: LoginItem = {
        ...base,
        kind: "login",
        username: "",
        password: payload.sshKey?.privateKey ?? "",
        uris: payload.uris ?? [],
        loginType: "SSH_KEY",
        sshKeyData: JSON.stringify(payload.sshKey ?? {}),
        customFields
      };
      return ssh;
    }
    case 9: {
      const address: BillingAddressItem = {
        ...base,
        kind: "billing-address",
        fullName: payload.address?.fullName ?? "",
        company: "",
        streetAddress: payload.address?.line1 ?? "",
        apartment: payload.address?.line2 ?? "",
        city: payload.address?.city ?? "",
        stateProvince: payload.address?.state ?? "",
        postalCode: payload.address?.zip ?? "",
        country: payload.address?.country ?? "",
        phone: payload.address?.phone ?? "",
        email: payload.address?.email ?? "",
        customFields
      };
      return address;
    }
    case 10: {
      const payment: PaymentAccountItem = {
        ...base,
        kind: "payment-account",
        paymentType: "OTHER",
        provider: payload.payment?.provider ?? "",
        accountName: payload.name ?? "",
        accountHolderName: payload.payment?.holder ?? "",
        email: "",
        phone: "",
        username: "",
        accountId: payload.payment?.account ?? "",
        maskedAccountNumber: payload.payment?.account ?? "",
        routingNumber: "",
        iban: "",
        swiftBic: "",
        website: "",
        currency: "",
        customFields
      };
      return payment;
    }
    default: {
      const opaque: OpaqueItem = {
        ...base,
        kind: "opaque",
        nativeType: `monica-cloud:${type}`,
        payloadSchemaVersion: payload.v ?? 1,
        originalPayload: JSON.stringify(payload),
        readOnlyReason: `Unsupported Monica Cloud item type ${type}.`
      };
      return opaque;
    }
  }
}

function cloudPasskeyCounter(counter: number | undefined): number {
  return typeof counter === "number" && Number.isInteger(counter) && counter >= 0 && counter <= 0xffffffff ? counter : 0;
}

function mapFieldsToLocal(fields?: MonicaCloudPayload["fields"]): SecureCustomField[] {
  if (!fields) return [];
  return fields.map((f) => ({
    name: f.name ?? "",
    value: f.value ?? "",
    protected: Boolean(f.hidden),
    fieldType: f.hidden ? "HIDDEN" : "TEXT",
    type: f.hidden ? "hidden" : "text"
  }));
}

function mapFieldsToCloud(fields?: SecureCustomField[]): NonNullable<MonicaCloudPayload["fields"]> {
  if (!fields) return [];
  return fields.map((f) => ({
    name: f.name,
    value: f.value,
    hidden: f.protected || f.fieldType === "HIDDEN" || f.type === "hidden"
  }));
}

function parsePriorPayload(source?: ProviderSourceRecord): { type: number; payload: MonicaCloudPayload } | undefined {
  if (!source || source.format !== MONICA_CLOUD_SOURCE_FORMAT) return undefined;
  try {
    const parsed = JSON.parse(source.payload) as { type?: number; payload?: MonicaCloudPayload };
    if (typeof parsed.type === "number" && Number.isInteger(parsed.type)
      && parsed.payload && typeof parsed.payload === "object" && !Array.isArray(parsed.payload)) {
      return { type: parsed.type, payload: parsed.payload };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function parseJsonObject(raw?: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
