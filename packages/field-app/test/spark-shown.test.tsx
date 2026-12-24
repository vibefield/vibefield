// @vitest-environment happy-dom
/**
 * SA-2 (2026-12-24) — A SPARK AS A STAR WEARS IT (chat/spark-shown.ts): its name, its seed and its status as Chat's
 * list holds them, read so narrowly that another agent's news draws nothing. The feed makes its whole list anew at
 * every delta of the board, so a reader of the list stands beside each reader here: it says that a delta did arrive.
 */
import type { AgentFieldRow, SparkSummary } from "@vibefield/contracts";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type SparkShown, useSparkShown, useSparksShown } from "../src/chat/spark-shown";
import {
  refreshSparks,
  type SparksPort,
  startSparksFeed,
  useSparksReading,
} from "../src/chat/sparks-feed";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AT = "2026-12-24T05:00:00.000Z";
const VELA = "sp-vela0001";
const KIWI = "sp-kiwi0001";
const GONE = "sp-gone0001";

const sparkOf = (id: string, name: string, seed: number): SparkSummary => ({
  id,
  name,
  face: { seed },
  agent: "claude",
  profiles: ["this-mac"],
  thinksUnder: "this-mac",
  folder: `/f/${name}`,
  createdAt: AT,
  updatedAt: AT,
  session: { runtimeRunId: `run-${id}`, live: true },
});

/** What a run is doing on the board: idle, at work, or asking a question. */
type Doing = "idle" | "working" | "asking";
/** `spark`'s own run, or a session the person started (null). */
const rowOf = (spark: string | null, doing: Doing): AgentFieldRow => ({
  runtimeRunId: spark === null ? "run-person" : `run-${spark}`,
  revision: 1,
  kind: "claude",
  label: "Claude Code",
  tier: "managed",
  device: "dev-1",
  status: doing === "asking" ? "blocked" : doing,
  statusSince: AT,
  stateChangedAt: AT,
  createdAt: AT,
  alive: true,
  blockers: doing === "asking" ? [{ id: "q-1", kind: "question", since: AT }] : [],
  ...(spark === null ? {} : { spark }),
});

let sparks: SparkSummary[] = [];
/** how often the feed asked fieldd for anything */
let asks = 0;
let revision = 0;
let push: ((payload: unknown, kind: "snapshot" | "delta") => void) | null = null;
let stop: (() => void) | null = null;
let root: Root | null = null;
let container: HTMLElement | null = null;

const never = (): Promise<never> => Promise.reject(new Error("a star asks fieldd nothing"));
const port: SparksPort = {
  list: async () => {
    asks += 1;
    return sparks;
  },
  watch: async (onFrame) => {
    asks += 1;
    push = onFrame;
    const rows = [rowOf(VELA, "idle"), rowOf(KIWI, "idle"), rowOf(null, "idle")];
    onFrame({ revision, rows }, "snapshot");
    return () => undefined;
  },
  watchNeeds: async (onItems) => {
    asks += 1;
    onItems([]);
    return () => undefined;
  },
  onReconnected: () => () => undefined,
  answer: never,
  say: never,
  pause: never,
  terminate: never,
  open: never,
  pin: never,
  watchSparks: async () => {
    asks += 1;
    return () => undefined;
  },
};

/** The window's feed, holding Vela and Kiwi, both idle, and a session of the person's. */
const feed = (): Promise<void> =>
  act(async () => {
    stop = startSparksFeed(port);
  });
/** The board's news of one run. */
const news = (row: AgentFieldRow): Promise<void> =>
  act(async () => {
    const since = revision;
    revision += 1;
    push?.({ since, revision, upserts: [{ ...row, revision }], removed: [] }, "delta");
  });

/** Each answer a reader was drawn with, oldest first; `list` counts the draws of a reader of the whole list. */
let drawn: unknown[] = [];
let list = 0;
function One({ spark }: { spark: string | undefined }): null {
  drawn.push(useSparkShown(spark));
  return null;
}
function Several({ sparks: ids }: { sparks: readonly string[] }): null {
  drawn.push(useSparksShown(ids));
  return null;
}
function Listed(): null {
  useSparksReading();
  list += 1;
  return null;
}
const draw = (reader: ReactElement): void => {
  if (root === null) {
    container = document.createElement("div");
    root = createRoot(container);
  }
  act(() =>
    root?.render(
      <>
        {reader}
        <Listed />
      </>,
    ),
  );
};
/** The answers and the list's draws since the last time this was asked. */
const since = (): { readonly answers: unknown[]; readonly list: number } => {
  const answers = { answers: drawn, list };
  drawn = [];
  list = 0;
  return answers;
};

