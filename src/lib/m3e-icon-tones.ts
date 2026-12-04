import type { VaultItemKind } from "../core/model";

export type IconTone = "primary" | "secondary" | "tertiary" | "surface" | "error";

export function vaultItemTone(kind?: VaultItemKind | string, isSteam = false): IconTone {
  if (isSteam) return "tertiary";
  switch (kind) {
    case "login":
      return "primary";
    case "totp":
      return "tertiary";
    case "card":
    case "payment-account":
      return "tertiary";
    case "identity":
    case "billing-address":
      return "secondary";
    case "secure-note":
      return "secondary";
    case "passkey":
      return "primary";
    case "api-token":
      return "tertiary";
    default:
      return "secondary";
  }
}

export function providerTone(kind: string): IconTone {
  switch (kind) {
    case "mdbx2":
      return "primary";
    case "webdav":
    case "monica-webdav":
      return "secondary";
    case "onedrive":
      return "tertiary";
    case "keepass":
      return "tertiary";
    case "bitwarden":
      return "primary";
    default:
      return "primary";
  }
}

export function settingsEntryTone(id: string): IconTone {
  switch (id) {
    case "language":
      return "primary";
    case "display-mode":
      return "tertiary";
    case "appearance":
      return "tertiary";
    case "diagnostics":
      return "secondary";
    case "updates":
      return "primary";
    case "auto-sync":
      return "primary";
    case "inline-autofill":
      return "secondary";
    case "wifi-sync":
      return "primary";
    case "exclusions":
      return "secondary";
    case "protection":
      return "primary";
    case "transfer":
      return "tertiary";
    case "backup":
      return "tertiary";
    default:
      return "primary";
  }
}

export function emptyStateTone(section: string): IconTone {
  switch (section) {
    case "steam":
      return "tertiary";
    case "wallet":
      return "tertiary";
    case "totp":
      return "tertiary";
    case "notes":
      return "secondary";
    case "passkeys":
      return "primary";
    case "archive":
      return "secondary";
    case "trash":
      return "surface";
    default:
      return "primary";
  }
}

export function generatorStrengthTone(bits: number): IconTone {
  if (bits >= 96) return "primary";
  if (bits >= 64) return "tertiary";
  if (bits >= 40) return "secondary";
  return "error";
}

export function createItemTone(kind: string): IconTone {
  switch (kind) {
    case "PASSWORD":
    case "SSH_KEY":
    case "GPG_KEY":
    case "TRAVEL":
      return "primary";
    case "API_KEY":
    case "api-token":
    case "totp":
    case "card":
    case "REWARDS":
      return "tertiary";
    case "BARCODE":
      return "surface";
    default:
      return "secondary";
  }
}
