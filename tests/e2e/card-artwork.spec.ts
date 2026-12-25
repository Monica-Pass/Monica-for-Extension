import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { launchEdgeContext } from './fixtures/edge';
import { chooseOption, dialogContent } from './fixtures/material';

async function send(page: Page, input: unknown): Promise<any> {
  const result = await page.evaluate(input => chrome.runtime.sendMessage(input), input);
  expect(result.ok, JSON.stringify(result)).toBe(true); return result.data;
}
// A complete synthetic PNG, never a real user's card or attachment.
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=';

test('card gallery reads all Android-style local images across navigation, updates and lock', async ({}, info) => {
  test.setTimeout(120000);
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale:'zh-CN', viewport:{width:1800,height:1500},
    args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`] });
  try {
    const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page=await context.newPage(), url=`chrome-extension://${new URL(worker.url()).host}/index.html`;
    await page.goto(url);await send(page,{type:'VAULT_SETUP',masterPassword:''});
    const now=new Date().toISOString(),items=Array.from({length:12},(_,i)=>({id:`artwork-${i}`,kind:'card',title:`Synthetic card ${String(i).padStart(2,'0')}`,notes:'',favorite:false,providerRefs:[],createdAt:now,updatedAt:now,
      number:'00001234',cardholderName:'Synthetic',bankName:'Test bank',brand:'',expiryMonth:'',expiryYear:'',cvv:'',cardFace:{imageAttachmentName:'card.png',displayMode:'HIDDEN'}}));
    await send(page,{type:'VAULT_IMPORT_ITEMS',items});
    for (const [i,item] of items.entries()) {
      const upload=await send(page,{type:'PROVIDER_ATTACHMENT_UPLOAD_BEGIN',providerId:'local',itemId:item.id,fileName:'card.png',sizeBytes:Buffer.from(png,'base64').length,...(i<8?{mediaType:'image/png'}:{})});
      await send(page,{type:'PROVIDER_ATTACHMENT_UPLOAD_CHUNK',providerId:'local',transferId:upload.transferId,offset:0,dataBase64:png});
      await send(page,{type:'PROVIDER_ATTACHMENT_UPLOAD_FINISH',providerId:'local',itemId:item.id,transferId:upload.transferId});
      await send(page,{type:'PROVIDER_ATTACHMENT_UPLOAD_ABORT',providerId:'local',transferId:upload.transferId});
    }
    await page.reload();
    const wallet=async()=>{
      await expect(page.locator('#primary-navigation')).toBeAttached();
      const target=page.locator('#primary-navigation').getByRole('button',{name:/^钱包与身份/});
      if(!await target.isVisible())await page.getByRole('button',{name:'打开导航',exact:true}).click();
      await target.click();
    };
    const assertGallery=async()=>{
      await expect(page.locator('.wallet-card-face')).toHaveCount(12);
      await expect.poll(()=>page.locator('.wallet-card-face img').evaluateAll(images=>images.filter(img=>(img as HTMLImageElement).complete&&(img as HTMLImageElement).naturalWidth>0).length),{timeout:20000}).toBe(12);
      await expect(page.locator('.wallet-card-image-error')).toHaveCount(0);
    };
    await wallet();await assertGallery();
    await page.getByRole('button',{name:'查看Synthetic card 11详情',exact:true}).click();
    await expect.poll(()=>page.locator('.detail-card-face .wallet-card-face img').evaluateAll(images=>images.filter(img=>(img as HTMLImageElement).naturalWidth>0).length)).toBe(1);
    await page.getByRole('button',{name:'打开卡面图片',exact:true}).click();
    await expect.poll(()=>page.locator('.attachment-viewer img').evaluateAll(images=>images.filter(img=>(img as HTMLImageElement).naturalWidth>0).length)).toBe(1);
    await page.getByRole('button',{name:'关闭附件',exact:true}).click();await page.getByRole('button',{name:'关闭详情',exact:true}).click();
    await assertGallery();await page.screenshot({path:info.outputPath('synthetic-gallery.png')});
    const attachments=await send(page,{type:'PROVIDER_ATTACHMENT_LIST',providerId:'local',itemId:items[0].id});
    const held=[];
    for(let i=0;i<4;i++)held.push(await send(page,{type:'PROVIDER_ATTACHMENT_READ_BEGIN',providerId:'local',itemId:items[0].id,attachmentId:attachments.items[0].attachmentId}));
    await page.reload();await wallet();
    await expect(page.locator('.wallet-card-face[aria-busy="true"]').first()).toBeVisible();
    for(const read of held)await send(page,{type:'PROVIDER_ATTACHMENT_READ_RELEASE',providerId:'local',readHandle:read.readHandle});
    await assertGallery();
    for(let i=0;i<3;i++){await page.reload();await wallet();await assertGallery();}
    const updated=await send(page,{type:'VAULT_GET_ITEM',itemId:items[0].id});
    await send(page,{type:'VAULT_UPSERT_ITEM',item:{...updated,title:'Synthetic changed title'}});
    await expect(page.getByRole('button',{name:'查看Synthetic changed title详情',exact:true})).toBeVisible();await assertGallery();
    await send(page,{type:'VAULT_LOCK'});await page.reload();await expect(page.locator('.wallet-card-face img')).toHaveCount(0);
    await send(page,{type:'VAULT_UNLOCK',masterPassword:''});await page.reload();await wallet();await assertGallery();
  } finally {await context.close();}
});

