import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

class RecoveryHost {
  readonly child;
  private buffer = Buffer.alloc(0);
  private pending = new Map<string, { resolve: (value: any) => void; reject: (reason: Error) => void }>();
  constructor(executable: string, root: string) {
    this.child = spawn(executable, [], { windowsHide: true, env: { ...process.env, LOCALAPPDATA: root, APPDATA: root }, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout.on('data', bytes => {
      this.buffer = Buffer.concat([this.buffer, bytes]);
      while (this.buffer.length >= 4 && this.buffer.length >= this.buffer.readUInt32LE(0) + 4) {
        const length = this.buffer.readUInt32LE(0), value = JSON.parse(this.buffer.subarray(4, length + 4).toString());
        this.buffer = this.buffer.subarray(length + 4); this.pending.get(value.requestId)?.resolve(value); this.pending.delete(value.requestId);
      }
    });
    this.child.stderr.on('data', () => {});
    this.child.once('close', () => { for (const request of this.pending.values()) request.reject(new Error('Synthetic host terminated before reply')); this.pending.clear(); });
  }
  request(method: string, params: object): Promise<any> {
    const requestId = randomUUID(), bytes = Buffer.from(JSON.stringify({ protocol: 2, requestId, method, params }));
    const frame = Buffer.alloc(bytes.length + 4); frame.writeUInt32LE(bytes.length); bytes.copy(frame, 4);
    const result = new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(requestId); reject(new Error(`Timeout: ${method}`)); }, 20_000);
      this.pending.set(requestId, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    });
    this.child.stdin.write(frame); return result;
  }
  async ok(method: string, params: object) { const value = await this.request(method, params); expect(value.ok, JSON.stringify(value.error)).toBe(true); return value.result; }
  async kill() {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    const closed = new Promise<void>(resolve => this.child.once('close', () => resolve())); this.child.kill(); await closed;
  }
}

const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
async function inventory(root: string, shm: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  async function visit(directory: string) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(file);
      else if (entry.name === '.owner.lock') result[file] = 'locked owner sentinel';
      else { const bytes = await readFile(file); result[file] = file === shm ? `sqlite-coordination:${bytes.length}` : digest(bytes); }
    }
  }
  await visit(root); return result;
}

