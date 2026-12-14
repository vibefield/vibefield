// Run the dev-runner suite on Windows, including newly added files by default.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const runner = join(import.meta.dirname, "..", "tooling", "dev-runner");
const files = readdirSync(join(runner, "test"))
  .filter((file) => file.endsWith(".test.mjs"))
  .map((file) => join("test", file));
if (!files.length) throw new Error("No dev-runner tests found");
console.log(`Running ${files.length} Windows dev-runner test files.`);
const result = spawnSync(process.execPath, ["--test", ...files], { cwd: runner, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
