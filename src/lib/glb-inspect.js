const TRIANGLE_BUDGET = 30000;
const SIZE_BUDGET = 1000000;
const BONE_GUIDANCE = 64;
const TEXTURE_WARN_BYTES = 500000;
const LOOP_EPSILON = 1e-4;
const ROTATION_EPSILON = 1e-3;

const UNSUPPORTED_EXTENSIONS = new Set([
  'KHR_draco_mesh_compression',
  'EXT_meshopt_compression',
  'KHR_meshopt_compression',
]);

const COMPONENT_TYPES = new Map([
  [5120, 1],
  [5121, 1],
  [5122, 2],
  [5123, 2],
  [5125, 4],
  [5126, 4],
]);

const TYPE_COMPONENTS = new Map([
  ['SCALAR', 1],
  ['VEC2', 2],
  ['VEC3', 3],
  ['VEC4', 4],
  ['MAT2', 4],
  ['MAT3', 9],
  ['MAT4', 16],
]);

const NORMALIZED_MAX = new Map([
  [5120, 127],
  [5121, 255],
  [5122, 32767],
  [5123, 65535],
]);

const MODE_TRIANGLES = new Map([
  [4, (count) => Math.floor(count / 3)],
  [5, (count) => Math.max(0, count - 2)],
  [6, (count) => Math.max(0, count - 2)],
]);

function parseGlb(arrayBuffer) {
  if (!(arrayBuffer instanceof ArrayBuffer)) {
    throw new Error('expected an ArrayBuffer');
  }
  const view = new DataView(arrayBuffer);
  if (arrayBuffer.byteLength < 12) {
    throw new Error('file is too small to be a GLB');
  }
  if (view.getUint32(0, true) !== 0x46546c67) {
    throw new Error('bad magic: not a glTF binary');
  }
  const version = view.getUint32(4, true);
  const length = view.getUint32(8, true);
  if (length > arrayBuffer.byteLength) {
    throw new Error('declared GLB length exceeds the file size');
  }
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset + 8 <= arrayBuffer.byteLength) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + chunkLength > arrayBuffer.byteLength) {
      throw new Error('truncated GLB chunk');
    }
    if (chunkType === 0x4e4f534a) {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, start, chunkLength)));
    } else if (chunkType === 0x004e4942) {
      bin = new Uint8Array(arrayBuffer, start, chunkLength);
    }
    offset = start + chunkLength;
  }
  if (!json) {
    throw new Error('GLB has no JSON chunk');
  }
  if (version !== 2) {
    throw new Error(`unsupported glTF version ${version}`);
  }
  return { json, bin };
}

function readNumeric(view, offset, componentType, normalized) {
  let value;
  switch (componentType) {
    case 5120: value = view.getInt8(offset); break;
    case 5121: value = view.getUint8(offset); break;
    case 5122: value = view.getInt16(offset, true); break;
    case 5123: value = view.getUint16(offset, true); break;
    case 5125: value = view.getUint32(offset, true); break;
    case 5126: value = view.getFloat32(offset, true); break;
    default: value = 0;
  }
  if (normalized) {
    const max = NORMALIZED_MAX.get(componentType);
    if (max !== undefined) value /= max;
  }
  return value;
}

