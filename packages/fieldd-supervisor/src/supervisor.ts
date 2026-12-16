import { type ChildProcess, execFile, spawn } from "node:child_process";
import { win32 } from "node:path";
import {
  CONTRACTS_VERSION,
  CUSTODY,
  CustodyHandoff,
  CustodyMarksFrame,
  FIELDD_VAULT_EXIT,
  FielddVaultState,
  type ProductInfo,
  type ShellLeaveReason,
  SOCKET_ALIAS_PARENT_ENV,
  START_WAIT,
  socketAliasParentFrom,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FIELDD_LIVENESS, type LivenessWatch, watchLiveness } from "./liveness";
import { assertDataRootUsable } from "./paths";
import {
  awaitDeparture,
  type ProbeResult,
  probeSealedBoot,
  readRecordedProduct,
  type StaleDaemon,
  tryAdopt,
} from "./probe";
import { createLineBuffer, createLogTail, redactLine } from "./process-log";
import {
  type FielddCustody,
  type FielddHandle,
  type FielddLiveness,
  type FielddReadySignal,
  type FielddSupervisor,
  type FielddSupervisorEvent,
  type FielddSupervisorOptions,
  type ProbeFailure,
  SupervisorError,
  type SupervisorLifecycleEventName,
} from "./types";

// The adopt-or-spawn state machine (spec §5.3). Ownership is explicit and
// determined by evidence: the handle is "spawned" only when product.json's pid
// IS our child's pid — anything else that became ready in the root is adopted,
// and an adopted fieldd is never killed by any path here. A spawned one's stop
// also ends the floor its record names, one that fieldd adopted included.
// Item 212 (RV #30): a probe-timeout is a fieldd BUSY, not gone — it is waited on
// for an ordinary start's time before any takeover — and the record a
// spawn supersedes, answering late, is never read as the race's winner.
// Item 212 (RV #67): every handle's link is watched for the silence of its
// replies (liveness.ts); a SPAWNED fieldd silent past the wedge bound is ended
// alone, by the same child-only ladder a failed start uses, and an adopted one
// is only said.

/** An ordinary start's time: the patience a busy incumbent gets, and the hand-off's write. The fieldd this supervisor
 * started itself is waited for longer, while it lives (contracts' START_WAIT). */
const READINESS_DEADLINE_MS = 20_000;
const ADOPT_PROBE_MS = 1_500;
/** ESP-18 (item 341) — how long a spawn waits on `spawnEnvironment` before it goes on without it. */
const SPAWN_ENVIRONMENT_MS = 5_000;
/** ESP-18 (item 341) — the daemons' own key prefixes: no `spawnEnvironment` answer carries one into fieldd. */
const DAEMON_PREFIXES = ["FIELD_", "FIELDD_", "VIBEFIELD_", "VF_"];
const POLL_PROBE_MS = 600;
const POLL_INTERVAL_MS = 200;
const STOP_TERM_WAIT_MS = 2_000;
/** WIN-D5 — how long the stop VERB gets before the signal ladder takes over.
 * Short: the request is one loopback round trip; a daemon that cannot answer
 * it inside this budget is what the ladder exists for. */
const SHUTDOWN_RPC_WAIT_MS = 1_500;
/** WP12 D10 — how long a replaced build's fieldd has to go before this build's is spawned anyway. */
const REPLACE_WAIT_MS = 3_000;
const REPLACE_POLL_MS = 100;
/** WP12 D10 — a live listener we cannot adopt: the new fieldd supersedes it at field-native (one client at a time,
 * `field-native/src/mgmt/mod.rs` single-client rule), so these spawn as NAMED takeovers, never refusals — a refusal
 * would hand any same-uid listener a lever to stop the app's own fieldd (EL7). */
const TAKEOVER_FAILURES: ReadonlySet<ProbeFailure> = new Set([
  "incompatible-contracts",
  "user-mismatch",
  "foreign-listener",
]);
/** OB custody (C5) — what a mark's name looks like (the registry's pattern, compiled once). */
const MARK_NAME = new RegExp(CUSTODY.MARK_NAME);

/** Item 212 (RV #30) — what the busy wait hands run()'s one decision. */
interface BusyWait {
  /** the probe the decision dispatches: an answer, another result, or the last probe-timeout */
  readonly probe: ProbeResult;
  readonly waitedMs: number;
  /** the recorded pid no longer exists: the spawn supersedes nothing live, so it is no takeover */
  readonly gone: boolean;
}

/** OB custody (C6c) — what the asking between a spawn and its hand-off came to. A CODE: the two that fail the attempt
 * `child-not-ours` are said in its event as they are, so the log tells a refusal from a slow check by this word and
 * never by what an error said. */
type ChildCheck = "ours" | "refused" | "over-budget" | "left" | "aborted";

/** OB custody (C6c) — the gap between a spawn and its hand-off's write, as the one function that holds it is told
 * it. Everything here is about the child spawned in THIS call. */
interface SpawnGap {
  /** when the supervisor spawned it, by the supervisor's own clock: the budget is counted from here */
  readonly spawnedAt: number;
  /** the attempt's abort */
  readonly signal: AbortSignal;
  /** has that child exited? */
  readonly exited: () => boolean;
  /** woken at that child's exit (and at its ready line, which settles nothing here) */
  readonly exitWaiters: Set<() => void>;
}

/** A pre-ready storage refusal is not a crash. Preserve only the allowlisted
 * reason, with no diagnostic tail. Applies to both sealed and files boots. */
function childExit(
  exited: { code: number | null; signal: NodeJS.Signals | null },
  tail: ReturnType<typeof createLogTail>,
  lastFailure?: ProbeFailure,
): SupervisorError {
  if (exited.signal === null) {
    const state = FielddVaultState.options.find((kind) => FIELDD_VAULT_EXIT[kind] === exited.code);
    if (state) return new SupervisorError(state, `fieldd: startup paused (${state})`);
  }
  return new SupervisorError(
    "child-exit",
    `fieldd exited before readiness (code ${exited.code}, signal ${exited.signal})` +
      (tail.lines().length > 0 ? `\n  ${tail.lines().join("\n  ")}` : ""),
    lastFailure,
  );
}

