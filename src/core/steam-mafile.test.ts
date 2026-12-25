import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { previewImport } from "../manager/file-transfer";
import type { TotpItem } from "./model";
import { assertSteamMaFileImport, exportSteamMaFile, parseSteamMaFile, parseSteamMaFileBundle } from "./steam-mafile";

describe("Steam maFile import identity", () => {
  const first = "76561198000000001";
  const second = "76561198000000002";
  const placeholder = "76561197960265728";
  const shared = btoa("x".repeat(20));
  const raw = (fields: Record<string, unknown>) => JSON.stringify({ shared_secret: shared, ...fields });
  const imported = (fields: Record<string, unknown>, name = "sample.maFile") => parseSteamMaFile(raw(fields), name, "import");

  it("compares adjacent numeric SteamIDs without rounding, including aliases in both sessions", () => {
    const numeric = '{"shared_secret":"' + shared + '","steamid":' + first + ',"Session":{"SteamID":' + second + '}}';
    expect(() => parseSteamMaFile(numeric, "", "import")).toThrow("SteamID");
    const stored = parseSteamMaFile("  " + numeric + "\n");
    expect(stored.steamId).toBe(first);
    expect(stored.rawJson).toBe("  " + numeric + "\n");
    for (const key of ["steamid", "steam_id", "SteamID", "steam64", "steam_id64", "steamID64", "SteamID64", "sbeamid", "steamId", "steamID", "steamId64", "steamid64"]) {
      expect(imported({ steamid: 0, Session: { [key]: first } }).steamId).toBe(first);
      expect(() => imported({ [key]: first, session: { steamID: second } })).toThrow("SteamID");
    }
    expect(() => imported({ steamid: first, steamID64: second })).toThrow("SteamID");
    expect(() => imported({ Session: { steamId: first }, session: { steam_id64: second } })).toThrow("SteamID");
  });

  it("rejects conflicting previews and skips only the conflicting ZIP entry", async () => {
    const conflict = strToU8(raw({ steamid: first, session: { steamId: second } }));
    await expect(previewImport({ name: "invalid.maFile", bytes: conflict })).rejects.toThrow("SteamID");
    const valid = strToU8(raw({ steamid: placeholder, sbeamid: first, unknown: true }));
    const bytes = zipSync({ "invalid.maFile": conflict, "valid.maFile": valid });
    const preview = await previewImport({ name: "accounts.zip", bytes });
    expect(preview.skipped).toBe(1);
    expect(preview.items).toHaveLength(1);
    const item = preview.items[0] as TotpItem;
    expect(item.steamId).toBe(first);
    expect(JSON.parse(exportSteamMaFile(item))).toMatchObject({ steamid: first, sbeamid: first, unknown: true });
  });

  it("checks every login alias and normalizes encoded separators", async () => {
    for (const key of ["SteamLoginSecure", "steamLoginSecure", "steam_login_secure"]) {
      const login = first + "%7c%7Csynthetic";
      const parsed = imported({ [key]: login });
      expect(parsed.steamId).toBe(first);
      expect(parsed.accessToken).toBe("synthetic");
      expect(parsed.steamLoginSecure).toBe(first + "||synthetic");
      expect(() => imported({ steamid: second, Session: { [key]: login } })).toThrow("SteamID");
    }
    const content = raw({ Session: { SteamLoginSecure: first + "||one", steam_login_secure: second + "%7C%7Ctwo" } });
    await expect(parseSteamMaFileBundle([{ name: "sample.maFile", content }])).rejects.toThrow("SteamID");
    expect(imported({ SteamLoginSecure: first }).steamId).toBeUndefined();
  });

  it("leaves zero-account imports unlinked after re-reading while retaining old records", () => {
    const fields = { steamid: placeholder, Session: { SteamLoginSecure: placeholder + "||synthetic" }, unknown: true };
    const unlinked = imported(fields, placeholder + ".maFile");
    expect(unlinked.steamId).toBeUndefined();
    expect(parseSteamMaFile(unlinked.rawJson).steamId).toBeUndefined();
    expect(JSON.parse(unlinked.rawJson).unknown).toBe(true);
    expect(parseSteamMaFile(raw(fields)).steamId).toBe(placeholder);
    expect(imported({ steamid: placeholder, Session: { SteamID: first } }).steamId).toBe(first);
    expect(imported({ steamid: 0, steam64: second }).steamId).toBe(second);
    expect(imported({ steamid: first }, second + ".maFile").steamId).toBe(first);
    expect(imported({}, first + "/sample.maFile").steamId).toBeUndefined();
    const named = imported({}, "account-" + first + ".maFile");
    expect(parseSteamMaFile(named.rawJson).steamId).toBe(first);
  });

  it("guards both the draft and saved account before replacing a Steam authenticator", () => {
    const saved: TotpItem = {
      id: "entry", kind: "totp", title: "Steam", favorite: false, notes: "", createdAt: "", updatedAt: "", providerRefs: [],
      secret: shared, steamSharedSecretBase64: shared, otpType: "STEAM", algorithm: "SHA1", digits: 5, period: 30, steamId: first
    };
    const value = imported({ steamid: first });
    expect(() => assertSteamMaFileImport(value, first, saved)).not.toThrow();
    expect(() => assertSteamMaFileImport(value, second)).toThrow("SteamID");
    expect(() => assertSteamMaFileImport(imported({ steamid: second }), second, saved)).toThrow("SteamID");
    expect(() => assertSteamMaFileImport(imported({}), "", saved)).toThrow("SteamID");
    for (const change of [
      { steamSharedSecretBase64: btoa("z".repeat(20)) }, { steamIdentitySecret: "synthetic" },
      { steamAccessToken: "synthetic" }, { steamRefreshToken: "synthetic" }
    ]) {
      expect(() => assertSteamMaFileImport(value, first, { ...saved, ...change })).toThrow("会话");
    }
  });
});

