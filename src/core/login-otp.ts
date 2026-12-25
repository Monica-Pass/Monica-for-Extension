import type { LoginItem, TotpItem, VaultItem } from "./model";
import { nextOtpCounter, normalizeOtpCounter, type OtpCounter } from "./otp-counter";
import { passwordGroupKey } from "./password-groups";
import { readProjectCredential } from "./project-credentials";
import { generateOtpUri, generateOtpWithParameters, parseTotpParameters } from "./totp";

export interface LoginOtpResolution {
  code: string;
  usage?: HotpUsage;
}

/** A successful-use acknowledgement, never a replacement item snapshot. */
export interface HotpUsage {
  itemId: string;
  identity: string;
  counter: OtpCounter;
  login?: { itemId: string; binding: string };
}

async function fingerprint(value: unknown): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function otpSourceBinding(item: LoginItem | TotpItem): Promise<string> {
  const credential = item.kind === 'login' ? readProjectCredential(item.customFields) : undefined;
  return fingerprint([item.id, item.kind, item.createdAt,
    item.providerRefs.map(ref => [ref.providerId, ref.remoteId ?? null, ref.remoteFolderId ?? null]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    item.mdbxDatabaseId ?? null, item.keepassDatabaseId ?? null,
    item.kind === 'login' ? [passwordGroupKey(item), credential?.groupId ?? null, credential?.passwordId ?? null, item.boundTotpItemId ?? null] : item.boundPasswordId ?? null]);
}

export async function hotpSigningIdentity(item: LoginItem | TotpItem): Promise<string> {
  const parameters = parametersFromItem(item);
  return fingerprint([parameters.otpType, parameters.secret, parameters.algorithm, parameters.digits, parameters.secretEncoding ?? 'base32']);
}

export async function hotpUsageFromItem(item: LoginItem | TotpItem): Promise<HotpUsage | undefined> {
  const parameters = parametersFromItem(item);
  if (parameters.otpType !== 'HOTP') return undefined;
  return { itemId: item.id, counter: normalizeOtpCounter(parameters.counter),
    identity: await fingerprint([await otpSourceBinding(item), await hotpSigningIdentity(item)]) };
}

export async function resolveLoginOtp(login: LoginItem, items: VaultItem[], now = Date.now()): Promise<LoginOtpResolution | undefined> {
  const source = findBoundTotpItem(login, items) || login;
  if (source.kind === "login" && !source.totpSecret) return undefined;
  const parameters = parametersFromItem(source);
  if (parameters.otpType === 'HOTP') nextOtpCounter(parameters.counter);
  const code = await generateOtpWithParameters(parameters, now);
  const usage = await hotpUsageFromItem(source);
  if (usage) usage.login = { itemId: login.id, binding: await otpSourceBinding(login) };
  return {
    code,
    usage
  };
}

/** Return a counter update to persist only after the code was successfully used. */
export function advanceHotpCounter(item: LoginItem | TotpItem, now = Date.now()): LoginItem | TotpItem | undefined {
  const parameters = parametersFromItem(item);
  if (parameters.otpType !== "HOTP") return undefined;
  const counter = nextOtpCounter(parameters.counter);
  const updatedAt = new Date(now).toISOString();
  return item.kind === "totp"
    ? { ...item, counter, updatedAt }
    : { ...item, totpSecret: incrementHotpUri(item.totpSecret || "", counter, parameters), updatedAt };
}

function incrementHotpUri(raw: string, counter: number | string, parameters: ReturnType<typeof parametersFromItem>): string {
  if (/^otpauth:\/\/hotp\//i.test(raw)) {
    const uri = new URL(raw);
    uri.searchParams.set("counter", String(counter));
    return uri.toString();
  }
  return generateOtpUri({ ...parameters, counter });
}

export function findBoundTotpItem(login: LoginItem, items: readonly VaultItem[]): TotpItem | undefined {
  if (login.boundTotpItemId !== undefined) {
    return login.boundTotpItemId ? items.find((item): item is TotpItem => item.kind === "totp" && item.id === login.boundTotpItemId && !item.deletedAt && !item.archivedAt) : undefined;
  }
  const androidId = androidPasswordId(login);
  if (androidId == null) return undefined;
  const providerIds = new Set(login.providerRefs.map((reference) => reference.providerId));
  return items.find((item): item is TotpItem => item.kind === "totp" && !item.deletedAt && !item.archivedAt && item.boundPasswordId === androidId && item.providerRefs.some((reference) => providerIds.has(reference.providerId)));
}

/** O(N + M) equivalent of `Boolean(login.totpSecret || findBoundTotpItem(login, items))` for active logins. */
export function loginIdsWithOtp(items: readonly VaultItem[]): Set<string> {
  const activeTotpIds = new Set<string>();
  const activeTotpByProviderPassword = new Set<string>();
  for (const item of items) {
    if (item.kind !== "totp" || item.deletedAt || item.archivedAt) continue;
    activeTotpIds.add(item.id);
    if (item.boundPasswordId != null) {
      for (const reference of item.providerRefs) {
        activeTotpByProviderPassword.add(`${reference.providerId}:${item.boundPasswordId}`);
      }
    }
  }
  const result = new Set<string>();
  for (const item of items) {
    if (item.kind !== "login" || item.deletedAt || item.archivedAt) continue;
    if (item.totpSecret) {
      result.add(item.id);
      continue;
    }
    if (item.boundTotpItemId !== undefined) {
      if (item.boundTotpItemId && activeTotpIds.has(item.boundTotpItemId)) result.add(item.id);
      continue;
    }
    const androidId = androidPasswordId(item);
    if (androidId != null && item.providerRefs.some((reference) => activeTotpByProviderPassword.has(`${reference.providerId}:${androidId}`))) {
      result.add(item.id);
    }
  }
  return result;
}

export function parametersFromItem(item: LoginItem | TotpItem) {
  if (item.kind === "login") return loginOtpParameters(item);
  const steam = item.otpType === 'STEAM'
    ? item.steamSharedSecretBase64
      ? { secret: item.steamSharedSecretBase64, secretEncoding: 'base64' as const }
      : parseTotpParameters(/^(steam|otpauth):\/\//i.test(item.secret) ? item.secret : `steam://${item.secret}`)
    : undefined;
  return {
    secret: steam?.secret || item.secret,
    algorithm: item.algorithm,
    digits: item.digits,
    period: item.period,
    otpType: item.otpType || "TOTP",
    counter: item.counter || 0,
    pin: item.pin || "",
    pinLength: item.pinLength,
    issuer: item.issuer,
    accountName: item.accountName,
    secretEncoding: steam?.secretEncoding || 'base32' as const
  };
}

/**
 * Android reads an inline login key with the login as context (`PasswordEntryCard`): the website (or
 * title) is the fallback issuer, the username (or title) the fallback account name, and the Steam
 * context rule upgrades a plain TOTP. Without this a Steam login's key renders the wrong code.
 */
export function loginOtpParameters(login: Pick<LoginItem, "totpSecret" | "uris" | "title" | "username">) {
  const parameters = parseTotpParameters(login.totpSecret || "");
  const issuer = parameters.issuer?.trim() || login.uris[0]?.trim() || login.title.trim() || undefined;
  const accountName = parameters.accountName?.trim() || login.username.trim() || login.title.trim() || undefined;
  if (!parameters.otpType || parameters.otpType === "TOTP") {
    const context = [issuer, accountName].join(" ").toLowerCase();
    if (context.includes("steamcommunity") || context.includes("steampowered") || context.includes("steam")) {
      return { ...parameters, issuer, accountName, otpType: "STEAM" as const, digits: 5, period: 30, algorithm: "SHA1" as const };
    }
  }
  return { ...parameters, issuer, accountName };
}

function androidPasswordId(login: LoginItem): number | undefined {
  for (const reference of login.providerRefs) {
    const match = reference.remoteId?.match(/\/password_(-?\d+)_\d+\.json$/i);
    if (match) {
      const value = Number(match[1]);
      if (Number.isSafeInteger(value)) return value;
    }
  }
  return undefined;
}
