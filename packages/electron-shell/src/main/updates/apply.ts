// WP12c (L2b-ii, `build-wp12-updater.md` §10; the PM's rulings 2026-10-15 13:31–13:40Z) — what the apply needs from the
// world, as one port the controller drives and the tests fake, and the words it shows (DESIGN.md §9: sentence case,
// buttons that say what they do, numbers, errors that say what happened and what to do next, no apology).
//
// The order is EDP §11.5's with one law on top: an irreversible step goes after the last refusal, never before it.
// A payload Squirrel has downloaded is applied at the next start whether or not `quitAndInstall` runs
// (`electron.d.ts:2103-2104`), so Squirrel is staged only AFTER the daemons have stopped — the one state where an
// armed install is safe — and from that stop on, the flow always ends in exit and nothing may start a daemon.

import { releaseName, SystemShutdownCensusResult, TerminalListResult } from "@vibefield/contracts";
import type { UpdateQuitPlan } from "../quit-flow";

/** One session the census read: the id is what the person consents to and what fieldd re-checks, byte for byte — a
 * terminal session id for the floor's stop (`terminal.list`), a RUN id for fieldd's own (`system.shutdown.census`,
 * Item 192, RV #6); the title, cwd and agent are only for the person to recognise it. */
export interface CensusSession {
  readonly sessionId: string;
  readonly title?: string;
  readonly cwd?: string;
  /** fieldd's own stop: the agent's label, which the consent lists the run by */
  readonly agent?: string;
}

/** ONE census snapshot (the PM's ruling 13:31Z): the consent box lists it and the daemon's re-check compares its ids,
 * so what the person consented to is exactly what fieldd compares. `known: false` holds the apply (§10 S1). */
export type CensusSnapshot =
  | { readonly known: true; readonly sessions: readonly CensusSession[] }
  | { readonly known: false };

/** `terminal.list`'s answer as ONE census snapshot (`ApplyPort.census`). Anything but a list is `known: false`, and so —
 * IL-D5 (a) (`draft/thinking-inventory-latency.md` §5) — is a list whose observation names a cell older than its bound
 * (`staleCells`, the floor's own or fieldd's when the stream stops reaching it): that cell's rows may miss a session it
 * holds now, so a consent read from them could end one the person was never shown. The apply HOLDS as `census-unknown`
 * until a list is current, as fieldd's own re-check at the stop refuses. A list with no `boundMs` — a fieldd or a floor
 * that cannot say how old its rows are — is read as its rows. */
export function censusOf(answer: unknown): CensusSnapshot {
  const listed = TerminalListResult.safeParse(answer);
  if (!listed.success) return { known: false };
  const { terminals, observation } = listed.data;
  if ((observation?.staleCells?.length ?? 0) > 0) return { known: false };
  return {
    known: true,
    sessions: terminals.map((terminal) => ({
      sessionId: terminal.sessionId,
      ...(terminal.title !== undefined ? { title: terminal.title } : {}),
      ...(terminal.cwd !== undefined ? { cwd: terminal.cwd } : {}),
    })),
  };
}

/** Item 192 (RV #6, gap3-1) — `system.shutdown.census`'s answer as ONE census snapshot of fieldd's OWN stop: each run
 * it ends, by the run id fieldd re-checks at `system.shutdown {agents}`. Anything but a parsed answer is `known: false`
 * — an older fieldd's METHOD_NOT_FOUND, a fieldd still re-attaching (`UNAVAILABLE`), no answer — which holds the apply
 * (§10 S1), never reads as zero. */
export function plainCensusOf(answer: unknown): CensusSnapshot {
  const counted = SystemShutdownCensusResult.safeParse(answer);
  if (!counted.success) return { known: false };
  return {
    known: true,
    sessions: counted.data.runs.map((run) => ({
      sessionId: run.runId,
      ...(run.title !== undefined ? { title: run.title } : {}),
      ...(run.cwd !== undefined ? { cwd: run.cwd } : {}),
      agent: run.agent,
    })),
  };
}

