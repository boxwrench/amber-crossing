# Phosphor vs. Amber Crossing

Recon notes on <https://phosphor.zavrenn.workers.dev/> (observed 2026-12-01; the author is
still actively changing it, the forest is new). Sources: a live screenshot, the page's
resource list, and a read of the shipped bundle (`assets/index-M4_8lg1m.js`, ~730 KB, Three.js
with `ShaderMaterial`, `InstancedMesh`, `UnrealBloomPass`, `OrbitControls`). Parameter
values below are what the bundle shows today and will drift. This is a map of *techniques*
to learn from, not code to copy. Re-implement in our own shaders.

## The short version

Phosphor does not look better because it has more points. It looks better because:

1. **Everything is the same material.** Cat, ground, grass, trees, leaves, flowers,
   fireflies and water glints are all additive soft dots, so the scene reads as one world.
   Ours is glowing points on a *non-point* stone floor.
2. **Depth of field is baked into every point.** Each point shader computes a
   circle of confusion and widens and dims the dot by it. Out-of-focus dots become soft
   bokeh discs and in-focus dots stay sharp. This is the biggest "cinematic" cue.
3. **The cat is solid and the points sit on it.** The body is a near-black occluding
   mesh (with a faint emerald Fresnel rim), so points on the far side are hidden and the
   silhouette is crisp. Ours are free-floating points with no occluder (apart from the
   optional ghost-light layer).
4. **The cat lights the world.** Nearby ground and leaves brighten by distance to the cat,
   footsteps send a shell of light through a thin volumetric mist, and the nearest
   few touchdowns also act as point lights on the ground.
5. **A real camera and a real grade.** The camera is a few hand-spans from the cat, and
   there is chromatic aberration, a vignette, a black-point lift and film grain.
6. **A strict palette.** Emerald base `(0.02, 1.0, 0.42)`, a white-hot mix for new or
   high-energy points, and a rare gold accent (fireflies, ~7% of water glints). Ours is
   one hue plus a cream highlight.

## What Phosphor does, by layer

| Layer | Technique |
| --- | --- |
| Camera | fov 38, orbit distance 0.15 to 4 (we use 2.7 to 13). Default is yaw 0.38 rad, height 0.22, distance 0.78, targeting y = 0.14. The cat is about 0.3 m tall and the scene is in metres. The camera follows the cat's root Z. URL params `t`, `yaw`, `h`, `d` and `pause` exist as debug hooks. |
| Renderer | `antialias: false`, DPR capped at 2, ACES tone mapping. `EffectComposer` with a depth texture: render, then bloom, then output, then a custom grade pass. |
| Bloom | strength 0.32, radius 0.3, threshold 0.85. This is deliberately restrained. The glow comes from point shaping, not from blowing out bloom. |
| Point shaping | Fragment alpha is `1.3*(exp(-7r²) + 0.7*exp(-25r²))`, a hot core inside a soft skirt. It blends toward a flat disc as blur grows. Output is premultiplied additive, scaled by `px²/s²` so energy is conserved when a dot is enlarged by blur. |
| Depth of field | `coc = aperture * abs(1 - focus/depth)` in pixels, and `size = sqrt(px² + coc²)`. `focus` is set each frame to the camera-to-head distance, times 0.92. `aperture` is `0.003 * viewportHeightPx`. |
| Cat body | A skinned mesh is drawn as a black occluder pushed in 1.5 mm along its normals, with polygon offset. It adds an emerald `pow(fresnel, 3)` rim, a chest glow, and a "membrane" term lit from a fixed canopy direction. **Eye regions are discarded from the occluder** and drawn as separate glint points. This is where the bright eyes come from. |
| Cat points | Many points sit on the surface. A separate emitter of about 300 instanced embers per cat spawns on the surface (`surface()`), rises, drifts, and dies. Each is born white-hot and cools to emerald (`exp(-age*7)`). They are also swirled by a paw-driven vortex. |
| Gait | Animation clip is loop-closed. The right limbs are mirrored from the left at half-cycle. Each paw's touchdown phase, lift phase and ground speed are measured from the clip, and root Z is integrated from foot speed so feet don't slide. Paw heights are nudged 12 mm during swing so they clear the ground. |
| Footfalls | Up to 12 touchdown records (x, z, age, strength). Each drives: a paw-print shape (heel pad plus four toe beans) in the ground shader, ring ripples (up to 24), a few kicked-up sparks (11 per touchdown, ballistic with one bounce, 60% cull scaled by strength, hind paws weaker) and a light shell through the air. |
| Ground | A heightfield (`wHeight`) with a river channel and a shore term. It is *not* a mesh texture: it is drawn as jittered-lattice dots in the surface's tangent plane at two scales (moss at 7.5 mm cells, fine at 4.2 mm), with its own CoC blur. When cells fall below a pixel, it blends to the analytic mean so it doesn't alias or shimmer. |
| Grass | Instanced blades (a point strand per blade, rooted from a jittered grid, 3.5 cm cells). Sway comes from two sines. Blades lean over the water, and are tallest at the shore. They are only generated within about 2.4 m of the cat and fade out at the edge. |
| Water | A mirror pass re-renders the world into a reflection target (`uMirror = 1`). Trees farther than 14 m and anything below the water line are skipped, and reflected points are faded with `exp(-y/0.16)`. Ripples bend the ground pattern. Glints are flashing points on the surface with a Fresnel term, and about 7% of them are gold. |
| Forest | Up to 12 trees (`uBase[12]` per-tree base heights). Each tree is points tagged bark, "gold vein" or leaf. Leaves breathe in a slow wind. Far trees are thinned (`uKeep`) and the survivors brightened by `1/keep`. Points off screen or behind the camera are culled in the vertex shader. |
| Mist | A full-screen pass that ray-marches the cat as 9 capsules plus the footstep shells and adds faint light to the haze. It is sampled at a reduced resolution with a 4-tap jittered upsample. The composite adds a tint that is thickest at the horizon: haze `1 - exp(-dist/9)`. |
| Grade | RGB split of 0.2% of the offset from center, a vignette (`smoothstep(0.85, 0.2, …)`, down to 0.45), a black-point of 0.06, and film grain of ±1.25%, re-seeded each frame. |
| UI | Three small buttons at 35% opacity, bottom right: Fixed head, Pause, Replay. The head normally looks at the camera, and Fixed head turns that off. |

