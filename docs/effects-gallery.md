# Effects gallery

Before/after stills for every effect in the Amber Crossing playground, plus the
shipped presets. Each pair is the same frozen frame: the repro hooks in
`src/main.js` (`yaw`, `h`, `d`, `t`, `pause`, `model`) hold the camera and walk time,
and the URL-hash state from `src/ui/share.js` selects the effects. The control
panel is hidden so it never covers the scene. Footfalls are the exception: a paw
stamp only exists after a step event, so that pair runs a deterministic number of
frames up to a touchdown instead of using the frozen repro frame.

![Shipped default look](media/effects/defaults.jpg)

## Regenerating

```bash
node scripts/capture-effects.mjs
```

The script rebuilds `dist/` when it is missing or older than `src/`, starts
launches headless Firefox at 1280×800 through Playwright, captures the frames, and
rewrites this page from the effect registry. Existing images are reused when they
are newer than every file under `src/`, so re-runs are fast; pass `--force` to
recapture everything. It stops the preview server when it finishes.

## Effects

### Point surface `surface`

**Cost:** high · always on

Skinned points attached to the animated model.

The animal is sampled into glowing points that follow its bones. This pass is always on: it is the subject of the scene. Its density is additionally scaled by the active quality tier.

Always on: this pass is the subject of the scene and has no toggle.

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Point count | 4000–72000 (step 1000) | 48,000 |
| Point size | 0.5–3.5 (step 0.05) | 1.55 |
| Brightness | 0.2–3 (step 0.05) | 1.35 |
| Pulse amount | 0–2 (step 0.05) | 0.7 |

### Palette `palette`

**Cost:** low · always on

Sets the base colour of every point.

One hue drives the base tint of the animal, sparks, floor dots and grass. The hot and accent colours are derived from it. Turning this off is not meaningful, so the palette stays on with the rest of the point surface.

Always on: this pass is the subject of the scene and has no toggle.

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Hue | 0–359 (step 1) | 36° |

### Depth of field `depth-of-field`

**Cost:** low

Softens points away from the head.

A shared circle-of-confusion helper widens points outside the focus distance and flattens their cores. The spark trail, ghost layer, eye glints and fireflies reuse the same helper, so switching depth of field off also switches those passes off.

| Without | With |
| --- | --- |
| ![Depth of field without](media/effects/depth-of-field-off.jpg) | ![Depth of field with](media/effects/depth-of-field-on.jpg) |

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Aperture | 0–8 (step 0.1) | 2.5 |

### Bloom `bloom`

**Cost:** medium

Spreads the brightest highlights into a glow.

An unreal-style mip-chain bloom over the rendered frame. At zero the pass is disabled entirely; higher values widen and brighten the halo. Cost scales with render scale because every mip level shades screen pixels.

| Without | With |
| --- | --- |
| ![Bloom without](media/effects/bloom-off.jpg) | ![Bloom with](media/effects/bloom-on.jpg) |

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Bloom strength | 0–2.5 (step 0.05) | 0.95 |

### Film grade `grade`

**Cost:** low

Adds a vignette, grain, and subtle colour fringing.

A full-screen pass after tone mapping. At zero the grade is bypassed; at one it adds chromatic aberration, a vignette, a black-point lift and animated grain.

| Without | With |
| --- | --- |
| ![Film grade without](media/effects/grade-off.jpg) | ![Film grade with](media/effects/grade-on.jpg) |

![Film grade, without (left) and with (right)](media/effects/grade-compare.jpg)

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Grade | 0–1 (step 0.05) | 0.5 |

### Spark trail `spark-trail`

**Cost:** low

Sheds pinpoints behind the animal.

A fixed pool of world-space sparks peels off the tail and flank, cooling from hot to base colour. Density reveals more or fewer of the pooled sparks, so the trail can be changed while paused too.

Requires: `depth-of-field`.

| Without | With |
| --- | --- |
| ![Spark trail without](media/effects/spark-trail-off.jpg) | ![Spark trail with](media/effects/spark-trail-on.jpg) |

![Spark trail, without (left) and with (right)](media/effects/spark-trail-compare.jpg)

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Spark density | 0–1 (step 0.05) | 0.55 |

### Ghost light `ghost-light`

**Cost:** high

Shows a faint layer of points through the body.

Redraws only the points hidden by the opaque occluder, using a greater-depth test. It doubles the point work while enabled, which is why it carries a high cost badge.

Requires: `depth-of-field`.

| Without | With |
| --- | --- |
| ![Ghost light without](media/effects/ghost-light-off.jpg) | ![Ghost light with](media/effects/ghost-light-on.jpg) |

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Ghost light | 0–1 (step 0.05) | 0.3 |

### Eye glints `eyes`

**Cost:** low

Draws small glints at the eyes.

Two small, slightly blurred points sit on the head bone. Enabling them also cuts matching holes in the occluder so the glints stay visible.

Requires: `depth-of-field`.

| Without | With |
| --- | --- |
| ![Eye glints without](media/effects/eyes-off.jpg) | ![Eye glints with](media/effects/eyes-on.jpg) |

![Eye glints, without (left) and with (right)](media/effects/eyes-compare.jpg)

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Eyes | 0–1 (step 0.05) | 1 |

### Accent palette `accent`

**Cost:** low

Mixes a contrasting colour into a few highlights.

About 7% of the animal points and a slice of the spark trail pick the accent colour instead of the base hue. At zero every point uses the base colour.

