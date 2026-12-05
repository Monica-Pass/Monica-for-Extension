import { expect, test, type Page, type TestInfo } from '@playwright/test';
import path from 'node:path';
import { launchEdgeContext } from './fixtures/edge';
import { dialogContent, openContentSection, chooseOption } from './fixtures/material';
import { createEmptyVaultState } from '../../src/core/model';
import { deriveVaultKey, encryptVaultState } from '../../src/security/vault-crypto';

const master = 'Synthetic UI followup password';
const raw = '[{"credentialId":"synthetic-private-id","rpId":"studio.example.test","rpName":"设计工作室","userName":"design@example.test","userDisplayName":"Monica Design","future":900719925474099312345},{"credentialId":"synthetic-second-id","rpId":"accounts.example.test","rpName":"团队账号","userName":"team@example.test"}]';
async function send(page: Page, request: object) {
  const result = await page.evaluate(request => chrome.runtime.sendMessage(request), request);
  expect(result.ok, result.error).toBe(true); return result.data;
}
async function open(info: TestInfo) {
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: {width:1180,height:950}, args: [`--disable-extensions-except=${extension}`,`--load-extension=${extension}`] });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await send(page,{type:'VAULT_SETUP',masterPassword:master});
  const common = {kind:'login',favorite:false,notes:'',createdAt:'2026-12-05T05:00:00Z',updatedAt:'2026-12-05T05:00:00Z',providerRefs:[],customFields:[],uris:['https://studio.example.test'],password:'Synthetic password',username:'design@example.test'};
  await send(page,{type:'VAULT_IMPORT_ITEMS',items:[{...common,id:'bindings-review',title:'工作室账号',passkeyBindings:raw},{...common,id:'sso-review',title:'SSO 工作台',loginType:'SSO',ssoProvider:'GOOGLE'}]});
  await page.reload(); return {context,page};
}