/** Squirrel's staging, after the daemon stop: `staged` (armed — the install is next), `refused` (its `error`: nothing
 * armed), `timeout` (no answer in the bound: it MAY still arm, so the app exits without relaunch). */
export type StageOutcome =
  | { readonly kind: "staged" }
  | { readonly kind: "refused" }
  | { readonly kind: "timeout" };

export type StopOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string; readonly live?: readonly string[] };

/** A native message box's content. */
export interface BoxContent {
  readonly message: string;
  readonly detail: string;
  readonly buttons: readonly string[];
  readonly defaultId: number;
  readonly cancelId: number;
}

export interface ApplyPort {
  /** The exact staged version whose signed platform manifest supports this vault family. */
  verifiedVault?(version: string | null): void;
  /** The apply exists on this platform: macOS's Squirrel (§10 S5). Elsewhere a staged update stays `apply-unbuilt`. */
  readonly wired: boolean;
  /** ONE census of the stop the release needs, bounded (2 s): `native` — the floor's, `terminal.list` read by
   * `censusOf`; otherwise fieldd's own (Item 192, RV #6), `system.shutdown.census` read by `plainCensusOf`, the agent
   * runs a fieldd-only stop ends. Anything but a current answer is `known: false`. */
  census(native: boolean): Promise<CensusSnapshot>;
  /** The consent box (only when the stop ends something): true = "End N sessions and update". */
  confirm(content: BoxContent): Promise<boolean>;
  /** Arm the quit flow's update mode with this plan, then quit; false = a quit is already underway. */
  quitForUpdate(plan: UpdateQuitPlan): boolean;
  /** Hold fieldd (nothing may start it from here), then its consented stop: `system.shutdown {native: {stop, sessions,
   * toVersion}}`. A refusal stops nothing and RELEASES the hold. `native: false` (L3b-i, B3: the release leaves the
   * floor's bytes alone) asks fieldd's own stop, and the floor and its terminal sessions live on; Item 192 (RV #6):
   * `sessions` are then the agent runs the person consented to end (`system.shutdown {agents: {runs}}`), which fieldd
   * re-checks. */
  stopDaemons(sessions: readonly string[], version: string, native: boolean): Promise<StopOutcome>;
  /** Squirrel's staging, bounded. */
  stage(boundMs: number): Promise<StageOutcome>;
  /** `quitAndInstall()`. */
  install(): void;
  /** Tell the person, before the exit, why the app is quitting (auto-closes after `NOTICE_AUTOCLOSE_MS`). */
  notify(content: BoxContent): Promise<void>;
  /** Undo an update quit that aborted before the stop: the window reopens, nothing else changed. */
  restore(): void;
}

export const CENSUS_BOUND_MS = 2_000;
export const SQUIRREL_STAGE_MS = 120_000;
export const NOTICE_AUTOCLOSE_MS = 60_000;
/** The consent box lists at most this many sessions; the rest are counted. */
export const CONSENT_LISTED_MAX = 5;

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** EDP-35's consent, in DESIGN.md §9's voice: the wording IS the consequence. Composed ONCE (L3c-ii): the tray's box
 * joins these words, and the Settings card lays the same words out, so the two cannot say different things. AU-1
 * (LC-2): the version is said by its friendly name (`releaseName`), as the window says it. */
export type ConsentWords = {
  readonly message: string;
  readonly lead: string;
  readonly listed: readonly string[];
  readonly more: number;
  readonly confirm: string;
};

/** A session as the floor's stop's consent lists it: what the person named it, and where it runs. */
const sessionLine = (session: CensusSession): string => {
  const title = session.title?.trim() || "untitled session";
  return session.cwd ? `${title} — ${session.cwd}` : title;
};

/** Item 192 (RV #6) — a run as fieldd's own stop's consent lists it: its agent first, then its title and folder. */
const runLine = (run: CensusSession): string =>
  [run.agent?.trim() || "Agent", run.title?.trim(), run.cwd]
    .filter((part): part is string => part !== undefined && part !== "")
    .join(" — ");

