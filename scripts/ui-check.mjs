// Plain-node checks for playground share serialisation and preset merging.
// Run with: node scripts/ui-check.mjs

import assert from 'node:assert/strict';
import { registry } from '../src/ui/registry-stub.js';
import {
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

test('defaults come from each meta', () => {
  const state = defaultState(registry);
  for (const { meta } of registry) {
    assert.equal(state.enabled[meta.id], Boolean(meta.defaultEnabled));
    for (const spec of meta.params || []) {
      assert.equal(state.params[meta.id][spec.key], spec.default);
    }
  }
});

test('empty diff encodes to nothing and empty hash decodes to null', () => {
  assert.equal(encodeState(defaultState(registry), registry), '');
  assert.equal(decodeState('', registry), null);
});

test('state round-trips through the URL hash', () => {
  const state = normalizeState(
    {
      enabled: { grade: false, bloom: true, fireflies: false, 'depth-of-field': true },
      params: { bloom: { strength: 1.8 }, 'depth-of-field': { aperture: 0.2, focusAssist: 0.6 } },
      model: 'wolf',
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
  assert.equal(restored.preset, 'cinematic');
});

test('malformed hashes are ignored safely', () => {
  assert.equal(decodeState('not base64!', registry), null);
  assert.equal(decodeState('#s=@@@@', registry), null);
  assert.equal(decodeState('s=', registry), null);
});

test('unknown ids and wrong types are dropped on decode', () => {
  const payload = btoa(
    JSON.stringify({
      e: { grade: 1, ghost: 0 },
      p: { bloom: { strength: 2, bogus: 3 }, ghost: { count: 9 } },
      m: 7,
      pr: 9,
    }),
  )
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const decoded = decodeState(payload, registry);
  assert.equal(decoded.enabled.grade, true);
  assert.equal(decoded.enabled.ghost, undefined);
  assert.equal(decoded.params.bloom.strength, 2);
  assert.equal(decoded.params.bloom.bogus, undefined);
  assert.equal(decoded.params.ghost, undefined);
  assert.equal(decoded.model, 'fox');
  assert.equal(decoded.preset, 'custom');
});

test('minimal turns everything off and keeps defaults', () => {
  const resolved = resolvePreset(presets.find((preset) => preset.id === 'minimal'), registry);
  assert.ok(Object.values(resolved.enabled).every((value) => value === false));
  const defaults = defaultState(registry);
  assert.deepEqual(resolved.params, defaults.params);
});

test('low power only enables low-cost effects', () => {
  const resolved = resolvePreset(presets.find((preset) => preset.id === 'low-power'), registry);
  for (const [id, enabled] of Object.entries(resolved.enabled)) {
    assert.equal(enabled, byId.get(id).cost === 'low', `${id} should follow its cost`);
  }
});

test('cinematic emphasises depth of field, grade and bloom', () => {
  const preset = presets.find((candidate) => candidate.id === 'cinematic');
  const resolved = resolvePreset(preset, registry);
  assert.equal(resolved.enabled['depth-of-field'], true);
  assert.equal(resolved.enabled.grade, true);
  assert.equal(resolved.enabled.bloom, true);
  assert.equal(resolved.enabled.mist, false);
  assert.equal(resolved.params['depth-of-field'].aperture, 0.7);
  assert.equal(resolved.params.grade.amount, 0.8);
  assert.equal(resolved.params.bloom.strength, 1.4);
});

test('presets tolerate unknown ids and missing values', () => {
  const resolved = resolvePreset(
    {
      id: 'adhoc',
      enabled: ['grade', 'does-not-exist'],
      params: { grade: { amount: 0.1, bogus: 5 }, 'does-not-exist': { amount: 1 } },
    },
    registry,
  );
  assert.equal(resolved.enabled.grade, true);
  assert.equal(resolved.enabled['does-not-exist'], undefined);
  assert.equal(resolved.params.grade.amount, 0.1);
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
  assert.equal(resolved.enabled.grade, false);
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
    const state = { ...resolved, model: 'fox', preset: preset.id };
    const restored = decodeState(encodeState(state, registry), registry);
    assert.deepEqual(restored.enabled, resolved.enabled);
    assert.deepEqual(restored.params, resolved.params);
    assert.equal(restored.preset, preset.id);
  }
});

test('diff only records changes from defaults', () => {
  const base = defaultState(registry);
  base.preset = 'default';
  base.params.bloom.strength = 0.95;
  assert.deepEqual(diffState(base, registry), {});
  base.enabled.mist = false;
  base.params.bloom.strength = 1.2;
  const diff = diffState(base, registry);
  assert.deepEqual(diff.e, { mist: 0 });
  assert.deepEqual(diff.p, { bloom: { strength: 1.2 } });
});

console.log(`${passed} checks passed`);
