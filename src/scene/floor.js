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

  // Jittered lattice of soft dots. Falls back to the analytic mean coverage
  // when a dot shrinks below a pixel so the ground stops shimmering.
  float lattice(vec2 p, float radius, float cell, float worldPerPixel) {
    vec2 q = p / cell;
    vec2 cellId = floor(q);
    vec2 local = fract(q);
    vec2 center = 0.16 + 0.68 * hash2(cellId);
    float d = length(local - center);
    float dotShape = 1.0 - smoothstep(radius * 0.45, radius, d);
    float mean = 3.14159 * radius * radius;
    float sharp = smoothstep(worldPerPixel * 0.6, worldPerPixel * 1.7, cell * radius);
    return mix(mean, dotShape, sharp);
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
    float coarse = lattice(world, 0.26, 0.070, worldPerPixel);
    float fine = lattice(world + 31.7, 0.22, 0.040, worldPerPixel);
    float dots = clamp(coarse + fine, 0.0, 1.0);
    float blur = clamp(cocPixels(vViewZ) / 8.0, 0.0, 1.0);
    dots = mix(dots, 0.13, blur * 0.6);

    vec2 toSubject = (world - uSubject.xz) * vec2(1.0, 0.75);
    float exposure = exp(-dot(toSubject, toSubject) / uLightK) * uAnimalLight;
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
        light += stepData.w * (imprint * 0.65 + ripple * dots * 0.51 + glow * 0.14);
      }
    }

    vec3 color = vec3(0.0035, 0.007, 0.011);
    float wet = uWater * streamMask(world);
    color += uTint * dots * (0.08 + exposure * 0.8) * (1.0 - 0.82 * wet);
    color += uTint * uFootfalls * light * (0.35 + 0.65 * dots);
    float distanceToEye = length(vWorld - cameraPosition);
    float fog = 1.0 - exp(-0.014 * distanceToEye * distanceToEye);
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
    uLightK: { value: 117.0 },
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
