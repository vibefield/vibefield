// @vitest-environment happy-dom
/** THE TIME AND COST CARD (DESIGN.md §8 "Time and cost"): what a session used, climbing over the time it was open, and what stood
 * at any moment of it. */
import type { AgentSpendResult, AgentSpendSession } from "@vibefield/contracts";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HeaderWays } from "../src/godview/pane-header/HeaderWay";
import { headerPortOver } from "../src/godview/pane-header/header-port";
import { createPaneHeader } from "../src/godview/pane-header/header-store";
import {
  golden,
  headerRun,
  laidLonger,
  mountPaneHeader,
  NOW,
  quietPort,
  type RunFacts,
  StillResizeObserver,
  scriptedChrome,
  unmountHeaders,
} from "./pane-header-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MINUTE = 60_000;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  unmountHeaders();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms = 0): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
/** The pane golden: open for 7 of its first 10 minutes, closed for half an hour, then open for 5. */
const answer = (more: Partial<AgentSpendSession> = {}): AgentSpendResult => {
  const { sessions, ...rest } = golden("agent-spend.pane") as AgentSpendResult;
  return { ...rest, sessions: sessions.map((session) => ({ ...session, ...more })) };
};
/** What its row says of the same session. */
const ROW: RunFacts = {
  cost: { usd: 0.604262, coverage: "complete" },
  tokens: 139_437,
  ran: { beforeMs: 0, totalMs: 12 * MINUTE },
};

/** The time and cost card of one run, open, with fieldd's answers in the test's hands. */
async function mount(facts: RunFacts = {}, ways: HeaderWays = {}) {
  const row = (more: RunFacts = {}) => headerRun({ ...ROW, ...facts, ...more });
  const chrome = scriptedChrome(row());
  const asked: {
    of: [runtimeRunId: string, stepMs: number];
    answer(result?: AgentSpendResult): Promise<void>;
    fail(): Promise<void>;
  }[] = [];
  const header = createPaneHeader({
    ...quietPort(),
    spend: (...of) =>
      new Promise((says, fails) => {
        asked.push({
          of,
          answer: (result = answer()) => act(async () => says(result)),
          fail: () => act(async () => fails(new Error("no"))),
        });
      }),
  });
  header.follow(chrome);
  const deck = mountPaneHeader(header, row(), { ways });
  act(() => deck.button("spend")?.click());
  await pass();
  const all = (what: string): HTMLElement[] => [
    ...(deck.card()?.querySelectorAll<HTMLElement>(what) ?? []),
  ];
  const text = (what: string) => all(what).map((one) => one.textContent);
  const picture = (): HTMLElement | undefined => all("[role=slider]")[0];
  return {
    ...deck,
    header,
    asked,
    all,
    text,
    picture,
    says: (more: RunFacts) => act(() => chrome.publish(row(more))),
    /** the head's two figures, each with what stands under it */
    head: () => text(".vf-header-head p > *"),
    /** each row's words, its name and count first */
    list: () =>
      all("[data-header-row]").map((one) =>
        [...one.children].map((cell) => cell.textContent).filter(Boolean),
      ),
    named: (name: string) =>
      all("[data-header-row]").find((one) =>
        one.querySelector(".vf-header-name")?.textContent?.startsWith(name),
      ),
    /** the pointer at a share of the picture's width */
    point(share: number, type = "pointermove"): void {
      const at = picture();
      vi.spyOn(at as HTMLElement, "getBoundingClientRect").mockReturnValue(
        new DOMRect(100, 0, 300, 72),
      );
      act(
        () =>
          void at?.dispatchEvent(
            new MouseEvent(type, { bubbles: true, clientX: 100 + share * 300 }),
          ),
      );
    },
    bubble: () => document.querySelector<HTMLElement>("[role=tooltip]"),
  };
}
const press = (at: Element | null | undefined): void => act(() => (at as HTMLElement)?.click());
const over = (at: Element | null | undefined, type = "pointerover"): void =>
  act(() => void at?.dispatchEvent(new MouseEvent(type, { bubbles: true })));
function key(name: string): boolean {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
  act(() => void document.activeElement?.dispatchEvent(event));
  return event.defaultPrevented;
}

/** where the strip is lit, and how far, in percent of it */
const worked = (all: (what: string) => HTMLElement[]) =>
  all(".vf-spend-worked > i").map(({ style }) =>
    ["--left", "--width"].map((of) => Math.round(Number.parseFloat(style.getPropertyValue(of)))),
  );

