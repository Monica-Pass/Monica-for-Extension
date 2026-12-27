import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutomaticSyncScheduler, mdbx2AutomaticSyncEligible } from "./automatic-sync";
import type { BitwardenSyncHint } from "../providers/bitwarden/bitwarden-sync-cache";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(100_000); });
afterEach(() => vi.useRealTimers());

describe("MDBX local and cloud automatic-sync connection eligibility", () => {
  it("leaves a clean local vault idle but flushes local edits without requiring WebDAV state", () => {
    expect(mdbx2AutomaticSyncEligible({ vaultHandle: "open-local" })).toBe(false);
    expect(mdbx2AutomaticSyncEligible({ vaultHandle: "open-local", webDavBaseUrl: "" },true)).toBe(true);
    expect(mdbx2AutomaticSyncEligible({},true)).toBe(false);
  });
  it("admits a fully registered cloud vault but not partially configured cloud connections", () => {
    const full = { vaultHandle: "open-cloud", webDavBaseUrl: "https://example.invalid/dav", syncStateHandle: "registered", remotePath: "isolated" };
    expect(mdbx2AutomaticSyncEligible(full)).toBe(true);
    expect(mdbx2AutomaticSyncEligible({ ...full, syncStateHandle: undefined })).toBe(false);
    expect(mdbx2AutomaticSyncEligible({ ...full, remotePath: "" })).toBe(false);
  });
  it("never treats a missing handle as permission to reopen or unlock", () => {
    expect(mdbx2AutomaticSyncEligible({})).toBe(false);
    expect(mdbx2AutomaticSyncEligible({ vaultHandle: "", webDavBaseUrl: "https://example.invalid/dav", syncStateHandle: "registered", remotePath: "isolated" })).toBe(false);
  });
});

