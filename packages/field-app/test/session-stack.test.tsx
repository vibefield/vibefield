// @vitest-environment happy-dom

/**
 * A6 (2026-12-03) — A SESSION'S STACK (DESIGN.md §8 "What a session made, in the pane's other corner"; §9 "A session's
 * stack"; AP-D7 (a)):
 *
 *   1. the reading (`session-stack.ts`): what stands at rest, the order, the words, the sessions it asks by
 *   2. the view: the pile folded and fanned, its words, a press that opens, Esc and a press outside that fold
 *   3. the controller over a fake client: one ask by `sessionIds`, one shared ping for every pile on a window, an open
 *   4. History's foot (HB-D1 (a), `HistoryFoot.tsx`) and Godview's mount
 *   5. its stylesheet: the page's numbers, in tokens
 *
 * fieldd's `sessionIds` narrowing is index-apps-mesh.test's; the contract's bound is the contracts' registry test.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_CATALOG,
  type ArtifactView,
  INDEX_APPS_SESSION_IDS_MAX,
  type IndexApp,
  type IndexAppsSource,
} from "@vibefield/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MadeAppsClient } from "../src/frame/apps/made-apps";
import { openStackThing, SessionStack, SessionStackView } from "../src/frame/apps/SessionStack";
import {
  STACK,
  STACK_WORDS,
  type StackThing,
  stackChip,
  stackCount,
  stackPileName,
  stackPublishedViews,
  stackSessionIds,
  stackShown,
  stackThingName,
  stackThings,
  stackTilt,
} from "../src/frame/apps/session-stack";
import type { ShelfApp } from "../src/frame/apps/shelf";
import { HistoryFoot } from "../src/history/HistoryFoot";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CSS = readFileSync(join(PACKAGE_ROOT, "src/frame/apps/session-stack.css"), "utf8");

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────

const AGENT = AGENT_CATALOG[0];
const STUDIO = "01J9ZK3M5Q8XR2V7N4B6C1D0EF";
const hex64 = (seed: number): string => seed.toString(16).padStart(2, "0").repeat(32).slice(0, 64);
const SOURCE: IndexAppsSource = {
  device: STUDIO,
  name: "studio",
  self: true,
  state: "live",
  rows: 1,
  libraryReady: true,
};

function page(seed: number, over: Partial<IndexApp> = {}): IndexApp {
  const appId = hex64(seed);
  return {
    appKey: `${STUDIO}:${appId}`,
    foldKey: `app:${STUDIO}:${appId}`,
    device: STUDIO,
    appId,
    devices: [STUDIO],
    presentationId: hex64(seed + 100),
    title: `Page ${seed}`,
    filename: `page-${seed}.html`,
    ...(AGENT !== undefined ? { provider: AGENT.id } : {}),
    sessionId: "ses-root",
    timelineId: `artifact-message-${seed}`,
    versions: 1,
    publishedAt: 1_000 * seed,
    availability: "captured",
    openable: true,
    ...over,
  };
}

function thing(index: number, over: Partial<StackThing> = {}): StackThing {
  return {
    key: `k${index}`,
    kind: "page",
    title: `Thing ${index}`,
    initial: "T",
    opens: true,
    at: 100 - index,
    ...over,
  };
}

async function settle(): Promise<void> {
  for (let tick = 0; tick < 8; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function mount(element: React.ReactElement): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(element));
}

const $ = (selector: string): HTMLElement | null =>
  container?.querySelector<HTMLElement>(selector) ?? null;
const $$ = (selector: string): HTMLElement[] => [
  ...(container?.querySelectorAll<HTMLElement>(selector) ?? []),
];

// ── 1. the reading ──────────────────────────────────────────────────────────────────────────────

describe("a session's stack (pure)", () => {
  it("stands three at rest, else the first two and how many more — the tool stickers' rule", () => {
    expect(stackShown([thing(1), thing(2), thing(3)])).toEqual({
      shown: [thing(1), thing(2), thing(3)],
      more: 0,
    });
    const many = [1, 2, 3, 4, 5].map((n) => thing(n));
    expect(stackShown(many).shown.map((one) => one.key)).toEqual(["k1", "k2"]);
    expect(stackShown(many).more).toBe(3);
    expect([STACK.REST, STACK.HEAD]).toEqual([3, 2]);
  });

  it("says what it holds, pages first, in §9's words", () => {
    const things = [thing(1), thing(2), thing(3, { kind: "app" })];
    expect(stackCount(things)).toBe("2 pages · 1 app");
    expect(stackCount([thing(1)])).toBe("1 page");
    expect(stackChip(things)).toBe("2 pages · 1 app · made here");
    expect(stackPileName(things)).toBe("Made in this session: 2 pages · 1 app");
    expect(stackThingName(thing(1))).toBe("Thing 1, a page");
    expect(stackThingName(thing(1, { kind: "app" }))).toBe("Thing 1, an app");
    expect(stackThingName(thing(1, { opens: false }))).toBe("Thing 1, a page that can't open here");
  });

  it("turns each sticker by its place, −5°, 4°, −3°, 6°, and again", () => {
    expect([0, 1, 2, 3, 4].map(stackTilt)).toEqual([-5, 4, -3, 6, -5]);
  });

  it("reads the session's pages newest first beside the apps a port hands in, each knowing whether a press opens it", () => {
    const app: ShelfApp = {
      key: "trip",
      title: "Trip Planner",
      at: 2_500,
      favorite: false,
      live: false,
      public: false,
      open: () => undefined,
    };
    const things = stackThings(
      {
        rows: [
          page(1),
          page(3, { openable: false, hostedUrl: "https://claude.ai/public/artifacts/x" }),
          page(2, { openable: false }),
        ],
        sources: [SOURCE],
      },
      { apps: [app], pages: [] },
    );
    expect(things.map((one) => one.title)).toEqual(["Page 3", "Trip Planner", "Page 2", "Page 1"]);
    expect(things.map((one) => one.opens)).toEqual([true, true, false, true]);
    expect(things.find((one) => one.kind === "app")?.key).toBe("app:trip");
    expect(stackThings(null)).toEqual([]);
  });

  it("asks by the session and its root, each once, never past the door's bound", () => {
    expect(stackSessionIds(["ses-a", "ses-root", "ses-a", undefined, null, ""])).toEqual([
      "ses-a",
      "ses-root",
    ]);
    const many = Array.from({ length: INDEX_APPS_SESSION_IDS_MAX + 4 }, (_, i) => `ses-${i}`);
    expect(stackSessionIds(many)).toHaveLength(INDEX_APPS_SESSION_IDS_MAX);
  });
});

// ── 2. the view ─────────────────────────────────────────────────────────────────────────────────

describe("<SessionStackView> — the pile, folded and fanned", () => {
  const many = [1, 2, 3, 4, 5].map((n) => thing(n, n === 2 ? { kind: "app" } : {}));

  it("stands folded as one button named for what it holds: two stickers and a count past three", () => {
    const onFan = vi.fn();
    mount(<SessionStackView things={many} fanned={false} onFan={onFan} onOpen={() => undefined} />);
    const pile = $(".vf-session-stack__open");
    expect(pile?.getAttribute("aria-label")).toBe("Made in this session: 4 pages · 1 app");
    expect(pile?.getAttribute("aria-expanded")).toBe("false");
    expect(pile?.title).toBe(STACK_WORDS.show);
    expect($$(".vf-session-sticker")).toHaveLength(2);
    expect($(".vf-session-stack__more")?.textContent).toBe("+3");
    // pointed at, it says what it holds in the capsule
    act(() => pile?.dispatchEvent(new Event("pointerover", { bubbles: true })));
    act(() => pile?.focus());
    expect($(".vf-session-stack__chip")?.textContent).toContain("4 pages · 1 app · made here");
    act(() => pile?.click());
    expect(onFan).toHaveBeenCalledWith(true);
  });

  it("fans every sticker out as a button that opens it; one that cannot open takes no press", () => {
    const onOpen = vi.fn();
    const things = [thing(1), thing(2, { opens: false }), thing(3, { kind: "app" }), thing(4)];
    mount(<SessionStackView things={things} fanned onFan={() => undefined} onOpen={onOpen} />);
    expect($(".vf-session-stack")?.hasAttribute("data-fanned")).toBe(true);
    const buttons = $$(".vf-session-stack__thing");
    expect(buttons.map((one) => one.getAttribute("aria-label"))).toEqual([
      "Thing 1, a page. Open it",
      "Thing 2, a page that can't open here. Open it",
      "Thing 3, an app. Open it",
      "Thing 4, a page. Open it",
    ]);
    expect(buttons[1]?.getAttribute("aria-disabled")).toBe("true");
    act(() => buttons[1]?.click());
    expect(onOpen).not.toHaveBeenCalled();
    act(() => buttons[2]?.click());
    expect(onOpen).toHaveBeenCalledWith(things[2]);
    // its capsule names the one pointed at
    act(() => buttons[0]?.focus());
    expect($(".vf-session-stack__chip")?.textContent).toContain("Thing 1 · page");
  });

  it("folds on Esc inside it, on a press outside it, and on its fold button", () => {
    const onFan = vi.fn();
    mount(<SessionStackView things={many} fanned onFan={onFan} onOpen={() => undefined} />);
    $(".vf-session-stack__thing")?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(onFan).toHaveBeenLastCalledWith(false);
    onFan.mockClear();
    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(onFan).toHaveBeenLastCalledWith(false);
    onFan.mockClear();
    act(() => $(".vf-session-stack__fold")?.click());
    expect(onFan).toHaveBeenLastCalledWith(false);
  });

  it("draws nothing for a session that made nothing", () => {
    mount(
      <SessionStackView
        things={[]}
        fanned={false}
        onFan={() => undefined}
        onOpen={() => undefined}
      />,
    );
    expect($(".vf-session-stack")).toBeNull();
  });
});

describe("the apps a session's pile holds (pure; PB-1, 2026-12-04)", () => {
  it("keeps the rows whose published facts name one of its sessions, as the one that published them or its root", () => {
    const views = [
      appView(1, { version: 1, versions: 1, by: "agent", sessionId: "ses-root" }),
      appView(2, {
        version: 1,
        versions: 1,
        by: "agent",
        sessionId: "ses-helper",
        rootSessionId: "ses-root",
      }),
      appView(3, { version: 1, versions: 1, by: "agent", sessionId: "ses-other" }),
      appView(4, { version: 1, versions: 1, by: "person" }),
      appView(5),
    ];
    const titles = (ids: string[]) => stackPublishedViews(views, ids).map((view) => view.title);
    expect(titles(["ses-root"])).toEqual(["App 1", "App 2"]);
    expect(titles(["ses-helper"])).toEqual(["App 2"]);
    expect(titles(["ses-other", "ses-root"])).toEqual(["App 1", "App 2", "App 3"]);
    expect(titles([])).toEqual([]);
  });
});

// ── 3. the controller ───────────────────────────────────────────────────────────────────────────

/** A window's client over the fold (`index.apps.*`) and, since PB-1, the `artifact.*` rows (`views`): each
 * subscription by its method, so a pile's two feeds are counted apart. */
