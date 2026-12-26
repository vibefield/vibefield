#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// WP8-D6: the bundled list's one home, shared with smoke:bundled's stager.
import { BUNDLED_PLUGINS } from "../apps/desktop/packaging/bundled-list.mjs";
// Item 178 — fieldd's sidecars, one table with the SEA builder's: the PLAN below spreads it, and the executable's name
// and mille's triple come from it too.
import { FIELDD_EXE, MILLE_NATIVE, SIDECARS } from "../apps/desktop/packaging/fieldd-sidecars.mjs";
// Deterministic package stager (WP4; distribution spec §7.2 build/stage pipeline, §7.3 ASAR
// allowlist + the must-never-ship list, §7.4 external resources; the layout it produces is
// electron-security-packaging.md §10.1's, which owns resource ownership and §10.2's ASAR policy).
//
// Copies an EXACT allowlist out of the build trees into a task-owned stage that
// electron-builder then packages. Nothing is globbed out of `dist/` wholesale: a file reaches a
// package only by being named in PLAN below, which is what keeps the §7.3 list enforceable
// rather than aspirational. `packages/electron-shell/dist/testing/smoke.cjs` is the live proof —
// `pnpm build` emits it on purpose (`pnpm smoke` loads it) and it must never ship, so
// package-census.mjs carries it as an acknowledged non-shipping artifact and this stage is where
// it actually gets dropped.
//
// Usage: node scripts/stage-package.mjs [--out <dir>] [--verify] [--require-complete] [--require-release-key]
//   (no flag)  wipe and rebuild the stage, then verify what was produced
//   --verify   verify an EXISTING stage without touching it — the check CI runs against a stage
//              it did not just create, and the only form that can catch a stale or tampered one
//   --require-complete  make every declared optional gap fatal; release packaging uses this after
//                       the ordinary stage build so an explicitly incomplete preview cannot ship
//   --require-release-key  refuse a stage whose bundled index and trust-root are DEV-keyed (WP8-D4)
//
// Node >=22 ESM, builtins only — no new dependencies, no glob library.
import { vaultLayout } from "../packages/electron-shell/src/main/vault-layout.mjs";
// LP-6b (item 170) — mille's .node leaves the stage with no build path as its own install name.
import { setInstallName } from "./build-paths.mjs";
// Tooling (a) — field-native's binaries are read where cargo builds them, never `<repo>/target` by guess.
import { cargoBinaries } from "./cargo-target.mjs";
import { auditHostLinks, launchCheck } from "./host-links.mjs";
// FW (F1) — the floor's set: field-native and the two binaries it resolves beside itself, one release build.
import { FLOOR_BINARIES, floorSetProblems } from "./native-floor.mjs";
// Item 178 — the notices rows held to what this stage copies, both ways (scripts/notices-rows.mjs).
import { noticesRowProblems } from "./notices-rows.mjs";
// Not a dependency — a repo script. scripts/siblings.mjs is the ONE reader of
// siblings.lock.json (CLAUDE.md §Machine setup), and staging is its fourth
// consumer after preflight, the Nx cache stamp and the dev runner.
import { cargoBuildFreshness, rosettadBinary, sidecarStagingSource } from "./siblings.mjs";
// LP-5 — the third-party notices, generated from the trees this stage copies (scripts/third-party-notices.mjs).
import {
  NODE_BUNDLES,
  NOTICES_FILE,
  stageExternals,
  stageNotices,
} from "./third-party-notices.mjs";

const args = process.argv.slice(2);
const argValue = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
// Resolved from the script's own location, not cwd: every path below is repo-relative so the
// stage is identical whichever directory the tool is invoked from (package-census.mjs idiom).
const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outRel = argValue("--out") ?? "apps/desktop/build/stage";
const outAbs = resolve(repoRoot, outRel);
const verifyOnly = args.includes("--verify");
const requireComplete = args.includes("--require-complete");
const requireReleaseKey = args.includes("--require-release-key");
// WP12 L4 (R1) — `smoke:update`'s trust-root for a DEV stage (public, root-signed); the producer refuses it on a release
// stage. Its bundled key reaches the producer only through the environment the smoke gave this process.
const devTrustRoot = argValue("--dev-trust-root");

// Modes are SET rather than inherited (§7.4 "executable permission bits are asserted after
// staging"; §13.2 "exact executable modes"). A stage whose modes depend on the umask of whoever
// built it is not deterministic, and a sidecar that lost its exec bit fails at first spawn.
const EXEC_MODE = 0o755;
const DATA_MODE = 0o644;
// Windows has no POSIX mode bits to assert; chmod there is a near no-op, so the mode check is
// skipped rather than reported as a false violation on a legitimately staged tree.
const MODES_ENFORCEABLE = process.platform !== "win32";

// ---- the allowlist ---------------------------------------------------------
// Sidecars are architecture-specific and flat under `bin/` (EDP-22/23) — per-arch subdirectories
// arrive with the universal-build amendment, not before.
//
// Tooling (a), 2026-10-26 — field-native's binaries, LIST-shaped. One release build makes
// them all; each name stages as `bin/<file>`, read from where cargo builds it (`cargoBinaries`: cargo's own target
// directory — CARGO_TARGET_DIR, the other spelling, a config's `build.target-dir`). They were path literals,
// `target/release/<name>` against the repo root, which a lane's CARGO_TARGET_DIR or the shared target-dir made a
// stale file or none, staged as a mere warning. They ship as a SET or not at all (verify's SET check), and a missing
// one is a declared optional gap: warned about loudly, FATAL under --require-complete, the release stage. A fourth
// binary is one more name in the floor's set and its gap below.
//   - field-native: the floor.
//   - field-terminal-host (TC-S2): the floor's terminal cell. Flat under `bin/` is the resolution law, not a
//     convenience: the floor finds it as a SIBLING of its own executable (field-native `config.rs::cell_binary()`,
//     with FIELD_NATIVE_CELL_BIN as a test-only override packaging never sets).
//   - field-freeway-host (F1): the floor's freeway host, by the same law (`config.rs::freeway_binary()`;
//     FIELD_NATIVE_FREEWAY_BIN is a test and dev seam packaging never sets). The floor starts it on fieldd's first
//     declaration, and a floor without it reads the freeway `disabled`.
// The names are the floor's set (`native-floor.mjs`), the one list the SEA probe, the release manifest and the launch
// check read too; this table says only what each one's absence costs.
const NATIVE_GAPS = {
  "field-native": "the field-native sidecar is absent — the packaged app will have no native plane",
  "field-terminal-host":
    "the terminal cell binary is absent — the native plane will have no terminal",
  "field-freeway-host": "the freeway host binary is absent — the native plane will have no freeway",
};
const NATIVE_BINARIES = FLOOR_BINARIES.map((name) => ({ name, gap: NATIVE_GAPS[name] }));
const nativeFile = (name) => (process.platform === "win32" ? `${name}.exe` : name);
let nativeBuilt = null;
let nativeUnknown = null;
try {
  nativeBuilt = cargoBinaries(
    repoRoot,
    "release",
    NATIVE_BINARIES.map((binary) => binary.name),
  );
} catch (error) {
  nativeUnknown = error instanceof Error ? error.message : String(error);
}
const truffleSidecarName = process.platform === "win32" ? "sidecar-slim.exe" : "sidecar-slim";
const trufflePlatform = `${process.platform}-${process.arch}`;
const truffleSidecarPackages = new Set([
  "darwin-arm64",
  "darwin-x64",
  "linux-arm64",
  "linux-x64",
  "win32-x64",
]);
if (!truffleSidecarPackages.has(trufflePlatform)) {
  // Names the SET, not a version: the number in this message was `0.7.12` while
  // the pin moved underneath it, and an error that states a version it never
  // read is the class of claim this repo corrects at its source.
  throw new Error(
    `no @vibecook/truffle-sidecar package exists for ${trufflePlatform} ` +
      `(published targets: ${[...truffleSidecarPackages].join(", ")})`,
  );
}

