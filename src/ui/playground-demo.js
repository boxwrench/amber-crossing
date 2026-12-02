// Standalone harness: runs the playground against the stub registry without
// the 3D scene. Open /src/ui/playground-demo.html under `npm run dev`.

import { registry } from './registry-source.js';
import { presets } from './presets.js';
import { createPlayground, wirePanelToggle } from './playground.js';
import { readStateFromLocation, replaceHash, wireShareButtons } from './share.js';

const dump = document.getElementById('state-dump');

const playground = createPlayground({
  registry,
  presets,
  onChange: (state) => {
    if (dump) dump.textContent = JSON.stringify(state, null, 2);
    replaceHash(state, registry);
  },
});

const restored = readStateFromLocation(registry);
if (restored) playground.setState(restored);

wireShareButtons({ registry, getState: playground.getState });
replaceHash(playground.getState(), registry);

const panel = document.getElementById('scene-panel');
const toggle = document.getElementById('sheet-toggle');
const details = document.getElementById('settings');
if (panel && typeof matchMedia === 'function' && matchMedia('(max-width: 680px)').matches) {
  panel.classList.add('closed');
}
wirePanelToggle({ toggle, panel, details });

if (dump) dump.textContent = JSON.stringify(playground.getState(), null, 2);
