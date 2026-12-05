import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';
import { createPrivateKey, createPublicKey, createHash, verify } from 'node:crypto';
import { launchEdgeContext } from './fixtures/edge';
import { completeUserVerification } from './fixtures/passkey-verification';
import { android333Material, android333CredentialId, android333Pkcs8, android333PrfInput, android333PrfSecond, android333Ciphertext } from '../fixtures/android333-passkey';
import { androidRecordToItem } from '../../src/providers/webdav/android-backup-codec';

async function selectFirst(page: Page) {
  await expect(page.locator('#monica-passkey-prompt-host')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('monica-passkey-prompt-host');
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
}
test('Android 333 imported extensions work through navigator.credentials.get and survive lock and unlock', async ({}, testInfo) => {
  let context: BrowserContext | undefined;
  try {
    const extensionPath = path.resolve('dist');
    context = await launchEdgeContext(testInfo.outputPath('android333'), { channel: 'chromium', headless: true, locale: 'zh-CN', args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`] });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const manager = await context.newPage(); await manager.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    const password = 'synthetic Android 333 master password';
    expect(await manager.evaluate(password => chrome.runtime.sendMessage({ type: 'VAULT_SETUP', masterPassword: password }), password)).toMatchObject({ ok: true });
    const imported = androidRecordToItem('passkeys/import.json', { credentialId: android333CredentialId, rpId: 'rp.monica.test', rpName: 'Imported', userId: 'dXNlcg', userName: 'Synthetic', privateKeyAlias: android333Material, publicKeyAlgorithm: -7, signCount: 0, isDiscoverable: true, isUserVerificationRequired: false }, 'synthetic', { allowPortablePasskeys: true })!;
    imported.providerRefs = [];
    expect(await manager.evaluate(item => chrome.runtime.sendMessage({ type: 'VAULT_IMPORT_ITEMS', items: [item] }), imported)).toMatchObject({ ok: true });
    await context.route('https://rp.monica.test/**', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><button id="go">Authenticate</button><output id="result"></output><script>
      const dec = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
      let mode = 'read'; let controller;
      go.onclick = async () => {
        controller = new AbortController(); result.textContent = 'pending';
        try {
          const extensions = mode === 'write' ? {largeBlob:{write:new Uint8Array([1,2,3])}} : {prf:{eval:{first:new Uint8Array(0)},evalByCredential:{'${android333CredentialId}':{first:dec('${android333PrfInput}'),second:new Uint8Array(0)}}},getCredBlob:true,largeBlob:{read:true}};
          const credential = await navigator.credentials.get({signal:controller.signal,publicKey:{challenge:new Uint8Array(32).fill(7),rpId:'rp.monica.test',allowCredentials:[{type:'public-key',id:dec('${android333CredentialId}')}],userVerification:'discouraged',extensions}});
          const ext = credential.getClientExtensionResults();
          if (mode !== 'write') {
            if (!(ext.prf.results.first instanceof ArrayBuffer) || !(ext.getCredBlob instanceof ArrayBuffer) || !(ext.largeBlob.blob instanceof ArrayBuffer)) throw new Error('Not BufferSource outputs');
            const key = await crypto.subtle.importKey('raw',ext.prf.results.first,'AES-GCM',false,['decrypt']);
            const plaintext = await crypto.subtle.decrypt({name:'AES-GCM',iv:Uint8Array.from({length:12},(_,i)=>i),additionalData:new TextEncoder().encode('rp.monica.test')},key,dec('${android333Ciphertext}'));
            window.plaintext = new TextDecoder().decode(plaintext);
          }
          window.received = credential.toJSON(); result.textContent = 'ok';
        } catch(e) { result.textContent = 'error:'+e.name; }
      };
    </script>` }));
    const page = await context.newPage(); await page.goto('https://rp.monica.test/');
    await page.locator('#go').click();
    expect(await completeUserVerification(context, password, undefined, () => selectFirst(page))).toBe(true);
    await expect(page.locator('#result')).toHaveText('ok');
    expect(await page.evaluate('window.plaintext')).toBe('Before transfer: a readable vault.');
    const received = await page.evaluate('window.received') as { response: Record<string, string>; clientExtensionResults: any };
    expect(received.clientExtensionResults).toMatchObject({ prf: { results: { second: android333PrfSecond } }, getCredBlob: 'AP_-', largeBlob: { blob: 'aGVsbG8' } });
    const auth = Buffer.from(received.response.authenticatorData, 'base64url'); expect(auth[32] & 0x84).toBe(0x84);
    const pub = createPublicKey(createPrivateKey({ key: Buffer.from(android333Pkcs8, 'base64'), format: 'der', type: 'pkcs8' }).export({format:'pem',type:'pkcs8'}));
    expect(verify('sha256', Buffer.concat([auth, createHash('sha256').update(Buffer.from(received.response.clientDataJSON, 'base64url')).digest()]), pub, Buffer.from(received.response.signature, 'base64url'))).toBe(true);
    const storage = await manager.evaluate(async () => ({ local: await chrome.storage.local.get(null), session: await chrome.storage.session.get(null) }));
    expect(JSON.stringify(storage)).not.toContain('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8');
    expect(JSON.stringify(storage)).not.toContain(received.clientExtensionResults.prf.results.first);

    await page.evaluate("mode='write'"); await page.locator('#go').click();
    expect(await completeUserVerification(context, password, undefined, () => selectFirst(page))).toBe(true);
    await expect(page.locator('#result')).toHaveText('ok');
    expect(await page.evaluate('window.received.clientExtensionResults')).toEqual({ largeBlob: { written: false } });

    await page.evaluate("mode='read'; window.received=null"); await page.locator('#go').click();
    const popupEvent = context.waitForEvent('page'); await selectFirst(page); const popup = await popupEvent;
    await popup.waitForSelector('#password'); await page.evaluate('controller.abort()');
    await expect(page.locator('#result')).toHaveText('error:AbortError');
    expect(await page.evaluate('window.received')).toBeNull();
    await popup.close().catch(() => undefined);

    await page.locator('#go').click(); const lockPopupEvent = context.waitForEvent('page'); await selectFirst(page); const lockPopup = await lockPopupEvent;
    await lockPopup.waitForSelector('#password');
    expect(await manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LOCK' }))).toMatchObject({ ok: true });
    await expect(page.locator('#result')).toContainText('error:'); expect(await page.evaluate('window.received')).toBeNull();
    await lockPopup.close().catch(() => undefined);
    expect(await manager.evaluate(password => chrome.runtime.sendMessage({ type: 'VAULT_UNLOCK', masterPassword: password }), password)).toMatchObject({ ok: true });
    const retained = await manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_LIST_ITEMS' }));
    expect(retained.data[0].privateKeyPkcs8).toBe(android333Material);
    await page.locator('#go').click(); expect(await completeUserVerification(context, password, undefined, () => selectFirst(page))).toBe(true);
    await expect(page.locator('#result')).toHaveText('ok');
  } finally { await context?.close(); }
});
