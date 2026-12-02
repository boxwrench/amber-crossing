// Preset data and pure state helpers.
//
// A preset is data keyed by effect id. `enabled` is either '*' (everything on),
// 'defaults' (each effect's defaultEnabled), or a list of ids to switch on
// (everything else goes off). Unknown ids in either list are ignored. `params`
// maps an effect id to parameter overrides; unknown effect ids and unknown
// parameter keys are ignored, and missing parameters keep their defaults.

export const presets = [
  {
    id: 'phosphor',
    name: 'Amber',
    hint: 'Amber points, warm glints, and a softly lit riverbed.',
    enabled: 'defaults',
    params: {},
  },
  {
    id: 'minimal',
    name: 'Minimal',
    hint: 'Points only: every effect off.',
    enabled: [],
    params: {},
  },
  {
    id: 'low-power',
    name: 'Low power',
    hint: 'Only low-cost effects, with reduced density settings.',
    enabled: ['fireflies', 'eyes', 'spark-trail'],
    params: {
      surface: { density: 22000, size: 1.35 },
      fireflies: { fireflies: 0.3 },
    },
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    hint: 'Soft depth of field, water reflections, and dim ground haze.',
    enabled: ['depth-of-field', 'grade', 'bloom', 'stream-reflections', 'ground-haze',
      'ghost-light', 'eyes', 'spark-trail', 'fireflies', 'grass', 'animal-light', 'accent'],
    params: {
      'depth-of-field': { aperture: 3.4 },
      grade: { grade: 0.65 },
      bloom: { bloom: 0.8 },
      'animal-light': { animalLight: 0.3 },
      'ground-haze': { haze: 0.25 },
    },
  },
  {
    id: 'reset',
    name: 'Defaults',
    hint: 'Back to the shipped defaults.',
    enabled: 'defaults',
    params: {},
  },
];

export const defaultFlags = { footfalls: true, showMesh: false, fixedHead: false };

function metasById(registry) {
  return new Map(registry.map((entry) => [entry.meta.id, entry.meta]));
}

function clamp(value, spec) {
  return Math.min(spec.max, Math.max(spec.min, value));
}

export function normalizeState(state, registry) {
  const source = state && typeof state === 'object' ? state : {};
  const enabled = {};
  const params = {};
  for (const { meta } of registry) {
    enabled[meta.id] = meta.alwaysEnabled || Boolean(
      source.enabled && Object.prototype.hasOwnProperty.call(source.enabled, meta.id)
        ? source.enabled[meta.id]
        : meta.defaultEnabled,
    );
    const values = {};
    for (const spec of meta.params || []) {
      const raw = source.params && source.params[meta.id] ? source.params[meta.id][spec.key] : undefined;
      values[spec.key] =
        typeof raw === 'number' && Number.isFinite(raw) ? clamp(raw, spec) : spec.default;
    }
    params[meta.id] = values;
  }
  return {
    enabled,
    params,
    model: typeof source.model === 'string' ? source.model : 'fox',
    flags: Object.fromEntries(Object.entries(defaultFlags).map(([key, value]) => [
      key, typeof source.flags?.[key] === 'boolean' ? source.flags[key] : value,
    ])),
    preset: typeof source.preset === 'string' ? source.preset : 'custom',
  };
}

export function defaultState(registry) {
  const state = normalizeState({}, registry);
  delete state.model;
  delete state.preset;
  delete state.flags;
  return state;
}

export function withDependencies(enabled, registry) {
  const byId = metasById(registry);
  const next = {};
  for (const [id, meta] of byId) next[id] = meta.alwaysEnabled || Boolean(enabled[id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, meta] of byId) {
      if (!next[id]) continue;
      for (const required of meta.requires || []) {
        if (byId.has(required) && !next[required]) {
          next[required] = true;
          changed = true;
        }
      }
    }
  }
  return next;
}

export function resolvePreset(preset, registry) {
  const byId = metasById(registry);
  const enabled = {};
  if (preset && preset.enabled === '*') {
    for (const id of byId.keys()) enabled[id] = true;
  } else if (preset && preset.enabled === 'defaults') {
    for (const [id, meta] of byId) enabled[id] = Boolean(meta.defaultEnabled);
  } else if (preset && Array.isArray(preset.enabled)) {
    const wanted = new Set(preset.enabled.filter((id) => byId.has(id)));
    const onlyCost = preset.onlyCost;
    for (const [id, meta] of byId) {
      enabled[id] = wanted.has(id) && (!onlyCost || meta.cost === onlyCost);
    }
  } else {
    for (const [id, meta] of byId) enabled[id] = Boolean(meta.defaultEnabled);
  }

  const params = {};
  for (const [id, meta] of byId) {
    const values = {};
    for (const spec of meta.params || []) values[spec.key] = spec.default;
    const overrides = preset && preset.params ? preset.params[id] : undefined;
    if (overrides && typeof overrides === 'object') {
      for (const spec of meta.params || []) {
        const value = overrides[spec.key];
        if (typeof value === 'number' && Number.isFinite(value)) values[spec.key] = clamp(value, spec);
      }
    }
    params[id] = values;
  }

  return { enabled: withDependencies(enabled, registry), params };
}