function fakeClient(rows: IndexApp[], views: ArtifactView[] = []) {
  const requests: Array<{ method: string; params: Record<string, unknown> }> = [];
  const pings: Array<() => void> = [];
  const released = vi.fn();
  const releasedViews = vi.fn();
  const subscribed: string[] = [];
  const client: MadeAppsClient = {
    request: async (method, params) => {
      requests.push({ method, params });
      if (method === "index.apps.list") return { rows, sources: [SOURCE] };
      if (method === "artifact.open") return { state: "opened" };
      return {};
    },
    subscribe: vi.fn(async (method, _params, onEvent) => {
      subscribed.push(method);
      if (method === "artifact.subscribe") return { snapshot: views, unsubscribe: releasedViews };
      pings.push(() => onEvent({}));
      return { snapshot: null, unsubscribe: released };
    }),
  };
  return { client, requests, pings, released, releasedViews, subscribed };
}

/** A published app's row as `artifact.subscribe` sends it, its facts naming the session that published it. */
function appView(index: number, published?: ArtifactView["published"]): ArtifactView {
  const artifactId = `01J9ZZZZZZZZZZZZZZZZZZZZ${String(index).padStart(2, "0")}`;
  return {
    artifactId,
    artifactKey: `${STUDIO}:${artifactId}`,
    title: `App ${index}`,
    kind: "folder",
    originDeviceId: STUDIO,
    originDeviceName: "studio",
    originBootId: "boot-1",
    originOnline: true,
    url: "https://studio.example.ts.net:12000/",
    advertisedAvailability: "active",
    availability: "active",
    availabilityAt: 500 * index,
    publishedAt: 500 * index,
    updatedAt: 500 * index,
    openable: true,
    editable: true,
    ...(published !== undefined ? { published } : {}),
  };
}

