import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { root, hostRust, hostSourceInventory, hash, receiptPath } from './mdbx2-host-build.mjs';

const target = resolve(process.env.CARGO_TARGET_DIR || 'native/mdbx2-host/target');
const executable = resolve(target, 'release', `monica-mdbx2-host${process.platform === 'win32' ? '.exe' : ''}`);
const sources = await hostSourceInventory();
execFileSync('cargo', [`+${hostRust}`, 'build', '--locked', '--release', '--manifest-path', 'native/mdbx2-host/Cargo.toml'], {
  cwd: root, stdio: 'inherit', windowsHide: true, env: { ...process.env, CARGO_TARGET_DIR: target }
});
if (JSON.stringify(sources) !== JSON.stringify(await hostSourceInventory())) throw Error('Host sources changed while building; no release receipt written.');
const binary = await readFile(executable);
if (binary.includes(Buffer.from('test-local-write-'))) throw Error('Refusing to attest a recovery-test-hooks executable.');
await writeFile(receiptPath(executable), JSON.stringify({ schema: 1, profile: 'release', features: [], rust: hostRust,
  sha256: hash(binary), bytes: binary.length, sources }, null, 2));
console.log(`Verified production Host build receipt: ${hash(binary)}`);
