import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TestProject } from "vitest/node";
import { setupFielddRun } from "./global-setup";
import { nativeBuildEnv } from "./native-harness";

export async function setup(project: TestProject) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
  if (process.platform === "win32") {
    execFileSync("cargo", ["build", "--locked", "-p", "vf-record-acl"], {
      cwd: root,
      env: nativeBuildEnv(root),
      stdio: "inherit",
      windowsHide: true,
    });
  }
  return setupFielddRun(project);
}
