# Amber Crossing

A real-time Three.js demo of a fox and a gray wolf made of light. Pick a model, orbit the scene, and tune the points, depth of field, grass, fireflies, and film grade while the animal walks.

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

| Control | What it does |
| --- | --- |
| **Model** | Switch between the original low-poly fox and the more detailed gray wolf. |
| **Point count**, **Point size**, **Brightness**, **Bloom**, **Pulse amount**, **Hue** | Tune the point rendering and glow. |
| **Aperture** | Blur points away from the focus distance. At zero depth of field is off. |
| **Grade** | Chromatic aberration, vignette, black point, and grain. At zero the grade is off. |
| **Spark trail** | Change how many pinpoints peel off from the tail and flank. At zero the trail is off. |
| **Ghost light** | Reveal faint points from the far side of the animal. At zero the effect is off. |
| **Eyes** | Bright eye glints cut out of the occluder. At zero the eyes are off. |
| **Fireflies** | Slow drifting accent points around the animal. At zero they are off. |
| **Grass** | Instanced point strands that sway around the animal. At zero the grass is off. |
| **Animal light** | Brighten the ground and grass near the animal. At zero the effect is off. |
| **Accent** | How often points pick the accent colour. At zero every point uses the base hue. |
| **Walk speed**, **Footfall effects** | Change the gait speed and toggle the paw prints and ripples. |
| **Show source mesh** | Inspect the rigged model and walk cycle. |
| **Fixed head** | Stop the head from turning toward the camera. |

Drag to orbit and scroll or pinch to zoom. Use **Pause** to compare settings on the same frame, **Replay** to restart the walk, **Close** for a low shot at the head, or **Reset** to restore the defaults and camera.

For reproducible screenshots, append `?yaw=&h=&d=&ty=&t=&pause=1&model=fox|wolf` to the URL to set the camera azimuth, height, distance, target height, walk time, paused state, and model.

## Project layout

```text
src/
  main.js              Scene setup, camera, model switching, and playback
  scene/
    animal.js          GLB loading, skinning data, gait, eye glints, and head-look
    point-shader.js    Glowing points and the ghost-light pass
    spark-trail.js     World-space pinpoints and density
    floor.js           Dot-lattice ground, paw prints, and ripples
    fireflies.js       Drifting accent points
    grass.js           Instanced swaying grass strands
    dof.js             Shared circle-of-confusion helper
    palette.js         Base, hot, and accent colours
    occluder.js        Skinned near-black occluder with a fresnel rim
    grade.js           Film grade pass
  ui/
    controls.js        Slider ranges and defaults
    style.css          Demo layout and controls
public/models/         GLB models and their attribution files
docs/media/            README artwork
.github/workflows/     Build and GitHub Pages deployment
```

The point shader samples the model’s surface and uses its bone transforms to move those points with the walk cycle. Each model’s stride length and four touchdown phases are set in `src/scene/animal.js`. The floor shader receives each touchdown position and draws the matching print and ripple. Every point material shares the depth-of-field helper in `src/scene/dof.js`, and the camera focus tracks the head.

GitHub Actions builds and publishes `dist/` to GitHub Pages on pushes to `main`. To deploy a fork the same way, select **GitHub Actions** as the publishing source under **Settings → Pages**, then run the **Publish demo to GitHub Pages** workflow.

## License and model credits

The project code is MIT licensed. The bundled GLB files carry their original licenses. [MIT license](LICENSE)

- **Fox** from Khronos glTF Sample Assets. **PixelMannen** made the base model under CC0 1.0. **tomkranis** made the rig and animation, and **AsoboStudio** and **scurest** converted the model to glTF, under CC BY 4.0. [Upstream credits](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) · [Bundled credits](public/models/fox-credits.txt)
- **Gray Wolf** by **vinish.dev**, under CC BY 4.0. [Upstream credits](https://vinish.dev/free-3d-models/wolves-and-foxes#gray-wolf) · [Bundled credits](public/models/gray-wolf-credits.txt)

Both GLB files are bundled unchanged. The application adds a point rendering and a moving root at runtime and hides the wolf’s eyeball meshes.

Inspired by Mohamed’s browser experiment. [Phosphor](https://phosphor.zavrenn.workers.dev/)
