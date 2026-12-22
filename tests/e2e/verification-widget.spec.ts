import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchTestContext } from './fixtures/edge';

test('both scripts skip challenge documents while the surrounding login stays usable', async ({}, info) => {
  const extension = path.resolve('dist');
  const context = await launchTestContext(info.outputPath('profile'), {
    channel: 'chromium', headless: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const site = 'https://login.example.test/';
    const challenge = 'https://challenges.cloudflare.com/synthetic';
    const platform = site + 'cdn-cgi/challenge-platform/synthetic';
    // Serve only in-memory fixtures, including the exact excluded hostname.
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url === challenge || url === platform) {
        return route.fulfill({contentType: 'text/html', body: '<input autocomplete=username>'});
      }
      if (url !== site) return route.abort();
      return route.fulfill({contentType: 'text/html', body:
        '<form><div class="cf-turnstile"><input autocomplete=username></div>' +
        '<input id="user" autocomplete=username><input type=password></form>' +
        '<iframe src="' + challenge + '"></iframe><iframe src="' + platform + '"></iframe>'});
    });
    const page = await context.newPage();
    await page.goto(site);
    const bridge = () => ({
      shadow: Object.hasOwn(Element.prototype.attachShadow, '__monicaShadowBridge'),
      passkey: Object.hasOwn(navigator.credentials, '__monicaPasskey')
    });
    expect(await page.evaluate(bridge)).toEqual({shadow: true, passkey: true});
    for (const url of [challenge, platform]) {
      const frame = page.frame({url});
      expect(frame).toBeTruthy();
      expect(await frame!.evaluate(bridge)).toEqual({shadow: false, passkey: false});
    }
    const scans = () => worker.evaluate(async url => {
      const [tab] = await chrome.tabs.query({url});
      const frames = await chrome.webNavigation.getAllFrames({tabId: tab.id!});
      return Promise.all((frames ?? []).map(async frame => {
        const result = await chrome.tabs.sendMessage(tab.id!, {type: 'MONICA_SCAN_PAGE'}, {documentId: frame.documentId})
          .catch(() => undefined);
        return [frame.url, result?.ok ?? false, result?.hasPasswordField ?? false];
      }));
    }, site);
    await expect.poll(scans).toEqual(expect.arrayContaining([[site, true, true], [challenge, false, false], [platform, false, false]]));
    await page.locator('.cf-turnstile input').focus();
    await expect.poll(scans).toContainEqual([site, true, false]);
    await page.locator('#user').focus();
    await expect.poll(scans).toContainEqual([site, true, true]);
  } finally { await context.close(); }
});