export function createFielddSupervisor(opts: FielddSupervisorOptions): FielddSupervisor {
  const emit = (event: FielddSupervisorEvent): void => {
    try {
      opts.onEvent?.(event);
    } catch {
      // Observation must never control daemon ownership or lifecycle.
    }
  };
  const lifecycle = (
    event: SupervisorLifecycleEventName,
    message: string,
    attrs?: Readonly<Record<string, string | number | boolean | null>>,
  ): void => {
    emit({
      kind: "lifecycle",
      event,
      message,
      ...(attrs !== undefined ? { attrs } : {}),
    });
  };
  const internal = new AbortController(); // dispose() cancels everything through this
  let inflight: Promise<FielddHandle> | null = null;
  let handle: FielddHandle | null = null;
  let child: ChildProcess | null = null;
  let disposed = false;
  /** OB custody (C5) — fieldd's marks as this supervisor has heard them, the highest value per name, for this data
   * root and this supervisor's life. The shell is one of a mark's two survivors (the floor is the other): what is
   * kept here is the next spawn's `expect`, so a fieldd that never saw a mark rise still reads a store below it as
   * stale. */
  const marksHeard = new Map<string, number>();

  function ensure(options?: { signal?: AbortSignal }): Promise<FielddHandle> {
    if (disposed) return Promise.reject(new SupervisorError("disposed", "supervisor disposed"));
    // a resolved handle stays THE handle while its client lives (spec: same
    // live handle for concurrent callers); closed/failed clears for a re-run
    if (handle) {
      const s = handle.client.status;
      if (s !== "closed" && s !== "failed") return Promise.resolve(handle);
      handle = null;
    }
    if (inflight) return inflight;
    const signal = options?.signal
      ? AbortSignal.any([options.signal, internal.signal])
      : internal.signal;
    inflight = run(signal).then(
      (h) => {
        handle = h;
        inflight = null;
        return h;
      },
      (e: unknown) => {
        inflight = null;
        throw e;
      },
    );
    return inflight;
  }

  async function run(signal: AbortSignal): Promise<FielddHandle> {
    // Item 345: measured under the parent fieldd will use, read from the SAME base its spawn hands it
    // (`spawnFieldd`'s env is `opts.environment` plus FIELDD_* config, never this process's): a harness's own
    // folder, or the product's `/tmp`. A relative or empty value refuses here as fieldd would.
    // Item 341's asked keys sit between `opts.environment` and FIELDD_*; none has a daemon prefix.
    assertDataRootUsable(opts.dataRoot, process.platform, {
      aliasParent: socketAliasParentFrom(opts.environment[SOCKET_ALIAS_PARENT_ENV]),
    });
    throwIfAborted(signal);
    // OB custody — `sealed` iff the host handed a provider. The hand-off is asked ONCE for this attempt: its shell
    // secret pairs every probe below, and the whole of it is the one line a spawned child is handed.
    const custody = opts.custody;
    const handoff = custody === undefined ? null : withMarksHeard(takeHandoff(custody));

    const first = await adoptProbe(opts.adoptProbeMs ?? ADOPT_PROBE_MS, signal, handoff);
    throwIfAborted(signal);
    // item 212 (RV #30) — a probe-timeout is busy, not gone: the wait's final probe goes to the ONE decision below,
    // exactly as a first probe would
    const waited =
      !first.ok && first.failure === "probe-timeout" && first.recorded !== undefined
        ? await awaitBusyIncumbent(first, first.recorded, signal, handoff)
        : null;
    const adopted = waited?.probe ?? first;
    if (adopted.ok) {
      lifecycle("fieldd.supervisor.adopted", "Adopted a running fieldd", {
        port: adopted.info.port,
        pid: adopted.info.pid,
        bootId: adopted.info.bootId,
      });
      if (waited !== null) {
        lifecycle(
          "fieldd.supervisor.adopted_after_wait",
          "The busy fieldd answered inside the patience and was adopted, never superseded",
          { waitedMs: waited.waitedMs },
        );
      }
      return makeHandle("adopted", adopted);
    }
    lifecycle("fieldd.supervisor.spawn_required", "No adoptable fieldd was available", {
      probeFailure: adopted.failure,
    });
    // item 212 — a listener that took the dial and never the hello, past the patience, is a live one superseded
    const takeover =
      TAKEOVER_FAILURES.has(adopted.failure) ||
      (adopted.failure === "probe-timeout" && waited?.gone !== true);
    if (adopted.failure === "incompatible-build") {
      // OB custody — a fieldd from before custody (the probe's one legacy read) is replaced whatever the build
      // policy says: it bears a token a sealed shell does not use, and its own bearer is what asks it to stop
      const replace = opts.buildMismatch === "replace" || adopted.preCustody === true;
      if (!replace || adopted.stale === undefined) {
        adopted.stale?.client.close();
        throw new SupervisorError(
          "incompatible-build",
          "a live fieldd from a different development build already owns this data root",
          adopted.failure,
        );
      }
      await replaceStaleBuild(adopted.stale, signal);
    } else if (takeover) {
      lifecycle(
        "fieldd.supervisor.takeover",
        "A live listener on this root cannot be adopted; the new fieldd supersedes it at field-native",
        {
          probeFailure: adopted.failure,
          ...(waited !== null ? { waitedMs: waited.waitedMs } : {}),
        },
      );
    }
    // item 212 — the record this spawn supersedes, when one was read: its late answer is never the race's winner
    const superseding = adopted.recorded?.bootId;
    // ESP-18 (item 341) — asked only here, once a spawn is decided: an adoption has returned above
    const asked = await askSpawnEnvironment(signal);

    const tail = createLogTail();
    // child exit before readiness rejects PROMPTLY (spec; slice-0 finding 3)
    const exitState: { info: { code: number | null; signal: NodeJS.Signals | null } | null } = {
      info: null,
    };
    const exitWaiters = new Set<() => void>();
    // OB custody — a sealed child's own ready line, which its readiness waits on. At `files` the line is only
    // reported, as before, and wakes nothing: the run-file poll keeps its own cadence.
    const sealed = handoff !== null;
    const readyState: { said: FielddReadySignal | null } = { said: null };
    // C6c — the spawner's clock starts here: everything between this spawn and the hand-off's write is counted from it
    const spawnedAt = Date.now();
    const spawned = spawnFieldd(tail, asked, sealed, (said) => {
      readyState.said = said;
      if (!sealed) return;
      for (const wake of [...exitWaiters]) wake();
    });
    child = spawned;

    const noteExit = (code: number | null, sig: NodeJS.Signals | null) => {
      exitState.info = { code, signal: sig };
      for (const wake of [...exitWaiters]) wake();
    };
    spawned.on("exit", (code, sig) => noteExit(code, sig));
    spawned.on("error", (e) => {
      const line = redactLine(e.message);
      tail.note(`[stderr] ${line}`);
      emit({ kind: "stderr", line });
      noteExit(null, null);
    });

    try {
      if (custody !== undefined && handoff !== null) {
        // OB custody — sealed readiness. The child is asked about and handed its custody, says ready on its own
        // stdout, and then proves the pairing ONCE, on the port and boot that line stated: no run file decides
        // anything, and no token is read. A lost spawn race reads as this child's exit here; the next ensure()
        // adopts the winner by pairing.
        await handCustody(spawned, custody, handoff, tail, {
          spawnedAt,
          signal,
          exited: () => exitState.info !== null,
          exitWaiters,
        });
        const boundMs = opts.readinessDeadlineMs ?? START_WAIT.FIELDD_MS;
        const deadline = Date.now() + boundMs;
        let said: FielddReadySignal | null = null;
        for (;;) {
          throwIfAborted(signal);
          said = readyState.said;
          if (said !== null) break;
          const exited = exitState.info;
          if (exited) throw childExit(exited, tail);
          const leftMs = deadline - Date.now();
          if (leftMs <= 0) {
            throw new SupervisorError(
              "readiness-timeout",
              `fieldd did not say ready within ${boundMs}ms`,
            );
          }
          await wakeOrWait(Math.min(POLL_INTERVAL_MS, leftMs), signal, exitWaiters);
        }
        const daemon = { port: said.port, bootId: said.bootId, userId: opts.userId ?? "" };
        const probeMs = Math.max(POLL_PROBE_MS, deadline - Date.now());
        const paired = await probeSealedBoot(daemon, handoff.shell, probeMs, signal);
        // an answer that lands with the abort is closed here: an open probe client reconnects forever
        if (signal.aborted && paired.ok) paired.client.close();
        throwIfAborted(signal);
        if (!paired.ok) {
          if (paired.failure === "probe-timeout") {
            throw new SupervisorError(
              "readiness-timeout",
              `fieldd said ready and did not answer the pairing within ${boundMs}ms`,
              paired.failure,
            );
          }
          throw new SupervisorError(
            "spawn-failed",
            `the spawned fieldd said ready and did not prove the pairing (${paired.failure})`,
            paired.failure,
          );
        }
        const info = await recordOfSealedSpawn(spawned, said);
        lifecycle("fieldd.supervisor.ready", "Spawned fieldd became ready", {
          port: info.port,
          pid: info.pid,
          bootId: info.bootId,
        });
        return makeHandle("spawned", { ok: true, client: paired.client, info });
      }
      const boundMs = opts.readinessDeadlineMs ?? START_WAIT.FIELDD_MS;
      const deadline = Date.now() + boundMs;
      let lastFailure: ProbeFailure = "no-run-files";
      let answeredLate = false;
      while (Date.now() < deadline) {
        throwIfAborted(signal);
        const exited = exitState.info;
        if (exited) throw childExit(exited, tail, lastFailure);
        const probe = await tryAdopt(
          opts.dataRoot,
          POLL_PROBE_MS,
          signal,
          opts.expectedBuildId,
          opts.userId,
          // only the `files` road reaches this poll: a sealed spawn returned above, by its pairing
          { credential: { kind: "token-file" } },
        );
        if (!probe.ok) {
          lastFailure = probe.failure;
        } else if (probe.info.pid !== spawned.pid && probe.info.bootId === superseding) {
          // item 212 (RV #30) — the incumbent this spawn supersedes, answering late: no race winner, and our child
          // is never stopped for it. Its client is closed (an open probe client reconnects forever); the poll goes
          // on for our child, whose record replaces this one.
          probe.client.close();
          if (!answeredLate) {
            answeredLate = true;
            lifecycle(
              "fieldd.supervisor.incumbent_answered_late",
              "The fieldd this spawn supersedes answered late; the poll waits for ours",
              { pid: probe.info.pid, bootId: probe.info.bootId, spawnedPid: spawned.pid ?? null },
            );
          }
        } else {
          const ownership = probe.info.pid === spawned.pid ? "spawned" : "adopted";
          if (ownership === "adopted") {
            // someone else's daemon owns the root — ours lost the race; stop it
            // BOUNDED (TERM→KILL), not fire-and-forget: a surviving loser could
            // later be adopted and become unkillable
            lifecycle(
              "fieldd.supervisor.spawn_race_lost",
              "Another fieldd won the data-root spawn race",
              { incumbentPid: probe.info.pid, spawnedPid: spawned.pid ?? null },
            );
            await stopChild(spawned, null);
            child = null;
          } else {
            lifecycle("fieldd.supervisor.ready", "Spawned fieldd became ready", {
              port: probe.info.port,
              pid: probe.info.pid,
              bootId: probe.info.bootId,
            });
          }
          return makeHandle(ownership, probe);
        }
        // sleep, but wake early on child exit or abort — never sit out the
        // interval while the child is already dead
        await new Promise<void>((resolve) => {
          const t = setTimeout(done, POLL_INTERVAL_MS);
          function done(): void {
            clearTimeout(t);
            signal.removeEventListener("abort", done);
            exitWaiters.delete(done);
            resolve();
          }
          signal.addEventListener("abort", done, { once: true });
          exitWaiters.add(done);
        });
      }
      throw new SupervisorError(
        "readiness-timeout",
        `fieldd did not come up within ${boundMs}ms ` + `(last probe: ${lastFailure})`,
        lastFailure,
      );
    } catch (error) {
      // The attempt is TERMINAL: it must never leak its child into a retry
      // (2026-07-23 review P1 — a timed-out spawn survived, the next attempt's
      // spawnFieldd overwrote `child`, orphaning the first; worse, a surviving
      // half-start could later be probed as "adopted" and become unkillable).
      // A child that never reached readiness is not a daemon the two-plane law
      // protects, so this stop applies under EVERY shutdown policy. fieldd's
      // own SIGTERM path tears down any field-native it started; pre-ready we
      // have no recorded nativePid to escalate on.
      if (exitState.info === null && spawned.exitCode === null) {
        // Windows SIGTERM kills only fieldd, leaving its floor and cells
        // holding the build's executables open. A stop-owned run has no RPC
        // yet. Address just its live, freshly spawned tree, never a pid read
        // from an unverified record, an adopted daemon or a running session.
        if (
          process.platform === "win32" &&
          opts.shutdownPolicy === "stop-owned" &&
          spawned.pid !== undefined &&
          !hasExited(spawned)
        ) {
          const systemRoot = process.env["SystemRoot"] ?? "C:\\Windows";
          const taskkill = win32.join(systemRoot, "System32", "taskkill.exe");
          const args = ["/PID", String(spawned.pid), "/T", "/F"];
          await new Promise<void>((resolve) => {
            execFile(taskkill, args, { windowsHide: true, timeout: 2000 }, () => resolve());
          });
        }
        // Also handles a failed tree stop or a child that exited in the meantime.
        await stopChild(spawned, null);
      }
      if (child === spawned) child = null;
      throw error;
    }
  }

  /** The adopt phase's probe: this build and this user only, and (`replace`) the other build's client kept open.
   * OB custody — with a hand-off it pairs under the shell secret and reads no token, and a stale client is always
   * kept: a fieldd from before custody is replaced whatever the build policy says, and run()'s decision closes any
   * other. Each road NAMES its credential (C2b): the token file is `files`' alone, and nothing falls to it. */
  function adoptProbe(
    probeMs: number,
    signal: AbortSignal,
    handoff: CustodyHandoff | null,
  ): Promise<ProbeResult> {
    if (handoff === null) {
      return tryAdopt(opts.dataRoot, probeMs, signal, opts.expectedBuildId, opts.userId, {
        keepStaleClient: opts.buildMismatch === "replace",
        credential: { kind: "token-file" },
      });
    }
    return tryAdopt(opts.dataRoot, probeMs, signal, opts.expectedBuildId, opts.userId, {
      keepStaleClient: true,
      credential: { kind: "pairing", secret: handoff.shell },
    });
  }

  /** OB custody — this attempt's hand-off, as the provider gave it and held to the contract. What is thrown names
   * no part of it: a schema issue can quote what it refused. */
  function takeHandoff(custody: FielddCustody): CustodyHandoff {
    let given: CustodyHandoff;
    try {
      given = custody.handoff();
    } catch (cause) {
      throw new SupervisorError(
        "spawn-failed",
        "the custody provider gave no hand-off",
        undefined,
        cause,
      );
    }
    if (!CustodyHandoff.safeParse(given).success) {
      throw new SupervisorError(
        "spawn-failed",
        "the custody provider's hand-off is not a hand-off",
      );
    }
    return given;
  }

  /** OB custody (C5) — the hand-off with `expect` raised to what this supervisor has heard: per name, the higher of
   * the provider's own and the stream's. A supervisor that has heard nothing hands the provider's line as it is. */
  function withMarksHeard(handoff: CustodyHandoff): CustodyHandoff {
    if (marksHeard.size === 0) return handoff;
    const expect: Record<string, number> = { ...handoff.expect };
    for (const [name, value] of marksHeard) {
      if (value > (expect[name] ?? -1)) expect[name] = value;
    }
    return { ...handoff, expect };
  }

  /** OB custody (C5) — one frame of fieldd's marks stream: the whole value, of which only a rise is kept. A frame
   * that is no frame is no news, a name off the registry's pattern is no mark, and no more names are kept than the
   * floor itself holds. The provider is told the whole memory when any of it rose; what it does then is its own. */
  function hearMarks(custody: FielddCustody, payload: unknown): void {
    const frame = CustodyMarksFrame.safeParse(payload);
    if (!frame.success) return;
    let rose = false;
    for (const [name, value] of Object.entries(frame.data.marks)) {
      const kept = marksHeard.get(name);
      if (kept === undefined) {
        if (!MARK_NAME.test(name) || marksHeard.size >= CUSTODY.MARKS_MAX) continue;
      } else if (value <= kept) {
        continue;
      }
      marksHeard.set(name, value);
      rose = true;
    }
    if (!rose) return;
    try {
      custody.noted?.(Object.fromEntries(marksHeard));
    } catch {
      // Observation must never control daemon ownership or lifecycle.
    }
  }

  /** OB custody (C5) — open fieldd's marks stream on a handle's client, after any adoption or spawn at `sealed`. The
   * subscription is the client's: it replays with a fresh snapshot at every reconnect and ends when the client
   * closes. A daemon that refuses it is still the daemon the pairing proved; no mark is heard from it. */
  function openMarks(client: FielddClient, custody: FielddCustody): void {
    const hear = (payload: unknown): void => hearMarks(custody, payload);
    void client.subscribe("system.custody.marks.subscribe", {}, hear).then(
      (subscription) => hear(subscription.snapshot),
      () => undefined,
    );
  }

  /** OB custody — hand the child spawned in this call its custody. C6 first: the child is asked about BEFORE anything
   * is written to it. C6c bounds the asking: everything between the spawn and the write is held to
   * `CUSTODY.CHILD_CHECK_BUDGET_MS`, counted from the spawn, and to the attempt's abort. A child that is refused (a
   * verifier that throws refuses), or that no answer came for inside the budget, fails the attempt `child-not-ours`,
   * and the event says which by a code; an answer that comes later is not listened to. run()'s failure path then
   * stops that child: the one this call spawned, by the handle it holds, and it signals nothing else. A child that
   * left while it was asked about is neither refused nor written to. Then ONE line, the hand-off as JSON, and EOF.
   * The line exists only here: never logged, never in an event, never in an error. A stdin that closed under the
   * write is an outcome, never a throw: a child already going, whose exit is what the readiness wait reports.
   * What the asking is worth is not this function's claim: it stops a wrong binary that stays itself. */
  async function handCustody(
    proc: ChildProcess,
    custody: FielddCustody,
    handoff: CustodyHandoff,
    tail: ReturnType<typeof createLogTail>,
    gap: SpawnGap,
  ): Promise<void> {
    const pid = proc.pid;
    const stdin = proc.stdin;
    if (pid === undefined || stdin === null) {
      throw new SupervisorError("spawn-failed", "the spawned fieldd has no stdin to be handed on");
    }
    const verifyChild = custody.verifyChild;
    if (verifyChild !== undefined) {
      const check = await checkChild(() => verifyChild.call(custody, pid), gap);
      // an attempt given up while it asked: nothing is written on a yes that came with or after the abort
      throwIfAborted(gap.signal);
      // A verifier can see ESRCH on Windows before libuv delivers the child's
      // exit. Leave that diagnostic to the readiness wait, including stderr.
      // No handoff is written to an exited or unverified child.
      if (check === "left" || hasExited(proc)) return;
      if (process.platform === "win32" && check === "refused" && !pidExists(pid)) return;
      if (check === "refused" || check === "over-budget") {
        // ONE sentence for both, and it says what is known: the child WAS NOT SHOWN to be ours. "Is not" would be a
        // finding nobody made when the asking ran out of time; `reason` is what tells the two apart
        lifecycle(
          "fieldd.supervisor.child_not_ours",
          "The spawned fieldd was not shown to be this app's own signed code; it is stopped and was handed nothing",
          { pid, reason: check },
        );
        throw new SupervisorError(
          "child-not-ours",
          "the spawned fieldd was not shown to be this app's own signed code; it was handed nothing",
        );
      }
    }
    const line = `${JSON.stringify(handoff)}\n`;
    // On Windows a named pipe's final flush can wait indefinitely for a child
    // that never reads. Bound the write itself, before the ready-line wait.
    const boundMs = opts.readinessDeadlineMs ?? READINESS_DEADLINE_MS;
    throwIfAborted(gap.signal);
    const written = await new Promise<boolean>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(
          new SupervisorError(
            "readiness-timeout",
            `fieldd did not read its custody within ${boundMs}ms`,
          ),
        );
      }, boundMs);
      function cleanup(): void {
        clearTimeout(timer);
        gap.signal.removeEventListener("abort", failed);
        stdin?.off("close", failed);
        stdin?.off("error", failed);
      }
      function failed(): void {
        cleanup();
        resolve(false);
      }
      gap.signal.addEventListener("abort", failed, { once: true });
      stdin.once("error", failed);
      stdin.once("close", failed);
      stdin.end(line, "utf8", (error?: Error | null) => {
        cleanup();
        resolve(!error);
      });
    });
    throwIfAborted(gap.signal);
    if (written) {
      lifecycle("fieldd.supervisor.custody_handed", "Handed the spawned fieldd its custody", {
        pid,
      });
    } else {
      tail.note("[supervisor] the hand-off could not be written: the child's stdin had closed");
    }
  }

  /** OB custody — the record a sealed spawn's handle carries: product.json when it is this boot's (fieldd writes it
   * before its ready line), else what the ready line and the spawn themselves state. Readiness never waited on it. */
  async function recordOfSealedSpawn(
    proc: ChildProcess,
    said: FielddReadySignal,
  ): Promise<ProductInfo> {
    const recorded = await readRecordedProduct(opts.dataRoot);
    if (recorded !== null && recorded.bootId === said.bootId && recorded.port === said.port) {
      return recorded;
    }
    if (proc.pid === undefined) {
      throw new SupervisorError("spawn-failed", "the spawned fieldd has no pid");
    }
    return {
      port: said.port,
      pid: proc.pid,
      bootId: said.bootId,
      contractsVersion: CONTRACTS_VERSION,
      startedAt: Date.now(),
      nativePid: null,
      buildId: opts.expectedBuildId ?? null,
      ...(opts.userId !== undefined ? { userId: opts.userId } : {}),
      custody: "sealed",
    };
  }

  /** Item 212 (RV #30) — a probe-timeout is a listener that took the dial and not the hello inside the budget: a
   * fieldd busy, not gone. It is waited on for an ordinary start's time (`READINESS_DEADLINE_MS`).
   * Each round first asks whether its recorded pid exists — `process.kill(pid, 0)` checks and delivers NO signal, so
   * WP12 D10's "no signal is ever sent to a pid read from a file" holds — then probes again (re-reading product.json),
   * the budget doubling from the first probe's and clipped to the patience left. It returns:
   * - the first result that is not this boot's probe-timeout (an answer, another boot's record, no run files, a
   *   refusal), for run()'s one decision;
   * - at once, the last probe-timeout with `gone`, when the pid no longer exists;
   * - past the patience, the last probe-timeout, which that decision spawns as a NAMED takeover (EL7, the reasoning
   *   of TAKEOVER_FAILURES: a silent same-uid listener can delay the spawn by the bound, never block it).
   * Abort-aware: dispose ends it. */
  async function awaitBusyIncumbent(
    first: ProbeResult,
    recorded: ProductInfo,
    signal: AbortSignal,
    handoff: CustodyHandoff | null,
  ): Promise<BusyWait> {
    const started = Date.now();
    const deadline = started + (opts.readinessDeadlineMs ?? READINESS_DEADLINE_MS);
    lifecycle(
      "fieldd.supervisor.adopt_waiting",
      "A live fieldd took the dial but not the hello; waiting for it within the readiness bound",
      { pid: recorded.pid, bootId: recorded.bootId },
    );
    let last = first;
    let budgetMs = opts.adoptProbeMs ?? ADOPT_PROBE_MS;
    for (;;) {
      throwIfAborted(signal);
      if (!pidExists(recorded.pid)) {
        const waitedMs = Date.now() - started;
        lifecycle(
          "fieldd.supervisor.incumbent_gone",
          "The busy fieldd's recorded pid is gone; the wait ends and the spawn goes ahead",
          { pid: recorded.pid, bootId: recorded.bootId, waitedMs },
        );
        return { probe: last, waitedMs, gone: true };
      }
      const leftMs = deadline - Date.now();
      if (leftMs <= 0) return { probe: last, waitedMs: Date.now() - started, gone: false };
      budgetMs = Math.min(budgetMs * 2, leftMs);
      const probe = await adoptProbe(budgetMs, signal, handoff);
      if (signal.aborted) {
        // an answer that lands with the abort is closed here: an open probe client reconnects forever
        if (probe.ok) probe.client.close();
        else probe.stale?.client.close();
      }
      throwIfAborted(signal);
      if (
        probe.ok ||
        probe.failure !== "probe-timeout" ||
        probe.recorded?.bootId !== recorded.bootId
      ) {
        return { probe, waitedMs: Date.now() - started, gone: false };
      }
      last = probe;
    }
  }

  /** ESP-18 (item 341) — the keys this spawn asks for, over `environment`: only string values under no daemon
   * prefix are kept. A hook that rejects, or has not answered within its time, is said once — its reason and the
   * wait, never a value or an error's words — and the spawn goes on without it: a spawn never fails for this. An
   * abort ends the wait as it ends every other wait in `run`. */
  async function askSpawnEnvironment(signal: AbortSignal): Promise<Record<string, string>> {
    const hook = opts.spawnEnvironment;
    if (hook === undefined) return {};
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const outcome = await Promise.race([
      Promise.resolve()
        .then(hook)
        .then(
          (answer) => ({ kind: "answer" as const, answer }),
          () => ({ kind: "rejected" as const }),
        ),
      new Promise<{ kind: "deadline" }>((resolve) => {
        const ms = opts.spawnEnvironmentMs ?? SPAWN_ENVIRONMENT_MS;
        timer = setTimeout(() => resolve({ kind: "deadline" }), ms);
      }),
      new Promise<{ kind: "aborted" }>((resolve) => {
        onAbort = () => resolve({ kind: "aborted" });
        if (signal.aborted) onAbort();
        else signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]).finally(() => {
      clearTimeout(timer);
      if (onAbort !== undefined) signal.removeEventListener("abort", onAbort);
    });
    switch (outcome.kind) {
      case "answer":
        return keptSpawnKeys(outcome.answer);
      case "aborted":
        throw new SupervisorError("aborted", "supervisor operation aborted");
      default:
        lifecycle(
          "fieldd.supervisor.spawn_environment_unavailable",
          "The spawn's own environment could not be asked; fieldd is spawned without it",
          { why: outcome.kind, ms: Date.now() - started },
        );
        return {};
    }
  }

  /** `sealed` (OB custody): the child gets a piped stdin and `FIELDD_CUSTODY=stdin`, a flag and never a secret;
   * run() hands it its custody next. `onReady` hears the child's ready line, once. */
  function spawnFieldd(
    tail: ReturnType<typeof createLogTail>,
    asked: Readonly<Record<string, string>>,
    sealed: boolean,
    onReady: (said: FielddReadySignal) => void,
  ): ChildProcess {
    const env: Record<string, string | undefined> = {
      ...opts.environment,
      // ESP-18 (item 341) — after the base, before every key of the supervisor's own, which therefore always win
      ...asked,
      FIELDD_DATA_DIR: opts.dataRoot,
      // UA-1 — the supervisor already resolved the attached USER root; the
      // explicit variable tells fieldd's standalone entry to skip its own
      // ensure (a bare run without it treats FIELDD_DATA_DIR as the VibeField
      // root and is its own supervisor).
      FIELDD_USER_ROOT: opts.dataRoot,
      // UA-2 — and WHICH user that root serves; fieldd records it in
      // product.json and asserts it in every hello ack.
      ...(opts.userId !== undefined ? { FIELDD_USER_ID: opts.userId } : {}),
      ...(opts.nativeExecutable ? { FIELDD_NATIVE_BIN: opts.nativeExecutable } : {}),
      ...(opts.allowedOrigins && opts.allowedOrigins.length > 0
        ? { FIELDD_ALLOWED_ORIGINS: opts.allowedOrigins.join(",") }
        : {}),
      ...(opts.controlPort !== undefined ? { FIELDD_CONTROL_PORT: String(opts.controlPort) } : {}),
      ...(opts.dataPort !== undefined ? { FIELDD_DATA_PORT: String(opts.dataPort) } : {}),
      ...(opts.expectedBuildId !== undefined ? { FIELDD_BUILD_ID: opts.expectedBuildId } : {}),
      ...(sealed ? { [CUSTODY.ENV]: CUSTODY.STDIN } : {}),
    };
    let spawned: ChildProcess;
    try {
      spawned = spawn(opts.spawn.command, [...opts.spawn.args], {
        env,
        stdio: [sealed ? "pipe" : "ignore", "pipe", "pipe"],
        // WIN-3 — a spawned fieldd is a background daemon; without this every
        // launch flashes a console window on Windows (EDP §10.2 forbids it).
        // Detach and job breakaway are a separate decision (§4.3), not here.
        windowsHide: true,
      });
    } catch (e) {
      throw new SupervisorError(
        "spawn-failed",
        `could not spawn fieldd: ${String(e)}`,
        undefined,
        e,
      );
    }
    // a child that died before it read must not throw EPIPE at the shell: the hand-off's write reads its own failure
    spawned.stdin?.on("error", () => undefined);
    let readySeen = false;
    const stdoutSink = (line: string) => {
      const signal = readySeen ? null : parseReadySignal(line);
      if (signal) {
        readySeen = true;
        emit({ kind: "readiness", signal });
        onReady(signal);
        return;
      }
      tail.note(`[stdout] ${line}`);
      emit({ kind: "unexpected-stdout", line });
    };
    const stderrSink = (line: string) => {
      tail.note(`[stderr] ${line}`);
      emit({ kind: "stderr", line });
    };
    const out = createLineBuffer(stdoutSink);
    const err = createLineBuffer(stderrSink);
    spawned.stdout?.on("data", (d: Buffer) => out.push(d));
    spawned.stderr?.on("data", (d: Buffer) => err.push(d));
    spawned.on("close", () => {
      out.flush();
      err.flush();
    });
    lifecycle("fieldd.supervisor.spawned", "Spawned fieldd", {
      ...(spawned.pid !== undefined ? { pid: spawned.pid } : {}),
    });
    return spawned;
  }

  function makeHandle(
    ownership: "adopted" | "spawned",
    probe: Extract<ProbeResult, { ok: true }>,
  ): FielddHandle {
    const ownedChild = ownership === "spawned" ? child : null;
    let stopping: Promise<void> | null = null;
    /** item 212 (RV #67) — the child-only ladder a wedge started. It ends no floor, so it is never the handle's stop:
     * a stop-owned stop after it still ends the floor the record names. */
    let wedgeStop: Promise<void> | null = null;
    // item 212 (RV #67) — the link's liveness, by the silence of its replies (liveness.ts), on every handle
    let liveness: FielddLiveness = { kind: "responsive" };
    const livenessListeners = new Set<(liveness: FielddLiveness) => void>();
    let watch: LivenessWatch | null = null;
    /** At the wedge bound, an OWNED fieldd is ended alone by the child-only ladder: `stopChild` with no record has no
     * floor pid to signal and, with no client, asks no verb a stalled loop could not answer (as run()'s failure path
     * uses it). Its exit invalidates this handle, and the shell's recovery starts the next. An ADOPTED fieldd is never
     * signalled (ESR §5.3): it stays said, and a relaunch takes it over (RV #30's named takeover). */
    const endWedged = (silentMs: number): void => {
      if (ownedChild === null || stopping !== null || wedgeStop !== null || disposed) return;
      lifecycle(
        "fieldd.supervisor.wedge_killed",
        "The fieldd this shell spawned stopped answering past the wedge bound; it is ended alone",
        { silentMs, ...(ownedChild.pid !== undefined ? { pid: ownedChild.pid } : {}) },
      );
      watch?.stop();
      wedgeStop = stopChild(ownedChild, null);
    };
    const result: FielddHandle = {
      ownership,
      info: probe.info,
      client: probe.client,
      ...(ownedChild?.pid !== undefined ? { childPid: ownedChild.pid } : {}),
      get liveness(): FielddLiveness {
        return liveness;
      },
      onLiveness(listener: (liveness: FielddLiveness) => void): () => void {
        livenessListeners.add(listener);
        return () => {
          livenessListeners.delete(listener);
        };
      },
      stopOwned(): Promise<void> {
        if (ownership !== "spawned" || !ownedChild) return Promise.resolve(); // never kill adopted
        // item 212 (RV #67): the stop begins, and a stopping fieldd's silence is no wedge
        watch?.stop();
        // after a wedge kill the stop is still stop-owned's whole teardown: the child-only ladder first, then the
        // floor the record names, with no verb (the child, and with it the link, went with that ladder)
        stopping ??=
          wedgeStop === null
            ? stopChild(ownedChild, probe.info, probe.client)
            : wedgeStop.then(() => stopChild(ownedChild, probe.info));
        return stopping;
      },
    };
    // OB custody (C5) — at `sealed`, every handle's client hears fieldd's marks for as long as it lives
    if (opts.custody !== undefined) openMarks(probe.client, opts.custody);
    const livenessOptions = opts.liveness ?? FIELDD_LIVENESS;
    if (livenessOptions !== false) {
      watch = watchLiveness(probe.client, {
        ...livenessOptions,
        onChange: (next) => {
          liveness = next;
          for (const listener of [...livenessListeners]) {
            try {
              listener(next);
            } catch {
              // Observation must never control daemon ownership or lifecycle.
            }
          }
          if (next.kind === "wedged") endWedged(next.silentMs);
        },
      });
    }
    if (ownedChild !== null) {
      const invalidate = (code: number | null, signal: NodeJS.Signals | null): void => {
        // A reconnecting client does not prove that its server process still
        // exists. Positive child exit retires this exact handle so the next
        // ensure() may probe/spawn a fresh boot instead of returning it forever.
        probe.client.close();
        if (stopping === null && wedgeStop === null && !disposed) {
          lifecycle("fieldd.supervisor.owned_child_exited", "Owned fieldd exited after readiness", {
            ...(ownedChild.pid !== undefined ? { pid: ownedChild.pid } : {}),
            code,
            signal,
          });
        }
      };
      if (hasExited(ownedChild)) {
        invalidate(ownedChild.exitCode, ownedChild.signalCode);
      } else {
        ownedChild.once("exit", invalidate);
      }
    }
    return result;
  }

  /** WP12 D10 — the bounded replace path: ask the other build's fieldd to stop over the channel our token already
   * authenticated (`system.shutdown`: it releases its sessions to field-native and removes its run files), wait
   * up to REPLACE_WAIT_MS for its run files to go or change hands, and return — the caller spawns either way. */
  async function replaceStaleBuild(stale: StaleDaemon, signal: AbortSignal): Promise<void> {
    lifecycle(
      "fieldd.supervisor.replacing_build",
      "A fieldd from another build owns this root; asking it to stop before spawning this build's",
      { pid: stale.info.pid, from: stale.info.buildId ?? null, to: opts.expectedBuildId ?? null },
    );
    const asked = await Promise.race([
      stale.client.request("system.shutdown", {}).then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), SHUTDOWN_RPC_WAIT_MS)),
    ]);
    stale.client.close();
    const gone = await awaitDeparture(opts.dataRoot, stale.info.bootId, REPLACE_WAIT_MS, {
      pollMs: REPLACE_POLL_MS,
      signal,
    });
    throwIfAborted(signal);
    if (gone) {
      lifecycle("fieldd.supervisor.replaced_build", "The other build's fieldd stopped", {
        pid: stale.info.pid,
        asked,
      });
    } else {
      lifecycle(
        "fieldd.supervisor.replace_wait_expired",
        "The other build's fieldd did not stop in time; the new fieldd supersedes it at field-native",
        { pid: stale.info.pid, asked },
      );
    }
  }

  /** The floor a stop ends beside its fieldd: product.json's `nativePid` read
   * NOW, before the stop verb (fieldd's stop removes the file). fieldd
   * rewrites it whenever its floor changes — a respawn, a hello stating
   * another pid — so the probe's copy can name a floor that has gone. The
   * record is believed only while it is still this fieldd's (its pid is the
   * child's, its bootId the probe's); otherwise the probe's value stands. */
  async function nativePidAtStop(proc: ChildProcess, probed: ProductInfo): Promise<number | null> {
    const current = await readRecordedProduct(opts.dataRoot);
    if (current !== null && current.pid === proc.pid && current.bootId === probed.bootId) {
      return current.nativePid;
    }
    return probed.nativePid;
  }

  async function stopChild(
    proc: ChildProcess,
    probed: ProductInfo | null,
    client?: FielddClient,
  ): Promise<void> {
    // stop-owned is FULL dev/smoke teardown: the spawned fieldd and the
    // field-native its record names. (In production nothing calls this — the
    // two-plane law keeps daemons alive past the shell.)
    const nativePid = probed === null ? null : await nativePidAtStop(proc, probed);
    lifecycle("fieldd.supervisor.stop_requested", "Requested fieldd shutdown", {
      ...(proc.pid !== undefined ? { pid: proc.pid } : {}),
      nativePid,
    });
    // WIN-D5 — ask before signalling: the stop REQUEST rides the authenticated
    // channel (system.shutdown), because a signal is not a request — on win32
    // SIGTERM is a hard TerminateProcess and fieldd's graceful path (child
    // sweep, run-file cleanup, audit close) never ran. Refusal, timeout, or a
    // dead socket all fall through to the ladder below, which is unchanged.
    if (client && !hasExited(proc)) {
      const asked = await Promise.race([
        client.request("system.shutdown", {}).then(
          () => true,
          () => false,
        ),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), SHUTDOWN_RPC_WAIT_MS)),
      ]);
      if (asked) {
        lifecycle("fieldd.supervisor.shutdown_requested_rpc", "fieldd accepted system.shutdown", {
          ...(proc.pid !== undefined ? { pid: proc.pid } : {}),
        });
      }
    }
    if (!hasExited(proc) && !proc.killed) proc.kill("SIGTERM");
    await new Promise<void>((resolve) => {
      // a child a signal ended keeps a null exitCode: read as live, its stop would wait out the deadline for an exit
      // that already came and force-kill a corpse (item 212, RV #67: the stop after a wedge kill)
      if (hasExited(proc)) return resolve();
      const t = setTimeout(() => {
        proc.kill("SIGKILL");
        lifecycle("fieldd.supervisor.force_killed", "fieldd exceeded its shutdown deadline", {
          ...(proc.pid !== undefined ? { pid: proc.pid } : {}),
        });
        resolve();
      }, opts.stopDeadlineMs ?? STOP_TERM_WAIT_MS);
      proc.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
    if (nativePid !== null) {
      try {
        process.kill(nativePid, "SIGTERM");
      } catch {
        /* already gone */
      }
    }
    lifecycle("fieldd.supervisor.stopped", "Owned fieldd shutdown completed", {
      ...(proc.pid !== undefined ? { pid: proc.pid } : {}),
    });
  }

  /** AL-7 — the leave verb rides the client this supervisor holds, bounded like the stop verb: a pair that cannot
   * answer it inside the budget records the exit unplanned, which is the honest reading. Said on a LIVE connection
   * only: the lease reads that connection's close, and a pair already gone (a quit's consented stop) has none to read,
   * so the dispose never waits out a reconnect for it. */
  async function sayLeave(client: FielddClient, why: ShellLeaveReason): Promise<void> {
    if (client.status !== "ready") return;
    await Promise.race([
      client.request("system.shell.leave", { why }).then(
        () => undefined,
        () => undefined,
      ),
      new Promise<void>((resolve) => setTimeout(resolve, SHUTDOWN_RPC_WAIT_MS)),
    ]);
  }

  async function dispose(options?: { readonly leave?: ShellLeaveReason }): Promise<void> {
    if (disposed) return;
    disposed = true;
    internal.abort();
    // an in-flight attempt runs its own terminal cleanup on abort (stops the
    // child it spawned, bounded); wait for it so handle/child are settled here
    if (inflight) {
      await inflight.then(
        () => undefined,
        () => undefined,
      );
    }
    const h = handle;
    handle = null;
    if (h) {
      // stop BEFORE closing the client: the WIN-D5 stop verb rides that
      // connection. Close afterwards is idempotent on a dead socket.
      if (opts.shutdownPolicy === "stop-owned") await h.stopOwned();
      else if (options?.leave !== undefined) await sayLeave(h.client, options.leave);
      h.client.close();
    } else if (opts.shutdownPolicy === "stop-owned" && child && child.exitCode === null) {
      // ensure() never resolved but we DID spawn — don't leak the child
      // (slice-0 finding 3: failure paths must not orphan daemons)
      await stopChild(child, null);
    }
    child = null;
    lifecycle("fieldd.supervisor.disposed", "fieldd supervisor disposed");
  }

  return { ensure, dispose };
}

