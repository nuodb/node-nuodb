'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const prebuild = require('./prebuild');

function loadedClientLibs() {
  return fs.readFileSync('/proc/self/maps', 'utf8')
    .split('\n')
    .map(line => line.split(/\s+/).slice(5).join(' '))
    .filter(file => file && prebuild.isClientLib(path.basename(file)));
}

function main() {
  if (!process.argv[2]) {
    throw new Error('Usage: node ci/load-prebuild.js <prebuild.tar.gz>');
  }
  const file = path.resolve(process.argv[2]);
  const parsed = prebuild.parsePrebuildName(path.basename(file));
  const target = prebuild.hostTarget();
  if (parsed.target !== target) {
    throw new Error(path.basename(file) + ' targets ' + parsed.target + ', this host is ' + target);
  }
  if (parsed.abi !== Number(process.versions.modules)) {
    throw new Error(path.basename(file) + ' is built for ABI ' + parsed.abi + ', Node.js ' +
      process.version + ' has ABI ' + process.versions.modules);
  }

  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'node-nuodb-load-')));
  try {
    prebuild.tar(['-xzf', file, '-C', dir]);
    const root = path.join(dir, parsed.stem);
    const info = JSON.parse(fs.readFileSync(path.join(root, prebuild.PREBUILD_INFO), 'utf8'));
    if (info.version !== parsed.version || info.node_abi !== parsed.abi || info.target !== parsed.target) {
      throw new Error(prebuild.PREBUILD_INFO + ' does not match ' + path.basename(file));
    }

    const addon = require(path.join(root, prebuild.ADDON));
    for (const name of prebuild.ADDON_EXPORTS) {
      if (typeof addon[name] !== 'function') {
        throw new Error('Addon does not export ' + name);
      }
    }

    const loaded = loadedClientLibs();
    const outside = loaded.filter(lib => !lib.startsWith(root + path.sep));
    if (outside.length) {
      throw new Error('NuoDB client libraries loaded from outside the prebuild: ' + outside.join(', '));
    }
    if (!loaded.some(lib => path.basename(lib) === 'libNuoRemote.so')) {
      throw new Error('libNuoRemote.so was not loaded from the prebuild');
    }
    console.log('Loaded ' + path.basename(file) + ' with Node.js ' + process.version);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

prebuild.run(main);
