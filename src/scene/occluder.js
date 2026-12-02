import * as THREE from 'three';
import { BONE_TEXTURE_UNIFORM } from './bone-skinning.js';

const vertexShader = (skinning) => /* glsl */ `
  ${skinning.glsl}
  uniform mat4 uBind;
  uniform mat4 uBindInverse;
  uniform float uPush;

  vec3 skin(vec3 corner, vec4 joints, vec4 weights) {
    vec4 p = uBind * vec4(corner, 1.0);
    vec4 posed = (boneMatrix(joints.x) * p) * weights.x
               + (boneMatrix(joints.y) * p) * weights.y
               + (boneMatrix(joints.z) * p) * weights.z
               + (boneMatrix(joints.w) * p) * weights.w;
    return (uBindInverse * posed).xyz;
  }

  vec3 skinNormal(vec3 normal, vec4 joints, vec4 weights) {
    vec4 p = uBind * vec4(normal, 0.0);
    vec4 posed = (boneMatrix(joints.x) * p) * weights.x
               + (boneMatrix(joints.y) * p) * weights.y
               + (boneMatrix(joints.z) * p) * weights.z
               + (boneMatrix(joints.w) * p) * weights.w;
    return (uBindInverse * posed).xyz;
  }

  varying vec3 vWorld;
  varying vec3 vNormal;

  void main() {
    vec3 posed = skin(position, skinIndex, skinWeight);
    vec3 normal = normalize(skinNormal(normal, skinIndex, skinWeight));
    posed -= normal * uPush;
    vec4 world = modelMatrix * vec4(posed, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uEyeL;
  uniform vec3 uEyeR;
  uniform float uEyeRadius;
  varying vec3 vWorld;
  varying vec3 vNormal;

  void main() {
    if (uEyeRadius > 0.0 && (distance(vWorld, uEyeL) < uEyeRadius || distance(vWorld, uEyeR) < uEyeRadius)) {
      discard;
    }
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), viewDir)), 3.0);
    gl_FragColor = vec4(uColor * fresnel * 0.55, 1.0);
  }
`;

export function makeOccluderMaterial(skinning, bonesUniform, boneTextureUniform, mesh, push, colorUniform) {
  const uniforms = {
    uBind: { value: mesh.bindMatrix },
    uBindInverse: { value: mesh.bindMatrixInverse },
    uPush: { value: push },
    uColor: colorUniform,
    uEyeL: { value: new THREE.Vector3(1e9, 0, 0) },
    uEyeR: { value: new THREE.Vector3(1e9, 0, 0) },
    uEyeRadius: { value: 0 },
  };
  if (skinning.useTexture) uniforms[BONE_TEXTURE_UNIFORM] = boneTextureUniform;
  else uniforms.uBones = bonesUniform;
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertexShader(skinning),
    fragmentShader,
  });
}
