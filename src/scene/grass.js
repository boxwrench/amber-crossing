import * as THREE from 'three';
import { dofGlsl } from './dof.js';

// Phosphor's grass fade is 2.4 m at cat scale; ours is ~7.3x taller, so ~17 m.
const RADIUS = 15;
const CELL = 0.30;
const POINTS_PER_BLADE = 4;

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSize;
  uniform float uFadeRadius;
  uniform float uLightK;
  ${dofGlsl}
  attribute vec3 aRoot;
  attribute vec4 aParams;
  varying float vBlur;
  varying float vGain;
  varying float vFade;
  varying float vT;
  varying float vLit;

  void main() {
    float t = aParams.w;
    float phase = aParams.y;
    float side = aParams.z;
    vec3 root = aRoot;
    float sway = sin(uTime * 1.3 + root.x * 1.7 + phase)
               + 0.5 * sin(uTime * 2.1 + root.z * 2.3 + phase * 1.7);
    float bend = t * t;
    vec3 pos = root + vec3(
      sway * 0.10 * bend + side * 0.045 * t,
      aParams.x * t,
      cos(uTime * 1.1 + phase) * 0.06 * bend
    );
    vec4 view = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * view;
    float base = uSize * uPixelRatio * uProj * 2.0 / max(1.0, -view.z);
    float blur;
    gl_PointSize = clamp(dofSize(base, -view.z, blur), 1.0, 8.0);
    vBlur = blur;
    vGain = base * base / max(gl_PointSize * gl_PointSize, 1.0);
    vT = t;
    vFade = 1.0 - smoothstep(uFadeRadius * 0.5, uFadeRadius, length(root.xz));
    vLit = exp(-dot(root.xz, root.xz) / uLightK);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAmount;
  uniform float uAnimalLight;
  varying float vBlur;
  varying float vGain;
  varying float vFade;
  varying float vT;
  varying float vLit;

  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    float core = 1.0 - smoothstep(0.1, 0.8, r);
    float disc = 1.0 - smoothstep(0.3, 1.0, r);
    float coverage = mix(core, disc, vBlur);
    float alpha = coverage * vFade * (1.0 - vT * 0.35) * uAmount * 0.55;
    float lit = mix(1.0, 0.3 + 1.3 * vLit, uAnimalLight);
    gl_FragColor = vec4(uColor * vGain * 0.8 * lit, alpha);
  }
`;

export function makeGrass(dof) {
  const roots = [];
  const params = [];
  let blades = 0;
  for (let x = -RADIUS; x <= RADIUS; x += CELL) {
    for (let z = -RADIUS; z <= RADIUS; z += CELL) {
      const rootX = x + (Math.random() - 0.5) * CELL * 0.9;
      const rootZ = z + (Math.random() - 0.5) * CELL * 0.9;
      if (Math.hypot(rootX, rootZ) > RADIUS) continue;
      const height = 0.40 + Math.random() * 0.55;
      const phase = Math.random() * Math.PI * 2;
      const side = Math.random() - 0.5;
      blades++;
      for (let k = 0; k < POINTS_PER_BLADE; k++) {
        roots.push(rootX, -0.04, rootZ);
        params.push(height, phase, side, k / (POINTS_PER_BLADE - 1));
      }
    }
  }

  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  geometry.setAttribute('aRoot', new THREE.InstancedBufferAttribute(new Float32Array(roots), 3));
  geometry.setAttribute('aParams', new THREE.InstancedBufferAttribute(new Float32Array(params), 4));
  geometry.instanceCount = blades * POINTS_PER_BLADE;

  const uniforms = {
    ...dof,
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uSize: { value: 2.2 },
    uFadeRadius: { value: RADIUS },
    uAmount: { value: 0.5 },
    uAnimalLight: { value: 0.6 },
    uLightK: { value: 117.0 },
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
      points.position.x = subject.x;
      points.position.z = subject.z;
    },
    apply(settings, tint, pixelRatio) {
      uniforms.uAmount.value = settings.grass;
      uniforms.uAnimalLight.value = settings.animalLight;
      uniforms.uColor.value.copy(tint);
      uniforms.uPixelRatio.value = pixelRatio;
      points.visible = settings.grass > 0;
    },
  };
}
