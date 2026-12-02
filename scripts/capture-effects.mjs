#!/usr/bin/env node
// Captures the before/after stills and presets used by docs/effects-gallery.md.
//
// The script rebuilds the site when dist/ is missing or stale, starts
// `vite preview` on port 4322, launches headless Firefox through Playwright,
// and photographs a frozen frame for every togglable effect (defaults with the
// effect off, then on) plus every preset. Frames are held identical with the
// repro hooks in src/main.js (?yaw=&h=&d=&t=&pause=1&model=) and the share-state
// hash from src/ui/share.js, with the control panel hidden.
//
// Re-running is cheap: an image is only recaptured when it is older than the
// newest source file (or --force is passed). The markdown gallery is always
// regenerated from the effect registry so it cannot drift.

import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const { registry } = await import('../src/effects/index.js');
const { presets, normalizeState, resolvePreset } = await import('../src/ui/presets.js');
const { encodeState } = await import('../src/ui/share.js');

// Playwright lives in a sibling project; reuse it read-only.
const require = createRequire('/home/boxwrench/river-pulse-ui/package.json');
const { firefox } = require('playwright');

const PORT = 4322;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT_DIR = path.join(root, 'docs', 'media', 'effects');
const DOC_PATH = path.join(root, 'docs', 'effects-gallery.md');
const VIEWPORT = { width: 1280, height: 800 };
const JPEG_QUALITY = 80;
const SETTLE_MS = 3500;

// Same camera and walk time for every frame.
const REPRO = { yaw: 0.7, h: 2.35, d: 7.6, t: 2.4, model: 'fox' };

// Effects whose change is easy to miss at a glance get a side-by-side too.
const SUBTLE = new Set([
  'accent', 'animal-light', 'eyes', 'fireflies', 'fixed-head', 'footfalls',
  'grade', 'mist', 'spark-trail',
]);

const log = (message) => console.log(`[capture-effects] ${message}`);
const force = process.argv.includes('--force');

// Grass placement uses Math.random() at build time, so seed it before any
// page script runs. Every load then produces the identical frame.
const RANDOM_SEED = 0x9e3779b9;
function seedRandomPage(page) {
  return page.addInitScript((seed) => {
    let state = seed | 0;
    Math.random = function random() {
      state = (state + 0x6D2B79F5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // With ?capframes=N the animation clock advances exactly 1/60s per frame
    // and then stops, so a live frame is still perfectly reproducible.
    const stopAt = Number(new URLSearchParams(location.search).get('capframes'));
    if (!Number.isFinite(stopAt) || stopAt <= 0) return;
    window.__capture = { frames: 0, stopAt, frozen: false };
    const realRAF = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = function requestAnimationFrame(callback) {
      return realRAF(function onFrame(time) {
        if (window.__capture.frames >= window.__capture.stopAt) {
          window.__capture.frozen = true;
          return;
        }
        window.__capture.frames += 1;
        callback(window.__capture.frames * (1000 / 60), null);
      });
    };
  }, RANDOM_SEED);
}

const defaultsState = normalizeState({}, registry);
const togglable = registry.filter((entry) => !entry.meta.alwaysEnabled);

function stateFor(id, on) {
  return normalizeState({ enabled: { [id]: on } }, registry);
}

function presetState(preset) {
  const resolved = resolvePreset(preset, registry);
  return normalizeState({
    enabled: resolved.enabled,
    params: resolved.params,
    preset: preset.id,
  }, registry);
}

function urlFor(state, { quality, pause = true, capframes, t } = {}) {
  const query = new URLSearchParams({
    yaw: REPRO.yaw,
    h: REPRO.h,
    d: REPRO.d,
    t: t ?? REPRO.t,
    model: REPRO.model,
  });
  if (pause) query.set('pause', '1');
  if (quality) query.set('quality', quality);
  if (capframes) query.set('capframes', String(capframes));
  return `${BASE}/?${query.toString()}${encodeState(state, registry)}`;
}

function walkFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(next));
    else files.push(next);
  }
  return files;
}

