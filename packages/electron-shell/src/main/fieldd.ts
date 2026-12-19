import { existsSync, mkdtempSync } from "node:fs";
import { delimiter, join } from "node:path";
import {
  FIELDD_AGENT_BREW_PREFIXES_ENV,
  FIELDD_DEBUG_SWARM_CORPUS_ENV,
  FIELDD_PLUGIN_REGISTRY_KEY_ENV,
  FIELDD_PLUGIN_REGISTRY_URL_ENV,
  FIELDD_TRUST_ROOT_ENV,
  FIELDD_TRUST_ROOT_KEYS_ENV,
  PLUGIN_LIMITS,
} from "@vibefield/contracts";
import { createFielddSupervisor, type FielddSupervisor } from "@vibefield/fieldd-supervisor";
import type { Logger } from "@vibefield/logging";
import { app } from "electron";
import { APP_ORIGIN } from "./app-protocol";
import type { CustodyProvider } from "./custody/provider";
import { isSmokeLike, type ShellMode, shutdownPolicy } from "./modes";
import { type DesktopResources, readBundledTrust } from "./resources";
import { SMOKE_HOME_PREFIX, type SmokeProfile, smokeHomeParent } from "./smoke-profile";
import { guardVaultSupervisor, requiresVault } from "./vault-compatibility";
import { vaultRunner } from "./vault-desktop";
import { pairingPin, vaultStage } from "./vault-pairing";

// The supervisor owns adopt/spawn/probe/readiness (ESR §5.3); this builder
// owns only what a supervisor must never know: Electron paths, the runner
// (our own binary in Node mode), and the mode-derived policy. Smoke isolates
// BOTH daemon ports (slice-0 finding 2) and stops the fieldd it spawned with
// the floor that fieldd's record names — a floor it adopted included, so a
// stop-owned mode on an injected FIELDD_DATA_DIR ends a live floor it found
// there — never an adopted fieldd. Dev leaves daemons running (the dev-runner
// owns teardown); successive dev shells adopt the pair through the
// buildId-gated probe.

export function dataRoot(mode: ShellMode, smoke: SmokeProfile | null = null): string {
  const injected = process.env["FIELDD_DATA_DIR"];
  if (injected) return injected;
  if (isSmokeLike(mode)) {
    // BP-1c (BP-D9 (a)) — a smoke HOME (main/smoke-profile.ts) is this run's Electron userData AND its data root, one
    // directory, as a packaged app's `appData/VibeField` is both: the desk browser's profiles then lie inside userData,
    // where Chromium writes their cookie database. It was minted fresh for this run, under the same short root as below.
    if (smoke?.home === true) return smoke.userData;
    // Unix domain sockets inherit macOS's 104-byte sun_path ceiling. Its
    // per-session tmpdir is already roughly 50 bytes long, and the user-root
    // suffix can push an otherwise valid isolated smoke root over the edge.
    // `/tmp` is the deliberate short-root authority on Unix; Windows has named
    // pipes rather than sun_path and must keep using its platform temp root.
    // A run whose profile is not a home (the first-run walks, the soaks, Godview's lab) keeps the two apart, and the
    // desk browser says it cannot keep sign-ins there (live-surfaces/browser-profiles-placement.ts).
    return mkdtempSync(join(smokeHomeParent(), SMOKE_HOME_PREFIX));
  }
  return join(app.getPath("appData"), "VibeField");
}

/** Item 134 — a smoke gone fatal before its run (a fieldd that never came up) keeps its HOME like any red run, and names
 * it as a red run's teardown does (testing/smoke-daemons.ts `removeSmokeRoot`, DK-18), so the harness that launched it
 * reads the fatal from the HOME's logs instead of a blank. Only a root `dataRoot` minted is named: an injected
 * FIELDD_DATA_DIR is someone else's data. */
