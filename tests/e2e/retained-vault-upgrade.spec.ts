import { DEFAULT_GENERATOR_PREFERENCES } from '../../src/core/generator-preferences';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHash, verify } from 'node:crypto';
import { completeUserVerification } from './fixtures/passkey-verification';
import { launchEdgeContext } from './fixtures/edge';
import { createEmptyVaultState, createLoginItem } from '../../src/core/model';
import { decryptVaultState, deriveVaultKey, encryptVaultState } from '../../src/security/vault-crypto';


async function launchUpgradeContext(profile:string,options:any) {
  if(!process.env.MONICA_RICH_CHROME) return launchEdgeContext(profile,options);
  const extension=options.args.find((arg:string)=>arg.startsWith('--load-extension=')).slice('--load-extension='.length);
  const chromeProfile=path.join(process.env.MONICA_RICH_CHROME_PROFILE!,createHash('sha256').update(profile).digest('hex').slice(0,16));
  const context=await chromium.launchPersistentContext(chromeProfile,{...options,headless:true,executablePath:process.env.MONICA_RICH_CHROME,ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging']});
  try {
    const page=context.pages()[0]||await context.newPage();await page.goto('chrome://extensions/');
    await page.evaluate(()=>new Promise<void>(resolve=>(chrome as any).developerPrivate.updateProfileConfiguration({inDeveloperMode:true},resolve)));
    const cdp=await context.browser()!.newBrowserCDPSession();await cdp.send('Extensions.loadUnpacked',{path:extension});await cdp.detach();await page.close();return context;
  } catch(error) {await context.close();throw error;}
}
async function send(page: Page, message: object) {
  const response = await page.evaluate(input => chrome.runtime.sendMessage(input), message);
  expect(response.ok, response.error).toBe(true); return response.data;
}
async function fingerprint(page: Page) {
  return page.evaluate(async () => {
    const envelope = await new Promise((resolve, reject) => {
      const open = indexedDB.open('monica-extension-secure-vault');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result, request = db.transaction('vault').objectStore('vault').get('primary');
        request.onsuccess = () => { resolve(request.result); db.close(); };
        request.onerror = () => { reject(request.error); db.close(); };
      };
    });
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(envelope))))].map(n => n.toString(16).padStart(2, '0')).join('');
  });
}

