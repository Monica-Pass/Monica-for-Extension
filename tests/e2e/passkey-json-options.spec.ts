import { expect, test } from '@playwright/test';
import { createHash, createPublicKey, verify } from 'node:crypto';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { launchTestContext } from './fixtures/edge';
import { temporaryNativeHost } from './fixtures/native-host';
import { completeUserVerification } from './fixtures/passkey-verification';

const rp = 'json-options.example.test';
const password = 'synthetic JSON options password';
let cleanupAfterTest: (() => Promise<void>) | undefined;
test.afterEach(async () => { await cleanupAfterTest?.(); cleanupAfterTest = undefined; });

for (const lifecycle of ['warm', 'cold-worker', 'extension-reload', 'mdbx-browser', 'mdbx-native'] as const) test(`browser JSON options defaults preserve registration and RP-verified login (${lifecycle})`, async ({}, info) => {
  test.skip(lifecycle === 'mdbx-native' && process.env.MONICA_E2E_EDGE !== '1', 'Native Messaging acceptance uses installed Edge and its isolated registration');
  const extension = path.resolve('dist');
  const appdata = info.outputPath('appdata'); await mkdir(appdata, { recursive: true });
  const cdpInstall = process.env.MONICA_E2E_EDGE !== '1' && (lifecycle === 'extension-reload' || !!process.env.MONICA_E2E_CHROME_EXECUTABLE);
  const context = await launchTestContext(info.outputPath('profile'), { channel: 'chromium', headless: true, locale: 'zh-CN',
    ...(process.env.MONICA_E2E_CHROME_EXECUTABLE ? { executablePath: process.env.MONICA_E2E_CHROME_EXECUTABLE } : {}),
    env: { ...process.env, APPDATA: appdata, LOCALAPPDATA: appdata },
    ...(cdpInstall ? { ignoreDefaultArgs: ['--disable-extensions'] } : {}),
    args: cdpInstall ? ['--enable-unsafe-extension-debugging'] : [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  let registration: Awaited<ReturnType<typeof temporaryNativeHost>> | undefined;
  let cleanupPromise: Promise<void> | undefined;
  const cleanup = () => cleanupPromise ??= (async () => { await context.close().catch(() => undefined); await registration?.restore(); })();
  cleanupAfterTest = cleanup;
  try {
    if (cdpInstall) {
      // Chromium requires developer mode for unpacked reloads. Configure only
      // this task-owned profile, as the extensions page's switch would do.
      const extensionsPage = await context.newPage(); await extensionsPage.goto('chrome://extensions');
      await extensionsPage.evaluate(() => new Promise<void>(resolve => {
        (chrome as any).developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, resolve);
      }));
      await extensionsPage.close();
      const browserSession = await context.browser()!.newBrowserCDPSession();
      await browserSession.send('Extensions.loadUnpacked', { path: extension });
      await browserSession.detach();
    }
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    let manager = await context.newPage();
    await manager.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    expect(await manager.evaluate(password => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: password }), password)).toMatchObject({ ok: true });
    let providerId: string | undefined;
    if (lifecycle === 'mdbx-browser' || lifecycle === 'mdbx-native') {
      const databasePassword = 'Synthetic MDBX ceremony password';
      let source: { kind: 'vault'; handle: string } | undefined;
      if (lifecycle === 'mdbx-native') {
        registration = await temporaryNativeHost(new URL(worker.url()).host, info.outputPath('native'));
        const file = await manager.evaluate(async password => {
          const send = async (input: object) => { const response = await chrome.runtime.sendMessage(input); if (!response.ok) throw Error(JSON.stringify(response.error)); return response.data; };
          const empty = await send({ type: 'MDBX2_VAULT_CREATE', input: { name: 'Synthetic empty fixture', password } });
          const providerId = empty.account.id;
          const backup = await send({ type: 'MDBX2_FILE_EXPORT_BEGIN', providerId });
          const parts: string[] = [];
          for (let offset = 0; offset < backup.sizeBytes;) {
            const chunk = await send({ type: 'MDBX2_FILE_EXPORT_READ', providerId, downloadHandle: backup.downloadHandle, offset });
            parts.push(chunk.dataBase64); offset += atob(chunk.dataBase64).length;
          }
          await send({ type: 'MDBX2_FILE_EXPORT_RELEASE', providerId, downloadHandle: backup.downloadHandle });
          return { sizeBytes: backup.sizeBytes, sha256: backup.sha256, parts };
        }, databasePassword);
        const seeded = await manager.evaluate(async ({ file, password }) => {
          const port = chrome.runtime.connectNative('com.monica_pass.mdbx2');
          const call = (method: string, params: object) => new Promise<any>((resolve, reject) => {
            const requestId = crypto.randomUUID();
            const listener = (response: any) => { if (response.requestId !== requestId) return; port.onMessage.removeListener(listener);
              if (response.ok) resolve(response.result); else reject(Error(JSON.stringify(response.error))); };
            port.onMessage.addListener(listener); port.postMessage({ protocol: 2, requestId, method, params });
          });
          try {
            const transfer = await call('transfer.begin', { direction: 'extension-to-host', purpose: 'vault-bootstrap', sizeBytes: file.sizeBytes, sha256: file.sha256 });
            let offset = 0;
            for (const dataBase64 of file.parts) { await call('transfer.chunk', { transferId: transfer.transferId, offset, dataBase64 }); offset += atob(dataBase64).length; }
            const imported = await call('transfer.finish', { transferId: transfer.transferId });
            return await call('vault.open', { source: { kind: 'file', handle: imported.fileHandle }, credential: { method: 'password', password } });
          } finally { port.disconnect(); }
        }, { file, password: databasePassword });
        source = { kind: 'vault', handle: seeded.vaultHandle };
      }
      const created = await manager.evaluate(({ source, password }) => chrome.runtime.sendMessage(source
        ? { type: 'MDBX2_VAULT_OPEN', input: { name: 'Synthetic native ceremony', source, credential: { method: 'password', password }, isDefaultSaveTarget: true } }
        : { type: 'MDBX2_VAULT_CREATE', input: { name: 'Synthetic browser ceremony', password, isDefaultSaveTarget: true } }), { source, password: databasePassword });
      expect(created.ok, JSON.stringify(created.error)).toBe(true);
      expect(created.data.account.config.runtimeBackend).toBe(lifecycle === 'mdbx-native' ? 'native' : 'browser');
      providerId = created.data.account.id;
    }
    await context.route(`https://${rp}/**`, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>JSON options RP</title>' }));
    const page = await context.newPage();
    await page.goto(`https://${rp}/`);
    const registrationChallenge = Buffer.alloc(32, 21).toString('base64url');
    const creation = page.evaluate(async ({ rp, challenge }) => {
      const options = PublicKeyCredential.parseCreationOptionsFromJSON({ rp: { id: rp, name: 'JSON options RP' },
        user: { id: 'AQIDBA', name: 'synthetic', displayName: 'Synthetic' }, challenge,
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }], extensions: { credProps: true } });
      const credential = await navigator.credentials.create({ publicKey: options }) as PublicKeyCredential;
      const response = credential.response as AuthenticatorAttestationResponse;
      return { id: credential.id, publicKey: Array.from(new Uint8Array(response.getPublicKey()!)),
        auth: Array.from(new Uint8Array(response.getAuthenticatorData())), client: Array.from(new Uint8Array(response.clientDataJSON)) };
    }, { rp, challenge: registrationChallenge });
    await completeUserVerification(context, password, undefined, async () => {
      await expect(page.locator('#monica-passkey-prompt-host')).toHaveCount(1);
      await page.keyboard.press('Enter');
    });
    const registered = await creation;
    expect(JSON.parse(Buffer.from(registered.client).toString())).toMatchObject({ type: 'webauthn.create', origin: `https://${rp}`, challenge: registrationChallenge });
    const publicKey = createPublicKey({ key: Buffer.from(registered.publicKey), format: 'der', type: 'spki' });
    if (providerId) {
      // Registration already returned to the RP. Verify its native durable
      // record without an explicit sync that could conceal a queued-only save.
      const listed = await manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LIST_ITEMS' }));
      const saved = listed.data.find((item: any) => item.credentialId === registered.id);
      expect(saved.providerRefs).toContainEqual(expect.objectContaining({ providerId, remoteId: expect.any(String), revision: expect.any(String) }));
      const record = await manager.evaluate(({ providerId, objectId }) => chrome.runtime.sendMessage({ type: 'MDBX2_OBJECT_REVEAL', providerId, objectId }),
        { providerId, objectId: saved.providerRefs.find((ref: any) => ref.providerId === providerId).remoteId });
      expect(record.ok, JSON.stringify(record.error)).toBe(true);
      expect(record.data.headCommitId).toBe(saved.providerRefs.find((ref: any) => ref.providerId === providerId).revision);
      expect(record.data.payloadJson).toContain(saved.credentialId);
    }
    if (lifecycle === 'cold-worker') {
      const cdp = await context.newCDPSession(page);
      await cdp.send('ServiceWorker.enable'); await cdp.send('ServiceWorker.stopAllWorkers'); await cdp.detach();
    }
    if (lifecycle === 'extension-reload') {
      const cdp = await context.newCDPSession(page);
      await cdp.send('WebAuthn.enable');
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
        hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
      const restarted = context.waitForEvent('serviceworker', { timeout: 15_000 }).catch(() => undefined);
      await worker.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 0); });
      await expect.poll(() => context.serviceWorkers().includes(worker)).toBe(false);
      // Chromium may start the replacement worker lazily on the first manager
      // request, whereas Edge starts it as part of reloading the extension.
      manager = await context.newPage();
      await expect(async () => {
        await manager.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      }).toPass({ timeout: 15_000 });
      expect(await restarted).toBeTruthy();
      const stale = await page.evaluate(async ({ rp, id }) => {
        const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 1500);
        try {
          await navigator.credentials.get({ signal: abort.signal, publicKey: { challenge: new Uint8Array(32).fill(63),
            rpId: rp, allowCredentials: [{ type: 'public-key', id: Uint8Array.from(atob(id.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) }], timeout: 1000 } });
          return 'unexpected-signature';
        } catch (error) { return { name: (error as Error).name, message: (error as Error).message }; } finally { clearTimeout(timer); }
      }, { rp, id: registered.id });
      expect(stale).toMatchObject({ name: 'NotAllowedError', message: expect.stringContaining('刷新当前网站页面') });
      await expect(page.locator('#monica-passkey-notice-host')).toHaveCount(1);
      await expect(page.locator('#monica-passkey-prompt-host')).toHaveCount(0);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addStyleTag({ content: 'html { font-size: 150%; }' });
      await page.screenshot({ path: info.outputPath('stale-page-notice.png') });
      await page.keyboard.press('Escape');
      await expect(page.locator('#monica-passkey-notice-host')).toHaveCount(0);
      const state = await manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_STATUS' }));
      if (state.data === 'locked') expect(await manager.evaluate(password => chrome.runtime.sendMessage({ type: 'VAULT_UNLOCK', masterPassword: password }), password)).toMatchObject({ ok: true });
      await page.reload(); await cdp.detach();
    }
    const challenge = Buffer.alloc(32, 22).toString('base64url');
    // Current browsers materialize credProps:false even for an empty extensions object.
    const assertion = page.evaluate(async ({ challenge, rp, id }) => {
      try {
        const options = PublicKeyCredential.parseRequestOptionsFromJSON({ challenge, rpId: rp,
          allowCredentials: [{ type: 'public-key', id }], extensions: {} });
        const credential = await navigator.credentials.get({ publicKey: options }) as PublicKeyCredential;
        return { ok: true, result: credential.toJSON() };
      } catch (error) { return { ok: false, error: String(error) }; }
    }, { challenge, rp, id: registered.id });
    await completeUserVerification(context, password, undefined, async () => {
      await expect(page.locator('#monica-passkey-prompt-host')).toHaveCount(1);
      await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
    });
    const signed = await assertion;
    expect(signed.ok, signed.error).toBe(true);
    const result = signed.result as { id: string; response: { clientDataJSON: string; authenticatorData: string; signature: string } };
    expect(result.id).toBe(registered.id);
    const client = Buffer.from(result.response.clientDataJSON, 'base64url');
    const auth = Buffer.from(result.response.authenticatorData, 'base64url');
    expect(JSON.parse(client.toString())).toMatchObject({ type: 'webauthn.get', origin: `https://${rp}`, challenge });
    expect(auth.subarray(0, 32)).toEqual(createHash('sha256').update(rp).digest());
    expect(auth[32] & 5).toBe(5);
    expect(verify('sha256', Buffer.concat([auth, createHash('sha256').update(client).digest()]), publicKey,
      Buffer.from(result.response.signature, 'base64url'))).toBe(true);
  } finally { await cleanup(); }
});
