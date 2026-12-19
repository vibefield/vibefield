// fieldd standalone entry (Track A): ensure the native plane, then bootstrap.
// Spawned by the Electron shell (adopt-or-spawn) or run by hand:
//   FIELDD_DATA_DIR=… FIELDD_NATIVE_BIN=…/field-native node dist/bin.cjs
//
// THE SAME ENTRY RUNS EVERY ROLE (roles.ts): a packaged fieldd is a single
// executable, so its files worker, its agents' launcher runtime and its agents'
// forwarder are this executable again with a role as its first argument. So
// NOTHING but builtins and roles.ts is imported at this file's top: the
// daemon's whole module graph — the contracts, logging, the users root, the
// boot environment and the daemon — is imported inside `main()`, and esbuild's
// bundle (package.json's first step, cjs) leaves a module reached only by
// `import()` unevaluated until it is called. A role pays for builtins and its
// own bundle, and an agent typed in a pane waits for nothing of the daemon's.
//
// The daemon is the executable started with NO argument; any other first
// argument is a role or is refused in one line (roles.ts `roleOf`; item 203).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { constants, homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
// a type alone: nothing of the daemon's is imported here at run time (the header's rule; `import type` is erased)
import type { FielddConfig } from "./daemon";
import {
  AGENT_FORWARDER_BUNDLE,
  AGENT_SHIM_BUNDLE,
  AGENT_SHIM_EXIT_UNAVAILABLE,
  agentForwarderArgv,
  agentShimArgv,
  agentShimUnavailable,
  FILES_HOST_BUNDLE,
  FLOWS_HOST_BUNDLE,
  forwarderUnavailable,
  roleOf,
  strayArgumentLine,
  TRANSCRIPT_HOST_BUNDLE,
  unknownRoleLine,
} from "./roles";

