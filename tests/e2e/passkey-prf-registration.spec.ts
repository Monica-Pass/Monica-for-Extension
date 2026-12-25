import { chromium, test, expect, type Page, type BrowserContext } from '@playwright/test';
import { createHash, createHmac, createPublicKey, verify } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';
import { completeUserVerification } from './fixtures/passkey-verification';
import { unpackPasskeyMaterial } from '../../src/passkey/extension-material';
import { createTransferExport, previewImport } from '../../src/manager/file-transfer';
import { BitwardenClient } from '../../src/providers/bitwarden/bitwarden-client';
import { deriveBitwardenMasterKey, stretchBitwardenMasterKey } from '../../src/providers/bitwarden/bitwarden-crypto';
import { buildKeePassFixture } from '../../src/providers/keepass/keepass-fixture';
import type { PasskeyItem } from '../../src/core/model';

const rp = 'prf.example.test', password = 'Synthetic PRF test password 335';
const filePassword = 'Synthetic ZIP test password 335';
const html = `<!doctype html><meta charset="utf-8"><button id="go">Continue</button><output id="status"></output><script>
  window.config = {}; window.response = null;
  const dec = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
  go.onclick = async () => {
    window.response = null; const state = document.querySelector('output'); state.textContent = 'pending';
    const cfg=window.config; const inputs={first:Uint8Array.of(0,255,17),second:new ArrayBuffer(0)};
    window.controller=new AbortController(); const challenge=new Uint8Array(32); crypto.getRandomValues(challenge);
    try {
      let c;
      if(cfg.get) {
        const extensions={prf:cfg.byId?{eval:{first:Uint8Array.of(1)},evalByCredential:{[cfg.id]:inputs}}:{eval:inputs}};
        c=await navigator.credentials.get({signal:controller.signal,publicKey:{challenge,rpId:'prf.example.test',allowCredentials:[{type:'public-key',id:dec(cfg.id)}],userVerification:'discouraged',extensions}});
      } else {
        const ext=cfg.mode==='no-request'?{}:cfg.mode==='raw'?{'hmac-secret':true}:cfg.mode==='invalid'?{prf:{evalByCredential:{}}}:{prf:{eval:inputs}};
        c=await navigator.credentials.create({signal:controller.signal,publicKey:{challenge,rp:{id:cfg.rp||'prf.example.test',name:'PRF fixture'},
          user:{id:Uint8Array.of(1),name:'synthetic',displayName:'Synthetic'},pubKeyCredParams:[{type:'public-key',alg:-7}],
          authenticatorSelection:{residentKey:'required',userVerification:'discouraged'},extensions:{credProps:true,...ext}}});
      }
      const ext=c.getClientExtensionResults();
      if(ext.prf?.results && (!(ext.prf.results.first instanceof ArrayBuffer)||!(ext.prf.results.second instanceof ArrayBuffer))) throw Error('PRF result is not a BufferSource');
      window.response=c.toJSON(); state.textContent='ok';
    } catch(e){state.textContent='error:'+e.name;}
  };
</script>`;
async function launchBrowser(profile: string, dist: string): Promise<BrowserContext> {
  const executablePath = process.env.MONICA_PRF_CHROME_EXECUTABLE;
  if (!executablePath) return launchTestContext(profile, {channel:'chromium',headless:true,locale:'zh-CN',
    args:[`--disable-extensions-except=${dist}`,`--load-extension=${dist}`]});
  // Installed Chrome loads unpacked extensions through its developer API in this isolated profile.
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless:true, locale:'zh-CN',
    ignoreDefaultArgs:['--disable-extensions'], args:['--enable-unsafe-extension-debugging'] });
  try {
    const tab = context.pages()[0] || await context.newPage();
    await tab.goto('chrome://extensions/');
    await tab.evaluate(() => new Promise<void>(resolve => (chrome as any).developerPrivate.updateProfileConfiguration({inDeveloperMode:true},resolve)));
    const cdp = await context.browser()!.newBrowserCDPSession();
    const { id } = await cdp.send('Extensions.loadUnpacked',{path:dist}); await cdp.detach();
    expect(id).toBe('lebnfedmijifofonogjdphpojihgohmc');
    return context;
  } catch (error) { await context.close(); throw error; }
}
async function message(page: Page, request: object) {
  const result = await page.evaluate(value => chrome.runtime.sendMessage(value), request);
  expect(result.ok, result.error).toBe(true);
  return result.data;
}
async function managerTab(context: BrowserContext) {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const page = await context.newPage(); await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  return page;
}
async function fixtureSite(context: BrowserContext) {
  await context.route('https://' + rp + '/**', route => route.fulfill({contentType:'text/html',body:html}));
  const page = await context.newPage(); await page.goto('https://' + rp + '/');
  return page;
}
async function start(page: Page, config: object) {
  await page.evaluate(value => { (window as any).config = value; }, config);
  await page.locator('#go').click();
}
async function approve(page: Page, get = false) {
  await expect(page.locator('#monica-passkey-prompt-host')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('monica-passkey-prompt-host');
  if (get) { await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); }
  await page.keyboard.press('Enter');
}
async function response(page: Page) {
  await expect(page.locator('#status')).toHaveText('ok');
  return page.evaluate(() => (window as any).response);
}
function matchesSignature(assertion: any, spki: string) {
  const auth = Buffer.from(assertion.response.authenticatorData, 'base64url');
  const client = Buffer.from(assertion.response.clientDataJSON, 'base64url');
  expect(auth.subarray(0,32)).toEqual(createHash('sha256').update(rp).digest());
  expect(auth[32] & 5).toBe(5);
  expect(JSON.parse(client.toString())).toMatchObject({ origin: 'https://' + rp, type: 'webauthn.get' });
  expect(verify('sha256', Buffer.concat([auth,createHash('sha256').update(client).digest()]), createPublicKey({key:Buffer.from(spki,'base64url'),format:'der',type:'spki'}), Buffer.from(assertion.response.signature,'base64url'))).toBe(true);
}
function oracle(seed: string) {
  const derive = (bytes: number[]) => createHmac('sha256', Buffer.from(seed, 'base64url'))
    .update(createHash('sha256').update('WebAuthn PRF\0').update(Buffer.from(bytes)).digest()).digest('base64url');
  return { first: derive([0,255,17]), second: derive([]) };
}

