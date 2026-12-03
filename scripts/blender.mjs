#!/usr/bin/env node
// Runs blender/build.py headlessly. Override the executable with BLENDER_BIN.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const candidates = [
  process.env.BLENDER_BIN,
  '/Applications/Blender.app/Contents/MacOS/Blender',
  `${process.env.HOME}/Applications/Blender.app/Contents/MacOS/Blender`,
].filter(Boolean);

const bin = candidates.find((p) => existsSync(p));
if (!bin) {
  console.error('Blender not found. Install from https://www.blender.org/download/ or set BLENDER_BIN.');
  process.exit(1);
}

const args = ['-b', '--factory-startup', '-noaudio', '-P', 'blender/build.py', '--', ...process.argv.slice(2)];
const res = spawnSync(bin, args, { stdio: 'inherit' });
process.exit(res.status ?? 1);
