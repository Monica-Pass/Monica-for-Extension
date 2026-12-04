import { expect, test } from '@playwright/test';
import path from 'node:path';
import { launchTestContext } from './fixtures/edge';
import { dialogContent } from './fixtures/material';
import { readGpgFields } from '../../src/core/credential-fields';
import type { LoginItem } from '../../src/core/model';

const examples = [
  { kind: 'WIFI', fields: { SSID: 'Studio; Network', 'Wi-Fi 密码': '  synthetic;wifi\\secret  ' } },
  { kind: 'SSH_KEY', fields: { 'OpenSSH 公钥': 'ssh-ed25519 AAAA synthetic@example.test', 'OpenSSH 私钥': '-----BEGIN OPENSSH PRIVATE KEY-----\nsynthetic private bytes\n-----END OPENSSH PRIVATE KEY-----' } },
  { kind: 'GPG_KEY', fields: { 'GPG 公钥': '-----BEGIN PGP PUBLIC KEY BLOCK-----\nsynthetic public bytes\n-----END PGP PUBLIC KEY BLOCK-----', 'GPG 私钥': '  synthetic GPG secret\nsecond line  ', '指纹': 'SYNTHETIC000123', '用户身份': 'Lin <lin@example.test>' } },
  { kind: 'BARCODE', fields: { '条码内容': '000123\nsynthetic barcode payload' } },
  { kind: 'API_KEY', fields: { 'API Key': '  synthetic-api-key  ', 'API 地址': 'https://api.example.test/v1' } }
];

test('special login editors preserve typed fields through save, reopen, cancel and cold unlock', async ({}, info) => {
  test.setTimeout(120_000);
  const extension = path.resolve('dist');
  const profile = info.outputPath('profile');
  const options = { channel: 'chromium', headless: true, locale: 'zh-CN', reducedMotion: 'reduce' as const,
    viewport: { width: 1200, height: 1000 }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] };
  let context = await launchTestContext(profile, options);
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    let page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(`${base}/index.html`);
    const send = async (request: object) => {
      const response = await page.evaluate(input => chrome.runtime.sendMessage(input), request);
      expect(response.ok, response.error).toBe(true);
      return response.data;
    };
    const password = 'synthetic-editor-master-password';
    await send({ type: 'VAULT_SETUP', masterPassword: password });
    await page.reload();
    for (const example of examples) {
      await page.getByRole('button', { name: '选择新建类型', exact: true }).click();
      await page.locator(`[data-create-type="${example.kind}"]`).click();
      const editor = dialogContent(page);
      await expect(editor.getByLabel('名称 *', { exact: true })).toBeFocused();
      await editor.getByLabel('名称 *', { exact: true }).fill(`Synthetic ${example.kind}`);
      for (const [label, value] of Object.entries(example.fields)) await editor.getByLabel(label, { exact: true }).and(editor.locator('input, textarea')).fill(value!);
      await editor.getByRole('button', { name: '加密保存', exact: true }).click();
      await expect(editor).toHaveCount(0);
      const items: LoginItem[] = await send({ type: 'VAULT_LIST_ITEMS' });
      const saved = items.find(item => item.title === `Synthetic ${example.kind}`)!;
      expect(saved.loginType).toBe(example.kind);
      if (example.kind === 'WIFI') { expect(JSON.parse(saved.wifiMetadata!)).toMatchObject({ ssid: example.fields.SSID }); expect(saved.password).toBe(example.fields['Wi-Fi 密码']); }
      if (example.kind === 'SSH_KEY') expect(JSON.parse(saved.sshKeyData!)).toMatchObject({ publicKeyOpenSsh: example.fields['OpenSSH 公钥'], privateKeyOpenSsh: example.fields['OpenSSH 私钥'] });
      if (example.kind === 'GPG_KEY') { expect(readGpgFields(saved.customFields)).toEqual({ publicKey: example.fields['GPG 公钥'], fingerprint: example.fields['指纹'], userId: example.fields['用户身份'] }); expect(saved.password).toBe(example.fields['GPG 私钥']); }
      if (example.kind === 'BARCODE') expect(saved.password).toBe(example.fields['条码内容']);
      if (example.kind === 'API_KEY') expect(saved.password).toBe(example.fields['API Key']);
    }
    const savedItems = await send({ type: 'VAULT_LIST_ITEMS' });
    await send({ type: 'VAULT_LOCK' });
    await context.close();
    context = await launchTestContext(profile, options);
    page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(`${base}/index.html`);
    await page.getByLabel('主密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '解锁', exact: true }).click();
    await expect(page.locator('.shell')).toBeVisible();
    for (const example of examples) {
      await page.getByRole('button', { name: `查看Synthetic ${example.kind}详情`, exact: true }).click();
      await page.locator('.detail-dialog').getByRole('button', { name: '编辑', exact: true }).click();
      const editor = dialogContent(page);
      for (const [label, value] of Object.entries(example.fields)) await expect(editor.getByLabel(label, { exact: true }).and(editor.locator('input, textarea'))).toHaveValue(value!);
      await editor.getByLabel('名称 *', { exact: true }).fill('Discard this change');
      await editor.getByRole('button', { name: '取消', exact: true }).click();
      await page.getByRole('button', { name: '放弃修改', exact: true }).click();
      await expect(editor).toHaveCount(0);
    }
    expect(await send({ type: 'VAULT_LIST_ITEMS' })).toEqual(savedItems);
  } finally { await context.close(); }
});