function newestSourceMtime(includeScript = true) {
  const files = [...walkFiles(path.join(root, 'src'))];
  for (const name of ['index.html', 'package.json', 'package-lock.json', 'vite.config.js']) {
    const file = path.join(root, name);
    if (existsSync(file)) files.push(file);
  }
  if (includeScript) files.push(fileURLToPath(import.meta.url));
  let newest = 0;
  for (const file of files) {
    try {
      newest = Math.max(newest, statSync(file).mtimeMs);
    } catch {
      // Ignore files that vanish mid-run.
    }
  }
  return newest;
}

function fresh(file, newest) {
  try {
    return statSync(file).mtimeMs >= newest - 500;
  } catch {
    return false;
  }
}

function readClipDuration(file, clipName) {
  const buffer = readFileSync(path.join(root, 'public', 'models', file));
  const jsonLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
  const animation = (json.animations || []).find((entry) => entry.name === clipName);
  if (!animation) throw new Error(`animation "${clipName}" not found in ${file}`);
  let duration = 0;
  for (const sampler of animation.samplers || []) {
    const accessor = json.accessors[sampler.input];
    if (accessor && Array.isArray(accessor.max) && typeof accessor.max[0] === 'number') {
      duration = Math.max(duration, accessor.max[0]);
    }
  }
  if (!(duration > 0)) throw new Error(`animation "${clipName}" has no duration`);
  return duration;
}

// A paw stamp only exists after a step event, which the frozen repro frame
// never reaches. Start just before a touchdown and run a deterministic number
// of frames so the on/off pair still matches exactly.
function footfallsRepro() {
  const manifest = JSON.parse(readFileSync(path.join(root, 'public', 'models', 'manifest.json'), 'utf8'));
  const model = manifest.components.find((entry) => entry.id === REPRO.model) ?? manifest.components[0];
  const duration = readClipDuration(model.file, model.clip);
  const gait = registry.find((entry) => entry.meta.id === 'gait');
  const speed = gait?.meta.params?.find((spec) => spec.key === 'speed')?.default ?? 0.7;
  const phases = [...model.calibration.contactPhases].sort((a, b) => a - b);
  let pair = [phases[0], phases[1]];
  let closest = phases[1] - phases[0];
  for (let index = 1; index < phases.length - 1; index += 1) {
    const gap = phases[index + 1] - phases[index];
    if (gap < closest) {
      closest = gap;
      pair = [phases[index], phases[index + 1]];
    }
  }
  const target = (1 + pair[1]) * duration;
  return { t: target / speed - 0.2, capframes: 14 };
}

function ensureDist(newestSrc) {
  const index = path.join(root, 'dist', 'index.html');
  if (existsSync(index) && statSync(index).mtimeMs >= newestSrc - 500) return;
  log('dist missing or stale — building');
  const result = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) throw new Error('npm run build failed');
}

function startPreview() {
  const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [
    viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1',
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const record = (chunk) => { output += chunk.toString(); };
  child.stdout.on('data', record);
  child.stderr.on('data', record);
  return { child, output: () => output };
}

async function waitPreview(server) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (server.child.exitCode !== null) {
      throw new Error(`vite preview exited: ${server.output()}`);
    }
    try {
      const response = await fetch(`${BASE}/`, { cache: 'no-store' });
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`vite preview did not start: ${server.output()}`);
}

async function shoot(page, url, out) {
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => {
    const status = document.getElementById('status');
    return !status || status.textContent.trim() === '';
  }, undefined, { timeout: 60000 });
  await page.evaluate(() => {
    const panel = document.getElementById('scene-panel');
    if (panel) panel.style.display = 'none';
  });
  await page.waitForTimeout(SETTLE_MS);
  await page.screenshot({ path: out, type: 'jpeg', quality: JPEG_QUALITY });
}

