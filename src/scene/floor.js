import * as THREE from 'three';
import { dofGlsl } from './dof.js';
import { streamMaskGlsl } from './water.js';

const STEP_SLOTS = 16;
const STEP_LIFETIME = 2.5;
const STEP_RADIUS = 1.65;

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  varying float vViewZ;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 view = viewMatrix * world;
    vViewZ = -view.z;
    gl_Position = projectionMatrix * view;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec4 uSteps[${STEP_SLOTS}];
  uniform vec3 uTint;
  uniform vec3 uSubject;
  uniform float uTime;
  uniform float uFootfalls;
  uniform vec4 uStepBounds;
  uniform float uViewportHeight;
  uniform float uAnimalLight;
  uniform float uLightK;
  uniform float uWater;
  ${dofGlsl}
  ${streamMaskGlsl}
  varying vec3 vWorld;
  varying float vViewZ;

  vec2 hash2(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
  }

  // Rotates a colour around the grey axis so the floor can carry a faint
  // second hue without a extra uniform; it stays tied to the hue slider.
  vec3 hueRotate(vec3 color, float angle) {
    const vec3 axis = vec3(0.57735026919);
    float c = cos(angle);
    float s = sin(angle);
    return color * c + cross(axis, color) * s + axis * dot(axis, color) * (1.0 - c);
  }

  // Jittered lattice of soft dots. Falls back to the analytic mean coverage
  // when a dot shrinks below a pixel so the ground stops shimmering. Blur
  // widens and flattens the dot so out-of-focus ground reads as soft bokeh.
  float lattice(vec2 p, float radius, float cell, float worldPerPixel, float blur) {
    vec2 q = p / cell;
    vec2 cellId = floor(q);
    vec2 local = fract(q);
    vec2 center = 0.18 + 0.64 * hash2(cellId);
    float d = length(local - center);
    float inner = radius * (0.35 + 0.40 * blur);
    float outer = radius * (1.0 + 1.20 * blur);
    float dotShape = 1.0 - smoothstep(inner, outer, d);
    float mean = 3.14159 * radius * radius;
    float sharp = smoothstep(worldPerPixel * 0.55, worldPerPixel * 1.8, cell * radius);
    float shape = mix(mean, dotShape, sharp);
    return mix(shape, mean * 0.45, blur);
  }

  float pad(vec2 p, vec2 center, vec2 size) {
    return 1.0 - smoothstep(0.79, 1.0, length((p - center) / size));
  }

  float paw(vec2 p) {
    float shape = pad(p, vec2(0.0, -0.24), vec2(0.56, 0.45));
    shape += pad(p, vec2(-0.56, 0.21), vec2(0.22, 0.29));
    shape += pad(p, vec2(0.56, 0.21), vec2(0.22, 0.29));
    shape += pad(p, vec2(-0.21, 0.55), vec2(0.24, 0.33));
    shape += pad(p, vec2(0.21, 0.55), vec2(0.24, 0.33));
    return min(shape, 1.0);
  }

  void main() {
    vec2 world = vWorld.xz;
    float worldPerPixel = 2.0 * vViewZ / max(uProj * uViewportHeight, 1.0);
    float blur = clamp(cocPixels(vViewZ) / 6.0, 0.0, 1.0);
    float coarse = lattice(world, 0.19, 0.105, worldPerPixel, blur);
    float fine = lattice(world + 31.7, 0.14, 0.058, worldPerPixel, blur);
    // Far and defocused ground loses its dot structure and becomes a soft wash.
    float detail = (1.0 - blur) * exp(-vViewZ * 0.030);
    float meanDots = 3.14159 * (0.19 * 0.19 + 0.14 * 0.14);
    float dots = mix(meanDots * 0.45, clamp(coarse + fine, 0.0, 1.0), detail);

    // A sparse second hue, rotated from the slider colour, lives in a few cells.
    vec2 coarseId = floor(world / 0.105);
    float accentMask = step(0.92, hash2(coarseId + 11.3).x) * coarse;

    vec2 toSubject = (world - uSubject.xz) * vec2(1.0, 0.75);
    float exposure = exp(-dot(toSubject, toSubject) / uLightK) * uAnimalLight;
    float focusFade = exp(-abs(vViewZ - uFocus) * 0.055);
    float distanceFade = exp(-vViewZ * 0.020);
    float pool = 0.030 + exposure * 1.05;
    float reach = (0.30 + 0.70 * focusFade) * (0.40 + 0.60 * distanceFade);

    float light = 0.0;
    if (uFootfalls > 0.0 && all(greaterThanEqual(world, uStepBounds.xy))
        && all(lessThanEqual(world, uStepBounds.zw))) {
      for (int i = 0; i < ${STEP_SLOTS}; i++) {
        vec4 stepData = uSteps[i];
        float age = uTime - stepData.z;
        vec2 fromPaw = world - stepData.xy;
        float radius = length(fromPaw);
        if (age < 0.0 || age > ${STEP_LIFETIME.toFixed(1)} || radius > ${STEP_RADIUS}) continue;

        float size = mix(0.115, 0.145, stepData.w);
        float imprint = paw(fromPaw / vec2(size, size * 1.27)) * exp(-2.8 * age);
        float distanceToRing = (radius - age * 0.65) / (0.020 + age * 0.022);
        float ripple = exp(-distanceToRing * distanceToRing - 1.9 * age);
        float glow = exp(-radius * 7.0 - age * 2.2);
        light += stepData.w * (imprint * 0.85 + ripple * (0.30 + 0.45 * dots) + glow * 0.18);
      }
    }

    vec3 accent = hueRotate(uTint, 0.7);
    vec3 color = vec3(0.0035, 0.007, 0.011);
    float wet = uWater * streamMask(world);
    float dry = 1.0 - 0.82 * wet;
    color += (uTint * dots + accent * accentMask * 0.5) * pool * reach * dry;
    color += uTint * uFootfalls * light * (0.55 + 0.45 * dots) * dry;
    float distanceToEye = length(vWorld - cameraPosition);
    float fog = 1.0 - exp(-0.016 * distanceToEye * distanceToEye);
    gl_FragColor = vec4(mix(color, vec3(0.005, 0.009, 0.015), fog), 1.0);
  }
