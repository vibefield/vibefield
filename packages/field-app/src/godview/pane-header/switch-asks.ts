import type {
  AgentModelChoice,
  AgentSwitchModelChange,
  AgentSwitchModelResult,
} from "@vibefield/contracts";
import { interruptRefusal } from "../../interrupt-refusal";
import type { ChromeRun } from "../monitor/chrome-facts";
import {
  type Ask,
  chosenOf,
  controlOf,
  MODEL,
  offers,
  refusalWords,
  says,
  servingOf,
  standsAt,
  WORN_MS,
} from "./switch-rules";

// WHAT WAS ASKED OF A RUN AND ITS ROW DOESN'T SAY YET (DESIGN.md §8 "Model and effort"). One ask is held for each part of a
// run, and one of them is on its way at a time, the model first: a level is a level of the model that will serve.

/** The soonest a run that said it was at work is asked again, for a row that says it rests. */
const AGAIN_MS = 1_000;

export interface HeldAsk extends Ask {
  /** `waits` is for the turn's end: the agent takes it only between turns */
  readonly state: "queued" | "sending" | "waits" | "sent";
}

const NONE: readonly HeldAsk[] = Object.freeze([]);

/** What came of an ask: the agent has it, will take it when its turn ends, or won't. */
type Outcome = "sent" | "waits" | { readonly refused: string };

function outcomeOf(said: AgentSwitchModelResult): Outcome {
  if (said.status === "sent") return "sent";
  if (said.reason === "working" && said.retryable !== false) return "waits";
  return { refused: refusalWords(said.reason) };
}

/** None where nobody answered. */
function failureOf(cause: unknown): Outcome | undefined {
  const reason = interruptRefusal(cause);
  return reason === undefined ? undefined : { refused: refusalWords(reason) };
}

interface Held {
  asks: readonly HeldAsk[];
  /** one is on its way, even if a later one has taken its place since */
  busy: boolean;
  /** not before this */
  again: number;
  refused?: string | undefined;
}

export interface SwitchAsks {
  /** What is asked of a run, its model first: the same list until that changes. */
  of(runtimeRunId: string): readonly HeldAsk[];
  /** Why the last was refused, in words, until the next ask or `forgive`. */
  refused(runtimeRunId: string): string | undefined;
  ask(runtimeRunId: string, ask: Ask): void;
  forgive(runtimeRunId: string): void;
  /** The rows moved: what they say now is no longer asked, what waited goes, and a run that ended takes its asks along. */
  moved(): void;
}

export function createSwitchAsks({
  send,
  row,
  models,
  tell,
}: {
  send: (runtimeRunId: string, change: AgentSwitchModelChange) => Promise<AgentSwitchModelResult>;
  row: (runtimeRunId: string) => ChromeRun | undefined;
  /** the list the run's agent gave */
  models: (run: ChromeRun) => readonly AgentModelChoice[];
  tell: () => void;
}): SwitchAsks {
  const held = new Map<string, Held>();

  const put = (mine: Held, asks: readonly HeldAsk[]): void => {
    mine.asks = asks.length === 0 ? NONE : asks;
    tell();
  };
  const without = (mine: Held, ask: HeldAsk): void => {
    if (mine.asks.includes(ask))
      put(
        mine,
        mine.asks.filter((one) => one !== ask),
      );
  };
  const turn = (mine: Held, ask: HeldAsk, state: HeldAsk["state"]): HeldAsk => {
    const next = { ...ask, state };
    put(
      mine,
      mine.asks.map((one) => (one === ask ? next : one)),
    );
    return next;
  };
  /** What has not gone yet and the model that will serve doesn't have is asked no more. */
  const prune = (mine: Held, run: ChromeRun): void => {
    const list = models(run);
    const chosen = chosenOf(list, run, mine.asks);
    const keeps = mine.asks.filter(
      (ask) =>
        ask.part === MODEL ||
        ask.state === "sending" ||
        ask.state === "sent" ||
        offers(controlOf(list, chosen, ask.part), ask.value),
    );
    if (keeps.length < mine.asks.length) put(mine, keeps);
  };
  const settle = (mine: Held, run: ChromeRun): void => {
    const left = mine.asks.filter((ask) => ask.state !== "sent" || !says(run, ask, models(run)));
    if (left.length < mine.asks.length) put(mine, left);
  };

  const next = (id: string): void => {
    const mine = held.get(id);
    const run = row(id);
    const ask = mine?.asks.find((one) => one.state !== "sent");
    if (mine === undefined || run === undefined || ask === undefined || mine.busy) return;
    if (ask.state === "waits") {
      if (run.status === "working" || run.status === "blocked" || Date.now() < mine.again) return;
    }
    mine.busy = true;
    const going = turn(mine, ask, "sending");
    void send(id, going.change)
      .then(outcomeOf, failureOf)
      .then((outcome) => {
        mine.busy = false;
        if (outcome === undefined) {
          // nor would anybody answer what waited behind it, and each would take as long to say so
          mine.refused = "VibeField isn't answering.";
          put(
            mine,
            mine.asks.filter((one) => one.state === "sent"),
          );
          return;
        }
        // else a later one has its place, or its run has gone
        if (mine.asks.includes(going)) land(id, mine, going, outcome);
        next(id);
      });
  };
  const land = (id: string, mine: Held, going: HeldAsk, outcome: Outcome): void => {
    const run = row(id);
    if (outcome === "waits") {
      mine.again = Date.now() + AGAIN_MS;
      turn(mine, going, "waits");
      setTimeout(() => {
        // the clock may stand a moment short of it, and nothing else asks again while the row is still
        mine.again = 0;
        next(id);
      }, AGAIN_MS);
    } else if (outcome === "sent") {
      const sent = turn(mine, going, "sent");
      setTimeout(() => without(mine, sent), WORN_MS);
      if (run !== undefined) settle(mine, run);
    } else {
      mine.refused = outcome.refused;
      without(mine, going);
      if (run !== undefined) prune(mine, run);
    }
  };

  return {
    of: (id) => held.get(id)?.asks ?? NONE,
    refused: (id) => held.get(id)?.refused,
    ask(id, ask) {
      const run = row(id);
      if (run === undefined) return;
      const mine = held.get(id) ?? { asks: NONE, busy: false, again: 0 };
      held.set(id, mine);
      mine.refused = undefined;
      const list = models(run);
      const before = mine.asks.find((one) => one.part === ask.part);
      const others = mine.asks.filter((one) => one !== before);
      const stands =
        ask.part === MODEL
          ? servingOf(list, run)?.id
          : standsAt(ask.part, run, list, others)?.value;
      // one that may already be landing is not taken back by saying nothing
      const gone = before?.state === "sending" || before?.state === "sent";
      const asked: HeldAsk[] = gone || stands !== ask.value ? [{ ...ask, state: "queued" }] : [];
      put(mine, ask.part === MODEL ? [...asked, ...others] : [...others, ...asked]);
      prune(mine, run);
      next(id);
    },
    forgive(id) {
      const mine = held.get(id);
      if (mine?.refused === undefined) return;
      mine.refused = undefined;
      tell();
    },
    moved() {
      for (const [id, mine] of held) {
        const run = row(id);
        if (run === undefined || !run.alive) {
          held.delete(id);
          mine.asks = NONE;
          continue;
        }
        settle(mine, run);
        next(id);
      }
    },
  };
}
