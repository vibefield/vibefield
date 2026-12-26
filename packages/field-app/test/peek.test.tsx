// @vitest-environment happy-dom
/**
 * Search — the Peek, in the window (DESIGN.md §8 "Search — the Peek"; One
 * Frame §23, GV-D8/D9/D10/D3; built for History 2026-10-08, P1). The shipping
 * composition as ChromeLayer holds it — `FramePeek` over this window's fieldd
 * client, beside the frame (cover + line) with History's controller in the
 * cover, the palette and the hand (track HN) on FieldView's one owner of
 * the open surface, and ChromeLayer's ⌘K glue. The rows: the frame's button
 * beside Apps in History (SA-3) with ⌘F printed, opening the popup on
 * Everything; ⌘F as a product chord while History is the view (and only
 * then); Esc and the scrim closing it, the keyboard going back; the words
 * asked of `index.search` unscoped and local, the rows grouped by root with
 * folder · agent and their lines, the matches marked neutral (K1); ↑ ↓ ↵ and
 * a click opening the room AT THE LINE through the room's own `openAt` (the
 * hit's ids, `open-at.ts`); the palette, the hand raised and a change of view
 * folding it; the honest empty and unanswered states and an open quote that
 * asks nothing; Live now's words in History (K9); a narrow window folding the
 * peek (K6); the empty transcript naming ⌘F (K2) and ⌘G walking nothing (K3);
 * and D2 (AR-8): a line inside a delegated thread rides its root's row and
 * opens the room at it. (The search interim's own rows left with it:
 * `history-search.test.tsx`, its D2 row carried over here.)
 *
 * P2 (2026-10-09): the button and ⌘F in Godview too, opening on Live now over
 * the rows Godview's monitor publishes (`find-door.ts`) — GV-D3's filters in
 * the scope row and on the button, a pick doing the view's own select — and,
 * in History, Live now on a feed of the Peek's own, open only while it shows
 * (docket PK5), a pick taking Jump to's path.
 *
 * SE-D1 A "Tokens" (2026-11-06): the scope row retired — the filters that are
 * on are tokens in the field (a × or ⌫ at its start takes one back), + Filter
 * and the small switch stand at the field's end, a typed name offers its
 * filter first in Live now, a run of this Mac's says its profile, and
 * Everything looks through every profile (UM-D28); Live now's tokens, the
 * button's and the stage's filters are one state (SE-D2).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvasEngine } from "@vibecook/ice";
import type {
  AgentProfileSet,
  FrameView,
  FrameViewState,
  ShellCommand,
  ShellPlatform,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import {
  type HistoryPort,
  type HistorySearchResponse,
  monitorParameterDefaults,
  monitorViewFor,
} from "@vibefield/puppeteer-views";
import { act, type ReactElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isCommandPaletteChord, listenForProductChord } from "../src/field/product-chords";
import { onShellPresentationRequest } from "../src/field/shell-presentation";
import { Cards } from "../src/frame/cards/Cards";
import { CardStore } from "../src/frame/cards/cards-store";
import { publishGodviewDeck, resetGodviewDeckDoorForTest } from "../src/frame/deck-door";
import {
  type GodviewFindDoor,
  type LiveFeedSnapshot,
  type LiveFilters,
  type LiveFindAgent,
  type OpenLiveFeed,
  publishGodviewFindDoor,
  resetGodviewFindDoorForTest,
} from "../src/frame/find-door";
import { type FrameSurface, foldSurface } from "../src/frame/frame-surface";
import {
  type LineViewDoor,
  publishGodviewLineDoor,
  resetGodviewLineDoorForTest,
  resetHistoryLineDoorForTest,
} from "../src/frame/line-door";
import { FramePeek } from "../src/frame/Peek";
import { ViewFrame } from "../src/frame/ViewFrame";
import { resetActiveViewForTest, useActiveView } from "../src/frame/view-state";
import { viewKeysOf } from "../src/frame/views";
import { GodviewMonitor } from "../src/godview/GodviewMonitor";
import { GodviewAgentsProvider } from "../src/godview/monitor/GodviewAgentsProvider";
import type { MonitorDoor } from "../src/godview/monitor/remote-door";
import { HistoryView } from "../src/history/HistoryView";
import { getHistoryOpenAt, resetHistoryOpenAtForTest } from "../src/history/open-at";
import { type FieldHost, getHost, setHost } from "../src/host";
import { CommandPalette } from "../src/hud/CommandPalette";
import { type RendererLogger, setRendererLogger } from "../src/logging";
import { scriptedModelBoard } from "./model-board-fixture";

vi.mock("../src/plugin-host/plugin-registry-store", () => ({
  usePluginRegistrySnapshot: () => null,
}));
// The hand's carried layer (W-play's) carries nothing here: the hand stands on the owner.
vi.mock("../src/frame/cards/card-drag", () => ({
  startCardDrag: () => undefined,
  useCarriedCard: () => null,
  getCarriedCard: () => null,
}));
vi.mock("../src/frame/cards/CarriedCardLayer", () => ({ CarriedCardLayer: () => null }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "..", "..", "contracts", "fixtures");
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

const PROJECTS = fixture("index-projects.mesh.json") as { rows: unknown[]; sources: unknown[] };
/** PJ-4 — History's projects (`project.list`) and its keyed listing */
const PJ_PROJECTS = fixture("project-list.valid.json") as { rows: unknown[]; sources: unknown[] };
const KEYED = fixture("index-sessions.keyed.json") as {
  rows: Array<Record<string, unknown>>;
  sources: unknown[];
};
const SESSIONS = { rows: [KEYED.rows[0] as Record<string, unknown>], sources: KEYED.sources };
const SESSION = SESSIONS.rows[0] as Record<string, unknown> & {
  sessionId: string;
  nativeSessionId: string;
  title: string;
  cwd: string;
  activity: { lastAt: number };
};
const EVERYTHING = fixture("index-search-result.everything.json") as {
  hits: Array<Record<string, unknown>>;
};
const RECENT = fixture("index-recent.valid.json") as { rows: Array<{ title?: string }> };

/** The room's session — in the room's meta, so a pick can land there — as
 * `index.search` now carries its root's facts. */
const ROOT_FACTS = {
  rootSessionId: SESSION.sessionId,
  nativeSessionId: SESSION.nativeSessionId,
  title: SESSION.title,
  cwd: SESSION.cwd,
  projectId: "p-4f1c2a9e",
  provider: "claude",
  // PJ-4 — the root's PJ project, the join column fieldd adds to a hit
  projectKey: "p1:k7m2q9x4c3v8b6n1z5r0t2w4y6a8",
};

/** "catalog": two lines of the room's session (one root, one row), and a
 * session the room does not hold (the fixture's dry run). */
const CATALOG_HITS = [
  {
    sessionId: SESSION.sessionId,
    ...ROOT_FACTS,
    timelineId: "tl-77",
    kind: "agent",
    at: SESSION.activity.lastAt,
    snippet: "the [catalog] travels; the transcripts stay home",
  },
  {
    sessionId: SESSION.sessionId,
    ...ROOT_FACTS,
    timelineId: "tl-60",
    kind: "user",
    at: SESSION.activity.lastAt - 600_000,
    snippet: "why does the [catalog] lag",
  },
  { ...EVERYTHING.hits[2], snippet: "the dry run moved the [catalog] in 41 s" },
];

const ANSWERED = (hits: unknown[], clipped = false) => ({
  answered: true,
  state: { readiness: "ready", canonicalReady: true },
  hits,
  clipped,
});

let publish: ((state: FrameViewState) => void) | null = null;
let root: Root | null = null;
let host: HTMLElement | null = null;
let dispose: (() => void) | null = null;
let surfaceNow: FrameSurface | null = null;
/** Every view the frame asked the shell for. */
let viewAsked: FrameView[] = [];

beforeAll(async () => {
  await import("../src/history/HistoryRoomView");
}, 60_000);

function hostOn(platform: ShellPlatform): void {
  setHost({
    logger: {} as RendererLogger,
    getConnection: () => Promise.resolve({ port: 1, token: "t" }),
    onPrepareClose: () => () => undefined,
    completeClose: () => undefined,
    platform,
    view: {
      set: (next) => {
        viewAsked.push(next);
        return Promise.resolve({ view: next });
      },
      onState: (handler) => {
        publish = handler;
        return () => {
          publish = null;
        };
      },
    },
  } as FieldHost);
}

beforeEach(() => {
  resetGodviewDeckDoorForTest();
  resetActiveViewForTest();
  resetGodviewLineDoorForTest();
  resetHistoryLineDoorForTest();
  resetHistoryOpenAtForTest();
  resetGodviewFindDoorForTest();
  publish = null;
  surfaceNow = null;
  viewAsked = [];
  window.localStorage.clear();
  // N4 (a): Godview's monitor keeps its filters here for the run
  window.sessionStorage.clear();
  setRendererLogger({
    child: () => ({ error: () => undefined, info: () => undefined }) as unknown as RendererLogger,
    error: () => undefined,
  } as unknown as RendererLogger);
  hostOn("darwin");
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  dispose?.();
  root = null;
  host = null;
  dispose = null;
  Reflect.deleteProperty(window, "innerWidth");
});

/** fieldd, scripted: History's doors as AR-8b answers them, and the Peek's
 * three — the words (by query), your latest sessions, the projects. */
function fieldd(
  search: (params: Record<string, unknown>) => unknown = () => ANSWERED(CATALOG_HITS),
  threads: unknown[] = [],
) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  return {
    status: "ready",
    onStatusChange: () => () => undefined,
    calls,
    async request(method: string, params: Record<string, unknown> = {}) {
      calls.push({ method, params });
      switch (method) {
        // the Peek's dropdown still names rosetta's projects (its own port)
        case "index.projects":
          return { rows: [PROJECTS.rows[0]], sources: PROJECTS.sources };
        // PJ-4 — History's room lists fieldd's
        case "project.list":
          return { rows: [PJ_PROJECTS.rows[0]], sources: PJ_PROJECTS.sources, groupingVersion: 2 };
        case "project.figures":
          return fixture("project-figures.valid.json");
        case "index.sessions":
          return SESSIONS;
        case "index.threads":
          return { rows: threads };
        case "index.status":
          return fixture("index-status.valid.json");
        case "index.project":
          return { ...fixture("index-project.valid.json"), projectId: "p-4f1c2a9e" };
        case "index.search":
          return search(params);
        case "index.recent":
          return RECENT;
        case "index.session":
          return { session: { ...SESSION, profileId: "claude:9a3d" } };
        case "agent.providers":
          return fixture("agent-providers.valid.json");
        default:
          throw Object.assign(new Error(`${method} is not scripted`), { kind: "NOT_FOUND" });
      }
    },
    async subscribe(method: string, params: Record<string, unknown>) {
      calls.push({ method, params });
      return {
        subId: "sub-1",
        snapshot: { snapshot: { epoch: "changes-local-1", revision: 0, rows: [] } },
        unsubscribe: () => undefined,
      };
    },
  };
}

