import { describe, expect, it } from "vitest";
import type { LoginItem, TotpItem } from "./model";
import { advanceHotpCounter, findBoundTotpItem, loginIdsWithOtp, parametersFromItem, resolveLoginOtp } from "./login-otp";
import { generateOtpWithParameters, parseTotpParameters } from "./totp";

const base = { title: "item", favorite: false, notes: "", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const login: LoginItem = { ...base, id: "login", kind: "login", username: "u", password: "p", uris: [], customFields: [], providerRefs: [{ providerId: "dav", remoteId: "folders/_root/passwords/password_42_1700000000000.json" }] };
const hotp: TotpItem = { ...base, id: "hotp", kind: "totp", secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", otpType: "HOTP", counter: 0, algorithm: "SHA1", digits: 6, period: 30, boundPasswordId: 42, providerRefs: [{ providerId: "dav" }] };

describe("login OTP binding", () => {
  it("keeps an explicit unlink separate from a legacy missing forward reference", async () => {
    expect(findBoundTotpItem(login, [hotp])).toBe(hotp);
    const unlinked = { ...login, boundTotpItemId: "" };
    expect(findBoundTotpItem(unlinked, [hotp])).toBeUndefined();
    expect(findBoundTotpItem({ ...login, boundTotpItemId: "removed-authenticator" }, [hotp])).toBeUndefined();
    expect(await resolveLoginOtp(unlinked, [hotp])).toBeUndefined();
    expect(await resolveLoginOtp({ ...unlinked, totpSecret: hotp.secret }, [hotp], 59_000)).toMatchObject({ code: "287082" });
  });

  it("resolves Android boundPasswordId within the same provider", () => {
    expect(findBoundTotpItem(login, [login, hotp])?.id).toBe("hotp");
    expect(findBoundTotpItem({ ...login, providerRefs: [{ providerId: "other", remoteId: login.providerRefs[0].remoteId }] }, [hotp])).toBeUndefined();
  });

  it("returns a HOTP counter update without mutating before successful use", async () => {
    const result = await resolveLoginOtp(login, [login, hotp], 1_700_000_000_000);
    expect(result?.code).toBe("755224");
    expect(hotp.counter).toBe(0);
    expect(result?.usage).toMatchObject({ itemId: "hotp", counter: 0 });
  });

  it("advances inline HOTP URIs while leaving TOTP unchanged", async () => {
    const inline = { ...login, boundTotpItemId: undefined, providerRefs: [], totpSecret: "otpauth://hotp/Test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&counter=4" };
    const result = await resolveLoginOtp(inline, [inline], 0);
    expect(result?.code).toBe("338314");
    expect(result?.usage).toMatchObject({ itemId: inline.id, counter: 4 });
  });

  it("prioritizes an explicit authenticator over Android reverse links and inline secrets", async () => {
    const explicit = { ...hotp, id: "explicit", counter: 1, boundPasswordId: undefined };
    const item = { ...login, boundTotpItemId: explicit.id, totpSecret: "invalid fallback" };
    expect(findBoundTotpItem(item, [hotp, explicit])).toBe(explicit);
    expect((await resolveLoginOtp(item, [hotp, explicit], 0))?.code).toBe("287082");
  });

  it("does not use deleted authenticators and keeps inline fallback behavior", async () => {
    const item = { ...login, providerRefs: [], boundTotpItemId: hotp.id, totpSecret: hotp.secret };
    const deleted = { ...hotp, deletedAt: base.updatedAt };
    expect(findBoundTotpItem(item, [deleted])).toBeUndefined();
    const resolution = await resolveLoginOtp(item, [deleted], 59_000);
    expect(resolution).toEqual({ code: "287082", usage: undefined });
    expect(await resolveLoginOtp({ ...item, totpSecret: undefined }, [deleted])).toBeUndefined();
  });

  it("preserves inline OTP parameters for display and counter persistence", () => {
    const item = { ...login, totpSecret: `otpauth://hotp/Example:alice?secret=${hotp.secret}&counter=7&algorithm=SHA256&digits=8&issuer=Example` };
    const updated = advanceHotpCounter(item, 59_000)!;
    expect(parametersFromItem(updated)).toMatchObject({ otpType: "HOTP", counter: 8, algorithm: "SHA256", digits: 8, issuer: "Example", accountName: "alice" });
    expect(parametersFromItem(item).counter).toBe(7);
    expect(updated).toMatchObject({ id: item.id, kind: "login", password: item.password, updatedAt: "1970-01-01T00:00:59.000Z" });
    expect(advanceHotpCounter({ ...item, totpSecret: hotp.secret })).toBeUndefined();
  });

  it("retains Steam's secret encoding for a linked authenticator display", () => {
    expect(parametersFromItem({ ...hotp, otpType: "STEAM", steamSharedSecretBase64: "MTIzNDU2Nzg5MDEyMzQ1Njc4OTA=" })).toMatchObject({
      otpType: "STEAM", secretEncoding: "base64", secret: "MTIzNDU2Nzg5MDEyMzQ1Njc4OTA="
    });
  });

  it("reads an inline login key with Android's login context, upgrading a Steam account", async () => {
    const steamLogin: LoginItem = { ...login, providerRefs: [], boundTotpItemId: undefined, uris: ["https://steamcommunity.com"], username: "joy", totpSecret: "IFBEGRCFIZDUQSKKJNGE2TSPKBIVEU2U" };
    expect(parametersFromItem(steamLogin)).toMatchObject({ otpType: "STEAM", digits: 5, period: 30, algorithm: "SHA1", issuer: "https://steamcommunity.com", accountName: "joy" });
    const resolution = await resolveLoginOtp(steamLogin, [steamLogin], 1_700_000_000_000);
    expect(resolution?.code).toHaveLength(5);
    expect([...resolution!.code].every((character) => "23456789BCDFGHJKMNPQRTVWXY".includes(character))).toBe(true);
    expect(resolution!.code).toBe(await generateOtpWithParameters(parseTotpParameters("steam://IFBEGRCFIZDUQSKKJNGE2TSPKBIVEU2U"), 1_700_000_000_000));
  });

  it("attributes a plain inline key to the login's website and username without changing the code", async () => {
    const plain: LoginItem = { ...login, providerRefs: [], uris: ["https://example.com"], username: "alice", totpSecret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" };
    expect(parametersFromItem(plain)).toMatchObject({ otpType: "TOTP", issuer: "https://example.com", accountName: "alice" });
    expect((await resolveLoginOtp(plain, [plain], 59_000))?.code).toBe("287082");
  });

  it("indexes active OTP availability identically to findBoundTotpItem across inline, explicit, and Android links", () => {
    const activeExplicitTotp: TotpItem = { ...hotp, id: "explicit-totp", boundPasswordId: undefined };
    const deletedTotp: TotpItem = { ...hotp, id: "deleted-totp", boundPasswordId: undefined, deletedAt: base.updatedAt };
    const archivedTotp: TotpItem = { ...hotp, id: "archived-totp", boundPasswordId: undefined, archivedAt: base.updatedAt };
    const cases: LoginItem[] = [
      { ...login, id: "android-reverse" },
      { ...login, id: "explicit-unlink", boundTotpItemId: "" },
      { ...login, id: "other-provider", providerRefs: [{ providerId: "other", remoteId: login.providerRefs[0].remoteId }] },
      { ...login, id: "explicit-active", providerRefs: [], boundTotpItemId: activeExplicitTotp.id },
      { ...login, id: "explicit-deleted", providerRefs: [], boundTotpItemId: deletedTotp.id },
      { ...login, id: "explicit-archived", providerRefs: [], boundTotpItemId: archivedTotp.id },
      { ...login, id: "deleted-with-inline", providerRefs: [], boundTotpItemId: deletedTotp.id, totpSecret: hotp.secret },
      { ...login, id: "inline-only", providerRefs: [], totpSecret: hotp.secret }
    ];
    const items = [...cases, hotp, activeExplicitTotp, deletedTotp, archivedTotp];
    const indexed = loginIdsWithOtp(items);
    for (const candidate of cases) {
      expect(indexed.has(candidate.id), candidate.id).toBe(Boolean(candidate.totpSecret || findBoundTotpItem(candidate, items)));
    }
    expect([...indexed].sort()).toEqual(["android-reverse", "deleted-with-inline", "explicit-active", "inline-only"]);
  });
});
