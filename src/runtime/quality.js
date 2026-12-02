const SCALE_STEPS = [1, 0.85, 0.7, 0.55];
const TIERS = ['low', 'medium', 'high'];
const WINDOW_SIZE = 45;
const BUDGET_MS = 20;
const DOWN_HOLD_MS = 1200;
const DOWN_COOLDOWN_MS = 1500;
const UP_HOLD_MS = 4000;
const UP_COOLDOWN_MS = 2500;
const UP_HEADROOM = 0.72;
const MAX_FRAME_MS = 1000;
const DPR_CAP = 1.65;

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function readMode() {
  const value = new URLSearchParams(window.location.search).get('quality');
  return ['auto', 'low', 'medium', 'high'].includes(value) ? value : 'auto';
}

function startsMedium() {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const screenSmall = Math.min(window.screen?.width ?? 1920, window.screen?.height ?? 1080) < 720;
  const viewportSmall = Math.min(window.innerWidth, window.innerHeight) < 680;
  return coarse && (screenSmall || viewportSmall);
}

export function createQuality({ renderer, composer, bloom, onTier }) {
  let mode = readMode();
  const baseDpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), DPR_CAP);
  let tierIndex = mode === 'auto' ? (startsMedium() ? 1 : 2) : TIERS.indexOf(mode);
  let scaleIndex = 0;
  const samples = [];
  let overSince = 0;
  let headroomSince = 0;
  let lastChange = 0;

  const tier = () => TIERS[Math.min(Math.max(tierIndex, 0), TIERS.length - 1)];
  const renderScale = () => SCALE_STEPS[Math.min(Math.max(scaleIndex, 0), SCALE_STEPS.length - 1)];

  function applyScale() {
    const ratio = Math.min(Math.max(baseDpr * renderScale(), 0.25), DPR_CAP);
    renderer.setPixelRatio(ratio);
    composer.setPixelRatio(ratio);
  }

  function setTier(next) {
    tierIndex = Math.min(Math.max(next, 0), TIERS.length - 1);
    scaleIndex = 0;
    onTier?.(tier());
  }

  function stepDown() {
    if (scaleIndex < SCALE_STEPS.length - 1) {
      scaleIndex += 1;
    } else if (tierIndex > 0) {
      setTier(tierIndex - 1);
    } else {
      return false;
    }
    applyScale();
    return true;
  }

  function stepUp() {
    if (scaleIndex > 0) {
      scaleIndex -= 1;
    } else if (tierIndex < TIERS.length - 1) {
      setTier(tierIndex + 1);
    } else {
      return false;
    }
    applyScale();
    return true;
  }

  function update(frameMs) {
    const ms = Number.isFinite(frameMs) ? Math.min(Math.max(frameMs, 0), MAX_FRAME_MS) : 0;
    if (ms > 0) {
      samples.push(ms);
      if (samples.length > WINDOW_SIZE) samples.shift();
    }
    if (mode !== 'auto' || samples.length < WINDOW_SIZE) return false;

    const now = performance.now();
    const p75 = percentile(samples, 0.75);
    let changed = false;

    if (p75 > BUDGET_MS) {
      headroomSince = 0;
      if (!overSince) overSince = now;
      if (now - overSince >= DOWN_HOLD_MS && now - lastChange >= DOWN_COOLDOWN_MS) {
        changed = stepDown();
        if (changed) {
          overSince = 0;
          lastChange = now;
        }
      }
    } else if (p75 < BUDGET_MS * UP_HEADROOM) {
      overSince = 0;
      if (!headroomSince) headroomSince = now;
      if (now - headroomSince >= UP_HOLD_MS && now - lastChange >= UP_COOLDOWN_MS) {
        changed = stepUp();
        if (changed) {
          headroomSince = 0;
          lastChange = now;
        }
      }
    } else {
      overSince = 0;
      headroomSince = 0;
    }
    return changed;
  }

  function setMode(next) {
    mode = ['auto', 'low', 'medium', 'high'].includes(next) ? next : 'auto';
    overSince = 0;
    headroomSince = 0;
    lastChange = 0;
    if (mode !== 'auto') {
      tierIndex = TIERS.indexOf(mode);
      scaleIndex = 0;
      applyScale();
      onTier?.(tier());
      return true;
    }
    return false;
  }

  applyScale();

  return {
    update,
    setMode,
    apply: applyScale,
    get tier() {
      return tier();
    },
    get renderScale() {
      return renderScale();
    },
    get mode() {
      return mode;
    },
    get pixelRatio() {
      return Math.min(Math.max(baseDpr * renderScale(), 0.25), DPR_CAP);
    },
  };
}
