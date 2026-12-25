import { describe, expect, it } from "vitest";
import * as kdbxweb from "kdbxweb";
import type { LoginItem, PasskeyItem, PendingMutation, ProviderAccount, VaultItem } from "../../core/model";
import { buildKeePassFixture, keePassCredentials, type KeePassFixtureEntry } from "./keepass-fixture";
import { KeePassProvider } from "./keepass-provider";
import { keePassFieldText } from "./keepass-login-codec";
import { applySsoAccountChoice, resolveSsoAccount, ssoLogicalId } from "../../core/sso-links";

/**
 * Adapter-level assertions: what the settings UI may see, and what survives an edit made through the
 * provider rather than through the writer directly. Fixtures are built in-extension with kdbxweb.
 */

const PASSWORD = "fixture master password";

it.each(['account-lock', 'vault-lock', 'replacement'] as const)('does not revive a session after %s during file unlock', async mode => {
  const provider = new KeePassProvider(), target = account();
  const bytes = await buildKeePassFixture({ password: PASSWORD });
  // unlock reaches its first asynchronous KDF before a lock or newer unlock runs.
  const opening = provider.unlock(target, bytes, { password: PASSWORD });
  const rejected = expect(opening).rejects.toThrow(/锁定或替换/);
  if (mode === 'account-lock') provider.lockAccount(target.id);
  else if (mode === 'vault-lock') provider.lock();
  else await provider.unlock(target, bytes, { password: PASSWORD, sourceName: 'Replacement' });
  await rejected;
  expect(provider.isUnlocked(target.id)).toBe(mode === 'replacement');
});

it('carries image-free card faces and layout-only edits through a fresh KDBX read', async () => {
  const provider = new KeePassProvider();
  const { target } = await unlock(provider, []);
  const base = { id: 'wallet', title: 'Synthetic wallet', favorite: false, notes: '', createdAt: '2026-10-09', updatedAt: '2026-10-09',
    providerRefs: [{ providerId: target.id }], editorSectionOrder: ['notes', 'custom', 'future'] };
  const cardFace = { displayMode: 'ALL', showBrandIcon: false, layout: 'Rail', hideSubtitle: true, future: { value: 1 } } as const;
  const card = await provider.create(target, { ...base, cardFace, kind: 'card', cardholderName: 'Holder', number: '4111111111111111', securityCode: '123', expiryMonth: '12', expiryYear: '2030' });
  const document = await provider.create(target, { ...base, id: 'document', kind: 'identity', documentType: 'PASSPORT', documentNumber: 'Synthetic', firstName: 'A', middleName: '', lastName: 'B', fullName: 'A B' });
  const cardLayout = { ...card, editorSectionOrder: ['custom', 'notes'] } as typeof card;
  const result = await sync(provider, target, [cardLayout, document]);
  expect(result.conflicts).toHaveLength(0);
  expect(result.items.find(item => item.kind === 'card')).toMatchObject({ editorSectionOrder: ['custom', 'notes'] });
  const reopened = new KeePassProvider();
  await reopened.unlock(target, await provider.exportFile(target.id), { password: PASSWORD });
  const fresh = await sync(reopened, target, []);
  expect(fresh.items.find(item => item.kind === 'card')).toMatchObject({ editorSectionOrder: ['custom', 'notes'], cardFace });
  expect(fresh.items.find(item => item.kind === 'identity')).toMatchObject({ editorSectionOrder: base.editorSectionOrder });
});
const P256_PKCS8 = "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgsloK6aKNvj0CZMYdBdSZs+AUAsFy1t66q4tq5SvyeJahRANCAASlCTbHlIcaKQ2lzoEFhtjkLEO++f3cYq6FMYG7eH3BmuLQPz71FAtWq4z+tIb7oequwhUJL3xos1nA8jFqpkDs";
const ENTRIES: KeePassFixtureEntry[] = [
  {
    title: "GitHub",
    fields: { UserName: "alice", "Some Future Field": "未来值" },
    protectedFields: { Password: "hunter2" }
  }
];

