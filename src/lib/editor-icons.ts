export type EditorIconTone = "primary" | "secondary" | "tertiary" | "neutral";

export type EditorIconName =
  | "login-password"
  | "login-sso"
  | "api-key"
  | "api-token"
  | "wifi-signal"
  | "ssh-terminal"
  | "gpg-seal"
  | "qr-matrix"
  | "vault-local"
  | "vault-db"
  | "vault-webdav"
  | "vault-cloud"
  | "vault-keepass"
  | "field-contact"
  | "field-address"
  | "field-card"
  | "field-custom"
  | "field-2fa"
  | "field-note"
  | "field-options"
  | "field-totp"
  | "copy-card"
  | "copy-id"
  | "copy-address"
  | "copy-note"
  | "group-accounts"
  | "sort-order"
  | "add-blocks"
  | "project-image"
  | "card-face"
  | "wallet-id"
  | "wallet-membership"
  | "wallet-rewards"
  | "wallet-travel"
  | "wallet-home"
  | "ui-info"
  | "ui-chevron-down"
  | "ui-chevron-right"
  | "ui-plus"
  | "ui-check";

const EDITOR_ICON_NAMES = new Set<string>([
  "login-password",
  "login-sso",
  "api-key",
  "api-token",
  "wifi-signal",
  "ssh-terminal",
  "gpg-seal",
  "qr-matrix",
  "vault-local",
  "vault-db",
  "vault-webdav",
  "vault-cloud",
  "vault-keepass",
  "field-contact",
  "field-address",
  "field-card",
  "field-custom",
  "field-2fa",
  "field-note",
  "field-options",
  "field-totp",
  "copy-card",
  "copy-id",
  "copy-address",
  "copy-note",
  "group-accounts",
  "sort-order",
  "add-blocks",
  "project-image",
  "card-face",
  "wallet-id",
  "wallet-membership",
  "wallet-rewards",
  "wallet-travel",
  "wallet-home",
  "ui-info",
  "ui-chevron-down",
  "ui-chevron-right",
  "ui-plus",
  "ui-check",
]);

const LEGACY_ICON_MAP: Record<string, EditorIconName> = {
  password: "login-password",
  login: "login-sso",
  key: "api-key",
  token: "api-token",
  wifi: "wifi-signal",
  terminal: "ssh-terminal",
  qr_code_2: "qr-matrix",
  shield: "vault-local",
  database: "vault-db",
  folder_copy: "vault-webdav",
  cloud: "vault-cloud",
  person: "field-contact",
  contact_page: "field-contact",
  location_on: "field-address",
  home_pin: "field-address",
  credit_card: "field-card",
  edit_note: "field-custom",
  text_fields: "field-custom",
  verified_user: "field-2fa",
  note: "field-note",
  notes: "field-note",
  tune: "field-options",
  timer: "field-totp",
  group: "group-accounts",
  swap_vert: "sort-order",
  add: "add-blocks",
  image: "project-image",
  style: "card-face",
  badge: "wallet-id",
  star: "wallet-rewards",
  travel: "wallet-travel",
  home: "wallet-home",
  info: "ui-info",
  expand_more: "ui-chevron-down",
  chevron_right: "ui-chevron-right",
  check: "ui-check",
};

export function resolveEditorIcon(name?: string, fallback: EditorIconName = "ui-info"): EditorIconName {
  if (!name) return fallback;
  if (EDITOR_ICON_NAMES.has(name)) return name as EditorIconName;
  return LEGACY_ICON_MAP[name] ?? fallback;
}

export function storageProviderIcon(kind?: string): EditorIconName {
  switch (kind) {
    case "mdbx2":
      return "vault-db";
    case "monica-webdav":
    case "webdav":
      return "vault-webdav";
    case "bitwarden":
    case "onedrive":
      return "vault-cloud";
    case "keepass":
      return "vault-keepass";
    default:
      return "vault-local";
  }
}

export function storageProviderTone(kind?: string): EditorIconTone {
  switch (kind) {
    case "mdbx2":
    case "bitwarden":
      return "primary";
    case "monica-webdav":
    case "webdav":
      return "secondary";
    case "onedrive":
    case "keepass":
      return "tertiary";
    default:
      return "primary";
  }
}

export function createItemEditorIcon(kind: string): EditorIconName {
  switch (kind) {
    case "PASSWORD":
      return "login-password";
    case "SSO":
      return "login-sso";
    case "API_KEY":
      return "api-key";
    case "api-token":
    case "API_TOKEN":
      return "api-token";
    case "totp":
      return "field-totp";
    case "WIFI":
      return "wifi-signal";
    case "SSH_KEY":
      return "ssh-terminal";
    case "GPG_KEY":
      return "gpg-seal";
    case "BARCODE":
    case "QR_CODE":
      return "qr-matrix";
    case "secure-note":
      return "field-note";
    case "card":
      return "field-card";
    case "identity":
      return "wallet-id";
    case "billing-address":
      return "field-address";
    case "MEMBERSHIP":
      return "wallet-membership";
    case "REWARDS":
      return "wallet-rewards";
    case "TRAVEL":
      return "wallet-travel";
    default:
      return "ui-info";
  }
}

export function createItemEditorTone(kind: string): EditorIconTone {
  switch (kind) {
    case "PASSWORD":
    case "SSH_KEY":
    case "GPG_KEY":
    case "MEMBERSHIP":
    case "TRAVEL":
      return "primary";
    case "API_KEY":
    case "api-token":
    case "totp":
    case "card":
    case "REWARDS":
      return "tertiary";
    case "BARCODE":
      return "neutral";
    default:
      return "secondary";
  }
}
