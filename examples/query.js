// Copyright (c) 2022, NuoDB, Inc.
// All rights reserved.
//
// Redistribution and use permitted under the terms of the 3-clause BSD license.

'use strict';

const {
    Driver
} = require('..');
const config = require('./config');

const driver = new Driver();

const {
    parseArgs
} = require('node:util');

// 1. Define the 5 methods to execute
const actions = {
    callback: () => callbackQuery('Callback...'),
    error: () => callbackErrorQuery('Callback Error...'),
    promises: () => promisesQuery('Rromises...'),
    async: (env) => asyncQuery('Async...')
};

// 2. Configure the 5 command-line flags
const options = {
    callback: {
        type: 'boolean',
        short: 'c'
    },
    error: {
        type: 'boolean',
        short: 'e'
    },
    promises: {
        type: 'boolean',
        short: 'p'
    },
    async: {
        type: 'boolean',
        short: 'a'
    },
    repeat: {
        type: 'boolean',
        short: 'r'
    }
};

// 3. Parse the arguments
let values;
try {
    ({
        values
    } = parseArgs({
        options,
        strict: true
    }));
} catch (err) {
    console.error(`Error: ${err.message}`);
    console.log('Usage: node query.js [--repeat | -r] [--callback|-c] [--error|-e] [--promises|-p] [--async|-a <env>]');
    process.exit(1);
}

let conn;
let results;
let repeat = 3;

// 4. Execute the matching methods
let executed = false;

if (values.callback) {
    function runNext() {
        callbackQuery((err) => {
            if (err) {
                console.error('Callback failed:', err);
                return; // Stop execution on error
            }
            if (Object.hasOwn(values, 'repeat') && --repeat > 0) {
                runNext(); // Invoke the next run only after the current one finishes
            }
        });
    }
    runNext();
    executed = true;
}

if (values.error) {
    actions.error();
    executed = true;
}
if (values.promises) {
    actions.promises();
    executed = true;
}
if (values.async) {
    actions.async();
    executed = true;
}

if (!executed) {
    console.log('No valid flags provided. Try --callback, --error, --promises, --async');
}

// Callback

function cleanup(conn, results, done) {
    const closeConnection = () => {
        if (!conn) {
            return done();
        }
        conn.close((closeErr) => {
            if (closeErr) {
                console.error('Failed to close connection:', closeErr);
            }
            done();
        });
    };

    if (!results) {
        return closeConnection();
    }

    results.close((closeResErr) => {
        if (closeResErr) {
            console.error('Failed to close results:', closeResErr);
        }
        closeConnection();
    });
}

function handleError(err, conn, results, done) {
    console.error('Database error:', err);
    if (!conn) {
        return cleanup(null, results, done);
    }

    conn.rollback((rollbackErr) => {
        if (rollbackErr) {
            console.error('Rollback failed:', rollbackErr);
        }
        cleanup(conn, results, done);
    });
}

function callbackQuery(message) {
    driver.connect(config, (err, conn) => {
        if (err) {
            return handleError(err, null, null, () => {});
        }

        conn.autoCommit = false;

        conn.execute('SELECT tablename FROM system.tables', (execErr, results) => {
            if (execErr) {
                return handleError(execErr, conn, null, () => {});
            }

            results.getRows((rowsErr, rows) => {
                if (rowsErr) {
                    return handleError(rowsErr, conn, results, () => {});
                }

                console.log(rows);

                conn.commit((commitErr) => {
                    if (commitErr) {
                        return handleError(commitErr, conn, results, () => {});
                    }

                    cleanup(conn, results, () => {});
                });
            });
        });
    });
};


// Callback with individual error handling

