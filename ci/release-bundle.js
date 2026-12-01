'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const prebuild = require('./prebuild');

const MATRIX = prebuild.MATRIX;
const SOURCE_FILES = [
  'package.json',
  'index.js',
  'binding.gyp',
  'lib/index.js',
  'lib/addon.js',
  'scripts/install.js',
  'scripts/fetch-cpp-client.js',
  'ci/prebuild.js',
  'ci/release-matrix.json',
];

function readMember(archive, member) {
  return prebuild.tar(['-xzOf', archive, member]);
}

function validateSource(file) {
  const members = new Set(prebuild.tar(['-tzf', file]).toString('utf8').split('\n').filter(Boolean));
  const pkg = JSON.parse(readMember(file, 'package/package.json').toString('utf8'));
  if (pkg.name !== MATRIX.package) {
    throw new Error('Source archive is for package ' + pkg.name + ', expected ' + MATRIX.package);
  }
  if (!prebuild.VERSION.test(pkg.version)) {
    throw new Error('Unsupported release version ' + pkg.version + '; use X.Y.Z or X.Y.Z-rc.N');
  }
  if (path.basename(file) !== prebuild.sourceName(pkg.version)) {
    throw new Error('Source archive name does not match version ' + pkg.version + ': ' + path.basename(file));
  }
  const optional = JSON.stringify(prebuild.npmOptionalDependencies(pkg.version));
  if (JSON.stringify(pkg.optionalDependencies) !== optional) {
    throw new Error('Source archive optionalDependencies must be ' + optional + ', found ' +
      JSON.stringify(pkg.optionalDependencies));
  }
  if (!pkg.scripts || pkg.scripts.install !== 'node scripts/install.js') {
    throw new Error('Source archive must run scripts/install.js on install');
  }
  const gyp = JSON.parse(readMember(file, 'package/binding.gyp').toString('utf8'));
  const required = SOURCE_FILES.concat(gyp.target_defaults.sources);
  const missing = required.filter(name => !members.has('package/' + name));
  if (missing.length) {
    throw new Error('Source archive is missing: ' + missing.join(', '));
  }
  return pkg.version;
}

