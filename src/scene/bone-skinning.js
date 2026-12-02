// Bone skinning for the point and occluder shaders.
//
// A `uniform mat4 uBones[N]` array costs N * 4 vertex uniform vectors. Phones
// frequently expose only 64-256 of them, so a 107-bone rig (the sphynx cat)
// cannot be uploaded as uniforms everywhere. Reading the matrices from a
// DataTexture with texelFetch costs no uniform vectors at all and works for
// every model, so it is the preferred path.

export const BONE_TEXTURE_UNIFORM = 'uBoneTexture';

const textureSkinning = /* glsl */ `
  uniform sampler2D ${BONE_TEXTURE_UNIFORM};

  mat4 boneMatrix(float index) {
    int texel = int(index) * 4;
    int size = textureSize(${BONE_TEXTURE_UNIFORM}, 0).x;
    ivec2 xy = ivec2(texel % size, texel / size);
    vec4 c0 = texelFetch(${BONE_TEXTURE_UNIFORM}, xy, 0);
    vec4 c1 = texelFetch(${BONE_TEXTURE_UNIFORM}, xy + ivec2(1, 0), 0);
    vec4 c2 = texelFetch(${BONE_TEXTURE_UNIFORM}, xy + ivec2(2, 0), 0);
    vec4 c3 = texelFetch(${BONE_TEXTURE_UNIFORM}, xy + ivec2(3, 0), 0);
    return mat4(c0, c1, c2, c3);
  }
`;

const uniformSkinning = (boneCount) => /* glsl */ `
  uniform mat4 uBones[${boneCount}];

  mat4 boneMatrix(float index) {
    return uBones[int(index)];
  }
`;

const VECTOR_RESERVE = 96;

// Decide how the shaders receive bone matrices. `texelFetch` needs GLSL ES 3.00,
// which three.js only emits on a WebGL2 context, and a float texture must exist.
// Otherwise fall back to the uniform array, shrunk to fit the reported cap.
export function boneSkinningGlsl(renderer, boneCount, maxBones = 256) {
  const gl = renderer.getContext();
  const vertexUniformVectors = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) || 0;
  const webgl2 = renderer.capabilities.isWebGL2;
  const floatTextures = webgl2 || Boolean(gl.getExtension('OES_texture_float'));
  const textureCap = maxBones * 4;
  const useTexture = webgl2 && floatTextures && boneCount * 4 <= textureCap;
  const uniformBones = Math.max(1, Math.min(boneCount, Math.floor((vertexUniformVectors - VECTOR_RESERVE) / 4)));
  if (!useTexture && uniformBones < boneCount) {
    console.warn(
      `[bones] Only ${vertexUniformVectors} vertex uniform vectors: the uniform ` +
      `fallback can carry ${uniformBones} of ${boneCount} bones.`,
    );
  }
  return {
    glsl: useTexture ? textureSkinning : uniformSkinning(uniformBones),
    useTexture,
    boneCount,
    uniformBones,
    vertexUniformVectors,
  };
}