beforeEach(() => {
  sparks = [sparkOf(VELA, "Vela", 7), sparkOf(KIWI, "Kiwi", 212)];
  asks = 0;
  revision = 1;
  drawn = [];
  list = 0;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container = null;
  stop?.();
  stop = null;
  push = null;
});

const VELA_IDLE: SparkShown = {
  spark: VELA,
  name: "Vela",
  seed: 7,
  status: "ready",
  needsYou: false,
};

describe("one spark", () => {
  it("is drawn once for its own news, and not at all for another agent's", async () => {
    await feed();
    draw(<One spark={VELA} />);
    expect(since().answers).toEqual([VELA_IDLE]);

    // the person's session, then another spark: the list is made anew for each, and this star draws nothing
    await news(rowOf(null, "working"));
    expect(since()).toEqual({ answers: [], list: 1 });
    await news(rowOf(KIWI, "asking"));
    expect(since()).toEqual({ answers: [], list: 1 });

    await news(rowOf(VELA, "working"));
    expect(since().answers).toEqual([{ ...VELA_IDLE, status: "thinking" }]);
    await news(rowOf(VELA, "asking"));
    expect(since().answers).toEqual([{ ...VELA_IDLE, status: "asking", needsYou: true }]);
  });

  it("is the same object while nothing it says moved, however often its place is drawn", async () => {
    await feed();
    draw(<One spark={VELA} />);
    draw(<One spark={VELA} />);
    const [first, again] = since().answers;
    expect(first).toEqual(VELA_IDLE);
    expect(again).toBe(first);
  });

  it("wears its new name and its new face once Chat's list has them", async () => {
    await feed();
    draw(<One spark={VELA} />);
    since();
    sparks = [sparkOf(VELA, "Vera", 41), sparkOf(KIWI, "Kiwi", 212)];
    await act(async () => refreshSparks());
    expect(since().answers).toEqual([{ ...VELA_IDLE, name: "Vera", seed: 41 }]);
  });

  it("is null before the list is read, for a spark the list does not hold, and for none", async () => {
    draw(<One spark={VELA} />);
    expect(since().answers).toEqual([null]);
    await feed();
    expect(since().answers).toEqual([VELA_IDLE]);
    draw(<One spark={GONE} />);
    expect(since().answers).toEqual([null]);
    draw(<One spark={undefined} />);
    expect(since().answers).toEqual([null]);
  });
});

describe("several, for the row of pinned sparks", () => {
  it("stand in the order asked, a place for one the list does not hold included", async () => {
    await feed();
    draw(<Several sparks={[KIWI, GONE, VELA]} />);
    const kiwi = { spark: KIWI, name: "Kiwi", seed: 212, status: "ready", needsYou: false };
    expect(since().answers).toEqual([[kiwi, null, VELA_IDLE]]);
    draw(<Several sparks={[VELA, KIWI]} />);
    expect(since().answers).toEqual([[VELA_IDLE, kiwi]]);
  });

  it("are the same array while none of them moved, whatever array they are asked with", async () => {
    await feed();
    draw(<Several sparks={[VELA, KIWI]} />);
    const [first] = since().answers;
    draw(<Several sparks={[VELA, KIWI]} />);
    const [again] = since().answers;
    expect(again).toBe(first);

    await news(rowOf(null, "working"));
    expect(since()).toEqual({ answers: [], list: 1 });

    await news(rowOf(KIWI, "working"));
    const { answers } = since();
    expect(answers).toHaveLength(1);
    expect(answers[0]).not.toBe(first);
    expect(answers[0]).toMatchObject([{ status: "ready" }, { status: "thinking" }]);
  });
});

it("reads the feed the window already runs: a star more asks fieldd nothing", async () => {
  await feed();
  const before = asks;
  expect(before).toBeGreaterThan(0);
  draw(
    <>
      <One spark={VELA} />
      <One spark={KIWI} />
      <Several sparks={[VELA, KIWI, GONE]} />
    </>,
  );
  await news(rowOf(VELA, "working"));
  expect(asks).toBe(before);
});
