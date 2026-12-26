// @vitest-environment happy-dom
/**
 * SA-7 (2026-12-24) — A SPARK'S CHAT OVER ANY VIEW, AS THE WINDOW HANGS IT FROM THE ROW (frame/sparks/SparksAnywhere.tsx;
 * DESIGN.md §8 "A spark's chat, over any view", §10): which chat is mounted and when it is in reach, that it stays as the
 * view changes and stands beside whatever else opens, where the keyboard goes as it opens and folds, that no terminal
 * behind it takes the caret from it, and what the status line gives up to it. The glass by itself is
 * small-chat-shell.test's, and the row and its door are sparks-row.test's. What stands in the glass here is a chat in
 * miniature that takes the caret as the real one does.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { KEYBOARD_CLAIM_ATTR } from "@vibecook/ice/dom";
import type { AgentFieldRow, FrameView, SparkId, SparkSummary } from "@vibefield/contracts";
import { act, type ReactElement, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SmallChatProps } from "../src/chat/SmallChat";
import {
  refreshSparks,
  type SparksPort,
  startSparksFeed,
  useSparksReading,
} from "../src/chat/sparks-feed";
import { publishGodviewDeck, resetGodviewDeckDoorForTest } from "../src/frame/deck-door";
import { openSparkChat, resetSparkChatDoorForTest } from "../src/frame/spark-chat-door";
import { SparksAnywhere, type SparksAnywhereProps } from "../src/frame/sparks/SparksAnywhere";
import {
  letGoSmallChat,
  openSmallChat,
  resetSmallChatForTest,
} from "../src/frame/sparks/small-chat";
import { resetActiveViewForTest } from "../src/frame/view-state";
import { type FieldHost, setHost } from "../src/host";

const stand = vi.hoisted(() => ({
  Chat: null as ((props: SmallChatProps) => ReactElement) | null,
}));
vi.mock("../src/chat/SmallChat", () => ({
  SmallChat: (props: SmallChatProps) => stand.Chat?.(props) ?? null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (...at: string[]): string => readFileSync(join(SRC, ...at), "utf8");
const idOf = (name: string): SparkId => `sp-${name.toLowerCase()}0001`;
const nothing = (): void => undefined;

// ── WHAT STANDS IN THE GLASS ─────────────────────────────────────────────────

/** What the chat was handed, each time it was drawn. */
let handed: SmallChatProps[] = [];
/** How many were ever mounted. */
let mounts = 0;
/** In each commit of it: whether it was told that it is open, and whether it was in reach. */
let reaches: { readonly told: boolean; readonly reach: boolean }[] = [];
/** The keys its message field heard. */
let written: string[] = [];
/** How often it heard that it lost the keyboard: the real one folds the list of @ then. */
let lost = 0;

/** A spark's chat in miniature. Its message field is its spark's own, as Chat's composer is, so it goes as another spark
 * takes the place and there is none until Chat's list holds the spark; a spark that leaves the list is let go of. The field
 * takes the caret as the composer does: asked to in an effect, once at each opening it is told of, at the end of what is in
 * it; and on Escape it lets go of it before the key goes on. */
stand.Chat = function Chat(props: SmallChatProps): ReactElement {
  const { spark, active, openings, onMinimize, onOpenInChat } = props;
  handed.push(props);
  const reading = useSparksReading();
  const holds =
    reading.state === "ready" && reading.entries.some((entry) => entry.spark.id === spark);
  const held = useRef<SparkId | null>(null);
  useEffect(() => {
    if (holds) held.current = spark;
    else if (held.current === spark) letGoSmallChat();
  }, [holds, spark]);
  const field = useRef<HTMLDivElement>(null);
  const given = useRef(0);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!active || !holds || given.current === openings) return;
    given.current = openings;
    setAsked((count) => count + 1);
  }, [active, holds, openings]);
  useEffect(() => {
    if (asked === 0 || field.current === null) return;
    field.current.focus();
    document.getSelection()?.selectAllChildren(field.current);
    document.getSelection()?.collapseToEnd();
  }, [asked]);
  useLayoutEffect(() => {
    reaches.push({ told: active, reach: field.current?.closest("[inert]") === null });
  });
  useEffect(() => {
    mounts += 1;
  }, []);
  if (!holds) return <div className="vf-small-chat" />;
  return (
    <div className="vf-small-chat">
      <button type="button" onClick={onOpenInChat}>
        Open in Chat
      </button>
      <button type="button" onClick={onMinimize}>
        Minimize
      </button>
      {/* biome-ignore lint/a11y/useSemanticElements: the composer's field is an editor, as this is */}
      <div
        key={spark}
        ref={field}
        className="vf-chat-input"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        tabIndex={0}
        aria-label="Message"
        onBlur={() => {
          lost += 1;
        }}
        onKeyDown={(event) => {
          written.push(event.key);
          if (event.key === "Escape") event.currentTarget.blur();
        }}
      />
      <input aria-label="Answer" />
    </div>
  );
};

// ── WHAT STANDS BEHIND IT ────────────────────────────────────────────────────

/** How long after Godview shows its terminal takes the keyboard, ms; null: it takes none by itself. */
let terminalAfter: number | null = null;
/** The page's one selection goes with the keyboard: once the field that loses it has heard so, or before that, as browsers
 * differ. */
let selectionGoesFirst = false;
/** What the terminal heard of the keyboard. */
let heard: string[] = [];