function readAccessor(json, bin, index) {
  const accessor = json.accessors?.[index];
  if (!accessor) return null;
  const componentSize = COMPONENT_TYPES.get(accessor.componentType);
  const components = TYPE_COMPONENTS.get(accessor.type) ?? 1;
  if (!componentSize) return null;
  const count = accessor.count;
  const out = new Float64Array(count * components);
  if (!bin) return out;

  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  if (accessor.bufferView !== undefined) {
    const bufferView = json.bufferViews?.[accessor.bufferView];
    if (bufferView && bufferView.buffer === 0) {
      const base = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      const stride = bufferView.byteStride ?? componentSize * components;
      for (let i = 0; i < count; i++) {
        const element = base + i * stride;
        for (let c = 0; c < components; c++) {
          out[i * components + c] = readNumeric(
            view,
            element + c * componentSize,
            accessor.componentType,
            accessor.normalized,
          );
        }
      }
    }
  }

  if (accessor.sparse) {
    const sparse = accessor.sparse;
    const indicesView = json.bufferViews?.[sparse.indices?.bufferView];
    const valuesView = json.bufferViews?.[sparse.values?.bufferView];
    if (indicesView && valuesView && indicesView.buffer === 0 && valuesView.buffer === 0) {
      const indicesBase = (indicesView.byteOffset ?? 0) + (sparse.indices.byteOffset ?? 0);
      const indicesStride = indicesView.byteStride ?? COMPONENT_TYPES.get(sparse.indices.componentType);
      const valuesBase = (valuesView.byteOffset ?? 0) + (sparse.values.byteOffset ?? 0);
      const valuesStride = valuesView.byteStride
        ?? COMPONENT_TYPES.get(sparse.values.componentType) * components;
      for (let i = 0; i < sparse.count; i++) {
        const target = readNumeric(view, indicesBase + i * indicesStride, sparse.indices.componentType, false);
        const element = valuesBase + i * valuesStride;
        for (let c = 0; c < components; c++) {
          out[target * components + c] = readNumeric(
            view,
            element + c * COMPONENT_TYPES.get(sparse.values.componentType),
            sparse.values.componentType,
            sparse.values.normalized,
          );
        }
      }
    }
  }

  return out;
}

function primitiveTriangleCount(primitive, json) {
  const positions = primitive.attributes?.POSITION;
  if (positions === undefined) return 0;
  const positionAccessor = json.accessors?.[positions];
  if (!positionAccessor) return 0;
  let count = positionAccessor.count;
  if (primitive.indices !== undefined) {
    count = json.accessors?.[primitive.indices]?.count ?? count;
  }
  const mode = primitive.mode ?? 4;
  const convert = MODE_TRIANGLES.get(mode);
  return convert ? convert(count) : 0;
}

function assessAnimation(json, bin, animation) {
  const paths = new Map();
  const channels = animation.channels ?? [];
  for (const channel of channels) {
    const path = channel.target?.path ?? 'unknown';
    paths.set(path, (paths.get(path) ?? 0) + 1);
  }

  let duration = 0;
  let loop = null;
  let checked = false;
  const loopMismatches = [];
  const samplers = animation.samplers ?? [];

  for (const channel of channels) {
    const sampler = samplers[channel.sampler];
    if (!sampler) continue;
    const input = json.accessors?.[sampler.input];
    if (input?.max?.[0] !== undefined) {
      duration = Math.max(duration, input.max[0]);
    } else if (bin) {
      const times = readAccessor(json, bin, sampler.input);
      if (times && times.length) duration = Math.max(duration, times[times.length - 1]);
    }

    const output = json.accessors?.[sampler.output];
    if (!output || !bin || output.count < 2) continue;
    const components = TYPE_COMPONENTS.get(output.type) ?? 0;
    if (!components || sampler.output === undefined) continue;
    let values;
    try {
      values = readAccessor(json, bin, sampler.output);
    } catch {
      continue;
    }
    if (!values || values.length < components * 2) continue;
    const last = (output.count - 1) * components;
    let delta = 0;
    if (channel.target?.path === 'rotation') {
      let dot = 0;
      for (let c = 0; c < components; c++) dot += values[c] * values[last + c];
      delta = 1 - Math.min(1, Math.abs(dot));
    } else {
      for (let c = 0; c < components; c++) {
        delta = Math.max(delta, Math.abs(values[c] - values[last + c]));
      }
    }
    checked = true;
    const epsilon = channel.target?.path === 'rotation' ? ROTATION_EPSILON : LOOP_EPSILON;
    if (delta > epsilon) {
      loop = false;
      loopMismatches.push({
        path: channel.target?.path ?? 'unknown',
        node: channel.target?.node ?? null,
        delta: Math.round(delta * 1e6) / 1e6,
      });
    }
  }

  if (checked && loop === null) loop = true;
  const translation = paths.get('translation') ?? 0;
  const rotation = paths.get('rotation') ?? 0;
  const scale = paths.get('scale') ?? 0;
  return {
    name: animation.name ?? null,
    duration: Math.round(duration * 1e4) / 1e4,
    channels: channels.length,
    paths: {
      translation,
      rotation,
      scale,
      weights: paths.get('weights') ?? 0,
    },
    missingScale: (translation > 0 || rotation > 0) && scale === 0,
    loop,
    loopMismatches,
  };
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function collectBounds(json) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let found = false;
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const index = primitive.attributes?.POSITION;
      if (index === undefined) continue;
      const accessor = json.accessors?.[index];
      if (!accessor?.min || !accessor?.max) continue;
      found = true;
      for (let c = 0; c < 3; c++) {
        min[c] = Math.min(min[c], accessor.min[c]);
        max[c] = Math.max(max[c], accessor.max[c]);
      }
    }
  }
  if (!found) return null;
  return { min, max };
}

