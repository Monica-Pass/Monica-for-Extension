import { describe, expect, it, vi } from "vitest";
import { createEmptyVaultState, createLoginItem, type LoginItem, type PasskeyItem, type VaultItem, type VaultState } from "../core/model";
import { MAX_SOURCE_RECORD_PAYLOAD_BYTES } from "../core/source-records";
import { decryptVaultState, deriveVaultKey, encryptVaultState, type Pbkdf2VaultKdfParameters } from "./vault-crypto";
import { MemoryVaultSessionStore } from "./vault-session";
import { SecureVaultService, VaultHelloRequiredError, VaultLockedError, VaultUnlockError } from "./secure-vault-service";
import { MemoryVaultStorage } from "./vault-storage";
import { prepareRecords } from "./vault-records";
import { MemoryVaultDeviceKeyStore } from "./vault-device-key";
import { MonicaWebDavProvider } from "../providers/webdav/monica-webdav-provider";

const REVISION_FOR_PASSKEY_TEST = "2026-08-31T00:00:00.000Z";
const P256_PKCS8_FOR_PASSKEY_TEST = "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgsloK6aKNvj0CZMYdBdSZs+AUAsFy1t66q4tq5SvyeJahRANCAASlCTbHlIcaKQ2lzoEFhtjkLEO++f3cYq6FMYG7eH3BmuLQPz71FAtWq4z+tIb7oequwhUJL3xos1nA8jFqpkDs";

