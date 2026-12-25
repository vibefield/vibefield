// @vitest-environment happy-dom
/**
 * SA-7 (2026-12-24) — WHICH THREAD CHAT KEEPS as sparks come and go (`ChatView`; DESIGN.md §8 "Chat's list", The thread
 * it shows: Chat opens on the newest spark and keeps it until you choose another). The list is heard as it changes
 * (`compose.sparks.subscribe`), so a spark can be seen as it is born and be gone again, its first session not started: a
 * thread whose spark leaves is let go, and one chosen before the list holds it is waited for. The feed's own rows are
 * sparks-feed-pins.test.ts's, the thread kept over a newer activity chat-view.test.tsx's.
 */

import { AGENT_CATALOG, type SparkId, type SparkSummary } from "@vibefield/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ChatView } from "../src/chat/ChatView";
import {
  chooseSpark,
  resetChooseRequestForTest,
  type SparksPort,
  startSparksFeed,
} from "../src/chat/sparks-feed";
import { NO_RUNS } from "./runs-door-fixture";
import { NO_TRANSCRIPTS } from "./transcript-door-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await import("../src/chat/ThreadConversation");
});

const at = (minute: number): string => `2026-12-24T10:${String(minute).padStart(2, "0")}:00.000Z`;

/** A spark's record as its hatch first writes it, before its session starts. */
function born(name: string, minute: number): SparkSummary {
  return {
    id: `sp-${name.toLowerCase()}`,
    name,
    face: { seed: name.length * 977 },
    agent: AGENT_CATALOG[0].id,
    profiles: ["native"],
    thinksUnder: "native",
    folder: `/f/${name.toLowerCase()}`,
    createdAt: at(minute),
    updatedAt: at(minute),
    turnedAt: null,
  };
}
/** The spark awake, as its next record says it. */
const awake = (spark: SparkSummary): SparkSummary => ({
  ...spark,
  session: { runtimeRunId: `run-${spark.id}`, terminalSessionId: `pty-${spark.id}`, live: true },
});

let root: Root | null = null;
let host: HTMLElement | null = null;
let stop: (() => void) | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  stop?.();
  stop = null;
  resetChooseRequestForTest();
});

/** Chat, the view showing, over a feed whose stream the test speaks for: `hears` is the desktop's sparks, whole. */
async function chat(sparks: SparkSummary[]) {
  let tell: (sparks: readonly SparkSummary[]) => void = () => undefined;
  const elsewhere = async (): Promise<never> => {
    throw new Error("not asked here");
  };
  const door: SparksPort = {
    list: async () => sparks,
    watch: async (onFrame) => {
      onFrame({ revision: 0, rows: [] }, "snapshot");
      return () => undefined;
    },
    watchNeeds: async (onItems) => {
      onItems([]);
      return () => undefined;
    },
    watchSparks: async (onSparks) => {
      tell = onSparks;
      onSparks(sparks);
      return () => undefined;
    },
    onReconnected: () => () => undefined,
    answer: elsewhere,
    open: elsewhere,
    pin: elsewhere,
    say: elsewhere,
    pause: elsewhere,
    terminate: elsewhere,
  };
  stop = startSparksFeed(door);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <ChatView
        active
        surface={null}
        onSurfaceChange={() => undefined}
        port={{ profileSets: async () => [], models: elsewhere }}
        transcripts={NO_TRANSCRIPTS}
        runs={NO_RUNS}
      />,
    ),
  );
  return {
    /** the desktop's sparks, whole; `chosen`: one asked for in the same moment */
    hears: (next: readonly SparkSummary[], chosen?: SparkId) =>
      act(async () => {
        if (chosen !== undefined) chooseSpark(chosen);
        tell(next);
      }),
    chooses: (spark: SparkId) => act(async () => chooseSpark(spark)),
    /** the feed ends, and one over the same sparks starts */
    startsAgain: async () => {
      await act(async () => stop?.());
      expect(host?.querySelector(".vf-chat-thread")).toBeNull();
      await act(async () => {
        stop = startSparksFeed(door);
      });
    },
    thread: () => host?.querySelector(".vf-chat-thread")?.getAttribute("aria-label") ?? null,
    list: () =>
      [...(host?.querySelectorAll<HTMLElement>(".vf-chat-row") ?? [])].map(
        (row) => row.dataset.spark,
      ),
  };
}

describe('the thread Chat keeps (DESIGN.md §8 "Chat\'s list", The thread it shows)', () => {
  it("lets go of a spark that leaves the list, and keeps the next one as it keeps any", async () => {
    const c = await chat([]);
    // a spark being born on another screen, which is gone again: its first session did not start
    await c.hears([born("Lost", 1)]);
    expect(c.thread()).toBe("Lost's thread");
    await c.hears([]);
    expect(c.thread()).toBeNull();
    const vela = awake(born("Vela", 3));
    await c.hears([vela]);
    expect(c.thread()).toBe("Vela's thread");
    // one made after it moves the list, never the thread
    const kiwi = awake(born("Kiwi", 9));
    await c.hears([vela, kiwi]);
    expect(c.list()).toEqual(["sp-kiwi", "sp-vela"]);
    expect(c.thread()).toBe("Vela's thread");
    // nor does the one let go, there again
    await c.hears([vela, kiwi, awake(born("Lost", 10))]);
    expect(c.list()).toEqual(["sp-lost", "sp-kiwi", "sp-vela"]);
    expect(c.thread()).toBe("Vela's thread");
  });

  it("takes the newest of those left when the thread's own spark goes, and keeps that one", async () => {
    const juno = awake(born("Juno", 1));
    const lyra = awake(born("Lyra", 2));
    const vela = awake(born("Vela", 3));
    const c = await chat([juno, lyra, vela]);
    expect(c.thread()).toBe("Vela's thread");
    await c.hears([juno, lyra]);
    expect(c.thread()).toBe("Lyra's thread");
    await c.hears([{ ...juno, updatedAt: at(8) }, lyra]);
    expect(c.list()).toEqual(["sp-juno", "sp-lyra"]);
    expect(c.thread()).toBe("Lyra's thread");
  });

  it("takes the one asked for as the thread's own spark goes, not the newest", async () => {
    const juno = awake(born("Juno", 1));
    const lyra = awake(born("Lyra", 2));
    const c = await chat([juno, lyra, awake(born("Vela", 3))]);
    expect(c.thread()).toBe("Vela's thread");
    await c.hears([juno, lyra], juno.id);
    expect(c.list()).toEqual(["sp-lyra", "sp-juno"]);
    expect(c.thread()).toBe("Juno's thread");
  });

  it("keeps its spark while the feed starts again, which holds no list for a moment", async () => {
    const juno = awake(born("Juno", 1));
    const c = await chat([juno, awake(born("Vela", 3))]);
    await c.chooses(juno.id);
    await c.startsAgain();
    expect(c.list()).toEqual(["sp-vela", "sp-juno"]);
    expect(c.thread()).toBe("Juno's thread");
  });

  it("waits for a spark chosen before the list holds it, as a hatch chooses its own", async () => {
    const vela = awake(born("Vela", 3));
    const c = await chat([vela]);
    await c.chooses("sp-kiwi");
    // a reading without it changes nothing: it has not come yet
    await c.hears([{ ...vela, turnedAt: at(4) }]);
    expect(c.thread()).toBe("Vela's thread");
    await c.hears([{ ...vela, updatedAt: at(9) }, awake(born("Kiwi", 5))]);
    expect(c.list()).toEqual(["sp-vela", "sp-kiwi"]);
    expect(c.thread()).toBe("Kiwi's thread");
  });
});