async function shootLive(page, url, out) {
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => {
    const status = document.getElementById('status');
    return (!status || status.textContent.trim() === '') &&
      Boolean(window.__capture && window.__capture.frozen);
  }, undefined, { timeout: 60000, polling: 250 });
  await page.evaluate(() => {
    const panel = document.getElementById('scene-panel');
    if (panel) panel.style.display = 'none';
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: out, type: 'jpeg', quality: JPEG_QUALITY });
}

function makeCompare(offPath, onPath, outPath) {
  const script = `
from PIL import Image
off = Image.open(${JSON.stringify(offPath)}).convert('RGB')
on = Image.open(${JSON.stringify(onPath)}).convert('RGB')
height = 400
def resize(image):
    width = round(image.width * height / image.height)
    return image.resize((width, height), Image.LANCZOS)
off, on = resize(off), resize(on)
gap = 8
canvas = Image.new('RGB', (off.width + on.width + gap, height), (10, 15, 20))
canvas.paste(off, (0, 0))
canvas.paste(on, (off.width + gap, 0))
canvas.save(${JSON.stringify(outPath)}, 'JPEG', quality=82, optimize=True)
`;
  const result = spawnSync('python3', ['-c', script], { stdio: 'inherit' });
  if (result.status !== 0) {
    log(`could not build ${path.basename(outPath)} (PIL unavailable)`);
    return false;
  }
  return true;
}

function formatValue(spec) {
  return typeof spec.format === 'function' ? spec.format(spec.default) : String(spec.default);
}