test('actual commit-before-reply kill, read-only recovery, stop races and old binary rejection', async ({}, info) => {
  test.setTimeout(180_000);
  const normal = process.env.MONICA_E2E_NATIVE_HOST_EXECUTABLE, hooks = process.env.MONICA_RECOVERY_TEST_HOST, old = process.env.MONICA_RECOVERY_OLD_HOST;
  test.skip(!normal || !hooks || !old, 'Requires normal, explicit recovery-test-hooks, and original baseline Host binaries');
  const root = info.outputPath('host-profile'), nativeRoot = path.join(root, 'Monica Extension/MDBX2'), imports = path.join(nativeRoot, 'imports');
  await mkdir(imports, { recursive: true }); const file = randomUUID();
  await copyFile('native/mdbx2-host/vendor/mdbx/crates/mdbx-storage/test-data/mdbx1-release-1.0.mdbx', path.join(imports, `${file}.mdbx`));
  const hosts: RecoveryHost[] = [];
  const launch = (exe: string) => { const host = new RecoveryHost(exe, root); hosts.push(host); return host; };
  const evidence: Record<string, unknown> = {};
  try {
    const first = launch(hooks!);
    const opened = await first.ok('vault.open', { source: { kind: 'file', handle: file }, credential: { method: 'password', password: 'mdbx1-golden-password' } });
    const vaultHandle = opened.vaultHandle, collectionId = randomUUID();
    const reopen = { source: { kind: 'vault', handle: vaultHandle }, credential: { method: 'password', password: 'mdbx1-golden-password' } };
    await first.ok('collection.create', { vaultHandle, collectionId, operationId: randomUUID(), title: 'Recovery fixture' });
    const input = async (host: RecoveryHost) => {
      const cap = await host.ok('object.localCapabilities', { vaultHandle }), revision = await host.ok('vault.writeRevision', { vaultHandle }), id = randomUUID();
      return { vaultHandle, localEpoch: cap.localEpoch, operationScope: digest(id), writeRevision: revision,
        mutations: [{ kind: 'upsert', logicalObjectId: `synthetic:${id}`, collectionId, objectTypeId: 'login', title: 'Synthetic recovery', payloadJson: JSON.stringify({ monica_entry_id: `synthetic:${id}` }) }] };
    };
    const pause = async (stage: string, request: Awaited<ReturnType<typeof input>>) => {
      await writeFile(path.join(nativeRoot, `test-local-write-${stage}.pause`), request.operationScope);
      return async () => { await expect.poll(() => readFile(path.join(nativeRoot, `test-local-write-${stage}.reached`), 'utf8').catch(() => ''), { timeout: 15_000 }).toBe(request.operationScope); };
    };
    const release = (stage: string) => writeFile(path.join(nativeRoot, `test-local-write-${stage}.pause`), 'released');
    const committedInput = await input(first), reached = await pause('committed', committedInput);
    let reply = false; const interrupted = first.request('object.localBatch', committedInput).then(() => { reply = true; }, () => {});
    await reached(); expect(reply).toBe(false); await first.kill(); await interrupted;
    const reader = launch(normal!); await reader.ok('vault.open', reopen);
    const shm = path.join(nativeRoot, 'vaults', vaultHandle, 'vault.mdbx-shm');
    const before = await inventory(nativeRoot, shm), oldShm = await readFile(shm);
    const recovered = await reader.ok('object.localQuery', committedInput);
    expect(recovered.outcome).toBe('committed'); expect(await inventory(nativeRoot, shm)).toEqual(before);
    const newShm = await readFile(shm), differences = [...oldShm.keys()].filter(index => oldShm[index] !== newShm[index]);
    evidence.queryShm = { path: shm, bytes: oldShm.length, changedOffsets: differences.slice(0, 128), totalChangedBytes: differences.length, before: digest(oldShm), after: digest(newShm) };
    expect(await reader.ok('object.localStop', committedInput)).toEqual(recovered);
    await reader.ok('object.localAcknowledge', { vaultHandle, localEpoch: committedInput.localEpoch, scope: committedInput.operationScope, operationId: recovered.operationId });
    expect((await reader.ok('object.localQuery', committedInput)).operationId).toBe(recovered.operationId);
    evidence.commitKill = { interruptedPid: first.child.pid, recoveredPid: reader.child.pid, operationId: recovered.operationId, commitId: recovered.result.commitId, replyBeforeKill: reply };

    // Stop reaches durable rejected before its reply. A fresh normal Host and
    // the previous release must both preserve that decision after process loss.
    const preparer = launch(hooks!); await preparer.ok('vault.open', reopen);
    const stopInput = await input(reader), preparedForStop = await pause('prepared', stopInput);
    const pendingPrepare = preparer.request('object.localBatch', stopInput).catch(() => undefined);
    await preparedForStop(); await preparer.kill(); await pendingPrepare; await release('prepared');
    const stopper = launch(hooks!); await stopper.ok('vault.open', reopen);
    const stopReached = await pause('stopped', stopInput);
    const stopRevision = await reader.ok('vault.writeRevision', { vaultHandle });
    let stopReplied = false;
    const interruptedStop = stopper.request('object.localStop', stopInput).then(() => { stopReplied = true; }, () => {});
    await stopReached(); expect(stopReplied).toBe(false); await stopper.kill(); await interruptedStop;
    const stopReader = launch(normal!); await stopReader.ok('vault.open', reopen);
    const stopped = await stopReader.ok('object.localQuery', stopInput);
    expect(stopped.outcome).toBe('rejected');
    expect(await stopReader.ok('object.localStop', stopInput)).toEqual(stopped);
    const stopBaseline = launch(old!); await stopBaseline.ok('vault.open', reopen);
    expect(await stopBaseline.ok('object.localBatch', stopInput)).toEqual(stopped);
    expect(await reader.ok('vault.writeRevision', { vaultHandle })).toEqual(stopRevision);
    evidence.stopKill = { interruptedPid: stopper.child.pid, recoveredPid: stopReader.child.pid, oldPid: stopBaseline.child.pid, operationId: stopped.operationId, replyBeforeKill: stopReplied, unchangedAfterOldReplay: true };
    await stopReader.kill(); await stopBaseline.kill();

    for (const winner of ['stop', 'execute'] as const) {
      const writer = launch(hooks!); await writer.ok('vault.open', reopen);
      const request = await input(reader), prepared = await pause('prepared', request);
      const preparing = writer.request('object.localBatch', request).catch(() => undefined);
      await prepared(); await writer.kill(); await preparing; await release('prepared');
      const blocker = launch(hooks!); await blocker.ok('vault.open', reopen);
      const stage = winner === 'stop' ? 'stop-gate' : 'execute-gate', gateReached = await pause(stage, request);
      const winningMethod = winner === 'stop' ? 'object.localStop' : 'object.localBatch';
      const winning = blocker.ok(winningMethod, request); await gateReached();
      expect((await reader.request(winner === 'stop' ? 'object.localBatch' : 'object.localStop', request)).error.code).toBe('local-write-busy');
      await release(stage); const terminal = await winning;
      expect(terminal.outcome).toBe(winner === 'stop' ? 'rejected' : 'committed');
      const baseline = launch(old!); await baseline.ok('vault.open', reopen);
      const revision = await reader.ok('vault.writeRevision', { vaultHandle });
      expect(await baseline.ok('object.localBatch', request)).toMatchObject({ operationId: terminal.operationId, outcome: terminal.outcome });
      expect(await reader.ok('vault.writeRevision', { vaultHandle })).toEqual(revision);
      expect((await baseline.request('object.localQuery', request)).ok).toBe(false);
      evidence[winner] = { blockerPid: blocker.child.pid, competitorPid: reader.child.pid, oldPid: baseline.child.pid, outcome: terminal.outcome, unchangedAfterOldReplay: true };
      await baseline.kill(); await blocker.kill();
    }
    await writeFile(info.outputPath('native-recovery.json'), JSON.stringify(evidence, null, 2));
  } finally { for (const host of hosts) await host.kill(); }
});
