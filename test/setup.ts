// Some quick hacks to make SQLite WASM work in Node.js

import { performance } from "node:perf_hooks";
import { MessageChannel, MessagePort } from "node:worker_threads";
/// <reference path='./modules.d.ts' />
import WebWorker from "@mmomtchev/web-worker";
// Binary version of the classic xmlhttprequest
import { XMLHttpRequest as _XMLHttpRequest } from "#XMLHttpRequest.cjs";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;
(globalThis as unknown as { location: { href: string } }).location = {
  href: "http://localhost/",
};

globalThis.Worker = class Worker extends WebWorker {
  constructor(specifier: string, options = {}) {
    super(specifier, { ...options, type: "module" });
  }
} as typeof WebWorker;

(globalThis as unknown as { MessagePort: typeof MessagePort }).MessagePort =
  MessagePort;
(
  globalThis as unknown as { MessageChannel: typeof MessageChannel }
).MessageChannel = MessageChannel;

(globalThis as unknown as { performance: typeof performance }).performance =
  performance;

if (typeof globalThis.XMLHttpRequest === "undefined") {
  (
    globalThis as unknown as { XMLHttpRequest: typeof _XMLHttpRequest }
  ).XMLHttpRequest = class XMLHttpRequest extends _XMLHttpRequest {
    get response() {
      const r = Uint8Array.from(
        (this as unknown as { responseText: string }).responseText
          .split("")
          .map((x: string) => x.charCodeAt(0)),
      ).buffer;
      return r;
    }
  };
}
