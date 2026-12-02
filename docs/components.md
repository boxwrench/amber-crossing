# Components

A component is the 3D model that the point shader turns into glowing points. The floor,
spark trail, bloom and controls are scene code, not components. One component is one
GLB file (or one procedural generator) plus a credits file and an entry in
[`public/models/manifest.json`](../public/models/manifest.json).

This document is the spec. It describes what the playground should accept, what it should
reject, and what the prep script checks.

## Types

| kind | What it is | Supported today | Notes |
| --- | --- | --- | --- |
| `skinned-animated` | GLB with a skin (skeleton) and at least one animation clip. | Yes | The only type the current loader handles. Needed for the walk cycle, footfalls and head-look. |
| `static` | GLB mesh with no skin and no animation. | No (loader work required) | Point rendering, spark trail and ghost light would work once the loader accepts non-skinned meshes. |
| `procedural` | Generated at runtime, no file. | No (loader work required) | Same effect support as `static` once a generator is wired up. |
| `morph-target-animated` | GLB with morph targets. | **No. Do not add.** | The point shader skins points with bone matrices only (`src/scene/point-shader.js`). Morph targets are ignored, so the points would not follow the morph. Supporting this needs shader work. |

Only `skinned-animated` works in the demo as of this writing. `static` and `procedural`
are spec types for the playground; they depend on loader changes that do not exist yet.

## Requirements and conventions

- **Format.** glTF 2.0 binary GLB, self-contained: embedded buffer and embedded textures.
  No external `.bin`, `.jpg` or `.png` references.
- **License.** The model must be licensed for bundling and redistribution in this repo.
  Add `public/models/<id>-credits.txt` with the source URL, author and license. A model
  without a credits file does not ship.
- **Units.** Metres. glTF is defined in metres. If the source is in centimetres or inches,
  bake the conversion into the file, or record the uniform runtime scale in the manifest.
- **Axes.** +Y up. The animal faces +Z.
- **Origin.** Ground contact at `y = 0`, centred in X/Z under the body. Move the node or
  bake the offset before export.
- **Scale.** Record the uniform runtime scale in the manifest. Author at real size
  (scale 1.0) when possible. The bundled models are legacy exceptions: fox `0.027`,
  wolf `2.45`, cat `3.9`.
- **Triangle budget.** Under ~30,000 triangles and under ~1 MB per component, counting
  every primitive. The bundled wolf is over both (91,359 triangles, 4.03 MB); the cat is
  over the triangle budget (43,310) but under the size budget (0.92 MB). Both are known
  exceptions and should not be used as a template.
- **Skin.** One skin, one skeleton. Multiple skinned primitives sharing that skin are
  fine (the wolf has 7 primitives and 1 skin).
- **Bones.** Keep under ~64. The shader builds `uniform mat4 uBones[N]`; past ~64 the
  uniform array may exceed what some GL implementations guarantee. Current models: fox
  24, wolf 31, cat 107 (over the guidance; see
  [`docs/models/sphynx-cat-prep.md`](models/sphynx-cat-prep.md)).
- **Weights.** `JOINTS_0` and `WEIGHTS_0` as VEC4. The shader uses all four joints.
- **Clip.** One clip named `Walk` that loops cleanly: first and last pose match, feet do
  not slide. The loader reads the clip name from the manifest `clip` field and looks for
  that exact name; it does not guess. Extra clips are allowed.
- **Eyes.** Optional. If the model has `eye.L`/`eye.R` bones, the loader places the
  glints and the occluder cut-outs at their bind-pose positions. Otherwise it falls back
  to `calibration.eyeOffsets`, two `[x, y, z]` head-local positions, and omits the
  glints when neither is available. If the model has separate eye geometry, list the
  material names in the manifest `eyes.materials` hint; the loader hides those meshes.
  The wolf has an `Eye_Amber` material (hidden at runtime); the fox has no separate eye
  mesh but does have glint offsets. The cat has `eye.L`/`eye.R` bones plus hidden
  `Eye_Sclera_Iris_GLB` and `Eye_Cornea_GLB` meshes.
- **Textures.** Embedded and small. The point shader reads only the base colour texture
  and `COLOR_0` vertex markings. Normal maps and other maps are dead weight here.
- **Names.** Keep node, mesh and material names stable and unique. The loader keys
  `eyes.materials` and `calibration.pointParts` off material names.

## Which effects need which type

Effect IDs are the task numbers in [`docs/phosphor-tasks.md`](phosphor-tasks.md).

| ID | Effect | Component type | Why |
| --- | --- | --- | --- |
| 0 | Repro hooks | any | URL params only. |
| 1 | Grade pass | any | Post-process on the rendered frame. |
| 2 | Occluder mesh | any mesh | Draws the source mesh black. Works for a static mesh once the loader supports it. |
| 3 | Per-point depth of field | any | Point shader. |
| 4 | Eyes | `skinned-animated` preferred | Needs eye mesh or eye bone positions. Static is possible with eye vertices. |
| 5 | Palette | any | Point shader colours. |
| 6 | Camera | any | Scene camera. |
| 7 | Dot floor | any | Floor is scene geometry. |
| 8 | Fireflies | any | Scene points. |
| 9 | Grass | any | Scene points. |
| 10 | Animal as light | any | Distance falloff from the animal. |
| 11 | Head-look | `skinned-animated` | Needs a head bone to rotate. |
| 12 | Mist pass | any | Full-screen pass. |
| 13 | Water and reflection | any | Scene pass. |
| 14 | Trees and canopy | procedural or none | Scene geometry, not a component. |

