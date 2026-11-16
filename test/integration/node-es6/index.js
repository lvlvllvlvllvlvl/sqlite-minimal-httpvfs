import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { installHttpVfs, createHttpBackend } from "sqlite-minimal-httpvfs";

import "./setup.js";

(async function main() {
  const httpBackend = createHttpBackend({
    maxPageSize: 1024,
    timeout: 10000,
  });

  const sqlite3 = await sqlite3InitModule();

  const channel = await httpBackend.createNewChannel();
  installHttpVfs(sqlite3, channel, httpBackend.options);

  const db = new sqlite3.oo1.DB({
    filename:
      "file:" +
      encodeURI(
        "https://velivole.b-cdn.net/maptiler-osm-2017-07-03-v3.6.1-europe.mbtiles",
      ),
    vfs: "http",
  });

  const rows = db.exec("SELECT * FROM tiles WHERE zoom_level = 1");

  if (rows.length < 4) throw new Error("Could not retrieve all rows");

  db.close();
  await httpBackend.close();
})();
