import { describe, expect, it } from "vitest";
import { parseTotpParameters } from "../core/totp";
import { changeLoginAuthenticatorType, emptyLoginAuthenticatorDraft, readLoginAuthenticatorDraft, serializeLoginAuthenticatorDraft } from "./login-authenticator-draft";

const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("inline authenticator draft", () => {
  it("keeps an imported key byte for byte and carries vendor fields across edits", async () => {
    const raw = `otpauth://totp/Example%3Aalice?secret=${secret}&issuer=Example&vendor=a%3Db&algorithm=SHA256&period=45&digits=8`;
    const original = readLoginAuthenticatorDraft(raw);
    expect(await serializeLoginAuthenticatorDraft(original.fields, original)).toBe(raw);
    const value = await serializeLoginAuthenticatorDraft({ ...original.fields, period: "60" }, original);
    expect(new URL(value).searchParams.get("vendor")).toBe("a=b");
    expect(parseTotpParameters(value)).toMatchObject({ algorithm: "SHA256", period: 60, digits: 8, issuer: "Example", accountName: "alice" });
  });

  it("round trips counters above JavaScript's safe integer range without consuming them", async () => {
    const draft = { ...emptyLoginAuthenticatorDraft(), otpType: "HOTP" as const, secret, counter: "9007199254740993" };
    const value = await serializeLoginAuthenticatorDraft(draft);
    expect(readLoginAuthenticatorDraft(value).fields.counter).toBe("9007199254740993");
    expect(new URL(value).searchParams.get("counter")).toBe("9007199254740993");
    await expect(serializeLoginAuthenticatorDraft({ ...draft, counter: "9223372036854775808" })).rejects.toThrow("64");
  });

  it("stores the PIN with its authenticator without reusing vendor defaults for TOTP", async () => {
    const draft = { ...emptyLoginAuthenticatorDraft({ issuer: "Example", accountName: "alice" }), secret, pin: "0123" };
    changeLoginAuthenticatorType(draft, "MOTP");
    expect(parseTotpParameters(await serializeLoginAuthenticatorDraft(draft))).toMatchObject({ otpType: "MOTP", pin: "0123", period: 10 });
    changeLoginAuthenticatorType(draft, "YANDEX");
    expect(parseTotpParameters(await serializeLoginAuthenticatorDraft(draft))).toMatchObject({ otpType: "YANDEX", pin: "0123", algorithm: "SHA256" });
    changeLoginAuthenticatorType(draft, "TOTP");
    expect(parseTotpParameters(await serializeLoginAuthenticatorDraft(draft))).toMatchObject({ otpType: "TOTP", pin: "", algorithm: "SHA1", digits: 6, period: 30 });
  });

  it("checks the raw key instead of silently dropping mistyped characters", async () => {
    await expect(serializeLoginAuthenticatorDraft({ ...emptyLoginAuthenticatorDraft(), secret: secret + "1" })).rejects.toThrow("OTP Base32");
    const raw = `otpauth://totp/Existing?secret=${secret}1`;
    const original = readLoginAuthenticatorDraft(raw);
    expect(await serializeLoginAuthenticatorDraft(original.fields, original)).toBe(raw);
  });

  it("stores a Steam shared secret in its interoperable URI form", async () => {
    const shared = "MTIzNDU2Nzg5MDEyMzQ1Njc4OTA=";
    const value = await serializeLoginAuthenticatorDraft({ ...emptyLoginAuthenticatorDraft(), otpType: "STEAM", secret: shared, secretEncoding: "base64" });
    expect(parseTotpParameters(value)).toMatchObject({ otpType: "STEAM", secret, digits: 5, period: 30, secretEncoding: "base32" });
  });
});