function inspectGlb(arrayBuffer) {
  const fileSize = arrayBuffer instanceof ArrayBuffer ? arrayBuffer.byteLength : 0;
  let parsed;
  try {
    parsed = parseGlb(arrayBuffer);
  } catch (error) {
    return {
      valid: false,
      fileSize,
      generator: null,
      checks: [{
        id: 'glb',
        status: 'fail',
        message: `Could not load: not a valid glTF 2.0 GLB (${error.message}).`,
      }],
    };
  }

  const { json, bin } = parsed;
  const materials = json.materials ?? [];

  let totalTriangles = 0;
  let totalMorphTargets = 0;
  const meshes = (json.meshes ?? []).map((mesh, meshIndex) => {
    const primitives = (mesh.primitives ?? []).map((primitive, primitiveIndex) => {
      const triangles = primitiveTriangleCount(primitive, json);
      totalTriangles += triangles;
      const morphTargets = primitive.targets?.length ?? 0;
      totalMorphTargets += morphTargets;
      const material = primitive.material !== undefined ? materials[primitive.material] : null;
      return {
        index: primitiveIndex,
        triangles,
        mode: primitive.mode ?? 4,
        attributes: primitive.attributes ? Object.keys(primitive.attributes) : [],
        material: material?.name ?? null,
        morphTargets,
        indices: primitive.indices !== undefined,
      };
    });
    return { index: meshIndex, name: mesh.name ?? null, primitives };
  });

  const skins = (json.skins ?? []).map((skin, skinIndex) => ({
    index: skinIndex,
    name: skin.name ?? null,
    joints: skin.joints?.length ?? 0,
    skeleton: skin.skeleton ?? null,
  }));
  const maxJoints = skins.reduce((max, skin) => Math.max(max, skin.joints), 0);
  const totalJoints = skins.reduce((sum, skin) => sum + skin.joints, 0);

  const animations = (json.animations ?? []).map((animation) => assessAnimation(json, bin, animation));

  const buffers = (json.buffers ?? []).map((buffer, index) => ({
    index,
    byteLength: buffer.byteLength ?? 0,
    uri: buffer.uri ?? null,
  }));
  const externalBuffers = buffers.filter((buffer) => buffer.uri && !buffer.uri.startsWith('data:'));

  const images = (json.images ?? []).map((image, index) => {
    let byteLength = 0;
    let external = false;
    if (image.bufferView !== undefined) {
      byteLength = json.bufferViews?.[image.bufferView]?.byteLength ?? 0;
    } else if (image.uri) {
      if (image.uri.startsWith('data:')) {
        const comma = image.uri.indexOf(',');
        byteLength = Math.floor((image.uri.length - comma - 1) * 0.75);
      } else {
        external = true;
      }
    }
    return {
      index,
      name: image.name ?? null,
      mimeType: image.mimeType ?? null,
      byteLength,
      external,
      uri: external ? image.uri : null,
    };
  });
  const textureBytes = images.reduce((sum, image) => sum + image.byteLength, 0);
  const externalImages = images.filter((image) => image.external);

  const nodes = json.nodes ?? [];
  const nodeNames = nodes.map((node) => node.name ?? null);
  const matches = (pattern) => nodeNames.filter((name) => name && pattern.test(name));
  const eyeBones = matches(/eye/i);
  const headBones = matches(/head|skull|jaw/i);
  const neckBones = matches(/neck/i);
  const tailBones = matches(/tail/i);
  const footBones = matches(/foot|hoof|paw|fetlock|hock|metatar|metacar|ankle|toe/i);
  const eyeMeshes = meshes
    .filter((mesh) => mesh.name && /eye/i.test(mesh.name))
    .map((mesh) => mesh.name);
  const eyeMaterials = [...new Set(
    meshes.flatMap((mesh) => mesh.primitives.map((primitive) => primitive.material)).filter(
      (name) => name && /eye/i.test(name),
    ),
  )];

  const bounds = collectBounds(json);
  let axes = null;
  let origin = null;
  let scaleHint = null;
  if (bounds) {
    const [minX, minY, minZ] = bounds.min;
    const [maxX, maxY, maxZ] = bounds.max;
    const width = maxX - minX;
    const height = maxY - minY;
    const depth = maxZ - minZ;
    const centerZ = (minZ + maxZ) / 2;
    const likelyFlat = height > 0 && height < 0.25 * Math.max(width, depth);

    let facing = null;
    let facingSource = null;
    const eyeIndices = nodes
      .map((node, index) => (/eye/i.test(node.name ?? '') ? index : -1))
      .filter((index) => index >= 0);
    if (eyeIndices.length) {
      const eyeZ = eyeIndices.reduce((sum, index) => sum + (nodes[index].translation?.[2] ?? 0), 0)
        / eyeIndices.length;
      facing = eyeZ > centerZ ? '+Z' : '-Z';
      facingSource = 'eye node translation';
    } else {
      const headIndex = nodes.findIndex((node) => /head|skull|jaw/i.test(node.name ?? ''));
      if (headIndex >= 0) {
        const headZ = nodes[headIndex].translation?.[2] ?? centerZ;
        facing = headZ > centerZ ? '+Z' : '-Z';
        facingSource = 'head node translation';
      }
    }

    axes = {
      upAxis: 'Y',
      upAxisStandard: !likelyFlat,
      facing,
      facingSource,
      note: 'glTF is Y-up by specification; POSITION accessor min/max are used and node transforms are ignored.',
    };
    origin = {
      minY: round(minY),
      tolerance: round(Math.max(1e-4, height * 0.02)),
      atGroundContact: Math.abs(minY) <= Math.max(1e-4, height * 0.02),
      note: 'Node transforms are ignored; a rotated or offset node can move the true ground plane.',
    };
    scaleHint = 'multiply by the manifest scale to get metres';
    bounds.width = round(width);
    bounds.height = round(height);
    bounds.depth = round(depth);
    bounds.center = [round((minX + maxX) / 2), round((minY + maxY) / 2), round(centerZ)];
  }

  const extensionsUsed = json.extensionsUsed ?? [];
  const extensionsRequired = json.extensionsRequired ?? [];
  const unsupportedUsed = extensionsUsed.filter((name) => UNSUPPORTED_EXTENSIONS.has(name));
  const unsupportedRequired = extensionsRequired.filter((name) => UNSUPPORTED_EXTENSIONS.has(name));

  const walk = animations.find((animation) => animation.name === 'Walk') ?? null;
  const checks = [];

  checks.push({
    id: 'glb',
    status: 'pass',
    message: `Valid glTF 2.0 GLB (${fileSize} bytes).`,
  });

  const external = [
    ...externalBuffers.map((buffer) => `buffer "${buffer.uri}"`),
    ...externalImages.map((image) => `image "${image.uri}"`),
  ];
  checks.push(external.length
    ? {
      id: 'embedded',
      status: 'fail',
      message: `Missing external resource ${external.join(', ')}. Bundle it into the GLB.`,
    }
    : {
      id: 'embedded',
      status: 'pass',
      message: 'All resources are embedded.',
    });

  if (unsupportedRequired.length) {
    checks.push({
      id: 'extensions',
      status: 'fail',
      message: `Required extension(s) ${unsupportedRequired.join(', ')} have no decoder in this viewer; the GLB will not load.`,
    });
  } else if (unsupportedUsed.length) {
    checks.push({
      id: 'extensions',
      status: 'info',
      message: `Extension(s) ${unsupportedUsed.join(', ')} are used; this viewer has no decoder configured, so they may not load.`,
    });
  } else {
    checks.push({
      id: 'extensions',
      status: 'pass',
      message: 'No unsupported extensions.',
    });
  }

  checks.push(skins.length
    ? {
      id: 'skeleton',
      status: 'pass',
      message: `Skin present (${maxJoints} joints).`,
    }
    : {
      id: 'skeleton',
      status: 'warn',
      message: 'No skeleton, so footfall effects are off.',
    });

  checks.push(skins.length > 1
    ? {
      id: 'single-skin',
      status: 'fail',
      message: `Multiple skins found (${skins.length}); join them into one skin.`,
    }
    : {
      id: 'single-skin',
      status: 'pass',
      message: 'One skin.',
    });

  checks.push(maxJoints > BONE_GUIDANCE
    ? {
      id: 'bones',
      status: 'warn',
      message: `${maxJoints} bones exceeds the ~${BONE_GUIDANCE} bone guidance; the shader may fail on some GPUs.`,
    }
    : {
      id: 'bones',
      status: 'pass',
      message: `${maxJoints} bones <= ${BONE_GUIDANCE}.`,
    });

  checks.push(walk
    ? {
      id: 'walk-clip',
      status: 'pass',
      message: `Walk clip present (${walk.duration}s, ${walk.channels} channels).`,
    }
    : {
      id: 'walk-clip',
      status: 'fail',
      message: 'No Walk clip, so the animal stands still.',
    });

  if (!walk) {
    checks.push({
      id: 'walk-loop',
      status: 'info',
      message: 'Not checked: no Walk clip.',
    });
    checks.push({
      id: 'walk-scale',
      status: 'info',
      message: 'Not checked: no Walk clip.',
    });
  } else if (walk.loop === null) {
    checks.push({
      id: 'walk-loop',
      status: 'info',
      message: 'Walk clip loop seam could not be checked from the accessor data.',
    });
  } else if (walk.loop) {
    checks.push({
      id: 'walk-loop',
      status: 'pass',
      message: 'Walk clip loops cleanly.',
    });
  } else {
    const first = walk.loopMismatches[0];
    checks.push({
      id: 'walk-loop',
      status: 'warn',
      message: `Walk clip does not loop cleanly; expect a visible snap (${walk.loopMismatches.length} channel(s) differ, first: ${first.path}).`,
    });
  }

  if (walk) {
    checks.push(walk.missingScale
      ? {
        id: 'walk-scale',
        status: 'info',
        message: 'Walk clip has no scale channels; node scale is constant.',
      }
      : {
        id: 'walk-scale',
        status: 'pass',
        message: 'Walk clip has translation, rotation and scale channels.',
      });
  }

  checks.push(totalMorphTargets > 0
    ? {
      id: 'morph-targets',
      status: 'fail',
      message: `Morph targets found (${totalMorphTargets}); the point shader ignores them. Do not add morph-target-animated components.`,
    }
    : {
      id: 'morph-targets',
      status: 'pass',
      message: 'No morph targets.',
    });

  checks.push(totalTriangles > TRIANGLE_BUDGET
    ? {
      id: 'triangles',
      status: 'fail',
      message: `Over triangle budget: ${totalTriangles} > ${TRIANGLE_BUDGET}. Run scripts/prepare-model.mjs --tris ${TRIANGLE_BUDGET}.`,
    }
    : {
      id: 'triangles',
      status: 'pass',
      message: `${totalTriangles} triangles <= ${TRIANGLE_BUDGET}.`,
    });

  checks.push(fileSize > SIZE_BUDGET
    ? {
      id: 'size',
      status: 'fail',
      message: `Over size budget: ${fileSize} bytes > ${SIZE_BUDGET}. Compress textures or simplify.`,
    }
    : {
      id: 'size',
      status: 'pass',
      message: `${fileSize} bytes <= ${SIZE_BUDGET}.`,
    });

  if (!images.length) {
    checks.push({
      id: 'textures',
      status: 'info',
      message: 'No textures; the point shader uses flat colours.',
    });
  } else if (textureBytes > TEXTURE_WARN_BYTES) {
    checks.push({
      id: 'textures',
      status: 'warn',
      message: `Textures total ${textureBytes} bytes (${Math.round(textureBytes / fileSize * 100)}% of file); compress them or drop unused maps.`,
    });
  } else {
    checks.push({
      id: 'textures',
      status: 'pass',
      message: `Textures total ${textureBytes} bytes (${Math.round(textureBytes / fileSize * 100)}% of file).`,
    });
  }

  const eyeHits = [...new Set([...eyeBones, ...eyeMeshes, ...eyeMaterials])];
  checks.push(eyeHits.length
    ? {
      id: 'eyes',
      status: 'pass',
      message: `Eye geometry or bones found: ${eyeHits.join(', ')}.`,
    }
    : {
      id: 'eyes',
      status: 'info',
      message: 'No eye bones or meshes found; glints rely on manifest eyeOffsets.',
    });

  if (!axes) {
    checks.push({
      id: 'axes',
      status: 'info',
      message: 'Could not read POSITION bounds, so the up axis and facing were not checked.',
    });
    checks.push({
      id: 'origin',
      status: 'info',
      message: 'Could not read POSITION bounds, so the origin was not checked.',
    });
  } else {
    if (!axes.upAxisStandard) {
      checks.push({
        id: 'axes',
        status: 'warn',
        message: 'Bounding box is flat relative to its footprint; the model may not be Y-up. Node transforms were ignored.',
      });
    } else if (axes.facing === '-Z') {
      checks.push({
        id: 'axes',
        status: 'warn',
        message: `Model appears to face -Z (from ${axes.facingSource}), not +Z; rotate it before export.`,
      });
    } else {
      checks.push({
        id: 'axes',
        status: 'pass',
        message: `Bounding box is consistent with Y-up${axes.facing ? `, facing ${axes.facing}` : ''} (node transforms ignored).`,
      });
    }
    checks.push(origin.atGroundContact
      ? {
        id: 'origin',
        status: 'pass',
        message: `Origin at ground contact (min y = ${origin.minY}).`,
      }
      : {
        id: 'origin',
        status: 'warn',
        message: `Origin is not at ground contact (min y = ${origin.minY}); move the model so y=0 is the lowest point.`,
      });
  }

  checks.push({
    id: 'scale',
    status: 'info',
    message: bounds
      ? `Bounding-box height ${bounds.height} local units; ${scaleHint}. Compare with the manifest scale.`
      : 'Bounding-box height unavailable; compare the model against the manifest scale.',
  });

  checks.push({
    id: 'credits',
    status: 'info',
    message: 'License/credits file presence is out of scope for the browser; check public/models/<id>-credits.txt.',
  });

  return {
    valid: true,
    fileSize,
    generator: json.asset?.generator ?? null,
    gltfVersion: json.asset?.version ?? null,
    extensionsUsed,
    extensionsRequired,
    unsupportedExtensions: { used: unsupportedUsed, required: unsupportedRequired },
    buffers,
    externalBuffers,
    images,
    textureBytes,
    externalImages,
    meshes,
    totalTriangles,
    totalMorphTargets,
    skins,
    totalJoints,
    maxJoints,
    multipleSkins: skins.length > 1,
    animations,
    nodes: {
      count: nodes.length,
      eye: eyeBones,
      head: headBones,
      neck: neckBones,
      tail: tailBones,
      foot: footBones,
      eyeMeshes,
      eyeMaterials,
    },
    bounds,
    axes,
    origin,
    scaleHint,
    checks,
  };
}

export { inspectGlb, TRIANGLE_BUDGET, SIZE_BUDGET, BONE_GUIDANCE };