// ---- which sidecar a package stages ----------------------------------------
// The floor resolves this binary BESIDE ITSELF first (services/mesh.rs
// resolve_sidecar), so whatever lands in `bin/` is what a packaged desktop runs.
// While a truffle petition window is open the registry package and the built one
// are NOT interchangeable: a node started gated (UA-P-4 passes `login_allow`)
// refuses to come up against a sidecar below protocol 5 — no row would carry a
// login, the gate would fail closed on every peer — and the floor surfaces that
// as Degraded. The registry package is protocol 4 at 0.7.12; the window's is 5.
// So: window open ⇒ stage the BUILT sidecar; no window ⇒ the registry package,
// exactly as before; window open but the binary missing or stale ⇒ REFUSE. There
// is deliberately no fallback, because the fallback is a green build that ships a
// mismatched pair. The decision and its freshness rule live in siblings.mjs, with
// preflight and `pnpm siblings`, so all three cannot disagree.
const sidecarStaging = sidecarStagingSource(repoRoot);
if (sidecarStaging.source === "refuse") {
  console.error(`stage REFUSED: ${sidecarStaging.reason}`);
  process.exit(1);
}

// ---- which rosettad a package stages (AR-8, L3) ----------------------------
// History's index daemon is the lock's own build — `pnpm siblings:build` puts it
// in the rosetta checkout's cargo target, outside this repo, so the row below
// carries an ABSOLUTE `from` (resolvePlan resolves against the repo root, which
// leaves an absolute path as it is). Optional like the screenshot helper: a
// package without it boots, and fieldd says in a person's words that this copy
// has no agent history. A binary older than a source cargo RECORDED it was
// built from (its dep-info — `cargoBuildFreshness`, item 56) is preflight's
// WARN, said again here where the binary ships; a warning, because the package
// still boots, and the build that clears it is `pnpm siblings:build`.
const rosettadName = process.platform === "win32" ? "rosettad.exe" : "rosettad";
const rosettadBuilt = rosettadBinary(repoRoot);
if (rosettadBuilt?.path && existsSync(rosettadBuilt.path)) {
  const built = cargoBuildFreshness(rosettadBuilt.path, rosettadBuilt.dir);
  if (built.state === "stale") {
    const why = built.gone
      ? `${built.source}, a source cargo built it from, is gone`
      : `${built.source} is newer than it`;
    console.warn(
      `stage WARN: ${rosettadBuilt.path} — ${why}; run \`pnpm siblings:build\` before packaging`,
    );
  } else if (built.state === "unrecorded") {
    console.warn(
      `stage WARN: cargo left no record of what ${rosettadBuilt.path} was built from — ` +
        "run `pnpm siblings:build` before packaging, which writes it",
    );
  }
}

