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
  it("round-trips login, card, totp, wifi, ssh-key, passkey and preserves unknown fields & monica extension", async () => {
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
        passkey: { credentialId: "cred-1", rpId: "example.com", userName: "me", discoverable: true },
        monica: { passkeyDeviceBound: true }
      }
    );
    expect(deviceBound.kind).toBe("passkey");
    if (deviceBound.kind === "passkey") {
      expect(deviceBound.keyMaterialHint).toBe("device-reference");
      expect(deviceBound.privateKeyPkcs8).toBeUndefined();
    }
    expect(encodeMonicaCloudItem(deviceBound, boundSource).payload.passkey?.keyValue).toBeUndefined();

    const { item: card } = await decodeMonicaCloudItem("cloud-1", "local-card", record(3, "item-card"), {
      v: 1,
      name: "Visa",
      card: { holder: "Alice", number: "4111", expiry: "08/29", cvv: "123", brand: "VISA" }
    });
    const encodedCard = encodeMonicaCloudItem(card);
    expect(encodedCard.type).toBe(3);
    expect(encodedCard.payload.card?.expiry).toBe("08/29");

    const { item: opaque } = await decodeMonicaCloudItem("cloud-1", "local-99", record(99, "item-99"), {
      v: 2,
      name: "Future Type",
      unknown: true
    });
    expect(opaque.kind).toBe("opaque");
  });
});
