#!/usr/bin/env node
import fs from 'node:fs';
import { inspectGlb } from '../src/lib/glb-inspect.js';

const USAGE = `Usage: node scripts/inspect-glb.mjs <file.glb> [--json]

Prints a GLB inspection report and the component checks from docs/components.md.
Exits nonzero when any check fails. Use --json for the raw report object.`;

const numberFormat = new Intl.NumberFormat('en-US');

function formatNumber(value) {
  return numberFormat.format(value);
}

function formatBytes(value) {
  return `${formatNumber(value)} bytes`;
}

function formatList(values) {
  return values.length ? values.join(', ') : 'none';
}

function printValue(label, value) {
  console.log(`  ${label.padEnd(15)} ${value}`);
}

function printReport(report, file) {
  console.log(file);
  printValue('file size', formatBytes(report.fileSize));
  printValue('generator', report.generator ?? '(none)');
  printValue('glTF version', report.gltfVersion ?? 'unknown');
  printValue('extensions', `used: ${formatList(report.extensionsUsed)}; required: ${formatList(report.extensionsRequired)}`);
  printValue('meshes', `${report.meshes.length} mesh(es), ${formatNumber(report.totalTriangles)} triangles, ${report.totalMorphTargets} morph target(s)`);
  printValue('skins', `${report.skins.length} skin(s), ${report.maxJoints} joints (max), ${report.totalJoints} total`);
  printValue('animations', `${report.animations.length} clip(s)`);
  for (const animation of report.animations) {
    const loop = animation.loop === null ? 'unknown' : (animation.loop ? 'loops' : 'does not loop');
    console.log(
      `    ${(animation.name ?? '(unnamed)').padEnd(14)} ${String(animation.duration).padEnd(8)} `
      + `${animation.channels} channels  translation ${animation.paths.translation}, `
      + `rotation ${animation.paths.rotation}, scale ${animation.paths.scale}  ${loop}`,
    );
  }
  printValue('nodes', `${report.nodes.count} (head ${report.nodes.head.length}, neck ${report.nodes.neck.length}, tail ${report.nodes.tail.length}, foot ${report.nodes.foot.length}, eye ${report.nodes.eye.length})`);
  printValue('images', `${report.images.length} image(s), ${formatBytes(report.textureBytes)}`);
  if (report.bounds) {
    printValue('bounds', `height ${report.bounds.height}, width ${report.bounds.width}, depth ${report.bounds.depth} (node transforms ignored)`);
  } else {
    printValue('bounds', 'unavailable');
  }
  if (report.axes) {
    printValue('axes', `${report.axes.upAxis} up, facing ${report.axes.facing ?? 'unknown'}`);
  }
  console.log('  checks');
  for (const check of report.checks) {
    console.log(`    ${check.status.toUpperCase().padEnd(5)} ${check.id.padEnd(13)} ${check.message}`);
  }
}

function parseArgs(argv) {
  const args = { file: null, json: false };
  for (const arg of argv) {
    if (arg === '--json') {
      args.json = true;
    } else if (arg === '-h' || arg === '--help') {
      args.help = true;
    } else if (arg.startsWith('-')) {
      args.error = `unknown option: ${arg}`;
    } else if (args.file === null) {
      args.file = arg;
    } else {
      args.error = `unexpected argument: ${arg}`;
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }
  if (args.error) {
    console.error(`ERROR: ${args.error}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (!args.file) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (!fs.existsSync(args.file)) {
    console.error(`ERROR: file not found: ${args.file}`);
    process.exitCode = 1;
    return;
  }

  const buffer = fs.readFileSync(args.file);
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const report = inspectGlb(arrayBuffer);

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(report, args.file);
  }

  const failures = report.checks.filter((check) => check.status === 'fail');
  if (failures.length) {
    process.exitCode = 1;
  }
}

main();