/** The window as ChromeLayer holds History and its search: FieldView's one
 * owner of the open surface, the frame with History's controller in the
 * cover, the palette and the hand on the same value, ⌘K's glue, and the
 * frame's Peek over the window's client. */
function mount(
  client: ReturnType<typeof fieldd>,
  opts: { openLiveFeed?: OpenLiveFeed; godview?: ReactElement } = {},
): void {
  const engine = createCanvasEngine({});
  const cards = new CardStore(() => 0);
  dispose = () => engine.dispose();
  function Owner(): ReactElement {
    const [surface, setSurface] = useState<FrameSurface | null>(null);
    const view = useActiveView();
    const [keys] = useState(() => viewKeysOf(getHost().platform));
    surfaceNow = surface;
    useEffect(
      () =>
        listenForProductChord(isCommandPaletteChord, () =>
          setSurface(surface === "palette" ? null : "palette"),
        ),
      [surface],
    );
    return (
      <FielddProvider client={client as unknown as FielddClient}>
        <FramePeek
          view={view}
          keys={keys}
          surface={surface}
          onSurfaceChange={setSurface}
          {...(opts.openLiveFeed !== undefined ? { openLiveFeed: opts.openLiveFeed } : {})}
        />
        <ViewFrame
          godview={opts.godview ?? <div data-testid="godview-content" />}
          history={(active) => <HistoryView active={active} />}
          surface={surface}
          onSurfaceChange={setSurface}
        />
        <CommandPalette
          ce={engine}
          open={surface === "palette"}
          onClose={() => setSurface(foldSurface(surface, "palette"))}
          windowId="field"
          view={view}
          keys={keys}
          onAct={() => undefined}
        />
        <Cards store={cards} host={{}} surface={surface} onSurfaceChange={setSurface} />
      </FielddProvider>
    );
  }
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root?.render(<Owner />));
}

function to(view: FrameView): void {
  act(() => publish?.({ view }));
}

