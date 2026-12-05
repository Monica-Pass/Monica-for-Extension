import { cp, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { firefoxManifest } from './firefox-package.mjs';
const root = path.resolve(import.meta.dirname, '..');
const destination = process.env.MONICA_FIREFOX_DIST ? path.resolve(process.env.MONICA_FIREFOX_DIST) : path.join(root, 'dist-firefox');
// Fixed build output under this package; never retain obsolete hashed assets.
// An explicitly selected output must be new: preserve existing evidence and
// never recursively remove an arbitrary environment-provided directory.
if (process.env.MONICA_FIREFOX_DIST) await mkdir(destination);
else await rm(destination, { recursive: true, force: true });
await cp(path.join(root, 'dist'), destination, { recursive: true, force: true });
const manifest = firefoxManifest(JSON.parse(await readFile(path.join(destination, 'manifest.json'), 'utf8')));
await writeFile(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Firefox ${manifest.version} built at ${destination} (Firefox 153+, document-bound sensitive operations).`);
