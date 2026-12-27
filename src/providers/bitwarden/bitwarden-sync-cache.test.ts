import { describe, expect, it } from "vitest";
import { BitwardenClient, type BitwardenSessionConfig } from "./bitwarden-client";
import { BitwardenSyncCache, ciphersOf } from "./bitwarden-sync-cache";

async function fixture(count = 40) {
  const session: BitwardenSessionConfig = {
    vaultUrl: "https://sync.example.test", apiUrl: "https://sync.example.test/api", identityUrl: "https://sync.example.test/identity",
    email: "user@example.test", deviceId: "test", accessToken: "first", refreshToken: "refresh", expiresAt: Date.now() + 3600000,
    kdf: { type: 0, iterations: 10000 }, vaultKeyEnc: "synthetic", vaultKeyMac: "synthetic"
  };
  const rows = Array.from({ length: count }, (_, i) => ({ id: "row-" + i, revisionDate: "2026-09-14T00:00:00.000Z" }));
  const controls = { clock: 0, delay: 0, active: 0, peak: 0, reads: 0, full: 0, refreshes: 0, revoked: false,
    malformed: "", missing: "", omit: "", onDetail: () => {} };
  const client = new BitwardenClient(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/connect/token")) {
      controls.refreshes++;
      return Response.json({ access_token: "second", refresh_token: "rotated", expires_in: 3600 });
    }
    if (path.endsWith("/revision-date")) return Response.json(7);
    if (path.endsWith("/sync")) {
      controls.full++;
      return Response.json({ Ciphers: rows.filter(row => row.id !== controls.missing && row.id !== controls.omit) });
    }
    const id = path.split("/").slice(-2)[0];
    controls.reads++;
    controls.peak = Math.max(controls.peak, ++controls.active);
    await Promise.resolve();
    if (--controls.active === 0) controls.clock += controls.delay;
    controls.onDetail();
    if (controls.revoked && new Headers(init?.headers).get("Authorization") !== "Bearer second") return Response.json({}, { status: 401 });
    if (id === controls.missing) return Response.json({}, { status: 404 });
    if (id === controls.malformed) return Response.json({ id: "wrong" });
    return Response.json(rows.find(row => row.id === id));
  });
  const cache = new BitwardenSyncCache(client, () => controls.clock);
  const initial = await cache.read("account", session, { type: "full" }, true);
  initial.commit(ciphersOf(initial.payload));
  const read = (n: number, signal?: AbortSignal) => cache.read("account", session,
    { type: "ciphers", ids: rows.slice(0, n).map(row => row.id) }, true, signal);
  return { session, controls, cache, read };
}

describe("bounded Bitwarden detail reads", () => {
  it("drops the parsed baseline without accepting a partial delta or stale revision", async () => {
    const { cache, session, controls, read } = await fixture();
    const first = await read(1);
    first.decoded.set("row-0", { fingerprint: "verified", items: [] });
    first.commit(ciphersOf(first.payload));
    cache.discardDeltaBaselines();
    const result = await read(1);
    expect(controls.full).toBe(2);
    expect(controls.reads).toBe(1);
    expect(result.decoded.get("row-0")?.fingerprint).toBe("verified");
    result.commit(ciphersOf(result.payload));
    cache.discardDeltaBaselines();
    expect((await cache.read("account", session, { type: "check-remote" }, true)).unchanged).toBe(false);
    expect(controls.full).toBe(3);
    cache.clear();
    expect((await read(1)).decoded.size).toBe(0);
  });

  it.each(["expired", "revoked"])("shares a single %s token refresh across a wave and keeps the rotated session", async mode => {
    const { session, controls, read } = await fixture();
    if (mode === "expired") session.expiresAt = 0;
    else controls.revoked = true;
    const result = await read(9);
    expect(controls.peak).toBe(4);
    expect(controls.refreshes).toBe(1);
    expect(controls.full).toBe(1);
    expect(result.session).toMatchObject({ accessToken: "second", refreshToken: "rotated" });
    expect(ciphersOf(result.payload)).toHaveLength(40);
  });

  it("switches slow batches to a full read but requires a separate 404 for each deletion", async () => {
    const { controls, read } = await fixture(100);
    controls.delay = 45;
    controls.missing = "row-8";
    const result = await read(32);
    expect(controls.full).toBe(2);
    expect(controls.reads).toBe(5);
    expect([...result.deletedIds]).toEqual(["row-8"]);
  });

  it("rejects an incomplete full read when a missing Cipher still exists", async () => {
    const { controls, read } = await fixture(100);
    controls.delay = 45;
    controls.omit = "row-10";
    await expect(read(32)).rejects.toThrow(/同步响应不完整/);
    expect(controls.reads).toBe(5);
    expect(ciphersOf((await read(1)).payload)).toHaveLength(100);
  });

  it("keeps fast updates incremental and never publishes a partial failed wave", async () => {
    const { controls, read } = await fixture(100);
    controls.malformed = "row-2";
    await expect(read(32)).rejects.toThrow();
    expect(controls.active).toBe(0);
    expect(controls.reads).toBe(4);
    controls.malformed = "";
    const next = await read(32);
    expect(controls.full).toBe(1);
    expect(ciphersOf(next.payload)).toHaveLength(100);
  });

  it("rejects cancellation and ignores a stale commit after locking", async () => {
    const { controls, cache, read } = await fixture();
    const abort = new AbortController();
    controls.onDetail = () => abort.abort();
    await expect(read(8, abort.signal)).rejects.toThrow();
    controls.onDetail = () => {};
    const delayed = await read(1);
    cache.clear();
    delayed.commit(ciphersOf(delayed.payload));
    await read(1);
    expect(controls.full).toBe(2);
  });
});