async function until<T>(read: () => T | null | undefined, label: string, ms = 5_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value !== null && value !== undefined && value !== false) return value;
    if (Date.now() > deadline) throw new Error(`until: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

const slot = (): HTMLElement | null =>
  host?.querySelector<HTMLElement>('[data-cover-view="history"]') ?? null;
const button = (): HTMLButtonElement | null =>
  host?.querySelector<HTMLButtonElement>(".vf-peek-button") ?? null;
const pop = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('.vf-peek-pop[role="dialog"]');
const field = (): HTMLInputElement | null =>
  pop()?.querySelector<HTMLInputElement>(".vf-peek-field input") ?? null;
const options = (): HTMLElement[] => [
  ...(pop()?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
];
const foot = (): string => pop()?.querySelector(".vf-peek-said")?.textContent ?? "";
/** SE-D1 — the field's tokens by name, a token's ×, + Filter, and its menu. */
const tokens = (): string[] =>
  [...(pop()?.querySelectorAll(".vf-peek-field-token-label") ?? [])].map(
    (label) => label.textContent ?? "",
  );
const tokenClear = (name: string): HTMLButtonElement | null =>
  pop()?.querySelector<HTMLButtonElement>(
    `.vf-peek-field-token-clear[aria-label="Remove ${name}"]`,
  ) ?? null;
const filterButton = (): HTMLButtonElement | null =>
  pop()?.querySelector<HTMLButtonElement>('[data-peek-dd="filter"] .vf-peek-filter') ?? null;
const eyebrows = (): string[] =>
  [...(pop()?.querySelectorAll(".vf-peek-menu .vf-menu-eye") ?? [])].map(
    (eye) => eye.textContent ?? "",
  );
/** + Filter's groups as assistive tech hears them: each a group named by its
 * eyebrow, holding its own radio set — one checked row each. */
const menuGroups = (): Array<[string | null, number]> =>
  [...(pop()?.querySelectorAll('.vf-peek-menu [role="group"]') ?? [])].map(
    (group): [string | null, number] => [
      group.getAttribute("aria-label"),
      group.querySelectorAll('[aria-checked="true"]').length,
    ],
  );
const menuRows = (): HTMLButtonElement[] => [
  ...(pop()?.querySelectorAll<HTMLButtonElement>(".vf-peek-menu .vf-menu-row") ?? []),
];
const menuRow = (label: string): HTMLButtonElement | undefined =>
  menuRows().find(
    (row) =>
      row.getAttribute("role") === "menuitemradio" &&
      row.querySelector(".vf-menu-label")?.textContent === label,
  );

/** A key as a person presses it, aimed at `target`; answers the event. */
function press(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function typeInto(input: HTMLInputElement, text: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** ⌘3, and the room's rows in it. */
async function openHistory(): Promise<void> {
  to("history");
  // a row with a host act (H4) is a box, not a button: any project row will do
  await until(() => slot()?.querySelector(".ah-project-list-item"), "the room's rows");
}

/** The frame's button, pressed; answers the popup's field. */
async function openPeek(): Promise<HTMLInputElement> {
  const at = await until(button, "the frame's search button");
  act(() => at.click());
  await until(pop, "the popup");
  return await until(field, "the popup's field");
}

/** "catalog", typed and answered. */
async function searchCatalog(input: HTMLInputElement): Promise<void> {
  typeInto(input, "catalog");
  await until(() => (options().length === 2 ? true : null), "two rows for “catalog”");
}

describe("Search — the Peek, in History (GV-D8/D9/D10)", () => {
  it("the frame's button stands in the head in History with ⌘F printed, opens the popup on Everything over your latest sessions, and Esc gives the keyboard back", async () => {
    mount(fieldd());
    // not on the canvas; in the views that search, History and Godview (P2)
    expect(button()).toBeNull();
    to("godview");
    expect(button()).not.toBeNull();
    await openHistory();
    const at = button();
    expect(at?.querySelector("kbd")?.textContent).toBe("⌘F");
    expect(at?.getAttribute("aria-keyshortcuts")).toBe("Meta+F");
    expect(at?.getAttribute("aria-haspopup")).toBe("dialog");
    act(() => at?.focus());
    const input = await openPeek();
    expect(surfaceNow).toBe("search");
    // drawn on the document's body, outside the window's tree, over the scrim
    expect(pop()?.closest(".vf-peek")?.parentElement).toBe(document.body);
    expect(document.querySelector('.vf-peek[data-open="true"] .vf-peek-scrim')).not.toBeNull();
    expect(pop()?.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(input);
    // Everything, History's own scope (GV-D9)
    expect(pop()?.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe(
      "Everything",
    );
    expect(input.placeholder).toBe("Search your whole agentic past…");
    // before a word: your latest sessions, newest first
    await until(() => (options().length === RECENT.rows.length ? true : null), "latest sessions");
    expect(options()[0]?.querySelector(".vf-peek-title")?.textContent).toBe(RECENT.rows[0]?.title);
    expect(foot()).toBe("Your latest sessions · every word you type must match");
    // esc printed on close, ↵ printed on Open
    expect(pop()?.querySelector(".vf-peek-esc kbd")?.textContent).toBe("esc");
    expect(pop()?.querySelector(".vf-peek-open")?.textContent).toBe("Open the session↵");
    press(input, { key: "Escape" });
    expect(surfaceNow).toBeNull();
    expect(pop()).toBeNull();
    expect(document.querySelector('.vf-peek[data-open="false"]')).not.toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("⌘F opens it while Godview or History is the view and puts the caret back while it is open — and is left alone on the canvas", async () => {
    mount(fieldd());
    expect(press(document.body, { key: "f", metaKey: true }).defaultPrevented).toBe(false);
    expect(surfaceNow).toBeNull();
    to("godview");
    // P2: Godview's own Find left; the Peek takes ⌘F there, opening on Live now
    expect(press(document.body, { key: "f", metaKey: true }).defaultPrevented).toBe(true);
    expect(surfaceNow).toBe("search");
    expect(pop()?.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe(
      "Live now",
    );
    press(await until(field, "Godview's popup field"), { key: "Escape" });
    expect(surfaceNow).toBeNull();
    await openHistory();
    // not the key: the other platform's modifier, ⇧ or ⌥ with it
    expect(press(document.body, { key: "f", ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press(document.body, { key: "f", metaKey: true, shiftKey: true }).defaultPrevented).toBe(
      false,
    );
    expect(surfaceNow).toBeNull();
    expect(press(document.body, { key: "f", metaKey: true }).defaultPrevented).toBe(true);
    expect(surfaceNow).toBe("search");
    const input = await until(field, "the popup's field");
    expect(document.activeElement).toBe(input);
    // the caret wandered (to close); ⌘F brings it back, and the popup stays
    const close = pop()?.querySelector<HTMLButtonElement>(".vf-peek-esc");
    act(() => close?.focus());
    expect(document.activeElement).toBe(close);
    expect(press(close ?? document.body, { key: "f", metaKey: true }).defaultPrevented).toBe(true);
    expect(surfaceNow).toBe("search");
    expect(document.activeElement).toBe(input);
  });

  it("asks index.search for Everything — unscoped, this desktop's — and draws a row per session: folder · agent, its lines, the matches marked neutral (K1)", async () => {
    const client = fieldd();
    mount(client);
    await openHistory();
    const input = await openPeek();
    await searchCatalog(input);
    const asked = client.calls.filter((call) => call.method === "index.search");
    expect(asked.at(-1)?.params).toEqual({ q: "catalog", limit: 300, scope: "local" });
    const [first, second] = options();
    // one root, one row: its title, folder · agent, two lines newest first
    expect(first?.querySelector(".vf-peek-title")?.textContent).toBe(SESSION.title);
    expect(first?.querySelector(".vf-peek-sub")?.textContent).toBe("vibe-field · Claude Code");
    expect(
      [...(first?.querySelectorAll(".vf-peek-ev") ?? [])].map((line) => [
        line.querySelector(".vf-peek-who")?.textContent,
        line.querySelector(".vf-peek-tx")?.textContent,
      ]),
    ).toEqual([
      ["agent", "the catalog travels; the transcripts stay home"],
      ["you", "why does the catalog lag"],
    ]);
    expect([...(first?.querySelectorAll("mark") ?? [])].map((mark) => mark.textContent)).toEqual([
      "catalog",
      "catalog",
    ]);
    expect(second?.querySelector(".vf-peek-sub")?.textContent).toBe("scratch · Claude Code");
    expect(foot()).toBe("2 sessions · 3 lines matched");
    expect(first?.getAttribute("aria-selected")).toBe("true");
    expect(field()?.getAttribute("aria-activedescendant")).toBe(first?.id);
    // the peek (PK3): the hot session under its facts, read by the room's own
    // reader at the matched line, over the window's History ports
    const peek = pop()?.querySelector(".vf-peek-past");
    expect(peek?.querySelector(".vf-peek-past-head b")?.textContent).toBe(SESSION.title);
    await until(() => peek?.querySelector(".vf-peek-reader .ah-reader"), "the room's reader");
    expect(peek?.querySelectorAll(".vf-peek-past-line")).toHaveLength(0);
    // K1 through the reader's own tokens: neutral, never the select blue
    const host = readFileSync(join(HERE, "..", "src", "history", "history-host.css"), "utf8");
    const reader = host.match(/^\.vf-peek-reader \{([^}]*)\}/mu)?.[1] ?? "";
    expect(reader).toContain(
      "--ah-match: color-mix(in srgb, var(--vf-text-primary) 11%, transparent);",
    );
    expect(reader).toContain("--ah-match-weight: 600;");
    expect(reader).not.toMatch(/--vf-select|--vf-orange/u);
    expect(pop()?.querySelector(".vf-peek-open")?.textContent).toBe("Open at the line↵");
    // K1 — a match is neutral: the text's own ink, never orange or the select blue
    const css = readFileSync(join(HERE, "..", "src", "frame", "peek.css"), "utf8");
    const mark = css.match(/^\.vf-peek-pop mark \{([^}]*)\}/mu)?.[1] ?? "";
    expect(mark).toContain("color: var(--vf-text-primary);");
    expect(mark).toContain("var(--vf-text-primary) 11%");
    // (a live run's state dot is the one orange — waiting, §2.5 — and never a match)
    expect(css.match(/--vf-orange/gu)?.length).toBe(1);
    const ink = css.replace(/^\.vf-peek-dot\[data-state="blocked"\] \{[^}]*\}/mu, "");
    expect(ink).not.toMatch(/--vf-orange|--vf-select\)\s*\d|#[\da-f]{3,8}\b/iu);
  });

  it("↑ ↓ move the hot row and ↵ opens it: the popup folds and History's room opens at the line — the hit's own ids, through the room's openAt", async () => {
    mount(fieldd());
    await openHistory();
    const input = await openPeek();
    await searchCatalog(input);
    press(input, { key: "ArrowDown" });
    expect(options()[1]?.getAttribute("aria-selected")).toBe("true");
    expect(pop()?.querySelector(".vf-peek-past-head b")?.textContent).toBe("Migration dry run");
    press(input, { key: "ArrowDown" });
    expect(options()[1]?.getAttribute("aria-selected")).toBe("true");
    press(input, { key: "ArrowUp" });
    expect(options()[0]?.getAttribute("aria-selected")).toBe("true");
    expect(slot()?.querySelector(".ah-col--measure")?.textContent).toContain("No session open");
    press(input, { key: "Enter" });
    expect(surfaceNow).toBeNull();
    expect(pop()).toBeNull();
    // the place, as the door hands it to the room: the newest matched line
    expect(getHistoryOpenAt()).toEqual({ sessionId: SESSION.sessionId, timelineId: "tl-77" });
    await until(
      () =>
        slot()?.querySelector(".ah-col--measure")?.textContent?.includes("No session open")
          ? null
          : true,
      "the room opening the picked session",
    );
  }, 20_000);

  it("a click on a row opens it, Open opens the hot one, and a click on the scrim only closes", async () => {
    mount(fieldd());
    await openHistory();
    let input = await openPeek();
    await searchCatalog(input);
    act(() => options()[1]?.click());
    expect(surfaceNow).toBeNull();
    expect(getHistoryOpenAt()).toEqual({ sessionId: "ses-c2d0", timelineId: "tl-9" });
    const first = getHistoryOpenAt();

    input = await openPeek();
    // the words stay between opens (the kit's); the list is the answer again
    expect(input.value).toBe("catalog");
    await until(() => (options().length === 2 ? true : null), "the rows again");
    act(() => pop()?.querySelector<HTMLButtonElement>(".vf-peek-open")?.click());
    expect(getHistoryOpenAt()).toEqual({ sessionId: SESSION.sessionId, timelineId: "tl-77" });
    // a fresh object per pick, so the room's effect opens it again
    expect(getHistoryOpenAt()).not.toBe(first);

    await openPeek();
    const before = getHistoryOpenAt();
    act(() => {
      document.querySelector<HTMLElement>(".vf-peek-scrim")?.click();
    });
    expect(surfaceNow).toBeNull();
    expect(getHistoryOpenAt()).toBe(before);
  });

  it("one surface at a time: ⌘K over the Peek opens the palette, ⌘F over the palette opens the Peek, the hand raised folds it, and a change of view folds it", async () => {
    mount(fieldd());
    await openHistory();
    const input = await openPeek();
    expect(press(input, { key: "k", metaKey: true }).defaultPrevented).toBe(true);
    expect(surfaceNow).toBe("palette");
    expect(pop()).toBeNull();
    expect(host?.querySelector('[role="dialog"][aria-label="Command palette"]')).not.toBeNull();
    expect(
      press(document.activeElement ?? document.body, { key: "f", metaKey: true }).defaultPrevented,
    ).toBe(true);
    expect(surfaceNow).toBe("search");
    // the palette folds (after its own fade)
    await until(
      () => (host?.querySelector('[role="dialog"][aria-label="Command palette"]') ? null : true),
      "the palette folded by ⌘F",
    );
    // the hand, raised by ⇧⌘V from the Peek's own field, folds the Peek
    press(document.activeElement ?? document.body, { key: "V", metaKey: true, shiftKey: true });
    expect(surfaceNow).toBe("cards");
    expect(pop()).toBeNull();
    // …and opening the Peek lowers the hand, whose Esc then is not in the way
    const again = await openPeek();
    expect(host?.querySelector(".vf-cards")?.hasAttribute("data-raised")).toBe(false);
    press(again, { key: "Escape" });
    expect(surfaceNow).toBeNull();
    // a change of view folds it
    await openPeek();
    to("godview");
    await until(() => (surfaceNow === null ? true : null), "the Peek folded by ⌘2");
    expect(pop()).toBeNull();
  });

  /** The foot has left `before` and is not the ask in flight: an answer, or a refusal, has come. */
  const settledFrom = (before: string): boolean =>
    foot() !== before && foot() !== "Searching your past…";

  it("says, where the list would be, an index with no answer and a door that refused — in Search's words (IS-282-7)", async () => {
    const building = fixture("index-search-result.building.json");
    const client = fieldd((params) => {
      if (params["q"] === "zeppelin") return ANSWERED([]);
      if (params["q"] === "catalog building") return building;
      if (params["q"] === "refused") throw new Error("the agent index answered 500");
      return ANSWERED(CATALOG_HITS);
    });
    mount(client);
    await openHistory();
    const input = await openPeek();
    // an answer with nothing in it first, so the list is empty when the index cannot answer
    typeInto(input, "zeppelin");
    await until(() => (foot() === "0 sessions · 0 lines matched" ? true : null), "the answer");
    const answered = foot();
    typeInto(input, "catalog building");
    await until(() => (settledFrom(answered) ? true : null), "the unanswered foot");
    expect(pop()?.querySelector(".vf-peek-none")?.textContent).toBe(
      "Search is getting ready · 21%.",
    );
    const unanswered = foot();
    typeInto(input, "refused");
    await until(() => (settledFrom(unanswered) ? true : null), "the refusal");
    expect(pop()?.querySelector(".vf-peek-none")?.textContent).toBe(
      "Search isn't available right now.",
    );
  });

  it("says what it found in words: nothing matching, an index with no answer (keeping what it showed), a door that refused — and an open quote asks nothing", async () => {
    const building = fixture("index-search-result.building.json");
    const client = fieldd((params) => {
      if (params["q"] === "zeppelin") return ANSWERED([]);
      if (params["q"] === "catalog building") return building;
      if (params["q"] === "refused") throw new Error("the agent index answered 500");
      return ANSWERED(CATALOG_HITS);
    });
    mount(client);
    await openHistory();
    const input = await openPeek();
    typeInto(input, "zeppelin");
    await until(() => (foot() === "0 sessions · 0 lines matched" ? true : null), "the answer");
    expect(pop()?.querySelector(".vf-peek-none")?.textContent).toBe(
      "Nothing in your past holds every word of “zeppelin”. Try fewer words, or a phrase in quotes.",
    );
    await searchCatalog(input);
    // unanswered: the rows it showed stay, and the foot says why
    const answered = foot();
    typeInto(input, "catalog building");
    await until(() => (settledFrom(answered) ? true : null), "the unanswered foot");
    expect(foot()).toBe("Search is getting ready · 21%");
    expect(options()).toHaveLength(2);
    const unanswered = foot();
    typeInto(input, "refused");
    await until(() => (settledFrom(unanswered) ? true : null), "the refusal");
    expect(foot()).toBe("Search isn't available right now");
    // a quote still open asks nothing
    const asked = client.calls.filter((call) => call.method === "index.search").length;
    typeInto(input, '"cargo te');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(foot()).toBe("Close the quote to search for the phrase");
    expect(client.calls.filter((call) => call.method === "index.search").length).toBe(asked);
    typeInto(input, '"cargo test"');
    await until(
      () =>
        client.calls.some(
          (call) => call.method === "index.search" && call.params["q"] === '"cargo test"',
        ),
      "the closed phrase, asked whole",
    );
  });

  it("+ Filter narrows Everything — a project, a side (asked of the index), an agent — each a token in the field that its × or ⌫ takes back, and Esc closes the menu before the popup (SE-D1)", async () => {
    const client = fieldd();
    mount(client);
    await openHistory();
    const input = await openPeek();
    await searchCatalog(input);
    // the field's end: + Filter, then the small switch; no token, and no scope row
    expect(pop()?.querySelector(".vf-peek-fend")?.textContent).toBe("FilterLive nowEverything");
    expect(pop()?.querySelector(".vf-peek-scope")).toBeNull();
    expect(tokens()).toEqual([]);
    act(() => filterButton()?.click());
    expect(filterButton()?.getAttribute("aria-expanded")).toBe("true");
    expect(pop()?.querySelector('[role="menu"]')?.getAttribute("aria-label")).toBe("Filter");
    expect(eyebrows()).toEqual(["Projects", "Said by", "Agents"]);
    expect(
      menuRows()
        .slice(0, 5)
        .map((row) => [row.textContent, row.getAttribute("aria-checked")]),
    ).toEqual([
      ["Every project", "true"],
      ["vibe-field", "false"],
      ["Prompts and replies", "true"],
      ["Prompts only", "false"],
      ["Replies only", "false"],
    ]);
    expect(menuRows()[5]?.textContent).toBe("Any agent");
    // Esc folds the menu first, and the popup stays
    press(input, { key: "Escape" });
    expect(pop()?.querySelector('[role="menu"]')).toBeNull();
    expect(surfaceNow).toBe("search");
    // the project: rows outside it leave, and the field wears it
    act(() => filterButton()?.click());
    act(() => menuRow("vibe-field")?.click());
    expect(pop()?.querySelector('[role="menu"]')).toBeNull();
    expect(tokens()).toEqual(["vibe-field"]);
    expect(options()).toHaveLength(1);
    // the side: asked of the index
    act(() => filterButton()?.click());
    act(() => menuRow("Prompts only")?.click());
    await until(
      () =>
        client.calls.some(
          (call) => call.method === "index.search" && call.params["kind"] === "user",
        ),
      "the side asked of the index",
    );
    expect(tokens()).toEqual(["vibe-field", "Prompts only"]);
    // the agent: Codex holds none of these rows, and the empty body names the filters
    act(() => filterButton()?.click());
    act(() => menuRow("Codex")?.click());
    expect(tokens()).toEqual(["vibe-field", "Prompts only", "Codex"]);
    await until(() => (options().length === 0 ? true : null), "no row left");
    expect(pop()?.querySelector(".vf-peek-none")?.textContent).toMatch(
      /^Nothing the filters keep holds every word of “catalog”/u,
    );
    // ⌫ with the caret at the field's start and nothing selected takes the last token back
    act(() => input.setSelectionRange(0, 0));
    expect(press(input, { key: "Backspace" }).defaultPrevented).toBe(true);
    expect(tokens()).toEqual(["vibe-field", "Prompts only"]);
    expect(input.value).toBe("catalog");
    // the caret stays at the start, so the next ⌫ takes the next token, never a letter
    expect(input.selectionStart).toBe(0);
    expect(press(input, { key: "Backspace" }).defaultPrevented).toBe(true);
    expect(tokens()).toEqual(["vibe-field"]);
    expect(input.value).toBe("catalog");
    // anywhere else in the words, ⌫ is the words'
    act(() => input.setSelectionRange(7, 7));
    expect(press(input, { key: "Backspace" }).defaultPrevented).toBe(false);
    expect(tokens()).toEqual(["vibe-field"]);
    // a token's × takes its one filter back, and the caret goes back to the field
    act(() => tokenClear("vibe-field")?.click());
    expect(tokens()).toEqual([]);
    expect(document.activeElement).toBe(input);
    await until(() => (options().length === 2 ? true : null), "both rows again");
    // the menu's three radio sets: each a group of its own, named as its eyebrow says it
    act(() => filterButton()?.click());
    expect(menuGroups()).toEqual([
      ["Projects", 1],
      ["Said by", 1],
      ["Agents", 1],
    ]);
  });

  it("Live now, in History, is live while it shows (PK5): the feed opens with the tab and closes on a change of scope, the popup's close, a change of view and unmount", async () => {
    const feed = liveFeedFake();
    mount(fieldd(), { openLiveFeed: feed.open });
    await openHistory();
    let input = await openPeek();
    // Everything, History's own: no feed
    expect(feed.live()).toBe(0);
    liveNowTab();
    expect(feed.live()).toBe(1);
    expect(input.placeholder).toBe("Words said in a live session, a folder, an agent…");
    expect(foot()).toBe("Asking what runs…");
    feed.push({ runs: LIVE_RUNS, state: { kind: "live" } });
    await until(() => (options().length === 2 ? true : null), "two live rows");
    expect(foot()).toBe("2 live sessions, waiting first");
    // waiting first; where a peer's run runs (K10); in History the filters are
    // Godview's, so Live now draws no token, no + Filter and no profile (SE-D2)
    expect(options().map((row) => row.querySelector(".vf-peek-title")?.textContent)).toEqual([
      "deploy",
      "vibe-field",
    ]);
    expect(options()[0]?.querySelector(".vf-peek-when")?.textContent).toBe("waiting");
    expect(options()[0]?.querySelector(".vf-peek-os")?.textContent).toBe("studio");
    expect(filterButton()).toBeNull();
    expect(tokens()).toEqual([]);
    expect(pop()?.querySelector(".vf-peek-prof")).toBeNull();
    // K9's words retired with the feed
    expect(pop()?.textContent).not.toContain("searched in Godview");
    // a change of scope closes it, Live now opens it again
    everythingTab();
    expect(feed.live()).toBe(0);
    liveNowTab();
    expect(feed.live()).toBe(1);
    // the popup's close closes it
    press(input, { key: "Escape" });
    expect(feed.live()).toBe(0);
    // each open starts on Everything again (GV-D9) — and opens nothing
    input = await openPeek();
    expect(pop()?.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe(
      "Everything",
    );
    expect(feed.live()).toBe(0);
    // a change of view folds the popup, and closes the feed with it
    liveNowTab();
    expect(feed.live()).toBe(1);
    to("canvas");
    await until(() => (surfaceNow === null ? true : null), "the popup folded by the view");
    expect(feed.live()).toBe(0);
    // unmount closes it
    await openHistory();
    await openPeek();
    liveNowTab();
    expect(feed.live()).toBe(1);
    act(() => root?.unmount());
    root = null;
    expect(feed.live()).toBe(0);
    expect(feed.opened()).toBe(4);
  });

  it("History's Live now asks rosetta through its own feed, and a pick takes Jump to's path — Godview, and the deck reveals the run's pane", async () => {
    const feed = liveFeedFake();
    const reveal = vi.fn(async () => ({ state: "opened" as const }));
    publishGodviewLineDoor({ canPlace: true, reveal } as unknown as LineViewDoor);
    mount(fieldd(), { openLiveFeed: feed.open });
    await openHistory();
    const input = await openPeek();
    liveNowTab();
    feed.push({ runs: LIVE_RUNS, state: { kind: "live" } });
    typeInto(input, "catalog");
    await until(() => (options().length === 1 ? true : null), "the run whose words matched");
    expect(feed.searched.at(-1)).toMatchObject({
      query: "catalog",
      nativeSessionIds: ["native-local"],
      prefix: true,
    });
    expect(options()[0]?.querySelector(".vf-peek-tx")?.textContent).toBe("the catalog doors");
    expect(foot()).toBe("1 session · 1 line matched");
    expect(pop()?.querySelector(".vf-peek-open")?.textContent).toBe("Open in the terminals↵");
    press(input, { key: "Enter" });
    expect(surfaceNow).toBeNull();
    await until(() => (reveal.mock.calls.length > 0 ? true : null), "the deck's reveal");
    expect(viewAsked).toEqual(["godview"]);
    expect(reveal).toHaveBeenCalledExactlyOnceWith("pty-local");
    expect(feed.live()).toBe(0);
  });

  it("says ON THE LINE when a live pick could not be shown — in Jump to's words, never only a log line", async () => {
    const feed = liveFeedFake();
    const reveal = vi.fn(async () => ({
      state: "refused" as const,
      reason: "its pane is gone from the deck",
    }));
    publishGodviewLineDoor({ canPlace: true, reveal } as unknown as LineViewDoor);
    mount(fieldd(), { openLiveFeed: feed.open });
    await openHistory();
    const input = await openPeek();
    liveNowTab();
    feed.push({ runs: LIVE_RUNS, state: { kind: "live" } });
    await until(() => (options().length === 2 ? true : null), "the live rows");
    press(input, { key: "ArrowDown" });
    press(input, { key: "Enter" });
    expect(surfaceNow).toBeNull();
    const note = await until(
      () => host?.querySelector(".vf-line-note")?.textContent,
      "the line's note",
    );
    expect(note).toBe("Could not jump — its pane is gone from the deck");
    expect(reveal).toHaveBeenCalledExactlyOnceWith("pty-local");
  });

  it("History's Live now with nothing matching offers everything for the words, keeping them", async () => {
    const feed = liveFeedFake();
    mount(fieldd(), { openLiveFeed: feed.open });
    await openHistory();
    const input = await openPeek();
    liveNowTab();
    feed.push({ runs: LIVE_RUNS, state: { kind: "live" } });
    typeInto(input, "zzz");
    await until(() => pop()?.querySelector(".vf-peek-none p")?.textContent, "the empty sentence");
    expect(pop()?.querySelector(".vf-peek-none p")?.textContent).toBe(
      "No live session holds every word of “zzz”.",
    );
    act(() => pop()?.querySelector<HTMLButtonElement>(".vf-peek-widen")?.click());
    expect(pop()?.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe(
      "Everything",
    );
    expect(field()?.value).toBe("zzz");
    expect(feed.live()).toBe(0);
  });

  it("a narrow window (K6): the popup clamps 24 clear of each side, the peek folds and the list fills", async () => {
    Object.defineProperty(window, "innerWidth", { value: 600, configurable: true });
    mount(fieldd());
    await openHistory();
    const input = await openPeek();
    await searchCatalog(input);
    expect(pop()?.style.width).toBe("552px");
    // its height, lent to + Filter's menu so the menu stays inside it (peek.css)
    expect(pop()?.style.getPropertyValue("--vf-peek-h")).toBe(pop()?.style.height);
    expect(pop()?.style.height).toMatch(/^\d+px$/u);
    expect(pop()?.getAttribute("data-folded")).toBe("true");
    expect(pop()?.querySelector(".vf-peek-split")?.getAttribute("data-folded")).toBe("true");
    expect(pop()?.querySelector(".vf-peek-past")).toBeNull();
    // the window grows back: the peek returns
    Object.defineProperty(window, "innerWidth", { value: 1180, configurable: true });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(pop()?.style.width).toBe("900px");
    expect(pop()?.querySelector(".vf-peek-past")).not.toBeNull();
  });

  it("the field's tokens ellipsize in a narrow popup while the words keep 120, and the tokens, + Filter, the small switch and the offer carry no motion of their own — reduced motion has nothing to take (SE-D1; DESIGN.md §6, §8)", () => {
    const css = readFileSync(join(HERE, "..", "src", "frame", "peek.css"), "utf8");
    const rule = (selector: string): string =>
      css.match(new RegExp(`^${selector.replace(/[[\]".]/g, "\\$&")} \\{([^}]*)\\}`, "m"))?.[1] ??
      "";
    // a token gives way before the words do: its name ellipsizes, its mark and × stay
    expect(rule(".vf-peek-field-token")).toContain("min-width: 0;");
    expect(rule(".vf-peek-field-token")).toContain("flex: 0 1 auto;");
    expect(rule(".vf-peek-field-token-label")).toContain("text-overflow: ellipsis;");
    expect(rule(".vf-peek-field input")).toContain("min-width: 120px;");
    // a pick, a × and ⌫ change the field at once: no rule of theirs moves
    const drawn = [...css.matchAll(/^([^\s@}/][^{]*)\{([^}]*)\}/gmu)].filter(([, selector]) =>
      /\.vf-peek-(?:tokens|field-token|fend|filter|seg|offer|tab|prof|agent-mark)/u.test(
        selector ?? "",
      ),
    );
    expect(drawn.length).toBeGreaterThan(10);
    for (const [, selector, body] of drawn) {
      expect(body, selector).not.toMatch(/transition|animation/u);
    }
    // the scope row's rules retired with it (SE-D1)
    expect(css).not.toMatch(/\.vf-peek-(?:scope|dds?|dd-[a-z]+)\b/u);
  });

  it("+ Filter's menu stays inside the popup in a short window — at most 430, or the popup's height less the 50 above it and 30 below — and each group is a box of its own, never display: contents (SE-1; DESIGN.md §8, The Filter menu)", () => {
    const css = readFileSync(join(HERE, "..", "src", "frame", "peek.css"), "utf8");
    const rule = (selector: string): string =>
      css.match(new RegExp(`^${selector.replace(/[[\]".]/g, "\\$&")} \\{([^}]*)\\}`, "m"))?.[1] ??
      "";
    expect(rule(".vf-peek-menu")).toContain(
      "max-height: min(430px, calc(var(--vf-peek-h) - 80px));",
    );
    expect(rule(".vf-peek-menu")).toContain("overflow: auto;");
    // a group keeps its role: a flex column of its own, as the menu is
    expect(rule(".vf-peek-menu-group")).toContain("display: flex;");
    expect(rule(".vf-peek-menu-group")).toContain("flex-direction: column;");
    expect(css).not.toMatch(/\.vf-peek-menu-group[^{]*\{[^}]*display: contents/u);
  });

  it("the button stands beside Apps: one head gap after it in the head, and 4 after it in the terminals' title bar, as the bar's controls stand (SA-3; DESIGN.md §8)", () => {
    const sheet = (file: string) => {
      const css = readFileSync(join(HERE, "..", "src", "frame", file), "utf8");
      return (selector: string, property: string): string | undefined =>
        css
          .match(new RegExp(`^${selector.replace(/[[\]".]/g, "\\$&")} \\{([^}]*)\\}`, "m"))?.[1]
          ?.match(new RegExp(`\\s${property}: ([^;]+);`))?.[1];
    };
    const search = sheet("peek.css");
    const apps = sheet("package-circle.css");
    const px = (value: string | undefined): number => Number(value?.match(/^(\d+)px$/)?.[1]);
    const from = px(apps(".vf-package-circle", "left"));
    expect(px(search(".vf-peek-find", "left"))).toBe(
      from + px(apps(".vf-package-circle", "width")) + 12,
    );
    expect(search(".vf-peek-find", "right")).toBeUndefined();
    // folded into the bar, Apps keeps its start and takes the bar's own box; search follows that box
    expect(apps(".vf-package-circle[data-bar]", "left")).toBeUndefined();
    expect(search(".vf-peek-find[data-bar]", "left")).toBe(
      `calc(${from}px + ${apps(".vf-package-circle[data-bar]", "width")} + 4px)`,
    );
    expect(search(".vf-peek-find[data-bar]", "right")).toBeUndefined();
  });

  it("the filter the button wears is one line, cut once where the room ends, and its × always stands (SA-3; GV-D3)", () => {
    const css = readFileSync(join(HERE, "..", "src", "frame", "peek.css"), "utf8");
    const rule = (selector: string): string =>
      css.match(new RegExp(`^${selector.replace(/[[\]".]/g, "\\$&")} \\{([^}]*)\\}`, "m"))?.[1] ??
      "";
    const token = rule(".vf-peek-token");
    expect(token).toContain("overflow: hidden;");
    expect(token).toContain("text-overflow: ellipsis;");
    expect(token).toContain("white-space: nowrap;");
    // an ellipsis ends a line of text, never a row of boxes: the token lays out no row, and a part is only its words
    expect(token).not.toMatch(/\sdisplay:/);
    expect(rule(".vf-peek-token-part")).not.toMatch(/\sdisplay:/);
    // the × is out of the line, and the line ends before it
    const number = (body: string, property: string): number =>
      Number(body.match(new RegExp(`\\s${property}: (\\d+)px;`))?.[1]);
    const clear = rule(".vf-peek-token-clear");
    expect(clear).toContain("position: absolute;");
    const forClear = 2 * number(clear, "right") + number(clear, "width");
    expect(number(token, "padding-right")).toBe(forClear);
    // and in any window the glass has room for the magnifier and the ×
    expect(Number(rule(".vf-peek-find").match(/max-width: max\((\d+)px, /)?.[1])).toBe(
      number(rule(".vf-peek-button"), "width") + forClear,
    );
  });

  it("the empty transcript names the key the button prints (K2), and nothing walks a stepper any more (K3)", async () => {
    mount(fieldd());
    await openHistory();
    const transcript = slot()?.querySelector(".ah-col--measure");
    expect(transcript?.textContent).toContain("Pick a session, or search with ⌘F.");
    expect(slot()?.querySelector(".ah-launcher")).toBeNull();
    expect(press(document.body, { key: "g", metaKey: true }).defaultPrevented).toBe(false);
    expect(press(document.body, { key: "G", metaKey: true, shiftKey: true }).defaultPrevented).toBe(
      false,
    );
  });
});

// ---- P2 — Live now: Godview's door, History's own feed ---------------------

const LIVE_READY = {
  reachable: true,
  readiness: "ready" as const,
  checkedAt: "2026-10-09T12:00:00Z",
};

function liveRun(id: string, extra: Partial<LiveFindAgent>): LiveFindAgent {
  return {
    id,
    createdAtMs: Date.now() - 60_000,
    status: "working",
    project: id,
    detail: "",
    color: "#000",
    desk: { id: "here", name: "MacBook Pro", os: "macos", self: true },
    ...extra,
  };
}

/** This desktop's Claude in vibe-field, on floor session pty-local, under the
 * Work profile (SE-D1: only this desktop's rows say one); a peer's Codex in
 * deploy on studio, waiting. */
const LIVE_RUNS: readonly LiveFindAgent[] = [
  liveRun("row-local", {
    project: "vibe-field",
    floorSessionId: "pty-local",
    agent: { provider: { id: "claude", label: "Claude Code" }, nativeSessionId: "native-local" },
    profileSet: "work",
  }),
  liveRun("row-peer", {
    project: "deploy",
    status: "blocked",
    desk: { id: "studio", name: "studio", os: "linux", self: false },
    agent: { provider: { id: "codex", label: "Codex" } },
  }),
];

/** rosetta, as Live now asks it: "catalog" is said in the local run. */
function liveHistory(searched: unknown[]): HistoryPort {
  return {
    status: async () => LIVE_READY,
    facts: async () => [],
    search: async (request): Promise<HistorySearchResponse> => {
      searched.push(request);
      return {
        status: LIVE_READY,
        answered: true,
        clipped: false,
        hits:
          request.query === "catalog"
            ? [
                {
                  sessionId: "rs-local",
                  rootSessionId: "rs-local",
                  nativeSessionId: "native-local",
                  timelineId: "tl-1",
                  kind: "agent",
                  at: Date.now(),
                  snippet: "the [catalog] doors",
                },
              ]
            : [],
      };
    },
  };
}

/** History's feed, scripted: how many are open, and what they answer. */
function liveFeedFake() {
  const listeners = new Set<() => void>();
  const searched: unknown[] = [];
  let snapshot: LiveFeedSnapshot = { runs: [], state: { kind: "connecting" } };
  let opened = 0;
  let disposed = 0;
  const history = liveHistory(searched);
  const open: OpenLiveFeed = () => {
    opened += 1;
    let gone = false;
    return {
      read: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      history,
      dispose: () => {
        if (gone) return;
        gone = true;
        disposed += 1;
      },
    };
  };
  return {
    open,
    searched: searched as Array<Record<string, unknown>>,
    push(next: LiveFeedSnapshot) {
      snapshot = next;
      act(() => {
        for (const listener of listeners) listener();
      });
    },
    live: () => opened - disposed,
    opened: () => opened,
  };
}

const scopeTab = (name: string): void =>
  act(() =>
    [...(pop()?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])]
      .find((radio) => radio.textContent === name)
      ?.click(),
  );
