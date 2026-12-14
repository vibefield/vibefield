// Release fixtures need Bash on the same filesystem as the native Node
// process. Windows' system bash.exe can instead be a WSL launcher.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function testBash() {
  if (process.platform !== "win32") return "bash";
  const installations = execFileSync("where.exe", ["git.exe"], {
    encoding: "utf8",
    windowsHide: true,
  })
    .trim()
    .split(/\r?\n/);
  for (const git of installations) {
    const bash = resolve(dirname(git), "../bin/bash.exe");
    if (existsSync(bash)) return bash;
  }
  throw new Error("Release tests require Git for Windows with Git Bash on PATH");
}
