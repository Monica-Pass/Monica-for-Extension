import { describe, expect, it } from "vitest";
import type { MonicaCloudItemRecord } from "./monica-cloud-client";
import { decodeMonicaCloudItem, encodeMonicaCloudItem } from "./monica-cloud-codec";

function record(type: number, id = "r1"): MonicaCloudItemRecord {
  return {
    id,
    type,
    folderId: "f1",
    favorite: true,
    key: "1.k",
    data: "1.d",
    attachments: [],
    creationDate: "2026-12-26T00:00:00.000000Z",
    revisionDate: "2026-12-26T01:00:00.000000Z",
    deletedDate: null,
    archivedDate: null
  };
}

describe("monica-cloud codec", () => {
  it("maps login, card, TOTP and device-bound Passkeys and preserves login extensions", async () => {
    const { item: login, sourceRecord: loginSource } = await decodeMonicaCloudItem(
      "cloud-1",
      "local-1",
      record(1, "item-login"),
      {
        v: 1,
        name: "GitHub",
        notes: "work",
        uris: ["https://github.com"],
        login: { username: "octocat", password: "pw", loginType: "SSO", ssoProvider: "GOOGLE" },
        fields: [{ name: "recovery", value: "abc", hidden: true }],
        monica: { icon: "gh", customNative: 42 },
        futureField: "keep-me"
      },
      "Work"
    );
    expect(login.kind).toBe("login");
    expect(login.categoryName).toBe("Work");
    const encodedLogin = encodeMonicaCloudItem(login, loginSource);
    expect(encodedLogin.type).toBe(1);
    expect(encodedLogin.payload.futureField).toBe("keep-me");
    expect(encodedLogin.payload.monica).toEqual({ icon: "gh", customNative: 42 });

    const { item: totp } = await decodeMonicaCloudItem("cloud-1", "local-totp", record(5, "item-totp"), {
      v: 1,
      name: "Steam",
      totp: { secret: "JBSWY3DPEHPK3PXP", issuer: "Steam", digits: 5, period: 30, algorithm: "SHA-256", otpType: "STEAM" }
    });
    expect(totp.kind).toBe("totp");
    if (totp.kind === "totp") {
      expect(totp.algorithm).toBe("SHA256");
      expect(totp.otpType).toBe("STEAM");
    }

    const { item: deviceBound, sourceRecord: boundSource } = await decodeMonicaCloudItem(
      "cloud-1",
      "local-pk",
      record(6, "item-pk"),
      {
        v: 1,
        name: "Old Pixel Passkey",
        passkey: { credentialId: "cred-1", rpId: "example.com", userName: "me", discoverable: true, keyValue: "legacy-key", counter: 19 },
        monica: { passkeyDeviceBound: true }
      }
    );
    if (deviceBound.kind !== "passkey") throw new Error("Expected a Passkey item");
    expect(deviceBound.keyMaterialHint).toBe("device-reference");
    expect(deviceBound.privateKeyPkcs8).toBeUndefined();
    expect(deviceBound.signCount).toBe(19);
    const encodedBound = encodeMonicaCloudItem({ ...deviceBound, signCount: 2 }, boundSource);
    expect(encodedBound.payload.passkey).not.toHaveProperty("keyValue");
    expect(encodedBound.payload.passkey?.counter).toBe(19);
    expect(encodedBound.payload.monica?.passkeyDeviceBound).toBe(true);

    const { item: card } = await decodeMonicaCloudItem("cloud-1", "local-card", record(3, "item-card"), {
      v: 1,
      name: "Visa",
      card: { holder: "Alice", number: "4111", expiry: "08/29", cvv: "123", brand: "VISA" }
    });
    const encodedCard = encodeMonicaCloudItem(card);
    expect(encodedCard.type).toBe(3);
    expect(encodedCard.payload.card?.expiry).toBe("08/29");

  });

  it("preserves the original unknown type and schema only with its own source record", async () => {
    const original = {
      v: 2,
      name: "Future Type",
      unknown: { marker: true }
    };
    const { item: opaque, sourceRecord } = await decodeMonicaCloudItem("cloud-1", "local-99", record(99, "item-99"), original);
    expect(opaque.kind).toBe("opaque");
    expect(encodeMonicaCloudItem({ ...opaque, title: "Local display" }, sourceRecord)).toEqual({ type: 99, payload: original });
    expect(() => encodeMonicaCloudItem(opaque)).toThrow("requires its original source record");
    expect(() => encodeMonicaCloudItem(opaque, { ...sourceRecord, remoteId: "other" })).toThrow("requires its original source record");
  });

  it("drops a device key reference and advances a valid Passkey counter", async () => {
    const { item, sourceRecord } = await decodeMonicaCloudItem("cloud-1", "local-ref", record(6), {
      passkey: { keyValue: "monica-passkey-key-ref-v1:synthetic", counter: 0x100000000 }
    });
    if (item.kind !== "passkey") throw new Error("Expected a Passkey item");
    expect(item.keyMaterialHint).toBe("device-reference");
    expect(item.privateKeyPkcs8).toBeUndefined();
    expect(item.signCount).toBe(0);
    const encoded = encodeMonicaCloudItem({ ...item, signCount: 24 }, sourceRecord);
    expect(encoded.payload.passkey).not.toHaveProperty("keyValue");
    expect(encoded.payload.passkey?.counter).toBe(24);
    expect(encoded.payload.monica?.passkeyDeviceBound).toBe(true);
  });

  it("keeps login edits and removals through a JSON round trip", async () => {
    const { item, sourceRecord } = await decodeMonicaCloudItem("cloud-1", "local-login", record(1), {
      login: { username: "old", totp: "JBSWY3DPEHPK3PXP" },
      passwordHistory: [{ password: "old-password", lastUsedAt: "2026-12-26T00:00:00Z" }]
    });
    if (item.kind !== "login") throw new Error("Expected a login item");
    const encoded = encodeMonicaCloudItem({ ...item, username: "new", totpSecret: undefined, passwordHistory: [] }, sourceRecord);
    const decoded = await decodeMonicaCloudItem("cloud-1", "local-login", record(encoded.type), JSON.parse(JSON.stringify(encoded.payload)));
    expect(decoded.item).toMatchObject({ kind: "login", username: "new" });
    expect(decoded.item).not.toHaveProperty("totpSecret");
    expect(decoded.item).not.toHaveProperty("passwordHistory");
  });

  it("uses the edited secure note body when its old notes field is still present", async () => {
    const { item, sourceRecord } = await decodeMonicaCloudItem("cloud-1", "local-note", record(2), { notes: "old body" });
    if (item.kind !== "secure-note") throw new Error("Expected a secure note item");
    const encoded = encodeMonicaCloudItem({ ...item, content: "new body" }, sourceRecord);
    const decoded = await decodeMonicaCloudItem("cloud-1", "local-note", record(encoded.type), encoded.payload);
    expect(decoded.item).toMatchObject({ kind: "secure-note", content: "new body" });
  });
});