test('published vault retains every stored field, attachment and existing Passkey through an upgrade', async ({}, info) => {
  test.setTimeout(180_000);
  const stable = process.env.MONICA_UPDATE_STABLE_DIR;
  test.skip(!stable, 'Set MONICA_UPDATE_STABLE_DIR to a checksum-verified stable extension package');
  const root = path.resolve(process.env.MONICA_UPGRADE_EVIDENCE_ROOT || '.tmp'); await mkdir(root, { recursive: true });
  const fixture = await mkdtemp(path.join(root, 'unpacked-update-'));
  const original = path.join(fixture, 'original'), relocated = path.join(fixture, 'relocated');
  let context: BrowserContext | undefined;
  const profile = info.outputPath('profile');
  const options = (extension: string) => ({ locale: 'zh-CN', reducedMotion: 'reduce' as const,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  const password = 'synthetic unchanged upgrade password';
  const state = createEmptyVaultState();
  const provider = { id: 'upgrade-bw', kind: 'bitwarden' as const, name: 'Bitwarden retained', enabled: false, isDefaultSaveTarget: false,
    config: { authenticated: true, email: 'upgrade@example.test', deviceIdentifier: 'synthetic-fixed-device',
      accessToken: 'synthetic-access-token', refreshToken: 'synthetic-refresh-token', vaultKey: 'synthetic-vault-key' } };
  state.providers.push(provider);
  state.items.push(createLoginItem({ title: 'Retained login', username: 'synthetic-user', password: 'synthetic-login-secret', providerRefs: [{ providerId: provider.id, remoteId: 'synthetic-cipher' }] }));

  const base=(kind:string,title:string) => ({id:crypto.randomUUID(),kind,title,favorite:true,notes:'合成备注 🗝️\nsecond line',createdAt:'2026-11-18T00:00:00.000Z',updatedAt:'2026-11-18T00:00:00.000Z',providerRefs:[],categoryId:7,categoryName:'合成文件夹'});
  const note={...base('secure-note','Synthetic retained note'),content:'# 合成笔记\n正文 🔐',tags:['工作','合成'],isMarkdown:true,customFields:[{name:'note secret',value:'note-value',protected:true}]};
  const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const oldPasskey={...base('passkey','Synthetic retained Passkey'),credentialId:Buffer.alloc(32,53).toString('base64url'),rpId:'upgrade-key.example.test',rpName:'Synthetic Upgrade RP',userHandle:'AAEC_w',userName:'retained-user',userDisplayName:'Retained user',algorithm:-7,publicKey:pair.publicKey.export({type:'spki',format:'der'}).toString('base64'),privateKeyPkcs8:pair.privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),signCount:41,discoverable:true,sourceMode:'browser-local',backupEligible:false,backupState:false};
  Object.assign(state.items[0],{uris:['https://upgrade.example.test/a'],uriRules:[{uri:'https://upgrade.example.test/a',matchType:'exact'}],customFields:[{name:'duplicate',value:'秘密1',protected:true},{name:'duplicate',value:'visible',protected:false}],passwordHistory:[{password:'original-old-password',lastUsedAt:'2026-10-01T00:00:00.000Z'}],categoryId:7,categoryName:'合成文件夹',boundNoteEntryId:note.id});
  const loginVariants=['WIFI','SSH_KEY','GPG_KEY','API_KEY','BARCODE','STEAM_MAFILE'].map(loginType=>({...createLoginItem({title:'Synthetic '+loginType,password:'preserved-'+loginType}),loginType,customFields:[{name:'metadata',value:'00123',protected:true}]}));
  const address={fullName:'Synthetic person',company:'Test',streetAddress:'123 Test Street',apartment:'0001',city:'Test city',stateProvince:'State',postalCode:'00123',country:'TEST',phone:'000000',email:'synthetic@example.test'};
  state.items.push(...[note,oldPasskey,...loginVariants,
    {...base('totp','Retained OTP'),secret:'JBSWY3DPEHPK3PXP',issuer:'Synthetic',accountName:'otp@example.test',otpType:'TOTP',algorithm:'SHA1',digits:6,period:30},
    {...base('card','Retained card'),cardholderName:'Synthetic person',number:'4111111111111111',expiryMonth:'01',expiryYear:'2030',securityCode:'001',pin:'0000',customFields:[{name:'bank',value:'synthetic',protected:true}]},
    {...base('identity','Retained identity'),documentType:'OTHER',documentNumber:'SYNTH-0001',firstName:'Synthetic',middleName:'',lastName:'Person',fullName:'Synthetic Person',address,customFields:[]},
    {...base('billing-address','Retained address'),...address,customFields:[]},
    {...base('payment-account','Retained legacy payment'),paymentType:'OTHER',provider:'Synthetic',accountName:'Test',accountHolderName:'Synthetic Person',email:'test@example.test',phone:'000',username:'synthetic',accountId:'0001',maskedAccountNumber:'***0001',routingNumber:'00000',iban:'SYNTHETIC',swiftBic:'TEST',website:'https://pay.example.test',currency:'USD'},
    {...base('api-token','Retained API token'),provider:'Synthetic',apiBase:'https://api.example.test',token:'synthetic-api-secret',customFields:[{id:'a'.repeat(64),name:'api field',value:'synthetic-field',protected:true}],apiTokenPayload:'{"unknownFutureValue":["preserve",1]}'},
    {...base('opaque','Retained unknown item'),nativeType:'synthetic-future-type',payloadSchemaVersion:17,originalPayload:'{"future":[0,false,"秘密"]}',readOnlyReason:'Synthetic unknown format'},
    {...createLoginItem({title:'Retained trash',password:'trash-secret'}),deletedAt:'2026-11-18T00:00:00.000Z'},
    {...createLoginItem({title:'Retained archived',password:'archived-secret'}),archivedAt:'2026-11-18T00:00:00.000Z'}
  ] as any[]);
  const attachment=Buffer.from('Synthetic attachment bytes\u0000\u00ff🗃️');
  state.localItemAttachments=[{itemId:note.id,attachmentId:'synthetic-upgrade-attachment',fileName:'合成附件.bin',mediaType:'application/octet-stream',sizeBytes:attachment.length,sha256:createHash('sha256').update(attachment).digest('hex'),dataBase64:attachment.toString('base64'),protected:true}];
  state.localTransferFolders=[{categoryId:7,categoryName:'合成文件夹',origin:'synthetic-upgrade-folder'}];
  state.settings.autoLockMinutes=30;
  state.settings.autofillBlockedHosts=['blocked.example.test'];state.settings.saveBlockedHosts=['no-save.example.test'];
  for(const kind of ['monica-webdav','keepass'] as const) state.providers.push({id:'retained-'+kind,kind,name:'Retained '+kind,enabled:false,isDefaultSaveTarget:false,config:{url:'https://vault.example.test',username:'synthetic',password:'synthetic-source-password',fileName:'synthetic.kdbx'}});

  const { key, kdf } = await deriveVaultKey(password);
  const backup = { magic: 'MONICA_EXTENSION_BACKUP', version: 1, exportedAt: new Date().toISOString(), envelope: await encryptVaultState(state, key, kdf) };
  try {
    await cp(path.resolve(stable!), original, { recursive: true });
    context = await launchUpgradeContext(profile, options(original));
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).host, base = `chrome-extension://${id}`;
    const extensions = await context.newPage(); await extensions.goto('chrome://extensions/');
    await extensions.evaluate(() => (chrome as unknown as { developerPrivate: {
      updateProfileConfiguration: (config: { inDeveloperMode: boolean }) => Promise<void>;
    } }).developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
    const page = await context.newPage(); await page.goto(`${base}/index.html`);
    await send(page, { type: 'VAULT_RESTORE_ENCRYPTED', backup, backupPassword: password });

    async function exportedState(page:Page) {
      const exported=await send(page,{type:'VAULT_AUTHENTICATED_EXPORT',input:{format:'encrypted',masterPassword:password,backupPassword:password,confirmed:true}});
      const derived=await deriveVaultKey(password,exported.backup.envelope.kdf);return decryptVaultState(exported.backup.envelope,derived.key);
    }
    const preferences = { generator_preferences_v1: { ...DEFAULT_GENERATOR_PREFERENCES, selectedGenerator: 'PIN', pinLength: 10 }, 'monica.clipboard.preferences.v1': { enabled: true, seconds: 120 }, 'monica.autofill.inline.enabled': false };
    await page.evaluate(async preferences => { localStorage.setItem('monica.scheme', 'dark'); localStorage.setItem('monica.palette', 'ocean'); await chrome.storage.local.set(preferences); }, preferences);
    async function verifyPreferences(page: Page) {
      const observed = await page.evaluate(async keys => ({ scheme: localStorage.getItem('monica.scheme'), palette: localStorage.getItem('monica.palette'), values: await chrome.storage.local.get(keys) }), Object.keys(preferences));
      expect(observed).toEqual({ scheme: 'dark', palette: 'ocean', values: preferences });
    }
    const baseline=await exportedState(page);
    expect(baseline.items).toHaveLength(state.items.length);
    expect(baseline.localItemAttachments).toEqual(state.localItemAttachments);
    expect(baseline.items.find(item=>item.id===oldPasskey.id)).toMatchObject({privateKeyPkcs8:oldPasskey.privateKeyPkcs8,signCount:41});
    const before = await fingerprint(page), oldRuntime = await send(page, { type: 'RUNTIME_INFO' });
    expect(oldRuntime.version).toBe(process.env.MONICA_UPGRADE_BASE_VERSION || '1.0.105');

    // Deliberately leave the already-running old worker alive during file replacement.
    await cp(path.resolve(process.env.MONICA_UPGRADE_TARGET || 'dist'), original, { recursive: true, force: true });
    const updated = await context.newPage(); await updated.goto(`${base}/index.html`);
    const oldWorkerStillRunning = (await send(updated, { type: 'RUNTIME_INFO' })).buildId === oldRuntime.buildId;
    if (oldWorkerStillRunning) {
      const reload = updated.getByRole('button', { name: '重新加载扩展', exact: true });
      await expect(reload).toBeVisible();
      await reload.click().catch(error => { if (!updated.isClosed()) throw error; });
    }
    const reopened = await context.newPage();
    await expect(async () => {
      await reopened.goto(`${base}/index.html`);
      expect((await send(reopened, { type: 'RUNTIME_INFO' })).buildId).not.toBe(oldRuntime.buildId);
    }).toPass({ timeout: 20_000 });
    expect(await fingerprint(reopened)).toBe(before); await verifyPreferences(reopened);

    const wrong=await reopened.evaluate(()=>chrome.runtime.sendMessage({type:'VAULT_UNLOCK',masterPassword:'Wrong synthetic upgrade password'}));expect(wrong.ok).toBe(false);expect(await fingerprint(reopened)).toBe(before); await verifyPreferences(reopened);
    await send(reopened, { type: 'VAULT_UNLOCK', masterPassword: password });
    await reopened.reload();
    await expect(reopened.getByText('Synthetic retained note', { exact: true }).first()).toBeVisible();
    const exported = await send(reopened, { type: 'VAULT_AUTHENTICATED_EXPORT', input: { format: 'encrypted', masterPassword: password, backupPassword: password, confirmed: true } });
    const { key: exportKey } = await deriveVaultKey(password, exported.backup.envelope.kdf);
    const migratedFingerprint = await fingerprint(reopened);
    const after = await decryptVaultState(exported.backup.envelope, exportKey);
    expect(after.providers.find(value => value.id === provider.id)).toEqual(provider);
    for(const key of Object.keys(baseline).filter(key=>key!=='updatedAt')) expect((after as any)[key],key).toEqual((baseline as any)[key]);
    await context.close(); context = undefined;
    await cp(path.resolve(process.env.MONICA_UPGRADE_TARGET || 'dist'), relocated, { recursive: true });
    await writeFile(path.join(relocated, 'synthetic-location.txt'), 'relocated');
    context = await launchUpgradeContext(profile, options(relocated));
    const moved = await context.newPage(); await moved.goto(`${base}/index.html`);
    expect(await moved.evaluate(() => chrome.runtime.id)).toBe(id);
    expect(await moved.evaluate(() => fetch(chrome.runtime.getURL('synthetic-location.txt')).then(r => r.text()))).toBe('relocated');
    expect(await fingerprint(moved)).toBe(migratedFingerprint);
    await send(moved, { type: 'VAULT_UNLOCK', masterPassword: password });

    await verifyPreferences(moved);
    const cold=await exportedState(moved);
    await moved.reload();
    await expect(moved.getByText('Synthetic retained note', { exact: true }).first()).toBeVisible();
    for(const key of Object.keys(baseline).filter(key=>key!=='updatedAt')) expect((cold as any)[key],key).toEqual((baseline as any)[key]);
    const fresh=createLoginItem({title:'Saved after upgrade',password:'new-synthetic-secret'});await send(moved,{type:'VAULT_UPSERT_ITEM',item:fresh});
    const written=await exportedState(moved);
    for(const old of baseline.items) expect(written.items.find(item=>item.id===old.id)).toEqual(old);
    expect(written.localItemAttachments).toEqual(baseline.localItemAttachments);expect(written.providers).toEqual(baseline.providers);
    const rp=oldPasskey.rpId,challenge=Buffer.alloc(32,97).toString('base64url');
    await context.route('https://'+rp+'/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic upgrade RP</title>'}));
    const site=await context.newPage();await site.goto('https://'+rp+'/');
    const pending=site.evaluate(async ({rp,id,challenge})=>(await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON({challenge,rpId:rp,userVerification:'required',allowCredentials:[{type:'public-key',id}]})}) as PublicKeyCredential).toJSON(),{rp,id:oldPasskey.credentialId,challenge});
    await completeUserVerification(context,password,undefined,async()=>{await expect(site.locator('#monica-passkey-prompt-host')).toHaveCount(1);await site.keyboard.press('Tab');await site.keyboard.press('Tab');await site.keyboard.press('Enter');});
    const signed:any=await pending,client=Buffer.from(signed.response.clientDataJSON,'base64url'),auth=Buffer.from(signed.response.authenticatorData,'base64url');
    expect(signed.id).toBe(oldPasskey.credentialId);expect(JSON.parse(client.toString())).toMatchObject({type:'webauthn.get',origin:'https://'+rp,challenge});
    expect(auth.subarray(0,32)).toEqual(createHash('sha256').update(rp).digest());expect(auth[32]&5).toBe(5);expect(auth.readUInt32BE(33)).toBe(42);
    expect(verify('sha256',Buffer.concat([auth,createHash('sha256').update(client).digest()]),pair.publicKey,Buffer.from(signed.response.signature,'base64url'))).toBe(true);

    const evidencePath = info.outputPath('upgrade-results.json');
    await writeFile(evidencePath, JSON.stringify({
      extensionId: id, stableBuildId: oldRuntime.buildId,
      currentBuildId: (await send(moved, { type: 'RUNTIME_INFO' })).buildId,
      browser:process.env.MONICA_RICH_CHROME?'Chrome':'Edge', wrongPasswordRetainedOriginal:true, oldWorkerStillRunning, sameDirectoryPreserved: true, relocatedPreserved: true, itemCount:baseline.items.length, kinds:[...new Set(baseline.items.map(i=>i.kind))], attachments:baseline.localItemAttachments?.length, fullOldStateCompared:true, postUpgradeSavePreserved:true, retainedPasskeySignatureVerified:true,
      bitwardenConnectionPreserved: true, providerLoginPerformedAfterUpdate: false
    }, null, 2) + '\n');
    await info.attach('upgrade-results', { contentType: 'application/json', path: evidencePath });
  } finally {
    await context?.close();
    const resolved = await realpath(fixture);
    assert.equal(path.dirname(resolved).toLowerCase(), (await realpath(root)).toLowerCase(), 'Unexpected fixture parent');
    assert(path.basename(resolved).startsWith('unpacked-update-'), 'Unexpected fixture name');
    if (process.env.MONICA_E2E_RETAIN_FIXTURES !== '1') await rm(resolved, { recursive: true, force: true, maxRetries: 3 });
  }
});


