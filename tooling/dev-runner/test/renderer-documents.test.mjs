// The pages a packaged app serves from its own origin. A page reaches the package by its name alone, in two lists: the
// stage's table and the builder's `files:`. One missing from either builds, is served in dev, and is a 404 in the package.
// The production build refuses any page `verify-production-renderer.mjs` does not name, so its names are all there are.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const REPO = join(import.meta.dirname, "..", "..", "..");
const named = (path, pattern) =>
  [...readFileSync(join(REPO, path), "utf8").matchAll(pattern)].map(([, name]) => name).sort();

test("every page of the production renderer is staged, and is in the archive", () => {
  const pages = named(
    "packages/electron-shell/scripts/verify-production-renderer.mjs",
    /path !== "([\w-]+\.html)"/g,
  );
  assert.ok(pages.includes("index.html") && pages.length > 1, `it names ${pages.join(", ")}`);
  assert.deepEqual(
    named("scripts/stage-package.mjs", /stage: "app\/shell\/renderer\/([\w-]+\.html)"/g),
    pages,
  );
  assert.deepEqual(
    named(
      "scripts/stage-package.mjs",
      /from: "packages\/electron-shell\/dist\/renderer\/([\w-]+\.html)"/g,
    ),
    pages,
  );
  assert.deepEqual(
    named(
      "apps/desktop/packaging/electron-builder.yml",
      /^ {2}- shell\/renderer\/([\w-]+\.html)$/gm,
    ),
    pages,
  );
});
