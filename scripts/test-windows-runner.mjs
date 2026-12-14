// Run the dev-runner suite on Windows, including newly added files by default.
// The Mac release checks still run in the full suite under pnpm verify.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const runner = join(import.meta.dirname, "..", "tooling", "dev-runner");
const macRelease = new Set([
  "host-links.test.mjs", // Mach-O install names and builder paths
  "stage-simulator-fixture.test.mjs", // Xcode Simulator and Unix process groups
  "testflight-web-gate.test.mjs", // Apple distribution scripts
]);
const files = readdirSync(join(runner, "test"))
  .filter((file) => file.endsWith(".test.mjs") && !macRelease.has(file))
  .map((file) => join("test", file));
if (!files.length) throw new Error("No dev-runner tests found");
console.log(
  `Windows dev-runner tests · ${files.length} files. macOS checks run separately (${[...macRelease].join(", ")}).`,
);
const result = spawnSync(process.execPath, ["--test", ...files], { cwd: runner, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
