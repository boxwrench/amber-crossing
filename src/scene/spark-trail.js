import * as THREE from 'three';
import { dofGlsl } from './dof.js';

const EMIT_INTERVAL = 1 / 95;
const MAX_LIFETIME = 0.95;
const SPARK_COUNT = Math.ceil(MAX_LIFETIME / EMIT_INTERVAL) + 2;

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uDensity;
  ${dofGlsl}
  attribute vec4 aSpark;
  varying float vLight;
  varying float vSeed;
  varying float vAge;
  varying float vBlur;
  varying float vGain;

  void main() {
    float elapsed = uTime - aSpark.x;
    float age = clamp(elapsed / aSpark.y, 0.0, 1.0);
    vSeed = aSpark.z;
    vAge = age;
    vLight = smoothstep(0.0, 0.035, elapsed) * (1.0 - smoothstep(0.18, 1.0, age));
    if (aSpark.w >= uDensity || vLight <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }

    vec3 drift = vec3(sign(position.x) * mix(0.18, 0.53, vSeed), mix(0.09, 0.32, vSeed), -0.36);
    vec3 center = position + drift * elapsed;
    vec4 view = modelViewMatrix * vec4(center, 1.0);
    gl_Position = projectionMatrix * view;
    float basePixels = clamp(uPixelRatio * mix(3.0, 5.0, vSeed) * 6.5 / max(1.0, -view.z), 1.0, 10.0);
    float blur;
    gl_PointSize = clamp(dofSize(basePixels, -view.z, blur), 1.0, 24.0);
    vBlur = blur;
    vGain = basePixels * basePixels / max(gl_PointSize * gl_PointSize, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uTint;
  uniform vec3 uHot;
  uniform vec3 uAccent;
  uniform float uAccentAmount;
  varying float vLight;
  varying float vSeed;
  varying float vAge;
  varying float vBlur;
  varying float vGain;

  void main() {
    float distanceToCore = length(gl_PointCoord * 2.0 - 1.0);
    float core = 1.0 - smoothstep(0.12, 0.72, distanceToCore);
    float disc = 1.0 - smoothstep(0.3, 1.0, distanceToCore);
    float coverage = mix(core, disc, vBlur);
    float accent = step(1.0 - 0.14 * uAccentAmount, vSeed);
    vec3 color = mix(uHot, uTint, clamp(vAge * (0.7 + 0.6 * vSeed), 0.0, 1.0));
    color = mix(color, uAccent, accent);
    gl_FragColor = vec4(color * (1.1 + 1.55 * vSeed), coverage * vLight * vGain * 0.75);
  }
`;

export function makeSparkTrail(dof, palette) {
  const origins = new THREE.BufferAttribute(new Float32Array(SPARK_COUNT * 3), 3);
  const sparks = new THREE.BufferAttribute(new Float32Array(SPARK_COUNT * 4), 4);
  origins.setUsage(THREE.DynamicDrawUsage);
  sparks.setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', origins);
  geometry.setAttribute('aSpark', sparks);

  const uniforms = {
    ...dof,
    ...palette,
    uTime: { value: 0 },
    uDensity: { value: 0 },
    uPixelRatio: { value: 1 },
    uTint: { value: new THREE.Color() },
  };
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  points.frustumCulled = false;

  const origin = new THREE.Vector3();
  let cursor;
  let nextEmission;
  let emissionCount;
  let previousTime;
  let previousZ;

  function reset() {
    cursor = 0;
    nextEmission = 0;
    emissionCount = 0;
    previousTime = 0;
    previousZ = 0;
    for (let i = 0; i < SPARK_COUNT; i++) sparks.setXYZW(i, -MAX_LIFETIME - 1, MAX_LIFETIME, 0, 1);
    sparks.needsUpdate = true;
  }

  function update(time, z, sampleOrigin) {
    uniforms.uTime.value = time;
    if (time >= nextEmission) {
      const speed = time > previousTime ? (z - previousZ) / (time - previousTime) : 0;
      while (nextEmission <= time) {
        const seed = (emissionCount * 0.75487766625 + 0.37) % 1;
        const rank = (emissionCount * 0.61803398875 + 0.13) % 1;
        sampleOrigin(seed, origin);
        origins.setXYZ(cursor, origin.x, origin.y, origin.z + (nextEmission - time) * speed);
        sparks.setXYZW(cursor, nextEmission, THREE.MathUtils.lerp(0.58, MAX_LIFETIME, seed), seed, rank);
        cursor = (cursor + 1) % SPARK_COUNT;
        emissionCount++;
        nextEmission += EMIT_INTERVAL;
      }
      origins.needsUpdate = true;
      sparks.needsUpdate = true;
    }
    previousTime = time;
    previousZ = z;
  }

  reset();
  return {
    points,
    reset,
    update,
    apply(amount, tint, pixelRatio) {
      // A fixed pool lets the density slider reveal more or fewer existing sparks while paused.
      uniforms.uDensity.value = THREE.MathUtils.lerp(0.025, 1, amount ** 3);
      uniforms.uTint.value.copy(tint);
      uniforms.uPixelRatio.value = pixelRatio;
      points.visible = amount > 0;
    },
  };
}