function validatePrebuild(file, version) {
  const name = path.basename(file);
  const parsed = prebuild.parsePrebuildName(name);
  if (parsed.version !== version) {
    throw new Error('Prebuild version does not match the source archive: ' + name);
  }
  const node = MATRIX.node.find(entry => entry.abi === parsed.abi);
  if (!node) {
    throw new Error('Prebuild ABI v' + parsed.abi + ' is not in the release matrix: ' + name);
  }

  const members = prebuild.tar(['-tzf', file]).toString('utf8').split('\n')
    .filter(Boolean).map(member => member.replace(/\/$/, ''));
  const root = parsed.stem;
  const info = JSON.parse(readMember(file, root + '/' + prebuild.PREBUILD_INFO).toString('utf8'));
  if (info.package !== MATRIX.package || info.version !== version || info.target !== parsed.target ||
      info.node_abi !== parsed.abi || info.nuodb_client !== MATRIX.nuodb_client.version) {
    throw new Error(prebuild.PREBUILD_INFO + ' does not match the release matrix: ' + name);
  }
  if (Number(info.node_version.split('.')[0]) !== node.major) {
    throw new Error('Prebuild was built with Node.js ' + info.node_version + ', expected ' + node.major + ': ' + name);
  }
  const expected = [root, root + '/' + prebuild.PREBUILD_INFO].concat(info.files.map(f => root + '/' + f));
  if (members.length !== expected.length || !expected.every(member => members.includes(member))) {
    throw new Error('Unexpected prebuild contents in ' + name + ': ' + members.join(', '));
  }
  if (info.files[0] !== prebuild.ADDON || !info.files.includes('libNuoRemote.so')) {
    throw new Error('Prebuild must contain ' + prebuild.ADDON + ' and libNuoRemote.so: ' + name);
  }
  const notices = Object.values(prebuild.CLIENT_NOTICES).filter(notice => !info.files.includes(notice));
  if (notices.length) {
    throw new Error('Prebuild is missing the NuoDB C++ driver notices ' + notices.join(', ') + ': ' + name);
  }
  for (const binary of [prebuild.ADDON, 'libNuoRemote.so']) {
    const elf = readMember(file, root + '/' + binary);
    if (prebuild.elfMachine(elf) !== prebuild.ELF_MACHINES[parsed.target]) {
      throw new Error(binary + ' in ' + name + ' is not built for ' + parsed.target);
    }
    const runpath = prebuild.elfRunpath(elf);
    if (runpath !== prebuild.RUNPATH) {
      throw new Error(binary + ' in ' + name + ' has RUNPATH ' + JSON.stringify(runpath) +
        ', expected ' + prebuild.RUNPATH);
    }
  }
  return parsed.target + '/v' + parsed.abi;
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function buildManifest(bundle, provenance) {
  const dist = path.join(bundle, 'dist');
  const files = fs.readdirSync(dist).sort().map(name => path.join(dist, name));
  if (files.some(file => !fs.lstatSync(file).isFile())) {
    throw new Error('dist/ must contain only regular files');
  }
  const sources = files.filter(file => file.endsWith('-source.tar.gz'));
  const prebuilds = files.filter(file => !file.endsWith('-source.tar.gz'));
  if (sources.length !== 1) {
    throw new Error('Expected one source archive in dist/, found ' + sources.length);
  }
  const version = validateSource(sources[0]);
  if (provenance.ref.startsWith('refs/tags/') && provenance.ref !== 'refs/tags/v' + version) {
    throw new Error('Release tag ' + provenance.ref + ' does not match version ' + version);
  }

  const expected = new Set();
  for (const target of MATRIX.targets) {
    for (const node of MATRIX.node) {
      expected.add(target + '/v' + node.abi);
    }
  }
  const found = new Set();
  for (const file of prebuilds) {
    const cell = validatePrebuild(file, version);
    if (found.has(cell)) {
      throw new Error('Duplicate prebuild for ' + cell);
    }
    found.add(cell);
  }
  const missing = [...expected].filter(cell => !found.has(cell));
  if (missing.length) {
    throw new Error('Incomplete prebuild matrix; missing: ' + missing.join(', '));
  }

  return {
    schema_version: 1,
    package: MATRIX.package,
    version,
    prerelease: version.includes('-'),
    nuodb_client: MATRIX.nuodb_client.version,
    source: provenance,
    files: files.map(file => ({
      filename: path.basename(file),
      size: fs.statSync(file).size,
      sha256: sha256(file),
    })),
  };
}

function requireEnv(names, provider) {
  const missing = names.filter(name => !process.env[name]);
  if (missing.length) {
    throw new Error('Missing ' + provider + ' provenance: ' + missing.join(', '));
  }
}

function githubActionsProvenance() {
  requireEnv(['GITHUB_REPOSITORY', 'GITHUB_SHA', 'GITHUB_REF', 'GITHUB_RUN_ID', 'GITHUB_RUN_NUMBER',
    'GITHUB_WORKFLOW', 'GITHUB_JOB'], 'GitHub Actions');
  const env = process.env;
  const server = (env.GITHUB_SERVER_URL || 'https://github.com').replace(/\/$/, '');
  let pullRequest = '';
  if (env.GITHUB_EVENT_PATH && fs.existsSync(env.GITHUB_EVENT_PATH)) {
    const event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
    const number = (event.pull_request || {}).number;
    if (number) {
      pullRequest = server + '/' + env.GITHUB_REPOSITORY + '/pull/' + number;
    }
  }
  return {
    provider: 'github-actions',
    repository: env.GITHUB_REPOSITORY,
    commit: env.GITHUB_SHA,
    ref: env.GITHUB_REF,
    run_id: env.GITHUB_RUN_ID,
    run_number: env.GITHUB_RUN_NUMBER,
    workflow: env.GITHUB_WORKFLOW,
    job_name: env.GITHUB_JOB,
    job_url: server + '/' + env.GITHUB_REPOSITORY + '/actions/runs/' + env.GITHUB_RUN_ID,
    pull_request: pullRequest,
  };
}

function circleciProvenance() {
  requireEnv(['CIRCLE_PROJECT_USERNAME', 'CIRCLE_PROJECT_REPONAME', 'CIRCLE_SHA1', 'CIRCLE_WORKFLOW_ID',
    'CIRCLE_BUILD_NUM', 'CIRCLE_BUILD_URL', 'CIRCLE_JOB', 'RELEASE_PIPELINE_ID', 'RELEASE_PIPELINE_NUMBER'],
  'CircleCI');
  const env = process.env;
  if (!env.CIRCLE_TAG && !env.CIRCLE_BRANCH) {
    throw new Error('CircleCI must identify a tag or branch');
  }
  return {
    provider: 'circleci',
    repository: env.CIRCLE_PROJECT_USERNAME + '/' + env.CIRCLE_PROJECT_REPONAME,
    commit: env.CIRCLE_SHA1,
    ref: env.CIRCLE_TAG ? 'refs/tags/' + env.CIRCLE_TAG : 'refs/heads/' + env.CIRCLE_BRANCH,
    pipeline_id: env.RELEASE_PIPELINE_ID,
    pipeline_number: env.RELEASE_PIPELINE_NUMBER,
    workflow_id: env.CIRCLE_WORKFLOW_ID,
    job_number: env.CIRCLE_BUILD_NUM,
    job_name: env.CIRCLE_JOB,
    job_url: env.CIRCLE_BUILD_URL,
    pull_request: env.CIRCLE_PULL_REQUEST || '',
  };
}

function main() {
  if (!process.argv[2]) {
    throw new Error('Usage: node ci/release-bundle.js <bundle-dir containing dist/>');
  }
  const bundle = path.resolve(process.argv[2]);
  const provenance = process.env.GITHUB_ACTIONS === 'true' ? githubActionsProvenance() : circleciProvenance();
  const manifest = buildManifest(bundle, provenance);
  fs.writeFileSync(path.join(bundle, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(bundle, 'SHA256SUMS'),
    manifest.files.map(file => file.sha256 + '  dist/' + file.filename + '\n').join(''));
  console.log('Validated ' + manifest.files.length + ' files for ' + manifest.package + ' ' + manifest.version);
}

prebuild.run(main);
