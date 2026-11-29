import { test, expect, type Page } from '@playwright/test';
import { cp, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { launchTestContext } from './fixtures/edge';
import { createLoginItem } from '../../src/core/model';
import { temporaryNativeHost } from './fixtures/native-host';

async function send(page: Page, input: object) {
  const result = await page.evaluate(input => chrome.runtime.sendMessage(input), input);
  expect(result.ok, JSON.stringify(result.error)).toBe(true);
  return result.data;
}

for (const backend of ['browser', 'native'] as const) test(`upgrades the same browser profile with its existing vault and legacy pending queue (${backend})`, async ({}, info) => {
  test.setTimeout(180_000);
  test.skip(!process.env.MONICA_E2E_PREVIOUS_DIST, 'Requires the frozen previous production build');
  test.skip(backend === 'native' && process.env.MONICA_E2E_EDGE !== '1', 'Native upgrade uses installed Edge and isolated Native Messaging registration');
  const profile = info.outputPath('profile'), data = info.outputPath('appdata'); await mkdir(data, { recursive: true });
  const launch = (extension: string) => launchTestContext(profile, { channel: 'chromium', headless: true,
    env: { ...process.env, APPDATA: data, LOCALAPPDATA: data }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  const previous = path.resolve(process.env.MONICA_E2E_PREVIOUS_DIST!), next = path.resolve('dist');
  const installed = info.outputPath('installed-extension');
  await cp(previous, installed, { recursive: true });
  let context = await launch(installed);
  let registration: Awaited<ReturnType<typeof temporaryNativeHost>> | undefined;
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host, url = `chrome-extension://${extensionId}/index.html`;
    let page = await context.newPage(); await page.goto(url);
    const masterPassword = 'Synthetic upgrade master', password = backend === 'native' ? 'mdbx1-golden-password' : 'Synthetic upgrade MDBX';
    await send(page, { type: 'VAULT_SETUP', masterPassword });
    await page.evaluate(() => chrome.storage.local.set({ 'monica.sync.preferences.v1': { enabled: false } }));
    let nativeSource: { kind: 'vault'; handle: string } | undefined;
    if (backend === 'native') {
      registration = await temporaryNativeHost(extensionId, info.outputPath('native-registration'));
      const imports = path.join(data, 'Monica Extension/MDBX2/imports');
      await mkdir(imports, { recursive: true });
      const handle = randomUUID();
      await copyFile('native/mdbx2-host/vendor/mdbx/crates/mdbx-storage/test-data/mdbx1-release-1.0.mdbx', path.join(imports, `${handle}.mdbx`));
      // File handles without an origin index belong to the browser adapter.
      // Open this owned fixture with the actual Host first, then connect its
      // durable legacy vault handle through the old extension's native route.
      const opened = await page.evaluate(async ({ handle, password }) => chrome.runtime.sendNativeMessage('com.monica_pass.mdbx2', {
        protocol: 2, requestId: crypto.randomUUID(), method: 'vault.open',
        params: { source: { kind: 'file', handle }, credential: { method: 'password', password } }
      }), { handle, password });
      expect(opened.ok, JSON.stringify(opened.error)).toBe(true);
      nativeSource = { kind: 'vault', handle: opened.result.vaultHandle };
    }
    const { account } = await send(page, nativeSource
      ? { type: 'MDBX2_VAULT_OPEN', input: { name: 'Original vault', source: nativeSource, credential: { method: 'password', password } } }
      : { type: 'MDBX2_VAULT_CREATE', input: { name: 'Original vault', password } });
    expect(account.config.runtimeBackend || 'native').toBe(backend);
    const original = createLoginItem({ title: 'Existing native record', password: 'existing-synthetic-secret', providerRefs: [{ providerId: account.id }] });
    await send(page, { type: 'VAULT_UPSERT_ITEM', item: original }); await send(page, { type: 'PROVIDER_SYNC', providerId: account.id });
    const stored = await send(page, { type: 'VAULT_GET_ITEM', itemId: original.id });
    const pending = createLoginItem({ title: 'Legacy pending draft', password: 'pending-synthetic-secret', providerRefs: [{ providerId: account.id }] });
    const queued = await send(page, { type: 'VAULT_UPSERT_ITEM', item: pending });
    // The frozen old implementation returns before native commit. Prove that
    // this fixture really exercises migration of an outstanding legacy write.
    expect(queued.providerRefs[0].remoteId).toBeFalsy();
    await context.close(); await cp(next, installed, { recursive: true }); context = await launch(installed);
    const updatedWorker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    expect(new URL(updatedWorker.url()).host).toBe(extensionId);
    page = await context.newPage(); await page.goto(url);
    // Replacing an unpacked directory does not update Chromium's registered
    // worker. Exercise the real reload path, retaining the same ID and data.
    await page.evaluate(() => chrome.runtime.reload()).catch(() => {});
    page = await context.newPage();
    await expect(async () => { await page.goto(url); expect(await page.evaluate(() => typeof chrome.runtime?.sendMessage)).toBe('function'); }).toPass();
    const running = await send(page, { type: 'RUNTIME_INFO' });
    const expectedBuild = JSON.parse(await readFile('src/runtime/build-id.json', 'utf8'));
    expect(running.buildId).toBe(expectedBuild.buildId);
    await send(page, { type: 'VAULT_UNLOCK', masterPassword });
    await send(page, { type: 'MDBX2_VAULT_OPEN', input: { providerId: account.id, name: account.name,
      source: { kind: 'vault', handle: account.config.vaultHandle }, credential: { method: 'password', password } } });
    const existing = await send(page, { type: 'VAULT_GET_ITEM', itemId: original.id });
    expect(existing.password).toBe(original.password); expect(existing.providerRefs[0].remoteId).toBe(stored.providerRefs[0].remoteId);
    const saved = await send(page, { type: 'VAULT_UPSERT_ITEM', item: { ...queued, title: 'Reviewed after upgrade' }, expectedUpdatedAt: queued.updatedAt });
    expect(saved.providerRefs[0].remoteId).toBeTruthy();
    const current = await send(page, { type: 'MDBX2_OBJECT_REVEAL', providerId: account.id, objectId: saved.providerRefs[0].remoteId });
    expect(current.title).toBe('Reviewed after upgrade'); expect(current.payloadJson).toContain(pending.password);
    const providers = await send(page, { type: 'PROVIDER_LIST' });
    expect(providers.find((row: { id: string }) => row.id === account.id).config.vaultHandle).toBe(account.config.vaultHandle);
    await writeFile(info.outputPath('upgrade.json'), JSON.stringify({ previous, next, backend, extensionId, sameVaultHandle: true, originalNativeObjectRetained: true, legacyPendingRecovered: true }));
  } finally { await context.close(); await registration?.restore(); }
});

test('ordinary MDBX edit reaches the durable engine without a full projection scan', async ({}, info) => {
  test.setTimeout(600_000);
  const baseline = process.env.MONICA_MDBX_BASELINE === '1';
  const extension = path.resolve(process.env.MONICA_MDBX_TEST_DIST || 'dist');
  const context = await launchTestContext(info.outputPath('profile'), { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  const observations: object[] = [];
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await send(page, { type: 'VAULT_SETUP', masterPassword: 'Synthetic native save benchmark password' });
    await page.evaluate(() => chrome.storage.local.set({ 'monica.sync.preferences.v1': { enabled: false } }));
    const { account } = await send(page, { type: 'MDBX2_VAULT_CREATE', input: { name: 'Synthetic durable benchmark', password: 'Synthetic MDBX benchmark password' } });
    const id = randomUUID();
    const draft = { ...createLoginItem({ title: 'Synthetic benchmark' }), id, username: 'synthetic', password: 'synthetic-password', providerRefs: [{ providerId: account.id }] };
    await send(page, { type: 'VAULT_UPSERT_ITEM', item: draft });
    if (baseline) await send(page, { type: 'PROVIDER_SYNC', providerId: account.id });
    let item = await send(page, { type: 'VAULT_GET_ITEM', itemId: id });
    expect(item.providerRefs[0].remoteId).toEqual(expect.any(String));
    const objectId = item.providerRefs[0].remoteId;
    for (const history of [0, 500]) {
      if (history) {
        for (let i = 0; i < history; i++) {
          const current = await send(page, { type: 'MDBX2_OBJECT_REVEAL', providerId: account.id, objectId });
          await send(page, { type: 'MDBX2_OBJECT_UPSERT', providerId: account.id, operationId: randomUUID(), input: {
            logicalObjectId: `native:${objectId}`, objectTypeId: current.objectTypeId, collectionId: current.collectionId,
            expectedHeadCommitId: current.headCommitId, title: `History ${i}`, payloadJson: current.payloadJson
          } });
        }
        await send(page, { type: 'PROVIDER_SYNC', providerId: account.id });
      }
      const samples: number[] = [], projection: number[] = [];
      for (let i = 0; i < 30; i++) {
        item = await send(page, { type: 'VAULT_GET_ITEM', itemId: id });
        const start = performance.now();
        const saved = await send(page, { type: 'VAULT_UPSERT_ITEM', item: { ...item, title: `Sample ${history}/${i}` }, expectedUpdatedAt: item.updatedAt });
        projection.push(performance.now() - start);
        if (baseline) await send(page, { type: 'PROVIDER_SYNC', providerId: account.id });
        samples.push(performance.now() - start);
        const record = await send(page, { type: 'MDBX2_OBJECT_REVEAL', providerId: account.id, objectId });
        expect(record.title).toBe(`Sample ${history}/${i}`);
        if (!baseline) expect(saved.providerRefs[0].revision).toBe(record.headCommitId);
      }
      const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
      observations.push({ history, samples, projection, durableP50: percentile(samples, .5), durableP95: percentile(samples, .95) });
    }
  } finally {
    await writeFile(info.outputPath('performance.json'), JSON.stringify({ baseline, browser: context.browser()?.version(), extension, observations }, null, 2));
    await context.close();
  }
});

test('ordinary MDBX edits preserve native content, reject stale windows and survive delete/restore', async ({}, info) => {
  test.setTimeout(120_000);
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage(), second = await context.newPage();
    const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
    await page.goto(url); await second.goto(url);
    await send(page, { type: 'VAULT_SETUP', masterPassword: 'Synthetic native edit password' });
    await page.evaluate(() => chrome.storage.local.set({ 'monica.sync.preferences.v1': { enabled: false } }));
    const { account } = await send(page, { type: 'MDBX2_VAULT_CREATE', input: { name: 'Synthetic native edit', password: 'Synthetic database password' } });
    const saved = await send(page, { type: 'VAULT_UPSERT_ITEM', item: createLoginItem({ title: 'Original native item',
      password: 'synthetic-original', providerRefs: [{ providerId: account.id }] }) });
    const objectId = saved.providerRefs[0].remoteId;
    const reveal = () => send(page, { type: 'MDBX2_OBJECT_REVEAL', providerId: account.id, objectId });
    const old = await reveal();
    await send(page, { type: 'MDBX2_OBJECT_UPSERT', providerId: account.id, operationId: randomUUID(), input: {
      logicalObjectId: `native:${objectId}`, objectTypeId: old.objectTypeId, collectionId: old.collectionId,
      title: 'Independent native edit', expectedHeadCommitId: old.headCommitId,
      payloadJson: old.payloadJson.replace(/}$/, ',"future":{"large":9007199254740993123,"small":1e-80,"empty":null}}')
    } });
    const fresh = await send(second, { type: 'VAULT_GET_ITEM', itemId: saved.id });
    expect(fresh.title).toBe('Independent native edit');
    const stale = await page.evaluate(item => chrome.runtime.sendMessage({ type: 'VAULT_UPSERT_ITEM',
      item: { ...item, title: 'Stale window' }, expectedUpdatedAt: item.updatedAt }), saved);
    expect(stale.ok).toBe(false); expect((await reveal()).title).toBe('Independent native edit');
    const edited = await send(second, { type: 'VAULT_UPSERT_ITEM', item: { ...fresh, title: 'Accepted window' }, expectedUpdatedAt: fresh.updatedAt });
    const native = await reveal();
    expect(native.title).toBe('Accepted window'); expect(native.objectId).toBe(objectId);
    expect(native.payloadJson).toContain('9007199254740993123'); expect(native.payloadJson).toContain('1e-80');
    expect(native.payloadJson).toContain('"empty":null');
    await send(second, { type: 'VAULT_UPSERT_ITEM', item: edited, expectedUpdatedAt: edited.updatedAt });
    const unchanged = await reveal();
    if (unchanged.headCommitId !== native.headCommitId) await writeFile(info.outputPath('noop-diagnostic.json'), JSON.stringify({ native, unchanged, edited }, null, 2));
    expect(unchanged.headCommitId).toBe(native.headCommitId);
    await send(page, { type: 'VAULT_DELETE_ITEM', itemId: saved.id });
    const trashed = await send(page, { type: 'MDBX2_OBJECT_LIST', providerId: account.id, collectionId: native.collectionId, deleted: true });
    expect(trashed.items.some((row: { objectId: string; deleted: boolean }) => row.objectId === objectId && row.deleted)).toBe(true);
    await send(page, { type: 'VAULT_RESTORE_ITEM', itemId: saved.id });
    const restored = await reveal(); expect(restored.deleted).toBe(false); expect(restored.payloadJson).toBe(native.payloadJson);
    expect((await send(page, { type: 'VAULT_GET_ITEM', itemId: saved.id })).title).toBe('Accepted window');
  } finally { await context.close(); }
});

for (const abortWrite of [2, 3]) test(`production MDBX save recovers after encrypted write ${abortWrite} aborts`, async ({}, info) => {
  test.setTimeout(120_000);
  const extension = path.resolve('dist'), profile = info.outputPath('profile');
  const launch = () => launchTestContext(profile, { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  let context = await launch();
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const url = `chrome-extension://${new URL(worker.url()).host}/index.html`;
    let page = await context.newPage(); await page.goto(url);
    const masterPassword = 'Synthetic durable recovery password', password = 'Synthetic MDBX recovery password';
    await send(page, { type: 'VAULT_SETUP', masterPassword });
    await page.evaluate(() => chrome.storage.local.set({ 'monica.sync.preferences.v1': { enabled: false } }));
    const { account } = await send(page, { type: 'MDBX2_VAULT_CREATE', input: { name: 'Synthetic recovery', password } });
    // Inject an actual IDB transaction abort in the production service worker.
    // The engine has its own offscreen storage and is not modified by this hook.
    await worker.evaluate(abortWrite => {
      const put = IDBObjectStore.prototype.put; let writes = 0;
      IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
        if (this.transaction.db.name === 'monica-extension-secure-vault' && args[1] === 'primary' && ++writes === abortWrite) {
          IDBObjectStore.prototype.put = put; this.transaction.abort();
          throw new DOMException('Synthetic projection transaction abort', 'AbortError');
        }
        return put.apply(this, args);
      };
    }, abortWrite);
    const item = createLoginItem({ title: 'Recovered exactly once', password: 'synthetic-recovery-secret', providerRefs: [{ providerId: account.id }] });
    const failed = await page.evaluate(item => chrome.runtime.sendMessage({ type: 'VAULT_UPSERT_ITEM', item }), item);
    expect(failed.ok).toBe(false);
    const pendingRead = await page.evaluate(itemId => chrome.runtime.sendMessage({ type: 'VAULT_GET_ITEM', itemId }), item.id);
    expect(pendingRead.ok).toBe(false);
    await context.close(); context = await launch(); page = await context.newPage(); await page.goto(url);
    await send(page, { type: 'VAULT_UNLOCK', masterPassword });
    await send(page, { type: 'MDBX2_VAULT_OPEN', input: { providerId: account.id, name: account.name,
      source: { kind: 'vault', handle: account.config.vaultHandle }, credential: { method: 'password', password } } });
    await send(page, { type: 'PROVIDER_SYNC', providerId: account.id });
    const restored = await send(page, { type: 'VAULT_GET_ITEM', itemId: item.id });
    expect(restored.title).toBe(item.title); expect(restored.password).toBe(item.password);
    const listed = await send(page, { type: 'VAULT_LIST_ITEMS' });
    expect(listed.filter((row: { title: string }) => row.title === item.title)).toHaveLength(1);
    const native = await send(page, { type: 'MDBX2_OBJECT_REVEAL', providerId: account.id, objectId: restored.providerRefs[0].remoteId });
    expect(native.payloadJson).toContain(item.password); expect(native.headCommitId).toBe(restored.providerRefs[0].revision);
    await send(page, { type: 'PROVIDER_SYNC', providerId: account.id });
    expect((await send(page, { type: 'VAULT_GET_ITEM', itemId: item.id })).providerRefs[0].revision).toBe(native.headCommitId);
  } finally { await context.close(); }
});
