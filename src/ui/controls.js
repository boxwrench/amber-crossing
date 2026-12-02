const sliders = [
  { key: 'density', label: 'Point count', min: 4000, max: 72000, step: 1000, value: 48000,
    format: (value) => value.toLocaleString() },
  { key: 'size', label: 'Point size', min: 0.5, max: 3.5, step: 0.05, value: 1.55 },
  { key: 'aperture', label: 'Aperture', min: 0, max: 8, step: 0.1, value: 2.5 },
  { key: 'energy', label: 'Brightness', min: 0.2, max: 3, step: 0.05, value: 1.35 },
  { key: 'bloom', label: 'Bloom', min: 0, max: 2.5, step: 0.05, value: 0.95 },
  { key: 'grade', label: 'Grade', min: 0, max: 1, step: 0.05, value: 0.5 },
  { key: 'pulse', label: 'Pulse amount', min: 0, max: 2, step: 0.05, value: 0.7 },
  { key: 'sparkTrail', label: 'Spark trail', min: 0, max: 1, step: 0.05, value: 0.55 },
  { key: 'ghostLight', label: 'Ghost light', min: 0, max: 1, step: 0.05, value: 0.3 },
  { key: 'eyes', label: 'Eyes', min: 0, max: 1, step: 0.05, value: 1 },
  { key: 'fireflies', label: 'Fireflies', min: 0, max: 1, step: 0.05, value: 0.6 },
  { key: 'grass', label: 'Grass', min: 0, max: 1, step: 0.05, value: 0.5 },
  { key: 'animalLight', label: 'Animal light', min: 0, max: 1, step: 0.05, value: 0.6 },
  { key: 'haze', label: 'Ground haze', min: 0, max: 1, step: 0.05, value: 0 },
  { key: 'water', label: 'Stream reflections', min: 0, max: 1, step: 0.05, value: 0 },
  { key: 'hue', label: 'Hue', min: 0, max: 359, step: 1, value: 36, format: (value) => `${value}°` },
  { key: 'accent', label: 'Accent', min: 0, max: 1, step: 0.05, value: 0.5 },
  { key: 'speed', label: 'Walk speed', min: 0.15, max: 1.5, step: 0.05, value: 0.7,
    format: (value) => `${value.toFixed(2)}×` },
];

export function makeControls(onChange) {
  const defaults = Object.fromEntries(sliders.map(({ key, value }) => [key, value]));
  const state = { ...defaults, footfalls: true, showMesh: false, fixedHead: false };
  const settings = document.getElementById('settings');
  settings.open = !matchMedia('(max-width: 680px)').matches;
  const container = document.getElementById('sliders');

  const refresh = sliders.map(({ key, label, min, max, step, format = (n) => n.toFixed(2) }) => {
    const row = document.createElement('div');
    row.className = 'control';
    const input = Object.assign(document.createElement('input'), { id: key, type: 'range', min, max, step });
    const name = Object.assign(document.createElement('label'), { htmlFor: key, textContent: label });
    const output = document.createElement('output');
    output.setAttribute('for', key);
    row.append(name, output, input);
    container.append(row);

    const update = () => {
      input.value = state[key];
      output.value = format(state[key]);
      input.setAttribute('aria-valuetext', output.value);
    };
    input.addEventListener('input', () => {
      state[key] = input.valueAsNumber;
      update();
      onChange(state);
    });
    update();
    return update;
  });

  const footfalls = document.getElementById('footfalls');
  const showMesh = document.getElementById('show-mesh');
  const fixedHead = document.getElementById('fixed-head');
  footfalls.addEventListener('change', () => {
    state.footfalls = footfalls.checked;
    onChange(state);
  });
  showMesh.addEventListener('change', () => {
    state.showMesh = showMesh.checked;
    onChange(state);
  });
  fixedHead.addEventListener('change', () => {
    state.fixedHead = fixedHead.checked;
    onChange(state);
  });
  document.getElementById('reset').addEventListener('click', () => {
    Object.assign(state, defaults, { footfalls: true, showMesh: false, fixedHead: false });
    footfalls.checked = true;
    showMesh.checked = false;
    fixedHead.checked = false;
    refresh.forEach((update) => update());
    onChange(state);
  });
  return state;
}