/** Godview in miniature: one terminal, which takes the keyboard as it shows, at once or once it is up. Told that it has
 * it, its pane is the one in use, and asks for it once more in the next frame, as ghosttea's panes do. */
function Godview({ shows }: { readonly shows: boolean }): ReactElement {
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const on = input.current;
    on?.addEventListener("focus", () => document.getSelection()?.collapse(on, 0));
  }, []);
  useEffect(() => {
    if (!shows || terminalAfter === null) return;
    const take = (): void => {
      if (selectionGoesFirst) document.getSelection()?.removeAllRanges();
      input.current?.focus({ preventScroll: true });
    };
    if (terminalAfter === 0) return take();
    const due = window.setTimeout(take, terminalAfter);
    return () => window.clearTimeout(due);
  }, [shows]);
  return (
    <div className="vf-godview" inert={!shows}>
      <textarea
        ref={input}
        className="terminal-input"
        aria-label="Terminal"
        onFocus={() => {
          heard.push("has it");
          requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
        }}
        onBlur={() => heard.push("lost it")}
      />
    </div>
  );
}
const terminal = (): HTMLTextAreaElement => find<HTMLTextAreaElement>(".terminal-input");

// ── THE WINDOW ───────────────────────────────────────────────────────────────

/** The doors ChromeLayer hands on, each told from the others by its name. */
const doorOf = (name: string): never => ({ name }) as never;
const DOORS = {
  surface: null,
  onSurfaceChange: vi.fn(),
  port: doorOf("port"),
  transcripts: doorOf("transcripts"),
  crews: doorOf("crews"),
  runs: doorOf("runs"),
  agents: doorOf("agents"),
  historyFeed: doorOf("historyFeed"),
} satisfies Partial<SparksAnywhereProps>;

let changeView: (view: FrameView) => void = nothing;
let openSettings: (open: boolean) => void = nothing;
/** In each commit of the window: the view it shows, and how many small chats it holds. */
let commits: { readonly view: FrameView; readonly chats: number }[] = [];
const folded = vi.fn();

function Frame({ first }: { readonly first: FrameView }): ReactElement {
  const [view, setView] = useState(first);
  const [settings, setSettings] = useState(false);
  changeView = setView;
  openSettings = setSettings;
  useLayoutEffect(() => {
    commits.push({ view, chats: document.querySelectorAll(".vf-small-chat").length });
  });
  return (
    <>
      <Godview shows={view === "godview"} />
      <SparksAnywhere
        view={view}
        keys="mac"
        onFoldSurfaces={folded}
        settingsOpen={settings}
        {...DOORS}
      />
    </>
  );
}

const AT = "2026-12-24T05:00:00.000Z";
/** The sparks Chat's list holds, and those pinned in the order their pins were made. */
let listed: readonly string[] = [];
let pinned: readonly string[] = [];
const sparkOf = (name: string): SparkSummary => ({
  id: idOf(name),
  name,
  face: { seed: name.charCodeAt(0) },
  agent: "claude",
  profiles: ["this-mac"],
  thinksUnder: "this-mac",
  folder: `/f/${name}`,
  createdAt: AT,
  updatedAt: AT,
  session: { runtimeRunId: `run-${idOf(name)}`, live: true },
  pinnedAt: pinned.includes(name) ? `2026-12-24T06:0${pinned.indexOf(name)}:00.000Z` : null,
});
const never = (): Promise<never> => Promise.reject(new Error("the frame asks fieldd nothing"));
const port: SparksPort = {
  list: async () => listed.map(sparkOf),
  watch: async (onFrame) => {
    onFrame({ revision: 1, rows: [] as AgentFieldRow[] }, "snapshot");
    return nothing;
  },
  watchNeeds: async (onItems) => {
    onItems([]);
    return nothing;
  },
  onReconnected: () => nothing,
  watchSparks: async () => nothing,
  answer: never,
  say: never,
  pause: never,
  terminate: never,
  open: never,
  pin: never,
};

let root: Root | null = null;
let stop: (() => void) | null = null;
/** The views asked of the host. */
let asked: FrameView[] = [];

beforeEach(() => {
  resetSparkChatDoorForTest();
  resetSmallChatForTest();
  resetGodviewDeckDoorForTest();
  resetActiveViewForTest();
  listed = ["Vela", "Juno", "Kiwi", "Lyra"];
  pinned = ["Vela", "Juno", "Kiwi"];
  handed = [];
  mounts = 0;
  reaches = [];
  written = [];
  lost = 0;
  terminalAfter = null;
  selectionGoesFirst = false;
  heard = [];
  commits = [];
  asked = [];
  folded.mockReset();
  setHost({
    platform: "darwin",
    view: {
      set: (view: FrameView) => {
        asked.push(view);
        return Promise.resolve({ view });
      },
      onState: () => nothing,
    },
  } as unknown as FieldHost);
});
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root?.unmount());
  root = null;
  stop?.();
  stop = null;
  document.body.replaceChildren();
  resetGodviewDeckDoorForTest();
});

async function mount(first: FrameView = "canvas"): Promise<void> {
  await act(async () => {
    stop = startSparksFeed(port);
  });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(<Frame first={first} />));
}