export function sayFatalSmokeHome(mode: ShellMode, root: string): void {
  if (!isSmokeLike(mode) || process.env["FIELDD_DATA_DIR"]) return;
  process.stdout.write(
    `SMOKE_HOME ${JSON.stringify({ home: root, removed: !existsSync(root) })}\n`,
  );
}

/** Node's inspector flags: `--inspect`, `--inspect-brk` and `--inspect-wait`, with or without their `=host:port`
 * (`--inspect-port` alone opens nothing). */
const INSPECTOR_FLAG = /^--inspect(?:-brk|-wait)?(?:=.*)?$/u;

/** Item 212 (RV #67) — whether fieldd is spawned under the inspector: a debugger paused at a breakpoint is a loop that
 * does not turn, which the shell's liveness watch would read as a wedge and end. Node takes the flag from its
 * arguments and from NODE_OPTIONS. A packaged app is never under one: its fuses refuse both in node mode, and its
 * fieldd executable reads no NODE_OPTIONS (apps/desktop/packaging/fuse-matrix.mjs, build-fieldd-sea.mjs). */
export function spawnsUnderInspector(
  packaged: boolean,
  args: readonly (string | undefined)[],
  environment: Readonly<Record<string, string | undefined>>,
): boolean {
  if (packaged) return false;
  const nodeOptions = (environment["NODE_OPTIONS"] ?? "").split(/\s+/u);
  return [...args, ...nodeOptions].some((flag) => flag !== undefined && INSPECTOR_FLAG.test(flag));
}

/** ESP-18 (item 341) — the supervisor's spawn-time hook for the person's PATH: that one key, or none. */
function personPathEnvironment(
  personPath: () => Promise<string | undefined>,
): () => Promise<Readonly<Record<string, string>>> {
  return async () => {
    const path = await personPath();
    return path === undefined ? {} : { PATH: path };
  };
}

