import { describe, expect, it } from "vitest";
import { createPublicKey } from "node:crypto";
import type { LoginItem, PasskeyItem, ProviderAccount, TotpItem } from "../../core/model";
import { bytesToBase64 } from "../../security/encoding";
import { SecureVaultService } from "../../security/secure-vault-service";
import { MemoryVaultSessionStore } from "../../security/vault-session";
import { MemoryVaultStorage } from "../../security/vault-storage";
import { encryptBitwardenString, type BitwardenSymmetricKey } from "./bitwarden-crypto";
import { BitwardenDurableSyncCoordinator, bitwardenComparablePayload, bitwardenMutationFingerprint } from "./bitwarden-durable-sync";
import { BitwardenProvider } from "./bitwarden-provider";
import { encodeBitwardenPasskeyCipher } from './bitwarden-cipher-codec';

const KEY: BitwardenSymmetricKey = {
  encKey: Uint8Array.from({ length: 32 }, (_, index) => index),
  macKey: Uint8Array.from({ length: 32 }, (_, index) => index + 32)
};
const REVISION = "2026-08-08T00:00:00.000Z";
const P256_PKCS8 = "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgsloK6aKNvj0CZMYdBdSZs+AUAsFy1t66q4tq5SvyeJahRANCAASlCTbHlIcaKQ2lzoEFhtjkLEO++f3cYq6FMYG7eH3BmuLQPz71FAtWq4z+tIb7oequwhUJL3xos1nA8jFqpkDs";