/** Item 192 (RV #6; rv-update-census at its lean, option A's words) — `native` names the stop: the floor's (its
 * terminal sessions end) or fieldd's own (the release keeps the floor, and ends the agent runs whose agents don't
 * re-attach). */
export function consentWords(
  version: string,
  sessions: readonly CensusSession[],
  native = true,
): ConsentWords {
  const n = sessions.length;
  const listed = sessions.slice(0, CONSENT_LISTED_MAX).map(native ? sessionLine : runLine);
  const release = releaseName(version, { start: true });
  return native
    ? {
        message: `Updating ends ${n} ${plural(n, "terminal session", "terminal sessions")}`,
        lead: `${release} replaces the terminal service, which ends:`,
        listed,
        more: n - listed.length,
        confirm: `End ${n} ${plural(n, "session", "sessions")} and update`,
      }
    : {
        message: `Updating ends ${n} ${plural(n, "agent run", "agent runs")}`,
        lead: `${release} restarts the field service, which ends:`,
        listed,
        more: n - listed.length,
        confirm: `End ${n} ${plural(n, "agent run", "agent runs")} and update`,
      };
}

/** EDP-35's consent box: `consentWords`, joined for a native dialog. */
export function consentBox(
  version: string,
  sessions: readonly CensusSession[],
  native = true,
): BoxContent {
  const words = consentWords(version, sessions, native);
  const lines = [
    words.lead,
    ...words.listed,
    ...(words.more > 0 ? [`and ${words.more} more`] : []),
  ];
  return {
    message: words.message,
    detail: lines.join("\n"),
    buttons: ["Cancel", words.confirm],
    defaultId: 0,
    cancelId: 0,
  };
}

/** The two exit-WITHOUT-relaunch branches tell the person before the window goes (the PM's ruling 13:37Z): an app
 * that vanishes with no sentence is what EDP-35 forbids. */
export function quitNotice(reason: "squirrel-timeout" | "install-failed"): BoxContent {
  return {
    message: "VibeField is quitting to finish the update",
    detail:
      reason === "squirrel-timeout"
        ? "Preparing the update took longer than 2 minutes. Open VibeField again: it finishes the update or says why it can't."
        : "The installer didn't take over. Open VibeField again: it finishes the update or says why it can't.",
    buttons: ["Quit"],
    defaultId: 0,
    cancelId: 0,
  };
}

/** AU-5 (AU-D9 A; LC-36) — the quit box's last line when a person's quit will hand `version` to Squirrel as VibeField
 * quits: one declarative sentence, its friendly name first ("The Oct 28 nightly installs as you quit." · "VibeField
 * 0.2.0 installs as you quit."). Said only when main will try (`UpdateController.quitInstallLine`). */
export function quitInstallWords(version: string): string {
  return `${releaseName(version, { start: true })} installs as you quit.`;
}

/** A lever of the signed policy (B1) that refused one version, as the words name it. */
export type LeverWhy =
  | { readonly kind: "killed"; readonly channel: string }
  | { readonly kind: "yanked"; readonly version: string }
  | { readonly kind: "floor-unmet"; readonly version: string; readonly floor: string };

/** A paused channel and an OS floor read the same whether they stopped an install or a download. */
const pausedDetail = (channel: string): string =>
  `Updates on the ${channel} channel are paused by VibeField's publisher. Nothing changed; your current version keeps running.`;
const floorDetail = (version: string, floor: string): string =>
  `${releaseName(version, { start: true })} needs macOS ${floor} or later. Nothing changed; your current version keeps running.`;

/** Why the apply did not start, said before anything is torn down (L3b-i, B1/B2; DESIGN.md §9). The person clicked
 * "Restart to Update"; nothing changed, and the words say what happens next. */