describe("<SessionStack> — a session's things over the window's client", () => {
  it("asks the fold once by its sessions, re-asks on a ping, and shares one subscription between piles", async () => {
    const door = fakeClient([page(1), page(2), page(3, { sessionId: "ses-other" })]);
    mount(
      <>
        <SessionStack client={door.client} sessionIds={["ses-root"]} />
        <SessionStack client={door.client} sessionIds={["ses-other"]} />
      </>,
    );
    await settle();
    const lists = door.requests.filter((one) => one.method === "index.apps.list");
    expect(lists.map((one) => one.params)).toEqual([
      { scope: "mesh", sessionIds: ["ses-root"], limit: STACK.LIMIT },
      { scope: "mesh", sessionIds: ["ses-other"], limit: STACK.LIMIT },
    ]);
    // one fold feed and (PB-1) one `artifact.*` feed, each shared by every pile on the window
    expect(door.subscribed).toEqual(["index.apps.subscribe", "artifact.subscribe"]);
    expect($$(".vf-session-stack")).toHaveLength(2);
    await act(async () => door.pings[0]?.());
    await settle();
    expect(door.requests.filter((one) => one.method === "index.apps.list")).toHaveLength(4);
    act(() => root?.unmount());
    root = null;
    await settle();
    expect(door.released).toHaveBeenCalledTimes(1);
    expect(door.releasedViews).toHaveBeenCalledTimes(1);
  });

  // PB-1 (2026-12-04; AP-D7 (a)) — a session's published apps stand on its pile beside its pages, by the fold's rule
  it("holds the apps its session published, a delegated session's at its root, and none published before the field", async () => {
    const door = fakeClient(
      [page(1)],
      [
        appView(1, { version: 1, versions: 1, by: "agent", sessionId: "ses-root" }),
        appView(2, {
          version: 3,
          versions: 3,
          by: "agent",
          sessionId: "ses-helper",
          rootSessionId: "ses-root",
        }),
        appView(3, { version: 1, versions: 1, by: "agent", sessionId: "ses-other" }),
        // published before the field, and a Live app: neither names a session
        appView(4, { version: 1, versions: 1, by: "agent" }),
        appView(5),
      ],
    );
    mount(<SessionStack client={door.client} sessionIds={["ses-root"]} />);
    await settle();
    expect($(".vf-session-stack__open")?.getAttribute("aria-label")).toBe(
      "Made in this session: 1 page · 2 apps",
    );
    // a press on one opens it as the shelf does: its own address, through the home
    act(() => $(".vf-session-stack__open")?.click());
    await settle();
    const app = $$(".vf-session-stack__thing").find(
      (one) => one.getAttribute("aria-label") === "App 2, an app. Open it",
    );
    expect(app, "the delegated session's app stands on its root's pile").toBeDefined();
    act(() => app?.click());
    await settle();
    expect(door.requests.filter((one) => one.method === "artifact.reveal")).toEqual([
      {
        method: "artifact.reveal",
        params: { artifactKey: `${STUDIO}:01J9ZZZZZZZZZZZZZZZZZZZZ02` },
      },
    ]);
  });

  // AP-7c (2026-12-04; the person's ruling 1b) — a published row is an app or a page by its DECLARED kind: a page its
  // session published stands on the pile as a page, and a URL page (a `link` row, no address) opens by the same door
  it("holds the pages its session published as pages, a URL page among them, and opens each through the reveal", async () => {
    const pageFacts = (index: number) =>
      ({
        version: 1,
        versions: 1,
        by: "agent",
        kind: "page",
        pageId: hex64(index + 40),
        sessionId: "ses-root",
      }) as const;
    const kept = { ...appView(6, pageFacts(6)), title: "Tide Tables" };
    const { url: _none, ...served } = appView(7, pageFacts(7));
    const site: ArtifactView = {
      ...served,
      title: "Temple Hours",
      kind: "link",
      link: "https://temples.example.jp/hours",
    };
    const door = fakeClient(
      [page(1)],
      [kept, site, appView(1, { version: 1, versions: 1, by: "agent", sessionId: "ses-root" })],
    );
    mount(<SessionStack client={door.client} sessionIds={["ses-root"]} />);
    await settle();
    expect($(".vf-session-stack__open")?.getAttribute("aria-label")).toBe(
      "Made in this session: 3 pages · 1 app",
    );
    act(() => $(".vf-session-stack__open")?.click());
    await settle();
    const named = (label: string) =>
      $$(".vf-session-stack__thing").find((one) => one.getAttribute("aria-label") === label);
    expect(named("Tide Tables, a page. Open it"), "a kept page is a page").toBeDefined();
    const url = named("Temple Hours, a page. Open it");
    expect(url, "a URL page is a page, pressable with no address").toBeDefined();
    expect(url?.getAttribute("aria-disabled")).toBeNull();
    expect(named("App 1, an app. Open it")).toBeDefined();
    act(() => url?.click());
    await settle();
    expect(door.requests.filter((one) => one.method === "artifact.reveal")).toEqual([
      { method: "artifact.reveal", params: { artifactKey: site.artifactKey } },
    ]);
  });

  it("keeps its own sessions' rows alone when a home from before sessionIds answers the whole fold", async () => {
    const door = fakeClient([
      page(1),
      page(2, { sessionId: "ses-child", rootSessionId: "ses-root" }),
      page(3, { sessionId: "ses-other" }),
    ]);
    mount(<SessionStack client={door.client} sessionIds={["ses-root"]} />);
    await settle();
    expect($(".vf-session-stack__open")?.getAttribute("aria-label")).toBe(
      "Made in this session: 2 pages",
    );
  });

  it("draws none with no session, and none for a session that made nothing", async () => {
    const empty = fakeClient([]);
    mount(<SessionStack client={empty.client} sessionIds={["ses-root"]} />);
    await settle();
    expect($(".vf-session-stack")).toBeNull();
    const door = fakeClient([page(1)]);
    act(() => root?.render(<SessionStack client={door.client} sessionIds={[]} />));
    await settle();
    expect(door.requests).toEqual([]);
  });

  it("opens a page as the shelf does: by its open, else by its link, and an app by its port", async () => {
    const door = fakeClient([]);
    const read = {
      rows: [
        page(1),
        page(2, { openable: false, hostedUrl: "https://claude.ai/public/artifacts/abc" }),
      ],
      sources: [SOURCE],
    };
    const openLink = vi.fn();
    const appOpen = vi.fn();
    const app: ShelfApp = {
      key: "trip",
      title: "Trip Planner",
      at: 1,
      favorite: false,
      live: false,
      public: false,
      open: appOpen,
    };
    const made = { apps: [app], pages: [] };
    const things = stackThings(read, made);
    const titled = (title: string): StackThing =>
      things.find((one) => one.title === title) as StackThing;
    openStackThing(titled("Page 1"), read, made, door.client, openLink);
    await settle();
    expect(door.requests).toEqual([
      {
        method: "artifact.open",
        params: { appId: hex64(1), device: STUDIO, reveal: true },
      },
    ]);
    openStackThing(titled("Page 2"), read, made, door.client, openLink);
    expect(openLink).toHaveBeenCalledWith("https://claude.ai/public/artifacts/abc");
    expect(door.requests).toHaveLength(1);
    openStackThing(titled("Trip Planner"), read, made, door.client, openLink);
    expect(appOpen).toHaveBeenCalledTimes(1);
  });
});