const NOW_LIST = [
  ["Cache writes", "60k", "$0.48"],
  ["Cache reads", "76k", "$0.03"],
  ["Output", "3.6k", "$0.08"],
  ["Other", "$0.01"],
  ["Subagents1", "26k", "$0.03"],
];

describe("the whole session", () => {
  it("is the header's own two figures, until its steps are read", async () => {
    const { button, asked, head, picture, list, text } = await mount();
    expect(button("spend")?.textContent).toBe("12m·~$0.60");
    // its time so far, in 120 steps
    expect(asked.map((one) => one.of)).toEqual([["run-1", 6_000]]);
    expect(head()).toEqual(["12m", "~$0.60139k tokens, at API prices"]);
    expect(picture()).toBeUndefined();
    expect(list()).toEqual([]);
    expect(text(".vf-header-line")).toEqual([]);
  });

  it("then how long it worked, and what each kind of token came to", async () => {
    const { asked, head, list, all, picture } = await mount();
    await asked[0]?.answer();
    expect(head()).toEqual(["12m3m working", "~$0.60139k tokens, at API prices"]);
    // what it sent anew came to less than a cent
    expect(list()).toEqual(NOW_LIST);
    // one stop for Tab, and the arrows walk the rest
    expect(all("[data-header-row]").map((row) => row.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    expect(picture()?.getAttribute("aria-valuetext")).toBe("Now");
    expect(all("path[data-kind]").map((band) => band.dataset.kind)).toEqual([
      "other",
      "output",
      "cacheRead",
      "cacheWrite",
      "input",
    ]);
  });

  it("where it worked is lit under it, and the time it was closed has no place", async () => {
    const { asked, all } = await mount();
    await asked[0]?.answer();
    // its first three minutes, two of them open for 42 s each; then the fifth of the last five
    expect(worked(all)).toEqual([
      [0, 16],
      [67, 8],
    ]);
  });

  it("where nobody said when it was open, its time is spread evenly over the answer's own window", async () => {
    const { asked, all } = await mount();
    await asked[0]?.answer(answer({ open: undefined }));
    // 12 minutes over 45: three steps at its start, and one 41 minutes in
    expect(worked(all)).toEqual([
      [0, 7],
      [91, 2],
    ]);
  });

  it("a row lights its band of the picture", async () => {
    const { asked, named, all } = await mount();
    await asked[0]?.answer();
    over(named("Output"));
    expect(all("[data-lit]").map((one) => one.dataset.kind ?? one.dataset.piece)).toEqual([
      "output",
      "2",
    ]);
    over(named("Subagents"));
    expect(all("[data-lit]")).toEqual([]);
  });

  it("a row says what its kind is, and the money what kind of figure it is", async () => {
    const { asked, named, all, bubble } = await mount({
      cost: { usd: 0.604262, coverage: "partial" },
    });
    await asked[0]?.answer();
    over(named("Cache reads"));
    await pass(90);
    expect(bubble()?.textContent).toBe("Text read again from the cache");
    expect(all(".vf-spend-figure")[1]?.textContent).toBe("~$0.60+139k tokens, at API prices");
    over(all(".vf-spend-figure")[1]);
    await pass(90);
    expect(bubble()?.textContent).toBe(
      "An estimate at the provider's API price list. A subscription isn't billed for it. Part of it has no price.",
    );
  });

  it("reads again as the cost moves, never sooner than 5 s; what it read stands when that fails", async () => {
    const { asked, says, head, list, text } = await mount();
    await asked[0]?.answer();
    says({ cost: { usd: 0.7, coverage: "complete" }, tokens: 160_000 });
    // the head is the header's own, at once
    expect(head()[1]).toBe("~$0.70160k tokens, at API prices");
    await pass(4_999);
    expect(asked).toHaveLength(1);
    await pass(1);
    expect(asked).toHaveLength(2);
    await asked[1]?.fail();
    expect(list()).toEqual(NOW_LIST);
    expect(text(".vf-header-line")).toEqual([]);
  });

  it("its time goes on with the header's, which reads the clock a few times a minute", async () => {
    const running: RunFacts = { ran: { beforeMs: 0 } };
    const { asked, button, head, render, says } = await mount(running);
    const said = (): (string | undefined)[] => [
      button("spend")?.textContent?.split("·")[0],
      head()[0],
    ];
    expect(asked[0]?.of[1]).toBe(32_500);
    expect(said()).toEqual(["1h 05m", "1h 05m"]);
    // a minute on, a new cost draws the card, and the header hasn't read the clock yet
    await pass(MINUTE + 3_000);
    says({ ...running, cost: { usd: 0.7, coverage: "complete" } });
    expect(head()[1]).toContain("~$0.70");
    expect(said()).toEqual(["1h 05m", "1h 05m"]);
    render(headerRun({ ...ROW, ...running }), { nowMs: Date.now() });
    expect(said()).toEqual(["1h 06m", "1h 06m"]);
  });
});

describe("a session with less to say", () => {
  it("with no price at all is tokens alone, in its head, its picture and its list", async () => {
    const { asked, head, list, all, bubble, point, says, named, text } = await mount({
      cost: undefined,
    });
    const bare = answer();
    const strip = (of: object): object =>
      JSON.parse(
        JSON.stringify(of, (name, value) => (name === "costMicroUsd" ? undefined : value)),
      );
    await asked[0]?.answer({
      ...bare,
      sessions: bare.sessions.map((session) => strip(session) as AgentSpendSession),
    });
    expect(head()).toEqual(["12m3m working", "139ktokens"]);
    expect(list()).toEqual([
      ["Input", "32"],
      ["Cache writes", "60k"],
      ["Cache reads", "76k"],
      ["Output", "3.6k"],
      ["Subagents1", "26k"],
    ]);
    over(all(".vf-spend-figure")[1]);
    await pass(90);
    expect(bubble()).toBeNull();
    // 96,724 of its 139,437 had been used half way
    point(0.5);
    expect(all(".vf-spend-moment")[0]?.style.getPropertyValue("--stands")).toBe("21.8px");
    point(0.5, "pointerout");
    says({ cost: undefined, tokens: 150_000 });
    expect(head()[1]).toBe("150ktokens");
    press(named("Subagents"));
    expect(text(".vf-header-head p")).toEqual(["Subagents26k tokens"]);
  });

  it("a kind with no price beside kinds that have one says its tokens and no dollars", async () => {
    const { asked, list } = await mount({ cost: { usd: 0.57, coverage: "partial" } });
    const bare = answer();
    await asked[0]?.answer({
      ...bare,
      sessions: bare.sessions.map((session) => ({
        ...session,
        steps: session.steps?.map(({ byKind, ...step }) => ({
          ...step,
          ...(byKind?.cacheRead
            ? { byKind: { ...byKind, cacheRead: { tokens: byKind.cacheRead.tokens } } }
            : {}),
        })),
      })),
    });
    expect(list()).toContainEqual(["Cache reads", "76k"]);
  });

  it("under a cent beside a part with no price, a moment says its tokens and never less than a cent", async () => {
    const { asked, head, list, point, picture } = await mount({
      cost: { usd: 0.6, coverage: "partial" },
    });
    await asked[0]?.answer();
    expect(head()[1]).toBe("~$0.60+139k tokens, at API prices");
    // a kind that comes to so little may have a dear part that has no price
    expect(list()[0]).toEqual(["Input", "32"]);
    // a second in: $0.0063 of what has a price
    point(1 / 720);
    expect(head()[1]).toBe("1.1ktokens");
    expect(picture()?.getAttribute("aria-valuetext")).toBe("0m in, 1.1k tokens");
    expect(list()[1]).toEqual(["Cache writes", "543"]);
  });

  it.each([
    ["complete", "<$0.01", ["<$0.01"]],
    ["partial", "608 tokens", []],
  ] as const)(
    "its subagents go by their own prices, not the session's: %s",
    async (coverage, head, dollars) => {
      const { asked, list, point, named, text } = await mount({
        cost: { usd: 0.6, coverage: "partial" },
      });
      const { members = [] } = answer().sessions[0] ?? {};
      await asked[0]?.answer(answer({ members: members.map((one) => ({ ...one, coverage })) }));
      // a second into its first request
      point(43 / 720);
      expect(list().at(-1)).toEqual(["Subagents1", "608", ...dollars]);
      press(named("Subagents"));
      point(43 / 720);
      expect(text(".vf-header-head p")).toEqual([`Subagents${head}`]);
      expect(list()).toEqual([["Explore", "608", ...dollars]]);
    },
  );

  it("while History can't be read is the two figures and one line", async () => {
    const { asked, head, text, picture, all } = await mount();
    await asked[0]?.fail();
    expect(head()).toEqual(["12m", "~$0.60139k tokens, at API prices"]);
    expect(text(".vf-header-line")).toEqual(["History can't be read right now."]);
    expect(picture()).toBeUndefined();
    expect(all(".vf-spend-picture")).toEqual([]);
  });

  it("one History hasn't read is the two figures and one line, until it is read", async () => {
    const { asked, head, text, all, says, list } = await mount({
      cost: { usd: 0.604262, coverage: "partial" },
    });
    const line = () => text(".vf-header-line");
    await asked[0]?.answer({ ...answer(), sessions: [] });
    expect(head()).toEqual(["12m", "~$0.60+139k tokens, at API prices"]);
    expect(line()).toEqual(["History hasn't read this session."]);
    expect(all(".vf-spend-picture, .vf-header-rows")).toEqual([]);
    says({ tokens: 140_000 });
    await pass(5_000);
    await asked[1]?.fail();
    expect(line()).toEqual(["History can't be read right now."]);
    // History has read all of it: its row is whole, and no figure there need have moved
    says({ tokens: 140_000, cost: { usd: 0.604262, coverage: "complete" } });
    await pass(5_000);
    await asked[2]?.answer();
    expect(line()).toEqual([]);
    expect(list()).toEqual(NOW_LIST);
  });

  it("that worked under a minute says so, since that isn't none", async () => {
    const { asked, head } = await mount();
    const [step] = answer().sessions.flatMap(({ steps }) => steps);
    await asked[0]?.answer(answer({ steps: step ? [{ ...step, workedMs: 28_000 }] : [] }));
    expect(head()[0]).toBe("12m<1m working");
  });

  it("with nothing used yet is its time", async () => {
    const { asked, head, list } = await mount({ cost: undefined, tokens: undefined });
    await asked[0]?.answer(answer({ steps: [], members: [] }));
    expect(head()).toEqual(["12m0m working"]);
    expect(list()).toEqual([]);
  });
});

describe("any moment of it", () => {
  it("is read where the pointer is, by the head and the list, and leaving it is now again", async () => {
    const { asked, head, list, point, picture } = await mount();
    await asked[0]?.answer();
    // 42 s in: the end of its first step
    point(42 / 720);
    expect(head()).toEqual(["0m<1m working", "~$0.2645k tokens, at API prices"]);
    expect(list()).toEqual([
      ["Cache writes", "23k", "$0.23"],
      ["Cache reads", "21k", "$0.01"],
      ["Output", "1.0k", "$0.03"],
      ["Other", "$0.00"],
      ["Subagents1", "$0.00"],
    ]);
    expect(picture()?.getAttribute("aria-valuetext")).toBe("0m in, about $0.26");
    point(0.5, "pointerdown");
    expect(head()[0]).toBe("6m2m working");
    point(0.5, "pointerout");
    expect(head()).toEqual(["12m3m working", "~$0.60139k tokens, at API prices"]);
    expect(list()).toEqual(NOW_LIST);
  });

  it("stands on the picture's own line", async () => {
    const { asked, point, all } = await mount();
    await asked[0]?.answer();
    const mark = () => all(".vf-spend-moment")[0]?.style;
    expect(mark()).toBeUndefined();
    point(0.5);
    expect(mark()?.getPropertyValue("--at")).toBe("50%");
    // 62 tall with 4 over it: 0.358897 of 0.604262 had been used
    expect(mark()?.getPropertyValue("--stands")).toBe("27.6px");
    // past either end is that end
    point(-1);
    expect(mark()?.getPropertyValue("--at")).toBe("0%");
    point(2);
    expect(mark()?.getPropertyValue("--at")).toBe("100%");
  });

  it("is walked by the arrows, Home and End, and the card's own keys go on from there", async () => {
    const { asked, picture, all, head } = await mount();
    await asked[0]?.answer();
    const at = () => all(".vf-spend-moment")[0]?.style.getPropertyValue("--at");
    act(() => picture()?.focus());
    expect(key("ArrowLeft")).toBe(true);
    expect(Number.parseFloat(at() ?? "")).toBeCloseTo(100 - 100 / 60);
    key("Home");
    expect(at()).toBe("0%");
    expect(head()).toEqual(["0m0m working", "nothing yet"]);
    expect(picture()?.getAttribute("aria-valuetext")).toBe("0m in, nothing yet");
    key("ArrowLeft");
    expect(at()).toBe("0%");
    key("ArrowRight");
    expect(Number.parseFloat(at() ?? "")).toBeCloseTo(100 / 60);
    key("End");
    expect(at()).toBeUndefined();
    key("ArrowLeft");
    key("ArrowRight");
    expect(at()).toBeUndefined();
    // off the picture it is now again
    key("ArrowLeft");
    key("ArrowDown");
    expect(document.activeElement).toBe(all("[data-header-row]")[0]);
    expect(at()).toBeUndefined();
  });
});

describe("its subagents", () => {
  it("have the same card to themselves, and their name goes back", async () => {
    const { asked, named, text, list, all, point } = await mount();
    await asked[0]?.answer();
    press(named("Subagents"));
    expect(text(".vf-header-head p")).toEqual(["Subagents~$0.03"]);
    expect(list()).toEqual([["Explore", "26k", "$0.03"]]);
    expect(document.activeElement).toBe(all("[data-header-back]")[0]);
    // before its one step, in the second minute
    point(10 / 720);
    expect(text(".vf-header-head p")).toEqual(["Subagentsnothing yet"]);
    expect(list()).toEqual([["Explore", "$0.00"]]);
    point(0, "pointerout");
    press(all("[data-header-back]")[0]);
    expect(list()).toEqual(NOW_LIST);
    expect(document.activeElement).toBe(named("Subagents"));
  });

  it("say which model and how long, and past the dearest the rest are one row", async () => {
    const { asked, named, list, bubble } = await mount();
    const [session] = answer().sessions;
    const [root, explore] = session?.members ?? [];
    if (root === undefined || explore === undefined) throw new Error("the golden has no subagent");
    const { id: _, kind: _kind, model: _model, ...rest } = explore;
    await asked[0]?.answer(answer({ members: [root, explore, { ...rest, others: 7 }] }));
    expect(named("Subagents")?.querySelector("small")?.textContent).toBe("8");
    press(named("Subagents"));
    expect(list().map(([name]) => name)).toEqual(["Explore", "7 more"]);
    over(named("Explore"));
    await pass(90);
    expect(bubble()?.textContent).toBe("claude-haiku-5-5, 48s");
  });

  it("fade at the card's foot where they are longer than its room", async () => {
    const { asked, all, named } = await mount();
    laidLonger("vf-header-rows", 500, 200);
    await asked[0]?.answer();
    const [whole] = all(".vf-header-rows[data-overflow]");
    expect(whole).toBeDefined();
    press(named("Subagents"));
    const [theirs] = all(".vf-header-rows[data-overflow]");
    expect(theirs).toBeDefined();
    expect(theirs).not.toBe(whole);
  });

  it("a session without any has no such row", async () => {
    const { asked, named } = await mount();
    const [root] = answer().sessions[0]?.members ?? [];
    await asked[0]?.answer(answer({ members: root ? [root] : [] }));
    expect(named("Subagents")).toBeUndefined();
  });
});

it("leads to History and to the Spend view", async () => {
  const lent = { history: vi.fn(), settings: vi.fn(), spend: vi.fn() };
  const { all, card, button } = await mount({}, lent);
  expect(all(".vf-header-way").map((way) => way.getAttribute("aria-label"))).toEqual([
    "Open in History",
    "Open in Spend",
  ]);
  press(all(".vf-header-way")[1]);
  expect(lent.spend).toHaveBeenCalledOnce();
  expect(card()).toBeNull();
  press(button("spend"));
  press(all(".vf-header-way")[0]);
  expect(lent.history).toHaveBeenCalledWith(expect.objectContaining({ runtimeRunId: "run-1" }));
});

it("a moved cost draws the open card and no frame", async () => {
  const { frames, says, head } = await mount();
  const drawn = frames();
  says({ cost: { usd: 1.5, coverage: "complete" } });
  expect(head()[1]).toContain("~$1.50");
  expect(frames()).toBe(drawn);
});

it("fieldd is asked for the run's whole life by its id, and an answer this window can't read is a refusal", async () => {
  const request = vi.fn(async () => golden("agent-spend.pane"));
  const port = headerPortOver({ request } as never);
  expect((await port.spend("run-1", 6_000)).sessions).toHaveLength(1);
  expect(request).toHaveBeenCalledWith("agent.spend", {
    runtimeRunId: "run-1",
    sinceMs: 0,
    stepMs: 6_000,
  });
  request.mockResolvedValueOnce({ sessions: "many" });
  await expect(port.spend("run-1", 6_000)).rejects.toThrow();
});
