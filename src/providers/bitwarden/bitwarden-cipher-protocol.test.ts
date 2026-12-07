import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createLoginItem, type LoginItem, type ProviderAccount } from "../../core/model";
import { bytesToBase64 } from "../../security/encoding";
import { SecureVaultService } from "../../security/secure-vault-service";
import { MemoryVaultSessionStore } from "../../security/vault-session";
import { MemoryVaultStorage } from "../../security/vault-storage";
import { decryptBitwardenString, encryptBitwardenString, type BitwardenSymmetricKey } from "./bitwarden-crypto";
import { encodeBitwardenCipher, encodeBitwardenPasskeyCipher } from "./bitwarden-cipher-codec";
import { encryptBitwardenUriChecksum, extractBitwardenUserId, isValidBitwardenUserId, withBitwardenEncryptedFor } from "./bitwarden-cipher-protocol";
import { BitwardenClient } from "./bitwarden-client";
import { BitwardenProvider } from "./bitwarden-provider";
import { BitwardenAttachmentDownloadService } from "./bitwarden-attachments";
import { MemoryBitwardenAttachmentMutationStore } from "./bitwarden-attachment-mutation-store";
import { BitwardenAttachmentMutationService } from "./bitwarden-attachment-mutations";
import { prepareBitwardenTransferCipher, verifyBitwardenTransferCipher } from "./bitwarden-transfer-cipher";
import { BitwardenTransferRemote } from "./bitwarden-transfer-remote";
import { createPasskey } from "../../passkey/webauthn-core";

const KEY: BitwardenSymmetricKey = {
  encKey: Uint8Array.from({ length: 32 }, (_, index) => index + 11),
  macKey: Uint8Array.from({ length: 32 }, (_, index) => index + 77)
};
const ACCOUNT_UUID = "11111111-2222-4333-8444-555555555555";
const REVISION_1 = "2026-12-01T00:00:00.000Z";
const REVISION_2 = "2026-12-01T00:05:00.000Z";

function sha256Base64(value: string): string {
  return createHash("sha256").update(Buffer.from(value, "utf8")).digest("base64");
}

