// ST (2026-10-31; James's `ds-marks` 05:36:54Z and `ds-marks-corrections` 05:53:50Z; `thinking-ar-durable-stop.md`) —
// A DURABLE STOP. A person's Stop is the run's own stop, delivered (`agent.interrupt`: the floor's interrupt, or the
// agent's declared turn stop), and it stays SENT until fieldd hears the run stop: its PTY exited, or its status left
// `working`. Not heard within `AGENT_STOP.HEARD_WITHIN_MS`, the same stop is sent once more (ST-D2). Still not heard,
// a run whose status fieldd can read is ended through the floor's own terminate ladder, and a run whose status cannot
// be read is left to the person (ST-D3, "Still running · End run"): an unreadable status cannot tell a turn that will
// not stop from one that already has, and ending a healthy agent's process is not what a Stop of its turn means.
// This module is the rule alone, pure; agent-runtime holds the timers, delivers and ends.
// Amended 2026-11-02 (James's Stop/Pause ruling): the pane's Stop uses terminal.terminate. This ladder remains for
// legacy agent.interrupt callers. agent.pause passes keepOpen: one declared cancellation, then an unheard mark,
// never a retry or termination; a second cancellation key can quit an agent whose observation is delayed.
// Amended 2026-11-06 (item 191, RV #2; built at rv-typed-stop Q1's lean (a), which James ruled 11-06): a run typed
// in the person's own shell (AR-7) is never ended by this ladder. Its terminal is the person's shell, which the floor's
// terminate would end, and fieldd ends nothing of a typed run by its own act (AR-7 R2): its Stop not heard after the
// re-send is unheard, left to the person, whatever its status reads. Since 11-02 the ladder's caller is a spark's
// agent_interrupt, whose contract says the session stays.
// Amended 2026-12-22 (CP-5c): a Stop is also heard by the end of the run's OWN turn (`heardBy: "turn"`). The status is
// the whole run's: it reads `working` on after that end while an agent the run started works. A Pause then read "still
// running", and a spark's agent_interrupt ended, after its two bounds, the session it says stays. The end is
// puppeteer's own count (`turnsEnded`: completed or failed, never a child's, each turn once), read BEFORE the stop is
// sent: an agent may end the turn before it answers the stop (Codex, ten times of ten), and an end before the Stop is no
// answer to it. A run with no turn of its own at work has nothing to stop, so a Stop there is heard at once, and one
// its agent refuses then has found the turn over. ST-D2's last step stays for a run that is asked to stop and neither
// ends its turn nor refuses.

import type { AgentStopState } from "@vibefield/contracts";

/** The observation levels at which puppeteer witnesses an agent's turns, so `working` and `idle` are the agent's own
 * word rather than an absence of evidence: puppeteer-runtime 0.3.2's `TURN_OBSERVING_LEVELS` (`dist/agent.js:9`),
 * which it does not export. Named here once, beside the pin; the upstream ask is ST's views-SDK petition. */
export const TURN_OBSERVING_LEVELS: ReadonlySet<string> = new Set([
  "structured",
  "native-hooks",
  "native-log",
]);

/** ST-D3 — fieldd can tell "still working" from "stopped" for this run. */
export function stopReadable(observationLevel: string): boolean {
  return TURN_OBSERVING_LEVELS.has(observationLevel);
}

/** What a run's status says to a Stop: whether it can be read, whether it says anything (`unknown` is no word:
 * the mirror is gone or not yet heard), and whether it reads `working` — and whether the run was typed in the
 * person's own shell (AR-7), whose terminal is never the run's to end. CP-5c: and what its own turns say, which an
 * agent it started does not change: `ownTurn`, whether one is at work (absent while its agent has not said: its session
 * has not begun); `turnEnded`, one ended since the Stop was sent. */
export interface StopFacts {
  readable: boolean;
  known: boolean;
  working: boolean;
  typed: boolean;
  ownTurn: boolean | undefined;
  turnEnded: boolean;
}

/** What a Stop does when its bound passes and nothing has been heard. */
export type StopStep = "resend" | "terminate" | "unheard" | "none";

/** ST-D2/D3 — the one step a Stop takes at its bound. A `sent` Stop is sent once more. A `resent` one on a run that
 * reads `working` is ended through the floor's ladder; one whose status cannot be read, or one typed in the
 * person's shell (item 191), is marked unheard and left to the person. A `terminating` or `heard` Stop, or one
 * already unheard, takes no step. */
export function nextStopStep(stop: AgentStopState, facts: StopFacts, keepOpen = false): StopStep {
  if (stop.stage === "heard" || stop.unheardAt !== undefined) return "none";
  // Observation may lag cancellation. A second key could quit an already-idle CLI.
  if (keepOpen) return "unheard";
  if (stop.stage === "sent") return "resend";
  if (stop.stage === "resent") {
    // item 191 — the ladder's terminate would end the typed run's terminal: the person's shell
    if (facts.typed) return "unheard";
    return facts.readable && facts.working ? "terminate" : "unheard";
  }
  return "none";
}

/** ST — a Stop is heard by the run's status when the status can be read, says something, and no longer says
 * `working` (idle, or blocked on the person). An `unknown` status is no evidence the turn stopped (the review of
 * 2026-10-31). CP-5c — else by its own turns: one has ended since the Stop, or none is at work. Not while the floor's
 * ladder is ending the run: a dying process's word is none of its own, and its exit is the fact. A ladder that could
 * not be placed (`unheardAt`) ends nothing, so what the run says is its word again. */
export function heardBy(stop: AgentStopState, facts: StopFacts): "status" | "turn" | undefined {
  if (stop.stage === "heard" || !facts.readable) return undefined;
  if (stop.stage === "terminating" && stop.unheardAt === undefined) return undefined;
  if (facts.known && !facts.working) return "status";
  return facts.turnEnded || facts.ownTurn === false ? "turn" : undefined;
}

/** ST — a heard Stop is let go by the run's next turn: its row at work again. CP-5c — one heard by its turn's end stands
 * while the row works on for an agent the run started, and goes with the run's own next turn, or with work that begins
 * once the row had stopped. */
export function letsGo(stop: AgentStopState, facts: StopFacts, workedBefore: boolean): boolean {
  if (stop.stage !== "heard" || !facts.working) return false;
  return stop.heardBy !== "turn" || facts.ownTurn === true || !workedBefore;
}

/** How a Stop's escalation answered: a re-send's delivery answered (the floor's word, whichever), or was refused by the
 * agent's own control (CP-5c), the floor's ladder was placed or not, or the act threw. */
export type EscalationOutcome = "answered" | "refused" | "placed" | "not-placed" | "threw";

/** What is left to do once an escalation answered. */
export type AfterEscalation = "rearm" | "unheard" | "await-exit";

/** ST-D2/D3 — a re-sent Stop gets its own bound, whatever its delivery answered, so the next bound decides. CP-5c —
 * but an agent that REFUSED it has answered, and is never ended for it: the Stop is left to the person. A placed ladder
 * ends the run, and its exit is the Stop heard. A ladder not placed, or one that threw, ends nothing, so the Stop is
 * left to the person. */
export function afterEscalation(
  stage: "resent" | "terminating",
  outcome: EscalationOutcome,
): AfterEscalation {
  if (stage === "resent") return outcome === "refused" ? "unheard" : "rearm";
  return outcome === "placed" ? "await-exit" : "unheard";
}
