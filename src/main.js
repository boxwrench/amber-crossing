import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { registry, toSceneSettings } from './effects/index.js';
import { readStateFromLocation } from './ui/share.js';
import { bootPlayground } from './ui/playground-boot.js';
import { makeFloor } from './scene/floor.js';
import { loadAnimal, getModelManifest } from './scene/animal.js';
import { makeSparkTrail } from './scene/spark-trail.js';
import { makeFireflies } from './scene/fireflies.js';
import { makeGrass } from './scene/grass.js';
import { makeForest } from './scene/forest.js';
import { makeDofUniforms } from './scene/dof.js';
import { makePaletteUniforms } from './scene/palette.js';
import { GradeShader } from './scene/grade.js';
import { AtmospherePass } from './scene/atmosphere.js';
import { makeWater } from './scene/water.js';
import { createBench } from './runtime/bench.js';
import { createQuality } from './runtime/quality.js';
import { createStats } from './runtime/stats.js';
import { createVisibility } from './runtime/visibility.js';
import './ui/style.css';

const status = document.getElementById('status');
const viewport = document.getElementById('viewport');

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  viewport.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', 'Three-dimensional view of the walking animal');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0.005, 0.009, 0.015);
  const camera = new THREE.PerspectiveCamera(39, 1, 0.07, 105);
  const compact = matchMedia('(max-width: 680px)').matches;

  // Debug/repro hooks: ?yaw=&h=&d=&ty=&t=&pause=1 freezes a reproducible frame.
  const params = new URLSearchParams(location.search);
  const initialPosition = new THREE.Vector3(5.1, 2.55, 5.4).multiplyScalar(compact ? 1.28 : 1);
  const initialTarget = new THREE.Vector3(0, compact ? 0.43 : 0.85, 0.06);
  if (params.has('ty')) initialTarget.y = Number(params.get('ty')) || 0;
  camera.position.copy(initialPosition);

  const reproYaw = Number(params.get('yaw')) || 0;
  const reproHeight = params.has('h') ? Number(params.get('h')) : null;
  const reproDistance = params.has('d') ? Number(params.get('d')) : null;
  const reproTime = Number(params.get('t')) || 0;
  if (reproHeight !== null || reproDistance !== null || reproYaw !== 0) {
    const distance = reproDistance ?? initialPosition.distanceTo(initialTarget);
    camera.position.set(
      initialTarget.x + Math.sin(reproYaw) * distance,
      reproHeight ?? initialPosition.y,
      initialTarget.z + Math.cos(reproYaw) * distance,
    );
  }

  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.target.copy(initialTarget);
  orbit.enableDamping = true;
  orbit.enablePan = false;
  orbit.minDistance = 1.0;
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
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  const dof = makeDofUniforms();
  const palette = makePaletteUniforms();
  const floor = makeFloor(dof);
  const sparkTrail = makeSparkTrail(dof, palette);
  const fireflies = makeFireflies(dof, palette);
  const grass = makeGrass(dof);
  const forest = makeForest(dof, palette);
  const haze = new AtmospherePass(camera, floor.stamps);
  composer.insertPass(haze, 1);
  const water = makeWater(floor.stamps, [floor.mesh, fireflies.points, grass.points]);
  scene.add(floor.mesh, water.mesh, sparkTrail.points, fireflies.points, grass.points, forest.points);
  const sharedState = readStateFromLocation(registry);
  const requestedKind = params.get('model') ?? sharedState?.model;
  const initialKind = ['wolf', 'fox', 'cat', 'catwalk', 'cat-walk'].includes(requestedKind)
    ? requestedKind
    : 'cat';
  if (sharedState && sharedState.model !== initialKind) {
    sharedState.model = initialKind;
  }
  let animal = await loadAnimal(initialKind, dof, palette, renderer);
  const animals = new Map([[animal.kind, animal]]);
  scene.add(animal.root);

  const modelNote = document.getElementById('model-note');
  async function syncModelNote(kind) {
    if (!modelNote) return;
    try {
      const manifest = await getModelManifest();
      const entry = manifest.components.find((component) => (
        component.id === kind || (component.selectors ?? []).includes(kind)
      ));
      modelNote.hidden = !entry?.nonCommercial;
    } catch {
      modelNote.hidden = true;
    }
  }
  syncModelNote(animal.kind);

  let pixelRatio = 1;
  let time = 0;
  let walkTime = 0;
  let lastZ = 0;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = motion.matches || params.get('pause') === '1';
  const tint = new THREE.Color();
  const headPosition = new THREE.Vector3();
  const play = document.getElementById('play');
  const restart = document.getElementById('restart');
  const closeView = document.getElementById('close-view');
  const reset = document.getElementById('reset');
  const modelSelect = document.getElementById('model');
  modelSelect.value = initialKind;
  const tierDensity = { low: 0.45, medium: 0.7, high: 1 };
  let previous;
  const stats = createStats();
  const quality = createQuality({ renderer, composer });
  const visibility = createVisibility({
    renderer, camera, orbit,
    isPaused: () => paused,
    onResume: () => { previous = undefined; },
  });
  const bench = createBench({ camera, orbit, quality, stats, onStart: () => setPaused(false) });
  const qualityStrip = document.getElementById('quality-strip');

  function updateQualityStrip() {
    if (!qualityStrip) return;
    qualityStrip.textContent = `Quality ${quality.tier} · ${quality.renderScale.toFixed(2)}×`;
  }

  function apply(settings) {
    tint.setHSL(settings.hue / 360, 0.89, 0.59, THREE.SRGBColorSpace);
    const density = Math.max(1, Math.round(settings.density * tierDensity[quality.tier]));
    animal.apply({ ...settings, density }, pixelRatio, tint);
    floor.apply(settings, tint);
    sparkTrail.apply(settings.showMesh ? 0 : settings.sparkTrail, tint, pixelRatio);
    fireflies.apply(settings, pixelRatio);
    grass.apply(settings, tint, pixelRatio);
    forest.apply({ ...settings, forest: settings.forest * tierDensity[quality.tier] }, tint, pixelRatio);
    haze.apply(settings.haze ?? 0, tint, settings.footfalls);
    water.apply(settings.water ?? 0, settings.footfalls);
    bloom.strength = settings.bloom;
    bloom.enabled = settings.bloom > 0;
    grade.uniforms.uAmount.value = settings.grade;
    grade.enabled = settings.grade > 0;
    stats.setPoints(settings.showMesh ? 0 : density);
    stats.setQuality(quality.tier, quality.renderScale);
    updateQualityStrip();
    visibility.invalidate();
  }
  let appliedPreset = null;
  let settings;
  const { playground } = bootPlayground({
    registry,
    initial: { ...(sharedState ?? {}), model: initialKind },
    onChange: (state) => {
      settings = toSceneSettings(state);
      let resized = false;
      if (state.preset !== appliedPreset) {
        appliedPreset = state.preset;
        if (state.preset === 'low-power') {
          resized = quality.setMode('low');
        } else if (['phosphor', 'minimal', 'cinematic', 'reset'].includes(state.preset)) {
          resized = quality.setMode('auto');
        }
      }
      if (resized) resize();
      else apply(settings);
    },
  });
  settings = toSceneSettings(playground.getState());
  appliedPreset = playground.getState().preset;
  function applyReproTime() {
    if (!reproTime) return;
    time = reproTime;
    walkTime = reproTime * settings.speed;
    animal.reset(walkTime);
  }
  applyReproTime();

  function resize() {
    const width = Math.max(1, viewport.clientWidth);
    const height = Math.max(1, viewport.clientHeight);
    pixelRatio = quality.pixelRatio;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    dof.uProj.value = camera.projectionMatrix.elements[5];
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    grade.uniforms.uResolution.value.set(width * pixelRatio, height * pixelRatio);
    floor.setViewport(height * pixelRatio);
    water.resize(width * pixelRatio, height * pixelRatio);
    apply(settings);
  }
  window.addEventListener('resize', resize);
  resize();

  function setPaused(value) {
    paused = value;
    play.textContent = paused ? 'Play' : 'Pause';
    visibility.invalidate();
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
      const next = animals.get(requested) ?? await loadAnimal(requested, dof, palette, renderer);
      animals.set(requested, next);
      scene.remove(animal.root);
      animal = next;
      rewind();
      apply(settings);
      applyReproTime();
      scene.add(animal.root);
      playground.setModel(requested);
      syncModelNote(requested);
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
  closeView.addEventListener('click', () => {
    animal.getHeadPosition(headPosition);
    const azimuth = orbit.getAzimuthalAngle();
    const distance = 2.6;
    camera.position.set(
      headPosition.x + Math.sin(azimuth) * distance,
      headPosition.y + 0.12,
      headPosition.z + Math.cos(azimuth) * distance,
    );
    orbit.target.copy(headPosition);
  });
  for (const control of [play, restart, closeView, reset, modelSelect]) control.disabled = false;
  setPaused(paused);

  function animate(now) {
    const frameMs = previous === undefined ? 0 : Math.max(0, now - previous);
    const delta = Math.min(frameMs / 1000, 0.05);
    previous = now;
    orbit.update();
    if (!visibility.needsRender()) return;
    if (!paused) {
      stats.sample(frameMs);
      if (quality.update(frameMs)) resize();
      time += delta;
      walkTime += delta * settings.speed;
    }
    animal.update(time, walkTime, (point, strength) => floor.stamp(point, strength, time), camera.position);
    const z = animal.root.position.z;
    camera.position.z += z - lastZ;
    orbit.target.z += z - lastZ;
    lastZ = z;
    orbit.update();
    animal.getHeadPosition(headPosition);
    dof.uFocus.value = camera.position.distanceTo(headPosition) * 0.92;
    floor.update(animal.root.position, time);
    sparkTrail.update(time, z, animal.sampleSparkOrigin);
    fireflies.update(time, animal.root.position);
    grass.update(time, animal.root.position);
    forest.update(time, animal.root.position);
    haze.update(animal.root.position, time);
    water.update(time, z);
    grade.uniforms.uTime.value = time;
    composer.render();
  }
  visibility.attach(animate);
  bench.start();
  status.textContent = '';
}

start().catch((error) => {
  console.error(error);
  status.textContent = 'Amber Crossing could not start. Reload in a browser with WebGL 2 enabled.';
});
