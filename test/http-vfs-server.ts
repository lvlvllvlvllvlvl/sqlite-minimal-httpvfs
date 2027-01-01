import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";

const database = readFileSync(
  new URL("./http-vfs-fixture.sqlite", import.meta.url),
);
const compressedDatabase = gzipSync(database);

const server = createServer((request, response) => {
  process.stdout.write(
    `${JSON.stringify({
      type: "request",
      method: request.method,
      range: request.headers.range,
      url: request.url,
    })}\n`,
  );

  const status = request.url === "/fixture.sqlite" ? 200 : 404;

  if (request.method === "HEAD") {
    response.writeHead(status, {
      "Accept-Ranges": "bytes",
      "Content-Encoding": "gzip",
      "Content-Length": compressedDatabase.byteLength,
    });
    response.end();
    return;
  }

  const range = request.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
  if (range) {
    const start = Number(range[1]);
    const end = Math.min(Number(range[2]), database.byteLength - 1);
    const bytes = database.subarray(start, end + 1);
    response.writeHead(status === 200 ? 206 : status, {
      "Accept-Ranges": "bytes",
      "Content-Length": bytes.byteLength,
      "Content-Range": `bytes ${start}-${end}/${database.byteLength}`,
    });
    response.end(bytes);
    return;
  }

  response.writeHead(status, {
    "Content-Encoding": "gzip",
    "Content-Length": compressedDatabase.byteLength,
  });
  response.end(compressedDatabase);
});

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not determine local HTTP fixture address");
  }
  process.stdout.write(
    `${JSON.stringify({ type: "ready", port: address.port })}\n`,
  );
});

process.stdin.once("end", () => server.close(() => process.exit(0)));
process.stdin.resume();
