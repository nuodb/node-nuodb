'use strict';

const fs = require('fs');
const path = require('path');
const pkg = require('../package.json');

function addonFile(abi) {
  return 'nuodb-v' + abi + '.node';
}

function prebuildPath() {
  for (const name of Object.keys(pkg.optionalDependencies || {})) {
    let manifestPath;
    try {
      manifestPath = require.resolve(name + '/package.json');
    } catch {
      continue;
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (manifest.version !== pkg.version || !(manifest.os || []).includes(process.platform) ||
        !(manifest.cpu || []).includes(process.arch)) {
      continue;
    }
    const file = path.join(path.dirname(manifestPath), addonFile(process.versions.modules));
    if (fs.existsSync(file)) {
      return file;
    }
  }
  return null;
}

function load() {
  const file = prebuildPath();
  return file ? require(file) : require('bindings')('nuodb.node');
}

module.exports = { addonFile, prebuildPath, load };
