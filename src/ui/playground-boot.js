// Wires the playground into the real demo page. Kept separate from main.js so
// the scene code does not depend on UI modules.

import { registry as defaultRegistry } from './registry-source.js';
import { presets as builtinPresets } from './presets.js';
import { createPlayground, wirePanelToggle } from './playground.js';
import { replaceHash, wireShareButtons } from './share.js';

export function bootPlayground({
  registry = defaultRegistry,
  presets = builtinPresets,
  initial = null,
  onChange,
} = {}) {
  const flagInputs = {};
  for (const input of document.querySelectorAll('[data-flag]')) {
    const key = input.dataset.flag;
    if (key) flagInputs[key] = input;
  }

  const syncFlags = (state) => {
    for (const [key, input] of Object.entries(flagInputs)) {
      if (state.flags && typeof state.flags[key] === 'boolean') input.checked = state.flags[key];
    }
  };

  const playground = createPlayground({
    registry,
    presets,
    initial,
    onChange: (state) => {
      syncFlags(state);
      replaceHash(state, registry);
      onChange?.(state);
    },
  });

  for (const [key, input] of Object.entries(flagInputs)) {
    input.addEventListener('change', () => playground.setFlag(key, input.checked));
  }
  syncFlags(playground.getState());

  wireShareButtons({ registry, getState: playground.getState });
  replaceHash(playground.getState(), registry);

  const panel = document.getElementById('scene-panel');
  const toggle = document.getElementById('sheet-toggle');
  const details = document.getElementById('settings');
  if (panel && typeof matchMedia === 'function' && matchMedia('(max-width: 680px)').matches) {
    panel.classList.add('closed');
  }
  wirePanelToggle({ toggle, panel, details });

  return { playground };
}