test('editing a card preserves unopened artwork settings and its image attachment', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1200, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await send(page, { type: 'VAULT_SETUP', masterPassword: '' });
    const now = new Date().toISOString();
    const item = { id: 'folded-artwork', kind: 'card', title: 'Synthetic retained artwork', notes: 'Keep card metadata', favorite: false,
      providerRefs: [], createdAt: now, updatedAt: now, number: '00001234', cardholderName: 'Synthetic', bankName: 'Test bank',
      brand: 'Visa', expiryMonth: '12', expiryYear: '2030', securityCode: '007',
      cardFace: { imageAttachmentName: 'card.png', displayMode: 'CARD_NUMBER_ONLY', showBrandIcon: false } };
    await send(page, { type: 'VAULT_IMPORT_ITEMS', items: [item] });
    const upload = await send(page, { type: 'PROVIDER_ATTACHMENT_UPLOAD_BEGIN', providerId: 'local', itemId: item.id,
      fileName: 'card.png', sizeBytes: Buffer.from(png, 'base64').length, mediaType: 'image/png' });
    await send(page, { type: 'PROVIDER_ATTACHMENT_UPLOAD_CHUNK', providerId: 'local', transferId: upload.transferId, offset: 0, dataBase64: png });
    await send(page, { type: 'PROVIDER_ATTACHMENT_UPLOAD_FINISH', providerId: 'local', itemId: item.id, transferId: upload.transferId });
    await send(page, { type: 'PROVIDER_ATTACHMENT_UPLOAD_ABORT', providerId: 'local', transferId: upload.transferId });
    const before = await send(page, { type: 'VAULT_GET_ITEM', itemId: item.id });
    const attachments = await send(page, { type: 'PROVIDER_ATTACHMENT_LIST', providerId: 'local', itemId: item.id });
    await page.reload();
    await page.getByRole('button', { name: /^钱包与身份/ }).click();
    await page.getByRole('button', { name: `查看${item.title}详情`, exact: true }).click();
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    const editor = dialogContent(page, { name: '编辑银行卡', exact: true });
    // A routine rename must preserve artwork even when its optional controls are never opened.
    await editor.getByLabel('名称 *', { exact: true }).fill('Synthetic renamed artwork');
    await editor.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect(editor).toHaveCount(0);
    const saved = await send(page, { type: 'VAULT_GET_ITEM', itemId: item.id });
    expect(saved).toMatchObject({ title: 'Synthetic renamed artwork', cardFace: before.cardFace,
      number: before.number, cardholderName: before.cardholderName, securityCode: before.securityCode, notes: before.notes });
    expect(await send(page, { type: 'PROVIDER_ATTACHMENT_LIST', providerId: 'local', itemId: item.id })).toEqual(attachments);
    await page.reload();
    await page.getByRole('button', { name: /^钱包与身份/ }).click();
    await expect.poll(() => page.locator('.wallet-card-face img').evaluateAll(images => images.filter(image =>
      (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0).length)).toBe(1);
    expect((await send(page, { type: 'VAULT_GET_ITEM', itemId: item.id })).cardFace).toEqual(before.cardFace);
    await page.getByRole('button', { name: '查看Synthetic renamed artwork详情', exact: true }).click();
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    const artworkOpener = page.getByRole('button', { name: '编辑卡面与附件', exact: true });
    await expect(artworkOpener).toContainText('card.png');
    await artworkOpener.click();
    const artwork = page.locator('.editor-content-dialog');
    await expect(artwork.getByLabel('卡面显示模式', { exact: true })).toHaveJSProperty('value', 'CARD_NUMBER_ONLY');
    await expect(artwork.getByLabel('显示卡组织图标', { exact: true })).not.toBeChecked();
    await expect.poll(() => artwork.locator('.wallet-card-face img').evaluateAll(images => images.filter(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0).length)).toBe(1);
    await page.screenshot({ path: info.outputPath('artwork-options-desktop.png') });
    await page.setViewportSize({ width: 320, height: 900 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    expect(await artwork.locator('.card-face-dialog-layout').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath('artwork-options-320-200.png') });
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await page.setViewportSize({ width: 1200, height: 900 });
    const manageImages = artwork.getByRole('button', { name: '管理图片附件', exact: true });
    await manageImages.click();
    await expect(page.locator('.provider-attachments-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.provider-attachments-dialog')).toHaveCount(0);
    await expect(artwork).toBeVisible();
    await expect(manageImages).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(artwork).toHaveCount(0);
    await expect(editor).toBeVisible();
    await expect(artworkOpener).toBeFocused();
    await artworkOpener.click();
    await chooseOption(artwork.getByLabel('卡面显示模式', { exact: true }), 'HIDDEN');
    await artwork.getByRole('button', { name: '完成', exact: true }).click();
    await expect(artwork).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.locator('[data-discard-dialog]').getByRole('button', { name: '放弃修改', exact: true }).click();
    await expect(editor).toHaveCount(0);
    expect((await send(page, { type: 'VAULT_GET_ITEM', itemId: item.id })).cardFace).toEqual(before.cardFace);
    expect(await send(page, { type: 'PROVIDER_ATTACHMENT_LIST', providerId: 'local', itemId: item.id })).toEqual(attachments);
  } finally { await context.close(); }
});

