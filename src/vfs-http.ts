// This is the VFS layer for the shared backend
// It runs in each SQLite worker thread that uses it
// and it is fully synchronous
// It communicates with the single shared HTTP thread in vfs-http-worker.ts

import * as VFSHTTP from './vfs-http-types.js';
import { debug } from './vfs-http-types.js';
import { Sqlite3Static, WasmPointer, sqlite3_file } from '@sqlite.org/sqlite-wasm';

interface FileDescriptor {
  fid: WasmPointer;
  url: string;
  sq3File: sqlite3_file;
}
const openFiles: Record<WasmPointer, FileDescriptor> = {};

export function installHttpVfs(
  sqlite3: Sqlite3Static,
  backend: VFSHTTP.BackendChannel,
  options?: VFSHTTP.Options) {
  if (typeof SharedArrayBuffer === 'undefined') {
    throw new Error('SharedArrayBuffer is not available. ' +
      'If your browser supports it, the webserver must send ' +
      '"Cross-Origin-Opener-Policy: same-origin "' +
      'and "Cross-Origin-Embedder-Policy: require-corp" headers.');
  }
  if (!backend ||
    !(backend.port instanceof MessagePort) ||
    !(backend.shm instanceof SharedArrayBuffer))
    throw new Error('No backend message channel in options');
  const lock = new Int32Array(backend.shm, backend.shm.byteLength - Int32Array.BYTES_PER_ELEMENT);
  const shm = new Uint8Array(backend.shm, 0, backend.shm.byteLength - Int32Array.BYTES_PER_ELEMENT);

  const capi = sqlite3.capi;
  const wasm = sqlite3.wasm;
  const sqlite3_vfs = capi.sqlite3_vfs;
  const sqlite3_io_methods = capi.sqlite3_io_methods;

  const httpVfs = new sqlite3_vfs();
  const httpIoMethods = new sqlite3_io_methods();

  httpVfs.$iVersion = 1;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  httpVfs.$szOsFile = (capi.sqlite3_file as any).structInfo.sizeof;
  httpVfs.$mxPathname = 1024;
  httpVfs.$zName = wasm.allocCString('http', false);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (httpVfs as any).xDlOpen = (httpVfs as any).xDlError = (httpVfs as any).xDlSym = (httpVfs as any).xDlClose = 0;

  // This the sync/async wait mechanism
  // We send messages to the async backend that manages multiple consumers
  // Then we wait synchronously on a SharedArrayBuffer
  const sendAndWait = (msg: VFSHTTP.Message) => {
    Atomics.store(lock, 0, VFSHTTP.SYNC.WORKMSG);
    backend.port.postMessage(msg);
    let r, rc;
    do {
      r = Atomics.wait(lock, 0, VFSHTTP.SYNC.WORKMSG, options?.timeout ?? VFSHTTP.defaultOptions.timeout);
      rc = Atomics.load(lock, 0);
      // If the backend manages to complete the operation before the wait
      // on the next iteration will be having a pending notify that must
      // be consumed
    } while (r === 'ok' && rc === VFSHTTP.SYNC.WORKMSG);
    if (r === 'timed-out') {
      console.error(`Shared HTTP VFS consumer: backend timeout on ${msg.msg} for ${msg.url}`);
      return -1;
    }
    return rc;
  };

  const ioSyncWrappers = {
    xCheckReservedLock: function (fid: WasmPointer, out: WasmPointer): number {
      debug['vfs']('xCheckReservedLock', fid, out);
      wasm.poke(out, 0, 'i32');
      return 0;
    },
    xClose: function (fid: WasmPointer): number {
      debug['vfs']('xClose', fid);
      if (!openFiles[fid]) {
        return capi.SQLITE_NOTFOUND;
      }
      delete openFiles[fid];
      return 0;
    },
    xDeviceCharacteristics: function (fid: WasmPointer): number {
      debug['vfs']('xDeviceCharacteristics', fid);
      return capi.SQLITE_IOCAP_IMMUTABLE;
    },
    xFileControl: function (fid: WasmPointer, op: number, arg: number): number {
      debug['vfs']('xFileControl', fid, op, arg);
      if (op === capi.SQLITE_FCNTL_SYNC)
        return capi.SQLITE_OK;
      return capi.SQLITE_NOTFOUND;
    },
    xFileSize: function (fid: WasmPointer, size: WasmPointer) {
      debug['vfs']('xFileSize', fid, size);
      if (!openFiles[fid]) {
        return capi.SQLITE_NOTFOUND;
      }
      const r = sendAndWait({ msg: 'xFilesize', url: openFiles[fid].url });
      if (r !== 0) {
        return capi.SQLITE_IOERR;
      }
      const sz = new BigUint64Array(backend.shm, 0, 1)[0];
      debug['vfs']('file size is ', sz);
      wasm.poke64(size, sz);
      return capi.SQLITE_OK;
    },
    xLock: function (fid: WasmPointer, lock: number) {
      debug['vfs']('xLock', fid, lock);
      return 0;
    },
    xRead: function (fid: WasmPointer, dest: WasmPointer, n: number, offset: bigint) {
      debug['vfs']('xRead', fid, dest, n, offset);
      if (Number(offset) > Number.MAX_SAFE_INTEGER) {
        // CampToCamp are not supported
        return capi.SQLITE_TOOBIG;
      }
      if (!openFiles[fid]) {
        return capi.SQLITE_NOTFOUND;
      }
      const r = sendAndWait({ msg: 'xRead', url: openFiles[fid].url, n, offset });
      if (r !== 0) {
        return capi.SQLITE_IOERR;
      }
      wasm.heap8u().set(shm.subarray(0, n), dest);
      return capi.SQLITE_OK;
    },
    xSync: function (fid: WasmPointer, flags: number) {
      debug['vfs']('xSync', fid, flags);
      return 0;
    },
    xTruncate: function (fid: WasmPointer, size: number) {
      debug['vfs']('xTruncate', fid, size);
      return 0;
    },
    xUnlock: function (fid: WasmPointer, lock: number) {
      debug['vfs']('xUnlock', fid, lock);
      return 0;
    },
    xWrite: function (fid: WasmPointer, src: Uint8Array, n: number, offset: bigint) {
      debug['vfs']('xWrite', fid, src, n, offset);
      return capi.SQLITE_READONLY;
    }
  };

  const vfsSyncWrappers = {
    xAccess: function (vfs: WasmPointer,
      name: WasmPointer,
      flags: number,
      out: WasmPointer) {
      debug['vfs']('xAccess', vfs, name, flags, out);
      if ((flags & capi.SQLITE_OPEN_READONLY) === 0) {
        wasm.poke(out, 0, 'i32');
        return capi.SQLITE_OK;
      }
      const url = wasm.cstrToJs(name) as string;
      const r = sendAndWait({ msg: 'xAccess', url });
      if (r !== 0) {
        return capi.SQLITE_IOERR;
      }
      const result = new Uint32Array(backend.shm, 0, 1)[0];
      wasm.poke(out, result, 'i32');
      return capi.SQLITE_OK;
    },
    xCurrentTime: function (vfs: WasmPointer, out: WasmPointer) {
      debug['vfs']('xCurrentTime', vfs, out);
      wasm.poke64f(out, 2440587.5 + (new Date().getTime() / 86400000));
      return capi.SQLITE_OK;
    },
    xCurrentTimeInt64: function (vfs: WasmPointer, out: WasmPointer) {
      debug['vfs']('xCurrentTimeInt64', vfs, out);
      wasm.poke64(out, (BigInt(2440587) * BigInt(86400000)) + BigInt(43200000) + BigInt(new Date().getTime()));
      return capi.SQLITE_OK;
    },
    xDelete: function (vfs: WasmPointer, name: WasmPointer, doSyncDir: number) {
      debug['vfs']('xDelete', vfs, name, doSyncDir);
      return capi.SQLITE_READONLY;
    },
    xFullPathname: function (vfs: WasmPointer,
      name: WasmPointer,
      nOut: number,
      pOut: WasmPointer) {
      debug['vfs']('xFullPathname', vfs, name, nOut, pOut);
      const i = wasm.cstrncpy(pOut, name, nOut);
      return (i < nOut) ? capi.SQLITE_OK : capi.SQLITE_CANTOPEN;
    },
    xGetLastError: function (vfs: WasmPointer,
      nOut: number,
      pout: WasmPointer) {
      debug['vfs']('xGetLastError', vfs, nOut, pout);
      return 0;
    },
    xOpen: function (vfs: WasmPointer,
      name: WasmPointer,
      fid: WasmPointer,
      flags: number,
      pOutFlags: WasmPointer) {
      debug['vfs']('xOpen', vfs, name, fid, flags, pOutFlags);
      if (name === 0) {
        console.error('HTTP VFS does not support anonymous files');
        return capi.SQLITE_CANTOPEN;
      }
      if (typeof name !== 'number') {
        return capi.SQLITE_ERROR;
      }
      wasm.poke(pOutFlags, capi.SQLITE_OPEN_READONLY, 'i32');
      const url = wasm.cstrToJs(name) as string;
      const fh = Object.create(null) as FileDescriptor;
      fh.fid = fid;
      fh.url = url;
      fh.sq3File = new capi.sqlite3_file(fid);
      fh.sq3File.$pMethods = httpIoMethods.pointer;
      openFiles[fid] = fh;

      const r = sendAndWait({ msg: 'xOpen', url });
      if (r < 0) {
        return capi.SQLITE_IOERR;
      }
      if (r !== 0) {
        debug['vfs']('xOpen', r);
        return capi.SQLITE_CANTOPEN;
      }
      return capi.SQLITE_OK;
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sqlite3.vfs.installVfs({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    io: { struct: httpIoMethods, methods: ioSyncWrappers as any },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vfs: { struct: httpVfs, methods: vfsSyncWrappers as any }
  });

  /*
  if ((sqlite3.oo1 as any).DB.dbCtorHelper) {
    (sqlite3.oo1 as any).DB.dbCtorHelper.setVfsPostOpenSql(
      httpVfs.pointer,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      function (oo1Db: any, sqlite3: any) {
        sqlite3.capi.sqlite3_busy_timeout(oo1Db, options?.timeout ?? VFSHTTP.defaultOptions.timeout);
        sqlite3.capi.sqlite3_exec(oo1Db, [
          'PRAGMA journal_mode=DELETE;',
          'PRAGMA cache_size=0;'
        ], 0, 0, 0);
      }
    );
  }
  */
}