`;

export function makeFloor(dof) {
  const steps = Array.from({ length: STEP_SLOTS }, () => new THREE.Vector4());
  const uniforms = {
    ...dof,
    uSteps: { value: steps },
    uTint: { value: new THREE.Color() },
    uSubject: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uFootfalls: { value: 1 },
    uStepBounds: { value: new THREE.Vector4(1, 1, -1, -1) },
    uViewportHeight: { value: 1 },
    uAnimalLight: { value: 0.6 },
    uLightK: { value: 22.0 },
    uWater: { value: 0 },
  };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(180, 180),
    new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.042;

  let cursor = 0;
  function clear() {
    for (const step of steps) step.set(0, 0, -STEP_LIFETIME - 1, 0);
    cursor = 0;
  }
  clear();

  return {
    mesh,
    stamps: uniforms.uSteps,
    clear,
    stamp(point, strength, time) {
      steps[cursor].set(point.x, point.z, time, strength);
      cursor = (cursor + 1) % steps.length;
    },
    update(subject, time) {
      mesh.position.z = subject.z;
      uniforms.uSubject.value.copy(subject);
      uniforms.uTime.value = time;
      const bounds = uniforms.uStepBounds.value;
      bounds.set(Infinity, Infinity, -Infinity, -Infinity);
      for (const step of steps) {
        const age = time - step.z;
        if (age < 0 || age > STEP_LIFETIME) continue;
        bounds.x = Math.min(bounds.x, step.x - STEP_RADIUS);
        bounds.y = Math.min(bounds.y, step.y - STEP_RADIUS);
        bounds.z = Math.max(bounds.z, step.x + STEP_RADIUS);
        bounds.w = Math.max(bounds.w, step.y + STEP_RADIUS);
      }
      if (!Number.isFinite(bounds.x)) bounds.set(1, 1, -1, -1);
    },
    setViewport(height) {
      uniforms.uViewportHeight.value = height;
    },
    apply(settings, tint) {
      uniforms.uTint.value.copy(tint);
      uniforms.uFootfalls.value = Number(settings.footfalls);
      uniforms.uAnimalLight.value = settings.animalLight;
      uniforms.uWater.value = settings.water ?? 0;
    },
  };
}
