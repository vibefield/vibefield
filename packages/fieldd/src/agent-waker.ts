import { AGENT_WAKE, type AgentSessionOrigin } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { AgentInputQueues } from "./agent-input-queue";

// CP-D4 and CP2-D6 A (`draft/compose-plane/cp2-talk-room.md`, ruled 2026-10-31) — the waker reads the monitor rows
// fieldd already hears, so it is the same for every agent. A run a spark started wakes it by itself (its origin names
// the spark); a run it watches wakes it once it asked (agent_watch). A wake says the run's state, never its words
// (CP-L5: "fieldd wakes them with facts, never with another agent's words"): finished, asking you, failed, ended. The
// spark reads the words itself with agent_read. A wake joins the spark's own input queue like any input, and wakes that
// wait there join into one line (AgentInputQueues.wake). A spark with no live session keeps its wakes until one opens.
// SP-1e4 (S4, 2026-11-19) — a turn the person's Pause ended is said as paused by the user, never as finished.
// Spark QA F10 (2026-11-25) — an ask is told once it STANDS. An agent whose own permission mode approves a tool raises
// the ask and answers it itself within milliseconds (seen with Grok 1.0.92: one small task, "is asking you" told two
// times, nothing ever pending), and each told ask cost the spark a turn. So "asking" waits AGENT_WAKE.ASK_STANDS_MS,
// and is told only if the run still asks then; a run that left the ask meanwhile is read from the state before it,
// so working, a flash of asking, idle is still told as finished.

/** A run's state as the monitor says it, in the four words a wake can carry. */
export type RunState = "working" | "idle" | "asking" | "failed";

/** The monitor row's shape the waker reads (contracts' AgentMonitorMirror). */
export interface MonitorRow {
  readonly status: string;
  readonly blockers: readonly {
    readonly kind: string;
    readonly failure?: unknown;
  }[];
  /** false once the run's process is gone: its row reads idle then, whatever its turn was doing */
  readonly alive?: boolean | undefined;
}

export const stateOf = (row: MonitorRow): RunState =>
  row.status === "blocked" || row.blockers.length > 0
    ? row.blockers.some((b) => b.kind === "failure")
      ? "failed"
      : "asking"
    : row.status === "idle"
      ? "idle"
      : "working";

/** The monitor's idle: the turn has ended and nothing waits on the person (CP-L5). */
export const isIdleRow = (row: MonitorRow | undefined): boolean =>
  row !== undefined && row.status === "idle" && row.blockers.length === 0;

/** CP-5c (2026-12-22) — whether a session hears words now: at its idle, and after a turn of its own that failed in a way
 * it can go on from (the agent's own word, `recoverable`), which nothing but its next turn takes off the row. A failure
 * is never the person's to answer first, as a permission or a question is, and words sent after one waited forever. */
export const hearsWords = (row: MonitorRow | undefined): boolean =>
  isIdleRow(row) ||
  (row !== undefined &&
    row.status === "blocked" &&
    row.blockers.length > 0 &&
    row.blockers.every(
      ({ kind, failure }) =>
        kind === "failure" &&
        (failure as { recoverable?: unknown } | undefined)?.recoverable === true,
    ));

/** CP-4a2b slice 11 (Q11, R35b; D6) — the spark a run's origin says started it (CP-D15): a spark's own `agent_spawn`
 * (`by: "spark"`) alone. A flow's step is the flow's (`by: "flow"`), though its origin names the spark whose run made
 * it (E5), and a spark's own session is yours (`by: "you"`), its spark beside the origin, never in it. So a step's
 * state change never wakes a spark as its spawner; a spark that watches the step is woken as any watcher (T5). Its
 * expression is daemon.ts's spawnerOf's, verbatim: daemon.ts reads it from slice 15, and its own lambda goes then. */
export const sparkOfOrigin = (origin: AgentSessionOrigin | undefined): string | undefined =>
  origin?.by === "spark" ? origin.spark : undefined;

