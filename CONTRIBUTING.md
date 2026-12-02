# Contributing an effect

Amber Crossing is a reference asset repo: effects should be browsable in the playground, tunable in the browser, and easy to copy into another Three.js project. This file describes the contract, the performance rules, and how to submit.

## Effect folder template

```text
src/effects/<id>/
  index.js        exports { meta, create }
  README.md       what it does, how to use it, attribution if any
```

`index.js`:

```js
export const meta = {
  id: 'fireflies',
  name: 'Fireflies',
  description: 'One line shown under the switch.',
  longDescription: 'A sentence or two shown by “What is this”.',
  cost: 'low', // 'low' | 'medium' | 'high'
  requires: ['depth-of-field'], // optional
  params: [
    { key: 'count', label: 'Count', min: 0, max: 60, step: 5, default: 30 },
  ],
  defaultEnabled: true,
};

export function create(context) {
  // context: { scene, camera, renderer, params }
  return {
    update(elapsed, delta) {},
    dispose() {},
  };
}
```

The `meta` contract:

```js
export const meta = {
  id: 'depth-of-field', name: 'Depth of field', description: 'One line.',
  cost: 'low' | 'medium' | 'high',
  requires: ['other-id'],            // optional
  params: [{ key, label, min, max, step, default }],  // sliders; 0 or min means off where noted
  defaultEnabled: true
};
```

`src/effects/index.js` collects every folder in display order:

```js
import * as grade from './grade/index.js';
// ...
export const registry = [grade, occluder, depthOfField /* ... */];
```

Each registry entry is `{ meta, create }`. The playground builds its switches, badges, disclosures and sliders from `meta`; never hand-write a slider list in UI code. `src/ui/registry-source.js` is the only import that changes when the real registry replaces the stub.

## Performance budget

- **Declare a cost.** Set `cost` honestly: `low` for cheap full-screen or small-point work, `medium` for half-resolution passes and instancing, `high` for per-point vertex work or extra render targets.
- **Honour zero.** A parameter documented as “0 turns it off” must skip its work entirely at zero, not render an invisible version of itself.
- **No per-frame allocations.** Allocate buffers, materials and objects in `create`. Reuse arrays, vectors and colour objects in `update`.
- **Dispose properly.** `dispose()` releases geometries, materials, render targets, textures, passes and event listeners. Removing an effect must leave no GPU resources or listeners behind.
- Keep the shared target frame rate on a mid-range laptop at device pixel ratio 1.65. If an effect needs a new pass, say so in the pull request with before/after numbers.

## Add a preset

Presets are data in `src/ui/presets.js`, keyed by effect id, and must tolerate ids that do not exist yet:

```js
{
  id: 'low-power',
  name: 'Low power',
  hint: 'Only low-cost effects, with reduced density settings.',
  enabled: ['grade', 'bloom'], // or '*', or 'defaults'
  onlyCost: 'low',              // optional: keep only this cost tier
  params: { bloom: { strength: 0.5 } },
}
```

Unknown effect ids and unknown parameter keys are ignored; missing parameters keep their defaults. Enabling an effect auto-enables its `requires`. Add a test to `scripts/ui-check.mjs` if the preset has non-obvious behaviour.

## Submit

1. Create a branch from `main`.
2. Add the effect folder and register it in `src/effects/index.js`. Update the gallery table in `README.md`.
3. Run `npm run build` and `node scripts/ui-check.mjs`; both must pass.
4. Check the playground at `/src/ui/playground-demo.html` and in the real demo, including keyboard operation, narrow-screen layout, share links and `prefers-reduced-motion`.
5. Open a pull request with a short description, the declared cost, before/after performance numbers, and attribution or license notes for anything that is not your own work.

Keep the Phosphor “inspired by” credit in `README.md` intact.
