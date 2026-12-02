// Browser smoke test for the built demo.
//
// Run with: npm run smoke
//
// Builds the site, starts `vite preview` on port 4321, drives headless Firefox
// through Playwright, and checks that the page loads, renders real pixels, and
// that the playground controls (presets, share link, model picker, quality and
// bench flags) work. Exits nonzero if any check fails.
//
// Playwright is not a dependency of this repo. It is loaded from a sibling
// install (scripts/_ref/ffshot.mjs does the same). If it cannot be loaded the
// script prints how to enable it and exits 0 with SKIPPED.

import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 4321;
const BASE = `http://127.0.0.1:${PORT}`;
const FPS_FLOOR = 8;
const VIEWPORT = { width: 960, height: 640 };
const READY_TIMEOUT_MS = 90000;

function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_NODE_MODULES) {
    candidates.push(path.join(process.env.PLAYWRIGHT_NODE_MODULES, 'package.json'));
  }
  candidates.push(
    path.join(root, 'package.json'),
    '/home/boxwrench/river-pulse-ui/package.json',
  );
  for (const parent of candidates) {
    try {
      return createRequire(parent)('playwright');
    } catch {
      // Try the next install.
    }
  }
  return null;
}

const playwright = loadPlaywright();
if (!playwright) {
  console.log('SKIPPED: Playwright is not importable, so the browser smoke test did not run.');
  console.log('Enable it in any of these ways:');
  console.log('  npm i -D playwright && npx playwright install firefox   # in this repo');
  console.log('  PLAYWRIGHT_NODE_MODULES=/path/to/project npm run smoke # reuse another install');
  process.exit(0);
}

const { firefox } = playwright;

const results = [];

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runBuild() {
  const result = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm run build exited with ${result.status}`);
}

function startServer() {
  const bin = path.join(root, 'node_modules', '.bin', 'vite');
  const child = spawn(
    bin,
    ['preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  const capture = (chunk) => {
    output += chunk.toString();
    if (output.length > 8000) output = output.slice(-8000);
  };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.on('exit', (code) => {
    if (code !== null && code !== 0) output += `\nvite preview exited with ${code}\n`;
  });
  return { child, output: () => output };
}

async function waitForServer(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/`);
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error.message;
    }
    await sleep(250);
  }
  throw new Error(`vite preview did not answer on ${BASE} (${lastError})`);
}

function trackErrors(page, bag) {
  page.on('console', (message) => {
    if (message.type() === 'error') bag.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => bag.push(`pageerror: ${String(error)}`));
}

async function waitReady(page) {
  await page.waitForSelector('canvas', { timeout: READY_TIMEOUT_MS });
  await page.waitForFunction(
    () => {
      const status = document.getElementById('status');
      return Boolean(status) && status.textContent.trim() === '';
    },
    null,
    { timeout: READY_TIMEOUT_MS, polling: 100 },
  );
}

async function canvasStats(page) {
  const shot = await page.locator('canvas').screenshot();
  return page.evaluate(async (base64) => {
    const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 240 / bitmap.width, 160 / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0, width, height);
    const data = context.getImageData(0, 0, width, height).data;
    let min = 255;
    let max = 0;
    let sum = 0;
    let sumSquares = 0;
    let count = 0;
    for (let index = 0; index < data.length; index += 28) {
      const luminance = 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
      if (luminance < min) min = luminance;
      if (luminance > max) max = luminance;
      sum += luminance;
      sumSquares += luminance * luminance;
      count += 1;
    }
    const mean = sum / count;
    return {
      width: bitmap.width,
      height: bitmap.height,
      min,
      max,
      mean,
      std: Math.sqrt(Math.max(0, sumSquares / count - mean * mean)),
    };
  }, shot.toString('base64'));
}

async function fingerprint(page) {
  return page.evaluate(() => {
    const controls = {};
    for (const input of document.querySelectorAll('#playground input')) {
      controls[input.id] = input.type === 'checkbox' ? input.checked : input.value;
    }
    const flags = {};
    for (const input of document.querySelectorAll('[data-flag]')) {
      flags[input.dataset.flag] = input.checked;
    }
    return {
      controls,
      flags,
      model: document.getElementById('model')?.value,
      hash: location.hash,
    };
  });
}

async function scenario(name, run) {
  const errors = [];
  let context;
  try {
    context = await browser.newContext({ viewport: VIEWPORT });
  } catch (error) {
    record(name, false, String(error.message || error).split('\n')[0]);
    return;
  }
  try {
    const page = await context.newPage();
    trackErrors(page, errors);
    const detail = (await run(page, context, errors)) || '';
    if (errors.length > 0) {
      record(name, false, `${errors.length} error(s): ${errors.slice(0, 3).join(' | ')}${detail ? ` - ${detail}` : ''}`);
    } else {
      record(name, true, detail);
    }
  } catch (error) {
    const suffix = errors.length ? ` (also ${errors[0]})` : '';
    record(name, false, `${String(error.message || error).split('\n')[0]}${suffix}`);
  } finally {
    await context.close().catch(() => {});
  }
}

let browser;