test('binding summaries reveal per field, remask on collapse, retain draft and unknown metadata', async ({},info) => {
  const {context,page}=await open(info);
  try {
    await page.getByRole('button',{name:'查看工作室账号详情',exact:true}).click();
    const row=page.locator('.binding-row').first();
    await expect(page.locator('.binding-row')).toHaveCount(2);
    await expect(row.locator('.protected-value')).toHaveCount(0);
    await page.locator('.passkey-bindings').scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath('bindings-collapsed.png')});
    await row.locator('summary').focus(); await page.keyboard.press('Enter');
    await expect(row.locator('.protected-value')).toHaveCount(5);
    await expect(row).not.toContainText('synthetic-private-id');
    await row.getByRole('button',{name:'显示凭据 ID',exact:true}).click();
    await expect(row).toContainText('synthetic-private-id');
    await row.locator('summary').click(); await expect(row.locator('.protected-value')).toHaveCount(0);
    await row.locator('summary').click(); await expect(row).not.toContainText('synthetic-private-id');
    await page.evaluate(()=>{Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async(value:string)=>{(window as any).copiedValue=value;}});});
    await row.getByRole('button',{name:'复制网站域名（RP ID）',exact:true}).click();
    expect(await page.evaluate(()=>(window as any).copiedValue)).toBe('studio.example.test');
    await expect(row.getByText('已复制',{exact:true})).toBeVisible();
    await row.scrollIntoViewIfNeeded(); await page.screenshot({path:info.outputPath('bindings-expanded.png')});
    await dialogContent(page,{name:/工作室账号/}).getByRole('button',{name:'编辑',exact:true}).click();
    const section=await openContentSection(page,'两步验证');
    const editRow=section.locator('.binding-row').first();
    await editRow.locator('summary').click(); await editRow.getByRole('button',{name:'编辑绑定元数据',exact:true}).click();
    await editRow.getByLabel('网站名称',{exact:true}).fill('工作室新名称');
    await editRow.locator('summary').click(); await editRow.locator('summary').click();
    await expect(editRow.getByLabel('网站名称',{exact:true})).toHaveValue('工作室新名称');
    await editRow.getByRole('button',{name:'保存绑定草稿',exact:true}).click();
    await section.getByRole('button',{name:'添加绑定元数据',exact:true}).click();
    const newRow=section.locator('.binding-row').last(); await expect(newRow.locator('.binding-body')).toBeVisible();
    await newRow.getByRole('button',{name:'编辑绑定元数据',exact:true}).click();
    await newRow.getByLabel('网站域名（RP ID）',{exact:true}).fill('new.example.test');
    await newRow.getByRole('button',{name:'保存绑定草稿',exact:true}).click();
    page.once('dialog',dialog=>dialog.dismiss()); await newRow.getByRole('button',{name:'移除绑定',exact:true}).click();
    await expect(section.locator('.binding-row')).toHaveCount(3);
    await section.getByRole('button',{name:'完成',exact:true}).click();
    await page.getByRole('button',{name:'加密保存',exact:true}).click();
    await expect(page.locator('#login-item-form')).toHaveCount(0);
    const item=await send(page,{type:'VAULT_GET_ITEM',itemId:'bindings-review'});
    expect(item.passkeyBindings).toContain('900719925474099312345');
    expect(JSON.parse(item.passkeyBindings)).toHaveLength(3); expect(JSON.parse(item.passkeyBindings)[0].rpName).toBe('工作室新名称');
    await page.getByRole('button',{name:'查看工作室账号详情',exact:true}).click();
    await page.locator('.binding-row').first().locator('summary').click();
    for (const [palette,scheme,width,scale] of [['monica','light',1180,100],['monica','dark',320,200],['nothing','dark',320,200],['sakura','light',390,150]] as const) {
      await page.evaluate(({palette,scheme})=>{localStorage.setItem('monica.palette',palette);localStorage.setItem('monica.scheme',scheme);},{palette,scheme});
      await page.setViewportSize({width,height:950});await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme',scheme);await expect(page.locator('html')).toHaveAttribute('data-palette',palette);
      await page.evaluate(scale=>{document.documentElement.style.fontSize=`${scale}%`;},scale);
      await page.getByRole('button',{name:'查看工作室账号详情',exact:true}).click();await page.locator('.binding-row').first().locator('summary').click();
      const fields=page.locator('.binding-row').first().locator('.protected-value');
      for(const field of await fields.all()) expect(await field.evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
      for(const button of await fields.getByRole('button').all()) await button.click({trial:true});
      await page.locator('.binding-row').first().scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath(`bindings-${palette}-${scheme}-${width}-${scale}.png`)});
    }
    await send(page,{type:'VAULT_LOCK'});await expect(page.locator('.passkey-bindings')).toHaveCount(0);
  }finally{await context.close();}
});

test('account association remains selectable and removable in the actual SSO editor',async({},info)=>{
  const {context,page}=await open(info);
  try{
    await page.getByRole('button',{name:'查看SSO 工作台详情',exact:true}).click();
    await dialogContent(page,{name:/SSO 工作台/}).getByRole('button',{name:'编辑',exact:true}).click();
    await chooseOption(page.getByRole('combobox',{name:'关联账号',exact:true}),'password:bindings-review');
    await page.getByRole('button',{name:'加密保存',exact:true}).click();await expect(page.locator('#login-item-form')).toHaveCount(0);
    expect(await send(page,{type:'VAULT_GET_ITEM',itemId:'sso-review'})).toMatchObject({ssoRefLogicalId:'password:bindings-review'});
    await page.getByRole('button',{name:'查看SSO 工作台详情',exact:true}).click();await dialogContent(page,{name:/SSO 工作台/}).getByRole('button',{name:'编辑',exact:true}).click();
    await page.getByRole('button',{name:'解除账号关联',exact:true}).click();
    await page.getByRole('button',{name:'加密保存',exact:true}).click();await expect(page.locator('#login-item-form')).toHaveCount(0);
    expect((await send(page,{type:'VAULT_GET_ITEM',itemId:'sso-review'})).ssoRefLogicalId).toBeFalsy();
  }finally{await context.close();}
});