function find<E extends HTMLElement = HTMLElement>(selector: string): E {
  const found = document.querySelector<E>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
}
const chat = (): HTMLElement | null => document.querySelector(".vf-small-chat");
const place = (): HTMLElement => find(".vf-small-chat-shell");
const glass = (): HTMLElement => find(".vf-small-chat-glass");
const isOpen = (): boolean => glass().hasAttribute("data-open");
const field = (): HTMLElement => find(".vf-chat-input");
const row = (): HTMLElement => find(".vf-sparks-row");
const starOf = (name: string): HTMLButtonElement =>
  find(`.vf-sparks-row > [aria-label^="${name}'s chat"]`);
const act_ = (label: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll<HTMLButtonElement>(".vf-small-chat button")].find(
    (each) => each.textContent === label,
  );
  if (found === undefined) throw new Error(`no ${label}`);
  return found;
};

/** Everything that follows is let run too: what is asked for in a microtask, and the effects of that. */
const settled = (run: () => void): Promise<void> => act(async () => run());
const goTo = (view: FrameView): Promise<void> => settled(() => changeView(view));
const wait = (ms: number): Promise<void> =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** A star outside the row is pressed. */
const press = (name: string, from: Element | null = null): Promise<void> =>
  settled(() => void openSparkChat(idOf(name), from));
const click = (on: Element): Promise<void> =>
  settled(
    () => void on.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })),
  );
/** A key pressed on what has the keyboard; whether something took it. */
async function key(name: string, over: KeyboardEventInit = {}): Promise<boolean> {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    ...over,
  });
  await settled(() => void (document.activeElement ?? document.body).dispatchEvent(event));
  return event.defaultPrevented;
}
/** ⌘ and a digit, by the physical key. */
const digit = (n: number): Promise<boolean> => key(String(n), { metaKey: true, code: `Digit${n}` });
/** ⌘2, as the window's own chord goes to Godview. */
async function toGodview(): Promise<void> {
  await digit(2);
  await goTo("godview");
}
/** A press with the pointer, and what the browser then gives the keyboard to. */
const pressOn = (on: HTMLElement): Promise<void> =>
  settled(() => {
    on.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    on.focus();
  });
/** Letters, each typed where the caret is then. A field given the keyboard with no caret in it starts at its beginning. */
async function type(words: string): Promise<void> {
  for (const letter of words) {
    await key(letter);
    const on = document.activeElement;
    if (on instanceof HTMLTextAreaElement) on.value += letter;
    if (on === null || !on.matches("[contenteditable]")) continue;
    const selection = document.getSelection();
    let at = selection?.anchorNode ?? null;
    let offset = selection?.anchorOffset ?? 0;
    if (!(at instanceof Text) || !on.contains(at)) {
      const last = on.lastChild;
      if (at === on && offset > 0 && last instanceof Text) [at, offset] = [last, last.length];
      else {
        at = document.createTextNode("");
        offset = 0;
        on.prepend(at);
      }
    }
    (at as Text).insertData(offset, letter);
    selection?.collapse(at, offset + 1);
  }
}
/** Something else in the window that takes the keyboard: a terminal's own field, the palette's. */
function elsewhere(): HTMLTextAreaElement {
  const made = document.createElement("textarea");
  document.body.append(made);
  return made;
}
/** …and has it. */
async function typingIn(it: HTMLElement): Promise<HTMLElement> {
  await settled(() => it.focus());
  return it;
}
/** The keys the desk hears: it listens on the window, whatever has the keyboard. */
function deskHears(): readonly string[] {
  const keys: string[] = [];
  const hear = (event: KeyboardEvent): void => void keys.push(event.key);
  window.addEventListener("keydown", hear);
  leaves.push(() => window.removeEventListener("keydown", hear));
  return keys;
}
/** What a row has to take back. */
let leaves: (() => void)[] = [];
afterEach(() => {
  for (const leave of leaves) leave();
  leaves = [];
});

// ── THE ROWS ─────────────────────────────────────────────────────────────────

