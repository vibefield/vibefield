// @vitest-environment happy-dom
/**
 * One Frame FR-1 — the view frame, at the grain the repo tests chrome: the
 * renderer's mirror of the window's ONE view owner (main's `view.ts`), the
 * views track and its keys, and the cover. Main's half is
 * `electron-shell/test/view-state.test.ts`; the delivery of ⌘1–⌘4 from a
 * focused terminal pane in a live window is the godview smoke's row 11g.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AgentFieldRow,
  FrameView,
  FrameViewState,
  FrameZoomAct,
  NeedsItem,
  SparkSummary,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type SparksPort, showThread, startSparksFeed } from "../src/chat/sparks-feed";
import { ViewFrame } from "../src/frame/ViewFrame";
import {
  getActiveView,
  requestView,
  resetActiveViewForTest,
  subscribeMenuZoom,
  useActiveView,
  useCovered,
  useViewIs,
} from "../src/frame/view-state";
import { type FieldHost, setHost } from "../src/host";
import type { RendererLogger } from "../src/logging";
import { setRendererLogger } from "../src/logging";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let publish: ((state: FrameViewState) => void) | null = null;
let asked: FrameView[] = [];
let root: Root | null = null;
let host: HTMLElement | null = null;
let pane: HTMLElement | null = null;

function installHost(
  platform: "darwin" | "win32" | undefined,
  door: FieldHost["view"] | "default" = "default",
): void {
  setRendererLogger({
    child: () => ({ error: () => undefined }) as unknown as RendererLogger,
    error: () => undefined,
  } as unknown as RendererLogger);
  const view: FieldHost["view"] =
    door === "default"
      ? {
          set: (next) => {
            asked.push(next);
            return Promise.resolve({ view: next });
          },
          onState: (handler) => {
            publish = handler;
            return () => {
              publish = null;
            };
          },
        }
      : door;
  setHost({
    logger: {} as RendererLogger,
    getConnection: () => Promise.resolve({ port: 1, token: "t" }),
    onPrepareClose: () => () => undefined,
    completeClose: () => undefined,
    ...(platform === undefined ? {} : { platform }),
    ...(view === undefined ? {} : { view }),
  } as FieldHost);
}

beforeEach(() => {
  vi.useRealTimers();
  resetActiveViewForTest();
  publish = null;
  asked = [];
  installHost("darwin");
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  pane?.remove();
  root = null;
  host = null;
  pane = null;
  vi.useRealTimers();
});

/** A daemon whose History status the test says (AO-4b: the frame hears it
 * pushed for the arc); `null` refuses the push, as an older daemon would. */
function fieldd(status: unknown = null): FielddClient {
  return {
    status: "ready",
    onStatusChange: () => () => undefined,
    request: async () => ({}),
    subscribe: async (method: string) => {
      if (method !== "index.status.subscribe" || status === null)
        throw new Error(`${method} is not scripted`);
      return { subId: "sub-1", snapshot: status, unsubscribe: () => undefined };
    },
  } as unknown as FielddClient;
}

function mountFrame(client: FielddClient = fieldd()): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <FielddProvider client={client}>
        <ViewFrame
          godview={<div data-testid="godview-content" />}
          history={(active) => <div data-testid="history-content" data-active={String(active)} />}
          surface={null}
          onSurfaceChange={() => undefined}
        />
      </FielddProvider>,
    ),
  );
  return host;
}

function to(view: FrameView): void {
  act(() => publish?.({ view }));
}

const track = (): HTMLElement => {
  const line = host?.querySelector<HTMLElement>(".vf-views-line");
  if (!line) throw new Error("the views track did not render");
  return line;
};
const cell = (view: FrameView): HTMLButtonElement => {
  const button = host?.querySelector<HTMLButtonElement>(`.vf-views-cell[data-view="${view}"]`);
  if (!button) throw new Error(`no cell for ${view}`);
  return button;
};
const cover = (): HTMLElement => {
  const element = host?.querySelector<HTMLElement>(".vf-cover");
  if (!element) throw new Error("the cover did not render");
  return element;
};
const coverView = (view: "godview" | "history"): HTMLElement => {
  const element = host?.querySelector<HTMLElement>(`[data-cover-view="${view}"]`);
  if (!element) throw new Error(`no cover view for ${view}`);
  return element;
};

