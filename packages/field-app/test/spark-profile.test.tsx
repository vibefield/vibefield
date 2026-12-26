// @vitest-environment happy-dom
/**
 * SA-14 — a spark's profile under its name (DESIGN.md §8 "Chat's thread", "Its profile"; §9 "Its profile"): the name in a
 * head is a button, and a press hangs the card that says the agent the spark thinks with and, while it is awake, the
 * model its session runs on. `SparkName` is mounted alone here, as any head mounts it, and in Chat's own panel. What it
 * looks like is the catalog's to show (`SparkProfilePreview`).
 * *Every row but the last two runs with no window around it, as the catalog does; those stand a window's host, whose view
 * moves.*
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keyboardClaimOf } from "@vibecook/ice/dom";
import {
  AGENT_CATALOG,
  type AgentFieldRow,
  type FrameView,
  type FrameViewState,
  type SparkSummary,
} from "@vibefield/contracts";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ChatPanelView } from "../src/chat/ChatPanelView";
import { SparkName } from "../src/chat/SparkName";
import { type SparkEntry, sparkEntriesOf } from "../src/chat/spark-status";
import * as viewState from "../src/frame/view-state";
import { type FieldHost, peekHost, setHost } from "../src/host";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AT = "2026-12-24T09:00:00.000Z";
const AGENT = AGENT_CATALOG[0];
const MODEL = { id: "opus-5-5", displayName: "Opus 5.5" };

function spark(name: string, over: Partial<SparkSummary> = {}): SparkSummary {
  return {
    id: `sp-${name.toLowerCase()}0001`,
    name,
    face: { seed: name.length * 977 },
    agent: AGENT.id,
    profiles: ["this-mac"],
    thinksUnder: "this-mac",
    folder: `/f/${name}`,
    createdAt: AT,
    updatedAt: AT,
    session: { runtimeRunId: `run-${name}`, live: true },
    ...over,
  };
}

/** The board's row of a spark's own run. */
function run(name: string, over: Partial<AgentFieldRow> = {}): AgentFieldRow {
  return {
    runtimeRunId: `run-${name}`,
    spark: `sp-${name.toLowerCase()}0001`,
    revision: 1,
    kind: AGENT.id,
    label: AGENT.label,
    tier: "managed",
    device: "dev-1",
    status: "idle",
    statusSince: AT,
    stateChangedAt: AT,
    createdAt: AT,
    alive: true,
    blockers: [],
    ...over,
  };
}

/** A spark as Chat reads it: its record, and the board's rows. */
function entryOf(record: SparkSummary, rows: readonly AgentFieldRow[] = []): SparkEntry {
  const [entry] = sparkEntriesOf([record], rows);
  if (entry === undefined) throw new Error("no spark");
  return entry;
}

const VELA = entryOf(spark("Vela"), [run("Vela", { model: MODEL })]);
const KIWI = entryOf(spark("Kiwi"), [run("Kiwi", { model: MODEL })]);

let root: Root | null = null;
let host: HTMLElement | null = null;
let sheets: HTMLStyleElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  sheets?.remove();
  root = null;
  host = null;
  sheets = null;
  vi.restoreAllMocks();
});

function draw(element: ReactElement): void {
  if (root === null) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => root?.render(element));
}

/** The product's own sheets, in the document, so a box computes as it does in the window. Nothing is laid out here: what
 * a row reads is the box's own terms, and the pixels are the catalog's to show. */
function dress(): void {
  const chat = join(dirname(fileURLToPath(import.meta.url)), "../src/chat");
  sheets = document.createElement("style");
  sheets.textContent = ["chat.css", "spark-profile.css"]
    .map((sheet) => readFileSync(join(chat, sheet), "utf8"))
    .join("\n");
  document.head.append(sheets);
}

const name = (): HTMLButtonElement => {
  const button = host?.querySelector(".vf-chat-thread-name")?.closest("button") ?? null;
  if (button === null) throw new Error("the name is no button");
  return button;
};
const card = (): HTMLElement | null => host?.querySelector<HTMLElement>('[role="dialog"]') ?? null;
const press = (): void => act(() => name().click());

/** What an element says to a reader: its texts, a hidden picture's left out. */
function said(element: Element | null): string {
  const texts = (node: Node): string[] =>
    node instanceof Element && node.getAttribute("aria-hidden") === "true"
      ? []
      : node.nodeType === Node.TEXT_NODE
        ? [node.textContent ?? ""]
        : [...node.childNodes].flatMap(texts);
  return element === null ? "" : texts(element).join(" ");
}

/** A key pressed where the keyboard stands. */
function key(which: string, over: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: which,
    bubbles: true,
    cancelable: true,
    ...over,
  });
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  return event;
}

const pointAt = (element: Element | null | undefined): void =>
  act(() => {
    element?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  });

