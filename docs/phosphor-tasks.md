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
- [x] **8. Fireflies.** 20 to 60 slow drifting points near the animal, accent colour,
      through the shared DoF helper.
- [x] **9. Grass.** Instanced point strands only within about 2.4 m of the animal, with a
      fade-out at that edge and a two-sine sway.
- [x] **10. Animal as light.** Brighten floor and grass by `exp(-d²/k)` to the animal.
- [x] **11. Head-look and "Fixed head" toggle.** Rotate the head bone toward the camera,
      clamped, with a button to turn it off.

## Phase 3: larger pieces

- [x] **12. Mist pass.** Implemented in `src/scene/atmosphere.js` as a half-res full-screen
      pass: horizon haze plus a pool of light and footfall glow under the animal, composited
      over the scene. Exposed as the registry effect `mist` (haze slider, off by default).
- [x] **13. Water and reflection.** Implemented in `src/scene/water.js`: a `Reflector` stream
      band with a grazing-angle fade, animated distortion, and footfall ripple rings. Exposed
      as the registry effect `water` (reflection strength slider, off by default).
- [x] **14. Trees and canopy.** Point-strand trunks and leaf clusters, thinned at a distance.
      Only if the scene still feels empty after the above.
      Shipped as procedural point-strand trunks (`src/scene/forest.js`). A model-based version
      (sampled Quaternius CC0 trees) was tried on the `forest-models` branch: crowns read at a wide
      angle but fall outside the default frame, so it was not shipped.

## Control surface

- [x] Registry-driven playground panel: per-effect on/off switches, colour-and-text cost
      badges, expandable descriptions, sliders generated from `src/effects/index.js`,
      dependency enforcement with visible messages, and always-on core effects (surface,
      palette, gait) that stay available.
- [x] Presets: Phosphor look, Minimal, Low power, Cinematic and Reset. Low power enables
      only low-cost effects and pins the adaptive quality tier to low.
- [x] Copy link / Copy config with URL-hash state restore; unknown ids and malformed hashes
      are ignored safely, and `scripts/ui-check.mjs` covers the round-trips.
- [x] Mobile bottom sheet under ~680 px, starting collapsed; labels, `aria-expanded`,
      live regions, visible focus, >= 4.5:1 contrast and reduced-motion behaviour.

## Cross-cutting checks

- [x] Scale every distance constant (camera range, haze, grass fade, falloffs) to our model
      size. Phosphor works in metres with a cat about 0.3 m tall.
- [x] Every new effect has a slider whose zero turns it off, and a **Reset** that restores it.
- [x] Frame rate: `?bench=1` reports about 60 fps at the high tier in Firefox (software-tested on one
      desktop Radeon). Not yet measured on a mid-range laptop or on Chrome.
- [x] Update the README controls table and keep the Phosphor credit.