export function buildSupervisor(opts: {
  mode: ShellMode;
  rendererPolicyMode: ShellMode;
  root: string;
  resources: DesktopResources;
  viteUrl: string;
  logRoot: string;
  logger: Logger;
  /** UA-2 — the attached user this pair must serve; gates adoption and rides
   * the spawn env as FIELDD_USER_ID. */
  userId?: string;
  /** The environment the pair is spawned with, before the shell's own
   * variables below; this process's by default. AR-7: the godview smoke hands
   * its person's (testing/typed-agent.ts) — nothing else passes one. */
  environment?: Readonly<Record<string, string>>;
  /** ESP-18 (item 341) — the person's PATH, as `resolvePersonPath` answers it
   * (login-shell.ts), asked for when a pair is SPAWNED: it becomes the
   * supervisor's `spawnEnvironment` in `production` alone, so the window and an
   * adoption never wait on it. Every other mode keeps the PATH it was launched
   * with. */
  personPath?: () => Promise<string | undefined>;
  /** OB custody, C1 (custody/provider.ts) — this user root's custody at the `sealed` level: the hand-off the
   * supervisor writes on a spawned fieldd's stdin, the check it awaits before writing, and the marks it gives back.
   * Absent at `files` (every dev run, smoke and unsigned package), where the supervisor takes today's path. Nothing
   * of it rides the environment or the arguments built here. */
  custody?: Pick<CustodyProvider, "handoff" | "verifyChild" | "noted">;
}): FielddSupervisor {
  // Runtime overrides are for development. Installed companions must
  // come from the same application as the supervisor.
  const packaged = opts.resources.packaged;
  const nodeMode = opts.resources.fielddNeedsNodeMode;
  const override = packaged ? undefined : process.env["FIELDD_BIN"];
  const command = nodeMode
    ? opts.resources.fielddCommand
    : (override ?? opts.resources.fielddCommand);
  const args = nodeMode
    ? [override ?? opts.resources.fielddArgs[0]]
    : [...opts.resources.fielddArgs];
  const nativeBin = packaged
    ? opts.resources.fieldNativePath
    : (process.env["FIELDD_NATIVE_BIN"] ?? opts.resources.fieldNativePath);
  // Packaged History always uses the worker beside fieldd. Development
  // may explicitly select the runner's lock-matched build.
  const rosettadPath = opts.resources.rosettadPath;
  const rosettadBin =
    (!packaged && process.env["FIELDD_ROSETTAD_BIN"]) ||
    (rosettadPath !== null && existsSync(rosettadPath) ? rosettadPath : undefined);
  const launchTarget = nodeMode ? args[0] : command;
  const pairingRequested =
    packaged || process.env[pairingPin] !== undefined || !!process.env["VIBEFIELD_DEV_BUILD_ID"];
  if (
    (launchTarget === undefined || !existsSync(launchTarget)) &&
    !pairingRequested &&
    !requiresVault(opts.root)
  ) {
    throw new Error(`fieldd bin missing (build it): ${launchTarget ?? "(unset)"}`);
  }
  // Item 134b — a missing field-native is handed to no one (`nativeExecutable` below), and fieldd then waits its
  // whole readiness deadline for a floor nothing starts. Development tolerates that on purpose (the dev runner builds
  // and starts the floor itself; resources.ts's assertPackagedResources); a smoke has no runner, so it says the path
  // at once instead of "did not come up" ten seconds later.
  if (
    isSmokeLike(opts.mode) &&
    !existsSync(nativeBin) &&
    !pairingRequested &&
    !requiresVault(opts.root)
  ) {
    throw new Error(
      `field-native bin missing (build it: cargo build -p field-native): ${nativeBin}`,
    );
  }
  const policy = shutdownPolicy(opts.mode);
  // UA-D12/UA-5 — ephemeral ports EVERYWHERE, no mode split. The old
  // rationale ("a leave-running mode wants the registry ports so its
  // successor can adopt") died with UA-2: adoption dials the port RECORDED
  // in product.json, never a well-known number. Fixed ports were also the
  // accidental machine-wide mutex (V5) that made a second user's pair
  // impossible — every pair now binds at 0 and run files are the only
  // discovery, which is exactly what lets N resident pairs share a machine.
  const logger = opts.logger.child({ component: "daemon.supervisor" });
  const pluginRoots = opts.resources.pluginRoots;
  // WP8-D9: a PACKAGED app's plugin roots and trust anchor come from its layout and its staged identity, never
  // from the environment it was launched in — an ambient FIELDD_PLUGIN_ROOTS / _DEV_ROOTS / FIELDD_TRUST_ROOT
  // would point a package at an unverified tree. The development layout keeps the passthrough (the smokes key
  // a staged bundled root that way). PG-9 S4c: likewise a package plays no debug swarm — FIELDD_DEBUG_SWARM_CORPUS
  // is blanked for it (and a packaged fieldd handed one anyway refuses to boot); development passes it through.
  // MK-6: and so is the plugin list's development seam, FIELDD_PLUGIN_REGISTRY_URL and _KEY (fieldd's
  // registry-seam.ts): a package reads the list its build names, never one its launching shell named.
  const baseEnvironment = { ...(opts.environment ?? process.env) };
  // Clear inherited overrides even if the package is incomplete. Only
  // the staged worker below may supply the packaged daemon path.
  if (packaged || !baseEnvironment["FIELDD_ROSETTAD_BIN"])
    delete baseEnvironment["FIELDD_ROSETTAD_BIN"];
  const trust = readBundledTrust(opts.resources);
  if (packaged && trust === null) {
    throw new Error("a packaged app has no staged identity to verify its own plugins with");
  }
  // The build identity a fieldd must record to be adopted: the dev runner's in development; the staged identity's
  // in a packaged app (WP12 D10), where a fieldd of another build — the one an app update left running — is
  // REPLACED (asked to stop, then superseded at field-native), never adopted with the old app's roots and anchor.
  // Capture the exact paths the supervisor will actually use. A verified
  // vault build can adopt only a daemon with the same content identity.
  const stage = vaultStage(opts.resources, process.env);
  const matched =
    stage &&
    (packaged ||
      (stage.sidecar === baseEnvironment["FIELD_NATIVE_SIDECAR_PATH"] &&
        (!baseEnvironment["VF_MILLE_BINDING"] ||
          stage.mille === baseEnvironment["VF_MILLE_BINDING"])))
      ? stage
      : null;
  const expectedBuildId = matched?.pin
    ? "vault-" + matched.pin
    : opts.mode === "dev"
      ? process.env["VIBEFIELD_DEV_BUILD_ID"]
      : packaged
        ? trust?.buildId
        : undefined;
  const buildMismatch: "refuse" | "replace" =
    packaged && opts.mode !== "dev" ? "replace" : "refuse";
  const pluginEnvironment: Record<string, string> = packaged
    ? {
        FIELDD_PLUGIN_ROOTS: pluginRoots.bundled.join(delimiter),
        FIELDD_PLUGIN_DEV_ROOTS: "",
        [FIELDD_DEBUG_SWARM_CORPUS_ENV]: "",
        [FIELDD_PLUGIN_REGISTRY_URL_ENV]: "",
        [FIELDD_PLUGIN_REGISTRY_KEY_ENV]: "",
        [FIELDD_TRUST_ROOT_ENV]: trust?.trustRootPath ?? "",
        [FIELDD_TRUST_ROOT_KEYS_ENV]: trust?.rootKeys.join(",") ?? "",
      }
    : {
        // PLUG-P2 — plugin discovery roots (§9.1), layout-derived; explicit env still wins in
        // development (PATH-style lists, see fieldd bin.ts). WIN-3: `path.delimiter` — this is the
        // ENCODER half, whose decoder is fieldd's `splitPathList`; on Windows a `:` join shreds
        // every `C:\…` root, and flipping one side alone just moves the silent break.
        FIELDD_PLUGIN_ROOTS:
          process.env["FIELDD_PLUGIN_ROOTS"] ?? pluginRoots.bundled.join(delimiter),
        FIELDD_PLUGIN_DEV_ROOTS:
          process.env["FIELDD_PLUGIN_DEV_ROOTS"] ?? pluginRoots.devLinked.join(delimiter),
      };
  const upstream = createFielddSupervisor({
    dataRoot: opts.root,
    spawn: { command, args: args.filter((a): a is string => a !== undefined) },
    environment: {
      ...baseEnvironment,
      // Set ONLY when the command is genuinely Electron. A packaged build execs
      // a real fieldd, where the RunAsNode fuse is off and the variable is
      // ignored — asking for node mode there would be a claim the artifact
      // cannot honour (ESP §9.3).
      ...(nodeMode ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
      ...pluginEnvironment,
      ...(matched
        ? {
            FIELD_NATIVE_SIDECAR_PATH: matched.sidecar,
            VF_MILLE_BINDING: matched.mille,
          }
        : {}),
      ...(packaged
        ? {
            FIELDD_BIN: undefined,
            ELECTRON_RUN_AS_NODE: undefined,
            TRUFFLE_SIDECAR_PATH: undefined,
          }
        : {}),
      VF_VAULT_PARENT: undefined,
      VF_VAULT_PAIRING_SHA256: undefined,
      // RV item 354 (F1): FIELDD_AGENT_BREW_PREFIXES is a harness's seam. A package's fieldd is
      // spawned WITHOUT it, so its inventory probes the person's own Homebrew (puppeteer's
      // default): left out, never blanked, since fieldd reads "" as "probe no prefix". Node's
      // spawn passes no undefined entry. Development passes the launching shell's value through.
      ...(packaged ? { [FIELDD_AGENT_BREW_PREFIXES_ENV]: undefined } : {}),
      // The shell resolved this root under its own mode policy. Passing that
      // trusted absolute decision keeps all three process owners aligned while
      // fieldd still refuses an ambient override on its own.
      FIELD_LOG_DIR: opts.logRoot,
      FIELDD_ALLOW_LOG_DIR_OVERRIDE: "1",
      ...(rosettadBin !== undefined ? { FIELDD_ROSETTAD_BIN: rosettadBin } : {}),
    },
    ...(existsSync(nativeBin) ? { nativeExecutable: nativeBin } : {}),
    // The renderer's OWN origin, in every mode. Chromium sends
    // `Origin: vibefield-app://shell` on the fieldd WebSocket handshake — the
    // app scheme is `standard`, so it has a real origin — and fieldd refuses an
    // origin it was not told about with a silent 1008 close. Only dev was ever
    // listed here, so every non-dev renderer (production and packaged included)
    // has been reconnect-looping against its own daemon since the app scheme
    // landed; smoke-canvas could not see it because CANVAS_READY fires at
    // canvas mount, before the first fieldd round trip (GT-1 finding).
    // The worker lab can serve Vite too; its renderer policy admits that origin
    // while its shell mode still isolates and stops its own daemon pair.
    allowedOrigins: [
      APP_ORIGIN,
      ...(opts.rendererPolicyMode === "dev" ? [new URL(opts.viteUrl).origin] : []),
    ],
    controlPort: 0,
    dataPort: 0,
    ...(expectedBuildId ? { expectedBuildId, buildMismatch } : {}),
    ...(opts.userId !== undefined ? { userId: opts.userId } : {}),
    // OB custody, C1 — handed as it came, and only at `sealed`: the supervisor asks it for the hand-off when it spawns
    ...(opts.custody !== undefined ? { custody: opts.custody } : {}),
    shutdownPolicy: policy,
    ...(policy === "stop-owned"
      ? { stopDeadlineMs: PLUGIN_LIMITS.DEACTIVATE_DEADLINE_MS + 2_000 }
      : {}),
    // item 212 (RV #67) — the supervisor watches every handle's link at the house numbers (FIELDD_LIVENESS), and ends
    // a wedged fieldd it spawned; never one under the inspector, whose paused debugger is no wedge
    ...(spawnsUnderInspector(packaged, args, baseEnvironment) ? { liveness: false as const } : {}),
    // ESP-18 (item 341) — a packaged pair's PATH is the person's, asked when the pair is SPAWNED (never for an adoption,
    // never before the window); every other mode keeps the PATH it was launched with
    ...(opts.mode === "production" && opts.personPath !== undefined
      ? { spawnEnvironment: personPathEnvironment(opts.personPath) }
      : {}),
    onEvent: (event) => {
      if (event.kind === "lifecycle") {
        logger.info(event.event, event.message, event.attrs);
      } else if (event.kind === "readiness") {
        logger.info("desktop.fieldd.readiness_received", "fieldd readiness was validated", {
          port: event.signal.port,
          bootId: event.signal.bootId,
        });
      } else if (event.kind === "stderr") {
        logger.error(
          "desktop.fieldd.emergency_output",
          "fieldd emitted bounded emergency stderr",
          undefined,
          { line: event.line },
        );
      } else {
        logger.warn(
          "desktop.fieldd.unexpected_stdout",
          "fieldd emitted unexpected bounded stdout",
          { line: event.line },
        );
      }
    },
  });
  const run = matched ? vaultRunner(opts.resources, process.env, matched) : null;
  return guardVaultSupervisor(
    upstream,
    opts.root,
    matched,
    pairingRequested,
    run
      ? {
          run,
          parent: process.env["VF_VAULT_PARENT"],
          settled: ({ removed, noted, left, imports }) =>
            logger.warn(
              "desktop.vault.moves_settled",
              "Vault moves and imports that did not finish were settled before the start",
              { removed, noted, left, imports },
            ),
        }
      : undefined,
  );
}
