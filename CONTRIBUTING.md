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

See [RELEASING.md](RELEASING.md) for how releases are built, tested, and published to npm.
