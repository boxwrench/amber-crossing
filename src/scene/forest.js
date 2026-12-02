import * as THREE from 'three';
import { dofGlsl } from './dof.js';

// Dotted trees standing in a loose ring beyond the grass. Trunks and branches
// are point strands, canopies are soft point blobs, and everything shares the
// grass material and the shared depth-of-field helper so the scene stays one
// world. Far trees are thinned and their survivors brightened to compensate.
const TREE_COUNT = 12;
const TRUNK_POINTS = 72;
const BRANCH_COUNT = 6;
const BRANCH_POINTS = 16;
const CLUSTER_COUNT = BRANCH_COUNT + 1;
const CLUSTER_POINTS = 520;
const SEED = 20261202;
const RING_MIN = 7;
const RING_MAX = 24;
const PATH_CLEARANCE = 6;

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSize;
  uniform float uDensity;
  uniform float uAnimalLight;
  uniform float uLightK;
  uniform vec3 uCenter;
  ${dofGlsl}
  attribute vec4 aParams;
  attribute vec2 aTreePos;
  attribute float aGold;
  varying float vBlur;
  varying float vGain;
  varying float vKind;
  varying float vBreathe;
  varying float vGold;
  varying float vLit;

  void main() {
    float phase = aParams.x;
    float kind = aParams.y;
    float rand = aParams.z;
    float sizeScale = aParams.w;

    if (rand > uDensity) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }

    // Thin whole trees with distance from the animal, then brighten survivors.
    float treeDist = distance(uCenter.xz, aTreePos);
    float keep = clamp(1.0 - 0.80 * smoothstep(6.0, 24.0, treeDist), 0.2, 1.0);
    float thinRand = fract(rand * 7.31 + aTreePos.x * 0.137 + aTreePos.y * 0.291);
    if (thinRand > keep) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }

    float height = clamp(position.y / 6.0, 0.0, 1.0);
    float amp = kind < 0.5 ? 0.04 : kind < 1.5 ? 0.10 : 0.18;
    amp *= 0.45 + 0.75 * height;
    float sway = sin(uTime * 0.9 + phase) + 0.5 * sin(uTime * 1.7 + phase * 1.3);
    float bob = cos(uTime * 0.6 + phase * 1.1);
    vec3 pos = position + vec3(sway * amp, bob * amp * 0.35, sway * amp * 0.6);

    vec4 view = modelViewMatrix * vec4(pos, 1.0);
    vec4 clip = projectionMatrix * view;
    if (clip.w <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }
    vec3 ndc = clip.xyz / clip.w;
    if (any(greaterThan(abs(ndc.xy), vec2(1.0)))) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }
    gl_Position = clip;

    float base = uSize * uPixelRatio * uProj * 2.0 / max(1.0, -view.z);
    float blur;
    gl_PointSize = clamp(dofSize(base * sizeScale, -view.z, blur), 1.0, 18.0);
    vBlur = blur;
    vGain = base * base / max(gl_PointSize * gl_PointSize, 1.0) / keep;
    vKind = kind;
    vGold = aGold;
    vBreathe = kind > 1.5 ? 0.78 + 0.22 * sin(uTime * 0.45 + phase * 2.0) : 1.0;
    float litDist = distance(uCenter.xz, pos.xz);
    vLit = exp(-litDist * litDist / uLightK);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uAccent;
  uniform float uAmount;
  uniform float uAnimalLight;
  varying float vBlur;
  varying float vGain;
  varying float vKind;
  varying float vBreathe;
  varying float vGold;
  varying float vLit;

  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    float core = 1.0 - smoothstep(0.1, 0.8, r);
    float disc = 1.0 - smoothstep(0.3, 1.0, r);
    float coverage = mix(core, disc, vBlur);
    float kindAlpha = vKind < 0.5 ? 0.55 : vKind < 1.5 ? 0.55 : 0.82;
    float alpha = coverage * kindAlpha * vBreathe * uAmount * 0.75;
    vec3 color = mix(uColor, uAccent, vGold);
    float lit = mix(1.0, 0.25 + 1.5 * vLit, uAnimalLight);
    gl_FragColor = vec4(color * vGain * 0.85 * lit, alpha);
  }