describe("automatic source synchronization", () => {
  it("expedites isolated pushes but keeps the first burst deadline and explicit delays", async () => {
    const execute = vi.fn(async () => undefined);
    const scheduler = new AutomaticSyncScheduler(execute);
    scheduler.configure([{ id: "bw", intervalMs: 60_000 }]);
    await vi.advanceTimersByTimeAsync(500);
    execute.mockClear();
    const push = (id: string, delay?: number) => scheduler.request("bw", { type: "ciphers", ids: [id] }, delay);
    push("single");
    await vi.advanceTimersByTimeAsync(80);
    expect(execute).toHaveBeenCalledExactlyOnceWith("bw", { type: "ciphers", ids: ["single"] });
    execute.mockClear();
    push("one");
    await vi.advanceTimersByTimeAsync(60);
    push("two");
    await vi.advanceTimersByTimeAsync(100);
    push("three");
    expect(execute).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(40);
    expect(execute).toHaveBeenCalledExactlyOnceWith("bw", { type: "ciphers", ids: ["one", "two", "three"] });
    push("explicit", 300);
    await vi.advanceTimersByTimeAsync(299);
    expect(execute).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it("coalesces a burst into one bounded Cipher delta", async () => {
    const execute = vi.fn(async () => undefined);
    const scheduler = new AutomaticSyncScheduler(execute);
    scheduler.configure([{ id: "bw", intervalMs: 60_000 }]);
    scheduler.request("bw", { type: "ciphers", ids: ["one"] });
    scheduler.request("bw", { type: "ciphers", ids: ["one", "two"] });
    scheduler.request("bw", { type: "check-remote" });
    await vi.advanceTimersByTimeAsync(200);
    expect(execute).toHaveBeenCalledExactlyOnceWith("bw", { type: "ciphers", ids: ["one", "two"] });
    scheduler.stop();
  });

  it("reconciles fully instead of retaining unbounded notifications", async () => {
    const execute = vi.fn(async () => undefined);
    const scheduler = new AutomaticSyncScheduler(execute);
    scheduler.configure([{ id: "bw", intervalMs: 60_000 }]);
    for (let i = 0; i < 200; i++) scheduler.request("bw", { type: "ciphers", ids: [`cipher-${i}`] });
    await vi.advanceTimersByTimeAsync(200);
    expect(execute).toHaveBeenCalledExactlyOnceWith("bw", { type: "full" });
    scheduler.stop();
  });

  it("runs at most two accounts and retains hints arriving during a run", async () => {
    const releases: Array<() => void> = [];
    const execute = vi.fn((_providerId: string, _hint: BitwardenSyncHint) => new Promise<void>(resolve => releases.push(resolve)));
    const scheduler = new AutomaticSyncScheduler(execute);
    scheduler.configure(["a", "b", "c"].map(id => ({ id, intervalMs: 60_000 })));
    await vi.advanceTimersByTimeAsync(500);
    expect(execute.mock.calls.map(args => args[0])).toEqual(["a", "b"]);
    scheduler.request("a", { type: "ciphers", ids: ["changed-during-read"] });
    releases.shift()!();
    await vi.advanceTimersByTimeAsync(200);
    expect(execute.mock.calls.map(args => args[0])).toEqual(["a", "b", "c"]);
    releases.shift()!();
    await vi.advanceTimersByTimeAsync(1);
    expect(execute.mock.calls[3]).toEqual(["a", { type: "ciphers", ids: ["changed-during-read"] }]);
    scheduler.stop();
    releases.forEach(release => release());
  });

  it("defers to the existing provider/Passkey lock without dropping the notification", async () => {
    const execute = vi.fn().mockResolvedValueOnce({ busy: true }).mockResolvedValue({});
    const scheduler = new AutomaticSyncScheduler(execute);
    scheduler.configure([{ id: "bw", intervalMs: 60_000 }]);
    scheduler.request("bw", { type: "ciphers", ids: ["locked-cipher"] });
    await vi.advanceTimersByTimeAsync(200);
    await vi.advanceTimersByTimeAsync(1000);
    expect(execute.mock.calls).toEqual([
      ["bw", { type: "ciphers", ids: ["locked-cipher"] }],
      ["bw", { type: "ciphers", ids: ["locked-cipher"] }]
    ]);
    scheduler.stop();
  });

  it("respects Retry-After even if focus and notifications keep arriving", async () => {
    const execute = vi.fn().mockRejectedValueOnce({ retryable: true, retryAfterMs: 30_000 }).mockResolvedValue({});
    const scheduler = new AutomaticSyncScheduler(execute, Date.now, () => 0);
    scheduler.configure([{ id: "bw", intervalMs: 60_000 }]);
    await vi.advanceTimersByTimeAsync(500);
    scheduler.wake();
    scheduler.reconnected("bw");
    scheduler.request("bw", { type: "ciphers", ids: ["next"] });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(execute).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(execute.mock.calls[1]).toEqual(["bw", { type: "full" }]);
    scheduler.stop();
  });

  it('continues a native MDBX merge once without spinning, then revokes queued work on lock', async () => {
    const execute = vi.fn().mockResolvedValue({ pendingMergeUpload: true });
    const scheduler = new AutomaticSyncScheduler(execute);
    scheduler.configure([{ id: 'mdbx', intervalMs: 60_000 }]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(execute.mock.calls).toEqual([['mdbx', { type: 'check-remote' }], ['mdbx', { type: 'full' }]]);
    scheduler.wake();
    await vi.advanceTimersByTimeAsync(200);
    scheduler.stop();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("continues a bounded mutation batch and cancels follow-up work on lock", async () => {
    const execute = vi.fn().mockResolvedValue({ morePending: true });
    const scheduler = new AutomaticSyncScheduler(execute);
    scheduler.configure([{ id: "bw", intervalMs: 60_000 }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(execute).toHaveBeenCalledTimes(2);
    scheduler.stop();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reconciles promptly after a connection returns without waiting out network backoff", async () => {
    const execute = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({});
    const scheduler = new AutomaticSyncScheduler(execute, Date.now, () => 0);
    scheduler.configure([{ id: "bw", intervalMs: 60_000 }]);
    await vi.advanceTimersByTimeAsync(500);
    scheduler.reconnected("bw");
    await vi.advanceTimersByTimeAsync(200);
    expect(execute.mock.calls).toEqual([["bw", { type: "check-remote" }], ["bw", { type: "full" }]]);
    scheduler.stop();
  });

  it("keeps a failing account from delaying healthy accounts", async () => {
    const execute = vi.fn(async (id: string) => { if (id === "broken") throw { retryable: false }; });
    const scheduler = new AutomaticSyncScheduler(execute, Date.now, () => 0);
    scheduler.configure([{ id: "broken", intervalMs: 15_000 }, { id: "healthy", intervalMs: 15_000 }]);
    await vi.advanceTimersByTimeAsync(30_500);
    expect(execute.mock.calls.filter(args => args[0] === "broken")).toHaveLength(1);
    expect(execute.mock.calls.filter(args => args[0] === "healthy")).toHaveLength(3);
    scheduler.stop();
  });

  it("removes a locked database immediately while other sources keep syncing", async () => {
    const execute = vi.fn(async () => undefined);
    const scheduler = new AutomaticSyncScheduler(execute);
    scheduler.configure([{ id: "locked", intervalMs: 15_000 }, { id: "open", intervalMs: 15_000 }]);
    scheduler.request("locked", { type: "ciphers", ids: ["pending"] });
    scheduler.remove("locked");
    await vi.advanceTimersByTimeAsync(15_500);
    expect(execute.mock.calls).toEqual([["open", { type: "check-remote" }], ["open", { type: "check-remote" }]]);
    scheduler.stop();
  });
});