async function runScenarios() {
  await scenario('load: page renders one nonblank canvas without console errors', async (page) => {
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await waitReady(page);
    const count = await page.evaluate(() => document.querySelectorAll('canvas').length);
    if (count !== 1) throw new Error(`expected exactly one canvas, found ${count}`);
    const stats = await canvasStats(page);
    if (stats.max - stats.min <= 20 || stats.std <= 3) {
      throw new Error(`canvas looks uniform (range ${stats.min.toFixed(0)}-${stats.max.toFixed(0)}, std ${stats.std.toFixed(2)})`);
    }
    return `canvas ${stats.width}x${stats.height}, luminance std ${stats.std.toFixed(1)}`;
  });

  await scenario(`stats: ?stats=1 reports fps above ${FPS_FLOOR}`, async (page) => {
    await page.goto(`${BASE}/?stats=1`, { waitUntil: 'load' });
    await waitReady(page);
    const handle = await page.waitForFunction(
      (floor) => {
        for (const element of document.querySelectorAll('body > div')) {
          const match = /(\d+)\s*fps/.exec(element.textContent || '');
          if (match && Number(match[1]) > floor) return Number(match[1]);
        }
        return false;
      },
      FPS_FLOOR,
      { timeout: 30000, polling: 250 },
    );
    const fps = await handle.jsonValue();
    return `fps ${fps}`;
  });

  await scenario('presets: every button applies and changes the URL hash', async (page) => {
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await waitReady(page);
    const buttons = page.locator('#presets button');
    const count = await buttons.count();
    if (count === 0) throw new Error('no preset buttons found');
    const applied = [];
    for (let index = 0; index < count; index += 1) {
      const button = buttons.nth(index);
      const name = (await button.textContent()).trim();
      const before = await page.evaluate(() => location.hash);
      await button.click();
      await page.waitForFunction((previous) => location.hash !== previous, before, { timeout: 10000 });
      const after = await page.evaluate(() => location.hash);
      const status = await page.evaluate(() => document.getElementById('ui-status')?.textContent || '');
      if (!/applied/.test(status)) throw new Error(`${name}: no apply confirmation`);
      applied.push(`${name} -> ${after ? after.slice(0, 30) : '(empty hash)'}`);
    }
    return applied.join(', ');
  });

  await scenario('share: Copy link URL restores the same state', async (page, context, errors) => {
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await waitReady(page);
    const buttons = page.locator('#presets button');
    if (await buttons.count() < 4) throw new Error('not enough preset buttons to build a share URL');
    await buttons.nth(3).click();
    await page.waitForFunction(() => location.hash !== '', null, { timeout: 10000 });
    await page.locator('#share-link').click();
    await sleep(300);
    const url = page.url();
    if (!url.includes('#s=')) throw new Error('Copy link did not produce a share hash');

    let clipboardNote = '';
    try {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      if (clip && clip !== url) throw new Error('clipboard link differs from the page URL');
      if (clip) clipboardNote = 'clipboard matches';
    } catch (error) {
      if (String(error.message || error).includes('differs')) throw error;
      clipboardNote = 'clipboard unreadable';
    }

    const before = await fingerprint(page);
    const second = await context.newPage();
    trackErrors(second, errors);
    await second.goto(url, { waitUntil: 'load' });
    await waitReady(second);
    const after = await fingerprint(second);
    if (JSON.stringify(after) !== JSON.stringify(before)) {
      throw new Error(`state changed on reload: ${JSON.stringify(before)} vs ${JSON.stringify(after)}`);
    }
    return `${before.model}, ${Object.keys(before.controls).length} controls, hash ${before.hash.slice(0, 24)} (${clipboardNote})`;
  });

  await scenario('models: every picker model loads without errors', async (page) => {
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await waitReady(page);
    const values = await page.evaluate(() => [...document.querySelectorAll('#model option')].map((option) => option.value));
    if (values.length === 0) throw new Error('no model options found');
    const loaded = [];
    for (const value of values) {
      await page.selectOption('#model', value);
      await page.waitForFunction(
        (kind) => {
          const status = document.getElementById('status');
          const select = document.getElementById('model');
          return select.value === kind && Boolean(status) && status.textContent.trim() === '';
        },
        value,
        { timeout: READY_TIMEOUT_MS, polling: 100 },
      );
      loaded.push(value);
    }
    return loaded.join(', ');
  });

  await scenario('quality: ?quality=low pins the low tier', async (page) => {
    await page.goto(`${BASE}/?quality=low`, { waitUntil: 'load' });
    await waitReady(page);
    const text = await page.evaluate(() => document.getElementById('quality-strip')?.textContent || '');
    if (!/^Quality low\b/.test(text)) throw new Error(`unexpected quality strip: ${text}`);
    return text;
  });

  await scenario('bench: ?bench=1 exposes window.__bench within 30s', async (page) => {
    await page.goto(`${BASE}/?bench=1&stats=1`, { waitUntil: 'load' });
    await waitReady(page);
    const handle = await page.waitForFunction(
      () => {
        const bench = window.__bench;
        return bench && typeof bench === 'object' && bench.frames > 0 ? bench : false;
      },
      null,
      { timeout: 30000, polling: 500 },
    );
    const bench = await handle.jsonValue();
    return `${bench.frames} frames, ${bench.fps} fps, tier ${bench.tier}`;
  });
}

async function main() {
  runBuild();
  const server = startServer();
  try {
    await waitForServer();
    browser = await firefox.launch({ headless: true });
    await runScenarios();
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.child.kill('SIGTERM');
  }

  const failed = results.filter((result) => !result.ok);
  console.log('\nSMOKE RESULTS');
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}${result.detail ? ` - ${result.detail}` : ''}`);
  }
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length > 0) {
    console.log('FAIL');
    process.exitCode = 1;
  } else {
    console.log('PASS');
  }
}

main().catch((error) => {
  console.error(`FAIL ${String(error.stack || error).split('\n').slice(0, 4).join('\n')}`);
  process.exitCode = 1;
});