async function main(): Promise<void> {
  // Imported in the order the file's top once imported them; none of them writes.
  const { FIELDD_TRUST_ROOT_ENV, FIELDD_TRUST_ROOT_KEYS_ENV, FIELDD_VAULT_EXIT } = await import(
    "@vibefield/contracts"
  );
  const { pairLogRoot, resolvePlatformLogRoot } = await import("@vibefield/logging");
  const { ensureUsersRoot, rootAboveUserRoot } = await import("@vibefield/users");
  const {
    agentBrewPrefixes,
    defaultDataRoot,
    ensureNativeSocketDir,
    nativeAlive,
    nativeMgmtEndpoint,
    outliveStdioReaders,
    splitPathList,
  } = await import("./boot-env");
  // AL-1 — before anything writes: this process outlives the shell that reads its stdio (boot-env.ts).
  outliveStdioReaders();
  // OB custody (C2; custody-handoff.ts) — a spawner that hands custody says so in the environment and writes ONE line
  // to this process's stdin. Read here, before a root is written and before the daemon's module graph loads: the
  // flag set and no valid line is a refusal to boot (the throw is `main`'s one line on stderr, exit 1), never a fall
  // back to the files. Only the daemon reads its stdin: every role below left before `main` was called.
  const { custodyAsked, custodyOf, readCustodyHandoff } = await import("./custody-handoff");
  const custody = custodyAsked(process.env)
    ? custodyOf(await readCustodyHandoff(process.stdin))
    : undefined;
  // PG-9 S4c — DEBUG, development only: a recorded synthetic swarm for this desktop's boards. A
  // packaged fieldd handed one fails its boot here, by name, before it writes a root or loads the
  // daemon — never a silent ignore (debug/swarm-replay.ts; the shell blanks it for a package too)
  const { debugSwarmCorpusOf } = await import("./debug/swarm-replay");
  const debugSwarmCorpus = debugSwarmCorpusOf(process.env, isSea());
  // MK-6 — development only: the plugin list a smoke stages, and the public key that verifies it.
  // A packaged fieldd handed either fails its boot here, by name, before it writes a root or loads
  // the daemon (registry-seam.ts; the shell blanks both for a package too)
  const { pluginRegistryOf } = await import("./registry-seam");
  const pluginRegistry = pluginRegistryOf(process.env, isSea());
  // FS-1a — the daemon's module graph loads HERE, never at the bundle's top:
  // the same bundle runs as the files worker and the agent shim (below), which
  // must not carry it
  const { bootstrap } = await import("./daemon");
  const { exitAfterStop } = await import("./daemon-stop");
  // VT-4a — a floor this entry starts is watched for how it ends (`floor-exit.ts`)
  const { watchFloorExit } = await import("./floor-exit");
  // UA-1 — a supervisor-spawned fieldd receives the resolved USER root
  // explicitly; a standalone/headless run receives the VibeField ROOT (or the
  // platform default, mirroring config.rs default_data_dir() exactly — UA-0)
  // and is its own supervisor: migrate-or-mint under the §3.3 lock, then run
  // out of the attached user's root.
  const explicitUserRoot = process.env["FIELDD_USER_ROOT"];
  let userId = process.env["FIELDD_USER_ID"];
  let dataDir: string;
  // AR-2 — the machine scope hangs off the VibeField ROOT. A supervised fieldd
  // is handed its USER root only, so the root comes from the layout it sits in
  // (`<root>/users/<fuid>`, users spec UA-1); an injected root of any other
  // shape has no machine scope, and the distribution doors say so.
  let vibefieldRoot: string | undefined;
  if (explicitUserRoot !== undefined) {
    dataDir = explicitUserRoot;
    vibefieldRoot = rootAboveUserRoot(explicitUserRoot);
  } else {
    const ensured = await ensureUsersRoot(process.env["FIELDD_DATA_DIR"] ?? defaultDataRoot());
    dataDir = ensured.userRoot;
    userId ??= ensured.user.userId;
    vibefieldRoot = ensured.rootReal;
  }
  const { enterDaemon, assertStartAllowed } = await import("./vault/maintenance");
  // No private path or raw OS diagnostic on this route. The desktop stays up
  // when this child refuses to start. Every retry enters the same guards again.
  function requireStorage<T>(check: () => T): T {
    try {
      return check();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      const state =
        code === "VAULT_BUSY" || code === "VAULT_WRITER_UNCERTAIN"
          ? "vault-busy"
          : code === "VAULT_PRIVATE"
            ? "vault-private"
            : code === "VAULT_MAINTENANCE"
              ? "vault-maintenance"
              : "vault-offline";
      process.stderr.write(`fieldd: startup paused (${state})\n`);
      process.exit(FIELDD_VAULT_EXIT[state]);
    }
  }
  requireStorage(() => enterDaemon(dataDir));
  const portEnv = process.env["FIELDD_CONTROL_PORT"];
  // the data lane binds the registered port by default (the daemon's own default
  // is ephemeral, for test isolation) — FIELDD_DATA_PORT overrides, 0 = ephemeral.
  const dataPortEnv = process.env["FIELDD_DATA_PORT"];
  const nativeBin = process.env["FIELDD_NATIVE_BIN"];
  // AR-0 — the agent-index daemon (rosettad) this fieldd supervises for its
  // user. Unset ⇒ nothing is spawned and health says "unconfigured" honestly;
  // the dev runner sets it when `pnpm siblings:build` has produced the binary.
  // Empty means unset (a runner that resolved no binary exports ""): the
  // honest "unconfigured", never a spawn of "" that fails as ENOENT.
  const rosettadBin = process.env["FIELDD_ROSETTAD_BIN"] || undefined;
  // AR-7 — a harness's seam, never the product's: the PATH the agents' install
  // inventory searches (`FielddConfig.agentSearchPath`; unset = this process's
  // PATH). The godview smoke points it at its stub's own directory, so no
  // install of the machine owner's is found, inspected or run by its daemon.
  const agentSearchPath = process.env["FIELDD_AGENT_SEARCH_PATH"];
  // RV item 354 (F1) — a harness's seam too: the Homebrew prefixes that inventory probes
  // (`FielddConfig.agentBrewPrefixes`; unset = puppeteer's default, "" = none). A packaged fieldd
  // ignores it (item 354: "production: the probe is wanted"), so a person's Homebrew agents stay
  // listed; the shell leaves it out of a package's environment as well (`main/fieldd.ts`).
  const agentBrewPrefixList = isSea() ? undefined : agentBrewPrefixes(process.env);
  // History QA (2026-11-24) — a harness's seam, never the product's: the home rosettad's discovery
  // scans (`FielddConfig.rosettadHome`, rosettad `--home`; unset = the OS user's own home, topology
  // R7). A QA desktop points it at a cut of a real home, so its History reads `~/.claude` and
  // `~/.codex` from there while every other reader of the home (agents, sign-ins, terminals) keeps
  // the person's own. A packaged fieldd ignores it. It must name an absolute path: a relative one
  // would be read against fieldd's cwd, and a wrong home is an empty History with no reason given.
  const rosettadHomeEnv = isSea() ? undefined : process.env["FIELDD_ROSETTAD_HOME"] || undefined;
  if (rosettadHomeEnv !== undefined && !isAbsolute(rosettadHomeEnv)) {
    throw new Error("FIELDD_ROSETTAD_HOME must be an absolute path");
  }
  const allowedOrigins = [
    "file://",
    ...(process.env["FIELDD_ALLOWED_ORIGINS"]?.split(",").filter(Boolean) ?? []),
  ];
  // PLUG-P2 — plugin discovery roots, PATH-style lists. The spawner (shell in
  // dev, packaged app later) decides them; unset ⇒ an empty registry, honestly.
  const pluginRoots = {
    bundled: splitPathList(process.env["FIELDD_PLUGIN_ROOTS"]),
    devLinked: splitPathList(process.env["FIELDD_PLUGIN_DEV_ROOTS"]),
  };
  // WP8c — the trust anchor for bundled roots, handed over by the shell (the packaged layout reads it from
  // Resources/identity; a smoke sets it in the launching shell). Both or neither: a trust-root without the root
  // keys it must be signed by is an anchor that verifies nothing, so it keys the roots with no keys — every
  // bundled root then refuses, honestly, rather than walking unverified.
  const trustRootPath = process.env[FIELDD_TRUST_ROOT_ENV];
  const bundledTrust =
    trustRootPath === undefined || trustRootPath === ""
      ? undefined
      : {
          trustRootPath,
          rootKeys: (process.env[FIELDD_TRUST_ROOT_KEYS_ENV] ?? "").split(",").filter(Boolean),
        };
  // P4 — the bundled daemon ships the worker harness beside bin.cjs; source
  // runs resolve it in-package. Explicit env always wins.
  const serviceHarnessPath =
    process.env["FIELDD_SERVICE_HARNESS"] ?? join(__dirname, "service-harness.mjs");
  // Item 78 (UA-D16 reversed 2026-10-27; LOG §6.5, §7.1) — this USER's pair logs under its own root, derived from the
  // user root it runs out of (`<root>/users/<fuid>` → `<log root>/users/<fuid>`). The launcher hands the PLATFORM
  // root (the shell does, under its own mode policy); every user's fieldd used to write the platform root itself, so a
  // second user's was refused as `writer-conflict` and logged nothing. field-native is handed the derived root below.
  const logRoot = pairLogRoot(
    resolvePlatformLogRoot({
      allowOverride: process.env["FIELDD_ALLOW_LOG_DIR_OVERRIDE"] === "1",
    }),
    dataDir,
  );

  let nativePid: number | undefined;
  const mgmtEndpoint = nativeMgmtEndpoint(dataDir);
  // The floor's environment. TC-D1 — ONE composition serves the boot ensure AND every supervisor respawn, at either
  // custody level: two derivations of it would be the drift class wearing its usual hat.
  const nativeEnv = (): NodeJS.ProcessEnv => ({
    ...process.env,
    // fieldd passes the PAIR's root it already derived (item 78: users/<fuid>
    // under the platform root the trusted shell mode decision resolved).
    // field-native never trusts an ambient override alone.
    // WIN-D1 — and it is the SAME string the probe above resolved its
    // endpoint from: on win32 both planes derive the pipe name from a hash of
    // this root, so re-spelling it here (a resolve, a realpath, a trailing
    // separator) is a pair that binds one name and dials another.
    FIELD_NATIVE_DATA_DIR: dataDir,
    FIELD_LOG_DIR: logRoot,
    FIELD_NATIVE_ALLOW_LOG_DIR_OVERRIDE: "1",
    // TP-S3a — the SAME renderer origins fieldd's own door admits
    // reach the cells' T1 doors (terminal-pipeline-v3 §8 door
    // hygiene): one allow-list, one authority, passed down at spawn.
    FIELD_NATIVE_ALLOWED_ORIGINS: allowedOrigins.join(","),
    // Level overrides remain development/test-only even though fieldd
    // inherits a broad shell environment.
    FIELD_NATIVE_LOG_FILTER:
      process.env["FIELDD_ALLOW_LOG_DIR_OVERRIDE"] === "1"
        ? process.env["FIELD_NATIVE_LOG_FILTER"]
        : undefined,
    FIELD_NATIVE_ALLOW_LOG_FILTER:
      process.env["FIELDD_ALLOW_LOG_DIR_OVERRIDE"] === "1" &&
      process.env["FIELD_NATIVE_ALLOW_LOG_FILTER"] === "1"
        ? "1"
        : undefined,
  });
  // OB custody (C3; native-bootstrap.ts) — a fieldd handed custody hands its floor the pairing: the floor is spawned
  // with a piped stdin and its own flag, written ONE line, and its stdin closed. Nothing of the secret is in the
  // environment above or in an argument. A fieldd handed nothing loads none of this and spawns as it always has.
  // C6 — and only to OUR floor. Before the line is written the child is asked about, by
  // the verifier made here ONCE for the life of this process: the boot's spawn and every respawn share it. It
  // takes nothing from here, so nothing can stand in for its questions, which are trust's own (packages/trust): whose
  // code this fieldd is, asked once, then whether the child is the floor's signing identifier, of the same team,
  // under the hardened runtime. A child that does not verify, or a fieldd that cannot say whose code it is itself,
  // is a refusal: the child is ended, nothing is written to it, and the boot fails below. Never an unverified hand,
  // never a fall back to the file.
  const floorBootstrap = custody === undefined ? undefined : await import("./native-bootstrap");
  const sealedFloor =
    custody === undefined || floorBootstrap === undefined
      ? undefined
      : {
          pairing: custody.pairing,
          spawn: floorBootstrap.spawnSealedNative,
          verifyNativeChild: floorBootstrap.floorVerifier(),
        };
  /** how the last sealed spawn's hand ended, as one word (never a rejection); undefined at `files` */
  let handed: Promise<string> | undefined;
  /** the boot's own spawn is awaited below and fails the boot; a respawn's has nobody waiting, and says so itself */
  let booting = true;
  // TC-D1 — ONE spawn serves the boot ensure AND every supervisor respawn. The
  // supervisor re-runs it only after failed redials plus a fresh endpoint probe
  // confirming no listener (the double-spawn guard).
  const spawnNative =
    nativeBin === undefined
      ? undefined
      : (): number | undefined => {
          if (sealedFloor !== undefined) {
            const spawned = sealedFloor.spawn({
              bin: nativeBin,
              env: nativeEnv(),
              pairing: sealedFloor.pairing,
              verifyNativeChild: sealedFloor.verifyNativeChild,
              spawn: (file, args, options) => {
                const child = spawn(file, args, options);
                watchFloorExit(child);
                return child;
              },
            });
            handed = spawned.handed;
            void spawned.handed.then((outcome) => {
              // one line, which names no secret. The floor then does not come up, and the supervisor's own
              // bound on respawns is what ends them.
              if (outcome !== "handed" && !booting) {
                process.stderr.write(
                  `fieldd: a respawned native floor was not handed its pairing (${outcome})\n`,
                );
              }
            });
            return spawned.pid;
          }
          // The native plane outlives this fieldd (OS plane; launchd owns it
          // later). field-native unlinks a stale socket itself before binding.
          const child = spawn(nativeBin, [], {
            env: nativeEnv(),
            detached: true,
            // Routine evidence is process-owned NDJSON now. stdout has no logging
            // protocol; stderr is only the one-shot emergency fallback and inherits
            // the launch chain without making fieldd its collector.
            stdio: ["ignore", "ignore", "inherit"],
          });
          watchFloorExit(child);
          child.unref();
          return child.pid;
        };
  // Acquire the writer fence before a detached native companion can start.
  // A missing volume must not leave a new companion behind after refusal.
  const { attachStorage, watchAttachment } = await import("./vault/adapters");
  const attachment = requireStorage(() => {
    assertStartAllowed(dataDir);
    return attachStorage(dataDir);
  });
  // Item 345 — the probe dials, so the socket alias's keeper runs first. This is before fieldd's logger exists, so
  // its two lines go to stderr as this entry's other early lines do; a refused home reads as not alive, and
  // field-native's own boot then refuses in its own words. Neither line names the data root.
  let homeUsable = true;
  try {
    ensureNativeSocketDir(dataDir, {
      warn: (event, message, attrs) =>
        process.stderr.write(`fieldd: ${event}: ${message} ${JSON.stringify(attrs ?? {})}\n`),
    });
  } catch (error) {
    homeUsable = false;
    const refusal = error instanceof Error ? error.message : String(error);
    process.stderr.write(`fieldd: the socket home was refused before the boot probe: ${refusal}\n`);
  }
  try {
    if (spawnNative !== undefined && !(homeUsable && (await nativeAlive(mgmtEndpoint)))) {
      nativePid = spawnNative();
      // OB custody (C3) — sealed: the floor this boot spawned holds its line before the daemon dials it, or the boot
      // ends here (a child the verifier refused, a spawn that made no process, a floor gone before it read)
      const outcome = await handed;
      if (outcome !== undefined && outcome !== "handed") {
        throw new Error(`the native floor was not handed its pairing (${outcome})`);
      }
    }
    booting = false;
  } catch (error) {
    attachment?.vault.close();
    throw error;
  }
  const config: FielddConfig = {
    dataDir,
    ...(attachment ? { storage: attachment.storage } : {}),
    ...(vibefieldRoot !== undefined ? { vibefieldRoot } : {}),
    logRoot,
    // UA-D12 — ephemeral by default; env pins a port only when a harness
    // explicitly asks. product.json records the ACTUAL bound ports either way.
    controlPort: portEnv !== undefined ? Number(portEnv) : 0,
    dataPort: dataPortEnv !== undefined ? Number(dataPortEnv) : 0,
    allowedOrigins,
    pluginRoots,
    ...(bundledTrust !== undefined ? { bundledTrust } : {}),
    serviceHarnessPath,
    ...(nativePid !== undefined ? { nativePid } : {}),
    ...(spawnNative !== undefined ? { nativeSpawner: spawnNative } : {}),
    ...(rosettadBin !== undefined ? { rosettadBin } : {}),
    ...(rosettadHomeEnv !== undefined ? { rosettadHome: rosettadHomeEnv } : {}),
    ...(agentSearchPath !== undefined ? { agentSearchPath } : {}),
    ...(agentBrewPrefixList !== undefined ? { agentBrewPrefixes: agentBrewPrefixList } : {}),
    ...(debugSwarmCorpus !== undefined ? { debugSwarmCorpus } : {}),
    // MK-6 — the list a development run named (registry-seam.ts); unset, "no plugin registry is configured"
    ...(pluginRegistry !== undefined ? pluginRegistry : {}),
    // AR-S1c — this is the product's daemon: read the agents' installs at boot.
    agentInventoryWarm: true,
    ...(process.env["FIELDD_BUILD_ID"] ? { buildId: process.env["FIELDD_BUILD_ID"] } : {}),
    ...(userId !== undefined ? { userId } : {}),
    onFatal: (reason) => {
      process.stderr.write(`fieldd fatal: ${reason}\n`);
      process.exit(1);
    },
  };
  // OB custody (C2) — a config that carries what was handed boots sealed (daemon.ts `bootstrap`); one that carries
  // nothing is today's boot
  const sealed = custody === undefined ? undefined : { ...config, custody };
  // The vault's writer record is NOT signed here: the first program that can write the vault and outlive this process
  // signs it as it starts (vault/adapters.ts `beforeWriter`), at the boot's very end. Until then there is nobody to
  // guard against, and a start that fails or is killed leaves the vault free for the next one.
  let booted = false;
  let stopping = false;
  let stopAsked = false;
  let lost = false;
  // A signal before the boot has finished ends the process there, as it did when nobody listened for it, and lets the
  // vault go first. Once a writer may run, the few steps left of the boot finish and the ordinary stop takes it down.
  const onSignal = (signal: "SIGINT" | "SIGTERM"): void => {
    if (booted) {
      shutdown();
      return;
    }
    stopAsked = true;
    if (attachment?.vault.hasExternalWriter) return;
    try {
      attachment?.vault.close();
    } catch {
      // the drive is gone, or a reservation stands: the next attachment supersedes the lock this leaves
    }
    process.exit(128 + constants.signals[signal]);
  };
  process.on("SIGINT", () => onSignal("SIGINT"));
  process.on("SIGTERM", () => onSignal("SIGTERM"));
  const daemon = sealed === undefined ? await bootstrap(config) : await bootstrap(sealed);
  booted = true;
  process.stdout.write(
    `${JSON.stringify({ ready: true, port: daemon.controlPort, bootId: daemon.bootId })}\n`,
  );

  const stopWatching = attachment
    ? watchAttachment(attachment, () => {
        lost = true;
        shutdown();
      })
    : undefined;
  function shutdown() {
    if (stopping) return;
    stopping = true;
    stopWatching?.();
    void exitAfterStop(
      async () => {
        // A fatal exit can leave Rosetta alive. Leave the fence in place
        // until all writers have confirmed a clean stop.
        await daemon.stop();
        attachment?.vault.confirmWritersStopped();
        if (lost) attachment?.vault.detachLost();
        else attachment?.vault.close();
      },
      (code) => process.exit(lost && code === 0 ? FIELDD_VAULT_EXIT["vault-offline"] : code),
    );
  }
  // WIN-D5 — the same graceful path, reachable as a VERB: SIGTERM never fires
  // on win32, so the supervisor asks over the authenticated channel instead.
  daemon.onShutdownRequest(shutdown);
  if (stopAsked) shutdown();
}

