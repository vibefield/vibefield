import type { FrameScheduler } from "@vibefield/puppeteer-view-sdk/model";
import { THING_GONE_WORDS } from "../../frame/cards/cards-words";
import {
  type CardThing,
  heldBefore,
  type Standing,
  type ThingSource,
} from "../../frame/cards/things/card-things";
import type { DoorClient } from "./doors";
import { createGodviewMonitorFeed, type GodviewMonitorFeed } from "./model-replica";
import type { ModelBoardPort } from "./remote-door";

// A TERMINAL, AND ANOTHER DESKTOP'S AGENT, AS A CARD'S THINGS (CF, 2026-12-17; DESIGN.md §8 "The hand", a card goes with its
// thing). fieldd's board of every desktop's agents and bare terminals says it, and nothing else in a window whose Godview is
// closed does. It is asked only while something follows such a card, and at a person's pace.
//
// It asks the REMOTE cut, never the window's `model` board: a model board is this connection's screen (`SCREEN_BOARDS`), kept
// while any is open, so one held for a card would leave what Godview last showed marked as seen after Godview closed.
//
// A row's id is the shell's for an agent started in it (M22), and one frame moves the row from the shell to the agent's run:
// so a terminal's card hears that an agent has started, and never a gap between the two. A desktop the board does not call
// live, asleep or not heard from, is unsure, and so is everything on it.

const PACE_MS = 1_000;
const ASK = { projection: "remote", scope: "mesh", minIntervalMs: PACE_MS } as const;

/** fieldd's board for the hand: read, and never a screen. */
export function handBoardOver(client: DoorClient): ModelBoardPort {
  return {
    subscribe: (onFrame, opts) => client.subscribe("agent.subscribe", { ...ASK }, onFrame, opts),
    reportShown: async () => undefined,
  };
}

/** The replica's batches in the task they came in: no frame is asked of a window that draws nothing of this. */
const inThisTask: FrameScheduler = {
  request: (work) => {
    let wanted = true;
    queueMicrotask(() => {
      if (wanted) work();
    });
    return () => {
      wanted = false;
    };
  },
};

type SessionThing = Extract<CardThing, { is: "agent" | "terminal" }>;

export function sessionThings(board: ModelBoardPort): ThingSource {
  let feed: GodviewMonitorFeed | null = null;
  let held = heldBefore();
  let offFeed: () => void = () => undefined;
  const followers = new Set<{ readonly moved: () => void }>();
  const tell = (): void => {
    for (const { moved } of [...followers]) moved();
  };

  const open = (): void => {
    const opened = createGodviewMonitorFeed({ board, scheduler: inThisTask });
    const offs = [opened.subscribe(tell), opened.replica.subscribe(tell)];
    feed = opened;
    held = heldBefore();
    offFeed = () => {
      for (const off of offs) off();
      opened.dispose();
      feed = null;
    };
  };

  const read = (thing: SessionThing): Standing => {
    if (feed === null || feed.state().state !== "live") return "unsure";
    const device = thing.device ?? feed.here();
    if (feed.devices().find((desktop) => desktop.device === device)?.state !== "live")
      return "unsure";
    const rows = feed.heldRows().filter((row) => row.device === device);
    if (thing.is === "agent") {
      const run = rows.find(({ board: on }) => on.runtimeRunId === thing.run);
      if (run !== undefined && !run.row.alive) return { gone: THING_GONE_WORDS.agent };
      return held(`agent ${thing.run}`, run !== undefined, THING_GONE_WORDS.agent);
    }
    const shell = rows.find(({ row }) => row.id === thing.terminal);
    if (shell?.row.kind === "agent") return { gone: THING_GONE_WORDS.agentInTerminal };
    if (shell !== undefined && !shell.row.alive) return { gone: THING_GONE_WORDS.terminal };
    return held(`terminal ${thing.terminal}`, shell !== undefined, THING_GONE_WORDS.terminal);
  };

  return {
    keeps: (thing) =>
      thing.is === "terminal" || (thing.is === "agent" && thing.device !== undefined),
    read: (thing) => (thing.is === "agent" || thing.is === "terminal" ? read(thing) : "unsure"),
    follow: (moved) => {
      const follower = { moved };
      followers.add(follower);
      if (feed === null) open();
      return () => {
        if (followers.delete(follower) && followers.size === 0) offFeed();
      };
    },
  };
}
