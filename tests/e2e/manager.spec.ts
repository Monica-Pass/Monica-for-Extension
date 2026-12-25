import { launchTestContext } from './fixtures/edge';
import { chooseOption, dialogContent, openContentSection } from "./fixtures/material";
import { expect, test, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import path from "node:path";

test("manager UI creates edits imports and deletes non-login vault records", async ({}, testInfo) => {
  const extensionPath = path.resolve(process.env.MONICA_UX_EXTENSION || 'dist');
  let context: BrowserContext | undefined;
  try {
    context = await launchTestContext(testInfo.outputPath("manager-profile"), {
      channel: "chromium",
      headless: true, locale: "zh-CN",
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const extensionId = new URL(worker.url()).host;
    const manager = await context.newPage();
    await manager.goto(`chrome-extension://${extensionId}/index.html`);

    await expect(manager.getByRole("heading", { name: "首次使用" })).toBeVisible();
    await manager.getByRole("button", { name: "创建密码库", exact: true }).click();
    await manager.getByLabel("主密码", { exact: true }).fill("manager e2e master password");
    await manager.getByLabel("确认主密码", { exact: true }).fill("manager e2e master password");
    await manager.getByRole("button", { name: "创建并解锁" }).click();
    await expect(manager.getByRole("heading", { name: "全部项目", exact: true })).toBeVisible();

    await manager.getByRole("button", { name: /钱包与身份/ }).click();
    await manager.getByRole("button", { name: "添加钱包项目" }).click();
    await expect(manager.getByRole("heading", { name: "添加银行卡" })).toBeVisible();
    await manager.getByLabel("名称 *").fill("Daily Visa");
    await manager.getByLabel("持卡人").fill("JOY LIN");
    await manager.getByLabel("卡组织").fill("Visa");
    await manager.getByLabel("银行卡号 *").fill("4111111111111111");
    await manager.getByLabel("到期月").fill("12");
    await manager.getByLabel("到期年").fill("2030");
    await manager.getByLabel("安全码").fill("123");
    await manager.getByRole("button", { name: "加密保存" }).click();
    await expect(dialogContent(manager)).toHaveCount(0);
    await expect(manager.locator(".vault-tile-open").getByText("Daily Visa", { exact: true })).toBeVisible();
    await expect(manager.getByText(/•••• 1111/)).toBeVisible();
    await expect(manager.getByText("4111111111111111", { exact: true })).toHaveCount(0);

    // Wallet items are tiles; editing lives in each tile's actions menu.
    await manager.locator(".vault-tile").filter({ hasText: "Daily Visa" }).locator(".vault-tile-menu-trigger").click();
    await manager.locator(".vault-tile-menu:popover-open").getByRole("menuitem", { name: "编辑", exact: true }).click();
    await manager.getByLabel("名称 *").fill("Daily Visa Updated");
    await manager.getByRole("button", { name: "加密保存" }).click();
    await expect(dialogContent(manager)).toHaveCount(0);
    await expect(manager.locator(".vault-tile-open").getByText("Daily Visa Updated", { exact: true })).toBeVisible();

    await manager.getByRole("button", { name: /安全笔记/ }).click();
    await manager.getByRole("button", { name: "添加安全笔记" }).click();
    await manager.getByLabel("名称 *").fill("Private Note");
    await manager.getByLabel("笔记内容 *").fill("Recovery instructions stored safely.");
    // Supplemental content opens in its own editor section and returns with Done.
    await openContentSection(manager, '自定义字段');
    await manager.getByRole("button", { name: "添加字段" }).click();
    await manager.getByLabel("自定义字段 1 名称").fill("Recovery code");
    await manager.getByLabel("自定义字段 1 值").fill("ABCD");
    await chooseOption(manager.getByLabel("自定义字段 1 类型"), "HIDDEN");
    await manager.getByRole("button", { name: "完成", exact: true }).click();
    await manager.getByRole("button", { name: "加密保存" }).click();
    await expect(dialogContent(manager)).toHaveCount(0);
    await expect(manager.getByText("Private Note", { exact: true })).toBeVisible();
    await manager.locator('.item-card').filter({ hasText: 'Private Note' }).locator('.item-card-more').click();
    await manager.locator('.vault-ctx-menu [data-context-action="edit"]').click();
    await openContentSection(manager, '自定义字段');
    await expect(manager.getByLabel("自定义字段 1 名称")).toHaveValue("Recovery code");
    await expect(manager.getByLabel("自定义字段 1 值")).toHaveValue("ABCD");
    await expect(manager.getByLabel("自定义字段 1 类型")).toHaveJSProperty("value", "HIDDEN");
    await manager.getByRole("button", { name: "完成", exact: true }).click();
    await manager.getByRole("button", { name: "取消" }).click();

    await manager.getByRole("button", { name: /动态验证码/ }).click();
    await manager.getByRole("button", { name: "添加验证码" }).click();
    await manager.getByLabel("名称 *").fill("Example OTP");
    await manager.getByLabel("Base32 密钥 *").fill("JBSWY3DPEHPK3PXP");
    await manager.getByLabel("签发方").fill("Example");
    await manager.getByLabel("账户").fill("joy@example.com");
    await manager.getByRole("button", { name: "加密保存" }).click();
    await expect(dialogContent(manager)).toHaveCount(0);
    await expect(manager.getByText("Example OTP", { exact: true })).toBeVisible();

    await manager.getByRole("button", { name: /安全笔记/ }).click();
    const noteRow = manager.locator(".item-card").filter({ hasText: "Private Note" });
    manager.once("dialog", (dialog) => void dialog.accept());
    await noteRow.locator('.item-card-more').click();
    await manager.locator('.vault-ctx-menu [data-context-action="delete"]').click();
    await expect(manager.getByText("Private Note", { exact: true })).toHaveCount(0);

    const now = new Date().toISOString();
    const common = { favorite: false, notes: "", createdAt: now, updatedAt: now, providerRefs: [] };
    const importPath = testInfo.outputPath("manager-import.json");
    await writeFile(importPath, JSON.stringify({ version: 1, items: [
      { ...common, id: "import-identity", kind: "identity", title: "Imported Passport", documentType: "PASSPORT", documentNumber: "P99887766", firstName: "Joy", middleName: "", lastName: "Lin", fullName: "Joy Lin" },
      { ...common, id: "import-address", kind: "billing-address", title: "Imported Home", fullName: "Joy Lin", company: "", streetAddress: "1 Monica Road", apartment: "", city: "Shanghai", stateProvince: "Shanghai", postalCode: "200000", country: "China", phone: "", email: "" },
      { ...common, id: "import-payment", kind: "payment-account", title: "Imported Bank", paymentType: "BANK", provider: "Monica Bank", accountName: "Main", accountHolderName: "Joy Lin", email: "", phone: "", username: "", accountId: "acct-1", maskedAccountNumber: "****7890", routingNumber: "", iban: "DE89370400440532013000", swiftBic: "COBADEFFXXX", website: "", currency: "EUR" },
      { ...common, id: "import-passkey", kind: "passkey", title: "Imported Passkey", credentialId: "credential", rpId: "example.com", rpName: "Example", userHandle: "user", userName: "joy@example.com", userDisplayName: "Joy", algorithm: -7, publicKey: "", signCount: 3, discoverable: true, sourceMode: "android-metadata-only" }
    ] }), "utf8");

    await manager.getByRole("button", { name: "设置与备份" }).click();
    await manager.locator('[data-settings-entry="transfer"]').click();
    await manager.locator('[data-transfer-file]').setInputFiles(importPath);
    await manager.getByRole('button', { name: '读取并预览', exact: true }).click();
    await expect(manager.locator('[data-transfer-preview]')).toContainText('可导入 4 个项目');
    await manager.getByRole('button', { name: '导入 4 个项目', exact: true }).click();
    await expect.poll(() => manager.evaluate(async () => {
      const result = await chrome.runtime.sendMessage({ type: 'VAULT_LIST_ITEMS' });
      return result.data.filter((item: { title: string }) => item.title.startsWith('Imported ')).length;
    })).toBe(4);
    await manager.getByRole("button", { name: /钱包与身份/ }).click();
    for (const title of ["Imported Passport", "Imported Home", "Imported Bank"]) await expect(manager.locator(".vault-tile-open").getByText(title, { exact: true })).toBeVisible();
    await manager.getByRole("button", { name: /Passkey/ }).click();
    await expect(manager.getByText("Imported Passkey", { exact: true })).toBeVisible();
    // Metadata-only Passkeys are marked unusable in the browser, with the reason.
    const passkeyStatus = manager.locator(".passkey-status-badges", { hasText: "浏览器不可用" });
    await expect(passkeyStatus).toBeVisible();
    await expect(passkeyStatus).toHaveAttribute("title", /仅含 Android 元数据/);

    const response = await manager.evaluate(async () => chrome.runtime.sendMessage({ type: "VAULT_LIST_ITEMS" })) as { ok: boolean; data: Array<{ kind: string; title: string }> };
    expect(response.ok).toBe(true);
    expect(response.data.map((item) => item.kind).sort()).toEqual(["billing-address", "card", "identity", "passkey", "payment-account", "totp"].sort());
  } finally {
    await context?.close();
  }
});

test("manager rotates the master password and atomically restores an encrypted full backup", async ({}, testInfo) => {
  const extensionPath = path.resolve(process.env.MONICA_UX_EXTENSION || 'dist');
  let context: BrowserContext | undefined;
  try {
    context = await launchTestContext(testInfo.outputPath("lifecycle-profile"), {
      channel: "chromium",
      headless: true, locale: "zh-CN",
      acceptDownloads: true,
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const extensionId = new URL(worker.url()).host;
    const manager = await context.newPage();
    await manager.goto(`chrome-extension://${extensionId}/index.html`);

    const originalPassword = "manager original password";
    const rotatedPassword = "manager rotated password";
    await manager.getByRole("button", { name: "创建密码库", exact: true }).click();
    await manager.getByLabel("主密码", { exact: true }).fill(originalPassword);
    await manager.getByLabel("确认主密码", { exact: true }).fill(originalPassword);
    await manager.getByRole("button", { name: "创建并解锁" }).click();
    await expect(manager.getByRole("heading", { name: "全部项目", exact: true })).toBeVisible();
    const createdAt = new Date().toISOString();
    const itemId = "lifecycle-login";
    const upsert = await manager.evaluate(async ({ itemId, createdAt }) => chrome.runtime.sendMessage({
      type: "VAULT_UPSERT_ITEM",
      item: { id: itemId, kind: "login", title: "Recovered Login", username: "joy", password: "recovered-secret", uris: ["https://recover.example.com"], customFields: [], favorite: false, notes: "", createdAt, updatedAt: createdAt, providerRefs: [] }
    }), { itemId, createdAt }) as { ok: boolean; error?: string };
    expect(upsert.ok, upsert.error).toBe(true);

    await manager.getByRole("button", { name: "设置与备份" }).click();
    await manager.locator('[data-settings-entry="backup"]').click();
    await manager.locator('.legacy-backup-options > summary').click();
    await manager.getByRole("button", { name: "导出加密整库备份" }).click();
    const exportDialog = dialogContent(manager, { name: "导出加密整库备份" });
    await exportDialog.getByLabel("当前主密码", { exact: true }).fill(originalPassword);
    await exportDialog.getByLabel("备份密码 *", { exact: true }).fill(originalPassword);
    await exportDialog.getByLabel("确认备份密码 *", { exact: true }).fill(originalPassword);
    const downloadPromise = manager.waitForEvent("download");
    await exportDialog.getByRole("button", { name: "验证并导出" }).click();
    const download = await downloadPromise;
    const backupPath = testInfo.outputPath("encrypted-vault-backup.json");
    await download.saveAs(backupPath);

    await manager.locator('[data-settings-back]').click();
    await manager.locator('[data-settings-entry="protection"]').click();
    await manager.getByRole("button", { name: "更改保护方式", exact: true }).click();
    await manager.getByLabel("当前主密码", { exact: true }).fill(originalPassword);
    await manager.getByLabel("新主密码（可选）", { exact: true }).fill(rotatedPassword);
    await manager.getByLabel("确认新主密码", { exact: true }).fill(rotatedPassword);
    await manager.getByRole("button", { name: "保存保护方式", exact: true }).click();
    await expect(manager.getByText(/主密码已更改/)).toBeVisible();
    await manager.getByRole("button", { name: "立即锁定" }).click();

    await manager.getByLabel("主密码", { exact: true }).fill(originalPassword);
    await manager.getByRole("button", { name: "解锁", exact: true }).click();
    await expect(manager.getByRole("alert")).toContainText("主密码错误");
    await manager.getByLabel("主密码", { exact: true }).fill(rotatedPassword);
    await manager.getByRole("button", { name: "解锁", exact: true }).click();
    await expect(manager.getByRole("heading", { name: "全部项目", exact: true })).toBeVisible();

    const removed = await manager.evaluate(async (itemId) => chrome.runtime.sendMessage({ type: "VAULT_DELETE_ITEM", itemId }), itemId) as { ok: boolean };
    expect(removed.ok).toBe(true);
    await manager.getByRole("button", { name: "设置与备份" }).click();
    await manager.locator('[data-settings-entry="backup"]').click();
    await manager.locator('.legacy-backup-options > summary').click();
    await manager.locator("label.file-action").filter({ hasText: "选择加密整库备份" }).locator('input[type="file"]').setInputFiles(backupPath);
    await manager.getByLabel("备份密码", { exact: true }).fill(originalPassword);
    await manager.getByLabel("恢复前的当前主密码").fill(rotatedPassword);
    manager.once("dialog", (dialog) => void dialog.accept());
    await manager.getByRole("button", { name: "验证并替换当前密码库" }).click();
    await expect(manager.getByText(/加密整库备份已完成原子恢复/)).toBeVisible();

    const restored = await manager.evaluate(async () => chrome.runtime.sendMessage({ type: "VAULT_LIST_ITEMS" })) as { ok: boolean; data: Array<{ id: string; title: string; password: string }> };
    expect(restored.ok).toBe(true);
    expect(restored.data).toEqual([expect.objectContaining({ id: itemId, title: "Recovered Login", password: "recovered-secret" })]);
    await manager.getByRole("button", { name: "立即锁定" }).click();
    await manager.getByLabel("主密码", { exact: true }).fill(originalPassword);
    await manager.getByRole("button", { name: "解锁", exact: true }).click();
    await expect(manager.getByRole("heading", { name: "全部项目", exact: true })).toBeVisible();
  } finally {
    await context?.close();
  }
});

async function launchManager(testInfo: TestInfo, profileName: string): Promise<{ context: BrowserContext; manager: Page }> {
  const extensionPath = path.resolve(process.env.MONICA_UX_EXTENSION || 'dist');
  const context = await launchTestContext(testInfo.outputPath(profileName), {
    channel: "chromium",
    headless: true, locale: "zh-CN",
    acceptDownloads: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).host;
  const manager = await context.newPage();
  await manager.goto(`chrome-extension://${extensionId}/index.html`);
  return { context, manager };
}

test("manager imports a CSV login without a name and skips rows with missing or extra columns", async ({}, testInfo) => {
  const { context, manager } = await launchManager(testInfo, "csv-import-profile");
  try {
    const masterPassword = crypto.randomUUID();
    await manager.getByRole("button", { name: "创建密码库", exact: true }).click();
    await manager.getByLabel("主密码", { exact: true }).fill(masterPassword);
    await manager.getByLabel("确认主密码", { exact: true }).fill(masterPassword);
    await manager.getByRole("button", { name: "创建并解锁" }).click();

    const url = "https://csv.example.test/sign-in";
    const username = "csv,reader";
    const csv = [
      "url,username,password",
      "https://short.example.test,short-row",
      `${url},"${username}",synthetic`,
      "https://long.example.test,long-row,synthetic,extra"
    ].join("\r\n");
    await manager.getByRole("button", { name: "设置与备份" }).click();
    await manager.locator('[data-settings-entry="transfer"]').click();
    await manager.locator("[data-transfer-file]").setInputFiles({
      name: "logins.csv", mimeType: "text/csv", buffer: Buffer.from(csv)
    });
    await manager.getByRole("button", { name: "读取并预览", exact: true }).click();
    const preview = manager.locator("[data-transfer-preview]");
    await expect(preview).toContainText("可导入 1 个项目");
    await expect(preview).toContainText("跳过 2 个");
    await preview.getByRole("button", { name: "导入 1 个项目", exact: true }).click();
    await expect(manager.getByText("已加密导入 1 个密码库项目。", { exact: true })).toBeVisible();

    await manager.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: /^登录项/ }).click();
    const titles = manager.locator(".item-card-main strong");
    await expect(titles).toHaveText([url]);
    await manager.reload();
    await expect(titles).toHaveText([url]);
    await manager.getByRole("button", { name: `查看${url}详情`, exact: true }).click();
    const detail = dialogContent(manager, { name: url, exact: true });
    const usernameRow = detail.locator(".detail-row").filter({ has: manager.getByText("用户名", { exact: true }) });
    await expect(usernameRow.locator(".detail-field-value")).toHaveText(username);
  } finally {
    await context.close();
  }
});

test("encrypted backup dialog rejects mismatched password and produces no download", async ({}, testInfo) => {
  let context: BrowserContext | undefined;
  try {
    const launched = await launchManager(testInfo, "export-mismatch-profile");
    context = launched.context;
    const { manager } = launched;
    await manager.getByRole("button", { name: "创建密码库", exact: true }).click();
    await manager.getByLabel("主密码", { exact: true }).fill("export mismatch password");
    await manager.getByLabel("确认主密码", { exact: true }).fill("export mismatch password");
    await manager.getByRole("button", { name: "创建并解锁" }).click();
    await expect(manager.getByRole("heading", { name: "全部项目", exact: true })).toBeVisible();

    await manager.getByRole("button", { name: "设置与备份" }).click();
    await manager.locator('[data-settings-entry="backup"]').click();
    await manager.locator('.legacy-backup-options > summary').click();
    await manager.getByRole("button", { name: "导出加密整库备份" }).click();
    const exportDialog = dialogContent(manager, { name: "导出加密整库备份" });
    await exportDialog.getByLabel("当前主密码", { exact: true }).fill("export mismatch password");
    await exportDialog.getByLabel("备份密码 *", { exact: true }).fill("intended-backup-password");
    await exportDialog.getByLabel("确认备份密码 *", { exact: true }).fill("different-confirmation-value");

    const downloadPromise = manager.waitForEvent("download", { timeout: 1500 }).catch(() => null);
    await exportDialog.getByRole("button", { name: "验证并导出" }).click();
    await expect(exportDialog.getByRole("alert")).toContainText("两次输入的备份密码不一致。");
    expect(await downloadPromise).toBeNull();
    await expect(exportDialog).toBeVisible();
  } finally {
    await context?.close();
  }
});

test("encrypted backup dialog cancels without exporting", async ({}, testInfo) => {
  let context: BrowserContext | undefined;
  try {
    const launched = await launchManager(testInfo, "export-cancel-profile");
    context = launched.context;
    const { manager } = launched;
    await manager.getByRole("button", { name: "创建密码库", exact: true }).click();
    await manager.getByLabel("主密码", { exact: true }).fill("export cancel password");
    await manager.getByLabel("确认主密码", { exact: true }).fill("export cancel password");
    await manager.getByRole("button", { name: "创建并解锁" }).click();
    await expect(manager.getByRole("heading", { name: "全部项目", exact: true })).toBeVisible();

    await manager.getByRole("button", { name: "设置与备份" }).click();
    await manager.locator('[data-settings-entry="backup"]').click();
    await manager.locator('.legacy-backup-options > summary').click();
    await manager.getByRole("button", { name: "导出加密整库备份" }).click();
    const exportDialog = dialogContent(manager, { name: "导出加密整库备份" });
    await exportDialog.getByLabel("备份密码 *", { exact: true }).fill("would-be-exported-value");
    await exportDialog.getByLabel("确认备份密码 *", { exact: true }).fill("would-be-exported-value");

    const downloadPromise = manager.waitForEvent("download", { timeout: 1500 }).catch(() => null);
    await exportDialog.getByRole("button", { name: "取消" }).click();
    await expect(exportDialog).toHaveCount(0);
    expect(await downloadPromise).toBeNull();
  } finally {
    await context?.close();
  }
});

test("device-key vault restores an encrypted backup while leaving the current password empty", async ({}, testInfo) => {
  let context: BrowserContext | undefined;
  try {
    const launched = await launchManager(testInfo, "device-key-restore-profile");
    context = launched.context;
    const { manager } = launched;
    // Export with fresh authentication, then switch the target to device-key
    // protection before restoring. Device-key export without Hello is blocked.
    const exportPassword = "device-key export authentication";
    await manager.getByRole("button", { name: "创建密码库", exact: true }).click();
    await manager.getByLabel("主密码", { exact: true }).fill(exportPassword);
    await manager.getByLabel("确认主密码", { exact: true }).fill(exportPassword);
    await manager.getByRole("button", { name: "创建并解锁" }).click();
    await expect(manager.getByRole("heading", { name: "全部项目", exact: true })).toBeVisible();

    const createdAt = new Date().toISOString();
    const itemId = "device-key-login";
    const upsert = await manager.evaluate(async ({ itemId, createdAt }) => chrome.runtime.sendMessage({
      type: "VAULT_UPSERT_ITEM",
      item: { id: itemId, kind: "login", title: "Device-key Login", username: "joy", password: "device-secret", uris: ["https://device.example.com"], customFields: [], favorite: false, notes: "", createdAt, updatedAt: createdAt, providerRefs: [] }
    }), { itemId, createdAt }) as { ok: boolean; error?: string };
    expect(upsert.ok, upsert.error).toBe(true);

    await manager.getByRole("button", { name: "设置与备份" }).click();
    await manager.locator('[data-settings-entry="backup"]').click();
    await manager.locator('.legacy-backup-options > summary').click();
    await manager.getByRole("button", { name: "导出加密整库备份" }).click();
    const exportDialog = dialogContent(manager, { name: "导出加密整库备份" });
    const backupPassword = "independent-backup-password";
    await exportDialog.getByLabel("当前主密码", { exact: true }).fill(exportPassword);
    await exportDialog.getByLabel("备份密码 *", { exact: true }).fill(backupPassword);
    await exportDialog.getByLabel("确认备份密码 *", { exact: true }).fill(backupPassword);
    const downloadPromise = manager.waitForEvent("download");
    await exportDialog.getByRole("button", { name: "验证并导出" }).click();
    const download = await downloadPromise;
    const backupPath = testInfo.outputPath("device-key-encrypted-backup.json");
    await download.saveAs(backupPath);

    await manager.locator('[data-settings-back]').click();
    await manager.locator('[data-settings-entry="protection"]').click();
    await manager.getByRole("button", { name: "更改保护方式", exact: true }).click();
    await manager.getByLabel("当前主密码", { exact: true }).fill(exportPassword);
    await manager.getByRole("button", { name: "保存保护方式", exact: true }).click();
    await expect(manager.getByText(/主密码已更改/)).toBeVisible();
    await manager.locator('[data-settings-entry="backup"]').click();
    await manager.locator('.legacy-backup-options > summary').click();
    await manager.getByRole("button", { name: "导出加密整库备份", exact: true }).click();
    const blockedExport = dialogContent(manager, { name: "导出加密整库备份" });
    await expect(blockedExport.getByRole("alert")).toContainText("设置主密码或注册 Windows Hello");
    await expect(blockedExport.getByRole("button", { name: "验证并导出", exact: true })).toBeDisabled();
    await blockedExport.getByRole("button", { name: "取消", exact: true }).click();
    await manager.locator("label.file-action").filter({ hasText: "选择加密整库备份" }).locator('input[type="file"]').setInputFiles(backupPath);
    // Device-key hint must be visible; current password stays empty on purpose.
    await expect(manager.locator('.settings-password-field small').filter({ hasText: /设备密钥模式可留空/ })).toBeVisible();
    await manager.getByLabel("备份密码", { exact: true }).fill(backupPassword);
    manager.once("dialog", (dialog) => void dialog.accept());
    await manager.getByRole("button", { name: "验证并替换当前密码库" }).click();
    await expect(manager.getByText(/加密整库备份已完成原子恢复/)).toBeVisible();

    const restored = await manager.evaluate(async () => chrome.runtime.sendMessage({ type: "VAULT_LIST_ITEMS" })) as { ok: boolean; data: Array<{ id: string; title: string; password: string }> };
    expect(restored.ok).toBe(true);
    expect(restored.data).toEqual([expect.objectContaining({ id: itemId, title: "Device-key Login", password: "device-secret" })]);
  } finally {
    await context?.close();
  }
});
