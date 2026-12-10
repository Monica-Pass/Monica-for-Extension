import { expect, test as base, type Page } from "@playwright/test";
import { createHmac } from "node:crypto";
import path from "node:path";
import bwip from "bwip-js";
import QRCode from "qrcode";
import type { LoginItem } from "../../src/core/model";
import { launchTestContext } from "./fixtures/edge";
import { chooseOption, dialogContent, editorTypeControl } from "./fixtures/material";

const master = "Synthetic draft scan and preview fixture";
const otpKey = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

async function send<T = unknown>(page: Page, request: object): Promise<T> {
  const response = await page.evaluate(value => chrome.runtime.sendMessage(value), request);
  expect(response.ok, response.error).toBe(true);
  return response.data as T;
}
const list = (page: Page) => send<LoginItem[]>(page, { type: "VAULT_LIST_ITEMS" });

const test = base.extend<{ manager: Page }>({
  manager: async ({}, use, info) => {
    const extension = path.resolve("dist");
    const context = await launchTestContext(info.outputPath("profile"), {
      channel: "chromium", headless: true, locale: "zh-CN", reducedMotion: "reduce", viewport: { width: 1200, height: 900 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    try {
      await context.route(/^https?:/, request => request.abort());
      const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
      const page = await context.newPage();
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
      await send(page, { type: "VAULT_SETUP", masterPassword: master });
      await page.reload();
      await use(page);
    } finally { await context.close(); }
  },
});

function editor(page: Page) { return page.locator(".login-item-form"); }
const fileControl = (page: Page) => editor(page).locator("[data-editor-code-file]");
const qrImage = async (text: string) => ({ name: "synthetic-qr.png", mimeType: "image/png", buffer: await QRCode.toBuffer(text, { width: 380, margin: 4 }) });
async function changeType(page: Page, value: "WIFI" | "BARCODE" | "PASSWORD") {
  await chooseOption(editorTypeControl(dialogContent(page)), value);
}
async function create(page: Page) {
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await expect(editor(page)).toBeVisible();
}
async function save(page: Page) {
  await dialogContent(page).getByRole("button", { name: "加密保存", exact: true }).click();
  await expect(editor(page)).toHaveCount(0);
  await page.reload();
}

test("Wi-Fi imports an actual image by keyboard and saves only after confirming the editor", async ({ manager: page }, info) => {
  await create(page);
  await changeType(page, "WIFI");
  const form = editor(page);
  const title = form.getByLabel("名称 *", { exact: true });
  const ssid = form.getByLabel("SSID", { exact: true });
  await title.fill("Synthetic named network");
  await ssid.fill("Original network");
  await form.getByLabel("备注", { exact: true }).fill("Retained synthetic note");
  const open = form.getByRole("button", { name: "识别 Wi-Fi 二维码", exact: true });
  await open.focus();
  const picker = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await picker).setFiles(await qrImage("https://unrelated.example.test/"));
  await expect(form.locator(".code-image-action [role=alert]")).toHaveText("这不是 Wi-Fi 二维码。");
  await expect(ssid).toHaveValue("Original network");

  await fileControl(page).setInputFiles(await qrImage("WIFI:T:WPA3;S:Office\\;East;P:Synthetic\\:Network;H:true;;"));
  await expect(ssid).toHaveValue("Office;East");
  await expect(form.getByLabel("Wi-Fi 密码", { exact: true })).toHaveValue("Synthetic:Network");
  await expect(form.getByRole("combobox", { name: "安全类型" })).toHaveJSProperty("value", "WPA3");
  await expect(title).toHaveValue("Synthetic named network");
  await expect(form.getByLabel("备注", { exact: true })).toHaveValue("Retained synthetic note");
  await expect(form.locator(".code-image-action [role=status]")).toContainText("已填入表单");
  expect(await list(page)).toEqual([]);
  if (process.env.MONICA_E2E_PARITY_EVIDENCE === "1") {
    await open.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("wifi-image-import.png") });
  }
  await save(page);
  const rows = await list(page);
  expect(rows).toMatchObject([{ title: "Synthetic named network", loginType: "WIFI", password: "Synthetic:Network", notes: "Retained synthetic note" }]);
  expect(JSON.parse(rows[0].wifiMetadata!)).toMatchObject({ ssid: "Office;East", security: "WPA3", hiddenNetwork: true });
});

