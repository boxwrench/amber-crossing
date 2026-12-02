#!/usr/bin/env node
/**
 * prepare-model.mjs — get a GLB into the Amber Crossing component budget.
 *
 * Usage:
 *   node scripts/prepare-model.mjs --in raw.glb --out public/models/<id>.glb \
 *     [--tris 30000] [--textures 1024] [--dry-run]
 *
 * Steps:
 *   1. inspect the input with @gltf-transform/cli (triangle, bone, animation counts)
 *   2. simplify to --tris (optional)
 *   3. resize textures to --textures px (optional)
 *   4. compress geometry and animation with meshopt
 *   5. write --out and print PASS/WARN budget lines
 *
 * The CLI is fetched on demand with `npx --yes @gltf-transform/cli`, so the first run
 * needs network access. `--dry-run` prints the planned commands and checks the budget
 * from the local file only; it works offline.
 *
 * Budget (see docs/components.md): under 30,000 triangles and under 1,000,000 bytes.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const TRIANGLE_BUDGET = 30000;
const BYTE_BUDGET = 1000000;
const BONE_GUIDANCE = 64;
const CLI = ['--yes', '@gltf-transform/cli'];

const USAGE = `Usage: node scripts/prepare-model.mjs --in <input.glb> --out <output.glb> [options]

Options:
  --in <path>       Input GLB (required)
  --out <path>      Output GLB (required)
  --tris <n>        Simplify to a target triangle count
  --textures <px>   Resize textures to a maximum of <px> in both dimensions
  --dry-run         Print the planned commands and budget only; run nothing
  -h, --help        Show this help

Budget: under ${TRIANGLE_BUDGET} triangles and under ${BYTE_BUDGET} bytes.`;

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) fail(`${arg} needs a value`);
      return argv[++i];
    };
    switch (arg) {
      case '--in':
        args.in = next();
        break;
      case '--out':
        args.out = next();
        break;
      case '--tris':
        args.tris = Number(next());
        break;
      case '--textures':
        args.textures = Number(next());
        break;
      case '--dry-run':
        args.dryRun = true;
        break;
      case '-h':
      case '--help':
        args.help = true;
        break;
      default:
        fail(`unknown option: ${arg}`);
    }
  }
  return args;
}

function readGlbJson(file) {
  const buffer = fs.readFileSync(file);
  if (buffer.toString('ascii', 0, 4) !== 'glTF') {
    fail(`${file} is not a GLB (bad magic)`);
  }
  const length = buffer.readUInt32LE(8);
  let offset = 12;
  while (offset + 8 <= Math.min(length, buffer.length)) {
    const chunkLength = buffer.readUInt32LE(offset);
    const chunkType = buffer.toString('ascii', offset + 4, offset + 8);
    if (chunkType === 'JSON') {
      return JSON.parse(buffer.toString('utf8', offset + 8, offset + 8 + chunkLength));
    }
    offset += 8 + chunkLength;
  }
  fail(`${file} has no JSON chunk`);
}

function readStats(file) {
  const json = readGlbJson(file);
  let triangles = 0;
  for (const mesh of json.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      const positions = json.accessors[primitive.attributes?.POSITION];
      if (!positions) continue;
      const indices = primitive.indices !== undefined ? json.accessors[primitive.indices] : null;
      triangles += Math.floor((indices ? indices.count : positions.count) / 3);
    }
  }
  const skins = json.skins || [];
  const bones = skins.reduce((max, skin) => Math.max(max, skin.joints?.length || 0), 0);
  return {
    triangles,
    bones,
    hasSkin: skins.length > 0,
    animations: (json.animations || []).map((animation) => animation.name || '(unnamed)'),
    fileBytes: fs.statSync(file).size,
  };
}

function printStats(stats, file) {
  console.log(`\n${file}`);
  console.log(`  triangles:  ${stats.triangles}`);
  console.log(`  bones:      ${stats.bones}${stats.hasSkin ? '' : ' (no skin)'}`);
  console.log(`  animations: ${stats.animations.length ? stats.animations.join(', ') : 'none'}`);
  console.log(`  size:       ${stats.fileBytes} bytes`);
}

function printBudget(stats, file) {
  const lines = [];
  lines.push(
    stats.triangles <= TRIANGLE_BUDGET
      ? `PASS  triangles ${stats.triangles} <= ${TRIANGLE_BUDGET} (${file})`
      : `WARN  triangles ${stats.triangles} > ${TRIANGLE_BUDGET} (${file})`
  );
  lines.push(
    stats.fileBytes <= BYTE_BUDGET
      ? `PASS  size ${stats.fileBytes} <= ${BYTE_BUDGET} bytes (${file})`
      : `WARN  size ${stats.fileBytes} > ${BYTE_BUDGET} bytes (${file})`
  );
  lines.push(
    stats.bones <= BONE_GUIDANCE
      ? `PASS  bones ${stats.bones} <= ${BONE_GUIDANCE} (${file})`
      : `WARN  bones ${stats.bones} > ${BONE_GUIDANCE}; the shader uniform array may fail (${file})`
  );
  lines.push(
    stats.hasSkin
      ? `PASS  skin present (${file})`
      : `WARN  no skin: footfall effects are off (fine for a static component) (${file})`
  );
  lines.push(
    stats.animations.length > 0
      ? `PASS  ${stats.animations.length} animation clip(s) (${file})`
      : `WARN  no animation clips: the walk cycle will not play (${file})`
  );
  console.log(lines.join('\n'));
}

function buildPlan(args, stats, tempDir) {
  const steps = [];
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const run = (...rest) => [npx, ...CLI, ...rest];

  steps.push({
    cmd: run('inspect', args.in, '--format', 'csv'),
    label: 'inspect input',
  });

  let current = args.in;
  let step = 0;
  if (args.tris !== undefined) {
    if (stats.triangles > args.tris) {
      const ratio = args.tris / stats.triangles;
      const next = path.join(tempDir, `simplify-${step++}.glb`);
      steps.push({
        cmd: run('simplify', current, next, '--ratio', ratio.toFixed(4), '--error', '0.001'),
        label: `simplify to about ${args.tris} triangles (ratio ${ratio.toFixed(4)})`,
      });
      current = next;
    } else {
      console.log(`PASS  simplify not needed: ${stats.triangles} <= ${args.tris}`);
    }
  }

  if (args.textures !== undefined) {
    const next = path.join(tempDir, `resize-${step++}.glb`);
    steps.push({
      cmd: run('resize', current, next, '--width', String(args.textures), '--height', String(args.textures)),
      label: `resize textures to ${args.textures}px max`,
    });
    current = next;
  }

  steps.push({
    cmd: run('meshopt', current, args.out, '--level', 'high'),
    label: 'compress with meshopt and write output',
  });

  return steps;
}

function printPlan(steps) {
  console.log('\nPlanned commands:');
  for (const step of steps) {
    console.log(`  ${step.cmd.join(' ')}`);
  }
}

function runPlan(steps, tempDir) {
  try {
    for (const step of steps) {
      console.log(`\n> ${step.label}`);
      const result = spawnSync(step.cmd[0], step.cmd.slice(1), { stdio: 'inherit' });
      if (result.error) {
        if (result.error.code === 'ENOENT') {
          fail(
            `could not run "${step.cmd[0]}". Node.js and npx are required.\n` +
            'The glTF Transform CLI is fetched with npx; run once with network access,\n' +
            'or install it globally: npm install --global @gltf-transform/cli'
          );
        }
        fail(`could not run "${step.cmd.join(' ')}": ${result.error.message}`);
      }
      if (result.status !== 0) {
        fail(
          `glTF Transform CLI failed (exit ${result.status}): ${step.cmd.join(' ')}\n` +
          'The CLI is fetched with npx. Run once with network access, or install it\n' +
          'globally: npm install --global @gltf-transform/cli'
        );
      }
    }
  } finally {
    if (tempDir !== '<tmp>') {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || (!args.in && !args.out)) {
    console.log(USAGE);
    process.exit(args.help ? 0 : 1);
  }
  if (!args.in) fail('--in is required');
  if (!args.out) fail('--out is required');
  if (!fs.existsSync(args.in)) fail(`input not found: ${args.in}`);
  if (args.tris !== undefined && (!Number.isInteger(args.tris) || args.tris <= 0)) {
    fail('--tris must be a positive integer');
  }
  if (args.textures !== undefined && (!Number.isInteger(args.textures) || args.textures <= 0)) {
    fail('--textures must be a positive integer');
  }
  const outDir = path.dirname(path.resolve(args.out));
  if (!fs.existsSync(outDir)) fail(`output directory not found: ${outDir}`);

  const stats = readStats(args.in);
  printStats(stats, args.in);
  printBudget(stats, args.in);

  let tempDir = '<tmp>';
  if (!args.dryRun && (args.tris !== undefined || args.textures !== undefined)) {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prepare-model-'));
  }

  const steps = buildPlan(args, stats, tempDir);

  if (args.dryRun) {
    printPlan(steps);
    console.log('\nDRY RUN: no commands executed. The CLI was not invoked.');
    return;
  }

  runPlan(steps, tempDir);

  const outStats = readStats(args.out);
  printStats(outStats, args.out);
  printBudget(outStats, args.out);
}

main();
