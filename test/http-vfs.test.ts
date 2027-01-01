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
import { type HttpFixture, startHttpFixture } from "./http-vfs-fixture.js";

for (const backendType of ["sync", "shared"] as const) {
  describe(`local HTTP VFS (${backendType})`, () => {
    let fixture: HttpFixture;
    let backend: VFSHTTP.Backend;
    let sqlite3: Sqlite3Static;
    let db: DB;

    before(async () => {
      fixture = await startHttpFixture();
      backend = createHttpBackend({ maxPageSize: 1024, backendType });
      sqlite3 = await sqlite3InitModule();

      if (backend.type === "shared") {
        const channel = await backend.createNewChannel();
        installHttpVfs(sqlite3, channel, backend.options);
      } else {
        installSyncHttpVfs(sqlite3, backend.options);
      }

      db = new sqlite3.oo1.DB({
        filename: `file:${encodeURI(fixture.url)}`,
        vfs: "http",
      });
    });

    after(async () => {
      if (db?.isOpen()) db.close();
      await backend?.close();
      await fixture?.close();
    });

    it("uses the byte-range total when HEAD reports a gzip length", async () => {
      const rows = db.exec("SELECT value FROM stats", { rowMode: "object" });
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.deepStrictEqual(rows, [{ value: "ready" }]);
      assert.include(
        fixture.requests.map((request) => request.range),
        "bytes=0-0",
      );
    });

    it("rejects a non-existent database", () => {
      let missingDb: DB | undefined;
      try {
        assert.throws(() => {
          missingDb = new sqlite3.oo1.DB({
            filename: `file:${encodeURI(`${fixture.url}.missing`)}`,
            vfs: "http",
          });
        });
      } finally {
        if (missingDb?.isOpen()) missingDb.close();
      }
    });
  });
}
