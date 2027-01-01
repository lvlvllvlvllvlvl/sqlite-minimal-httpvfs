import * as path from "node:path";
import * as ghpages from "gh-pages";

// gh-pages pushes from its own clone, which doesn't inherit the credentials
// that actions/checkout stores in the workspace's git config.
const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
const auth =
  token && repository
    ? {
        repo: `https://x-access-token:${token}@github.com/${repository}.git`,
        // Keep the token out of error output.
        silent: true,
      }
    : {};

process.stdout.write('Publishing to "gh-pages" branch... ');
ghpages.publish(
  path.resolve(new URL(import.meta.url).pathname, "..", "..", "docs/examples"),
  { message: "Updated documentation", ...auth },
  (err) => {
    if (err) {
      process.stdout.write("error\n");
      console.error(err);
      process.exit(1);
    } else {
      process.stdout.write("success\n");
      process.exit(0);
    }
  },
);
