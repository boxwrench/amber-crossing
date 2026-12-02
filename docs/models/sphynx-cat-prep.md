# Sphynx cat model preparation

Source: `/home/boxwrench/amber-fox-worktrees/incoming/sphynx/source/Sphinx_Cat_Animated_v9.glb`
Output: `public/models/sphynx-cat.glb`

## Before

| | |
| --- | --- |
| File size | 29,997,956 bytes (28.6 MiB) |
| Meshes | 1 mesh, 6 primitives, 43,310 triangles, 33,525 vertices |
| Skin | 1 skin, 107 joints |
| Clips | 12 (Cat_Idle, Cat_Walk, Cat_Trot, Cat_Gallop_Run, Cat_Climb_Tree, Cat_Swim, Cat_Leap_Jump, Cat_Stalk_Hunt, Cat_Hiss_Defensive, Cat_Pounce_Attack, Cat_Lick_Paw, Cat_Bite_Attack) |
| Textures | 8 embedded: 8192x8192 JPEG base colour (8.88 MB), 4096x4096 JPEG normal (3.41 MB), 4096x4096 PNG metallic-roughness (6.56 MB), 1254x1254 PNG eye (2.86 MB), 1024x1024 PNG tongue normal/base (0.78 + 0.26 MB), 1024x1024 PNG mouth (0.31 MB), 64x256 PNG teeth |

Inspect command:

```sh
npx --yes @gltf-transform/cli@4.5.1 inspect \
  /home/boxwrench/amber-fox-worktrees/incoming/sphynx/source/Sphinx_Cat_Animated_v9.glb \
  --format csv
```

## After

| | |
| --- | --- |
| File size | 968,344 bytes (0.92 MiB) |
| Meshes | 1 mesh, 6 primitives, 43,310 triangles, 33,525 vertices |
| Skin | 1 skin, 107 joints |
| Clips | 4 (Cat_Idle, Cat_Walk, Cat_Trot, Cat_Gallop_Run) |
| Textures | 1 embedded 512x512 JPEG base colour (117,023 bytes) |
| Extensions | `EXT_meshopt_compression`, `KHR_mesh_quantization` (both required) |

The geometry, skin and the four kept clips are unchanged apart from meshopt
compression. The 512 px base colour is kept because the point shader samples
it for markings; every other texture was removed. The eight unused clips were
removed. The six primitives were left separate: joining them was not needed to
hit the size target and would risk the skinning setup.

## Commands

The clip filter is not a CLI command, so a short `@gltf-transform/core` script
was used once (`/tmp/opencode/gltf-prep/filter.mjs`):

```js
import { NodeIO } from '@gltf-transform/core';

const [input, output] = process.argv.slice(2);
const doc = await new NodeIO().read(input);
const root = doc.getRoot();

const KEEP = new Set(['Cat_Idle', 'Cat_Walk', 'Cat_Trot', 'Cat_Gallop_Run']);
for (const anim of [...root.listAnimations()]) {
  if (!KEEP.has(anim.getName())) anim.dispose();
}

for (const mat of root.listMaterials()) {
  if (mat.getName() !== 'Sphinx_Cat_material') mat.setBaseColorTexture(null);
  mat.setNormalTexture(null);
  mat.setMetallicRoughnessTexture(null);
  mat.setEmissiveTexture(null);
  mat.setOcclusionTexture(null);
}

await new NodeIO().write(output, doc);
```

Then the CLI steps:

```sh
SRC=/home/boxwrench/amber-fox-worktrees/incoming/sphynx/source/Sphinx_Cat_Animated_v9.glb
D=/tmp/opencode/gltf-prep
CLI="npx --yes @gltf-transform/cli@4.5.1"

node $D/filter.mjs "$SRC" $D/cat-filtered.glb
# 29,574,148 bytes: clips dropped, texture references dropped

$CLI prune $D/cat-filtered.glb $D/cat-pruned.glb
# 12,058,904 bytes: unused textures and accessors removed

$CLI resize $D/cat-pruned.glb $D/cat-resized.glb --width 512 --height 512
# 3,300,048 bytes: base colour resized to 512x512

$CLI meshopt $D/cat-resized.glb public/models/sphynx-cat.glb --level high
# 968,344 bytes: meshopt + KHR mesh quantization

$CLI validate public/models/sphynx-cat.glb
```

## Loader

The output requires a meshopt decoder. `src/scene/animal.js` now imports
`MeshoptDecoder` from `three/addons/libs/meshopt_decoder.module.js` and calls
`loader.setMeshoptDecoder(MeshoptDecoder)` before loading. The decoder ships
with the `three` package, so the build stays offline.

## Notes

- 107 bones is over the ~64-bone guidance in `docs/components.md`. The shader
  uploads `uniform mat4 uBones[107]` (428 vec4 uniforms); this is fine on
  desktop GL but is the main portability risk.
- The manifest calibration is derived from the source: scale 3.9 matches the
  wolf's world length, `contactPhases` come from the Cat_Walk foot-tip curves,
  and `eyeOffsets` are the head-local eye bone positions.
