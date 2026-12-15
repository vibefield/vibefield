// Executed under Node. The bundled fixture runs with Electron in a fresh home
// and creates its own two persistent sessions. It has no profile argument.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const electron = require("electron");
const cwd = dirname(fileURLToPath(import.meta.url));
const home = mkdtempSync(join(realpathSync.native(tmpdir()), "vf-cache-fixture-"));
try {
  const main = join(home, "fixture.cjs");
  const data = join(home, "desktop");
  mkdirSync(data);
  await build({
    entryPoints: [join(cwd, "vault-cache-fixture.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
    outfile: main,
  });
  const out = execFileSync(
    electron,
    [
      "--user-data-dir=" + data,
      "--disable-background-networking",
      "--disable-component-update",
      "--no-proxy-server",
      "--password-store=basic",
      "--use-mock-keychain",
      main,
    ],
    {
      cwd: home,
      encoding: "utf8",
      timeout: 90000,
      env: {
        HOME: home,
        TMPDIR: home,
        XDG_CONFIG_HOME: home,
        XDG_CACHE_HOME: home,
        PATH: "/usr/bin:/bin",
        ...(process.platform === "win32"
          ? {
              USERPROFILE: home,
              APPDATA: home,
              LOCALAPPDATA: home,
              TEMP: home,
              TMP: home,
              SystemRoot: process.env.SystemRoot,
            }
          : {}),
        ...(process.platform === "linux"
          ? {
              DISPLAY: process.env.DISPLAY,
              WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
              XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
            }
          : {}),
      },
    },
  );
  if (!out.includes('"cookiesPreserved":true')) throw new Error("Missing Electron cache report");
  process.stdout.write(out);
} finally {
  rmSync(home, { recursive: true, force: true, maxRetries: 3 });
}
