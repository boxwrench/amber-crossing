const parameter = (key, label, min, max, step, defaultValue, format) => ({
  key, label, min, max, step, default: defaultValue, format,
});

const number = (value) => value.toLocaleString();
const degrees = (value) => `${value}°`;
const speed = (value) => `${value.toFixed(2)}×`;

const effects = [
  { id: 'surface', name: 'Point surface', cost: 'high', alwaysEnabled: true,
    description: 'Skinned points attached to the animated model.',
    longDescription:
      'The animal is sampled into glowing points that follow its bones. This pass is always on: it is the subject of the scene. Its density is additionally scaled by the active quality tier.',
    params: [
      parameter('density', 'Point count', 4000, 72000, 1000, 48000, number),
      parameter('size', 'Point size', 0.5, 3.5, 0.05, 1.55),
      parameter('energy', 'Brightness', 0.2, 3, 0.05, 1.35),
      parameter('pulse', 'Pulse amount', 0, 2, 0.05, 0.7),
    ] },
  { id: 'palette', name: 'Palette', cost: 'low', alwaysEnabled: true,
    description: 'Sets the base colour of every point.',
    longDescription:
      'One hue drives the base tint of the animal, sparks, floor dots and grass. The hot and accent colours are derived from it. Turning this off is not meaningful, so the palette stays on with the rest of the point surface.',
    params: [parameter('hue', 'Hue', 0, 359, 1, 36, degrees)] },
  { id: 'depth-of-field', name: 'Depth of field', cost: 'low',
    description: 'Softens points away from the head.',
    longDescription:
      'A shared circle-of-confusion helper widens points outside the focus distance and flattens their cores. The spark trail, ghost layer, eye glints and fireflies reuse the same helper, so switching depth of field off also switches those passes off.',
    params: [parameter('aperture', 'Aperture', 0, 8, 0.1, 2.5)] },
  { id: 'bloom', name: 'Bloom', cost: 'medium',
    description: 'Spreads the brightest highlights into a glow.',
    longDescription:
      'An unreal-style mip-chain bloom over the rendered frame. At zero the pass is disabled entirely; higher values widen and brighten the halo. Cost scales with render scale because every mip level shades screen pixels.',
    params: [parameter('bloom', 'Bloom strength', 0, 2.5, 0.05, 0.95)] },
  { id: 'grade', name: 'Film grade', cost: 'low',
    description: 'Adds a vignette, grain, and subtle colour fringing.',
    longDescription:
      'A full-screen pass after tone mapping. At zero the grade is bypassed; at one it adds chromatic aberration, a vignette, a black-point lift and animated grain.',
    params: [parameter('grade', 'Grade', 0, 1, 0.05, 0.5)] },
  { id: 'spark-trail', name: 'Spark trail', cost: 'low', requires: ['depth-of-field'],
    description: 'Sheds pinpoints behind the animal.',
    longDescription:
      'A fixed pool of world-space sparks peels off the tail and flank, cooling from hot to base colour. Density reveals more or fewer of the pooled sparks, so the trail can be changed while paused too.',
    params: [parameter('sparkTrail', 'Spark density', 0, 1, 0.05, 0.55)] },
  { id: 'ghost-light', name: 'Ghost light', cost: 'high', requires: ['depth-of-field'],
    description: 'Shows a faint layer of points through the body.',
    longDescription:
      'Redraws only the points hidden by the opaque occluder, using a greater-depth test. It doubles the point work while enabled, which is why it carries a high cost badge.',
    params: [parameter('ghostLight', 'Ghost light', 0, 1, 0.05, 0.3)] },
  { id: 'eyes', name: 'Eye glints', cost: 'low', requires: ['depth-of-field'],
    description: 'Draws small glints at the eyes.',
    longDescription:
      'Two small, slightly blurred points sit on the head bone. Enabling them also cuts matching holes in the occluder so the glints stay visible.',
    params: [parameter('eyes', 'Eyes', 0, 1, 0.05, 1)] },
  { id: 'accent', name: 'Accent palette', cost: 'low',
    description: 'Mixes a contrasting colour into a few highlights.',
    longDescription:
      'About 7% of the animal points and a slice of the spark trail pick the accent colour instead of the base hue. At zero every point uses the base colour.',
    params: [parameter('accent', 'Accent', 0, 1, 0.05, 0.5)] },
  { id: 'fireflies', name: 'Fireflies', cost: 'low', requires: ['depth-of-field'],
    description: 'Adds slow drifting points around the animal.',
    longDescription:
      'Up to sixty faint accent-coloured points wander near the animal. They share the depth-of-field helper so they blur with distance like everything else.',
    params: [parameter('fireflies', 'Firefly density', 0, 1, 0.05, 0.45)] },
  { id: 'grass', name: 'Grass', cost: 'medium',
    description: 'Places swaying dotted blades across the ground.',
    longDescription:
      'Instanced point strands fill a disc around the animal and fade out at its edge. A two-sine sway moves the blade tips; the patch follows the animal.',
    params: [parameter('grass', 'Grass intensity', 0, 1, 0.05, 0.8)] },
  { id: 'forest', name: 'Forest', cost: 'medium',
    description: 'Places dotted trees and leaf clusters around the path.',
    longDescription:
      'Fifteen point-strand trees stand in a loose arc beyond the grass: dense leaning trunks with flared bases, branch strands and soft leaf clusters that breathe in a slow two-sine wind. Far trees are thinned and their survivors brightened, and off-screen points are culled in the vertex shader.',
    params: [parameter('forest', 'Forest density', 0, 1, 0.05, 0.6)] },
  { id: 'animal-light', name: 'Animal light', cost: 'low',
    description: 'Brightens the ground and grass around the animal.',
    longDescription:
      'An exponential falloff centred on the animal lifts the floor dots and grass, as if the point cloud were emitting light onto the riverbed.',
    params: [parameter('animalLight', 'Animal light', 0, 1, 0.05, 0.6)] },
  { id: 'mist', name: 'Mist / atmosphere', cost: 'medium', defaultEnabled: false,
    description: 'Adds a faint veil along the ground and horizon.',
    longDescription:
      'A half-resolution pass adds horizon haze and a soft pool of light under the animal, plus a glow around recent footfalls. At zero the pass is disabled rather than drawn empty.',
    params: [parameter('haze', 'Haze intensity', 0, 1, 0.05, 0.3)] },
  { id: 'water', name: 'Water reflections', cost: 'high', defaultEnabled: false,
    description: 'Reflects the animal in moving water beneath its path.',
    longDescription:
      'A stream band uses a reflection target and distorts it with ripple rings from each footfall. The extra render target makes this one of the most expensive effects in the scene.',
    params: [parameter('water', 'Reflection strength', 0, 1, 0.05, 0.7)] },
  { id: 'gait', name: 'Walk cycle', cost: 'low', alwaysEnabled: true,
    description: 'Controls the animation and forward travel.',
    longDescription:
      'The walk clip, stride length and forward motion of the animal. It stays on with the point surface; only its speed is adjustable.',
    params: [parameter('speed', 'Walk speed', 0.15, 1.5, 0.05, 0.7, speed)] },
  { id: 'footfalls', name: 'Footfall effects', cost: 'low', controlId: 'footfalls',
    description: 'Draws paw prints and ripples where the paws land.',
    longDescription:
      'Each touchdown writes a stamp into the floor, mist and water shaders: an imprint and expanding ripple on the ground, a soft glow in the haze and a distorted ring in the stream.' },
  { id: 'fixed-head', name: 'Fixed head', cost: 'low', controlId: 'fixed-head',
    defaultEnabled: false,
    description: 'Keeps the head still instead of following the camera.',
    longDescription:
      'By default the head and a share of its neck bones turn toward the camera inside a small clamped arc. Enable this switch to hold the head in the walk pose and skip that per-frame bone adjustment.' },
];

export const registry = effects.map((meta) => ({ meta: { defaultEnabled: true, ...meta } }));

export function toSceneSettings(state) {
  const settings = { ...(state.flags || {}) };
  for (const { meta } of registry) {
    if (meta.id === 'footfalls') {
      settings.footfalls = Boolean(state.enabled && state.enabled.footfalls);
      continue;
    }
    if (meta.id === 'fixed-head') {
      settings.fixedHead = Boolean(state.enabled && state.enabled['fixed-head']);
      continue;
    }
    for (const spec of meta.params || []) {
      const value = state.params && state.params[meta.id] ? state.params[meta.id][spec.key] : undefined;
      settings[spec.key] = state.enabled[meta.id] && typeof value === 'number' ? value : 0;
    }
  }
  return settings;
}
