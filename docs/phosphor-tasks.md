# Phosphor-style upgrade: task list

Background and technique notes: [phosphor-comparison.md](phosphor-comparison.md).
Order is by payoff per effort. Each task should ship on its own and leave the control
panel working. Check the result in a screenshot at a fixed camera before moving on.

## Phase 1: quick wins (mostly `src/main.js` and `src/scene/point-shader.js`)

- [x] **0. Repro hooks.** Add `?yaw=&h=&d=&t=&pause` URL params so before/after screenshots
      match. Do this first so every later task can be checked against the same frame.
- [x] **1. Grade pass.** `ShaderPass` after `OutputPass`: chromatic aberration (~0.002),
      vignette, black-point 0.06, animated grain (~0.025). Add a "Grade" slider (0 = off).
- [x] **2. Occluder mesh.** Draw the skinned mesh black with `depthWrite`, pushed in along
      normals (~0.15% of body height), plus a Fresnel rim. Far-side points should stop
      showing through. "Show source mesh" still overrides it.
- [x] **3. Per-point depth of field.** Uniforms `uFocus`, `uAperture`, `uProj`. Compute the
      circle of confusion in the vertex shader, widen the sprite, scale intensity by `px²/s²`,
      pass `vBlur` so the fragment blends from hot core to flat disc. Set focus each frame to
      camera-to-head distance. Add an "Aperture" slider (0 = off). Reuse the helper in the
      spark trail and floor.
- [x] **4. Eyes.** Locate the eye positions on each model, cut that region out of the
      occluder, and draw two small bright, slightly blurred points. This replaces the
      hidden wolf eyeballs (commit `af6b3cc`).
- [x] **5. Palette.** Define `base`, `hot` and `accent`. Sparks cool from `hot` to `base`
      over their life, and about 7% of points pick the accent. Keep the Hue slider driving `base`.
- [x] **6. Camera.** Lower `minDistance` to about 1.0, add a "Close" preset (low camera,
      target at head height), and try turning MSAA off now that DoF softens the dots.

## Phase 2: the world

- [x] **7. Dot floor.** Replace the stone shader with jittered-lattice dots in the
      tangent plane at two scales, with CoC blur and an analytic-mean fallback to avoid
      shimmer. Keep the existing paw prints and ripples.
- [ ] **8. Fireflies.** 20 to 60 slow drifting points near the animal, accent colour,
      through the shared DoF helper.
- [ ] **9. Grass.** Instanced point strands only within about 2.4 m of the animal, with a
      fade-out at that edge and a two-sine sway.
- [ ] **10. Animal as light.** Brighten floor and grass by `exp(-d²/k)` to the animal.
- [ ] **11. Head-look and "Fixed head" toggle.** Rotate the head bone toward the camera,
      clamped, with a button to turn it off.

## Phase 3: larger pieces

- [ ] **12. Mist pass.** Half-res full-screen pass adding faint light around the animal
      and footfalls, plus horizon haze (`1 - exp(-dist/k)`).
- [ ] **13. Water and reflection.** Reflection target for a stream band, faded with
      `exp(-y/0.16)`, with flashing glints and ripples.
- [ ] **14. Trees and canopy.** Point-strand trunks and leaf clusters, thinned at a distance.
      Only if the scene still feels empty after the above.

## Cross-cutting checks

- [ ] Scale every distance constant (camera range, haze, grass fade, falloffs) to our model
      size. Phosphor works in metres with a cat about 0.3 m tall.
- [ ] Every new effect has a slider whose zero turns it off, and a **Reset** that restores it.
- [ ] Frame rate on a mid-range laptop at DPR 1.65, before and after each phase.
- [ ] Update the README controls table and keep the Phosphor credit.