function account(overrides: Partial<ProviderAccount> = {}): ProviderAccount {
  return {
    id: "kp-a",
    kind: "keepass",
    name: "Monica KeePass",
    enabled: true,
    isDefaultSaveTarget: false,
    config: { databaseId: 7 },
    ...overrides
  };
}

async function unlock(provider: KeePassProvider, entries: KeePassFixtureEntry[] = ENTRIES) {
  const bytes = await buildKeePassFixture({ entries, name: "测试库" });
  const target = account();
  const summary = await provider.unlock(target, bytes, { password: PASSWORD });
  return { target, summary };
}

async function sync(provider: KeePassProvider, target: ProviderAccount, localItems: VaultItem[]) {
  return provider.sync(target, { now: "2026-07-26T12:00:00.000Z", localItems });
}

it("links a newly created KeePass account before any subsequent sync changes its local ID", async () => {
  const provider = new KeePassProvider();
  const { target } = await unlock(provider, []);
  const created = await provider.create(target, newLogin({ id: "local-account", title: "SSO account", providerRefs: [{ providerId: target.id }] })) as LoginItem;
  expect(created.id).toBe("local-account");
  expect(ssoLogicalId(created)).toBe(`password:keepass:${created.keepassEntryUuid}`);
  const site = newLogin({ id: "local-site", title: "SSO site", loginType: "SSO", keepassDatabaseId: created.keepassDatabaseId, providerRefs: [{ providerId: target.id }] });
  await provider.create(target, applySsoAccountChoice(site, ssoLogicalId(created), [created]));
  const reopened = new KeePassProvider();
  const newTarget = { ...target, id: "reconnected" };
  await reopened.unlock(newTarget, await provider.exportFile(target.id), { password: PASSWORD });
  const items = (await sync(reopened, newTarget, [])).items;
  const owner = items.find(item => item.title === "SSO site") as LoginItem;
  expect(resolveSsoAccount(owner, items)?.keepassEntryUuid).toBe(created.keepassEntryUuid);
});

it.each(["SsoRefEntryId", "MonicaSsoRefId"])("removes legacy %s after an encrypted KDBX provider roundtrip", async alias => {
  const provider = new KeePassProvider();
  const { target } = await unlock(provider, [{ title: "Legacy site", fields: { MonicaLoginType: "SSO" }, protectedFields: { [alias]: "42", "Future metadata": "keep" } }]);
  const item = (await sync(provider, target, [])).items[0] as LoginItem;
  expect(item.ssoRefEntryId).toBe(42);
  await provider.update(target, { ...item, title: "Renamed", ssoRefEntryId: undefined });
  const bytes = await provider.exportFile(target.id);
  const reopened = new KeePassProvider();
  await reopened.unlock(target, bytes, { password: PASSWORD });
  const read = (await sync(reopened, target, [])).items[0] as LoginItem;
  expect(read.ssoRefEntryId).toBeUndefined();
  expect(read.customFields).toContainEqual({ name: "Future metadata", value: "keep", protected: true });
  const database = await kdbxweb.Kdbx.load(bytes.buffer as ArrayBuffer, keePassCredentials(PASSWORD));
  const entry = database.getDefaultGroup().entries[0];
  expect(entry.fields.has(alias)).toBe(false);
});

function newLogin(overrides: Partial<LoginItem> = {}): LoginItem {
  return {
    id: "local-new",
    kind: "login",
    title: "浏览器新建",
    favorite: false,
    notes: "",
    createdAt: "2026-07-26T12:00:00.000Z",
    updatedAt: "2026-07-26T12:00:00.000Z",
    username: "hopper",
    password: "pw",
    uris: ["https://new.test"],
    customFields: [],
    providerRefs: [{ providerId: "kp-a" }],
    ...overrides
  };
}

function newPasskey(overrides: Partial<PasskeyItem> = {}): PasskeyItem {
  return {
    id: "passkey-new",
    kind: "passkey",
    title: "Example Passkey",
    favorite: false,
    notes: "",
    createdAt: "2026-07-26T12:00:00.000Z",
    updatedAt: "2026-07-26T12:00:00.000Z",
    providerRefs: [{ providerId: "kp-a" }],
    credentialId: "AQID",
    rpId: "example.test",
    rpName: "Example",
    userHandle: "dXNlcg",
    userName: "joy",
    userDisplayName: "Joy",
    algorithm: -7,
    publicKey: "public",
    privateKeyPkcs8: P256_PKCS8,
    signCount: 0,
    discoverable: true,
    passkeyMode: "KEEPASS_COMPAT",
    sourceMode: "browser-local",
    ...overrides
  };
}

