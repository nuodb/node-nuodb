# Change Log

## 4.2.2

* Support Node.js 24 as the default. The addon is compiled as C++20, which requires GCC 12 or later.
* Tested on ARM64 (aarch64) for the first time.
* Fix incorrect values in the asynchronous counters: the shared memory objects are now constructed with
  placement new and 64-bit aligned, as `std::atomic` requires.
* Fix disabling the asynchronous counters with `NUODB_ASYNC_COUNTERS`.
* Replace the counter macros with inline functions, and allow the remaining macros to be used more than
  once in the same scope.
* Tighten the initialization of the shared memory used by the asynchronous counters against race
  conditions.
* Allow separate debug and release builds; release remains the default.
* Allow building the driver with only the NuoDB Client Package installed.
* Parameterize the `examples/query.js` example to run in callback, promise, and async/await styles.
* Update the dependencies listed in the README and remove the unneeded `.npmrc` file.

## 4.2.1

* Collect asynchronous thread information for monitoring, with the ability to disable the asynchronous
  counters at run time.
* Complete the REST information support for the driver.
* Export the driver classes for the `nuodb/node-multiplexer` package.
* Fix open ResultSet objects not being closed on connections returned to the pool.
* Prevent more than one concurrent writer to the asynchronous counters' shared memory.
* Fix the asynchronous counters when exceptions or errors occur.
* Add a buffer overflow check around `gethostname`.
* Simplify the asynchronous counter macros.
* Use `docker buildx` in the `Makefile`.

## 4.1.1

* Fix a regression in 4.1.0 that prevented the REST server from starting.
* Refactor the REST server so that driver extensions, such as the multiplexer, can register functions
  with it. The REST server is still a preview feature.
* Enable the REST server with `NUODB_NODEJS_REST=true`, now set by default in the `.env` file used for
  Docker runs.
* Fix the scoping of Mocha `describe` and `it` calls in the connection tests.

## 4.1.0

* Support Node.js 22.14.0.
* Add the `connectionDefault` pool configuration property, which sets `autoCommit`, `readOnly`, and
  `isolationLevel` on every connection requested from the pool. Without it, a connection keeps the
  settings it was last used with.
* Add a REST server as a preview feature, enabled with `NUODB_NODEJS_REST` set to `true` or `1`, on the
  port set by `NUODB_NODEJS_REST_PORT` (default 9000). It serves `/info/Pool`, `/os`, `/env`, and
  `/shutdown`. It may change incompatibly in future releases.

## 4.0.0

* Upgrade to Node.js 20.
* Improve NuoDB license management in the build process.

## 3.7.3

* Fix unterminated strings being used in `TIMESTAMP` values.
* Add `PINO_LOG_ENABLED` to enable or disable Pino logging. It defaults to `false`, so production
  deployments no longer build up logs unless logging is turned on.

## 2.0

Stable baseline for the Node.js driver.

1. Initial Release, features include:

    * DDL/DML support
    * Async/Await, Callbacks, Promises
    * ONBUILD and Traditional Docker variants.
    * Full documentation
    * Comprehensive SQL type support.
    * Credential security.