// `app/` becomes app.asar (electron-builder's `files` root); `bin/`, `tray/` and `plugins/` are
// extraResources. The split is §10.1's law: executable app code goes in the archive, native
// executables and anything needing a real filesystem path stay outside it.
const PLAN = [
  {
    stage: "app/shell/main/index.cjs",
    from: "packages/electron-shell/dist/main/index.cjs",
    kind: "file",
  },
  {
    // SD-2 — the sound renders' thread: main starts it from beside its own bundle (app.asar/shell/main/), so it rides
    // the archive (ASAR mandatory, no unpack, ESP §10.2) and the stage's app/ census audit-asar allows
    stage: "app/shell/main/sound-worker.cjs",
    from: "packages/electron-shell/dist/main/sound-worker.cjs",
    kind: "file",
  },
  {
    stage: "app/shell/preload/index.cjs",
    from: "packages/electron-shell/dist/preload/index.cjs",
    kind: "file",
  },
  {
    // VT-2 — the Vitals window's own preload, beside the product's (main loads it from app.asar/shell/preload/)
    stage: "app/shell/preload/vitals.cjs",
    from: "packages/electron-shell/dist/preload/vitals.cjs",
    kind: "file",
  },
  {
    // IN-2 — an app's window's strip preload, beside the product's (main loads it from app.asar/shell/preload/)
    stage: "app/shell/preload/app-window.cjs",
    from: "packages/electron-shell/dist/preload/app-window.cjs",
    kind: "file",
  },
  {
    stage: "app/shell/renderer/index.html",
    from: "packages/electron-shell/dist/renderer/index.html",
    kind: "file",
  },
  {
    // VT-2 — the Vitals window's document, the second the app serves from its own origin
    stage: "app/shell/renderer/vitals.html",
    from: "packages/electron-shell/dist/renderer/vitals.html",
    kind: "file",
  },
  {
    // AP-2 — the dealt icons' drawing document, the third: main draws them in a hidden window of its own
    stage: "app/shell/renderer/dealt-icons.html",
    from: "packages/electron-shell/dist/renderer/dealt-icons.html",
    kind: "file",
  },
  {
    // IN-2 — an app's window's strip, the fourth document the app serves from its own origin
    stage: "app/shell/renderer/app-window.html",
    from: "packages/electron-shell/dist/renderer/app-window.html",
    kind: "file",
  },
  {
    stage: "app/shell/renderer/assets",
    from: "packages/electron-shell/dist/renderer/assets",
    kind: "dir",
  },
  {
    // The rename this table anticipated: WP9 made fieldd a standalone executable
    // (EDP-14), so `bin.cjs` is gone and `bin/fieldd[.exe]` is the stable §7.4 name. The shell
    // execs this directly — no Electron-as-node, which is what let the RunAsNode fuse close.
    // ~145 MB, because a SEA embeds the whole Node runtime; that cost buys the fuse.
    stage: `bin/${FIELDD_EXE}`,
    from: `apps/desktop/build/fieldd-sea/${FIELDD_EXE}`,
    kind: "file",
    mode: EXEC_MODE,
    produce: "pnpm --filter @vibefield/desktop run package:sea",
  },
  // fieldd's sidecars (item 178): the SEA builder's own table (apps/desktop/packaging/fieldd-sidecars.mjs, each row's
  // why there), so a file cannot sit beside the executable in one script and miss the stage in the other. Each is
  // staged as `bin/<name>` from fieldd's dist/, outside the ASAR (§7.4, P-A), as data: none of them executes alone.
  ...SIDECARS.map(({ stage, from, kind, produce }) => ({
    stage,
    from,
    kind,
    mode: DATA_MODE,
    ...(produce ? { produce } : {}),
  })),
  // tooling (a) — field-native's binaries (NATIVE_BINARIES): each from where cargo builds it, the
  // place looked said in the gap
  ...NATIVE_BINARIES.map((binary, i) => {
    const built = nativeBuilt?.[i];
    return {
      stage: `bin/${nativeFile(binary.name)}`,
      from: built?.path ?? null,
      kind: "file",
      mode: EXEC_MODE,
      optional:
        built === undefined
          ? `${binary.gap} (${nativeUnknown})`
          : `${binary.gap} (cargo builds it to ${built.path})`,
      produce: "pnpm --filter @vibefield/desktop build:native-release",
    };
  }),
  ...(process.platform === "darwin"
    ? [
        {
          // LSF4: one accessory helper multiplexes ScreenCaptureKit sessions.
          // It is a real child executable and remains outside the ASAR so the
          // package signer can seal it as a nested binary.
          stage: "bin/live-surface-capture-helper",
          from: "apps/desktop/build/native/macos/live-surface-capture-helper",
          kind: "file",
          mode: EXEC_MODE,
          produce: "pnpm --filter @vibefield/desktop run build:live-surfaces-native",
        },
        {
          // The least-privilege Node-API adapter receives authenticated
          // IOSurface Mach rights; it exposes no arbitrary native-call API.
          stage: "bin/live-surface-adapter.node",
          from: "apps/desktop/build/native/macos/live-surface-adapter.node",
          kind: "file",
          mode: DATA_MODE,
          produce: "pnpm --filter @vibefield/desktop run build:live-surfaces-native",
        },
        {
          stage: "bin/desktop-haptics.node",
          from: "apps/desktop/build/native/macos/desktop-haptics.node",
          kind: "file",
          mode: DATA_MODE,
          produce: "pnpm --filter @vibefield/electron-shell build",
        },
        {
          // SD-2 (DESIGN.md §14 "In VibeField"): the system-sound player, a Node-API bundle built and signed as
          // the haptic adapter is (apps/desktop/packaging/build-sound-player.mjs), re-signed by electron-builder
          // through `mac.binaries`
          stage: "bin/desktop-sound-player.node",
          from: "apps/desktop/build/native/macos/desktop-sound-player.node",
          kind: "file",
          mode: DATA_MODE,
          produce: "pnpm --filter @vibefield/electron-shell build",
        },
        {
          // 2026-12-19, ejecting the vault's drive: the drives addon, a Node-API bundle built and signed as the haptic adapter is
          // (apps/desktop/packaging/build-drives.mjs), re-signed by electron-builder through `mac.binaries`
          stage: "bin/desktop-drives.node",
          from: "apps/desktop/build/native/macos/desktop-drives.node",
          kind: "file",
          mode: DATA_MODE,
          produce: "pnpm --filter @vibefield/electron-shell build",
        },
        {
          // Delete all data: the system's owner check, a Node-API bundle built and signed as the haptic adapter
          // is (apps/desktop/packaging/build-owner-check.mjs), re-signed by electron-builder through `mac.binaries`
          stage: "bin/desktop-owner-check.node",
          from: "apps/desktop/build/native/macos/desktop-owner-check.node",
          kind: "file",
          mode: DATA_MODE,
          produce: "pnpm --filter @vibefield/electron-shell build",
        },
        {
          // SNAP-D5/D9: the screenshot helper is a nested BUNDLE — TCC keys Screen
          // Recording consent on it — staged whole so its Info.plist, PkgInfo and
          // signature seal travel with the executable. OPTIONAL like field-native: a
          // package without it boots and answers `helper-missing` at capture time.
          stage: "bin/field-screenshot-helper.app",
          from: "apps/desktop/build/native/macos/field-screenshot-helper.app",
          kind: "dir",
          exec: ["Contents/MacOS/field-screenshot-helper"],
          optional:
            "the screenshot helper is absent — the packaged app will have no Take Screenshot",
          produce: "pnpm --filter @vibefield/desktop run build:screenshot-helper",
        },
      ]
    : []),
  ...(process.platform === "win32"
    ? [
        {
          // SNAP-D7: the Windows helper is its own cargo workspace; the desktop package's
          // build script copies the release exe here. Same optionality as the bundle above.
          stage: "bin/field-screenshot-helper.exe",
          from: "apps/desktop/build/native/windows/field-screenshot-helper.exe",
          kind: "file",
          mode: EXEC_MODE,
          optional:
            "the screenshot helper is absent — the packaged app will have no Take Screenshot",
          produce: "pnpm --filter @vibefield/desktop run build:screenshot-helper",
        },
      ]
    : []),
  {
    // AH-1b: field-native resolves this exact executable beside itself. The
    // platform packages are optional only so pnpm can install one lockfile on
    // every OS; for the active package target this input is REQUIRED.
    //
    // The SOURCE is the window's, decided above. `target/debug/` is where
    // `pnpm siblings:build` puts it — beside the floor's dev binary, which is
    // the whole point of that path — and `go build` has no profile split, so a
    // release package staging from a directory cargo named "debug" ships the
    // same bytes truffle tests at this revision.
    stage: `bin/${truffleSidecarName}`,
    from:
      sidecarStaging.source === "window"
        ? sidecarStaging.from
        : `apps/desktop/node_modules/@vibecook/truffle-sidecar-${trufflePlatform}` +
          `/bin/${truffleSidecarName}`,
    kind: "file",
    mode: EXEC_MODE,
    produce:
      sidecarStaging.source === "window" ? "pnpm siblings:build" : "pnpm install --frozen-lockfile",
  },
  {
    // AR-8 (L3): History's index daemon, decided above. The shell resolves it
    // beside fieldd (resources.ts `rosettadPath`) and hands it to fieldd as
    // FIELDD_ROSETTAD_BIN; a real child executable, so it stays outside the ASAR
    // and the signer seals it as a nested binary (electron-builder.yml).
    stage: `bin/${rosettadName}`,
    from: rosettadBuilt?.path ?? null,
    kind: "file",
    mode: EXEC_MODE,
    optional:
      "rosettad is absent — the packaged app's History will say this copy has no agent history",
    produce: "pnpm siblings:build",
  },
  {
    stage: "tray",
    from: "apps/desktop/packaging/tray",
    kind: "dir",
  },
  ...["app.ico", "app-1024.png"].map((file) => ({
    stage: `icons/${file}`,
    from: `apps/desktop/packaging/icons/${file}`,
    kind: "file",
    mode: DATA_MODE,
    produce: "pnpm --filter @vibefield/desktop icons:generate",
  })),
  // LP-5 (the 0.9 launch): the licence files that travel BESIDE the generated notices in `legal/` (Resources/legal
  // in the app). Electron's two are copied out of the installed runtime because electron-builder 26.15.7 DELETES
  // them from a macOS app (app-builder-lib `out/electron/electronMac.js:219-220`), so no macOS VibeField had shipped
  // them. Node's is the runtime fieldd's SEA embeds (a copy of the Node running this stager, build-fieldd-sea.mjs),
  // beside that Node as nodejs.org's archives lay it out; absent there, it is a declared optional gap, fatal under
  // --require-complete. THIRD_PARTY_NOTICES.txt itself is generated below, not copied.
  ...stageExternals({ repoRoot }).map((external) => ({
    stage: external.stage,
    from: external.from,
    kind: "file",
    mode: DATA_MODE,
    ...(external.optional
      ? {
          optional: `${external.what} is absent beside the Node running this stager — the notices cannot carry it`,
          produce:
            "stage with a Node installed from a nodejs.org archive (its LICENSE beside bin/)",
        }
      : { produce: "pnpm install --frozen-lockfile" }),
  })),
];

