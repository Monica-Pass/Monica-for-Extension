import { describe, expect, it } from "vitest";
import { createLoginItem, type ApiTokenItem, type PasskeyItem, type ProviderAccount } from "../../core/model";
import { Mdbx2Provider, type Mdbx2CloudSynchronizer, type Mdbx2RuntimeClient } from "./mdbx2-provider";
import type { Mdbx2ObjectMutationInput, Mdbx2ObjectOperationResolution, Mdbx2ObjectRecord, Mdbx2ObjectUpsertInput, Mdbx2ObjectWriteResult } from "./native-contract";

const HANDLE = "11111111-1111-4111-8111-111111111111";
const COLLECTION = "22222222-2222-4222-8222-222222222222";
const LOGIN_OBJECT = "33333333-3333-4333-8333-333333333333";
const FUTURE_OBJECT = "44444444-4444-4444-8444-444444444444";
const CREATED_OBJECT = "55555555-5555-4555-8555-555555555555";

class FakeRuntime implements Mdbx2RuntimeClient {
  readonly writes: Mdbx2ObjectUpsertInput[] = [];
  readonly batchOperationIds: string[] = [];
  head = "commit-1";
  password = "secret";
  failAfterWrite = false;
  lastOperationScope?: string;

  async vaultStatus() { return { vaultHandle: HANDLE, open: true, available: true }; }
  async listCollections(_handle: string, input: { deleted?: boolean } = {}) {
    return { items: input.deleted ? [] : [{ collectionId: COLLECTION, title: ".monica-root", favorite: false, archived: false, attachmentCount: 0, headCommitId: "root", deleted: false, updatedAt: "2026-08-02T00:00:00Z" }] };
  }
  async listObjects(_handle: string, _collection: string, input: { deleted?: boolean } = {}) {
    if (input.deleted) return { items: [] };
    return { items: [
      { objectId: LOGIN_OBJECT, collectionId: COLLECTION, objectTypeId: "login", title: "Example", payloadSchemaVersion: 1, headCommitId: this.head, deleted: false, updatedAt: "2026-08-02T00:00:00Z" },
      { objectId: FUTURE_OBJECT, collectionId: COLLECTION, objectTypeId: "future/v1", title: "Future", payloadSchemaVersion: 1, headCommitId: "future-1", deleted: false, updatedAt: "2026-08-02T00:00:00Z" }
    ] };
  }
  async revealObject(_handle: string, objectId: string): Promise<Mdbx2ObjectRecord> {
    if (objectId === FUTURE_OBJECT) return { objectId, collectionId: COLLECTION, objectTypeId: "future/v1", title: "Future", payloadJson: JSON.stringify({ monica_entry_id: "future:1", future: true }), payloadSchemaVersion: 1, deleted: false };
    return { objectId, collectionId: COLLECTION, objectTypeId: "login", title: "Example", payloadJson: JSON.stringify({ kind: "password", monica_entry_id: "password:42", website: "https://example.test", username: "demo", password_plain: this.password, future_field: 7 }), payloadSchemaVersion: 1, deleted: false };
  }
  async upsertObject(_handle: string, _operationId: string, input: Mdbx2ObjectUpsertInput): Promise<Mdbx2ObjectWriteResult> {
    this.writes.push(input);
    this.head = "commit-written";
    this.password = JSON.parse(input.payloadJson).password_plain || this.password;
    if (this.failAfterWrite) throw new Error("Native Host response was lost");
    return { commitId: "commit-written", alreadyCommitted: false, logicalObjectId: input.logicalObjectId, objectId: input.logicalObjectId === "password:42" || input.logicalObjectId === `native:${LOGIN_OBJECT}` ? LOGIN_OBJECT : CREATED_OBJECT, collectionId: input.collectionId || COLLECTION, objectTypeId: input.objectTypeId };
  }
  async deleteObject() { return { changed: true, commitId: "commit-delete", alreadyCommitted: false, logicalObjectId: "password:42", objectId: LOGIN_OBJECT }; }
  async mutateObjects(_handle: string, operationScope: string, mutations: Mdbx2ObjectMutationInput[]) {
    this.lastOperationScope = operationScope;
    if (mutations.length > 1) this.batchOperationIds.push(operationScope);
    const items = mutations.map((mutation) => {
      if (mutation.kind === "delete") return { kind: "delete" as const, changed: true, logicalObjectId: mutation.logicalObjectId, objectId: LOGIN_OBJECT };
      this.writes.push(mutation);
      this.password = JSON.parse(mutation.payloadJson).password_plain || this.password;
      return {
        kind: "upsert" as const,
        changed: true,
        logicalObjectId: mutation.logicalObjectId,
        objectId: mutation.logicalObjectId === "password:42" || mutation.logicalObjectId === `native:${LOGIN_OBJECT}` ? LOGIN_OBJECT : CREATED_OBJECT,
        collectionId: mutation.collectionId || COLLECTION,
        objectTypeId: mutation.objectTypeId
      };
    });
    const commitId = mutations.length > 1 ? "commit-batch" : "commit-written";
    this.head = commitId;
    if (this.failAfterWrite) throw new Error("Native Host response was lost");
    return { changed: true, operationId: HANDLE, commitId, alreadyCommitted: false, items };
  }
  async resolveObjectOperation(_handle: string, operationScope: string): Promise<Mdbx2ObjectOperationResolution> {
    return operationScope === this.lastOperationScope && (this.head === "commit-written" || this.head === "commit-batch")
      ? { known: true, committed: true, operationId: HANDLE, commitId: this.head }
      : { known: false, committed: false };
  }
}

