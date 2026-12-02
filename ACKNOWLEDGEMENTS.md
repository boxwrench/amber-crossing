# Acknowledgements

Amber Crossing exists because of other people's work. Thank you to all of them.

## Inspiration

- **Phosphor** by Mohamed, <https://phosphor.zavrenn.workers.dev/>. The glowing
  point-cloud cat in a point-cloud world is the look this project studies and
  re-creates in its own code. Our shaders are our own implementations of the
  techniques; none of Phosphor's source is copied. Notes are in
  [docs/phosphor-comparison.md](docs/phosphor-comparison.md).

## Models

Each bundled model keeps its original license. Credit files sit next to the
files in `public/models/`.

| Model | Author | License | Notes |
| --- | --- | --- | --- |
| [Cat Walk](https://sketchfab.com/3d-models/cat-walk-915680200c064815bba75e008ba9efb5) | LostBoyz2078 | CC BY-NC 4.0 | **Non-commercial only.** Bundled unchanged. This is the same file the Phosphor demo uses; we downloaded it from its original Sketchfab page. |
| [Sphynx Cat, Rigged & Animated](https://sketchfab.com/3d-models/none-0b86bde7a8b64fd7a459035b339a790f) | Animal Animator, <https://animalanimator.com> | CC BY 4.0 | Re-compressed, textures and unused clips removed. Author's article: <https://animalanimator.com/the-ultimate-sphinx-cat-reference-for-animal-animators/> |
| [Fox](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) | PixelMannen (base model), tomkranis (rig and animation) | CC0 1.0 and CC BY 4.0 | Khronos glTF Sample Assets. Bundled credits: [fox-credits.txt](public/models/fox-credits.txt) |
| [Gray Wolf](https://vinish.dev/free-3d-models/wolves-and-foxes#gray-wolf) | vinish.dev | CC BY 4.0 | Bundled unchanged. |

## A note on commercial use

The project's own code is MIT licensed. The **Cat Walk** model is licensed
CC BY-NC 4.0, so the demo as built, with that model bundled, is for
non-commercial use. If you reuse the code commercially, remove or replace that
model.