const liveNowTab = (): void => scopeTab("Live now");
const everythingTab = (): void => scopeTab("Everything");

/** The two desktops the monitor offers: one run on each (`LIVE_RUNS`). */
const HERE_DESK = {
  id: "here",
  name: "MacBook Pro",
  os: "macos" as const,
  here: true,
  note: "1 agent",
  quiet: false,
  agents: 1,
  sessions: 1,
};
const STUDIO_DESK = {
  id: "studio",
  name: "studio",
  os: "linux" as const,
  here: false,
  note: "1 agent",
  quiet: false,
  agents: 1,
  sessions: 1,
};

/** Godview's monitor, as it publishes Live now's door: its rows, rosetta's
 * port, its select, and the two filters — which republish the door as the
 * monitor would. */
function godviewDoor(patch: Partial<LiveFilters> = {}): {
  door: () => GodviewFindDoor;
  /** the monitor's filters move under the Peek (a desktop leaves, a profile goes) */
  refilter: (next: Partial<LiveFilters>) => void;
  select: ReturnType<typeof vi.fn>;
  searched: Array<Record<string, unknown>>;
  listening: () => number;
  holds: () => number;
  holdViewKeys: (held: boolean) => void;
} {
  const select = vi.fn();
  const searched: unknown[] = [];
  const history = liveHistory(searched);
  let filters: LiveFilters = {
    desks: [HERE_DESK, STUDIO_DESK],
    desk: null,
    profiles: [
      { id: "native", label: "This Mac", kind: "native", isDefault: true, sessions: 0 },
      {
        id: "work",
        label: "Work",
        kind: "managed",
        glyph: "briefcase",
        blocked: true,
        sessions: 1,
      },
    ],
    profile: null,
    projects: [],
    project: null,
    agents: [],
    agent: null,
    sessions: 2,
    ...patch,
  };
  let current: GodviewFindDoor;
  const rowListeners = new Set<() => void>();
  let holds = 0;
  let viewHolds = false;
  const republish = (): void => {
    current = {
      rows: () => LIVE_RUNS,
      subscribeRows: (listener) => {
        rowListeners.add(listener);
        return () => rowListeners.delete(listener);
      },
      transcripts: history,
      holdKeys: () => {
        holds += 1;
        return () => {
          holds -= 1;
        };
      },
      viewHoldsKeys: () => viewHolds,
      select,
      filters,
      setDesk: (id) => {
        filters = { ...filters, desk: id };
        act(() => republish());
      },
      setProfile: (id) => {
        filters = { ...filters, profile: id };
        act(() => republish());
      },
      setPlan: (key) => {
        const { plan: _gone, ...others } = filters;
        filters =
          key === null ? others : { ...others, plan: { key, label: key, provider: "claude" } };
        act(() => republish());
      },
      setProject: (id) => {
        filters = { ...filters, project: id };
        act(() => republish());
      },
      setAgent: (id) => {
        filters = { ...filters, agent: id };
        act(() => republish());
      },
    };
    publishGodviewFindDoor(current);
  };
  republish();
  return {
    door: () => current,
    refilter: (next) => {
      filters = { ...filters, ...next };
      act(() => republish());
    },
    select,
    searched: searched as Array<Record<string, unknown>>,
    listening: () => rowListeners.size,
    holds: () => holds,
    holdViewKeys: (held: boolean) => {
      viewHolds = held;
    },
  };
}