function effectSection({ meta }) {
  const lines = [];
  lines.push(`### ${meta.name} \`${meta.id}\``);
  lines.push('');
  lines.push(`**Cost:** ${meta.cost}${meta.alwaysEnabled ? ' · always on' : ''}`);
  lines.push('');
  lines.push(meta.description);
  lines.push('');
  if (meta.longDescription) {
    lines.push(meta.longDescription);
    lines.push('');
  }
  if (meta.requires && meta.requires.length > 0) {
    lines.push(`Requires: ${meta.requires.map((id) => `\`${id}\``).join(', ')}.`);
    lines.push('');
  }
  if (existsSync(path.join(root, 'src', 'effects', meta.id))) {
    lines.push(`Source: [src/effects/${meta.id}/](../src/effects/${meta.id}/)`);
    lines.push('');
  }
  if (!meta.alwaysEnabled) {
    lines.push('| Without | With |');
    lines.push('| --- | --- |');
    lines.push(`| ![${meta.name} without](media/effects/${meta.id}-off.jpg) | ![${meta.name} with](media/effects/${meta.id}-on.jpg) |`);
    lines.push('');
    if (SUBTLE.has(meta.id) && existsSync(path.join(OUT_DIR, `${meta.id}-compare.jpg`))) {
      lines.push(`![${meta.name}, without (left) and with (right)](media/effects/${meta.id}-compare.jpg)`);
      lines.push('');
    }
  } else {
    lines.push('Always on: this pass is the subject of the scene and has no toggle.');
    lines.push('');
  }
  lines.push('**Parameters**');
  lines.push('');
  if (meta.params && meta.params.length > 0) {
    lines.push('| Parameter | Range | Default |');
    lines.push('| --- | --- | --- |');
    for (const spec of meta.params) {
      lines.push(`| ${spec.label} | ${spec.min}–${spec.max} (step ${spec.step}) | ${formatValue(spec)} |`);
    }
  } else {
    lines.push('No parameters.');
  }
  lines.push('');
  return lines.join('\n');
}

function buildDoc() {
  const lines = [];
  lines.push('# Effects gallery');
  lines.push('');
  lines.push('Before/after stills for every effect in the Amber Crossing playground, plus the');
  lines.push('shipped presets. Each pair is the same frozen frame: the repro hooks in');
  lines.push('`src/main.js` (`yaw`, `h`, `d`, `t`, `pause`, `model`) hold the camera and walk time,');
  lines.push('and the URL-hash state from `src/ui/share.js` selects the effects. The control');
  lines.push('panel is hidden so it never covers the scene. Footfalls are the exception: a paw');
  lines.push('stamp only exists after a step event, so that pair runs a deterministic number of');
  lines.push('frames up to a touchdown instead of using the frozen repro frame.');
  lines.push('');
  lines.push('![Shipped default look](media/effects/defaults.jpg)');
  lines.push('');
  lines.push('## Regenerating');
  lines.push('');
  lines.push('```bash');
  lines.push('node scripts/capture-effects.mjs');
  lines.push('```');
  lines.push('');
  lines.push('The script rebuilds `dist/` when it is missing or older than `src/`, starts');
  lines.push('launches headless Firefox at 1280×800 through Playwright, captures the frames, and');
  lines.push('rewrites this page from the effect registry. Existing images are reused when they');
  lines.push('are newer than every file under `src/`, so re-runs are fast; pass `--force` to');
  lines.push('recapture everything. It stops the preview server when it finishes.');
  lines.push('');
  lines.push('## Effects');
  lines.push('');
  for (const entry of registry) lines.push(effectSection(entry));
  lines.push('## Presets');
  lines.push('');
  lines.push('| Preset | Look |');
  lines.push('| --- | --- |');
  for (const preset of presets) {
    if (preset.id === 'reset') continue;
    lines.push(`| ${preset.name} — ${preset.hint} | ![${preset.name}](media/effects/preset-${preset.id}.jpg) |`);
  }
  lines.push('');
  writeFileSync(DOC_PATH, lines.join('\n'));
  log(`wrote ${path.relative(root, DOC_PATH)}`);
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const newest = newestSourceMtime(true);
  const newestSrc = newestSourceMtime(false);

  const footfalls = footfallsRepro();
  const jobs = [{ file: 'defaults.jpg', state: defaultsState }];
  for (const { meta } of togglable) {
    const live = meta.controlId === 'footfalls';
    const options = live ? { pause: false, t: footfalls.t, capframes: footfalls.capframes } : {};
    jobs.push({ file: `${meta.id}-on.jpg`, state: stateFor(meta.id, true), live, options });
    jobs.push({ file: `${meta.id}-off.jpg`, state: stateFor(meta.id, false), live, options });
  }
  for (const preset of presets) {
    if (preset.id === 'reset') continue;
    jobs.push({
      file: `preset-${preset.id}.jpg`,
      state: presetState(preset),
      quality: preset.id === 'low-power' ? 'low' : undefined,
    });
  }

  const pending = force
    ? jobs
    : jobs.filter((job) => !fresh(path.join(OUT_DIR, job.file), newest));

  if (pending.length > 0) {
    ensureDist(newestSrc);
    const server = startPreview();
    let browser;
    try {
      await waitPreview(server);
      log(`capturing ${pending.length} frame(s)`);
      browser = await firefox.launch({ headless: true });
      const page = await browser.newPage({ viewport: VIEWPORT });
      await seedRandomPage(page);
      page.on('pageerror', (error) => log(`pageerror: ${String(error).slice(0, 200)}`));
      for (const job of pending) {
        const out = path.join(OUT_DIR, job.file);
        const url = urlFor(job.state, job.options || {});
        await (job.live ? shootLive : shoot)(page, url, out);
        log(`wrote ${path.relative(root, out)}`);
      }
    } finally {
      if (browser) await browser.close();
      server.child.kill('SIGTERM');
      await new Promise((resolve) => {
        server.child.once('exit', resolve);
        setTimeout(resolve, 2000);
      });
    }
  } else {
    log('all images are up to date — skipping capture');
  }

  for (const id of SUBTLE) {
    const onPath = path.join(OUT_DIR, `${id}-on.jpg`);
    const offPath = path.join(OUT_DIR, `${id}-off.jpg`);
    const comparePath = path.join(OUT_DIR, `${id}-compare.jpg`);
    if (!existsSync(onPath) || !existsSync(offPath)) continue;
    if (force || !fresh(comparePath, newest)) {
      makeCompare(offPath, onPath, comparePath);
    }
  }

  buildDoc();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
