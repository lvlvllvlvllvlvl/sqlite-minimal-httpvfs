import { execSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as process from "node:process";
import * as url from "node:url";

describe("integration tests", () => {
  const dirname = url.fileURLToPath(new URL(import.meta.url).href);
  const testDir = path.resolve(dirname, "..", "integration");
  const list = fs.readdirSync(testDir);

  const install =
    process.env.SQLITE_INSTALL_CMD ?? "npm link sqlite-minimal-httpvfs";
  const root = process.cwd();

  for (const test of list) {
    if (!fs.statSync(path.resolve(testDir, test)).isDirectory()) continue;

    const karmaPath = path.resolve(testDir, `${test}.karma.cjs`);
    let karma = false;
    try {
      fs.statSync(karmaPath);
      karma = true;
    } catch {
      /* empty */
    }

    it(test + (karma ? " (karma)" : " (node)"), async () => {
      try {
        process.chdir(path.resolve(testDir, test));
        try {
          fs.rmSync("package-lock.json");
        } catch {
          /* empty */
        }
        try {
          fs.rmdirSync("node_modules", { recursive: true });
        } catch {
          /* empty */
        }
        execSync("npm install");
        execSync(install);
        const env = { ...process.env, CI: "false" };
        if (karma) {
          execSync("npm run build", { stdio: "pipe", env });
          process.chdir(root);
          execSync(`karma start ${karmaPath}`, { env });
        } else {
          execSync("npm test", { env });
        }
      } catch (e) {
        const execErr = e as Error & { stdout: Buffer; stderr: Buffer };
        if (execErr.stdout) console.error(execErr.stdout.toString());
        if (execErr.stderr) console.error(execErr.stderr.toString());
        throw e;
      }
    });
  }
});