// ── 4. History's foot, Godview's mount ──────────────────────────────────────────────────────────

describe("where the pile stands: History's foot and Godview's pane", () => {
  it("stands on the left of ④'s foot for the chosen session: the pane's pile, fanned there, a sticker opening one (HB-D1 (a))", () => {
    const open = vi.fn();
    const things = [thing(1), thing(2, { kind: "app" }), thing(3, { opens: false })];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root?.render(<HistoryFoot act={null} made={{ things, open }} run={undefined} door={null} />),
    );
    const foot = container.querySelector(".vf-history-foot");
    const pile = foot?.querySelector<HTMLButtonElement>(".vf-session-stack__open");
    expect(pile?.getAttribute("aria-label")).toBe(stackPileName(things));
    act(() => pile?.click());
    const stickers = [
      ...(foot?.querySelectorAll<HTMLButtonElement>(".vf-session-stack__thing") ?? []),
    ];
    expect(stickers).toHaveLength(3);
    act(() => stickers[1]?.click());
    expect(open).toHaveBeenCalledWith(things[1]);
    // one that does not open is said so, and opens nothing
    expect(stickers[2]?.getAttribute("aria-disabled")).toBe("true");
    act(() => stickers[2]?.click());
    expect(open).toHaveBeenCalledTimes(1);
    // nothing made: no pile
    act(() =>
      root?.render(
        <HistoryFoot act={null} made={{ things: [], open }} run={undefined} door={null} />,
      ),
    );
    expect(container.querySelector(".vf-session-stack")).toBeNull();
  });

  it("is mounted in every Godview pane's frame beside the tool stickers, and reads its sessions through index.sessions", () => {
    const deck = readFileSync(join(PACKAGE_ROOT, "src/godview/GodviewDeck.tsx"), "utf8");
    const tools = deck.indexOf("<PaneToolStickers pane={props.pane}");
    const stack = deck.indexOf("<PaneSessionStack pane={props.pane} sessionId={session.id} />");
    expect(tools).toBeGreaterThan(-1);
    expect(stack).toBeGreaterThan(tools);
    const pane = readFileSync(
      join(PACKAGE_ROOT, "src/godview/pane-stickers/PaneSessionStack.tsx"),
      "utf8",
    );
    expect(pane).toContain('"index.sessions", { nativeSessionIds: [native] }');
    expect(pane).toContain("createPortal(<SessionStack");
  });
});

