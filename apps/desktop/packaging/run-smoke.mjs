#!/usr/bin/env node
// `node packaging/run-smoke.mjs <electron flags…>` — one Electron smoke (or lab) on a
// FRESH profile (DK-5): every `pnpm smoke:*` runs through here instead of `electron .`.
// It mints the profile, starts Electron on this app with it as `--user-data-dir` and
// the flags it was given, and once Electron has exited removes the profile and exits
// with Electron's own code — so the app's shared profile (the owner's theme, renderer
// storage, the desk's byte store) is never written by a smoke.
// DK-18 (39): the run is MARKED (`VF_SMOKE_RUN`, the profile's name, in Electron's
// environment — every process the smoke starts inherits it), and once Electron has exited
// the row is taken: no daemon of the run lives (`smoke-daemons.mjs`, `SMOKE_DAEMONS`). One
// left is reaped and makes the run red.
// BP-1c (BP-D9 (a)): the profile is the run's HOME (`smoke-profile.mjs` `mintSmokeHome`): one
// fresh directory under the short socket root (`/tmp` on Unix) that main also roots the run's
// daemons in, as a packaged app's `appData/VibeField` is both its userData and its data root.
// The desk browser's profiles then lie inside userData, where Chromium writes their cookies.
// A red run (or one asked to keep its root, `VF_SMOKE_KEEP_ROOT`) whose data root main kept
// keeps the home whole: its logs are named by main's `SMOKE_HOME` or `SMOKE_ROOT_KEPT`.

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { constants } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cargoBinaries } from "../../../scripts/cargo-target.mjs";
import {
  aliasParentEnv,
  makeRunAliasParent,
  removeRunAliasParent,
} from "../../../scripts/run-alias-parent.mjs";
import { leftByRun, leftNames, SMOKE_RUN_ENV } from "./smoke-daemons.mjs";
import { mintSmokeHome } from "./smoke-profile.mjs";

const desktopRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const electronPath = createRequire(import.meta.url)("electron");
const nativeBin =
  process.env.FIELDD_NATIVE_BIN ??
  cargoBinaries(resolve(desktopRoot, "../.."), "debug", ["field-native"])[0].path;
const home = mintSmokeHome();
const mark = basename(home.dir);
const keepRoot = process.env["VF_SMOKE_KEEP_ROOT"] === "1";
// Item 345: the run's own socket alias parent, so the smoke's pair leaves no link in the account's /tmp/vf-<uid>/
const aliasParent = makeRunAliasParent();

const child = spawn(electronPath, [desktopRoot, home.arg, ...process.argv.slice(2)], {
  cwd: desktopRoot,
  env: {
    ...process.env,
    ...aliasParentEnv(aliasParent),
    FIELDD_NATIVE_BIN: nativeBin,
    [SMOKE_RUN_ENV]: mark,
  },
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => child.kill(signal));
}

const settle = async (code) => {
  const daemons = await leftByRun(mark);
  process.stdout.write(`SMOKE_DAEMONS ${JSON.stringify(daemons)}\n`);
  if (daemons.left.length > 0) {
    process.stderr.write(
      `run-smoke: ${daemons.left.length} process(es) of this run outlived the smoke (reaped): ${leftNames(daemons)}\n`,
    );
  }
  const settled = home.settle({ code, keepRoot });
  process.stdout.write(`SMOKE_PROFILE_REMOVED ${JSON.stringify(settled)}\n`);
  // the pair is gone: its maker removes the alias parent, or leaves it and says why
  const aliasLeft = removeRunAliasParent(aliasParent);
  if (aliasLeft !== null) {
    process.stderr.write(`run-smoke: left its socket alias parent: ${aliasLeft}\n`);
  }
  // a home kept for its data root (a red run's logs, phase A's board) is the run's choice, never a leak
  const clean = (settled.removed || settled.kept !== undefined) && daemons.left.length === 0;
  process.exit(clean ? code : code === 0 ? 1 : code);
};
child.once("error", (error) => {
  process.stderr.write(`run-smoke: Electron did not start: ${error.message}\n`);
  void settle(2);
});
child.once("exit", (code, signal) => {
  void settle(code ?? 128 + (signal === null ? 0 : (constants.signals[signal] ?? 0)));
});
