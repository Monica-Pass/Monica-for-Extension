// Measure the manifest popup document on a fresh Chrome profile. No toolbar clicks or sign-in.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, errors } from '@playwright/test';

const profiles = 5;
const repeats = 20;
const timeout = 10_000;
const products = new Map([
  ['lebnfedmijifofonogjdphpojihgohmc', ['Monica', ['Get started', '开始设置']]],
  ['ghmbeldphafepmbegfdlkpapadhbakde', ['Proton Pass', ['Sign in with Proton', '使用 Proton 登录']]],
  ['nngceckbapebfimnlniiiahkandclblb', ['Bitwarden', ['Log in', '登录']]],
  ['aeblfdkhhhdcdjpifhhbdiojplfjncoa', ['1Password', ['Sign in', 'Get started', 'Continue', '登录', '开始使用', '继续']]]
]);

function stats(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const percentile = p => sorted[Math.ceil(sorted.length * p) - 1] ?? null;
  return { count: sorted.length, p50ms: percentile(0.5), p95ms: percentile(0.95) };
}

async function sample(context, url, labels) {
  const page = await context.newPage();
  try {
    // Start before application scripts run. Sampling after goto would miss fast first frames.
    await page.addInitScript(({ labels, timeout }) => {
      function check() {
        if (performance.now() >= timeout) {
          window.popupMeasurement = null;
          return;
        }
        for (const el of document.querySelectorAll('button, m3e-button, a[href], [role="button"]')) {
          if (!labels.includes(el.innerText?.trim()) || el.disabled || el.closest('[inert],[aria-disabled="true"]')) continue;
          if (!el.matches(':defined') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
          const { x, y, width, height } = el.getBoundingClientRect();
          if (!width || !height || !el.contains(document.elementFromPoint(x + width / 2, y + height / 2))) continue;
          window.popupMeasurement = performance.now();
          return;
        }
        requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
    }, { labels, timeout });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    await page.bringToFront();
    await page.waitForFunction(() => window.popupMeasurement !== undefined, null, { timeout });
    const actionMs = await page.evaluate(() => window.popupMeasurement);
    return Number.isFinite(actionMs) ? { status: 'ready', actionMs } : { status: 'action-timeout' };
  } catch (error) {
    if (page.isClosed()) return { status: 'closed' };
    if (error instanceof errors.TimeoutError) return { status: 'browser-timeout' };
    throw error;
  } finally {
    await page.close();
  }
}

async function measure(path, reopenCount) {
  const manifest = JSON.parse(await readFile(resolve(path, 'manifest.json'), 'utf8'));
  const popup = manifest.action?.default_popup;
  assert.ok(popup, 'Expected an MV3 extension with a popup');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chrome', headless: true, locale: 'en-US', viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce', ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging']
  });
  try {
    const browser = context.browser();
    const session = await browser.newBrowserCDPSession();
    const { id } = await session.send('Extensions.loadUnpacked', { path });
    await session.detach();
    assert.ok(products.has(id), 'Unrecognized extension. Check the unpacked package and its manifest key.');
    const [product, labels] = products.get(id);
    const url = `chrome-extension://${id}/${popup}`;
    const first = await sample(context, url, labels);
    const samples = [];
    if (first.status === 'ready') {
      for (let i = 0; i < reopenCount; i++) {
        const next = await sample(context, url, labels);
        samples.push(next);
        if (i > 0 && next.status !== 'ready' && samples[i - 1].status !== 'ready') break;
      }
    }
    return { product, version: manifest.version, browser: browser.version(), first, samples };
  } finally {
    await context.close();
  }
}

function summarize(samples, planned) {
  const times = stats(samples.map(sample => sample.actionMs));
  return { ...times, failed: samples.length - times.count, skipped: planned - samples.length, samples };
}

const paths = [resolve(import.meta.dirname, '../dist'), ...process.argv.slice(2).map(dir => resolve(dir))];
for (const path of paths) {
  const { product, version, browser, first, samples } = await measure(path, repeats);
  const starts = [first];
  for (let i = 1; i < profiles; i++) {
    const run = await measure(path, 0);
    assert.equal(run.product, product);
    assert.equal(run.version, version);
    starts.push(run.first);
  }
  const fresh = summarize(starts, profiles);
  const reopened = summarize(samples, repeats);
  console.log(JSON.stringify({ product, version, browser, fresh, reopened }));
  if (product === 'Monica' && (fresh.count !== profiles || reopened.count !== repeats)) process.exitCode = 1;
}
