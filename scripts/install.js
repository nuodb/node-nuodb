'use strict';

const path = require('path');
const { execFileSync } = require('child_process');
const addon = require('../lib/addon');

const ROOT = path.resolve(__dirname, '..');

function run(args) {
  execFileSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit' });
}

function main() {
  const prebuilt = addon.prebuildPath();
  if (prebuilt) {
    console.log('nuodb: using prebuilt addon ' + prebuilt);
    return;
  }
  console.log('nuodb: no prebuilt addon for ' + process.platform + '-' + process.arch + ' and Node.js ' +
    process.version + ' (ABI ' + process.versions.modules + '); building from source');
  run([path.join(__dirname, 'fetch-cpp-client.js')]);
  run([require.resolve('node-gyp/bin/node-gyp.js'), 'rebuild', '--release']);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
