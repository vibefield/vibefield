// The fieldd integration tests are opt-in. Refuse to turn a missing pinned
// daemon or an absent transcript into a successful run with skipped tests.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { rosettadBinary } from "./siblings.mjs";

const bin = rosettadBinary();
if (!bin?.path || !existsSync(bin.path)) {
  throw new Error("Build the pinned History daemon first with pnpm siblings:build");
}
const home = join(bin.dir, "groundtruth/claude-code/fixtures/2.1.241/basic-chat/claude-config");
if (!existsSync(home)) throw new Error(`Missing pinned transcript fixture at ${home}`);

const cwd = join(import.meta.dirname, "..", "packages", "fieldd");
const require = createRequire(join(cwd, "package.json"));
const vitest = join(dirname(require.resolve("vitest/package.json")), "vitest.mjs");
const result = spawnSync(
  process.execPath,
  [
    vitest,
    "run",
    "test/rosettad-daemon.test.ts",
    "test/rosettad-supervisor.test.ts",
    "test/agent-index-search.test.ts",
    "-t",
    "real rosettad",
  ],
  { cwd, env: { ...process.env, FIELDD_ROSETTAD_BIN: bin.path }, stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
