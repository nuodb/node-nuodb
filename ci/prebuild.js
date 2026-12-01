'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const MATRIX = require('./release-matrix.json');

const ROOT = path.resolve(__dirname, '..');
const CLIENT_DIR = path.join(ROOT, '.nuodb_client_tmp');
const CLIENT_STAMP = '.nuodb-client.json';
const ADDON = 'nuodb.node';
const ADDON_EXPORTS = ['Driver', 'Connection', 'ResultSet'];
const PREBUILD_INFO = 'prebuild.json';
const RUNPATH = '$ORIGIN';
const CLIENT_LIBS = [
  /^libNuoRemote\.so$/,
  /^libicudata\.so\.\d+$/,
  /^libicui18n\.so\.\d+$/,
  /^libicuuc\.so\.\d+$/,
];
const CLIENT_NOTICES = {
  'README.txt': 'NUODB-CLIENT-README.txt',
  'doc/nuoremote/README.txt': 'NUODB-CLIENT-NUOREMOTE-README.txt',
};
const ELF_MACHINES = { 'linux-x86_64': 62, 'linux-aarch64': 183 };
const HOST_TARGETS = { 'linux-x64': 'linux-x86_64', 'linux-arm64': 'linux-aarch64' };
const VERSION = /^\d+\.\d+\.\d+(?:-rc\.[1-9]\d*)?$/;
const PREBUILD_NAME = new RegExp(
  '^' + MATRIX.artifact_prefix + '-(.+)-v(\\d+)-(' + MATRIX.targets.join('|') + ')\\.tar\\.gz$');

function hostTarget() {
  const host = process.platform + '-' + process.arch;
  const target = HOST_TARGETS[host];
  if (!target || !MATRIX.targets.includes(target)) {
    throw new Error('Unsupported build host: ' + host);
  }
  return target;
}

function nodeEntry(major) {
  const entry = MATRIX.node.find(node => node.major === major);
  if (!entry) {
    throw new Error('Node.js ' + major + ' is not in the release matrix');
  }
  return entry;
}

function prebuildStem(version, abi, target) {
  return MATRIX.artifact_prefix + '-' + version + '-v' + abi + '-' + target;
}

function sourceName(version) {
  return MATRIX.artifact_prefix + '-' + version + '-source.tar.gz';
}

function npmOptionalDependencies(version) {
  const deps = {};
  for (const target of MATRIX.targets) {
    deps[MATRIX.npm_packages[target].name] = version;
  }
  return deps;
}

function parsePrebuildName(name) {
  const match = PREBUILD_NAME.exec(name);
  if (!match) {
    throw new Error('Not a prebuild archive name: ' + name);
  }
  return {
    stem: name.slice(0, -'.tar.gz'.length),
    version: match[1],
    abi: Number(match[2]),
    target: match[3],
  };
}

function clientLibs(libDir) {
  const names = fs.readdirSync(libDir);
  return CLIENT_LIBS.map(pattern => {
    const matches = names.filter(name => pattern.test(name));
    if (matches.length !== 1) {
      throw new Error('Expected one ' + pattern + ' in ' + libDir + ', found ' + matches.length);
    }
    return matches[0];
  });
}

function isClientLib(name) {
  return CLIENT_LIBS.some(pattern => pattern.test(name));
}

function readClientStamp() {
  const file = path.join(CLIENT_DIR, CLIENT_STAMP);
  if (!fs.existsSync(file)) {
    throw new Error('No pinned NuoDB client in ' + CLIENT_DIR + '; run scripts/fetch-cpp-client.js');
  }
  const stamp = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (stamp.version !== MATRIX.nuodb_client.version) {
    throw new Error('NuoDB client ' + stamp.version + ' does not match pinned ' + MATRIX.nuodb_client.version);
  }
  return stamp;
}

function elfMachine(buffer) {
  if (buffer.length < 20 || buffer.readUInt32BE(0) !== 0x7f454c46 || buffer[4] !== 2 || buffer[5] !== 1) {
    throw new Error('Not a 64-bit little-endian ELF file');
  }
  return buffer.readUInt16LE(18);
}

function elfRunpath(buffer) {
  elfMachine(buffer);
  const phoff = Number(buffer.readBigUInt64LE(32));
  const phentsize = buffer.readUInt16LE(54);
  const segments = [];
  for (let i = 0; i < buffer.readUInt16LE(56); i++) {
    const at = phoff + i * phentsize;
    segments.push({
      type: buffer.readUInt32LE(at),
      offset: Number(buffer.readBigUInt64LE(at + 8)),
      vaddr: Number(buffer.readBigUInt64LE(at + 16)),
      filesz: Number(buffer.readBigUInt64LE(at + 32)),
    });
  }
  const dynamic = segments.find(segment => segment.type === 2);
  if (!dynamic) {
    throw new Error('ELF file has no dynamic segment');
  }
  const tags = new Map();
  for (let at = dynamic.offset; at + 16 <= dynamic.offset + dynamic.filesz; at += 16) {
    const tag = Number(buffer.readBigInt64LE(at));
    if (tag === 0) {
      break;
    }
    if (!tags.has(tag)) {
      tags.set(tag, Number(buffer.readBigUInt64LE(at + 8)));
    }
  }
  const paths = [15, 29].filter(tag => tags.has(tag));
  if (!paths.length) {
    return '';
  }
  const strtab = tags.get(5);
  const load = segments.find(segment => segment.type === 1 &&
    strtab >= segment.vaddr && strtab < segment.vaddr + segment.filesz);
  if (!load) {
    throw new Error('ELF string table is not in a loadable segment');
  }
  const base = load.offset + strtab - load.vaddr;
  return paths.map(tag => {
    const start = base + tags.get(tag);
    return buffer.toString('utf8', start, buffer.indexOf(0, start));
  }).join(':');
}

function tar(args) {
  return execFileSync('tar', args, { maxBuffer: 1024 * 1024 * 1024 });
}

function npmPack(cwd, outDir, name) {
  const output = execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', outDir],
    { cwd, encoding: 'utf8' });
  const result = JSON.parse(output);
  const packed = Array.isArray(result) ? result[0] : result[name];
  if (!packed || !packed.filename) {
    throw new Error('Unexpected npm pack --json output');
  }
  return path.join(outDir, packed.filename);
}

function run(main) {
  Promise.resolve()
    .then(main)
    .catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

module.exports = {
  MATRIX,
  ROOT,
  CLIENT_DIR,
  CLIENT_STAMP,
  ADDON,
  ADDON_EXPORTS,
  PREBUILD_INFO,
  RUNPATH,
  CLIENT_NOTICES,
  ELF_MACHINES,
  VERSION,
  hostTarget,
  nodeEntry,
  prebuildStem,
  sourceName,
  npmOptionalDependencies,
  parsePrebuildName,
  clientLibs,
  isClientLib,
  readClientStamp,
  elfMachine,
  elfRunpath,
  tar,
  npmPack,
  run,
};
