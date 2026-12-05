// Release attachment, explicitly unsigned until a separate Mozilla signing step.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { createFirefoxArchive, verifyFirefoxArchive, sha256 } from './firefox-package.mjs';

const root = path.resolve(import.meta.dirname, '..');
const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
const source = { commit: git(['rev-parse', 'HEAD']), trackedWorktreeClean: git(['status', '--porcelain', '--untracked-files=no']) === '' };
const allowDirty = process.argv.includes('--allow-dirty');
if (!source.trackedWorktreeClean && !allowDirty) throw new Error('Refusing to package a trusted Firefox release from a dirty tracked worktree. Use --allow-dirty only for local development.');
execFileSync(process.execPath, ['scripts/build-identity.mjs', '--check'], { cwd: root, stdio: 'inherit', windowsHide: true });
execFileSync(process.execPath, ['scripts/verify-firefox.mjs'], { cwd: root, stdio: 'inherit', windowsHide: true });
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
async function inventory(directory) {
  const entries = {};
  for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('Firefox packaging refuses symlinks');
    if (entry.isFile()) {
      const filename = path.join(entry.parentPath, entry.name);
      entries[path.relative(directory, filename).split(path.sep).join('/')] = new Uint8Array(await readFile(filename));
    }
  }
  entries.LICENSE = new Uint8Array(await readFile(path.join(root, 'LICENSE')));
  return entries;
}
const entries = await inventory(path.resolve(process.env.MONICA_FIREFOX_DIST || path.join(root, 'dist-firefox')));
const chromiumEntries = await inventory(path.join(root, 'dist'));
const bytes = createFirefoxArchive(entries, source);
const name = `monica-extension-${version}-firefox-unsigned.xpi`;
const checksum = `${sha256(bytes)}  ${name}\n`;
const verify = (bytes, checksum) => verifyFirefoxArchive({ bytes, checksum, filename: name, version, sourceCommit: source.commit, chromiumEntries, allowDirty });
verify(bytes, checksum);
const directory = path.resolve(process.env.MONICA_FIREFOX_PACKAGE_DIR || path.join(root, '.artifacts/firefox'));
await mkdir(directory, { recursive: true });
const file = path.join(directory, name);
await writeFile(file, bytes);
await writeFile(file + '.sha256', checksum);
verify(await readFile(file), await readFile(file + '.sha256', 'utf8'));
console.log(`Verified unsigned Firefox package: ${file}\nTemporary installation via about:debugging; normal Firefox installation requires Mozilla signing.`);
