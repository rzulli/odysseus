#!/usr/bin/env node
import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = process.cwd();
const vendorRoot = path.join(repoRoot, 'static', 'vendor', 'codemirror-deps');
const packages = [
  '@codemirror',
  '@lezer',
  'crelt',
  'style-mod',
  'w3c-keyname',
];

await mkdir(vendorRoot, { recursive: true });

for (const pkg of packages) {
  const src = path.join(repoRoot, 'node_modules', pkg);
  const dest = path.join(vendorRoot, pkg);
  await cp(src, dest, { recursive: true, force: true });
}

console.log(`Copied CodeMirror vendor packages to ${path.relative(repoRoot, vendorRoot)}`);
