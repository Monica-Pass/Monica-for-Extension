import { normalizeOtpCounter } from "../core/otp-counter";
import { decodeBase32, generateOtpUri, generateOtpWithParameters, parseOtpUris, type OtpAlgorithm, type OtpType, type TotpParameters } from "../core/totp";

export interface LoginAuthenticatorDraft {
  otpType: OtpType;
  secret: string;
  algorithm: OtpAlgorithm;
  digits: string;
  period: string;
  counter: string;
  pin: string;
  pinLength: string;
  secretEncoding: "base32" | "base64";
  issuer: string;
  accountName: string;
}

export type LoginAuthenticatorContext = Pick<LoginAuthenticatorDraft, "issuer" | "accountName">;
export type OriginalLoginAuthenticator = { value: string; fields: LoginAuthenticatorDraft };
const ACCOUNT_DEFAULT: LoginAuthenticatorContext = { issuer: "", accountName: "" };

export function emptyLoginAuthenticatorDraft(context: LoginAuthenticatorContext = ACCOUNT_DEFAULT): LoginAuthenticatorDraft {
  return { otpType: "TOTP", secret: "", algorithm: "SHA1", digits: "6", period: "30", counter: "0",
    pin: "", pinLength: "", secretEncoding: "base32", ...context };
}

export function readLoginAuthenticatorDraft(value: string, context: LoginAuthenticatorContext = ACCOUNT_DEFAULT): OriginalLoginAuthenticator {
  const input = value.trim();
  const results = parseOtpUris(input);
  if (results.length !== 1) throw new Error("OTP 内容必须只包含一个验证器。");
  const { parameters } = results[0];
  return { value: /^otpauth-migration:/i.test(input) ? "" : value, fields: {
    otpType: parameters.otpType ?? "TOTP", secret: parameters.secret, algorithm: parameters.algorithm,
    digits: String(parameters.digits), period: String(parameters.period), counter: String(parameters.counter ?? 0),
    pin: parameters.pin ?? "", pinLength: parameters.pinLength == null ? "" : String(parameters.pinLength),
    secretEncoding: parameters.secretEncoding ?? "base32", issuer: parameters.issuer || context.issuer,
    accountName: parameters.accountName || context.accountName,
  } };
}

export function changeLoginAuthenticatorType(draft: LoginAuthenticatorDraft, otpType: OtpType) {
  const previous = draft.otpType;
  if (previous === otpType) return;
  draft.otpType = otpType;
  if (otpType === "STEAM") {
    draft.digits = "5";
    draft.period = "30";
    draft.algorithm = "SHA1";
  } else if (otpType === "MOTP") {
    draft.digits = "6";
    draft.period = "10";
    draft.algorithm = "SHA1";
  } else if (otpType === "YANDEX") {
    draft.digits = "8";
    draft.period = "30";
    draft.algorithm = "SHA256";
  } else if (previous === "STEAM" || previous === "MOTP" || previous === "YANDEX") {
    draft.digits = "6";
    draft.period = "30";
    draft.algorithm = "SHA1";
  }
}

function integer(value: string, min: number, max: number, message: string): number {
  const clean = value.trim();
  const result = Number(clean);
  if (!/^\d+$/.test(clean) || !Number.isSafeInteger(result) || result < min || result > max) throw new Error(message);
  return result;
}

/** Validate the new draft without consuming an HOTP code. The enclosing login save owns persistence. */
export async function serializeLoginAuthenticatorDraft(draft: LoginAuthenticatorDraft, original?: OriginalLoginAuthenticator): Promise<string> {
  const otpType = draft.otpType;
  const standard = otpType === "TOTP" || otpType === "HOTP";
  const digits = standard ? integer(draft.digits, 4, 10, "验证码位数必须为 4 到 10。") : otpType === "STEAM" ? 5 : otpType === "YANDEX" ? 8 : 6;
  const period = otpType === "TOTP" ? integer(draft.period, 1, 0x7fffffff, "验证码周期必须为正整数。") : otpType === "MOTP" ? 10 : 30;
  const pin = otpType === "MOTP" || otpType === "YANDEX" ? draft.pin.trim() : undefined;
  if (otpType === "MOTP" && !/^\d{4}$/.test(pin || "")) throw new Error("mOTP PIN 必须为 4 位数字。");
  const counterText = draft.counter.trim();
  if (otpType === "HOTP" && !counterText) throw new Error("HOTP 计数器必须是非负 64 位整数。");
  const parameters: TotpParameters = {
    otpType, digits, period, pin, secret: draft.secret,
    algorithm: standard ? draft.algorithm : otpType === "YANDEX" ? "SHA256" : "SHA1",
    counter: otpType === "HOTP" ? normalizeOtpCounter(counterText) : undefined,
    pinLength: otpType === "YANDEX" && draft.pinLength.trim() ? integer(draft.pinLength, 4, 16, "YAOTP pin_length 必须为 4 到 16。") : undefined,
    secretEncoding: otpType === "STEAM" ? draft.secretEncoding : "base32",
    issuer: draft.issuer.trim() || undefined, accountName: draft.accountName.trim() || undefined,
  };
  const unchanged = original?.value && Object.keys(draft).every(key => draft[key as keyof LoginAuthenticatorDraft] === original.fields[key as keyof LoginAuthenticatorDraft]);
  if (!draft.secret.trim()) throw new Error("OTP 密钥为空。");
  if (!unchanged && otpType !== "MOTP" && parameters.secretEncoding === "base32" && !decodeBase32(draft.secret).length) {
    throw new Error("OTP Base32 密钥无效。");
  }
  await generateOtpWithParameters(parameters, 0);
  if (unchanged) return original.value;
  const value = generateOtpUri(parameters, undefined, { includePin: true });
  // Keep vendor metadata on a direct URI when the edited values still describe its format.
  if (original?.value && original.fields.otpType === draft.otpType &&
      /^otpauth:\/\//i.test(original.value.trim()) && /^otpauth:\/\//i.test(value)) {
    const before = new URL(original.value.trim()), after = new URL(value);
    for (const [name, data] of before.searchParams) {
      if (!["secret", "issuer", "counter", "pin", "pin_length", "period", "digits", "algorithm", "encoder"].includes(name)) after.searchParams.append(name, data);
    }
    return after.toString();
  }
  return value;
}
