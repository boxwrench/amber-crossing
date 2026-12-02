import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export const streamMaskGlsl = /* glsl */ `
  float streamMask(vec2 world) {
    float center = 0.36 * sin(world.y * 0.62) + 0.20 * sin(world.y * 1.29 + 1.0);
    float shore = 1.62 + 0.22 * sin(world.y * 0.83 - 0.6);
    return 1.0 - smoothstep(shore - 0.36, shore + 0.20, abs(world.x - center));
  }
`;

export function makeWater(stamps, excluded) {
  const slots = stamps.value.length;
  const shader = {
    name: 'RiverReflection',
    uniforms: {
      color: { value: new THREE.Color() },
      tDiffuse: { value: null },
      textureMatrix: { value: new THREE.Matrix4() },
      uSteps: stamps,
      uTime: { value: 0 },
      uAmount: { value: 0 },
      uFootfalls: { value: 1 },
      uTexel: { value: new THREE.Vector2() },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vReflection;
      varying vec3 vWorld;

      void main() {
        vec4 local = vec4(position, 1.0);
        vWorld = (modelMatrix * local).xyz;
        vReflection = textureMatrix * local;
        gl_Position = projectionMatrix * modelViewMatrix * local;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec4 uSteps[${slots}];
      uniform vec2 uTexel;
      uniform float uTime;
      uniform float uAmount;
      uniform float uFootfalls;
      varying vec4 vReflection;
      varying vec3 vWorld;
      ${streamMaskGlsl}

      void main() {
        float bank = streamMask(vWorld.xz);
        if (bank <= 0.0) discard;

        vec2 distortion = vec2(
          0.0018 * sin(10.0 * vWorld.z + 3.0 * vWorld.x - 1.4 * uTime),
          0.0012 * sin(8.0 * vWorld.x - 4.0 * vWorld.z + uTime)
        );
        for (int i = 0; i < ${slots}; i++) {
          vec4 stepData = uSteps[i];
          float age = uTime - stepData.z;
          if (age > 1.6 || age < 0.0) continue;
          vec2 displacement = vWorld.xz - stepData.xy;
          float distance = length(displacement);
          float ring = distance - age * 0.76;
          float envelope = exp(-ring * ring / 0.024 - age * 2.3);
          distortion += uFootfalls * stepData.w * 0.013 * envelope
                      * cos(ring * 31.0) * displacement / max(distance, 0.02);
        }

        vec2 uv = vReflection.xy / vReflection.w + distortion;
        vec2 blur = vec2(1.75 * uTexel.x, 0.7 * uTexel.y);
        vec3 reflected = 0.52 * texture2D(tDiffuse, uv).rgb
                       + 0.24 * (texture2D(tDiffuse, uv + blur).rgb + texture2D(tDiffuse, uv - blur).rgb);
        vec3 view = normalize(cameraPosition - vWorld);
        float grazing = pow(1.0 - abs(view.y), 2.0);
        float reflection = mix(0.16, 0.72, grazing);
        gl_FragColor = vec4(reflected, bank * uAmount * reflection);
      }
    `,
  };

  const mesh = new Reflector(new THREE.PlaneGeometry(5, 160), {
    shader,
    clipBias: 0.003,
    multisample: 0,
    textureWidth: 1,
    textureHeight: 1,
  });
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.038;
  mesh.material.transparent = true;
  mesh.material.depthWrite = false;
  mesh.material.blending = THREE.AdditiveBlending;
  mesh.visible = false;
  const uniforms = mesh.material.uniforms;
  uniforms.uSteps = stamps;
  const savedVisibility = new Array(excluded.length);
  const reflect = mesh.onBeforeRender;

  // The floor already contains the footfalls. Only reflect objects above the stream.
  mesh.onBeforeRender = function (...args) {
    for (let i = 0; i < excluded.length; i++) {
      savedVisibility[i] = excluded[i].visible;
      excluded[i].visible = false;
    }
    try {
      reflect.apply(this, args);
    } finally {
      for (let i = 0; i < excluded.length; i++) excluded[i].visible = savedVisibility[i];
    }
  };

  return {
    mesh,
    apply(amount, footfalls) {
      uniforms.uAmount.value = amount;
      uniforms.uFootfalls.value = Number(footfalls);
      mesh.visible = amount > 0;
    },
    update(time, z) {
      mesh.position.z = z;
      uniforms.uTime.value = time;
    },
    resize(width, height) {
      const scale = Math.min(0.42, 896 / width);
      const targetWidth = Math.max(1, Math.round(width * scale));
      const targetHeight = Math.max(1, Math.round(height * scale));
      mesh.getRenderTarget().setSize(targetWidth, targetHeight);
      uniforms.uTexel.value.set(1 / targetWidth, 1 / targetHeight);
    },
  };
}
