#!/usr/bin/env node

// Tag a release of this module. The versioning rule is in rex-core's RELEASING.md.
//
//   npm run release:tag -- 0.1.0

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawVersion = process.argv[2];

const git = (args, opts = {}) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', ...opts });

if (rawVersion === undefined) {
  throw new Error('Usage: npm run release:tag -- <version>');
}

const version = rawVersion.startsWith('v') ? rawVersion.slice(1) : rawVersion;

if (/^\d+\.\d+\.\d+$/.test(version) === false) {
  throw new Error(`Invalid version: ${rawVersion}. A release is X.Y.Z.`);
}

const tagName = `v${version}`;
const packagePath = path.join(repoRoot, 'package.json');
const pkg = JSON.parse(await readFile(packagePath, 'utf8'));
const repoName = path.basename(git(['remote', 'get-url', 'origin']).trim(), '.git');

if (pkg.version !== version) {
  throw new Error(
    `package.json version is ${pkg.version}, but release:tag expects ${version}. `
    + 'Update package.json to the version you intend to release.',
  );
}

if (git(['status', '--porcelain']).trim().length > 0) {
  throw new Error('Release tagging requires a clean git working tree.');
}

if (git(['branch', '--show-current']).trim() !== 'main') {
  throw new Error('Release tagging must run on main.');
}

git(['fetch', 'origin', 'main']);

if (git(['rev-parse', 'HEAD']).trim() !== git(['rev-parse', 'origin/main']).trim()) {
  throw new Error('Local main does not match origin/main. Run git pull, or push local commits through a pull request, first.');
}

if (git(['tag', '--list', tagName]).trim().length > 0) {
  throw new Error(`Git tag ${tagName} already exists.`);
}

if (git(['ls-remote', '--tags', 'origin', `refs/tags/${tagName}`]).trim().length > 0) {
  throw new Error(`Git tag ${tagName} already exists on origin.`);
}

git(['tag', '-a', tagName, '-m', `Release ${tagName}`], { stdio: 'inherit' });

console.log(`\nCreated tag ${tagName}.`);
console.log(`Push it with: git push origin refs/tags/${tagName}`);
console.log(`Consumers pin with: "github:bric-digital/${repoName}#${tagName}"`);
