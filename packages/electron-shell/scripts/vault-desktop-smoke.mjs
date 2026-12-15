// Run the real main-process maintenance adapter under the development
// Electron runtime. No desktop entry point, renderer, tray or user session.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import electron from "electron";
import { build } from "esbuild";
import { pairingPin, pinnedStage } from "../src/main/vault-pairing.ts";

const [stagePath, pin, ...rest] = process.argv.slice(2);
if (!stagePath || !pin || rest.length) throw new Error("Expected STAGE_DIRECTORY TRUSTED_SHA256");
const stage = pinnedStage(realpathSync(stagePath), pin);
await stage.verify();
const root = mkdtempSync(join(realpathSync(tmpdir()), "vf-el-"));
try {
  const main = join(root, "smoke.cjs");
  await build({
    entryPoints: [fileURLToPath(new URL("./vault-desktop-main.mjs", import.meta.url))],
    outfile: main,
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
  });
  const profile = join(root, "session");
  mkdirSync(profile);
  const env = {
    HOME: root,
    USERPROFILE: root,
    CFFIXED_USER_HOME: root,
    APPDATA: root,
    LOCALAPPDATA: root,
    TMPDIR: root,
    TMP: root,
    TEMP: root,
    XDG_CACHE_HOME: root,
    XDG_CONFIG_HOME: root,
    PATH: "/usr/bin:/bin",
    VF_VAULT_SMOKE_HOME: root,
    FIELDD_BIN: stage.entry,
    FIELDD_NATIVE_BIN: stage.native,
    FIELDD_ROSETTAD_BIN: stage.rosettad,
    VF_MILLE_BINDING: stage.mille,
    FIELD_NATIVE_SIDECAR_PATH: stage.sidecar,
    [pairingPin]: pin,
  };
  if (process.platform === "win32") {
    const system = process.env.SystemRoot ?? "C:\\Windows";
    Object.assign(env, {
      SystemRoot: system,
      WINDIR: system,
      PATH: join(system, "System32"),
      ComSpec: join(system, "System32", "cmd.exe"),
    });
  }
  const out = execFileSync(
    electron,
    [
      "--user-data-dir=" + profile,
      "--crash-dumps-dir=" + root,
      "--noerrdialogs",
      "--disable-gpu",
      "--disable-breakpad",
      "--disable-background-networking",
      "--disable-sync",
      "--disable-component-update",
      "--password-store=basic",
      "--use-mock-keychain",
      "--no-default-browser-check",
      ...(process.platform === "linux" ? ["--ozone-platform=headless"] : []),
      main,
    ],
    { cwd: root, env, timeout: 180_000, encoding: "utf8", windowsHide: true },
  );
  assert(out.includes("VAULT_ELECTRON_OK"));
  process.stdout.write(out);
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