| Without | With |
| --- | --- |
| ![Accent palette without](media/effects/accent-off.jpg) | ![Accent palette with](media/effects/accent-on.jpg) |

![Accent palette, without (left) and with (right)](media/effects/accent-compare.jpg)

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Accent | 0–1 (step 0.05) | 0.5 |

### Fireflies `fireflies`

**Cost:** low

Adds slow drifting points around the animal.

Up to sixty faint accent-coloured points wander near the animal. They share the depth-of-field helper so they blur with distance like everything else.

Requires: `depth-of-field`.

| Without | With |
| --- | --- |
| ![Fireflies without](media/effects/fireflies-off.jpg) | ![Fireflies with](media/effects/fireflies-on.jpg) |

![Fireflies, without (left) and with (right)](media/effects/fireflies-compare.jpg)

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Firefly density | 0–1 (step 0.05) | 0.45 |

### Grass `grass`

**Cost:** medium

Places swaying dotted blades across the ground.

Instanced point strands fill a disc around the animal and fade out at its edge. A two-sine sway moves the blade tips; the patch follows the animal.

| Without | With |
| --- | --- |
| ![Grass without](media/effects/grass-off.jpg) | ![Grass with](media/effects/grass-on.jpg) |

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Grass intensity | 0–1 (step 0.05) | 0.8 |

### Forest `forest`

**Cost:** medium

Places dotted trees and leaf clusters around the path.

Fifteen point-strand trees stand in a loose arc beyond the grass: dense leaning trunks with flared bases, branch strands and soft leaf clusters that breathe in a slow two-sine wind. Far trees are thinned and their survivors brightened, and off-screen points are culled in the vertex shader.

| Without | With |
| --- | --- |
| ![Forest without](media/effects/forest-off.jpg) | ![Forest with](media/effects/forest-on.jpg) |

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Forest density | 0–1 (step 0.05) | 0.6 |

### Animal light `animal-light`

**Cost:** low

Brightens the ground and grass around the animal.

An exponential falloff centred on the animal lifts the floor dots and grass, as if the point cloud were emitting light onto the riverbed.

| Without | With |
| --- | --- |
| ![Animal light without](media/effects/animal-light-off.jpg) | ![Animal light with](media/effects/animal-light-on.jpg) |

![Animal light, without (left) and with (right)](media/effects/animal-light-compare.jpg)

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Animal light | 0–1 (step 0.05) | 0.6 |

### Mist / atmosphere `mist`

**Cost:** medium

Adds a faint veil along the ground and horizon.

A half-resolution pass adds horizon haze and a soft pool of light under the animal, plus a glow around recent footfalls. At zero the pass is disabled rather than drawn empty.

| Without | With |
| --- | --- |
| ![Mist / atmosphere without](media/effects/mist-off.jpg) | ![Mist / atmosphere with](media/effects/mist-on.jpg) |

![Mist / atmosphere, without (left) and with (right)](media/effects/mist-compare.jpg)

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Haze intensity | 0–1 (step 0.05) | 0.3 |

### Water reflections `water`

**Cost:** high

Reflects the animal in moving water beneath its path.

A stream band uses a reflection target and distorts it with ripple rings from each footfall. The extra render target makes this one of the most expensive effects in the scene.

| Without | With |
| --- | --- |
| ![Water reflections without](media/effects/water-off.jpg) | ![Water reflections with](media/effects/water-on.jpg) |

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Reflection strength | 0–1 (step 0.05) | 0.7 |

### Walk cycle `gait`

**Cost:** low · always on

Controls the animation and forward travel.

The walk clip, stride length and forward motion of the animal. It stays on with the point surface; only its speed is adjustable.

Always on: this pass is the subject of the scene and has no toggle.

**Parameters**

| Parameter | Range | Default |
| --- | --- | --- |
| Walk speed | 0.15–1.5 (step 0.05) | 0.70× |

### Footfall effects `footfalls`

**Cost:** low

Draws paw prints and ripples where the paws land.

Each touchdown writes a stamp into the floor, mist and water shaders: an imprint and expanding ripple on the ground, a soft glow in the haze and a distorted ring in the stream.

| Without | With |
| --- | --- |
| ![Footfall effects without](media/effects/footfalls-off.jpg) | ![Footfall effects with](media/effects/footfalls-on.jpg) |

![Footfall effects, without (left) and with (right)](media/effects/footfalls-compare.jpg)

**Parameters**

No parameters.

### Fixed head `fixed-head`

**Cost:** low

Keeps the head still instead of following the camera.

By default the head and a share of its neck bones turn toward the camera inside a small clamped arc. Enable this switch to hold the head in the walk pose and skip that per-frame bone adjustment.

| Without | With |
| --- | --- |
| ![Fixed head without](media/effects/fixed-head-off.jpg) | ![Fixed head with](media/effects/fixed-head-on.jpg) |

![Fixed head, without (left) and with (right)](media/effects/fixed-head-compare.jpg)

**Parameters**

No parameters.

## Presets

| Preset | Look |
| --- | --- |
| Phosphor look — Amber points, warm glints, and a softly lit riverbed. | ![Phosphor look](media/effects/preset-phosphor.jpg) |
| Minimal — Points only: every optional effect off. | ![Minimal](media/effects/preset-minimal.jpg) |
| Low power — Only low-cost effects at reduced density; pins quality to low. | ![Low power](media/effects/preset-low-power.jpg) |
| Cinematic — Soft depth of field, water reflections, and dim ground haze. | ![Cinematic](media/effects/preset-cinematic.jpg) |