describe("the chat hung from the row", () => {
  it("is the pressed spark's, named for it, on the doors Chat's own view is handed", async () => {
    await mount();
    expect(chat()).toBeNull();
    await press("Juno");
    expect(glass().getAttribute("aria-label")).toBe("Juno's chat");
    expect(handed.at(-1)).toEqual({
      ...DOORS,
      spark: idOf("Juno"),
      active: true,
      folded: false,
      openings: 1,
      onMinimize: expect.any(Function),
      onOpenInChat: expect.any(Function),
    });
  });

  it("is handed them by ChromeLayer from the same constants, not made a second time", () => {
    const layer = read("field", "ChromeLayer.tsx");
    const propsOf = (tag: string): Record<string, string | undefined> => {
      const from = layer.indexOf(`<${tag}\n`);
      expect(from, tag).toBeGreaterThan(-1);
      const said = layer.slice(from, layer.indexOf("/>", from));
      return Object.fromEntries(
        [...said.matchAll(/^\s+(\w+)=\{(.*)\}$/gm)].map(([, name, value]) => [name, value]),
      );
    };
    const [ours, chats] = [propsOf("SparksAnywhere"), propsOf("ChatView")];
    for (const door of Object.keys(DOORS)) {
      expect(ours[door], door).toBeDefined();
      expect(ours[door], door).toBe(chats[door]);
    }
    // Settings is none of the frame's surfaces, so the chat is told of it as the hand is
    expect(ours["settingsOpen"]).toBe(propsOf("Cards")["settingsOpen"]);
  });

  it("stays the one chat as it folds, opens again with what was typed in it, and turns to another spark", async () => {
    await mount();
    await press("Vela");
    await type("half a thought");
    const [one, was] = [chat(), field()];
    await click(starOf("Vela"));
    expect(isOpen()).toBe(false);
    expect(handed.at(-1)).toMatchObject({ spark: idOf("Vela"), active: false });
    await click(starOf("Vela"));
    expect(isOpen()).toBe(true);
    expect(field()).toBe(was);
    expect(field().textContent).toBe("half a thought");
    await click(starOf("Juno"));
    expect(handed.at(-1)).toMatchObject({ spark: idOf("Juno"), active: true, openings: 3 });
    expect(glass().getAttribute("aria-label")).toBe("Juno's chat");
    expect(chat()).toBe(one);
    expect(mounts).toBe(1);
  });

  it("is told that it is open in the very commit that puts it in reach, and that it isn't in the one that takes it out", async () => {
    await mount();
    await press("Vela");
    await press("Vela");
    await press("Kiwi");
    await settled(() => openSettings(true));
    await settled(() => openSettings(false));
    expect(new Set(reaches.map(({ told }) => told))).toEqual(new Set([true, false]));
    expect(reaches.filter(({ told, reach }) => told !== reach)).toEqual([]);
  });

  it("opens and waits for a spark Chat's list does not hold yet, and is named once it does", async () => {
    await mount();
    await settled(() => openSmallChat(idOf("Nova"), null));
    expect(handed.at(-1)).toMatchObject({ spark: idOf("Nova"), active: true });
    expect(glass().hasAttribute("aria-label")).toBe(false);
    listed = [...listed, "Nova"];
    await settled(refreshSparks);
    expect(glass().getAttribute("aria-label")).toBe("Nova's chat");
    expect(starOf("Nova").hasAttribute("data-open")).toBe(true);
    expect(mounts).toBe(1);
  });

  it("goes once nothing stands: Chat has the thread, or its spark is gone", async () => {
    await mount();
    await press("Vela");
    await settled(letGoSmallChat);
    expect(chat()).toBeNull();
    expect(document.querySelector(".vf-small-chat-shell")).toBeNull();
  });

  it("minimizes into its star, and asks for Chat's own view, by its head's two acts", async () => {
    await mount();
    await press("Vela");
    await click(act_("Open in Chat"));
    expect(asked).toEqual(["assistant"]);
    // the view changes when the host says so: until then it stands
    expect(isOpen()).toBe(true);
    await click(act_("Minimize"));
    expect(isOpen()).toBe(false);
    expect(starOf("Vela").getAttribute("aria-expanded")).toBe("false");
  });

  it("opens out of the star that was pressed, and folds into the spark's own in the row", async () => {
    await mount();
    const desk = elsewhere();
    desk.getBoundingClientRect = () => new DOMRect(400, 300, 34, 34);
    await press("Juno", desk);
    expect(glass().style.getPropertyValue("--vf-small-chat-from-width")).toBe("34px");
    // the middle one of three: Kiwi's 30 and the 8 between them, and the capsule's 5
    expect(place().style.getPropertyValue("--vf-small-chat-seat")).toBe("43px");
  });

  it("lies under the row's label: before the row in the document, on its layer", async () => {
    await mount();
    await press("Vela");
    const { DOCUMENT_POSITION_FOLLOWING: after } = Node;
    expect(place().compareDocumentPosition(row()) & after).toBe(after);
  });

  it("stands under the terminals' title bar while the stars do, and steps out of it with them", async () => {
    await mount("godview");
    await press("Vela");
    vi.useFakeTimers();
    const inBar = (): boolean => {
      expect(place().hasAttribute("data-bar")).toBe(row().hasAttribute("data-bar"));
      return place().hasAttribute("data-bar");
    };
    expect(inBar()).toBe(false);
    await settled(() => publishGodviewDeck("maximized"));
    expect(inBar()).toBe(true);
    await settled(() => publishGodviewDeck("up"));
    expect(inBar()).toBe(true);
    await wait(154);
    expect(inBar()).toBe(false);
  });
});

describe("as the view changes", () => {
  it("stays open over Canvas, Godview and History, the same chat with what was typed in it and its caret", async () => {
    await mount();
    await press("Vela");
    await type("half a thou");
    const was = field();
    for (const view of ["godview", "history", "canvas"] as const) {
      await goTo(view);
      expect(isOpen(), view).toBe(true);
      expect(field(), view).toBe(was);
      expect(document.activeElement, view).toBe(was);
    }
    await type("ght");
    expect(was.textContent).toBe("half a thought");
    expect(mounts).toBe(1);
  });

  it("is never drawn beside Chat's own view, not for one commit", async () => {
    await mount();
    await press("Vela");
    commits = [];
    await goTo("assistant");
    expect(commits.map(({ view }) => view)).toContain("assistant");
    expect(commits.filter(({ view, chats }) => view === "assistant" && chats > 0)).toEqual([]);
    expect(document.querySelector(".vf-small-chat-shell")).toBeNull();
  });
});

