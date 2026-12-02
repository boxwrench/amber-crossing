// Wires the playground into the real demo page. Kept separate from main.js so
// the scene code does not depend on UI modules.

import { registry } from './registry-source.js';
import { presets } from './presets.js';
import { createPlayground, wirePanelToggle } from './playground.js';
import { readStateFromLocation, replaceHash, wireShareButtons } from './share.js';

const playground = createPlayground({
  registry,
  presets,
  onChange: (state) => {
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
