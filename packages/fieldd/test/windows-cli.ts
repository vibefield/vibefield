import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, linkSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inject } from "vitest";

/** Puppeteer probes, updates and asks the picker with direct CreateProcess
 * calls. A shell wrapper wouldn't exercise those calls. Build one native CLI
 * per script per fieldd run, then give each fixture its own name and state. */
export function installWindowsCli(source: string, path: string): void {
  const id = createHash("sha256").update(readFileSync(source)).digest("hex").slice(0, 16);
  const base = join(inject("fielddRunRoot"), `cli-${id}`);
  const executable = `${base}.exe`;
  if (!existsSync(executable)) {
    const config = `${base}.json`;
    writeFileSync(
      config,
      JSON.stringify({
        main: source,
        output: executable,
        disableExperimentalSEAWarning: true,
      }),
    );
    execFileSync(process.execPath, ["--build-sea", config], { windowsHide: true });
  }
  // A restart at the same fixture root reuses its original installation.
  if (existsSync(path) && statSync(path).ino === statSync(executable).ino) return;
  linkSync(executable, path);
}
