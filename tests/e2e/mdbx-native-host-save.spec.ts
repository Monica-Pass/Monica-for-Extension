import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

class Host {
  readonly child;
  private buffer = Buffer.alloc(0);
  private pending = new Map<string, (value: any) => void>();
  constructor(executable: string, root: string) {
    this.child = spawn(executable, [], { windowsHide: true, env: { ...process.env, LOCALAPPDATA: root, APPDATA: root }, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout.on('data', bytes => {
      this.buffer = Buffer.concat([this.buffer, bytes]);
      while (this.buffer.length >= 4 && this.buffer.length >= this.buffer.readUInt32LE(0) + 4) {
        const length = this.buffer.readUInt32LE(0), response = JSON.parse(this.buffer.subarray(4, length + 4).toString());
        this.buffer = this.buffer.subarray(length + 4);
        this.pending.get(response.requestId)?.(response); this.pending.delete(response.requestId);
      }
    });
    this.child.stderr.on('data', () => {});
  }
  async request(method: string, params: object) {
    const requestId = randomUUID(), bytes = Buffer.from(JSON.stringify({ protocol: 2, requestId, method, params }));
    const frame = Buffer.alloc(bytes.length + 4); frame.writeUInt32LE(bytes.length); bytes.copy(frame, 4);
    const response = new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(requestId); reject(new Error(`Host timeout: ${method}`)); }, 30_000);
      this.pending.set(requestId, value => { clearTimeout(timer); resolve(value); });
    });
    this.child.stdin.write(frame); return response;
  }
  async ok(method: string, params: object) {
    const response = await this.request(method, params); expect(response.ok, JSON.stringify(response.error)).toBe(true); return response.result;
  }
  async stop() {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    const closed = new Promise<void>(resolve => this.child.once('close', () => resolve()));
    this.child.kill(); await closed;
  }
}

test('two actual host processes fence racing intents and retain an unacknowledged commit across process death and retirement', async ({}, info) => {
  test.setTimeout(180_000);
  const executable = process.env.MONICA_E2E_NATIVE_HOST_EXECUTABLE;
  test.skip(!executable, 'Requires the source-built Native Host executable');
  const root = info.outputPath('host-profile'), imports = path.join(root, 'Monica Extension/MDBX2/imports');
  await mkdir(imports, { recursive: true });
  const file = randomUUID();
  await copyFile('native/mdbx2-host/vendor/mdbx/crates/mdbx-storage/test-data/mdbx1-release-1.0.mdbx', path.join(imports, `${file}.mdbx`));
  const first = new Host(executable!, root), hosts = [first];
  try {
    const opened = await first.ok('vault.open', { source: { kind: 'file', handle: file }, credential: { method: 'password', password: 'mdbx1-golden-password' } });
    const vaultHandle = opened.vaultHandle, collectionId = randomUUID();
    await first.ok('collection.create', { vaultHandle, collectionId, operationId: randomUUID(), title: 'Process fixture' });
    const second = new Host(executable!, root); hosts.push(second);
    const reopen = { source: { kind: 'vault', handle: vaultHandle }, credential: { method: 'password', password: 'mdbx1-golden-password' } };
    await second.ok('vault.open', reopen);
    const request = async (host: Host) => {
      const capability = await host.ok('object.localCapabilities', { vaultHandle });
      const writeRevision = await host.ok('vault.writeRevision', { vaultHandle });
      const id = randomUUID();
      return { vaultHandle, localEpoch: capability.localEpoch, writeRevision, operationScope: createHash('sha256').update(id).digest('hex'),
        mutations: [{ kind: 'upsert', logicalObjectId: `synthetic:${id}`, collectionId, objectTypeId: 'login', title: 'Process fixture', payloadJson: JSON.stringify({ monica_entry_id: `synthetic:${id}` }) }] };
    };
    const input = await request(first);
    const concurrent = await Promise.all([first.request('object.localBatch', input), second.request('object.localBatch', input)]);
    expect(concurrent.some(row => row.ok), JSON.stringify(concurrent)).toBe(true);
    for (const row of concurrent.filter(row => !row.ok)) expect(row.error.code).toBe('local-write-busy');
    const committed = await second.ok('object.localBatch', input);
    expect(committed.outcome).toBe('committed');
    await first.stop();
    const restarted = new Host(executable!, root); hosts.push(restarted); await restarted.ok('vault.open', reopen);
    const recovered = await restarted.ok('object.localBatch', input);
    expect(recovered.operationId).toBe(committed.operationId); expect(recovered.result.commitId).toBe(committed.result.commitId);
    const changed = structuredClone(input); changed.mutations[0].title = 'Different intent';
    expect((await restarted.request('object.localBatch', changed)).error.code).toBe('local-write-intent-mismatch');
    const delayed = await request(restarted);
    for (let i = 0; i < 64; i++) {
      const pending = await request(second), result = await second.ok('object.localBatch', pending);
      await second.ok('object.localAcknowledge', { vaultHandle, localEpoch: pending.localEpoch, scope: pending.operationScope, operationId: result.operationId });
    }
    const rotated = await second.ok('object.localCapabilities', { vaultHandle });
    expect(rotated.localEpoch).not.toBe(input.localEpoch);
    expect((await restarted.request('object.localBatch', delayed)).error.code).toBe('local-write-epoch-retired');
    const old = await restarted.ok('object.localBatch', input);
    expect(old.operationId).toBe(committed.operationId); expect(old.result.commitId).toBe(committed.result.commitId);
    const ack = { vaultHandle, localEpoch: input.localEpoch, scope: input.operationScope, operationId: old.operationId };
    await restarted.ok('object.localAcknowledge', ack); await restarted.stop();
    await second.ok('object.localAcknowledge', ack);
    await writeFile(info.outputPath('process-evidence.json'), JSON.stringify({ pids: hosts.map(host => host.child.pid), commitId: committed.result.commitId,
      sameOperationAfterRestart: true, competingRequests: concurrent.map(row => row.ok ? 'committed' : row.error.code), rotated: true, ackReplay: true }));
  } finally { for (const host of hosts) await host.stop(); }
});
