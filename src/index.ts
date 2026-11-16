// This is the user-facing API

import * as VFSHTTP from "./vfs-http-types.js";
import { debug } from "./vfs-http-types.js";

export { installHttpVfs } from "./vfs-http.js";
export * as VFSHTTP from "./vfs-http-types.js";
export { installSyncHttpVfs } from "./vfs-sync-http.js";

const noSharedBufferMsg =
  "SharedArrayBuffer is not available. " +
  "If your browser supports it, the webserver must send " +
  '"Cross-Origin-Opener-Policy: same-origin "' +
  'and "Cross-Origin-Embedder-Policy: require-corp" headers. ' +
  "Alternatively, if you do not intend to use concurrent connections, " +
  "pass `sync` to `createHttpBackend` to explicitly create a synchronous " +
  "HTTP backend and suppress this warning message.";
/**
 * Creates a new HTTP backend worker that can support multiple SQLite threads.
 * The cache is shared only if the environment supports SharedArrayBuffer.
 *
 * This is always the case in Node.js, but it requires a cross-origin isolated
 * environment in the browser.
 *
 * @param {VFSHTTP.Options} [options] Options object
 * @returns {VFSHTTP.Backend}
 */
export function createHttpBackend(options?: VFSHTTP.Options): VFSHTTP.Backend {
  debug["threads"]("Creating new HTTP VFS backend thread");

  if (
    typeof SharedArrayBuffer === "undefined" ||
    options?.backendType === "sync"
  ) {
    if (options?.backendType === "shared") throw new Error(noSharedBufferMsg);
    if (options?.backendType !== "sync")
      console.warn(
        noSharedBufferMsg + " Falling back to the legacy HTTP backend.",
      );
    return {
      type: "sync",
      worker: null,
      options,
      createNewChannel: () => {
        throw new Error("Sync backend does not support channels");
      },
      close: () => Promise.resolve(),
      terminate: () => undefined,
    };
  }

  let nextId = 1;
  const worker = new Worker(new URL("./vfs-http-worker.js", import.meta.url), {
    type: "module",
  });
  worker.postMessage({ msg: "init", options });

  interface PendingConsumer {
    id: number;
    channel: MessageChannel;
    resolve?: (value: VFSHTTP.BackendChannel) => void;
    timeout?: ReturnType<typeof setTimeout>;
  }

  const consumers: Record<number, PendingConsumer> = {};

  worker.onmessage = ({ data }) => {
    debug["threads"]("Received control message reply", data);
    switch (data.msg) {
      case "ack":
        if (!consumers[data.id]) {
          console.error("Invalid response received from backend", data);
          return;
        }
        debug["threads"]("New HTTP VFS channel created", consumers);
        consumers[data.id].resolve?.({
          port: consumers[data.id].channel.port2,
          shm: data.shm,
        });
        clearTimeout(consumers[data.id].timeout);
        delete consumers[data.id].resolve;
        delete consumers[data.id].timeout;
        return;
    }
  };

  return {
    type: "shared",
    worker,
    options,
    createNewChannel: () => {
      debug["threads"]("Creating a new HTTP VFS channel");
      const channel = new MessageChannel();
      const id = nextId++;
      worker.postMessage({ msg: "handshake", port: channel.port1, id }, [
        channel.port1,
      ]);
      return new Promise<VFSHTTP.BackendChannel>((resolve, reject) => {
        const timeout = setTimeout(() => {
          delete consumers[id];
          reject("Timeout while waiting on backend");
        }, options?.timeout ?? VFSHTTP.defaultOptions.timeout);
        consumers[id] = { id, channel, resolve, timeout };
      });
    },
    terminate: () => {
      worker.terminate();
    },
    close: () => {
      debug["threads"]("Closing the HTTP VFS channel");
      worker.postMessage({ msg: "close" });
      return new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject("Timeout while waiting on backend");
        }, options?.timeout ?? VFSHTTP.defaultOptions.timeout);
        worker.onmessage = ({ data }) => {
          debug["threads"]("Received close response", data);
          if (data.msg === "ack" && data.id === undefined) {
            resolve();
            clearTimeout(timeout);
          }
        };
      });
    },
  };
}
