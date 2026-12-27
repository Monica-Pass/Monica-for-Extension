import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MONICA_CLOUD_ARGON2ID_DEFAULT,
  MONICA_CLOUD_KDF_PBKDF2,
  decryptCloudBlob,
  decryptCloudItem,
  decryptCloudString,
  deriveMasterKeys,
  deriveSendKeys,
  deriveSendPasswordHash,
  encryptCloudBlob,
  encryptCloudItem,
  encryptCloudString,
  encryptedCloudBlobSize,
  base64UrlDecodeUnpadded,
  unwrapCloudUserKey,
  validateMonicaCloudKdf,
  type CloudBytes
} from "./monica-cloud-crypto";
import { normalizeMonicaCloudServerUrl } from "./monica-cloud-server";

function hex(input: string): CloudBytes {
  const bytes = new Uint8Array(input.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(input.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function repeated(byte: number, length: number): CloudBytes {
  return new Uint8Array(length).fill(byte);
}

describe("monica-cloud protocol v1 crypto", () => {
  const vectors = JSON.parse(
    readFileSync(new URL("./test-vectors.json", import.meta.url), "utf8")
  ) as {
    kdf: { email: string; password: string; iterations: number; authHash: string };
    userKey: { raw: string; protectedUserKey: string };
    item: { itemKey: string; key: string; data: string; payload: Record<string, unknown> };
    blob: { key: string; chunkSize: number; plaintext: string; ciphertext: string };
    send: { sendKey: string; sendKeyUrl: string; text: string; encryptedText: string; password: string; passwordHash: string };
  };

  it("matches shared Monica Cloud protocol v1 vectors", async () => {
    const keys = await deriveMasterKeys(vectors.kdf.email, vectors.kdf.password, {
      kdf: MONICA_CLOUD_KDF_PBKDF2,
      iterations: vectors.kdf.iterations,
      memoryKib: null,
      parallelism: null
    });
    expect(keys.authHash).toBe(vectors.kdf.authHash);

    const userKey = await unwrapCloudUserKey(keys.wrapKey, vectors.userKey.protectedUserKey);
    expect(userKey.raw).toEqual(hex(vectors.userKey.raw));

    const item = await decryptCloudItem<Record<string, unknown>>(userKey.key, {
      key: vectors.item.key,
      data: vectors.item.data
    });
    expect(item.itemKeyRaw).toEqual(hex(vectors.item.itemKey));
    expect(item.payload).toEqual(vectors.item.payload);

    const reencrypted = await encryptCloudItem(
      userKey.key,
      item.payload,
      item.itemKeyRaw,
      repeated(0x02, 12),
      repeated(0x03, 12)
    );
    expect(reencrypted.key).toBe(vectors.item.key);
    expect(reencrypted.data).toBe(vectors.item.data);

    const blobKey = await crypto.subtle.importKey("raw", hex(vectors.blob.key), "AES-GCM", false, ["encrypt", "decrypt"]);
    const plain = hex(vectors.blob.plaintext);
    const cipher = hex(vectors.blob.ciphertext);
    expect(encryptedCloudBlobSize(plain.length, vectors.blob.chunkSize)).toBe(cipher.length);
    expect(await decryptCloudBlob(blobKey, cipher)).toEqual(plain);
    expect(
      await encryptCloudBlob(blobKey, plain, vectors.blob.chunkSize, (i) => repeated(0x40 + i, 12))
    ).toEqual(cipher);

    const sendKey = hex(vectors.send.sendKey);
    const sendKeys = await deriveSendKeys(sendKey);
    expect(sendKeys.sendKeyUrl).toBe(vectors.send.sendKeyUrl);
    expect(base64UrlDecodeUnpadded(vectors.send.sendKeyUrl)).toEqual(sendKey);
    expect(await decryptCloudString(sendKeys.contentKey, vectors.send.encryptedText)).toBe(vectors.send.text);
    expect(await encryptCloudString(sendKeys.contentKey, vectors.send.text, repeated(0x04, 12))).toBe(
      vectors.send.encryptedText
    );
    expect(await deriveSendPasswordHash(vectors.send.password, sendKey)).toBe(vectors.send.passwordHash);
  });

  it("derives Argon2id keys deterministically via hash-wasm", async () => {
    const kdf = { ...MONICA_CLOUD_ARGON2ID_DEFAULT, iterations: 1 };
    const a = await deriveMasterKeys(" Argon@Example.com ", "secret-pass", kdf);
    const b = await deriveMasterKeys("argon@example.com", "secret-pass", kdf);
    expect(a.authHash).toBe(b.authHash);
  });

  it("round-trips empty and exact-boundary MCB1 blobs and rejects tampering", async () => {
    const key = await crypto.subtle.importKey("raw", repeated(0x5a, 32), "AES-GCM", false, ["encrypt", "decrypt"]);
    for (const len of [0, 1, 1024, 1025, 2048]) {
      const plain = new Uint8Array(len).map((_, i) => i & 0xff) as CloudBytes;
      const sealed = await encryptCloudBlob(key, plain, 1024);
      expect(sealed.length).toBe(encryptedCloudBlobSize(len, 1024));
      expect(await decryptCloudBlob(key, sealed)).toEqual(plain);

      await expect(decryptCloudBlob(key, sealed.subarray(0, sealed.length - 1))).rejects.toThrow();
      const flipped = new Uint8Array(sealed) as CloudBytes;
      flipped[flipped.length - 1] ^= 0x01;
      await expect(decryptCloudBlob(key, flipped)).rejects.toThrow();
    }
  });

  it("validates KDF parameters and server URLs", () => {
    expect(() => validateMonicaCloudKdf({ kdf: 0, iterations: 99_999, memoryKib: null, parallelism: null })).toThrow();
    expect(() => validateMonicaCloudKdf({ kdf: 1, iterations: 3, memoryKib: 32_768, parallelism: 4 })).toThrow();
    expect(() => validateMonicaCloudKdf({ kdf: 1, iterations: 1, memoryKib: 1_048_576, parallelism: 4 })).toThrow(/memory/);
    expect(() => validateMonicaCloudKdf({ kdf: 1, iterations: 10, memoryKib: 128 * 1024, parallelism: 4 })).toThrow(/work/);
    expect(normalizeMonicaCloudServerUrl("https://cloud.example.com/")).toBe("https://cloud.example.com");
    expect(normalizeMonicaCloudServerUrl("http://127.0.0.1:8000/api/v1")).toBe("http://127.0.0.1:8000");
    expect(() => normalizeMonicaCloudServerUrl("http://cloud.example.com")).toThrow();
    const credentialedUrl = `https://${"demoUser"}:${"demoPass"}@cloud.example.com`;
    expect(() => normalizeMonicaCloudServerUrl(credentialedUrl)).toThrow();
  });
});