// Item 178 — the notices name every Node bundle this stage copies, every notices row names a file it ships (or the one
// embedding it), and fieldd's sidecars are staged exactly as the SEA builder lists them. Pure on the tables, so every
// stage refuses here, --verify included, before anything is copied and long before electron-builder.
const rowProblems = noticesRowProblems({
  plan: PLAN,
  sidecars: SIDECARS,
  nodeBundles: NODE_BUNDLES,
});
if (rowProblems.length > 0) {
  console.error(
    "stage REFUSED: the notices rows and the stage's rows disagree (item 178, scripts/notices-rows.mjs):",
  );
  for (const problem of rowProblems) console.error(`  - ${problem}`);
  process.exit(1);
}

// ---- the produced outputs (WP8b) ----------------------------------------------
// `plugins/bundled/` and `identity/` are not copies of a build tree: they are PRODUCED, signed, for this stage —
// each first-party plugin's §5.2 members and the canonical index naming every staged file's hash, signed by the
// trust-root's `bundled` role, and the trust-root document with the stage's public identity
// (apps/desktop/packaging/bundled-plugins.mjs; the kit's ONE verifier checks both, as fieldd will). The list is
// NAMED, never globbed (WP8-D6): DK-8's retired plugin folders keep build leftovers that must never ship. RL2 (b),
// TD-7: both stay. A release stage needs VIBEFIELD_BUNDLED_INDEX_SECRET and James's embedded trust-root; without
// the secret the stage is DEV-keyed (minted for this stage only) and says so in capitals. The list lives in
// apps/desktop/packaging/bundled-list.mjs.
const BUNDLED_PRODUCER = join(repoRoot, "apps/desktop/packaging/bundled-plugins.mjs");
const runProducer = (command, extra = []) => {
  const run = spawnSync(
    process.execPath,
    [
      BUNDLED_PRODUCER,
      command,
      "--stage",
      outAbs,
      "--plugins",
      BUNDLED_PLUGINS.join(","),
      ...extra,
    ],
    { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const line = (run.stdout ?? "").trim().split("\n").at(-1) ?? "";
  try {
    return JSON.parse(line);
  } catch {
    return {
      ok: false,
      problems: [
        `the bundled-plugin producer gave no verdict (exit ${run.status}): ${(run.stderr ?? "").trim().slice(0, 2000)}`,
      ],
    };
  }
};

// The stage roots always exist. electron-builder fails a build when an extraResources source is
// missing, and it DROPS an empty one (the WP8 plan's addendum: no bundle examined before WP8 had a
// Resources/plugins) — since WP8 the bundled root and identity/ are produced, so neither is empty by
// construction. The tray is required and validated by the icon gate before staging.
// `legal/` (LP-5) holds the generated notices and the licence files beside them; it is never empty.
const STAGE_ROOTS = ["app", "bin", "tray", "icons", "plugins/bundled", "identity", "legal"];

// ---- §7.3 "must never ship" ------------------------------------------------
// package-census.mjs owns the canonical list; this is the same policy applied to STAGE-relative
// paths rather than build-tree paths. Kept as a copy on purpose: census executes its whole census
// at import time, so it cannot be imported as a module, and the two lists are small enough that
// duplication beats restructuring a working tool. THEY MUST STAY ALIGNED — a class added there is
// a class that belongs here.
//
// Evaluated against the destination path, never the source: `target/release/field-native` is a
// legitimate input whose staged path (`bin/field-native`) carries no `target` segment, and what
// §7.3 governs is what the package contains.
const TEST_DIRS = new Set([
  "test",
  "tests",
  "__tests__",
  "fixture",
  "fixtures",
  "coverage",
  "snapshots",
  "__snapshots__",
]);
const REPO_DIRS = new Set([
  "draft",
  ".git",
  ".github",
  ".vscode",
  ".idea",
  ".cache",
  ".turbo",
  ".pnpm-store",
]);
const LOCKFILES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lockb",
  "Cargo.lock",
]);
const CREDENTIAL_FILES = /\.(pem|p12|pfx|key|keystore|jks|mobileprovision)$/i;

