import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { unzipSync } from "fflate";

const execFileAsync = promisify(execFile);
const root = resolve(import.meta.dirname, "..");
const outputArg = process.argv.indexOf("--output-dir");
if (outputArg >= 0 && (!process.argv[outputArg + 1] || process.argv[outputArg + 1].startsWith("--"))) throw new Error("--output-dir requires a directory.");
const releaseDir = resolve(outputArg >= 0 ? process.argv[outputArg + 1] : resolve(root, "release"));
const allowDirty = process.argv.includes("--allow-dirty");
const sourceTreeClean = git("status", "--porcelain", "--untracked-files=no") === "";
if (!sourceTreeClean && !allowDirty) throw new Error("Refusing to verify a trusted release from a dirty tracked worktree. Use --allow-dirty only for a local development package.");
const packageJson = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const packageLockBytes = await readFile(resolve(root, "package-lock.json"));
const packageLock = JSON.parse(packageLockBytes.toString("utf8"));
const prefix = `monica-extension-${packageJson.version}`;
const archiveName = `${prefix}.zip`;
const archivePath = resolve(releaseDir, archiveName);
const unpackedName = "monica-extension-unpacked";

await verifyArtifacts(releaseDir);
// An explicit existing evidence root keeps both independent package builds for
// audit, without filling the system drive or deleting protected task artifacts.
const verificationTempRoot = await realpath(process.env.MONICA_PACKAGE_VERIFICATION_ROOT || tmpdir());
const first = await mkdtemp(join(verificationTempRoot, "monica-release-a-"));
const second = await mkdtemp(join(verificationTempRoot, "monica-release-b-"));
try {
  const dirtyFlag = allowDirty ? ["--allow-dirty"] : [];
  await execFileAsync(process.execPath, [resolve(root, "scripts/package-release.mjs"), "--output-dir", first, ...dirtyFlag], { cwd: root });
  await execFileAsync(process.execPath, [resolve(root, "scripts/package-release.mjs"), "--output-dir", second, ...dirtyFlag], { cwd: root });
  await compareArtifactSets(releaseDir, first);
  await compareArtifactSets(first, second);
} finally {
  for (const directory of [first, second]) {
    const resolvedDirectory = await realpath(directory);
    assert(dirname(resolvedDirectory) === verificationTempRoot && /^monica-release-[ab]-/.test(basename(resolvedDirectory)), "Refusing to remove an unexpected verification directory.");
    if (!process.env.MONICA_PACKAGE_VERIFICATION_ROOT) await rm(resolvedDirectory, { recursive: true, force: true });
  }
}
console.log(`Verified ${sourceTreeClean ? "release" : "local development package"} ${archivePath}: hashes, inventory, contents and two independent packages are byte-identical.`);

