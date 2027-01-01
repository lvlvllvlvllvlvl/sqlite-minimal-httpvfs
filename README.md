# sqlite-minimal-httpvfs

HTTP VFS for SQLite WASM

[![License: ISC](https://img.shields.io/github/license/lvlvllvlvllvlvl/sqlite-minimal-httpvfs)](https://github.com/lvlvllvlvllvlvl/sqlite-minimal-httpvfs/blob/main/LICENSE)
[![npm version](https://img.shields.io/npm/v/sqlite-minimal-httpvfs)](https://www.npmjs.com/package/sqlite-minimal-httpvfs)
[![test](https://github.com/lvlvllvlvllvlvl/sqlite-minimal-httpvfs/actions/workflows/test.yml/badge.svg)](https://github.com/lvlvllvlvllvlvl/sqlite-minimal-httpvfs/actions/workflows/test.yml)

This project is a fork of [@mmomtchev](https://github.com/mmomtchev/)/[sqlite-wasm-http](https://github.com/lvlvllvlvllvlvl/sqlite-minimal-httpvfs) inspired by [@phiresky](https://github.com/phiresky/)/[sql.js-httpvfs](https://github.com/phiresky/sql.js-httpvfs).

This fork contains only the vfs, not the wasm distribution or webworker code. Install the vfs into your `@sqlite.org/sqlite-wasm` instance using `installHttpVfs` (shared cache) or `installSyncHttpVfs`.

The shared cache version uses `SharedArrayBuffer` which requires that the server hosting the JS code sends [`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` headers](https://web.dev/coop-coep/) (aka CORS 2).

The [Github Pages live demo](https://lvlvllvlvllvlvl.github.io/sqlite-minimal-httpvfs/) uses the sync backend since as of February 2024 Github Pages still does not support cross-origin isolation (please, [upvote](https://github.com/orgs/community/discussions/13309)).

Ony ES6 module mode is supported at the moment, CommonJS is not supported and this includes TypeScript transpiled to CommonJS - you have to transpile to ES6 in order to use this module.

You can check [test/integration](https://github.com/lvlvllvlvllvlvl/sqlite-minimal-httpvfs/blob/main/test/integration) for examples for the various environments that are currently tested and supported.

# Status

Experimental

## Installation

```bash
npm install sqlite-minimal-httpvfs @sqlite.org/sqlite-wasm
```

Note that `@sqlite.org/sqlite-wasm` is a peer dependency and must be installed separately.

If you are not already familiar with [@phiresky](https://github.com/phiresky/)/[sql.js-httpvfs](https://github.com/phiresky/sql.js-httpvfs), there is a brief presentation in the [Overview](#Overview) section.

You can also check [`repoe webapp`](https://repoe-fork.github.io/webapp/?tab=sql) for an example project that uses this library.

## Compressed responses and file size

Some servers gzip `HEAD` responses and report the compressed `Content-Length`, even though `Range` requests address the uncompressed file. When the `Content-Encoding` is not `identity`, or `Content-Length` is missing, the VFS sends `GET` with `Range: bytes=0-0` and reads the total file size from `Content-Range`. The range request must return `206` and include a valid `Content-Range` header.

For cross-origin requests, expose `Content-Encoding` and `Content-Range` with `Access-Control-Expose-Headers` so the VFS can read them. If the file size is already known, pass it as `maxFileSize` to skip `HEAD` and size detection.

## Page size

It is highly recommended to decrease your SQLite page size to 1024 bytes for maximum performance:

```
PRAGMA JOURNAL_MODE = DELETE;
PRAGMA page_size = 1024;
-- Do it for every FTS table you have
-- (geospatial datasets do not use full text search)
INSERT INTO ftstable(ftstable) VALUES ('optimize');
-- Reorganize database and apply changed page size
-- Sometimes you will be surprised by the new size of your DB
VACUUM;
```

Note that you may not be able to change the page size of an existing database ("Runtime error: attempt to write a readonly database").
In that case, `VACUUM INTO 'new-database.sqlite3';` instead.

## Using the SQLite API

This method allows using the raw SQLite interface with the added support of an HTTP VFS. This library provides only the VFS implementation, you are responsible for managing your own workers.

### Inside the SQLite worker

```typescript
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { installHttpVfs } from "sqlite-minimal-httpvfs";

const sqlite3 = await sqlite3InitModule();

self.onmessage = (ev) => {
  if (ev.data.httpChannel) {
    // Install the VFS using the channel provided by the main thread
    installHttpVfs(sqlite3, ev.data.httpChannel, ev.data.httpOptions);
  }
};
```

### In the main thread

```typescript
import { createHttpBackend } from "sqlite-minimal-httpvfs";

const remoteURL =
  "https://velivole.b-cdn.net/maptiler-osm-2017-07-03-v3.6.1-europe.mbtiles";

// createHttpBackend will autodetect if you can use SharedArrayBuffer or not
const httpBackend = createHttpBackend({
  maxPageSize: 4096, // this is the current default SQLite page size
  timeout: 10000, // 10s
  cacheSize: 4096, // 4 MB
});

// Create your own worker
const worker = new Worker(new URL("./worker.js", import.meta.url), {
  type: "module",
});

// Multiple DB workers can be created, all sharing the same backend cache
if (httpBackend.type === "shared") {
  const channel = await httpBackend.createNewChannel();
  worker.postMessage(
    { httpChannel: channel, httpOptions: httpBackend.options },
    [channel.port],
  );
}
```

## Further information

- [The full `sqlite-wasm-http` API](https://github.com/lvlvllvlvllvlvl/sqlite-minimal-httpvfs/blob/integration-tests/docs/API.md)
- [The SQLite WASM main documentation](https://sqlite.org/wasm/doc/trunk/index.md)

# Overview

This package includes a browser-compatible version of SQLite3 compiled to WASM. SQLite3 already supports user-defined VFS - both in its original C API and in its very recent new JS API. The JS API includes an OPFS VFS driver which is the reason this project is being pushed by Google and has very good chances of becoming an industry reference. This package adds an additional HTTP VFS driver that uses HTTP `Range` requests - the same that are used by clients supporting resuming of failed downloads - to implement a filesystem-like random access for SQLite3.

The main drawback of SQLite3 - as it is the case of almost all C/C++ software built to WASM for the web - is that it is fully synchronous. Accordingly, the SQLite3 WASM comes with two APIs - one, fully synchronous, which works a lot like the C/C++ version, and another one - which runs SQLite3 in a Web Worker and communicates with it by message passing implemented in a `Promise`-based wrapper.

Currently, the builtin multithreading of the C/C++ version of SQLite3 is not enabled in the WASM version. This means that the only way to have multiple concurrent connections to one (or more) databases is to run several independent SQLite3 workers.

OPFS and HTTP further complicate that situation - as both are intrinsically asynchronous APIs. This is why the HTTP driver comes in two flavors:

- a more modern one, that uses a dedicated HTTP worker thread to run asynchronously all HTTP operations for all SQLite3 workers and implements sharing of the cache between those
- and a more compatible one, that runs synchronously all HTTP operations in the SQLite3 thread that invoked them and does not support cache sharing between workers

If you do not intend to run concurrent queries using multiple workers, both backends will be equivalent to you.

# Performance

## Prefetching and code-splitting

This module has been designed for being bundled with a modern web bundler - which should correctly identify the chunks to be shared between main and the workers.

Also, if you bundler supports preloading, preloading the WASM chunk can greatly improve the initial loading times. You should check [`webpack.config.cjs`](https://github.com/lvlvllvlvllvlvl/sqlite-minimal-httpvfs/blob/main/webpack.config.cjs) for an example that uses preloading.

# Developer mode

```
npm run start
```

If you open `http://localhost:9000` you will have a `SharedArrayBuffer` environment, and if you open `http://<your-ip>:9000`, you will have a legacy environment. This is because a non-`https` environment can be cross-origin isolated only if running on `localhost`.

## Debug output

Browser mode:

```
SQLITE_DEBUG=vfs,threads,cache npm run start
```

Node.js

```
SQLITE_DEBUG=vfs,threads,cache mocha
```

# Overview

[![Overview](https://raw.githubusercontent.com/lvlvllvlvllvlvl/sqlite-minimal-httpvfs/main/docs/overview.png)](https://github.com/lvlvllvlvllvlvl/sqlite-minimal-httpvfs/blob/main/docs/overview.png)

# Copyright

ISC License

Copyright (c) 2023-2024, Momtchil Momtchev <momtchil@momtchev.com>

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
