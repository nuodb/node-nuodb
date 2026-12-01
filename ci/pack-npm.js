'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const pkg = require('../package.json');
const prebuild = require('./prebuild');
const addon = require('../lib/addon');

const MATRIX = prebuild.MATRIX;
const PREBUILDS_INFO = 'prebuilds.json';

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function readme(spec, target) {
  return '# ' + spec.name + '\n\n' +
    'Prebuilt addon of the [' + MATRIX.package + '](https://www.npmjs.com/package/' + MATRIX.package +
    ') Node.js driver for ' + target + ' (glibc), bundled with the NuoDB C++ driver ' +
    MATRIX.nuodb_client.version + ' libraries it loads.\n\n' +
    'The NuoDB C++ driver libraries are covered by the notices in ' +
    Object.values(prebuild.CLIENT_NOTICES).join(' and ') + '.\n\n' +
    'Do not install this package directly: `npm install ' + MATRIX.package + '` selects it automatically.\n';
}

function packTarget(dist, version, target, staging, outDir) {
  const spec = MATRIX.npm_packages[target];
  if (!spec) {
    throw new Error('No npm package is defined for ' + target);
  }
  const work = path.join(staging, target);
  const dir = path.join(work, 'package');
  fs.mkdirSync(dir, { recursive: true });

  const shared = new Map();
  const prebuilds = [];
  for (const node of MATRIX.node) {
    const stem = prebuild.prebuildStem(version, node.abi, target);
    prebuild.tar(['-xzf', path.join(dist, stem + '.tar.gz'), '-C', work]);
    const root = path.join(work, stem);
    const info = JSON.parse(fs.readFileSync(path.join(root, prebuild.PREBUILD_INFO), 'utf8'));
    if (info.version !== version || info.target !== target || info.node_abi !== node.abi) {
      throw new Error(prebuild.PREBUILD_INFO + ' in ' + stem + ' does not match the release matrix');
    }

    const names = info.files.filter(name => name !== prebuild.ADDON).sort();
    if (shared.size && names.join() !== [...shared.keys()].sort().join()) {
      throw new Error(stem + ' bundles different files than the other ' + target + ' prebuilds');
    }
    for (const name of names) {
      const digest = sha256(path.join(root, name));
      if (!shared.has(name)) {
        shared.set(name, digest);
        fs.copyFileSync(path.join(root, name), path.join(dir, name));
      } else if (shared.get(name) !== digest) {
        throw new Error(name + ' in ' + stem + ' differs from the other ' + target + ' prebuilds');
      }
    }

    const file = addon.addonFile(node.abi);
    fs.copyFileSync(path.join(root, prebuild.ADDON), path.join(dir, file));
    prebuilds.push({ file, node_abi: node.abi, node_version: info.node_version });
  }

  const files = prebuilds.map(entry => entry.file).concat([...shared.keys()].sort(), PREBUILDS_INFO);
  const manifest = {
    name: spec.name,
    version,
    description: 'Prebuilt NuoDB Node.js driver addon for ' + target + ' (glibc). Install ' + MATRIX.package +
      ' instead.',
    author: pkg.author,
    license: pkg.license,
    repository: pkg.repository,
    os: [spec.os],
    cpu: [spec.cpu],
    libc: [spec.libc],
    files,
    publishConfig: { access: 'public' },
  };
  const info = {
    package: spec.name,
    version,
    target,
    nuodb_client: MATRIX.nuodb_client.version,
    prebuilds,
  };
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, PREBUILDS_INFO), JSON.stringify(info, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'README.md'), readme(spec, target));
  fs.copyFileSync(path.join(prebuild.ROOT, 'LICENSE'), path.join(dir, 'LICENSE'));
  return prebuild.npmPack(dir, outDir, spec.name);
}

function main() {
  if (!process.argv[2] || !process.argv[3]) {
    throw new Error('Usage: node ci/pack-npm.js <validated bundle-dir> <out-dir>');
  }
  const bundle = path.resolve(process.argv[2]);
  const outDir = path.resolve(process.argv[3]);
  const manifest = JSON.parse(fs.readFileSync(path.join(bundle, 'manifest.json'), 'utf8'));
  if (manifest.package !== MATRIX.package || manifest.version !== pkg.version) {
    throw new Error('Bundle is for ' + manifest.package + ' ' + manifest.version + ', this checkout is ' +
      pkg.name + ' ' + pkg.version);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'node-nuodb-npm-'));
  try {
    for (const target of MATRIX.targets) {
      console.log(packTarget(path.join(bundle, 'dist'), manifest.version, target, staging, outDir));
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

prebuild.run(main);
