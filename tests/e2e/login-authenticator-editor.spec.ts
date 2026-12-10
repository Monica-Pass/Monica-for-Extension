import { expect, test as base, type Page } from "@playwright/test";
import { createHmac } from "node:crypto";
import path from "node:path";
import QRCode from "qrcode";
import type { LoginItem, TotpItem, VaultItem } from "../../src/core/model";
import { launchTestContext } from "./fixtures/edge";
import { chooseOption, dialogContent, dialogSurface } from "./fixtures/material";

const master = "Synthetic inline OTP editor password";
const key = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const existingKey = "JBSWY3DPEHPK3PXP";
const docs = (page: Page) => page.locator("[data-login-authenticator-dialog]");
const list = (page: Page) => send<VaultItem[]>(page, { type: "VAULT_LIST_ITEMS" });

async function send<T = unknown>(page: Page, request: object): Promise<T> {
  const response = await page.evaluate(input => chrome.runtime.sendMessage(input), request);
  expect(response.ok, response.error).toBe(true);
  return response.data as T;
}

const test = base.extend<{ manager: Page }>({
  manager: async ({}, use, info) => {
    const extension = path.resolve("dist");
    const context = await launchTestContext(info.outputPath("profile"), {
      channel: "chromium", headless: true, locale: "zh-CN", reducedMotion: "reduce", viewport: { width: 1200, height: 900 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    try {
      const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
      const page = await context.newPage();
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await send(page, { type: "VAULT_SETUP", masterPassword: master });
      await page.reload();
      await use(page);
    } finally { await context.close(); }
  },
});

async function newLogin(page: Page, name: string) {
  await page.getByRole("button", { name: "新建", exact: true }).click();
  const editor = dialogContent(page, { name: "添加密码", exact: true });
  await editor.getByLabel("名称 *", { exact: true }).fill(name);
  await editor.getByLabel("用户名", { exact: true }).fill("fixture@example.test");
  await editor.getByLabel("密码", { exact: true }).fill("synthetic example password");
  return editor;
}

test("a QR image configures a nondefault authenticator on a new password and survives reopening", async ({ manager: page }, info) => {
  const title = "Synthetic QR login";
  const editor = await newLogin(page, title);
  const open = editor.locator("[data-login-authenticator-open]");
  await open.focus();
  await page.keyboard.press("Enter");
  const otp = docs(page);
  await expect(otp.getByRole("heading", { name: "添加内嵌验证器" })).toBeVisible();
  const image = otp.locator("[data-authenticator-qr-input]");
  const upload = async (value: string) => image.setInputFiles({ name: "synthetic-otp.png", mimeType: "image/png",
    buffer: await QRCode.toBuffer(value, { width: 320, margin: 3 }) });
  await upload("https://not-an-authenticator.example.test/");
  await expect(otp.locator("[data-authenticator-error]")).toContainText("请输入有效的 OTP 链接");
  expect(await list(page)).toEqual([]);

  const uri = otp.locator("[data-authenticator-uri-input]");
  await uri.fill(`otpauth://hotp/Example?secret=${existingKey}&counter=23`);
  await uri.press("Enter");
  await expect(otp.locator("[data-authenticator-counter]")).toHaveValue("23");
  expect(await list(page)).toEqual([]);

  const raw = `otpauth://totp/Example%3Aalice?secret=${key}&algorithm=SHA256&digits=8&period=45&vendor=keep`;
  await upload(raw);
  await expect(otp.locator("[data-authenticator-status]")).toContainText("已导入验证器参数");
  await expect(otp.locator("[data-authenticator-counter]")).toHaveCount(0);
  await expect(otp.locator("[data-authenticator-secret]")).toHaveAttribute("type", "password");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 320, height: 690 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "175%"; });
  await otp.getByText("验证器高级设置", { exact: true }).click();
  await expect(otp.locator("[data-authenticator-period]")).toHaveValue("45");
  await expect(otp.locator("[data-authenticator-digits]")).toHaveValue("8");
  expect(await dialogSurface(otp).evaluate(node => {
    const rect = node.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= document.documentElement.clientWidth + 1 && node.scrollWidth <= node.clientWidth + 1;
  })).toBe(true);
  if (process.env.MONICA_E2E_EDITOR_EVIDENCE === "1") {
    await page.screenshot({ path: info.outputPath("inline-authenticator-narrow.png") });
  }
  await otp.locator("[data-authenticator-apply]").click();
  await expect(otp).toHaveCount(0);
  await expect(open).toBeFocused();
  expect(await list(page)).toEqual([]);
  await editor.getByRole("button", { name: "加密保存", exact: true }).click();
  await expect(editor).toHaveCount(0);
  expect(await list(page)).toMatchObject([{ kind: "login", title, totpSecret: raw }]);

  await page.setViewportSize({ width: 1200, height: 900 });
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  const instant = new Date("2026-01-01T00:00:15Z");
  await page.clock.setFixedTime(instant);
  await page.reload();
  await page.getByRole("button", { name: `查看${title}详情`, exact: true }).click();
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(instant.getTime() / 45_000)));
  const digest = createHmac("sha256", "12345678901234567890").update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const code = String((digest.readUInt32BE(offset) & 0x7fffffff) % 100_000_000).padStart(8, "0");
  await expect(page.locator(".detail-dialog .totp-code-cell strong")).toHaveText(code);
  await page.locator(".detail-dialog").getByRole("button", { name: "编辑", exact: true }).click();
  await dialogContent(page, { name: "编辑密码", exact: true }).locator("[data-login-authenticator-open]").click();
  await otp.getByText("验证器高级设置", { exact: true }).click();
  await expect(otp.locator("[data-authenticator-algorithm]")).toHaveJSProperty("value", "SHA256");
  await expect(otp.locator("[data-authenticator-period]")).toHaveValue("45");
});

