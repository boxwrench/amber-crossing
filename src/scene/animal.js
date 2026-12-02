import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { pointVertex, pointFragment } from './point-shader.js';
import { makeOccluderMaterial } from './occluder.js';
import { dofGlsl } from './dof.js';

const MAX_POINTS = 72000;
const PATTERN_BASELINE_SCALE = 0.027;
const MANIFEST_URL = `${import.meta.env.BASE_URL}models/manifest.json`;

let manifestRequest = null;

export function getModelManifest() {
  manifestRequest ??= fetch(MANIFEST_URL)
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`Could not load the model manifest (HTTP ${response.status}).`);
      }
      try {
        return await response.json();
      } catch {
        throw new Error('Could not read the model manifest: it is not valid JSON.');
      }
    })
    .then((manifest) => {
      if (!manifest || !Array.isArray(manifest.components)) {
        throw new Error('The model manifest has no components list.');
      }
      return manifest;
    })
    .catch((error) => {
      manifestRequest = null;
      throw error;
    });
  return manifestRequest;
}

export async function listModels() {
  const manifest = await getModelManifest();
  return manifest.components
    .filter((entry) => entry.kind === 'skinned-animated')
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      selectors: [...new Set([...(entry.selectors ?? []), entry.id])],
      clip: entry.clip,
      animations: entry.animations ?? [],
    }));
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeModel(entry) {
  if (entry.kind !== 'skinned-animated') {
    throw new Error(`Model "${entry.id}" has kind "${entry.kind}"; the loader supports skinned-animated models only.`);
  }
  if (typeof entry.file !== 'string' || !entry.file) {
    throw new Error(`Model "${entry.id}" has no GLB file name.`);
  }
  if (!isFiniteNumber(entry.scale) || entry.scale <= 0) {
    throw new Error(`Model "${entry.id}" has an invalid scale; expected a positive number.`);
  }
  if (typeof entry.clip !== 'string' || !entry.clip) {
    throw new Error(`Model "${entry.id}" has no walk clip name.`);
  }

  const calibration = entry.calibration;
  if (!calibration || typeof calibration !== 'object') {
    throw new Error(`Model "${entry.id}" is missing its gait calibration.`);
  }
  const gaitFields = ['strideLength', 'pawHeight', 'tailZ', 'flankZ', 'flankHeight', 'flankWidth'];
  if (gaitFields.some((field) => !isFiniteNumber(calibration[field]))) {
    throw new Error(`Model "${entry.id}" has incomplete gait calibration.`);
  }
  if (
    !Array.isArray(calibration.contactPhases)
    || calibration.contactPhases.length !== 4
    || calibration.contactPhases.some((phase) => !isFiniteNumber(phase))
  ) {
    throw new Error(`Model "${entry.id}" needs four numeric contact phases (one per paw).`);
  }

  const pointParts = calibration.pointParts ?? null;
  if (
    pointParts !== null
    && (
      typeof pointParts !== 'object'
      || Array.isArray(pointParts)
      || Object.keys(pointParts).length === 0
      || Object.values(pointParts).some((fraction) => !isFiniteNumber(fraction) || fraction < 0)
    )
  ) {
    throw new Error(`Model "${entry.id}" has invalid pointParts fractions.`);
  }

  const eyeOffsets = calibration.eyeOffsets ?? [];
  if (
    !Array.isArray(eyeOffsets)
    || (eyeOffsets.length !== 0 && (
      eyeOffsets.length !== 2
      || eyeOffsets.some((offset) => (
        !Array.isArray(offset)
        || offset.length !== 3
        || offset.some((value) => !isFiniteNumber(value))
      ))
    ))
  ) {
    throw new Error(`Model "${entry.id}" has invalid eyeOffsets; expected two [x, y, z] offsets.`);
  }

  const hiddenMaterials = entry.eyes?.materials ?? [];
  if (!Array.isArray(hiddenMaterials) || hiddenMaterials.some((name) => typeof name !== 'string' || !name)) {
    throw new Error(`Model "${entry.id}" has invalid eyes.materials hints.`);
  }

  return {
    id: entry.id,
    file: entry.file,
    scale: entry.scale,
    clip: entry.clip,
    strideLength: calibration.strideLength,
    pawHeight: calibration.pawHeight,
    contactPhases: calibration.contactPhases,
    tailZ: calibration.tailZ,
    flankZ: calibration.flankZ,
    flankHeight: calibration.flankHeight,
    flankWidth: calibration.flankWidth,
    pointParts,
    hiddenMaterials,
    eyeOffsets,
  };
}