const NEVER_SHIP = [
  {
    id: "testing-tree",
    why: "§7.3 — `dist/testing`; the smoke harness is development-only",
    hit: ({ segs }) => segs.some((s) => s.toLowerCase() === "testing"),
  },
  {
    id: "smoke-or-spike-entry",
    why: "§7.3 — smoke/spike entries never enter a package (ESP §10.1)",
    hit: ({ segs }) => segs.some((s) => /^(smoke|spike)([-._]|$)/i.test(s)),
  },
  {
    id: "ui-bench-entry",
    why: "§7.3 — UI Bench/design-system entries and fixtures are development-only",
    hit: ({ segs }) => segs.some((s) => /^(design-system|ui-bench)([-._]|$)/i.test(s)),
  },
  {
    id: "test-material",
    why: "§7.3 — tests, fixtures, coverage, snapshots",
    hit: ({ segs, name }) =>
      segs.some((s) => TEST_DIRS.has(s.toLowerCase())) ||
      /\.(test|spec)\.[cm]?[jt]sx?$/i.test(name) ||
      name.endsWith(".snap"),
  },
  {
    id: "source-map",
    why: "§7.3 — `.map` files publish source absent an explicit security review",
    hit: ({ name }) => name.endsWith(".map"),
  },
  {
    id: "typescript-source",
    why: "§7.3 — TypeScript source and declarations belong to the build, not the package",
    hit: ({ name }) => /\.[cm]?tsx?$/i.test(name),
  },
  {
    id: "repo-material",
    why: "§7.3 — draft/.git/.github, editor files, logs, caches, lockfiles, sibling checkouts",
    hit: ({ segs, name }) =>
      segs.some((s) => REPO_DIRS.has(s.toLowerCase())) ||
      LOCKFILES.has(name) ||
      /\.(log|swp|swo)$/i.test(name) ||
      name === ".DS_Store" ||
      name.endsWith("~"),
  },
  {
    id: "cargo-target",
    why: "§7.3 + EDP-13 — a Cargo `target` tree; a debug field-native can never reach a package",
    hit: ({ segs }) => segs.some((s) => s === "target"),
  },
  {
    id: "renderer-dev-server",
    why: "§7.3 — renderer development-server code (the Vite client)",
    hit: ({ rel }) =>
      rel.includes("@vite/") || rel.includes("/vite/dist/client/") || rel.includes("/.vite/"),
  },
  {
    id: "secret-material",
    why: "§7.3/§9.4 — signing credentials, `.env` files, update tokens",
    hit: ({ name }) =>
      /^\.env($|\.)/i.test(name) || CREDENTIAL_FILES.test(name) || name === ".npmrc",
  },
  {
    id: "second-electron",
    why: "§7.3/§13.2 — a second copy of Electron, or an unintended `node_modules`",
    hit: ({ segs }) =>
      segs.some((s) => s === "node_modules") ||
      segs.some((s) => /^electron(\.exe|\.app)?$/i.test(s)),
  },
  {
    id: "irregular-entry",
    why: "§13.2 — a symlink can resolve outside the stage; a package holds plain files only",
    hit: ({ irregular }) => irregular === true,
  },
];

const neverShipClasses = (rel, name, irregular) => {
  const subject = { rel, name, segs: rel.split("/"), irregular };
  return NEVER_SHIP.filter((c) => c.hit(subject)).map((c) => c.id);
};
const whyOf = (ids) => NEVER_SHIP.filter((c) => ids.includes(c.id)).map((c) => c.why);

// §13.2's "no absolute workspace paths": a build that inlines the build machine's path leaks the
// developer's filesystem into a shipped artifact and breaks everywhere else. Matching this
// checkout's own root keeps it machine-independent — CI checks CI's path.
const rootBytes = Buffer.from(repoRoot, "utf8");
const leaksRepoPath = (abs) => {
  try {
    return readFileSync(abs).includes(rootBytes);
  } catch {
    return false;
  }
};

// ---- resolving the plan against what is actually built ---------------------
const fail = (message) => {
  console.error(`\nstage-package FAILED — ${message}`);
  process.exit(1);
};

