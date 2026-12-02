import * as THREE from 'three';
import { dofGlsl } from './dof.js';

const COUNT = 60;

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uCount;
  uniform float uSize;
  ${dofGlsl}
  attribute vec4 aSeed;
  attribute float aIndex;
  varying float vBlur;
  varying float vGain;
  varying float vFlicker;

  void main() {
    if (aIndex >= uCount) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }
    float t = uTime;
    vec3 center = vec3((aSeed.x - 0.5) * 6.0, 0.25 + aSeed.y * 2.2, (aSeed.z - 0.5) * 8.0);
    vec3 drift = vec3(
      sin(t * (0.12 + aSeed.w * 0.20) + aSeed.x * 6.283) * 0.9,
      sin(t * (0.18 + aSeed.y * 0.20) + aSeed.y * 6.283) * 0.35,
      cos(t * (0.10 + aSeed.z * 0.20) + aSeed.z * 6.283) * 0.9
    );
    vec4 view = modelViewMatrix * vec4(center + drift, 1.0);
    gl_Position = projectionMatrix * view;
    // A few fireflies get a larger, softer bokeh disc; most stay small.
    float size = uSize * (0.55 + 0.85 * fract(aSeed.z * 5.71));
    if (aSeed.w > 0.86) size *= 1.7;
    float base = size * uPixelRatio * uProj * 2.0 / max(1.0, -view.z);
    float blur;
    gl_PointSize = clamp(dofSize(base, -view.z, blur), 1.0, 18.0);
    vBlur = blur;
    vGain = base * base / max(gl_PointSize * gl_PointSize, 1.0);
    vFlicker = 0.35 + 0.65 * (0.5 + 0.5 * sin(t * (0.8 + aSeed.w * 1.7) + aSeed.x * 40.0));
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uAccent;
  varying float vBlur;
  varying float vGain;
  varying float vFlicker;

  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    float core = exp(-9.0 * r * r);
    float halo = 1.0 - smoothstep(0.15, 1.0, r);
    float alpha = core + halo * 0.45;
    gl_FragColor = vec4(uAccent * vGain * vFlicker, alpha * vFlicker);
  }
`;

export function makeFireflies(dof, palette) {
  const seeds = new Float32Array(COUNT * 4);
  const indices = new Float32Array(COUNT);
  const random = THREE.MathUtils.seededRandom;
  random(25421);
  for (let i = 0; i < COUNT; i++) {
    seeds[i * 4 + 0] = random();
    seeds[i * 4 + 1] = random();
    seeds[i * 4 + 2] = random();
    seeds[i * 4 + 3] = random();
    indices[i] = i;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geometry.setAttribute('aIndex', new THREE.BufferAttribute(indices, 1));

  const uniforms = {
    ...dof,
    ...palette,
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uCount: { value: 32 },
    uSize: { value: 4.6 },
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
  points.renderOrder = 3;

  return {
    points,
    update(time, subject) {
      uniforms.uTime.value = time;
      points.position.z = subject.z;
    },
    apply(settings, pixelRatio) {
      const value = settings.fireflies;
      uniforms.uCount.value = value < 0.01 ? 0 : Math.floor(THREE.MathUtils.lerp(20, COUNT, value));
      uniforms.uPixelRatio.value = pixelRatio;
      points.visible = value > 0;
    },
  };
}
