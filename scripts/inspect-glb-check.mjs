#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectGlb } from '../src/lib/glb-inspect.js';

const MODELS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/models');
const MANIFEST_PATH = path.join(MODELS_DIR, 'manifest.json');

const CAT_WALK_REFERENCE = {
  meshes: 4,
  triangles: [3553, 938, 60, 24],
  totalTriangles: 4575,
  skins: [47, 23, 10, 12],
  clips: 1,
  duration: 0.77,
  translation: 16,
  rotation: 36,
};

const numberFormat = new Intl.NumberFormat('en-US');
const formatNumber = (value) => numberFormat.format(value);

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}

function listGlbs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listGlbs(full));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.glb')) {
      out.push(full);
    }
  }
  return out.sort();
}

function readManifest() {
  try {
    const parsed = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    return Array.isArray(parsed.components) ? parsed.components : [];
  } catch {
    return [];
  }
}

function loadReport(file) {
  const buffer = fs.readFileSync(file);
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  return inspectGlb(arrayBuffer);
}

function assertSane(file, report) {
  assert(report && typeof report === 'object', `${file}: inspector returned no report`);
  assert(report.valid === true, `${file}: report is not valid`);
  assert(Array.isArray(report.checks) && report.checks.length > 0, `${file}: report has no checks`);
  for (const check of report.checks) {
    assert(typeof check.id === 'string' && check.id, `${file}: check has no id`);
    assert(['pass', 'warn', 'fail', 'info'].includes(check.status), `${file}: check ${check.id} has bad status`);
    assert(typeof check.message === 'string' && check.message, `${file}: check ${check.id} has no message`);
  }
  assert(Number.isFinite(report.fileSize) && report.fileSize > 0, `${file}: bad file size`);
  assert(Number.isInteger(report.totalTriangles) && report.totalTriangles > 0, `${file}: bad triangle total`);
  assert(report.meshes.length > 0, `${file}: no meshes`);
  assert(Number.isInteger(report.maxJoints) && report.maxJoints >= 0, `${file}: bad joint count`);
  assert(Array.isArray(report.skins), `${file}: bad skin list`);
  if (report.bounds) {
    assert(Number.isFinite(report.bounds.height), `${file}: bad bounds height`);
  }
}

function crossCheckManifest(file, report, components) {
  const name = path.basename(file);
  const entry = components.find((component) => component.file === name);
  if (!entry) return 'no entry';
  if (Number.isInteger(entry.triangles)) {
    assert(report.totalTriangles === entry.triangles, `${file}: manifest says ${entry.triangles} triangles, report says ${report.totalTriangles}`);
  }
  if (Number.isInteger(entry.bones)) {
    assert(report.maxJoints === entry.bones, `${file}: manifest says ${entry.bones} bones, report says ${report.maxJoints}`);
  }
  if (Array.isArray(entry.animations)) {
    assert(report.animations.length === entry.animations.length, `${file}: manifest says ${entry.animations.length} clips, report says ${report.animations.length}`);
  }
  if (Number.isInteger(entry.fileBytes)) {
    assert(report.fileSize === entry.fileBytes, `${file}: manifest says ${entry.fileBytes} bytes, report says ${report.fileSize}`);
  }
  return 'match';
}

function assertCatWalkReference(file, report) {
  const triangleList = report.meshes.flatMap((mesh) => mesh.primitives.map((primitive) => primitive.triangles));
  assert(report.meshes.length === CAT_WALK_REFERENCE.meshes, `${file}: expected ${CAT_WALK_REFERENCE.meshes} meshes, got ${report.meshes.length}`);
  assert(JSON.stringify(triangleList) === JSON.stringify(CAT_WALK_REFERENCE.triangles), `${file}: expected triangles ${CAT_WALK_REFERENCE.triangles.join(', ')}, got ${triangleList.join(', ')}`);
  assert(report.totalTriangles === CAT_WALK_REFERENCE.totalTriangles, `${file}: expected ${CAT_WALK_REFERENCE.totalTriangles} triangles, got ${report.totalTriangles}`);
  const joints = report.skins.map((skin) => skin.joints);
  assert(JSON.stringify(joints) === JSON.stringify(CAT_WALK_REFERENCE.skins), `${file}: expected skin joints ${CAT_WALK_REFERENCE.skins.join(', ')}, got ${joints.join(', ')}`);
  assert(report.animations.length === CAT_WALK_REFERENCE.clips, `${file}: expected ${CAT_WALK_REFERENCE.clips} clip, got ${report.animations.length}`);
  const clip = report.animations[0];
  assert(Math.abs(clip.duration - CAT_WALK_REFERENCE.duration) < 0.005, `${file}: expected duration ~${CAT_WALK_REFERENCE.duration}s, got ${clip.duration}s`);
  assert(clip.paths.translation === CAT_WALK_REFERENCE.translation, `${file}: expected ${CAT_WALK_REFERENCE.translation} translation channels, got ${clip.paths.translation}`);
  assert(clip.paths.rotation === CAT_WALK_REFERENCE.rotation, `${file}: expected ${CAT_WALK_REFERENCE.rotation} rotation channels, got ${clip.paths.rotation}`);
}

function printSummary(rows) {
  const headers = ['FILE', 'STATUS', 'BYTES', 'TRIS', 'JOINTS', 'SKINS', 'CLIPS', 'MESHES', 'FAIL', 'WARN', 'MANIFEST'];
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => String(row[index]).length)));
  const printRow = (values) => console.log(values.map((value, index) => String(value).padEnd(widths[index])).join('  '));
  printRow(headers);
  for (const row of rows) printRow(row);
}

function main() {
  const files = listGlbs(MODELS_DIR);
  assert(files.length > 0, `no GLB files found under ${MODELS_DIR}`);
  const components = readManifest();
  const rows = [];

  for (const file of files) {
    const name = path.basename(file);
    const report = loadReport(file);
    assertSane(file, report);
    const manifestStatus = crossCheckManifest(file, report, components);
    if (name === 'cat-walk.glb') assertCatWalkReference(file, report);
    const failures = report.checks.filter((check) => check.status === 'fail');
    const warnings = report.checks.filter((check) => check.status === 'warn');
    rows.push([
      name,
      'ok',
      formatNumber(report.fileSize),
      formatNumber(report.totalTriangles),
      report.maxJoints,
      report.skins.length,
      report.animations.length,
      report.meshes.length,
      failures.length,
      warnings.length,
      manifestStatus,
    ]);
    for (const check of failures) console.log(`  FAIL ${name} ${check.id}: ${check.message}`);
    for (const check of warnings) console.log(`  WARN ${name} ${check.id}: ${check.message}`);
  }

  printSummary(rows);
  console.log(`\nInspector regression check passed for ${rows.length} GLB file(s).`);
}

try {
  main();
} catch (error) {
  console.error(`ERROR: ${error.message}`);
  process.exit(1);
}
