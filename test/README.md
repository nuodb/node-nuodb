# Testing node-nuodb

The tests are [Mocha](https://mochajs.org/) suites that run against a live NuoDB database. The usual way to
run them is in Docker, with the `Makefile` targets below, so you need neither a compiler nor a NuoDB
client on your machine. For the rest of the development workflow, see [CONTRIBUTING.md](../CONTRIBUTING.md).

## Prerequisites

- Docker with `buildx`.
- A NuoDB limited license, provided as one of:
  - `NUODB_LIMITED_LICENSE`: path to the license file on disk
  - `NUODB_LIMITED_LICENSE_CONTENT`: the license file contents encoded as base64 (typical for CI secrets)
- `jq`, which the `Makefile` uses to read the version from `package.json`.

## Start the test database

    make up

This starts a NuoDB domain on the Docker network `nuodb-net`, from the `nuodb/nuodb:latest` image: an admin
server `ad1`, a storage manager `sm1`, and two transaction engines `te1` and `te2`, running a database
named `test` with user `dba` and password `dba`. Set `IMG_NAME` to use a different NuoDB image.

| Command | Purpose |
|---|---|
| `make status` | Show the state of the domain |
| `make term` | Open a shell in the admin container, for example to run `nuosql test@ad1 --user dba --password dba` |
| `make dn` | Stop the domain |

## Run the tests

Each target builds the driver in the `build` Docker image and runs the tests in a container named `test`
on `nuodb-net`, using the variables in `.env`.

| Command | What it runs |
|---|---|
| `make smoke-tests` | `npm run test-smoke`: lint, then every suite except `test/nightly/` |
| `make nightly-tests` | `npm run test-nightly`: lint, then `test/nightly/` and `test/shutdown/` |
| `make all-tests` | `npm test`: every suite, without lint |
| `make test-only` | Same as `all-tests`, using the `build` image already built |
| `make coverage-smoke` | The smoke tests under `nyc`; the report is written to `coverage/` |
| `make this-test test=<file>` | Lint, then `<file>` followed by `test/shutdown/`, stopping at the first failure |
| `make prebuild-tests PREBUILD=<archive> NODE_MAJOR=<n>` | The smoke tests against a prebuilt archive, without compiling; see [RELEASING.md](../RELEASING.md#testing-a-prebuild-locally) |
| `make brute` | `npm test` in a loop until it fails |

For example, to run only the connection tests:

    make this-test test=test/2.connection.js

To run a subset by test title, open a shell in the `build` image and call Mocha with `-g`:

    make run-build
    node_modules/.bin/mocha --timeout 10000 -g '13\.' test/

Set `NO_TTY=1` when running the targets without a terminal, as in CI.

## Layout

| Path | Contents |
|---|---|
| `test/*.js` | Smoke suites, numbered by topic (`1.callback.js`, `2.connection.js`, and so on) |
| `test/nightly/` | Longer error handling and stress suites, run by the nightly CI job |
| `test/shutdown/` | The REST shutdown test, which runs last |
| `test/typeHelper.js`, `test/typeTestCases.js` | Shared data for the type tests |
| `test/config.json` | Default connection settings |

## Configuration

Each suite reads its settings with [nconf](https://github.com/indexzero/nconf), from command-line
arguments, then environment variables, then `test/config.json`. Pass `--config <file>` to use another
settings file.

| Key | Used for |
|---|---|
| `DBConnect` | Connection properties: `database` (`test@ad1:48004`), `user`, `password`, and `schema` |
| `REST` | Host name and port of the NuoDB admin REST API, `ad1:8888` |
| `extraTE` | The transaction engine that `test/nightly/14.errorHandling.js` starts |
| `sshInfo` | SSH credentials used by `test/nightly/14.errorHandling.js` |

The default host names, such as `ad1`, only resolve inside `nuodb-net`, so the defaults work for the
Docker targets above.

## CI

CircleCI runs the same targets on every push: `make up && make smoke-tests`, `make coverage-smoke`, and
`make prebuild-tests` for each x86_64 prebuild. `make up && make nightly-tests` runs only in pipelines
triggered with the `run-nightly-tests` parameter. See
[RELEASING.md](../RELEASING.md#circleci-and-github-actions).

## Adding tests

Add a suite to `test/` for the smoke tests, or to `test/nightly/` if it takes long to run. Follow the
existing pattern: load the settings with nconf as above, and number the file and its `describe` titles so
that they can be selected with `-g`. `npm run lint` covers `test/*.js`, but not `test/nightly/`.