describe("the name in a head", () => {
  it("is a button that says what it opens, and takes no focus as it comes", () => {
    draw(<SparkName entry={VELA} />);
    expect(said(name())).toBe("Vela");
    expect(name().title).toBe("Its profile");
    expect(name().getAttribute("aria-haspopup")).toBe("dialog");
    expect(name().getAttribute("aria-expanded")).toBe("false");
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("opens the spark's profile with a press and folds it with the next, the keyboard in the card and back on the name", () => {
    // the catalog's page has no window around it: nothing here needs one
    expect(peekHost()).toBeNull();
    draw(<SparkName entry={VELA} />);
    press();
    expect(card()?.getAttribute("aria-label")).toBe("Vela's profile");
    expect(name().getAttribute("aria-expanded")).toBe("true");
    expect(name().getAttribute("aria-controls")).toBe(card()?.id);
    expect(document.activeElement).toBe(card());
    // the name's own element still says the name alone (the desktop's smoke reads it there)
    expect(host?.querySelector(".vf-chat-thread-name")?.textContent).toBe("Vela");
    press();
    expect(card()).toBeNull();
    expect(name().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(name());
  });

  it("answers Space itself, once for a key held down: the desk's engine takes it from any button that does not", () => {
    draw(<SparkName entry={VELA} />);
    act(() => name().focus());
    expect(key(" ").defaultPrevented).toBe(true);
    expect(card()).not.toBeNull();
    // back on the name, the key still down
    act(() => name().focus());
    expect(key(" ", { repeat: true }).defaultPrevented).toBe(true);
    expect(card()).not.toBeNull();
    key(" ");
    expect(card()).toBeNull();
    // Return is the button's own
    expect(key("Enter").defaultPrevented).toBe(false);
  });

  it("ends in an ellipsis where its head is too narrow, cut along its line alone: a mark above or below the line is part of the name", () => {
    dress();
    // honey, in Thai: its two tones stand above the line, and without them it reads as other words
    draw(<SparkName entry={entryOf(spark("Vela", { name: "น้ำผึ้ง" }))} />);
    const line = name().querySelector(".vf-chat-thread-name");
    if (line === null) throw new Error("the button says no name");
    const style = getComputedStyle(line);
    expect([style.whiteSpace, style.textOverflow]).toEqual(["nowrap", "ellipsis"]);
    expect([style.overflowX, style.overflowY]).toEqual(["clip", "visible"]);
    // and past the line's two ends, where a letter may hang out of its own width (a j's tail), moving nothing
    const past = ["margin-inline", "padding-inline"].map((each) => style.getPropertyValue(each));
    expect(past).toEqual(["-8px", "8px"]);
  });
});

describe("what the profile says", () => {
  const profile = (entry: SparkEntry): string => {
    act(() => root?.unmount());
    host?.remove();
    root = null;
    draw(<SparkName entry={entry} />);
    press();
    return said(card());
  };

  it("the agent by the catalog's label, and under it the model its session runs on, spelled as a crew's card spells one", () => {
    expect(profile(VELA)).toBe(`${AGENT.label} Opus 5.5`);
    expect(profile(entryOf(spark("Vela"), [run("Vela", { model: { id: "opus-5-5" } })]))).toBe(
      `${AGENT.label} opus-5-5`,
    );
    // the agent's own mark stands before the words, and is no word itself
    expect(card()?.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
    // and the words describe the dialog, so the keyboard's arrival reads them
    const words = card()?.getAttribute("aria-describedby") ?? "";
    expect(said(document.getElementById(words))).toBe(`${AGENT.label} opus-5-5`);
  });

  it("the agent alone while there is no live model to say: asleep, its run not heard from yet, or no model named, and never the model its record asks for", () => {
    const asked = { modelSelection: { modelId: MODEL.id } };
    // asleep, its last run still on the board with the model it ran on
    const asleep = spark("Vela", { ...asked, session: { runtimeRunId: "run-Vela", live: false } });
    expect(profile(entryOf(asleep, [run("Vela", { alive: false, model: MODEL })]))).toBe(
      AGENT.label,
    );
    const awake = spark("Vela", asked);
    expect(profile(entryOf(awake))).toBe(AGENT.label);
    expect(profile(entryOf(awake, [run("Vela")]))).toBe(AGENT.label);
  });

  it("an agent this build's catalog doesn't know by its id", () => {
    expect(profile(entryOf(spark("Vela", { agent: "kestrel" })))).toBe("kestrel");
  });
});

describe("what folds it", () => {
  it("Esc, which stops there: a chat around it and the desk behind it hear the next one, and the focus goes back to the name", () => {
    const around = vi.fn();
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    try {
      // a chat that folds on Esc stands around the head, as the one over a view does
      draw(
        <div onKeyDown={around}>
          <SparkName entry={VELA} />
        </div>,
      );
      press();
      expect(key("Escape").defaultPrevented).toBe(true);
      expect(card()).toBeNull();
      expect(document.activeElement).toBe(name());
      expect(around).not.toHaveBeenCalled();
      expect(behind).not.toHaveBeenCalled();
      expect(key("Escape").defaultPrevented).toBe(false);
      expect(around).toHaveBeenCalledOnce();
      expect(behind).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("keydown", behind);
    }
  });

  it("a press outside it, and none inside it", () => {
    draw(
      <div>
        <SparkName entry={VELA} />
        <p>What else the head holds</p>
      </div>,
    );
    press();
    pointAt(card()?.firstElementChild);
    expect(card()).not.toBeNull();
    pointAt(host?.querySelector("p"));
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(name());
  });

  it("the keyboard leaving it, which keeps the focus where it went", () => {
    draw(
      <div>
        <SparkName entry={VELA} />
        <button type="button" data-next="">
          Jump to
        </button>
      </div>,
    );
    press();
    // back on the name is still the profile's
    act(() => name().focus());
    expect(card()).not.toBeNull();
    const next = host?.querySelector<HTMLElement>("[data-next]");
    act(() => next?.focus());
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(next);
  });

  it("another spark in the same head, and it doesn't stand again when the first comes back", () => {
    draw(<SparkName entry={VELA} />);
    press();
    draw(<SparkName entry={KIWI} />);
    expect(card()).toBeNull();
    expect(said(name())).toBe("Kiwi");
    expect(document.activeElement).toBe(name());
    draw(<SparkName entry={VELA} />);
    expect(card()).toBeNull();
    // the same spark drawn again, its board moved, is no other spark
    press();
    draw(<SparkName entry={entryOf(spark("Vela"), [run("Vela", { status: "working" })])} />);
    expect(said(card())).toBe(AGENT.label);
  });
});

describe("where it stands", () => {
  const panel = (chosen: string): ReactElement => (
    <ChatPanelView
      reading={{ state: "ready", entries: [VELA, KIWI] }}
      chosen={chosen}
      now={Date.parse(AT)}
    />
  );

  it("opens from the head of Chat's thread, and goes with the thread", () => {
    draw(panel(VELA.spark.id));
    expect(name().closest(".vf-chat-thread-head")).not.toBeNull();
    press();
    expect(card()?.getAttribute("aria-label")).toBe("Vela's profile");
    draw(panel(KIWI.spark.id));
    expect(card()).toBeNull();
    expect(said(name())).toBe("Kiwi");
  });

  it("hangs 6 under the head's words and 8 before them, over what stands there and taking no room of its own", () => {
    dress();
    draw(panel(VELA.spark.id));
    press();
    const hung = card();
    if (hung === null) throw new Error("no card");
    const { position, zIndex, top, left, minWidth, maxWidth } = getComputedStyle(hung);
    expect([position, zIndex, top, left]).toEqual(["absolute", "3", "calc(100% + 6px)", "-8px"]);
    // a long model's name takes a second line, and never the card past a narrow chat's edge
    expect([minWidth, maxWidth]).toEqual(["232px", "320px"]);
    // from the nearest placed box around it: a head that did not place its words would drop it elsewhere, and a name
    // that placed itself would drop it on the status word
    let from = hung.parentElement;
    while (from !== null && ["", "static"].includes(getComputedStyle(from).position))
      from = from.parentElement;
    expect(from?.className).toBe("vf-chat-thread-words");
  });

  it("holds the keyboard while it stands: a key pressed in it is never the desk's", () => {
    draw(<SparkName entry={VELA} />);
    press();
    expect(keyboardClaimOf(document.activeElement).claimed).toBe(true);
  });
});

describe("in a window", () => {
  let hear: ((state: FrameViewState) => void) | undefined;
  beforeAll(() => {
    setHost({
      view: {
        set: async (view: FrameView) => ({ view }),
        onState: (handler: (state: FrameViewState) => void) => {
          hear = handler;
          return () => undefined;
        },
      },
    } as unknown as FieldHost);
  });

  it("another view folds it, and it doesn't stand again when the view comes back", () => {
    const go = (view: FrameView): void => act(() => hear?.({ view }));
    draw(<SparkName entry={VELA} />);
    press();
    expect(card()).not.toBeNull();
    go("godview");
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(name());
    go("canvas");
    expect(card()).toBeNull();
  });

  it("lets go of the window and of its view as it folds, and as its head goes", () => {
    draw(<SparkName entry={VELA} />);
    const added = vi.spyOn(window, "addEventListener").mock.calls;
    const removed = vi.spyOn(window, "removeEventListener").mock.calls;
    // the view's store keeps its listeners to itself: here they are counted
    const views = new Set<() => void>();
    vi.spyOn(viewState, "subscribeActiveView").mockImplementation((fold) => {
      views.add(fold);
      return () => void views.delete(fold);
    });
    const listens = (): void => {
      expect(added.length).toBeGreaterThan(removed.length);
      expect(views.size).toBe(1);
    };
    const listensNoMore = (): void => {
      for (const listener of added) expect(removed).toContainEqual(listener);
      expect(views.size).toBe(0);
    };
    press();
    listens();
    press();
    listensNoMore();
    press();
    listens();
    draw(<p>Another head</p>);
    listensNoMore();
  });
});
