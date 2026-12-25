import { sha256 } from "hash-wasm";
import { describe, expect, it, vi } from "vitest";
import { bytesToBase64 } from "../../security/encoding";
import {
  MDBX2_MAX_BINARY_CHUNK_BYTES,
  Mdbx2NativeHostError,
  type Mdbx2ExternalBlobReferencePage,
  type Mdbx2SyncSegmentPrepareResult,
  type Mdbx2SyncStateStatus,
  type Mdbx2TransferFinishResult
} from "./native-contract";
import { Mdbx2SyncCoordinator, type Mdbx2CloudRuntime } from "./mdbx2-sync-coordinator";
import type { Mdbx2RemoteClient } from "./mdbx2-remote-client";
import { mdbx2BlobPath, mdbx2BlobsRoot, mdbx2SegmentPath, mdbx2StreamsRoot } from "./mdbx2-sync-paths";

interface Entry {
  directory: boolean;
  bytes?: Uint8Array;
  version: number;
}

class MemoryRemote {
  readonly entries = new Map<string, Entry>([["", { directory: true, version: 1 }]]);
  readonly writes: string[] = [];

  addFile(path: string, bytes: Uint8Array): void {
    const components = path.split("/");
    for (let index = 1; index < components.length; index += 1) {
      const directory = components.slice(0, index).join("/");
      if (!this.entries.has(directory)) this.entries.set(directory, { directory: true, version: 1 });
    }
    this.entries.set(path, { directory: false, bytes: bytes.slice(), version: 1 });
  }

