import * as THREE from 'three';

export const makePaletteUniforms = () => ({
  uHot: { value: new THREE.Color(1.0, 0.97, 0.88) },
  uAccent: { value: new THREE.Color(1.0, 0.72, 0.22) },
  uAccentAmount: { value: 0.5 },
});