/** Whether this process is fieldd's single executable (a packaged build). */
function isSea(): boolean {
  try {
    const builtin = process.getBuiltinModule?.("node:sea") as { isSea?: () => boolean } | undefined;
    return builtin?.isSea?.() === true;
  } catch {
    // a Node with no such module is no single executable
    return false;
  }
}

/** Where a role's sealed bundle stands: beside the executable when fieldd is a
 * single executable (F-11: a SEA's `__dirname` is that directory too, said
 * here by the executable's own path rather than leaned on), beside this bundle
 * otherwise — `dist/` in development. */
function sealedDirectory(): string {
  return isSea() ? dirname(process.execPath) : __dirname;
}

/** AR-7j (electron-security-packaging.md §9.3) — a packaged process of fieldd's
 * that STAYS (the daemon, the files worker, the transcript worker, the flow host)
 * opens no inspector by a signal. On Node, SIGUSR1 opens one on 127.0.0.1, and a
 * same-uid process may send it. A listener of our own takes the signal from Node's
 * inspector (measured on a plain Node 26.5.0: SIGUSR1 then opens nothing and the
 * process runs on; the SEA's own reading is build-fieldd-sea --verify's, which asks
 * each of the four at its probe, and desk-gates row 34's), from this
 * statement on; the executable's own start, before its first statement runs, is
 * the window that remains.
 *
 * Not the blob's `--disable-sigusr1`: that flag leaves SIGUSR1 BLOCKED for the
 * whole process (Node blocks it at start and only the inspector's handler
 * unblocks it), and the agent-shim role execs the agent in place, which keeps
 * the mask — every agent typed in a packaged pane, and whatever it starts that
 * does not reset its mask, would be born deaf to SIGUSR1, unlike under
 * `pnpm dev` (measured on a plain Node 26.5.0: `kill -USR1 $$` after the flag's execve
 * leaves sh running; without it sh dies 158). So the agent-shim role leaves
 * SIGUSR1 to Node, as a plain Node would: it holds nothing a process of the
 * same uid lacks, and lives only until the exec. Development (no single
 * executable) is left as it was. */
