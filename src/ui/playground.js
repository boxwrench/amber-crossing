// Builds the effect playground panel entirely from registry metas.
// No slider list is hand-written here: switches, badges, disclosures and
// sliders are all generated from each effect's `meta`.

import {
  presets as builtinPresets,
  resolvePreset,
  normalizeState,
  defaultFlags,
} from './presets.js';

function element(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function formatValue(spec, value) {
  if (typeof spec.format === 'function') return spec.format(value);
  const decimals = spec.step >= 1 ? 0 : 2;
  return value.toFixed(decimals);
}

function joinNames(names) {
  return names.join(', ');
}

export function createPlayground({
  registry = [],
  mount,
  presetMount,
  modelSelect,
  announce,
  presets = builtinPresets,
  initial = null,
  onChange = () => {},
} = {}) {
  if (!mount && typeof document !== 'undefined') mount = document.getElementById('playground');
  if (!presetMount && typeof document !== 'undefined') presetMount = document.getElementById('presets');
  if (!modelSelect && typeof document !== 'undefined') modelSelect = document.getElementById('model');
  if (!announce && typeof document !== 'undefined') announce = document.getElementById('ui-status');

  const byId = new Map(registry.map((entry) => [entry.meta.id, entry.meta]));
  const normalizedInitial = normalizeState(initial, registry);
  const state = {
    enabled: normalizedInitial.enabled,
    params: normalizedInitial.params,
    flags: normalizedInitial.flags,
    model: normalizedInitial.model,
    preset: normalizedInitial.preset,
  };
  if (modelSelect) {
    const hasOption = Array.from(modelSelect.options).some((option) => option.value === state.model);
    if (hasOption) modelSelect.value = state.model;
  }

  const refs = new Map();

  const announceText = (message) => {
    if (announce) announce.textContent = message;
  };

  const snapshot = () => {
    const params = {};
    for (const [id, values] of Object.entries(state.params)) params[id] = { ...values };
    return {
      enabled: { ...state.enabled },
      params,
      flags: { ...state.flags },
      model: state.model,
      preset: state.preset,
    };
  };

  const emit = () => onChange(snapshot());

  function buildParam(meta, spec, container) {
    const row = element('div', 'control');
    const id = `fx-${meta.id}-${spec.key}`;
    const input = document.createElement('input');
    input.type = 'range';
    input.id = id;
    input.min = spec.min;
    input.max = spec.max;
    input.step = spec.step;
    input.value = state.params[meta.id][spec.key];

    const label = element('label');
    label.htmlFor = id;
    label.textContent = spec.label;

    const output = document.createElement('output');
    output.htmlFor = id;

    const update = () => {
      const text = formatValue(spec, Number(input.value));
      output.value = text;
      input.setAttribute('aria-valuetext', text);
    };

    input.addEventListener('input', () => {
      state.params[meta.id][spec.key] = input.valueAsNumber;
      state.preset = 'custom';
      if (!state.enabled[meta.id] && input.valueAsNumber > 0) {
        state.enabled[meta.id] = true;
        enableWithRequirements(meta.id, false);
        renderAll();
      }
      update();
      emit();
    });

    update();
    row.append(label, output, input);
    container.append(row);
    return { spec, input, output, update };
  }

  function buildEffect(entry) {
    const { meta } = entry;
    const section = element('section', 'effect');
    section.dataset.effect = meta.id;
    section.setAttribute('aria-label', meta.name);

    const head = element('div', 'effect-head');
    const nameLabel = element('label', 'effect-name');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = meta.controlId || `fx-${meta.id}`;
    checkbox.checked = Boolean(state.enabled[meta.id]);
    const nameText = element('span', 'effect-name-text');
    nameText.textContent = meta.name;
    if (!meta.alwaysEnabled) nameLabel.append(checkbox);
    nameLabel.append(nameText);

    const badge = element('span', `badge badge-${meta.cost}`);
    badge.textContent = meta.cost;
    badge.title = `Compute cost: ${meta.cost}`;

    head.append(nameLabel, badge);

    const description = element('p', 'effect-desc');
    description.textContent = meta.description;
    const descriptionId = `fx-${meta.id}-desc`;
    description.id = descriptionId;
    section.setAttribute('aria-describedby', descriptionId);

    let moreToggle = null;
    let moreBody = null;
    if (meta.longDescription) {
      const moreId = `fx-${meta.id}-more`;
      moreToggle = element('button', 'more-toggle');
      moreToggle.type = 'button';
      moreToggle.textContent = 'Details';
      moreToggle.setAttribute('aria-expanded', 'false');
      moreToggle.setAttribute('aria-controls', moreId);
      moreBody = element('p', 'effect-more-body');
      moreBody.id = moreId;
      moreBody.textContent = meta.longDescription;
      moreBody.hidden = true;
      moreToggle.addEventListener('click', () => {
        const open = moreToggle.getAttribute('aria-expanded') === 'true';
        moreToggle.setAttribute('aria-expanded', String(!open));
        moreToggle.textContent = open ? 'Details' : 'Less';
        moreBody.hidden = open;
      });
    }

    const params = element('div', 'effect-params');
    const paramRefs = (meta.params || []).map((spec) => buildParam(meta, spec, params));

    const hint = element('p', 'effect-hint');

    section.append(
      head,
      description,
      ...(moreToggle ? [moreToggle, moreBody] : []),
      params,
      hint,
    );
    mount.append(section);
    refs.set(meta.id, { meta, section, checkbox, hint, paramRefs });
  }

  function hintFor(meta) {
    const notes = [];
    const requiredNames = (meta.requires || [])
      .filter((id) => byId.has(id))
      .map((id) => byId.get(id).name);
    if (requiredNames.length > 0) notes.push(`Requires ${joinNames(requiredNames)}.`);
    const dependentNames = registry
      .filter((entry) => (entry.meta.requires || []).includes(meta.id))
      .map((entry) => entry.meta.name);
    if (dependentNames.length > 0) notes.push(`Required by ${joinNames(dependentNames)}.`);
    return notes.join(' ');
  }

  function render(id) {
    const ref = refs.get(id);
    if (!ref) return;
    const enabled = Boolean(state.enabled[id]);
    ref.checkbox.checked = enabled;
    ref.section.classList.toggle('is-off', !enabled);
    for (const param of ref.paramRefs) {
      param.input.value = state.params[id][param.spec.key];
      param.update();
    }
    ref.hint.textContent = hintFor(ref.meta);
  }

  function renderAll() {
    for (const id of byId.keys()) render(id);
  }

  function enableWithRequirements(id, notify) {
    const meta = byId.get(id);
    for (const required of meta.requires || []) {
      if (byId.has(required) && !state.enabled[required]) {
        state.enabled[required] = true;
        if (notify) {
          announceText(`Enabled ${byId.get(required).name} too — ${meta.name} needs it.`);
        }
        enableWithRequirements(required, notify);
      }
    }
  }

  function disableWithDependents(id, notify) {
    const meta = byId.get(id);
    for (const entry of registry) {
      const dependent = entry.meta;
      if (!(dependent.requires || []).includes(id) || !state.enabled[dependent.id]) continue;
      state.enabled[dependent.id] = false;
      if (notify) {
        announceText(`Turned ${dependent.name} off — it needs ${meta.name}.`);
      }
      disableWithDependents(dependent.id, notify);
    }
  }

  function enforceDependencies() {
    for (const { meta } of registry) {
      if (state.enabled[meta.id]) enableWithRequirements(meta.id, false);
    }
  }

  function applyPreset(preset) {
    const resolved = resolvePreset(preset, registry);
    state.enabled = resolved.enabled;
    state.params = resolved.params;
    if (preset.id === 'reset') state.flags = { ...defaultFlags };
    state.preset = preset.id;
    renderAll();
    announceText(`${preset.name} applied.`);
    emit();
  }

  function buildPresetButtons() {
    if (!presetMount) return;
    for (const preset of presets) {
      const button = element('button', 'preset-button');
      button.type = 'button';
      button.textContent = preset.name;
      if (preset.hint) button.title = preset.hint;
      button.addEventListener('click', () => applyPreset(preset));
      presetMount.append(button);
    }
  }

  function setState(next) {
    const incoming = next && typeof next === 'object' ? next : {};
    const normalized = normalizeState(incoming, registry);
    state.enabled = normalized.enabled;
    state.params = normalized.params;
    state.flags = normalized.flags;
    state.model = normalized.model;
    state.preset = typeof incoming.preset === 'string' ? incoming.preset : 'custom';
    enforceDependencies();
    if (modelSelect) {
      const hasOption = Array.from(modelSelect.options).some((option) => option.value === state.model);
      if (hasOption) modelSelect.value = state.model;
    }
    renderAll();
    emit();
    return snapshot();
  }

  function setFlag(key, value) {
    if (!Object.prototype.hasOwnProperty.call(state.flags, key)) return;
    state.flags[key] = Boolean(value);
    state.preset = 'custom';
    emit();
  }

  function setModel(model) {
    if (typeof model !== 'string') return;
    state.model = model;
    if (modelSelect) {
      const hasOption = Array.from(modelSelect.options).some((option) => option.value === state.model);
      if (hasOption) modelSelect.value = state.model;
    }
    emit();
  }

  for (const entry of registry) {
    buildEffect(entry);
    const { meta } = entry;
    const ref = refs.get(meta.id);
    ref.checkbox.addEventListener('change', () => {
      state.enabled[meta.id] = ref.checkbox.checked;
      if (ref.checkbox.checked) {
        enableWithRequirements(meta.id, true);
      } else {
        disableWithDependents(meta.id, true);
      }
      state.preset = 'custom';
      renderAll();
      emit();
    });
  }
  buildPresetButtons();
  renderAll();

  return {
    setState,
    setFlag,
    setModel,
    getState: snapshot,
    applyPreset,
    presets,
    mount,
  };
}

// Collapses the whole panel into a bottom sheet on narrow screens.
export function wirePanelToggle({ toggle, panel, details }) {
  if (!toggle || !panel) return () => {};
  const sync = () => {
    const closed = panel.classList.contains('closed');
    toggle.setAttribute('aria-expanded', String(!closed));
    toggle.textContent = closed ? 'Effects' : 'Hide effects';
  };
  toggle.addEventListener('click', () => {
    const closed = panel.classList.toggle('closed');
    if (!closed && details && typeof matchMedia === 'function' &&
        matchMedia('(max-width: 680px)').matches) {
      details.open = true;
    }
    sync();
  });
  sync();
  return sync;
}