async function verifyArtifacts(directory) {
  const archiveBytes = await readFile(resolve(directory, archiveName));
  const archiveHash = sha256(archiveBytes);
  verifyZipTimestamps(archiveBytes);
  const checksum = await readFile(resolve(directory, `${archiveName}.sha256`), "utf8");
  assert(checksum === `${archiveHash}  ${archiveName}\n`, "Archive checksum file does not match the ZIP bytes.");

  const entries = unzipSync(archiveBytes);
  for (const path of Object.keys(entries)) assert(!path.includes("\\") && !path.startsWith("/") && !path.split("/").includes(".."), `Unsafe ZIP path: ${path}`);
  for (const required of ["manifest.json", "background.js", "content.js", "main-world.js", "index.html", "popup.html", "passkey-verify.html", "autofill-picker.html", "mdbx-offscreen.html", "mdbx-browser/offscreen.js", "mdbx-browser/engine-worker.js", "mdbx-browser/engine.js", "mdbx-browser/monica_mdbx2_browser.wasm", "mdbx-browser/BROWSER-BUILD.json", "mdbx-browser/THIRD-PARTY-NOTICES.json", "LICENSE", "RELEASE-METADATA.json", "SBOM.cdx.json", "THIRD-PARTY-LICENSES.json", "SECURITY-EVIDENCE.json"]) {
    assert(entries[required], `ZIP is missing ${required}.`);
  }
  verifyExtensionPages(entries);

  const metadata = parseJson(entries["RELEASE-METADATA.json"], "release metadata");
  const manifest = parseJson(entries["manifest.json"], "extension manifest");
  assert(metadata.version === packageJson.version && metadata.manifestVersion === 3, "Release metadata version mismatch.");
  assert(manifest.version === packageJson.version && manifest.manifest_version === 3, "Extension manifest version mismatch.");
  assert(metadata.archiveTimestamp === "1980-01-01T00:00:00.000Z", "Release timestamp is not fixed.");
  assert(metadata.packageLockSha256 === sha256(packageLockBytes), "Release metadata lockfile hash mismatch.");
  const declaredPaths = metadata.files.map((file) => file.path).sort();
  const actualPaths = Object.keys(entries).filter((path) => path !== "RELEASE-METADATA.json").sort();
  assert(JSON.stringify(declaredPaths) === JSON.stringify(actualPaths), "Embedded file manifest does not exactly cover ZIP entries.");
  for (const file of metadata.files) {
    assert(entries[file.path]?.length === file.size, `Size mismatch for ${file.path}.`);
    assert(sha256(entries[file.path]) === file.sha256, `SHA-256 mismatch for ${file.path}.`);
  }

  const distFiles = await listFiles(resolve(root, "dist"));
  const declaredDist = metadata.files.filter((file) => file.source === "dist").map((file) => file.path).sort();
  assert(JSON.stringify(distFiles) === JSON.stringify(declaredDist), "Release metadata does not exactly cover dist files.");
  for (const path of distFiles) assert(sha256(await readFile(resolve(root, "dist", path))) === sha256(entries[path]), `ZIP differs from dist for ${path}.`);
  assert(equalBytes(await readFile(resolve(root, "LICENSE")), entries.LICENSE), "ZIP license differs from the repository license.");

  const sbomSidecar = await readFile(resolve(directory, metadata.sidecars.sbom.file));
  const licensesSidecar = await readFile(resolve(directory, metadata.sidecars.licenses.file));
  const evidenceSidecar = await readFile(resolve(directory, metadata.sidecars.securityEvidence.file));
  assert(metadata.sidecars.sbom.size === sbomSidecar.length && metadata.sidecars.sbom.sha256 === sha256(sbomSidecar), "SBOM sidecar metadata mismatch.");
  assert(metadata.sidecars.licenses.size === licensesSidecar.length && metadata.sidecars.licenses.sha256 === sha256(licensesSidecar), "License sidecar metadata mismatch.");
  assert(metadata.sidecars.securityEvidence.size === evidenceSidecar.length && metadata.sidecars.securityEvidence.sha256 === sha256(evidenceSidecar), "Security evidence sidecar metadata mismatch.");
  assert(equalBytes(sbomSidecar, entries[metadata.sidecars.sbom.archivePath]), "SBOM sidecar differs from embedded SBOM.");
  assert(equalBytes(licensesSidecar, entries[metadata.sidecars.licenses.archivePath]), "License sidecar differs from embedded inventory.");
  assert(equalBytes(evidenceSidecar, entries[metadata.sidecars.securityEvidence.archivePath]), "Security evidence sidecar differs from embedded evidence.");
  const sbom = parseJson(sbomSidecar, "SBOM");
  const licenses = parseJson(licensesSidecar, "license inventory");
  const evidence = parseJson(evidenceSidecar, "security evidence");
  assert(sbom.bomFormat === "CycloneDX" && sbom.specVersion === "1.5", "SBOM format mismatch.");
  assert(licenses.packageLockSha256 === sha256(packageLockBytes), "License inventory lockfile hash mismatch.");
  assert(evidence.source?.trackedWorktreeClean === sourceTreeClean, "Security evidence source tree state mismatch.");
  if (!allowDirty) assert(evidence.source?.trackedWorktreeClean === true, "Trusted release evidence reports a dirty source tree.");
  assert(evidence.source?.commit === git("rev-parse", "HEAD"), "Security evidence source commit mismatch.");
  assert(evidence.inputs?.packageLockSha256 === sha256(packageLockBytes), "Security evidence lockfile hash mismatch.");
  assert(evidence.embeddedEvidence?.sbomSha256 === sha256(sbomSidecar) && evidence.embeddedEvidence?.thirdPartyLicensesSha256 === sha256(licensesSidecar), "Security evidence embedded hashes mismatch.");

  const expectedPackages = productionPackages(packageLock);
  const sbomPackages = new Set(sbom.components.map((component) => `${component.name}@${component.version}`));
  const licensePackages = new Set(licenses.packages.map((component) => `${component.name}@${component.version}`));
  assert(expectedPackages.size === sbomPackages.size && [...expectedPackages].every((item) => sbomPackages.has(item)), "SBOM does not match production lockfile packages.");
  assert(expectedPackages.size === licensePackages.size && [...expectedPackages].every((item) => licensePackages.has(item)), "License inventory does not match production lockfile packages.");
  assert(licenses.packages.every((component) => component.license && component.license !== "UNKNOWN"), "License inventory contains an unknown license.");
  await verifyUnpackedDirectory(directory, entries);
}