test('recovery list presents protected and removable copies, labelled passwords and cancellation',async({},info)=>{
  const {context,page}=await open(info);
  try{
    const state=createEmptyVaultState();state.providers.push({id:'ui-recovery',kind:'keepass',name:'恢复副本示例',enabled:true,isDefaultSaveTarget:false,config:{sourceMode:'webdav'}});
    const {key,kdf}=await deriveVaultKey(master);
    await send(page,{type:'VAULT_RESTORE_ENCRYPTED',backup:{magic:'MONICA_EXTENSION_BACKUP',version:1,exportedAt:'2026-12-05T05:00:00Z',envelope:await encryptVaultState(state,key,kdf)},backupPassword:master,replaceExisting:true,currentPassword:master});
    // Controlled summaries exercise production UI. This does not claim remote export acceptance.
    await page.addInitScript(()=>{
      const send=chrome.runtime.sendMessage.bind(chrome.runtime);
      (window as any).recoveryCommands=[];
      const copies=[{providerId:'ui-recovery',operationId:'protected',intentTag:'a'.repeat(64),createdAt:'2026-12-05T05:00:00Z',canDelete:false},{providerId:'ui-recovery',operationId:'removable',intentTag:'b'.repeat(64),createdAt:'2026-12-04T05:00:00Z',canDelete:true}];
      chrome.runtime.sendMessage=(async (request:any)=>{
        if(request.type==='VAULT_KEEPASS_PROJECT_RECOVERY_LIST')return {ok:true,data:copies};
        if(request.type==='VAULT_KEEPASS_PROJECT_RECOVERY_DELETE') { (window as any).recoveryCommands.push(request);copies.splice(copies.findIndex(c=>c.operationId===request.operationId),1);return {ok:true,data:{deleted:true}}; }
        if(request.type==='VAULT_KEEPASS_PROJECT_RECOVERY_EXPORT_BEGIN') { (window as any).recoveryCommands.push(request);return {ok:false,error:'Synthetic export boundary'}; }
        return send(request);
      }) as typeof chrome.runtime.sendMessage;
    });
    await page.reload();await page.getByRole('button',{name:'密码源',exact:true}).click();
    const recovery=page.locator('[data-recovery-copies]');await recovery.locator('[data-recovery-open]').click();
    const protectedRow=recovery.locator('[data-recovery-copy="protected"]'),removable=recovery.locator('[data-recovery-copy="removable"]');
    await expect(protectedRow.locator('[data-recovery-delete]')).toBeDisabled();
    await expect(removable.locator('[data-recovery-delete]')).toBeEnabled();
    await recovery.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('recovery-list.png')});
    await removable.locator('[data-recovery-export]').click();await expect(recovery.getByLabel('导出密码',{exact:true})).toBeFocused();
    await recovery.getByLabel('导出密码',{exact:true}).fill('Synthetic export password');await recovery.getByLabel('再次输入密码',{exact:true}).fill('different');
    await recovery.locator('[data-recovery-download]').click();await expect(recovery.getByRole('alert')).toContainText('请输入至少 8 个字符的相同密码');
    expect(await page.evaluate(()=>(window as any).recoveryCommands)).toEqual([]);
    await page.setViewportSize({width:320,height:950});await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
    expect(await recovery.evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
    await recovery.locator('[data-recovery-password]').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('recovery-export-320-200.png')});
    await recovery.locator('[data-recovery-cancel]').click();await expect(recovery.locator('[data-recovery-open]')).toBeFocused();
    await removable.locator('[data-recovery-export]').click();await expect(recovery.getByLabel('导出密码',{exact:true})).toHaveValue('');
    await recovery.locator('[data-recovery-cancel]').click();await removable.locator('[data-recovery-delete]').click();
    await recovery.getByRole('button',{name:'保留副本',exact:true}).click();expect(await page.evaluate(()=>(window as any).recoveryCommands)).toEqual([]);
    await removable.locator('[data-recovery-delete]').click();await recovery.locator('[data-recovery-delete-confirm]').click();
    await expect(recovery.locator('[data-recovery-copy]')).toHaveCount(1);
    expect(await page.evaluate(()=>(window as any).recoveryCommands)).toEqual([{type:'VAULT_KEEPASS_PROJECT_RECOVERY_DELETE',providerId:'ui-recovery',operationId:'removable',expectedIntentTag:'b'.repeat(64),confirmed:true}]);
    await send(page,{type:'VAULT_LOCK'});await expect(recovery).toHaveCount(0);
  }finally{await context.close();}
});