test("the barcode editor reads QR, EAN-13 and rotated Code 128 images offline", async ({ manager: page }, info) => {
  await create(page);
  await changeType(page, "BARCODE");
  const content = editor(page).getByLabel("条码内容", { exact: true });
  await fileControl(page).setInputFiles(await qrImage("Monica 条码 QR"));
  await expect(content).toHaveValue("Monica 条码 QR");
  const barcode = async (bcid: string, text: string, rotate: "N" | "R") => ({
    name: bcid + ".png", mimeType: "image/png", buffer: await bwip.toBuffer({
      bcid, text, rotate, scale: 3, height: 18, paddingwidth: 12, paddingheight: 9, backgroundcolor: "FFFFFF",
    }),
  });
  await fileControl(page).setInputFiles(await barcode("ean13", "5901234123457", "N"));
  await expect(content).toHaveValue("5901234123457");
  await fileControl(page).setInputFiles(await barcode("code128", "MONICA-SCAN-128", "R"));
  await expect(content).toHaveValue("MONICA-SCAN-128");
  await expect(editor(page).getByRole("radio", { name: "Code 128", exact: true })).toBeChecked();
  if (process.env.MONICA_E2E_PARITY_EVIDENCE === "1") {
    await editor(page).locator("[data-editor-code-open]").scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("barcode-image-import.png") });
  }
  await save(page);
  expect(await list(page)).toMatchObject([{ title: "条码", loginType: "BARCODE", password: "MONICA-SCAN-128" }]);
});

test("a late image does not overwrite manual edits or another entry type", async ({ manager: page }) => {
  await create(page);
  await changeType(page, "BARCODE");
  type GatedWindow = Window & { decodeGate?: () => void; finished?: number };
  await page.evaluate(() => {
    const browserDecode = window.createImageBitmap;
    window.createImageBitmap = (async (file: Blob) => {
      const state = window as GatedWindow;
      await new Promise<void>(resolve => { state.decodeGate = resolve; });
      state.decodeGate = undefined;
      const bitmap = await browserDecode(file);
      state.finished = (state.finished || 0) + 1;
      return bitmap;
    }) as typeof createImageBitmap;
  });
  const start = async () => {
    await fileControl(page).setInputFiles(await qrImage("LATE-BARCODE"));
    await expect.poll(() => page.evaluate(() => Boolean((window as GatedWindow).decodeGate))).toBe(true);
  };
  const release = () => page.evaluate(() => (window as GatedWindow).decodeGate?.());
  await start();
  await editor(page).getByLabel("条码内容", { exact: true }).fill("Manually edited");
  await release();
  await expect(editor(page).locator(".code-image-action [role=alert]")).toHaveText("表单已更改，请重新选择图片。");
  await expect(editor(page).getByLabel("条码内容", { exact: true })).toHaveValue("Manually edited");
  await start();
  await changeType(page, "WIFI");
  await release();
  await expect.poll(() => page.evaluate(() => (window as GatedWindow).finished)).toBe(2);
  await expect(editor(page).getByLabel("SSID", { exact: true })).toHaveValue("");
  await changeType(page, "BARCODE");
  await expect(editor(page).getByLabel("条码内容", { exact: true })).toHaveValue("Manually edited");
  expect(await list(page)).toEqual([]);
});

function codeAt(counter: number, algorithm: string, digits: number) {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac(algorithm, "12345678901234567890").update(bytes).digest();
  const offset = hmac[hmac.length - 1] & 15;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % (10 ** digits)).padStart(digits, "0");
}

test("password drafts preview time-based and counter-based codes without saving or advancing", async ({ manager: page }, info) => {
  const time = new Date("2026-12-10T09:00:15.000Z");
  await page.clock.install({ time: new Date(time.getTime() - 1000) });
  await page.clock.pauseAt(time);
  await create(page);
  const input = editor(page).getByLabel("OTP 密钥", { exact: true });
  const preview = editor(page).locator("[data-editor-otp-preview]");
  const code = preview.locator("[data-editor-otp-code]");
  await expect(preview).toHaveCount(0);
  await input.fill(`otpauth://totp/Example?secret=${otpKey}&algorithm=SHA256&digits=8&period=45`);
  const step = Math.floor(time.getTime() / 45_000);
  const remaining = 45 - Math.floor(time.getTime() / 1000) % 45;
  await expect(code).toHaveText(codeAt(step, "sha256", 8));
  await expect(preview).toContainText(`${remaining} 秒`);
  await page.clock.runFor(remaining * 1000);
  await expect(code).toHaveText(codeAt(step + 1, "sha256", 8));
  if (process.env.MONICA_E2E_PARITY_EVIDENCE === "1") {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 320, height: 690 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "175%"; });
    await preview.scrollIntoViewIfNeeded();
    expect(await preview.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath("otp-draft-preview.png") });
  }
  const hotp = `otpauth://hotp/Example?secret=${otpKey}&counter=23`;
  await input.fill(hotp);
  await expect(code).toHaveText(codeAt(23, "sha1", 6));
  await expect(preview).toContainText("计数 23");
  await page.clock.runFor(60_000);
  await expect(code).toHaveText(codeAt(23, "sha1", 6));
  await expect(input).toHaveValue(hotp);
  expect(await list(page)).toEqual([]);
  await send(page, { type: "VAULT_LOCK" });
  await expect(preview).toHaveCount(0);
  await send(page, { type: "VAULT_UNLOCK", masterPassword: master });
  expect(await list(page)).toEqual([]);
});