Most effects are component-agnostic. The gait-dependent effects (walk, footfalls,
head-look) are the reason a component is `skinned-animated`.

## Validation checklist

The playground runs these checks when a manifest entry is selected. A failed check shows
the message and disables only the effects that need the missing feature; it does not block
loading the model outright. The current loader is stricter: an unreadable manifest, an
invalid entry, an unreadable GLB or a missing named clip throws and prevents the switch,
while an `eyes` hint that names no material is a warning.

| Check | Message on failure |
| --- | --- |
| File is a valid glTF 2.0 GLB | `Could not load <id>: not a valid glTF 2.0 GLB.` |
| All resources embedded | `Missing external resource <name>. Bundle it into the GLB.` |
| Manifest `kind` matches the file | `Manifest says <kind> but this file is <actual>.` |
| `skinned-animated` has a skin | `No skeleton, so footfall effects are off.` |
| `Walk` clip present | `No Walk clip, so the animal stands still.` |
| `Walk` clip loops cleanly | `Walk clip does not loop cleanly; expect a visible snap.` |
| Under triangle budget | `Over triangle budget: <n> > 30,000. Run scripts/prepare-model.mjs --tris 30000.` |
| Under size budget | `Over size budget: <n> bytes > 1,000,000. Compress textures or simplify.` |
| Bone count under ~64 | `<n> bones exceeds the ~64 bone guidance; the shader may fail on some GPUs.` |
| Single skin | `Multiple skins found; join them into one skin.` |
| Credits file exists | `No credits file at public/models/<id>-credits.txt; add one before bundling.` |
| `eyes` hint resolves | `Eyes hint names a missing material or node; eye glints are off.` |
| Y up, facing +Z | `Model is not Y-up and facing +Z; rotate it before export.` |
| Origin at ground contact | `Origin is not at ground contact; move the model so y=0 is the lowest point.` |

## Gait metadata

`src/scene/animal.js` reads the walk clip name, scale and per-model calibration from
[`public/models/manifest.json`](../public/models/manifest.json), so adding a supported
model means adding a manifest entry rather than editing the loader:

- `file` — GLB file name under `public/models/`.
- `scale` — uniform runtime scale; must be positive.
- `clip` — animation clip to loop (normally `Walk`).
- `eyes.materials` — material names whose skinned meshes are hidden (the wolf's
  `Eye_Amber`).
- `calibration.strideLength` — forward distance travelled in one walk cycle, in local
  units.
- `calibration.pawHeight` — vertices below this Y are paw vertices.
- `calibration.contactPhases` — four phases (one per paw quadrant) that trigger a
  footfall stamp.
- `calibration.tailZ`, `flankZ`, `flankHeight`, `flankWidth` — spark trail emitter
  regions.
- `calibration.pointParts` — optional per-material point fractions; omit for all points.
- `calibration.eyeOffsets` — optional two head-local eye positions for glints, used
  when the model has no `eye.L`/`eye.R` bones.
- `selectors` — optional alternate ids for URLs and the model picker. `gray-wolf` uses
  `wolf`, which keeps the existing `?model=wolf` link. The picker values are `cat`,
  `fox` and `wolf`; the sphynx cat (`sphynx-cat`) is the default model and first entry.

`pose()` sets `root.position.z = walkTime * strideLength * scale / duration`. Paw
vertices are selected by `y < pawHeight` and by the sign of X/Z. When a paw's phase
crosses a cycle boundary, the floor receives a stamp at the paw's average world
position. Stride and phases are hand-tuned per model.

The loader fails with a message when a selector is unknown or ambiguous, the manifest is
unreadable, a required field is missing or invalid, the GLB cannot be read, or the named
clip is absent. It does not discover gaits automatically, and it loads only
`skinned-animated` entries; `static`, `procedural` and `morph-target-animated` remain
unsupported. `listModels()` and `resolveModel()` are exported for a future model picker.

## Proposal: detect stride and touchdown from the clip

**Proposed, not implemented.** No code reads these values yet.

1. **Stride.** Sample the clip's root or hips translation over one loop. The distance
   travelled in the forward axis over one cycle is the stride. If the clip has no root
   motion, measure a front paw bone's forward travel between consecutive touchdowns.
2. **Touchdown phases.** For each paw, sample the lowest vertex (or paw bone tip) height
   over the clip. A touchdown is a local minimum in height that coincides with low forward
   velocity. Record `phase = t_min / duration` for each of the four paws.
3. **Sanity check.** For a quadruped walk the four phases should be roughly evenly spaced.
   If they are not, fall back to the manifest values and warn.
4. **Overrides.** Keep `strideLength` and `contactPhases` in the manifest as optional
   overrides. Auto-detection fills them when absent.

This would remove the per-model hand tuning and make new components cheaper to add.

## Adding a component

See [`docs/sources.md`](sources.md) for where to find models and the steps to prepare,
credit, manifest and test a new component.