describe("beside what else the frame opens", () => {
  /** A menu of the frame's, open beside it: it takes Escape on the window's capture phase, as each of them does. */
  function menu(): { readonly open: () => boolean } {
    let open = true;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      open = false;
      window.removeEventListener("keydown", onKey, true);
    };
    window.addEventListener("keydown", onKey, true);
    return { open: () => open };
  }

  it("folds after a menu opened beside it: the first Escape is the menu's, the next the chat's", async () => {
    await mount();
    await press("Vela");
    const beside = menu();
    await key("Escape");
    expect([beside.open(), isOpen()]).toEqual([false, true]);
    expect(document.activeElement).toBe(field());
    await key("Escape");
    expect(isOpen()).toBe(false);
  });

  it("is folded by no press outside it, and by no Escape pressed there", async () => {
    await mount();
    await press("Vela");
    await pressOn(await typingIn(elsewhere()));
    expect(await key("Escape")).toBe(false);
    expect(isOpen()).toBe(true);
  });

  it("stays on the screen under Settings, open and out of reach", async () => {
    await mount();
    await press("Vela");
    await settled(() => openSettings(true));
    expect(isOpen()).toBe(true);
    expect(glass().hasAttribute("inert")).toBe(true);
    expect(handed.at(-1)).toMatchObject({ active: false });
    await settled(() => openSettings(false));
    expect(glass().hasAttribute("inert")).toBe(false);
    // it was open all along, so nothing was opened again
    expect(handed.at(-1)).toMatchObject({ active: true, openings: 1 });
  });
});

