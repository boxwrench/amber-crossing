import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const fullscreen = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export class AtmospherePass extends Pass {
  constructor(camera, stamps) {
    super();
    this.enabled = false;
    const slots = stamps.value.length;
    this.layer = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });
    this.haze = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uCameraWorld: { value: camera.matrixWorld },
        uProjectionInverse: { value: camera.projectionMatrixInverse },
        uSubject: { value: new THREE.Vector3() },
        uSteps: stamps,
        uTint: { value: new THREE.Color() },
        uAmount: { value: 0 },
        uTime: { value: 0 },
        uFootfalls: { value: 1 },
      },
      vertexShader: fullscreen,
      fragmentShader: /* glsl */ `
        uniform mat4 uCameraWorld;
        uniform mat4 uProjectionInverse;
        uniform vec3 uSubject;
        uniform vec4 uSteps[${slots}];
        uniform vec3 uTint;
        uniform float uAmount;
        uniform float uTime;
        uniform float uFootfalls;
        varying vec2 vUv;

        void main() {
          vec4 view = uProjectionInverse * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 ray = normalize(mat3(uCameraWorld) * normalize(view.xyz));
          vec3 eye = uCameraWorld[3].xyz;

          // A low, broad veil sits along the horizon. It has no moving emitter.
          float horizon = exp(-abs(ray.y + 0.035) * 24.0);
          vec3 color = vec3(0.004, 0.009, 0.017) * horizon;
          if (ray.y < -0.002) {
            float distance = (0.09 - eye.y) / ray.y;
            if (distance > 0.0 && distance < 45.0) {
              vec2 ground = (eye + ray * distance).xz;
              vec2 offset = (ground - uSubject.xz) * vec2(1.0, 0.68);
              float pool = 0.010 * exp(-dot(offset, offset) / 16.0);
              float steps = 0.0;
              for (int i = 0; i < ${slots}; i++) {
                vec4 step = uSteps[i];
                float age = uTime - step.z;
                if (age < 0.0 || age > 1.3) continue;
                vec2 away = ground - step.xy;
                steps += 0.008 * step.w * exp(-dot(away, away) * 4.2 - age * 3.0);
              }
              color += uTint * (pool + steps * uFootfalls);
            }
          }
          gl_FragColor = vec4(color * uAmount, 1.0);
        }
      `,
    });
    this.composite = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tHaze: { value: this.layer.texture },
      },
      vertexShader: fullscreen,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform sampler2D tHaze;
        varying vec2 vUv;
        void main() {
          gl_FragColor = vec4(texture2D(tScene, vUv).rgb + texture2D(tHaze, vUv).rgb, 1.0);
        }
      `,
    });
    this.quad = new FullScreenQuad(this.haze);
  }

  apply(amount, tint, footfalls) {
    this.enabled = amount > 0;
    const uniforms = this.haze.uniforms;
    uniforms.uAmount.value = amount;
    uniforms.uTint.value.copy(tint);
    uniforms.uFootfalls.value = Number(footfalls);
  }

  update(subject, time) {
    this.haze.uniforms.uSubject.value.copy(subject);
    this.haze.uniforms.uTime.value = time;
  }

  setSize(width, height) {
    this.layer.setSize(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2)));
  }

  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(this.layer);
    this.quad.material = this.haze;
    this.quad.render(renderer);

    this.composite.uniforms.tScene.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.material = this.composite;
    this.quad.render(renderer);
  }

  dispose() {
    this.layer.dispose();
    this.haze.dispose();
    this.composite.dispose();
    this.quad.dispose();
  }
}