## Where Amber Crossing stands

What we already do well: skinned surface-sampled points with barycentric attributes,
fur-derived energy, rim and pulse, spark trail, ghost light, paw prints and ripples,
bloom with a tunable control panel, and a tidy repo. The gait and footfall-to-floor pipeline
is conceptually the same as theirs.

Gaps, roughly by payoff per effort:

1. **No depth of field.** Our points are `clamp(size * perspective, 1, 14)` with no focus.
2. **No occluder.** Far-side points show through the body.
3. **No eyes.** The wolf's eyeballs are hidden (commit `af6b3cc`), and nothing replaces them.
4. **One hue.** There's no accent colour and no "born hot, cools to base" ramp.
5. **Stone-shader floor** versus a lattice-of-dots floor.
6. **No ambient world.** There's no grass, flora or fireflies, and no distant points to give depth.
7. **No reflection or mist.** No light from the animal reaches its surroundings.
8. **No grade pass.** There's no grain, vignette, aberration or black-point.
9. **Camera is wide** (min distance 2.7, default about 7.8 m), so detail never reads.
10. **No head-look.**

## Suggested plan

Each step is independently shippable and keeps the controls panel working. Steps 1 to 4 are
the cheapest and should do most of the visual lift.

1. **Grade pass.** Add a `ShaderPass` after `OutputPass`: chromatic aberration at about
   0.002, vignette, black-point 0.06 and grain of about 0.025. This is about 25 lines and
   immediately less "WebGL demo".
2. **Occluder.** Render the skinned mesh as black, with `depthWrite` on, pushed in along
   its normals by about 0.15% of body height, and add a Fresnel rim. This also gives us the
   source mesh we already load. Keep "Show source mesh" as an override.
3. **Per-point DoF.** Add `uFocus`, `uAperture` and `uProj` uniforms. Set focus each
   frame to the camera-to-head distance, derive `coc` in the vertex shader, widen the
   sprite, scale intensity by `px²/s²`, and pass `vBlur` to the fragment so the profile
   goes from hot-core to flat disc. Apply the same helper to the spark trail and the floor.
