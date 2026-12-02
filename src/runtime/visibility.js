const EPSILON = 1e-5;

export function createVisibility({ renderer, camera, orbit, isPaused, onResume }) {
  let loop = null;
  let dirty = true;
  const lastPosition = camera.position.clone();
  const lastQuaternion = camera.quaternion.clone();

  function snapshot() {
    lastPosition.copy(camera.position);
    lastQuaternion.copy(camera.quaternion);
  }

  function cameraMoved() {
    return (
      lastPosition.distanceToSquared(camera.position) > EPSILON * EPSILON ||
      lastQuaternion.angleTo(camera.quaternion) > EPSILON
    );
  }

  function invalidate() {
    dirty = true;
  }

  function needsRender() {
    const needed = !isPaused() || dirty || cameraMoved();
    if (needed) {
      dirty = false;
      snapshot();
    }
    return needed;
  }

  function attach(loopFn) {
    loop = loopFn;
    if (!document.hidden) renderer.setAnimationLoop(loop);
  }

  function onVisibilityChange() {
    if (document.hidden) {
      if (loop) renderer.setAnimationLoop(null);
      return;
    }
    if (loop) {
      onResume?.();
      invalidate();
      renderer.setAnimationLoop(loop);
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  orbit?.addEventListener('change', invalidate);
  snapshot();

  return {
    invalidate,
    needsRender,
    attach,
    get visible() {
      return !document.hidden;
    },
  };
}