export interface WakerOptions {
  readonly queues: AgentInputQueues;
  /** the spark whose agent_spawn started a run, if one did (CP-D15's origin) */
  spawnerOf(runtimeRunId: string): string | undefined;
  /** a spark's own live session, where its wakes land; none once its end is asked for (CP-5c) */
  sparkSession(spark: string): string | undefined;
  /** how a run is named in a wake: its title, else its agent in its folder, else its agent (daemon's runLabel) */
  label(runtimeRunId: string): string;
  /** SP-1e4 (S4) — the run's current turn was ended by the person's Pause (the runtime's own record, never a mark a
   * door sets): its idle is told as paused by the user. Absent: no turn is told paused. */
  pausedTurn?(runtimeRunId: string): boolean;
  /** CP-5c (2026-12-22) — the run's end was asked for and has not come (the runtime's `ending`). Absent: none is. */
  ending?(runtimeRunId: string): boolean;
  /** how long an ask stands before it is told (absent: AGENT_WAKE.ASK_STANDS_MS; zero: told at once) */
  readonly askStandsMs?: number | undefined;
  readonly logger?: Logger;
}

export class AgentWaker {
  /** run → the sparks that asked to be woken by it */
  readonly #watchers = new Map<string, Set<string>>();
  readonly #state = new Map<string, RunState>();
  /** spark → wakes held while it has no live session */
  readonly #held = new Map<string, string[]>();
  /** run → its ask that has not stood yet (Spark QA F10): the timer that tells it */
  readonly #asking = new Map<string, NodeJS.Timeout>();
  /** the run whose waiting words were dropped last, and the sparks told so: a run's all go at once, at its end */
  #undelivered: { readonly run: string; readonly told: Set<string> } | undefined;
  readonly #logger: Logger;

  constructor(private readonly opts: WakerOptions) {
    this.#logger = opts.logger ?? createNoopLogger();
  }

  watch(spark: string, runtimeRunId: string, on: boolean): void {
    const watchers = this.#watchers.get(runtimeRunId) ?? new Set<string>();
    if (on) watchers.add(spark);
    else watchers.delete(spark);
    if (watchers.size > 0) this.#watchers.set(runtimeRunId, watchers);
    else this.#watchers.delete(runtimeRunId);
  }

  /** A run's monitor row changed: a change of state is a wake for whoever it wakes. An ask is a state once it has
   * stood (Spark QA F10): until then the run is read as it was before it. */
  onMonitor(runtimeRunId: string, row: MonitorRow | undefined): void {
    if (row === undefined) return;
    const next = stateOf(row);
    const stands = this.opts.askStandsMs ?? AGENT_WAKE.ASK_STANDS_MS;
    const prev = this.#state.get(runtimeRunId);
    // a run's first row is a state nobody is told of, an ask as any other
    if (next === "asking" && stands > 0 && prev !== undefined && prev !== "asking") {
      if (this.#asking.has(runtimeRunId)) return;
      const timer = setTimeout(() => {
        this.#asking.delete(runtimeRunId);
        this.#settle(runtimeRunId, "asking");
      }, stands);
      timer.unref?.();
      this.#asking.set(runtimeRunId, timer);
      return;
    }
    this.#unask(runtimeRunId);
    this.#settle(runtimeRunId, next, row.alive !== false);
  }

  #unask(runtimeRunId: string): void {
    const timer = this.#asking.get(runtimeRunId);
    if (timer === undefined) return;
    clearTimeout(timer);
    this.#asking.delete(runtimeRunId);
  }