// `exec` names the entry-relative paths inside a walked directory that are executables (a
// nested .app bundle's Contents/MacOS binary — SNAP-D5); everything else a directory entry
// carries is data. Modes are still SET, never inherited, per the rule above.
const walkSource = (
  absDir,
  stagePrefix,
  files,
  skipped,
  exec = new Set(),
  entryStage = stagePrefix,
) => {
  for (const entry of readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    const abs = join(absDir, entry.name);
    const stage = `${stagePrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      walkSource(abs, stage, files, skipped, exec, entryStage);
      continue;
    }
    // Dirent classification is lstat-based, so a non-file here is a symlink/socket/device.
    const classes = neverShipClasses(stage, entry.name, !entry.isFile());
    if (classes.length > 0) {
      skipped.push({ stage, abs, classes });
      continue;
    }
    const withinEntry = stage.slice(entryStage.length + 1);
    files.push({ stage, abs, mode: exec.has(withinEntry) ? EXEC_MODE : DATA_MODE });
  }
};

// Both modes derive expectations the same way, from the allowlist plus the build trees on disk.
// A stage is therefore only ever compared against what the current sources say it should be.
const resolvePlan = () => {
  const files = [];
  const skipped = [];
  const missing = [];
  for (const entry of PLAN) {
    // `resolve`, not `join`: every row is repo-relative except rosettad's, which
    // lives in the rosetta checkout's cargo target and arrives absolute.
    const abs = entry.from ? resolve(repoRoot, entry.from) : null;
    if (!abs || !existsSync(abs)) {
      if (!entry.optional) {
        fail(
          `required input missing: ${entry.from} (for ${entry.stage}) — run \`pnpm build\` first`,
        );
      }
      missing.push(entry);
      continue;
    }
    if (entry.kind === "dir") {
      if (!statSync(abs).isDirectory()) fail(`${entry.from} is not a directory`);
      const before = files.length;
      walkSource(abs, entry.stage, files, skipped, new Set(entry.exec ?? []));
      if (files.length === before) missing.push(entry); // present but empty is the same gap
      // An executable the entry NAMES must exist in the walk: a bundle whose binary went
      // missing is a stage that fails at first spawn, which is what this check is for.
      for (const rel of entry.exec ?? []) {
        if (!files.some((f) => f.stage === `${entry.stage}/${rel}`)) {
          fail(`${entry.from} lacks its declared executable ${rel}`);
        }
      }
      continue;
    }
    // A named entry that trips §7.3 means the ALLOWLIST is wrong, which is not something to
    // paper over by skipping the file — it is a bug in this tool.
    const classes = neverShipClasses(entry.stage, entry.stage.split("/").at(-1), false);
    if (classes.length > 0) {
      fail(`allowlist entry ${entry.stage} is itself forbidden by §7.3 [${classes.join(",")}]`);
    }
    files.push({ stage: entry.stage, abs, mode: entry.mode ?? DATA_MODE });
  }

  // The generated stage manifest (§7.3): release version, entry point, nothing else. No scripts,
  // no dependencies — a packaged manifest that carries dev wiring is how build-time tooling ends
  // up inside a shipped archive. `type` is deliberately omitted: `.cjs` and `.mjs` extensions
  // already pin their module systems, so the field would only add a way to get it wrong.
  const desktopPkg = JSON.parse(readFileSync(join(repoRoot, "apps/desktop/package.json"), "utf8"));
  if (typeof desktopPkg.version !== "string") fail("apps/desktop/package.json has no version");
  const manifest = {
    // §7.7: apps/desktop is the builder's authoritative manifest. This `name` is a package
    // identifier only — the user-visible identity (productName, appId) comes from the builder
    // config and release-identity.json, never from here.
    name: desktopPkg.name,
    version: desktopPkg.version,
    main: "shell/main/index.cjs",
  };
  return { files, skipped, missing, manifest };
};