/** A focused pane that consumes every key at its target, as a ghosttea
 * terminal does (product-chords.test.tsx's stand-in). */
function focusedPane(): { heard: string[] } {
  const heard: string[] = [];
  pane = document.createElement("div");
  pane.tabIndex = 0;
  pane.addEventListener("keydown", (event) => {
    heard.push(`${event.metaKey ? "meta+" : ""}${event.ctrlKey ? "ctrl+" : ""}${event.key}`);
    event.preventDefault();
    event.stopPropagation();
  });
  document.body.appendChild(pane);
  pane.focus();
  return { heard };
}

function press(target: EventTarget, init: KeyboardEventInit, type = "keydown"): KeyboardEvent {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

const command = (digit: string): KeyboardEventInit => ({
  key: digit,
  code: `Digit${digit}`,
  metaKey: true,
});

describe("the view's mirror (one owner, main's)", () => {
  function Probe(): null {
    useActiveView();
    return null;
  }

  it("starts on the canvas and follows the host, which owns the value", () => {
    host = document.createElement("div");
    root = createRoot(host);
    act(() => root?.render(<Probe />));
    expect(getActiveView()).toBe("canvas");
    to("history");
    expect(getActiveView()).toBe("history");
  });

  it("only rerenders visibility readers at their own boundary", () => {
    const covered = vi.fn();
    const monitor = vi.fn();
    function Desk(): null {
      covered(useCovered());
      return null;
    }
    function Monitor(): null {
      monitor(useViewIs("godview"));
      return null;
    }
    host = document.createElement("div");
    root = createRoot(host);
    act(() =>
      root?.render(
        <>
          <Desk />
          <Monitor />
        </>,
      ),
    );
    to("history");
    to("assistant");
    to("godview");
    to("history");
    to("canvas");
    expect(covered.mock.calls).toEqual([[false], [true], [false]]);
    expect(monitor.mock.calls).toEqual([[false], [true], [false]]);
  });

  it("asks for a view by NAME, and moves only when the host answers — no optimistic echo", async () => {
    mountFrame();
    await act(async () => requestView("godview"));
    expect(asked).toEqual(["godview"]);
    // The host was asked; until it PUBLISHES, the window is where it was.
    expect(track().getAttribute("data-view")).toBe("canvas");
    to("godview");
    expect(track().getAttribute("data-view")).toBe("godview");
  });

  it("stays on the canvas on a host with no view door — nothing there can move it", async () => {
    resetActiveViewForTest();
    installHost("darwin", undefined);
    mountFrame();
    act(() => cell("godview").click());
    await act(async () => requestView("history"));
    expect(track().getAttribute("data-view")).toBe("canvas");
    expect(getActiveView()).toBe("canvas");
  });
});

describe("the views track (DESIGN.md §8)", () => {
  it("draws four cells, each printing its key under its glyph — Chat the fourth (SP-1b)", () => {
    mountFrame();
    const cells = [...track().querySelectorAll<HTMLButtonElement>(".vf-views-cell")];
    expect(cells.map((button) => button.dataset.view)).toEqual([
      "canvas",
      "godview",
      "history",
      "assistant",
    ]);
    expect(cells.map((button) => button.querySelector(".vf-views-key")?.textContent)).toEqual([
      "⌘1",
      "⌘2",
      "⌘3",
      "⌘4",
    ]);
    expect(cells.map((button) => button.querySelector(".vf-glyph") !== null)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(cell("godview").getAttribute("aria-keyshortcuts")).toBe("Meta+2");
    expect(cell("godview").title).toBe("Godview  ⌘2");
    expect(cell("canvas").getAttribute("aria-pressed")).toBe("true");
    expect(cell("assistant").getAttribute("aria-pressed")).toBe("false");
    expect(cell("assistant").getAttribute("aria-label")).toBe("Chat");
    expect(cell("assistant").title).toBe("Chat  ⌘4");
  });

  it("prints Ctrl off the Mac (FC-D4: Ctrl+1…4 on Windows)", () => {
    installHost("win32");
    mountFrame();
    expect(cell("history").querySelector(".vf-views-key")?.textContent).toBe("Ctrl3");
    expect(cell("history").getAttribute("aria-keyshortcuts")).toBe("Control+3");
    expect(cell("history").title).toBe("History  Ctrl+3");
  });

  it("asks the owner for the view a cell names — a click, or Space on a focused cell", () => {
    mountFrame();
    act(() => cell("godview").click());
    expect(asked).toEqual(["godview"]);
    const space = press(cell("history"), { key: " ", code: "Space" });
    // answered here, so ICE's pan modifier leaves it alone
    expect(space.defaultPrevented).toBe(true);
    expect(asked).toEqual(["godview", "history"]);
  });

  it("forwards a rapid return to Canvas while the first request is in flight", () => {
    mountFrame();
    act(() => {
      cell("history").click();
      cell("canvas").click();
    });
    expect(asked).toEqual(["history", "canvas"]);
    expect(track().getAttribute("data-view")).toBe("canvas");
    to("history");
    to("canvas");
    expect(cover().getAttribute("data-cover")).toBe("down");
  });

  it("asks the owner for Chat as for any view — no cell waits (SP-1b)", () => {
    mountFrame();
    act(() => cell("assistant").click());
    expect(asked).toEqual(["assistant"]);
    expect(track().querySelector(".vf-views-note")).toBeNull();
  });
});

describe('History\'s arc (AO-4b; DESIGN.md §6 "the arc", §8 the views track)', () => {
  const status = (phase: string, search: Record<string, unknown> = {}) => ({
    phase,
    rosettad: { phase: "ready", detail: null, pid: 1, protocolVersion: 20 },
    enrollment: { enabledKinds: ["claude-code"], runtimes: [], retired: [], updatedAt: null },
    runtimes: [],
    search: { reachable: true, capabilities: { sessionScope: true, prefix: true }, ...search },
  });
  const arc = () => cell("history").querySelector(".vf-views-glyph[data-importing] .vf-views-arc");
  /** The pushed status lands after the first paint. */
  async function mountWith(pushed: unknown): Promise<void> {
    mountFrame(fieldd(pushed));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it("turns on History's cell while History imports, and the cell says so", async () => {
    await mountWith(status("backfilling", { readiness: "building", canonicalReady: false }));
    expect(arc()).not.toBeNull();
    expect(cell("history").getAttribute("aria-label")).toBe("History, reading");
    // no number, no badge: the cell is otherwise unchanged and still presses
    expect(cell("history").textContent).toBe("⌘3");
    expect(cell("history").title).toBe("History  ⌘3");
    expect(cell("canvas").querySelector(".vf-views-arc")).toBeNull();
  });

  it("stays while search is prepared after the archive, and stops when the room says it is ready", async () => {
    await mountWith(
      status("live", {
        readiness: "building",
        canonicalReady: true,
        progress: { done: 1, total: 2, stage: "indexing" },
      }),
    );
    expect(arc()).not.toBeNull();
    act(() => root?.unmount());
    host?.remove();
    await mountWith(status("live", { readiness: "ready", canonicalReady: true }));
    expect(arc()).toBeNull();
    expect(cell("history").getAttribute("aria-label")).toBe("History");
  });

  it("is not drawn for a routine catch-up, a pause, a wait for consent, or no status at all", async () => {
    for (const pushed of [
      status("live", { readiness: "catching-up", canonicalReady: true }),
      status("metadata_ready"),
      status("awaiting_consent"),
      null,
    ]) {
      await mountWith(pushed);
      expect(arc(), JSON.stringify(pushed)).toBeNull();
      act(() => root?.unmount());
      host?.remove();
    }
  });
});

describe("⌘1–⌘4, the product chords (GT-D21, FC-D4)", () => {
  it("take the window's view from inside a focused pane, and the pane never hears them", () => {
    mountFrame();
    const { heard } = focusedPane();
    press(pane as HTMLElement, command("2"));
    expect(asked).toEqual(["godview"]);
    to("godview");
    press(pane as HTMLElement, command("3"));
    press(pane as HTMLElement, command("1"));
    expect(asked).toEqual(["godview", "history", "canvas"]);
    // an ordinary key still belongs to the pane
    press(pane as HTMLElement, { key: "l" });
    expect(heard).toEqual(["l"]);
  });

  it("dips the thumb for the key that is down, even when the view does not move", () => {
    mountFrame();
    to("godview");
    press(window, command("2"));
    // already there: nothing is asked, but the button is the key and goes down
    expect(asked).toEqual([]);
    expect(track().querySelector(".vf-views-thumb-face")?.getAttribute("data-dip")).toBe("pressed");
    press(window, command("1"));
    expect(track().querySelector(".vf-views-thumb-face")?.getAttribute("data-dip")).toBe("landed");
  });

  it("⌘4 opens Chat from inside a focused pane, and the pane never hears it (SP-1b)", () => {
    mountFrame();
    const { heard } = focusedPane();
    press(pane as HTMLElement, command("4"));
    expect(asked).toEqual(["assistant"]);
    expect(heard).toEqual([]);
    expect(track().querySelector(".vf-views-note")).toBeNull();
  });

  it("are ⌘ on the Mac and Ctrl elsewhere — never both, and never with ⇧ or ⌥", () => {
    mountFrame();
    // the Mac's ⌃2 is the pane's (Spaces; ^2 in a shell)
    const control = press(window, { key: "2", code: "Digit2", ctrlKey: true });
    const shifted = press(window, { ...command("2"), shiftKey: true });
    const option = press(window, { ...command("2"), altKey: true });
    expect(asked).toEqual([]);
    expect([control, shifted, option].map((event) => event.defaultPrevented)).toEqual([
      false,
      false,
      false,
    ]);
    act(() => root?.unmount());
    root = null;
    resetActiveViewForTest();
    installHost("win32");
    mountFrame();
    press(window, { key: "2", code: "Digit2", ctrlKey: true });
    press(window, command("3"));
    expect(asked).toEqual(["godview"]);
  });

  it("claim a held key's repeats, and act on none of them", () => {
    mountFrame();
    const repeat = press(window, { ...command("3"), repeat: true });
    expect(repeat.defaultPrevented).toBe(true);
    expect(asked).toEqual([]);
  });

  it("⇧⇧ opens nothing — the gesture retired with FC-D4", () => {
    mountFrame();
    const { heard } = focusedPane();
    for (let tap = 0; tap < 2; tap++) {
      press(pane as HTMLElement, { key: "Shift", code: "ShiftLeft", shiftKey: true });
      press(pane as HTMLElement, { key: "Shift", code: "ShiftLeft" }, "keyup");
    }
    expect(asked).toEqual([]);
    expect(track().getAttribute("data-view")).toBe("canvas");
    // the Shift taps were the pane's all along
    expect(heard).toEqual(["Shift", "Shift"]);
  });
});

describe("the field under a cover keeps no keys (DESIGN.md §6)", () => {
  it("stops a key aimed at nothing before the canvas's window keymap hears it — chords still run", () => {
    mountFrame();
    // a stand-in for ICE's keymap: the window, bubble phase, any unclaimed key
    const keymap = vi.fn();
    window.addEventListener("keydown", keymap);
    try {
      press(document.body, { key: "Backspace", code: "Backspace" });
      expect(keymap).toHaveBeenCalledTimes(1); // on the canvas it is the canvas's
      to("history");
      press(document.body, { key: "Backspace", code: "Backspace" });
      press(document.body, { key: "z", code: "KeyZ", metaKey: true });
      expect(keymap).toHaveBeenCalledTimes(1);
      // the frame's own chords are the window's capture listeners: still heard
      press(document.body, command("1"));
      expect(asked).toEqual(["canvas"]);
      // and a key aimed at a control in the cover is that control's, as ever
      const control = document.createElement("button");
      host?.querySelector('[data-cover-view="history"]')?.appendChild(control);
      press(control, { key: "Enter" });
      expect(keymap).toHaveBeenCalledTimes(2);
      to("canvas");
      press(document.body, { key: "Backspace", code: "Backspace" });
      expect(keymap).toHaveBeenCalledTimes(3);
    } finally {
      window.removeEventListener("keydown", keymap);
    }
  });
});

describe("⌘ held alone (DESIGN.md §8)", () => {
  it("lights the keys after 400ms, and letting go puts them out", () => {
    vi.useFakeTimers();
    mountFrame();
    press(window, { key: "Meta", metaKey: true });
    act(() => {
      vi.advanceTimersByTime(399);
    });
    expect(track().hasAttribute("data-held")).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(track().getAttribute("data-held")).toBe("true");
    press(window, { key: "Meta" }, "keyup");
    expect(track().hasAttribute("data-held")).toBe(false);
  });

  it("never lights for ⌘C, and a click puts them out", () => {
    vi.useFakeTimers();
    mountFrame();
    press(window, { key: "Meta", metaKey: true });
    press(window, { key: "c", code: "KeyC", metaKey: true });
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(track().hasAttribute("data-held")).toBe(false);
    press(window, { key: "Meta" }, "keyup");
    press(window, { key: "Meta", metaKey: true });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(track().getAttribute("data-held")).toBe("true");
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(track().hasAttribute("data-held")).toBe(false);
  });
});

describe("the cover (DESIGN.md §6)", () => {
  it("leaves retained panels alone during unrelated view changes and key presses", () => {
    const history = vi.fn((active: boolean) => <div data-active={active} />);
    const chat = vi.fn((active: boolean) => <div data-active={active} />);
    host = document.createElement("div");
    root = createRoot(host);
    act(() =>
      root?.render(
        <FielddProvider client={fieldd()}>
          <ViewFrame
            godview={null}
            history={history}
            chat={chat}
            surface={null}
            onSurfaceChange={() => undefined}
          />
        </FielddProvider>,
      ),
    );
    expect(history).not.toHaveBeenCalled();
    expect(chat).not.toHaveBeenCalled();
    to("history");
    to("assistant");
    to("canvas");
    to("godview");
    press(window, command("2"));
    to("canvas");
    expect(history.mock.calls).toEqual([[true], [false]]);
    expect(chat.mock.calls).toEqual([[true], [false]]);
  });

  it("is down on the canvas, and rises with the view it holds", () => {
    mountFrame();
    expect(cover().getAttribute("data-cover")).toBe("down");
    expect(cover().getAttribute("aria-hidden")).toBe("true");
    to("godview");
    expect(cover().getAttribute("data-cover")).toBe("up");
    expect(cover().getAttribute("data-cover-motion")).toBe("rise");
    expect(coverView("godview").getAttribute("data-active")).toBe("true");
    expect(host?.querySelector('[data-testid="godview-content"]')).not.toBeNull();
  });

  it("swaps its content in place between covered views, and keeps it while it lowers", () => {
    mountFrame();
    to("godview");
    to("history");
    expect(cover().getAttribute("data-cover-motion")).toBe("swap");
    expect(coverView("history").getAttribute("data-active")).toBe("true");
    // AR-8c: History's view is the host's slot, drawn on its first open and
    // told it is the view showing
    expect(
      coverView("history")
        .querySelector('[data-testid="history-content"]')
        ?.getAttribute("data-active"),
    ).toBe("true");
    to("canvas");
    expect(cover().getAttribute("data-cover")).toBe("down");
    expect(cover().getAttribute("data-cover-motion")).toBe("lower");
    // what leaves is what was there
    expect(cover().getAttribute("data-view")).toBe("history");
    // …and rising again onto Godview switches the content under the rise
    to("godview");
    expect(cover().getAttribute("data-cover-motion")).toBe("rise");
    expect(cover().getAttribute("data-view")).toBe("godview");
  });

  it("keeps the motion it was given through an unrelated render, so a fade is never cut", () => {
    mountFrame();
    to("godview");
    to("history");
    // a key's dip re-renders the frame mid-swap
    press(window, command("3"));
    expect(cover().getAttribute("data-cover-motion")).toBe("swap");
  });

  it("makes every view that is not showing inert, so no hidden pane keeps the keyboard", () => {
    mountFrame();
    expect(coverView("godview").hasAttribute("inert")).toBe(true);
    expect(coverView("history").hasAttribute("inert")).toBe(true);
    to("godview");
    expect(coverView("godview").hasAttribute("inert")).toBe(false);
    expect(coverView("history").hasAttribute("inert")).toBe(true);
    to("history");
    expect(coverView("godview").hasAttribute("inert")).toBe(true);
    expect(coverView("history").hasAttribute("inert")).toBe(false);
  });
});

describe("the View menu's zoom door (One Frame FR-4, 3b)", () => {
  it("relays the acts the host's menu sends, until the head lets go", () => {
    const sent: { to: ((act: FrameZoomAct) => void) | null } = { to: null };
    installHost("darwin", {
      set: (next) => Promise.resolve({ view: next }),
      onState: () => () => undefined,
      onZoom: (handler) => {
        sent.to = handler;
        return () => {
          sent.to = null;
        };
      },
    });
    const heard: FrameZoomAct[] = [];
    const dispose = subscribeMenuZoom((act) => heard.push(act));
    sent.to?.("in");
    sent.to?.("actual");
    expect(heard).toEqual(["in", "actual"]);
    dispose();
    expect(sent.to).toBeNull();
  });

  it("is quiet, never broken, on a host with no menu bar", () => {
    installHost("darwin", {
      set: (next) => Promise.resolve({ view: next }),
      onState: () => () => undefined,
    });
    expect(() => subscribeMenuZoom(() => undefined)()).not.toThrow();
    installHost(undefined, undefined);
    expect(() => subscribeMenuZoom(() => undefined)()).not.toThrow();
  });
});

describe('a spark that needs you, and a thread unread, from another view (CH-D4, SP-1d; DESIGN.md §8 "Chat\'s list")', () => {
  const AT = "2026-10-31T05:00:00.000Z";
  const vela: SparkSummary = {
    id: "sp-vela0001",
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
  /** What Vela's own run is doing on the board: idle, at work (her turn), or asking you a question. */
  type Doing = "idle" | "working" | "asking";
  const velaRow = (doing: Doing, revision: number): AgentFieldRow => ({
    runtimeRunId: "run-vela",
    revision,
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
    spark: "sp-vela0001",
  });
  let frame: ((payload: unknown, kind: "snapshot" | "delta") => void) | null = null;
  let needs: ((items: readonly NeedsItem[]) => void) | null = null;
  let revision = 0;
  let stop: (() => void) | null = null;
  afterEach(() => {
    act(() => showThread(null));
    stop?.();
    stop = null;
    frame = null;
    needs = null;
  });

  /** One of the needs-you queue's open items for Vela (CP-3): her question, as needs.subscribe says it. */
  const asks = (id: string): NeedsItem => ({
    id,
    kind: "question",
    state: "open",
    from: { name: "Vela", session: "run-vela", spark: "sp-vela0001" },
    spark: "sp-vela0001",
    asked: AT,
    words: "Push the fix?",
    choices: ["Push", "Not now"],
  });

  /** The window's feed over a port the test moves: Vela, doing `doing` from the first reading, and the queue empty —
   * answered with the board, or only when the test says (`late`), as a slower subscribe would. */
  async function feed(doing: Doing, late = false): Promise<void> {
    revision = 1;
    const port: SparksPort = {
      list: async () => [vela],
      watch: async (onFrame) => {
        frame = onFrame;
        onFrame({ revision, rows: [velaRow(doing, revision)] }, "snapshot");
        return () => undefined;
      },
      watchNeeds: async (onItems) => {
        needs = onItems;
        if (!late) onItems([]);
        return () => undefined;
      },
      answer: async () => {
        throw new Error("nothing is answered here");
      },
      // Send's say (TH-1) is not this test's
      say: async () => {
        throw new Error("nothing is said here");
      },
      // the head's Pause (TH-2) is not this test's
      pause: async () => {
        throw new Error("nothing is paused here");
      },
      // a crew card's Stop all (SP-1e4) is not this test's
      terminate: async () => {
        throw new Error("nothing is stopped here");
      },
      // the sparks' stream and a pin (SA-5) are not this test's
      watchSparks: async () => () => undefined,
      pin: async () => {
        throw new Error("nothing is pinned here");
      },
      onReconnected: () => () => undefined,
      open: async () => vela,
    };
    stop = startSparksFeed(port);
    await act(async () => undefined);
  }
  const say = (doing: Doing): Promise<void> =>
    act(async () => {
      const since = revision;
      revision += 1;
      frame?.({ since, revision, upserts: [velaRow(doing, revision)], removed: [] }, "delta");
    });
  /** Vela's thread opened and left, as Chat does while it shows her (ChatView's own call: chat-view.test.tsx). */
  const openVela = (): void => {
    to("assistant");
    act(() => showThread("sp-vela0001"));
    act(() => showThread(null));
    to("godview");
  };
  const note = (): HTMLElement | null => track().querySelector<HTMLElement>(".vf-views-note");
  const dot = (): HTMLElement | null =>
    cell("assistant").querySelector<HTMLElement>(".vf-views-dot");

  it("puts the orange dot on Chat's cell, and says it over the cell for 2.4s when a spark starts to need you", async () => {
    await feed("idle");
    mountFrame();
    to("godview");
    expect(dot()).toBeNull();
    expect(note()).toBeNull();
    vi.useFakeTimers();
    await say("asking");
    expect(dot()?.dataset.mark).toBe("needs");
    expect(cell("assistant").getAttribute("aria-label")).toBe("Chat, a spark needs you");
    expect(note()?.textContent).toBe("Vela needs you");
    expect(note()?.querySelector(".vf-spark-face")).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(2_399);
    });
    expect(note()).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(note()).toBeNull();
    // SP-1d: the dot lasts until you open the thread, even after the need ends
    await say("idle");
    expect(dot()?.dataset.mark).toBe("needs");
    expect(cell("assistant").getAttribute("aria-label")).toBe("Chat, a spark needs you");
    openVela();
    expect(dot()).toBeNull();
    expect(cell("assistant").getAttribute("aria-label")).toBe("Chat");
  });

  it("puts the cyan dot on Chat's cell when a spark's own turn ends off screen, until its thread is opened — and says no note", async () => {
    await feed("idle");
    mountFrame();
    to("godview");
    await say("working");
    // a turn under way is not news
    expect(dot()).toBeNull();
    await say("idle");
    expect(dot()?.dataset.mark).toBe("unread");
    expect(cell("assistant").getAttribute("aria-label")).toBe("Chat, a thread is unread");
    expect(note()).toBeNull();
    // a need outranks it: the one dot is orange while the need's dot stands
    await say("working");
    await say("asking");
    expect(dot()?.dataset.mark).toBe("needs");
    expect(note()?.textContent).toBe("Vela needs you");
    // answered in her pane in Godview, and her turn ends again: still the one orange dot
    await say("working");
    await say("idle");
    expect(dot()?.dataset.mark).toBe("needs");
    // opening the thread reads both
    openVela();
    expect(dot()).toBeNull();
    // a turn that ends while the thread is on screen leaves nothing
    to("assistant");
    act(() => showThread("sp-vela0001"));
    await say("working");
    await say("idle");
    act(() => showThread(null));
    to("godview");
    expect(dot()).toBeNull();
  });

  it("names the unread cell in DESIGN.md's words", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const design = readFileSync(join(here, "../../../DESIGN.md"), "utf8").replace(/\s+/g, " ");
    expect(design).toContain('"Chat, a thread is unread"');
  });

  it("says the note again for a second item from a spark already needing you; the dot stays one dot (CP-3, a reading of CP3-D8)", async () => {
    await feed("idle");
    mountFrame();
    to("godview");
    vi.useFakeTimers();
    await act(async () => needs?.([asks("ny-first00001")]));
    expect(note()?.textContent).toBe("Vela needs you");
    expect(dot()?.dataset.mark).toBe("needs");
    act(() => {
      vi.advanceTimersByTime(2_400);
    });
    expect(note()).toBeNull();
    // her first question still waits; a second is a need of its own, and says so
    await act(async () => needs?.([asks("ny-first00001"), asks("ny-second0001")]));
    expect(note()?.textContent).toBe("Vela needs you");
    expect(track().querySelectorAll(".vf-views-dot")).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(2_400);
    });
    // the same items again, or one answered, is no news
    await act(async () => needs?.([asks("ny-second0001")]));
    expect(note()).toBeNull();
    // her own run blocking while an item waits is a need of its own too
    await say("asking");
    expect(note()?.textContent).toBe("Vela needs you");
  });

  it("says nothing of what the queue's first reading finds, though it answers after the list and the board", async () => {
    await feed("idle", true);
    mountFrame();
    to("godview");
    expect(dot()).toBeNull();
    await act(async () => needs?.([asks("ny-first00001")]));
    // the dot says it; no note was earned
    expect(dot()?.dataset.mark).toBe("needs");
    expect(note()).toBeNull();
    // an item the queue says after that is news
    await act(async () => needs?.([asks("ny-first00001"), asks("ny-second0001")]));
    expect(note()?.textContent).toBe("Vela needs you");
  });

  /** The window's feed over a port whose first ask of the board, or of the queue, is refused as the connection closes
   * under it (retryable, the same fieldd up) while the other two are read; each refused one is asked again once the
   * window's client reconnects (`reconnect`). What stood before the window opened: Vela asking on the board, or her
   * question in the queue. */
  async function refusedFirst(which: "board" | "queue"): Promise<() => Promise<void>> {
    revision = 1;
    const reconnected = new Set<() => void>();
    let refused = true;
    const closed = (): Error => Object.assign(new Error("connection closed"), { retryable: true });
    const port: SparksPort = {
      list: async () => [vela],
      watch: async (onFrame) => {
        if (which === "board" && refused) throw closed();
        frame = onFrame;
        const doing = which === "board" ? "asking" : "idle";
        onFrame({ revision, rows: [velaRow(doing, revision)] }, "snapshot");
        return () => undefined;
      },
      watchNeeds: async (onItems) => {
        if (which === "queue" && refused) throw closed();
        needs = onItems;
        onItems(which === "queue" ? [asks("ny-before00001")] : []);
        return () => undefined;
      },
      answer: async () => {
        throw new Error("nothing is answered here");
      },
      // Send's say (TH-1) is not this test's
      say: async () => {
        throw new Error("nothing is said here");
      },
      // the head's Pause (TH-2) is not this test's
      pause: async () => {
        throw new Error("nothing is paused here");
      },
      // a crew card's Stop all (SP-1e4) is not this test's
      terminate: async () => {
        throw new Error("nothing is stopped here");
      },
      // the sparks' stream and a pin (SA-5) are not this test's
      watchSparks: async () => () => undefined,
      pin: async () => {
        throw new Error("nothing is pinned here");
      },
      onReconnected: (listener) => {
        reconnected.add(listener);
        return () => reconnected.delete(listener);
      },
      open: async () => vela,
    };
    stop = startSparksFeed(port);
    await act(async () => undefined);
    return () =>
      act(async () => {
        refused = false;
        for (const listener of [...reconnected]) listener();
      });
  }

  it("says nothing of what the board's first reading finds, though it comes only after a refusal asked past (CP-3)", async () => {
    const reconnect = await refusedFirst("board");
    mountFrame();
    to("godview");
    expect(dot()).toBeNull();
    await reconnect();
    // Vela was asking before the window first read the board: the dot says it, and no note was earned
    expect(dot()?.dataset.mark).toBe("needs");
    expect(note()).toBeNull();
    // what starts to need you after that is news
    await say("idle");
    await say("asking");
    expect(note()?.textContent).toBe("Vela needs you");
  });

  it("says nothing of what the queue's first reading finds, though it comes only after a refusal asked past (CP-3)", async () => {
    const reconnect = await refusedFirst("queue");
    mountFrame();
    to("godview");
    expect(dot()).toBeNull();
    await reconnect();
    expect(dot()?.dataset.mark).toBe("needs");
    expect(note()).toBeNull();
    await act(async () => needs?.([asks("ny-before00001"), asks("ny-after000001")]));
    expect(note()?.textContent).toBe("Vela needs you");
  });

  it("says nothing of what needed you before the first reading, and nothing at all in Chat", async () => {
    await feed("asking");
    mountFrame();
    to("godview");
    // the dot says it; no note was earned
    expect(dot()).not.toBeNull();
    expect(note()).toBeNull();
    // in Chat the row says it: no dot on the cell that is on, and no note
    to("assistant");
    expect(dot()).toBeNull();
    await say("idle");
    await say("asking");
    expect(note()).toBeNull();
    expect(dot()).toBeNull();
  });
});
