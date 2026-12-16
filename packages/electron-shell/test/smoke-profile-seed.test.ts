import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BROWSER_DESK_PROFILE_REF } from "@vibefield/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserSurfaceProfileName } from "../src/main/live-surfaces/browser-security";
import type { DesktopResources } from "../src/main/resources";
import { vaultLayout } from "../src/main/vault-layout.mjs";
import { vaultMilleName, vaultStage } from "../src/main/vault-pairing";
import { removeSmokeRoot } from "../src/testing/smoke-daemons";
import { PROFILE_SEED_FLAG, profileSeedUrl } from "../src/testing/smoke-profile-seed";

// BP-D7 (thinking-browser-profile.md §3·6) — `smoke:profile`'s two halves agree with the shell they judge: the runner names
// the desk profile's directories exactly as main does (BP-D6), the harness takes its seed's address off argv and nothing
// else, and phase A's root is KEPT only by the runner's own switch (every other smoke still removes its own).

const here = dirname(fileURLToPath(import.meta.url));
const runner = pathToFileURL(
  resolve(here, "../../../apps/desktop/packaging/run-browser-profile-smoke.mjs"),
).href;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("smoke:profile (row 31)", () => {
  it("the runner names the desk profile's two directories as browserSurfaceProfileName does, by contracts' ref", async () => {
    const { profileDirName, DESK_REF } = (await import(runner)) as {
      profileDirName: (packaged: boolean) => string;
      DESK_REF: string;
    };
    expect(DESK_REF).toBe(BROWSER_DESK_PROFILE_REF);
    const desk = { profile: { mode: "persistent" as const, ref: BROWSER_DESK_PROFILE_REF } };
    expect(profileDirName(false)).toBe(browserSurfaceProfileName(desk, false));
    expect(profileDirName(true)).toBe(browserSurfaceProfileName(desk, true));
  });

  it("phase A's harness has a storage vault, as the package that opens its board after it has (2026-12-16)", async () => {
    const { phaseAEnv } = (await import(runner)) as {
      phaseAEnv: (base: NodeJS.ProcessEnv, at: { app: string; home: string }) => NodeJS.ProcessEnv;
    };
    const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-bp-a-")));
    try {
      const dist = join(dir, "dist");
      const app = join(dir, "VibeField.app");
      const bin = join(app, "Contents", "Resources", "bin");
      for (const made of [dist, bin]) mkdirSync(made, { recursive: true });
      const put = (name: string, at: string, as = name) =>
        writeFileSync(join(at, as), vaultLayout(vaultMilleName())[name]?.join(" ") || "asset");
      // fieldd's own build, the floor cargo built, and the two programs only the package has
      for (const name of Object.keys(vaultLayout(vaultMilleName()))) put(name, dist);
      put("fieldd", dist, "bin.cjs");
      for (const name of ["rosettad", "sidecar-slim"]) {
        rmSync(join(dist, name));
        put(name, bin);
      }
      // as a development checkout's resources are: node mode, no rosettad of its own
      const resources = {
        packaged: false,
        fielddNeedsNodeMode: true,
        fielddArgs: [join(dist, "bin.cjs")],
        fieldNativePath: join(dist, "field-native"),
        rosettadPath: null,
      } as unknown as DesktopResources;
      const base = { PATH: "/usr/bin" };
      expect(vaultStage(resources, base)).toBeNull();
      const env = phaseAEnv(base, { app, home: join(dir, "home") });
      const stage = vaultStage(resources, env);
      expect(stage?.rosettad).toBe(join(bin, "rosettad"));
      expect(stage?.sidecar).toBe(join(bin, "sidecar-slim"));
      await stage?.verify();
      expect(env).toMatchObject({
        PATH: "/usr/bin",
        VF_SMOKE_KEEP_ROOT: "1",
        FIELDD_ROSETTAD_HOME: join(dir, "home"),
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the harness takes its seed's address off argv: an http(s) URL after the flag, else nothing", () => {
    expect(profileSeedUrl([`${PROFILE_SEED_FLAG}=http://127.0.0.1:5000/seed?v=ab`])).toBe(
      "http://127.0.0.1:5000/seed?v=ab",
    );
    expect(profileSeedUrl(["--smoke-canvas"])).toBeUndefined();
    expect(profileSeedUrl([PROFILE_SEED_FLAG])).toBeUndefined();
    expect(profileSeedUrl([`${PROFILE_SEED_FLAG}=file:///etc/passwd`])).toBeUndefined();
    expect(profileSeedUrl([`${PROFILE_SEED_FLAG}=not a url`])).toBeUndefined();
  });

  it("phase A's root is kept ONLY by the runner's switch, and said; without it the root goes, as every smoke's does", () => {
    const home = mkdtempSync(join(tmpdir(), "vf-smoke-"));
    const root = join(home, "users", "u-1");
    // BP-1c — this run's Electron profile lies apart from the home here, so a green run removes the home whole
    const userData = join(tmpdir(), "vf-smoke-profile-seed");
    try {
      vi.stubEnv("FIELDD_DATA_DIR", "");
      mkdirSync(root, { recursive: true });
      vi.stubEnv("VF_SMOKE_KEEP_ROOT", "1");
      const said: string[] = [];
      const write = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
        said.push(String(chunk));
        return true;
      });
      removeSmokeRoot(root, true, userData);
      write.mockRestore();
      expect(existsSync(root)).toBe(true);
      expect(said.join("")).toContain(`SMOKE_ROOT_KEPT ${JSON.stringify({ root, home })}`);
      vi.stubEnv("VF_SMOKE_KEEP_ROOT", "");
      const quiet = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
      removeSmokeRoot(root, true, userData);
      quiet.mockRestore();
      expect(existsSync(root)).toBe(false);
      expect(existsSync(home)).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
