const WARMUP_MS = 1500;
const DURATION_MS = 10000;
const AZIMUTH_SPEED = 0.6;
const POLAR = 1.2;

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function createBench({ camera, orbit, quality, stats, onStart }) {
  const enabled = new URLSearchParams(window.location.search).get('bench') === '1';
  let raf = 0;
  let running = false;
  let phase = 'warmup';
  let startedAt = 0;
  let last = 0;
  let samples = [];
  let radius = 6.5;
  let previousDamping = false;
  let previousAutoRotate = false;
  let previousAutoRotateSpeed = 0;
  let hiddenAt = 0;

  function drive(now) {
    const target = orbit.target;
    const horizontal = radius * Math.sin(POLAR);
    const vertical = radius * Math.cos(POLAR);
    const azimuth = (AZIMUTH_SPEED * (now - startedAt)) / 1000;
    camera.position.set(
      target.x + horizontal * Math.cos(azimuth),
      target.y + vertical,
      target.z + horizontal * Math.sin(azimuth),
    );
    camera.lookAt(target);
  }

  function finish() {
    running = false;
    orbit.enableDamping = previousDamping;
    orbit.autoRotate = previousAutoRotate;
    orbit.autoRotateSpeed = previousAutoRotateSpeed;

    const sorted = [...samples].sort((a, b) => a - b);
    const avg = sorted.length ? sorted.reduce((total, value) => total + value, 0) / sorted.length : 0;
    const result = {
      frames: sorted.length,
      durationMs: DURATION_MS,
      avgMs: round(avg),
      p50Ms: round(percentile(sorted, 0.5)),
      p75Ms: round(percentile(sorted, 0.75)),
      p95Ms: round(percentile(sorted, 0.95)),
      p99Ms: round(percentile(sorted, 0.99)),
      fps: avg > 0 ? round(1000 / avg) : 0,
      tier: quality?.tier ?? 'unknown',
      renderScale: quality?.renderScale ?? 0,
    };
    window.__bench = result;

    console.table([
      { metric: 'avg', ms: result.avgMs },
      { metric: 'p50', ms: result.p50Ms },
      { metric: 'p75', ms: result.p75Ms },
      { metric: 'p95', ms: result.p95Ms },
      { metric: 'p99', ms: result.p99Ms },
      { metric: 'effective fps', ms: result.fps },
      { metric: 'frames', ms: result.frames },
      { metric: 'tier', ms: result.tier },
      { metric: 'render scale', ms: result.renderScale },
    ]);
    console.info(
      `bench: avg ${result.avgMs} ms, p50 ${result.p50Ms}, p95 ${result.p95Ms}, p99 ${result.p99Ms}, ${result.fps} fps`,
    );
    stats?.setBench(`bench avg ${result.avgMs} p95 ${result.p95Ms} fps ${result.fps}`);
  }

  function tick() {
    if (!running) return;
    const now = performance.now();
    const frameMs = last ? now - last : 0;
    last = now;
    drive(now);

    if (phase === 'warmup') {
      if (now - startedAt >= WARMUP_MS) {
        phase = 'record';
        startedAt = now;
        last = now;
        samples = [];
        stats?.setBench('bench 0.0/10s');
      }
      return;
    }

    if (frameMs > 0) samples.push(frameMs);
    const recorded = now - startedAt;
    if (recorded >= DURATION_MS) {
      finish();
      return;
    }
    stats?.setBench(`bench ${(recorded / 1000).toFixed(1)}/10s`);
  }

  function loop() {
    if (!running) return;
    if (!document.hidden) tick();
    if (running) raf = requestAnimationFrame(loop);
  }

  function start() {
    if (!enabled || running) return;
    running = true;
    phase = 'warmup';
    startedAt = performance.now();
    last = startedAt;
    hiddenAt = document.hidden ? startedAt : 0;
    samples = [];
    radius = Math.min(
      Math.max(camera.position.distanceTo(orbit.target), orbit.minDistance ?? 0),
      orbit.maxDistance ?? 20,
    );
    previousDamping = orbit.enableDamping;
    previousAutoRotate = orbit.autoRotate;
    previousAutoRotateSpeed = orbit.autoRotateSpeed;
    orbit.enableDamping = false;
    orbit.autoRotate = false;
    onStart?.();
    stats?.show();
    stats?.setBench('bench warmup');
    raf = requestAnimationFrame(loop);
  }

  document.addEventListener('visibilitychange', () => {
    if (!running) return;
    if (document.hidden) {
      hiddenAt = performance.now();
      return;
    }
    const gap = hiddenAt ? performance.now() - hiddenAt : 0;
    if (gap > 0) startedAt += gap;
    hiddenAt = 0;
    last = 0;
  });

  return {
    start,
    finish,
    get running() {
      return running;
    },
  };
}
