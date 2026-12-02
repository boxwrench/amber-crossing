# Where to find components

All license lines below were checked on **2026-12-01** against the pages linked. Licenses
change, and most of these sites host many authors. **Verify the license on each model's own
page before you bundle it.** Save the page URL and the date you checked in the credits file.

As a rule: a model is only ready to bundle when its page says you may redistribute it, or
when the license is CC0. A model you may only *use* is not a component in this repo.
A non-commercial license (CC BY-NC) can be bundled, but set `nonCommercial: true` in the
manifest so the picker flags it and the credits file keeps the restriction visible. The
bundled **Cat Walk** by LostBoyz2078 is the current example; the sphynx cat, fox and wolf
are ordinary CC BY/CC0 components.

## Sources

### Khronos glTF Sample Assets

- URL: <https://github.com/KhronosGroup/glTF-Sample-Assets>
- What it offers: curated glTF 2.0 sample models, including rigged and animated ones
  (Fox, Cesium Man, BrainStem, and others). Each model directory has its own README.
- License: per model. Each model's README states its own license and credits; the list
  pages show a license summary. The repository itself is CC-BY-4.0. Verified 2026-12-01.
- Rigged/animated: common. This is the best starting point for a walkable animal.
- Note: read the model's README, not just the repository page.

### Quaternius

- URL: <https://quaternius.com/> (license: <https://quaternius.com/license.html>)
- What it offers: large low-poly asset packs, free for commercial use, no credit required.
- License: Quaternius Asset License (QAL) v1.0, last updated 2026-08-28. Verified
  2026-12-01. You may use and modify the assets in a product, but you may **not**
  redistribute the assets themselves as standalone files, even modified.
- Rigged/animated: mostly static packs; some animated character packs exist.
- Note: the redistribution restriction matters here. A Quaternius model can be used in
  the demo, but bundling the original file as a redistributable component is not allowed
  by the QAL. Ask first if you are unsure.

### Kenney

- URL: <https://kenney.nl/assets>
- What it offers: thousands of low-poly 2D and 3D assets, including animated character
  packs.
- License: CC0, shown on each asset page (checked on Animated Characters Protagonists,
  2026-12-01). Verified 2026-12-01.
- Rigged/animated: static kits dominate, but the Animated Characters series is rigged and
  animated and is CC0.
- Note: still check the license line on the specific pack page.

### Poly Pizza

- URL: <https://poly.pizza/> (terms: <https://poly.pizza/docs/tos>)
- What it offers: 10,700+ low-poly models, uploaded by users.
- License: each model carries the Creative Commons license chosen by its uploader. The
  ToS says you must follow the CC license that applies at download. Verified 2026-12-01.
- Rigged/animated: rare; the library is mostly static.
- Note: the license is per model. Check the model page and record which CC license it uses.

### Smithsonian Open Access 3D

- URL: <https://3d.si.edu/>
- What it offers: 3D scans of Smithsonian objects, downloadable as GLB.
- License: CC0 under Smithsonian Open Access. **Unverified: the page returned 403 to the
  fetch tool on 2026-12-01. Check <https://www.si.edu/openaccess> before bundling.**
- Rigged/animated: no, static scans.
- Note: verify the license statement on the site and record the date.

### Poly Haven

- URL: <https://polyhaven.com/> (license: <https://polyhaven.com/license>)
- What it offers: HDRIs, textures and 3D models.
- License: CC0. The license page explicitly allows redistribution. Verified 2026-12-01.
- Rigged/animated: no, static photoscanned and PBR models.
- Note: good for static set dressing, not for animals.

### Sketchfab

- URL: <https://sketchfab.com/> (free downloadable models:
  <https://sketchfab.com/features/free-3d-models>)
- What it offers: a large marketplace. Filter for downloadable models; free downloads are
  released under Creative Commons licenses chosen by the author.
- License: per model. Free downloadable models use CC licenses; purchased models use
  Sketchfab's standard or editorial license, which forbids redistributing the asset as a
  standalone file. Verified 2026-12-01.
