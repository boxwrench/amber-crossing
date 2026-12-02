// Temporary stand-in for src/effects/index.js while the real effect folders are
// being extracted. Replace what src/ui/registry-source.js imports when they land.

const effects = [
  {
    meta: {
      id: 'grade',
      name: 'Grade',
      description: 'Chromatic aberration, vignette, black point and animated grain.',
      longDescription:
        'A full-screen pass after tone mapping. At zero the grade is bypassed; at one it adds the full film-like finish.',
      cost: 'low',
      params: [
        { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, default: 0.6 },
      ],
      defaultEnabled: true,
    },
    create: () => ({ update() {}, dispose() {} }),
  },
  {
    meta: {
      id: 'bloom',
      name: 'Bloom',
      description: 'Soft glow bleeding from the brightest points.',
      longDescription:
        'Unreal-style threshold bloom over the rendered frame. Zero is no bloom; higher values widen and brighten the halo.',
      cost: 'low',
      params: [
        { key: 'strength', label: 'Strength', min: 0, max: 2.5, step: 0.05, default: 0.95 },
      ],
      defaultEnabled: true,
    },
    create: () => ({ update() {}, dispose() {} }),
  },
  {
    meta: {
      id: 'occluder',
      name: 'Occluder mesh',
      description: 'Black skinned shell so far-side points stop showing through.',
      longDescription:
        'Draws the model black, pushed slightly in along its normals, with a Fresnel rim. "Show source mesh" still overrides it.',
      cost: 'low',
      params: [
        { key: 'rim', label: 'Rim strength', min: 0, max: 1, step: 0.05, default: 0.5 },
      ],
      defaultEnabled: true,
    },
    create: () => ({ update() {}, dispose() {} }),
  },
  {
    meta: {
      id: 'mist',
      name: 'Mist pass',
      description: 'Half-resolution haze and faint light around the animal.',
      longDescription:
        'A half-resolution full-screen pass adding horizon haze and a soft halo near the animal and fresh footfalls.',
      cost: 'medium',
      params: [
        { key: 'density', label: 'Density', min: 0, max: 1, step: 0.05, default: 0.35 },
      ],
      defaultEnabled: true,
    },
    create: () => ({ update() {}, dispose() {} }),
  },
  {
    meta: {
      id: 'fireflies',
      name: 'Fireflies',
      description: 'Slow drifting accent points that share the depth-of-field helper.',
      longDescription:
        'Twenty to sixty faint points wander near the animal. They borrow the depth-of-field circle of confusion so they blur with distance.',
      cost: 'medium',
      requires: ['depth-of-field'],
      params: [
        { key: 'count', label: 'Count', min: 0, max: 60, step: 5, default: 30 },
      ],
      defaultEnabled: true,
    },
    create: () => ({ update() {}, dispose() {} }),
  },
  {
    meta: {
      id: 'depth-of-field',
      name: 'Depth of field',
      description: 'Per-point circle of confusion focused on the head.',
      longDescription:
        'Computes a circle of confusion per point in the vertex shader and trades the hot core for a flat disc as points leave focus. Aperture zero turns it off.',
      cost: 'high',
      params: [
        { key: 'aperture', label: 'Aperture', min: 0, max: 1, step: 0.05, default: 0.45 },
        { key: 'focusAssist', label: 'Focus assist', min: 0, max: 1, step: 0.05, default: 0 },
      ],
      defaultEnabled: true,
    },
    create: () => ({ update() {}, dispose() {} }),
  },
];

export const registry = effects;
