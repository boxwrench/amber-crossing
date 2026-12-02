const UPDATE_INTERVAL_MS = 250;
const WINDOW_SIZE = 120;
const MAX_FRAME_MS = 1000;

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function clampFrameMs(value) {
  const ms = Number.isFinite(value) ? value : 0;
  return Math.min(Math.max(ms, 0), MAX_FRAME_MS);
}

export function createStats() {
  const requested = new URLSearchParams(window.location.search).get('stats');
  let visible = requested === '1';
  let points = 0;
  let tier = 'high';
  let renderScale = 1;
  let benchText = '';
  const samples = [];
  let lastUpdate = 0;

  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = [
    'position:fixed',
    'left:8px',
    'bottom:8px',
    'z-index:20',
    'padding:3px 7px',
    'border-radius:4px',
    'background:rgba(4,10,16,0.72)',
    'color:#cfe6ff',
    'font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
    'letter-spacing:0.02em',
    'white-space:pre',
    'pointer-events:none',
    'user-select:none',
  ].join(';');
  const textNode = document.createTextNode('');
  box.appendChild(textNode);
  document.body.appendChild(box);

  function draw() {
    box.style.display = visible ? 'block' : 'none';
    if (!visible) return;
    const avg = samples.length ? samples.reduce((total, value) => total + value, 0) / samples.length : 0;
    const p95 = percentile(samples, 0.95);
    const fps = avg > 0 ? 1000 / avg : 0;
    const parts = [
      `${fps.toFixed(0)} fps`,
      `${avg.toFixed(1)} ms`,
      `${p95.toFixed(1)} p95`,
      `${renderScale.toFixed(2)}x`,
      tier,
    ];
    if (points > 0) parts.push(`${points.toLocaleString()} pts`);
    if (benchText) parts.push(benchText);
    textNode.textContent = parts.join(' · ');
  }

  function sample(frameMs) {
    const ms = clampFrameMs(frameMs);
    if (ms > 0) {
      samples.push(ms);
      if (samples.length > WINDOW_SIZE) samples.shift();
    }
    const now = performance.now();
    if (visible && now - lastUpdate >= UPDATE_INTERVAL_MS) {
      lastUpdate = now;
      draw();
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.key !== 's' && event.key !== 'S') return;
    const target = event.target;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (target?.isContentEditable) return;
    api.toggle();
  });

  const api = {
    sample,
    draw,
    toggle() {
      visible = !visible;
      draw();
    },
    show() {
      visible = true;
      draw();
    },
    hide() {
      visible = false;
      draw();
    },
    setPoints(value) {
      points = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
    },
    setQuality(nextTier, nextScale) {
      tier = ['low', 'medium', 'high'].includes(nextTier) ? nextTier : tier;
      const scale = Number.isFinite(nextScale) ? nextScale : renderScale;
      renderScale = Math.min(Math.max(scale, 0.25), 2);
    },
    setBench(text) {
      benchText = typeof text === 'string' ? text : '';
    },
    get visible() {
      return visible;
    },
  };

  draw();
  return api;
}