describe("encrypted vault", () => {
  it("skips native preparation without a queued MDBX write and revokes ineligible grants", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("synthetic local edit password");
    await service.upsertProvider({ id: "unused", kind: "mdbx2", enabled: true, name: "Test", isDefaultSaveTarget: false, config: {} });
    const prepare = vi.fn();
    service.bindMdbx2LocalWriter({ prepare } as unknown as Parameters<typeof service.bindMdbx2LocalWriter>[0]);
    const login = await service.upsertItem(createLoginItem({ title: "Test", password: "synthetic", uris: ["https://example.test"] }), true);
    expect((await service.readState()).settings.lockedAutofillItemIds).toEqual([login.id]);
    await service.upsertItem({ ...login, archivedAt: login.updatedAt });
    expect((await service.readState()).settings.lockedAutofillItemIds).toEqual([]);
    expect(prepare).not.toHaveBeenCalled();
  });

  it("projects only pending routes, queue statistics and isolated conflicts, and rejects locked reads", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("synthetic projections password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Test", enabled: true, isDefaultSaveTarget: false, config: {} });
    const item = createLoginItem({ title: "Test", password: "synthetic", uris: ["https://example.test"] });
    item.providerRefs = [{ providerId: "bw" }];
    await service.upsertItem(item);
    const whole = vi.spyOn(service, "readState");
    expect(await service.pendingSyncProviderIds()).toEqual(["bw"]);
    expect((await service.providerQueueStatus()).find(row => row.providerId === "bw")).toEqual({
      providerId: "bw", pending: 1, failed: 0, recovering: 0, maxAttempts: 0, lastError: undefined
    });
    await service.applyProviderSync("bw", [item], undefined, [{ itemId: item.id, reason: "Review", local: item }]);
    expect(await service.pendingSyncProviderIds()).toEqual([]);
    expect((await service.providerQueueStatus()).find(row => row.providerId === "bw")).toMatchObject({ failed: 1, lastError: "Review" });
    const conflicts = await service.listProviderConflicts("bw");
    conflicts[0].local!.title = "changed by caller";
    expect((await service.listProviderConflicts())[0].local?.title).toBe("Test");
    expect(await service.listProviderConflicts("another")).toEqual([]);
    expect(whole).not.toHaveBeenCalled();
    await service.lock();
    await expect(service.pendingSyncProviderIds()).rejects.toThrow(VaultLockedError);
    await expect(service.providerQueueStatus()).rejects.toThrow(VaultLockedError);
    await expect(service.listProviderConflicts()).rejects.toThrow(VaultLockedError);
  });

  it("reuses verified record blocks only within the unlock session and isolates the returned state", async () => {
    const password = "synthetic record vault password";
    const { key, kdf } = await deriveVaultKey(password);
    const state = createEmptyVaultState();
    state.items = [createLoginItem({ title: "Original", password: "synthetic", uris: ["https://example.test"] })];
    const plan = await prepareRecords(state, key, kdf, state.updatedAt);
    const blocks = vi.fn(async (ids: string[]) => new Map(ids.map(id => [id, plan.puts.get(id)!])));
    const sessions = new MemoryVaultSessionStore();
    const service = new SecureVaultService({
      read: async () => structuredClone(plan.head), write: vi.fn(), clear: vi.fn(),
      records: { blocks, stage: vi.fn(), activate: vi.fn(), checkpointDue: vi.fn(), commit: vi.fn() }
    }, sessions);
    const unlocked = await service.unlock(password);
    unlocked.items[0].title = "Changed by caller";
    expect(blocks).toHaveBeenCalled();
    blocks.mockClear();
    expect((await service.itemSnapshot("")).items[0].title).toBe("Original");
    expect(blocks).not.toHaveBeenCalled();
    await sessions.write({ ...sessions.session!, id: crypto.randomUUID() });
    expect((await service.listItems())[0].title).toBe("Original");
    expect(blocks).toHaveBeenCalled();
    await sessions.clear();
    await expect(service.itemSnapshot("")).rejects.toThrow(VaultLockedError);
  });

  it("publishes only committed website changes and rebuilds OTP associations after a sync", async () => {
    const password = "synthetic synced record password";
    const { key, kdf } = await deriveVaultKey(password);
    const state = createEmptyVaultState();
    state.providers.push({ id: "bw", kind: "bitwarden", name: "Test", enabled: true, isDefaultSaveTarget: false, config: {} });
    const rows = ["one", "two"].map(name => ({
      ...createLoginItem({ title: name, uris: ["https://" + name + ".test"] }),
      providerRefs: [{ providerId: "bw", remoteId: name }]
    }));
    for (let i = 2; i < 70; i++) rows.push({ ...createLoginItem({ title: "row-" + i }), providerRefs: [{ providerId: "bw", remoteId: String(i) }] });
    state.items = rows;
    const initial = await prepareRecords(state, key, kdf, state.updatedAt);
    let head = initial.head, fail = false;
    const clearCache = vi.fn();
    const service = new SecureVaultService({
      read: async () => structuredClone(head), write: vi.fn(), clear: vi.fn(),
      records: {
        blocks: async ids => new Map(ids.map(id => [id, initial.puts.get(id)!])),
        stage: vi.fn(), activate: vi.fn(), checkpointDue: async () => false,
        commit: async (_, plan) => {
          if (fail) throw new Error("commit failed");
          head = plan.head;
          for (const [id, value] of plan.puts) initial.puts.set(id, value);
        }
      }
    }, new MemoryVaultSessionStore(), undefined, undefined, undefined, undefined, clearCache);
    await service.unlock(password);
    const site = async (name: string) => (await service.readCredentialSaveContext("https://" + name + ".test")).items.map(item => item.id);
    expect(await site("one")).toEqual([rows[0].id]);
    await service.listLoginSummaries({ text: "one" });
    rows[0].uris = ["https://three.test"];
    rows[0].uriRules = [{ uri: rows[0].uris[0], matchType: "base-domain" }];
    fail = true;
    await expect(service.applyProviderSync("bw", rows)).rejects.toThrow("commit failed");
    expect(await site("three")).toEqual([]);
    expect(await site("one")).toEqual([rows[0].id]);
    fail = false;
    const sources = rows.map((row, i) => ({ providerId: "bw", remoteId: String(i), format: "test", encoding: "json", payload: row.title, contentHash: "test" }));
    await service.applyProviderSync("bw", rows, undefined, [], sources);
    expect((await service.readState()).sourceRecords).toHaveLength(sources.length);
    expect(await site("one")).toEqual([]);
    expect(await site("three")).toEqual([rows[0].id]);
    rows[1].uris = ["https://four.test"];
    rows[1].uriRules = [{ uri: rows[1].uris[0], matchType: "base-domain" }];
    sources[67].payload = "updated";
    await service.applyProviderSync("bw", rows, undefined, [], sources);
    sources[67].payload = "external";
    expect((await service.readState()).sourceRecords[67].payload).toBe("updated");
    [sources[1], sources[68]] = [sources[68], sources[1]];
    await service.applyProviderSync("bw", rows, undefined, [], sources);
    expect((await service.readState()).sourceRecords).toEqual(sources);
    expect(await site("two")).toEqual([]);
    expect(await site("four")).toEqual([rows[1].id]);
    rows[0].totpSecret = "JBSWY3DPEHPK3PXP";
    await service.applyProviderSync("bw", rows);
    expect(await service.listLoginSummaries({ text: "three" })).toMatchObject({ items: [{ id: rows[0].id, hasTotp: true }] });
    const added = await service.upsertItem(createLoginItem({ title: "Local addition" }));
    expect((await service.listItems()).map(item => item.id)).toContain(added.id);
    await service.applyProviderSync("bw", rows, undefined, [], sources.slice(0, 1));
    expect((await service.readState()).sourceRecords).toEqual(sources.slice(0, 1));
    const saved = await service.readState();
    await service.lock();
    await service.unlock(password);
    expect(await service.readState()).toEqual(saved);
    clearCache.mockClear();
    await service.lock();
    expect(clearCache).toHaveBeenCalled();
    await expect(site("three")).rejects.toThrow(VaultLockedError);
  });

  it("limits save prompts to the matching site and provider labels in an unlocked vault", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const login = createLoginItem({ title: "Example", username: "synthetic", password: "synthetic", uris: ["https://example.test"] });
    const other = createLoginItem({ title: "Other", username: "other", password: "other", uris: ["https://other.test"] });
    await service.setup("save projection password", [login, other]);
    const context = await service.readCredentialSaveContext("https://example.test/login");
    expect(context.items.map(item => item.id)).toEqual([login.id]);
    expect(context.providers.length).toBeGreaterThan(0);
    for (const provider of context.providers) expect(provider).not.toHaveProperty("config");
    expect((await service.readCredentialSaveContext()).items).toEqual([]);
    await service.lock();
    await expect(service.readCredentialSaveContext("https://example.test")).rejects.toThrow(VaultLockedError);
  });

  it("keeps WebDAV and Bitwarden copies of the same Passkey as typed provider-owned records", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("dual provider Passkey password");
    await service.upsertProvider({ id: "webdav-passkey", kind: "monica-webdav", name: "Android WebDAV", enabled: true, isDefaultSaveTarget: false, config: {} });
    await service.upsertProvider({ id: "bw-passkey", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const shared = {
      kind: "passkey" as const, title: "Example", favorite: false, notes: "", createdAt: REVISION_FOR_PASSKEY_TEST,
      updatedAt: REVISION_FOR_PASSKEY_TEST, credentialId: "00112233-4455-6677-8899-aabbccddeeff", rpId: "example.com",
      rpName: "Example", userHandle: "dXNlcg", userName: "joy", userDisplayName: "Joy", algorithm: -7,
      publicKey: "", privateKeyPkcs8: P256_PKCS8_FOR_PASSKEY_TEST, signCount: 0, discoverable: true
    };
    const webdav: PasskeyItem = { ...shared, id: "webdav-copy", sourceMode: "browser-local", providerRefs: [{ providerId: "webdav-passkey", remoteId: "folders/_root/passkeys/passkey_shared.json" }] };
    const bitwarden: PasskeyItem = { ...shared, id: "bitwarden-copy", sourceMode: "bitwarden", providerRefs: [{ providerId: "bw-passkey", remoteId: "cipher-1#fido2:00112233-4455-6677-8899-aabbccddeeff" }] };

    await service.applyProviderSync("webdav-passkey", [webdav]);
    await service.applyProviderSync("bw-passkey", [...await service.listItems(), bitwarden]);

    const passkeys = (await service.listItems()).filter((item): item is PasskeyItem => item.kind === "passkey");
    expect(passkeys).toHaveLength(2);
    expect(passkeys.map((item) => item.providerRefs[0].providerId).sort()).toEqual(["bw-passkey", "webdav-passkey"]);
  });
  it("keeps a durable mutation successful when only session activity refresh fails", async () => {
    class FailingRefreshSessionStore extends MemoryVaultSessionStore {
      private writes = 0;

      override async write(session: Parameters<MemoryVaultSessionStore["write"]>[0]): Promise<void> {
        this.writes += 1;
        if (this.writes === 2) throw new Error("session refresh failed");
        await super.write(session);
      }
    }

    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new FailingRefreshSessionStore());
    await service.setup("durable mutation password");
    const login = createLoginItem({ title: "Durable", password: "secret", uris: ["example.com"] });
    await expect(service.upsertItem(login)).resolves.toMatchObject({ id: login.id });
    expect((await service.readState()).items).toEqual([expect.objectContaining({ id: login.id })]);
  });

  it("encrypts secrets and rejects the wrong password", async () => {
    const storage = new MemoryVaultStorage();
    const sessions = new MemoryVaultSessionStore();
    const service = new SecureVaultService(storage, sessions);
    const username = "plaintext-username-sentinel-joyins-20260807";
    const password = "plaintext-password-sentinel-super-secret-value-20260807";
    const login = createLoginItem({ title: "Example", username, password, uris: ["example.com"] });
    await service.setup("a strong master password", [login]);
    expect(storage.envelope?.kdf).toMatchObject({ name: "ARGON2ID", memoryKiB: 64 * 1024, iterations: 3, parallelism: 1 });

    const serializedEnvelope = JSON.stringify(storage.envelope);
    expect(serializedEnvelope).not.toContain(password);
    expect(serializedEnvelope).not.toContain(username);

    await service.lock();
    await expect(service.unlock("wrong password")).rejects.toBeInstanceOf(VaultUnlockError);
    expect((await service.unlock("a strong master password")).items[0]).toMatchObject({ kind: "login", username, password });
  });

  it("keeps the Bitwarden custom-field adapter marker inside the encrypted vault", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    const login: LoginItem = {
      ...createLoginItem({ title: "Bitwarden", password: "secret", uris: ["example.com"] }),
      bitwardenCustomFieldsVersion: 1,
      providerRefs: [{ providerId: "bitwarden-1", remoteId: "cipher-1", revision: "2026-08-07T00:00:00.000Z" }]
    };

    await service.setup("bitwarden marker password", [login]);

    expect(JSON.stringify(storage.envelope)).not.toContain("bitwardenCustomFieldsVersion");
    await service.lock();
    expect((await service.unlock("bitwarden marker password")).items[0]).toMatchObject({
      id: login.id,
      bitwardenCustomFieldsVersion: 1
    });
  });

  it("requires an active session for CRUD and automatically expires it", async () => {
    let now = 1_700_000_000_000;
    const storage = new MemoryVaultStorage();
    const sessions = new MemoryVaultSessionStore();
    const service = new SecureVaultService(storage, sessions, () => now);
    await service.setup("another strong password");
    const login = createLoginItem({ title: "Account", password: "secret", uris: ["example.com"] });
    await service.upsertItem(login);
    expect(await service.listItems()).toHaveLength(1);

    now += 16 * 60_000;
    expect(await service.status()).toBe("locked");
    await expect(service.listItems()).rejects.toBeInstanceOf(VaultLockedError);
  });

  it("separates active, archived, and deleted items through dedicated manager views", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const archivedAt = "2026-08-08T12:00:00.000Z";
    const deletedAt = "2026-08-08T13:00:00.000Z";
    const active = createLoginItem({ title: "Active" });
    const archived = { ...createLoginItem({ title: "Archived" }), archivedAt };
    const deleted = { ...createLoginItem({ title: "Deleted" }), deletedAt };
    await service.setup("item views password", [active, archived, deleted]);

    expect((await service.listItems()).map((item) => item.id)).toEqual([active.id]);
    expect((await service.listArchivedItems()).map((item) => item.id)).toEqual([archived.id]);
    expect((await service.listDeletedItems()).map((item) => item.id)).toEqual([deleted.id]);
  });

  it("cancels an unattempted provider delete when a trashed item is restored", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("restore queued delete password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const item = createLoginItem({
      title: "Restore before sync",
      providerRefs: [{ providerId: "bw", remoteId: "cipher-restore", revision: "2026-08-08T10:00:00.000Z" }]
    });
    await service.applyProviderSync("bw", [item]);
    await service.deleteItem(item.id);

    const restored = await service.restoreItem(item.id);
    const state = await service.readState();

    expect(restored).toMatchObject({ id: item.id, deletedAt: undefined });
    expect(state.mutationQueue).toEqual([]);
    expect(state.providerMutationReceipts).toEqual([]);
  });

  it("restores every Bitwarden Cipher sibling together while retaining archive state", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("restore sibling password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const deletedAt = "2026-08-08T13:00:00.000Z";
    const archivedAt = "2026-08-08T12:00:00.000Z";
    const login: LoginItem = {
      ...createLoginItem({ title: "Cipher parent" }),
      archivedAt,
      deletedAt,
      providerRefs: [{ providerId: "bw", remoteId: "cipher-siblings", revision: "2026-08-08T10:00:00.000Z" }]
    };
    const passkey: PasskeyItem = {
      id: "cipher-passkey",
      kind: "passkey",
      title: "Cipher Passkey",
      favorite: false,
      notes: "",
      createdAt: "2026-08-08T10:00:00.000Z",
      updatedAt: "2026-08-08T10:00:00.000Z",
      deletedAt,
      providerRefs: [{ providerId: "bw", remoteId: "cipher-siblings#fido2:credential", revision: "2026-08-08T10:00:00.000Z" }],
      credentialId: "credential",
      rpId: "example.com",
      rpName: "Example",
      userHandle: "user",
      userName: "user",
      userDisplayName: "User",
      algorithm: -7,
      publicKey: "public",
      privateKeyPkcs8: "private",
      signCount: 0,
      discoverable: true,
      sourceMode: "bitwarden"
    };
    await service.applyProviderSync("bw", [login, passkey]);

    await service.restoreItem(passkey.id);
    const state = await service.readState();

    expect(state.items.find((item) => item.id === login.id)).toMatchObject({ archivedAt });
    expect(state.items.filter((item) => item.id === login.id || item.id === passkey.id).every((item) => !item.deletedAt)).toBe(true);
    expect(state.mutationQueue).toEqual(expect.arrayContaining([
      expect.objectContaining({ itemId: login.id, operation: "update" }),
      expect.objectContaining({ itemId: passkey.id, operation: "update" })
    ]));
  });

  it("keeps provider credentials inside the encrypted envelope", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("provider master password");
    await service.upsertProvider({
      id: "webdav-1",
      kind: "monica-webdav",
      name: "Android WebDAV",
      enabled: true,
      isDefaultSaveTarget: false,
      config: {
        baseUrl: "https://cloud.example.com/private-dav",
        username: "webdav-user",
        password: "webdav-secret",
        backupPassword: "android-backup-secret"
      }
    });

    const serializedEnvelope = JSON.stringify(storage.envelope);
    expect(serializedEnvelope).not.toContain("webdav-secret");
    expect(serializedEnvelope).not.toContain("android-backup-secret");
    const publicConfig = (await service.listProviders()).find((provider) => provider.id === "webdav-1")?.config;
    expect(publicConfig).toMatchObject({
      baseUrl: "https://cloud.example.com/private-dav",
      username: "webdav-user",
      passwordConfigured: true,
      backupPasswordConfigured: true
    });
    expect(JSON.stringify(publicConfig)).not.toMatch(/webdav-secret|android-backup-secret/);

    const returned = await service.upsertProvider({
      id: "bitwarden-1",
      kind: "bitwarden",
      name: "Bitwarden",
      enabled: true,
      isDefaultSaveTarget: false,
      config: {
        vaultUrl: "https://vault.bitwarden.com",
        email: "joy@example.com",
        accessToken: "bitwarden-access-secret",
        refreshToken: "bitwarden-refresh-secret",
        vaultKeyEnc: "vault-key-secret"
      }
    });
    expect(returned.config).toMatchObject({ vaultUrl: "https://vault.bitwarden.com", email: "joy@example.com", authenticated: true });
    expect(JSON.stringify(await service.listProviders())).not.toMatch(/bitwarden-access-secret|bitwarden-refresh-secret|vault-key-secret/);

    const keePass = await service.upsertProvider({
      id: "keepass-1",
      kind: "keepass",
      name: "KeePass",
      enabled: true,
      isDefaultSaveTarget: false,
      config: {
        fileName: "personal.kdbx",
        databaseId: "7",
        protectionMode: "password-and-key-file",
        password: "keepass-password-secret",
        keyFile: "keepass-key-secret"
      }
    });
    expect(keePass.config).toEqual({ fileName: "personal.kdbx", databaseId: 7, protectionMode: "password-and-key-file" });
    expect(JSON.stringify(await service.listProviders())).not.toMatch(/keepass-password-secret|keepass-key-secret/);

    const localKeePass = await service.upsertProvider({ ...keePass, config: { ...keePass.config,
      sourceMode: 'local-file', localFileSourceSha256: 'a'.repeat(64), cacheEncryptionKey: 'local-receipt-secret' } });
    expect(localKeePass.config.localFileSourceSha256).toBe('a'.repeat(64));
    expect(JSON.stringify(await service.listProviders())).not.toContain('local-receipt-secret');

    const remoteKeePass = await service.upsertProvider({
      id: "keepass-remote",
      kind: "keepass",
      name: "Remote KeePass",
      enabled: true,
      isDefaultSaveTarget: false,
      config: {
        fileName: "remote.kdbx",
        sourceMode: "webdav",
        protectionMode: "password",
        webDavBaseUrl: "https://dav.example.test/files/demo",
        webDavUsername: "demo",
        webDavPassword: "remote-webdav-secret",
        remotePath: "vaults/remote.kdbx",
        databasePassword: "remote-database-secret",
        keyFile: "remote-key-file-secret",
        workingCopyRevision: 2,
        remoteEtag: '"etag-2"',
        remoteLastErrorCode: "timeout",
        remoteLastErrorRetryable: true,
        remoteLastErrorAt: "2026-08-07T10:00:00.000Z"
      }
    });
    expect(remoteKeePass.config).toEqual({
      fileName: "remote.kdbx",
      sourceMode: "webdav",
      protectionMode: "password",
      webDavBaseUrl: "https://dav.example.test/files/demo",
      webDavUsername: "demo",
      remotePath: "vaults/remote.kdbx",
      webDavPasswordConfigured: true,
      databaseCredentialStored: true,
      keyFileConfigured: true,
      workingCopyAvailable: true,
      remoteEtagAvailable: true,
      remoteLastErrorCode: "timeout",
      remoteLastErrorRetryable: true,
      remoteLastErrorAt: "2026-08-07T10:00:00.000Z"
    });
    expect(JSON.stringify(await service.listProviders())).not.toMatch(/remote-webdav-secret|remote-database-secret|remote-key-file-secret|etag-2/);

    const mdbx2 = await service.upsertProvider({
      id: "mdbx2-1",
      kind: "mdbx2",
      name: "MDBX2",
      enabled: true,
      isDefaultSaveTarget: false,
      config: {
        vaultHandle: "11111111-1111-4111-8111-111111111111",
        schemaVersion: 17,
        hostVerifiedAt: "2026-08-01T00:00:00.000Z",
        webDavBaseUrl: "https://vault.example/dav",
        webDavUsername: "joyins",
        webDavPassword: "mdbx2-webdav-secret",
        remotePath: "vaults/main.mdbx",
        syncStateHandle: "22222222-2222-4222-8222-222222222222",
        password: "mdbx2-password-secret",
        keyMaterialBase64: "mdbx2-key-secret"
      }
    });
    expect(mdbx2.config).toEqual({
      formatVersion: "MDBX-2",
      runtimeBackend: "native",
      vaultHandle: "11111111-1111-4111-8111-111111111111",
      schemaVersion: 17,
      syncTransport: "webdav",
      webDavBaseUrl: "https://vault.example/dav",
      webDavUsername: "joyins",
      webDavPasswordConfigured: true,
      oneDriveDriveId: undefined,
      remotePath: "vaults/main.mdbx",
      syncConfigured: true,
      hostVerifiedAt: "2026-08-01T00:00:00.000Z"
    });
    expect(JSON.stringify(await service.listProviders())).not.toMatch(/mdbx2-password-secret|mdbx2-key-secret|mdbx2-webdav-secret|22222222-2222-4222-8222-222222222222/);
  });

  it("accepts four-character master passwords and rejects shorter values", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await expect(service.setup("abc")).rejects.toThrow("至少需要 4 个字符");
    await expect(service.setup("abcd")).resolves.toMatchObject({ magic: "MONICA_EXTENSION_VAULT" });
    await expect(new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore()).setup("x".repeat(1_025))).rejects.toThrow("不能超过 1024 个字符");
  });

  it("stores support diagnostics encrypted and exports a redacted bounded document", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("diagnostic master password");
    await service.upsertProvider({
      id: "legacy-provider",
      kind: "bitwarden",
      name: "Legacy provider",
      enabled: true,
      isDefaultSaveTarget: false,
      config: {},
      lastError: "token=legacy-secret https://legacy.private.example/path"
    });
    expect((await service.listProviders()).find((provider) => provider.id === "legacy-provider")?.lastError).not.toMatch(/legacy-secret|legacy\.private/);

    await service.recordProviderDiagnostic({
      at: "2026-07-15T13:00:00.000Z",
      providerRef: "provider-deadbeef",
      kind: "bitwarden",
      operation: "sync",
      outcome: "failure",
      code: "authentication",
      status: 401,
      retryable: false,
      attempts: 1,
      durationMs: 42,
      message: "token=must-not-export https://private.example/path"
    });

    const exported = await service.exportProviderDiagnostics();
    expect(exported).toMatchObject({ magic: "MONICA_PROVIDER_DIAGNOSTICS", version: 1, diagnostics: [expect.objectContaining({ providerRef: "provider-deadbeef", status: 401, durationMs: 42 })] });
    expect(JSON.stringify(exported)).not.toMatch(/must-not-export|private\.example/);
    expect(JSON.stringify(storage.envelope)).not.toContain("provider-deadbeef");
  });

  it("restores the local default and removes provider-only cache when disconnecting", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("disconnect master password");
    await service.upsertProvider({
      id: "webdav-1",
      kind: "monica-webdav",
      name: "Android WebDAV",
      enabled: true,
      isDefaultSaveTarget: true,
      config: { baseUrl: "https://cloud.example.com/dav", username: "", password: "" }
    });
    const login = createLoginItem({ title: "Synced", password: "secret", uris: ["example.com"], providerRefs: [{ providerId: "webdav-1", remoteId: "remote.json" }] });
    await service.upsertItem(login);
    await service.removeProvider("webdav-1");

    expect(await service.listItems()).toEqual([]);
    const providers = await service.listProviders();
    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({ kind: "local", isDefaultSaveTarget: true });
    expect((await service.readState()).settings.defaultProviderId).toBe(providers[0].id);
  });

  it("round-trips an envelope with its derived key", async () => {
    const state = (await new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore()).setup("0123456789-master"));
    const { key, kdf } = await deriveVaultKey("0123456789-master");
    const envelope = await encryptVaultState(state, key, kdf);
    await expect(decryptVaultState(envelope, key)).resolves.toMatchObject({ magic: "MONICA_EXTENSION_VAULT", schemaVersion: 2 });
  });

  it("migrates a valid legacy PBKDF2 vault to Argon2id on unlock without changing its data", async () => {
    const storage = new MemoryVaultStorage();
    const sessions = new MemoryVaultSessionStore();
    const state = createEmptyVaultState();
    state.items = [createLoginItem({ title: "Legacy", username: "joy", password: "legacy-secret", uris: ["example.com"] })];
    const legacyKdf: Pbkdf2VaultKdfParameters = { name: "PBKDF2-SHA256", iterations: 600_000, salt: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=" };
    const legacy = await deriveVaultKey("legacy migration password", legacyKdf);
    storage.envelope = await encryptVaultState(state, legacy.key, legacy.kdf);

    const service = new SecureVaultService(storage, sessions);
    await expect(service.unlock("legacy migration password")).resolves.toMatchObject({ items: [expect.objectContaining({ password: "legacy-secret" })] });
    expect(storage.envelope?.kdf).toMatchObject({ name: "ARGON2ID", memoryKiB: 64 * 1024, iterations: 3, parallelism: 1 });
    await service.lock();
    await expect(service.unlock("legacy migration password")).resolves.toMatchObject({ items: [expect.objectContaining({ title: "Legacy" })] });
  });

  it("keeps a legacy vault usable when its best-effort KDF migration cannot be committed", async () => {
    const storage = new FlakyMemoryVaultStorage();
    const sessions = new MemoryVaultSessionStore();
    const state = createEmptyVaultState();
    state.items = [createLoginItem({ title: "Fallback", password: "still-readable", uris: ["example.com"] })];
    const legacyKdf: Pbkdf2VaultKdfParameters = { name: "PBKDF2-SHA256", iterations: 600_000, salt: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=" };
    const legacy = await deriveVaultKey("legacy fallback password", legacyKdf);
    storage.envelope = await encryptVaultState(state, legacy.key, legacy.kdf);
    storage.failNextWrite = true;

    const service = new SecureVaultService(storage, sessions);
    await expect(service.unlock("legacy fallback password")).resolves.toMatchObject({ items: [expect.objectContaining({ password: "still-readable" })] });
    expect(storage.envelope?.kdf.name).toBe("PBKDF2-SHA256");
    await expect(service.readState()).resolves.toMatchObject({ items: [expect.objectContaining({ title: "Fallback" })] });
  });

  it("migrates a pre-conflict schema-v1 envelope without weakening validation", async () => {
    const state = await new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore()).setup("legacy schema password");
    const legacy = structuredClone(state) as Partial<VaultState>;
    delete legacy.providerConflicts;
    delete legacy.providerDiagnostics;
    const { key, kdf } = await deriveVaultKey("legacy schema password");
    const envelope = await encryptVaultState(legacy as VaultState, key, kdf);

    await expect(decryptVaultState(envelope, key)).resolves.toMatchObject({ providerConflicts: [], providerDiagnostics: [] });
  });

  it("queues external mutations, caps failed attempts, and clears them after sync", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("mutation queue password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const login = createLoginItem({ title: "Queued", password: "secret", uris: ["example.com"], providerRefs: [{ providerId: "bw" }] });
    await service.upsertItem(login);
    expect((await service.readState()).mutationQueue).toEqual([expect.objectContaining({ providerId: "bw", itemId: login.id, operation: "create", attempts: 0 })]);
    for (let attempt = 0; attempt < 7; attempt += 1) await service.markProviderSyncFailure("bw", "offline");
    expect((await service.readState()).mutationQueue[0]).toMatchObject({ attempts: 5, lastError: "offline" });
    await service.applyProviderSync("bw", [login], { lastSyncAt: new Date().toISOString(), lastError: undefined });
    expect((await service.readState()).mutationQueue).toEqual([]);
  });

  it("skips vault writes when a repeated sync failure changes nothing", async () => {
    const storage = new CountingMemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("idempotent failure password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const login = createLoginItem({ title: "Queued", password: "secret", uris: ["example.com"], providerRefs: [{ providerId: "bw" }] });
    await service.upsertItem(login);

    // First failure persists the retry state and the diagnostic.
    let writes = storage.writeCount;
    await service.markProviderSyncFailure("bw", "offline");
    expect((await service.readState()).mutationQueue[0]).toMatchObject({ attempts: 1, lastError: "offline" });
    expect(storage.writeCount).toBe(writes + 1);
    const failure = { providerRef: "provider-9d656a4b", kind: "bitwarden" as const, operation: "sync", outcome: "failure" as const, code: "unknown", retryable: true, attempts: 1, message: "offline" };
    await service.recordProviderDiagnostic({ ...failure, at: "2026-11-20T01:00:00.000Z" });
    expect((await service.exportProviderDiagnostics()).diagnostics).toHaveLength(1);

    // The same failure again with an empty queue must not write the vault.
    const providerWithoutQueue = { id: "idle", kind: "bitwarden" as const, name: "Idle", enabled: true, isDefaultSaveTarget: false, config: {} };
    await service.upsertProvider(providerWithoutQueue);
    writes = storage.writeCount;
    await service.markProviderSyncFailure("idle", "offline");
    await service.markProviderSyncFailure("idle", "offline");
    expect(storage.writeCount).toBe(writes);
    // Scheduling still sees unchanged routing: the idle provider gains no pending
    // entry and the queued mutation keeps its lastError gate (morePending).
    expect(await service.readProviderSyncSchedule()).toMatchObject({ mutationQueue: [{ providerId: "bw", lastError: "offline" }] });

    // A non-empty queue still advances attempts and persists on every failure.
    await service.markProviderSyncFailure("bw", "offline");
    expect((await service.readState()).mutationQueue[0]).toMatchObject({ attempts: 2, lastError: "offline" });
    expect(storage.writeCount).toBe(writes + 1);
    writes += 1;

    // An identical diagnostic is neither appended nor persisted.
    const updatedAt = (await service.readState()).updatedAt;
    await service.recordProviderDiagnostic({ ...failure, at: "2026-11-20T02:00:00.000Z" });
    expect(storage.writeCount).toBe(writes);
    expect((await service.readState()).updatedAt).toBe(updatedAt);
    const dedupedExport = await service.exportProviderDiagnostics();
    expect(dedupedExport.diagnostics).toHaveLength(1);
    expect(dedupedExport.summary).toMatchObject({ total: 1, failures: 1 });

    // A changed message appends a new diagnostic and persists again.
    await service.recordProviderDiagnostic({ ...failure, at: "2026-11-20T03:00:00.000Z", message: "offline again" });
    expect(storage.writeCount).toBe(writes + 1);
    const grownExport = await service.exportProviderDiagnostics();
    expect(grownExport.diagnostics).toHaveLength(2);
    expect(grownExport.summary).toMatchObject({ total: 2, failures: 2 });

    // A successful sync still clears lastError and the queued mutations.
    await service.applyProviderSync("bw", [login], { lastSyncAt: new Date().toISOString(), lastError: undefined });
    expect((await service.getProvider("bw"))?.lastError).toBeUndefined();
    expect((await service.readState()).mutationQueue).toEqual([]);
  });

  it("keeps conflicted mutations and both encrypted versions until explicit resolution", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("conflict retention password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const baseline = createLoginItem({ title: "Conflict", password: "baseline-secret", uris: ["example.com"], providerRefs: [{ providerId: "bw", remoteId: "cipher-1", revision: "2026-07-15T01:00:00.000Z" }] });
    const local = await service.upsertItem({ ...baseline, password: "local-conflict-secret" });
    const remote = { ...local, password: "remote-conflict-secret", updatedAt: "2026-07-15T02:00:00.000Z" };

    await service.applyProviderSync("bw", [local], { lastError: "发现冲突" }, [{ itemId: local.id, reason: "双方均已修改", local, remote }]);

    const state = await service.readState();
    expect(state.mutationQueue).toEqual([expect.objectContaining({ providerId: "bw", itemId: local.id, lastError: "双方均已修改" })]);
    expect(state.providerConflicts).toEqual([expect.objectContaining({ providerId: "bw", itemId: local.id, local: expect.objectContaining({ password: "local-conflict-secret" }), remote: expect.objectContaining({ password: "remote-conflict-secret" }) })]);
    expect(JSON.stringify(storage.envelope)).not.toMatch(/local-conflict-secret|remote-conflict-secret/);
  });

  it("atomically resolves a conflict by keeping the latest local copy", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("keep local conflict password");
    await service.upsertProvider({ id: "webdav", kind: "monica-webdav", name: "WebDAV", enabled: true, isDefaultSaveTarget: false, config: {} });
    const baseline = createLoginItem({ title: "Conflict", password: "baseline", uris: ["example.com"], providerRefs: [{ providerId: "webdav", remoteId: "42", revision: "2026-07-15T01:00:00.000Z" }] });
    // Remote identity is adopted by authenticated sync, not supplied by a new UI draft.
    await service.applyProviderSync("webdav", [baseline]);
    const local = await service.upsertItem({ ...baseline, password: "local-newer" });
    const remote = { ...local, password: "remote-newer", updatedAt: "2026-07-15T02:00:00.000Z" };
    await service.applyProviderSync("webdav", [local], { lastError: "发现冲突" }, [{ itemId: local.id, reason: "双方均已修改", local, remote }]);
    const conflict = (await service.listProviderConflicts("webdav"))[0];

    await service.resolveProviderConflict(conflict.id, "keep-local");

    const state = await service.readState();
    expect(state.providerConflicts).toEqual([]);
    expect(state.items[0]).toMatchObject({ password: "local-newer", providerRefs: [expect.objectContaining({ remoteId: "42", revision: remote.updatedAt })] });
    expect(state.mutationQueue).toEqual([expect.objectContaining({ itemId: local.id, operation: "update", attempts: 0 })]);
    expect(state.mutationQueue[0]).not.toHaveProperty("lastError");
    expect(state.providers.find((provider) => provider.id === "webdav")?.lastError).toBeUndefined();
  });

  it("atomically resolves a conflict by accepting the remote copy", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("use remote conflict password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const baseline = createLoginItem({ title: "Conflict", password: "baseline", uris: ["example.com"], providerRefs: [{ providerId: "bw", remoteId: "cipher-1", revision: "2026-07-15T01:00:00.000Z" }] });
    const local = await service.upsertItem({ ...baseline, password: "local-newer" });
    const remote = { ...local, password: "remote-winner", updatedAt: "2026-07-15T02:00:00.000Z" };
    await service.applyProviderSync("bw", [local], { lastError: "发现冲突" }, [{ itemId: local.id, reason: "双方均已修改", local, remote }]);
    const conflict = (await service.listProviderConflicts("bw"))[0];

    await service.resolveProviderConflict(conflict.id, "use-remote");

    const state = await service.readState();
    expect(state.providerConflicts).toEqual([]);
    expect(state.items[0]).toMatchObject({ password: "remote-winner", updatedAt: remote.updatedAt });
    expect(state.mutationQueue).toEqual([]);
  });

  it("turns keep-local after a remote deletion into a safe create", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("remote deletion conflict password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const baseline = createLoginItem({ title: "Deleted remotely", password: "local", uris: ["example.com"], providerRefs: [{ providerId: "bw", remoteId: "deleted-cipher", revision: "2026-07-15T01:00:00.000Z" }] });
    const local = await service.upsertItem({ ...baseline, password: "local-newer" });
    await service.applyProviderSync("bw", [local], { lastError: "发现冲突" }, [{ itemId: local.id, reason: "远端已删除", local }]);
    const conflict = (await service.listProviderConflicts("bw"))[0];

    await service.resolveProviderConflict(conflict.id, "keep-local");

    const state = await service.readState();
    expect(state.items[0].providerRefs[0]).toEqual({ providerId: "bw" });
    expect(state.mutationQueue).toEqual([expect.objectContaining({ operation: "create", itemId: local.id })]);
  });

  it("serializes concurrent mutations so accepted updates cannot overwrite each other", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("concurrent mutation password");
    const first = createLoginItem({ title: "First", password: "first-secret", uris: ["first.example.com"] });
    const second = createLoginItem({ title: "Second", password: "second-secret", uris: ["second.example.com"] });

    await Promise.all([service.upsertItem(first), service.upsertItem(second)]);

    expect((await service.listItems()).map((item) => item.title).sort()).toEqual(["First", "Second"]);
  });

  it("continues processing later mutations after a storage failure", async () => {
    const storage = new FlakyMemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("recovering mutation queue password");
    storage.failNextWrite = true;
    await expect(service.upsertItem(createLoginItem({ title: "Rejected", password: "secret", uris: ["rejected.example.com"] }))).rejects.toThrow("simulated write failure");

    await service.upsertItem(createLoginItem({ title: "Accepted", password: "secret", uris: ["accepted.example.com"] }));

    expect((await service.listItems()).map((item) => item.title)).toEqual(["Accepted"]);
  });

  it("rotates the master password with a fresh KDF while preserving the complete vault", async () => {
    const storage = new MemoryVaultStorage();
    const sessions = new MemoryVaultSessionStore();
    const service = new SecureVaultService(storage, sessions);
    const login = createLoginItem({ title: "Preserved", username: "joy", password: "vault-secret", uris: ["example.com"] });
    await service.setup("old master password", [login]);
    await service.upsertProvider({ id: "webdav", kind: "monica-webdav", name: "WebDAV", enabled: true, isDefaultSaveTarget: false, config: { password: "provider-secret" } });
    const previousEnvelope = structuredClone(storage.envelope!);
    const previousSessionKey = sessions.session!.rawKey;

    await service.changeMasterPassword("old master password", "new master password");

    expect("salt" in storage.envelope!.kdf && "salt" in previousEnvelope.kdf && storage.envelope!.kdf.salt).not.toBe("salt" in previousEnvelope.kdf ? previousEnvelope.kdf.salt : undefined);
    expect(storage.envelope!.ciphertext).not.toBe(previousEnvelope.ciphertext);
    expect(JSON.stringify(storage.envelope)).not.toContain("vault-secret");
    expect(sessions.session!.rawKey).not.toBe(previousSessionKey);
    await service.lock();
    await expect(service.unlock("old master password")).rejects.toBeInstanceOf(VaultUnlockError);
    const restored = await service.unlock("new master password");
    expect(restored.items[0]).toMatchObject({ title: "Preserved", password: "vault-secret" });
    expect(restored.providers.find((provider) => provider.id === "webdav")?.config).toMatchObject({ password: "provider-secret" });
  });

  it("leaves the existing envelope unchanged when password rotation verification or storage fails", async () => {
    const storage = new FlakyMemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("stable master password", [createLoginItem({ title: "Stable", password: "secret", uris: ["example.com"] })]);
    const original = structuredClone(storage.envelope!);

    await expect(service.changeMasterPassword("wrong current password", "replacement password")).rejects.toBeInstanceOf(VaultUnlockError);
    expect(storage.envelope).toEqual(original);
    storage.failNextWrite = true;
    await expect(service.changeMasterPassword("stable master password", "replacement password")).rejects.toThrow("simulated write failure");
    expect(storage.envelope).toEqual(original);
    await service.lock();
    await expect(service.unlock("stable master password")).resolves.toBeTruthy();
  });

  it("exports and restores a complete encrypted vault without exposing provider or item secrets", async () => {
    const sourceStorage = new MemoryVaultStorage();
    const source = new SecureVaultService(sourceStorage, new MemoryVaultSessionStore());
    await source.setup("backup master password", [createLoginItem({ title: "Recovered", password: "item-secret", uris: ["example.com"] })]);
    await source.upsertProvider({ id: "webdav", kind: "monica-webdav", name: "WebDAV", enabled: true, isDefaultSaveTarget: true, config: { password: "provider-secret" } });

    const backup = await source.exportEncryptedBackup("backup master password");
    expect(backup).toMatchObject({ magic: "MONICA_EXTENSION_BACKUP", version: 1 });
    expect(JSON.stringify(backup)).not.toContain("item-secret");
    expect(JSON.stringify(backup)).not.toContain("provider-secret");

    const targetStorage = new MemoryVaultStorage();
    const target = new SecureVaultService(targetStorage, new MemoryVaultSessionStore());
    const restored = await target.restoreEncryptedBackup(backup, "backup master password");
    expect(restored.items[0]).toMatchObject({ title: "Recovered", password: "item-secret" });
    expect(restored.providers.find((provider) => provider.id === "webdav")).toMatchObject({ isDefaultSaveTarget: true, config: { password: "provider-secret" } });
    expect(restored.settings.defaultProviderId).toBe("webdav");
    await target.lock();
    await expect(target.unlock("backup master password")).resolves.toMatchObject({ magic: "MONICA_EXTENSION_VAULT" });
  });

  it("upgrades a restored legacy PBKDF2 backup before persisting it locally", async () => {
    const state = createEmptyVaultState();
    state.items = [createLoginItem({ title: "Legacy backup", password: "backup-secret", uris: ["example.com"] })];
    const legacyKdf: Pbkdf2VaultKdfParameters = { name: "PBKDF2-SHA256", iterations: 600_000, salt: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=" };
    const legacy = await deriveVaultKey("legacy backup password", legacyKdf);
    const envelope = await encryptVaultState(state, legacy.key, legacy.kdf);
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());

    await expect(service.restoreEncryptedBackup({ magic: "MONICA_EXTENSION_BACKUP", version: 1, exportedAt: "2026-07-15T00:00:00.000Z", envelope }, "legacy backup password"))
      .resolves.toMatchObject({ items: [expect.objectContaining({ password: "backup-secret" })] });
    expect(storage.envelope?.kdf.name).toBe("ARGON2ID");
    await service.lock();
    await expect(service.unlock("legacy backup password")).resolves.toMatchObject({ items: [expect.objectContaining({ title: "Legacy backup" })] });
  });

  it("authenticates the complete restore candidate before replacing any existing vault", async () => {
    const source = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await source.setup("source backup password", [createLoginItem({ title: "Source", password: "source-secret", uris: ["source.example.com"] })]);
    const backup = await source.exportEncryptedBackup("source backup password");
    const targetStorage = new MemoryVaultStorage();
    const target = new SecureVaultService(targetStorage, new MemoryVaultSessionStore());
    await target.setup("target current password", [createLoginItem({ title: "Target", password: "target-secret", uris: ["target.example.com"] })]);
    const original = structuredClone(targetStorage.envelope!);

    await expect(target.restoreEncryptedBackup(backup, "wrong backup password", { replaceExisting: true, currentPassword: "target current password" })).rejects.toBeInstanceOf(VaultUnlockError);
    expect(targetStorage.envelope).toEqual(original);
    await expect(target.restoreEncryptedBackup(backup, "source backup password", { replaceExisting: true, currentPassword: "wrong current password" })).rejects.toBeInstanceOf(VaultUnlockError);
    expect(targetStorage.envelope).toEqual(original);
    await expect(target.restoreEncryptedBackup(backup, "source backup password")).rejects.toThrow("已存在");
    expect(targetStorage.envelope).toEqual(original);

    const restored = await target.restoreEncryptedBackup(backup, "source backup password", { replaceExisting: true, currentPassword: "target current password" });
    expect(restored.items.map((item) => item.title)).toEqual(["Source"]);
  }, 30_000);

  it("imports multiple items as one encrypted commit", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("atomic import password");
    const first = createLoginItem({ title: "First import", password: "first", uris: ["first.example.com"] });
    const invalid = { id: "invalid" } as VaultItem;

    await expect(service.importItems([first, invalid])).rejects.toThrow("导入项目");
    expect(await service.listItems()).toEqual([]);
    const second = createLoginItem({ title: "Second import", password: "second", uris: ["second.example.com"] });
    await service.importItems([first, second]);
    expect((await service.listItems()).map((item) => item.title).sort()).toEqual(["First import", "Second import"]);
  });

  it("merges a provider result against its snapshot so interleaved local changes are never overwritten", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("snapshot merge password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const first = createLoginItem({ title: "First", password: "before", uris: ["first.example"], providerRefs: [{ providerId: "bw", remoteId: "first" }] });
    const removed = createLoginItem({ title: "Removed", password: "before", uris: ["removed.example"], providerRefs: [{ providerId: "bw", remoteId: "removed" }] });
    const untouched = createLoginItem({ title: "Untouched", password: "before", uris: ["untouched.example"], providerRefs: [{ providerId: "bw", remoteId: "untouched" }] });
    await service.applyProviderSync("bw", [first, removed, untouched]);
    const snapshot = (await service.readState()).items;

    await service.upsertItem({ ...first, password: "local edit" });
    await service.deleteItem(removed.id);
    const added = await service.upsertItem(createLoginItem({ title: "Added during sync", password: "new", uris: ["new.example"], providerRefs: [{ providerId: "bw" }] }));
    const remoteFirst = { ...first, password: "remote edit", updatedAt: "2026-07-26T00:00:00.000Z" };
    const remoteUntouched = { ...untouched, title: "Remote update", updatedAt: "2026-07-26T00:00:00.000Z" };

    await service.applyProviderSync("bw", [remoteFirst, remoteUntouched], undefined, [], undefined, snapshot);

    const state = await service.readState();
    expect(state.items.find((item) => item.id === first.id)).toMatchObject({ password: "local edit" });
    expect(state.items.find((item) => item.id === removed.id)).toBeUndefined();
    expect(state.items.find((item) => item.id === added.id)).toMatchObject({ title: "Added during sync" });
    expect(state.items.find((item) => item.id === untouched.id)).toMatchObject({ title: "Remote update" });
    expect(state.mutationQueue).toEqual(expect.arrayContaining([
      expect.objectContaining({ itemId: first.id, providerId: "bw" }),
      expect.objectContaining({ itemId: added.id, providerId: "bw" })
    ]));
    expect(state.providerConflicts.find((conflict) => conflict.itemId === first.id)).toMatchObject({ local: { password: "local edit" }, remote: { password: "remote edit" } });
    expect(state.providerConflicts.find((conflict) => conflict.itemId === removed.id)).toBeUndefined();
  });

  it("keeps a local edit made during Bitwarden creation under its original Monica ID", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("create acknowledgement password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const created = await service.upsertItem(createLoginItem({ title: "Created", password: "before", uris: ["created.example"], providerRefs: [{ providerId: "bw" }] })) as LoginItem;
    const snapshot = structuredClone((await service.readState()).items);
    const edited = await service.upsertItem({ ...created, password: "edited before create completed" });
    const acknowledged = { ...created, updatedAt: "2026-07-26T00:00:00.000Z", providerRefs: [{ providerId: "bw", remoteId: "remote-created", revision: "2026-07-26T00:00:00.000Z" }] };

    const summary = await service.applyProviderSync("bw", [acknowledged], undefined, [], undefined, snapshot);
    const state = await service.readState();
    expect(summary.conflicts).toBe(0);
    expect(state.items.find((item) => item.id === edited.id)).toMatchObject({ password: "edited before create completed", providerRefs: [expect.objectContaining({ remoteId: "remote-created" })] });
    expect(state.mutationQueue).toEqual([expect.objectContaining({ itemId: edited.id, operation: "update" })]);
  });

  it("turns create acknowledgement during a local delete into a remote delete mutation", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("create then delete password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const created = await service.upsertItem(createLoginItem({ title: "Created then deleted", password: "before", uris: ["created-deleted.example"], providerRefs: [{ providerId: "bw" }] })) as LoginItem;
    const snapshot = structuredClone((await service.readState()).items);
    await service.deleteItem(created.id);
    const acknowledged = {
      ...created,
      updatedAt: "2026-07-26T00:00:00.000Z",
      providerRefs: [{ providerId: "bw", remoteId: "remote-created-then-deleted", revision: "2026-07-26T00:00:00.000Z" }]
    };

    const summary = await service.applyProviderSync("bw", [acknowledged], undefined, [], undefined, snapshot);
    const state = await service.readState();
    const tombstone = state.items.find((item) => item.id === created.id);
    expect(summary.conflicts).toBe(0);
    expect(tombstone?.deletedAt).toBeTruthy();
    expect(tombstone?.providerRefs).toEqual([expect.objectContaining({ remoteId: "remote-created-then-deleted" })]);
    expect(state.mutationQueue).toEqual([expect.objectContaining({ itemId: created.id, operation: "delete" })]);
  });

  it("adopts confirmed remote removals while preserving an edit made during the empty-vault request", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("confirmed empty merge password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const unchanged = createLoginItem({ title: "Remove after confirmation", password: "one", providerRefs: [{ providerId: "bw", remoteId: "cipher-1", revision: "2026-08-08T10:00:00.000Z" }] });
    const edited = createLoginItem({ title: "Edited during request", password: "before", providerRefs: [{ providerId: "bw", remoteId: "cipher-2", revision: "2026-08-08T10:00:00.000Z" }] });
    await service.applyProviderSync("bw", [unchanged, edited]);
    const snapshot = structuredClone((await service.readState()).items);
    await service.upsertItem({ ...edited, password: "after" });

    const result = await service.applyProviderSync("bw", [], { requiresEmptyRemoteConfirmation: false }, [], undefined, snapshot, [], [], true);
    const state = await service.readState();

    expect(result.conflicts).toBe(1);
    expect(state.items.find((item) => item.id === unchanged.id)).toBeUndefined();
    expect(state.items.find((item) => item.id === edited.id)).toMatchObject({ password: "after" });
    expect(state.providerConflicts).toEqual([expect.objectContaining({ itemId: edited.id, local: expect.objectContaining({ password: "after" }) })]);
  });

  it("rejects reuse of one durable mutation ID for a different encrypted intent", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("receipt intent password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const item = await service.upsertItem(createLoginItem({ title: "Receipt", password: "secret", providerRefs: [{ providerId: "bw" }] }));
    const mutation = (await service.readState()).mutationQueue[0];
    const receipt = {
      version: 1 as const,
      providerId: "bw",
      mutationId: mutation.id,
      itemId: item.id,
      operation: "create" as const,
      stage: "prepared" as const,
      intentFingerprint: "a".repeat(64),
      attemptCount: 0,
      createdAt: mutation.createdAt,
      updatedAt: mutation.createdAt
    };
    await service.prepareProviderMutationReceipts([receipt]);
    await expect(service.prepareProviderMutationReceipts([{ ...receipt, intentFingerprint: "b".repeat(64) }])).rejects.toThrow("不同的持久同步意图");
    expect((await service.readState()).providerMutationReceipts).toEqual([receipt]);
  });

  it("never downgrades a committed receipt when an attempt marker is replayed", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("receipt stage password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const item = await service.upsertItem(createLoginItem({ title: "Receipt stage", providerRefs: [{ providerId: "bw" }] }));
    const mutation = (await service.readState()).mutationQueue[0];
    await service.prepareProviderMutationReceipts([{
      version: 1,
      providerId: "bw",
      mutationId: mutation.id,
      itemId: item.id,
      operation: "create",
      stage: "prepared",
      intentFingerprint: "c".repeat(64),
      attemptCount: 0,
      createdAt: mutation.createdAt,
      updatedAt: mutation.createdAt
    }]);
    await service.markProviderMutationReceiptsAttempted("bw", [mutation.id]);
    await service.commitProviderMutationReceipts("bw", [{ mutationId: mutation.id, itemId: item.id, operation: "create", remoteId: "remote-receipt" }]);
    const committed = (await service.readState()).providerMutationReceipts[0];
    await service.markProviderMutationReceiptsAttempted("bw", [mutation.id]);
    expect((await service.readState()).providerMutationReceipts[0]).toEqual(committed);
  });

  it("fails closed when a synchronization acknowledgement has no matching queue entry", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("orphan acknowledgement password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const item = createLoginItem({ title: "Orphan", providerRefs: [{ providerId: "bw", remoteId: "remote-orphan", revision: "2026-08-08T00:00:00.000Z" }] });
    await service.applyProviderSync("bw", [item]);
    await expect(service.applyProviderSync(
      "bw",
      [item],
      undefined,
      [],
      undefined,
      structuredClone((await service.readState()).items),
      [{ mutationId: "missing-mutation", itemId: item.id, operation: "update", remoteId: "remote-orphan" }]
    )).rejects.toThrow("没有对应的排队操作");
  });

  it("queues a provider-discovered normalization through the encrypted mutation queue", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("provider requested mutation password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const baseline = createLoginItem({ title: "Normalize", providerRefs: [{ providerId: "bw", remoteId: "remote-normalize", revision: "2026-08-08T00:00:00.000Z" }] });
    await service.applyProviderSync("bw", [baseline]);
    const snapshot = structuredClone((await service.readState()).items);
    const normalized = { ...baseline, updatedAt: "2026-08-08T00:01:00.000Z", bitwardenCustomFieldsVersion: 1 as const };
    await service.applyProviderSync("bw", [normalized], undefined, [], undefined, snapshot, [], [{ itemId: baseline.id, operation: "update" }]);
    expect((await service.readState()).mutationQueue).toEqual([expect.objectContaining({ providerId: "bw", itemId: baseline.id, operation: "update" })]);
  });

  it("removes durable queue entries and receipts together with their provider", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("remove provider receipt password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const item = await service.upsertItem(createLoginItem({ title: "Remove provider", providerRefs: [{ providerId: "bw" }] }));
    const mutation = (await service.readState()).mutationQueue[0];
    await service.prepareProviderMutationReceipts([{
      version: 1,
      providerId: "bw",
      mutationId: mutation.id,
      itemId: item.id,
      operation: "create",
      stage: "prepared",
      intentFingerprint: "d".repeat(64),
      attemptCount: 0,
      createdAt: mutation.createdAt,
      updatedAt: mutation.createdAt
    }]);
    await service.removeProvider("bw");
    const state = await service.readState();
    expect(state.mutationQueue).toEqual([]);
    expect(state.providerMutationReceipts).toEqual([]);
    expect(state.providers.some((provider) => provider.id === "bw")).toBe(false);
  });

  it("keeps the service baseline immutable through a real first WebDAV creation sync", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("webdav first creation password");
    const account = { id: "webdav", kind: "monica-webdav" as const, name: "WebDAV", enabled: true, isDefaultSaveTarget: false, config: { baseUrl: "https://cloud.example/dav", username: "user", password: "secret" } };
    await service.upsertProvider(account);
    const local = await service.upsertItem(createLoginItem({ title: "First WebDAV item", password: "secret", uris: ["webdav.example"], providerRefs: [{ providerId: account.id }] }));
    const snapshot = structuredClone((await service.readState()).items);
    let uploaded: Uint8Array | undefined, uploadedPath = "";
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method || "GET";
      const headers = new Headers(init?.headers);
      if (method === "PROPFIND" && headers.get("Depth") === "1") return new Response(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${uploaded ? `<d:response><d:href>${uploadedPath}</d:href><d:propstat><d:prop><d:getetag>"created"</d:getetag></d:prop></d:propstat></d:response>` : ""}</d:multistatus>`, { status: 207 });
      if (method === "PROPFIND") return new Response(null, { status: 207 });
      if (method === "PUT") { uploaded = new Uint8Array(await new Response(init?.body).arrayBuffer()); uploadedPath = new URL(String(input)).pathname; return new Response(null, { status: 201, headers: { etag: '"created"' } }); }
      if (method === "GET" && uploaded) return new Response(Uint8Array.from(uploaded), { headers: { etag: '"created"' } });
      throw new Error(`Unexpected ${method}`);
    }) as unknown as typeof fetch;

    const result = await new MonicaWebDavProvider(fetcher).sync(account, { now: "2026-07-26T00:00:00.000Z", localItems: structuredClone(snapshot) });
    expect(snapshot.find((item) => item.id === local.id)?.providerRefs[0]?.remoteId).toBeUndefined();
    await service.applyProviderSync(account.id, result.items, result.accountPatch, result.conflicts, result.sourceRecords, snapshot);
    expect((await service.readState()).items.find((item) => item.id === local.id)?.providerRefs[0]).toMatchObject({ remoteId: expect.stringMatching(/^folders\/_root\/passwords\/password_/), etag: '"created"' });
  });

  it("reports the persisted merge conflict count and retains a non-deleted local item missing remotely", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("persisted conflict count password");
    await service.upsertProvider({ id: "bw", kind: "bitwarden", name: "Bitwarden", enabled: true, isDefaultSaveTarget: false, config: {} });
    const item = createLoginItem({ title: "Missing", password: "secret", uris: ["missing.example"], providerRefs: [{ providerId: "bw", remoteId: "missing", revision: "2026-01-01T00:00:00.000Z" }] });
    await service.applyProviderSync("bw", [item]);
    const summary = await service.applyProviderSync("bw", [], undefined, [], undefined, structuredClone((await service.readState()).items));
    expect(summary.conflicts).toBe(1);
    expect((await service.readState()).providers.find((provider) => provider.id === "bw")?.lastError).toBe("发现 1 个同步冲突。");
    expect((await service.readState()).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: item.id })]));
  });

  it("imports mixed additions and replacements with the same ordering as the pre-batch import semantics", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("mixed import password");
    const existing = createLoginItem({ title: "Existing", password: "old", uris: ["existing.example"] });
    const trailing = createLoginItem({ title: "Trailing", password: "secret", uris: ["trailing.example"] });
    await service.upsertItem(existing);
    await service.upsertItem(trailing);
    const firstNew = createLoginItem({ title: "First new", password: "secret", uris: ["first.example"] });
    const replacement = { ...existing, title: "Replaced", password: "new" };
    const secondNew = createLoginItem({ title: "Second new", password: "secret", uris: ["second.example"] });

    await service.importItems([firstNew, replacement, secondNew]);
    expect((await service.readState()).items.map((item) => item.id)).toEqual([secondNew.id, firstNew.id, trailing.id, existing.id]);
    expect((await service.readState()).items.find((item) => item.id === existing.id)?.title).toBe("Replaced");
  });

  it("imports 10,000 items with legacy prepend ordering and one persistence commit", async () => {
    const storage = new CountingMemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("large import password");
    await service.upsertProvider({ id: "bulk-provider", kind: "bitwarden", name: "Bulk provider", enabled: true, isDefaultSaveTarget: false, config: {} });
    const imported = Array.from({ length: 10_000 }, (_, index) => createLoginItem({ title: `Import ${index}`, password: "secret", uris: [`${index}.example`], providerRefs: [{ providerId: "bulk-provider" }] }));
    const startedAt = Date.now();

    const committed = await service.importItems(imported);

    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expect(committed.map((item) => item.id)).toEqual(imported.map((item) => item.id));
    expect((await service.listItems()).map((item) => item.id)).toEqual([...imported].reverse().map((item) => item.id));
    expect((await service.readState()).mutationQueue).toEqual(expect.arrayContaining([expect.objectContaining({ providerId: "bulk-provider", operation: "create" })]));
    expect((await service.readState()).mutationQueue).toHaveLength(10_000);
    expect(storage.writeCount).toBe(3);
  });

  it("supports an optional master password with a session-aware device key", async () => {
    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const sessions = new MemoryVaultSessionStore();
    const service = new SecureVaultService(storage, sessions, () => Date.now(), deviceKeys);

    const setup = await service.setup("", [createLoginItem({ title: "Device vault" })]);
    expect(setup.settings.protectionMode).toBe("device-key");
    expect(storage.envelope?.kdf.name).toBe("DEVICE-KEY");
    expect(JSON.stringify(storage.envelope)).not.toContain("Device vault");

    await service.lock();
    await expect(service.status()).resolves.toBe("locked");
    await expect(service.unlock("")).resolves.toMatchObject({ settings: { protectionMode: "device-key" } });

    const restarted = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => Date.now(), deviceKeys);
    await deviceKeys.setAutoUnlockSuspended(false);
    await expect(restarted.status()).resolves.toBe("unlocked");
  });

  it("requires a fresh Windows Hello platform verification before reopening an enrolled device-key vault", async () => {
    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const sessions = new MemoryVaultSessionStore();
    const service = new SecureVaultService(storage, sessions, () => 1_785_600_000_000, deviceKeys);
    await service.setup("", [createLoginItem({ title: "Hello vault" })]);
    const enrolled = await service.enrollWindowsHello(async (bindingId) => ({
      version: 1,
      bindingId,
      rpId: "monica-extension.local",
      enrolledAtUnixSeconds: 1_785_600_000,
      verified: true
    }));
    expect(enrolled.bindingId).toMatch(/^[0-9a-f-]{36}$/);
    expect(storage.envelope?.kdf).toMatchObject({ name: "DEVICE-KEY", windowsHelloBindingId: enrolled.bindingId });
    expect(storage.envelope?.ciphertext).not.toContain(enrolled.bindingId);

    await service.lock();
    await deviceKeys.setAutoUnlockSuspended(false);
    await expect(service.status()).resolves.toBe("locked");
    await expect(service.unlock("")).rejects.toBeInstanceOf(VaultHelloRequiredError);

    let verifiedBinding = "";
    let verifiedChallenge = "";
    await expect(service.unlockWithWindowsHello(async (bindingId, challenge) => {
      verifiedBinding = bindingId;
      verifiedChallenge = challenge;
    })).resolves.toMatchObject({ items: [expect.objectContaining({ title: "Hello vault" })] });
    expect(verifiedBinding).toBe(enrolled.bindingId);
    expect(verifiedChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(service.status()).resolves.toBe("unlocked");
  });

  it("verifies Windows Hello before reading the device key and decrypting the vault", async () => {
    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => 1_785_600_000_000, deviceKeys);
    await service.setup("");
    const binding = await service.enrollWindowsHello(async (bindingId) => ({ version: 1, bindingId, rpId: "monica-extension.local", enrolledAtUnixSeconds: 1_785_600_000, verified: true }));
    await service.lock();
    deviceKeys.keys.clear();
    let verifiedBinding = "";
    await expect(service.unlockWithWindowsHello(async (bindingId) => {
      verifiedBinding = bindingId;
      throw new Error("cancelled-before-key-read");
    })).rejects.toThrow("cancelled-before-key-read");
    expect(verifiedBinding).toBe(binding.bindingId);
    await expect(service.status()).resolves.toBe("locked");
  });

  it("migrates legacy encrypted bindings and rejects a header-to-vault binding mismatch", async () => {
    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => 1_785_600_000_000, deviceKeys);
    await service.setup("");
    const binding = await service.enrollWindowsHello(async (bindingId) => ({ version: 1, bindingId, rpId: "monica-extension.local", enrolledAtUnixSeconds: 1_785_600_000, verified: true }));
    if (!storage.envelope || storage.envelope.kdf.name !== "DEVICE-KEY") throw new Error("device envelope expected");
    storage.envelope.kdf = { name: "DEVICE-KEY", keyId: storage.envelope.kdf.keyId };
    await service.lock();

    const restarted = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => 1_785_600_000_000, deviceKeys);
    await expect(restarted.windowsHelloBindingIdForRuntime()).resolves.toBe(binding.bindingId);
    expect(storage.envelope?.kdf).toMatchObject({ windowsHelloBindingId: binding.bindingId });

    const differentBinding = "22222222-2222-4222-8222-222222222222";
    if (!storage.envelope || storage.envelope.kdf.name !== "DEVICE-KEY") throw new Error("device envelope expected");
    storage.envelope.kdf.windowsHelloBindingId = differentBinding;
    let verifiedBinding = "";
    await expect(restarted.unlockWithWindowsHello(async (bindingId) => { verifiedBinding = bindingId; }))
      .rejects.toThrow("本机绑定与加密密码库不一致");
    expect(verifiedBinding).toBe(differentBinding);
    await expect(restarted.status()).resolves.toBe("locked");
  });

  it("requires native revocation before changing an enrolled device-key protection mode", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore(), () => 1_785_600_000_000, new MemoryVaultDeviceKeyStore());
    await service.setup("");
    await service.enrollWindowsHello(async (bindingId) => ({ version: 1, bindingId, rpId: "monica-extension.local", enrolledAtUnixSeconds: 1_785_600_000, verified: true }));
    await expect(service.changeMasterPassword("", "new recovery password")).rejects.toThrow("先撤销当前 Windows Hello");
  });

  it("restores a portable encrypted backup over a locked Hello vault and removes the replaced device key", async () => {
    const source = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await source.setup("source vault password", [createLoginItem({ title: "Recovered item", password: "recovered secret" })]);
    const backup = await source.exportEncryptedBackup("portable backup password");

    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const target = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => 1_785_600_000_000, deviceKeys);
    await target.setup("");
    await target.enrollWindowsHello(async (bindingId) => ({ version: 1, bindingId, rpId: "monica-extension.local", enrolledAtUnixSeconds: 1_785_600_000, verified: true }));
    await target.lock();

    const restored = await target.restoreEncryptedBackup(backup, "portable backup password", { replaceExisting: true, currentPassword: "" });
    expect(restored.settings.windowsHello).toBeUndefined();
    expect(restored.items).toEqual([expect.objectContaining({ title: "Recovered item", password: "recovered secret" })]);
    expect(storage.envelope?.kdf.name).toBe("ARGON2ID");
    expect(deviceKeys.keys.size).toBe(0);
    await expect(target.status()).resolves.toBe("unlocked");
  });

  it("removes a Windows Hello binding from a legacy same-device device-key backup", async () => {
    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => 1_785_600_000_000, deviceKeys);
    await service.setup("", [createLoginItem({ title: "Legacy device backup" })]);
    await service.enrollWindowsHello(async (bindingId) => ({ version: 1, bindingId, rpId: "monica-extension.local", enrolledAtUnixSeconds: 1_785_600_000, verified: true }));
    if (!storage.envelope) throw new Error("vault envelope expected");
    const backup = { magic: "MONICA_EXTENSION_BACKUP" as const, version: 1 as const, exportedAt: new Date().toISOString(), envelope: structuredClone(storage.envelope) };

    const restored = await service.restoreEncryptedBackup(backup, "", { replaceExisting: true, currentPassword: "" });
    expect(restored.settings.windowsHello).toBeUndefined();
    expect(storage.envelope?.kdf).toMatchObject({ name: "DEVICE-KEY" });
    if (storage.envelope?.kdf.name !== "DEVICE-KEY") throw new Error("device envelope expected");
    expect(storage.envelope.kdf.windowsHelloBindingId).toBeUndefined();
    await expect(service.readState()).resolves.toMatchObject({ settings: { windowsHello: undefined } });
  });

  it("keeps the session locked when Windows Hello is cancelled and removes the binding only after native revocation", async () => {
    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => 1_785_600_000_000, deviceKeys);
    await service.setup("");
    const binding = await service.enrollWindowsHello(async (bindingId) => ({ version: 1, bindingId, rpId: "monica-extension.local", enrolledAtUnixSeconds: 1_785_600_000, verified: true }));
    await service.lock();
    await expect(service.unlockWithWindowsHello(async () => { throw new Error("cancelled"); })).rejects.toThrow("cancelled");
    await expect(service.status()).resolves.toBe("locked");

    await deviceKeys.setAutoUnlockSuspended(false);
    await service.unlockWithWindowsHello(async () => undefined);
    let revoked = "";
    await service.revokeWindowsHello(async (bindingId) => { revoked = bindingId; });
    expect(revoked).toBe(binding.bindingId);
    expect(await service.windowsHelloBinding()).toBeUndefined();
  });

  it("does not invoke Windows Hello verification if locked while reading the vault envelope", async () => {
    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => 1_785_600_000_000, deviceKeys);
    await service.setup("");
    await service.enrollWindowsHello(async (bindingId) => ({ version: 1, bindingId, rpId: "monica-extension.local", enrolledAtUnixSeconds: 1_785_600_000, verified: true }));
    await service.lock();
    const originalRead = storage.read.bind(storage);
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const waiting = new Promise<void>(resolve => { release = resolve; });
    storage.read = async () => {
      entered();
      await waiting;
      return originalRead();
    };
    const verify = vi.fn(async () => undefined);
    const attempt = service.unlockWithWindowsHello(verify);
    await ready;
    const locking = service.lock();
    release();
    await expect(attempt).rejects.toBeInstanceOf(VaultLockedError);
    await locking;
    expect(verify).not.toHaveBeenCalled();
    await expect(service.status()).resolves.toBe("locked");
    storage.read = originalRead;
    await expect(service.unlockWithWindowsHello(async () => undefined)).resolves.toBeTruthy();
    await expect(service.status()).resolves.toBe("unlocked");
  });

  it("does not block status or lock while Windows Hello verification is pending and rejects late unlock", async () => {
    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => 1_785_600_000_000, deviceKeys);
    await service.setup("");
    await service.enrollWindowsHello(async (bindingId) => ({ version: 1, bindingId, rpId: "monica-extension.local", enrolledAtUnixSeconds: 1_785_600_000, verified: true }));
    await service.lock();
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const attempt = service.unlockWithWindowsHello(async () => { entered(); await waiting; });
    await ready;
    await expect(service.status()).resolves.toBe("locked");
    await service.lock();
    release();
    await expect(attempt).rejects.toBeInstanceOf(VaultLockedError);
    await expect(service.status()).resolves.toBe("locked");
  });

  it("rejects Windows Hello completion if the vault envelope changes during verification", async () => {
    const storage = new MemoryVaultStorage();
    const deviceKeys = new MemoryVaultDeviceKeyStore();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore(), () => 1_785_600_000_000, deviceKeys);
    await service.setup("");
    await service.enrollWindowsHello(async (bindingId) => ({ version: 1, bindingId, rpId: "monica-extension.local", enrolledAtUnixSeconds: 1_785_600_000, verified: true }));
    await service.lock();
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const attempt = service.unlockWithWindowsHello(async () => { entered(); await waiting; });
    await ready;
    if (storage.envelope) storage.envelope = { ...storage.envelope, ciphertext: `${storage.envelope.ciphertext}!` };
    release();
    await expect(attempt).rejects.toBeInstanceOf(VaultHelloRequiredError);
    await expect(service.status()).resolves.toBe("locked");
  });

  it("exports a device-key vault into a portable password-derived backup", async () => {
    const source = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore(), () => Date.now(), new MemoryVaultDeviceKeyStore());
    await source.setup("", [createLoginItem({ title: "Portable device vault", password: "device-secret", uris: ["device.example"] })]);

    const backup = await source.exportEncryptedBackup("portable backup password");
    expect(backup.envelope.kdf.name).not.toBe("DEVICE-KEY");
    expect(JSON.stringify(backup)).not.toContain("device-secret");

    const targetStorage = new MemoryVaultStorage();
    const target = new SecureVaultService(targetStorage, new MemoryVaultSessionStore(), () => Date.now(), new MemoryVaultDeviceKeyStore());
    await expect(target.restoreEncryptedBackup(backup, "portable backup password")).resolves.toMatchObject({ items: [expect.objectContaining({ title: "Portable device vault", password: "device-secret" })] });
    expect(targetStorage.envelope?.kdf.name).toBe("ARGON2ID");
    await target.lock();
    await expect(target.unlock("portable backup password")).resolves.toMatchObject({ settings: { protectionMode: "master-password" } });
  });

  it("stores provider source records inside the encrypted vault without returning them from item APIs", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("source record password");
    await service.upsertProvider({ id: "webdav-source", kind: "monica-webdav", name: "WebDAV", enabled: true, isDefaultSaveTarget: false, config: {} });
    const item = createLoginItem({ title: "Source item", password: "item-secret", uris: ["example.test"] });
    const sourceRecord = { providerId: "webdav-source", itemId: item.id, remoteId: "folders/_root/passwords/item.json", format: "android-entry" as const, encoding: "base64" as const, payload: "cmF3LXByb3ZpZGVyLXNlY3JldA==", contentHash: "hash" };

    await service.applyProviderSync("webdav-source", [item], undefined, [], [sourceRecord]);

    expect(JSON.stringify(storage.envelope)).not.toContain(sourceRecord.payload);
    expect(await service.getProviderSourceRecords("webdav-source")).toEqual([sourceRecord]);
    expect(JSON.stringify(await service.listItems())).not.toContain(sourceRecord.payload);
  });

  it("refuses an oversized source envelope instead of writing a vault that can no longer be decrypted", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("source budget password");
    await service.upsertProvider({ id: "big-source", kind: "mdbx2", name: "MDBX2", enabled: true, isDefaultSaveTarget: false, config: {} });
    const oversized = { providerId: "big-source", remoteId: "row-1", format: "mdbx-row", encoding: "json", payload: "x".repeat(MAX_SOURCE_RECORD_PAYLOAD_BYTES + 1), contentHash: "hash" };

    await expect(service.applyProviderSync("big-source", [], undefined, [], [oversized])).rejects.toThrow("超过单条");
    expect(await service.getProviderSourceRecords("big-source")).toEqual([]);
  });

  it("keeps autofill site exclusions encrypted and unavailable while locked", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("site policy password");
    await expect(service.setAutofillSitePolicy({ blockedHosts: ["Private.Example.com"], saveBlockedHosts: ["save.example.net"] }))
      .resolves.toEqual({ blockedHosts: ["private.example.com"], saveBlockedHosts: ["save.example.net"] });
    expect(JSON.stringify(storage.envelope)).not.toContain("private.example.com");
    expect(JSON.stringify(storage.envelope)).not.toContain("save.example.net");
    expect(await service.getAutofillSitePolicy()).toEqual({ blockedHosts: ["private.example.com"], saveBlockedHosts: ["save.example.net"] });
    await service.lock();
    await expect(service.getAutofillSitePolicy()).rejects.toBeInstanceOf(VaultLockedError);
  });

  it("keeps field exclusions encrypted, bounded and unavailable while locked", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    await service.setup("field policy password");
    const blocked = await service.addAutofillBlockedFieldSignature({
      signature: "a".repeat(64), hostname: "Login.Example.com.", frameScope: "top-level", role: "username",
      hints: ["username"], blockedAt: "2026-08-23T00:00:00.000Z"
    });
    expect(blocked).toEqual(expect.objectContaining({ hostname: "login.example.com", signature: "a".repeat(64) }));
    expect(await service.isAutofillFieldSignatureBlocked("a".repeat(64))).toBe(true);
    expect(JSON.stringify(storage.envelope)).not.toContain("login.example.com");
    expect(JSON.stringify(storage.envelope)).not.toContain("a".repeat(64));
    await service.removeAutofillBlockedFieldSignature("a".repeat(64));
    expect(await service.listAutofillBlockedFieldSignatures()).toEqual([]);
    await service.lock();
    await expect(service.listAutofillBlockedFieldSignatures()).rejects.toBeInstanceOf(VaultLockedError);
  });
});

class FlakyMemoryVaultStorage extends MemoryVaultStorage {
  failNextWrite = false;

  override async write(envelope: NonNullable<MemoryVaultStorage["envelope"]>): Promise<void> {
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error("simulated write failure");
    }
    await super.write(envelope);
  }
}

class CountingMemoryVaultStorage extends MemoryVaultStorage {
  writeCount = 0;

  override async write(envelope: NonNullable<MemoryVaultStorage["envelope"]>): Promise<void> {
    this.writeCount += 1;
    await super.write(envelope);
  }
}
