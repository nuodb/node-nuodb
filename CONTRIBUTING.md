# Contributing

## Development

The driver is a [NAN](https://github.com/nodejs/nan) C++ addon (`nuodb.node`) that links against
`libNuoRemote.so` from the NuoDB C++ driver, with a JavaScript API on top. See
[Building from a clone](README.md#building-from-a-clone) to build it.

| Path | Contents |
|---|---|
| `src/` | The C++ addon |
| `lib/` | The JavaScript API: `Driver`, `Pool`, connections, result sets, and loading the addon |
| `scripts/` | The install script, and the scripts that fetch the NuoDB C++ driver |
| `test/` | The Mocha test suites |
| `examples/` | Example applications |
| `dockers/` | Docker images for building, testing, and packaging the driver |
| `ci/` | Release build, packaging, and validation scripts |
| `build-support/` | Scripts behind the `Makefile` targets, and the `uncrustify` configuration |

## Making changes

- Run `npm run lint` on JavaScript changes, and `make format` on C++ changes, which needs
  [uncrustify](https://github.com/uncrustify/uncrustify).
- Add or update tests for the change, and run them as described in [test/README.md](test/README.md).
- Describe user-visible changes in [CHANGELOG.md](CHANGELOG.md).

The `Makefile` wraps the Docker-based workflow; run `make help` for the full list of targets. Besides the
test targets, the ones you may need are:

| Target | Purpose |
|---|---|
| `make build` | Build the `build` Docker image, which compiles the driver |
| `make run-build` | Open a shell in the `build` image |
| `make valgrind` | Run `valgrind.js` under Valgrind; the log is written to the `valgrind` Docker volume |
| `make clean` | Remove the Docker images and the `build` and `node_modules` directories |

## Release

See [RELEASING.md](RELEASING.md) for how releases are built, tested, and published to npm.
