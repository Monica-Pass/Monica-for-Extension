import { selectPasskeyRegistrationAlgorithm } from "./registration-policy";

/** Browser JSON parsers materialize these inert false defaults when omitted. */
export function requestedPasskeyExtensionNames(extensions?: AuthenticationExtensionsClientInputs): string[] {
  return Object.entries(extensions || {})
    .filter(([name, value]) => !(value === false && (name === "enforceCredentialProtectionPolicy" || name === "credProps")))
    .map(([name]) => name);
}

export interface PasskeyCreateInterceptionInput {
  topLevel: boolean;
  authenticatorAttachment?: string | null;
  userVerification?: string | null;
  extensionNames: string[];
  algorithms: number[];
}

export interface PasskeyGetInterceptionInput {
  topLevel: boolean;
  mediation?: string | null;
  userVerification?: string | null;
  extensionNames: string[];
  externalOnly: boolean;
}

/**
 * UV-required requests enter Monica for fresh master-password or Windows Hello
 * verification. Without either, the bridge keeps the browser authenticator available.
 */
export function shouldInterceptPasskeyCreate(input: PasskeyCreateInterceptionInput): boolean {
  return input.topLevel
    && input.authenticatorAttachment !== "cross-platform"
    && input.extensionNames.every((name) => ["credProps", "prf", "hmac-secret"].includes(name))
    && selectPasskeyRegistrationAlgorithm(input.algorithms) !== undefined;
}

export function shouldInterceptPasskeyGet(input: PasskeyGetInterceptionInput): boolean {
  return input.topLevel
    && input.mediation !== "conditional"
    && input.mediation !== "silent"
    && input.extensionNames.every(name => ['prf', 'getCredBlob', 'largeBlob'].includes(name))
    && !input.externalOnly;
}
