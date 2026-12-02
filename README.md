# Amber Crossing

A real-time Three.js demo of a fox and a gray wolf made of light. Pick a model, orbit the scene, and tune the spark trail and ghost light while the animal walks. The project is also a reference asset repo: each effect is designed to be browsable in the hosted playground, tuned in the browser, and copied into another Three.js project.

[**Open the interactive demo**](https://boxwrench.github.io/amber-crossing/)

[![A gray wolf made of amber points walks across a dark stone floor](docs/media/amber-crossing.jpg)](https://boxwrench.github.io/amber-crossing/)

## Run locally

Use Node.js 22.12+ or Node.js 20.19+ on the 20.x release line. The demo runs in a browser with WebGL 2.

```sh
git clone https://github.com/boxwrench/amber-crossing.git
cd amber-crossing
npm ci
npm run dev
```

Open the local URL Vite prints. Run `npm run build` to generate the static site in `dist/`. Run `npm run preview` to check that build locally. Run `node scripts/ui-check.mjs` for the plain-node checks of share serialisation and preset merging.

To inspect the effect panel without the 3D scene, open `/src/ui/playground-demo.html` through the dev server. It renders the playground against a stub registry and dumps the current state as JSON.

## Try an effect in your own project

Effects live in `src/effects/<id>/` and export the `meta`/`create` pair described in [CONTRIBUTING.md](CONTRIBUTING.md). Until a folder has been extracted, it is marked “coming soon” in the gallery below. Once it exists, copy the whole folder and import it:

```sh
cp -r src/effects/fireflies path/to/your-project/vendor/fireflies
```

```js
import { meta, create } from './vendor/fireflies/index.js';

const effect = create({
  scene,
  camera,
  renderer,
  params: { count: meta.params[0].default },
});

renderer.setAnimationLoop((now) => {
  effect.update(now / 1000);
});

// When you are done with it:
effect.dispose();
```

Keep the folder’s own license and attribution files beside it. If an effect declares `requires`, enable the required effect first; the playground does this automatically.

## Effect gallery

Planned effects are tracked in [docs/phosphor-tasks.md](docs/phosphor-tasks.md). Folders are not extracted yet; every row below is **coming soon**.

| Effect | Cost | One line | Folder |
| --- | --- | --- | --- |
| Grade | low | Chromatic aberration, vignette, black point and animated grain. | `src/effects/grade/` (coming soon) |
| Occluder mesh | low | Black skinned shell so far-side points stop showing through. | `src/effects/occluder/` (coming soon) |
| Depth of field | high | Per-point circle of confusion focused on the head. | `src/effects/depth-of-field/` (coming soon) |
| Eyes | low | Two bright, slightly blurred points where the eyes are. | `src/effects/eyes/` (coming soon) |
| Palette | low | Base, hot and accent colours that sparks cool through. | `src/effects/palette/` (coming soon) |
| Dot floor | medium | Jittered-lattice dots at two scales, with blur and paw prints. | `src/effects/dot-floor/` (coming soon) |
| Fireflies | low | Slow drifting accent points that share the depth-of-field helper. | `src/effects/fireflies/` (coming soon) |
| Grass | medium | Instanced point strands near the animal, swaying in two sines. | `src/effects/grass/` (coming soon) |
| Animal as light | medium | Floor and grass brighten with distance to the animal. | `src/effects/animal-light/` (coming soon) |
| Head look | low | Head bone turns toward the camera, with a fixed-head toggle. | `src/effects/head-look/` (coming soon) |
| Mist pass | medium | Half-resolution haze and a faint halo around the animal. | `src/effects/mist/` (coming soon) |
| Water and reflection | high | Stream band reflection, glints and ripples. | `src/effects/water/` (coming soon) |
| Trees and canopy | high | Point-strand trunks and leaf clusters, thinned with distance. | `src/effects/trees/` (coming soon) |

The bundled playground currently runs against a six-effect stub registry in `src/ui/registry-stub.js`; swapping `src/ui/registry-source.js` to `../effects/index.js` is the only wiring change needed once the real folders land.

## Controls

| Control | What it does |
| --- | --- |
| **Model** | Switch between the original low-poly fox and the more detailed gray wolf. |
| **Spark trail** | Change how many pinpoints peel off from the tail and flank. At zero the trail is off. |
| **Ghost light** | Reveal faint points from the far side of the animal. At zero the effect is off. |
| **Point count**, **Point size**, **Brightness**, **Bloom**, **Pulse amount**, **Hue** | Tune the point rendering and glow. |
| **Walk speed**, **Footfall effects** | Change the gait speed and toggle the paw prints and ripples. |
| **Show source mesh** | Inspect the rigged model and walk cycle. |
| **Presets** | Apply the Phosphor look, Minimal, Low power or Cinematic, or Reset to defaults. |
| **Effect switches** | Turn each effect on or off; enabling an effect enables what it requires, and disabling one turns off dependents. |
| **Copy link** / **Copy config (JSON)** | Share the current settings as a compact URL hash or as JSON. |

Drag to orbit and scroll or pinch to zoom. Use **Pause** to compare settings on the same frame, **Replay** to restart the walk, or **Reset** to restore the defaults and camera. On narrow screens the panel becomes a bottom sheet with an **Effects** toggle; every control is keyboard reachable with visible focus, and motion respects `prefers-reduced-motion`.

## Performance notes

See [docs/performance.md](docs/performance.md) for the full budgets and measurement notes. In short: the app caps device pixel ratio at 1.65, every effect declares a `low`/`medium`/`high` cost, and a parameter value of zero always means the effect is off. The Low power preset keeps only low-cost effects and lowers density parameters. New effects must fit the same rules; see [CONTRIBUTING.md](CONTRIBUTING.md).

## Project layout

```text
src/
  main.js              Scene setup, camera, model switching, and playback
  scene/
    animal.js          GLB loading, skinning data, and each model's gait
    point-shader.js    Glowing points and the ghost-light pass
    spark-trail.js     World-space pinpoints and density
    floor.js           Stone shader, paw prints, and ripples
  ui/
    registry-source.js Single import that selects the effect registry
    registry-stub.js   Placeholder effects until src/effects exists
    playground.js      Data-driven effect panel
    presets.js         Preset data and pure state helpers
    share.js           URL-hash serialisation and copy buttons
    controls.js        Slider ranges and defaults
    style.css          Demo layout and controls
  effects/             One folder per shareable effect (planned)
public/models/         GLB models and their attribution files
docs/media/            README artwork
scripts/ui-check.mjs   Plain-node share/preset checks
.github/workflows/     Build and GitHub Pages deployment
```

The point shader samples the model’s surface and uses its bone transforms to move those points with the walk cycle. Each model’s stride length and four touchdown phases are set in `src/scene/animal.js`. The floor shader receives each touchdown position and draws the matching print and ripple.

GitHub Actions builds and publishes `dist/` to GitHub Pages on pushes to `main`. To deploy a fork the same way, select **GitHub Actions** as the publishing source under **Settings → Pages**, then run the **Publish demo to GitHub Pages** workflow.

## Contribute an effect

See [CONTRIBUTING.md](CONTRIBUTING.md) for the folder template, the `meta` contract, the performance budget rules, how to add a preset, and how to submit.

## License and model credits

The project code is MIT licensed. The bundled GLB files carry their original licenses. [MIT license](LICENSE)

- **Fox** from Khronos glTF Sample Assets. **PixelMannen** made the base model under CC0 1.0. **tomkranis** made the rig and animation, and **AsoboStudio** and **scurest** converted the model to glTF, under CC BY 4.0. [Upstream credits](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) · [Bundled credits](public/models/fox-credits.txt)
- **Gray Wolf** by **vinish.dev**, under CC BY 4.0. [Upstream credits](https://vinish.dev/free-3d-models/wolves-and-foxes#gray-wolf) · [Bundled credits](public/models/gray-wolf-credits.txt)

Both GLB files are bundled unchanged. The application adds a point rendering and a moving root at runtime and hides the wolf’s eyeball meshes.

Inspired by Mohamed’s browser experiment. [Phosphor](https://phosphor.zavrenn.workers.dev/)
