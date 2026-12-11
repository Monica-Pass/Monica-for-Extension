// Read-only, offline recognition benchmark. Does not open an installed extension or browser profile.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from 'esbuild';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const comparisonRoot = process.argv[2] && resolve(process.argv[2]);
async function bundle(contents, resolveDir) {
  const result = await build({ stdin: { contents, resolveDir, loader: 'ts' }, platform: 'browser', bundle: true, write: false, format: 'iife' });
  return result.outputFiles[0].text;
}
const engines = { Monica: await bundle(`
  import { scanPage } from './src/content/dom';
  window.recognize = () => {
    const { hasUsernameField, hasPasswordField } = scanPage();
    return { username: hasUsernameField ? 'username' : null, password: hasPasswordField ? 'password' : null };
  };`, repo) };
if (comparisonRoot) {
  const dep = '@protontech/autofill', req = createRequire(resolve(comparisonRoot, 'package.json'));
  // Resolve from a separate dependency install; never bundle Proton into the extension.
  const { version } = req(resolve(dirname(req.resolve(dep)), 'package.json'));
  engines['Proton classifier '+version] = await bundle(`
    import { createRulesetRegistry, prepass, clearDetectionCache, getTypeScore, formTypes, fieldTypes } from '@protontech/autofill';
    import { randomForestModelProvider } from '@protontech/autofill/models/random_forest';
    window.recognize = () => {
      clearDetectionCache(); prepass();
      const rules = createRulesetRegistry({ randomForest: randomForestModelProvider }).make('randomForest').against(document);
      rules.get('form'); for (const t of formTypes) rules.get(t);
      rules.get('field');
      const best = new Map();
      for (const type of fieldTypes) for (const field of rules.get(type)) {
        const score = getTypeScore(field, type);
        if (!best.has(field.element) || score > best.get(field.element).score) best.set(field.element, { type, score });
      }
      return { username: best.get(document.getElementById('user'))?.type ?? null,
               password: best.get(document.getElementById('pass'))?.type ?? null };
    };`, comparisonRoot);
}

const stats = values => {
  const sorted = values.slice().sort((a,b) => a-b);
  return { samples: sorted.length, p50ms: sorted[Math.floor(sorted.length/2)], p95ms: sorted[Math.ceil(sorted.length*.95)-1] };
};
const browser = await chromium.launch({ executablePath: process.env.MONICA_BENCH_CHROMIUM || undefined, headless: true });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const login = '<input id=user autocomplete=username><input type=password id=pass autocomplete=current-password>';
  const forms = {
    standard: '<form>'+login+'</form>',
    separateForms: '<p>Local display content</p>'.repeat(800)+'<form>'+login+'</form><form>'+'<input autocomplete=organization>'.repeat(30)+'</form>',
    mixedForm: '<p>Local display content</p>'.repeat(800)+'<form>'+login+'<input autocomplete=organization>'.repeat(30)+'</form>'
  };
  await context.route('**/*', route => {
    const url = new URL(route.request().url()), name = url.pathname.slice(1);
    return url.origin === 'https://benchmark.example.test' && Object.hasOwn(forms, name)
      ? route.fulfill({ contentType:'text/html', body:'<!doctype html><title>Login</title>'+forms[name] }) : route.abort();
  });
  const results = [];
  for (const [name, html] of Object.entries(forms)) {
    assert.ok(html.includes('id=pass'));
    const series = Object.fromEntries(Object.keys(engines).map(engine => [engine, []]));
    const detected = {};
    for (let i=0; i<15; i++) {
      const order = Object.keys(engines);
      if (i % 2) order.reverse();
      for (const engine of order) {
        await page.goto('https://benchmark.example.test/'+name);
        await page.addScriptTag({ content: engines[engine] });
        const measurement = await page.evaluate(() => {
          const t = performance.now(), detected = window.recognize();
          return { ms: performance.now()-t, detected };
        });
        if (name === 'standard') assert.deepEqual(measurement.detected, {username:'username', password:'password'}, engine+' did not recognize the login');
        if (detected[engine]) assert.deepEqual(measurement.detected, detected[engine], engine+' produced inconsistent results');
        detected[engine] = measurement.detected;
        if (i >= 2) series[engine].push(measurement.ms);
      }
    }
    for (const [engine, values] of Object.entries(series)) results.push({form:name, engine, detected:detected[engine], ...stats(values)});
  }
  console.log(JSON.stringify({ browser:browser.version(), measured:'first recognition in a fresh document; excludes script load and vault access', results },null,2));
} finally { await browser.close(); }