export async function resolveModel(selector) {
  const manifest = await getModelManifest();
  const matches = manifest.components.filter((entry) =>
    entry.id === selector || (entry.selectors ?? []).includes(selector));
  if (matches.length === 0) {
    const known = manifest.components.map((entry) => entry.id).join(', ');
    throw new Error(`Unknown model "${selector}". Available models: ${known}.`);
  }
  if (matches.length > 1) {
    const ids = matches.map((entry) => entry.id).join(', ');
    throw new Error(`Model selector "${selector}" is ambiguous: it matches ${ids}.`);
  }
  return normalizeModel(matches[0]);
}

const pawQuadrants = [
  { side: -1, end: -1 },
  { side:  1, end: -1 },
  { side: -1, end:  1 },
  { side:  1, end:  1 },
];

const eyeVertex = /* glsl */ `
  uniform float uSize;
  uniform float uPixelRatio;
  ${dofGlsl}
  varying float vBlur;
  varying float vGain;

  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * view;
    float base = uSize * uPixelRatio * uProj * 2.0 / max(1.0, -view.z);
    float blur;
    gl_PointSize = clamp(dofSize(base, -view.z, blur), 1.0, 12.0);
    vBlur = blur;
    vGain = base * base / max(gl_PointSize * gl_PointSize, 1.0);
  }
`;

const eyeFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying float vBlur;
  varying float vGain;

  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    float core = exp(-18.0 * r * r);
    float halo = 1.0 - smoothstep(0.2, 1.0, r);
    float alpha = core + halo * 0.35;
    gl_FragColor = vec4(uColor * uIntensity * vGain, alpha);
  }
