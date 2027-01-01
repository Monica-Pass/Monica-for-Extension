import { describe, expect, it } from "vitest";
import { normalizeImportedVaultItem } from "./import-items";
import { importPlainBitwardenJson, isPlainBitwardenExport } from "./bitwarden-json-import";

describe("manager vault import", () => {
  it('uses native Bitwarden host rules over stale Android metadata and disables unknown matches', async () => {
    const uri = 'https://login.example.test';
    const carrier = { name: 'monica.autofill.url_rules', type: 0, value: JSON.stringify({ version: 1, urls: [{ url: uri, mode: 'BASE_DOMAIN' }] }) };
    const login = { uris: [{ uri, match: 1 }, { uri: 'https://future.example.test', match: 99 }] };
    const { items } = await importPlainBitwardenJson({ encrypted: false, items: [
      { type: 1, name: 'Login', login, fields: [carrier] },
      { type: 1, name: 'Duplicate fields', login, fields: [carrier, carrier] }
    ] });
    expect(items[0]).toMatchObject({ uriRules: [{ matchType: 'host' }, { matchType: 'never' }], customFields: [] });
    expect(items[1]).toMatchObject({ customFields: [{ value: carrier.value }, { value: carrier.value }] });
  });

  it("converts every standard unencrypted Bitwarden type into local editable items", async () => {
    const source = {
      encrypted: false,
      folders: [{ id: "folder-1", name: "Personal" }],
      items: [
        { type: 1, name: "Login", notes: "note", folderId: "folder-1", login: { username: "alice", password: "secret", uris: [{ uri: "https://example.test", match: 3 }, { uri: "https://host.example.test", match: 1 }, { uri: "https://default.example.test", match: null }], totp: "JBSWY3DPEHPK3PXP" }, fields: [{ name: "PIN", type: 1, value: "1234" }] },
        { type: 2, name: "Note", notes: "body", secureNote: { type: 0 }, fields: [] },
        { type: 3, name: "Card", card: { cardholderName: "Alice", number: "4111111111111111", expMonth: "12", expYear: "2030", code: "123", brand: "Visa" }, fields: [] },
        { type: 4, name: "Identity", identity: { firstName: "Alice", lastName: "Example", email: "alice@example.test", address1: "1 Main St" }, fields: [] },
        { type: 5, name: "SSH", sshKey: { publicKey: "ssh-ed25519 AAAA", privateKey: "private", keyFingerprint: "SHA256:abc" }, fields: [] }
      ]
    };
    expect(isPlainBitwardenExport(source)).toBe(true);
    const { items } = await importPlainBitwardenJson(source);
    expect(items.map(item => item.kind)).toEqual(["login", "secure-note", "card", "identity", "login"]);
    expect(items.every(item => item.kind !== "opaque" && item.providerRefs.length === 0)).toBe(true);
    expect(items[0]).toMatchObject({ title: "Login", categoryName: "Personal", username: "alice", password: "secret", totpSecret: "JBSWY3DPEHPK3PXP", uriRules: [{ matchType: "exact" }, { matchType: "host" }, { matchType: "default" }], customFields: [{ name: "PIN", protected: true }] });
    expect(items[1]).toMatchObject({ kind: "secure-note", content: "body" });
    expect(items[2]).toMatchObject({ kind: "card", number: "4111111111111111", expiryMonth: "12", expiryYear: "2030" });
    expect(items[3]).toMatchObject({ kind: "identity", firstName: "Alice", lastName: "Example", address: { streetAddress: "1 Main St" } });
    expect(items[4]).toMatchObject({ kind: "login", loginType: "SSH_KEY" });
  });

  it("retains stable SSO account identity in extension snapshots", () => {
    expect(normalizeImportedVaultItem({ kind: "login", id: "sso", ssoRefLogicalId: "password:account" })).toMatchObject({ ssoRefLogicalId: "password:account" });
  });
  it("preserves an explicit OTP unlink through extension JSON without changing legacy records", () => {
    expect(normalizeImportedVaultItem({ kind: "login", id: "unlinked", boundTotpItemId: "" })).toMatchObject({ boundTotpItemId: "" });
    expect(normalizeImportedVaultItem({ kind: "login", id: "legacy" })).toMatchObject({ boundTotpItemId: undefined });
  });

  it("accepts and normalizes non-login records", () => {
    expect(normalizeImportedVaultItem({ kind: "card", id: "card", title: "Visa", number: 4111, securityCode: 123 })).toMatchObject({ kind: "card", number: "4111", securityCode: "123", providerRefs: [] });
    expect(normalizeImportedVaultItem({ kind: "passkey", id: "pk", title: "Example", rpId: "example.com", sourceMode: "android-metadata-only", algorithm: -7 })).toMatchObject({ kind: "passkey", rpId: "example.com", sourceMode: "android-metadata-only" });
    expect(normalizeImportedVaultItem({ kind: "totp", id: "yaotp", title: "Yandex", secret: "Q3GXYNZ7INQOWXTVKGKYBLKDU4", otpType: "YANDEX", pin: "0012", pinLength: "4" })).toMatchObject({ kind: "totp", otpType: "YANDEX", pin: "0012", pinLength: 4 });
  });

  it("preserves all Passkey compatibility metadata from extension JSON", () => {
    expect(normalizeImportedVaultItem({
      kind: "passkey", id: "pk-meta", title: "Example", rpId: "example.com", algorithm: -257, keyAlgorithm: "RS256",
      userVerificationRequired: true, transports: ["internal", "hybrid"], aaguid: "aaguid", lastUsedAt: "2026-07-20T01:02:03.000Z",
      useCount: 9, iconUrl: "https://example.com/icon.png", boundPasswordId: 42, passkeyMode: "KEEPASS_COMPAT", sourceMode: "android-metadata-only"
    })).toMatchObject({ algorithm: -257, keyAlgorithm: "RS256", userVerificationRequired: true, transports: ["internal", "hybrid"], aaguid: "aaguid", useCount: 9, boundPasswordId: 42, passkeyMode: "KEEPASS_COMPAT" });
  });

  it("restores Android login extensions and URI rules from plain JSON", () => {
    expect(normalizeImportedVaultItem({
      kind: "login", id: "wifi", title: "Lab Wi-Fi", username: "joy", password: "secret", urls: ["example.com"],
      uriRules: [{ uri: "example.com", matchType: "domain" }], loginType: "SSH", ssoProvider: "GOOGLE", ssoRefEntryId: 42,
      wifiMetadata: '{"ssid":"Lab"}', sshKeyData: '{"algorithm":"ED25519"}', customFields: [{ title: "mode", value: "x", isProtected: true }]
    })).toMatchObject({ loginType: "SSH_KEY", uris: ["example.com"], uriRules: [{ uri: "example.com", matchType: "domain" }], ssoProvider: "GOOGLE", ssoRefEntryId: 42, wifiMetadata: '{"ssid":"Lab"}', sshKeyData: '{"algorithm":"ED25519"}', customFields: [{ name: "mode", value: "x", protected: true, fieldType: "HIDDEN" }] });
  });

  it("shows unknown kinds readonly and rejects malformed roots", () => {
    expect(normalizeImportedVaultItem({ kind: "future-key", payloadSchemaVersion: 31501 })).toMatchObject({ kind: "opaque", payloadSchemaVersion: 31501 });
    expect(normalizeImportedVaultItem({ kind: "unknown" })).toMatchObject({ kind: "opaque", nativeType: "unknown", originalPayload: '{"kind":"unknown"}' });
    expect(normalizeImportedVaultItem(null)).toBeNull();
  });

  it.each(["GPG_KEY", "API_KEY", "STEAM_MAFILE"])("preserves the %s login subtype and all known extended fields", (loginType) => {
    const fields = { loginType, creditCardNumber: "000123", creditCardHolder: "合成", creditCardExpiry: "01/30", creditCardCVV: "007", steamAccountName: "account", steamDisplayName: "display", steamDeviceId: "device", steamSharedSecretBase64: " AQID== ", steamId: "76561198000000001", steamAccessToken: " token ", steamRefreshToken: "refresh", steamLoginSecure: "cookie", steamRevocationCode: "recovery", steamIdentitySecret: "identity", steamTokenGid: "gid", steamRawJson: ' {"future":null} ', passwordHistory: [{ password: " old ", lastUsedAt: "2026-09-29T00:00:00Z", future: true }] };
    expect(normalizeImportedVaultItem({ kind: "login", ...fields })).toMatchObject(fields);
  });

  it("retains notes fields, complete card faces, document title, optional nulls and ordinary unknown data", () => {
    const cardFace = { imageAttachmentName: "wallet-test", displayMode: "HIDDEN", showBrandIcon: false, future: { enabled: false, value: null } };
    const customFields = [{ name: "Boolean", value: "false", protected: false, fieldType: "BOOLEAN", future: "preserved" }];
    expect(normalizeImportedVaultItem({ kind: "secure-note", content: "body", customFields, future: [null, 0, false, ""] })).toMatchObject({ customFields, future: [null, 0, false, ""] });
    expect(normalizeImportedVaultItem({ kind: "card", cardFace, iban: null })).toMatchObject({ cardFace, iban: null });
    expect(normalizeImportedVaultItem({ kind: "identity", cardFace, documentTitle: "Dr.", address: { future: "kept" } })).toMatchObject({ cardFace, documentTitle: "Dr.", address: { future: "kept" } });
    expect(normalizeImportedVaultItem({ kind: "billing-address", cardFace: null })).toMatchObject({ cardFace: null });
    expect(normalizeImportedVaultItem({ kind: "passkey", signCountHighWaterMark: 27 })).toMatchObject({ signCountHighWaterMark: 27 });
  });

  it("retains unfamiliar login subtypes and incompatible shapes as readonly instead of PASSWORD", () => {
    for (const raw of [{ kind: "login", loginType: "FUTURE_KEY" }, { kind: "login", sshKeyData: { future: true } }, { kind: "totp", otpType: "FUTURE_OTP" },
      { kind: "login", uris: [{ uri: "unsupported shape" }] }, { kind: "login", uriRules: [{ uri: "example.invalid", matchType: "future-rule" }] },
      { kind: "passkey", signCount: "9007199254740993" }]) {
      expect(normalizeImportedVaultItem(raw)).toMatchObject({ kind: "opaque", originalPayload: JSON.stringify(raw) });
    }
  });

  it("treats required JSON nulls as missing fields instead of readonly items", () => {
    const login = normalizeImportedVaultItem({
      kind: "login", id: "login-nulls", title: "Account",
      notes: null, password: null, uris: null, customFields: null, username: "alice"
    });
    expect(login).toMatchObject({ kind: "login", title: "Account", username: "alice", password: "", notes: "", uris: [], customFields: [] });
    expect(normalizeImportedVaultItem({ kind: "identity", id: "id-null", title: "Person", middleName: null, firstName: "Alice" })).toMatchObject({
      kind: "identity", firstName: "Alice", middleName: ""
    });
    expect(normalizeImportedVaultItem({ kind: "billing-address", id: "addr-null", title: "Home", apartment: null, city: "Shanghai" })).toMatchObject({
      kind: "billing-address", city: "Shanghai", apartment: ""
    });
    expect(normalizeImportedVaultItem({ kind: "payment-account", id: "pay-null", title: "Bank", iban: null, accountName: "Alice" })).toMatchObject({
      kind: "payment-account", accountName: "Alice", iban: ""
    });
  });

  it("does not convert unknown exact numbers into rounded cache values", async () => {
    const { parseLosslessJson } = await import("../core/lossless-json");
    const raw = parseLosslessJson('{"kind":"login","future":{"counter":9007199254740993,"precise":0.1234567890123456789}}');
    const item = normalizeImportedVaultItem(raw);
    expect(item?.kind).toBe("opaque");
    if (item?.kind !== "opaque") throw new Error("Expected readonly item");
    expect(item.originalPayload).toContain('"counter":9007199254740993');
    expect(item.originalPayload).toContain('"precise":0.1234567890123456789');
    const hotp = normalizeImportedVaultItem(parseLosslessJson('{"kind":"totp","otpType":"HOTP","counter":9007199254740993}'));
    expect(hotp).toMatchObject({ kind: "totp", counter: "9007199254740993" });
  });
});