// ---- staging ---------------------------------------------------------------
const stage = ({ files, manifest }) => {
  // §7.2: "no release job packages stale output left by a prior local or CI step" — the stage is
  // always wiped. That makes the wipe destructive, so it is checked first: an --out that holds
  // anything this tool did not put there is refused rather than deleted, because a mistyped path
  // must not cost someone a directory.
  if (existsSync(outAbs)) {
    if (!statSync(outAbs).isDirectory()) fail(`--out ${outRel} exists and is not a directory`);
    const roots = new Set(STAGE_ROOTS.map((r) => r.split("/")[0]));
    const foreign = readdirSync(outAbs).filter((n) => !roots.has(n));
    if (foreign.length > 0) {
      fail(
        `refusing to wipe ${outRel} — it holds entries this stager never writes ` +
          `(${foreign.join(", ")}); remove it by hand if that is really the stage directory`,
      );
    }
    rmSync(outAbs, { recursive: true, force: true });
  }
  for (const root of STAGE_ROOTS) mkdirSync(join(outAbs, root), { recursive: true });

  for (const f of files) {
    const dest = join(outAbs, f.stage);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(f.abs, dest);
    chmodSync(dest, f.mode);
  }
  // LP-6b (item 170): mille's .node carried its build's own path as its install name (LC_ID_DYLIB:
  // `/Users/runner/work/vibefield/mille-pin/target/…/release/deps/libmille_binding.dylib` on CI, the SSD's target here),
  // which no rustflag reaches. Since mille 0.3.6 (its EL8, 2026-11-17) npm's addon names
  // `@rpath/libmille_binding.dylib` (mille #46), as a checkout at the pin builds it; the rewrite stays, one
  // name whatever the source. Rewritten to `@rpath/<file>` (fieldd's worker dlopens the explicit path, so the name is
  // never read) and re-signed ad hoc, because the rewrite changes signed bytes and arm64 refuses to load an invalid
  // signature on the unsigned path (scripts/build-paths.mjs `setInstallName`). The stage runs before electron-builder in
  // every release path (package:stage, then run-electron-builder.mjs: run-macos-release.mjs and release.yml's unsigned
  // steps alike), and on the signed path @electron/osx-sign finds the .node as binary code and signs it again with the
  // Developer ID (electron-builder.yml's `binaries` note).
  if (process.platform === "darwin") {
    const mille = join(outAbs, `bin/${MILLE_NATIVE}`);
    if (existsSync(mille)) {
      try {
        setInstallName(mille, `@rpath/${MILLE_NATIVE}`);
      } catch (error) {
        fail(
          `bin/${MILLE_NATIVE}: its install name could not be rewritten — ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      chmodSync(mille, DATA_MODE);
    }
  }
  const manifestPath = join(outAbs, "app/package.json");
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  chmodSync(manifestPath, DATA_MODE);
};

// ---- verification ----------------------------------------------------------
const walkStage = (absDir, prefix, out) => {
  for (const entry of readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    const abs = join(absDir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      walkStage(abs, rel, out);
      continue;
    }
    const st = statSync(abs);
    out.push({ rel, abs, bytes: st.size, mode: st.mode & 0o777, irregular: !entry.isFile() });
  }
};

const verify = ({ files, manifest }, produced, notices) => {
  if (!existsSync(outAbs)) {
    fail(`no stage at ${outRel} — run \`node scripts/stage-package.mjs\` first`);
  }
  const found = [];
  walkStage(outAbs, "", found);

  const expected = new Map(files.map((f) => [f.stage, f]));
  expected.set("app/package.json", { stage: "app/package.json", mode: DATA_MODE, generated: true });
  // LP-5: the notices are generated, so they are held to what THIS tree generates, byte for byte — a stage whose
  // dependencies moved after it was written is stale, and --verify is the check that can see it. A generator that
  // failed wrote nothing, so a fresh stage then expects no file (its failure is reported below instead).
  if (notices.text !== null || verifyOnly)
    expected.set(notices.rel, { stage: notices.rel, mode: DATA_MODE, generated: true });
  // WP8b: what the producer's verifier vouched for (signature, every hash, the sources) is expected too —
  // and ONLY that: a file under plugins/bundled or identity it did not name is UNEXPECTED below.
  for (const rel of produced.files ?? [])
    expected.set(rel, { stage: rel, mode: DATA_MODE, generated: true });
  const present = new Map(found.map((f) => [f.rel, f]));

  const problems = [...(produced.problems ?? []).map((p) => `BUNDLED  ${p}`)];
  for (const key of [...expected.keys()].sort()) {
    if (!present.has(key)) problems.push(`MISSING  ${key}`);
  }
  for (const f of found) {
    // The §7.3 test runs on EVERY file found, allowlisted or not. An unexpected file is exactly
    // the case where knowing WHICH forbidden class it belongs to matters most, so classification
    // must not be short-circuited by the allowlist check.
    const classes = neverShipClasses(f.rel, f.rel.split("/").at(-1), f.irregular);
    if (classes.length > 0) {
      problems.push(`FORBIDDEN  ${f.rel} [${classes.join(",")}]`);
      for (const w of whyOf(classes)) problems.push(`             ${w}`);
    }
    if (!expected.has(f.rel)) {
      problems.push(`UNEXPECTED  ${f.rel} — not on the §7.3 allowlist`);
      continue; // mode/path checks below are about an expected file being staged wrongly
    }
    const want = expected.get(f.rel).mode;
    if (MODES_ENFORCEABLE && f.mode !== want) {
      problems.push(
        `MODE  ${f.rel} is ${f.mode.toString(8)}, expected ${want.toString(8)} (§13.2)`,
      );
    }
    if (leaksRepoPath(f.abs)) {
      problems.push(
        `LEAKS BUILD PATH  ${f.rel} — the build machine's repo path is inlined (§13.2)`,
      );
    }
  }

  // LP-5 — the staged notices against the ones this tree generates now (missing is already MISSING above).
  const noticesAbs = join(outAbs, notices.rel);
  if (
    notices.text !== null &&
    existsSync(noticesAbs) &&
    readFileSync(noticesAbs, "utf8") !== notices.text
  ) {
    problems.push(
      `STALE  ${notices.rel} — not the notices this tree generates (a dependency moved after staging); restage`,
    );
  }
  // An unreadable input or an unknown licence makes the notices incomplete, never the app unbootable: like the
  // declared optional gaps, fatal under --require-complete (the release stage) and warned about otherwise.
  if (requireComplete) {
    for (const p of notices.problems) problems.push(`NOTICES  ${p}`);
    for (const g of notices.gaps) problems.push(`NOTICES GAP  ${g}`);
  }

  // TC-S2, widened at F1 — field-native's binaries (the floor's set, `native-floor.mjs`) ship as a SET or not at all.
  // All absent is a declared optional gap above (a preview package with no native plane, warned about loudly and fatal
  // under --require-complete). Some staged without the rest is not a gap: the floor resolves its cell and its freeway
  // host beside itself, so a floor without its cell boots a terminal unit that stays Degraded, and one without its host
  // a freeway that reads disabled. The half-state is reachable from a target predating a binary — one that still holds
  // field-native and has never built the newer one — which is exactly the case that must fail here rather than pack
  // silently. Asserted against the STAGE, so --verify catches it on a stage this process did not build.
  const nativeStages = NATIVE_BINARIES.map((binary) => `bin/${nativeFile(binary.name)}`);
  const nativeStaged = nativeStages.filter((stage) => present.has(stage));
  problems.push(...floorSetProblems(present));

  // BP-1b's gate (scripts/host-links.mjs; LANDED "BP-1b"): every staged Mach-O loads only `/usr/lib`, `/System` or the
  // bundle's own paths, and the native binaries start (`--version`), so a package built against a host library refuses
  // here, on every host, rather than at its first boot on a Mac without that library. macOS only: otool reads the load
  // commands. The build job runs the same gate on the packaged app (Electron's helpers included).
  if (process.platform === "darwin") {
    problems.push(...auditHostLinks(outAbs));
    if (nativeStaged.length === nativeStages.length)
      for (const p of launchCheck(join(outAbs, "bin"))) problems.push(`LAUNCH  ${p}`);
  }

  // An incomplete local stage can still be inspected. A release must
  // ship the whole vault runtime built by files-host-build and siblings.
  if (requireComplete) {
    const layout = vaultLayout(MILLE_NATIVE, process.platform === "win32");
    for (const [name, features] of Object.entries(layout)) {
      const rel = "bin/" + name;
      if (!present.has(rel)) {
        problems.push("MISSING  " + rel + " — required for storage migration");
        continue;
      }
      const data = readFileSync(join(outAbs, rel));
      if (!data.length || features.some((feature) => !data.includes(feature)))
        problems.push("INCOMPATIBLE  " + rel + " — missing vault capabilities");
    }
  }

  // The manifest is generated, so its contents are an assertion rather than a copy check.
  const manifestPath = join(outAbs, "app/package.json");
  if (existsSync(manifestPath)) {
    let staged;
    try {
      staged = JSON.parse(readFileSync(manifestPath, "utf8"));
    } catch (e) {
      problems.push(`app/package.json is not valid JSON — ${e.message}`);
    }
    if (staged) {
      if (staged.main !== "shell/main/index.cjs") {
        problems.push(
          `app/package.json main is ${String(staged.main)}, expected shell/main/index.cjs`,
        );
      }
      if (staged.version !== manifest.version) {
        problems.push(
          `app/package.json version is ${String(staged.version)}, expected ${manifest.version}`,
        );
      }
      for (const forbidden of ["scripts", "dependencies", "devDependencies"]) {
        if (forbidden in staged) problems.push(`app/package.json carries \`${forbidden}\` (§7.3)`);
      }
    }
  }
  return { found, problems };
};

// ---- run -------------------------------------------------------------------
const plan = resolvePlan();
for (const rel of BUNDLED_PLUGINS) {
  if (!existsSync(join(repoRoot, rel, "dist")))
    fail(`required input missing: ${rel}/dist (for plugins/bundled) — run \`pnpm build\` first`);
}
let smokeTrust = false;
if (!verifyOnly) {
  stage(plan);
  const desktopVersion = plan.manifest.version;
  const produced = runProducer("stage", [
    "--app-version",
    desktopVersion,
    ...(devTrustRoot !== undefined ? ["--dev-trust-root", resolve(devTrustRoot)] : []),
  ]);
  smokeTrust = produced.trust === "smoke";
  if (!produced.ok)
    fail(`bundled plugins were not produced: ${(produced.problems ?? []).join("; ")}`);
}
const bundled = runProducer("verify", requireReleaseKey ? ["--require-release-key"] : []);

// LP-5 — the third-party notices: generated from the very trees this stage copied (the bundles' module comments, the
// renderer's and the bundled plugins' production closures, the Cargo.lock graphs whose crates cargo extracted to build
// this host's binaries, the sidecar's Go build info), written to `legal/` when staging and regenerated when verifying.
// Why generated here and not committed: a snapshot goes stale at every dependency move and its freshness test would
// need these same inputs, so it would add a second truth without removing one (the script's header says more).
// Its problems (an input it cannot read) and gaps (a component whose licence is unknown) fail the stage under
// --require-complete, the release stage, and are warned about otherwise; a stale staged copy fails it always.
const sidecarRow = PLAN.find((entry) => entry.stage === `bin/${truffleSidecarName}`);
let notices;
try {
  notices = await stageNotices({
    repoRoot,
    stageDir: outAbs,
    sidecarPath: sidecarRow?.from ? resolve(repoRoot, sidecarRow.from) : null,
    sidecars: SIDECARS,
    write: !verifyOnly,
  });
} catch (error) {
  notices = {
    rel: `legal/${NOTICES_FILE}`,
    text: null,
    problems: [
      `the notices generator failed: ${error instanceof Error ? error.message : String(error)}`,
    ],
    gaps: [],
    summary: "not generated",
  };
}
if (!verifyOnly && notices.text !== null) chmodSync(join(outAbs, notices.rel), DATA_MODE);
const { found, problems } = verify(plan, bundled, notices);

const n = (v) => v.toLocaleString("en-US");
const mb = (v) => `${(v / 1024 / 1024).toFixed(2)} MB`;
const totalBytes = found.reduce((s, f) => s + f.bytes, 0);

console.log(`${verifyOnly ? "verifying" : "staged"} ${outRel}\n`);
for (const f of found) {
  const exec = MODES_ENFORCEABLE && (f.mode & 0o111) !== 0 ? " *" : "";
  console.log(`  ${f.rel.padEnd(58)} ${n(f.bytes).padStart(12)}${exec}`);
}
console.log(
  `  ${`── ${found.length} files`.padEnd(58)} ${n(totalBytes).padStart(12)}   (${mb(totalBytes)})`,
);

// Skips are the load-bearing report line: this is where `dist/testing/smoke.cjs` and any future
// source map get named as dropped, rather than quietly not appearing.
if (plan.skipped.length > 0) {
  console.log(`\nexcluded by §7.3 (present in the build tree, never staged):`);
  for (const s of plan.skipped) console.log(`  ${s.stage}  [${s.classes.join(",")}]`);
}
// Nothing under `dist/testing` is ever walked — it is not on the allowlist at all — so the skip
// list above cannot mention it. State the exclusion positively instead of letting silence carry
// it, and check it, so this line can never become a comfortable lie.
const smokeAbs = join(repoRoot, "packages/electron-shell/dist/testing/smoke.cjs");
if (existsSync(smokeAbs)) {
  const staged = found.some((f) => f.rel.includes("testing") || f.rel.endsWith("smoke.cjs"));
  console.log(
    `\n§7.3 smoke harness: packages/electron-shell/dist/testing/smoke.cjs exists ` +
      `(${n(statSync(smokeAbs).size)} bytes) and is ${staged ? "*** PRESENT IN THE STAGE ***" : "absent from the stage"}`,
  );
  if (staged) problems.push("the smoke harness reached the stage (§7.3)");
}

// The bundled report line (WP8 W5): what shipped, and which keys signed it — DEV in capitals.
console.log(
  `\nplugins/bundled: ${bundled.plugins?.length ?? 0} plugin(s) (${(bundled.plugins ?? []).join(", ") || "none"}), ` +
    `index ${bundled.ok ? "signed and verified" : "NOT VERIFIED"}, KEY CLASS: ${(bundled.keyClass ?? "unknown").toUpperCase()}${smokeTrust ? ", smoke trust-root" : ""}`,
);
if (bundled.keyClass === "dev")
  console.warn(
    smokeTrust
      ? "  DEV-KEYED: the trust-root and the bundled index were signed by keys `smoke:update` minted for its run, " +
          "held only in its process — this build trusts that run's fixture origin and nothing else"
      : "  DEV-KEYED: the trust-root and the bundled index were signed by keys minted for this stage only — " +
          "a release stage needs VIBEFIELD_BUNDLED_INDEX_SECRET and James's trust-root (TD-1)",
  );

// The notices report line (LP-5): how many components the shipped app carries others' work from, and what is unknown.
console.log(`\n${notices.rel}: ${notices.summary}`);
const noticeIssues = [...notices.problems, ...notices.gaps];
if (noticeIssues.length > 0) {
  console.warn(
    `  NOTICES INCOMPLETE: ${notices.problems.length} unreadable input(s), ${notices.gaps.length} component(s) whose ` +
      `licence is not established${requireComplete ? " (fatal: --require-complete)" : " — a release stage refuses this"}:`,
  );
  for (const issue of noticeIssues) console.warn(`    ${issue}`);
}

if (plan.missing.length > 0) {
  const bar = "─".repeat(78);
  console.warn(`\n${bar}`);
  console.warn(`  STAGE INCOMPLETE — ${plan.missing.length} optional input(s) not staged`);
  console.warn(bar);
  for (const m of plan.missing) {
    console.warn(`  ${m.stage}${m.kind === "dir" ? "/" : ""} — ${m.optional}`);
    console.warn(`      produce it with: ${m.produce}`);
  }
  console.warn(bar);
  console.warn(
    `  Not fatal: WP4 only owes a stage that boots, and these land in later slices.\n` +
      `  A RELEASE build must not be cut from this stage.`,
  );
  console.warn(`${bar}\n`);
  if (requireComplete) {
    problems.push(
      `release requires a complete stage; ${plan.missing.length} declared optional input(s) are absent`,
    );
  }
}

if (problems.length > 0) {
  console.error(`stage verify FAILED (${problems.length}):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}

const state =
  plan.missing.length > 0 ? `INCOMPLETE — ${plan.missing.length} optional gap(s)` : "complete";
console.log(
  `stage verify OK — ${found.length} files, ${n(totalBytes)} bytes (${mb(totalBytes)}); ${state}`,
);