test('PRF registration follows the manager preference, preserves old keys and binds results to the ceremony', async ({}, info) => {
  test.setTimeout(150000);
  const dist = path.resolve(process.env.MONICA_UX_EXTENSION || 'dist');
  const context = await launchBrowser(info.outputPath('profile'), dist);
  try {
    const manager = await managerTab(context);
    if (process.env.MONICA_PRF_EXPECT_BUILD) {
      expect((await message(manager,{type:'RUNTIME_INFO'})).buildId).toBe(process.env.MONICA_PRF_EXPECT_BUILD);
    }
    await message(manager, {type:'VAULT_SETUP', masterPassword:password});
    await manager.reload(); await manager.getByRole('button',{name:'设置与备份',exact:true}).click();
    const toggle = manager.getByRole('switch',{name:'为新 Passkey 启用 PRF'});
    await expect(toggle).toBeEnabled(); await expect(toggle).not.toBeChecked();
    const suffix = manager.getByLabel('KeePass Passkey 标题后缀', { exact: true });
    await expect(suffix).toHaveValue('(Passkey)');
    for (const value of [' · PK', '']) {
      await suffix.fill(value);
      await manager.locator('.passkey-suffix-row').getByRole('button', { name: '保存', exact: true }).click();
      await expect.poll(async () => (await message(manager, { type: 'VAULT_HOME_GET' })).keePassPasskeyTitleSuffix).toBe(value);
      await manager.reload();
      await manager.getByRole('button',{name:'设置与备份',exact:true}).click();
      await expect(suffix).toHaveValue(value);
      await expect(toggle).not.toBeChecked();
    }
    const site = await fixtureSite(context);
    const rows = ():Promise<PasskeyItem[]> => message(manager,{type:'VAULT_LIST_ITEMS'});
    await start(site,{mode:'off'}); await approve(site);
    const ordinary = await response(site); expect(ordinary.clientExtensionResults).toEqual({credProps:{rk:true},prf:{enabled:false}});
    await toggle.click(); await expect(toggle).toBeChecked();
    for (const mode of ['no-request','raw']) {
      await start(site,{mode}); await approve(site);
      expect((await response(site)).clientExtensionResults).toEqual({credProps:{rk:true}});
    }
    const old = new Map((await rows()).map(item => [item.id,item.privateKeyPkcs8]));
    for (const material of old.values()) expect(unpackPasskeyMaterial(material!).fields).toBeUndefined();
    await start(site,{mode:'invalid'}); await expect(site.locator('#status')).toHaveText('error:NotSupportedError');
    await start(site,{rp:'other.example.test'}); await expect(site.locator('#status')).toContainText('error:');
    for (const mode of ['cancel','lock']) {
      await start(site,{mode}); const popup = context.waitForEvent('page'); await approve(site);
      const verification = await popup; await verification.locator('#password').waitFor();
      if (mode === 'cancel') await site.evaluate(() => (window as any).controller.abort());
      else await message(manager,{type:'VAULT_LOCK'});
      await expect(site.locator('#status')).toContainText('error:');
      expect(await site.evaluate(() => (window as any).response)).toBeNull();
      await verification.close().catch(() => undefined);
      if (mode === 'lock') await message(manager,{type:'VAULT_UNLOCK',masterPassword:password});
      expect((await rows()).length).toBe(3);
    }
    await start(site,{mode:'enabled'});
    expect(await completeUserVerification(context,password,undefined,()=>approve(site))).toBe(true);
    const registration = await response(site), item = (await rows()).find(row=>row.credentialId===registration.id)!;
    const seeds = unpackPasskeyMaterial(item.privateKeyPkcs8!).fields!.hmacCredentials!;
    const results = oracle(seeds.credWithUV);
    expect(registration.clientExtensionResults).toEqual({credProps:{rk:true},prf:{enabled:true,results}});
    expect(Buffer.from(registration.response.authenticatorData,'base64url')[32] & 4).toBe(4);
    const stored = await manager.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null),await chrome.storage.session.get(null)]));
    for (const value of [seeds.credWithUV,seeds.credWithoutUV,results.first,results.second]) expect(stored.includes(value)).toBe(false);
    // Re-open the settings page after the lock to exercise loading the durable preference.
    await manager.reload(); await manager.getByRole('button',{name:'设置与备份',exact:true}).click();
    await expect(toggle).toBeChecked(); await toggle.focus(); await toggle.press('Space'); await expect(toggle).not.toBeChecked();
    const root = process.env.MONICA_PRF_INTEROP_DIR;
    if (root) {
      const output = await createTransferExport([item],'zip',filePassword);
      await writeFile(path.join(root,'browser.enc.zip'),output.bytes);
      await writeFile(path.join(root,'browser-public.json'),JSON.stringify({id:item.credentialId,spki:item.publicKey,
        first:createHash('sha256').update(Buffer.from(results.first,'base64url')).digest('hex'),second:createHash('sha256').update(Buffer.from(results.second,'base64url')).digest('hex')}));
      await toggle.locator('xpath=ancestor::*[contains(@class,"settings-control")][1]').screenshot({path:path.join(root,'settings.png')});
    }
    for (const byId of [false,true]) {
      await start(site,{get:true,id:registration.id,byId});
      expect(await completeUserVerification(context,password,undefined,()=>approve(site,true))).toBe(true);
      const assertion=await response(site); expect(assertion.clientExtensionResults).toEqual({prf:{results}});
      matchesSignature(assertion,registration.response.publicKey);
    }
    for (const row of await rows()) if (old.has(row.id)) expect(row.privateKeyPkcs8 === old.get(row.id)).toBe(true);
    // An opt-in Android fixture is an encrypted file generated from synthetic data only.
    if (process.env.MONICA_PRF_ANDROID_INPUT && root) {
      const imported = await previewImport({name:'android.zip',bytes:new Uint8Array(await readFile(path.join(root,'android.enc.zip'))),password:filePassword});
      expect(imported.items).toHaveLength(1);
      const incoming = imported.items[0];
      expect(incoming.kind === 'passkey' && incoming.sourceMode === 'browser-local' && incoming.algorithm === -7).toBe(true);
      await message(manager,{type:'VAULT_IMPORT_ITEMS',items:imported.items});
      const expected=JSON.parse(await readFile(path.join(root,'android-public.json'),'utf8'));
      await start(site,{get:true,id:expected.id,byId:true});
      expect(await completeUserVerification(context,password,undefined,()=>approve(site,true))).toBe(true);
      const signed=await response(site); matchesSignature(signed,expected.spki);
      for(const name of ['first','second']) expect(createHash('sha256').update(Buffer.from(signed.clientExtensionResults.prf.results[name],'base64url')).digest('hex')).toBe(expected[name]);
      const returned = (await rows()).find(row=>row.credentialId===expected.id)!;
      expect(Buffer.from(returned.publicKey,'base64url').equals(Buffer.from(expected.spki,'base64url'))).toBe(true);
      const output = await createTransferExport([returned],'zip',filePassword);
      await writeFile(path.join(root,'android-return.enc.zip'),output.bytes);
    }
    // Select a real Bitwarden writer backed by a synthetic account; the opt-in must not create seeds there.
    const host='https://bw.prf.example.test', email='fixture@example.test', secret='synthetic account password';
    const keys={encKey:new Uint8Array(32).fill(4),macKey:new Uint8Array(32).fill(5)};
    const wrapped=await new BitwardenClient().protectVaultKey(keys,await stretchBitwardenMasterKey(await deriveBitwardenMasterKey(secret,email,{type:0,iterations:10000})),new Uint8Array(16));
    await context.route(host+'/**', route=>{
      const url=new URL(route.request().url());
      const data=url.pathname.endsWith('/prelogin/password')?{Kdf:0,KdfIterations:10000}:url.pathname.endsWith('/connect/token')?{access_token:'synthetic-access',refresh_token:'synthetic-refresh',expires_in:3600,Key:wrapped}:url.pathname.endsWith('/sync')?{Profile:{Id:'synthetic-user'},Ciphers:[]}:undefined;
      return data?route.fulfill({json:data}):route.abort();
    });
    await message(manager,{type:'VAULT_PASSKEY_PRF_CREATION_SET',enabled:true});
    const account=await message(manager,{type:'BITWARDEN_LOGIN',name:'Synthetic BW',vaultUrl:host,email,masterPassword:secret,isDefaultSaveTarget:true});
    await start(site,{mode:'enabled'}); await approve(site);
    const bw=await response(site); expect(bw.clientExtensionResults).toEqual({credProps:{rk:true},prf:{enabled:false}});
    const bwRow=(await rows()).find(row=>row.credentialId===bw.id)!;
    expect(bwRow.providerRefs[0].providerId).toBe(account.providerId);
    expect(unpackPasskeyMaterial(bwRow.privateKeyPkcs8!).fields).toBeUndefined();
  } finally { await context.close(); }
});