const account: ProviderAccount = { id: "mdbx-provider", kind: "mdbx2", name: "MDBX2", enabled: true, isDefaultSaveTarget: false, config: { vaultHandle: HANDLE } };

describe("MDBX2 provider", () => {
  it('stops generating disclosure audits on idle WebDAV passes without masking changes or a lock', async () => {
    class AuditedRuntime extends FakeRuntime {
      reads = 0;
      revision = 'branch-1';
      async readWriteRevision() { return { vaultId: HANDLE, revisionSha256: this.revision }; }
      async revealObject(handle: string, id: string) {
        this.reads++;
        return super.revealObject(handle, id);
      }
    }
    const runtime = new AuditedRuntime();
    const provider = new Mdbx2Provider(runtime, { async synchronize() {
      return { uploadedSegments: 0, downloadedSegments: 0, pendingLocalChanges: false, uploadedBlobs: 0, downloadedBlobs: 0, appliedCommits: 0, skippedCommits: 0, conflicts: 0, blockedStreams: 0 };
    } });
    const source: ProviderAccount = { ...account, config: { ...account.config, webDavBaseUrl: 'https://vault.test/dav', remotePath: 'main.mdbx', syncStateHandle: COLLECTION } };
    const now = '2026-08-02T00:01:00Z';
    const first = await provider.sync(source, { now, localItems: [] });
    Object.assign(source, first.accountPatch);
    const context = { now, localItems: structuredClone(first.items).reverse() };
    expect((await provider.sync(source, context)).unchanged).toBe(true);
    expect(runtime.reads).toBe(2);
    runtime.revision = 'label-only-commit';
    expect((await provider.sync(source, context)).unchanged).not.toBe(true);
    expect(runtime.reads).toBe(4);
    provider.lockAccount(source.id);
    await provider.sync(source, context);
    expect(runtime.reads).toBe(6);
    const pending = { id: 'pending', providerId: source.id, itemId: first.items[0].id, operation: 'update' as const, createdAt: now, attempts: 1 };
    expect((await provider.sync(source, { ...context, pendingMutations: [pending] })).unchanged).not.toBe(true);
    expect(runtime.reads).toBe(8);
    const controller = new AbortController();
    const status = runtime.vaultStatus.bind(runtime);
    runtime.vaultStatus = async () => { controller.abort(); return status(); };
    await expect(provider.sync(source, { ...context, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    runtime.vaultStatus = async () => { provider.lock(); return status(); };
    await expect(provider.sync(source, context)).rejects.toMatchObject({ name: 'AbortError' });
    runtime.vaultStatus = status;
    await provider.sync(source, { now, localItems: first.items.map(item => item.kind === 'login' ? { ...item, password: 'changed' } : item) });
    expect(runtime.writes).toHaveLength(1);
  });

  it('retains local password history through acknowledgement and a fresh provider instance', async () => {
    const runtime = new FakeRuntime(), provider = new Mdbx2Provider(runtime);
    const initial = await provider.sync(account, { now: '2026-10-06T00:00:00Z', localItems: [] });
    const login = initial.items.find(item => item.kind === 'login')!;
    if (login.kind !== 'login') throw new Error('Missing login');
    const history = [{ password: 'older', lastUsedAt: '2026-10-05T00:00:00Z' }];
    const edited = { ...login, password: 'changed', passwordHistory: history };
    const synced = await provider.sync(account, { now: '2026-10-06T00:01:00Z', localItems: [edited] });
    expect(synced.items.find(item => item.id === login.id)).toMatchObject({ password: 'changed', passwordHistory: history });
    const reopened = await new Mdbx2Provider(runtime).sync(account, { now: '2026-10-06T00:02:00Z', localItems: synced.items });
    expect(reopened.items.find(item => item.id === login.id)).toMatchObject({ password: 'changed', passwordHistory: history });
  });
  it("keeps raw API JSON numbers distinct from literal rawJSON objects in revision fingerprints", async () => {
    class NumericApiRuntime extends FakeRuntime {
      future = '9007199254740993';
      async listObjects(_handle: string, _collection: string, input: { deleted?: boolean } = {}) {
        return { items: input.deleted ? [] : [{ objectId: LOGIN_OBJECT, collectionId: COLLECTION, objectTypeId: "api-token", title: "Synthetic", payloadSchemaVersion: 1, headCommitId: this.head, deleted: false, updatedAt: "2026-09-30T00:00:00Z" }] };
      }
      async revealObject(): Promise<Mdbx2ObjectRecord> {
        return { objectId: LOGIN_OBJECT, collectionId: COLLECTION, objectTypeId: "api-token", title: "Synthetic", payloadSchemaVersion: 1, deleted: false, apiTokenFavorite: false,
          payloadJson: `{"schema":"monica.api-token.v1","provider":"github","api_base":"","token":"synthetic-token","future":${this.future}}` };
      }
    }
    const runtime = new NumericApiRuntime();
    const provider = new Mdbx2Provider(runtime);
    const first = await provider.sync(account, { now: "2026-09-30T00:00:00Z", localItems: [] });
    const firstEtag = first.items[0].providerRefs[0].etag;
    expect(firstEtag).toContain('"future":9007199254740993');
    runtime.future = '{"rawJSON":"9007199254740993"}';
    const next = await provider.sync(account, { now: "2026-09-30T00:00:01Z", localItems: first.items });
    expect(next.items[0].providerRefs[0].etag).not.toBe(firstEtag);
    expect((next.items[0] as ApiTokenItem).apiTokenPayload).toContain('"future":{"rawJSON":"9007199254740993"}');
  });

  it("reads the current native source before a single update and forwards deletion revisions", async () => {
    class GuardedRuntime extends FakeRuntime {
      deletedRequest?: { logicalObjectId: string; expectedHeadCommitId?: string };
      async revealObject(handle: string, id: string) {
        return { ...await super.revealObject(handle, id), headCommitId: id === LOGIN_OBJECT ? this.head : "future-1" };
      }
      async deleteObject(_handle?: string, _operationId?: string, logicalObjectId = "", expectedHeadCommitId?: string) {
        this.deletedRequest = { logicalObjectId, expectedHeadCommitId };
        return { changed: true, commitId: "commit-delete", alreadyCommitted: false, logicalObjectId, objectId: LOGIN_OBJECT };
      }
    }
    const runtime = new GuardedRuntime();
    const loaded = await new Mdbx2Provider(runtime).sync(account, { now: "2026-09-30T00:00:00Z", localItems: [] });
    const login = loaded.items.find(item => item.kind === "login")!;
    // A new Provider has no source cache, as after a service worker restart.
    const provider = new Mdbx2Provider(runtime);
    const updated = await provider.update(account, { ...login, notes: "edited" });
    expect(runtime.writes[0]).toMatchObject({ logicalObjectId: `native:${LOGIN_OBJECT}`, expectedHeadCommitId: "commit-1" });
    expect(JSON.parse(runtime.writes[0].payloadJson)).toMatchObject({ future_field: 7, monica_entry_id: "password:42" });
    expect(updated.replicaGroupId).toBe("password:42");
    await expect(provider.update(account, login)).rejects.toThrow("已变化");
    expect(runtime.writes).toHaveLength(1);
    await provider.remove(account, updated);
    expect(runtime.deletedRequest).toEqual({ logicalObjectId: `native:${LOGIN_OBJECT}`, expectedHeadCommitId: "commit-written" });
    await expect(provider.remove(account, loaded.items.find(item => item.kind === "opaque")!)).rejects.toThrow("仅可安全查看");
  });

  it("aborts a partial native snapshot before writing or discarding local items", async () => {
    class FailedDisclosure extends FakeRuntime {
      async revealObject(handle: string, id: string): Promise<Mdbx2ObjectRecord> {
        if (id === FUTURE_OBJECT) throw new Error("synthetic disclosure denied");
        return super.revealObject(handle, id);
      }
    }
    const runtime = new FailedDisclosure();
    const provider = new Mdbx2Provider(runtime);
    await expect(provider.sync(account, { now: "2026-09-30T00:00:00Z", localItems: [createLoginItem({title: "Pending", providerRefs: [{providerId: account.id}]})] })).rejects.toThrow("读取失败");
    expect(runtime.writes).toEqual([]);
  });
  it("does not create MDBX2 commits for local Passkey usage or old usage-inclusive baselines", async () => {
    class PasskeyRuntime extends FakeRuntime {
      async listObjects() {
        return { items: [{ objectId: LOGIN_OBJECT, collectionId: COLLECTION, objectTypeId: "passkey", title: "Example", payloadSchemaVersion: 1, headCommitId: this.head, deleted: false, updatedAt: "2026-08-02T00:00:00Z" }] };
      }
      async revealObject(): Promise<Mdbx2ObjectRecord> {
        return { objectId: LOGIN_OBJECT, collectionId: COLLECTION, objectTypeId: "passkey", title: "Example", payloadSchemaVersion: 1, deleted: false,
          payloadJson: JSON.stringify({ kind: "passkey", monica_entry_id: "passkey:usage", credential_id: "AQID", rp_id: "example.com", rp_name: "Example", user_id: "dXNlcg", public_key_algorithm: -7, private_key_alias: "device-reference-only", sign_count: 4, use_count: 2 }) };
      }
    }
    const runtime = new PasskeyRuntime();
    const provider = new Mdbx2Provider(runtime);
    const initial = await provider.sync(account, { now: "2026-09-14T00:00:00Z", localItems: [] });
    const item = initial.items[0] as PasskeyItem;
    const reference = item.providerRefs[0];
    const baseline = JSON.parse(reference.etag!);
    baseline.useCount = 2;
    const oldEtag = JSON.stringify(baseline, (_key, value) => value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))) : value);
    const used = { ...item, useCount: 3, lastUsedAt: "2026-09-14T01:00:00Z", providerRefs: [{ ...reference, etag: oldEtag }] };
    const result = await provider.sync(account, { now: "2026-09-14T01:00:00Z", localItems: [used] });
    expect(result.conflicts).toEqual([]);
    expect(runtime.writes).toEqual([]);
    expect(result.items[0]).toMatchObject({ signCount: 4, useCount: 3, lastUsedAt: used.lastUsedAt, replicaGroupId: "passkey:usage" });
  });
  it("reads Android label-only API edits and prevents concurrent local edits from overwriting them", async () => {
    class ApiRuntime extends FakeRuntime {
      favorite = false;
      notes = "Original notes";
      async listObjects(_handle: string, _collection: string, input: { deleted?: boolean } = {}) {
        return { items: input.deleted ? [] : [{ objectId: LOGIN_OBJECT, collectionId: COLLECTION, objectTypeId: "api-token", title: "Workspace key", payloadSchemaVersion: 1, headCommitId: this.head, deleted: false, updatedAt: "2026-08-02T00:00:00Z" }] };
      }
      async revealObject(): Promise<Mdbx2ObjectRecord> {
        return { objectId: LOGIN_OBJECT, collectionId: COLLECTION, objectTypeId: "api-token", title: "Workspace key", payloadSchemaVersion: 1, deleted: false,
          payloadJson: JSON.stringify({ schema: "monica.api-token.v1", provider: "github", api_base: "", token: "synthetic-token" }),
          apiTokenFavorite: this.favorite,
          apiTokenMetadataJson: JSON.stringify({ schema: "monica.api-token.fields.v1", notes: this.notes, custom_fields: [] }) };
      }
    }
    const runtime = new ApiRuntime();
    const provider = new Mdbx2Provider(runtime);
    const initial = await provider.sync(account, { now: "2026-08-02T00:01:00Z", localItems: [] });
    const original = initial.items[0] as ApiTokenItem;
    runtime.favorite = true;
    runtime.notes = "Edited on Android";
    const pulled = await provider.sync(account, { now: "2026-08-02T00:02:00Z", localItems: initial.items });
    expect(pulled.items[0]).toMatchObject({ favorite: true, notes: "Edited on Android" });
    expect(Date.parse(pulled.items[0].updatedAt)).toBeGreaterThan(Date.parse(original.updatedAt));
    expect(pulled.conflicts).toEqual([]);
    const unchanged = await provider.sync(account, { now: "2026-08-02T00:02:01Z", localItems: pulled.items });
    expect(unchanged.items[0].updatedAt).toBe(pulled.items[0].updatedAt);
    const conflicting = await provider.sync(account, { now: "2026-08-02T00:03:00Z", localItems: [{ ...original, token: "edited-on-extension" }] });
    expect(conflicting.conflicts).toHaveLength(1);
    expect(conflicting.items[0]).toMatchObject({ token: "edited-on-extension", notes: "Original notes" });
    expect(conflicting.conflicts[0].remote).toMatchObject({ favorite: true, notes: "Edited on Android" });
    const deletion = await provider.sync(account, { now: "2026-08-02T00:04:00Z", localItems: [{ ...original, deletedAt: "2026-08-02T00:03:00Z" }] });
    expect(deletion.conflicts).toHaveLength(1);
    expect(runtime.writes).toEqual([]);
    const cloudProvider = new Mdbx2Provider(runtime, { async synchronize() {
      return { uploadedSegments: 0, downloadedSegments: 0, uploadedBlobs: 0, downloadedBlobs: 0, appliedCommits: 0, skippedCommits: 0, conflicts: 0, blockedStreams: 0 };
    } });
    const cloudAccount = { ...account, config: { ...account.config, webDavBaseUrl: "https://vault.test/dav", remotePath: "vaults/main.mdbx", syncStateHandle: "66666666-6666-4666-8666-666666666666" } };
    const cloudConflict = await cloudProvider.sync(cloudAccount, { now: "2026-08-02T00:05:00Z", localItems: [{ ...original, token: "edited-on-extension" }] });
    expect(cloudConflict.conflicts).toHaveLength(1);
    expect(cloudConflict.items[0]).toMatchObject({ token: "edited-on-extension", notes: "Original notes" });
    expect(runtime.writes).toEqual([]);
  });

  it("imports Android objects and preserves unsupported future payloads", async () => {
    const runtime = new FakeRuntime();
    const provider = new Mdbx2Provider(runtime);
    const result = await provider.sync(account, { now: "2026-08-02T00:01:00Z", localItems: [] });

    expect(result.items).toHaveLength(2);
    expect(result.items[1]).toMatchObject({ kind: "opaque", nativeType: "future/v1" });
    expect(result.items[0]).toMatchObject({ kind: "login", username: "demo", password: "secret", replicaGroupId: "password:42" });
    expect(result.sourceRecords).toHaveLength(1);
    expect(result.warnings[0]).toContain("future/v1");
  });

  it("writes a local edit with the Android payload and preserves unknown fields", async () => {
    const runtime = new FakeRuntime();
    const provider = new Mdbx2Provider(runtime);
    const imported = await provider.sync(account, { now: "2026-08-02T00:01:00Z", localItems: [] });
    const login = { ...imported.items[0], password: "changed" } as typeof imported.items[0];
    const result = await provider.sync(account, { now: "2026-08-02T00:02:00Z", localItems: [login] });

    expect(result.conflicts).toHaveLength(0);
    expect(runtime.writes).toHaveLength(1);
    expect(JSON.parse(runtime.writes[0].payloadJson)).toMatchObject({ password_plain: "changed", future_field: 7 });
    expect(result.items.find(item => item.kind === "login")!.providerRefs[0]).toMatchObject({ revision: "commit-written", remoteId: LOGIN_OBJECT });
    expect(runtime.writes[0]).toMatchObject({ logicalObjectId: `native:${LOGIN_OBJECT}`, expectedHeadCommitId: "commit-1" });
  });

  it("keeps the browser version when both sides changed", async () => {
    const runtime = new FakeRuntime();
    const provider = new Mdbx2Provider(runtime);
    const imported = await provider.sync(account, { now: "2026-08-02T00:01:00Z", localItems: [] });
    const login = { ...imported.items[0], password: "local-change" } as typeof imported.items[0];
    runtime.head = "commit-remote";
    const result = await provider.sync(account, { now: "2026-08-02T00:02:00Z", localItems: [login] });

    expect(result.conflicts).toHaveLength(1);
    expect(runtime.writes).toHaveLength(0);
    expect(result.items.find(item => item.kind === "login")).toMatchObject({ password: "local-change" });
  });

  it("creates a queued MDBX2 item whose provider reference has no physical Object ID", async () => {
    const runtime = new FakeRuntime();
    const provider = new Mdbx2Provider(runtime);
    const local = createLoginItem({
      title: "Local",
      username: "demo",
      password: "secret",
      uris: ["https://local.example"],
      providerRefs: [{ providerId: account.id }]
    });
    const result = await provider.sync(account, { now: "2026-08-02T00:02:00Z", localItems: [local] });

    expect(runtime.writes).toHaveLength(1);
    expect(runtime.writes[0]).toMatchObject({ logicalObjectId: `password:${local.id}`, objectTypeId: "login" });
    expect(result.items.find((item) => item.id === local.id)?.providerRefs[0]).toMatchObject({ remoteId: CREATED_OBJECT, revision: "commit-written" });
  });

  it("commits multiple browser changes as one bounded MDBX2 operation", async () => {
    const runtime = new FakeRuntime();
    const provider = new Mdbx2Provider(runtime);
    const imported = await provider.sync(account, { now: "2026-08-02T00:01:00Z", localItems: [] });
    const edited = { ...imported.items[0], password: "batch-changed" } as typeof imported.items[0];
    const created = createLoginItem({
      title: "Second",
      username: "second",
      password: "secret-2",
      uris: ["https://second.example"],
      providerRefs: [{ providerId: account.id }]
    });

    const result = await provider.sync(account, { now: "2026-08-02T00:02:00Z", localItems: [edited, created] });

    expect(runtime.batchOperationIds).toHaveLength(1);
    expect(runtime.writes).toHaveLength(2);
    expect(result.conflicts).toHaveLength(0);
    expect(result.items.filter((item) => referenceForTest(item)?.revision === "commit-batch")).toHaveLength(2);
  });

  it("writes a prepared transfer batch with a caller-owned retry scope", async () => {
    const runtime = new FakeRuntime();
    const provider = new Mdbx2Provider(runtime);
    const first = createLoginItem({
      title: "Transfer one",
      username: "one",
      password: "secret-one",
      uris: ["https://one.example"],
      providerRefs: []
    });
    const second = createLoginItem({
      title: "Transfer two",
      username: "two",
      password: "secret-two",
      uris: ["https://two.example"],
      providerRefs: []
    });
    const result = await provider.createBatch(account, "ab".repeat(32), [first, second]);

    expect(runtime.lastOperationScope).toBe("ab".repeat(32));
    expect(result.items).toHaveLength(2);
    expect(result.items.every((item) => referenceForTest(item)?.remoteId)).toBe(true);
  });

  it("rejects a non-SHA operation scope before calling the Native Runtime", async () => {
    const runtime = new FakeRuntime();
    const provider = new Mdbx2Provider(runtime);
    const item = createLoginItem({ title: "Transfer", password: "secret", providerRefs: [] });
    await expect(provider.createBatch(account, "transfer:operation:0", [item])).rejects.toThrow("64 位小写 SHA-256");
    expect(runtime.lastOperationScope).toBeUndefined();
  });

  it("applies a bounded Android payload patch while retaining the item model", async () => {
    const runtime = new FakeRuntime();
    const provider = new Mdbx2Provider(runtime);
    const item = createLoginItem({ title: "Patched", password: "secret", providerRefs: [] });
    const result = await provider.createPreparedBatch(account, "cd".repeat(32), [{
      item,
      payloadPatch: { bitwarden_mode: false, bound_note_entry_id: null }
    }]);
    expect(result.items[0]).toMatchObject({ title: "Patched" });
    expect(runtime.writes[runtime.writes.length - 1]?.payloadJson).toContain('"bound_note_entry_id":null');
  });

  it("recovers a committed Object operation after the Native Host response is lost", async () => {
    class PersistedRuntime extends FakeRuntime {
      async revealObject(handle: string, id: string) {
        const record = await super.revealObject(handle, id);
        const written = [...this.writes].reverse().find(write => write.logicalObjectId === `native:${id}`);
        // The real Host persists the complete payload, including Android encoding metadata.
        return written ? { ...record, payloadJson: written.payloadJson } : record;
      }
    }
    const runtime = new PersistedRuntime();
    const provider = new Mdbx2Provider(runtime);
    const imported = await provider.sync(account, { now: "2026-08-02T00:01:00Z", localItems: [] });
    const edited = { ...imported.items[0], password: "durable-change" } as typeof imported.items[0];
    runtime.failAfterWrite = true;

    await expect(provider.sync(account, { now: "2026-08-02T00:02:00Z", localItems: [edited] })).rejects.toThrow("response was lost");
    runtime.failAfterWrite = false;
    const recovered = await provider.sync(account, { now: "2026-08-02T00:03:00Z", localItems: [edited] });

    expect(runtime.writes).toHaveLength(1);
    expect(JSON.parse(runtime.writes[0].payloadJson).monica_password_encoding).toBe("plaintext-v1");
    expect(recovered.conflicts).toHaveLength(0);
    expect(recovered.items.find(item => item.kind === "login")).toMatchObject({ password: "durable-change" });
    expect(recovered.items.find(item => item.kind === "login")!.providerRefs[0]).toMatchObject({ remoteId: LOGIN_OBJECT, revision: "commit-written" });
  });

  it("stops before opening the Native Host when the provider sync was cancelled", async () => {
    const runtime = new FakeRuntime();
    const provider = new Mdbx2Provider(runtime);
    const controller = new AbortController();
    controller.abort(new DOMException("cancelled", "AbortError"));

    await expect(provider.sync(account, { now: "2026-08-02T00:02:00Z", localItems: [], signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(runtime.writes).toHaveLength(0);
  });

  it("runs only one cloud pass on idle WebDAV sync and still publishes local changes", async () => {
    const runtime = new FakeRuntime();
    let calls = 0;
    const provider = new Mdbx2Provider(runtime, { async synchronize() {
      calls++;
      return { uploadedSegments: 0, downloadedSegments: calls === 2 ? 1 : 0, pendingLocalChanges: false, uploadedBlobs: 0, downloadedBlobs: 0, appliedCommits: 0, skippedCommits: 0, conflicts: 0, blockedStreams: 1 };
    } });
    const cloud = { ...account, config: { ...account.config, webDavBaseUrl: "https://vault.test/dav", remotePath: "vaults/main.mdbx", syncStateHandle: "66666666-6666-4666-8666-666666666666" } };
    const first = await provider.sync(cloud, { now: "2026-08-02T00:01:00Z", localItems: [] });
    expect(calls).toBe(1);
    expect(first.warnings).toContainEqual(expect.stringContaining("1 个远端设备流"));
    await provider.sync(cloud, { now: "2026-08-02T00:01:30Z", localItems: first.items });
    expect(calls).toBe(2);
    await provider.sync(cloud, { now: "2026-08-02T00:02:00Z", localItems: first.items.map(item => item.kind === "login" ? { ...item, password: "new" } : item) });
    expect(runtime.writes).toHaveLength(1);
    expect(calls).toBe(4);
  });

  it.each([[0, 0, true], [1, 0, false], [0, 1, false]] as const)(
    'reports a pending second receive only with no conflicts (%i) or blocked streams (%i)', async (conflicts, blockedStreams, expected) => {
      const runtime = new FakeRuntime();
      const provider = new Mdbx2Provider(runtime, { async synchronize() {
        return { uploadedSegments: 0, downloadedSegments: 1, pendingLocalChanges: true, uploadedBlobs: 0,
          downloadedBlobs: 0, appliedCommits: 1, skippedCommits: 0, conflicts, blockedStreams };
      } });
      const result = await provider.sync({ ...account, config: { ...account.config, webDavBaseUrl: 'https://vault.test/dav',
        webDavUsername: 'test', webDavPassword: 'fixture', remotePath: 'vaults/main.mdbx',
        syncStateHandle: '66666666-6666-4666-8666-666666666666' } }, { now: '2026-08-02T00:03:00Z', localItems: [] });
      expect(result.pendingMergeUpload).toBe(expected);
    });

  it("runs WebDAV bundle synchronization before and after local reconciliation and reloads the final Host state", async () => {
    const runtime = new FakeRuntime();
    const calls: unknown[] = [];
    let count = 0;
    const cloud: Mdbx2CloudSynchronizer = {
      async synchronize(input) {
        calls.push(input);
        count += 1;
        runtime.head = count === 1 ? "commit-android" : "commit-final";
        return {
          uploadedSegments: 0,
          downloadedSegments: count === 1 ? 1 : 0,
          pendingLocalChanges: count === 1,
          uploadedBlobs: 0,
          downloadedBlobs: 0,
          appliedCommits: count === 1 ? 1 : 0,
          skippedCommits: 0,
          conflicts: count === 2 ? 1 : 0,
          blockedStreams: count === 2 ? 1 : 0
        };
      }
    };
    const provider = new Mdbx2Provider(runtime, cloud);
    const cloudAccount: ProviderAccount = {
      ...account,
      config: {
        ...account.config,
        webDavBaseUrl: "https://vault.test/dav",
        webDavUsername: "joyins",
        webDavPassword: "secret",
        remotePath: "vaults/main.mdbx",
        syncStateHandle: "66666666-6666-4666-8666-666666666666"
      }
    };
    const result = await provider.sync(cloudAccount, { now: "2026-08-02T00:03:00Z", localItems: [] });

    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ vaultHandle: HANDLE, remotePath: "vaults/main.mdbx", username: "joyins" });
    expect(result.items[0].providerRefs[0].revision).toBe("commit-final");
    expect(result.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining("记录了 1 个冲突"),
      expect.stringContaining("1 个远端设备流")
    ]));
  });
});

function referenceForTest(item: { providerRefs: Array<{ providerId: string; remoteId?: string; revision?: string }> }) {
  return item.providerRefs.find((reference) => reference.providerId === account.id);
}
