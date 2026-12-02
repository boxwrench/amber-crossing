const parameter = (key, label, min, max, step, defaultValue, format) => ({
  key, label, min, max, step, default: defaultValue, format,
});

const number = (value) => value.toLocaleString();
const degrees = (value) => `${value}°`;
const speed = (value) => `${value.toFixed(2)}×`;

const effects = [
  { id: 'surface', name: 'Point surface', cost: 'high', alwaysEnabled: true,
    description: 'Skinned points attached to the animated model.',
    params: [
      parameter('density', 'Point count', 4000, 72000, 1000, 48000, number),
      parameter('size', 'Point size', 0.5, 3.5, 0.05, 1.55),
      parameter('energy', 'Brightness', 0.2, 3, 0.05, 1.35),
      parameter('pulse', 'Pulse amount', 0, 2, 0.05, 0.7),
      parameter('hue', 'Hue', 0, 359, 1, 36, degrees),
    ] },
  { id: 'depth-of-field', name: 'Depth of field', cost: 'low',
    description: 'Softens points away from the head.',
    params: [parameter('aperture', 'Aperture', 0, 8, 0.1, 2.5)] },
  { id: 'bloom', name: 'Bloom', cost: 'medium',
    description: 'Spreads the brightest highlights into a glow.',
    params: [parameter('bloom', 'Bloom strength', 0, 2.5, 0.05, 0.95)] },
  { id: 'grade', name: 'Film grade', cost: 'medium',
    description: 'Adds a vignette, grain, and subtle colour fringing.',
    params: [parameter('grade', 'Grade', 0, 1, 0.05, 0.5)] },
  { id: 'spark-trail', name: 'Spark trail', cost: 'low',
    description: 'Sheds pinpoints behind the animal.',
    params: [parameter('sparkTrail', 'Spark density', 0, 1, 0.05, 0.55)] },
  { id: 'ghost-light', name: 'Ghost light', cost: 'high',
    description: 'Shows a faint layer of points through the body.',
    params: [parameter('ghostLight', 'Ghost light', 0, 1, 0.05, 0.3)] },
  { id: 'eyes', name: 'Eye glints', cost: 'low',
    description: 'Draws small glints at the eyes.',
    params: [parameter('eyes', 'Eyes', 0, 1, 0.05, 1)] },
  { id: 'accent', name: 'Accent palette', cost: 'low',
    description: 'Mixes a contrasting colour into a few highlights.',
    params: [parameter('accent', 'Accent', 0, 1, 0.05, 0.5)] },
  { id: 'fireflies', name: 'Fireflies', cost: 'low',
    description: 'Adds slow drifting points around the animal.',
    params: [parameter('fireflies', 'Firefly density', 0, 1, 0.05, 0.45)] },
  { id: 'grass', name: 'Grass', cost: 'medium',
    description: 'Places swaying dotted blades across the ground.',
    params: [parameter('grass', 'Grass intensity', 0, 1, 0.05, 0.8)] },
  { id: 'animal-light', name: 'Animal light', cost: 'low',
    description: 'Brightens the ground and grass around the animal.',
    params: [parameter('animalLight', 'Animal light', 0, 1, 0.05, 0.6)] },
  { id: 'ground-haze', name: 'Ground haze', cost: 'medium', defaultEnabled: false,
    description: 'Adds a faint veil along the ground and horizon.',
    params: [parameter('haze', 'Haze intensity', 0, 1, 0.05, 0.3)] },
  { id: 'stream-reflections', name: 'Stream reflections', cost: 'high', defaultEnabled: false,
    description: 'Reflects the animal in moving water beneath its path.',
    params: [parameter('water', 'Reflection strength', 0, 1, 0.05, 0.7)] },
  { id: 'gait', name: 'Walk cycle', cost: 'low', alwaysEnabled: true,
    description: 'Controls the animation and forward travel.',
    params: [parameter('speed', 'Walk speed', 0.15, 1.5, 0.05, 0.7, speed)] },
];

export const registry = effects.map((meta) => ({ meta: { defaultEnabled: true, ...meta } }));

export function toSceneSettings(state) {
  const settings = { ...state.flags };
  for (const { meta } of registry) {
    for (const spec of meta.params) {
      settings[spec.key] = state.enabled[meta.id] ? state.params[meta.id][spec.key] : 0;
    }
  }
  return settings;
}