- Rigged/animated: common; use the animated/rigged filters.
- Note: check the license badge on the model page. A CC-BY model is fine to bundle with
  credit; an editorial or purchased model is not.

### Mixamo

- URL: <https://www.mixamo.com/>
- What it offers: rigged characters and motion-captured animations.
- License: Adobe/Mixamo terms. **Unverified: the Adobe FAQ and Mixamo pages returned 403
  to the fetch tool on 2026-12-01. Check the current terms before use.** The known policy is
  that Mixamo content is free to use in projects but not redistributable as standalone
  files.
- Rigged/animated: yes, that is its purpose.
- Note: **bring-your-own only.** Do not commit Mixamo files to this repo. Use Mixamo to
  author or retarget a rig, then export a model you are allowed to redistribute.

### Generated-mesh services

- Examples: Meshy, Tripo, Rodin and similar text-to-3D or image-to-3D services.
- What they offer: generated meshes, sometimes with auto-rigging and animation.
- License: commercial, and it varies by service and plan. The grant usually covers use of
  the generated output, not redistribution of the service's own assets.
- Rigged/animated: some services offer auto-rigging; check the current plan.
- Note: read the service's current terms. If the terms do not clearly allow
  redistribution, treat the output as bring-your-own.

## Helper tools

- **glTF Validator** — <https://github.com/KhronosGroup/glTF-Validator> (online:
  <https://github.khronos.org/glTF-Validator/>). Validates a GLB against the glTF 2.0
  spec and reports asset stats.
- **Don McCurdy's glTF Viewer** — <https://gltf-viewer.donmccurdy.com/>. Drag-and-drop
  preview in the browser.
- **gltf.report** — <https://gltf.report/>. View, inspect, validate and compress a model
  in the browser; the Script tab runs glTF-Transform.
- **glTF-Transform** — <https://gltf-transform.dev/>. Node SDK and CLI for inspecting,
  simplifying, resizing, and compressing models. Used by `scripts/prepare-model.mjs`.
- **glTF-Pipeline** — <https://github.com/CesiumGS/gltf-pipeline>. Cesium's content
  pipeline for optimizing glTF assets (Draco and related steps).
- **askender/awesome-gltf** — <https://github.com/askender/awesome-gltf>. Curated list of
  glTF tools, viewers, loaders and sample assets.

## How to add a new component to this repo

1. **Prepare.** Run the prep script and fix every WARN:
   ```sh
   node scripts/prepare-model.mjs --in raw.glb --out public/models/<id>.glb \
     --tris 30000 --textures 1024
   ```
2. **Validate.** Run the glTF Validator and open the file in the glTF Viewer. Check Y up,
   facing +Z, origin at ground contact, one or more skins (the loader merges them, under
   ~64 bones total), and a `Walk` clip that loops cleanly. A clip whose final key is one
   frame short of looping is fixed at load time; note it in the manifest notes.
3. **Credit.** Copy [`docs/models/credits-template.txt`](models/credits-template.txt) to
   `public/models/<id>-credits.txt` and fill in every field. Include the source URL, the
   license and the date you checked it.
4. **Manifest.** Add an entry to [`public/models/manifest.json`](../public/models/manifest.json)
   with its `calibration` block: `strideLength`, `pawHeight`, four `contactPhases`, and the
   spark emitter `tailZ`/`flankZ`/`flankHeight`/`flankWidth`. `pointParts` and `eyeOffsets`
   are optional; `clip` may be empty when the file's clip is unnamed, and `nonCommercial`
   marks a CC BY-NC (or similarly restricted) model such as Cat Walk. Add `selectors` when
   the picker/URL id differs from the manifest `id`.
   Fill in only values you verified from the file or the source page; leave the rest null.
   Manifest order does not set the shipped model: the default is the fallback in
   `src/main.js`, `normalizeState()` in `src/ui/presets.js` and the diff default in
   `src/ui/share.js`, while the picker order lives in `index.html`.
5. **Test.** Run `npm run dev`, pick the new model, and check the walk cycle, footfall
   effects, spark trail, ghost light and "Show source mesh". Watch the console for
   warnings.
6. **Commit.** Add the GLB, the credits file and the manifest entry together.
