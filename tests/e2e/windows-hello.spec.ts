import { launchTestContext } from './fixtures/edge';
import { expect, test, type BrowserContext } from "@playwright/test";
import path from "node:path";

test("Windows Hello management stays manager-only and unlock stays scoped to manager/popup", async ({}, testInfo) => {
  const extensionPath = path.resolve("dist");
  let context: BrowserContext | undefined;
  try {
    context = await launchTestContext(testInfo.outputPath("windows-hello-profile"), {
      channel: "chromium",
      headless: true, locale: "zh-CN",
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const extensionId = new URL(worker.url()).host;
    const manager = await context.newPage();
    await manager.goto(`chrome-extension://${extensionId}/index.html`);

    const setup = await manager.evaluate(async () => chrome.runtime.sendMessage({ type: "VAULT_SETUP", masterPassword: "" }));
    expect(setup).toMatchObject({ ok: true });
    await manager.reload();
    await expect(manager.getByRole("heading", { name: "全部项目", exact: true })).toBeVisible();

    await manager.getByRole("button", { name: "设置与备份" }).click();
    await expect(manager.locator('[data-settings-entry="protection"]')).toContainText("设备密钥 · Windows Hello 未注册");
    await manager.locator('[data-settings-entry="protection"]').click();
    const helloDisclosure = manager.locator('[data-settings-page="protection"]');
    await expect(helloDisclosure.getByText("使用 Windows Hello 保护设备密钥；私钥不离开本机。")).toBeVisible();

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const popupHello = await popup.evaluate(async () => chrome.runtime.sendMessage({ type: "VAULT_HELLO_STATUS" })) as { ok: boolean; error?: string };
    expect(popupHello.ok).toBe(false);
    expect(popupHello.error).toContain("只允许 Monica 管理页调用");
    for (const request of [{ type: "VAULT_HELLO_ENROLL" }, { type: "VAULT_HELLO_REVOKE", confirmed: true }]) {
      const popupMutation = await popup.evaluate(async (message) => chrome.runtime.sendMessage(message), request) as { ok: boolean; error?: string };
      expect(popupMutation.ok).toBe(false);
      expect(popupMutation.error).toContain("只允许 Monica 管理页调用");
    }
    const picker = await context.newPage();
    await picker.goto(`chrome-extension://${extensionId}/autofill-picker.html`);
    for (const request of [{ type: "VAULT_UNLOCK_HELLO" }, { type: "VAULT_HELLO_UNLOCK_STATE" }]) {
      const rejected = await picker.evaluate(async (message) => chrome.runtime.sendMessage(message), request) as { ok: boolean; error?: string };
      expect(rejected.ok).toBe(false);
      expect(rejected.error).toContain("只允许 Monica 管理页或工具栏弹窗调用");
    }
    await picker.close();

    const lock = await manager.evaluate(async () => chrome.runtime.sendMessage({ type: "VAULT_LOCK" }));
    expect(lock).toMatchObject({ ok: true });
    await manager.reload();
    await expect(manager.getByRole("heading", { name: "解锁 Monica" })).toBeVisible();
    await expect(manager.getByLabel('主密码', { exact: true })).toHaveValue('');
    await expect(manager.getByRole('button', { name: '使用 Windows Hello 解锁', exact: true })).toHaveCount(0);
    expect(await manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_STATUS' }))).toMatchObject({ ok: true, data: 'locked' });

    const dimensions = await manager.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      // The redesigned auth backdrop has a tonal gradient; controls stay solid.
      controlGradients: [...document.querySelectorAll<HTMLElement>("input, m3e-button, m3e-icon-button")]
        .map((element) => getComputedStyle(element).backgroundImage)
        .filter((value) => value.includes("gradient"))
    }));
    expect(dimensions.scrollWidth).toBe(dimensions.clientWidth);
    expect(dimensions.controlGradients).toEqual([]);
    await manager.getByRole('button', { name: '解锁', exact: true }).click();
    await expect(manager.getByRole('heading', { name: '全部项目', exact: true })).toBeVisible();
    expect(await manager.evaluate(() => chrome.runtime.sendMessage({ type: 'VAULT_STATUS' }))).toMatchObject({ ok: true, data: 'unlocked' });
  } finally {
    await context?.close();
  }
});
