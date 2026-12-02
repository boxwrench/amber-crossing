import * as THREE from 'three';

export const GradeShader = {
  name: 'AmberGrade',
  uniforms: {
    tDiffuse: { value: null },
    uAmount: { value: 1 },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;

    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAmount;
    uniform float uTime;
    uniform vec2 uResolution;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
      vec2 fromCenter = vUv - 0.5;
      float radius = length(fromCenter);
      // RGB split: 0.2% of the offset from centre.
      vec2 split = fromCenter * 0.002 * uAmount;
      vec3 color;
      color.r = texture2D(tDiffuse, vUv + split).r;
      color.g = texture2D(tDiffuse, vUv).g;
      color.b = texture2D(tDiffuse, vUv - split).b;

      float vignette = mix(0.45, 1.0, 1.0 - smoothstep(0.2, 0.85, radius));
      color *= mix(1.0, vignette, uAmount);
      color = mix(color, max(color, vec3(0.06)), uAmount);

      float grain = hash(vUv * uResolution + vec2(uTime * 61.7, uTime * 83.3));
      color += (grain - 0.5) * 0.025 * uAmount;
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};
