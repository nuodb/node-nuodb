'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const pkg = require('../package.json');
const prebuild = require('./prebuild');

function main() {
  const outDir = path.resolve(process.argv[2] || 'prebuilds');
  const target = prebuild.hostTarget();
  const abi = Number(process.versions.modules);
  const node = prebuild.nodeEntry(Number(process.versions.node.split('.')[0]));
  if (node.abi !== abi) {
    throw new Error('Node.js ' + process.version + ' reports ABI ' + abi + ', the matrix expects ' + node.abi);
  }
  const client = prebuild.readClientStamp();
  if (client.target !== target) {
    throw new Error('NuoDB client was fetched for ' + client.target + ', building on ' + target);
  }

  const addon = path.join(prebuild.ROOT, 'build', 'Release', prebuild.ADDON);
  if (!fs.existsSync(addon)) {
    throw new Error('No release build at ' + addon + '; run npm run build');
  }
  const runpath = prebuild.elfRunpath(fs.readFileSync(addon));
  if (runpath !== prebuild.RUNPATH) {
    throw new Error(prebuild.ADDON + ' has RUNPATH ' + JSON.stringify(runpath) + ', expected ' +
      prebuild.RUNPATH + '; run npm run build -- --nuodb_prebuild=true');
  }
  const libDir = path.join(prebuild.CLIENT_DIR, 'lib64');
  const libs = prebuild.clientLibs(libDir);
  const stem = prebuild.prebuildStem(pkg.version, abi, target);

  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'node-nuodb-pack-'));
  try {
    const dir = path.join(staging, stem);
    fs.mkdirSync(dir);
    fs.copyFileSync(addon, path.join(dir, prebuild.ADDON));
    for (const lib of libs) {
      fs.copyFileSync(path.join(libDir, lib), path.join(dir, lib));
    }
    for (const [from, to] of Object.entries(prebuild.CLIENT_NOTICES)) {
      fs.copyFileSync(path.join(prebuild.CLIENT_DIR, from), path.join(dir, to));
    }
    const info = {
      package: pkg.name,
      version: pkg.version,
      target,
      node_abi: abi,
      node_version: process.versions.node,
      nuodb_client: client.version,
      files: [prebuild.ADDON].concat(libs, Object.values(prebuild.CLIENT_NOTICES)),
    };
    fs.writeFileSync(path.join(dir, prebuild.PREBUILD_INFO), JSON.stringify(info, null, 2) + '\n');

    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, stem + '.tar.gz');
    prebuild.tar(['-czf', file, '-C', staging, stem]);
    console.log(file);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

prebuild.run(main);