/** The live peek's head (SE-D1): its title, then where and how it runs. */
const liveHead = (): string[] =>
  [...(pop()?.querySelectorAll(".vf-peek-live .vf-peek-past-head > *") ?? [])].map(
    (part) => part.textContent ?? "",
  );

describe("Search — the Peek, in Godview: Live now (P2)", () => {
  it("opens on Live now over the monitor's rows, waiting first, a peer's run saying where it runs (K10), Open in the terminals", async () => {
    const godview = godviewDoor();
    mount(fieldd());
    to("godview");
    expect(press(document.body, { key: "f", metaKey: true }).defaultPrevented).toBe(true);
    const input = await until(field, "the popup's field");
    expect(pop()?.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe(
      "Live now",
    );
    expect(input.placeholder).toBe("Words said in a live session, a folder, an agent…");
    await until(() => (options().length === 2 ? true : null), "the live rows");
    expect(
      options().map((row) => [
        row.getAttribute("data-kind"),
        row.querySelector(".vf-peek-title")?.textContent,
        row.querySelector(".vf-peek-dot")?.getAttribute("data-state"),
        row.querySelector(".vf-peek-when")?.textContent,
        row.querySelector(".vf-peek-sub")?.textContent,
      ]),
    ).toEqual([
      ["live", "deploy", "blocked", "waiting", "deploy · Codexstudio"],
      // a run of this Mac's says its profile; a peer's its desktop alone (SE-D1)
      ["live", "vibe-field", "working", "working", "vibe-field · Claude CodeWork"],
    ]);
    expect(foot()).toBe("2 live sessions, waiting first");
    // the peer's run cannot be watched from here: the peek says where it runs
    expect(pop()?.querySelector(".vf-peek-live-words")?.textContent).toContain(
      "It runs on studio.",
    );
    // the head, as the past peek's: folder, agent, its profile, where, its state
    expect(liveHead()).toEqual(["deploy", "deploy · Codex · on studio · waiting"]);
    // this desktop's run: its own pane (the watch-only pane; this window has no pool)
    press(input, { key: "ArrowDown" });
    expect(pop()?.querySelector("[data-live-peek]")?.getAttribute("data-live-peek")).toBe(
      "unavailable",
    );
    expect(liveHead()).toEqual([
      "vibe-field",
      "vibe-field · Claude Code · Work · on this Mac · working",
    ]);
    expect(pop()?.querySelector(".vf-peek-open")?.textContent).toBe("Open in the terminals↵");
    // the words: asked of rosetta through the monitor's port, scoped to the live runs
    typeInto(input, "catalog");
    await until(() => (options().length === 1 ? true : null), "the run that said it");
    expect(godview.searched.at(-1)).toMatchObject({
      query: "catalog",
      nativeSessionIds: ["native-local"],
    });
    // ↵: the view's own select, and the popup folds
    press(input, { key: "Enter" });
    expect(surfaceNow).toBeNull();
    expect(godview.select).toHaveBeenCalledExactlyOnceWith("row-local");
    expect(viewAsked).toEqual([]);
  });

  it("+ Filter carries the view's filters (GV-D3) — Profiles before Desktops, each count every session's — and a pick is a token in the field and on the button, one state (SE-D2): either × lets the stage go of it", async () => {
    const godview = godviewDoor();
    mount(fieldd());
    to("godview");
    // at rest: no token, the plain circle
    expect(host?.querySelector(".vf-peek-token")).toBeNull();
    await openPeek();
    expect(tokens()).toEqual([]);
    act(() => filterButton()?.click());
    expect(eyebrows()).toEqual(["Profiles", "Desktops"]);
    expect(menuRows().map((row) => [row.textContent, row.getAttribute("aria-checked")])).toEqual([
      ["Every profile2 sessions", "true"],
      ["This Mac0 sessions", "false"],
      ["Workwaiting", "false"],
      ["All desktops2 agents", "true"],
      ["MacBook Pro · here1 agent", "false"],
      ["studio1 agent", "false"],
    ]);
    // connected: no ghost row (TS-4)
    expect(pop()?.querySelector(".vf-peek-menu [data-ghost]")).toBeNull();
    // a pick sets Godview's filter and closes the menu; the row that held the keyboard
    // is gone, so the field takes it back, never the page
    const studio = menuRow("studio");
    act(() => {
      studio?.focus();
      studio?.click();
    });
    expect(godview.door().filters.desk).toBe("studio");
    expect(pop()?.querySelector('[role="menu"]')).toBeNull();
    expect(tokens()).toEqual(["studio"]);
    expect(document.activeElement).toBe(field());
    act(() => filterButton()?.click());
    // two radio sets, each a group of its own with its one choice: Every profile, and studio
    expect(menuGroups()).toEqual([
      ["Profiles", 1],
      ["Desktops", 1],
    ]);
    act(() => menuRow("Work")?.click());
    expect(godview.door().filters.profile).toBe("work");
    // the desktop's first, as the button reads them
    expect(tokens()).toEqual(["studio", "Work"]);
    // the field's × lets the stage go of its one filter
    act(() => tokenClear("Work")?.click());
    expect(godview.door().filters.profile).toBeNull();
    expect(godview.door().filters.desk).toBe("studio");
    expect(tokens()).toEqual(["studio"]);
    act(() => filterButton()?.click());
    act(() => menuRow("Work")?.click());
    // the button says so at rest, with the popup closed too
    press(field() ?? document.body, { key: "Escape" });
    const parts = [...(host?.querySelectorAll(".vf-peek-token-part") ?? [])].map(
      (part) => part.textContent,
    );
    expect(parts).toEqual(["studio", "Work"]);
    expect(button()?.getAttribute("aria-label")).toBe("Search, filtered to studio · Work");
    // the token is cut where its room ends, so the whole of it is in its tooltip
    expect(host?.querySelector(".vf-peek-token")?.getAttribute("title")).toBe("studio · Work");
    act(() => host?.querySelector<HTMLButtonElement>(".vf-peek-token-clear")?.click());
    expect(godview.door().filters.desk).toBeNull();
    expect(godview.door().filters.profile).toBeNull();
    expect(host?.querySelector(".vf-peek-token")).toBeNull();
    // in History the button wears no filter: they are Godview's
    act(() => godview.door().setDesk("studio"));
    await openHistory();
    expect(host?.querySelector(".vf-peek-token")).toBeNull();
  });

  it("ends the desktop filter on the ghost row while this Mac is not connected (TS-4): This Mac alone, then Your other devices · Connect…", async () => {
    const godview = godviewDoor({ desks: [HERE_DESK], connect: true });
    const asked: ShellCommand[] = [];
    const stop = onShellPresentationRequest((command) => asked.push(command));
    try {
      mount(fieldd());
      to("godview");
      await openPeek();
      // This Mac alone is every desktop: no token, in the field or on the button
      expect(tokens()).toEqual([]);
      expect(host?.querySelector(".vf-peek-token")).toBeNull();
      act(() => filterButton()?.click());
      expect(eyebrows()).toEqual(["Profiles", "Desktops"]);
      const rows = menuRows().slice(3);
      expect(rows.map((row) => [row.getAttribute("role"), row.textContent])).toEqual([
        ["menuitemradio", "MacBook Pro · here1 agent"],
        ["menuitem", "Your other devicesConnect…"],
      ]);
      expect(rows[0]?.getAttribute("aria-checked")).toBe("true");
      // the ghost row and its hairline close the Desktops group, inside it
      expect(
        pop()?.querySelector(
          '.vf-peek-menu [role="group"][aria-label="Desktops"] hr.vf-peek-menu-rule + [data-ghost]',
        ),
      ).not.toBeNull();
      // its one act opens the Connect door, as the status item's row does
      act(() => rows[1]?.click());
      expect(pop()?.querySelector('[role="menu"]')).toBeNull();
      expect(asked).toEqual(["open-connect"]);
      expect(godview.door().filters.desk).toBeNull();
    } finally {
      stop();
    }
  });

  it("wears the filter again when Godview opens after a close: the monitor keeps the choice for the run (docket N4 (a))", async () => {
    // the real monitor, mounted only while Godview is open, as the overlay mounts it
    const at = "2026-10-12T09:00:00.000Z";
    const sets: AgentProfileSet[] = [
      {
        id: "native",
        kind: "native",
        label: "This Mac",
        default: true,
        createdAt: at,
        personas: [],
      },
      { id: "work", kind: "managed", label: "Work", default: false, createdAt: at, personas: [] },
    ];
    const board = scriptedModelBoard({ rows: [], profiles: sets });
    const door: MonitorDoor = {
      model: board.port,
      profiles: {
        subscribe: (next) => {
          next(sets);
          return () => undefined;
        },
      },
      attach: async () => ({ state: "attached", sessionId: "r", readWrite: true }),
      createTerminal: async () => ({ state: "mounted", sessionId: "born" }),
      mountLocal: async (sessionId) => ({ state: "mounted", sessionId }),
      transcripts: liveHistory([]),
      usage: {
        snapshot: async () => ({ refreshedAt: at, entries: [] }),
        subscribe: () => () => {},
      },
    };
    const view = monitorViewFor("list");
    let showGodview: (open: boolean) => void = () => undefined;
    function Godview(): ReactElement | null {
      const [open, setOpen] = useState(true);
      showGodview = setOpen;
      return open ? (
        <GodviewAgentsProvider door={door}>
          <GodviewMonitor
            view={view}
            parameters={monitorParameterDefaults(view.parameterGroups)}
            door={door}
            publishesFind
          />
        </GodviewAgentsProvider>
      ) : null;
    }
    try {
      mount(fieldd(), { godview: <Godview /> });
      to("godview");
      await openPeek();
      // + Filter is drawn once the monitor offers a profile besides This Mac
      await until(filterButton, "+ Filter");
      act(() => filterButton()?.click());
      act(() => menuRow("Work")?.click());
      expect(tokens()).toEqual(["Work"]);
      press(field() ?? document.body, { key: "Escape" });
      const tokenParts = (): string[] =>
        [...(host?.querySelectorAll(".vf-peek-token-part") ?? [])].map(
          (part) => part.textContent ?? "",
        );
      expect(tokenParts()).toEqual(["Work"]);
      // closed: the stage and its door are gone, and the button wears nothing
      act(() => showGodview(false));
      expect(host?.querySelector(".vf-peek-token")).toBeNull();
      // open again: the same filter, on the button and in the field
      act(() => showGodview(true));
      await until(() => host?.querySelector(".vf-peek-token"), "the token again", 2_000);
      expect(tokenParts()).toEqual(["Work"]);
      await openPeek();
      expect(tokens()).toEqual(["Work"]);
    } finally {
      act(() => showGodview(false));
      board.dispose();
    }
  });

  it("offers a typed name's filter first in Live now (SE-D1): a profile's, then a desktop's — ⇥ or ↵ takes it, its word leaves the field — never inside quotes, for one letter, for a filter already chosen, or in Everything", async () => {
    const godview = godviewDoor();
    mount(fieldd());
    to("godview");
    const input = await openPeek();
    await until(() => (options().length === 2 ? true : null), "the live rows");
    const offered = (): boolean =>
      options().some((row) => row.getAttribute("data-kind") === "offer");
    // one letter, and a word inside an open quote, offer nothing
    typeInto(input, "w");
    expect(offered()).toBe(false);
    typeInto(input, '"deploy wo');
    expect(offered()).toBe(false);
    // two letters beginning a word of Work's name: the list's first row, and hot
    typeInto(input, "wo");
    const offer = options()[0];
    expect(offer?.getAttribute("data-kind")).toBe("offer");
    expect(offer?.querySelector(".vf-peek-title")?.textContent).toBe("Show only Work's sessions");
    expect(offer?.querySelector(".vf-peek-when")?.textContent).toBe("1 session");
    expect(offer?.querySelector(".vf-peek-tab")?.textContent).toBe("⇥");
    expect(offer?.getAttribute("aria-selected")).toBe("true");
    // its peek says what taking it does; Open says so, with ⇥ printed
    expect(pop()?.querySelector('[aria-label="What taking it does"]')?.textContent).toBe(
      "Show only Work's sessions. The field, the button and the stage keep it until you remove it.",
    );
    expect(pop()?.querySelector(".vf-peek-open")?.textContent).toBe("Add the filter⇥");
    // ⇥ takes it: Godview's filter set, the token drawn, its word gone
    expect(press(input, { key: "Tab" }).defaultPrevented).toBe(true);
    expect(godview.door().filters.profile).toBe("work");
    expect(tokens()).toEqual(["Work"]);
    expect(input.value).toBe("");
    expect(offered()).toBe(false);
    // a desktop's name after words; ↵ takes it too, and the popup stays
    typeInto(input, "deploy stu");
    expect(options()[0]?.getAttribute("data-kind")).toBe("offer");
    expect(options()[0]?.querySelector(".vf-peek-title")?.textContent).toBe(
      "Show only what runs on studio",
    );
    press(input, { key: "Enter" });
    expect(godview.door().filters.desk).toBe("studio");
    expect(surfaceNow).toBe("search");
    expect(input.value).toBe("deploy ");
    expect(tokens()).toEqual(["studio", "Work"]);
    // both chosen: a name offers nothing, and ⇥ is the page's again
    typeInto(input, "wo");
    expect(offered()).toBe(false);
    expect(press(input, { key: "Tab" }).defaultPrevented).toBe(false);
    // Everything offers none: its filters are the popup's
    everythingTab();
    typeInto(input, "stu");
    expect(offered()).toBe(false);
  });

  it("⌫ at the field's start takes Live now's last token back — the profile's, then the desktop's — and lets Godview's filter go with it (SE-D2)", async () => {
    const godview = godviewDoor({ desk: "studio", profile: "work" });
    mount(fieldd());
    to("godview");
    const input = await openPeek();
    expect(tokens()).toEqual(["studio", "Work"]);
    act(() => input.setSelectionRange(0, 0));
    expect(press(input, { key: "Backspace" }).defaultPrevented).toBe(true);
    expect(godview.door().filters.profile).toBeNull();
    expect(tokens()).toEqual(["studio"]);
    expect(press(input, { key: "Backspace" }).defaultPrevented).toBe(true);
    expect(godview.door().filters.desk).toBeNull();
    expect(tokens()).toEqual([]);
    // with no token left, ⌫ is the words' again
    expect(press(input, { key: "Backspace" }).defaultPrevented).toBe(false);
  });

  it("a plan's token stands after the profile's in the field; its × and ⌫ take the plan alone, never Everything's agent (UM-5a)", async () => {
    const plan = { key: "work/plan:anthropic", label: "Claude Max", provider: "claude" };
    const godview = godviewDoor({ profile: "work", plan });
    mount(fieldd());
    to("godview");
    const input = await openPeek();
    expect(tokens()).toEqual(["Work", "Claude Max"]);
    act(() => tokenClear("Claude Max")?.click());
    expect(godview.door().filters.plan).toBeUndefined();
    expect(godview.door().filters.profile).toBe("work");
    expect(tokens()).toEqual(["Work"]);

    godview.refilter({ plan });
    expect(tokens()).toEqual(["Work", "Claude Max"]);
    act(() => input.setSelectionRange(0, 0));
    expect(press(input, { key: "Backspace" }).defaultPrevented).toBe(true);
    expect(godview.door().filters.plan).toBeUndefined();
    expect(godview.door().filters.profile).toBe("work");
  });

  it("the button wears a plan alone, for one profile too, after the desktop and profile with both; its × clears the plan (UM-5a)", async () => {
    const plan = { key: "native/plan:anthropic", label: "Claude Max", provider: "claude" };
    const godview = godviewDoor({ plan });
    mount(fieldd());
    to("godview");
    const parts = (): string[] =>
      [...(host?.querySelectorAll(".vf-peek-token-part") ?? [])].map(
        (part) => part.textContent ?? "",
      );
    await until(() => host?.querySelector(".vf-peek-token-part"), "the plan on the button");
    expect(parts()).toEqual(["Claude Max"]);
    expect(host?.querySelector(".vf-peek-token .vf-peek-agent-mark")).not.toBeNull();
    expect(host?.querySelector(".vf-peek-token-sep")).toBeNull();
    expect(button()?.getAttribute("aria-label")).toBe("Search, filtered to Claude Max");
    expect(host?.querySelector(".vf-peek-find")?.getAttribute("data-scoped")).toBe("true");

    godview.refilter({ desk: "studio", profile: "work" });
    expect(parts()).toEqual(["studio", "Work", "Claude Max"]);
    expect(host?.querySelectorAll(".vf-peek-token-sep")).toHaveLength(2);
    expect(button()?.getAttribute("aria-label")).toBe(
      "Search, filtered to studio · Work · Claude Max",
    );

    act(() => host?.querySelector<HTMLButtonElement>(".vf-peek-token-clear")?.click());
    expect(godview.door().filters.plan).toBeUndefined();
    expect(godview.door().filters.desk).toBeNull();
    expect(godview.door().filters.profile).toBeNull();
    expect(host?.querySelector(".vf-peek-token")).toBeNull();
  });

  it("Everything looks through every profile (UM-D28): it draws no profile token, and while Godview's is on its foot says so and where it comes back", async () => {
    godviewDoor({ profile: "work" });
    mount(fieldd());
    to("godview");
    await openPeek();
    expect(tokens()).toEqual(["Work"]);
    everythingTab();
    await until(
      () => (foot().startsWith("Your latest sessions") ? true : null),
      "your latest sessions",
    );
    expect(foot()).toBe(
      "Your latest sessions · every word you type must match · every profile; Work comes back on Live now",
    );
    expect(tokens()).toEqual([]);
    // + Filter offers Everything's own
    act(() => filterButton()?.click());
    expect(eyebrows()).toEqual(["Projects", "Said by", "Agents"]);
    press(field() ?? document.body, { key: "Escape" });
    // back on Live now, the profile's token stands; cleared, the foot says no lens
    liveNowTab();
    expect(tokens()).toEqual(["Work"]);
    act(() => tokenClear("Work")?.click());
    everythingTab();
    await until(
      () => (foot() === "Your latest sessions · every word you type must match" ? true : null),
      "the foot with no lens",
    );
  });

  it("draws no + Filter while Live now has nothing to filter — this Mac alone, connected, and one profile — only the small switch at the field's end", async () => {
    godviewDoor({ desks: [], profiles: [] });
    mount(fieldd());
    to("godview");
    await openPeek();
    expect(filterButton()).toBeNull();
    expect(tokens()).toEqual([]);
    expect(pop()?.querySelector(".vf-peek-fend")?.textContent).toBe("Live nowEverything");
    // Everything's filters are the popup's own, and stand
    everythingTab();
    expect(filterButton()).not.toBeNull();
  });

  it("folds + Filter's menu with its choices: a desktop and the profiles gone while it is open, it does not come back with them, and the next Esc is the popup's (SE-1)", async () => {
    const godview = godviewDoor();
    mount(fieldd());
    to("godview");
    const input = await openPeek();
    const offered = godview.door().filters;
    const menu = (): Element | null => pop()?.querySelector('[role="menu"]') ?? null;
    act(() => filterButton()?.click());
    expect(menu()).not.toBeNull();
    // studio leaves and Work goes while the menu is open: nothing to filter, no + Filter
    godview.refilter({ desks: [], profiles: [] });
    expect(filterButton()).toBeNull();
    // the choices return: + Filter does, its menu shut
    godview.refilter({ desks: offered.desks, profiles: offered.profiles });
    expect(filterButton()?.getAttribute("aria-expanded")).toBe("false");
    expect(menu()).toBeNull();
    // gone again under an open menu: one Esc folds the popup, none is spent on a menu not drawn
    act(() => filterButton()?.click());
    godview.refilter({ desks: [], profiles: [] });
    press(input, { key: "Escape" });
    expect(surfaceNow).toBeNull();
  });

  it("listens for the monitor's rows only while Live now shows, holds the stage's keys while open (QL-D2), and yields ⌘F to a view that holds them (SB-3)", async () => {
    const godview = godviewDoor();
    mount(fieldd());
    to("godview");
    expect(godview.listening()).toBe(0);
    expect(godview.holds()).toBe(0);
    await openPeek();
    await until(() => (options().length === 2 ? true : null), "the live rows");
    expect(godview.listening()).toBe(1);
    expect(godview.holds()).toBe(1);
    // Everything shows: the monitor's rows are not listened to; the keys stay held
    everythingTab();
    expect(godview.listening()).toBe(0);
    expect(godview.holds()).toBe(1);
    press(field() ?? document.body, { key: "Escape" });
    expect(surfaceNow).toBeNull();
    expect(godview.holds()).toBe(0);
    // a spawn bloom with the keyboard holds every key: the frame's ⌘F yields
    godview.holdViewKeys(true);
    expect(press(document.body, { key: "f", metaKey: true }).defaultPrevented).toBe(false);
    expect(surfaceNow).toBeNull();
    godview.holdViewKeys(false);
    expect(press(document.body, { key: "f", metaKey: true }).defaultPrevented).toBe(true);
    expect(surfaceNow).toBe("search");
  });

  it("stands in the terminals' title bar while they are maximized — the same button, folded to the bar, no filter named — and back at the head after (GV-D11)", async () => {
    const godview = godviewDoor();
    mount(fieldd());
    to("godview");
    act(() => godview.door().setDesk("studio"));
    const find = (): HTMLElement | null =>
      host?.querySelector<HTMLElement>(".vf-peek-find") ?? null;
    expect(find()?.hasAttribute("data-bar")).toBe(false);
    expect(host?.querySelector(".vf-peek-token")).not.toBeNull();
    const before = button();
    act(() => publishGodviewDeck("maximized"));
    // one button, the same element, in another place: never a second one
    expect(host?.querySelectorAll(".vf-peek-button")).toHaveLength(1);
    expect(button()).toBe(before);
    expect(find()?.getAttribute("data-bar")).toBe("true");
    expect(find()?.closest(".vf-godview")).toBeNull();
    // maximized there is no view for a filter to filter: the bar names none
    expect(host?.querySelector(".vf-peek-token")).toBeNull();
    // it still opens the one popup
    await openPeek();
    expect(pop()).not.toBeNull();
    press(field() ?? document.body, { key: "Escape" });
    // back at the head once it has stepped out of the bar (the row below)
    act(() => publishGodviewDeck("up"));
    await until(() => !find()?.hasAttribute("data-bar"), "back at the head", 1_000);
    expect(host?.querySelector(".vf-peek-token")).not.toBeNull();
    // in History the button never stands in a bar, whatever the door says
    act(() => publishGodviewDeck("maximized"));
    await openHistory();
    press(field() ?? document.body, { key: "Escape" });
    expect(find()?.hasAttribute("data-bar")).toBe(false);
    act(() => publishGodviewDeck(null));
  });

  it("steps out of the bar before it returns to the head — out over 120 ms, the circle in over 200, never in two places; a re-maximize puts it in the bar at once (GV-D11; DESIGN.md §6, §8)", () => {
    vi.useFakeTimers();
    try {
      godviewDoor();
      mount(fieldd());
      to("godview");
      const find = (): HTMLElement | null =>
        host?.querySelector<HTMLElement>(".vf-peek-find") ?? null;
      const now = (): [string | null, string | null] => [
        find()?.getAttribute("data-bar") ?? null,
        find()?.getAttribute("data-step") ?? null,
      ];
      const before = button();
      // into the bar: at once, no step
      act(() => publishGodviewDeck("maximized"));
      expect(now()).toEqual(["true", null]);
      // out of it: the bar's control fades where it stands…
      act(() => publishGodviewDeck("up"));
      expect(now()).toEqual(["true", "out"]);
      act(() => vi.advanceTimersByTime(153));
      expect(now()).toEqual(["true", "out"]);
      // …for 120 and two frames (the deck's rule, never `transitionend`), then
      // the head's circle fades in
      act(() => vi.advanceTimersByTime(1));
      expect(now()).toEqual([null, "in"]);
      act(() => vi.advanceTimersByTime(199));
      expect(now()).toEqual([null, "in"]);
      act(() => vi.advanceTimersByTime(1));
      expect(now()).toEqual([null, null]);
      // one button, the same element, the whole way
      expect(host?.querySelectorAll(".vf-peek-button")).toHaveLength(1);
      expect(button()).toBe(before);

      // maximized again mid-step: back in the bar at once, and the step's
      // timer, if it fires, moves nothing
      act(() => publishGodviewDeck("maximized"));
      act(() => publishGodviewDeck("up"));
      act(() => vi.advanceTimersByTime(60));
      act(() => publishGodviewDeck("maximized"));
      expect(now()).toEqual(["true", null]);
      act(() => vi.advanceTimersByTime(400));
      expect(now()).toEqual(["true", null]);
      // …and while the circle is coming in
      act(() => publishGodviewDeck("up"));
      act(() => vi.advanceTimersByTime(200));
      expect(now()).toEqual([null, "in"]);
      act(() => publishGodviewDeck("maximized"));
      expect(now()).toEqual(["true", null]);
      act(() => vi.advanceTimersByTime(400));
      expect(now()).toEqual(["true", null]);

      // the step out takes no pointer; the circle comes in on plain `ease`
      const css = readFileSync(join(HERE, "..", "src", "frame", "peek.css"), "utf8");
      const rule = (selector: string): string =>
        css.match(new RegExp(`^${selector.replace(/[[\]".]/g, "\\$&")} \\{([^}]*)\\}`, "m"))?.[1] ??
        "";
      const out = rule('.vf-peek-find[data-step="out"]');
      expect(out).toContain("opacity: 0;");
      expect(out).toContain("pointer-events: none;");
      expect(out).toContain("transition: opacity 120ms ease;");
      expect(rule('.vf-peek-find[data-step="in"]')).toContain(
        "animation: vf-peek-fade 200ms ease;",
      );
    } finally {
      act(() => publishGodviewDeck(null));
      vi.useRealTimers();
    }
  });

  it("changes place at once under reduced motion, and leaving Godview from the bar is at once (GV-D11)", () => {
    vi.useFakeTimers();
    const matchMedia = window.matchMedia;
    let reduced = true;
    window.matchMedia = ((query: string) => ({
      matches: reduced && query === "(prefers-reduced-motion: reduce)",
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      godviewDoor();
      mount(fieldd());
      to("godview");
      const now = (): [string | null, string | null] => {
        const find = host?.querySelector<HTMLElement>(".vf-peek-find");
        return [find?.getAttribute("data-bar") ?? null, find?.getAttribute("data-step") ?? null];
      };
      act(() => publishGodviewDeck("maximized"));
      expect(now()).toEqual(["true", null]);
      act(() => publishGodviewDeck("up"));
      expect(now()).toEqual([null, null]);
      // with motion, a change of view out of the bar is no step either: only
      // leaving maximized moves
      reduced = false;
      act(() => publishGodviewDeck("maximized"));
      expect(now()).toEqual(["true", null]);
      to("history");
      expect(now()).toEqual([null, null]);
    } finally {
      window.matchMedia = matchMedia;
      act(() => publishGodviewDeck(null));
      vi.useRealTimers();
    }
  });

  it("asks nothing of a feed of its own in Godview — the monitor's rows are the ones it reads (PF6 stays Godview's)", async () => {
    godviewDoor();
    const feed = liveFeedFake();
    mount(fieldd(), { openLiveFeed: feed.open });
    to("godview");
    await openPeek();
    await until(() => (options().length === 2 ? true : null), "the live rows");
    expect(feed.opened()).toBe(0);
  });
});

describe("AR-8 (D2) — a line inside a delegated thread", () => {
  it("rides its root's row, and a pick opens the room there — the thread is in the room's meta (`index.threads`), never 'not in this index'", async () => {
    // a subagent of the scripted session, as `index.threads` answers it
    const thread = (fixture("index-threads.valid.json").rows as Array<Record<string, unknown>>)[0];
    const child = {
      ...CATALOG_HITS[0],
      sessionId: thread?.["sessionId"],
      timelineId: "tl-c1",
      kind: "agent",
      // the newest matched line: where the row opens
      at: SESSION.activity.lastAt + 60_000,
      snippet: "the subagent read the [catalog] doors",
    };
    mount(fieldd(() => ANSWERED([...CATALOG_HITS, child]), [thread]));
    await openHistory();
    const input = await openPeek();
    await searchCatalog(input);
    const [root] = options();
    // one row for the root: the child's line is its evidence, newest first
    expect(root?.querySelector(".vf-peek-title")?.textContent).toBe(SESSION.title);
    expect(root?.querySelector(".vf-peek-ev .vf-peek-tx")?.textContent).toBe(
      "the subagent read the catalog doors",
    );
    press(input, { key: "Enter" });
    expect(getHistoryOpenAt()).toEqual({ sessionId: thread?.["sessionId"], timelineId: "tl-c1" });
    await until(
      () =>
        slot()?.querySelector(".ah-col--measure")?.textContent?.includes("No session open")
          ? null
          : true,
      "the room opening the thread's root",
    );
    expect(slot()?.textContent).not.toContain("That session is not in this index");
  }, 20_000);
});

describe("off the Mac (the Peek)", () => {
  it("Ctrl+F is the key — printed on the button, opening the popup — and ⌘F is not; the empty transcript says Ctrl+F", async () => {
    hostOn("win32");
    mount(fieldd());
    await openHistory();
    expect(button()?.querySelector("kbd")?.textContent).toBe("CtrlF");
    expect(button()?.getAttribute("aria-keyshortcuts")).toBe("Control+F");
    expect(slot()?.querySelector(".ah-col--measure")?.textContent).toContain(
      "Pick a session, or search with Ctrl+F.",
    );
    expect(press(document.body, { key: "f", metaKey: true }).defaultPrevented).toBe(false);
    expect(surfaceNow).toBeNull();
    expect(press(document.body, { key: "f", ctrlKey: true }).defaultPrevented).toBe(true);
    expect(surfaceNow).toBe("search");
  });
});