test('wallet remembers ordering, active card and image-free custom layouts', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchEdgeContext(info.outputPath('profile'), { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1280, height: 900 },
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto('chrome-extension://' + new URL(worker.url()).host + '/index.html');
    await send(page, { type: 'VAULT_SETUP', masterPassword: '' });
    const now = new Date().toISOString();
    const items = ['Alpha', 'Beta', 'Gamma'].map(title => ({ id: 'wallet-' + title, kind: 'card', title, notes: '', favorite: false,
      providerRefs: [], createdAt: now, updatedAt: now, number: '00001234', cardholderName: 'Holder', bankName: 'Bank fixture',
      brand: 'Visa', expiryMonth: '12', expiryYear: '2030', securityCode: '007' }));
    const address = {
      id: 'wallet-address', kind: 'billing-address', title: 'Address', notes: '', favorite: false,
      providerRefs: [], createdAt: now, updatedAt: now, fullName: 'Holder', company: '', streetAddress: 'Example Street',
      apartment: '', city: 'Example City', stateProvince: '', postalCode: '', country: '', phone: '', email: ''
    };
    await send(page, { type: 'VAULT_IMPORT_ITEMS', items: [...items, address] });
    await send(page, { type: 'VAULT_HOME_SET', preferences: {
      walletKind: 'all', walletOrder: ['wallet-Alpha', address.id, 'wallet-Beta', 'wallet-Gamma']
    } });
    const open = async () => {
      await page.reload();
      await page.getByRole('button', { name: /^钱包与身份/ }).click();
    };
    await open();
    const filter = page.locator('.wallet-kind-filter');
    const grips = page.locator('.wallet-grip');
    await expect(grips).toHaveCount(4);
    await expect(grips.nth(1)).toHaveAttribute('aria-label', /Address$/);
    await filter.getByText('银行卡', { exact: true }).click();
    await expect(grips).toHaveCount(3);
    await expect(grips.first()).toHaveAttribute('aria-label', /Alpha$/);
    await grips.first().dragTo(grips.last(), { steps: 12 });
    await expect(grips.last()).toHaveAttribute('aria-label', /Alpha$/);
    await expect.poll(async () => (await send(page, { type: 'VAULT_HOME_GET' })).walletOrder)
      .toEqual(['wallet-Beta', address.id, 'wallet-Gamma', 'wallet-Alpha']);
    const first = await grips.first().getAttribute('aria-label');
    await grips.first().press('ArrowDown');
    await expect(grips.nth(1)).toHaveAttribute('aria-label', first!);
    await page.locator('[data-view="classic"]').click();
    await expect(page.locator('.wallet-position')).toContainText('2 / 3');
    await page.getByRole('button', { name: '下一张', exact: true }).click();
    await page.locator('[data-view="layered"]').click();
    await expect(page.locator('.wallet-position')).toContainText('3 / 3');
    await expect(page.locator('.wallet-card-face')).toHaveCount(1);
    await open();
    await expect(page.locator('.wallet-browser.layered')).toBeVisible();
    await expect(page.locator('.wallet-kind-filter [variant="filled"]')).toContainText('银行卡');
    await expect(grips.nth(1)).toHaveAttribute('aria-label', first!);
    await page.locator('[data-view="grid"]').click();
    await filter.getByText('全部类型', { exact: true }).click();
    await expect(grips).toHaveCount(4);
    await expect(grips.nth(1)).toHaveAttribute('aria-label', /Address$/);
    await expect(grips.nth(2)).toHaveAttribute('aria-label', first!);
    await page.getByRole('button', { name: '查看Alpha详情', exact: true }).click();
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await page.getByRole('button', { name: '编辑卡面与附件' }).click();
    const editor = page.locator('.editor-content-dialog');
    await editor.locator('.card-face-enable-card m3e-switch').click();
    const preview = editor.locator('.wallet-card-face');
    for (const layout of ['Brand', 'Bank', 'Ticket', 'Poster', 'Badge', 'Rail']) {
      await editor.locator('[data-layout-option="' + layout + '"]').click();
      await expect(preview).toHaveAttribute('data-layout', layout);
    }
    await editor.getByLabel('隐藏副标题').click();
    await expect(preview).not.toContainText('Bank fixture');
    await editor.getByRole('button', { name: '完成', exact: true }).click();
    await page.getByRole('button', { name: '加密保存', exact: true }).click();
    await expect.poll(async () => (await send(page, { type: 'VAULT_GET_ITEM', itemId: 'wallet-Alpha' })).cardFace)
      .toMatchObject({ layout: 'Rail', hideSubtitle: true });
    await open();
    await expect(page.locator('.wallet-browser [data-layout="Rail"]')).not.toContainText('Bank fixture');
    await page.setViewportSize({ width: 320, height: 820 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  } finally { await context.close(); }
});