function account(extraConfig: Record<string, unknown> = {}): ProviderAccount {
  return {
    id: "provider-bw",
    kind: "bitwarden",
    name: "Bitwarden",
    enabled: true,
    isDefaultSaveTarget: true,
    config: {
      vaultUrl: "https://vault.example.test",
      apiUrl: "https://vault.example.test/api",
      identityUrl: "https://vault.example.test/identity",
      email: "alice@example.test",
      deviceId: "device-1",
      accessToken: "access-token",
      refreshToken: "refresh-token",
      expiresAt: Date.now() + 3_600_000,
      kdf: { type: 0, iterations: 100_000 },
      vaultKeyEnc: bytesToBase64(KEY.encKey),
      vaultKeyMac: bytesToBase64(KEY.macKey),
      ...extraConfig
    }
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("Bitwarden cipher upload protocol (encryptedFor & uriChecksum)", () => {
  it("validates user IDs and strips PascalCase EncryptedFor collisions", () => {
    expect(isValidBitwardenUserId(ACCOUNT_UUID)).toBe(true);
    expect(isValidBitwardenUserId("")).toBe(false);
    expect(isValidBitwardenUserId("  ")).toBe(false);
    expect(isValidBitwardenUserId("bad\nid")).toBe(false);
    expect(extractBitwardenUserId({ profile: { id: ACCOUNT_UUID } })).toBe(ACCOUNT_UUID);
    expect(extractBitwardenUserId(undefined, { accountState: { userId: ACCOUNT_UUID } })).toBe(ACCOUNT_UUID);

    const normalized = withBitwardenEncryptedFor({ type: 1, EncryptedFor: "stale" }, ACCOUNT_UUID);
    expect(normalized).toEqual({ type: 1, encryptedFor: ACCOUNT_UUID });
    expect(() => withBitwardenEncryptedFor({ type: 1 }, "")).toThrow(/账户身份/);
  });

  it("includes encryptedFor and SHA-256 uriChecksum on sync create and update against a strict Vaultwarden-style server", async () => {
    const writes: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
    const remoteCiphers: Record<string, unknown>[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method || "GET";
      if (url.pathname === "/api/sync") {
        return json({ profile: { id: ACCOUNT_UUID, email: "alice@example.test" }, folders: [], ciphers: remoteCiphers });
      }
      if (url.pathname === "/api/ciphers" && method === "POST") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.encryptedFor !== ACCOUNT_UUID) return new Response("missing field `encryptedFor`", { status: 422 });
        writes.push({ method, path: url.pathname, body });
        const stored: Record<string, unknown> = { ...body, id: "cipher-created-1", creationDate: REVISION_1, revisionDate: REVISION_1 };
        delete stored.encryptedFor;
        remoteCiphers.push(stored);
        return json(stored);
      }
      if (url.pathname === "/api/ciphers/cipher-created-1" && method === "PUT") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.encryptedFor !== ACCOUNT_UUID) return new Response("missing field `encryptedFor`", { status: 422 });
        writes.push({ method, path: url.pathname, body });
        const stored: Record<string, unknown> = { ...body, id: "cipher-created-1", creationDate: REVISION_1, revisionDate: REVISION_2 };
        delete stored.encryptedFor;
        remoteCiphers[0] = stored;
        return json(stored);
      }
      throw new Error(`Unexpected ${method} ${url.pathname}`);
    }) as unknown as typeof fetch;

    const provider = new BitwardenProvider(fetcher);
    const createdLocal: LoginItem = {
      ...createLoginItem({
        title: "GitHub",
        username: "octocat",
        password: "initial-password",
        uris: ["https://github.com/login", "https://example.test/path?a=1"],
        providerRefs: [{ providerId: "provider-bw" }]
      }),
      id: "local-new-1",
      createdAt: REVISION_1,
      updatedAt: REVISION_1
    };

    const first = await provider.sync(account(), { now: REVISION_1, localItems: [createdLocal] });
    expect(first.conflicts).toEqual([]);
    expect(writes).toHaveLength(1);
    expect(writes[0].body.encryptedFor).toBe(ACCOUNT_UUID);
    const createdUris = ((writes[0].body.login as Record<string, unknown>).uris as Array<Record<string, unknown>>);
    expect(createdUris).toHaveLength(2);
    expect(await decryptBitwardenString(String(createdUris[0].uriChecksum), KEY)).toBe(sha256Base64("https://github.com/login"));
    expect(await decryptBitwardenString(String(createdUris[1].uriChecksum), KEY)).toBe(sha256Base64("https://example.test/path?a=1"));

    // An unrelated edit reuses the existing valid uriChecksum ciphertext without churn.
    const syncedItem = first.items.find((item): item is LoginItem => item.id === createdLocal.id)!;
    const edited: LoginItem = { ...syncedItem, password: "rotated-password", updatedAt: REVISION_2 };
    const second = await provider.sync(account(), { now: REVISION_2, localItems: [edited] });
    expect(second.conflicts).toEqual([]);
    expect(writes).toHaveLength(2);
    expect(writes[1].body.encryptedFor).toBe(ACCOUNT_UUID);
    expect(writes[1].body.lastKnownRevisionDate).toBe(REVISION_1);
    const updatedUris = ((writes[1].body.login as Record<string, unknown>).uris as Array<Record<string, unknown>>);
    expect(updatedUris[0].uriChecksum).toBe(createdUris[0].uriChecksum);
    expect(updatedUris[1].uriChecksum).toBe(createdUris[1].uriChecksum);
  });

  it("reuses existing valid uriChecksum and recomputes corrupted checksums on login and passkey ciphers", async () => {
    const uri = "https://auth.example.test/sign-in";
    const validChecksum = await encryptBitwardenUriChecksum(uri, KEY);
    expect(await encryptBitwardenUriChecksum(uri, KEY, validChecksum)).toBe(validChecksum);

    const wrongChecksum = await encryptBitwardenString("not-the-right-hash", KEY);
    const recomputed = await encryptBitwardenUriChecksum(uri, KEY, wrongChecksum);
    expect(recomputed).not.toBe(wrongChecksum);
    expect(await decryptBitwardenString(recomputed, KEY)).toBe(sha256Base64(uri));

    const generated = await createPasskey({
      origin: "https://auth.example.test",
      challenge: "AQIDBAUGBwgJCgsMDQ4PEA",
      rpName: "Auth Example",
      userId: "dXNlcg",
      userName: "alice",
      userDisplayName: "Alice",
      algorithms: [-7],
      excludeCredentialIds: []
    });
    const passkeyEncoded = await encodeBitwardenPasskeyCipher({
      id: "pk-1",
      kind: "passkey",
      sourceMode: "bitwarden",
      title: "Auth Example",
      rpId: "auth.example.test",
      rpName: "Auth Example",
      credentialId: generated.credentialId,
      userHandle: "dXNlcg",
      userName: "alice",
      userDisplayName: "Alice",
      algorithm: -7,
      keyAlgorithm: "ECDSA",
      publicKey: generated.publicKeySpki,
      privateKeyPkcs8: generated.privateKeyPkcs8,
      signCount: 0,
      discoverable: true,
      favorite: false,
      notes: "",
      createdAt: REVISION_1,
      updatedAt: REVISION_1,
      providerRefs: [{ providerId: "provider-bw" }]
    }, KEY);
    const pkUris = ((passkeyEncoded.login as Record<string, unknown>).uris as Array<Record<string, unknown>>);
    expect(await decryptBitwardenString(String(pkUris[0].uriChecksum), KEY)).toBe(sha256Base64("https://auth.example.test"));

    const preserved = {
      Id: "cipher-1",
      Type: 1,
      Name: await encryptBitwardenString("Old", KEY),
      Login: {
        Username: await encryptBitwardenString("alice", KEY),
        Password: null,
        Uris: [{ Uri: await encryptBitwardenString(uri, KEY), Match: 0, UriChecksum: validChecksum }],
        Fido2Credentials: []
      }
    };
    const encoded = await encodeBitwardenCipher(createLoginItem({
      title: "Old",
      username: "alice",
      password: "",
      uris: [uri]
    }), KEY, preserved);
    const encodedUris = ((encoded.login as Record<string, unknown>).uris as Array<Record<string, unknown>>);
    expect(encodedUris[0].uriChecksum).toBe(validChecksum);
    expect(encodedUris[0]).not.toHaveProperty("UriChecksum");
  });

  it("falls back to GET /accounts/profile when userId is absent and rejects mismatched account email or missing ID", async () => {
    const profileOk = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/accounts/profile")) return json({ id: ACCOUNT_UUID, email: "ALICE@example.test" });
      throw new Error(`Unexpected ${input}`);
    }) as unknown as typeof fetch;
    const clientOk = new BitwardenClient(profileOk, { baseDelayMs: 0, jitterRatio: 0, timeoutMs: 2_000 });
    const session = account().config as import("./bitwarden-client").BitwardenSessionConfig;
    await expect(clientOk.getProfile(session)).resolves.toMatchObject({ userId: ACCOUNT_UUID });

    const profileMismatch = vi.fn(async () => json({ id: ACCOUNT_UUID, email: "other@example.test" })) as unknown as typeof fetch;
    const clientMismatch = new BitwardenClient(profileMismatch, { baseDelayMs: 0, jitterRatio: 0, timeoutMs: 2_000 });
    await expect(clientMismatch.getProfile(session)).rejects.toThrow(/账户已变化/);

    const profileMissingId = vi.fn(async () => json({ email: "alice@example.test" })) as unknown as typeof fetch;
    const clientMissingId = new BitwardenClient(profileMissingId, { baseDelayMs: 0, jitterRatio: 0, timeoutMs: 2_000 });
    await expect(clientMissingId.getProfile(session)).rejects.toThrow(/账户身份不可用/);
  });

  it("attaches encryptedFor on BitwardenTransferRemote.create without mutating the prepared payload", async () => {
    const sourceRaw = {
      id: "source-cipher-1",
      type: 1,
      name: await encryptBitwardenString("Transfer Me", KEY),
      notes: null,
      favorite: false,
      reprompt: 0,
      revisionDate: REVISION_1,
      creationDate: REVISION_1,
      login: {
        username: await encryptBitwardenString("alice", KEY),
        password: await encryptBitwardenString("secret", KEY),
        uris: [{ uri: await encryptBitwardenString("https://transfer.example.test", KEY), match: 0 }]
      }
    };
    const prepared = await prepareBitwardenTransferCipher({
      operationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1",
      copyId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2",
      targetProviderId: "provider-bw",
      source: sourceRaw,
      sourceOwnerKey: KEY,
      targetOwnerKey: KEY
    });
    expect(JSON.parse(prepared.payloadJson)).not.toHaveProperty("encryptedFor");

    let posted: Record<string, unknown> | undefined;
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/sync") return json({ profile: { id: ACCOUNT_UUID }, ciphers: [] });
      if (url.pathname === "/api/ciphers" && init?.method === "POST") {
        posted = JSON.parse(String(init.body)) as Record<string, unknown>;
        return json({ ...posted, id: "copied-cipher-1", revisionDate: REVISION_2, creationDate: REVISION_2 });
      }
      throw new Error(`Unexpected ${init?.method} ${url.pathname}`);
    }) as unknown as typeof fetch;

    const targetAccount = account();
    const record = {
      version: 1 as const,
      id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2",
      operationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1",
      target: targetAccount,
      sourceItemIds: ["source-item-1"],
      sourceSnapshotSha256: prepared.sourceSha256,
      stage: "attempted" as const,
      revision: 1,
      prepared,
      files: [],
      attachmentReceipts: [],
      createdAt: REVISION_1,
      updatedAt: REVISION_1
    };
    const store = {
      read: async () => record,
      advance: async () => record,
      materialize: async () => record,
      account: async () => targetAccount,
      saveSession: async (_id: string, previous: ProviderAccount) => previous
    };
    const client = new BitwardenClient(fetcher, { baseDelayMs: 0, jitterRatio: 0, timeoutMs: 2_000 });
    const remote = new BitwardenTransferRemote(
      "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2",
      store,
      client,
      new BitwardenAttachmentDownloadService({ fetcher }),
      new BitwardenAttachmentMutationService({ fetcher, store: new MemoryBitwardenAttachmentMutationStore() })
    );
    await remote.list();
    const createdRaw = await remote.create(JSON.parse(prepared.payloadJson) as Record<string, unknown>);
    expect(posted?.encryptedFor).toBe(ACCOUNT_UUID);
    // verifyBitwardenTransferCipher tolerates servers echoing encryptedFor.
    await expect(verifyBitwardenTransferCipher(prepared, createdRaw, KEY)).resolves.toHaveLength(1);
    remote.dispose();
  });

  it("marks failed local create conflicts with uploadFailed and prevents use-remote from deleting the unsynced local item", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/sync") return json({ profile: { id: ACCOUNT_UUID }, ciphers: [] });
      if (url.pathname === "/api/ciphers" && init?.method === "POST") {
        return new Response("Unprocessable Entity", { status: 422 });
      }
      throw new Error(`Unexpected ${init?.method} ${url.pathname}`);
    }) as unknown as typeof fetch;

    const provider = new BitwardenProvider(fetcher);
    const localNew: LoginItem = {
      ...createLoginItem({
        title: "Unsynced Local Entry",
        username: "alice",
        password: "local-only-password",
        uris: ["https://new.example.test"],
        providerRefs: [{ providerId: "provider-bw" }]
      }),
      id: "local-create-failed",
      createdAt: REVISION_1,
      updatedAt: REVISION_1
    };

    const syncResult = await provider.sync(account(), { now: REVISION_1, localItems: [localNew] });
    expect(syncResult.conflicts).toHaveLength(1);
    expect(syncResult.conflicts[0]).toMatchObject({ itemId: localNew.id, uploadFailed: true });
    expect(syncResult.conflicts[0].remote).toBeUndefined();

    const vault = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await vault.setup("");
    await vault.upsertProvider(account());
    await vault.applyProviderSync("provider-bw", syncResult.items, syncResult.accountPatch, syncResult.conflicts);

    const conflicts = await vault.listProviderConflicts("provider-bw");
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].uploadFailed).toBe(true);

    // Accepting "remote deletion" must be rejected so the local entry is never lost.
    await expect(vault.resolveProviderConflict(conflicts[0].id, "use-remote")).rejects.toThrow(/尚未上传到 Bitwarden/);
    expect(await vault.getItem(localNew.id)).toMatchObject({ id: localNew.id, title: "Unsynced Local Entry" });

    // Keeping local clears the conflict and requeues creation for retry.
    await vault.resolveProviderConflict(conflicts[0].id, "keep-local");
    expect(await vault.listProviderConflicts("provider-bw")).toEqual([]);
    expect((await vault.readState()).mutationQueue).toContainEqual(expect.objectContaining({
      providerId: "provider-bw",
      itemId: localNew.id,
      operation: "create"
    }));
    await vault.lock();
  });
});
