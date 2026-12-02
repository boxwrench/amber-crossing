import { dofGlsl } from './dof.js';
import { boneSkinningGlsl } from './bone-skinning.js';

export const pointVertex = (skinning) => /* glsl */ `
  ${skinning.glsl}
  uniform mat4 uBind;
  uniform mat4 uBindInverse;
  uniform sampler2D uFur;
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uPulse;
  uniform float uPatternScale;
  ${dofGlsl}

  attribute vec3 aCornerA, aCornerB, aCornerC;
  attribute vec4 aJointsA, aJointsB, aJointsC;
  attribute vec4 aWeightsA, aWeightsB, aWeightsC;
  attribute vec4 aUvSeed;

  varying float vEnergy;
  varying float vSeed;
  varying float vBlur;
  #ifdef GHOST_LAYER
    varying float vWave;
  #endif

  vec3 skin(vec3 corner, vec4 joints, vec4 weights) {
    vec4 p = uBind * vec4(corner, 1.0);
    vec4 posed = (boneMatrix(joints.x) * p) * weights.x
               + (boneMatrix(joints.y) * p) * weights.y
               + (boneMatrix(joints.z) * p) * weights.z
               + (boneMatrix(joints.w) * p) * weights.w;
    return (uBindInverse * posed).xyz;
  }

  void main() {
    // The position attribute stores barycentric coordinates within a sampled triangle.
    vec3 a = skin(aCornerA, aJointsA, aWeightsA);
    vec3 b = skin(aCornerB, aJointsB, aWeightsB);
    vec3 c = skin(aCornerC, aJointsC, aWeightsC);
    vec3 posed = a * position.x + b * position.y + c * position.z;
    vec4 view = modelViewMatrix * vec4(posed, 1.0);
    gl_Position = projectionMatrix * view;

    vec3 normal = normalize(normalMatrix * cross(b - a, c - a));
    float facing = max(dot(normal, normalize(-view.xyz)), 0.0);
    float rim = pow(1.0 - facing, 3.0);
    vec3 fur = texture2D(uFur, aUvSeed.xy).rgb;
    float luminance = dot(fur, vec3(0.2126, 0.7152, 0.0722));
    #ifdef VERTEX_MARKINGS
      luminance = 0.35 * luminance + 0.65 * aUvSeed.w;
    #endif
    float marking = smoothstep(0.17, 0.76, luminance);
    vec3 pattern = posed * uPatternScale;
    float wave = 0.5 + 0.5 * sin(pattern.z * 0.105 - uTime * 4.0 + sin(pattern.y * 0.15));
    #ifdef GHOST_LAYER
      vWave = wave;
    #endif
    float shimmer = 0.75 + 0.25 * sin(uTime * 3.5 + aUvSeed.z * 84.0);
    vSeed = aUvSeed.z;
    vEnergy = (0.22 + rim * 0.55 + marking * 0.72 + pow(wave, 5.0) * uPulse * 0.55) * shimmer;

    float perspective = uProj * 2.06 / max(1.25, -view.z);
    float size = mix(0.65, 1.3, vSeed * vSeed) + step(0.988, vSeed) * 0.5;
    float basePixels = clamp(uSize * uPixelRatio * size * perspective, 1.0, 14.0);
    float blur;
    gl_PointSize = clamp(dofSize(basePixels, -view.z, blur), 1.0, 28.0);
    vBlur = blur;
    vEnergy *= basePixels * basePixels / max(gl_PointSize * gl_PointSize, 1.0);
  }
`;

export const pointFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uHot;
  uniform vec3 uAccent;
  uniform float uAccentAmount;
  uniform float uEnergy;
  varying float vEnergy;
  varying float vSeed;
  varying float vBlur;
  #ifdef GHOST_LAYER
    uniform float uGhostLight;
    varying float vWave;
  #endif

  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    float core = 1.0 - smoothstep(0.24, 0.97, r);
    float disc = 1.0 - smoothstep(0.35, 1.0, r);
    float coverage = mix(core, disc, vBlur);
    #ifdef GHOST_LAYER
      float glow = clamp(vEnergy, 0.0, 1.0) * (0.35 + 0.65 * vWave * vWave);
      gl_FragColor = vec4(uColor * uEnergy * glow, coverage * uGhostLight * 0.72);
    #else
      float spark = step(0.985, vSeed);
      float accent = step(1.0 - 0.14 * uAccentAmount, vSeed);
      vec3 color = mix(uColor, uHot, clamp(vEnergy * 0.27 + 0.56 * spark, 0.0, 0.84));
      color = mix(color, uAccent, accent);
      gl_FragColor = vec4(color * uEnergy * (vEnergy + 1.7 * spark), coverage * (0.68 + 0.29 * spark));
    #endif
  }
`;