/** A child that has exited, by its own code or by a signal (its `exitCode` stays null then). */
function hasExited(proc: ChildProcess): boolean {
  return proc.exitCode !== null || proc.signalCode !== null;
}

function parseReadySignal(line: string): FielddReadySignal | null {
  try {
    const value = JSON.parse(line) as Record<string, unknown>;
    if (
      value["ready"] !== true ||
      !Number.isInteger(value["port"]) ||
      (value["port"] as number) <= 0 ||
      (value["port"] as number) > 65_535 ||
      typeof value["bootId"] !== "string" ||
      value["bootId"].length === 0 ||
      value["bootId"].length > 256 ||
      !/^[A-Za-z0-9_-]+$/.test(value["bootId"])
    ) {
      return null;
    }
    return { ready: true, port: value["port"] as number, bootId: value["bootId"] };
  } catch {
    return null;
  }
}

/** ESP-18 (item 341) — of a `spawnEnvironment` answer, the string values whose keys carry no daemon prefix; anything
 * that is not a plain record keeps nothing. */
function keptSpawnKeys(answer: unknown): Record<string, string> {
  const kept: Record<string, string> = {};
  if (answer === null || typeof answer !== "object") return kept;
  for (const [key, value] of Object.entries(answer)) {
    if (typeof value !== "string") continue;
    if (DAEMON_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
    kept[key] = value;
  }
  return kept;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new SupervisorError("aborted", "supervisor operation aborted");
}

/** OB custody (C6c) — ask about the child spawned in this call, for no longer than what is left of
 * `CUSTODY.CHILD_CHECK_BUDGET_MS` counted from its spawn. Whichever comes FIRST settles it, and nothing after is
 * listened to: the answer (a throw, at once or later, is a refusal), the budget, the child's own exit, the attempt's
 * abort. So a verifier that never answers, or answers late, decides nothing. Never rejects. */
function checkChild(ask: () => Promise<boolean>, gap: SpawnGap): Promise<ChildCheck> {
  return new Promise<ChildCheck>((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    function settle(check: ChildCheck): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      gap.signal.removeEventListener("abort", onAbort);
      gap.exitWaiters.delete(onExit);
      resolve(check);
    }
    function onAbort(): void {
      settle("aborted");
    }
    function onExit(): void {
      // the wakers are woken for more than an exit (a sealed child's ready line): only an exit settles this
      if (gap.exited()) settle("left");
    }
    if (gap.signal.aborted) return settle("aborted");
    if (gap.exited()) return settle("left");
    const leftMs = Math.max(0, CUSTODY.CHILD_CHECK_BUDGET_MS - (Date.now() - gap.spawnedAt));
    timer = setTimeout(() => settle("over-budget"), leftMs);
    gap.signal.addEventListener("abort", onAbort, { once: true });
    gap.exitWaiters.add(onExit);
    // asked in a turn of its own, so a verifier that throws where it stands is a refusal like one that rejects
    const answered = Promise.resolve().then(ask);
    void answered.then(
      (ours) => settle(ours === true ? "ours" : "refused"),
      () => settle("refused"),
    );
  });
}

/** Sleep `ms`, waking early on abort or when something calls a waker in `wakers` (a child's exit, a sealed child's
 * ready line). */
function wakeOrWait(ms: number, signal: AbortSignal, wakers: Set<() => void>): Promise<void> {
  return new Promise<void>((resolve) => {
    const t = setTimeout(done, ms);
    function done(): void {
      clearTimeout(t);
      signal.removeEventListener("abort", done);
      wakers.delete(done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
    wakers.add(done);
  });
}

/** Item 212 (RV #30) — does `pid` name a process? `process.kill(pid, 0)` is the existence check and delivers no
 * signal. ESRCH is gone; EPERM is a process we may not signal, so it lives (and so does anything else the check
 * cannot read). On win32 the check is an OpenProcess. A reused pid only lengthens a bounded wait. */
function pidExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