for (const kind of ['mdbx2','keepass'] as const) {
  test(`new PRF credentials retain their signature and both results in a reopened ${kind} database`, async ({}, info) => {
    const dist = path.resolve(process.env.MONICA_UX_EXTENSION || 'dist');
    let context = await launchBrowser(info.outputPath('profile'), dist);
    try {
      let manager = await managerTab(context);
      await message(manager,{type:'VAULT_SETUP',masterPassword:password});
      const db = { name:'Synthetic PRF store', password:'Synthetic database password', isDefaultSaveTarget:true };
      const fileName = 'prf.kdbx';
      const { account } = kind === 'mdbx2' ? await message(manager,{type:'MDBX2_VAULT_CREATE',input:db}) :
        await message(manager,{type:'KEEPASS_OPEN',input:{...db,fileName,file:Buffer.from(await buildKeePassFixture({...db, entries:[]})).toString('base64')}});
      await message(manager,{type:'VAULT_PASSKEY_PRF_CREATION_SET',enabled:true});
      let site = await fixtureSite(context);
      await start(site,{});
      expect(await completeUserVerification(context,password,undefined,()=>approve(site))).toBe(true);
      const registration = await response(site);
      const results = registration.clientExtensionResults.prf.results;
      expect(registration.clientExtensionResults.prf.enabled).toBe(true);
      let providerId = account.id;
      await message(manager,{type:'PROVIDER_SYNC',providerId});
      const stored = (await message(manager,{type:'VAULT_LIST_ITEMS'}) as PasskeyItem[]).find(i=>i.credentialId===registration.id)!;
      const ref = stored.providerRefs.find(r=>r.providerId===providerId);
      expect(Boolean(ref?.remoteId)).toBe(true);
      const seeds = unpackPasskeyMaterial(stored.privateKeyPkcs8!).fields!.hmacCredentials!;
      expect(oracle(seeds.credWithUV)).toEqual(results);
      await message(manager,{type:'VAULT_PASSKEY_PRF_CREATION_SET',enabled:false});
      if (kind === 'mdbx2') {
        await message(manager,{type:'MDBX2_VAULT_LOCK',providerId});
        await message(manager,{type:'MDBX2_VAULT_OPEN',input:{providerId,name:db.name,
          source:{kind:'vault',handle:account.config.vaultHandle},credential:{method:'password',password:db.password}}});
        const object = await message(manager,{type:'MDBX2_OBJECT_REVEAL',providerId,objectId:ref!.remoteId});
        const payload = JSON.parse(object.payloadJson);
        expect(payload.credential_id).toBe(registration.id);
        const persisted = payload.fido2_extensions.hmacCredentials;
        expect(persisted.credWithUV === seeds.credWithUV && persisted.credWithoutUV === seeds.credWithoutUV).toBe(true);
        expect(payload.private_key_alias === unpackPasskeyMaterial(stored.privateKeyPkcs8!).key).toBe(true);
      } else {
        const {file} = await message(manager,{type:'KEEPASS_EXPORT_FILE',providerId});
        await context.close();
        context = await launchBrowser(info.outputPath('fresh-profile'), dist);
        manager = await managerTab(context);
        await message(manager,{type:'VAULT_SETUP',masterPassword:password});
        expect(await message(manager,{type:'VAULT_LIST_ITEMS'})).toHaveLength(0);
        providerId = (await message(manager,{type:'KEEPASS_OPEN',input:{...db,fileName,file}})).account.id;
        site = await fixtureSite(context);
      }
      await message(manager,{type:'PROVIDER_SYNC',providerId});
      const fromDatabase = (await message(manager,{type:'VAULT_LIST_ITEMS'}) as PasskeyItem[]).find(i=>i.credentialId===registration.id);
      expect(fromDatabase?.privateKeyPkcs8 === stored.privateKeyPkcs8).toBe(true);
      await start(site,{get:true,id:registration.id,byId:true});
      expect(await completeUserVerification(context,password,undefined,()=>approve(site,true))).toBe(true);
      const assertion = await response(site);
      expect(assertion.clientExtensionResults.prf.results).toEqual(results);
      matchesSignature(assertion,registration.response.publicKey);
    } finally { await context.close(); }
  });
}
