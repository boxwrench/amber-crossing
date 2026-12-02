import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeControls } from './ui/controls.js';
import { makeFloor } from './scene/floor.js';
import { loadAnimal } from './scene/animal.js';
import { makeSparkTrail } from './scene/spark-trail.js';
// runtime: performance infrastructure
import { createQuality } from './runtime/quality.js';
import { createStats } from './runtime/stats.js';
import { createBench } from './runtime/bench.js';
import { createVisibility } from './runtime/visibility.js';
import './ui/style.css';

const status = document.getElementById('status');
const viewport = document.getElementById('viewport');

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  viewport.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', 'Three-dimensional view of the walking animal');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0.005, 0.009, 0.015);
  const camera = new THREE.PerspectiveCamera(39, 1, 0.07, 105);
  const compact = matchMedia('(max-width: 680px)').matches;
  const initialPosition = new THREE.Vector3(5.1, 2.55, 5.4).multiplyScalar(compact ? 1.28 : 1);
  const initialTarget = new THREE.Vector3(0, compact ? 0.43 : 0.85, 0.06);
  camera.position.copy(initialPosition);

  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.target.copy(initialTarget);
  orbit.enableDamping = true;
  orbit.enablePan = false;
  orbit.minDistance = 2.7;
  orbit.maxDistance = 13;
  orbit.maxPolarAngle = Math.PI * 0.495;

  scene.add(new THREE.HemisphereLight(0xffe2bc, 0x536587, 2.5));
  const sun = new THREE.DirectionalLight(0xfff4e1, 2.0);
  sun.position.set(-3, 7, 4);
  scene.add(sun);

  const composer = new EffectComposer(renderer);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 1, 0.5, 0.18);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const floor = makeFloor();
  const sparkTrail = makeSparkTrail();
  scene.add(floor.mesh, sparkTrail.points);
  let animal = await loadAnimal('fox');
  const animals = new Map([[animal.kind, animal]]);
  scene.add(animal.root);

  let pixelRatio = 1;
  let time = 0;
  let walkTime = 0;
  let lastZ = 0;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = motion.matches;
  const tint = new THREE.Color();
  const play = document.getElementById('play');
  const restart = document.getElementById('restart');
  const reset = document.getElementById('reset');
  const modelSelect = document.getElementById('model');

  // runtime: point density follows the adaptive quality tier
  const tierDensity = { low: 0.45, medium: 0.7, high: 1 };
  let densityScale = 1;

  function apply(settings) {
    tint.setHSL(settings.hue / 360, 0.89, 0.59, THREE.SRGBColorSpace);
    const density = Math.max(1, Math.round(settings.density * densityScale));
    animal.apply({ ...settings, density }, quality.pixelRatio, tint);
    floor.apply(settings, tint);
    sparkTrail.apply(settings.showMesh ? 0 : settings.sparkTrail, tint, quality.pixelRatio);
    bloom.strength = settings.bloom;
    stats.setPoints(density);
    visibility.invalidate();
  }
  const settings = makeControls(apply);

  // runtime: adaptive quality, stats strip, render-on-demand, benchmark
  const stats = createStats();
  const quality = createQuality({
    renderer,
    composer,
    bloom,
    onTier: (tier) => {
      densityScale = tierDensity[tier] ?? 1;
      apply(settings);
    },
  });
  densityScale = tierDensity[quality.tier] ?? 1; // runtime: apply the starting tier
  const visibility = createVisibility({
    renderer,
    camera,
    orbit,
    isPaused: () => paused,
    onResume: () => {
      previous = undefined;
    },
  });
  const bench = createBench({
    camera,
    orbit,
    quality,
    stats,
    onStart: () => setPaused(false),
  });

  function resize() {
    const width = Math.max(1, viewport.clientWidth);
    const height = Math.max(1, viewport.clientHeight);
    pixelRatio = quality.pixelRatio; // runtime: adaptive pixel ratio
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    apply(settings);
  }
  window.addEventListener('resize', resize);
  resize();

  function setPaused(value) {
    paused = value;
    play.textContent = paused ? 'Play' : 'Pause';
  }
  play.addEventListener('click', () => setPaused(!paused));
  function rewind() {
    time = 0;
    walkTime = 0;
    animal.reset();
    floor.clear();
    sparkTrail.reset();
  }
  restart.addEventListener('click', () => {
    rewind();
    setPaused(false);
  });
  modelSelect.addEventListener('change', async () => {
    const requested = modelSelect.value;
    const label = modelSelect.selectedOptions[0].textContent;
    modelSelect.disabled = true;
    status.textContent = `Loading ${label.toLowerCase()}…`;
    try {
      const next = animals.get(requested) ?? await loadAnimal(requested);
      animals.set(requested, next);
      scene.remove(animal.root);
      animal = next;
      rewind();
      apply(settings);
      scene.add(animal.root);
      status.textContent = '';
    } catch (error) {
      console.error(error);
      modelSelect.value = animal.kind;
      status.textContent = `Could not load the ${label.toLowerCase()}. Choose it again to retry.`;
    } finally {
      modelSelect.disabled = false;
    }
  });
  reset.addEventListener('click', () => {
    camera.position.copy(initialPosition);
    orbit.target.copy(initialTarget);
    camera.position.z += lastZ;
    orbit.target.z += lastZ;
  });
  for (const control of [play, restart, reset, modelSelect]) control.disabled = false;
  setPaused(paused);
  bench.start(); // runtime: ?bench=1 runs a 10 s orbit benchmark

  let previous;
  // runtime: named loop so visibility can restart it after a tab switch
  const animationLoop = (now) => {
    const frameMs = previous === undefined ? 0 : Math.max(0, now - previous);
    const delta = previous === undefined ? 0 : Math.min(frameMs / 1000, 0.05);
    previous = now;
    stats.sample(frameMs); // runtime:
    if (quality.update(frameMs)) visibility.invalidate(); // runtime:
    stats.setQuality(quality.tier, quality.renderScale); // runtime:
    const render = visibility.needsRender();
    if (!paused) {
      time += delta;
      walkTime += delta * settings.speed;
    }
    if (render) {
      animal.update(time, walkTime, (point, strength) => floor.stamp(point, strength, time));
      const z = animal.root.position.z;
      camera.position.z += z - lastZ;
      orbit.target.z += z - lastZ;
      lastZ = z;
      floor.update(animal.root.position, time);
      sparkTrail.update(time, z, animal.sampleSparkOrigin);
    }
    orbit.update();
    if (render) composer.render();
  };
  visibility.attach(animationLoop);
  renderer.setAnimationLoop(animationLoop);
  status.textContent = '';
}

start().catch((error) => {
  console.error(error);
  status.textContent = 'Amber Crossing could not start. Reload in a browser with WebGL 2 enabled.';
});