`;

export function makeForest(dof, palette) {
  const random = THREE.MathUtils.seededRandom;
  random(SEED);
  const positions = [];
  const params = [];
  const treePositions = [];
  const gold = [];

  const emit = (x, y, z, phase, kind, sizeScale, treeX, treeZ, isGold) => {
    positions.push(x, y, z);
    params.push(phase, kind, random(), sizeScale);
    treePositions.push(treeX, treeZ);
    gold.push(isGold ? 1 : 0);
  };

  let placed = 0;
  let attempts = 0;
  while (placed < TREE_COUNT && attempts < 600) {
    attempts += 1;
    const ring = placed < 8;
    const angle = ring
      ? (placed / 8) * Math.PI * 2 + (random() - 0.5) * 0.7
      : random() * Math.PI * 2;
    const radius = ring
      ? RING_MIN + random() * (RING_MAX - RING_MIN)
      : 9 + random() * 15;
    const x = Math.sin(angle) * radius;
    const z = Math.cos(angle) * radius;
    if (Math.abs(x) < PATH_CLEARANCE || Math.hypot(x, z) > 25) continue;
    placed += 1;

    const height = 5 + random() * 3.5;
    const leanAngle = random() * Math.PI * 2;
    const lean = 0.2 + random() * 0.4;
    const leanX = Math.cos(leanAngle) * lean;
    const leanZ = Math.sin(leanAngle) * lean;
    const treePhase = random() * Math.PI * 2;
    const trunk = (t) => ({
      x: x + leanX * t * t,
      y: t * height,
      z: z + leanZ * t * t,
    });

    for (let k = 0; k < TRUNK_POINTS; k += 1) {
      const t = k / (TRUNK_POINTS - 1);
      const p = trunk(t);
      emit(
        p.x + (random() - 0.5) * 0.10,
        p.y,
        p.z + (random() - 0.5) * 0.10,
        treePhase,
        0,
        1.5 - 0.5 * t,
        x,
        z,
        random() < 0.02,
      );
    }

    const endpoints = [];
    for (let b = 0; b < BRANCH_COUNT; b += 1) {
      const t0 = 0.45 + 0.45 * (b / (BRANCH_COUNT - 1)) + (random() - 0.5) * 0.08;
      const start = trunk(t0);
      const azimuth = random() * Math.PI * 2;
      const elevation = 0.35 + random() * 0.5;
      const length = 1.1 + random() * 1.4;
      const dx = Math.cos(azimuth) * Math.cos(elevation);
      const dy = Math.sin(elevation);
      const dz = Math.sin(azimuth) * Math.cos(elevation);
      for (let k = 0; k < BRANCH_POINTS; k += 1) {
        const s = k / (BRANCH_POINTS - 1);
        emit(
          start.x + dx * length * s + (random() - 0.5) * 0.06,
          start.y + dy * length * s - 0.35 * length * s * s + (random() - 0.5) * 0.06,
          start.z + dz * length * s + (random() - 0.5) * 0.06,
          treePhase + b * 0.9,
          1,
          1.0,
          x,
          z,
          false,
        );
      }
      endpoints.push({
        x: start.x + dx * length,
        y: start.y + dy * length - 0.35 * length,
        z: start.z + dz * length,
      });
    }
    endpoints.push(trunk(1));

    for (let c = 0; c < CLUSTER_COUNT; c += 1) {
      const center = endpoints[c];
      const clusterRadius = 0.55 + random() * 0.55;
      const phase = treePhase + c * 0.7;
      for (let k = 0; k < CLUSTER_POINTS; k += 1) {
        const u = random() * 2 - 1;
        const theta = random() * Math.PI * 2;
        const spread = Math.sqrt(Math.max(0, 1 - u * u));
        const rad = clusterRadius * Math.cbrt(random());
        emit(
          center.x + spread * Math.cos(theta) * rad,
          center.y + u * rad * 0.8,
          center.z + spread * Math.sin(theta) * rad,
          phase + (random() - 0.5) * 0.35,
          2,
          0.85 + random() * 0.45,
          x,
          z,
          random() < 0.03,
        );
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('aParams', new THREE.BufferAttribute(new Float32Array(params), 4));
  geometry.setAttribute('aTreePos', new THREE.BufferAttribute(new Float32Array(treePositions), 2));
  geometry.setAttribute('aGold', new THREE.BufferAttribute(new Float32Array(gold), 1));

  const uniforms = {
    ...dof,
    ...palette,
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uSize: { value: 6.2 },
    uDensity: { value: 0.6 },
    uAmount: { value: 0.6 },
    uAnimalLight: { value: 0.6 },
    uLightK: { value: 16.0 },
    uCenter: { value: new THREE.Vector3() },
    uColor: { value: new THREE.Color() },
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
  points.renderOrder = 2;

  return {
    points,
    update(time, subject) {
      uniforms.uTime.value = time;
      uniforms.uCenter.value.set(subject.x, 0, subject.z);
    },
    apply(settings, tint, pixelRatio) {
      const value = settings.forest;
      uniforms.uDensity.value = value;
      uniforms.uAmount.value = value;
      uniforms.uAnimalLight.value = settings.animalLight;
      uniforms.uColor.value.copy(tint);
      uniforms.uPixelRatio.value = pixelRatio;
      points.visible = value > 0;
    },
  };
}