describe("Bitwarden durable item synchronization", () => {
  it("normalizes optional login defaults for version 2 recovery fingerprints", () => {
    const item: LoginItem = {
      id: "canonical-login",
      kind: "login",
      title: "Synthetic login",
      username: "synthetic-user",
      password: "synthetic-secret",
      uris: ["https://example.test"],
      customFields: [],
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: [],
      loginType: "PASSWORD",
      appPackageName: "",
      appName: "",
      email: "",
      phone: "",
      addressLine: "",
      city: "",
      state: "",
      zipCode: "",
      country: "",
      passkeyBindings: "",
      ssoProvider: "",
      ssoRefLogicalId: "",
      wifiMetadata: ""
    };
    const returnedFromBitwarden = { ...item };
    for (const key of ["appPackageName", "appName", "email", "phone", "addressLine", "city", "state", "zipCode", "country", "passkeyBindings", "ssoProvider", "ssoRefLogicalId", "wifiMetadata"] as const) {
      delete returnedFromBitwarden[key];
    }
    delete returnedFromBitwarden.loginType;

    expect(bitwardenComparablePayload(item, 2)).toEqual(bitwardenComparablePayload(returnedFromBitwarden, 2));
    expect(bitwardenComparablePayload({ ...item, email: "alice@example.test" }, 2)).not.toEqual(bitwardenComparablePayload(returnedFromBitwarden, 2));
    expect(bitwardenComparablePayload({ ...item, loginType: "SSO" }, 2)).not.toEqual(bitwardenComparablePayload(returnedFromBitwarden, 2));
    expect(bitwardenComparablePayload(item, 1)).not.toEqual(bitwardenComparablePayload(returnedFromBitwarden, 1));
  });

  it("matches v2 recovery fingerprints when an editor-saved login carries standard Android URL rule metadata", async () => {
    const editedLocally: LoginItem = {
      id: "url-rule-login",
      kind: "login",
      title: "Subdomain Login",
      username: "alice",
      password: "secret",
      uris: ["https://sub.example.test"],
      uriRules: [{ uri: "https://sub.example.test", matchType: "host" }],
      customFields: [
        { name: "monica.autofill.url_rules", value: '{"version":1,"urls":[{"url":"https://sub.example.test","mode":"HOST"}]}', protected: false },
        { name: "Department", value: "Core", protected: false }
      ],
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: []
    };
    const decodedFromBitwarden: LoginItem = {
      ...editedLocally,
      customFields: [{ name: "Department", value: "Core", protected: false }]
    };

    expect(bitwardenComparablePayload(editedLocally, 2)).toEqual(bitwardenComparablePayload(decodedFromBitwarden, 2));
    await expect(bitwardenMutationFingerprint(editedLocally, 2)).resolves.toBe(await bitwardenMutationFingerprint(decodedFromBitwarden, 2));
    // Future carrier metadata stays part of the fingerprint.
    const withFutureCarrier: LoginItem = {
      ...editedLocally,
      customFields: [
        { name: "monica.autofill.url_rules", value: '{"version":1,"future":9007199254740993,"urls":[{"url":"https://sub.example.test","mode":"HOST"}]}', protected: false },
        { name: "Department", value: "Core", protected: false }
      ]
    };
    expect(bitwardenComparablePayload(withFutureCarrier, 2)).not.toEqual(bitwardenComparablePayload(decodedFromBitwarden, 2));
  });

  it("rechecks a metadata response after an unrelated local commit, but never reuses another unlock", async () => {
    const account = bitwardenAccount(), service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const master = "Synthetic metadata rebase test";
    await service.setup(master);
    await service.upsertProvider(account);
    const started = (await service.readBitwardenSyncProbe(account))!;
    await service.setAutofillSitePolicy({ blockedHosts: ["example.test"], saveBlockedHosts: [] });
    expect((await service.readBitwardenSyncProbe(account))!.epoch).not.toBe(started.epoch);
    let projections = 0;
    const project = async () => { projections++; return undefined; };
    await service.applyBitwardenMetadata(account, started, project);
    expect(projections).toBe(1);
    await service.lock();
    await service.unlock(master);
    await service.applyBitwardenMetadata(account, started, project);
    expect(projections).toBe(1);
  });

  it("a late attachment acknowledgement cannot consume another item's queued edit", async () => {
    const account = bitwardenAccount(), service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    await service.setup("Synthetic metadata overlap test");
    await service.upsertProvider(account);
    const raws = [await loginCipher("one", REVISION, "attachment-owner"), await loginCipher("two", REVISION, "edited")];
    let writes = 0;
    const provider = new BitwardenProvider(async (input, init) => {
      if (String(input).includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: raws });
      if (String(input).endsWith("/ciphers/edited") && init?.method === "PUT") {
        writes++;
        const body = JSON.parse(String(init.body));
        raws[1] = { ...body, Id: "edited", RevisionDate: "2026-08-08T02:02:00.000Z", CreationDate: REVISION };
        return json(raws[1]);
      }
      throw new Error("Unexpected synthetic request");
    });
    const sync = new BitwardenDurableSyncCoordinator(provider, service);
    await sync.synchronize(account);
    const probe = await service.readBitwardenSyncProbe(account);
    expect(probe).toBeDefined();
    const target = (await service.readState()).items.find(row => row.providerRefs[0].remoteId === "edited")!;
    await service.upsertItem({ ...target, notes: "keep this edit", updatedAt: "2026-08-08T02:01:00.000Z" });
    const snapshot = await service.readState();
    const projected = snapshot.items.map(row => row.id === target.id ? row : { ...row, updatedAt: "2026-08-08T02:00:00.000Z" });
    await service.applyProviderSync(account.id, projected, undefined, [], snapshot.sourceRecords, snapshot.items,
      [], [], false, [], { expectedAccount: account, bitwardenMetadataProbe: probe });
    expect((await service.readState()).mutationQueue).toEqual(snapshot.mutationQueue);
    expect(snapshot.mutationQueue).toHaveLength(1);
    await sync.synchronize(account);
    expect(writes).toBe(1);
    const verified = await new BitwardenProvider(async () => json({ Profile: { Id: "user" }, Ciphers: raws }))
      .sync(account, { localItems: [], now: REVISION });
    expect(verified.items.find(row => row.providerRefs[0].remoteId === "edited")?.notes).toBe("keep this edit");
  });

  it.each(['canonical', 'base64url-key', 'uuid-id', 'legacy-canonical', 'legacy-url', 'legacy-edited', 'ambiguous', 'missing', 'changed-key'])(
    'recovers a committed Passkey create after restart with %s input without another write', async representation => {
      const storage = new MemoryVaultStorage(), account = bitwardenAccount();
      const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
      const master = 'Synthetic portable passkey recovery';
      await service.setup(master); await service.upsertProvider(account);
      const item: PasskeyItem = {
        id: 'portable-create', kind: 'passkey', title: 'Example', notes: '', favorite: false,
        createdAt: REVISION, updatedAt: REVISION, providerRefs: [{ providerId: account.id }],
        credentialId: representation === 'uuid-id' ? '00010203-0405-0607-0809-0a0b0c0d0e0f' : 'AAECAwQFBgcICQoLDA0ODw',
        privateKeyPkcs8: representation === 'base64url-key' || representation.startsWith('legacy-') && representation !== 'legacy-canonical'
          ? P256_PKCS8.replace(/\+/g, '-').replace(/\//g, '_') : P256_PKCS8,
        publicKey: '', algorithm: -7, rpId: 'example.com', rpName: 'Example', userHandle: 'dXNlcg',
        userName: 'joy@example.com', userDisplayName: 'Joy', signCount: 0, discoverable: true,
        backupEligible: true, backupState: false, sourceMode: 'browser-local'
      };
      await service.upsertItem(item);
      const remote: Record<string, unknown>[] = []; let posts = 0;
      const fetcher: typeof fetch = async (input, init) => {
        if (String(input).includes('/sync')) return json({ Profile: { Id: 'user' }, Ciphers: remote });
        if (init?.method === 'POST') {
          posts++;
          remote.push({ ...JSON.parse(String(init.body)), id: 'portable-remote', revisionDate: REVISION, creationDate: REVISION });
          throw new TypeError('Synthetic response loss after server commit');
        }
        throw new Error('Unexpected request');
      };
      if (representation.startsWith('legacy-')) {
        const state = await service.readState(), queued = state.mutationQueue[0];
        await service.prepareProviderMutationReceipts([{ version: 1, providerId: account.id, itemId: item.id, mutationId: queued.id,
          operation: 'create', stage: 'prepared', intentFingerprint: await bitwardenMutationFingerprint(state.items.find(row => row.id === item.id)!, 1),
          attemptCount: 0, createdAt: queued.createdAt, updatedAt: queued.createdAt }]);
        await service.markProviderMutationReceiptsAttempted(account.id, [queued.id]);
        remote.push({ ...await encodeBitwardenPasskeyCipher(item, KEY), id: 'portable-remote', revisionDate: REVISION, creationDate: REVISION }); posts++;
        if (representation === 'legacy-edited') await service.upsertItem({ ...item, userName: 'later local edit' });
      } else await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
      expect(posts).toBe(1);
      expect((await service.readState()).providerMutationReceipts[0]).toMatchObject({ stage: 'attempted' });
      if (representation === 'ambiguous') remote.push({ ...structuredClone(remote[0]), id: 'duplicate-remote' });
      if (representation === 'missing') remote.length = 0;
      if (representation === 'changed-key') {
        const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        const other = bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)));
        remote[0] = { ...await encodeBitwardenPasskeyCipher({ ...item, privateKeyPkcs8: other }, KEY),
          id: 'portable-remote', revisionDate: REVISION, creationDate: REVISION };
      }
      await service.lock();
      const reopened = new SecureVaultService(storage, new MemoryVaultSessionStore()); await reopened.unlock(master);
      const result = await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), reopened).synchronize(account);
      if (['legacy-edited', 'ambiguous', 'missing', 'changed-key'].includes(representation)) {
        expect(result.conflicts).toHaveLength(1); expect(posts).toBe(1);
        const preserved = await reopened.readState();
        expect(preserved.providerConflicts).toHaveLength(1);
        expect(preserved.providerMutationReceipts[0].stage).toBe('attempted'); expect(preserved.mutationQueue).toHaveLength(1);
        expect(preserved.items.find(row => row.id === item.id)).toMatchObject({ privateKeyPkcs8: item.privateKeyPkcs8, signCount: 0 });
        return;
      }
      expect(result.conflicts).toEqual([]);
      expect(posts).toBe(1);
      const final = await reopened.readState();
      expect(final.mutationQueue).toEqual([]); expect(final.providerMutationReceipts).toEqual([]);
      expect(final.items.find(row => row.id === item.id)).toMatchObject({ kind: 'passkey', signCount: 0, backupState: true });
      const fresh = await new BitwardenProvider(fetcher).sync(account, { now: REVISION, localItems: [] });
      expect(fresh.items.find(row => row.kind === 'passkey')).toMatchObject({
        credentialId: 'AAECAwQFBgcICQoLDA0ODw', privateKeyPkcs8: P256_PKCS8, signCount: 0
      });
    }
  );

  it('rejects a restricted Passkey before folder creation or marking a network attempt', async () => {
    const vault = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore()), account = bitwardenAccount();
    await vault.setup('Synthetic restricted upload'); await vault.upsertProvider(account);
    const item: PasskeyItem = { id: 'restricted', kind: 'passkey', title: 'Restricted', notes: '', favorite: false,
      createdAt: REVISION, updatedAt: REVISION, providerRefs: [{ providerId: account.id }], categoryName: 'Must not be created',
      credentialId: 'AAECAwQFBgcICQoLDA0ODw', privateKeyPkcs8: P256_PKCS8, publicKey: '', algorithm: -7,
      rpId: 'example.com', rpName: 'Example', userHandle: 'dXNlcg', userName: 'joy', userDisplayName: 'Joy', signCount: 0, discoverable: true,
      backupEligible: false, backupState: false, sourceMode: 'browser-local' };
    await vault.upsertItem(item); const calls: string[] = [];
    const provider = new BitwardenProvider(async (url, init) => {
      calls.push(`${init?.method || 'GET'} ${url}`);
      if (String(url).includes('/sync')) return json({ Profile: { Id: 'user' }, Ciphers: [] });
      throw new Error('Unexpected mutation');
    });
    await expect(provider.create(account, item)).rejects.toThrow('注册');
    await expect(provider.update(account, item)).rejects.toThrow('注册');
    expect(calls).toEqual([]);
    const result = await new BitwardenDurableSyncCoordinator(provider, vault).synchronize(account);
    expect(result.conflicts[0].reason).toContain('注册'); expect(calls).toHaveLength(1);
    const state = await vault.readState();
    expect(state.providerMutationReceipts[0]).toMatchObject({ stage: 'prepared', attemptCount: 0 });
    expect(state.items.find(row => row.id === item.id)).toMatchObject({ backupEligible: false, privateKeyPkcs8: P256_PKCS8, signCount: 0 });
  });

  it.each(['confirmed', 'read-interrupted', 'restored-keep-remote', 'restored-keep-local'])(
    'preserves concurrent password content and durable trash intent: %s', async scenario => {
      const storage = new MemoryVaultStorage(), account = bitwardenAccount();
      const vault = new SecureVaultService(storage, new MemoryVaultSessionStore());
      const password = 'Synthetic durable trash test';
      await vault.setup(password); await vault.upsertProvider(account);
      let raw = await loginCipher('original', REVISION, 'trash-cipher');
      let deletes = 0, interruptRead = scenario === 'read-interrupted', restoreOnDelete = scenario.startsWith('restored');
      const fetcher: typeof fetch = async (url, init) => {
        if (String(url).includes('/sync')) return json({ Profile: { Id: 'user' }, Ciphers: [raw] });
        if (String(url).endsWith('/delete') && init?.method === 'PUT') {
          deletes++;
          raw = { ...await loginCipher('concurrent', '2026-08-08T00:04:00.000Z', 'trash-cipher'),
            DeletedDate: restoreOnDelete ? null : '2026-08-08T00:04:00.000Z' };
          return new Response(null, { status: 200 });
        }
        if (String(url).endsWith('/details')) {
          if (interruptRead) throw new DOMException('Interrupted readback', 'AbortError');
          return json(raw);
        }
        throw new Error(`Unexpected ${init?.method} ${String(url)}`);
      };
      await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), vault).synchronize(account);
      const original = (await vault.listItems())[0]; await vault.deleteItem(original.id);
      await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), vault).synchronize(account);
      expect(deletes).toBe(1);
      if (scenario !== 'confirmed') expect((await vault.readState()).providerMutationReceipts[0].stage).toBe('attempted');
      await vault.lock();
      const reopened = new SecureVaultService(storage, new MemoryVaultSessionStore()); await reopened.unlock(password);
      interruptRead = false;
      await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), reopened).synchronize(account);
      const recovered = await reopened.readState();
      expect(deletes).toBe(1);
      if (scenario.startsWith('restored')) {
        expect(recovered.providerConflicts).toHaveLength(1);
        expect(recovered.providerConflicts[0].remote).toMatchObject({ password: 'concurrent' });
        expect(recovered.mutationQueue).toHaveLength(1);
        await reopened.resolveProviderConflict(recovered.providerConflicts[0].id, scenario === 'restored-keep-remote' ? 'use-remote' : 'keep-local');
        restoreOnDelete = false;
        await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), reopened).synchronize(account);
        expect(deletes).toBe(scenario === 'restored-keep-remote' ? 1 : 2);
      }
      const final = await reopened.readState();
      expect(final.items.find(row => row.id === original.id)).toMatchObject({ password: 'concurrent' });
      expect(final.mutationQueue).toHaveLength(0);
      expect(final.providerMutationReceipts).toHaveLength(0);
      expect(final.providerConflicts).toHaveLength(0);
    }
  );
  it("includes Passkey archive state in the durable Bitwarden intent fingerprint", async () => {
    const raw = await loginCipher("secret", REVISION, "archive-passkey-cipher");
    raw.Login = { ...(raw.Login as Record<string, unknown>), Fido2Credentials: [await fidoCredential("archive-credential", 0)] };
    const provider = new BitwardenProvider(async () => json({ Profile: { Id: "user" }, Ciphers: [raw] }));
    const imported = await provider.sync(bitwardenAccount(), { now: REVISION, localItems: [] });
    const passkey = imported.items.find((item): item is PasskeyItem => item.kind === "passkey")!;

    await expect(bitwardenMutationFingerprint(passkey)).resolves.not.toBe(
      await bitwardenMutationFingerprint({ ...passkey, archivedAt: "2026-08-08T00:01:00.000Z" })
    );
  });

  it.each(["minimal", "editor", "legacy-v2", "legacy-edited", "ambiguous", "missing", "totp", "legacy-totp", "login-with-totp"])("reconciles a truncated create response after worker restart (%s)", async scenario => {
    const storage = new MemoryVaultStorage();
    const sessions = new MemoryVaultSessionStore();
    const service = new SecureVaultService(storage, sessions);
    const account = bitwardenAccount();
    await service.setup("durable bitwarden vault password");
    await service.upsertProvider(account);
    const standalone = scenario === "totp" || scenario === "legacy-totp";
    const item: LoginItem | TotpItem = standalone ? {
      id: "durable-totp", kind: "totp", title: "Example", issuer: "Example", accountName: "alice",
      secret: "JBSWY3DPEHPK3PXP", algorithm: "SHA1", digits: 6, period: 30, otpType: "TOTP", counter: 0,
      ...(scenario === "legacy-totp" ? { pin: "" } : {}),
      favorite: false, notes: "", createdAt: REVISION, updatedAt: REVISION, providerRefs: [{ providerId: account.id }]
    } : {
      id: "durable-create-item",
      kind: "login",
      ...(scenario === "login-with-totp" ? { totpSecret: "otpauth://totp/Example:alice?secret=JBSWY3DPEHPK3PXP&issuer=Example" } : {}),
      ...(scenario === "minimal" ? {} : { loginType: "PASSWORD" as const, appPackageName: "", appName: "", email: "", phone: "", ssoProvider: "" }),
      title: "Example",
      username: "alice",
      password: "secret",
      uris: ["https://example.com"],
      uriRules: [{ uri: "https://example.com", matchType: "base-domain" }],
      customFields: [],
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: [{ providerId: account.id }]
    };
    await service.upsertItem(item);

    let remote: Record<string, unknown>[] = [];
    let postCount = 0;
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (String(input).includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: remote });
      if (init?.method === "POST") {
        postCount += 1;
        const request = JSON.parse(String(init.body)) as Record<string, unknown>;
        remote = [{ ...request, id: "durable-remote-cipher", revisionDate: "2026-08-08T00:01:00.000Z", creationDate: REVISION }];
        return new Response("{lost-response", { status: 200, headers: { "Content-Type": "application/json" } });
      }
      throw new Error(`Unexpected ${init?.method} ${String(input)}`);
    };

    if (scenario.startsWith("legacy-")) {
      const prepare = service.prepareProviderMutationReceipts.bind(service);
      const oldDigest = await bitwardenMutationFingerprint((await service.readState()).items[0], 1);
      service.prepareProviderMutationReceipts = receipts => prepare(receipts.map(receipt => ({ ...receipt, intentFingerprint: oldDigest })));
    }
    const first = new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service);
    await first.synchronize(account).catch(() => undefined);
    const afterLoss = await service.readState();
    expect(afterLoss.providerMutationReceipts).toEqual([expect.objectContaining({ stage: "attempted", attemptCount: 1, itemId: item.id })]);
    expect(afterLoss.mutationQueue).toEqual([expect.objectContaining({ itemId: item.id, operation: "create" })]);
    expect(postCount).toBe(1);

    const restarted = new SecureVaultService(storage, sessions);
    const recovered = new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), restarted);
    if (scenario === "legacy-edited" && item.kind === "login") await restarted.upsertItem({ ...item, password: "later edit" });
    if (scenario === "ambiguous") remote.push({ ...remote[0], id: "second-remote-cipher" });
    if (scenario === "missing") remote = [];
    if (["legacy-edited", "ambiguous", "missing"].includes(scenario)) {
      const result = await recovered.synchronize(account);
      expect(result.conflicts.length).toBeGreaterThan(0);
      const retained = await restarted.readState();
      expect(retained.providerMutationReceipts).toEqual(afterLoss.providerMutationReceipts);
      expect(retained.mutationQueue).toContainEqual(expect.objectContaining({ itemId: item.id, operation: "create" }));
      if (scenario === "legacy-edited") expect(retained.items.find(row => row.id === item.id)).toMatchObject({ password: "later edit" });
      expect(postCount).toBe(1);
      return;
    }
    await expect(recovered.synchronize(account)).resolves.toMatchObject({ conflicts: [] });
    await expect(recovered.synchronize(account)).resolves.toMatchObject({ conflicts: [] });
    const final = await restarted.readState();
    expect(final.items.filter(row => row.kind === "login")).toHaveLength(1);
    expect(final.items.filter(row => row.kind === "totp")).toHaveLength(standalone || scenario === "login-with-totp" ? 1 : 0);
    expect(final.providerMutationReceipts).toEqual([]);
    expect(final.mutationQueue).toEqual([]);
    expect(final.items.find((candidate) => candidate.id === item.id)?.providerRefs).toContainEqual(expect.objectContaining({ remoteId: standalone ? "durable-remote-cipher#totp" : "durable-remote-cipher" }));
    if (item.kind === "totp") expect(bitwardenComparablePayload({ ...item, pin: "1234" })).not.toEqual(bitwardenComparablePayload(item));
    expect(postCount).toBe(1);
  });

  it("keeps the durable receipt encrypted and migrates a legacy state without one", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    const account = bitwardenAccount();
    const secret = "receipt-secret-value";
    await service.setup("receipt vault password");
    await service.upsertProvider(account);
    const item: LoginItem = {
      id: "receipt-item",
      kind: "login",
      title: "Receipt",
      username: "alice",
      password: secret,
      uris: [],
      customFields: [],
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: [{ providerId: account.id }]
    };
    await service.upsertItem(item);
    await service.prepareProviderMutationReceipts([{
      version: 1,
      providerId: account.id,
      mutationId: "receipt-mutation",
      itemId: item.id,
      operation: "create",
      stage: "prepared",
      intentFingerprint: "a".repeat(64),
      attemptCount: 0,
      createdAt: REVISION,
      updatedAt: REVISION
    }]);
    expect(JSON.stringify(storage.envelope)).not.toContain(secret);
    await service.lock();
    await expect(service.unlock("receipt vault password")).resolves.toMatchObject({});
    expect((await service.readState()).providerMutationReceipts).toHaveLength(1);
  });

  it("recovers a committed update after restart and does not send a second PUT", async () => {
    const storage = new MemoryVaultStorage();
    const service = new SecureVaultService(storage, new MemoryVaultSessionStore());
    const account = bitwardenAccount();
    await service.setup("durable update vault password");
    await service.upsertProvider(account);
    const original: LoginItem = {
      id: "durable-update-item",
      kind: "login",
      title: "Example",
      username: "alice",
      password: "before",
      uris: ["https://example.com"],
      uriRules: [{ uri: "https://example.com", matchType: "base-domain" }],
      customFields: [],
      bitwardenCustomFieldsVersion: 1,
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: [{ providerId: account.id, remoteId: "update-cipher", revision: REVISION }]
    };
    await service.upsertItem(original);
    // Adopt the initial provider baseline before creating the user edit.
    const baselineState = await service.readState();
    await service.applyProviderSync(account.id, [original], undefined, [], undefined, baselineState.items);
    await service.upsertItem({ ...original, password: "after" });

    let remote: Record<string, unknown> = await loginCipher("before", REVISION, "update-cipher");
    let putCount = 0;
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (String(input).includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: [remote] });
      if (init?.method === "PUT") {
        putCount += 1;
        remote = { ...(JSON.parse(String(init.body)) as Record<string, unknown>), Id: "update-cipher", RevisionDate: "2026-08-08T00:02:00.000Z", CreationDate: REVISION };
        return new Response("{lost-response", { status: 200, headers: { "Content-Type": "application/json" } });
      }
      throw new Error(`Unexpected ${init?.method} ${String(input)}`);
    };

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    expect((await service.readState()).providerMutationReceipts).toEqual([expect.objectContaining({ stage: "attempted", operation: "update" })]);
    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const final = await service.readState();
    expect(final.mutationQueue).toEqual([]);
    expect(final.providerMutationReceipts).toEqual([]);
    expect(final.items.find((item) => item.id === original.id)).toMatchObject({ password: "after" });
    expect(putCount).toBe(1);
  });

  it("recovers a lost recycle-bin response without sending another delete", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const account = bitwardenAccount();
    await service.setup("durable delete vault password");
    await service.upsertProvider(account);
    const original: LoginItem = {
      id: "durable-delete-item",
      kind: "login",
      title: "Delete me",
      username: "alice",
      password: "secret",
      uris: ["https://example.com"],
      uriRules: [{ uri: "https://example.com", matchType: "base-domain" }],
      customFields: [],
      bitwardenCustomFieldsVersion: 1,
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: [{ providerId: account.id, remoteId: "delete-cipher", revision: REVISION }]
    };
    await service.applyProviderSync(account.id, [original]);
    await service.deleteItem(original.id);

    let remote = await loginCipher("secret", REVISION, "delete-cipher");
    let deleteCount = 0;
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (String(input).includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: [remote] });
      if (String(input).endsWith("/delete") && init?.method === "PUT") {
        deleteCount += 1;
        remote = { ...remote, DeletedDate: "2026-08-08T00:03:00.000Z" };
        throw new DOMException("response lost", "AbortError");
      }
      throw new Error(`Unexpected ${init?.method} ${String(input)}`);
    };

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const afterLoss = await service.readState();
    expect(afterLoss.providerMutationReceipts).toEqual([expect.objectContaining({ stage: "attempted", operation: "delete" })]);
    expect(afterLoss.items.find((item) => item.id === original.id)?.deletedAt).toBeTruthy();
    const attemptsBeforeRestart = deleteCount;
    expect(attemptsBeforeRestart).toBeGreaterThan(0);

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const final = await service.readState();
    expect(final.providerMutationReceipts).toEqual([]);
    expect(final.mutationQueue).toEqual([]);
    expect(final.items.find((item) => item.id === original.id)).toMatchObject({ deletedAt: "2026-08-08T00:03:00.000Z" });
    expect(deleteCount).toBe(attemptsBeforeRestart);
  });

  it("restores a Cipher after a lost recycle-bin response without losing the local restore intent", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const account = bitwardenAccount();
    await service.setup("durable restore vault password");
    await service.upsertProvider(account);
    const original: LoginItem = {
      id: "durable-restore-item",
      kind: "login",
      title: "Restore me",
      username: "alice",
      password: "secret",
      uris: ["https://example.com"],
      uriRules: [{ uri: "https://example.com", matchType: "base-domain" }],
      customFields: [],
      bitwardenCustomFieldsVersion: 1,
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: [{ providerId: account.id, remoteId: "restore-cipher", revision: REVISION }]
    };
    await service.applyProviderSync(account.id, [original]);
    await service.deleteItem(original.id);

    let remote = await loginCipher("secret", REVISION, "restore-cipher");
    let deleteCount = 0;
    let restoreCount = 0;
    let updateCount = 0;
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: [remote] });
      if (url.endsWith("/delete") && init?.method === "PUT") {
        deleteCount += 1;
        remote = { ...remote, DeletedDate: "2026-08-08T00:03:00.000Z" };
        throw new DOMException("response lost", "AbortError");
      }
      if (url.endsWith("/details")) return json(remote);
      if (url.endsWith("/restore") && init?.method === "PUT") {
        restoreCount += 1;
        remote = { ...remote, DeletedDate: null };
        return json(remote);
      }
      if (init?.method === "PUT") {
        updateCount += 1;
        remote = { ...(JSON.parse(String(init.body)) as Record<string, unknown>), Id: "restore-cipher", RevisionDate: "2026-08-08T00:04:00.000Z", CreationDate: REVISION, DeletedDate: null };
        return json(remote);
      }
      throw new Error(`Unexpected ${init?.method} ${url}`);
    };

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const deleteAttemptsBeforeRestore = deleteCount;
    await service.restoreItem(original.id);
    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    expect((await service.readState()).mutationQueue).toEqual([expect.objectContaining({ itemId: original.id, operation: "update" })]);
    expect((await service.readState()).items.find((item) => item.id === original.id)?.deletedAt).toBeUndefined();

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const final = await service.readState();
    expect(final.items.find((item) => item.id === original.id)).toMatchObject({ password: "secret" });
    expect(final.items.find((item) => item.id === original.id)?.deletedAt).toBeUndefined();
    expect(final.mutationQueue).toEqual([]);
    expect(final.providerMutationReceipts).toEqual([]);
    expect(deleteCount).toBe(deleteAttemptsBeforeRestore);
    expect({ restoreCount, updateCount }).toEqual({ restoreCount: 1, updateCount: 1 });
  });

  it("recovers login and Passkey children committed by one Cipher update", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const account = bitwardenAccount();
    await service.setup("durable passkey vault password");
    await service.upsertProvider(account);
    const base = await loginCipher("before", REVISION, "passkey-cipher");
    let remote: Record<string, unknown> = {
      ...base,
      Login: {
        ...(base.Login as Record<string, unknown>),
        Fido2Credentials: [await fidoCredential("credential-1", 1)]
      }
    };
    let putCount = 0;
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (String(input).includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: [remote] });
      if (init?.method === "PUT") {
        putCount += 1;
        remote = { ...(JSON.parse(String(init.body)) as Record<string, unknown>), Id: "passkey-cipher", RevisionDate: "2026-08-08T00:04:00.000Z", CreationDate: REVISION };
        return new Response("{lost-response", { status: 200, headers: { "Content-Type": "application/json" } });
      }
      throw new Error(`Unexpected ${init?.method} ${String(input)}`);
    };
    const provider = new BitwardenProvider(fetcher);
    const imported = await provider.sync(account, { now: REVISION, localItems: [] });
    await service.applyProviderSync(account.id, imported.items, imported.accountPatch, imported.conflicts, imported.sourceRecords);
    const login = (await service.listItems()).find((item): item is LoginItem => item.kind === "login")!;
    const passkey = (await service.listItems()).find((item): item is PasskeyItem => item.kind === "passkey")!;
    await service.upsertItem({ ...login, password: "after" });
    const publicKey = createPublicKey(`-----BEGIN PRIVATE KEY-----\n${P256_PKCS8}\n-----END PRIVATE KEY-----`)
      .export({ type: 'spki', format: 'der' }).toString('base64');
    await service.upsertItem({ ...passkey, signCount: 2, publicKey, transports: ["internal"], useCount: 7 });

    await new BitwardenDurableSyncCoordinator(provider, service).synchronize(account);
    expect((await service.readState()).providerMutationReceipts).toHaveLength(2);
    await new BitwardenDurableSyncCoordinator(provider, service).synchronize(account);
    const final = await service.readState();
    expect(final.mutationQueue).toEqual([]);
    expect(final.providerMutationReceipts).toEqual([]);
    expect(final.items.find((item): item is LoginItem => item.kind === "login")?.password).toBe("after");
    expect(final.items.find((item): item is PasskeyItem => item.kind === "passkey")).toMatchObject({ signCount: 2, publicKey, useCount: 7 });
    expect(putCount).toBe(1);
  });

  it("recovers a native SSH update while retaining local-only Android metadata", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const account = bitwardenAccount();
    await service.setup("durable native ssh password");
    await service.upsertProvider(account);
    let remote: Record<string, unknown> = {
      Id: "durable-native-ssh",
      Type: 5,
      Name: await encryptBitwardenString("Native SSH", KEY),
      RevisionDate: REVISION,
      CreationDate: REVISION,
      SshKey: {
        PrivateKey: await encryptBitwardenString("private-old", KEY),
        PublicKey: await encryptBitwardenString("ssh-ed25519 AAAA old", KEY),
        KeyFingerprint: await encryptBitwardenString("SHA256:old", KEY),
        FutureNative: "preserve"
      }
    };
    let putCount = 0;
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (String(input).includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: [remote] });
      if (init?.method === "PUT") {
        putCount += 1;
        remote = { ...(JSON.parse(String(init.body)) as Record<string, unknown>), Id: "durable-native-ssh", RevisionDate: "2026-08-08T00:04:30.000Z", CreationDate: REVISION };
        return new Response("{lost-response", { status: 200, headers: { "Content-Type": "application/json" } });
      }
      throw new Error(`Unexpected ${init?.method} ${String(input)}`);
    };
    const provider = new BitwardenProvider(fetcher);
    const imported = await provider.sync(account, { now: REVISION, localItems: [] });
    await service.applyProviderSync(account.id, imported.items, imported.accountPatch, imported.conflicts, imported.sourceRecords);
    const item = (await service.listItems())[0] as LoginItem;
    const ssh = JSON.parse(item.sshKeyData || "{}") as Record<string, unknown>;
    await service.upsertItem({
      ...item,
      sshKeyData: JSON.stringify({
        ...ssh,
        publicKeyOpenSsh: "ssh-ed25519 AAAA updated",
        fingerprintSha256: "SHA256:updated",
        keySize: 256,
        comment: "local-only comment",
        futureAndroidField: { keep: true }
      })
    });

    await new BitwardenDurableSyncCoordinator(provider, service).synchronize(account);
    expect((await service.readState()).providerMutationReceipts).toEqual([expect.objectContaining({ stage: "attempted", operation: "update" })]);
    await new BitwardenDurableSyncCoordinator(provider, service).synchronize(account);
    const final = await service.readState();
    const finalItem = final.items[0] as LoginItem;
    expect(final.mutationQueue).toEqual([]);
    expect(final.providerMutationReceipts).toEqual([]);
    expect(finalItem.bitwardenSshKeyMode).toBe("native");
    expect(JSON.parse(finalItem.sshKeyData || "{}")).toMatchObject({
      publicKeyOpenSsh: "ssh-ed25519 AAAA updated",
      fingerprintSha256: "SHA256:updated",
      keySize: 256,
      comment: "local-only comment",
      futureAndroidField: { keep: true }
    });
    expect(putCount).toBe(1);
  });

  it("preserves an edit made while an acknowledged update response is in flight", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const account = bitwardenAccount();
    await service.setup("durable follow-up vault password");
    await service.upsertProvider(account);
    const original: LoginItem = {
      id: "durable-follow-up-item",
      kind: "login",
      title: "Follow up",
      username: "alice",
      password: "before",
      uris: ["https://example.com"],
      uriRules: [{ uri: "https://example.com", matchType: "base-domain" }],
      customFields: [],
      bitwardenCustomFieldsVersion: 1,
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: [{ providerId: account.id, remoteId: "follow-up-cipher", revision: REVISION }]
    };
    await service.applyProviderSync(account.id, [original]);
    await service.upsertItem({ ...original, password: "first write" });
    let remote = await loginCipher("before", REVISION, "follow-up-cipher");
    let putCount = 0;
    let injectedFollowUp = false;
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (String(input).includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: [remote] });
      if (init?.method === "PUT") {
        putCount += 1;
        const revision = putCount === 1 ? "2026-08-08T00:05:00.000Z" : "2026-08-08T00:06:00.000Z";
        remote = { ...(JSON.parse(String(init.body)) as Record<string, unknown>), Id: "follow-up-cipher", RevisionDate: revision, CreationDate: REVISION };
        if (!injectedFollowUp) {
          injectedFollowUp = true;
          const current = await service.getItem(original.id) as LoginItem;
          await service.upsertItem({ ...current, password: "follow-up write" });
        }
        return json(remote);
      }
      throw new Error(`Unexpected ${init?.method} ${String(input)}`);
    };

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const afterFirst = await service.readState();
    expect(afterFirst.providerConflicts).toEqual([]);
    expect(afterFirst.items.find((item) => item.id === original.id)).toMatchObject({ password: "follow-up write" });
    expect(afterFirst.mutationQueue).toEqual([expect.objectContaining({ operation: "update" })]);
    expect(afterFirst.providerMutationReceipts).toEqual([]);

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const final = await service.readState();
    expect(final.items.find((item) => item.id === original.id)).toMatchObject({ password: "follow-up write" });
    expect(final.mutationQueue).toEqual([]);
    expect(final.providerMutationReceipts).toEqual([]);
    expect(putCount).toBe(2);
  });

  it("refreshes an unattempted receipt when the queued intent changes", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const account = bitwardenAccount();
    await service.setup("prepared receipt refresh password");
    await service.upsertProvider(account);
    const created = await service.upsertItem({
      id: "prepared-refresh-item",
      kind: "login",
      title: "Prepared",
      username: "alice",
      password: "before",
      uris: [],
      customFields: [],
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: [{ providerId: account.id }]
    } as LoginItem) as LoginItem;
    const queued = (await service.readState()).mutationQueue[0];
    await service.prepareProviderMutationReceipts([{
      version: 1,
      providerId: account.id,
      mutationId: queued.id,
      itemId: created.id,
      operation: "create",
      stage: "prepared",
      intentFingerprint: await bitwardenMutationFingerprint(created),
      attemptCount: 0,
      createdAt: queued.createdAt,
      updatedAt: queued.createdAt
    }]);
    await service.upsertItem({ ...created, password: "after" });

    let remote: Record<string, unknown>[] = [];
    let postCount = 0;
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (String(input).includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: remote });
      if (init?.method === "POST") {
        postCount += 1;
        remote = [{ ...(JSON.parse(String(init.body)) as Record<string, unknown>), Id: "prepared-refresh-cipher", RevisionDate: "2026-08-08T00:07:00.000Z", CreationDate: REVISION }];
        return json(remote[0]);
      }
      throw new Error(`Unexpected ${init?.method} ${String(input)}`);
    };

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const final = await service.readState();
    expect(final.items.find((item) => item.id === created.id)).toMatchObject({ password: "after" });
    expect(final.mutationQueue).toEqual([]);
    expect(final.providerMutationReceipts).toEqual([]);
    expect(postCount).toBe(1);
  });

  it("queues legacy custom-field migration before allowing the remote write", async () => {
    const service = new SecureVaultService(new MemoryVaultStorage(), new MemoryVaultSessionStore());
    const account = bitwardenAccount();
    await service.setup("durable custom-field migration password");
    await service.upsertProvider(account);
    const remoteField = { Type: 0, Name: await encryptBitwardenString("Remote", KEY), Value: await encryptBitwardenString("remote", KEY) };
    let remote: Record<string, unknown> = { ...(await loginCipher("secret", REVISION, "migration-cipher")), Fields: [remoteField] };
    const cached: LoginItem = {
      id: "durable-migration-item",
      kind: "login",
      title: "Example",
      username: "alice",
      password: "secret",
      uris: ["https://example.com"],
      uriRules: [{ uri: "https://example.com", matchType: "base-domain" }],
      customFields: [
        { name: "Remote", value: "remote", protected: false },
        { name: "Local only", value: "local", protected: true }
      ],
      favorite: false,
      notes: "",
      createdAt: REVISION,
      updatedAt: REVISION,
      providerRefs: [{ providerId: account.id, remoteId: "migration-cipher", revision: REVISION }]
    };
    await service.applyProviderSync(account.id, [cached]);
    let putCount = 0;
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (String(input).includes("/sync")) return json({ Profile: { Id: "user" }, Ciphers: [remote] });
      if (init?.method === "PUT") {
        putCount += 1;
        remote = { ...(JSON.parse(String(init.body)) as Record<string, unknown>), Id: "migration-cipher", RevisionDate: "2026-08-08T00:08:00.000Z", CreationDate: REVISION };
        return json(remote);
      }
      throw new Error(`Unexpected ${init?.method} ${String(input)}`);
    };

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const queued = await service.readState();
    expect(putCount).toBe(0);
    expect(queued.items.find((item) => item.id === cached.id)).toMatchObject({ bitwardenCustomFieldsVersion: 1, customFields: cached.customFields });
    expect(queued.mutationQueue).toEqual([expect.objectContaining({ itemId: cached.id, operation: "update" })]);
    expect(queued.providerMutationReceipts).toEqual([]);

    await new BitwardenDurableSyncCoordinator(new BitwardenProvider(fetcher), service).synchronize(account);
    const final = await service.readState();
    expect(final.mutationQueue).toEqual([]);
    expect(final.providerMutationReceipts).toEqual([]);
    expect(putCount).toBe(1);
  });
});

