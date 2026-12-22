/**
 * ST (2026-10-31) — THE DURABLE STOP'S RULE (`agent-stop.ts`), pure: which runs fieldd can read, the one step a Stop
 * takes at its bound, and when a status, or the run's own turn's end (CP-5c), is the Stop heard. The timers, the
 * deliveries and the floor's ladder are agent-runtime's, and their rows run on a real floor in `agent-session.test.ts`.
 */
import type { AgentStopState } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  afterEscalation,
  heardBy,
  letsGo,
  nextStopStep,
  type StopFacts,
  stopReadable,
  TURN_OBSERVING_LEVELS,
} from "../src/agent-stop";

const SENT_AT = "2026-10-31T06:00:00.000Z";
const UNHEARD_AT = "2026-10-31T06:00:06.000Z";
const stop = (overrides: Partial<AgentStopState> = {}): AgentStopState => ({
  sentAt: SENT_AT,
  stage: "sent",
  ...overrides,
});

/** A run at its own turn, its status read and saying so. */
const READABLE_WORKING: StopFacts = {
  readable: true,
  known: true,
  working: true,
  typed: false,
  ownTurn: true,
  turnEnded: false,
};
const READABLE_IDLE: StopFacts = { ...READABLE_WORKING, working: false, ownTurn: false };
const READABLE_UNKNOWN: StopFacts = { ...READABLE_WORKING, known: false, working: false };
const UNREADABLE: StopFacts = { ...READABLE_WORKING, readable: false, ownTurn: false };
/** CP-5c — the run's own turn is over, and an agent it started keeps its status at `working`. */
const OTHERS_WORKING: StopFacts = { ...READABLE_WORKING, ownTurn: false };
/** AR-7 — a run typed in the person's own shell, its status read and saying `working` (item 191). */
const TYPED_WORKING: StopFacts = { ...READABLE_WORKING, typed: true };

describe("ST-D3 — which runs fieldd can read", () => {
  it("reads a run whose turns puppeteer witnesses: structured, native hooks or a native log", () => {
    expect([...TURN_OBSERVING_LEVELS].sort()).toEqual(["native-hooks", "native-log", "structured"]);
    for (const level of TURN_OBSERVING_LEVELS) expect(stopReadable(level)).toBe(true);
  });

  it("reads no other level: a status there is an absence of evidence, not the agent's word", () => {
    for (const level of ["process", "pty", "unknown", "", "Structured"]) {
      expect(stopReadable(level)).toBe(false);
    }
  });
});

describe("ST-D2/D3 — the one step a Stop takes at its bound", () => {
  it("never retries Pause, even while a delayed observation still says working", () => {
    expect(nextStopStep(stop(), READABLE_WORKING, true)).toBe("unheard");
    expect(nextStopStep(stop({ stage: "resent" }), READABLE_WORKING, true)).toBe("unheard");
    expect(nextStopStep(stop(), READABLE_IDLE, true)).toBe("unheard");
    expect(nextStopStep(stop(), READABLE_UNKNOWN, true)).toBe("unheard");
    expect(nextStopStep(stop({ stage: "heard" }), READABLE_WORKING, true)).toBe("none");
    expect(
      nextStopStep(stop({ stage: "resent", unheardAt: UNHEARD_AT }), READABLE_WORKING, true),
    ).toBe("none");
  });
  it("sends a Stop not heard once more, whatever the run's status says", () => {
    for (const facts of [READABLE_WORKING, READABLE_IDLE, UNREADABLE]) {
      expect(nextStopStep(stop(), facts)).toBe("resend");
    }
  });

  it("ends a run still working after the re-send through the floor's ladder, when its status can be read", () => {
    expect(nextStopStep(stop({ stage: "resent" }), READABLE_WORKING)).toBe("terminate");
  });

  it("leaves a run whose status cannot be read to the person after the re-send: never ends it", () => {
    expect(nextStopStep(stop({ stage: "resent" }), UNREADABLE)).toBe("unheard");
    expect(nextStopStep(stop({ stage: "resent" }), { ...UNREADABLE, working: false })).toBe(
      "unheard",
    );
    // a readable run whose status says nothing is not ended either: no word says it still works
    expect(nextStopStep(stop({ stage: "resent" }), READABLE_UNKNOWN)).toBe("unheard");
  });

  it("never ends a run typed in the person's own shell: after the re-send it is left to the person, working or not (item 191, rv-typed-stop Q1 (a))", () => {
    // before item 191 a typed run still `working` after the re-send was ended through the floor's ladder — on its
    // terminal, which is the person's shell
    expect(nextStopStep(stop({ stage: "resent" }), TYPED_WORKING)).toBe("unheard");
    expect(nextStopStep(stop({ stage: "resent" }), { ...READABLE_IDLE, typed: true })).toBe(
      "unheard",
    );
    // the same facts on a run one of our doors started: its own PTY is the ladder's
    expect(nextStopStep(stop({ stage: "resent" }), READABLE_WORKING)).toBe("terminate");
    // the re-send is the run's own stop, typed or not; Pause, and a Stop already done with, are as for any run
    expect(nextStopStep(stop(), TYPED_WORKING)).toBe("resend");
    expect(nextStopStep(stop({ stage: "resent" }), TYPED_WORKING, true)).toBe("unheard");
    expect(nextStopStep(stop({ stage: "resent", unheardAt: UNHEARD_AT }), TYPED_WORKING)).toBe(
      "none",
    );
  });

  it("takes no step for a Stop heard, terminating, already unheard, or in a stage it does not know", () => {
    expect(nextStopStep(stop({ stage: "heard", heardBy: "exit" }), READABLE_WORKING)).toBe("none");
    expect(nextStopStep(stop({ stage: "terminating" }), READABLE_WORKING)).toBe("none");
    expect(nextStopStep(stop({ stage: "resent", unheardAt: UNHEARD_AT }), READABLE_WORKING)).toBe(
      "none",
    );
    expect(nextStopStep(stop({ stage: "paused" }), READABLE_WORKING)).toBe("none");
  });
});

