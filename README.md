# Amber Crossing

A real-time Three.js demo of two cats (a sphynx and the classic Cat Walk), a fox and a gray wolf made of light. Pick a model, orbit the scene, and tune the points, depth of field, grass, forest, fireflies, mist, water and film grade while the animal walks. Every effect control comes from the live effect registry, and the whole state can be shared as a link.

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

Open the local URL Vite prints. Run `npm run build` to generate the static site in `dist/`. Run `npm run preview` to check that build locally.

## Controls

The panel is generated from the effect registry in `src/effects/index.js`. Each effect has an on/off switch, a cost badge (**low**, **medium** or **high**) and a short description; choose **Details** for the longer explanation. Sliders are created from the registry too, so every effect exposes exactly the parameters the scene consumes. Turning an effect off zeroes its settings, so it adds no pass, draw or uniform work while disabled. If an effect needs another one, the panel switches the dependency on and says so in the status line.

| Control | What it does |
| --- | --- |
| **Model** | Switch between the sphynx cat (the default), the classic Cat Walk, the original low-poly fox and the more detailed gray wolf. Only the selected model's GLB is fetched, so the first load fetches the sphynx cat. Cat Walk is marked as a non-commercial model under the picker. |
| **Point surface** | Point count, point size, brightness and pulse. Always on. |
| **Palette** | The base hue shared by points, sparks, floor and grass. Always on. |
| **Depth of field** | Aperture, focused on the head. Also drives the spark trail, ghost light, eye glints and fireflies through the shared helper. |
| **Bloom** | Full-screen glow. At zero the pass is disabled. |
| **Film grade** | Chromatic aberration, vignette, black point and grain. At zero the pass is disabled. |
| **Spark trail**, **Ghost light**, **Eye glints**, **Accent palette** | Tail and flank sparks, far-side points, eye glints and accent-coloured highlights. |
| **Fireflies**, **Grass**, **Forest**, **Animal light** | Drifting points, swaying dotted blades, dotted trees with breathing leaf clusters, and the light pool under the animal. |
| **Mist / atmosphere**, **Water reflections** | Optional horizon haze and stream reflections. Off by default. |
| **Walk cycle** | Walk speed. Always on. |
| **Footfall effects** | Paw prints and ripples in the floor, mist and water. |
| **Fixed head** | Hold the head in the walk pose instead of turning toward the camera. |
| **Show source mesh** | Inspect the rigged model and walk cycle. |

Presets apply a whole state at once: **Phosphor look** (the shipped defaults), **Minimal** (points only), **Low power** (only low-cost effects at reduced density; pins the quality tier to low), **Cinematic** and **Reset**. **Copy link** copies a URL whose hash restores the exact state on reload, including the model, and **Copy config (JSON)** copies the state as JSON. Unknown ids and malformed hashes are ignored safely.

On screens under about 680 px the panel starts collapsed as a bottom sheet with an **Effects** tab, so it does not cover the animal. The **Quality** line in the panel shows the active adaptive tier and render scale; add `?stats=1` for the floating fps, millisecond and point-count readout.

Drag to orbit and scroll or pinch to zoom. Use **Pause** to compare settings on the same frame, **Replay** to restart the walk, **Close** for a low shot at the head, or **Reset** to restore the camera.

For reproducible screenshots, append `?yaw=&h=&d=&ty=&t=&pause=1&model=cat|fox|wolf|catwalk&quality=high` to the URL to set the camera azimuth, height, distance, target height, walk time, paused state, model and quality tier.

## Project layout

```text
src/
  main.js              Scene setup, camera, model switching, playback, and settings
  effects/index.js     Live effect registry: ids, costs, params and dependencies
  scene/
    animal.js          GLB loading, skinning data, gait, eye glints, and head-look
    point-shader.js    Glowing points and the ghost-light pass
    spark-trail.js     World-space pinpoints and density
    floor.js           Dot-lattice ground, paw prints, and ripples
    fireflies.js       Drifting accent points
    grass.js           Instanced swaying grass strands
    forest.js          Point-strand trees and leaf clusters
    atmosphere.js      Half-resolution horizon haze and ground pool
    water.js           Stream reflection band and footfall ripples
    dof.js             Shared circle-of-confusion helper
    palette.js         Base, hot, and accent colours
    occluder.js        Skinned near-black occluder with a fresnel rim
    grade.js           Film grade pass
  runtime/
    quality.js         Adaptive tier and render-scale controller
    stats.js           Optional floating stats strip
    bench.js           Deterministic orbit benchmark
    visibility.js      Tab-hidden pause and render-on-demand
  ui/
    playground.js      Registry-driven panel and dependency enforcement
    playground-boot.js Wires the playground into index.html
    presets.js         Preset data and state normalisation
    share.js           URL-hash encode/decode and copy buttons
    style.css          Demo layout and controls
public/models/         GLB models and their attribution files
docs/media/            README artwork
.github/workflows/     Build and GitHub Pages deployment
```

The point shader samples the model’s surface and uses its bone transforms to move those points with the walk cycle. Stride length and the four touchdown phases are measured from each walk clip where the rig has usable paw bones, and read from the manifest otherwise. The floor shader receives each touchdown position and draws the matching print and ripple. Every point material shares the depth-of-field helper in `src/scene/dof.js`, and the camera focus tracks the head.

Models exported with more than one skin (the classic Cat Walk has four) are merged into a single skeleton at load time and each primitive’s joint indices are remapped onto it, so one bone texture drives every primitive.

GitHub Actions builds and publishes `dist/` to GitHub Pages on pushes to `main`. To deploy a fork the same way, select **GitHub Actions** as the publishing source under **Settings → Pages**, then run the **Publish demo to GitHub Pages** workflow.

## License and model credits

The project code is MIT licensed. The bundled GLB files carry their original licenses. [MIT license](LICENSE) · [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md)

- **Cat (classic)** ("Cat Walk") by **LostBoyz2078**, under CC BY-NC 4.0 (**non-commercial only**). [Upstream credits](https://sketchfab.com/3d-models/cat-walk-915680200c064815bba75e008ba9efb5) · [Bundled credits](public/models/cat-walk-credits.txt)
- **Cat** ("Sphynx Cat - Rigged & Animated (10 Anims)") by **Animal Animator**, under CC BY 4.0. [Upstream credits](https://sketchfab.com/3d-models/none-0b86bde7a8b64fd7a459035b339a790f) · [Bundled credits](public/models/sphynx-cat-credits.txt)
- **Fox** from Khronos glTF Sample Assets. **PixelMannen** made the base model under CC0 1.0. **tomkranis** made the rig and animation, and **AsoboStudio** and **scurest** converted the model to glTF, under CC BY 4.0. [Upstream credits](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) · [Bundled credits](public/models/fox-credits.txt)
- **Gray Wolf** by **vinish.dev**, under CC BY 4.0. [Upstream credits](https://vinish.dev/free-3d-models/wolves-and-foxes#gray-wolf) · [Bundled credits](public/models/gray-wolf-credits.txt)

The fox, wolf and classic Cat Walk GLBs are bundled unchanged; the sphynx cat is re-compressed (meshopt + KHR mesh quantization, one 512 px texture, four clips). The application adds a point rendering and a moving root at runtime and hides each model’s separate eye meshes (`Eye_Amber` on the wolf, the sphynx cat’s sclera and cornea, the classic cat’s `pet_s_4cat_Blackeye_mat`). Because Cat Walk is CC BY-NC 4.0, the demo as built with that model bundled is for non-commercial use.

Inspired by Mohamed’s browser experiment. [Phosphor](https://phosphor.zavrenn.workers.dev/)
