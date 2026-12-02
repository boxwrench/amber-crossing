export const dofGlsl = /* glsl */ `
  uniform float uFocus;
  uniform float uAperture;
  uniform float uProj;

  float cocPixels(float viewZ) {
    return uAperture * abs(1.0 - uFocus / max(viewZ, 0.001));
  }

  // Widens a sprite from its base pixel size by its circle of confusion and
  // reports how blurred it is so the fragment can flatten the profile.
  float dofSize(float basePixels, float viewZ, out float blur) {
    float coc = cocPixels(viewZ);
    float size = sqrt(basePixels * basePixels + coc * coc);
    blur = clamp(coc / max(basePixels, 0.5), 0.0, 1.0);
    return size;
  }
`;

export const makeDofUniforms = () => ({
  uFocus: { value: 0 },
  uAperture: { value: 0 },
  uProj: { value: 1 },
});
