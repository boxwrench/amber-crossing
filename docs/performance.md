# Performance infrastructure

Amber Crossing is a point-cloud scene with a full-screen bloom pass. On a mid-range
laptop or a phone the two costs that matter are the number of points drawn and the
number of pixels shaded. The runtime modules in `src/runtime/` keep both bounded
without changing the look of the scene at the high tier.

Adaptive quality runs by default. Pin a quality tier in the URL for predictable
point density and resolution when comparing frames.

## Modules

| File | Responsibility |
| --- | --- |
| `src/runtime/quality.js` | Adaptive tier and render-scale controller. |
| `src/runtime/stats.js` | Tiny DOM stats strip (fps, ms, p95, scale, tier, points). |
| `src/runtime/bench.js` | `?bench=1` deterministic orbit benchmark. |
| `src/runtime/visibility.js` | Tab-hidden pause and render-on-demand while paused. |

`src/main.js` connects these modules to the scene and updates each pass's pixel
dimensions when the render scale changes.

## Adaptive quality controller

`createQuality({ renderer, composer })` returns an object with:

- `.update(frameMs)` — call once per frame with the *unclamped* frame interval.
- `.tier` — `'low'`, `'medium'` or `'high'`.
- `.renderScale` — current scale applied to the device pixel ratio.
- `.pixelRatio` — `min(devicePixelRatio, 1.65) * renderScale`.
- `.setMode('auto' | 'low' | 'medium' | 'high')`.
- `.apply()` — re-apply the pixel ratio (used after a resize).

### Decision loop

1. Evaluation starts after 16 active frames and uses up to 45 recent samples.
2. The p75 of that window is compared with a 20 ms budget.
3. **Step down** when p75 stays above 20 ms for 1.2 s, at most once every 1.5 s.
   A step first lowers the render scale (`1.0 → 0.85 → 0.7 → 0.55`); once the
   scale is at the bottom, the tier drops while the render scale stays at 0.55.
4. **Step up** only when p75 stays below 14.4 ms (72% of budget) for 4 s, at
   most once every 2.5 s. A step first raises the scale; once the scale is
   back at 1.0, the tier rises.
5. Between 14.4 ms and 20 ms nothing changes. That hysteresis band, the holds
   and the cooldowns are what prevent visible oscillation.

The controller only measures the frame interval. It does not know whether the
frame was CPU- or GPU-bound, so it treats every over-budget frame the same.

### Tiers

`src/main.js` applies the tier's point-density multiplier to the requested
**Point count** before passing it to the renderer.

| Tier | Point density multiplier | Render scale range | Use |
| --- | --- | --- | --- |
| `high` | 1.00 | 1.0 → 0.55 | Default on desktops. |
| `medium` | 0.70 | 1.0 → 0.55 | Default on phones (coarse pointer and small screen). |
| `low` | 0.45 | 1.0 → 0.55 | Reached after sustained overload. |

Manual `?quality=low|medium|high` pins the tier and leaves the render scale at
1.0; `?quality=auto` (the default) enables adaptation. `setMode()` does the
same at runtime.

## Stats strip

`createStats()` adds a single text node fixed to the bottom-left corner. It is
hidden by default and shows:

```text
60 fps · 16.7 ms · 21.3 p95 · 0.85x · high · 48,000 pts
```

- Toggle with the `S` key (ignored while a slider or field has focus).
- Show on load with `?stats=1`.
- The text is refreshed about four times per second; the numbers are averaged
  over the last 120 frames.
- The point count is the animal draw range after the tier multiplier, not the
  number of GL points actually rasterised.

## Benchmark

```sh
npm run dev
# open the printed URL with ?bench=1
```

`?bench=1` runs a fixed orbit (constant radius and polar angle, 0.6 rad/s
azimuth) around the current target, with camera damping disabled and camera
following still active. It warms up for 1.5 s, records 10 s of frame intervals,
then prints a table and writes `window.__bench`:

```js
{
  frames, durationMs,
  avgMs, p50Ms, p75Ms, p95Ms, p99Ms, fps,
  tier, renderScale
}
```

The stats strip shows the live progress and the final summary. The result is
also in `console.table`. For a like-for-like comparison between machines, pin
the tier as well: `?bench=1&quality=high`. Without it the adaptive controller
may change tier during the run; the reported `tier` and `renderScale` are the
values at the end of the run.

The benchmark drives only the camera. It does not touch the effects, and it
measures the browser frame cadence, not the CPU/GPU split.

## Render on demand

`createVisibility({ renderer, camera, orbit, isPaused, onResume })`:

- Stops `renderer.setAnimationLoop` when the tab is hidden and restarts it when
  the tab becomes visible. `onResume` clears the saved frame timestamp so the
  first visible frame does not jump.
- While the user has paused, `needsRender()` returns false once the camera has
  settled, so `composer.render()` is skipped entirely. It wakes on orbit
  changes, resize, settings changes and quality changes via `invalidate()`.
- Camera damping still settles while paused: the camera transform is compared
  each frame and a render happens whenever it moves.

## Build output

`vite.config.js` keeps `base: './'` (relative paths, correct for GitHub Pages
and `npm run preview`) and adds a `manualChunks` rule that puts `three` and
`three/addons` into a single `assets/three-*.js` chunk. The app code stays in a
small separate chunk.

Only the selected model is fetched lazily. `loadAnimal('cat')` runs at startup (with
the loading status visible), and an unknown or missing `?model=` falls back to the
cat. The fox and wolf GLBs are requested from `loadAnimal(...)` only when the model
selector changes. The production build confirms this: the `.glb` names appear only
as strings in the app chunk, there is no `<link rel="modulepreload">` for them, and
the only preloaded chunk is `three`. The GLB files themselves are copied to
`dist/models/` as static assets.

## Frame budget

Target: 20 ms p75 per frame (about 50 fps) on the reference mid-range laptop.
The per-effect rows are TODO until the effects are extracted and measured
individually.

| Effect | Cost driver | Budget (ms) | Notes |
| --- | --- | --- | --- |
| Animal point cloud | point count × point size | TODO | Dominant fill cost. |
| Ghost-light pass | second point draw | TODO | Doubles point work when enabled. |
| Spark trail | small fixed pool | TODO | Cheap. |
| Floor shader | full-screen fragment | TODO | 180×180 plane, always visible. |
| Bloom | mip chain × screen pixels | TODO | Scales with render scale. |
| Output pass | full-screen | TODO | Cheap. |
| Skinning / animation CPU | bone matrix updates | TODO | Scales with bone count. |
| **Total frame** | | **20** | p75 of a 45-frame window. |

## What was measured, and what was not

Measured:

- `npm run build` passes after each change, and the production bundle splits
  three.js into its own chunk.
- Only the selected model's GLB is fetched: the cat at startup, the fox or wolf only
  after a selector change (build inspection only, not a network capture).
- Headless Chrome (SwiftShader software GL) smoke tests, driven over the DevTools
  protocol:
  - The scene renders and the stats strip shows live values.
  - `?bench=1&quality=high` completes: 212 frames over 10 s, `console.table` and
    `console.info` fire, `window.__bench` is populated, and the strip shows the
    final summary.
  - Under sustained overload the adaptive controller stepped from `high` at
    1.00x down to `medium` at 0.55x, and the point count dropped from 48,000 to
    33,600.
  - `?quality=low` pinned `low`, 1.00x and 21,600 points.
  - Hiding the tab stopped the animation loop; showing it resumed (no delta
    jump check beyond the timestamp reset).
  - While paused, GL draw calls stopped when the camera settled, increased after
    a settings change, increased after a mouse-drag orbit, and increased again
    after pressing Play.

Not measured:

- Real frame times on a mid-range laptop, integrated GPU or phone. The
  SwiftShader numbers (about 47 ms/frame at high) are software rendering and
  say nothing about real hardware.
- Whether the step sizes (0.85 / 0.7 / 0.55) and holds avoid visible popping
  in a real browser at a real frame rate.
- The real cost of each effect; the budget table is intentionally TODO.
- Long-run behaviour of the adaptive controller (convergence, oscillation)
  beyond a 25 s overload run in software rendering.

Needs visual verification:

1. Load `?stats=1` on a laptop and on a phone. Confirm the strip is legible and
   the tier starts at `high` / `medium` respectively.
2. Drag the **Point count** and **Bloom** sliders to maximum on a slow machine.
   Confirm the render scale steps down, the tier drops, and the scene still
   reads correctly (no obvious pop, no black frames).
3. Pause, then orbit and zoom. Confirm the scene keeps updating while the
   camera moves and freezes when it stops. Change a slider while paused and
   confirm the frame updates once.
4. Switch to another tab for a few seconds and back. Confirm the walk resumes
   smoothly without a jump.
5. Run `?bench=1&quality=high` and confirm the orbit is smooth and the summary
   appears in the strip and the console.
6. Open the model selector and choose the gray wolf. Confirm the wolf GLB is
   fetched only then (Network tab) and that the scene still renders.