describe("where the keyboard is (DESIGN.md §8, The keyboard)", () => {
  /** Each way a person folds the chat with the caret in it. */
  const FOLDS: readonly (readonly [string, () => Promise<unknown>])[] = [
    ["Escape", () => key("Escape")],
    ["Minimize", () => click(act_("Minimize"))],
    ["its star", () => click(starOf("Vela"))],
    ["its key", () => digit(5)],
  ];

  it.each(FOLDS)(
    "is in the message field once it opens, and goes back to what had it: %s",
    async (_, fold) => {
      await mount();
      const before = await typingIn(elsewhere());
      await digit(5);
      expect(document.activeElement).toBe(field());
      await fold();
      expect(isOpen()).toBe(false);
      expect(document.activeElement).toBe(before);
    },
  );

  it.each(FOLDS)("is with nothing again where nothing had it: %s", async (_, fold) => {
    await mount();
    await press("Vela", starOf("Vela"));
    expect(document.activeElement).toBe(field());
    await fold();
    expect(document.activeElement).toBe(document.body);
  });

  it("goes to the spark's star when what had it has gone or is out of reach, and the star claims its keys", async () => {
    await mount();
    const gone = await typingIn(elsewhere());
    await digit(5);
    gone.remove();
    await key("Escape");
    expect(document.activeElement).toBe(starOf("Vela"));
    // React heard the focus: the star has claimed its keys, so ⌘C on it makes no card
    expect(starOf("Vela").hasAttribute(KEYBOARD_CLAIM_ATTR)).toBe(true);

    const covered = elsewhere();
    await typingIn(covered);
    await digit(6);
    covered.setAttribute("inert", "");
    await key("Escape");
    expect(document.activeElement).toBe(starOf("Juno"));
  });

  it("goes back to the star it was opened from by a key pressed there", async () => {
    await mount();
    await typingIn(starOf("Kiwi"));
    await key("Enter");
    expect(document.activeElement).toBe(field());
    await key("Escape");
    expect(document.activeElement).toBe(starOf("Kiwi"));
  });

  it("goes on to the row's stop when the spark's own star leaves as its chat folds, and to nothing where no star stands", async () => {
    await mount();
    const gone = await typingIn(elsewhere());
    await press("Lyra");
    gone.remove();
    await key("Escape");
    // Lyra isn't pinned: her star is on its way out
    expect(starOf("Lyra").hasAttribute("data-leaving")).toBe(true);
    expect(document.activeElement).toBe(starOf("Vela"));

    pinned = [];
    await settled(refreshSparks);
    const next = await typingIn(elsewhere());
    await press("Lyra");
    next.remove();
    await key("Escape");
    expect(document.activeElement).toBe(document.body);
  });

  it("stays where it is when it isn't in the chat that folds", async () => {
    await mount();
    await press("Vela");
    const now = await typingIn(elsewhere());
    await click(act_("Minimize"));
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(now);
  });

  it("finds its way back past what came and went meanwhile", async () => {
    await mount();
    const before = await typingIn(elsewhere());
    await digit(5);
    // the palette takes it, gives it back and is gone
    const palette = await typingIn(elsewhere());
    await settled(() => field().focus());
    palette.remove();
    // and the window loses it and has it again, which is nobody's giving
    await settled(() => field().blur());
    await settled(() => field().focus());
    await key("Escape");
    expect(document.activeElement).toBe(before);
  });

  it("holds on to nothing that has gone, for a chat may stand open for days", async () => {
    await mount();
    await digit(5);
    const closed = await typingIn(elsewhere());
    const asked = vi.spyOn(closed, "focus");
    await settled(() => field().focus());
    closed.remove();
    const covered = await typingIn(elsewhere());
    await settled(() => field().focus());
    covered.setAttribute("inert", "");
    await key("Escape");
    expect(asked).not.toHaveBeenCalled();
  });

  it("is with nothing again where nothing had it, whatever came and went meanwhile", async () => {
    await mount();
    await press("Vela");
    const palette = await typingIn(elsewhere());
    await settled(() => field().focus());
    await settled(() => field().blur());
    await settled(() => field().focus());
    palette.remove();
    await key("Escape");
    expect(document.activeElement).toBe(document.body);
  });

  it("goes back to where it last came in from, not to where it was as the chat opened", async () => {
    await mount();
    await typingIn(elsewhere());
    await digit(5);
    const later = await typingIn(elsewhere());
    await settled(() => field().focus());
    await key("Escape");
    expect(document.activeElement).toBe(later);
  });

  describe("when no hand opened it: a spark made meanwhile opens its chat by itself (`NewSparkSheet`)", () => {
    const made = (name: string): Promise<void> => settled(() => openSmallChat(idOf(name), null));

    it("stays where you are writing, and is in the message once its star opens the chat", async () => {
      await mount();
      const writing = await typingIn(elsewhere());
      await made("Lyra");
      expect(isOpen()).toBe(true);
      expect(document.activeElement).toBe(writing);
      await click(starOf("Lyra"));
      expect(isOpen()).toBe(false);
      expect(document.activeElement).toBe(writing);
      await press("Lyra");
      expect(document.activeElement).toBe(field());
    });

    it("stays in the chat when it takes the place of the one you are writing in: nothing you type on is the desk's or another spark's", async () => {
      await mount();
      const before = await typingIn(elsewhere());
      await digit(5);
      await type("half a sent");
      const desk = deskHears();
      await made("Lyra");
      await key("e");
      await key("Backspace");
      expect(desk).toEqual([]);
      expect(field().textContent).toBe("");
      expect(document.activeElement).toBe(glass());
      await key("Escape");
      expect(isOpen()).toBe(false);
      expect(document.activeElement).toBe(before);
    });

    it("stays there where a chat was opened by hand before, whether it is still drawn or Chat has had it since", async () => {
      await mount();
      const writing = await typingIn(elsewhere());
      await digit(5);
      await key("Escape");
      await made("Lyra");
      expect([isOpen(), document.activeElement]).toEqual([true, writing]);
      // folded by its star, its opening is still nobody's
      await click(starOf("Lyra"));
      await made("Juno");
      expect([isOpen(), document.activeElement]).toEqual([true, writing]);
      await settled(letGoSmallChat);
      await made("Kiwi");
      expect([isOpen(), document.activeElement]).toEqual([true, writing]);
    });
  });

  it("finds its way back through a turn to another spark, and each opening from outside begins anew", async () => {
    await mount();
    const first = await typingIn(elsewhere());
    await digit(5);
    await digit(6);
    expect(document.activeElement).toBe(field());
    await key("Escape");
    expect(document.activeElement).toBe(first);

    const second = await typingIn(elsewhere());
    await digit(6);
    second.remove();
    await key("Escape");
    // what had it at the opening before is not asked again
    expect(document.activeElement).toBe(starOf("Juno"));
  });

  it("goes to nothing when the chat goes for good, for its spark has left Chat's list or Chat has the thread: what you were still typing runs in no terminal", async () => {
    await mount();
    const pane = await typingIn(elsewhere());
    const there: string[] = [];
    pane.addEventListener("keydown", (event) => void there.push(event.key));
    await digit(5);
    await type("half a sent");
    listed = ["Juno", "Kiwi", "Lyra"];
    await settled(refreshSparks);
    expect(chat()).toBeNull();
    expect(document.activeElement).toBe(document.body);
    for (const rest of ["e", "Enter"]) await key(rest);
    expect(there).toEqual([]);

    await settled(() => pane.focus());
    await digit(6);
    await goTo("assistant");
    expect(chat()).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("what you were still typing isn't the desk's either when its spark goes that the list held only once the chat was open", async () => {
    await mount();
    const desk = deskHears();
    const before = listed;
    await settled(() => openSmallChat(idOf("Nova"), null));
    listed = [...before, "Nova"];
    await settled(refreshSparks);
    await typingIn(field());
    listed = before;
    await settled(refreshSparks);
    expect(chat()).toBeNull();
    expect(document.activeElement).toBe(document.body);
    await key("e");
    expect(desk).toEqual([]);
  });

  describe("once Settings has been over the chat", () => {
    /** Settings opens for the first time in this window. Its code comes only then, so the browser takes the keyboard from
     * what is out of reach before the panel has read what had it, and the panel has nothing to give it back to. */
    async function firstSettings(): Promise<void> {
      await settled(() => openSettings(true));
      await settled(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        document.getSelection()?.removeAllRanges();
      });
      expect(document.activeElement).toBe(document.body);
    }

    it("is in the message again, its caret where it stood, and goes back from there as ever", async () => {
      await mount();
      const before = await typingIn(elsewhere());
      await digit(5);
      await type("hello");
      await settled(() => document.getSelection()?.collapse(field().firstChild, 2));
      await firstSettings();
      await settled(() => openSettings(false));
      expect(document.activeElement).toBe(field());
      await type("y");
      expect(field().textContent).toBe("heyllo");
      await key("Escape");
      expect(document.activeElement).toBe(before);
    });

    it("stays with what has it by then, and with nothing where the chat hadn't it", async () => {
      await mount();
      await digit(5);
      await firstSettings();
      const now = await typingIn(elsewhere());
      await settled(() => openSettings(false));
      expect(document.activeElement).toBe(now);

      await settled(() => now.blur());
      await settled(() => openSettings(true));
      await settled(() => openSettings(false));
      expect(document.activeElement).toBe(document.body);
    });

    it("still finds its way back when another spark's key was what closed Settings", async () => {
      await mount();
      const before = await typingIn(elsewhere());
      await digit(5);
      await firstSettings();
      await settled(() => {
        openSettings(false);
        openSparkChat(idOf("Juno"), null);
      });
      expect(document.activeElement).toBe(field());
      await key("Escape");
      expect(document.activeElement).toBe(before);

      // and the opening after that one begins anew
      const later = await typingIn(elsewhere());
      await digit(6);
      later.remove();
      await key("Escape");
      expect(document.activeElement).toBe(starOf("Juno"));
    });
  });

  describe.each([
    ["Escape", "Escape", () => key("Escape")],
    [
      "Return on Minimize",
      "Enter",
      async () => {
        await typingIn(act_("Minimize"));
        // as a browser does it: a Return that nothing takes presses the button it is on
        if (!(await key("Enter"))) await click(act_("Minimize"));
      },
    ],
  ])("when the key that folds the chat is held: %s", (_, pressed, fold) => {
    it("what is left of it is not the terminal's that has the keyboard then, until it is pressed anew", async () => {
      await mount();
      const pane = await typingIn(elsewhere());
      const there: string[] = [];
      pane.addEventListener("keydown", (event) => void there.push(event.key));
      await digit(5);
      await fold();
      expect(document.activeElement).toBe(pane);
      await key(pressed, { repeat: true });
      await key(pressed, { repeat: true });
      expect(there).toEqual([]);
      await key(pressed);
      expect(there).toEqual([pressed]);
    });

    it("nor the desk's, where nothing has it", async () => {
      await mount();
      const desk = deskHears();
      await press("Vela");
      await fold();
      expect(document.activeElement).toBe(document.body);
      await key(pressed, { repeat: true });
      expect(desk).toEqual([]);
    });
  });

  it("a key held somewhere else goes on there as the chat folds", async () => {
    await mount();
    await press("Vela");
    const pane = await typingIn(elsewhere());
    const there: boolean[] = [];
    pane.addEventListener("keydown", (event) => void there.push(event.repeat));
    await key("j");
    await click(starOf("Vela"));
    expect(isOpen()).toBe(false);
    await key("j", { repeat: true });
    expect(there).toEqual([false, true]);
  });

  it("keeps a key held on the star that opened the chat out of the message, until it is pressed anew", async () => {
    await mount();
    await typingIn(starOf("Vela"));
    await key("Enter");
    expect(document.activeElement).toBe(field());
    await key("Enter", { repeat: true });
    await key("Enter", { repeat: true });
    expect(written).toEqual([]);
    await key("Enter");
    expect(written).toEqual(["Enter"]);
  });
});

describe("a terminal behind it", () => {
  it.each([
    ["at once", 0],
    ["200 ms later", 200],
  ])(
    "doesn't take the caret as Godview shows, %s: what is typed goes on in the chat",
    async (_, after) => {
      terminalAfter = after;
      await mount();
      await press("Vela");
      await type("half a ");
      vi.useFakeTimers();
      await toGodview();
      await wait(400);
      expect(document.activeElement).toBe(field());
      // it is never told that it had it: told so, it asks again, and the two would pass it to and fro for good
      expect(heard).toEqual([]);
      expect(lost).toBe(0);
      await type("thought");
      expect(field().textContent).toBe("half a thought");
      expect(terminal().value).toBe("");
    },
  );

  it("doesn't take it when it comes up after the chat has opened, with no change of view", async () => {
    terminalAfter = 200;
    await mount();
    vi.useFakeTimers();
    await toGodview();
    await digit(5);
    await wait(400);
    expect(document.activeElement).toBe(field());
    // and again as another comes up
    await settled(() => terminal().focus());
    await wait(400);
    expect(document.activeElement).toBe(field());
    expect(heard).toEqual([]);
  });

  it("leaves the caret where it stood in the message, though the browser says only later that it had moved", async () => {
    terminalAfter = 0;
    await mount();
    await press("Vela");
    await type("hello");
    const late = (event: Event): void => event.stopPropagation();
    window.addEventListener("selectionchange", late, true);
    try {
      await settled(() => document.getSelection()?.collapse(field().firstChild, 2));
      await toGodview();
    } finally {
      window.removeEventListener("selectionchange", late, true);
    }
    await type("y");
    expect(field().textContent).toBe("heyllo");
  });

  it("leaves it there in a browser that takes it from the page before the message hears of it", async () => {
    terminalAfter = 0;
    selectionGoesFirst = true;
    await mount();
    await press("Vela");
    await type("hello");
    await settled(() => document.getSelection()?.collapse(field().firstChild, 2));
    await toGodview();
    await type("y");
    expect(field().textContent).toBe("heyllo");
  });

  it("moves no caret into the message when it was another field of the chat's that it tried", async () => {
    terminalAfter = 0;
    await mount();
    await press("Vela");
    await type("hello");
    const answer = await typingIn(find<HTMLInputElement>('.vf-small-chat [aria-label="Answer"]'));
    await toGodview();
    expect(document.activeElement).toBe(answer);
    expect(field().contains(document.getSelection()?.anchorNode ?? null)).toBe(false);
  });

  it("has it by a press, and keeps it", async () => {
    await mount("godview");
    await press("Vela");
    await pressOn(terminal());
    expect(document.activeElement).toBe(terminal());
    expect(heard).toEqual(["has it"]);
    expect(lost).toBe(1);
  });

  it("has it by a press at the next opening too, for the chat lets go of the window and the page as it folds", async () => {
    await mount("godview");
    const listens = [window, document].map((it) => ({
      added: vi.spyOn(it, "addEventListener"),
      removed: vi.spyOn(it, "removeEventListener"),
    }));
    leaves.push(() => vi.restoreAllMocks());
    await press("Vela");
    await pressOn(terminal());
    await click(starOf("Vela"));
    expect(isOpen()).toBe(false);
    for (const { added, removed } of listens) {
      expect(added).toHaveBeenCalled();
      for (const listener of added.mock.calls) expect(removed.mock.calls).toContainEqual(listener);
    }
    await press("Vela");
    await pressOn(terminal());
    expect(document.activeElement).toBe(terminal());
  });

  it("has it by Tab, and not once Tab has gone back into the message", async () => {
    await mount("godview");
    await press("Vela");
    await key("Tab");
    await settled(() => terminal().focus());
    expect(document.activeElement).toBe(terminal());
    await key("Tab", { shiftKey: true });
    await settled(() => field().focus());
    await settled(() => terminal().focus());
    expect(document.activeElement).toBe(field());
  });

  it("has it where the message had none to lose, as while the window itself was without it", async () => {
    await mount("godview");
    await press("Vela");
    await settled(() => field().blur());
    await settled(() => terminal().focus());
    expect(document.activeElement).toBe(terminal());
  });

  it("has it when ⌘T asked for one, in whichever view that was, and not once the chat is typed or pressed in again", async () => {
    await mount("history");
    await press("Vela");
    await key("t", { metaKey: true });
    await goTo("godview");
    await settled(() => terminal().focus());
    expect(document.activeElement).toBe(terminal());

    await settled(() => field().focus());
    for (const again of [() => type("and"), () => pressOn(field())]) {
      await key("t", { metaKey: true });
      await again();
      await settled(() => terminal().focus());
      expect(document.activeElement).toBe(field());
    }
  });

  it("has it from a button of the chat's own, whose act goes there", async () => {
    await mount();
    await press("Vela");
    await typingIn(act_("Open in Chat"));
    await goTo("godview");
    await settled(() => terminal().focus());
    expect(document.activeElement).toBe(terminal());
  });

  it("is all that is refused: what else takes the keyboard has it", async () => {
    await mount("godview");
    await press("Vela");
    const palette = await typingIn(elsewhere());
    expect(document.activeElement).toBe(palette);
    // and a terminal chosen there has it after
    await settled(() => terminal().focus());
    expect(document.activeElement).toBe(terminal());
  });

  it("is not where the keyboard goes as the chat folds, for it never had it", async () => {
    terminalAfter = 0;
    await mount();
    const desk = await typingIn(elsewhere());
    await digit(5);
    await toGodview();
    desk.setAttribute("inert", "");
    await key("Escape");
    expect(document.activeElement).toBe(starOf("Vela"));
  });
});

describe("what it takes of the view", () => {
  const room = (): string =>
    document.documentElement.style.getPropertyValue("--vf-spark-chat-room");
  /** What the sheet `at` says of `selector`, outside its media queries. */
  const ruleOf = (at: string[], selector: string): string =>
    read(...at)
      .split("@media")[0]
      ?.replace(/\/\*[\s\S]*?\*\//g, "")
      .split("}")
      .find((each) => each.split("{")[0]?.trim() === selector) ?? "";

  it("is said to the window while it is open, in every view but Chat, and no longer", async () => {
    await mount();
    expect(room()).toBe("");
    await press("Vela");
    for (const view of ["canvas", "godview", "history"] as const) {
      await goTo(view);
      expect(room(), view).toBe("456px");
    }
    await press("Vela");
    expect(room()).toBe("");
    await press("Vela");
    await goTo("assistant");
    expect(room()).toBe("");
    await goTo("canvas");
    expect(room()).toBe("456px");
    await act(async () => root?.unmount());
    expect(room()).toBe("");
  });

  it("is its own width and the 16 beside it", async () => {
    const shell = ruleOf(["frame", "sparks", "small-chat-shell.css"], ".vf-small-chat-shell");
    const px = (name: string): number =>
      Number(new RegExp(`\\s${name}: (\\d+)px;`).exec(shell)?.[1]);
    await mount();
    await press("Vela");
    expect(room()).toBe(`${px("width") + px("right")}px`);
  });

  it("is what the status line leaves it: centred on the rest of the window, and no wider than fits there", () => {
    const line = ruleOf(["frame", "status-line.css"], ".vf-status-line");
    expect(line).toContain("left: calc((100% - var(--vf-spark-chat-room, 0px)) / 2);");
    expect(line).toContain("transform: translateX(-50%);");
    // it moves there as the chat's glass does, and at once where motion is reduced
    expect(line).toContain("transition: left 600ms var(--vf-ease-island);");
    expect(read("frame", "status-line.css").split("@media (prefers-reduced-motion")[1]).toContain(
      "transition: none;",
    );
    expect(line).toContain(
      "max-width: min(560px, calc(100vw - 84px - var(--vf-spark-chat-room, 0px)));",
    );
  });
});