describe("Steam maFile codec", () => {
  it("parses aliases and preserves unknown fields for export", () => {
    const raw = JSON.stringify({ account_name: "alice", steamid: "76561198000000000", shared_secret: "MTIzNDU2Nzg=", identity_secret: "identity", future_field: { keep: true }, Session: { SteamLoginSecure: "76561198000000000||token" } });
    const parsed = parseSteamMaFile(raw, "alice.maFile");
    expect(parsed).toMatchObject({ accountName: "alice", steamId: "76561198000000000", sharedSecretBase64: "MTIzNDU2Nzg=", identitySecret: "identity", accessToken: "token" });
    const base = { id: "steam", kind: "totp", title: "Alice", favorite: false, notes: "", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", providerRefs: [], secret: parsed.sharedSecretBase64, otpType: "STEAM", algorithm: "SHA1", digits: 5, period: 30, steamRawJson: parsed.rawJson } satisfies TotpItem;
    expect(JSON.parse(exportSteamMaFile(base))).toMatchObject({ future_field: { keep: true }, account_name: "Alice" });
  });

  it("rejects encrypted or malformed maFile text explicitly", () => {
    expect(() => parseSteamMaFile("not-json")).toThrow("解密");
  });

  it("keeps a padded base64 shared secret that fits the base32 alphabet as base64", () => {
    const secret = "2qEgSyGElJCqqeqjiX5GzHtVTYlD7kiTireq5jFLu4g=";
    const parsed = parseSteamMaFile(JSON.stringify({ account_name: "alice", shared_secret: secret }));
    expect(parsed.sharedSecretBase64).toBe(secret);
  });

  it("still decodes a padless base32 shared secret as base32", () => {
    const parsed = parseSteamMaFile(JSON.stringify({ account_name: "alice", shared_secret: "IFBEGRCFIZDUQSKKJNGE2TSPKBIVEU2U" }));
    expect(parsed.sharedSecretBase64).toBe("QUJDREVGR0hJSktMTU5PUFFSU1Q=");
  });

  it("decrypts Android manifest.json AES-CBC maFiles", async () => {
    const plaintext = JSON.stringify({ account_name: "alice", steamid: "76561198000000000", shared_secret: "MTIzNDU2Nzg=" });
    const password = "test-password";
    const salt = Uint8Array.from({ length: 8 }, (_, index) => index + 1);
    const iv = Uint8Array.from({ length: 16 }, (_, index) => index + 2);
    const baseKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 50_000, hash: "SHA-1" }, baseKey, { name: "AES-CBC", length: 256 }, false, ["encrypt"]);
    const encrypted = await crypto.subtle.encrypt({ name: "AES-CBC", iv }, key, new TextEncoder().encode(plaintext));
    const b64 = (bytes: Uint8Array) => { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); };
    const entries = [
      { name: "alice.maFile", content: b64(new Uint8Array(encrypted)) },
      { name: "manifest.json", content: JSON.stringify({ entries: [{ filename: "alice.maFile", encryption_salt: b64(salt), encryption_iv: b64(iv) }] }) }
    ];
    await expect(parseSteamMaFileBundle(entries, password)).resolves.toMatchObject({ accountName: "alice", steamId: "76561198000000000" });
    await expect(parseSteamMaFileBundle(entries, "wrong")).rejects.toThrow("无法解密");
  });
});
