'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const prebuild = require('../ci/prebuild');

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Download failed (' + response.status + '): ' + url);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  const target = process.argv[2] || prebuild.hostTarget();
  const client = prebuild.MATRIX.nuodb_client;
  const asset = client.assets[target];
  if (!asset) {
    throw new Error('No NuoDB C++ driver pinned for ' + target);
  }

  const url = client.base_url + '/' + asset.file;
  console.log('Downloading ' + url);
  const archive = await download(url);
  const sha256 = crypto.createHash('sha256').update(archive).digest('hex');
  if (sha256 !== asset.sha256) {
    throw new Error('Checksum mismatch for ' + asset.file + ': expected ' + asset.sha256 + ', got ' + sha256);
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nuodb-cpp-driver-'));
  try {
    const file = path.join(work, asset.file);
    fs.writeFileSync(file, archive);
    fs.rmSync(prebuild.CLIENT_DIR, { recursive: true, force: true });
    fs.mkdirSync(prebuild.CLIENT_DIR, { recursive: true });
    prebuild.tar(['-xzf', file, '--strip-components=1', '-C', prebuild.CLIENT_DIR]);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }

  for (const required of ['include/NuoDB.h', 'lib64/libNuoRemote.so'].concat(Object.keys(prebuild.CLIENT_NOTICES))) {
    if (!fs.existsSync(path.join(prebuild.CLIENT_DIR, required))) {
      throw new Error(asset.file + ' has no ' + required);
    }
  }
  prebuild.clientLibs(path.join(prebuild.CLIENT_DIR, 'lib64'));

  const stamp = { version: client.version, target, file: asset.file, sha256 };
  fs.writeFileSync(path.join(prebuild.CLIENT_DIR, prebuild.CLIENT_STAMP), JSON.stringify(stamp, null, 2) + '\n');
  console.log('NuoDB C++ driver ' + client.version + ' (' + target + ') extracted to ' + prebuild.CLIENT_DIR);
}

prebuild.run(main);