function bitwardenAccount(): ProviderAccount {
  return {
    id: "bitwarden-durable-provider",
    kind: "bitwarden",
    name: "Bitwarden",
    enabled: true,
    isDefaultSaveTarget: false,
    config: {
      vaultUrl: "https://self.example.com",
      apiUrl: "https://self.example.com/api",
      identityUrl: "https://self.example.com/identity",
      email: "alice@example.com",
      deviceId: "device-1",
      accessToken: "access",
      refreshToken: "refresh",
      expiresAt: Date.now() + 3_600_000,
      kdf: { type: 0, iterations: 100_000 },
      vaultKeyEnc: bytesToBase64(KEY.encKey),
      vaultKeyMac: bytesToBase64(KEY.macKey)
    }
  };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

async function loginCipher(password: string, revisionDate: string, id: string): Promise<Record<string, unknown>> {
  return {
    Id: id,
    Type: 1,
    Name: await encryptBitwardenString("Example", KEY),
    Notes: null,
    Favorite: false,
    RevisionDate: revisionDate,
    CreationDate: REVISION,
    Login: {
      Username: await encryptBitwardenString("alice", KEY),
      Password: await encryptBitwardenString(password, KEY),
      Uris: [{ Uri: await encryptBitwardenString("https://example.com", KEY) }]
    }
  };
}

async function fidoCredential(credentialId: string, counter: number): Promise<Record<string, unknown>> {
  const enc = (value: string) => encryptBitwardenString(value, KEY);
  return {
    CredentialId: await enc(credentialId),
    KeyAlgorithm: await enc("ECDSA"),
    KeyValue: await enc(P256_PKCS8),
    RpId: await enc("example.com"),
    RpName: await enc("Example"),
    Counter: await enc(String(counter)),
    UserHandle: await enc("dXNlcg"),
    UserName: await enc("joy@example.com"),
    UserDisplayName: await enc("Joy"),
    Discoverable: await enc("true"),
    CreationDate: await enc(REVISION)
  };
}