async function reopen(provider: KeePassProvider, target: ProviderAccount): Promise<kdbxweb.Kdbx> {
  const bytes = await provider.exportFile(target.id);
  return kdbxweb.Kdbx.load(bytes.slice().buffer, keePassCredentials(PASSWORD));
}

describe("KeePassProvider", () => {
  it.each(['login', 'passkey'] as const)('keeps an archived %s hidden across updates, sync and encrypted working-copy reopen', async kind => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, []);
    const item = kind === 'login' ? newLogin() : newPasskey();
    const created = await provider.create(target, item);
    const archivedAt = '2026-10-06T00:00:00Z';
    const updated = await provider.update(target, { ...created, archivedAt, notes: 'keep archived' });
    expect(updated.archivedAt).toBe(archivedAt);
    const bytes = await provider.exportFile(target.id);
    const reopened = new KeePassProvider();
    await reopened.unlock(target, bytes, { password: PASSWORD });
    const synced = await sync(reopened, target, [updated]);
    expect(synced.conflicts).toEqual([]);
    expect(synced.items[0]).toMatchObject({ archivedAt, notes: 'keep archived' });
    expect(reopened.summarize(target.id).dirty).toBe(false);
    const restored = await reopened.update(target, { ...synced.items[0], archivedAt: undefined });
    expect(restored.archivedAt).toBeUndefined();
    expect((await sync(reopened, target, [restored])).items[0].archivedAt).toBeUndefined();
  });
  it("keeps usage local without rewriting the KDBX or adding entry history, including old baselines", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, []);
    const created = await provider.create(target, newPasskey({ signCount: 4, useCount: 2 })) as PasskeyItem;
    await provider.exportFile(target.id);
    const reference = created.providerRefs[0];
    const baseline = JSON.parse(reference.etag!);
    baseline.useCount = 2;
    const oldEtag = JSON.stringify(baseline, (_key, value) => value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))) : value);
    const used = { ...created, useCount: 3, lastUsedAt: "2026-09-14T03:00:00.000Z", providerRefs: [{ ...reference, etag: oldEtag }] };
    const result = await sync(provider, target, [used]);
    expect(result.conflicts).toEqual([]);
    expect(result.items[0]).toMatchObject({ signCount: 4, useCount: 3, lastUsedAt: used.lastUsedAt });
    expect(provider.summarize(target.id).dirty).toBe(false);
    const database = await reopen(provider, target);
    const entry = database.getDefaultGroup().entries[0];
    expect(entry.history).toHaveLength(0);
    const payload = JSON.parse(keePassFieldText(entry.fields.get("MonicaPasskeyData")));
    expect(payload).toMatchObject({ signCount: 4, useCount: 2 });
  });
  it("keeps favorite and archive overlays local without rewriting the KDBX or adding entry history, including old baselines", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, []);
    const created = await provider.create(target, newLogin()) as LoginItem;
    await provider.exportFile(target.id);
    const reference = created.providerRefs[0];
    const baseline = JSON.parse(reference.etag!);
    baseline.favorite = false;
    baseline.archivedAt = "2026-09-30T00:00:00.000Z";
    const oldEtag = JSON.stringify(baseline, (_key, value) => value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))) : value);
    const overlaid = { ...created, favorite: true, archivedAt: "2026-10-06T00:00:00.000Z", providerRefs: [{ ...reference, etag: oldEtag }] };
    const result = await provider.sync(target, {
      now: "2026-07-26T12:00:00.000Z",
      localItems: [overlaid],
      pendingMutations: [mutation(created.id, "update")]
    });
    expect(result.conflicts).toEqual([]);
    expect(result.items[0]).toMatchObject({ favorite: true, archivedAt: "2026-10-06T00:00:00.000Z" });
    expect(provider.summarize(target.id).dirty).toBe(false);
    const database = await reopen(provider, target);
    const entry = database.getDefaultGroup().entries[0];
    expect(entry.history).toHaveLength(0);
    expect(keePassFieldText(entry.fields.get("UserName"))).toBe("hopper");
  });
  it("summarizes the file without handing the UI the database or its entries", async () => {
    const provider = new KeePassProvider();
    const { summary } = await unlock(provider);

    expect(summary).toMatchObject({ providerId: "kp-a", databaseName: "测试库", versionMajor: 4, itemCount: 1, dirty: false });
    expect(Object.keys(summary)).not.toContain("database");
    expect(Object.keys(summary)).not.toContain("entriesByUuid");
  });

  it("refuses every other call until the file is unlocked", async () => {
    const provider = new KeePassProvider();

    expect(provider.isUnlocked("kp-a")).toBe(false);
    await expect(provider.create(account(), newLogin())).rejects.toThrow("尚未解锁");
  });

  it("forgets the session on lock so a re-read needs the password again", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);

    provider.lock();

    expect(provider.isUnlocked(target.id)).toBe(false);
  });

  it("carries the KDBX 3 warning through to the summary rather than silently upgrading the file", async () => {
    const provider = new KeePassProvider();
    const bytes = await buildKeePassFixture({ entries: ENTRIES, version: 3 });

    const summary = await provider.unlock(account(), bytes, { password: PASSWORD });

    expect(summary.versionMajor).toBe(3);
    expect(summary.warnings.join()).toContain("KDBX 3");
  });

  it("creates an entry in the group the item names and reports it in the exported file", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);

    const created = await provider.create(target, newLogin({ keepassGroupPath: encodeURIComponent("工作") }));

    const reopened = await reopen(provider, target);
    const group = reopened.getDefaultGroup().groups.find((child) => child.name === "工作")!;
    expect(keePassFieldText(group.entries[0].fields.get("Title"))).toBe("浏览器新建");
    expect(created.providerRefs.find((reference) => reference.providerId === target.id)?.remoteId).toBe(
      group.entries[0].uuid.toString()
    );
  });

  it("rejects duplicate Passkey credential IDs before mutating another KeePass entry", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, []);
    const first = await provider.create(target, newPasskey({ id: "first", credentialId: "AQID=" })) as PasskeyItem;
    const second = await provider.create(target, newPasskey({ id: "second", credentialId: "BAUG", userName: "other" })) as PasskeyItem;

    await expect(provider.create(target, newPasskey({ id: "duplicate", credentialId: "AQID" })))
      .rejects.toMatchObject({ code: "keepass-passkey-credential-conflict" });
    await expect(provider.update(target, { ...second, credentialId: "AQID" }))
      .rejects.toMatchObject({ code: "keepass-passkey-credential-conflict" });
    await expect(provider.update(target, { ...first, title: "Updated same entry" })).resolves.toMatchObject({ title: "Updated same entry" });

    const reopened = await reopen(provider, target);
    const entries = reopened.getDefaultGroup().entries;
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => keePassFieldText(entry.fields.get("MonicaPasskeyCredentialId")) === "AQID=")?.history).toHaveLength(1);
    expect(entries.find((entry) => keePassFieldText(entry.fields.get("MonicaPasskeyCredentialId")) === "BAUG")?.history).toHaveLength(0);
  });

  it("persists the selected suffix and native Passkey tag through a subsequent counter edit", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, []);
    const result = await provider.sync(target, {
      now: "2026-07-26T12:00:00.000Z", localItems: [newPasskey()], keePassPasskeyTitleSuffix: " · PK"
    });
    const passkey = result.items.find(row => row.kind === 'passkey')!;
    expect(passkey.providerRefs[0].keepassTags).toEqual(['Passkey']);
    await provider.update(target, { ...passkey, signCount: passkey.signCount + 1 });
    const entry = (await reopen(provider, target)).getDefaultGroup().entries[0];
    expect(keePassFieldText(entry.fields.get('Title'))).toBe('Example Passkey · PK');
    expect(entry.tags).toEqual(['Passkey']);
  });

  it("preflights a duplicate Passkey sync batch without partially writing either entry", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, []);

    const result = await sync(provider, target, [
      newPasskey({ id: "batch-a", credentialId: "AQID=" }),
      newPasskey({ id: "batch-b", credentialId: "AQID", userName: "other" })
    ]);

    expect(result.conflicts.map((conflict) => conflict.itemId).sort()).toEqual(["batch-a", "batch-b"]);
    expect(result.items.filter((item) => item.kind === "passkey")).toHaveLength(2);
    expect((await reopen(provider, target)).getDefaultGroup().entries).toHaveLength(0);
  });

  /** The handoff's core requirement, exercised end to end: an edit may not disturb a field it does not own. */
  it("keeps a field this build has never heard of when the browser edits the same entry", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const item = (await sync(provider, target, [])).items[0] as LoginItem;

    await provider.update(target, { ...item, username: "grace" });

    const reopened = new KeePassProvider();
    const bytes = await provider.exportFile(target.id);
    const summary = await reopened.unlock(account({ id: "kp-b" }), bytes, { password: PASSWORD });
    expect(summary.itemCount).toBe(1);
    const after = (await reopened.sync(account({ id: "kp-b" }), { now: "2026-07-26T12:00:00.000Z", localItems: [] }))
      .items[0] as LoginItem;
    expect(after.username).toBe("grace");
    expect(after.customFields?.find((field) => field.name === "Some Future Field")?.value).toBe("未来值");
  });

  it("marks the session dirty on write and clears it once the file is exported", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    expect(provider.summarize(target.id).dirty).toBe(false);

    await provider.create(target, newLogin());
    expect(provider.summarize(target.id).dirty).toBe(true);

    await provider.exportFile(target.id);
    expect(provider.summarize(target.id).dirty).toBe(false);
  });

  it("lists opaque attachment metadata and reads only the requested bounded bytes", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, [{
      title: "GitHub",
      fields: { UserName: "alice" },
      protectedFields: { Password: "hunter2" },
      binaries: { "document.bin": new Uint8Array([1, 2, 3, 4]) }
    }]);
    const item = (await sync(provider, target, [])).items[0];

    const attachments = provider.listAttachments(target, item);
    expect(attachments).toHaveLength(1);
    expect(attachments[0]).toMatchObject({ providerKind: "keepass", fileName: "document.bin", sizeBytes: 4, protected: false });
    expect(attachments[0].attachmentId).toMatch(/^[a-f0-9-]{36}$/);
    expect(JSON.stringify(attachments)).not.toContain(item.providerRefs[0].remoteId);

    expect(provider.readAttachment(target, item, attachments[0].attachmentId, 1, 2)).toMatchObject({
      offset: 1,
      nextOffset: 3,
      bytes: new Uint8Array([2, 3]),
      eof: false
    });
    expect(provider.readAttachment(target, item, attachments[0].attachmentId, 4, 2)).toMatchObject({ bytes: new Uint8Array(), eof: true });
    expect(() => provider.readAttachment(target, item, attachments[0].attachmentId, 5, 2)).toThrowError(/超过文件大小/);
  });

  it("keeps unchanged attachment handles across remote reloads but rejects replaced bytes and locked sessions", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, [{ title: "Reload", binaries: { "document.bin": new Uint8Array([1, 2, 3]) } }]);
    const item = (await sync(provider, target, [])).items[0];
    const attachment = provider.listAttachments(target, item)[0];
    const bytes = await provider.snapshotFile(target.id);
    await provider.unlock(target, bytes, { password: PASSWORD }, true);
    expect(provider.readAttachment(target, item, attachment.attachmentId, 0).bytes).toEqual(new Uint8Array([1, 2, 3]));
    const changed = new KeePassProvider();
    await changed.unlock(target, bytes, { password: PASSWORD });
    await changed.addAttachment(target, item, "document.bin", new Uint8Array([1, 2, 4]), true);
    await provider.unlock(target, await changed.snapshotFile(target.id), { password: PASSWORD }, true);
    expect(() => provider.readAttachment(target, item, attachment.attachmentId, 0)).toThrowError(/标识已失效/);
    const refreshed = provider.listAttachments(target, item)[0];
    provider.lockAccount(target.id);
    await provider.unlock(target, bytes, { password: PASSWORD }, true);
    expect(() => provider.readAttachment(target, item, refreshed.attachmentId, 0)).toThrowError(/标识已失效/);
  });

  it("adds and explicitly replaces an attachment while preserving both prior entry states", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const item = (await sync(provider, target, [])).items[0];

    await provider.addAttachment(target, item, "document.bin", new Uint8Array([1, 2, 3]), false);
    expect(provider.summarize(target.id).dirty).toBe(true);
    await expect(provider.addAttachment(target, item, "document.bin", new Uint8Array([4, 5]), false))
      .rejects.toMatchObject({ code: "attachment-name-conflict" });
    await provider.addAttachment(target, item, "document.bin", new Uint8Array([4, 5]), true);

    const reopened = await reopen(provider, target);
    const entry = reopened.getDefaultGroup().entries.find((candidate) => keePassFieldText(candidate.fields.get("Title")) === "GitHub")!;
    expect(entry.history).toHaveLength(2);
    expect([...binaryBytes(entry.binaries.get("document.bin")!)]).toEqual([4, 5]);
    expect([...binaryBytes(entry.history[1].binaries.get("document.bin")!)]).toEqual([1, 2, 3]);
  });

  it("deletes an attachment idempotently while retaining history and shared pool data", async () => {
    const shared = new Uint8Array([7, 8, 9]);
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, [
      { title: "First", fields: { UserName: "one" }, protectedFields: { Password: "a" }, binaries: { "first.bin": shared } },
      { title: "Second", fields: { UserName: "two" }, protectedFields: { Password: "b" }, binaries: { "second.bin": shared } }
    ]);
    const items = await sync(provider, target, []);
    const first = items.items.find((item) => item.title === "First")!;
    const attachment = provider.listAttachments(target, first)[0];

    expect(provider.deleteAttachment(target, first, attachment.attachmentId)).toBe(true);
    expect(provider.deleteAttachment(target, first, attachment.attachmentId)).toBe(false);

    const reopened = await reopen(provider, target);
    const firstEntry = reopened.getDefaultGroup().entries.find((entry) => keePassFieldText(entry.fields.get("Title")) === "First")!;
    const secondEntry = reopened.getDefaultGroup().entries.find((entry) => keePassFieldText(entry.fields.get("Title")) === "Second")!;
    expect(firstEntry.binaries.has("first.bin")).toBe(false);
    expect([...binaryBytes(firstEntry.history[0].binaries.get("first.bin")!)]).toEqual([7, 8, 9]);
    expect([...binaryBytes(secondEntry.binaries.get("second.bin")!)]).toEqual([7, 8, 9]);
  });

  it("invalidates attachment handles when the KeePass session is locked", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, [{ title: "GitHub", binaries: { "a.bin": new Uint8Array([1]) } }]);
    const item = (await sync(provider, target, [])).items[0];
    const attachment = provider.listAttachments(target, item)[0];

    provider.lockAccount(target.id);

    expect(() => provider.readAttachment(target, item, attachment.attachmentId, 0)).toThrowError(/尚未解锁/);
  });

  it("warns that the edited database only exists in memory until the user saves it", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    await provider.create(target, newLogin());

    const result = await sync(provider, target, []);

    expect(result.warnings.join()).toContain("导出文件并覆盖原文件");
  });

  it("moves a removed entry to the recycle bin rather than dropping it from the file", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const item = (await sync(provider, target, [])).items[0] as LoginItem;

    await provider.remove(target, item);

    expect(provider.summarize(target.id).itemCount).toBe(0);
    const reopened = await reopen(provider, target);
    const bin = reopened.getDefaultGroup().groups.find((group) => group.uuid.equals(reopened.meta.recycleBinUuid!))!;
    expect(bin.entries).toHaveLength(1);
  });

  it("envelopes an unknown entry and exposes it as a readonly item", async () => {
    const provider = new KeePassProvider();
    const { target, summary } = await unlock(provider, [
      ...ENTRIES,
      { title: "未来", fields: { MonicaItemType: "CRYPTO_SEED" }, protectedFields: { MonicaItemData: "{}" } }
    ]);

    expect(summary.itemCount).toBe(2);
    expect(summary.skipped).toMatchObject([{ reason: "unknown-item-type" }]);

    const result = await sync(provider, target, []);
    expect(result.items).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "opaque", nativeType: "CRYPTO_SEED", title: "未来" })]));
    expect(result.sourceRecords).toMatchObject([{ format: "keepass-entry", encoding: "json" }]);
    expect(JSON.parse(result.sourceRecords![0].payload).fields).toContainEqual({
      name: "MonicaItemType",
      protected: false,
      value: "CRYPTO_SEED"
    });
    expect(result.warnings.join()).toContain("无法解析");
    const unknown = result.items.find(item => item.kind === "opaque")!;
    await expect(provider.addAttachment(target, unknown, "synthetic.txt", Uint8Array.of(1, 2), false)).rejects.toThrow(/未知/);
    expect(() => provider.deleteAttachment(target, unknown, "nonexistent")).toThrow(/未知/);
    expect(() => provider.restoreEntryHistory(target, unknown, "synthetic-operation", "nonexistent")).toThrow(/未知/);
  });

  it("never rewrites an entry it could not model", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider, [
      { title: "未来", fields: { MonicaItemType: "CRYPTO_SEED" }, protectedFields: { MonicaItemData: '{"a":1}' } }
    ]);

    await sync(provider, target, []);
    await provider.create(target, newLogin());

    const reopened = await reopen(provider, target);
    const untouched = reopened.getDefaultGroup().entries.find((entry) => keePassFieldText(entry.fields.get("Title")) === "未来")!;
    expect(keePassFieldText(untouched.fields.get("MonicaItemData"))).toBe('{"a":1}');
    expect(untouched.history).toHaveLength(0);
  });

  /** Without a stored fingerprint there is no baseline, so the file's copy must win rather than be overwritten. */
  it("takes the file's copy for an item that has never been synced", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const item = (await sync(provider, target, [])).items[0] as LoginItem;
    const noBaseline = {
      ...item,
      username: "本地改过但没基线",
      providerRefs: item.providerRefs.map((reference) =>
        reference.providerId === target.id ? { ...reference, etag: undefined } : reference
      )
    };

    const result = await sync(provider, target, [noBaseline]);

    expect((result.items[0] as LoginItem).username).toBe("alice");
    expect(result.conflicts).toHaveLength(0);
  });

  it("reports a conflict instead of overwriting when both sides changed since the last sync", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const item = (await sync(provider, target, [])).items[0] as LoginItem;
    const edited = {
      ...item,
      username: "本地",
      providerRefs: item.providerRefs.map((reference) =>
        reference.providerId === target.id ? { ...reference, revision: "stale" } : reference
      )
    };

    const result = await sync(provider, target, [edited]);

    expect(result.conflicts).toHaveLength(1);
    expect(result.accountPatch).toMatchObject({ lastError: expect.stringContaining("冲突") });
    const reopened = await reopen(provider, target);
    expect(keePassFieldText(reopened.getDefaultGroup().entries[0].fields.get("UserName"))).toBe("alice");
  });

  it("writes a locally edited item back when only the browser changed it", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const item = (await sync(provider, target, [])).items[0] as LoginItem;

    const result = await sync(provider, target, [{ ...item, username: "grace" }]);

    expect(result.conflicts).toHaveLength(0);
    expect((result.items[0] as LoginItem).username).toBe("grace");
    const reopened = await reopen(provider, target);
    expect(keePassFieldText(reopened.getDefaultGroup().entries[0].fields.get("UserName"))).toBe("grace");
  });

  it("defers local writes outside the bounded pending-mutation batch", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const item = (await sync(provider, target, [])).items[0] as LoginItem;
    const edited = { ...item, username: "deferred" };

    const result = await provider.sync(target, {
      now: "2026-07-26T12:00:00.000Z",
      localItems: [edited],
      pendingMutations: []
    });

    expect(result.conflicts).toHaveLength(0);
    expect((result.items[0] as LoginItem).username).toBe("deferred");
    const reopened = await reopen(provider, target);
    expect(keePassFieldText(reopened.getDefaultGroup().entries[0].fields.get("UserName"))).toBe("alice");
  });

  it("replays a durably acknowledged update without a false conflict or second KDBX history write", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const item = (await sync(provider, target, [])).items[0] as LoginItem;
    const edited = { ...item, username: "durable" };
    const pending = mutation(item.id, "update");
    const first = await provider.sync(target, {
      now: "2026-07-26T12:00:00.000Z",
      localItems: [edited],
      pendingMutations: [pending]
    });
    const committed = first.items.find((candidate) => candidate.id === item.id)!;
    const remoteId = committed.providerRefs.find((reference) => reference.providerId === target.id)?.remoteId;
    expect(remoteId).toBeTruthy();
    const bytes = await provider.snapshotFile(target.id);

    const restarted = new KeePassProvider();
    await restarted.unlock(target, bytes, { password: PASSWORD, sourceMode: "webdav", dirty: true });
    const recovered = await restarted.sync(target, {
      now: "2026-07-26T12:00:00.000Z",
      localItems: [edited],
      pendingMutations: [],
      acknowledgedMutations: [{ mutationId: pending.id, itemId: item.id, operation: "update", remoteId: remoteId! }]
    });

    expect(recovered.conflicts).toHaveLength(0);
    expect((recovered.items[0] as LoginItem).username).toBe("durable");
    const reopened = kdbxweb.Kdbx.load(await restarted.snapshotFile(target.id).then((value) => value.slice().buffer), keePassCredentials(PASSWORD));
    await expect(reopened).resolves.toBeDefined();
    expect((await reopened).getDefaultGroup().entries[0].history).toHaveLength(1);
  });

  it("replays a durably acknowledged creation with the original browser item identity", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const existing = (await sync(provider, target, [])).items[0];
    const created = newLogin();
    const pending = mutation(created.id, "create");
    const first = await provider.sync(target, {
      now: "2026-07-26T12:00:00.000Z",
      localItems: [existing, created],
      pendingMutations: [pending]
    });
    const committed = first.items.find((candidate) => candidate.id === created.id)!;
    const remoteId = committed.providerRefs.find((reference) => reference.providerId === target.id)?.remoteId;
    expect(remoteId).toBeTruthy();
    const bytes = await provider.snapshotFile(target.id);

    const restarted = new KeePassProvider();
    await restarted.unlock(target, bytes, { password: PASSWORD, sourceMode: "webdav", dirty: true });
    const recovered = await restarted.sync(target, {
      now: "2026-07-26T12:00:00.000Z",
      localItems: [existing, created],
      pendingMutations: [],
      acknowledgedMutations: [{ mutationId: pending.id, itemId: created.id, operation: "create", remoteId: remoteId! }]
    });

    expect(recovered.conflicts).toHaveLength(0);
    expect(recovered.items.find((candidate) => candidate.id === created.id)?.providerRefs)
      .toContainEqual(expect.objectContaining({ providerId: target.id, remoteId }));
    const reopened = await kdbxweb.Kdbx.load((await restarted.snapshotFile(target.id)).slice().buffer, keePassCredentials(PASSWORD));
    expect(reopened.getDefaultGroup().entries).toHaveLength(2);
  });

  it("leaves items belonging to another provider untouched", async () => {
    const provider = new KeePassProvider();
    const { target } = await unlock(provider);
    const foreign = newLogin({ id: "other", providerRefs: [{ providerId: "bitwarden-a", remoteId: "x" }] });

    const result = await sync(provider, target, [foreign]);

    expect(result.items.find((item) => item.id === "other")).toEqual(foreign);
  });
});

function binaryBytes(binary: kdbxweb.KdbxBinary | kdbxweb.KdbxBinaryWithHash): Uint8Array {
  const value = kdbxweb.KdbxBinaries.isKdbxBinaryWithHash(binary) ? binary.value : binary;
  return value instanceof kdbxweb.ProtectedValue ? value.getBinary() : new Uint8Array(value);
}

function mutation(itemId: string, operation: PendingMutation["operation"]): PendingMutation {
  return {
    id: crypto.randomUUID(),
    providerId: "kp-a",
    itemId,
    operation,
    createdAt: "2026-07-26T12:00:00.000Z",
    attempts: 0
  };
}