  /** `lives`, CP-5c (2026-12-22): an idle row of a process that is gone is no turn's end, and its end is told of
   * itself. Nor is any row of a session whose end was asked for, which the floor interrupts first: its state stands. */
  #settle(runtimeRunId: string, next: RunState, lives = true): void {
    if (this.opts.ending?.(runtimeRunId) === true) return;
    const prev = this.#state.get(runtimeRunId);
    this.#state.set(runtimeRunId, next);
    if (prev === undefined || prev === next) return;
    const label = this.opts.label(runtimeRunId);
    const fact =
      next === "idle" && prev === "working" && lives
        ? this.opts.pausedTurn?.(runtimeRunId) === true
          ? `${label} was paused by the user`
          : `${label} finished`
        : next === "asking"
          ? `${label} is asking you`
          : next === "failed"
            ? `${label} failed`
            : undefined;
    if (fact !== undefined) this.#tell(runtimeRunId, fact);
  }

  /** A run ended: its last wake, and it is forgotten. A spark told that its words went with it has heard the end. */
  onEnded(runtimeRunId: string): void {
    this.#unask(runtimeRunId);
    const told = this.#undelivered?.run === runtimeRunId ? this.#undelivered.told : undefined;
    this.#tell(runtimeRunId, `${this.opts.label(runtimeRunId)} ended`, told);
    this.#state.delete(runtimeRunId);
    this.#watchers.delete(runtimeRunId);
  }

  /** A send's receipt was uncertain: its sender is told, and never sent it again (CP2-D2). */
  uncertain(spark: string, runtimeRunId: string): void {
    this.#wake(
      spark,
      `your words to ${this.opts.label(runtimeRunId)} are uncertain: no echo came; read the session to see`,
    );
  }

  /** A send a fieldd restart broke into while it was being sent (item 158, TH-Q32 (a)): its sender is told, and it is
   * never sent again (DESIGN.md §9). Said once the run is known, so it is named by its label, never its id. */
  restarted(spark: string, runtimeRunId: string): void {
    this.#wake(
      spark,
      `VibeField restarted while your words to ${this.opts.label(runtimeRunId)} were being sent, and cannot tell whether they arrived (read the session to see); they will not be sent again`,
    );
  }

  /** CP-5c (2026-12-22) — words a spark sent waited for a session that ended without taking them: their sender is told
   * (DESIGN.md §9), once for that run however many waited, and in place of its end (`onEnded`, asked after it). */
  undelivered(spark: string, runtimeRunId: string): void {
    if (this.#undelivered?.run !== runtimeRunId)
      this.#undelivered = { run: runtimeRunId, told: new Set() };
    const { told } = this.#undelivered;
    if (told.has(spark)) return;
    told.add(spark);
    this.#wake(
      spark,
      `your words to ${this.opts.label(runtimeRunId)} were not delivered: its session ended before it took them`,
    );
  }

  /** CP-4a2b slice 11 (Q9, Q10) — a fact a flow run tells the spark that started it, worded by the runs
   * (flows/words.ts): no watcher, no spawner and no item; it lands in the spark's live session, or is held until one
   * opens (`onSparkLive`). The runs' `waker` port: a wake as any, and the runs check `sparkOf` before it, so a spark
   * that is gone holds none here. */
  flowFact(spark: string, fact: string): void {
    this.#wake(spark, fact);
  }

  /** A row of a spark's own session: the wakes held for the spark land there, if it is the session its wakes land in.
   * One whose end was asked for has rows until it is gone (CP-5c). */
  onSparkLive(spark: string, runtimeRunId: string): void {
    const held = this.#held.get(spark);
    if (held === undefined || this.opts.sparkSession(spark) !== runtimeRunId) return;
    this.#held.delete(spark);
    for (const fact of held) this.opts.queues.wake(runtimeRunId, fact);
  }

  #tell(runtimeRunId: string, fact: string, except?: ReadonlySet<string>): void {
    const sparks = new Set(this.#watchers.get(runtimeRunId) ?? []);
    const spawner = this.opts.spawnerOf(runtimeRunId);
    if (spawner !== undefined) sparks.add(spawner);
    for (const spark of sparks) if (except?.has(spark) !== true) this.#wake(spark, fact);
  }

  #wake(spark: string, fact: string): void {
    const session = this.opts.sparkSession(spark);
    if (session !== undefined) {
      this.opts.queues.wake(session, fact);
      return;
    }
    const held = this.#held.get(spark) ?? [];
    held.push(fact);
    this.#held.set(spark, held);
    this.#logger.info("fieldd.waker.held", "A wake waits for its spark's session", {
      spark,
      held: held.length,
    });
  }
}