export function policyNotice(
  why: { readonly kind: "unreachable" } | { readonly kind: "unverified" } | LeverWhy,
): BoxContent {
  const detail = (() => {
    switch (why.kind) {
      case "unreachable":
        // the PM's words (2026-10-15 16:03Z)
        return "VibeField checks the update policy before installing and couldn't reach it; try again when online.";
      case "unverified":
        return "VibeField checks the update policy before installing, and the policy it found didn't verify. Nothing changed; it checks again next time.";
      case "killed":
        return pausedDetail(why.channel);
      case "yanked":
        return `${releaseName(why.version, { start: true })} was withdrawn after it downloaded, so it won't install. Nothing changed; the next update replaces it.`;
      case "floor-unmet":
        return floorDetail(why.version, why.floor);
    }
  })();
  return {
    message: "VibeField didn't install the update",
    detail,
    buttons: ["OK"],
    defaultId: 0,
    cancelId: 0,
  };
}

/** AU-1 (AU-G5, AU-G6) — why a person's Download did not start: a lever refused the version before any byte came, so
 * the words say "download", never "install" or "after it downloaded". The message is the one the window says for a
 * download refusal main sends no words for, so the two never differ on it. */
export function downloadNotice(why: LeverWhy): BoxContent {
  const detail =
    why.kind === "killed"
      ? pausedDetail(why.channel)
      : why.kind === "yanked"
        ? `${releaseName(why.version, { start: true })} was withdrawn, so it won't download. Nothing changed; the next update replaces it.`
        : floorDetail(why.version, why.floor);
  return {
    message: "VibeField didn't download the update",
    detail,
    buttons: ["OK"],
    defaultId: 0,
    cancelId: 0,
  };
}

/** L3c-ii — the census could not be read when the person chose to update: VibeField ends no session it cannot name, and
 * says so (before, the tray's click did nothing visible here: an act with no sentence, which EDP-35 forbids). Item 192
 * (RV #6): `native` names the census — the floor's sessions, or the agent runs fieldd's own stop ends. */
export function censusNotice(native = true): BoxContent {
  return {
    message: "VibeField didn't install the update",
    detail: native
      ? "VibeField couldn't read which terminal sessions are running, so it ended none. Nothing changed; try again in a moment."
      : "VibeField couldn't read which agent runs are working, so it ended none. Nothing changed; try again in a moment.",
    buttons: ["OK"],
    defaultId: 0,
    cancelId: 0,
  };
}

/** AU-7 (AU-G8; LC-10) — macOS won't let a bundle that runs read-only (App Translocation, a mounted disk image, an
 * unwritable folder) replace itself: said before anything stops, by the Restart that would lead nowhere and by a
 * person's Download alike, so the one sentence names the way out. */
export function locationNotice(): BoxContent {
  return {
    message: "VibeField can't update itself from here",
    detail:
      "macOS won't let VibeField replace itself where it runs now. Move it to Applications and it updates as usual.",
    buttons: ["OK"],
    defaultId: 0,
    cancelId: 0,
  };
}

/** C2 (L3c-i) — the consent's snapshot went stale before the answer (two minutes, or the update changed): nothing
 * changed, and the next Restart takes a fresh one. Never a silent proceed on an old list. */
export function expiredNotice(): BoxContent {
  return {
    message: "VibeField didn't install the update",
    detail:
      "The list of sessions it would end may have changed while you decided. Nothing changed; choose Restart to Update again.",
    buttons: ["OK"],
    defaultId: 0,
    cancelId: 0,
  };
}

/** The tray's verb for a staged update (the macOS menu convention the tray already uses: Title Case, an ellipsis for
 * a verb that asks). `undefined` sessions = not wired here; `"unknown"` = the census could not be read, which holds
 * the verb for every release. Item 192 (RV #6): a release that leaves the floor alone (`keepsSessions`, L3b-i B3)
 * ends no terminal session, and its count is the agent runs fieldd's own stop ends — `keepsSessions` picks the noun. */
export function stagedTrayLabel(
  sessions: number | "unknown" | undefined,
  keepsSessions = false,
): string {
  if (sessions === undefined || sessions === "unknown") return "Update Downloaded";
  if (sessions === 0) return "Restart to Update";
  return keepsSessions
    ? `Update Ends ${sessions} ${plural(sessions, "Agent Run", "Agent Runs")}…`
    : `Update Ends ${sessions} ${plural(sessions, "Session", "Sessions")}…`;
}
