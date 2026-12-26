import { openContentSection, editContentSection, chooseOption, dialogContent } from './fixtures/material';
import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { launchEdgeContext } from './fixtures/edge';
import type { LoginItem } from '../../src/core/model';
import { buildKeePassFixture } from '../../src/providers/keepass/keepass-fixture';
import { createWalletContent, putWalletContent, readWalletContents } from '../../src/core/password-content';

async function send(page: Page, request: object): Promise<any> {
  const result = await page.evaluate(input => chrome.runtime.sendMessage(input), request);
  expect(result.ok, result.error).toBe(true); return result.data;
}

test('supplemental content uses one entry style and isolated editors that retain drafts', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale:'zh-CN', colorScheme:'dark', reducedMotion:'reduce', viewport:{width:1180,height:1000},
    args:[`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await send(page,{type:'VAULT_SETUP',masterPassword:''}); await page.reload();
    await page.getByRole('button',{name:'选择新建类型',exact:true}).click();
    await page.locator('[data-create-type="PASSWORD"]').click();
    await page.getByLabel('名称 *',{exact:true}).fill('Synthetic content layout');
    const form = page.locator('#login-item-form');
    const entries = form.locator('.editor-content-list > .editor-content-section');
    await expect(entries).toHaveCount(0);
    await expect(form.locator('[data-editor-add-content]')).toBeVisible();
    await expect(form.getByLabel('用户名', {exact:true})).toBeVisible();
    const grant = form.getByRole('checkbox', { name: /允许免解锁填写/ });
    await expect(grant).toBeVisible();
    await expect(grant).not.toBeChecked();
    await expect(form.getByLabel('OTP 密钥', {exact:true})).toBeVisible();
    await expect(form.getByLabel('备注', {exact:true})).toBeVisible();
    const sheet = page.locator('.editor-content-dialog');
    const open = async (name: string, dialogTitle = name) => { await openContentSection(page,name,dialogTitle); await expect(sheet).toBeVisible(); };
    const done = async () => { await sheet.getByRole('button',{name:'完成',exact:true}).click(); await expect(sheet).toHaveCount(0); };
    await open('银行卡与支付');
    await sheet.getByLabel('卡号',{exact:true}).fill('4111111111111111');
    await sheet.getByLabel('持卡人',{exact:true}).fill('Synthetic Holder');
    await page.keyboard.press('Enter');
    expect(await send(page,{type:'VAULT_LIST_ITEMS'})).toHaveLength(0);
    await expect(sheet).toBeVisible(); await done();
    await expect(entries.getByRole('button',{name:'银行卡与支付',exact:true})).toBeFocused();
    await open('银行卡与支付'); await expect(sheet.getByLabel('持卡人',{exact:true})).toHaveValue('Synthetic Holder');
    await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0); await expect(form).toBeVisible();
    for (const name of ['个人信息','地址','两步验证','项目图标','内容顺序']) { await open(name); await done(); }
    await grant.check();
    await open('更多选项');
    const moreGrant = sheet.getByRole('checkbox', { name: /允许免解锁填写/ });
    await expect(moreGrant).toBeChecked();
    await moreGrant.uncheck();
    await done();
    await expect(grant).not.toBeChecked();
    await form.getByLabel('备注',{exact:true}).fill('Synthetic recovery note');
    await open('自定义字段'); await sheet.getByRole('button',{name:'添加字段',exact:true}).click();
    await sheet.getByLabel('自定义字段 1 名称',{exact:true}).fill('Recovery'); await sheet.getByLabel('自定义字段 1 值',{exact:true}).fill('Synthetic secret');
    await page.setViewportSize({width:320,height:850});
    await page.evaluate(() => { document.documentElement.style.fontSize='200%'; });
    expect(await sheet.locator('.editor-content-fields').evaluate(node => node.scrollWidth<=node.clientWidth+1)).toBe(true);
    await page.screenshot({path:info.outputPath('custom-fields-320-large.png')}); await done();
    expect(await form.locator('.locked-autofill-option').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await entries.first().scrollIntoViewIfNeeded(); await page.screenshot({path:info.outputPath('content-list-320-large.png')});
    await page.evaluate(() => { document.documentElement.style.fontSize=''; }); await page.setViewportSize({width:1180,height:1000});
    await open('API Key');
    await expect(sheet.getByRole('heading',{name:'API Key',exact:true})).toBeVisible();
    await sheet.getByLabel('内容名称',{exact:true}).fill('Synthetic API'); await sheet.getByLabel('Key',{exact:true}).fill('synthetic-api-secret');
    await page.screenshot({path:info.outputPath('content-block-editor.png')});
    await page.setViewportSize({width:320,height:850});
    await page.evaluate(() => { document.documentElement.style.fontSize='200%'; });
    expect(await sheet.locator('.editor-content-fields').evaluate(node => node.scrollWidth<=node.clientWidth+1)).toBe(true);
    await sheet.getByRole('button',{name:'保存内容草稿',exact:true}).click({trial:true});
    await page.screenshot({path:info.outputPath('content-block-editor-320-large.png')});
    await page.evaluate(() => { document.documentElement.style.fontSize=''; });
    await page.setViewportSize({width:1180,height:1000});
    await sheet.getByRole('button',{name:'保存内容草稿',exact:true}).click(); await expect(sheet).toHaveCount(0);
    await expect(entries.getByRole('button',{name:'Synthetic API',exact:true})).toBeVisible();
    await open('内容顺序');
    const beforeOrder = await sheet.locator('[data-order-token]').evaluateAll(rows => rows.map(row => row.getAttribute('data-order-token')));
    const down = sheet.getByRole('button',{name:'下移Synthetic API',exact:true});
    await (await down.isEnabled() ? down : sheet.getByRole('button',{name:'上移Synthetic API',exact:true})).click();
    expect(await sheet.locator('[data-order-token]').evaluateAll(rows => rows.map(row => row.getAttribute('data-order-token')))).not.toEqual(beforeOrder);
    await done();
    await entries.first().scrollIntoViewIfNeeded(); await page.screenshot({path:info.outputPath('content-list-dark.png')});
    await page.emulateMedia({colorScheme:'light'}); await page.screenshot({path:info.outputPath('content-list-light.png')});
    await page.getByRole('button',{name:'加密保存',exact:true}).click(); await expect(form).toHaveCount(0);
    const items = await send(page,{type:'VAULT_LIST_ITEMS'}) as LoginItem[];
    expect(items).toHaveLength(1); expect(items[0]).toMatchObject({title:'Synthetic content layout',notes:'Synthetic recovery note',creditCardHolder:'Synthetic Holder',creditCardNumber:'4111111111111111'});
    expect(items[0].customFields).toContainEqual({name:'Recovery',value:'Synthetic secret',protected:false});
    await page.reload(); await page.getByRole('button',{name:'查看Synthetic content layout详情',exact:true}).click();
    await page.locator('.detail-dialog').getByRole('button',{name:'编辑',exact:true}).click();
    await open('Synthetic API', 'API Key'); await expect(sheet.getByLabel('Key',{exact:true})).toHaveValue('synthetic-api-secret');
    await sheet.getByRole('button',{name:'取消',exact:true}).click(); await expect(sheet).toHaveCount(0);
    await page.getByRole('button',{name:'取消',exact:true}).click();
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('API keys, notes and authenticators share supplemental entry navigation', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale:'zh-CN', reducedMotion:'reduce', viewport:{width:1000,height:900},
    args:[`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await send(page,{type:'VAULT_SETUP',masterPassword:''}); await page.reload();
    for (const kind of ['secure-note','totp','api-token']) {
      await page.getByRole('button',{name:'选择新建类型',exact:true}).click(); await page.locator(`[data-create-type="${kind}"]`).click();
      const entries = page.locator('.editor-content-section');
      await expect(entries).toHaveCount(0);
      if (kind === 'api-token') await page.getByLabel('备注',{exact:true}).fill('Synthetic draft');
      else {
        await editContentSection(page, '备注', section => section.getByLabel('备注',{exact:true}).fill('Synthetic draft'));
        const sheet = await openContentSection(page, '备注');
        await expect(sheet.getByLabel('备注',{exact:true})).toHaveValue('Synthetic draft');
        await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0);
      }
      if (kind !== 'totp') {
        const sheet = await openContentSection(page, '自定义字段');
        await sheet.getByRole('button',{name:'添加字段',exact:true}).click();
        await sheet.getByLabel('自定义字段 1 名称',{exact:true}).fill('Scope');
        await sheet.getByLabel('自定义字段 1 值',{exact:true}).fill('Synthetic value');
        await sheet.getByRole('button',{name:'完成',exact:true}).click();
      }
      if (kind==='api-token') {
        await page.getByLabel('名称 *',{exact:true}).fill('Synthetic API token');
        await page.getByLabel('服务商 *',{exact:true}).fill('github');
        await page.getByLabel('API 密钥 *',{exact:true}).fill('synthetic-token');
        await page.getByRole('button',{name:'加密保存',exact:true}).click();
        await expect(page.locator('#api-token-form')).toHaveCount(0);
        const items = await send(page,{type:'VAULT_LIST_ITEMS'});
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({kind:'api-token',token:'synthetic-token',notes:'Synthetic draft',customFields:[{name:'Scope',value:'Synthetic value',protected:true}]});
      } else {
        await page.getByRole('button',{name:'取消',exact:true}).click();
        await page.getByRole('button',{name:'放弃修改',exact:true}).click();
        await expect(page.locator('[data-discard-dialog]')).toHaveCount(0);
        expect(await send(page,{type:'VAULT_LIST_ITEMS'})).toHaveLength(0);
      }
    }
  } finally { await context.close(); }
});