  readonly fetch: typeof fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    const method = (init.method || "GET").toUpperCase();
    const path = this.path(url.pathname);
    if (method === "PROPFIND") return this.propfind(path, new Headers(init.headers).get("depth") || "0");
    if (method === "MKCOL") {
      if (this.entries.has(path)) return new Response(null, { status: 405 });
      const parent = path.split("/").slice(0, -1).join("/");
      if (!this.entries.get(parent)?.directory) return new Response(null, { status: 409 });
      this.entries.set(path, { directory: true, version: 1 });
      return new Response(null, { status: 201 });
    }
    if (method === "GET") {
      const entry = this.entries.get(path);
      if (!entry?.bytes || entry.directory) return new Response(null, { status: 404 });
      return new Response(entry.bytes.slice(), { status: 200, headers: { "content-length": String(entry.bytes.length), etag: `"v${entry.version}"` } });
    }
    if (method === "PUT") {
      const existing = this.entries.get(path);
      const headers = new Headers(init.headers);
      if (headers.get("if-none-match") === "*" && existing) return new Response(null, { status: 412 });
      const parent = path.split("/").slice(0, -1).join("/");
      if (!this.entries.get(parent)?.directory) return new Response(null, { status: 409 });
      const bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
      this.entries.set(path, { directory: false, bytes, version: (existing?.version || 0) + 1 });
      this.writes.push(path);
      return new Response(null, { status: existing ? 204 : 201, headers: { etag: `"v${(existing?.version || 0) + 1}"` } });
    }
    return new Response(null, { status: 405 });
  };

  private propfind(path: string, depth: string): Response {
    const entry = this.entries.get(path);
    if (!entry) return new Response(null, { status: 404 });
    const paths = [path];
    if (depth === "1") {
      const prefix = path ? `${path}/` : "";
      for (const candidate of this.entries.keys()) {
        if (candidate !== path && candidate.startsWith(prefix) && !candidate.slice(prefix.length).includes("/")) paths.push(candidate);
      }
    }
    const xml = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${paths.map((candidate) => this.xml(candidate)).join("")}</d:multistatus>`;
    return new Response(xml, { status: 207 });
  }

  private xml(path: string): string {
    const entry = this.entries.get(path)!;
    const href = `/dav/${path.split("/").filter(Boolean).map(encodeURIComponent).join("/")}${entry.directory && path ? "/" : ""}`;
    return `<d:response><d:href>${href}</d:href><d:propstat><d:prop><d:resourcetype>${entry.directory ? "<d:collection/>" : ""}</d:resourcetype>${entry.directory ? "" : `<d:getcontentlength>${entry.bytes?.length || 0}</d:getcontentlength>`}<d:getetag>"v${entry.version}"</d:getetag></d:prop></d:propstat></d:response>`;
  }

  private path(pathname: string): string {
    if (pathname === "/dav" || pathname === "/dav/") return "";
    return pathname.slice("/dav/".length).replace(/\/$/, "").split("/").filter(Boolean).map(decodeURIComponent).join("/");
  }
}

const vaultHandle = "11111111-1111-4111-8111-111111111111";
const stateHandle = "22222222-2222-4222-8222-222222222222";
const fileHandle = "33333333-3333-4333-8333-333333333333";
const transferId = "44444444-4444-4444-8444-444444444444";
const credentials = { baseUrl: "https://vault.test/dav", username: "joyins", password: "secret", remotePath: "vaults/main.mdbx" };

function status(deviceId: string): Mdbx2SyncStateStatus {
  return {
    stateHandle,
    vaultHandle,
    vaultId: "vault-a",
    deviceId,
    initialized: true,
    hasLocalChanges: false,
    pendingBootstrap: false,
    pendingSegment: false,
    pendingRemoteAcknowledgement: false,
    remoteStreamCount: 0,
    blockedStreamCount: 0,
    blobTransferCount: 0,
    verifiedRemoteBlobCount: 0
  };
}

describe("MDBX2 history discovery", () => {
  const input = { ...credentials, vaultHandle, syncStateHandle: stateHandle };
  const root = mdbx2StreamsRoot(input.remotePath);
  const directory = (path: string) => ({ path, isDirectory: true });
  const devices = ["e", "d", "c", "b", "a"].map(id => directory(root + "/" + id));
  const bootstrap = { path: input.remotePath, isDirectory: false, sizeBytes: 1 };

  function fixture(list: Mdbx2RemoteClient["list"], stat: Mdbx2RemoteClient["stat"] = async () => bootstrap) {
    const remote = { list, stat, testConnection: vi.fn(), ensureDirectory: vi.fn(), download: vi.fn(), putImmutable: vi.fn() };
    const runtime = {
      syncStateStatus: async () => status("local"),
      prepareSyncSegment: async () => ({ hasSegment: false }),
      listSyncStreams: vi.fn(async () => []),
      blockSyncStream: vi.fn<Mdbx2CloudRuntime["blockSyncStream"]>(async (_vault, _state, _binding, { deviceId, generationId }) => ({
        deviceId, generationId, streamId: deviceId + "/" + generationId, nextSequence: 0
      }))
    };
    const coordinator = new Mdbx2SyncCoordinator(runtime as unknown as Mdbx2CloudRuntime, undefined, () => remote);
    return { coordinator, runtime };
  }

  it("shares four WebDAV reads across devices and generations and processes unsorted listings in stream order", async () => {
    let active = 0;
    const batches: number[] = [];
    const { coordinator, runtime } = fixture(async path => {
      if (path === root) return devices;
      if (!active) batches.push(0);
      batches[batches.length - 1]++;
      active++;
      await Promise.resolve();
      active--;
      if (!path.endsWith("/segments")) return [directory(path + "/g2"), directory(path + "/g1")];
      const [device, generation] = path.slice(root.length + 1).split("/");
      return [2, 1].map(sequence => ({
        path: mdbx2SegmentPath(input.remotePath, device, generation, sequence, "ab".repeat(32)), isDirectory: false
      }));
    });
    await coordinator.synchronize(input);
    expect(batches).toEqual([4, 4, 4, 1, 2]);
    expect(runtime.blockSyncStream.mock.calls.map(([, , , gap]) => [gap.deviceId, gap.generationId, gap.sequence]))
      .toEqual(["a", "b", "c", "d", "e"].flatMap(id => [[id, "g1", 1], [id, "g2", 1]]));
  });

  it.each(["failure", "cancellation"])("stops sibling requests and never starts another batch after %s", async scenario => {
    const controller = new AbortController();
    const reason = new Error(scenario);
    const signals: AbortSignal[] = [];
    const { coordinator, runtime } = fixture(async (path, signal) => {
      if (path === root) return devices;
      if (scenario === "cancellation" && !path.endsWith("/segments")) return [directory(path + "/generation")];
      signals.push(signal!);
      await Promise.resolve();
      if (path.startsWith(devices[0].path)) {
        if (scenario === "failure") throw reason;
        controller.abort(reason);
      }
      return [directory(path + "/generation")];
    });
    await expect(coordinator.synchronize(input, controller.signal)).rejects.toBe(reason);
    expect(signals).toHaveLength(4);
    expect(signals.every(signal => signal.aborted)).toBe(true);
    expect(runtime.listSyncStreams).not.toHaveBeenCalled();
  });

  it("rejects invalid generation components before reading segment folders", async () => {
    const list = vi.fn(async (path: string) => path === root ? devices : [directory(path + "/bad/nested")]);
    await expect(fixture(list).coordinator.synchronize(input)).rejects.toThrow("不安全字符");
    expect(list.mock.calls.map(([path]) => path)).toEqual([root, ...devices.slice(0, 4).map(device => device.path)]);
  });

  it("applies the 10,000 segment limit across listings before starting the next batch", async () => {
    const reads: string[] = [];
    const { coordinator, runtime } = fixture(async path => {
      if (path === root) return [devices[0]];
      if (path === devices[0].path) return [0, 1, 2, 3, 4].map(index => directory(path + "/g" + index));
      reads.push(path);
      const generation = path.split("/").slice(-2)[0];
      return Array.from({ length: 2501 }, (_, sequence) => ({
        path: mdbx2SegmentPath(input.remotePath, "e", generation, sequence, "ab".repeat(32)), isDirectory: false
      }));
    });
    await expect(coordinator.synchronize(input)).rejects.toThrow("单次同步上限 10000");
    expect(reads).toHaveLength(4);
    expect(runtime.listSyncStreams).not.toHaveBeenCalled();
  });

  it("keeps Graph directory checks serial and skips missing segment folders", async () => {
    const calls: string[] = [];
    const { coordinator } = fixture(async path => {
      calls.push("list " + path);
      if (path === root) return devices.slice(0, 2);
      return path.endsWith("/segments") ? [] : [directory(path + "/g")];
    }, async path => {
      if (path === input.remotePath) return bootstrap;
      calls.push("stat " + path);
      return path.endsWith("/e/g/segments") ? undefined : directory(path);
    });
    await coordinator.synchronize({ transport: "onedrive", driveId: "drive", remotePath: input.remotePath, vaultHandle, syncStateHandle: stateHandle });
    expect(calls).toEqual([
      "stat " + root, "list " + root,
      "list " + root + "/e", "stat " + root + "/e/g/segments",
      "list " + root + "/d", "stat " + root + "/d/g/segments", "list " + root + "/d/g/segments"
    ]);
  });
});

describe("MDBX2 Android-compatible WebDAV coordinator", () => {
  it("checks the bootstrap and lists streams once without descending into this device's own history", async () => {
    const remote = new MemoryRemote();
    remote.addFile(credentials.remotePath, new Uint8Array([1]));
    remote.addFile(mdbx2SegmentPath(credentials.remotePath, "local", "generation", 0, "ab".repeat(32)), new Uint8Array([2]));
    const fetcher = vi.fn(remote.fetch);
    const runtime = {
      syncStateStatus: async () => status("local"), listSyncStreams: async () => [],
      prepareSyncSegment: async () => ({ hasSegment: false })
    };
    const coordinator = new Mdbx2SyncCoordinator(runtime as unknown as Mdbx2CloudRuntime, fetcher);
    await coordinator.synchronize({ ...credentials, vaultHandle, syncStateHandle: stateHandle });
    expect(fetcher.mock.calls.map(([url, init]) => [init?.method, new URL(String(url)).pathname, new Headers(init?.headers).get("depth")]))
      .toEqual([["PROPFIND", "/dav/vaults/main.mdbx", "0"], ["PROPFIND", "/dav/vaults/main.mdbx.sync/streams", "1"]]);
  });

  it('retains the exact pending bootstrap state before reading or uploading it', async () => {
    const remote = new MemoryRemote(), bytes = new TextEncoder().encode('original-encrypted-bootstrap'), digest = await sha256(bytes);
    let saved: string | undefined, initialized = false;
    const runtime = {
      syncStateStatus: vi.fn(async () => ({ ...status('device-a'), initialized })),
      prepareSyncBootstrap: vi.fn(async (_vault: string, _binding: string, handle?: string) => {
        expect(handle).toBe(saved);
        return { stateHandle, vaultId: 'vault-a', deviceId: 'device-a', file: { fileHandle, purpose: 'sync-bootstrap', sizeBytes: bytes.length, sha256: digest } };
      }),
      readOutputFile: vi.fn(async () => {
        expect(saved).toBe(stateHandle);
        return { fileHandle, sizeBytes: bytes.length, sha256: digest, offset: 0, nextOffset: bytes.length, eof: true, dataBase64: bytesToBase64(bytes) };
      }),
      commitSyncBootstrap: vi.fn(async () => { initialized = true; return status('device-a'); })
    };
    const coordinator = new Mdbx2SyncCoordinator(runtime as unknown as Mdbx2CloudRuntime, remote.fetch);
    const retained = vi.fn(async (handle: string) => { expect(remote.writes).toEqual([]); saved = handle; });
    await coordinator.publishBootstrap({ ...credentials, vaultHandle }, undefined, retained);
    expect(remote.entries.get(credentials.remotePath)?.bytes).toEqual(bytes); expect(retained).toHaveBeenCalledOnce();
    // A lost result after commit reuses the authenticated committed state.
    await expect(coordinator.publishBootstrap({ ...credentials, vaultHandle, syncStateHandle: saved }, undefined, retained)).resolves.toMatchObject({ stateHandle, status: { initialized: true } });
    expect(runtime.prepareSyncBootstrap).toHaveBeenCalledOnce(); expect(runtime.commitSyncBootstrap).toHaveBeenCalledOnce();
    expect(remote.writes).toEqual([credentials.remotePath]);
  });

  it('stops before any external write when encrypted recovery state cannot be retained', async () => {
    const remote = new MemoryRemote();
    const runtime = { prepareSyncBootstrap: vi.fn(async () => ({ stateHandle })), readOutputFile: vi.fn(), commitSyncBootstrap: vi.fn() };
    const coordinator = new Mdbx2SyncCoordinator(runtime as unknown as Mdbx2CloudRuntime, remote.fetch);
    await expect(coordinator.publishBootstrap({ ...credentials, vaultHandle }, undefined, async () => { throw Error('vault locked or account changed'); })).rejects.toThrow('vault locked or account changed');
    expect(remote.writes).toEqual([]); expect(runtime.readOutputFile).not.toHaveBeenCalled(); expect(runtime.commitSyncBootstrap).not.toHaveBeenCalled();
  });

  it('recovers only the engine-authenticated pending segment when another stream sorts first', async () => {
    const remote = new MemoryRemote(), payloadSha = 'ef'.repeat(32), attempted: string[] = [];
    remote.addFile(credentials.remotePath, new TextEncoder().encode('bootstrap'));
    for (const device of ['aaa', 'zzz']) remote.addFile(mdbx2SegmentPath(credentials.remotePath, device, 'generation', 0, payloadSha), new TextEncoder().encode(device));
    // A gap in an unrelated stream must not permanently block that stream while
    // the engine is waiting for the already applied zzz segment.
    remote.addFile(mdbx2SegmentPath(credentials.remotePath, 'bbb', 'generation', 2, payloadSha), new TextEncoder().encode('bbb'));
    let inbound = new Uint8Array(), acknowledged = false;
    const runtime = {
      syncStateStatus: async () => ({ ...status('local'), pendingRemoteAcknowledgement: !acknowledged }),
      listSyncStreams: async () => [],
      prepareSyncSegment: vi.fn(async () => { expect(acknowledged).toBe(true); throw Error('after authenticated recovery'); }),
      blockSyncStream: vi.fn(),
      beginInboundTransferForVault: async () => { inbound = new Uint8Array(); return { transferId, nextOffset: 0, maxChunkBytes: MDBX2_MAX_BINARY_CHUNK_BYTES }; },
      sendInboundChunk: async (_id: string, _offset: number, bytes: Uint8Array) => { inbound = new Uint8Array(bytes); return { nextOffset: bytes.length, acceptedBytes: bytes.length }; },
      finishInboundTransfer: async () => ({ fileHandle, purpose: 'sync-segment', sizeBytes: inbound.length, sha256: await sha256(inbound) }),
      releaseFile: vi.fn(async () => true),
      inspectSyncSegment: async () => ({ vaultId: 'vault-a', sourceDeviceId: new TextDecoder().decode(inbound), transferId: 'generation', segmentIndex: 0, payloadSha256: payloadSha }),
      applySyncSegment: async (_vault: string, _state: string, _binding: string, _file: string, descriptor: { deviceId: string }) => {
        attempted.push(descriptor.deviceId);
        if (descriptor.deviceId !== 'zzz') throw new Mdbx2NativeHostError('sync-remote-acknowledgement-pending', 'Another segment awaits completion.');
        return { status: 'applied', appliedCommits: 0, skippedCommits: 1, conflictCount: 0, pendingAcknowledgement: true };
      },
      listExternalBlobs: async () => ({ items: [] }),
      acknowledgeSyncSegment: async () => { acknowledged = true; return { streamId: 'zzz/generation', deviceId: 'zzz', generationId: 'generation', nextSequence: 1, lastAppliedDigest: payloadSha }; }
    };
    await expect(new Mdbx2SyncCoordinator(runtime as unknown as Mdbx2CloudRuntime, remote.fetch)
      .synchronize({ ...credentials, vaultHandle, syncStateHandle: stateHandle })).rejects.toThrow('after authenticated recovery');
    expect(attempted).toEqual(['aaa', 'zzz']); expect(runtime.blockSyncStream).not.toHaveBeenCalled(); expect(runtime.releaseFile).toHaveBeenCalledOnce();
  });

  it('does not publish local changes when the pending remote descriptor is missing', async () => {
    const remote = new MemoryRemote(); remote.addFile(credentials.remotePath, new TextEncoder().encode('bootstrap'));
    const runtime = { syncStateStatus: async () => ({ ...status('local'), pendingRemoteAcknowledgement: true }),
      listSyncStreams: async () => [], prepareSyncSegment: vi.fn() };
    await expect(new Mdbx2SyncCoordinator(runtime as unknown as Mdbx2CloudRuntime, remote.fetch)
      .synchronize({ ...credentials, vaultHandle, syncStateHandle: stateHandle })).rejects.toMatchObject({ code: 'sync-remote-acknowledgement-pending' });
    expect(runtime.prepareSyncSegment).not.toHaveBeenCalled(); expect(remote.writes).toEqual([]);
  });

  it("publishes verified Blobs before the segment that can reference them", async () => {
    const remote = new MemoryRemote();
    remote.addFile(credentials.remotePath, new TextEncoder().encode("bootstrap"));
    const segmentBytes = new TextEncoder().encode("authenticated-segment");
    const segmentFileSha = await sha256(segmentBytes);
    const payloadSha = "ab".repeat(32);
    const blobBytes = new TextEncoder().encode("encrypted-blob");
    const blobId = await sha256(blobBytes);
    let prepared = false;
    let blobVerified = false;
    const segment: Mdbx2SyncSegmentPrepareResult = {
      hasSegment: true,
      stateHandle,
      file: { fileHandle, purpose: "sync-segment", sizeBytes: segmentBytes.length, sha256: segmentFileSha },
      vaultId: "vault-a",
      sourceDeviceId: "device-a",
      transferId: "generation-a",
      segmentIndex: 0,
      isLast: true,
      commitCount: 1,
      deltaCount: 1,
      payloadSha256: payloadSha
    };
    const runtime = {
      syncStateStatus: async () => status("device-a"),
      prepareSyncSegment: async () => prepared ? { hasSegment: false, stateHandle } : segment,
      listExternalBlobs: async (): Promise<Mdbx2ExternalBlobReferencePage> => ({
        rawReferenceCount: 1,
        uniqueReferenceCount: 1,
        items: [{ blobId, totalSize: blobBytes.length, state: "available", remoteVerified: blobVerified }]
      }),
      readExternalBlob: async (_vault: string, _state: string, _binding: string, _id: string, totalSize: number, offset: number) => {
        const bytes = blobBytes.slice(offset);
        return { blobId, totalSize, offset, dataBase64: bytesToBase64(bytes), nextOffset: totalSize, isLast: true };
      },
      markRemoteBlobVerified: async () => { blobVerified = true; },
      readOutputFile: async (_vault: string, _state: string, _binding: string, _file: string, offset: number) => ({
        ...segment.file,
        offset,
        dataBase64: bytesToBase64(segmentBytes.slice(offset)),
        nextOffset: segmentBytes.length,
        eof: true
      }),
      commitSyncSegment: async () => { prepared = true; return { committed: true as const, hasMore: false }; },
      listSyncStreams: async () => [],
      beginInboundTransfer: async () => { throw new Error("unexpected download"); },
      sendInboundChunk: async () => { throw new Error("unexpected download"); },
      finishInboundTransfer: async () => { throw new Error("unexpected download"); },
      abortInboundTransfer: async () => false,
      releaseFile: async () => false,
      registerSyncState: async () => status("device-a"),
      prepareSyncBootstrap: async () => { throw new Error("unused"); },
      commitSyncBootstrap: async () => status("device-a"),
      blockSyncStream: async () => { throw new Error("unused"); },
      inspectSyncSegment: async () => { throw new Error("unused"); },
      applySyncSegment: async () => { throw new Error("unused"); },
      acknowledgeSyncSegment: async () => { throw new Error("unused"); },
      beginExternalBlobReceive: async () => { throw new Error("unused"); },
      writeExternalBlobReceiveChunk: async () => { throw new Error("unused"); },
      abortExternalBlobReceive: async () => { throw new Error("unused"); }
    } satisfies Mdbx2CloudRuntime;
    const coordinator = new Mdbx2SyncCoordinator(runtime, remote.fetch);
    await expect(coordinator.status({ ...credentials, vaultHandle, syncStateHandle: stateHandle })).resolves.toMatchObject({
      initialized: true,
      deviceId: "device-a"
    });
    const report = await coordinator.synchronize({ ...credentials, vaultHandle, syncStateHandle: stateHandle });
    const blobPath = mdbx2BlobPath(credentials.remotePath, blobId);
    const segmentPath = mdbx2SegmentPath(credentials.remotePath, "device-a", "generation-a", 0, payloadSha);
    expect(report).toMatchObject({ uploadedBlobs: 1, uploadedSegments: 1 });
    expect(remote.writes.indexOf(blobPath)).toBeGreaterThanOrEqual(0);
    expect(remote.writes.indexOf(segmentPath)).toBeGreaterThan(remote.writes.indexOf(blobPath));
  });

  it.each(['fresh', 'resume', 'write', 'finalize', 'network', 'reply', 'digest', 'abort-failure'] as const)("downloads and authenticates before acknowledgement, scenario=%s", async (scenario) => {
    const recovering = scenario !== 'fresh';
    let faultActive = !['fresh', 'resume'].includes(scenario);
    const remote = new MemoryRemote();
    remote.addFile(credentials.remotePath, new TextEncoder().encode("bootstrap"));
    const segmentBytes = new TextEncoder().encode("android-segment");
    const segmentFileSha = await sha256(segmentBytes);
    const payloadSha = "cd".repeat(32);
    const segmentPath = mdbx2SegmentPath(credentials.remotePath, "device-a", "generation-a", 0, payloadSha);
    remote.addFile(segmentPath, segmentBytes);
    const blobBytes = new Uint8Array(MDBX2_MAX_BINARY_CHUNK_BYTES + 31).fill(31);
    const blobId = await sha256(blobBytes);
    remote.addFile(mdbx2BlobPath(credentials.remotePath, blobId), blobBytes);
    let inbound = new Uint8Array();
    let applied = false;
    let acknowledged = false;
    let receivedBlob = new Uint8Array();
    let blobComplete = false;
    const abortExternalBlobReceive = vi.fn(async (vault: string, state: string, binding: string, blob: string) => {
      expect([vault, state, blob]).toEqual([vaultHandle, stateHandle, blobId]); expect(binding).toMatch(/^[a-f0-9]{64}$/);
      expect(acknowledged).toBe(false);
      if (scenario === 'abort-failure' && faultActive) throw new Error('cleanup storage unavailable');
      receivedBlob = new Uint8Array(); blobComplete = false;
      return true;
    });
    const runtime = {
      syncStateStatus: async () => ({ ...status("device-b"), blockedStreamCount: 0, pendingRemoteAcknowledgement: (recovering || applied) && !acknowledged }),
      prepareSyncSegment: async () => { expect(recovering && !acknowledged).toBe(false); return { hasSegment: false as const, stateHandle }; },
      listSyncStreams: async () => acknowledged ? [{ streamId: 'device-a/generation-a', deviceId: 'device-a', generationId: 'generation-a', nextSequence: 1, lastAppliedDigest: payloadSha }] : [],
      beginInboundTransfer: async () => { throw new Error("owner-less download must not run"); },
      beginInboundTransferForVault: async (owner: string, sizeBytes: number) => {
        expect(owner).toBe(vaultHandle); expect(sizeBytes).toBe(segmentBytes.length);
        inbound = new Uint8Array();
        return { transferId, nextOffset: 0, maxChunkBytes: MDBX2_MAX_BINARY_CHUNK_BYTES };
      },
      sendInboundChunk: async (_id: string, offset: number, bytes: Uint8Array) => {
        expect(offset).toBe(inbound.length);
        const next = new Uint8Array(inbound.length + bytes.length);
        next.set(inbound);
        next.set(bytes, inbound.length);
        inbound = next;
        return { nextOffset: inbound.length, acceptedBytes: bytes.length, repeated: false };
      },
      finishInboundTransfer: async (): Promise<Mdbx2TransferFinishResult> => ({ fileHandle, purpose: "sync-segment", sizeBytes: inbound.length, sha256: await sha256(inbound) }),
      abortInboundTransfer: async () => false,
      releaseFile: async () => false,
      inspectSyncSegment: async () => ({
        file: { fileHandle, purpose: "sync-segment", sizeBytes: inbound.length, sha256: segmentFileSha },
        vaultId: "vault-a",
        sourceDeviceId: "device-a",
        transferId: "generation-a",
        segmentIndex: 0,
        isLast: true,
        commitCount: 1,
        deltaCount: 1,
        payloadSha256: payloadSha
      }),
      applySyncSegment: async () => {
        applied = true;
        return { status: "applied" as const, appliedCommits: 1, skippedCommits: 0, conflictCount: 0, missingParentCount: 0, pendingAcknowledgement: true };
      },
      listExternalBlobs: async (): Promise<Mdbx2ExternalBlobReferencePage> => ({
        rawReferenceCount: 1,
        uniqueReferenceCount: 1,
        items: [{ blobId, state: blobComplete ? "available" : "missing", totalSize: blobBytes.length, remoteVerified: blobComplete }]
      }),
      beginExternalBlobReceive: async () => ({ blobId, totalSize: blobBytes.length, nextOffset: receivedBlob.length, complete: blobComplete }),
      writeExternalBlobReceiveChunk: async (_vault: string, _state: string, _binding: string, _blob: string, totalSize: number, offset: number, bytes: Uint8Array, finalize: boolean) => {
        expect(applied).toBe(true);
        expect(acknowledged).toBe(false);
        if (offset < receivedBlob.length) {
          expect(offset + bytes.length).toBeLessThanOrEqual(receivedBlob.length);
          expect(bytes).toEqual(receivedBlob.slice(offset, offset + bytes.length));
        } else {
          expect(offset).toBe(receivedBlob.length);
          const next = new Uint8Array(receivedBlob.length + bytes.length);
          next.set(receivedBlob); next.set(bytes, receivedBlob.length); receivedBlob = next;
        }
        if (faultActive && scenario === 'reply') throw new Error('uncertain runtime reply');
        if (faultActive && finalize && ['write', 'finalize', 'abort-failure'].includes(scenario)) {
          throw new Mdbx2NativeHostError(scenario === 'finalize' ? 'sync-blob-finalize-failed' : 'sync-blob-write-failed', 'core rejected blob', false);
        }
        blobComplete = finalize;
        return { blobId, totalSize, nextOffset: receivedBlob.length, complete: finalize };
      },
      abortExternalBlobReceive,
      acknowledgeSyncSegment: async () => {
        expect(receivedBlob).toEqual(blobBytes);
        acknowledged = true;
        return { streamId: "device-a/generation-a", deviceId: "device-a", generationId: "generation-a", nextSequence: 1, lastAppliedDigest: payloadSha };
      },
      registerSyncState: async () => status("device-b"),
      prepareSyncBootstrap: async () => { throw new Error("unused"); },
      commitSyncBootstrap: async () => status("device-b"),
      readOutputFile: async () => { throw new Error("unused"); },
      commitSyncSegment: async () => ({ committed: true as const, hasMore: false }),
      blockSyncStream: async () => { throw new Error("unused"); },
      readExternalBlob: async () => { throw new Error("unused"); },
      markRemoteBlobVerified: async () => undefined
    } satisfies Mdbx2CloudRuntime;
    const fetcher: typeof fetch = async (input, init) => {
      const response = await remote.fetch(input, init);
      if (faultActive && (init?.method || 'GET') === 'GET' && String(input).includes('/blobs/')) {
        if (scenario === 'network') {
          let emitted = false;
          return new Response(new ReadableStream<Uint8Array>({ pull(controller) {
            if (emitted) controller.error(new TypeError('connection interrupted'));
            else { emitted = true; controller.enqueue(blobBytes.slice(0, MDBX2_MAX_BINARY_CHUNK_BYTES)); }
          } }), { headers: { 'content-length': String(blobBytes.length) } });
        }
        if (scenario === 'digest') {
          const corrupt = blobBytes.slice(); corrupt[corrupt.length - 1] ^= 1;
          return new Response(corrupt, { headers: { 'content-length': String(corrupt.length) } });
        }
      }
      return response;
    };
    const coordinator = new Mdbx2SyncCoordinator(runtime, fetcher);
    if (faultActive) {
      const failure = coordinator.synchronize({ ...credentials, vaultHandle, syncStateHandle: stateHandle });
      if (scenario === 'abort-failure') await expect(failure).rejects.toThrow('core rejected blob');
      else await expect(failure).rejects.toThrow();
      expect(acknowledged).toBe(false);
      expect((await runtime.syncStateStatus()).pendingRemoteAcknowledgement).toBe(true);
      if (['network', 'reply'].includes(scenario)) {
        expect(abortExternalBlobReceive).not.toHaveBeenCalled(); expect(receivedBlob.length).toBeGreaterThan(0);
      } else {
        expect(abortExternalBlobReceive).toHaveBeenCalledOnce();
        if (scenario !== 'abort-failure') expect(receivedBlob.length).toBe(0);
      }
      if (scenario === 'abort-failure') return;
      faultActive = false;
    }
    const report = await coordinator.synchronize({ ...credentials, vaultHandle, syncStateHandle: stateHandle });
    expect(report).toMatchObject({ downloadedSegments: 1, downloadedBlobs: 1, appliedCommits: 1, blockedStreams: 0 });
    expect(applied).toBe(true);
    expect(acknowledged).toBe(true);
  });
});

describe("MDBX2 OneDrive coordinator transport", () => {
  it("computes a OneDrive remote binding separate from WebDAV and runs the sync flow through the injected client", async () => {
    const onedriveCredentials = { transport: "onedrive" as const, driveId: "drive-1", remotePath: "vaults/main.mdbx" };
    const expectedBinding = await sha256(`onedrive\ndrive-1\nvaults/main.mdbx`);
    const legacyWebDavBinding = await sha256(`${credentials.baseUrl}\nvaults/main.mdbx`);
    expect(expectedBinding).not.toBe(legacyWebDavBinding);

    const bootstrapBytes = new TextEncoder().encode('onedrive-encrypted-bootstrap');
    const bootstrapDigest = await sha256(bootstrapBytes);
    const uploads: string[] = [];
    const streamsRoot = "vaults/main.mdbx.sync/streams";
    const remote = {
      testConnection: vi.fn(async () => undefined),
      stat: vi.fn(async (path: string) => {
        if (path === onedriveCredentials.remotePath) return { path, isDirectory: false, sizeBytes: bootstrapBytes.length, etag: '"v1"' };
        return undefined;
      }),
      list: vi.fn(async () => []),
      ensureDirectory: vi.fn(async () => undefined),
      download: vi.fn(async (path: string, _maximum: number, onChunk: (chunk: Uint8Array, offset: number) => Promise<void> | void) => {
        await onChunk(bootstrapBytes, 0);
        return { path, sizeBytes: bootstrapBytes.length, sha256: bootstrapDigest };
      }),
      putImmutable: vi.fn(async (path: string, body: Blob, expectedSha256: string) => {
        expect(expectedSha256).toBe(bootstrapDigest);
        uploads.push(path);
        return { path, isDirectory: false, sizeBytes: body.size };
      })
    };
    let registered: { vaultHandle: string; binding: string; stateHandle?: string } | undefined;
    const runtime = {
      syncStateStatus: vi.fn(async (_vault: string, _state: string, binding: string) => {
        expect(binding).toBe(expectedBinding);
        return { ...status('device-a'), initialized: Boolean(registered) };
      }),
      registerSyncState: vi.fn(async (vault: string, binding: string) => {
        registered = { vaultHandle: vault, binding };
        return { ...status('device-a'), initialized: true };
      }),
      prepareSyncBootstrap: vi.fn(async (_vault: string, binding: string) => {
        expect(binding).toBe(expectedBinding);
        return { stateHandle, vaultId: 'vault-a', deviceId: 'device-a', file: { fileHandle, purpose: 'sync-bootstrap' as const, sizeBytes: bootstrapBytes.length, sha256: bootstrapDigest } };
      }),
      readOutputFile: vi.fn(async () => ({ fileHandle, sizeBytes: bootstrapBytes.length, sha256: bootstrapDigest, offset: 0, nextOffset: bootstrapBytes.length, eof: true, dataBase64: bytesToBase64(bootstrapBytes) })),
      commitSyncBootstrap: vi.fn(async () => status('device-a')),
      prepareSyncSegment: vi.fn(async () => ({ hasSegment: false })),
      listSyncStreams: vi.fn(async () => [])
    };
    const factory = vi.fn((input: { transport?: string }) => {
      expect(input.transport).toBe("onedrive");
      return remote;
    });
    const coordinator = new Mdbx2SyncCoordinator(runtime as unknown as Mdbx2CloudRuntime, undefined, factory as never);

    const published = await coordinator.publishBootstrap({ ...onedriveCredentials, vaultHandle });
    expect(published.stateHandle).toBe(stateHandle);
    expect(uploads).toEqual([onedriveCredentials.remotePath]);
    expect(remote.ensureDirectory).toHaveBeenCalledWith(mdbx2StreamsRoot(onedriveCredentials.remotePath), undefined);
    expect(remote.ensureDirectory).toHaveBeenCalledWith(mdbx2BlobsRoot(onedriveCredentials.remotePath), undefined);
    expect(factory).toHaveBeenCalled();

    await coordinator.registerDownloadedBootstrap(vaultHandle, onedriveCredentials);
    expect(registered?.binding).toBe(expectedBinding);

    const report = await coordinator.synchronize({ ...onedriveCredentials, vaultHandle, syncStateHandle: stateHandle });
    expect(report).toMatchObject({ uploadedSegments: 0, downloadedSegments: 0, conflicts: 0, blockedStreams: 0 });
    expect(remote.stat).toHaveBeenCalledWith(streamsRoot, undefined);
  });

  it("downloads a draft OneDrive bootstrap through the injected client", async () => {
    const bytes = new TextEncoder().encode('draft-remote-bootstrap');
    const fileHandle = "55555555-5555-4555-8555-555555555555";
    const transferId = "66666666-6666-4666-8666-666666666666";
    const digest = await sha256(bytes);
    const remote = {
      testConnection: vi.fn(async () => undefined),
      stat: vi.fn(async () => ({ path: "vaults/main.mdbx", isDirectory: false, sizeBytes: bytes.length })),
      list: vi.fn(async () => []),
      ensureDirectory: vi.fn(async () => undefined),
      download: vi.fn(async (path: string, _maximum: number, onChunk: (chunk: Uint8Array, offset: number) => Promise<void> | void) => {
        await onChunk(bytes, 0);
        return { path, sizeBytes: bytes.length, sha256: digest };
      }),
      putImmutable: vi.fn(async () => { throw new Error("not used"); })
    };
    const runtime = {
      beginInboundTransfer: vi.fn(async () => ({ transferId, purpose: 'vault-bootstrap' as const, sizeBytes: bytes.length })),
      sendInboundChunk: vi.fn(async (_id: string, offset: number, chunk: Uint8Array) => ({ transferId, nextOffset: offset + chunk.length })),
      finishInboundTransfer: vi.fn(async () => ({ fileHandle, purpose: 'vault-bootstrap' as const, sizeBytes: bytes.length, sha256: digest })),
      abortInboundTransfer: vi.fn(async () => true),
      releaseFile: vi.fn(async () => true)
    };
    const coordinator = new Mdbx2SyncCoordinator(runtime as unknown as Mdbx2CloudRuntime, undefined, (() => remote) as never);
    const finished = await coordinator.downloadBootstrap({ transport: "onedrive", driveId: "drive-1", remotePath: "vaults/main.mdbx" });
    expect(finished).toMatchObject({ fileHandle, purpose: 'vault-bootstrap', sizeBytes: bytes.length, sha256: digest });
  });
});