// ── 5. the stylesheet ───────────────────────────────────────────────────────────────────────────

const rule = (selector: string): string => {
  const at = CSS.indexOf(`\n${selector} {`);
  return at < 0 ? "" : CSS.slice(at, CSS.indexOf("\n}", at));
};

describe("the pile's form (session-stack.css; tokens only)", () => {
  it("stands 7 in from the left and 4 up from the foot, each later sticker over a third of the one before, fanned 6 apart", () => {
    const pile = rule(".vf-session-stack");
    expect(pile).toContain("left: 7px;");
    expect(pile).toContain("bottom: 4px;");
    expect(rule(".vf-session-stack__pile > .vf-session-sticker + .vf-session-sticker")).toContain(
      "margin-left: -7px;",
    );
    expect(rule(".vf-session-stack[data-fanned]")).toContain("gap: 6px;");
    expect(rule(".vf-session-stack[data-fanned] .vf-session-sticker")).toContain(
      "transform: translateY(-2px);",
    );
  });

  it("cuts a page to 30 × 19 and an app to the 22 box, on §2.8's paper", () => {
    expect(rule('.vf-session-sticker[data-kind="page"] .vf-session-sticker__paper')).toContain(
      "width: 30px;",
    );
    expect(rule('.vf-session-sticker[data-kind="page"] .vf-session-sticker__paper')).toContain(
      "height: 19px;",
    );
    expect(rule('.vf-session-sticker[data-kind="app"] .vf-session-sticker__paper')).toContain(
      "width: var(--vf-pane-sticker-size);",
    );
    const paper = rule(".vf-session-sticker__paper");
    expect(paper).toContain("background: var(--vf-sticker-edge);");
    expect(paper).toContain("padding: var(--vf-pane-sticker-edge);");
  });

  it("holds still under reduced motion and with Godview's animations off, and animates no loop", () => {
    const reduced = CSS.slice(CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(
      /\.vf-session-stack__thing \.vf-session-sticker \{\s*transition: none;/u,
    );
    expect(CSS).toContain('.vf-godview[data-godview-animations="off"] .vf-session-stack');
    expect(CSS).not.toContain("@keyframes");
    expect(CSS).not.toMatch(/animation:/u);
  });

  it("names no colour and owns only its own selectors", () => {
    const RULES = CSS.replace(/\/\*[\s\S]*?\*\//gu, "");
    const COLOUR_LITERAL =
      /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(|:\s*(?:white|black)\b/i;
    expect(RULES.split("\n").filter((line) => COLOUR_LITERAL.test(line))).toEqual([]);
    const selectors = [...RULES.matchAll(/^([^\s@/*}][^{]*)\{/gmu)].map((m) => m[1]?.trim() ?? "");
    for (const selector of selectors) expect(selector, selector).toMatch(/\.vf-session-/u);
  });
});