describe("ST — a status is the Stop heard", () => {
  it("hears a readable status that left working, while the Stop is sent or sent again", () => {
    expect(heardBy(stop(), READABLE_IDLE)).toBe("status");
    expect(heardBy(stop({ stage: "resent" }), READABLE_IDLE)).toBe("status");
    expect(heardBy(stop(), READABLE_WORKING)).toBeUndefined();
  });

  it("never hears an unreadable status: only the exit can say", () => {
    expect(heardBy(stop(), { ...UNREADABLE, working: false })).toBeUndefined();
  });

  it("never hears a status that says nothing: `unknown` is no evidence the turn stopped", () => {
    // before the review of 2026-10-31 a readable run whose mirror went missing read as heard at once
    expect(heardBy(stop(), READABLE_UNKNOWN)).toBeUndefined();
    expect(heardBy(stop({ stage: "resent" }), READABLE_UNKNOWN)).toBeUndefined();
  });

  it("hears a run blocked on the person: its status left working, its turn still open", () => {
    expect(heardBy(stop(), { ...READABLE_WORKING, working: false })).toBe("status");
  });

  it("does not take a dying process's status for its word while the ladder ends it", () => {
    expect(heardBy(stop({ stage: "terminating" }), READABLE_IDLE)).toBeUndefined();
    expect(
      heardBy(stop({ stage: "terminating" }), { ...OTHERS_WORKING, turnEnded: true }),
    ).toBeUndefined();
  });

  it("hears the status again once a ladder could not be placed: nothing is ending the run", () => {
    expect(heardBy(stop({ stage: "terminating", unheardAt: UNHEARD_AT }), READABLE_IDLE)).toBe(
      "status",
    );
  });

  it("hears nothing twice", () => {
    expect(heardBy(stop({ stage: "heard", heardBy: "status" }), READABLE_IDLE)).toBeUndefined();
    expect(heardBy(stop({ stage: "heard", heardBy: "turn" }), OTHERS_WORKING)).toBeUndefined();
  });
});

describe("CP-5c — the end of the run's own turn is the Stop heard, whatever its status still says", () => {
  it("hears a turn that ended since the Stop, though the next one is at work already", () => {
    expect(heardBy(stop(), { ...OTHERS_WORKING, turnEnded: true })).toBe("turn");
    expect(heardBy(stop({ stage: "resent" }), { ...READABLE_WORKING, turnEnded: true })).toBe(
      "turn",
    );
    // left to the person, and the turn ended after all
    expect(heardBy(stop({ unheardAt: UNHEARD_AT }), { ...OTHERS_WORKING, turnEnded: true })).toBe(
      "turn",
    );
  });

  it("hears a Stop of a run with no turn of its own at work: there is nothing to stop", () => {
    expect(heardBy(stop(), OTHERS_WORKING)).toBe("turn");
  });

  it("hears nothing from a run whose session has not begun: its first turn may be on its way, and swallow the Stop", () => {
    const unsaid: StopFacts = { ...READABLE_WORKING, ownTurn: undefined };
    expect(heardBy(stop(), unsaid)).toBeUndefined();
    expect(heardBy(stop(), { ...unsaid, known: false, working: false })).toBeUndefined();
    expect(letsGo(stop({ stage: "heard", heardBy: "turn" }), unsaid, true)).toBe(false);
  });

  it("takes no word from an agent whose turns nobody witnesses", () => {
    expect(heardBy(stop(), { ...UNREADABLE, turnEnded: true })).toBeUndefined();
  });

  it("lets a heard Stop go with the run's next turn, and not while another agent keeps its status at working", () => {
    const byTurn = stop({ stage: "heard", heardBy: "turn" });
    expect(letsGo(byTurn, OTHERS_WORKING, true)).toBe(false);
    expect(letsGo(byTurn, READABLE_WORKING, true)).toBe(true);
    // the row had stopped, and is at work again
    expect(letsGo(byTurn, OTHERS_WORKING, false)).toBe(true);
    expect(letsGo(byTurn, READABLE_IDLE, true)).toBe(false);
    // one heard by its status goes as it did: its row is at work again
    expect(letsGo(stop({ stage: "heard", heardBy: "status" }), OTHERS_WORKING, false)).toBe(true);
    // one not heard yet is never let go
    expect(letsGo(stop(), READABLE_WORKING, false)).toBe(false);
  });
});

describe("ST-D2/D3 — what is left once an escalation answered", () => {
  it("gives a re-sent Stop its own bound whatever its delivery answered — refused by the floor, accepted, or a delivery that threw", () => {
    expect(afterEscalation("resent", "answered")).toBe("rearm");
    // before ST's review a throwing re-send left the Stop at `resent` with no timer, forever
    expect(afterEscalation("resent", "threw")).toBe("rearm");
  });

  it("leaves the run to the person when its agent refused the re-send: an agent that answered is never ended for it (CP-5c)", () => {
    expect(afterEscalation("resent", "refused")).toBe("unheard");
  });

  it("waits for the exit of a run whose ladder the floor placed: the exit is the Stop heard", () => {
    expect(afterEscalation("terminating", "placed")).toBe("await-exit");
  });

  it("leaves the Stop to the person when the ladder was not placed or threw: nothing is ending the run", () => {
    // before ST's review either left the Stop at `terminating`, "Ending the run" with nothing ending it
    expect(afterEscalation("terminating", "not-placed")).toBe("unheard");
    expect(afterEscalation("terminating", "threw")).toBe("unheard");
  });
});
