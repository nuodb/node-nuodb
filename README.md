# Node.js NAN C++ NuoDB Driver

[![CircleCI](https://dl.circleci.com/status-badge/img/gh/nuodb/node-nuodb/tree/master.svg?style=shield)](https://dl.circleci.com/status-badge/redirect/gh/nuodb/node-nuodb/tree/master)

The nuodb driver add-on for Node.js powers high performance NuoDB Database applications.

Use nuodb driver to connect Node.js to a NuoDB Database.

nuodb driver supports basic features of the NuoDB Database and NuoDB C++ client.

## Requirements

- Linux on x86_64 or aarch64 (ARM64), with glibc 2.28 or newer (for example RHEL 8, Debian 12, or Ubuntu 20.04 and later).
- Node.js 22, 24, or 26. These are the versions the release pipeline builds and tests.
- To build from source: Python 3, `make`, and a C++ compiler. Node.js 24 and 26 need C++20 support, for example GCC 12 or newer.

## Installation

```
npm install nuodb
```

On Linux x86_64 and aarch64 with glibc, npm also installs `@nuodb/nuodb-linux-x64-gnu` or `@nuodb/nuodb-linux-arm64-gnu`. These hold a prebuilt addon for each supported Node.js version, bundled with the NuoDB C++ driver libraries it needs, so nothing is compiled. Release candidates are published under the `next` tag: `npm install nuodb@next`.

On other platforms or Node.js versions, and when optional dependencies are skipped (`--omit=optional`), the install downloads the pinned NuoDB C++ driver and builds the addon from source, which needs the build tools listed above. See [RELEASING.md](RELEASING.md#npm-packages) for how the packages are built and published.

### Building from a clone

1. Clone the driver.

   ```
   git clone https://github.com/nuodb/node-nuodb
   cd node-nuodb
   ```

2. Build it, using one of these:

   - **With Docker:** `npm install`. The install script downloads the pinned NuoDB C++ driver and builds the addon. Then the `prepare` script extracts the NuoDB client from the `nuodb/nuodb:latest` Docker image and builds the addon again against it.
   - **Without Docker:** download the NuoDB C++ driver version pinned in `ci/release-matrix.json` (its SHA-256 is checked), then build:

     ```
     node scripts/fetch-cpp-client.js
     npm ci --ignore-scripts
     npm rebuild segfault-handler
     npm run build
     ```

3. Check that the driver works. This needs a running NuoDB database named `test`, with user `dba` and password `dba`; see [test/README.md](test/README.md) and [CONTRIBUTING.md](CONTRIBUTING.md#development) for starting one with `make up`.

   ```
   npm test
   ```

4. Import the driver into your Node.js project.

   ```
   var Driver = require('/path/to/node-nuodb');
   ```

## Documentation

[**Documentation is Available Online!**][3]

# Connection Pool

The NuoDB Node.js driver comes with a built in connection pool available.

### Arguments

**connectionConfig:** the configuration that will be used to create the connection in the pool, required argument.

**minAvailable:** initial size of the pool and the number of connections the pool will aim to maintain, default of 10 is used if no argument is provided.

**maxAge:** Amount of time from connection creation until it will age out, default of 300000ms (5 minutes) is used if no argument is provided.

**checkTime:** how often the pool will run an internal liveliness check on free connections, default of 120000ms(2 minutes) is used if no argument is provided. If 0 is provided, the liveliness check will be disabled.

**maxLimit:** hard cap on the amount of live connection the pool can maintain, default of 200 is used if no argument is provided. If 0, the pool will have no hard cap.

**connectionRetryLimit:** amount of times a pool will attempt to create a connection, default of 5 is used if no argument is provided.

**id:** optional argument to give the pool an id. As default the pool will be provided the “new Date().getTime()” at the time of its creation as its id.

**skipCheckLivelinessOnRelease:** turns off liveliness checks on connections when they are released back to the pool, which is different than the checkTime that is used for aging purposes. The default is false, meaning we will perform a liveliness check when a connection is returned to the pool.

**livelinessCheck:** indicates the type of liveliness check to be performed. By default, the value is set to 'query', which means a query to test the connection. If set to any value (quoted string) other than 'query', it will only look to see if the NuoDB API isConnected returns true and we have not trapped a connection related exception previously.

Arguments should be provided to the pool as an object. Please refer to the Usage section for an example.

### Usage

```
const myPool = new Pool({
    minAvailable: <arg>,
    connectionConfig: <connection config obj>,
    maxAge: <arg>,
    checkTime: <arg>,
    maxLimit: <arg>,
    connectionRetryLimit: <arg>,
    id: <arg>,
    skipCheckLivelinessOnRelease: false|true,
    livelinessCheck: query|<arg>
})
```

### Methods

After a pool is created the user must initialize it using the init method:

```
await Pool.init()
```

This will populate the pool. The pool is unavailable until this completes.

Once the pool has been successfully initialized it is ready for use. The user calls:

```
const newConnection = await Pool.requestConnection()
```

to get a connection, this method will return a connection ready for use.

Once the user has finished using a connection, it can be returned to the pool with:

```
await Pool.releaseConnection(<connection>)
```

Connections that have been released back to the connection pool should not be used anymore.
Connections that have failed in any way should be returned to the pool where they will dealt with and replaced.

A pool should be shutdown by calling:

```
await Pool.closePool()
```

This will close all of the connections in the pool regardless of whether or not they are in use.

Users cannot manually close connections provided by the pool, and calling:
`connection.close()`
on a connection provided by the pool will have the same effect as calling:
`Pool.releaseConnection(connection)`

## Related Links

- [NuoDB Multiplexer][5]
- [NuoDB Node.js Driver Documentation][3]
- [NuoDB Node.js Driver Docker Sample Express Application][4]

## Examples (EXPERIMENTAL)

See branch [examples](https://github.com/nuodb/node-nuodb/tree/examples).

## Best Practices

Any `try` `catch` block in which NuoDB resources are created must be followed by a `finally` block in which NuoDB resources are then cleaned up. Attempting to clean up NuoDB resources in a `try` block can lead to NuoDB resources being created and never cleaned up.

### Good Example

```
 let conn
 let results
 try {
    conn = await pool.requestConnection();
    results = await conn.execute(query);
    const rows = await results?.getRows();
    rows?.should.be.ok();
  } catch (e) {
    console.error(e);
    should.not.exist(e);
  } finally {
      await results?.close();
      await pool.releaseConnection(conn);
  }
```

### Bad Example

```
 try {
    const conn = await pool.requestConnection();
    const results = await conn.execute(query); // if we get an error here we will never clean up our connection
    const rows = await results?.getRows();
    rows?.should.be.ok();
    await results?.close();
    await pool.releaseConnection(conn);
  } catch (e) {
    console.error(e);
    should.not.exist(e);
  }
```

## Help

Issues and questions about nuodb driver can be posted on [GitHub][2].

## License

This module is released under the [BSD 3-Clause License][1].

[1]: https://opensource.org/licenses/BSD-3-Clause
[2]: https://github.com/nuodb/node-nuodb/issues
[3]: https://nuodb.github.io/node-nuodb/
[4]: https://github.com/nuodb/node-nuodb-demo
[5]: https://github.com/nuodb/node-multiplexer
[44]: https://github.com/nodejs/abi-stable-node-addon-examples
