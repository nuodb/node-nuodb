'use strict';

const fs = require('fs');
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
  const output = execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', outDir],
    { cwd: prebuild.ROOT, encoding: 'utf8' });
  const result = JSON.parse(output);
  const packed = Array.isArray(result) ? result[0] : result[pkg.name];
  if (!packed || !packed.filename) {
    throw new Error('Unexpected npm pack --json output');
  }
  const file = path.join(outDir, prebuild.sourceName(pkg.version));
  fs.renameSync(path.join(outDir, packed.filename), file);
  console.log(file);
}

prebuild.run(main);
