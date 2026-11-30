# Change Log

## 5.0.0-rc.1

Changes since 4.2.1:

* Build prebuilt addons for Node.js 22, 24, and 26 on Linux x86_64 and aarch64, named
  `node-nuodb-<version>-v<abi>-<target>.tar.gz`. Each one bundles `libNuoRemote.so` and the ICU
  libraries from the NuoDB C++ driver 2026.2 and loads them from its own directory. The prebuilds
  are built and tested in CI but not yet published to npm.
* Assemble a validated release bundle with `manifest.json` and `SHA256SUMS`, recording the CI run
  that produced it.
* Add `scripts/fetch-cpp-client.js`, which downloads the pinned NuoDB C++ driver and checks its
  SHA-256, as an alternative to extracting the client from the Docker image.
* Support Node.js 24 and 26: node-gyp now picks the C++ standard for each Node.js version, and `nan`
  is upgraded to 2.30.0.
* Add `make prebuild-tests` to run the smoke tests against a prebuilt archive.

## Initial release

1. Initial Release, features include:

    * DDL/DML support
    * Async/Await, Callbacks, Promises
    * ONBUILD and Traditional Docker variants.
    * Full documentation
    * Comprehensive SQL type support.
    * Credential security.
