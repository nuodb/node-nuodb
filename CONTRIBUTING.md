# Contributing

## Development

The driver is a [NAN](https://github.com/nodejs/nan) C++ addon (`nuodb.node`) that links against
`libNuoRemote.so` from the NuoDB C++ driver. See [Installation](README.md#installation) for building it
from a clone, and [test/README.md](test/README.md) for running the tests.

The `Makefile` wraps the Docker-based workflow. Run `make help` for the full list of targets; the ones
used most are:

| Target | Purpose |
|---|---|
| `make up` / `make dn` | Start or stop a local NuoDB test database named `test` (requires `NUODB_LIMITED_LICENSE` or `NUODB_LIMITED_LICENSE_CONTENT`) |
| `make status` | Show the state of that database |
| `make smoke-tests` | Build the driver in Docker and run the smoke test suite |
| `make prebuild-tests PREBUILD=<archive> NODE_MAJOR=<n>` | Run the smoke test suite against a prebuilt archive, without compiling |

To start the test database with `make up`, provide a NuoDB limited license in one of two ways:

- `NUODB_LIMITED_LICENSE`: path to the license file on disk
- `NUODB_LIMITED_LICENSE_CONTENT`: the license file contents encoded as base64 (typical for CI secrets)

## Release

Record the changes for each release in [CHANGELOG.md](CHANGELOG.md).

### Release strategy

Each release produces one prebuilt addon per supported Node.js ABI and Linux platform, so that users can
run the driver without a C++ compiler, Docker, or a separate NuoDB client installation. Each prebuild
contains the compiled addon together with the NuoDB C++ driver libraries it needs.

Today the CI pipelines build, test, and validate these prebuilds and assemble them into a release bundle.
Distributing them through npm is not available yet; see [Planned work](#planned-work).

### Build matrix

The matrix is defined once, in [`ci/release-matrix.json`](ci/release-matrix.json):

| Node.js | ABI (`NODE_MODULE_VERSION`) | Targets |
|---|---|---|
| 22 | `v127` | `linux-x86_64`, `linux-aarch64` |
| 24 | `v137` | `linux-x86_64`, `linux-aarch64` |
| 26 | `v147` | `linux-x86_64`, `linux-aarch64` |

That is **3 × 2 = 6 prebuilds**, plus one source archive.

- **NuoDB C++ driver:** every prebuild is built against the version pinned in `ci/release-matrix.json`
  (currently 2026.2, from the [nuodb-client releases](https://github.com/nuodb/nuodb-client/releases)).
  `scripts/fetch-cpp-client.js` downloads it, checks its SHA-256 against the pinned value, and extracts it
  into `.nuodb_client_tmp/`.
- **Build image:** prebuilds are compiled in `quay.io/pypa/manylinux_2_28_x86_64` and
  `quay.io/pypa/manylinux_2_28_aarch64` (AlmaLinux 8), so they run on Linux distributions with glibc 2.28
  or newer. musl-based distributions (such as Alpine), macOS, and Windows are not covered.
- **Node.js:** `ci/install-node.sh` installs the latest patch release of each Node.js line from
  nodejs.org and checks it against `SHASUMS256.txt`.
- **C++ standard:** `binding.gyp` does not set one; node-gyp uses C++17 for Node.js 22 and C++20 for
  Node.js 24 and later, as their headers require.

### Understanding prebuild file names

Prebuild archives follow this pattern:

    node-nuodb-<version>-v<abi>-<target>.tar.gz

For example:

    node-nuodb-5.0.0-v127-linux-x86_64.tar.gz

| Component | Meaning |
|---|---|
| `node-nuodb` | Artifact prefix (the repository name). The npm package name stays `nuodb`. |
| `5.0.0` | Driver version, from `package.json`. |
| `v127` | Node.js ABI version (`process.versions.modules`). An addon only loads in Node.js versions with the same ABI, so Node.js 22, 24, and 26 each need their own build. |
| `linux-x86_64` | Operating system and CPU: `linux-x86_64` for 64-bit Intel and AMD, `linux-aarch64` for 64-bit ARM. |

An archive extracts to one directory:

    node-nuodb-5.0.0-v127-linux-x86_64/
        nuodb.node
        libNuoRemote.so
        libicudata.so.75
        libicui18n.so.75
        libicuuc.so.75
        prebuild.json

`nuodb.node` has a RUNPATH of exactly `$ORIGIN`, so it loads `libNuoRemote.so` and the ICU libraries from
its own directory and nothing from the build machine. The only other library needed at runtime is the
system `libuuid.so.1`, which is part of util-linux on most distributions. `prebuild.json` records the
package, version, target, Node.js ABI and version, and NuoDB C++ driver version.

The source archive is named `node-nuodb-<version>-source.tar.gz`. It is the `npm pack` output of the
repository, and is used to build from source on systems without a matching prebuild.

### CircleCI and GitHub Actions

CircleCI is the test gate. The `build_release_bundle` workflow in `.circleci/config.yml` runs on every
branch push and on tags matching `v*`:

1. `build_source` packs the source archive.
2. `prebuild-linux-<arch>-node<n>` builds each prebuild in the manylinux image, packs it with
   `ci/pack-prebuild.js`, and loads it with `ci/load-prebuild.js`. The load check fails if any NuoDB
   client library is loaded from outside the extracted prebuild.
3. `load-linux-<arch>-node<n>` loads each prebuild again on `node:<n>-bookworm-slim`, which has no
   compiler and no NuoDB client.
4. `smoke-tests-linux-x86_64-node<n>` runs the smoke test suite against a live NuoDB database using the
   x86_64 prebuilds (`make up` and `make prebuild-tests`). The aarch64 prebuilds get the load checks only.
5. `assemble_release_bundle` runs after all of the above pass, and stores `release-bundle.tar.gz` as a job
   artifact.

The existing `smoke_tests`, `coverage_smoke`, and `nightly_tests` jobs still run as before. Only the
database test jobs use the `common-config` context; building and assembling prebuilds use no secrets.

GitHub Actions runs the same build through the reusable `.github/workflows/release-pipeline.yml`.
`build-compare.yml` calls it on `v*` tag pushes and on manual runs, to compare its bundle with CircleCI's.
It builds and loads every prebuild, but runs no database tests. Neither pipeline publishes anything.

### Release bundle

Extracting `release-bundle.tar.gz` produces:

    dist/
        node-nuodb-<version>-source.tar.gz
        node-nuodb-<version>-v<abi>-<target>.tar.gz
        ...
    manifest.json
    SHA256SUMS

`ci/release-bundle.js` writes `manifest.json` and `SHA256SUMS` only after these checks pass:

- **Source archive:** there is exactly one; its `package.json` is for `nuodb` with a supported version;
  and it contains `binding.gyp`, the C++ sources it lists, and the scripts needed to fetch the C++ driver.
- **Each prebuild:**
  - its name, version, and ABI match the source archive and the matrix;
  - `prebuild.json` agrees with the file name, and the Node.js major version it was built with matches;
  - it contains exactly the expected files;
  - `nuodb.node` and `libNuoRemote.so` are ELF files for the right CPU, with a RUNPATH of exactly
    `$ORIGIN`.
- **The matrix:** every Node.js and target combination is present exactly once.
- **The tag:** on tag builds, the tag must be `v` followed by the package version.

The manifest records each file's size and SHA-256, the commit and ref, the repository, and the CircleCI
pipeline, workflow, and job (or the GitHub Actions run, workflow, and job) that produced it. Checksums
detect corruption; they do not authenticate a build. Builder images and the latest Node.js patch releases
change over time, so a rebuild is not guaranteed to be byte-identical.

### Versions and tags

The version is defined only in `package.json`; the `Makefile` and the artifact names read it from there.
Change it without creating a tag or running lifecycle scripts:

    npm version 5.0.0 --no-git-tag-version --ignore-scripts

Versions must be `X.Y.Z` or, for a release candidate, `X.Y.Z-rc.N` with `N` starting at 1 and no leading
zeros (for example `5.0.0-rc.1`). The dot keeps npm's ordering correct past `rc.9`. Tag the release commit
`vX.Y.Z` or `vX.Y.Z-rc.N`; a tag that does not match `package.json` fails `assemble_release_bundle`.

### Releasing

1. On `master`, add the version to `CHANGELOG.md`, set the version in `package.json`, commit, and wait for
   CircleCI to pass on that commit.
2. Push the matching tag. It starts the CircleCI release workflow (with the tag check) and
   `build-compare.yml` in GitHub Actions.
3. Download `release-bundle.tar.gz` from the `assemble_release_bundle` job artifacts and verify it:

       mkdir release-bundle && tar -xzf release-bundle.tar.gz -C release-bundle
       cd release-bundle && sha256sum --check SHA256SUMS

Publishing to npm still uses the existing `.github/workflows/publish.yml`. When a GitHub Release is
published, it extracts the NuoDB client from the `nuodb/nuodb:latest` Docker image and runs `npm publish`
with the `NPM_TOKEN` secret. That publishes the source package only, without prebuilds. It also publishes
under npm's default `latest` tag, so a release candidate published that way becomes the default install.

### Testing a prebuild locally

Start a test database, run the smoke test suite against an archive, then stop the database:

    make up
    make prebuild-tests PREBUILD=node-nuodb-5.0.0-v127-linux-x86_64.tar.gz NODE_MAJOR=22
    make dn

`prebuild-tests` builds a test image from `node:<NODE_MAJOR>-bookworm`, extracts the archive into
`build/Release`, and runs `npm run test-prebuild`, which is the smoke suite without compiling. The
archive's target must match the machine running Docker.

### Adding a Node.js version or target

Update these together:

- `ci/release-matrix.json`: `node` (major version and ABI), `targets`, and, for a new target, a pinned
  NuoDB C++ driver asset with its SHA-256.
- `.circleci/config.yml`: the `node` lists in the `build_release_bundle` jobs, and the job names listed
  under `assemble_release_bundle`'s `requires`.
- `.github/workflows/release-pipeline.yml`: the `prebuild_linux` matrix.
- For a new target, `HOST_TARGETS` and `ELF_MACHINES` in `ci/prebuild.js`.

Then validate the CircleCI configuration and lint the scripts:

    circleci config validate .circleci/config.yml
    npx eslint ci scripts/fetch-cpp-client.js

### Planned work

These parts of the release strategy are **not available yet**:

- **npm distribution of prebuilds.** Publish the prebuilds to npm so that `npm install nuodb` picks the
  one matching the user's Node.js version, operating system, and CPU automatically, with the source
  archive as the fallback.
- **Publishing from the release pipeline.** On a version tag, publish the validated bundle to npm and
  create a GitHub Release with the same files, replacing the current `publish.yml` flow.
- **Removing Docker from `prepare`.** Source builds would use `scripts/fetch-cpp-client.js` instead of
  extracting the client from the `nuodb/nuodb:latest` image.
- **`segfault-handler`.** This runtime dependency is a native addon that compiles on install, so it still
  requires a compiler even when a prebuild is used. It has to be resolved for a compiler-free install.