async function compareArtifactSets(leftDirectory, rightDirectory) {
  const names = [`${prefix}.zip`, `${prefix}.zip.sha256`, `${prefix}.sbom.cdx.json`, `${prefix}.third-party-licenses.json`, `${prefix}.security-evidence.json`];
  for (const name of names) {
    const [left, right] = await Promise.all([readFile(resolve(leftDirectory, name)), readFile(resolve(rightDirectory, name))]);
    assert(equalBytes(left, right), `${name} is not byte-reproducible.`);
  }
  const [leftFiles, rightFiles] = await Promise.all([listFiles(resolve(leftDirectory, unpackedName)), listFiles(resolve(rightDirectory, unpackedName))]);
  assert(JSON.stringify(leftFiles) === JSON.stringify(rightFiles), "Unpacked release file inventories differ.");
  for (const path of leftFiles) {
    const [left, right] = await Promise.all([readFile(resolve(leftDirectory, unpackedName, path)), readFile(resolve(rightDirectory, unpackedName, path))]);
    assert(equalBytes(left, right), `Unpacked release differs for ${path}.`);
  }
}

function verifyExtensionPages(entries) {
  for (const pageName of ["index.html", "popup.html", "passkey-verify.html", "autofill-picker.html", "mdbx-offscreen.html"]) {
    const html = new TextDecoder().decode(entries[pageName]);
    const linkTags = html.match(/<link\b[^>]*>/gi) || [];
    assert(!linkTags.some((tag) => /\brel\s*=\s*["']modulepreload["']/i.test(tag)), `${pageName} contains a modulepreload link.`);
    const references = [...html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]);
    for (const reference of references) {
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(reference)) continue;
      const cleanReference = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
      assert(cleanReference && !cleanReference.includes("\\") && !cleanReference.includes("\0"), `${pageName} contains an invalid local asset reference: ${reference}`);
      const target = posix.normalize(posix.join(posix.dirname(pageName), cleanReference.replace(/^\/+/, "")));
      assert(target !== ".." && !target.startsWith("../") && entries[target], `${pageName} references a missing ZIP asset: ${reference}`);
    }
  }
}

async function verifyUnpackedDirectory(directory, entries) {
  const unpackedDir = resolve(directory, unpackedName);
  const actualFiles = await listFiles(unpackedDir);
  const expectedFiles = Object.keys(entries).sort(compareText);
  assert(JSON.stringify(actualFiles) === JSON.stringify(expectedFiles), "Unpacked release does not exactly match the ZIP inventory.");
  for (const path of expectedFiles) assert(equalBytes(await readFile(resolve(unpackedDir, path)), entries[path]), `Unpacked release differs from ZIP for ${path}.`);
}

async function listFiles(directory) {
  const paths = (await readdir(directory, { recursive: true })).map((path) => path.replaceAll("\\", "/")).sort(compareText);
  const files = [];
  for (const path of paths) if ((await stat(resolve(directory, path))).isFile()) files.push(relative(directory, resolve(directory, path)).replaceAll("\\", "/"));
  return files.sort();
}

function productionPackages(lock) {
  const result = new Set();
  for (const [packagePath, value] of Object.entries(lock.packages || {})) {
    if (!packagePath || !value?.version || value.dev === true || value.devOptional === true) continue;
    const name = value.name || packagePath.slice(packagePath.lastIndexOf("node_modules/") + "node_modules/".length);
    result.add(`${name}@${value.version}`);
  }
  return result;
}

function verifyZipTimestamps(bytes) {
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end -= 1;
  assert(end >= 0, "ZIP end-of-central-directory record is missing.");
  const entryCount = bytes.readUInt16LE(end + 10);
  let central = bytes.readUInt32LE(end + 16);
  for (let index = 0; index < entryCount; index += 1) {
    assert(bytes.readUInt32LE(central) === 0x02014b50, "Invalid ZIP central-directory entry.");
    assert(bytes.readUInt16LE(central + 12) === 0 && bytes.readUInt16LE(central + 14) === 0x21, "ZIP central-directory timestamp is not 1980-01-01 00:00:00.");
    const local = bytes.readUInt32LE(central + 42);
    assert(bytes.readUInt32LE(local) === 0x04034b50, "Invalid ZIP local entry.");
    assert(bytes.readUInt16LE(local + 10) === 0 && bytes.readUInt16LE(local + 12) === 0x21, "ZIP local timestamp is not 1980-01-01 00:00:00.");
    central += 46 + bytes.readUInt16LE(central + 28) + bytes.readUInt16LE(central + 30) + bytes.readUInt16LE(central + 32);
  }
}

function parseJson(bytes, label) {
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error(`Invalid ${label} JSON.`); }
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function equalBytes(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}