`;

function makePointGeometry(geometry, pointCount) {
  const { position, uv, color, skinIndex, skinWeight } = geometry.attributes;
  const index = geometry.index;
  const triangleCount = (index ? index.count : position.count) / 3;
  const faces = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let area = 0;

  for (let face = 0; face < triangleCount; face++) {
    const start = face * 3;
    const corners = [start, start + 1, start + 2].map((i) => index ? index.getX(i) : i);
    a.fromBufferAttribute(position, corners[0]);
    b.fromBufferAttribute(position, corners[1]).sub(a);
    c.fromBufferAttribute(position, corners[2]).sub(a);
    const weight = b.cross(c).length();
    if (weight > 0) {
      area += weight;
      faces.push({ corners, area });
    }
  }

  const geometryOut = new THREE.BufferGeometry();
  function allocate(name, size) {
    const buffer = new Float32Array(pointCount * size);
    geometryOut.setAttribute(name, new THREE.BufferAttribute(buffer, size));
    return buffer;
  }
  const bary = allocate('position', 3);
  const uvSeed = allocate('aUvSeed', 4);
  const attributes = ['A', 'B', 'C'].map((suffix) => ({
    position: allocate(`aCorner${suffix}`, 3),
    joints: allocate(`aJoints${suffix}`, 4),
    weights: allocate(`aWeights${suffix}`, 4),
  }));

  const random = THREE.MathUtils.seededRandom;
  random(3819);
  for (let i = 0; i < pointCount; i++) {
    const target = random() * area;
    let low = 0;
    let high = faces.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (faces[mid].area < target) low = mid + 1;
      else high = mid;
    }

    const s = Math.sqrt(random());
    const t = random();
    const weights = [1 - s, s * (1 - t), s * t];
    bary.set(weights, i * 3);
    let u = 0;
    let v = 0;
    let luminance = 0;
    faces[low].corners.forEach((vertex, corner) => {
      const out = attributes[corner];
      out.position.set([position.getX(vertex), position.getY(vertex), position.getZ(vertex)], i * 3);
      out.joints.set([skinIndex.getX(vertex), skinIndex.getY(vertex), skinIndex.getZ(vertex), skinIndex.getW(vertex)], i * 4);
      out.weights.set([skinWeight.getX(vertex), skinWeight.getY(vertex), skinWeight.getZ(vertex), skinWeight.getW(vertex)], i * 4);
      u += uv ? uv.getX(vertex) * weights[corner] : 0;
      v += uv ? uv.getY(vertex) * weights[corner] : 0;
      if (color) {
        const value = 0.2126 * color.getX(vertex) + 0.7152 * color.getY(vertex) + 0.0722 * color.getZ(vertex);
        luminance += value * weights[corner];
      }
    });
    uvSeed.set([u, v, random(), luminance], i * 4);
  }
  return geometryOut;
}

export async function loadAnimal(kind, dof, palette) {
  const model = await resolveModel(kind);
  let gltf;
  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${model.file}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not load ${model.file}: ${detail}`);
  }
  const walk = THREE.AnimationClip.findByName(gltf.animations, model.clip);
  if (!walk) {
    throw new Error(`Model "${model.id}" has no "${model.clip}" animation clip.`);
  }
  const root = gltf.scene;
  const meshes = [];
  const materialNames = new Set();
  root.traverse((object) => {
    if (!object.isSkinnedMesh) return;
    materialNames.add(object.material.name);
    if (model.hiddenMaterials.includes(object.material.name)) {
      object.visible = false;
      return;
    }
    meshes.push(object);
  });
  for (const name of model.hiddenMaterials) {
    if (!materialNames.has(name)) {
      console.warn(`Model "${model.id}": eyes material "${name}" was not found; nothing hidden.`);
    }
  }
  const [body] = meshes;
  if (!body) {
    throw new Error(`Model "${model.id}" has no visible skinned mesh.`);
  }
  root.scale.setScalar(model.scale);

  const bones = body.skeleton;
  bones.computeBoneTexture();
  const uniforms = {
    ...dof,
    ...palette,
    uBones: { value: bones.boneMatrices.subarray(0, bones.bones.length * 16) },
    uTime: { value: 0 },
    uSize: { value: 1 },
    uPixelRatio: { value: 1 },
    uPulse: { value: 1 },
    uEnergy: { value: 1 },
    uColor: { value: new THREE.Color() },
    uPatternScale: { value: model.scale / PATTERN_BASELINE_SCALE },
  };
  const ghostStrength = { value: 0 };
  const vertexShader = pointVertex(bones.bones.length);

  body.geometry.computeBoundingBox();
  const bodyHeight = body.geometry.boundingBox.max.y - body.geometry.boundingBox.min.y;
  const occluders = [];
  const occluderFor = (mesh) => {
    if (!mesh.geometry.hasAttribute('normal')) mesh.geometry.computeVertexNormals();
    const material = makeOccluderMaterial(
      bones.bones.length,
      uniforms.uBones,
      mesh,
      bodyHeight * 0.0015,
      uniforms.uColor,
    );
    occluders.push(material);
    return material;
  };

  const parts = meshes.map((mesh) => {
    const sourceMaterial = mesh.material;
    const occluder = occluderFor(mesh);
    mesh.material = occluder;
    mesh.frustumCulled = false;
    const fraction = model.pointParts ? model.pointParts[sourceMaterial.name] : 1;
    if (!fraction) return { mesh, sourceMaterial, occluder };

    const pointMaterial = {
      uniforms: {
        ...uniforms,
        uBind: { value: mesh.bindMatrix },
        uBindInverse: { value: mesh.bindMatrixInverse },
        uFur: { value: sourceMaterial.map },
      },
      defines: mesh.geometry.hasAttribute('color') ? { VERTEX_MARKINGS: 1 } : {},
      vertexShader,
      fragmentShader: pointFragment,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    };
    const geometry = makePointGeometry(mesh.geometry, Math.floor(MAX_POINTS * fraction));
    const points = new THREE.Points(geometry, new THREE.ShaderMaterial(pointMaterial));
    points.frustumCulled = false;
    points.renderOrder = 2;

    const ghostPoints = new THREE.Points(geometry, new THREE.ShaderMaterial({
      ...pointMaterial,
      uniforms: { ...pointMaterial.uniforms, uGhostLight: ghostStrength },
      defines: { ...pointMaterial.defines, GHOST_LAYER: 1 },
      // The opaque mesh occludes the main pass. This pass draws only occluded points.
      depthFunc: THREE.GreaterDepth,
    }));
    ghostPoints.frustumCulled = false;
    ghostPoints.renderOrder = 1;
    mesh.add(ghostPoints, points);
    return { mesh, sourceMaterial, occluder, geometry, points, ghostPoints, fraction };
  });

  const position = body.geometry.attributes.position;
  const paws = pawQuadrants.map((paw, index) => ({
    ...paw,
    phase: model.contactPhases[index],
    vertices: [],
  }));
  const tail = [];
  const flank = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (y < model.pawHeight) {
      const paw = paws.find(({ side, end }) => side * x > 0 && end * z > 0);
      if (paw) paw.vertices.push(i);
    }
    if (z < model.tailZ) tail.push(i);
    else if (z < model.flankZ && y > model.flankHeight && Math.abs(x) > model.flankWidth) flank.push(i);
  }

  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(walk).play();
  const headBone = bones.bones.find((bone) => /head/i.test(bone.name));
  const vertex = new THREE.Vector3();
  const contact = new THREE.Vector3();
  let lastWalkTime = 0;
  let headLookEnabled = true;

  const eyeOffsets = model.eyeOffsets ?? [];
  const faceLocal = new THREE.Vector3();
  if (eyeOffsets.length === 2) {
    faceLocal
      .set(
        (eyeOffsets[0][0] + eyeOffsets[1][0]) * 0.5,
        (eyeOffsets[0][1] + eyeOffsets[1][1]) * 0.5,
        (eyeOffsets[0][2] + eyeOffsets[1][2]) * 0.5,
      )
      .normalize();
  }
  const eyeRadius = bodyHeight * model.scale * 0.025;
  const eyeWorld = [new THREE.Vector3(), new THREE.Vector3()];
  const eyeUniforms = {
    ...dof,
    uSize: { value: 3.2 },
    uPixelRatio: { value: 1 },
    uIntensity: { value: 2.0 },
    uColor: { value: new THREE.Color() },
  };
  let eyePoints = null;
  if (headBone && eyeOffsets.length === 2) {
    const eyeGeometry = new THREE.BufferGeometry();
    eyeGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      ...eyeOffsets[0], ...eyeOffsets[1],
    ]), 3));
    eyePoints = new THREE.Points(eyeGeometry, new THREE.ShaderMaterial({
      uniforms: eyeUniforms,
      vertexShader: eyeVertex,
      fragmentShader: eyeFragment,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    eyePoints.frustumCulled = false;
    eyePoints.renderOrder = 3;
    headBone.add(eyePoints);
  }

  function pose(walkTime) {
    root.position.z = walkTime * model.strideLength * model.scale / walk.duration;
    mixer.setTime(walkTime % walk.duration);
    root.updateMatrixWorld(true);
    bones.update();
  }

  const headWorldPos = new THREE.Vector3();
  const faceDir = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  const parentQuat = new THREE.Quaternion();
  const parentInverse = new THREE.Quaternion();
  const headWorldQuat = new THREE.Quaternion();
  const delta = new THREE.Quaternion();
  const identity = new THREE.Quaternion();
  const adjusted = new THREE.Quaternion();
  const MAX_HEAD_ANGLE = 0.65;

  // Rotate the head bone so its face aims at the camera, clamped to a small
  // arc so the neck never twists unnaturally.
  function applyHeadLook(cameraPosition) {
    if (!headBone || faceLocal.lengthSq() === 0) return;
    headBone.getWorldPosition(headWorldPos);
    headBone.getWorldQuaternion(headWorldQuat);
    faceDir.copy(faceLocal).applyQuaternion(headWorldQuat).normalize();
    camDir.copy(cameraPosition).sub(headWorldPos).normalize();
    delta.setFromUnitVectors(faceDir, camDir);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(delta.w)));
    if (angle > MAX_HEAD_ANGLE) delta.slerp(identity, 1 - MAX_HEAD_ANGLE / angle);
    headBone.parent.getWorldQuaternion(parentQuat);
    parentInverse.copy(parentQuat).invert();
    adjusted.copy(delta).multiply(parentQuat).multiply(headBone.quaternion).premultiply(parentInverse);
    headBone.quaternion.copy(adjusted);
    headBone.updateMatrixWorld(true);
    bones.update();
  }

  function update(time, walkTime, onStep, cameraPosition) {
    for (const paw of paws) {
      const previousCycle = Math.floor(lastWalkTime / walk.duration - paw.phase);
      const currentCycle = Math.floor(walkTime / walk.duration - paw.phase);
      if (currentCycle <= previousCycle) continue;

      // Sample the exact keyed touchdown even if a rendered frame went past it.
      pose((currentCycle + paw.phase) * walk.duration);
      contact.set(0, 0, 0);
      for (const index of paw.vertices) contact.add(body.getVertexPosition(index, vertex));
      contact.divideScalar(paw.vertices.length);
      body.localToWorld(contact);
      onStep(contact, paw.end > 0 ? 1 : 0.72);
    }
    pose(walkTime);
    if (cameraPosition && headLookEnabled) applyHeadLook(cameraPosition);
    lastWalkTime = walkTime;
    uniforms.uTime.value = time;
    if (eyePoints) {
      for (let i = 0; i < 2; i++) {
        eyeWorld[i].set(...eyeOffsets[i]).applyMatrix4(headBone.matrixWorld);
      }
      for (const material of occluders) {
        material.uniforms.uEyeL.value.copy(eyeWorld[0]);
        material.uniforms.uEyeR.value.copy(eyeWorld[1]);
      }

    }
  }

  function apply(settings, pixelRatio, tint) {
    uniforms.uSize.value = settings.size;
    uniforms.uPixelRatio.value = pixelRatio;
    uniforms.uEnergy.value = settings.energy;
    uniforms.uPulse.value = settings.pulse;
    uniforms.uAperture.value = settings.aperture;
    uniforms.uAccentAmount.value = settings.accent;
    uniforms.uColor.value.copy(tint);
    ghostStrength.value = settings.ghostLight;
    headLookEnabled = !settings.fixedHead;
    eyeUniforms.uPixelRatio.value = pixelRatio;
    eyeUniforms.uIntensity.value = settings.eyes * 2.0;
    eyeUniforms.uColor.value.copy(tint).lerp(new THREE.Color(1, 1, 1), 0.72);
    if (eyePoints) eyePoints.visible = settings.eyes > 0 && !settings.showMesh;
    for (const { mesh, sourceMaterial, occluder, geometry, points, ghostPoints, fraction } of parts) {
      mesh.material = settings.showMesh ? sourceMaterial : occluder;
      occluder.uniforms.uEyeRadius.value = settings.eyes > 0 && !settings.showMesh ? eyeRadius : 0;
      if (!points) continue;
      geometry.setDrawRange(0, Math.floor(settings.density * fraction));
      points.visible = !settings.showMesh;
      ghostPoints.visible = points.visible && settings.ghostLight > 0;
    }
  }

  function sampleSparkOrigin(seed, target) {
    const fromTail = seed < 0.76;
    const vertices = fromTail ? tail : flank;
    const fraction = fromTail ? seed / 0.76 : (seed - 0.76) / 0.24;
    body.getVertexPosition(vertices[Math.floor(fraction * vertices.length)], target);
    body.localToWorld(target);
  }

  pose(0);
  return {
    kind,
    root,
    update,
    apply,
    sampleSparkOrigin,
    getHeadPosition(target) {
      return headBone ? headBone.getWorldPosition(target) : body.getWorldPosition(target);
    },
    reset(walkTime = 0) { lastWalkTime = walkTime; },
  };
}