test('wallet copy attachment chooser preserves confirmation, validation and saved references', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce',
    viewport: { width: 1180, height: 1000 }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await send(page, { type: 'VAULT_SETUP', masterPassword: '' });
    const fields = putWalletContent([], createWalletContent('BANK_CARD', 'Synthetic card copy', {}));
    const fixture = await buildKeePassFixture({ password: 'synthetic', version: 4, kdf: 'argon2id', entries: [{
      title: 'Synthetic copy owner', fields: { UserName: 'synthetic' },
      protectedFields: { Password: 'synthetic-password', ...Object.fromEntries(fields.map(field => [field.name, field.value])) }
    }] });
    await page.reload();
    await page.getByRole('button', { name: '密码源', exact: true }).click();
    await page.getByRole('button', { name: /连接 KeePass/ }).click();
    const connection = dialogContent(page, { name: '连接 KeePass' });
    await connection.getByLabel('显示名称').fill('Synthetic copy KDBX');
    await connection.getByLabel('KeePass 数据库文件').setInputFiles({ name: 'synthetic.kdbx', mimeType: 'application/octet-stream', buffer: Buffer.from(fixture) });
    await connection.getByLabel('数据库密码（可留空）').fill('synthetic');
    await connection.getByRole('button', { name: '解锁并连接', exact: true }).click();
    await expect(connection).toHaveCount(0);
    await page.locator('m3e-card.source-card').filter({ hasText: 'Synthetic copy KDBX' }).getByRole('button', { name: '立即同步', exact: true }).click();
    await expect.poll(async () => (await send(page, { type: 'VAULT_LIST_ITEMS' })).some((item: LoginItem) => item.title === 'Synthetic copy owner')).toBe(true);
    const item = (await send(page, { type: 'VAULT_LIST_ITEMS' })).find((item: LoginItem) => item.title === 'Synthetic copy owner') as LoginItem;
    const attachmentRequest = { type: 'PROVIDER_ATTACHMENT_LIST', providerId: item.providerRefs[0].providerId, itemId: item.id };
    await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: /^登录项/ }).click();
    await page.getByRole('button', { name: '查看Synthetic copy owner详情', exact: true }).click();
    await page.locator('.detail-dialog').getByRole('button', { name: '编辑', exact: true }).click();
    await expect(page.locator('[data-content-section="Synthetic card copy"]')).toBeVisible();
    const sheet = await openContentSection(page, 'Synthetic card copy');
    const assets = sheet.locator('.wallet-asset-editor');
    const input = assets.getByLabel('选择副本附件', { exact: true });
    const upload = assets.getByRole('button', { name: '上传副本附件', exact: true });
    await expect(upload).toBeDisabled();
    const file = { name: 'synthetic-copy-attachment.txt', mimeType: 'text/plain', buffer: Buffer.from('Synthetic copy attachment') };
    await input.setInputFiles(file);
    await expect(assets.locator('.wallet-file-meta')).toContainText(file.name);
    await chooseOption(assets.getByRole('combobox'), 'CARD_FACE');
    await upload.click();
    await expect(assets.getByRole('alert')).toContainText('卡面请选择 PNG');
    expect((await send(page, attachmentRequest)).items).toEqual([]);
    await chooseOption(assets.getByRole('combobox'), 'ATTACHMENT');
    await page.setViewportSize({ width: 320, height: 850 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await upload.click({ trial: true });
    expect(await assets.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath('wallet-asset-selected-320-large.png') });
    page.once('dialog', dialog => dialog.dismiss());
    await upload.click();
    expect((await send(page, attachmentRequest)).items).toEqual([]);
    await expect(assets.locator('.wallet-file-meta')).toContainText(file.name);
    page.once('dialog', dialog => dialog.accept());
    await upload.click();
    await expect(assets.getByRole('status')).toContainText('附件已上传并校验');
    await expect(input).toHaveValue('');
    await expect(upload).toBeDisabled();
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await page.setViewportSize({ width: 1180, height: 1000 });
    await page.screenshot({ path: info.outputPath('wallet-asset-uploaded.png') });
    await sheet.getByRole('button', { name: '完成', exact: true }).click();
    await page.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect(page.locator('#login-item-form')).toHaveCount(0);
    const saved = await send(page, { type: 'VAULT_GET_ITEM', itemId: item.id });
    const copies = readWalletContents(saved.customFields);
    expect(copies).toHaveLength(1);
    expect(copies[0].value?.assets).toHaveLength(1);
    expect(copies[0].value?.assets[0]).toMatchObject({ displayName: file.name, size: file.buffer.length, role: 'ATTACHMENT' });
    expect((await send(page, attachmentRequest)).items).toHaveLength(1);
  } finally { await context.close(); }
});
