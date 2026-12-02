// Plain-node checks for playground share serialisation, presets and the live
// effect registry. Run with: node scripts/ui-check.mjs

import assert from 'node:assert/strict';
import { registry } from '../src/ui/registry-source.js';
import { toSceneSettings } from '../src/effects/index.js';
import {
  defaultFlags,
  defaultState,
  normalizeState,
  resolvePreset,
  withDependencies,
  presets,
} from '../src/ui/presets.js';
import { decodeState, diffState, encodeState } from '../src/ui/share.js';

let passed = 0;

function test(name, run) {
  try {
    run();
    passed += 1;
    console.log(`ok ${name}`);
  } catch (error) {
    console.error(`not ok ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

const byId = new Map(registry.map((entry) => [entry.meta.id, entry.meta]));

test('registry is well formed and dependencies point at real effects', () => {
  const ids = new Set();
  const keys = new Set();
  for (const { meta } of registry) {
    assert.equal(typeof meta.id, 'string');
    assert.ok(!ids.has(meta.id), `duplicate effect id ${meta.id}`);
    ids.add(meta.id);
    assert.equal(typeof meta.name, 'string');
    assert.equal(typeof meta.description, 'string');
    assert.ok(['low', 'medium', 'high'].includes(meta.cost), `${meta.id} cost`);
    for (const required of meta.requires || []) {
      assert.ok(byId.has(required), `${meta.id} requires unknown ${required}`);
    }
    for (const spec of meta.params || []) {
      assert.equal(typeof spec.key, 'string');
      assert.ok(spec.max > spec.min, `${meta.id}.${spec.key} range`);
      assert.ok(spec.default >= spec.min && spec.default <= spec.max, `${meta.id}.${spec.key} default`);
      assert.ok(spec.step > 0, `${meta.id}.${spec.key} step`);
      assert.ok(!keys.has(spec.key), `duplicate scene setting key ${spec.key}`);
      keys.add(spec.key);
    }
  }
});

test('defaults come from each meta', () => {
  const state = defaultState(registry);
  for (const { meta } of registry) {
    assert.equal(state.enabled[meta.id], Boolean(meta.alwaysEnabled || meta.defaultEnabled));
    for (const spec of meta.params || []) {
      assert.equal(state.params[meta.id][spec.key], spec.default);
    }
  }
  assert.equal(state.enabled.surface, true);
  assert.equal(state.enabled.gait, true);
  assert.equal(state.enabled.palette, true);
  assert.equal(state.enabled.mist, false);
  assert.equal(state.enabled.water, false);
  assert.equal(state.enabled.footfalls, true);
  assert.equal(state.enabled['fixed-head'], false);
});

test('empty diff encodes to nothing and empty hash decodes to null', () => {
  const base = defaultState(registry);
  assert.equal(encodeState(base, registry), '');
  assert.equal(decodeState('', registry), null);
  assert.equal(decodeState('#s=', registry), null);
});

test('state round-trips through the URL hash', () => {
  const state = normalizeState(
    {
      enabled: { bloom: false, grade: true, fireflies: false, water: true },
      params: { bloom: { bloom: 1.8 }, 'depth-of-field': { aperture: 0.2 } },
      model: 'wolf',
      flags: { showMesh: true },
      preset: 'cinematic',
    },
    registry,
  );
  const encoded = encodeState(state, registry);
  assert.match(encoded, /^#s=/);
  const restored = decodeState(encoded, registry);
  assert.deepEqual(restored.enabled, state.enabled);
  assert.deepEqual(restored.params, state.params);
  assert.equal(restored.model, 'wolf');
  assert.deepEqual(restored.flags, state.flags);
  assert.equal(restored.preset, 'cinematic');
});

test('malformed hashes are ignored safely', () => {
  assert.equal(decodeState('not base64!', registry), null);
  assert.equal(decodeState('#s=@@@@', registry), null);
  assert.equal(decodeState('s=', registry), null);
  assert.equal(decodeState('#s=%20%', registry), null);
  assert.equal(decodeState(null, registry), null);
});

test('unknown ids and wrong types are dropped on decode', () => {
  const payload = btoa(
    JSON.stringify({
      e: { bloom: 1, ghost: 0 },
      p: { grade: { grade: 0.9, bogus: 3 }, ghost: { haze: 9 } },
      m: 7,
      pr: 9,
      f: { showMesh: 'yes', unknown: true },
    }),
  )
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const decoded = decodeState(payload, registry);
  assert.equal(decoded.enabled.bloom, true);
  assert.equal(decoded.enabled.ghost, undefined);
  assert.equal(decoded.params.grade.grade, 0.9);
  assert.equal(decoded.params.grade.bogus, undefined);
  assert.equal(decoded.params.ghost, undefined);
  assert.equal(decoded.model, 'fox');
  assert.equal(decoded.preset, 'custom');
  assert.equal(decoded.flags.showMesh, false);
});

test('minimal turns every optional effect off and keeps defaults', () => {
  const resolved = resolvePreset(presets.find((preset) => preset.id === 'minimal'), registry);
  for (const { meta } of registry) {
    assert.equal(resolved.enabled[meta.id], Boolean(meta.alwaysEnabled), meta.id);
  }
  const defaults = defaultState(registry);
  assert.deepEqual(resolved.params, defaults.params);
});

test('low power only enables low-cost effects', () => {
  const resolved = resolvePreset(presets.find((preset) => preset.id === 'low-power'), registry);
  for (const [id, enabled] of Object.entries(resolved.enabled)) {
    assert.equal(enabled, byId.get(id).cost === 'low' || Boolean(byId.get(id).alwaysEnabled), id);
  }
  assert.equal(resolved.enabled.water, false);
  assert.equal(resolved.enabled['ghost-light'], false);
  assert.equal(resolved.params.surface.density, 22000);
});

test('cinematic emphasises depth of field, grade and bloom', () => {
  const preset = presets.find((candidate) => candidate.id === 'cinematic');
  const resolved = resolvePreset(preset, registry);
  assert.equal(resolved.enabled['depth-of-field'], true);
  assert.equal(resolved.enabled.grade, true);
  assert.equal(resolved.enabled.bloom, true);
  assert.equal(resolved.enabled.mist, true);
  assert.equal(resolved.enabled.water, true);
  assert.equal(resolved.params['depth-of-field'].aperture, 3.4);
  assert.equal(resolved.params.grade.grade, 0.65);
  assert.equal(resolved.params.bloom.bloom, 0.8);
  assert.equal(resolved.params.mist.haze, 0.25);
});

test('presets carry the shipped names', () => {
  assert.deepEqual(
    presets.map((preset) => preset.name),
    ['Phosphor look', 'Minimal', 'Low power', 'Cinematic', 'Reset'],
  );
});

test('presets tolerate unknown ids and missing values', () => {
  const resolved = resolvePreset(
    {
      id: 'adhoc',
      enabled: ['grade', 'does-not-exist'],
      params: { grade: { grade: 0.1, bogus: 5 }, 'does-not-exist': { amount: 1 } },
    },
    registry,
  );
  assert.equal(resolved.enabled.grade, true);
  assert.equal(resolved.enabled['does-not-exist'], undefined);
  assert.equal(resolved.params.grade.grade, 0.1);
  assert.equal(resolved.params.grade.bogus, undefined);
  const defaults = defaultState(registry);
  for (const { meta } of registry) {
    if (meta.id === 'grade') continue;
    assert.deepEqual(resolved.params[meta.id], defaults.params[meta.id]);
  }
});

test('requirements pull in their dependencies', () => {
  const resolved = resolvePreset({ id: 'adhoc', enabled: ['fireflies'], params: {} }, registry);
  assert.equal(resolved.enabled.fireflies, true);
  assert.equal(resolved.enabled['depth-of-field'], true);
  assert.equal(resolved.enabled.bloom, false);
});

test('withDependencies is stable and recursive', () => {
  const once = withDependencies({ fireflies: true }, registry);
  const twice = withDependencies(once, registry);
  assert.deepEqual(twice, once);
  assert.equal(once.fireflies, true);
  assert.equal(once['depth-of-field'], true);
});

test('every preset survives a share round-trip', () => {
  for (const preset of presets) {
    const resolved = resolvePreset(preset, registry);
    const state = {
      ...resolved,
      model: 'fox',
      flags: { ...defaultFlags },
      preset: preset.id,
    };
    const restored = decodeState(encodeState(state, registry), registry);
    assert.deepEqual(restored.enabled, resolved.enabled);
    assert.deepEqual(restored.params, resolved.params);
    assert.equal(restored.preset, preset.id);
  }
});

test('diff only records changes from defaults', () => {
  const base = defaultState(registry);
  base.preset = 'default';
  base.flags = { ...defaultFlags };
  base.params.bloom.bloom = 0.95;
  assert.deepEqual(diffState(base, registry), {});
  base.enabled.mist = true;
  base.params.bloom.bloom = 1.2;
  base.flags.showMesh = true;
  const diff = diffState(base, registry);
  assert.deepEqual(diff.e, { mist: 1 });
  assert.deepEqual(diff.p, { bloom: { bloom: 1.2 } });
  assert.deepEqual(diff.f, { showMesh: true });
});

test('disabled effects contribute zeroed settings', () => {
  const state = defaultState(registry);
  state.flags = { ...defaultFlags };
  state.enabled.bloom = false;
  state.enabled.fireflies = false;
  state.enabled.grass = false;
  state.enabled.footfalls = false;
  state.enabled['fixed-head'] = true;
  state.flags.showMesh = true;
  const settings = toSceneSettings(state);
  assert.equal(settings.bloom, 0);
  assert.equal(settings.fireflies, 0);
  assert.equal(settings.grass, 0);
  assert.equal(settings.footfalls, false);
  assert.equal(settings.fixedHead, true);
  assert.equal(settings.showMesh, true);
  assert.equal(settings.density, state.params.surface.density);
  assert.equal(settings.hue, state.params.palette.hue);
});

test('toSceneSettings covers exactly the registry parameters', () => {
  const state = defaultState(registry);
  const settings = toSceneSettings(state);
  for (const { meta } of registry) {
    if (meta.id === 'footfalls') {
      assert.equal(typeof settings.footfalls, 'boolean');
      continue;
    }
    if (meta.id === 'fixed-head') {
      assert.equal(typeof settings.fixedHead, 'boolean');
      continue;
    }
    for (const spec of meta.params || []) {
      assert.equal(typeof settings[spec.key], 'number', `${meta.id}.${spec.key}`);
    }
  }
});
