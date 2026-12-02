import * as THREE from 'three';
import { dofGlsl } from './dof.js';

const STEP_SLOTS = 16;
const STEP_LIFETIME = 2.5;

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
  ${dofGlsl}
  varying vec3 vWorld;
  varying float vViewZ;

  vec2 hash2(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
  }

  vec3 stones(vec2 p) {
    vec2 cell = floor(p);
    vec2 local = fract(p);
    float nearest = 8.0;
    float next = 8.0;
    vec2 stone = vec2(0.0);
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 side = vec2(float(x), float(y));
        vec2 delta = side + mix(vec2(0.16), vec2(0.84), hash2(cell + side)) - local;
        float distance2 = dot(delta, delta);
        if (distance2 < nearest) {
          next = nearest;
          nearest = distance2;
          stone = cell + side;
        } else {
          next = min(next, distance2);
        }
      }
    }
    return vec3(next - nearest, nearest, hash2(stone).x);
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
    vec3 rock = stones(world * vec2(5.9, 5.0));
    float edge = smoothstep(0.022, 0.135, rock.x);
    float exposure = exp(-0.34 * length((world - uSubject.xz) * vec2(1.0, 0.65)));
    float texture = mix(0.46, 1.48, rock.z) * edge * (1.0 - 0.24 * rock.y);
    float blur = clamp(cocPixels(vViewZ) / 6.0, 0.0, 1.0);
    texture = mix(texture, 0.85, blur * 0.7);
    vec3 color = vec3(0.0043, 0.0095, 0.0145) + vec3(0.010, 0.019, 0.026) * exposure * texture;
    float light = 0.0;

    for (int i = 0; i < ${STEP_SLOTS}; i++) {
      vec4 stepData = uSteps[i];
      float age = uTime - stepData.z;
      vec2 fromPaw = world - stepData.xy;
      float radius = length(fromPaw);
      if (age < 0.0 || age > ${STEP_LIFETIME.toFixed(1)} || radius > 1.65) continue;

      float size = mix(0.115, 0.145, stepData.w);
      float imprint = paw(fromPaw / vec2(size, size * 1.27)) * exp(-2.8 * age);
      float distanceToRing = (radius - age * 0.65) / (0.020 + age * 0.022);
      float ripple = exp(-distanceToRing * distanceToRing - 1.9 * age);
      float glow = exp(-radius * 7.0 - age * 2.2);
      light += stepData.w * (imprint * 0.65 + ripple * edge * 0.51 + glow * 0.14);
    }

    color += uTint * uFootfalls * light * mix(0.50, 1.0, texture);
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
    clear,
    stamp(point, strength, time) {
      steps[cursor].set(point.x, point.z, time, strength);
      cursor = (cursor + 1) % steps.length;
    },
    update(subject, time) {
      mesh.position.z = subject.z;
      uniforms.uSubject.value.copy(subject);
      uniforms.uTime.value = time;
    },
    apply(settings, tint) {
      uniforms.uTint.value.copy(tint);
      uniforms.uFootfalls.value = Number(settings.footfalls);
    },
  };
}
