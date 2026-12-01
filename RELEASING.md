# Release

Record the changes for each release in [CHANGELOG.md](CHANGELOG.md).

## Release strategy

Each release produces one prebuilt addon per supported Node.js ABI and Linux platform, so that users can
run the driver without a C++ compiler, Docker, or a separate NuoDB client installation. Each prebuild
contains the compiled addon together with the NuoDB C++ driver libraries it needs.

The CI pipelines build, test, and validate these prebuilds and assemble them into a release bundle. On a
version tag, GitHub Actions repacks the prebuilds into npm platform packages and stages them, together with
`nuodb`, through npm trusted publishing; see [npm packages](#npm-packages).

## Build matrix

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

## Understanding prebuild file names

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
        NUODB-CLIENT-README.txt
        NUODB-CLIENT-NUOREMOTE-README.txt
        prebuild.json

`nuodb.node` has a RUNPATH of exactly `$ORIGIN`, so it loads `libNuoRemote.so` and the ICU libraries from
its own directory and nothing from the build machine. The only other library needed at runtime is the
system `libuuid.so.1`, which is part of util-linux on most distributions. `prebuild.json` records the
package, version, target, Node.js ABI and version, and NuoDB C++ driver version.

The two `NUODB-CLIENT-*.txt` files are unmodified copies of `README.txt` and `doc/nuoremote/README.txt` from
the NuoDB C++ driver package. They carry its license notices, which have to travel with the redistributed
libraries.

The source archive is named `node-nuodb-<version>-source.tar.gz`. It is the `npm pack` output of the
repository, and is used to build from source on systems without a matching prebuild.

## CircleCI and GitHub Actions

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

GitHub Actions runs the same build through the reusable `.github/workflows/release-pipeline.yml`, which
also packs the npm platform packages from the validated bundle with `ci/pack-npm.js`. It builds and loads
every prebuild, but runs no database tests. Two workflows call it:

- `release.yml`, on `v*` tag pushes, which then stages the npm packages; see [npm packages](#npm-packages).
  Its bundle can be compared with CircleCI's.
- `build-compare.yml`, on manual runs only, to build a bundle from any branch without publishing.

CircleCI publishes nothing.

## Release bundle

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
  - it contains exactly the expected files, including the NuoDB C++ driver notices;
  - `nuodb.node` and `libNuoRemote.so` are ELF files for the right CPU, with a RUNPATH of exactly
    `$ORIGIN`.
- **The matrix:** every Node.js and target combination is present exactly once.
- **The tag:** on tag builds, the tag must be `v` followed by the package version.

The manifest records each file's size and SHA-256, the commit and ref, the repository, and the CircleCI
pipeline, workflow, and job (or the GitHub Actions run, workflow, and job) that produced it. Checksums
detect corruption; they do not authenticate a build. Builder images and the latest Node.js patch releases
change over time, so a rebuild is not guaranteed to be byte-identical.

## npm packages

Each release publishes three npm packages with the same version:

| Package | Contents |
|---|---|
| `nuodb` | The source archive from the bundle: the JavaScript driver, the C++ sources, and the install script |
| `@nuodb/nuodb-linux-x64-gnu` | The `linux-x86_64` prebuilds |
| `@nuodb/nuodb-linux-arm64-gnu` | The `linux-aarch64` prebuilds |

The package names and their `os`, `cpu`, and `libc` values are defined in `npm_packages` in
`ci/release-matrix.json`.

`ci/pack-source.js` adds the platform packages to the `optionalDependencies` of the packed `nuodb`, pinned to
the same version; the repository's `package.json` does not list them. npm installs only the platform package
whose `os`, `cpu`, and `libc` match the machine. npm cannot select a package by Node.js ABI, so each platform
package holds the addon for every ABI in the matrix, next to one copy of the NuoDB C++ driver libraries:

    nuodb-v127.node
    nuodb-v137.node
    nuodb-v147.node
    libNuoRemote.so
    libicudata.so.75
    libicui18n.so.75
    libicuuc.so.75
    NUODB-CLIENT-README.txt
    NUODB-CLIENT-NUOREMOTE-README.txt
    prebuilds.json

`ci/pack-npm.js` builds these from the validated bundle without recompiling. It fails if the libraries or
notices differ between the prebuilds of one target. `nuodb.node` keeps its RUNPATH of `$ORIGIN`, so every
addon loads the libraries from the package directory.

When `nuodb` is installed, `scripts/install.js` looks for `nuodb-v<abi>.node` in an installed platform
package of the same version that matches the machine. If it finds one, nothing is compiled. Otherwise it
downloads the pinned NuoDB C++ driver with `scripts/fetch-cpp-client.js` and builds the addon with node-gyp,
which needs Python 3, `make`, and a C++ compiler. At run time, `lib/addon.js` loads the prebuilt addon if
there is one, and the source build otherwise.

### Trusted publishing

`release.yml` publishes with [npm trusted publishing](https://docs.npmjs.com/trusted-publishers): the
`stage_npm` job gets a short-lived token from GitHub's OIDC provider (`id-token: write`), so no npm token is
stored in GitHub. npm also generates a provenance attestation for each package.

The job runs in the `npm` GitHub environment and uses `npm stage publish`. Staged versions are not
installable until a maintainer approves them with two-factor authentication. It stages the two platform
packages first and `nuodb` last, with the dist-tag `next` for release candidates and `latest` otherwise.

npm matches the trusted publisher against the top-level workflow file, so it must be `release.yml`, not the
reusable `release-pipeline.yml`. It also requires `repository.url` in `package.json` to match the GitHub
repository.

### One-time npm setup

A maintainer of the `nuodb` npm organization does this once, on npmjs.com or with npm 11.15.0 or later:

1. Create the `nuodb` organization if it does not exist, so that the `@nuodb` scope can be published to.
2. Create the two platform packages. A trusted publisher can only be added to a package that exists.
   Staging a first version creates the package with a `0.0.0-stage` placeholder, but rejecting that staged
   version unpublishes the placeholder, which removes the package and blocks publishing to that name for
   24 hours. Instead, from a local login, publish a placeholder `0.0.0` version of each, which contains only a
   `package.json` and a `README.md`, with `npm publish <tarball>`. Use a version that no release will use,
   so that `release.yml` can stage the real one. The placeholder becomes the `latest` dist-tag until the
   first non-prerelease version is approved; `nuodb` pins its platform packages to its own version, so the
   placeholder is never installed through it. Deprecate it with
   `npm deprecate <package>@0.0.0 "<message>"` if you want.
3. For each of the three packages, add a GitHub Actions trusted publisher with organization `nuodb`,
   repository `node-nuodb`, workflow filename `release.yml`, and environment `npm`. Leave `npm publish`
   disallowed, so that the trusted publisher can only stage.
4. Push the release tag within 2 days: a new trusted publisher expires if its first publish does not
   succeed in that time.
5. Once a release has been staged this way, set each package's publishing access to "Require two-factor
   authentication and disallow tokens", and revoke the `NPM_TOKEN` secret when `publish.yml` is retired.

In GitHub, restrict the `npm` environment to `v*` tags.

## Versions and tags

The version is defined only in `package.json`; the `Makefile` and the artifact names read it from there.
Change it without creating a tag or running lifecycle scripts:

    npm version 5.0.0 --no-git-tag-version --ignore-scripts

Versions must be `X.Y.Z` or, for a release candidate, `X.Y.Z-rc.N` with `N` starting at 1 and no leading
zeros (for example `5.0.0-rc.1`). The dot keeps npm's ordering correct past `rc.9`. Tag the release commit
`vX.Y.Z` or `vX.Y.Z-rc.N`; a tag that does not match `package.json` fails `assemble_release_bundle`.

## Releasing

1. On `master`, add the version to `CHANGELOG.md`, set the version in `package.json`, commit, and wait for
   CircleCI to pass on that commit.
2. Push the matching tag. It starts the CircleCI release workflow (with the tag check), and `release.yml`
   in GitHub Actions, which stages the three npm packages.
3. Download `release-bundle.tar.gz` from the `assemble_release_bundle` job artifacts and verify it:

       mkdir release-bundle && tar -xzf release-bundle.tar.gz -C release-bundle
       cd release-bundle && sha256sum --check SHA256SUMS

4. Once the CircleCI release workflow has passed, including the database smoke tests, approve the staged
   versions on npmjs.com (Staged Packages tab) or with `npm stage list <package>` and
   `npm stage approve <stage-id>`. Approve the two platform packages before `nuodb`.
5. Check the release on Linux: `npm install nuodb@<version>` prints `nuodb: using prebuilt addon` and
   compiles nothing.

A version can be staged only once. If `stage_npm` fails after staging some of the packages, reject those
with `npm stage reject` before re-running the job.

`.github/workflows/publish.yml` stays until the new flow has been proven. When a GitHub Release is
published, it extracts the NuoDB client from the `nuodb/nuodb:latest` Docker image and runs `npm publish`
with the `NPM_TOKEN` secret. That publishes the repository as `nuodb`, without the platform packages, under
npm's default `latest` tag. Do not publish a GitHub Release for a version that `release.yml` has staged.

## Testing a prebuild locally

Start a test database, run the smoke test suite against an archive, then stop the database:

    make up
    make prebuild-tests PREBUILD=node-nuodb-5.0.0-v127-linux-x86_64.tar.gz NODE_MAJOR=22
    make dn

`prebuild-tests` builds a test image from `node:<NODE_MAJOR>-bookworm`, extracts the archive into
`build/Release`, and runs `npm run test-prebuild`, which is the smoke suite without compiling. The
archive's target must match the machine running Docker.

## Adding a Node.js version or target

Update these together:

- `ci/release-matrix.json`: `node` (major version and ABI), `targets`, and, for a new target, a pinned
  NuoDB C++ driver asset with its SHA-256 and an `npm_packages` entry. A new npm package needs the
  [one-time npm setup](#one-time-npm-setup).
- `.circleci/config.yml`: the `node` lists in the `build_release_bundle` jobs, and the job names listed
  under `assemble_release_bundle`'s `requires`.
- `.github/workflows/release-pipeline.yml`: the `prebuild_linux` matrix.
- For a new target, `HOST_TARGETS` and `ELF_MACHINES` in `ci/prebuild.js`.

Then validate the CircleCI configuration and lint the scripts:

    circleci config validate .circleci/config.yml
    npx eslint ci scripts lib/addon.js

## Planned work

These parts of the release strategy are **not available yet**:

- **GitHub Release from the release pipeline.** On a version tag, create a GitHub Release with the
  bundle's files, and retire `publish.yml` and its `NPM_TOKEN` secret.
- **Removing Docker from `prepare`.** Source builds would use `scripts/fetch-cpp-client.js` instead of
  extracting the client from the `nuodb/nuodb:latest` image.
- **`segfault-handler`.** This runtime dependency is a native addon that compiles on install, so it still
  requires a compiler even when a prebuild is used. It has to be resolved for a compiler-free install.