function callbackErrorQuery(message) {
    driver.connect(config, (connectErr, conn) => {
        if (connectErr) {
            console.error('Database error:', connectErr);
            return;
        }

        conn.autoCommit = false;

        conn.execute('SELECT tablename FROM system.tables', (execErr, results) => {
            if (execErr) {
                console.error('Database error:', execErr);
                conn.rollback((rollbackErr) => {
                    if (rollbackErr) {
                        console.error('Rollback failed:', rollbackErr);
                    }
                    conn.close((closeErr) => {
                        if (closeErr) {
                            console.error('Failed to close connection:', closeErr);
                        }
                    });
                });
                return;
            }

            results.getRows((rowsErr, rows) => {
                if (rowsErr) {
                    console.error('Database error:', rowsErr);
                    conn.rollback((rollbackErr) => {
                        if (rollbackErr) {
                            console.error('Rollback failed:', rollbackErr);
                        }
                        results.close((closeResErr) => {
                            if (closeResErr) {
                                console.error('Failed to close results:', closeResErr);
                            }
                            conn.close((closeErr) => {
                                if (closeErr) {
                                    console.error('Failed to close connection:', closeErr);
                                }
                            });
                        });
                    });
                    return;
                }

                console.log(rows);

                conn.commit((commitErr) => {
                    if (commitErr) {
                        console.error('Database error:', commitErr);
                        conn.rollback((rollbackErr) => {
                            if (rollbackErr) {
                                console.error('Rollback failed:', rollbackErr);
                            }
                            results.close((closeResErr) => {
                                if (closeResErr) {
                                    console.error('Failed to close results:', closeResErr);
                                }
                                conn.close((closeErr) => {
                                    if (closeErr) {
                                        console.error('Failed to close connection:', closeErr);
                                    }
                                });
                            });
                        });
                        return;
                    }

                    results.close((closeResErr) => {
                        if (closeResErr) {
                            console.error('Failed to close results:', closeResErr);
                        }
                        conn.close((closeErr) => {
                            if (closeErr) {
                                console.error('Failed to close connection:', closeErr);
                            }
                        });
                    });
                });
            });
        });
    });
};


// Promises

function promisesQuery(message) {
    driver.connect(config)
        .then((connection) => {
            conn = connection;
            conn.autoCommit = false;
            return conn.execute('SELECT tablename FROM system.tables');
        })
        .then((res) => {
            results = res;
            return results.getRows();
        })
        .then((rows) => {
            console.log(rows);
            return conn.commit();
        })
        .catch((err) => {
            console.error('Database error:', err);
            if (conn) {
                return conn.rollback().catch((rollbackErr) => {
                    console.error('Rollback failed:', rollbackErr);
                });
            }
        })
        .finally(() => {
            // Chain close() calls sequentially so conn.close() waits for results.close()
            const closeResults = results ?
                results.close().catch((err) => console.error('Failed to close results:', err)) :
                Promise.resolve();

            return closeResults.then(() => {
                if (conn) {
                    return conn.close().catch((err) => console.error('Failed to close connection:', err));
                }
            });
        });
};

// Promises Async

function asyncQuery(message) {
    driver.connect(config)
        .then((connection) => {
            conn = connection;
            conn.autoCommit = false;
            return conn.execute('SELECT tablename FROM system.tables');
        })
        .then((res) => {
            results = res;
            return results.getRows();
        })
        .then((rows) => {
            console.log(rows);
            return conn.commit();
        })
        .catch((err) => {
            console.error('Database error:', err);
            if (conn) {
                return conn.rollback();
            }
        })
        .finally(async () => {
            if (results) await results.close();
            if (conn) await conn.close();
        });
};


// async variation
/*

async function query(conn, sql, params) {
  let results = await conn.execute(sql,params);
  return await results.getRows();
}

(async () => {
  let conn = await driver.connect(config);
  console.log(conn.autoCommit);
  conn.autoCommit = true;
  console.log(conn.autoCommit);
  await conn.execute("start transaction");
  let results = await conn.execute('select tablename from system.tables limit 2');
  let rows = await results.getRows();
  for (let i = 0; i < rows.length; i++) {
    let results1 = await conn.execute("select field from system.fields where tablename = ? limit 2",[rows[i].TABLENAME]);
    let rows1 = await results1.getRows();
    for (let j = 0; j < rows1.length; j++) {
      console.log(rows[i].TABLENAME,rows1[j].FIELD);
    }
    results1.close();
  }
  results.close();
   conn.commit();
//  await conn.execute("commit");
  console.log(conn.autoCommit);
  conn.close();
})()
*/