4. **Eyes.** Pick eye positions (eye bones or a vertex group), discard that region from
   the occluder, and draw 2 bright, small, slightly-blurred points there. Two Gaussian
   glints is enough. This is the single best use of the removed eyeballs.
5. **Palette.** Define `base`, `hot` and `accent`. Use `mix(base, hot, exp(-age * k))` on sparks
   and embers, and pick the accent by hash for about 7% of points.
6. **Camera.** Drop `minDistance` to about 1.0 (scaled to our model size). Add a
   "close" preset with a low camera and a target at head height. Consider a `?yaw=&h=&d=`
   URL hook; it makes screenshots reproducible.
7. **Dot floor.** Replace the stone shader with jittered-lattice dots in the plane at two
   scales, with a CoC blur, plus the analytic-mean fallback to avoid shimmer. Keep the paw
   print and ripple code, since it already exists.
8. **Grass and fireflies.** Instance short point strands near the animal only, with a
   fade at about 2.4 m, then add 20 to 60 slow drifting fireflies with accent colour.
9. **Cat as light.** Brighten ground and grass by `exp(-d²/2.2)` to the animal; keep the
   nearest few footfalls as point lights.
10. **Water and reflection.** A reflection target for a stream band, with `exp(-y/0.16)`
    fading, plus flashing glints and ripples. This is the largest piece. Do it last.
11. **Trees and canopy.** Only if it still feels empty, and thinned at a distance.

## Notes and cautions

- Phosphor is someone's in-progress work, and our README already credits it as inspiration.
  Re-derive the techniques in our own code and keep the credit. Do not paste its shaders.
- Their scene is in metres at cat scale (about 0.3 m tall). Ours isn't, so scale
  every distance constant (camera range, fog 9 m, grass fade 2.4 m, mist falloffs) by the
  ratio of model heights.
- Budget: they run at DPR 2 with `antialias: false`. We cap at 1.65 with MSAA on. The DoF
  approach makes MSAA mostly redundant, since dots are soft anyway, so turning it off is a
  cheap win.
- Expect their bundle to change. Re-read it before copying any specific number.

## Look notes: floor, grass and fireflies

Recorded 2026-12-01 on the `floor-look` worktree. Before and after frames are in
`media/floor-look/` (`before-*` / `after-*`; fox default, fox close, wolf default;
1280x800 JPEG, `?quality=high&t=1.1&pause=1`, grass 0.8, fireflies 0.45).

**Floor.** Still two jittered-lattice scales with the analytic-mean fallback, but the
cells are larger (coarse 0.105, fine 0.058) and the dots smaller, so the ground reads
sparse instead of carpeted. Blur widens and flattens each dot (`inner`/`outer` scale
with CoC) and the whole field mixes toward a dim mean by `(1 - blur) * exp(-viewZ *
0.03)`. A tight pool around the animal (`uLightK` 22, `0.03 + exposure`) sits under a
focus/distance `reach`, then quadratic fog. About 8% of coarse cells get a second hue
by rotating the tint 0.7 rad around grey at half strength. Paw prints and ripples keep
their shapes; imprint 0.85, ripple rides `0.30 + 0.45 * dots`.

**Grass.** A 5.5 m disc (was 15) at 0.34 m cells, 8 points per blade, shorter blades
(0.20-0.48), point size 4.2, amount 0.8. Tips brighten with `vT`, roots fade with
`0.25 + 0.75 * vT`, and the edge fade starts at 0.55R. `uLightK` 16 keeps the light
local.

**Fireflies.** 32 points (was 40), size 4.6, per-firefly size spread 0.55-1.4 with a
few 1.7x large discs, a softer `exp(-9r^2)` core and a wider halo, clamp 18 px.
Default density 0.45.

Registry defaults live in `src/effects/index.js` (grass 0.8, fireflies 0.45). The
control panel still ships its own defaults in `src/ui/controls.js`.

Frame time (headless Chrome, SwiftShader, 1280x800, quality locked high, grass 0.8,
fireflies 0.45): fixed repro view 4 fps / 283.5 ms avg / 550.1 p95 before, 6 fps /
156.8 ms / 316.7 p95 after; 10 s `?bench=1` 3.6 fps / 276.4 ms / 576.9 p95 before,
6.4 fps / 155.2 ms / 310.0 p95 after. Software rendering is noisy, but the retune is
not a regression.