test("editing a credential group's HOTP changes only that group, and Escape leaves its existing link alone", async ({ manager: page }, info) => {
  const title = "Synthetic credential group";
  const time = "2026-01-01T00:00:00Z";
  const projectId = "813fe098-301d-479b-8ae1-000000000001";
  const common = { title, kind: "login" as const, notes: "", password: "synthetic group password", uris: [], favorite: false,
    createdAt: time, updatedAt: time, providerRefs: [], passwordGroupId: projectId };
  const linked: TotpItem = { kind: "totp", id: "standalone-otp", title: "Standalone", notes: "", favorite: false,
    createdAt: time, updatedAt: time, providerRefs: [], secret: existingKey, algorithm: "SHA1", digits: 6, period: 30, otpType: "TOTP" };
  const originals: LoginItem[] = [1, 2, 3].map(row => ({ ...common, id: `credential-${row}`,
    username: row === 1 ? "first" : "second", boundTotpItemId: linked.id, totpSecret: existingKey,
    customFields: [{ name: "monica.content.credential", protected: true, value: JSON.stringify({ version: 1, projectId,
      groupId: `813fe098-301d-479b-8ae1-00000000000${row === 1 ? "2" : "3"}`,
      passwordId: `813fe098-301d-479b-8ae1-00000000001${row}`, label: row === 1 ? "First" : "Second", primary: row === 1,
      groupOrder: row === 1 ? 0 : 1, passwordOrder: row === 3 ? 1 : 0 }) }] }));
  await send(page, { type: "VAULT_IMPORT_ITEMS", items: [...originals, linked] });
  const before = await list(page);
  await page.reload();
  await page.getByRole("button", { name: `查看${title}详情`, exact: true }).click();
  await page.locator(".detail-dialog").getByRole("button", { name: "编辑", exact: true }).click();
  const editor = dialogContent(page, { name: "编辑密码", exact: true });
  await editor.getByRole("button", { name: "Second", exact: true }).click();
  const group = page.locator(".editor-content-dialog").filter({ has: page.getByRole("heading", { name: "Second", exact: true }) });
  const open = group.locator("[data-login-authenticator-open]");
  await open.click();
  const otp = docs(page);
  await expect(otp.locator("[data-authenticator-apply]")).toHaveAccessibleName("改用内嵌验证器");
  await otp.locator("[data-authenticator-secret]").fill(key);
  await page.keyboard.press("Escape");
  await expect(otp).toHaveCount(0);
  await expect(open).toBeFocused();
  expect(await list(page)).toEqual(before);

  await open.click();
  await expect(otp.locator("[data-authenticator-secret]")).toHaveValue(existingKey);
  await chooseOption(otp.locator("[data-authenticator-type]"), "HOTP");
  await otp.locator("[data-authenticator-secret]").fill(key);
  await otp.locator("[data-authenticator-counter]").fill("9007199254740993");
  if (process.env.MONICA_E2E_EDITOR_EVIDENCE === "1") {
    await page.screenshot({ path: info.outputPath("inline-authenticator-hotp.png") });
  }
  await otp.locator("[data-authenticator-apply]").click();
  await expect(otp).toHaveCount(0);
  expect(await list(page)).toEqual(before);
  await group.getByRole("button", { name: "完成", exact: true }).click();
  await editor.getByRole("button", { name: "加密保存", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await page.reload();
  const saved = await list(page);
  expect(saved).toHaveLength(4);
  expect(saved.find(item => item.id === linked.id)).toEqual(before.find(item => item.id === linked.id));
  expect(saved.find(item => item.id === "credential-1")).toMatchObject({ totpSecret: existingKey, boundTotpItemId: linked.id });
  for (const id of ["credential-2", "credential-3"]) {
    const row = saved.find(item => item.id === id) as LoginItem;
    expect(row.boundTotpItemId).toBe("");
    expect(new URL(row.totpSecret!).searchParams.get("counter")).toBe("9007199254740993");
  }
});

test("locking the vault discards a QR import that has not finished", async ({ manager: page }) => {
  await newLogin(page, "Unsaved OTP");
  await page.locator("[data-login-authenticator-open]").click();
  // Hold a real image decode until the lock signal has cleared the editor.
  type DecodeTestWindow = Window & { releaseScan?: () => void; scanReleased?: boolean };
  await page.evaluate(() => {
    const decode = window.createImageBitmap;
    window.createImageBitmap = (async (file: Blob) => {
      await new Promise<void>(resolve => { (window as DecodeTestWindow).releaseScan = resolve; });
      const bitmap = await decode(file);
      (window as DecodeTestWindow).scanReleased = true;
      return bitmap;
    }) as typeof createImageBitmap;
  });
  await docs(page).locator("[data-authenticator-qr-input]").setInputFiles({ name: "synthetic.png", mimeType: "image/png",
    buffer: await QRCode.toBuffer(`otpauth://totp/Lock?secret=${key}`) });
  await expect.poll(() => page.evaluate(() => Boolean((window as DecodeTestWindow).releaseScan))).toBe(true);
  await send(page, { type: "VAULT_LOCK" });
  await expect(docs(page)).toHaveCount(0);
  await page.evaluate(() => (window as DecodeTestWindow).releaseScan?.());
  await expect.poll(() => page.evaluate(() => Boolean((window as DecodeTestWindow).scanReleased))).toBe(true);
  await send(page, { type: "VAULT_UNLOCK", masterPassword: master });
  await page.reload();
  expect(await list(page)).toEqual([]);
  const editor = await newLogin(page, "Fresh OTP");
  await editor.locator("[data-login-authenticator-open]").click();
  await expect(docs(page).locator("[data-authenticator-secret]")).toHaveValue("");
});
