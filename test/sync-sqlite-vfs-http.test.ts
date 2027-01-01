import sqlite3InitModule, {
  type DB,
  type Sqlite3Static,
} from "@sqlite.org/sqlite-wasm";

import { assert } from "chai";
import {
  createHttpBackend,
  installHttpVfs,
  installSyncHttpVfs,
  type VFSHTTP,
} from "../dist/index.js";

const remoteURL =
  "https://orel.garga.net/maptiler-osm-2017-07-03-v3.6.1-europe.mbtiles";

const backTests = {
  shared: "HTTP VFS (multiplexed)",
  sync: "HTTP VFS (ersatz sync version)",
};

for (const back of Object.keys(backTests) as (keyof typeof backTests)[]) {
  describe(`integration: sync SQLite w/ ${backTests[back]}`, () => {
    let httpBackend: VFSHTTP.Backend;
    let db: DB;
    let sqlite3: Sqlite3Static;

    before((done) => {
      httpBackend = createHttpBackend({
        maxPageSize: 1024,
        backendType: back === "sync" ? "sync" : undefined,
      });

      sqlite3InitModule()
        .then(async (sq) => {
          sqlite3 = sq;

          assert.strictEqual(httpBackend.type, back);
          if (httpBackend.type === "shared") {
            const channel = await httpBackend.createNewChannel();
            installHttpVfs(sqlite3, channel, httpBackend.options);
          } else {
            installSyncHttpVfs(sqlite3, httpBackend.options);
          }

          db = new sqlite3.oo1.DB({
            filename: `file:${encodeURI(remoteURL)}`,
            vfs: "http",
          });
          assert.isTrue(db.isOpen());
          assert.strictEqual(db.dbFilename(), remoteURL);
          assert.strictEqual(db.dbName(), "main");
          assert.strictEqual(db.dbVfsName(), "http");
          done();
        })
        .catch(done);
    });

    after((done) => {
      db.close();
      httpBackend
        .close()
        .then(() => done())
        .catch(done);
    });

    it("should retrieve remote data", () => {
      const columnNames: string[] = [];
      const rows = db.exec(
        "SELECT zoom_level, tile_column, tile_row, tile_data FROM tiles WHERE zoom_level = 1",
        { rowMode: "array", columnNames },
      );
      assert.lengthOf(rows, 4);
      assert.sameMembers(columnNames, [
        "zoom_level",
        "tile_column",
        "tile_row",
        "tile_data",
      ]);
      rows.forEach((row) => {
        assert.strictEqual(row[0], 1);
        assert.isNumber(row[1]);
        assert.isNumber(row[2]);
        assert.instanceOf(row[3], Uint8Array);
      });
    });

    it("should support object row mode", () => {
      const columnNames: string[] = [];
      const rows = db.exec(
        "SELECT zoom_level, tile_column, tile_row, tile_data FROM tiles WHERE zoom_level = 1",
        { rowMode: "object", columnNames },
      );
      assert.lengthOf(rows, 4);
      assert.sameMembers(columnNames, [
        "zoom_level",
        "tile_column",
        "tile_row",
        "tile_data",
      ]);
      rows.forEach((row) => {
        assert.strictEqual(row.zoom_level, 1);
        assert.isNumber(row.tile_column);
        assert.isNumber(row.tile_row);
        assert.instanceOf(row.tile_data, Uint8Array);
      });
    });

    it("should support callbacks", () => {
      const columnNames: string[] = [];
      let calls = 0;
      const r = db.exec(
        "SELECT zoom_level, tile_column, tile_row, tile_data FROM tiles WHERE zoom_level = 1",
        {
          columnNames,
          callback: (row) => {
            assert.strictEqual(row[0], 1);
            assert.isNumber(row[1]);
            assert.isNumber(row[2]);
            assert.instanceOf(row[3], Uint8Array);
            calls++;
          },
        },
      );
      assert.instanceOf(r, sqlite3.oo1.DB);
      assert.equal(calls, 4);
    });

    it("should support callbacks in row object mode", () => {
      const columnNames: string[] = [];
      let calls = 0;
      const r = db.exec(
        "SELECT zoom_level, tile_column, tile_row, tile_data FROM tiles WHERE zoom_level = 1",
        {
          columnNames,
          rowMode: "object",
          callback: (row) => {
            assert.strictEqual(row.zoom_level, 1);
            assert.isNumber(row.tile_column);
            assert.isNumber(row.tile_row);
            assert.instanceOf(row.tile_data, Uint8Array);
            calls++;
          },
        },
      );
      assert.instanceOf(r, sqlite3.oo1.DB);
      assert.equal(calls, 4);
    });

    it("should support binding values", () => {
      const columnNames: string[] = [];
      let calls = 0;
      const r = db.exec(
        "SELECT zoom_level, tile_column, tile_row, tile_data FROM tiles WHERE zoom_level = $zoom",
        {
          bind: { $zoom: 1 },
          columnNames,
          callback: (row) => {
            assert.strictEqual(row[0], 1);
            assert.isNumber(row[1]);
            assert.isNumber(row[2]);
            assert.instanceOf(row[3], Uint8Array);
            calls++;
          },
        },
      );
      assert.instanceOf(r, sqlite3.oo1.DB);
      assert.equal(calls, 4);
    });

    it("should support binding values in arrays", () => {
      const columnNames: string[] = [];
      let calls = 0;
      const r = db.exec(
        "SELECT zoom_level, tile_column, tile_row, tile_data FROM tiles WHERE zoom_level = ?",
        {
          bind: [1],
          columnNames,
          callback: (row) => {
            assert.strictEqual(row[0], 1);
            assert.isNumber(row[1]);
            assert.isNumber(row[2]);
            assert.instanceOf(row[3], Uint8Array);
            calls++;
          },
        },
      );
      assert.instanceOf(r, sqlite3.oo1.DB);
      assert.equal(calls, 4);
    });

    it("should support preparing statements", () => {
      let rows = 0;
      const stmt = db
        .prepare(
          "SELECT zoom_level, tile_column, tile_row, tile_data FROM tiles WHERE zoom_level = ?",
        )
        .bind(1);
      assert.instanceOf(stmt, sqlite3.oo1.Stmt);
      assert.deepStrictEqual(stmt.getColumnNames(), [
        "zoom_level",
        "tile_column",
        "tile_row",
        "tile_data",
      ]);
      while (stmt.step()) {
        assert.strictEqual(stmt.getInt(0), 1);
        assert.isNumber(stmt.getInt(1));
        assert.isNumber(stmt.getInt(2));
        assert.instanceOf(stmt.getBlob(3), Uint8Array);
        rows++;
      }
      assert.equal(rows, 4);
    });
  });
}
