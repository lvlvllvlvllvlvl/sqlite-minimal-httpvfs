import * as path from "node:path";
import * as ghpages from "gh-pages";

process.stdout.write('Publishing to "gh-pages" branch... ');
ghpages.publish(
  path.resolve(new URL(import.meta.url).pathname, "..", "..", "docs/examples"),
  { message: "Updated documentation" },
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