test('stable device-key users retain their key and items after a cold upgrade',async({},info)=>{
  test.skip(!process.env.MONICA_UPDATE_STABLE_DIR, 'Set MONICA_UPDATE_STABLE_DIR to a checksum-verified published package');
  const base=path.resolve(process.env.MONICA_UPGRADE_EVIDENCE_ROOT || '.tmp');await mkdir(base,{recursive:true});const fixture=await mkdtemp(path.join(base,'unpacked-device-update-'));
  const installed=path.join(fixture,'installed');await cp(process.env.MONICA_UPDATE_STABLE_DIR!,installed,{recursive:true});
  const profile=info.outputPath('device-profile');
  const options={locale:'zh-CN',args:['--disable-extensions-except='+installed,'--load-extension='+installed]};
  let context=await launchUpgradeContext(profile,options);
  try {
    let worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const id=new URL(worker.url()).host,url='chrome-extension://'+id+'/index.html';
    let page=await context.newPage();await page.goto(url);
    await send(page,{type:'VAULT_SETUP',masterPassword:''});
    const items=[createLoginItem({title:'Device-key retained login',username:'synthetic-device-user',password:'synthetic-device-secret'}),createLoginItem({title:'Device-key second login',password:'another-synthetic-secret'})];
    await send(page,{type:'VAULT_IMPORT_ITEMS',items});const expected=await send(page,{type:'VAULT_LIST_ITEMS'}),oldRuntime=await send(page,{type:'RUNTIME_INFO'});
    const before=await fingerprint(page);await context.close();
    await cp(path.resolve(process.env.MONICA_UPGRADE_TARGET||'dist'),installed,{recursive:true,force:true});
    context=await launchUpgradeContext(profile,options);worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');expect(new URL(worker.url()).host).toBe(id);
    page=await context.newPage();await page.goto(url);
    if((await send(page,{type:'RUNTIME_INFO'})).buildId===oldRuntime.buildId) {
      await page.evaluate(()=>chrome.runtime.reload()).catch(()=>{});page=await context.newPage();
      await expect(async()=>{await page.goto(url);expect((await send(page,{type:'RUNTIME_INFO'})).buildId).not.toBe(oldRuntime.buildId);}).toPass({timeout:20000});
    }
    expect(await fingerprint(page)).toBe(before);await send(page,{type:'VAULT_UNLOCK',masterPassword:''});
    expect(await send(page,{type:'VAULT_LIST_ITEMS'})).toEqual(expected);await send(page,{type:'VAULT_LOCK'});await context.close();
    context=await launchUpgradeContext(profile,options);page=await context.newPage();await page.goto(url);await send(page,{type:'VAULT_UNLOCK',masterPassword:''});
    expect(await send(page,{type:'VAULT_LIST_ITEMS'})).toEqual(expected);
    await writeFile(info.outputPath('device-upgrade-results.json'),JSON.stringify({browser:process.env.MONICA_RICH_CHROME?'Chrome':'Edge',extensionId:id,stableBuildId:oldRuntime.buildId,currentBuildId:(await send(page,{type:'RUNTIME_INFO'})).buildId,deviceKeyPreserved:true,originalPrimaryUnchanged:true,coldRead:true,items:expected.length},null,2));
  } finally {await context.close();}
});
