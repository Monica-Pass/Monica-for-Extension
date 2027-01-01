import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { requestWindowsHelloHost, expectHostSuccess, expectHostError } from './windows-hello-native-protocol.mjs';

export const hostRust = '1.88.0';
export const root = resolve(import.meta.dirname, '..');
export async function verifyHostIdentity(hello) {
  const [cargo, provenance] = await Promise.all([
    readFile(resolve(root, 'native/mdbx2-host/Cargo.toml'), 'utf8'),
    readFile(resolve(root, 'native/mdbx2-host/ENGINE-PROVENANCE.json'), 'utf8').then(JSON.parse)
  ]);
  const version = /^version\s*=\s*"(\d+\.\d+\.\d+)"/m.exec(cargo)?.[1];
  if (!version || hello.hostVersion !== version || hello.hostName !== 'com.monica_pass.mdbx2' || hello.protocolVersion !== 2)
    throw Error('Native Host identity differs from the packaged version.');
  if (hello.mdbxCoreRevision !== provenance.source.commit || hello.mdbxFormatVersion !== 'MDBX-3'
    || hello.mdbxFormatVersion !== provenance.runtime.writable_storage_format)
    throw Error('Native Host does not match the pinned MDBX3 engine.');
}
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function releaseExecutable(env = process.env) {
  return resolve(env.MONICA_WIFI_HOST_EXECUTABLE || resolve(env.CARGO_TARGET_DIR || 'native/mdbx2-host/target', 'release/monica-mdbx2-host.exe'));
}
export const receiptPath = executable => `${executable}.build.json`;
export async function hostSourceInventory() {
  const paths = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (['target', '.git', '.cargo-ok'].includes(entry.name)) continue;
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) paths.push(path);
      else throw Error('Host source inventory contains an unsupported node.');
    }
  }
  for (const directory of ['native/mdbx2-host/src', 'native/mdbx2-host/vendor']) await walk(resolve(root, directory));
  for (const file of ['Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'ENGINE-PROVENANCE.json', 'LAN-PROVENANCE.json']) paths.push(resolve(root, 'native/mdbx2-host', file));
  paths.push(resolve(root, 'scripts/build-mdbx2-host.mjs'), resolve(root, 'scripts/mdbx2-host-build.mjs'));
  const sources = {};
  for (const path of paths.sort()) sources[relative(root, path).replaceAll('\\', '/')] = hash(await readFile(path));
  return sources;
}
export async function verifyRelease(executable) {
  const binary = await readFile(executable);
  const record = JSON.parse(await readFile(receiptPath(executable), 'utf8').catch(() => { throw Error('Host build receipt missing. Run npm run build:mdbx2-host with the intended CARGO_TARGET_DIR.'); }));
  if (record.schema !== 1 || record.profile !== 'release' || record.features?.length !== 0 || record.rust !== hostRust
    || record.sha256 !== hash(binary) || record.bytes !== binary.length || binary.includes(Buffer.from('test-local-write-')))
    throw Error('Host release binary does not match its production build receipt.');
  if (JSON.stringify(record.sources) !== JSON.stringify(await hostSourceInventory())) throw Error('Host release is stale for the current sources. Run npm run build:mdbx2-host.');
  return { binary, record };
}
export async function probeRecoveryHost(executable, localAppData) {
  const hello = expectHostSuccess(await requestWindowsHelloHost({ executable, localAppData, method: 'host.hello', params: {} }), 'host.hello');
  if (hello.nearbyWebRtcVersion !== 1) throw Error('Missing WebRTC device sync support.');
  if (hello.nearbyTransportVersion !== 2) throw Error('Wi-Fi component must support transport version 2.');
  // An empty request exercises method dispatch and strict input parsing without
  // opening a vault or creating a mutation. Unknown-method is never accepted.
  for (const method of ['object.localBatch', 'object.localQuery', 'object.localStop', 'object.localAcknowledge'])
    expectHostError(await requestWindowsHelloHost({ executable, localAppData, method, params: {} }), 'params-invalid', method);
  await verifyHostIdentity(hello);
  return hello;
}
