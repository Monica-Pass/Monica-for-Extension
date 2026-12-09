import path from "node:path";
import { expect, test, type Locator } from "@playwright/test";
import { launchTestContext } from "./fixtures/edge";

async function expectGlyphCentered(badge: Locator) {
  await expect(badge).toBeVisible();
  await expect.poll(async () => badge.evaluate(async host => {
    const glyph = host.querySelector("m3e-icon");
    const text = glyph?.shadowRoot?.querySelector(".icon");
    if (!text?.textContent) return Number.POSITIVE_INFINITY;
    const style = getComputedStyle(text);
    await document.fonts.load(style.fontSize + " " + style.fontFamily, text.textContent);
    const range = document.createRange();
    range.selectNodeContents(text);
    const ink = range.getBoundingClientRect();
    if (Math.abs(ink.width - parseFloat(style.fontSize)) > 0.5) return Number.POSITIVE_INFINITY;
    const circle = host.getBoundingClientRect();
    return Math.max(
      Math.abs(ink.x + ink.width / 2 - circle.x - circle.width / 2),
      Math.abs(ink.y + ink.height / 2 - circle.y - circle.height / 2),
    );
  })).toBeLessThanOrEqual(0.75);
}

test("Material Symbols align inside rounded backgrounds in the manager and popup", async ({}, info) => {
  const dist = path.resolve(process.env.MONICA_UX_EXTENSION || "dist");
  const context = await launchTestContext(info.outputPath("profile"), {
    channel: "chromium", headless: true, locale: "zh-CN", colorScheme: "dark", reducedMotion: "reduce",
    viewport: { width: 1200, height: 900 }, args: [ "--disable-extensions-except=" + dist, "--load-extension=" + dist ],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const url = "chrome-extension://" + new URL(worker.url()).host;
    const page = await context.newPage();
    await page.goto(url + "/index.html");
    expect(await page.evaluate(() => chrome.runtime.sendMessage({ type: "VAULT_SETUP", masterPassword: "Synthetic icon layout fixture" }))).toMatchObject({ ok: true });
    await page.reload();
    await page.locator(".sidebar").getByRole("button", { name: "设置与备份", exact: true }).click();
    await page.locator("[data-settings-entry=wifi-sync]").click();
    await expectGlyphCentered(page.locator(".settings-subpage-badge"));
    await expectGlyphCentered(page.locator("[data-nearby-connection] .m3e-icon-badge"));
    await expectGlyphCentered(page.locator(".nearby-empty-row .m3e-icon-badge"));

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 420, height: 600 });
    await popup.goto(url + "/popup.html");
    const badges = popup.locator(".popup-shell .m3e-icon-badge:visible");
    await expect(badges.first()).toBeVisible();
    for (const badge of await badges.all()) await expectGlyphCentered(badge);
  } finally {
    await context.close();
  }
});
