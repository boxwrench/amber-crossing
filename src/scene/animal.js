import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { pointVertex, pointFragment } from './point-shader.js';
import { makeOccluderMaterial } from './occluder.js';
import { boneSkinningGlsl, BONE_TEXTURE_UNIFORM } from './bone-skinning.js';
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
  const hasScale = isFiniteNumber(entry.scale) && entry.scale > 0;
  const hasFitLength = isFiniteNumber(entry.fitLength) && entry.fitLength > 0;
  if (!hasScale && !hasFitLength) {
    throw new Error(`Model "${entry.id}" has no valid scale or fitLength; expected a positive number.`);
  }
  if (typeof entry.clip !== 'string') {
    throw new Error(`Model "${entry.id}" has no walk clip name.`);
  }

  const calibration = entry.calibration;
  if (!calibration || typeof calibration !== 'object') {
    throw new Error(`Model "${entry.id}" is missing its gait calibration.`);
  }
  const gaitFields = ['tailZ', 'flankZ', 'flankHeight', 'flankWidth'];
  if (gaitFields.some((field) => !isFiniteNumber(calibration[field]))) {
    throw new Error(`Model "${entry.id}" has incomplete gait calibration.`);
  }
  if (calibration.strideLength !== undefined && !isFiniteNumber(calibration.strideLength)) {
    throw new Error(`Model "${entry.id}" has an invalid strideLength; expected a number.`);
  }
  if (calibration.pawHeight !== undefined && !isFiniteNumber(calibration.pawHeight)) {
    throw new Error(`Model "${entry.id}" has an invalid pawHeight; expected a number.`);
  }
  if (
    calibration.contactPhases !== undefined
    && (
      !Array.isArray(calibration.contactPhases)
      || calibration.contactPhases.length !== 4
      || calibration.contactPhases.some((phase) => !isFiniteNumber(phase))
    )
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
    fitLength: entry.fitLength,
    clip: entry.clip,
    strideLength: calibration.strideLength ?? null,
    pawHeight: calibration.pawHeight ?? null,
    contactPhases: calibration.contactPhases ?? null,
    tailZ: calibration.tailZ,
    flankZ: calibration.flankZ,
    flankHeight: calibration.flankHeight,
    flankWidth: calibration.flankWidth,
    pointParts,
    hiddenMaterials,
    eyeOffsets,
    glintScale: Number.isFinite(entry.eyes?.glintScale) && entry.eyes.glintScale > 0 ? entry.eyes.glintScale : 1,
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

function normalizeBoneName(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findBone(bones, name) {
  const normalized = normalizeBoneName(name);
  return bones.bones.find((bone) => bone.name.toLowerCase() === name.toLowerCase())
    ?? bones.bones.find((bone) => normalizeBoneName(bone.name) === normalized);
}

// Matches prefixed rig bones such as cat_bip-L-Hand, where the plain
// `hand.L`/`Hips` lookups do not apply.
function findRigBone(bones, name) {
  const normalized = normalizeBoneName(name);
  return bones.bones.find((bone) => normalizeBoneName(bone.name).endsWith(normalized)) ?? null;
}

function findHipsBone(bones) {
  return findBone(bones, 'hips') ?? findBone(bones, 'pelvis') ?? findRigBone(bones, 'pelvis');
}

function findPawBones(bones) {
  const sides = ['L', 'R'];
  const legacy = (kind) => sides.map((side) => (
    bones.bones.find((bone) => new RegExp(`^${kind}[^a-z]*${side}$`, 'i').test(bone.name)) ?? null
  ));
  const prefixed = (kind) => sides.map((side) => (
    bones.bones.find((bone) => new RegExp(`(?:^|[^a-z])${side}[^a-z]?${kind}$`, 'i').test(bone.name)) ?? null
  ));
  const fronts = legacy('hand').map((bone, index) => bone ?? prefixed('hand')[index]);
  const hinds = legacy('foot').map((bone, index) => bone ?? prefixed('foot')[index]);
  const paws = [...fronts, ...hinds];
  return {
    bones: paws.every(Boolean) ? paws : [],
    kinds: ['hand', 'hand', 'foot', 'foot'],
  };
}

function findNeckBones(bones) {
  const lower = findBone(bones, 'neck_01') ?? findBone(bones, 'neck1') ?? findRigBone(bones, 'neck1');
  const upper = findBone(bones, 'neck_02') ?? findBone(bones, 'neck2') ?? findRigBone(bones, 'neck2');
  if (lower || upper) return { lower, upper };
  const only = bones.bones.find((bone) => /neck/i.test(bone.name));
  return { lower: only ?? null, upper: null };
}

// Sample the walk clip once to recover the model's animated size, ground level
// and gait. The clip is the source of truth: stride comes from the no-slip body
// advance implied by each paw's stance travel, and touchdown phases come from
// the forward extreme of each paw relative to the hips.
function analyzeWalkClip(mixer, walk, root, bones, body) {
  const duration = walk.duration;
  const bounds = new THREE.Box3();
  const vertex = new THREE.Vector3();
  for (let frame = 0; frame < 6; frame++) {
    mixer.setTime((frame / 6) * duration);
    root.updateMatrixWorld(true);
    bones.update();
    const position = body.geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      body.getVertexPosition(i, vertex);
      body.localToWorld(vertex);
      bounds.expandByPoint(vertex);
    }
  }
  const size = bounds.getSize(new THREE.Vector3());

  const pawBones = findPawBones(bones);
  const hipsBone = findHipsBone(bones);
  let strideLength = null;
  let contactPhases = null;
  if (pawBones.bones.length === 4 && hipsBone) {
    const samples = 128;
    const relative = pawBones.bones.map(() => new Float32Array(samples + 1));
    const hipsZ = new Float32Array(samples + 1);
    const hipsPosition = new THREE.Vector3();
    const pawPosition = new THREE.Vector3();
    for (let i = 0; i <= samples; i++) {
      mixer.setTime((i / samples) * duration);
      root.updateMatrixWorld(true);
      bones.update();
      hipsBone.getWorldPosition(hipsPosition);
      hipsZ[i] = hipsPosition.z;
      for (let paw = 0; paw < 4; paw++) {
        pawBones.bones[paw].getWorldPosition(pawPosition);
        relative[paw][i] = pawPosition.z - hipsPosition.z;
      }
    }

    const forwardExtreme = (values) => {
      let maxIndex = 0;
      for (let i = 1; i <= samples; i++) if (values[i] > values[maxIndex]) maxIndex = i;
      const index = maxIndex % samples;
      const previous = values[(index - 1 + samples) % samples];
      const next = values[(index + 1) % samples];
      const denominator = previous - 2 * values[index] + next;
      let offset = 0;
      if (Math.abs(denominator) > 1e-12) offset = 0.5 * (previous - next) / denominator;
      offset = Math.max(-0.5, Math.min(0.5, offset));
      return (((index + offset) / samples) % 1 + 1) % 1;
    };
    const phases = relative.map(forwardExtreme);

    const net = hipsZ[samples] - hipsZ[0];
    if (Math.abs(net) > 1e-4 * Math.max(1e-6, size.z)) {
      // Root motion is baked into the clip; the loader does not bake it out,
      // so fall back to the manifest stride instead of double-moving the body.
      strideLength = null;
    } else {
      let travel = 0;
      let stanceTime = 0;
      for (let paw = 0; paw < 4; paw++) {
        const values = relative[paw];
        let maxIndex = 0;
        for (let i = 1; i <= samples; i++) if (values[i] > values[maxIndex]) maxIndex = i;
        const start = maxIndex % samples;
        let minIndex = start;
        for (let k = 1; k < samples; k++) {
          const index = (start + k) % samples;
          if (values[index] < values[minIndex]) minIndex = index;
        }
        const steps = (minIndex - start + samples) % samples;
        const distance = values[start] - values[minIndex];
        if (distance > 0 && steps > 0) {
          travel += distance;
          stanceTime += (steps / samples) * duration;
        }
      }
      if (stanceTime > 0) strideLength = duration * travel / stanceTime;
    }

    // The manifest quadrants are keyed off bind-pose X/Z signs, so map each
    // measured phase onto the quadrant its paw bone occupies in bind space.
    const bindPositions = pawBones.bones.map((bone) => {
      const index = bones.bones.indexOf(bone);
      const matrix = new THREE.Matrix4().copy(bones.boneInverses[index]).invert();
      return new THREE.Vector3().setFromMatrixPosition(matrix);
    });
    const usedPaws = new Set();
    contactPhases = pawQuadrants.map((quadrant) => {
      const match = bindPositions.findIndex((position, index) => {
        if (usedPaws.has(index)) return false;
        const side = Math.sign(position.x) || quadrant.side;
        const end = Math.sign(position.z) || quadrant.end;
        return side === quadrant.side && end === quadrant.end;
      });
      if (match >= 0) usedPaws.add(match);
      return match >= 0 ? phases[match] : null;
    });
    // Bind poses can be mid-stride (the classic cat's right hind paw starts
    // forward), leaving a quadrant unmatched. Fill those from the remaining
    // legs using their hand/foot kind for front/back and bind X for left/right.
    for (let quadrantIndex = 0; quadrantIndex < contactPhases.length; quadrantIndex += 1) {
      if (contactPhases[quadrantIndex] !== null) continue;
      const quadrant = pawQuadrants[quadrantIndex];
      let best = -1;
      let bestScore = -1;
      for (let paw = 0; paw < pawBones.bones.length; paw += 1) {
        if (usedPaws.has(paw)) continue;
        const sideScore = ((Math.sign(bindPositions[paw].x) || quadrant.side) === quadrant.side) ? 2 : 0;
        const endScore = ((pawBones.kinds[paw] === 'hand' ? 1 : -1) === quadrant.end) ? 1 : 0;
        if (sideScore + endScore > bestScore) {
          bestScore = sideScore + endScore;
          best = paw;
        }
      }
      if (best >= 0) {
        contactPhases[quadrantIndex] = phases[best];
        usedPaws.add(best);
      }
    }
  }

  return { length: size.z, minY: bounds.min.y, strideLength, contactPhases };
}

// Some exporters drop the final duplicate key of a cyclic clip, so the last
// stored frame is one step before the loop point and the mixer snaps back to
// frame zero. Detect that seam and append the first key at the next grid time
// so the missing frame is interpolated instead. Clips that already loop are
// left untouched.
function closeLoopSeam(clip) {
  if (clip.tracks.length === 0) return clip;
  let maxAngle = 0;
  let maxShift = 0;
  let step = null;
  let uniform = true;
  for (const track of clip.tracks) {
    const times = track.times;
    if (times.length < 2) {
      uniform = false;
      continue;
    }
    const lastStep = times[times.length - 1] - times[times.length - 2];
    if (step === null) step = lastStep;
    else if (Math.abs(lastStep - step) > 1e-5 * Math.max(1, Math.abs(step))) uniform = false;
    const size = track.getValueSize();
    const first = Array.from(track.values.slice(0, size));
    const last = Array.from(track.values.slice((times.length - 1) * size));
    if (track.name.endsWith('.quaternion')) {
      const length = Math.hypot(...first) * Math.hypot(...last) || 1;
      const dot = Math.min(1, Math.abs(first.reduce((sum, value, index) => sum + value * last[index], 0)) / length);
      maxAngle = Math.max(maxAngle, 2 * Math.acos(dot) * 180 / Math.PI);
    } else {
      maxShift = Math.max(maxShift, Math.hypot(...first.map((value, index) => value - last[index])));
    }
  }
  if (maxAngle < 0.5 && maxShift < 1e-3) return clip;
  if (!uniform || !(step > 0)) return clip;

  for (const track of clip.tracks) {
    const times = new Float32Array(track.times.length + 1);
    times.set(track.times);
    times[times.length - 1] = track.times[track.times.length - 1] + step;
    const size = track.getValueSize();
    const values = new Float32Array(track.values.length + size);
    values.set(track.values);
    values.set(track.values.slice(0, size), track.values.length);
    track.times = times;
    track.values = values;
  }
  clip.resetDuration();
  console.info(`[animal] closed a walk-cycle seam: "${clip.name}" now loops over ${clip.duration.toFixed(3)} s.`);
  return clip;
}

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

export async function loadAnimal(kind, dof, palette, renderer) {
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
  // The classic cat's clip is unnamed, so an empty manifest clip means "the
  // first clip in the file".
  const walk = (model.clip ? THREE.AnimationClip.findByName(gltf.animations, model.clip) : null)
    ?? gltf.animations[0];
  if (!walk) {
    throw new Error(`Model "${model.id}" has no animation clip.`);
  }
  closeLoopSeam(walk);
  const root = gltf.scene;
  const skinnedMeshes = [];
  const hiddenMeshes = [];
  const meshes = [];
  const materialNames = new Set();
  root.traverse((object) => {
    if (!object.isSkinnedMesh) return;
    skinnedMeshes.push(object);
    materialNames.add(object.material.name);
    if (model.hiddenMaterials.includes(object.material.name)) {
      object.visible = false;
      hiddenMeshes.push(object);
      return;
    }
    meshes.push(object);
  });
  for (const name of model.hiddenMaterials) {
    if (!materialNames.has(name)) {
      console.warn(`Model "${model.id}": eyes material "${name}" was not found; nothing hidden.`);
    }
  }
  if (meshes.length === 0) {
    throw new Error(`Model "${model.id}" has no visible skinned mesh.`);
  }
  // Many primitives can share one skin; use the largest as the body for vertex
  // classification and contact sampling.
  const body = meshes.reduce((largest, mesh) => (
    mesh.geometry.attributes.position.count > largest.geometry.attributes.position.count ? mesh : largest
  ), meshes[0]);

  // Models with several skins keep a separate joint list per primitive. Merge
  // them into one skeleton and remap each primitive's JOINTS_0 indices onto it,
  // so one bone texture drives every primitive. A model with a single shared
  // skeleton keeps its original skeleton untouched.
  let bones = body.skeleton;
  if (skinnedMeshes.some((mesh) => mesh.skeleton !== bones)) {
    const boneIndex = new Map();
    const boneList = [];
    const inverseList = [];
    const offsetsBySkeleton = new Map();
    const remappedGeometries = new Set();
    for (const mesh of skinnedMeshes) {
      const skeleton = mesh.skeleton;
      let offsets = offsetsBySkeleton.get(skeleton);
      if (!offsets) {
        offsets = new Map();
        for (let i = 0; i < skeleton.bones.length; i += 1) {
          const bone = skeleton.bones[i];
          if (!boneIndex.has(bone)) {
            boneIndex.set(bone, boneList.length);
            boneList.push(bone);
            inverseList.push(skeleton.boneInverses[i].clone());
          }
          offsets.set(i, boneIndex.get(bone));
        }
        offsetsBySkeleton.set(skeleton, offsets);
      }
      if (!remappedGeometries.has(mesh.geometry)) {
        const skinIndex = mesh.geometry.attributes.skinIndex;
        for (let vertex = 0; vertex < skinIndex.count; vertex += 1) {
          for (let component = 0; component < 4; component += 1) {
            skinIndex.setComponent(vertex, component, offsets.get(skinIndex.getComponent(vertex, component)));
          }
        }
        skinIndex.needsUpdate = true;
        remappedGeometries.add(mesh.geometry);
      }
    }
    bones = new THREE.Skeleton(boneList, inverseList);
    for (const mesh of skinnedMeshes) mesh.bind(bones, mesh.bindMatrix);
    console.info(
      `[animal] ${model.id}: merged ${skinnedMeshes.length} skins into ${bones.bones.length} bones.`,
    );
  }
  bones.computeBoneTexture();

  root.updateMatrixWorld(true);
  for (const mesh of skinnedMeshes) mesh.userData.bindWorld ??= mesh.matrixWorld.clone();

  // Face +Z. The head-to-hips direction is a stable facing signal for a
  // quadruped; rotate about Y whatever horizontal way it points.
  const headBone = findBone(bones, 'head') ?? findRigBone(bones, 'head')
    ?? bones.bones.find((bone) => /head/i.test(bone.name));
  const hipsBone = findHipsBone(bones);
  if (headBone && hipsBone) {
    const headPosition = headBone.getWorldPosition(new THREE.Vector3());
    const hipsPosition = hipsBone.getWorldPosition(new THREE.Vector3());
    const dx = headPosition.x - hipsPosition.x;
    const dz = headPosition.z - hipsPosition.z;
    if (dx * dx + dz * dz > 1e-8) {
      const angle = Math.atan2(dx, dz);
      if (Math.abs(angle) > 1e-4) root.rotation.y = -angle;
    }
    root.updateMatrixWorld(true);
  }

  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(walk).play();

  // Recover scale, ground level and gait from the clip instead of hardcoding
  // them per model.
  const analysis = analyzeWalkClip(mixer, walk, root, bones, body);
  const scale = model.fitLength ? model.fitLength / Math.max(analysis.length, 1e-6) : model.scale;
  const groundOffset = -analysis.minY * scale;
  root.scale.setScalar(scale);
  root.position.y = Math.abs(groundOffset) > 0.05 ? groundOffset : 0;
  root.updateMatrixWorld(true);

  const strideLength = analysis.strideLength ?? model.strideLength;
  const phases = Array.isArray(analysis.contactPhases)
    ? analysis.contactPhases.map((phase, index) => (
      isFiniteNumber(phase) ? phase : (model.contactPhases?.[index] ?? (index * 0.25 + 0.125) % 1)
    ))
    : model.contactPhases;
  if (!isFiniteNumber(strideLength)) {
    throw new Error(`Model "${model.id}" has no stride length and its walk clip could not be measured.`);
  }
  if (!Array.isArray(phases) || phases.length !== 4 || phases.some((phase) => !isFiniteNumber(phase))) {
    throw new Error(`Model "${model.id}" has no contact phases and its walk clip could not be measured.`);
  }

  // Bone matrices come from a float DataTexture on WebGL2 so the vertex shader
  // needs no uBones uniform array; the array is the fallback where texelFetch or
  // float textures are unavailable.
  const skinning = boneSkinningGlsl(renderer, bones.bones.length);
  console.info(
    `[animal] ${model.id}: ${bones.bones.length} bones, ` +
    `${skinning.vertexUniformVectors} vertex uniform vectors, ` +
    `bone matrices from ${skinning.useTexture ? 'texture' : `uniform array (${skinning.uniformBones} bones)`}.`,
  );
  const boneTexture = { value: bones.boneTexture };
  const bonesUniform = { value: bones.boneMatrices.subarray(0, skinning.uniformBones * 16) };
  const boneUniform = skinning.useTexture ? { [BONE_TEXTURE_UNIFORM]: boneTexture } : { uBones: bonesUniform };
  const uniforms = {
    ...dof,
    ...palette,
    ...boneUniform,
    uTime: { value: 0 },
    uSize: { value: 1 },
    uPixelRatio: { value: 1 },
    uPulse: { value: 1 },
    uEnergy: { value: 1 },
    uColor: { value: new THREE.Color() },
    uPatternScale: { value: scale / PATTERN_BASELINE_SCALE },
  };
  const ghostStrength = { value: 0 };
  const vertexShader = pointVertex(skinning);

  body.geometry.computeBoundingBox();
  const bodyHeight = body.geometry.boundingBox.max.y - body.geometry.boundingBox.min.y;
  const autoPawHeight = body.geometry.boundingBox.min.y + 0.05 * bodyHeight;
  const pawHeight = isFiniteNumber(model.pawHeight) ? Math.min(model.pawHeight, autoPawHeight) : autoPawHeight;
  console.info(
    `[animal] ${model.id}: stride ${(strideLength * scale).toFixed(3)} m, ` +
    `phases ${phases.map((phase) => phase.toFixed(3)).join(', ')}, paw height ${pawHeight.toFixed(2)}.`,
  );
  const occluders = [];
  const occluderFor = (mesh) => {
    if (!mesh.geometry.hasAttribute('normal')) mesh.geometry.computeVertexNormals();
    const material = makeOccluderMaterial(
      skinning,
      bonesUniform,
      boneTexture,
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
    const fraction = model.pointParts
      ? (model.pointParts[mesh.name] ?? model.pointParts[sourceMaterial.name] ?? 0)
      : 1;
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
    phase: phases[index],
    vertices: [],
  }));
  const tail = [];
  const flank = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (y < pawHeight) {
      const paw = paws.find(({ side, end }) => side * x > 0 && end * z > 0);
      if (paw) paw.vertices.push(i);
    }
    if (z < model.tailZ) tail.push(i);
    else if (z < model.flankZ && y > model.flankHeight && Math.abs(x) > model.flankWidth) flank.push(i);
  }

  const vertex = new THREE.Vector3();
  const contact = new THREE.Vector3();
  let lastWalkTime = 0;
  let headLookEnabled = true;

  // Prefer the model's eye bones when it has them: their bind-pose positions
  // are the exact glint and occluder-cut-out anchors. Without eye bones, use
  // explicit manifest offsets or derive them from a hidden eye mesh.
  const eyeBones = [findBone(bones, 'eye.L'), findBone(bones, 'eye.R')];
  const useEyeBones = Boolean(headBone && eyeBones[0] && eyeBones[1]);
  let eyeOffsets = model.eyeOffsets ?? [];
  let eyeFromMesh = false;
  if (useEyeBones) {
    const headBindInverse = bones.boneInverses[bones.bones.indexOf(headBone)];
    eyeOffsets = eyeBones.map((bone) => {
      const eyeBind = new THREE.Matrix4()
        .copy(bones.boneInverses[bones.bones.indexOf(bone)])
        .invert();
      return new THREE.Vector3()
        .setFromMatrixPosition(eyeBind)
        .applyMatrix4(headBindInverse)
        .toArray();
    });
  } else if (eyeOffsets.length !== 2 && hiddenMeshes.length > 0 && headBone) {
    const headBindInverse = bones.boneInverses[bones.bones.indexOf(headBone)];
    const groups = [[], []];
    const world = new THREE.Vector3();
    for (const mesh of hiddenMeshes) {
      const positions = mesh.geometry.attributes.position;
      for (let i = 0; i < positions.count; i += 1) {
        world.fromBufferAttribute(positions, i).applyMatrix4(mesh.userData.bindWorld);
        groups[world.x < 0 ? 0 : 1].push(world.clone());
      }
    }
    if (groups[0].length > 0 && groups[1].length > 0) {
      eyeOffsets = groups.map((group) => (
        group
          .reduce((sum, value) => sum.add(value), new THREE.Vector3())
          .divideScalar(group.length)
          .applyMatrix4(headBindInverse)
          .toArray()
      ));
      eyeFromMesh = true;
    }
  }
  const eyeSource = useEyeBones ? 'eye bones' : (eyeFromMesh ? 'eye mesh' : 'manifest offsets');
  console.info(
    `[animal] ${model.id}: eye glints from ${eyeSource}` +
    `${eyeOffsets.length === 2 ? ` at ${eyeOffsets.flat().map((v) => v.toFixed(3)).join(', ')}` : ''}.`,
  );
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
  const eyeRadius = bodyHeight * scale * 0.025;
  const eyeWorld = [new THREE.Vector3(), new THREE.Vector3()];
  const eyeLocalScratch = new THREE.Vector3();
  const eyeUniforms = {
    ...dof,
    uSize: { value: 3.2 * model.glintScale },
    uPixelRatio: { value: 1 },
    uIntensity: { value: 2.0 },
    uColor: { value: new THREE.Color() },
  };
  let eyePoints = null;
  let eyeGeometry = null;
  if (headBone && eyeOffsets.length === 2) {
    eyeGeometry = new THREE.BufferGeometry();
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
    root.position.z = walkTime * strideLength * scale / walk.duration;
    mixer.setTime(walkTime % walk.duration);
    root.updateMatrixWorld(true);
    bones.update();
  }

  const { lower: neckLower, upper: neckUpper } = findNeckBones(bones);
  const hasNeck = Boolean(neckLower || neckUpper);
  const headChain = [
    { bone: neckLower, share: neckLower ? (neckUpper ? 0.15 : 0.35) : 0 },
    { bone: neckUpper, share: neckUpper ? (neckLower ? 0.2 : 0.35) : 0 },
    { bone: headBone, share: hasNeck ? 0.65 : 1 },
  ].filter(({ bone, share }) => bone && share > 0);

  const headWorldPos = new THREE.Vector3();
  const faceDir = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  const parentQuat = new THREE.Quaternion();
  const parentInverse = new THREE.Quaternion();
  const headWorldQuat = new THREE.Quaternion();
  const delta = new THREE.Quaternion();
  const partial = new THREE.Quaternion();
  const identity = new THREE.Quaternion();
  const adjusted = new THREE.Quaternion();
  const MAX_HEAD_ANGLE = 0.65;

  // Rotate the head and a share of its neck bones so the face aims at the
  // camera, clamped to a small arc so the neck never twists unnaturally. The
  // shares sum to one about the same axis, so the head reaches the clamped
  // rotation while the neck bends with it. Ear and jaw bones are left alone.
  function applyHeadLook(cameraPosition) {
    if (!headBone || faceLocal.lengthSq() === 0) return;
    headBone.getWorldPosition(headWorldPos);
    headBone.getWorldQuaternion(headWorldQuat);
    faceDir.copy(faceLocal).applyQuaternion(headWorldQuat).normalize();
    camDir.copy(cameraPosition).sub(headWorldPos).normalize();
    delta.setFromUnitVectors(faceDir, camDir);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(delta.w)));
    if (angle > MAX_HEAD_ANGLE) delta.slerp(identity, 1 - MAX_HEAD_ANGLE / angle);
    for (const { bone, share } of headChain) {
      bone.parent.getWorldQuaternion(parentQuat);
      parentInverse.copy(parentQuat).invert();
      partial.copy(identity).slerp(delta, share);
      adjusted.copy(partial).multiply(parentQuat).multiply(bone.quaternion).premultiply(parentInverse);
      bone.quaternion.copy(adjusted);
    }
    root.updateMatrixWorld(true);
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
        if (useEyeBones) {
          eyeBones[i].getWorldPosition(eyeWorld[i]);
          eyeLocalScratch.copy(eyeWorld[i]);
          headBone.worldToLocal(eyeLocalScratch);
          eyeGeometry.attributes.position.setXYZ(i, eyeLocalScratch.x, eyeLocalScratch.y, eyeLocalScratch.z);
        } else {
          eyeWorld[i].set(...eyeOffsets[i]).applyMatrix4(headBone.matrixWorld);
        }
      }
      if (useEyeBones) eyeGeometry.attributes.position.needsUpdate = true;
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
    eyeUniforms.uIntensity.value = settings.eyes * 2.0 * model.glintScale;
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
