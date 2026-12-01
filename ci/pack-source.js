'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const pkg = require('../package.json');
const prebuild = require('./prebuild');

function main() {
  const npmMajor = Number(execFileSync('npm', ['--version'], { encoding: 'utf8' }).split('.')[0]);
  if (npmMajor < 11) {
    throw new Error('npm ' + npmMajor + ' runs the prepare script during npm pack --ignore-scripts; use npm 11 or later');
  }
  const outDir = path.resolve(process.argv[2] || 'source');
  fs.mkdirSync(outDir, { recursive: true });
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'node-nuodb-source-'));
  try {
    prebuild.tar(['-xzf', prebuild.npmPack(prebuild.ROOT, staging, pkg.name), '-C', staging]);
    const dir = path.join(staging, 'package');
    const manifestFile = path.join(dir, 'package.json');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    manifest.optionalDependencies = prebuild.npmOptionalDependencies(pkg.version);
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
    const file = path.join(outDir, prebuild.sourceName(pkg.version));
    fs.renameSync(prebuild.npmPack(dir, outDir, pkg.name), file);
    console.log(file);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

prebuild.run(main);
