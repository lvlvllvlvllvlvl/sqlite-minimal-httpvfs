import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export interface HttpFixture {
  url: string;
  requests: { method: string; range?: string; url?: string }[];
  close: () => Promise<void>;
}

export async function startHttpFixture(): Promise<HttpFixture> {
  const requests: HttpFixture["requests"] = [];
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      fileURLToPath(new URL("./http-vfs-server.ts", import.meta.url)),
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const lines = createInterface({ input: child.stdout });

  const port = await new Promise<number>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) =>
      reject(new Error(`HTTP fixture exited before startup (${code})`)),
    );
    lines.on("line", (line) => {
      const message = JSON.parse(line) as {
        type: "ready" | "request";
        port?: number;
        method?: string;
        range?: string;
        url?: string;
      };
      if (message.type === "ready" && message.port) resolve(message.port);
      if (message.type === "request") {
        requests.push({
          method: message.method ?? "GET",
          range: message.range,
          url: message.url,
        });
      }
    });
  });

  return {
    url: `http://127.0.0.1:${port}/fixture.sqlite`,
    requests,
    close: () => {
      lines.close();
      return new Promise<void>((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code) =>
          code === 0
            ? resolve()
            : reject(new Error(`HTTP fixture exited with code ${code}`)),
        );
        child.stdin.end();
      });
    },
  };
}
