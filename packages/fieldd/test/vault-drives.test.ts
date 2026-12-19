import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { volumeName } from "../src/vault/drives";

// The drives a vault or an export can go on, as a person knows them (2026-12-19).

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});
function home() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-drives-")));
  homes.push(dir);
  return dir;
}

it.runIf(process.platform === "darwin")(
  "names the startup volume by the link the system keeps to it, and takes no plain folder for a drive",
  async () => {
    const volumes = join(home(), "Volumes");
    mkdirSync(volumes);
    // no volume is listed yet: no name, never a guess
    expect(await volumeName("/Users/someone/Library", volumes)).toBeNull();
    mkdirSync(join(volumes, "Not a drive"));
    symlinkSync("/", join(volumes, "Macintosh HD"));
    symlinkSync("/tmp", join(volumes, "Elsewhere"));
    expect(await volumeName("/Users/someone/Library", volumes)).toBe("Macintosh HD");
    // a folder that only looks like a drive is on the drive its parent is on
    expect(await volumeName(join(volumes, "Not a drive", "VibeField Vault"), volumes)).toBe(
      "Macintosh HD",
    );
  },
);
