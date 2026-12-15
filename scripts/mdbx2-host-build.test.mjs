import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { releaseExecutable, verifyRelease, hostSourceInventory, hash, receiptPath, probeRecoveryHost, verifyHostIdentity } from './mdbx2-host-build.mjs';

test('Windows helper packages require the current executable version and MDBX3 engine', async () => {
  const hello = {
    hostName: 'com.monica_pass.mdbx2', protocolVersion: 2, hostVersion: '0.1.7',
    mdbxFormatVersion: 'MDBX-3', mdbxCoreRevision: '7a2f2eb979ab385fb61a5b2b98fcf0d8e9c6c28a'
  };
  await verifyHostIdentity(hello);
  await assert.rejects(verifyHostIdentity({ ...hello, hostVersion: '0.1.6' }), /packaged version/);
  await assert.rejects(verifyHostIdentity({ ...hello, mdbxFormatVersion: 'MDBX-2' }), /pinned MDBX3/);
  await assert.rejects(verifyHostIdentity({ ...hello, mdbxCoreRevision: '0'.repeat(40) }), /pinned MDBX3/);
});

test('release selection honors explicit executable and the shared Cargo target', () => {
  assert.equal(releaseExecutable({ CARGO_TARGET_DIR: 'shared-target' }), resolve('shared-target/release/monica-mdbx2-host.exe'));
  assert.equal(releaseExecutable({ CARGO_TARGET_DIR: 'ignored', MONICA_WIFI_HOST_EXECUTABLE: 'selected.exe' }), resolve('selected.exe'));
});

test('packaging rejects unbound, replaced, stale and test-hook executables', async () => {
  const parent = process.env.MONICA_HOST_TEST_ROOT || tmpdir(); await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(resolve(parent, 'monica-host-gate-')), executable = resolve(directory, 'fixture.exe');
  const binary = Buffer.from('synthetic binary'), sources = await hostSourceInventory();
  await writeFile(executable, binary);
  await assert.rejects(verifyRelease(executable), /receipt missing/);
  const record = { schema: 1, profile: 'release', features: [], rust: '1.88.0', sha256: hash(binary), bytes: binary.length, sources };
  await writeFile(receiptPath(executable), JSON.stringify({ ...record, rust: '1.86.0' }));
  await assert.rejects(verifyRelease(executable), /does not match/);
  await writeFile(receiptPath(executable), JSON.stringify(record));
  assert.deepEqual((await verifyRelease(executable)).binary, binary);
  await writeFile(executable, 'replaced binary');
  await assert.rejects(verifyRelease(executable), /does not match/);
  await writeFile(executable, binary);
  await writeFile(receiptPath(executable), JSON.stringify({ ...record, sources: {} }));
  await assert.rejects(verifyRelease(executable), /stale/);
  const hooks = Buffer.from('synthetic test-local-write- hook'); await writeFile(executable, hooks);
  await writeFile(receiptPath(executable), JSON.stringify({ ...record, sha256: hash(hooks), bytes: hooks.length }));
  await assert.rejects(verifyRelease(executable), /does not match/);
});

test('the retained old executable cannot pass the recovery capability probe', { skip: !process.env.MONICA_OLD_WIFI_HOST }, async () => {
  const parent = process.env.MONICA_HOST_TEST_ROOT || tmpdir(); await mkdir(parent, { recursive: true });
  const probe = await mkdtemp(resolve(parent, 'monica-old-host-probe-'));
  await assert.rejects(probeRecoveryHost(process.env.MONICA_OLD_WIFI_HOST, probe), /object.localBatch did not fail with params-invalid/);
});