function refuseInspectorSignal(): void {
  if (!isSea()) return;
  process.on("SIGUSR1", () => {
    // taken from the inspector, and nothing more: the process runs on
  });
}

/** A start that failed, in words a log may keep: the logging library's own
 * sanitizer, and — should that library itself not load — the error's message
 * with the home directory said as `~`. */
async function startFailure(error: unknown): Promise<string> {
  try {
    const { serializeError } = await import("@vibefield/logging");
    return serializeError(error, { aliases: { home: homedir() } }).message;
  } catch {
    const message = error instanceof Error ? error.message : String(error);
    const home = homedir();
    return home === "" ? message : message.split(home).join("~");
  }
}

const role = roleOf(process.argv);
if (role === "vault") {
  refuseInspectorSignal();
  // A parent that opened a Node IPC channel may keep the read-only
  // capabilities probe alive until disconnect. No commands travel over
  // IPC. The desktop uses execFile without a channel and exits normally.
  if (process.argv.length === 4 && process.argv[3] === "capabilities") process.channel?.ref();
  // A desktop that asked for it is told each step and its bytes as lines before the answer, and can stop the
  // operation by the one word it writes to this input (vault/progress.ts). Nothing else is read from it.
  const telling = process.env["VF_VAULT_PROGRESS"] === "lines";
  delete process.env["VF_VAULT_PROGRESS"];
  void Promise.all([import("./vault/offline"), import("./vault/progress")])
    .then(([{ runVault }, { lines, speaking }]) => {
      const args = process.argv.slice(3);
      if (!telling) return runVault(args, true);
      const to = lines((progress) => process.stdout.write(JSON.stringify({ progress }) + "\n"));
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (said: string) => {
        if (said.split("\n").includes("stop")) to.stop();
      });
      process.stdin.on("error", () => {});
      process.stdin.unref?.();
      return speaking(to, () => runVault(args, true));
    })
    .then((result) => process.stdout.write(JSON.stringify(result) + "\n"))
    .catch(async (error: unknown) => {
      // Only a fixed word crosses the boundary as a reason. Never echo argv, a path
      // or a companion's diagnostic into a desktop error. The one name a refusal can
      // carry is of the person's own file, and goes where a report's names go.
      const { Refusal, reasonOf } = await import("./vault/refusal");
      const reason = reasonOf(error, process.argv[3]);
      if (error instanceof Refusal && error.file !== undefined)
        process.stdout.write(JSON.stringify({ file: error.file }) + "\n");
      process.stderr.write("Vault operation failed [" + reason + "]\n");
      process.exitCode = 1;
    });
} else if (role === "files-host") {
  // FS-1a (L1) — the files worker's ROLE. A packaged fieldd is a single
  // executable that runs only its own blob, so fieldd starts its worker as
  // ITSELF with this argument (workspace/launch.ts), and the role loads the
  // worker's bundle staged beside the executable — the service harness's
  // precedent. The worker speaks only on its IPC pipe; started without one it
  // says so and leaves (host/main.ts).
  refuseInspectorSignal();
  const script = join(sealedDirectory(), FILES_HOST_BUNDLE);
  createRequire(script)(script);
} else if (role === "transcript-host") {
  // TH-1 (TH0-Q5 (b)) — the transcript worker's ROLE, the files worker's pattern: fieldd starts it as ITSELF with this
  // argument (transcripts/launch.ts), and the role loads its bundle staged beside the executable. It speaks only on
  // its IPC pipe, and the folder's key reaches it there, never in its environment (EL7).
  refuseInspectorSignal();
  const script = join(sealedDirectory(), TRANSCRIPT_HOST_BUNDLE);
  createRequire(script)(script);
} else if (role === "flows-host") {
  // CP-4a2a (4A2-Q1 (a)) — a run's flow host's ROLE, the transcript worker's pattern: fieldd starts one per run as ITSELF
  // with this argument (flows/launch.ts), and the role loads its bundle staged beside the executable. Its environment
  // is PATH and, under a smoke, its run mark (VF_SMOKE_RUN; CP-4a2b, Q-B5 (a)), its script runs
  // locked down in a worker of its own, and it speaks only on its pipe (fd 3).
  refuseInspectorSignal();
  const script = join(sealedDirectory(), FLOWS_HOST_BUNDLE);
  createRequire(script)(script);
} else if (role === "agent-shim") {
  // AR-7j — the agents' launcher runtime in a packaged build: every launcher
  // execs `<this executable> --vibefield-role=agent-shim <home>/lib/agent-shim.cjs
  // "$@"` (agent-gateway.ts `chooseLauncherRuntime`; the kit writes the line).
  // The role runs puppeteer's shim SEALED beside the executable, as if `node
  // <sealed> "$@"` had started it — never the home's copy at argv[3]
  // (`agentShimArgv` drops it unread; what that does and does not close is said
  // there). It runs no daemon, reads no FIELDD_* variable and writes no
  // readiness line: the shim is the whole of it, and it execs the agent in place
  // (one pid from the prompt to the agent, as under a real Node). SIGUSR1 is
  // left to Node (`refuseInspectorSignal` says why), so the agent is born with
  // it as under a plain Node.
  const sealed = join(sealedDirectory(), AGENT_SHIM_BUNDLE);
  process.argv = agentShimArgv(process.argv, process.execPath, sealed);
  try {
    createRequire(sealed)(sealed);
  } catch {
    // the sealed file is gone or broken (a damaged install): one line in the
    // person's terminal and the kit's "cannot run" status — never a stack trace
    process.stderr.write(`${agentShimUnavailable(process.env["PUPPETEER_SHIM_NAME"])}\n`);
    process.exit(AGENT_SHIM_EXIT_UNAVAILABLE);
  }
} else if (role === "agent-forwarder") {
  // RV #1 (item 203; rv-forwarder-role at its lean A) — what a managed agent's
  // command hooks and status lines run in a packaged build: `<this executable>
  // --vibefield-role=agent-forwarder <word> <the word's arguments…>`, the
  // runtime fieldd lends puppeteer (agent-forwarder.ts `chooseForwarderRuntime`).
  // The role runs puppeteer's forwarder entry SEALED beside the executable, as
  // if `node <sealed> <word> …` had started it, and nothing else: a script's
  // path among the words is a word the entry does not know. It relays what the
  // agent wrote to the session's bridge and leaves with the entry's exit code.
  // It runs no daemon, reads no FIELDD_* variable, writes no readiness line and
  // takes no inspector guard: it lives for one hook or one status-line refresh,
  // and the bearer it relays is the agent's, by name, already in the agent's
  // environment (EL7: a process of the same uid gains nothing from it).
  const sealed = join(sealedDirectory(), AGENT_FORWARDER_BUNDLE);
  process.argv = agentForwarderArgv(process.argv, process.execPath, sealed);
  try {
    createRequire(sealed)(sealed);
  } catch {
    // the sealed file is gone or broken (a damaged install): DESIGN.md §9's one
    // line, in the agent's own hook output, and the cannot-run status
    process.stderr.write(`${forwarderUnavailable()}\n`);
    process.exit(AGENT_SHIM_EXIT_UNAVAILABLE);
  }
} else if (role === "unknown") {
  // A role this build does not have — a launcher another build of VibeField
  // wrote, still standing in a pane that outlived it (field-native outlives
  // fieldd). One line and the kit's cannot-run status, never the daemon: a
  // daemon booted from a pane would take the person's real root (its FIELDD_*
  // variables are stripped there) and print its readiness line into their
  // terminal. This build's fieldd rewrites the launchers at its next start.
  process.stderr.write(`${unknownRoleLine(process.env["PUPPETEER_SHIM_NAME"])}\n`);
  process.exit(AGENT_SHIM_EXIT_UNAVAILABLE);
} else if (role === "stray") {
  // RV #1 (item 203) — an argument the executable does not take: the daemon
  // takes none (roles.ts says who hands one, and why). One line and the kit's
  // cannot-run status, never the daemon, whose boot in an agent's process tree
  // would take the person's real root and could supersede the live fieldd. The
  // argument is never read, so a script it names never runs; nothing of the
  // daemon's loads, and the process takes no inspector guard: it leaves here.
  process.stderr.write(`${strayArgumentLine()}\n`);
  process.exit(AGENT_SHIM_EXIT_UNAVAILABLE);
} else {
  // the daemon, started with no argument at all (`roleOf`)
  refuseInspectorSignal();
  main().catch(async (e: unknown) => {
    process.stderr.write(`fieldd failed to start: ${await startFailure(e)}\n`);
    process.exit(1);
  });
}
