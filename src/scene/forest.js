import * as THREE from 'three';
import { dofGlsl } from './dof.js';

// Dotted trees standing in a loose arc beyond the grass. Each tree is a dense
// bundle of vertical point strands (bright, so the trunk reads as a column),
// a flared base, a couple of branch strands, and soft leaf clusters that sway
// at the top. Everything shares the grass material and the shared depth-of-field
// helper so the scene stays one world. Far trees are thinned and their survivors
// brightened to compensate.
const TRUNK_STRANDS = 7;
const TRUNK_POINTS_PER_STRAND = 280;
const FLARE_POINTS = 300;
const BRANCH_COUNT = 2;
const BRANCH_POINTS = 300;
const CLUSTER_COUNT = 3;
const CLUSTER_POINTS = 1000;
const SEED = 20261202;

// Azimuth (degrees, x = sin, z = cos) and radius (metres) for each tree. The
// default camera looks toward azimuth ~224 deg, so the arc fills that wedge at
// depths from 6 m to 27 m; every tree keeps |x| >= 4 m from the walking line.
const TREES = [
  [205, 12], [212, 9], [218, 11], [224, 7.5], [230, 10],
  [236, 8], [242, 12], [248, 9], [254, 11], [260, 8],
  [210, 15], [222, 16], [234, 15], [246, 17], [258, 20],
];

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

    // Trunks keep more of their points than foliage when the density drops.
    float density = uDensity * (kind < 0.5 ? 0.85 : kind < 1.5 ? 1.0 : 1.1);
    if (rand > density) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }

    // Thin whole trees with distance from the animal, then brighten survivors.
    float treeDist = distance(uCenter.xz, aTreePos);
    float keep = clamp(1.0 - 0.60 * smoothstep(8.0, 26.0, treeDist), 0.4, 1.0);
    float thinRand = fract(rand * 7.31 + aTreePos.x * 0.137 + aTreePos.y * 0.291);
    if (thinRand > keep) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }

    float height = clamp(position.y / 6.0, 0.0, 1.0);
    float amp = kind < 0.5 ? 0.020 : kind < 1.5 ? 0.060 : 0.110;
    amp *= 0.40 + 0.80 * height;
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
    gl_PointSize = clamp(dofSize(base * sizeScale, -view.z, blur), 1.0, 22.0);
    vBlur = blur;
    float kindGain = kind < 0.5 ? 2.20 : kind < 1.5 ? 1.35 : 1.00;
    vGain = base * base / max(gl_PointSize * gl_PointSize, 1.0) / keep * kindGain;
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
    float kindAlpha = vKind < 0.5 ? 1.0 : vKind < 1.5 ? 0.90 : 0.65;
    float alpha = coverage * kindAlpha * vBreathe * uAmount * 0.75;
    vec3 color = mix(uColor, uAccent, vGold);
    float lit = mix(1.0, 0.35 + 1.4 * vLit, uAnimalLight);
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

  for (const [angleDeg, radius] of TREES) {
    const angle = (angleDeg * Math.PI) / 180;
    const x = Math.sin(angle) * radius;
    const z = Math.cos(angle) * radius;

    // Near trees stay short enough to keep their crown in the default frame;
    // far trees grow taller so they still read at 20 m plus.
    const height = 3.0 + (radius / 22) * 3.0 + random() * 0.6;
    const leanAngle = random() * Math.PI * 2;
    const lean = 0.15 + random() * 0.35;
    const leanX = Math.cos(leanAngle) * lean;
    const leanZ = Math.sin(leanAngle) * lean;
    const treePhase = random() * Math.PI * 2;
    const trunk = (t) => ({
      x: x + leanX * t * t,
      y: t * height,
      z: z + leanZ * t * t,
    });
    const baseRadius = 0.09 + random() * 0.05;
    const flareRadius = 0.40 + random() * 0.25;
    const radiusAt = (t) => (
      baseRadius * (1.0 - t) + 0.035 * t + flareRadius * Math.pow(1.0 - t, 3.0)
    );

    for (let s = 0; s < TRUNK_STRANDS; s += 1) {
      const strandAngle = (s / TRUNK_STRANDS) * Math.PI * 2 + (random() - 0.5) * 0.5;
      const twist = (random() - 0.5) * 1.2;
      const phase = treePhase + s * 0.8;
      for (let k = 0; k < TRUNK_POINTS_PER_STRAND; k += 1) {
        const t = Math.min(1, (k + random() * 0.8) / TRUNK_POINTS_PER_STRAND);
        const p = trunk(t);
        const strandRadius = radiusAt(t) * (0.55 + 0.45 * random());
        const a = strandAngle + twist * t;
        emit(
          p.x + Math.cos(a) * strandRadius,
          p.y,
          p.z + Math.sin(a) * strandRadius,
          phase,
          0,
          1.25 - 0.40 * t,
          x,
          z,
          random() < 0.025,
        );
      }
    }

    for (let k = 0; k < FLARE_POINTS; k += 1) {
      const a = random() * Math.PI * 2;
      const rr = flareRadius * (0.55 + 0.65 * Math.sqrt(random()));
      const yy = random() * 0.55 * Math.max(0, 1 - rr / flareRadius);
      emit(
        x + Math.cos(a) * rr,
        yy,
        z + Math.sin(a) * rr,
        treePhase,
        0,
        1.5,
        x,
        z,
        random() < 0.04,
      );
    }

    const endpoints = [];
    for (let b = 0; b < BRANCH_COUNT; b += 1) {
      const t0 = 0.55 + 0.22 * b + (random() - 0.5) * 0.06;
      const start = trunk(Math.min(0.85, t0));
      const azimuth = random() * Math.PI * 2;
      const elevation = 0.55 + random() * 0.40;
      const length = 0.7 + random() * 0.6;
      const dx = Math.cos(azimuth) * Math.cos(elevation);
      const dy = Math.sin(elevation);
      const dz = Math.sin(azimuth) * Math.cos(elevation);
      for (let k = 0; k < BRANCH_POINTS; k += 1) {
        const s = k / (BRANCH_POINTS - 1);
        const droop = 0.18 * length * s * s;
        emit(
          start.x + dx * length * s + (random() - 0.5) * 0.05,
          start.y + dy * length * s - droop + (random() - 0.5) * 0.05,
          start.z + dz * length * s + (random() - 0.5) * 0.05,
          treePhase + b * 0.9,
          1,
          0.85 + random() * 0.3,
          x,
          z,
          random() < 0.02,
        );
      }
      endpoints.push({
        x: start.x + dx * length,
        y: start.y + dy * length - 0.18 * length,
        z: start.z + dz * length,
      });
    }
    endpoints.push(trunk(0.80 + random() * 0.10));

    for (let c = 0; c < CLUSTER_COUNT; c += 1) {
      const center = endpoints[c];
      const clusterRadius = 0.75 + random() * 0.75;
      const phase = treePhase + c * 0.7;
      for (let k = 0; k < CLUSTER_POINTS; k += 1) {
        const u = random() * 2 - 1;
        const theta = random() * Math.PI * 2;
        const spread = Math.sqrt(Math.max(0, 1 - u * u));
        const lobeAngle = Math.floor(random() * 3) * (Math.PI * 2 / 3) + random() * 0.5;
        const lobeDist = 0.45 * clusterRadius * random();
        const rad = clusterRadius * Math.cbrt(random());
        emit(
          center.x + spread * Math.cos(theta) * rad + Math.cos(lobeAngle) * lobeDist,
          center.y + u * rad * 0.62,
          center.z + spread * Math.sin(theta) * rad + Math.sin(lobeAngle) * lobeDist,
          phase + (random() - 0.5) * 0.35,
          2,
          1.0 + random() * 0.5,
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
    uSize: { value: 5.6 },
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
