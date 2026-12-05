import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { zipSync, unzipSync } from 'fflate';

export const firefoxMetadataName = 'FIREFOX-METADATA.json';
export const firefoxId = 'monica@monica-pass.github.io';
const encoder = new TextEncoder(), decoder = new TextDecoder();
const chromiumEvidence = new Set(['RELEASE-METADATA.json', 'SBOM.cdx.json', 'THIRD-PARTY-LICENSES.json', 'SECURITY-EVIDENCE.json']);
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export function firefoxManifest(chromium) {
  const manifest = structuredClone(chromium);
  for (const key of ['key', 'minimum_chrome_version', 'side_panel', 'externally_connectable']) delete manifest[key];
  manifest.permissions = manifest.permissions.filter(name => !['offscreen', 'sidePanel', 'favicon'].includes(name));
  manifest.background = { scripts: ['background.js'] };
  // Only the extension may frame its private engine pages.
  manifest.content_security_policy.extension_pages = manifest.content_security_policy.extension_pages.replace("frame-ancestors 'none'", "frame-ancestors 'self'");
  manifest.sidebar_action = { default_title: '__MSG_extensionName__', default_panel: 'index.html?surface=sidepanel', default_icon: manifest.icons };
  manifest.browser_specific_settings = { gecko: { id: firefoxId, strict_min_version: '153.0' } };
  for (const resource of manifest.web_accessible_resources || []) delete resource.use_dynamic_url;
  return manifest;
}

export function createFirefoxArchive(entries, source) {
  const manifest = JSON.parse(decoder.decode(entries['manifest.json']));
  assert.ok(!entries[firefoxMetadataName], 'Unexpected pre-existing Firefox package metadata');
  const metadata = { format: 'monica-firefox-package-v1', version: manifest.version, extensionId: firefoxId, signing: 'unsigned', source };
  const files = { ...entries, [firefoxMetadataName]: encoder.encode(JSON.stringify(metadata, null, 2) + '\n') };
  const timestamp = new Date(1980, 0, 1);
  return zipSync(Object.fromEntries(Object.keys(files).sort().map(name => [name, [files[name], { mtime: timestamp }]])), { level: 9 });
}

/** Verify against the same build's Chromium files, excluding its four
 * Chromium-specific evidence documents. Runtime bytes must otherwise match. */
export function verifyFirefoxArchive({ bytes, checksum, filename, version, sourceCommit, chromiumEntries, allowDirty = false }) {
  assert.match(sourceCommit, /^[a-f0-9]{40}$/);
  assert.equal(checksum, `${sha256(bytes)}  ${filename}\n`, 'Firefox checksum mismatch');
  const entries = unzipSync(bytes);
  const metadata = JSON.parse(decoder.decode(entries[firefoxMetadataName]));
  assert.equal(metadata.format, 'monica-firefox-package-v1');
  assert.equal(metadata.version, version, 'Firefox metadata version mismatch');
  assert.equal(metadata.extensionId, firefoxId, 'Firefox identity mismatch');
  assert.equal(metadata.signing, 'unsigned', 'Unexpected Firefox signing claim');
  assert.equal(metadata.source?.commit, sourceCommit, 'Firefox different source commit');
  assert.equal(typeof metadata.source?.trackedWorktreeClean, 'boolean');
  if (!allowDirty) assert.equal(metadata.source.trackedWorktreeClean, true, 'Firefox dirty build');
  const expectedNames = Object.keys(chromiumEntries).filter(name => !chromiumEvidence.has(name)).sort();
  assert.deepEqual(Object.keys(entries).filter(name => name !== firefoxMetadataName).sort(), expectedNames, 'Firefox file inventory mismatch');
  const chromium = JSON.parse(decoder.decode(chromiumEntries['manifest.json']));
  assert.equal(chromium.version, version);
  assert.equal(chromium.manifest_version, 3);
  assert.deepEqual(JSON.parse(decoder.decode(entries['manifest.json'])), firefoxManifest(chromium), 'Firefox manifest differs from the expected browser conversion');
  for (const name of expectedNames) {
    if (name !== 'manifest.json') assert.equal(sha256(entries[name]), sha256(chromiumEntries[name]), `Firefox runtime mismatch: ${name}`);
  }
  return metadata;
}
