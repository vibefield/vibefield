// @vitest-environment happy-dom
/**
 * SA-9 (2026-12-24) — THE SPARK THAT STARTED A PANE'S AGENT (DESIGN.md §2.7 "On an agent's pane the three are buttons";
 * `godview/pane-spark/`). Its star stands in the views package's band, mounted here whole and never patched, before the
 * badge, and opens that spark's chat. Whose agent it is, the run's own row says, which outlives fieldd's restart; the
 * star's name, face and status are Chat's list's. A press leaves the pane as it was: the terminal keeps its keyboard and
 * the pane is not chosen. Red first: each row says what the star must do.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentFieldRow, SparkSummary } from "@vibefield/contracts";
import { SparkFaceRenderer } from "@vibefield/design-kit/spark-face";
import { PaneFrame, type PaneFrameVerbs } from "@vibefield/puppeteer-views";
import { act, Profiler, type ReactElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  type SparkStageClient,
  SparkStageClientProvider,
} from "../../design-kit/src/spark-face/gpu/stage-client";
import { refreshSparks, type SparksPort, startSparksFeed } from "../src/chat/sparks-feed";
import { PaneHeaderPreview } from "../src/design-system/PaneHeaderPreview";
import {
  publishSparkChatDoor,
  resetSparkChatDoorForTest,
  type SparkChatOpener,
} from "../src/frame/spark-chat-door";
import type { ChromeRun } from "../src/godview/monitor/chrome-facts";
import { paneFrameAgentFacts } from "../src/godview/monitor/pane-frame-facts";
import { HeaderButtons } from "../src/godview/pane-header/HeaderButtons";
import {
  createPaneHeader,
  type PaneHeader,
  PaneHeaderProvider,
} from "../src/godview/pane-header/header-store";
import { PaneSpark } from "../src/godview/pane-spark/PaneSpark";
import {
  headerRun,
  NOW,
  quietPort,
  type RunFacts,
  type ScriptedChrome,
  StillResizeObserver,
  scriptedChrome,
} from "./pane-header-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GODVIEW = join(import.meta.dirname, "../src/godview");
/** A stylesheet as it rules, without its comments. */
const sheet = (path: string): string =>
  readFileSync(join(GODVIEW, path), "utf8").replace(/\/\*.*?\*\//gsu, "");
const PACKAGE_SHEET = "../../node_modules/@vibefield/puppeteer-views/dist/styles/deck-frame.css";
/** Lays `css` on the page for the row that asks. */
const lay = (css: string): void => {
  const style = document.head.appendChild(document.createElement("style"));
  style.textContent = css;
  onTestFinished(() => style.remove());
};

const AT = new Date(NOW).toISOString();
const VELA = "sp-vela0001";
const GONE = "sp-gone0001";

/** Chat's list: Vela alone, or whatever a row leaves in it. */
let listed: SparkSummary[] = [];
const VELA_LISTED: SparkSummary = {
  id: VELA,
  name: "Vela",
  face: { seed: 7 },
  agent: "claude",
  profiles: ["this-mac"],
  thinksUnder: "this-mac",
  folder: "/f/vela",
  createdAt: AT,
  updatedAt: AT,
  session: { runtimeRunId: "run-vela", live: true },
};
/** The session Vela thinks in, as the feed's board has it. */
const velaDoing = (status: "idle" | "working"): AgentFieldRow => ({
  runtimeRunId: "run-vela",
  revision: 1,
  kind: "claude",
  label: "Claude Code",
  tier: "managed",
  device: "this-device",
  status,
  statusSince: AT,
  stateChangedAt: AT,
  createdAt: AT,
  alive: true,
  blockers: [],
  spark: VELA,
});

let revision = 1;
let push: ((payload: unknown, kind: "snapshot" | "delta") => void) | null = null;
const never = (): Promise<never> => Promise.reject(new Error("a star asks fieldd nothing"));
const port: SparksPort = {
  list: async () => listed,
  watch: async (onFrame) => {
    push = onFrame;
    onFrame({ revision, rows: [velaDoing("idle")] }, "snapshot");
    return () => undefined;
  },
  watchNeeds: async (onItems) => {
    onItems([]);
    return () => undefined;
  },
  watchSparks: async () => () => undefined,
  onReconnected: () => () => undefined,
  answer: never,
  say: never,
  pause: never,
  terminate: never,
  open: never,
  pin: never,
};
/** The feed's news of what Vela does. */
const vela = (status: "idle" | "working"): Promise<void> =>
  act(async () => {
    const since = revision;
    revision += 1;
    push?.(
      { since, revision, upserts: [{ ...velaDoing(status), revision }], removed: [] },
      "delta",
    );
  });

/** What the star's face asks of the window's faces, which draw none here: a still, or a canvas to move on. */
let stills: unknown[] = [];
let moving: unknown[] = [];
const READY = { phase: "ready", generation: 0 } as const;
const stage: SparkStageClient = {
  state: () => READY,
  subscribe: () => () => undefined,
  mountFace: (_canvas, face) => {
    moving.push(face);
    return null;
  },
  still: (face) => {
    stills.push(face);
    return new Promise(() => undefined);
  },
  picture: async () => null,
  kept: () => undefined,
};

/** The pane's run: who started it, or whose own session it is. */
const runOf = (
  who: Partial<Pick<ChromeRun, "origin" | "spark" | "terminal">>,
  facts: RunFacts = {},
): ChromeRun => ({ ...headerRun({ status: "working", ...facts }), ...who });
const VELAS = { origin: { by: "spark", spark: VELA } } as const;

const VERBS: PaneFrameVerbs = {
  stop: () => ({ accepted: true }),
  resume: () => undefined,
  zoom: () => undefined,
};
const SESSION = { id: "pty-1", exited: false, cwd: "/Users/me/vibe-field" };

/** How often what stands in the pane has drawn, and how often the pane was chosen. */
let draws = 0;
let choices = 0;
/** ghosttea lays the pane out anew, as it does when a split moves it: the same pane, another element. */
let layAnew: () => void = () => undefined;

/** A pane as ghosttea lays one out, which a pointer-down on it chooses, and beside it the frame that is portalled into
 * it, with the shipping buttons and the star, as the deck's frame slot mounts them. */
function Deck({ run, header }: { run: ChromeRun; header: PaneHeader }): ReactElement {
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const [laid, setLaid] = useState(0);
  layAnew = () => setLaid((times) => times + 1);
  const agent = paneFrameAgentFacts(run);
  return (
    <>
      <div className="vf-deck-framed">
        <div
          key={laid}
          ref={setPane}
          className="ghostty-pane"
          data-pane-id="pane-1"
          onPointerDown={() => {
            choices += 1;
          }}
        >
          <textarea />
        </div>
      </div>
      {pane && (
        <PaneHeaderProvider value={header}>
          <PaneFrame
            pane={pane}
            session={SESSION}
            {...(agent ? { agent } : {})}
            zoomed={false}
            nowMs={NOW}
            verbs={VERBS}
            facts={(model) => (
              <HeaderButtons paneId="pane-1" sessionId={SESSION.id} model={model} nowMs={NOW} />
            )}
          />
          <SparkFaceRenderer renderer="auto">
            <SparkStageClientProvider value={stage}>
              <Profiler
                id="star"
                onRender={() => {
                  draws += 1;
                }}
              >
                <PaneSpark pane={pane} sessionId={SESSION.id} />
              </Profiler>
            </SparkStageClientProvider>
          </SparkFaceRenderer>
        </PaneHeaderProvider>
      )}
    </>
  );
}

let root: Root;
let host: HTMLElement;
let stop: () => void;

beforeEach(async () => {
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
  listed = [VELA_LISTED];
  revision = 1;
  draws = 0;
  choices = 0;
  stills = [];
  moving = [];
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => {
    stop = startSparksFeed(port);
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  stop();
  push = null;
  resetSparkChatDoorForTest();
  vi.unstubAllGlobals();
});

/** The pane of `run`, its terminal's input focused, and the rows it goes on to read. */
function mount(run: ChromeRun): ScriptedChrome {
  const chrome = scriptedChrome(run);
  const header = createPaneHeader(quietPort());
  header.follow(chrome);
  act(() => root.render(<Deck run={run} header={header} />));
  input().focus();
  return chrome;
}
const one = <Found extends HTMLElement = HTMLElement>(selector: string): Found => {
  const found = host.querySelector<Found>(selector);
  if (found === null) throw new Error(`nothing at ${selector}`);
  return found;
};
const input = (): HTMLTextAreaElement => one<HTMLTextAreaElement>("textarea");
const star = (): HTMLButtonElement | null =>
  host.querySelector<HTMLButtonElement>(".vf-pane-spark");
/** The star, where a row has said there is one. */
const wears = (): HTMLButtonElement => one<HTMLButtonElement>(".vf-pane-spark");

describe("the star of the spark that started a pane's agent", () => {
  it("stands in the band, named for its chat: 20, on its disc, a still", async () => {
    mount(runOf(VELAS));
    expect(wears().parentElement).toBe(one(".vf-pane-top"));
    expect(wears().getAttribute("aria-label")).toBe("Vela's chat, Ready");
    expect(wears().title).toBe("Vela's chat");
    expect(stills).toMatchObject([{ seed: 7, status: "ready", size: 20, framed: true }]);
    expect(moving).toEqual([]);
    await vela("working");
    expect(wears().getAttribute("aria-label")).toBe("Vela's chat, Thinking");
  });

  it("is seen before the badge, which stays the last thing in the band", () => {
    lay(sheet("pane-spark/pane-spark.css"));
    mount(runOf(VELAS));
    const order = (element: Element): number => Number(getComputedStyle(element).order) || 0;
    const seen = [...one(".vf-pane-top").children].sort((a, b) => order(a) - order(b));
    expect(seen.slice(-2)).toEqual([wears(), one(".vf-pane-badge")]);
  });

  it("is that spark's own on the pane it thinks in, whoever opened it", () => {
    mount(runOf({ spark: VELA, origin: { by: "you" } }));
    expect(wears().title).toBe("Vela's chat");
  });

  it.each([
    ["an agent you started", { origin: { by: "you" } }],
    ["a run whose row says nothing of who started it", {}],
    ["a flow's step", { origin: { by: "flow", run: "fr-1", call: 2, spark: VELA } }],
    ["a spark Chat's list doesn't hold", { origin: { by: "spark", spark: GONE } }],
    [
      "another desktop's agent",
      { ...VELAS, terminal: { hosted: "remote", runtimeSessionId: SESSION.id } },
    ],
  ] as const)("stands on none for %s", (_, who) => {
    mount(runOf(who));
    expect(star()).toBeNull();
  });

  it("goes when its spark is deleted, when another agent takes the pane, and when the pane is a shell again", async () => {
    const chrome = mount(runOf(VELAS));
    expect(star()).not.toBeNull();

    act(() => chrome.publish(runOf({ origin: { by: "you" } }, { runtimeRunId: "run-2" })));
    expect(star()).toBeNull();
    act(() => chrome.publish(runOf(VELAS)));
    expect(star()).not.toBeNull();

    act(() => chrome.publish());
    expect(star()).toBeNull();
    act(() => chrome.publish(runOf(VELAS)));

    listed = [];
    await act(async () => refreshSparks());
    expect(star()).toBeNull();
  });

  it("goes with its pane, which ghosttea makes another element as a split moves it", () => {
    mount(runOf(VELAS));
    const was = one(".ghostty-pane");
    act(() => layAnew());
    expect(one(".ghostty-pane")).not.toBe(was);
    expect(wears().parentElement).toBe(one(".vf-pane-top"));
  });

  it("opens its spark's chat from where it stands, and leaves the pane as it was", () => {
    const open = vi.fn<SparkChatOpener>();
    publishSparkChatDoor(open);
    mount(runOf(VELAS));
    one(".vf-pane-spark .vf-spark-face").getBoundingClientRect = () => new DOMRect(610, 55, 20, 20);

    const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
    act(() => {
      wears().dispatchEvent(down);
      wears().click();
    });
    expect(open.mock.calls).toEqual([[VELA, { x: 610, y: 55, width: 20, height: 20 }]]);
    // the default a pointer-down has is to take the keyboard
    expect(down.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input());
    expect(choices).toBe(0);
    // and a press on the pane itself does choose it
    act(() => {
      input().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(choices).toBe(1);
  });

  it("draws nothing for a cost that moves, and once for what it wears", async () => {
    const chrome = mount(runOf(VELAS));
    const spent = (): string | null => one('[data-header-card="spend"]').textContent;
    expect(spent()).toContain("~$3.35");
    draws = 0;
    for (const usd of [3.36, 3.41, 3.5]) {
      act(() => chrome.publish(runOf(VELAS, { cost: { usd, coverage: "complete" } })));
    }
    expect(spent()).toContain("~$3.50");
    expect(draws).toBe(0);
    await vela("working");
    expect(draws).toBe(1);
  });
});

describe("its stylesheet", () => {
  const css = sheet("pane-spark/pane-spark.css");
  /** The widths at which `rules` leave `selector` out of a pane. */
  const leavesAt = (rules: string, selector: string): number[] =>
    [...rules.matchAll(/@container \(max-width: (\d+)px\) \{(.*?)\n\}/gsu)]
      .filter(([, , inside = ""]) => inside.includes(`${selector} {\n    display: none;`))
      .map(([, width]) => Number(width));

  it("takes it off a pane under 320, before the time goes at 300", () => {
    const time = leavesAt(
      sheet("pane-header/pane-header.css"),
      '.vf-header-button[data-header-card="spend"]',
    );
    expect(time).toEqual([300]);
    expect(leavesAt(css, ".vf-pane-top > .vf-pane-spark")).toEqual([319]);
  });

  const STAR_SHEET = sheet("../frame/spark-star.css");
  it.each([
    ["before", `${css}\n${STAR_SHEET}`],
    ["after", `${STAR_SHEET}\n${css}`],
  ])(
    "keeps the keyboard's ring whole in the band, which the pane clips at its edge, laid %s the star's own",
    (_order, rules) => {
      const band = /\.vf-pane-top \{([^}]*)\}/u.exec(sheet(PACKAGE_SHEET))?.[1] ?? "";
      const number = (of: RegExp): number => Number(of.exec(band)?.[1]);
      const from = number(/top: (\d+)px/u) + number(/height: (\d+)px/u) / 2 - 20 / 2;
      expect(from).toBe(3);
      host.style.setProperty("--vf-select", "rgb(0 122 255)");
      mount(runOf(VELAS));
      act(() => wears().focus());
      lay(rules);
      const { outlineWidth, outlineOffset } = getComputedStyle(wears());
      expect(outlineWidth).toBe("2px");
      expect(Number.parseFloat(outlineOffset) + Number.parseFloat(outlineWidth)).toBe(from);
    },
  );

  it("has its badge's ring cut from the pane's own ground, and not from the deck's sheet behind the pane", () => {
    lay(`${css}\n${sheet("../frame/spark-star.css")}`);
    host.style.backgroundColor = "rgb(218 217 216)";
    host.style.setProperty("--vf-godview-pane-ground", "rgb(241 240 238 / 0.82)");
    mount(runOf(VELAS));
    expect(stills).toMatchObject([{ cut: [241 / 255, 240 / 255, 238 / 255] }]);
  });
});

it("is mounted once by the deck, in its frame, for this desktop's panes alone", () => {
  const deck = readFileSync(join(GODVIEW, "GodviewDeck.tsx"), "utf8");
  expect(deck.match(/^.*<PaneSpark\b.*$/gmu)?.map((line) => line.trim())).toEqual([
    "{remote === undefined && <PaneSpark pane={props.pane} sessionId={session.id} />}",
  ]);
});

describe("the catalog's plates of it (docs/UI_SYSTEM.md)", () => {
  it("stands it at the widths that decide it and on a spark's own pane, each out of reach", async () => {
    await act(async () => root.render(<PaneHeaderPreview theme="light" />));
    const plates = [...host.querySelectorAll<HTMLElement>("[data-star-plate]")].map((plate) => ({
      id: plate.dataset["starPlate"],
      star: plate.querySelector(".vf-pane-top > .vf-pane-spark")?.getAttribute("aria-label"),
      inert: plate.querySelector(".vf-ds-header-deck")?.hasAttribute("inert"),
    }));
    expect(plates).toEqual([
      { id: "at-520", star: "Vela's chat, Running", inert: true },
      { id: "at-320", star: "Vela's chat, Running", inert: true },
      { id: "at-280", star: "Vela's chat, Running", inert: true },
      { id: "own", star: "Kiwi's chat, Asking you", inert: true },
    ]);
    const wide = (id: string): string =>
      one(`[data-star-plate="${id}"] .vf-ds-header-deck`).style.width;
    expect(["at-520", "at-320", "at-280"].map(wide)).toEqual(["520px", "320px", "280px"]);
    // every other plate's agent is one you started
    expect(host.querySelectorAll("[data-header-plate] .vf-pane-spark")).toHaveLength(0);
  });
});
