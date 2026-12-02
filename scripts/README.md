# Scripts

Utility scripts for the Amber Crossing demo. All paths are relative to the repo root.

## `prepare-model.mjs`

Brings a raw GLB into the component budget (under 30,000 triangles and under 1,000,000 bytes).

```bash
node scripts/prepare-model.mjs --in raw.glb --out public/models/<id>.glb \
  [--tris 30000] [--textures 1024] [--dry-run]
```

Needs:
- Node only for `--dry-run` and budget checks.
- The first non-dry run downloads `@gltf-transform/cli` through `npx --yes`, so it needs network access.

## `ui-check.mjs`

Plain-node checks for the share encoding, presets, effect registry and scene settings. No browser and no extra dependencies.

```bash
node scripts/ui-check.mjs
```

`npm run check` runs `npm run build` first and then this script. This is what CI runs.

## `smoke.mjs`

End-to-end browser check against the built site.

```bash
npm run smoke
```

What it does:
1. Runs `npm run build`.
2. Starts `vite preview` on port 4321 (strict) and stops it when finished.
3. Launches headless Firefox and checks: page loads with no console errors or page errors; exactly one canvas with real pixel variance (not a uniform colour); `?stats=1` reports fps above 8; every preset button applies and changes the URL hash; the Copy link URL reloads to the same state; every model in the picker loads; `?quality=low` pins the low tier; `?bench=1` sets `window.__bench` within 30 s.
4. Prints a PASS/FAIL table and exits nonzero on any failure.

Needs:
- Playwright installed somewhere importable. It is not a dependency of this repo. By default the script looks at `PLAYWRIGHT_NODE_MODULES` and then a sibling install at `/home/boxwrench/river-pulse-ui`; override with `PLAYWRIGHT_NODE_MODULES=/path/to/project npm run smoke`. If Playwright cannot be loaded, the script prints how to enable it and exits 0 with `SKIPPED`.
- The Firefox browser binary (`npx playwright install firefox`).
- Port 4321 free.

Known limits:
- Software WebGL is slow, so the fps floor is deliberately low (8 fps) and the viewport is small (960x640).
- Clipboard access may be blocked in headless Firefox; the share check falls back to the page URL.
- CI does not run this script (no reliable GPU/WebGL on runners). Run it locally before pushing.

## `_ref/ffshot.mjs`

Reference helper, not part of the checks. Screenshots a URL with headless Firefox.

```bash
node scripts/_ref/ffshot.mjs <url> <out.png> [waitMs]
```

It loads Playwright from `/home/boxwrench/river-pulse-ui/node_modules` and prints WebGL/canvas/status info plus console errors and warnings.
