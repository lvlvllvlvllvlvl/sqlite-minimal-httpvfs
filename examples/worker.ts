import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { installHttpVfs } from "sqlite-minimal-httpvfs";

sqlite3InitModule().then((sqlite3) => {
  console.log("SQLite3 initialized in worker");
  let db: InstanceType<typeof sqlite3.oo1.DB> | null = null;

  self.onmessage = async (ev) => {
    const { type, ...args } = ev.data;
    console.log("Worker received message", type, args);

    if (type === "init-vfs") {
      // Not used by the current index.ts but good to have
      // ...
    }

    if (ev.data.httpChannel) {
      console.log("Installing HTTP VFS in worker");
      installHttpVfs(sqlite3, ev.data.httpChannel, ev.data.httpOptions);
      return;
    }

    try {
      switch (type) {
        case "open":
          if (db) db.close();
          db = new sqlite3.oo1.DB(args.filename, "r");
          self.postMessage({
            type: "open-result",
            result: { filename: args.filename, vfs: db.dbVfsName() },
          });
          break;
        case "exec":
          db.exec(args.sql, {
            callback: (row: unknown) => {
              self.postMessage({ type: "row", row: { row } });
            },
          });
          self.postMessage({ type: "exec-result", result: {} });
          break;
        case "config-get":
          {
            const vfsList = sqlite3.capi.sqlite3_vfs_find(null) ? ["http"] : [];
            self.postMessage({
              type: "config-get-result",
              result: { vfsList },
            });
          }
          break;
        case "close":
          if (db) db.close();
          db = null;
          self.postMessage({ type: "close-result", result: {} });
          break;
      }
    } catch (e: unknown) {
      self.postMessage({
        type: `${type}-result`,
        error: (e as Error).toString(),
      });
    }
  };
  self.postMessage({ type: "ready" });
});
