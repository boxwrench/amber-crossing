# Checking a component

The inspector validates a candidate component (a GLB model) against the spec in
[`docs/components.md`](components.md). It parses the GLB container, the JSON chunk and the
accessor data directly, with no three.js dependency, so the same code runs in Node and in the
browser.

## Commands

```sh
node scripts/inspect-glb.mjs public/models/fox.glb
node scripts/inspect-glb.mjs public/models/fox.glb --json
node scripts/inspect-glb-check.mjs
```

- `scripts/inspect-glb.mjs` prints a readable report and the check list. It exits `1` when any
  check has status `fail`, otherwise `0`. `--json` prints the raw report object.
- `scripts/inspect-glb-check.mjs` runs the inspector over every `*.glb` under
  `public/models/`, asserts that each report parses and its totals are sane, cross-checks the
  numbers against `public/models/manifest.json` when an entry exists, and prints a summary
  table. It exits `1` on any assertion failure. If `public/models/cat-walk.glb` is present it
  also asserts the measured reference values (4 meshes, 3553/938/60/24 triangles, 4 skins
  with 47/23/10/12 joints, one 0.77 s clip with 16 translation and 36 rotation channels).

## Reading the report

| Field | What it tells you |
| --- | --- |
| `fileSize` | GLB size in bytes, for the size budget. |
| `generator` | `asset.generator`, useful when reporting a problem to the author. |
| `extensionsUsed` / `extensionsRequired` | Extensions the file declares. |
| `unsupportedExtensions` | Declared extensions with no decoder in `src/scene/animal.js` (`KHR_draco_mesh_compression`, `EXT_meshopt_compression`). The viewer configures no Draco or meshopt decoder. |
| `meshes[].primitives[]` | Per primitive: `triangles`, `mode`, `attributes`, `material`, `morphTargets`. |
| `totalTriangles` | Sum over every primitive, for the triangle budget. |
| `skins[]`, `maxJoints`, `totalJoints` | Skin count and joint counts. The bone guidance uses `maxJoints`. |
| `animations[]` | `name`, `duration`, `channels`, `paths` (translation/rotation/scale/weights counts), `missingScale`, `loop`, `loopMismatches`. |
| `nodes` | Node count plus name heuristics for eye, head, neck, tail and foot bones/meshes/materials. |
| `images`, `textureBytes` | Embedded image count and total texture bytes. |
| `bounds` | Union of every `POSITION` accessor `min`/`max`. Node transforms are ignored, so a rotated or offset node is not reflected here. |
| `axes` | `upAxis` (glTF is Y-up by specification), a flat-bounding-box warning, and a facing guess from eye or head node translations. |
| `origin` | `minY` and whether it is close enough to `y = 0` for ground contact. |
| `scaleHint` | Reminder to multiply the local bounding-box height by the manifest scale to get metres. |

## Checks

Statuses: `pass`, `warn`, `fail`, `info`. Only `fail` makes the CLI exit nonzero. `warn` means
the model loads but an effect is degraded; `info` is guidance.

| id | Failure means | Fix |
| --- | --- | --- |
| `glb` | Not a glTF 2.0 GLB, or the JSON chunk is missing. | Re-export as glTF 2.0 binary. |
| `embedded` | A buffer or image points at an external file. | Embed the resource in the GLB. |
| `extensions` | A required extension has no decoder, or an unsupported extension is used. | Export without Draco/meshopt, or add the decoder to the loader. |
| `skeleton` | No skin. | Add a skeleton, or treat the model as `static`. |
| `single-skin` | More than one skin. | Join the meshes into one skin. |
| `bones` | More than ~64 joints. | Simplify the rig; the shader's `uBones` array may fail on some GPUs. |
| `walk-clip` | No clip named exactly `Walk`. | Rename the clip or set the manifest `clip` field to the real name. |
| `walk-loop` | The first and last keyframes of the Walk clip differ, or the seam cannot be checked. | Re-export the loop so the first and last poses match; check for foot sliding. |
| `walk-scale` | The Walk clip has translation/rotation but no scale channels. | Usually fine; add scale keys if the clip animates scale. |
| `morph-targets` | Any primitive has morph targets. | Remove them. The point shader skins with bones only and ignores morphs. |
| `triangles` | Over 30,000 triangles. | `node scripts/prepare-model.mjs --in raw.glb --out public/models/<id>.glb --tris 30000`. |
| `size` | Over 1,000,000 bytes. | `node scripts/prepare-model.mjs ... --textures 1024`, or simplify geometry. |
| `textures` | Textures are over 500 KB, or there are none. | Resize/compress textures and drop normal and other maps the point shader never reads. |
| `eyes` | No eye bone, mesh or material name found. | Name the eye geometry/material with `eye`, or rely on manifest `eyeOffsets` for glints. |
| `axes` | The bounding box looks flat, or the model seems to face `-Z`. | Rotate the model in the source so it is Y-up and faces `+Z`; bake the rotation into the nodes. |
| `origin` | `minY` is not close to 0. | Move the model so ground contact is at `y = 0`; bake the offset. |
| `scale` | Info only: local bounding-box height and how to compare it with the manifest scale. | Set the manifest `scale` so the real size is in metres. |
| `credits` | Info only: the credits file is a repo concern, not a browser one. | Add `public/models/<id>-credits.txt` before bundling. |

## Fixing common failures

`scripts/prepare-model.mjs` is the main tool. It reads the budget from the input, optionally
simplifies to a triangle target, resizes textures, then writes a meshopt-compressed GLB and
re-checks the budget:

```sh
node scripts/prepare-model.mjs --in raw.glb --out public/models/<id>.glb --tris 30000 --textures 1024
node scripts/prepare-model.mjs --in raw.glb --out public/models/<id>.glb --tris 30000 --textures 1024 --dry-run
```

`--dry-run` prints the planned glTF Transform commands and the budget from the local file, and
works offline. The first real run fetches `@gltf-transform/cli` with `npx`, so it needs network
access.

Other fixes are export-side: embed textures, join skins, remove morph targets, rename or add the
`Walk` clip, match the loop's first and last pose, rotate to Y-up/`+Z`, and drop the model so its
lowest point is `y = 0`. After preparing, add the manifest entry and the credits file, then run
both inspector commands again.

## Browser reuse

The playground drag-and-drop check will import `src/lib/glb-inspect.js` and call
`inspectGlb(await file.arrayBuffer())`. The module has no Node-only imports and returns the same
report and checks shown above. The credits-file check is out of scope in the browser; the repo
check and `scripts/inspect-glb-check.mjs` cover it.
