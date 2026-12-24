// @vitest-environment happy-dom
/**
 * One Frame FR-3 — the head, at the grain the repo tests chrome: the shipping
 * `HeadView` on its real controller (`Head`), with a plain fake document
 * manager (no sockets), a fake canvas door (the path and the camera), and a
 * stateful harness standing where FieldView does as the frame's ONE owner of
 * the open surface and its one reading of the shelf the sheet shows. The name
 * pill (one name at the top, the crumbs folded in a folder, FitPath, renaming
 * on a double-click, the sync dot), the fields explorer it grows into (the old
 * file pill's cases, carried over), the zoom readout and its solid menu, and
 * the zoom's keys. HN-8 (PL-D1, PL-D2): the package and its standing dot, the
 * sheet's two shelves, the Hub hosted on Artifacts as the right edge's drawer
 * hosted it (edge-tray.test's hosting cases, moved here with the tray's
 * retirement; its fold on an unbind retired with it, and the shelf's words for
 * why it has no Hub stand in its place), and the same sheet under a cover,
 * grown from the package circle — with the circle beside it where the two hand
 * over (its keyboard, its bar). The model is head-model.test's; delivery from
 * a focused pane is the godview smoke's 11i. MA-4c (MA-D13 (a); DESIGN.md §8
 * "Artifacts — the Artifacts shelf's contents" as amended 2026-11-05, §9
 * "Apps"): the shelf's screen words are Apps — the Hub's states speak for Live
 * alone — and the shelf holds From your agents after the Hub, asked with the
 * window's client the head's feed hands it; the internal names stay. A3
 * (2026-12-03; §8 "The head" and "Artifacts" as amended that day): the pill
 * holds the field alone, Apps grows from the package circle in every view,
 * Canvas too, and the shelf holds the islands, then Live on its own island.
 * SA-3 (2026-12-24): the readout stands beside Apps and the right end is the
 * sparks' row's; the pill gives up the wider end on both sides.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ArtifactAvailability,
  ArtifactView,
  DocSyncStatus,
  FrameView,
  FrameZoomAct,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SyncQuestionDoor } from "../src/account/sync-question";
import type { DocManagerApi, DocManagerState } from "../src/doc-manager";
import { resetDocSyncStatuses, setDocSyncStatuses } from "../src/doc-sync-store";
import { SHELF_WORDS, shelfShowAll } from "../src/frame/apps/shelf";
import { publishGodviewDeck, resetGodviewDeckDoorForTest } from "../src/frame/deck-door";
import type { FrameSurface } from "../src/frame/frame-surface";
import { Head, useShownShelf } from "../src/frame/Head";
import {
  resetArtifactCatalog,
  setArtifactCatalog,
  setHeadAppsClient,
  useArtifactCatalogFeed,
} from "../src/frame/head-artifacts";
import type { HeadCanvas, HeadCrumb } from "../src/frame/head-canvas";
import { PackageCircle } from "../src/frame/PackageCircle";
import { publishSparksRowWidth } from "../src/frame/sparks/row-width";
import type { ViewKeys } from "../src/frame/views";

// The plugin registry as the window's feed sets it: none until a test says
// otherwise (no daemon has answered).
const registry = vi.hoisted(() => ({ snapshot: null as unknown }));
vi.mock("../src/plugin-host/plugin-registry-store", () => ({
  usePluginRegistrySnapshot: () => registry.snapshot,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DOC_A = "1f0d7a2e-3c44-4b8a-9e51-6d2f8c0a7b19";
const DOC_B = "2a1b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";

function fakeManager(overrides?: Partial<DocManagerState>) {
  let state: DocManagerState = {
    phase: "ready",
    loading: null,
    doc: { docId: DOC_A, name: "Field" },
    docs: [
      {
        docId: DOC_A,
        name: "Field",
        updatedAt: Date.now() - 60_000,
        baseEpoch: 0,
        engineSchema: 2,
        sizeBytes: 10,
      },
      {
        docId: DOC_B,
        name: "Studio",
        updatedAt: Date.now() - 7_200_000,
        baseEpoch: 0,
        engineSchema: 2,
        sizeBytes: 10,
      },
    ],
    thumbnailUrls: { [DOC_B]: "blob:studio-thumbnail" },
    pending: null,
    ...overrides,
  };
  const listeners = new Set<() => void>();
  const manager: DocManagerApi = {
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getState: () => state,
    refreshDocs: vi.fn(async () => state.docs),
    rename: vi.fn(async (name: string) => {
      state = { ...state, doc: state.doc ? { ...state.doc, name } : null };
      for (const fn of listeners) fn();
    }),
    createDoc: vi.fn(async () => {}),
    switchTo: vi.fn(async () => {}),
    setSyncIntent: vi.fn(async (docId: string, intent: "sync" | "local") => {
      // The real manager patches from the entry the daemon returns; the fake
      // does the same so the chip is read back from the REGISTRY row, which is
      // the property under test (never from the sync stream).
      state = {
        ...state,
        docs: state.docs.map((d) => (d.docId === docId ? { ...d, syncIntent: intent } : d)),
      };
      for (const fn of listeners) fn();
    }),
  };
  return manager;
}

/** The head's canvas door over fake facts, its ops spied. */
function fakeCanvas(init: { path?: readonly HeadCrumb[]; zoom?: number } = {}) {
  let path = init.path ?? [];
  let zoom = init.zoom ?? 1;
  const pathFns = new Set<() => void>();
  const zoomFns = new Set<() => void>();
  const say = (fns: Set<() => void>): void => {
    for (const fn of [...fns]) fn();
  };
  const door = {
    path: () => path,
    subscribePath: (fn: () => void) => {
      pathFns.add(fn);
      return () => {
        pathFns.delete(fn);
      };
    },
    percent: () => Math.round(zoom * 100),
    subscribePercent: (fn: () => void) => {
      zoomFns.add(fn);
      return () => {
        zoomFns.delete(fn);
      };
    },
    zoom: () => zoom,
    zoomTo: vi.fn((next: number) => {
      zoom = next;
      say(zoomFns);
    }),
    zoomToFit: vi.fn(() => {
      zoom = 0.86;
      say(zoomFns);
    }),
    exitTo: vi.fn((depth: number) => {
      path = path.filter((crumb) => crumb.depth <= depth);
      say(pathFns);
    }),
    /** The canvas moved under the head (a test's hand on the nav stack). */
    goTo(next: readonly HeadCrumb[]) {
      path = next;
      say(pathFns);
    },
  } satisfies HeadCanvas & { goTo(next: readonly HeadCrumb[]): void };
  return door;
}

/** A C6-4 status with honest defaults; tests override what they assert. */
function syncStatus(overrides: Partial<DocSyncStatus> & { docId: string }): DocSyncStatus {
  return {
    name: "Field",
    state: "in-step",
    pendingRecords: 0,
    peers: [{ peer: "dev-b", reachable: true, lastExchangeAt: 1_700_000_000_000 }],
    reason: null,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

/** One catalog row as `artifact.subscribe` sends it whole, its source there or not. */
function artifact(title: string, availability: ArtifactAvailability, index = 0): ArtifactView {
  const artifactId = `01J3QH5XX6M8QPK7R2B4F9C1T${index}`;
  return {
    artifactId,
    artifactKey: `device-a:${artifactId}`,
    title,
    kind: "proxy",
    originDeviceId: "device-a",
    originDeviceName: "Studio Mac",
    originBootId: "boot-a",
    originOnline: availability !== "offline",
    advertisedAvailability:
      availability === "offline" || availability === "unknown" ? "active" : availability,
    availability,
    availabilityAt: 1_722_000_000_000,
    publishedAt: 1_722_000_000_000,
    updatedAt: 1_722_000_000_000,
    openable: availability === "active",
    editable: true,
  };
}

/** MA-4c — the window's fieldd client as From your agents asks it (`MadeAppsClient`, structurally
 * the window's `FielddClient`): every ask and every subscription recorded, each subscription's
 * letting go too. Its answers are the doors' emptiest true ones — no apps, no sources, no
 * projects — so the group stands with nothing in it; the group's own rows are made-apps.test's. */
function appsDoor() {
  const asked: Array<{ readonly method: string; readonly params: unknown }> = [];
  const released: string[] = [];
  const client = {
    request: vi.fn(async (method: string, params: Record<string, unknown>) => {
      asked.push({ method, params });
      if (method === "index.apps.list") return { rows: [], sources: [] };
      if (method === "project.list") return { rows: [], sources: [], groupingVersion: 1 };
      return {};
    }),
    subscribe: vi.fn(
      async (
        method: string,
        params: Record<string, unknown>,
        _onEvent: (event: unknown) => void,
      ) => {
        asked.push({ method, params });
        return {
          snapshot: method === "artifact.subscribe" ? [] : null,
          unsubscribe: () => {
            released.push(method);
          },
        };
      },
    ),
  };
  /** The methods asked, in order. */
  const methods = (): string[] => asked.map((call) => call.method);
  return { client, asked, released, methods };
}

/** Live and From your agents over the window's client, as the head's feed hands it in. */
function giveClient(): ReturnType<typeof appsDoor> {
  const door = appsDoor();
  act(() => setHeadAppsClient(door.client));
  return door;
}

/** Live in a shelf: the panel's own root, the region named "Live". */
function liveIn(within: Element | null | undefined): HTMLElement | null {
  return within?.querySelector<HTMLElement>(".vf-artifact-panel") ?? null;
}

/** Let the made group's first asks and their answers land (they are promises, never timers). */
async function settle(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
  });
}

let root: Root | null = null;
let host: HTMLElement | null = null;
let pane: HTMLElement | null = null;
let surfaceNow: FrameSurface | null = null;
let setSurfaceNow: ((next: FrameSurface | null) => void) | null = null;
let setViewNow: ((view: FrameView) => void) | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  pane?.remove();
  root = null;
  host = null;
  pane = null;
  surfaceNow = null;
  setSurfaceNow = null;
  setViewNow = null;
  document.body.innerHTML = "";
  act(() => resetDocSyncStatuses());
  act(() => resetArtifactCatalog());
  act(() => setHeadAppsClient(null));
  registry.snapshot = null;
  resetGodviewDeckDoorForTest();
  act(() => publishSparksRowWidth(0));
  vi.useRealTimers();
});

interface Mounted {
  manager: DocManagerApi;
  canvas: ReturnType<typeof fakeCanvas>;
}

function mount(
  options: {
    manager?: DocManagerApi;
    canvas?: ReturnType<typeof fakeCanvas>;
    view?: FrameView;
    keys?: ViewKeys;
    open?: FrameSurface | null;
    menuZoom?: (handler: (act: FrameZoomAct) => void) => () => void;
    syncQuestion?: SyncQuestionDoor;
    /** Stand the package circle beside the head, before it, as ChromeLayer mounts the two. */
    circle?: boolean;
  } = {},
): Mounted {
  const used: Mounted = {
    manager: options.manager ?? fakeManager(),
    canvas: options.canvas ?? fakeCanvas(),
  };
  function Owner(): React.ReactElement {
    // FieldView's place: the frame's one owner of the open surface — and the
    // window's view, which nothing here folds the owner on (the line does) —
    // and its one reading of the shelf the sheet shows, handed to the head and
    // the circle alike.
    const [surface, setSurface] = useState<FrameSurface | null>(options.open ?? null);
    const [view, setView] = useState<FrameView>(options.view ?? "canvas");
    const shelf = useShownShelf(surface, view);
    surfaceNow = surface;
    setSurfaceNow = setSurface;
    setViewNow = setView;
    return (
      <>
        {options.circle === true ? (
          <PackageCircle view={view} surface={surface} shelf={shelf} onSurfaceChange={setSurface} />
        ) : null}
        <Head
          manager={used.manager}
          canvas={used.canvas}
          view={view}
          keys={options.keys ?? "mac"}
          surface={surface}
          shelf={shelf}
          onSurfaceChange={setSurface}
          {...(options.menuZoom !== undefined ? { menuZoom: options.menuZoom } : {})}
          {...(options.syncQuestion !== undefined ? { syncQuestion: options.syncQuestion } : {})}
        />
      </>
    );
  }
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root?.render(<Owner />));
  return used;
}

const $ = <T extends Element = HTMLElement>(selector: string): T | null =>
  host?.querySelector<T>(selector) ?? null;
const $$ = (selector: string): HTMLElement[] => [
  ...(host?.querySelectorAll<HTMLElement>(selector) ?? []),
];
const button = (label: string): HTMLButtonElement => {
  const found = $$("button").find(
    (b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label,
  );
  if (found === undefined) throw new Error(`no button ${label}`);
  return found as HTMLButtonElement;
};

/** A click with the count a person's clicking gives it (0: the keyboard's). */
function clickTimes(target: Element, detail: number): void {
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }));
  });
}

function press(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** The names the pill shows, as it shows them: the crumbs, then the name. */
const pathNames = (): string[] =>
  $$(".vf-head-path > :is(.vf-head-crumb, .vf-head-name, .vf-head-here)").map(
    (name) => name.textContent ?? "",
  );

describe("the name pill (FR-3, FC-D9)", () => {
  it("is ONE name at the field's top — no back button, no Root (F12)", () => {
    mount();
    expect(pathNames()).toEqual(["Field"]);
    expect($$(".vf-head-crumb")).toHaveLength(0);
    expect(host?.textContent).not.toContain("Root");
    expect(
      $$("button").some((b) => /back/iu.test(`${b.title} ${b.getAttribute("aria-label") ?? ""}`)),
    ).toBe(false);
  });

  it("folds the crumbs in inside a folder: earlier names go there in one flight, the last is the name", () => {
    const { canvas } = mount({
      canvas: fakeCanvas({
        path: [
          { depth: 1, label: "Launch notes" },
          { depth: 2, label: "Sketches" },
        ],
      }),
    });
    expect(pathNames()).toEqual(["Field", "Launch notes", "Sketches"]);
    expect($(".vf-head-here")?.getAttribute("aria-current")).toBe("location");
    // Esc goes up one — said on the parent's tooltip, and only there.
    const crumbs = $$(".vf-head-crumb");
    expect(crumbs.map((c) => c.title)).toEqual([
      "Back to the field's top",
      "Go up to Launch notes  Esc",
    ]);
    act(() => crumbs[0]?.click());
    expect(canvas.exitTo).toHaveBeenCalledWith(0);
    expect(pathNames()).toEqual(["Field"]);
  });

  it("follows the canvas: a folder entered shows, a folder left goes", () => {
    const { canvas } = mount();
    act(() => canvas.goTo([{ depth: 1, label: "Moodboard" }]));
    expect(pathNames()).toEqual(["Field", "Moodboard"]);
    act(() => canvas.goTo([]));
    expect(pathNames()).toEqual(["Field"]);
  });

  /** A layout stand-in for FitPath: 8px a character, and `room()` px for the
   * path. Returns the restore. */
  function stubLayout(room: () => number): () => void {
    const proto = HTMLElement.prototype;
    const client = Object.getOwnPropertyDescriptor(proto, "clientWidth");
    const scroll = Object.getOwnPropertyDescriptor(proto, "scrollWidth");
    Object.defineProperty(proto, "clientWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("vf-head-path") ? room() : 0;
      },
    });
    Object.defineProperty(proto, "scrollWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("vf-head-path") ? (this.textContent ?? "").length * 8 : 0;
      },
    });
    return () => {
      if (client !== undefined) Object.defineProperty(proto, "clientWidth", client);
      else Reflect.deleteProperty(proto, "clientWidth");
      if (scroll !== undefined) Object.defineProperty(proto, "scrollWidth", scroll);
      else Reflect.deleteProperty(proto, "scrollWidth");
    };
  }

  const LONG: readonly HeadCrumb[] = [
    { depth: 1, label: "Launch notes" },
    { depth: 2, label: "Sketches" },
  ];

  it("drops whole leading names when the path is too long — FitPath, never a name cut (F13)", () => {
    const restore = stubLayout(() => 160);
    try {
      const { canvas } = mount({ canvas: fakeCanvas({ path: LONG }) });
      // "FieldLaunch notesSketches" is 200px: the field's name goes, then
      // "Launch notes" — whole — behind one "…" that names them both.
      expect(pathNames()).toEqual(["…", "Sketches"]);
      const hidden = $$(".vf-head-crumb")[0];
      expect(hidden?.title).toBe("Field › Launch notes");
      expect(hidden?.getAttribute("aria-label")).toBe("Go up to Launch notes");
      // Nothing is left to drop, so the last name alone may now end in "…".
      expect($(".vf-head-path")?.getAttribute("data-fit")).toBe("floor");
      act(() => hidden?.click());
      expect(canvas.exitTo).toHaveBeenCalledWith(1);
      // A path that fits again shows whole.
      act(() => canvas.goTo([{ depth: 1, label: "Moodboard" }]));
      expect(pathNames()).toEqual(["Field", "Moodboard"]);
    } finally {
      restore();
    }
  });

  it("starts FitPath again when the pill's morph ends — closing the explorer leaves no name cut", () => {
    // Closing measures at the START of the shrink, with room to spare; the
    // END is where the room runs out.
    let room = 400;
    const restore = stubLayout(() => room);
    try {
      mount({ canvas: fakeCanvas({ path: LONG }) });
      expect(pathNames()).toEqual(["Field", "Launch notes", "Sketches"]);
      room = 160;
      const end = new Event("transitionend", { bubbles: true });
      Object.defineProperty(end, "propertyName", { value: "width" });
      act(() => {
        $("[data-head-place]")?.dispatchEvent(end);
      });
      expect(pathNames()).toEqual(["…", "Sketches"]);
    } finally {
      restore();
    }
  });

  it("starts FitPath again as the sparks' row takes its room, and again as it gives it back (SA-3)", () => {
    // a window 920 wide: the path has what the pill's two sides leave of it
    const side = (): number =>
      Number.parseFloat($("[data-head-place]")?.style.getPropertyValue("--vf-head-side") ?? "");
    const restore = stubLayout(() => 920 - 2 * side());
    try {
      mount({ canvas: fakeCanvas({ path: [...LONG, { depth: 3, label: "Boards" }] }) });
      const whole = ["Field", "Launch notes", "Sketches", "Boards"];
      expect(pathNames()).toEqual(whole);
      // Five stars and a call's pill, 312 wide: 16 from the window's end and one head gap (12)
      // leave 240, and the path is 248. (Godview's circles keep 8 from the row; the pill keeps 12.)
      act(() => publishSparksRowWidth(312));
      expect(pathNames()).toEqual(["…", "Launch notes", "Sketches", "Boards"]);
      act(() => publishSparksRowWidth(0));
      expect(pathNames()).toEqual(whole);
    } finally {
      restore();
    }
  });

  it("renames on a double-click — one click does nothing — and Return commits through the manager", () => {
    const { manager } = mount();
    const name = $(".vf-head-name") as HTMLButtonElement;
    clickTimes(name, 1);
    expect($(".vf-head-rename")).toBeNull();
    clickTimes(name, 2);
    const input = $(".vf-head-rename") as HTMLInputElement;
    expect(input.value).toBe("Field");
    expect(document.activeElement).toBe(input);
    act(() => setInputValue(input, "Atelier"));
    press(input, { key: "Enter" });
    expect(manager.rename).toHaveBeenCalledTimes(1);
    expect(manager.rename).toHaveBeenCalledWith("Atelier");
    expect(pathNames()).toEqual(["Atelier"]);
  });

  it("renames from the keyboard too: Return or Space on the focused name (a click with no count)", () => {
    mount();
    clickTimes($(".vf-head-name") as HTMLButtonElement, 0);
    expect($(".vf-head-rename")).not.toBeNull();
  });

  it("puts the name back on Esc, and sends nothing unchanged or empty", () => {
    const { manager } = mount();
    clickTimes($(".vf-head-name") as HTMLButtonElement, 2);
    let input = $(".vf-head-rename") as HTMLInputElement;
    act(() => setInputValue(input, "Nope"));
    press(input, { key: "Escape" });
    expect(pathNames()).toEqual(["Field"]);
    clickTimes($(".vf-head-name") as HTMLButtonElement, 2);
    input = $(".vf-head-rename") as HTMLInputElement;
    act(() => setInputValue(input, "   "));
    press(input, { key: "Enter" });
    clickTimes($(".vf-head-name") as HTMLButtonElement, 2);
    press($(".vf-head-rename") as HTMLInputElement, { key: "Enter" });
    expect(manager.rename).not.toHaveBeenCalled();
  });

  it("holds the name and New field while a field loads — never the chevron", () => {
    mount({
      manager: fakeManager({ phase: "loading", loading: { progress: 0.5, stage: "x" } }),
    });
    expect(($(".vf-head-name") as HTMLButtonElement).disabled).toBe(true);
    expect(button("New field").disabled).toBe(true);
    expect(button("Fields").disabled).toBe(false);
  });

  // One Frame FR-3 (one plus) and FR-5 (no keycaps): the head carries neither.
  it("draws no plus and no keycap", () => {
    mount();
    expect($('[data-head-place] [data-glyph="plus"]')).toBeNull();
    expect($(".vf-head-tools [data-glyph]")).toBeNull();
    expect($(".vf-head-row")?.textContent).not.toMatch(/[⊕+⇧⌘]/u);
  });
});

describe('under a cover (DESIGN.md §8 "The covers over the desk")', () => {
  const read = (file: string): string => readFileSync(join(process.cwd(), file), "utf8");
  const head = read("src/frame/head.css");
  const cover = read("src/frame/view-frame.css");
  const number = (text: string, pattern: RegExp): number => Number(text.match(pattern)?.[1]);

  it("goes with the canvas under any cover, and stands in Canvas", () => {
    for (const [view, covered] of [
      ["canvas", false],
      ["godview", true],
      ["history", true],
    ] as const) {
      mount({ view });
      const wrapper = $(".vf-head");
      expect(wrapper?.hasAttribute("data-covered"), view).toBe(covered);
      // the pill and the readout inherit the wrapper's visibility: both inside it
      expect(wrapper?.contains($(".vf-head-place")), view).toBe(true);
      expect(wrapper?.contains($(".vf-head-tools")), view).toBe(true);
      act(() => root?.unmount());
      root = null;
      host?.remove();
    }
  });

  it("hides by visibility once the cover has faded in, and keeps every box", () => {
    // no box of its own, so nothing moves; `visibility` keeps the pieces' boxes,
    // so the measured side and the Peek's find width read the same
    expect(head).toMatch(/^\.vf-head \{\s*display: contents;\s*\}/m);
    expect(head).toMatch(/^\.vf-head\[data-covered\] \{\s*visibility: hidden;/m);
    // the delay is the cover's own fade, in both motions
    const fade = number(cover, /^\.vf-cover \{[^}]*?transition:\s*opacity (\d+)ms/m);
    const reducedFade = number(cover, /\.vf-cover \{\s*transition:\s*opacity (\d+)ms/);
    expect([fade, reducedFade]).toEqual([100, 50]);
    expect(
      number(head, /^\.vf-head\[data-covered\] \{[^}]*transition: visibility 0s linear (\d+)ms/m),
    ).toBe(fade);
    expect(
      number(head, /\.vf-head\[data-covered\] \{\s*transition: visibility 0s linear (\d+)ms/),
    ).toBe(reducedFade);
  });
});

describe("the fields explorer, grown from the pill", () => {
  it("asks the one owner for the fields: the pill grows into the explorer, with a fresh list", () => {
    const { manager } = mount();
    expect($("[data-head-place]")?.dataset.open).toBe("false");
    act(() => button("Fields").click());
    expect(surfaceNow).toBe("fields");
    expect($("[data-head-place]")?.dataset.open).toBe("true");
    expect(manager.refreshDocs).toHaveBeenCalled();
    // Open, its head row is the field's name and the chevron that closes it.
    expect(button("Close the fields").title).toBe("Close  Esc");
    act(() => button("Close the fields").click());
    expect(surfaceNow).toBeNull();
  });

  it("heads the sheet with the field's name alone, even inside a folder", () => {
    mount({ canvas: fakeCanvas({ path: [{ depth: 1, label: "Sketches" }] }), open: "fields" });
    expect(pathNames()).toEqual(["Field"]);
  });

  it("puts New field first, in words; it closes the explorer and creates", () => {
    const { manager } = mount({ open: "fields" });
    const first = $(".vf-head-docs")?.firstElementChild?.querySelector("button");
    expect(first?.getAttribute("title")).toBe("New field");
    expect(first?.textContent).toBe("New field");
    act(() => first?.click());
    expect(surfaceNow).toBeNull();
    expect(manager.createDoc).toHaveBeenCalledTimes(1);
  });

  it("opens a tile's field and closes; the current tile only closes", () => {
    const { manager } = mount({ open: "fields" });
    act(() => ($('button[title="Field — current"]') as HTMLButtonElement).click());
    expect(surfaceNow).toBeNull();
    expect(manager.switchTo).not.toHaveBeenCalled();
    act(() => button("Fields").click());
    act(() => ($('button[title="Open Studio"]') as HTMLButtonElement).click());
    expect(surfaceNow).toBeNull();
    expect(manager.switchTo).toHaveBeenCalledWith(DOC_B);
  });

  it("uses a persisted thumbnail URL without asking the manager to make one", () => {
    const { manager } = mount({ open: "fields" });
    expect($('img[src="blob:studio-thumbnail"]')).not.toBeNull();
    expect(manager.refreshDocs).toHaveBeenCalledTimes(1);
  });

  it("closes on Esc, on the capture phase — the canvas's own Esc never hears it", () => {
    mount({ open: "fields" });
    const canvasEsc = vi.fn();
    window.addEventListener("keydown", canvasEsc);
    try {
      press(document.body, { key: "Escape" });
    } finally {
      window.removeEventListener("keydown", canvasEsc);
    }
    expect(surfaceNow).toBeNull();
    expect(canvasEsc).not.toHaveBeenCalled();
  });

  it("closes on the dim", () => {
    mount({ open: "fields" });
    act(() => ($(".vf-head-dim") as HTMLElement).click());
    expect(surfaceNow).toBeNull();
  });

  it("says an empty explorer is empty in words, never '⊕ creates one'", () => {
    mount({ manager: fakeManager({ docs: [] }), open: "fields" });
    expect(host?.textContent).toContain("No fields yet");
    expect(host?.textContent).not.toContain("⊕");
  });
  it("lists a board from before the desk with Delete — its tile never opens it (DK-3, ruling 7)", () => {
    const manager = fakeManager({ beforeTheDesk: [DOC_B] });
    const deleteDoc = vi.fn(async () => {});
    manager.deleteDoc = deleteDoc;
    mount({ manager, open: "fields" });
    const tile = $("[data-before-the-desk]");
    expect(tile?.querySelector(".vf-head-doc-name")?.textContent).toBe("Studio");
    expect(tile?.querySelector(".vf-head-doc-time")?.textContent).toBe("before the desk");
    // not a door: no open button, no sync chip, the old thumbnail not shown
    expect($('button[title="Open Studio"]')).toBeNull();
    expect(tile?.querySelector(".vf-head-doc-sync")).toBeNull();
    expect(tile?.querySelector("img")).toBeNull();
    const remove = tile?.querySelector<HTMLButtonElement>('button[title="Delete Studio"]');
    if (remove == null) throw new Error("no Delete on the tile");
    act(() => remove.click());
    expect(deleteDoc).toHaveBeenCalledWith(DOC_B);
    expect(manager.switchTo).not.toHaveBeenCalled();
  });
});

describe("in another window's place (DK-9, the launch's board)", () => {
  it("says the board is in memory — the name, an attention dot naming whose place it stands in — and never renames it", () => {
    act(() =>
      setDocSyncStatuses([syncStatus({ docId: DOC_A, state: "peer-declined", reason: "x" })]),
    );
    const manager = fakeManager({
      doc: { docId: "", name: "Studio" },
      heldElsewhere: { docId: DOC_B, name: "Studio" },
    });
    mount({ manager });
    expect(pathNames()).toEqual(["In memory"]);
    const dot = $("[data-sync-dot]") as HTMLElement;
    expect(dot.dataset.dot).toBe("attention");
    expect(dot.title).toBe(
      "“Studio” is open in another window — this window's board is in memory and saves nothing",
    );
    expect(dot.getAttribute("aria-label")).toBe(dot.title);
    clickTimes(button("In memory"), 2);
    expect($(".vf-head-rename")).toBeNull();
    expect(manager.rename).not.toHaveBeenCalled();
  });

  it("is the board's own name and its own dot again once the window holds a board", () => {
    act(() => setDocSyncStatuses([]));
    mount({ manager: fakeManager() });
    expect(pathNames()).toEqual(["Field"]);
    expect($("[data-sync-dot]")).toBeNull();
  });
});

describe("the sync dot and the tiles' sync words (C6-4, UA-D7)", () => {
  it("stays quiet for in-step AND for transient syncing — no flicker on routine traffic", () => {
    act(() => setDocSyncStatuses([syncStatus({ docId: DOC_A, state: "in-step" })]));
    mount();
    expect($("[data-sync-dot]")).toBeNull();
    act(() => setDocSyncStatuses([syncStatus({ docId: DOC_A, state: "syncing" })]));
    expect($("[data-sync-dot]")).toBeNull();
  });

  it("shows a muted dot for peer-offline whose title claims the last exchange, not now", () => {
    act(() => setDocSyncStatuses([syncStatus({ docId: DOC_A, state: "peer-offline" })]));
    mount();
    const dot = $("[data-sync-dot]") as HTMLElement;
    expect(dot.dataset.dot).toBe("muted");
    // F-C6-22 honesty: the words say what we knew and when — never "up to date".
    expect(dot.title).toMatch(
      /^One of your devices is offline — not everything here has reached it — last exchange /u,
    );
  });

  it("shows the attention dot for the needs-attention states", () => {
    act(() =>
      setDocSyncStatuses([
        syncStatus({ docId: DOC_A, state: "peer-declined", reason: "unknown-doc" }),
      ]),
    );
    mount();
    const dot = $("[data-sync-dot]") as HTMLElement;
    expect(dot.dataset.dot).toBe("attention");
    // the decline's own reason stays inside; the status names no peer, so none is said (IS-282-7)
    expect(dot.title).toMatch(
      /^This device didn't take some changes from another device — last exchange /u,
    );
    expect(dot.title).not.toContain("unknown-doc");
  });

  it("says a field parted by compaction as catching up, in attention (IS-282-7)", () => {
    act(() => setDocSyncStatuses([syncStatus({ docId: DOC_A, state: "epoch-stale" })]));
    mount();
    const dot = $("[data-sync-dot]") as HTMLElement;
    expect(dot.dataset.dot).toBe("attention");
    expect(dot.title).toMatch(/^Catching up with your other devices — last exchange /u);
  });

  it("counts what pending waits on", () => {
    act(() =>
      setDocSyncStatuses([syncStatus({ docId: DOC_A, state: "pending", pendingRecords: 3 })]),
    );
    mount();
    expect(($("[data-sync-dot]") as HTMLElement).title).toMatch(
      /^Waiting on 3 changes from another device — last exchange /u,
    );
  });

  it("keeps the dot to the CURRENT field; the others speak through their tiles", () => {
    act(() =>
      setDocSyncStatuses([
        syncStatus({ docId: DOC_A, state: "in-step" }),
        syncStatus({ docId: DOC_B, name: "Studio", state: "peer-offline" }),
      ]),
    );
    mount({ open: "fields" });
    expect($("[data-sync-dot]")).toBeNull();
    expect(host?.textContent).toContain("peer offline");
  });

  it("offers 'keep local' on a tile and wears 'local' on a gated one, read from the registry", () => {
    act(() => setDocSyncStatuses([]));
    const manager = fakeManager({
      docs: [
        {
          docId: DOC_A,
          name: "Field",
          updatedAt: Date.now(),
          baseEpoch: 0,
          engineSchema: 2,
          sizeBytes: 10,
        },
        {
          docId: DOC_B,
          name: "Studio",
          updatedAt: Date.now(),
          baseEpoch: 0,
          engineSchema: 2,
          sizeBytes: 10,
          syncIntent: "local",
        },
      ],
    });
    mount({ manager, open: "fields" });
    const chips = $$("[data-sync-intent]");
    expect(chips.map((c) => c.dataset.syncIntent)).toEqual(["sync", "local"]);
    expect(chips[0]?.textContent).toBe("keep local");
    expect(chips[1]?.textContent).toBe("local");
    expect(chips[1]?.title).toContain("stays on this device");
  });

  it("toggles a field's sync both ways through the manager", () => {
    const { manager } = mount({ open: "fields" });
    act(() => ($("[data-sync-intent]") as HTMLButtonElement).click());
    expect(manager.setSyncIntent).toHaveBeenCalledWith(DOC_A, "local");
    const gated = $("[data-sync-intent='local']") as HTMLButtonElement;
    expect(gated.textContent).toBe("local");
    act(() => gated.click());
    expect(manager.setSyncIntent).toHaveBeenLastCalledWith(DOC_A, "sync");
  });
});

describe("the zoom readout (FC-D8) and its solid menu (FC-D14)", () => {
  it("prints any zoom the desk allows, and disables Zoom in at the band's top (DK-3, ruling 5)", () => {
    const canvas = fakeCanvas({ zoom: 1e8 });
    const bounded = { ...canvas, bounds: () => ({ min: 1e-8, max: 1e8 }), percent: () => 1e10 };
    mount({ canvas: bounded as unknown as ReturnType<typeof fakeCanvas>, open: "zoom" });
    expect($(".vf-head-zoom")?.textContent).toBe("10,000,000,000%");
    expect(($('[data-act="in"]') as HTMLButtonElement).disabled).toBe(true);
    expect(($('[data-act="out"]') as HTMLButtonElement).disabled).toBe(false);
  });

  const readout = (): HTMLButtonElement => $(".vf-head-zoom") as HTMLButtonElement;
  const rows = (): string[] =>
    $$(".vf-head-zoom-menu .vf-menu-row").map((row) => row.textContent ?? "");

  it("says the zoom as one number, and follows the camera", () => {
    const { canvas } = mount();
    expect(readout().textContent).toBe("100%");
    act(() => canvas.zoomTo(1.25));
    expect(readout().textContent).toBe("125%");
  });

  it("grows its menu on a click — Zoom in ⌘+ · Zoom out ⌘− · Zoom to fit ⇧1 · Actual size ⌘0", () => {
    mount();
    clickTimes(readout(), 1);
    expect(surfaceNow).toBe("zoom");
    expect(readout().getAttribute("aria-expanded")).toBe("true");
    expect(rows()).toEqual(["Zoom in⌘+", "Zoom out⌘−", "Zoom to fit⇧1", "Actual size⌘0"]);
    expect($(".vf-head-zoom-menu [data-hot]")?.textContent).toBe("Zoom in⌘+");
    clickTimes(readout(), 1);
    expect(surfaceNow).toBeNull();
  });

  it("runs a row's act on the camera and folds", () => {
    const { canvas } = mount();
    const take = (name: string): void => {
      clickTimes(readout(), 1);
      const row = $$(".vf-head-zoom-menu .vf-menu-row").find((r) =>
        r.textContent?.startsWith(name),
      );
      act(() => row?.click());
      expect(surfaceNow).toBeNull();
    };
    take("Zoom in");
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(1.25);
    take("Zoom out");
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(1);
    take("Zoom to fit");
    expect(canvas.zoomToFit).toHaveBeenCalledOnce();
    take("Actual size");
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(1);
  });

  it("fits on a double-click, and the menu its first click grew folds", () => {
    const { canvas } = mount();
    clickTimes(readout(), 1);
    clickTimes(readout(), 2);
    expect(canvas.zoomToFit).toHaveBeenCalledOnce();
    expect(surfaceNow).toBeNull();
  });

  it("walks its rows with ↑ ↓ from the readout, takes the hot one on Return, folds on Esc", () => {
    const { canvas } = mount();
    press(readout(), { key: "ArrowDown" });
    expect(surfaceNow).toBe("zoom");
    press(readout(), { key: "ArrowDown" });
    press(readout(), { key: "ArrowDown" });
    expect($(".vf-head-zoom-menu [data-hot]")?.textContent).toBe("Zoom to fit⇧1");
    press(readout(), { key: "ArrowUp" });
    press(readout(), { key: "Enter" });
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(0.8);
    expect(surfaceNow).toBeNull();
    clickTimes(readout(), 1);
    press(document.body, { key: "Escape" });
    expect(surfaceNow).toBeNull();
    expect(document.activeElement).toBe(readout());
  });

  it("folds on a press anywhere else, and not on its own rows", () => {
    mount();
    clickTimes(readout(), 1);
    act(() => {
      $(".vf-head-zoom-menu .vf-menu-row")?.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true }),
      );
    });
    expect(surfaceNow).toBe("zoom");
    act(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(surfaceNow).toBeNull();
  });

  it("says the keys the Windows way off the Mac", () => {
    mount({ keys: "other" });
    clickTimes(readout(), 1);
    expect(rows()).toEqual([
      "Zoom inCtrl+Plus",
      "Zoom outCtrl+Minus",
      "Zoom to fitShift+1",
      "Actual sizeCtrl+0",
    ]);
  });
});

describe("the readout beside Apps, and the room the head's two ends leave the pill (SA-3)", () => {
  /** What the pill gives up on each side, as the view says it. */
  const side = (): string | undefined =>
    $("[data-head-place]")?.style.getPropertyValue("--vf-head-side");
  /** happy-dom lays nothing out: the readout, as wide as a window draws "100%", or `width`. `grow` draws it at another
   * width, as its digits do, and tells whoever watches its box. */
  function drawReadout(width = 66): { grow: (next: number) => void; restore: () => void } {
    let drawn = width;
    const box = HTMLElement.prototype.getBoundingClientRect;
    const measured = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains("vf-head-tools")
          ? new DOMRect(148, 8, drawn, 40)
          : box.call(this);
      });
    const watchers = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        #tell: () => void;
        constructor(callback: ResizeObserverCallback) {
          this.#tell = () => callback([], this as unknown as ResizeObserver);
        }
        observe(target: Element): void {
          if (target.classList.contains("vf-head-tools")) watchers.add(this.#tell);
        }
        unobserve(): void {}
        disconnect(): void {
          watchers.delete(this.#tell);
        }
      },
    );
    return {
      grow: (next) => {
        drawn = next;
        act(() => {
          for (const tell of watchers) tell();
        });
      },
      restore: () => {
        measured.mockRestore();
        vi.unstubAllGlobals();
      },
    };
  }

  it("stands one head gap after the package circle, on its line, and leaves the head's right end free", () => {
    const apps = ruleIn(CIRCLE_CSS, ".vf-package-circle");
    const at = ruleIn(HEAD_CSS, ".vf-head-tools");
    expect(px(at, "left")).toBe(px(apps, "left") + px(apps, "width") + 12);
    expect(px(at, "top")).toBe(px(apps, "top"));
    expect(declared(at, "right")).toBeUndefined();
  });

  it("is met left to right by Tab: Apps, the readout, then the pill", () => {
    mount({ circle: true });
    const stops = $$("button:not([disabled])").filter((stop) => stop.closest("[inert]") === null);
    expect(
      stops.slice(0, 3).map((stop) => stop.getAttribute("aria-label") ?? stop.textContent),
    ).toEqual(["Apps", "Zoom, 100%", "Field"]);
  });

  it("is out of the keyboard's reach, with the pill, while the Apps sheet lies over it, as it is out of the pointer's", () => {
    mount({ circle: true });
    const reached = (selector: string): boolean => {
      const control = $(selector);
      expect(control, selector).not.toBeNull();
      return control?.closest("[inert]") === null;
    };
    expect(reached(".vf-head-zoom")).toBe(true);
    act(() => circle().click());
    expect(surfaceNow).toBe("artifacts");
    // the sheet's own controls take the keyboard, and what its dim covers does not
    expect(reached(".vf-head-sheet-row button")).toBe(true);
    expect(reached(".vf-head-zoom")).toBe(false);
    expect(reached(".vf-head-name")).toBe(false);
    act(() => setSurfaceNow?.(null));
    expect(reached(".vf-head-zoom")).toBe(true);
    expect(reached(".vf-head-name")).toBe(true);
    // the pill's own sheet is grown from the pill, so it never puts itself out of reach
    act(() => setSurfaceNow?.("fields"));
    expect(reached(".vf-head-zoom")).toBe(true);
  });

  it("grows its menu from its left edge, a layer above the pill, whose shadow would fall on it (FC-D14)", () => {
    const menu = ruleIn(HEAD_CSS, ".vf-head-zoom-menu");
    expect(declared(menu, "left")).toBe("0");
    expect(declared(menu, "right")).toBeUndefined();
    expect(declared(menu, "transform-origin")).toBe("0 0");
    // the readout comes first in the document, so at the pill's own layer the pill would be drawn over the menu; the
    // Apps sheet's dim still lies over both
    const layer = (selector: string): number =>
      Number(declared(ruleIn(HEAD_CSS, selector), "z-index"));
    expect(layer(".vf-head-tools")).toBeGreaterThan(layer(".vf-head-place"));
    expect(layer(".vf-head-tools")).toBeLessThan(layer(".vf-head-dim[data-covered]"));
  });

  it("leaves by its own corner as the field changes: up, and to the left", () => {
    mount();
    const corner = $(".vf-head-tools")?.getAttribute("data-hud-flight");
    const flight = ruleIn(BASE_CSS, `[data-hud-flight="${corner}"]`);
    expect(Number.parseFloat(declared(flight, "--hud-flight-x") ?? "")).toBeLessThan(0);
    expect(Number.parseFloat(declared(flight, "--hud-flight-y") ?? "")).toBeLessThan(0);
  });

  it("gives the pill what the wider end leaves on both sides: the readout's, until the sparks' row is the wider", () => {
    const readout = drawReadout();
    try {
      mount();
      // 148 to the readout, its 66, one head gap
      expect(side()).toBe("226px");
      // one star's row, 40 wide and 16 in, is the narrower end
      act(() => publishSparksRowWidth(40));
      expect(side()).toBe("226px");
      // five stars and a call's pill: 16 in, 312 wide, one head gap
      act(() => publishSparksRowWidth(312));
      expect(side()).toBe("340px");
      act(() => publishSparksRowWidth(0));
      expect(side()).toBe("226px");
    } finally {
      readout.restore();
    }
  });

  it("gives way to the readout as wide as it really stands, so a long path never lies on its digits: 1,600% is 77.6 wide, 12,800% is 86", () => {
    const readout = drawReadout(77.6);
    try {
      const { canvas } = mount({ canvas: fakeCanvas({ zoom: 16 }) });
      // 148 to the readout, its 77.6 and the rest of that pixel, one head gap
      expect(side()).toBe("238px");
      // zoomed on, it grows where it stands, and the pill hears it from the readout's own box
      act(() => canvas.zoomTo(128));
      readout.grow(86);
      expect(side()).toBe("246px");
      act(() => canvas.zoomTo(1));
      readout.grow(66);
      expect(side()).toBe("226px");
    } finally {
      readout.restore();
    }
  });

  it("opens at the side it keeps: measuring the readout as it mounts changes nothing the pill would play in 600ms", () => {
    const readout = drawReadout();
    const said = vi.spyOn(CSSStyleDeclaration.prototype, "setProperty");
    try {
      mount();
      const sides = said.mock.calls
        .filter(([property]) => property === "--vf-head-side")
        .map(([, value]) => value);
      expect(sides).toEqual(["226px"]);
    } finally {
      said.mockRestore();
      readout.restore();
    }
  });

  it("says the same side in the sheet until the view has measured it: the readout at its narrowest", () => {
    const narrowest = px(ruleIn(HEAD_CSS, ".vf-head-zoom"), "min-width");
    const unmeasured = px(ruleIn(HEAD_CSS, ".vf-head-tools"), "left") + narrowest + 12;
    expect(declared(ruleIn(HEAD_CSS, ".vf-head-place"), "max-width")).toBe(
      `calc(100% - 2 * var(--vf-head-side, ${unmeasured}px))`,
    );
  });
});

describe("the zoom's keys (DK-D24) — Canvas's, on the bubble phase", () => {
  it("zooms the canvas on ⌘+ ⌘− ⌘0 ⇧1, and claims each key it takes", () => {
    const { canvas } = mount();
    expect(press(document.body, { key: "=", code: "Equal", metaKey: true }).defaultPrevented).toBe(
      true,
    );
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(1.25);
    press(document.body, { key: "-", code: "Minus", metaKey: true });
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(1);
    press(document.body, { key: "!", code: "Digit1", shiftKey: true });
    expect(canvas.zoomToFit).toHaveBeenCalledOnce();
    press(document.body, { key: "0", code: "Digit0", metaKey: true });
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(1);
    expect($(".vf-head-zoom")?.textContent).toBe("100%");
  });

  it("never fires inside a pane that holds the keyboard — claimed, or consuming its keys", () => {
    const { canvas } = mount();
    // A terminal on the canvas: design-007's claim marker.
    const claim = document.createElement("div");
    claim.setAttribute("data-canvas-keyboard", "");
    const input = document.createElement("textarea");
    claim.appendChild(input);
    document.body.appendChild(claim);
    press(input, { key: "=", code: "Equal", metaKey: true });
    press(input, { key: "0", code: "Digit0", metaKey: true });
    claim.remove();
    // A pane that consumes its own keys at the target (ghosttea's surface).
    pane = document.createElement("div");
    pane.tabIndex = 0;
    pane.addEventListener("keydown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    document.body.appendChild(pane);
    press(pane, { key: "-", code: "Minus", metaKey: true });
    press(pane, { key: "!", code: "Digit1", shiftKey: true });
    expect(canvas.zoomTo).not.toHaveBeenCalled();
    expect(canvas.zoomToFit).not.toHaveBeenCalled();
  });

  it("never takes ⇧1 while typing — it types !; ⌘+ from a field still zooms", () => {
    const { canvas } = mount();
    const field = document.createElement("input");
    document.body.appendChild(field);
    expect(press(field, { key: "!", code: "Digit1", shiftKey: true }).defaultPrevented).toBe(false);
    expect(canvas.zoomToFit).not.toHaveBeenCalled();
    press(field, { key: "=", code: "Equal", metaKey: true });
    expect(canvas.zoomTo).toHaveBeenCalledWith(1.25);
    field.remove();
  });

  it("is Canvas's: never under a cover", () => {
    const { canvas } = mount({ view: "godview" });
    expect(press(document.body, { key: "=", code: "Equal", metaKey: true }).defaultPrevented).toBe(
      false,
    );
    press(document.body, { key: "!", code: "Digit1", shiftKey: true });
    expect(canvas.zoomTo).not.toHaveBeenCalled();
    expect(canvas.zoomToFit).not.toHaveBeenCalled();
  });

  it("leaves a key something else already took", () => {
    const { canvas } = mount();
    const taker = (event: KeyboardEvent): void => event.preventDefault();
    window.addEventListener("keydown", taker, true);
    try {
      press(document.body, { key: "=", code: "Equal", metaKey: true });
    } finally {
      window.removeEventListener("keydown", taker, true);
    }
    expect(canvas.zoomTo).not.toHaveBeenCalled();
  });
});

/** The View menu's door, as main and the preload drive it: an item's act,
 * sent to whoever listens. */
function fakeMenu() {
  const handlers = new Set<(act: FrameZoomAct) => void>();
  return {
    door: (handler: (act: FrameZoomAct) => void): (() => void) => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    send(which: FrameZoomAct): void {
      act(() => {
        for (const handler of handlers) handler(which);
      });
    },
    listening: (): number => handlers.size,
  };
}

describe("the View menu's zoom (FR-4, 3b) — an act the head answers, never a page zoom", () => {
  it("answers Zoom In, Zoom Out and Actual Size on Canvas, and the readout says each", () => {
    const menu = fakeMenu();
    const { canvas } = mount({ menuZoom: menu.door });
    menu.send("in");
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(1.25);
    expect($(".vf-head-zoom")?.textContent).toBe("125%");
    menu.send("in");
    menu.send("out");
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(1.25);
    menu.send("actual");
    expect(canvas.zoomTo).toHaveBeenLastCalledWith(1);
    expect($(".vf-head-zoom")?.textContent).toBe("100%");
    expect(canvas.zoomToFit).not.toHaveBeenCalled();
  });

  it("does nothing under a cover — an act that raced a change of view", () => {
    for (const view of ["godview", "history"] as const) {
      const menu = fakeMenu();
      const { canvas } = mount({ view, menuZoom: menu.door });
      menu.send("in");
      menu.send("actual");
      expect(canvas.zoomTo).not.toHaveBeenCalled();
      act(() => root?.unmount());
      root = null;
      host?.remove();
    }
  });

  it("lets go of the door when it goes", () => {
    const menu = fakeMenu();
    mount({ menuZoom: menu.door });
    expect(menu.listening()).toBe(1);
    act(() => root?.unmount());
    root = null;
    expect(menu.listening()).toBe(0);
  });

  it("is handed the host's door by the chrome", () => {
    const chrome = readFileSync(join(process.cwd(), "src/field/ChromeLayer.tsx"), "utf8");
    expect(chrome).toContain("menuZoom={subscribeMenuZoom}");
  });
});

/** TS-6 — the question's door as ChromeLayer hands it over, on a live posture. */
function fakeQuestion(options: { owed?: boolean; lands?: boolean } = {}): SyncQuestionDoor {
  return {
    owed: options.owed ?? true,
    posture: {
      posture: "automatic",
      status: "live",
      unavailable: false,
      pending: false,
      writeError: null,
      set: vi.fn(async () => true),
    },
    answer: vi.fn(async () => options.lands ?? true),
  };
}

/** A field made before the link (kept on this Mac by it) and one already sent. */
function linkedManager(): DocManagerApi {
  const manager = fakeManager();
  const [field, studio] = manager.getState().docs;
  return fakeManager({
    docs: [
      { ...(field as DocManagerState["docs"][number]), syncIntent: "local" },
      { ...(studio as DocManagerState["docs"][number]), syncIntent: "sync" },
    ],
  });
}

const questionForm = (): HTMLFormElement | null =>
  $<HTMLFormElement>('form[aria-label="Sync question"]');

describe("TS-6 — New field asks the sync question while a link owes it (TS-D13)", () => {
  it("asks in the explorer, lists the fields kept here, and sends, answers, then makes the field", async () => {
    const manager = linkedManager();
    const door = fakeQuestion();
    mount({ manager, open: "fields", syncQuestion: door });
    act(() => $<HTMLButtonElement>("[data-new]")?.click());
    expect(questionForm()).not.toBeNull();
    expect($(".vf-head-docs")?.hasAttribute("hidden")).toBe(true);
    expect(manager.createDoc).not.toHaveBeenCalled();
    // the field kept on this Mac is listed, unticked; the one already sent is not
    const listed = $$(".vf-head-question-field");
    expect(listed.map((row) => row.querySelector(".vf-head-question-name")?.textContent)).toEqual([
      "Field",
    ]);
    expect(listed[0]?.querySelector<HTMLInputElement>("input")?.checked).toBe(false);

    act(() => listed[0]?.querySelector<HTMLInputElement>("input")?.click());
    const cards = $$('[role="radiogroup"] input[type="radio"]') as HTMLInputElement[];
    expect(cards.map((card) => card.checked)).toEqual([true, false]);
    act(() => cards[1]?.click());
    await act(async () => {
      questionForm()?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    });
    await act(async () => {});

    expect(manager.setSyncIntent).toHaveBeenCalledWith(DOC_A, "sync");
    expect(door.answer).toHaveBeenCalledWith("opt-in");
    expect(manager.createDoc).toHaveBeenCalledTimes(1);
    const order = (fn: unknown) => vi.mocked(fn as () => void).mock.invocationCallOrder[0] ?? 0;
    expect(order(manager.setSyncIntent)).toBeLessThan(order(door.answer));
    expect(order(door.answer)).toBeLessThan(order(manager.createDoc));
    expect(questionForm()).toBeNull();
  });

  it("makes the field at once when nothing owes the question", () => {
    const manager = linkedManager();
    mount({ manager, open: "fields", syncQuestion: fakeQuestion({ owed: false }) });
    act(() => $<HTMLButtonElement>("[data-new]")?.click());
    expect(questionForm()).toBeNull();
    expect(manager.createDoc).toHaveBeenCalledTimes(1);
  });

  it("keeps the question and makes no field when the posture does not land", async () => {
    const manager = linkedManager();
    mount({ manager, open: "fields", syncQuestion: fakeQuestion({ lands: false }) });
    act(() => $<HTMLButtonElement>("[data-new]")?.click());
    await act(async () => {
      questionForm()?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    });
    expect(questionForm()).not.toBeNull();
    expect(manager.createDoc).not.toHaveBeenCalled();
  });

  it("Cancel makes nothing and gives the tiles back; the question is still owed", () => {
    const manager = linkedManager();
    const door = fakeQuestion();
    mount({ manager, open: "fields", syncQuestion: door });
    act(() => $<HTMLButtonElement>("[data-new]")?.click());
    act(() => button("Cancel").click());
    expect(questionForm()).toBeNull();
    expect($(".vf-head-docs")?.hasAttribute("hidden")).toBe(false);
    expect(manager.createDoc).not.toHaveBeenCalled();
    expect(door.answer).not.toHaveBeenCalled();
  });
});

/** A3 — the Apps sheet's own package (the circle's sheet, in every view), the package circle
 * itself, and a shelf: Fields the pill's, Apps the circle's sheet's. */
const pack = (): HTMLButtonElement => $(".vf-head-sheet .vf-head-pack") as HTMLButtonElement;
const circle = (): HTMLButtonElement => $(".vf-package-button") as HTMLButtonElement;
const shelf = (which: "fields" | "artifacts"): HTMLElement | null =>
  which === "fields"
    ? $('[data-head-place] [data-shelf="fields"]')
    : $('.vf-head-sheet [data-shelf="artifacts"]');
const HEAD_CSS = readFileSync(join(process.cwd(), "src/frame/head.css"), "utf8");
const SHELF_CSS = readFileSync(join(process.cwd(), "src/frame/apps/apps-shelf.css"), "utf8");
const CIRCLE_CSS = readFileSync(join(process.cwd(), "src/frame/package-circle.css"), "utf8");
const BASE_CSS = readFileSync(join(process.cwd(), "src/styles/base.css"), "utf8");
/** The head's motion under reduced motion (M6): its stylesheet's last media block. */
const REDUCED_CSS = HEAD_CSS.slice(HEAD_CSS.lastIndexOf("@media (prefers-reduced-motion: reduce)"));

/** A rule's body in a stylesheet: from its selector to its first close. */
function ruleIn(css: string, selector: string): string {
  const from = css.indexOf(`${selector} {`);
  return from < 0 ? "" : css.slice(from, css.indexOf("}", from));
}

/** One declaration's value in a rule's body, its whitespace folded to single spaces. */
function declared(rule: string, property: string): string | undefined {
  return rule.match(new RegExp(`\\s${property}:\\s*([^;]+);`, "u"))?.[1]?.replace(/\s+/gu, " ");
}

/** A declaration's value in pixels (the first, where it lists several). */
function px(rule: string, property: string): number {
  return Number(declared(rule, property)?.match(/^(-?\d+(?:\.\d+)?)px/u)?.[1]);
}

/** What a rule's transition does to one property: its timing, as written after the name. */
function transitionOf(rule: string, property: string): string | undefined {
  return declared(rule, "transition")?.match(new RegExp(`(?:^|, )${property} ([^,]+)`, "u"))?.[1];
}

describe("the pill holds the field alone (A3) — Apps is the package circle's, in every view", () => {
  it("draws no package and no rule after the chevron; the circle stands at the head's left on Canvas too: `package` 18, named Apps", () => {
    mount({ circle: true });
    expect($(".vf-head-chev")?.nextElementSibling ?? null).toBeNull();
    expect($("[data-head-place] .vf-head-pack")).toBeNull();
    expect($(".vf-head-rule")).toBeNull();
    expect(ruleIn(HEAD_CSS, ".vf-head-rule")).toBe("");
    expect(circle().querySelector("[data-glyph]")?.getAttribute("data-glyph")).toBe("package");
    expect(circle().querySelector('svg[data-glyph="package"]')?.getAttribute("width")).toBe("18");
    expect(circle().getAttribute("aria-label")).toBe("Apps");
    expect(circle().title).toBe("Apps");
    expect(circle().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("the package's dot (PL-D1) — standing states only, read from the catalog by the head", () => {
  it("stands while a source is unavailable, its words the package's — the sheet shut, no Hub bound", () => {
    mount({ circle: true });
    expect($(".vf-package-dot")).toBeNull();
    expect($(".vf-head-pack-dot")).toBeNull();
    act(() =>
      setArtifactCatalog([
        artifact("vibe-field", "source-unavailable", 0),
        artifact("Docs", "active", 1),
      ]),
    );
    expect($(".vf-package-circle .vf-package-dot")).not.toBeNull();
    expect(circle().title).toBe("Apps — vibe-field's source is unavailable");
    expect(circle().getAttribute("aria-label")).toBe(circle().title);
    // the sheet's own package, shut under the circle, says the same
    expect(pack().querySelector(".vf-head-pack-dot")).not.toBeNull();
    expect(pack().title).toBe(circle().title);
    act(() =>
      setArtifactCatalog([
        artifact("vibe-field", "source-unavailable", 0),
        artifact("Docs", "source-unavailable", 1),
      ]),
    );
    expect(circle().title).toBe("Apps — 2 sources unavailable");
    act(() => setArtifactCatalog([artifact("vibe-field", "active", 0)]));
    expect($(".vf-package-dot")).toBeNull();
    expect($(".vf-head-pack-dot")).toBeNull();
    expect(circle().title).toBe("Apps");
    // orange, ringed in the solid chrome so it reads on the glass (§2.5: attention, never red)
    const dot = ruleIn(HEAD_CSS, ".vf-head-pack-dot");
    expect(dot).toContain("background: var(--vf-orange);");
    expect(dot).toContain("box-shadow: 0 0 0 1.5px var(--vf-chrome-solid);");
  });

  it("leaves every other state to the shelf: starting, removing, error, offline, unknown", () => {
    mount({ circle: true });
    act(() =>
      setArtifactCatalog(
        (["starting", "removing", "error", "offline", "unknown"] as const).map((state, index) =>
          artifact(state, state, index),
        ),
      ),
    );
    expect($(".vf-head-pack-dot")).toBeNull();
    expect($(".vf-package-dot")).toBeNull();
  });

  it("keeps the last good reading when a list cannot be read — a tolerant reader", () => {
    mount({ circle: true });
    act(() => setArtifactCatalog([artifact("vibe-field", "source-unavailable")]));
    act(() => setArtifactCatalog({ artifacts: "not a list" }));
    expect(circle().title).toBe("Apps — vibe-field's source is unavailable");
  });

  it("stands on the package while its shelf shows, the button saying Close there", () => {
    act(() => setArtifactCatalog([artifact("vibe-field", "source-unavailable")]));
    mount({ open: "artifacts" });
    expect(pack().querySelector(".vf-head-pack-dot")).not.toBeNull();
    expect(pack().title).toBe("Close  Esc");
  });
});

describe("the frame's two sheets (PL-D1; A3) — one surface, the button pressed shown on", () => {
  it("opens Apps from the circle on Canvas: the circle's sheet grows, the pill stays the pill, the chevron names its shelf", () => {
    mount({ circle: true });
    act(() => circle().click());
    expect(surfaceNow).toBe("artifacts");
    expect($(".vf-head-sheet")?.dataset.open).toBe("true");
    expect($("[data-head-place]")?.dataset.open).toBe("false");
    expect(pack().getAttribute("aria-expanded")).toBe("true");
    expect(pack().getAttribute("aria-label")).toBe("Close the apps");
    expect(pack().title).toBe("Close  Esc");
    const chevron = button("Fields");
    expect(chevron.title).toBe("Fields");
    expect(chevron.getAttribute("aria-expanded")).toBe("false");
    expect(shelf("artifacts")?.hasAttribute("data-shown")).toBe(true);
    expect(shelf("artifacts")?.hasAttribute("inert")).toBe(false);
    expect(shelf("fields")?.hasAttribute("data-shown")).toBe(false);
    expect(shelf("fields")?.hasAttribute("inert")).toBe(true);
    // the pill holds no Apps shelf of its own
    expect($('[data-head-place] [data-shelf="artifacts"]')).toBeNull();
    // the button that is on shuts it
    act(() => pack().click());
    expect(surfaceNow).toBeNull();
    expect($(".vf-head-sheet")?.dataset.open).toBe("false");
  });

  it('names its shelf Apps on screen and keeps the inside word: the surface `artifacts`, `data-shelf="artifacts"` (MA-D13 (a); L17)', () => {
    mount({ open: "artifacts" });
    expect(surfaceNow).toBe("artifacts");
    const shown = shelf("artifacts");
    expect(shown, "the shelf, found by its inside name").not.toBeNull();
    expect(shown?.getAttribute("aria-label")).toBe("Apps");
    expect(shelf("fields")?.getAttribute("aria-label")).toBe("Fields");
  });

  it("trades the two sheets, never turns one: the circle folds the pill's Fields as Apps grows, and the chevron folds Apps as Fields grows", () => {
    mount({ open: "fields", circle: true });
    const place = $("[data-head-place]");
    expect(place?.dataset.open).toBe("true");
    act(() => circle().click());
    expect(surfaceNow).toBe("artifacts");
    expect(place?.dataset.open).toBe("false");
    expect($(".vf-head-sheet")?.dataset.open).toBe("true");
    act(() => button("Fields").click());
    expect(surfaceNow).toBe("fields");
    expect(place?.dataset.open).toBe("true");
    expect($(".vf-head-sheet")?.dataset.open).toBe("false");
    expect(button("Close the fields").title).toBe("Close  Esc");
    act(() => button("Close the fields").click());
    expect(surfaceNow).toBeNull();
    // the pill's sheet holds Fields alone, so it has no turn between shelves left to mark
    expect(place?.hasAttribute("data-turned")).toBe(false);
    expect(HEAD_CSS).not.toContain("[data-turned]");
  });

  it("grows to 544 × 420, never ending nearer the line than 8, and stands with the frame", () => {
    const open = ruleIn(HEAD_CSS, '.vf-head-place[data-open="true"]');
    expect(open).toContain("z-index: 62;");
    expect(open).toContain("width: min(56%, 34rem);");
    expect(open).toContain("height: min(420px, calc(100% - 88px));");
    expect(open).toContain("border-radius: 22px 22px 40px 40px;");
  });

  it("stands with the frame (62) the moment it opens and keeps it until its fold ends, so a status line never pops over a sheet still folding (§10; ruling 7)", () => {
    const open = ruleIn(HEAD_CSS, '.vf-head-place[data-open="true"]');
    expect(declared(open, "z-index")).toBe("62");
    expect(transitionOf(open, "z-index")).toBe("0s");
    // shut, it is the canvas's chrome again (50) — once the morph that folds it is over
    const shut = ruleIn(HEAD_CSS, ".vf-head-place");
    expect(declared(shut, "z-index")).toBe("50");
    const morph = transitionOf(shut, "width")?.split(" ")[0];
    expect(morph).toBe("600ms");
    expect(transitionOf(shut, "z-index")).toBe(`0s linear ${morph}`);
  });

  it("never changes size under reduced motion: from the pill it is its size at once and fades in over 90ms, and fades out at that size before it is the pill again (M6; ruling 2)", () => {
    // open: every measure at once, the whole element fading in from nothing
    const opening = ruleIn(REDUCED_CSS, '.vf-head-place[data-open="true"]');
    expect(opening).toContain("transition: none;");
    expect(opening).toContain("animation: vf-head-in 90ms ease;");
    expect(HEAD_CSS).toMatch(/@keyframes vf-head-in \{\s*from \{\s*opacity: 0;\s*\}\s*\}/u);
    // shut: every measure — and the frame's 62 — waits out that 90ms, then changes at once…
    const shut = declared(ruleIn(REDUCED_CSS, ".vf-head-place"), "transition") ?? "";
    const shutting = shut.split(", ");
    for (const item of shutting) expect(item).toMatch(/^[\w-]+ 0s linear 90ms$/u);
    expect(shutting.map((item) => item.split(" ")[0])).toEqual(
      expect.arrayContaining(["width", "max-width", "height", "border-radius", "z-index"]),
    );
    // …while the whole element fades out at its size over those 90ms, then is the pill
    expect(ruleIn(REDUCED_CSS, ".vf-head-place[data-folded]")).toContain(
      "animation: vf-head-out 90ms ease;",
    );
    expect(HEAD_CSS).toMatch(/@keyframes vf-head-out \{\s*to \{\s*opacity: 0;\s*\}\s*\}/u);
  });

  it("marks a fold, never the first paint nor a sheet it never was, so reduced motion fades out only a sheet that was open (M6; ruling 2)", () => {
    mount({ circle: true });
    const place = $("[data-head-place]");
    expect(place?.hasAttribute("data-folded")).toBe(false);
    // Apps is the circle's sheet: the pill never opened, so it has nothing to fold
    act(() => circle().click());
    expect(place?.hasAttribute("data-folded")).toBe(false);
    act(() => button("Fields").click());
    expect(place?.hasAttribute("data-folded")).toBe(false);
    act(() => button("Close the fields").click());
    expect(surfaceNow).toBeNull();
    expect(place?.hasAttribute("data-folded")).toBe(true);
    // opened again, it fades in as any opening does
    act(() => button("Fields").click());
    expect(place?.hasAttribute("data-folded")).toBe(false);
    // and Apps opening folds it, as any shutting does
    act(() => circle().click());
    expect(place?.hasAttribute("data-folded")).toBe(true);
  });

  it("is one of the frame's surfaces: opening either sheet folds the zoom's menu", () => {
    mount({ circle: true });
    clickTimes($(".vf-head-zoom") as HTMLButtonElement, 1);
    expect(surfaceNow).toBe("zoom");
    act(() => circle().click());
    expect(surfaceNow).toBe("artifacts");
    expect($(".vf-head-zoom-menu")).toBeNull();
    clickTimes($(".vf-head-zoom") as HTMLButtonElement, 1);
    expect(surfaceNow).toBe("zoom");
    act(() => button("Fields").click());
    expect(surfaceNow).toBe("fields");
    expect($(".vf-head-zoom-menu")).toBeNull();
  });

  it("shuts on the dim from Apps too", () => {
    mount({ open: "artifacts" });
    act(() => ($(".vf-head-dim") as HTMLElement).click());
    expect(surfaceNow).toBeNull();
  });

  it("shuts on Esc from a field on the shelf, and gives the keyboard back to the circle that opened it — on Canvas too", async () => {
    giveClient();
    mount({ circle: true });
    act(() => circle().focus());
    clickTimes(circle(), 1);
    await settle();
    const field = shelf("artifacts")?.querySelector<HTMLInputElement>('input[type="search"]');
    act(() => field?.focus());
    expect(document.activeElement).toBe(field);
    const viewEsc = vi.fn();
    window.addEventListener("keydown", viewEsc);
    try {
      press(field as HTMLInputElement, { key: "Escape" });
    } finally {
      window.removeEventListener("keydown", viewEsc);
    }
    expect(surfaceNow).toBeNull();
    expect(viewEsc).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(circle());
  });

  it("leaves a rename its own Esc while the sheet is out: the name stands, and so does the sheet", () => {
    mount({ open: "fields" });
    clickTimes($(".vf-head-name") as HTMLButtonElement, 2);
    const input = $(".vf-head-rename") as HTMLInputElement;
    act(() => setInputValue(input, "Nope"));
    press(input, { key: "Escape" });
    expect(pathNames()).toEqual(["Field"]);
    expect(surfaceNow).toBe("fields");
  });
});

describe('the Apps shelf holds the islands, then Live on its own island (DESIGN.md §8 "Artifacts — the Artifacts shelf\'s contents", as amended 2026-12-03)', () => {
  it("draws Live with no plugin registered: Live is the app's own, and it says no wait (FL-2)", async () => {
    const door = appsDoor();
    act(() => setHeadAppsClient(door.client));
    registry.snapshot = { generation: 1, problems: [], plugins: [] };
    mount({ open: "artifacts" });
    await settle();
    const box = shelf("artifacts")?.querySelector<HTMLElement>(".vf-head-hub");
    expect(box?.querySelector(".vf-artifact-panel")?.getAttribute("aria-label")).toBe("Live");
    expect(box?.querySelector(".vf-head-waits")).toBeNull();
    expect(door.methods()).toContain("artifact.subscribe");
  });

  it("mounts Live only while the shelf shows: a shut sheet asks nothing", async () => {
    const door = giveClient();
    mount({ circle: true });
    await settle();
    expect(liveIn(host)).toBeNull();
    expect(door.methods()).not.toContain("artifact.subscribe");
    act(() => circle().click());
    await settle();
    expect(liveIn(shelf("artifacts"))?.getAttribute("aria-label")).toBe("Live");
    expect(door.methods()).toContain("artifact.subscribe");
  });

  it("keeps Live through the sheet's 600ms fold, so it never folds away empty", async () => {
    vi.useFakeTimers();
    giveClient();
    mount({ open: "artifacts" });
    await settle();
    act(() => pack().click());
    expect(surfaceNow).toBeNull();
    expect(liveIn(shelf("artifacts"))).not.toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(599));
    expect(liveIn(shelf("artifacts"))).not.toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(liveIn(shelf("artifacts"))).toBeNull();
  });

  it("hosts the shelf in a box pinned at the OPEN sheet's inner width, and Live on its own island, a container, so its tiles never reflow while the sheet grows or folds (PL-D3; ruling 1)", async () => {
    giveClient();
    mount({ open: "artifacts" });
    await settle();
    // Live stands in the shelf's one inner box, on its island, never in the shelf itself
    const box = shelf("artifacts")?.firstElementChild;
    expect(box?.className).toBe("vf-head-hub");
    const island = liveIn(box)?.parentElement;
    expect(island?.matches('.vf-shelf-island[data-island="live"]')).toBe(true);
    // AP-3's mend: a plain container, no region and no name — the Hub inside it is the region named Live
    expect(island?.tagName).toBe("DIV");
    expect(island?.hasAttribute("aria-label")).toBe(false);
    expect(island?.hasAttribute("role")).toBe(false);
    // the box is pinned at the open sheet's width (`cqw`: the window's, with no container above the
    // head; the catalog's plate stages one) less the shelf's padding at each side
    const hub = ruleIn(HEAD_CSS, ".vf-head-hub");
    expect(hub).toContain("container-type: inline-size;");
    const open = ruleIn(HEAD_CSS, '.vf-head-sheet[data-open="true"]').match(
      /\swidth: min\((\d+)%, (\d+rem)\);/u,
    );
    const narrowing = ruleIn(HEAD_CSS, '.vf-head-shelf[data-shelf="artifacts"]');
    const side = Number(narrowing.match(/padding: \d+px (\d+)px/u)?.[1]);
    expect([open?.[1], open?.[2], side]).toEqual(["56", "34rem", 16]);
    expect(hub).toContain(`width: calc(min(${open?.[1]}cqw, ${open?.[2]}) - ${2 * side}px);`);
    // Live's island is the container the Hub's stylesheet asks (PL-D3), at the width the Hub is drawn
    expect(ruleIn(SHELF_CSS, '.vf-shelf-island[data-island="live"]')).toContain(
      "container-type: inline-size;",
    );
    // the shelf narrows with the morph, so it is no container: it clips the box instead, as the
    // sheet's own `overflow: hidden` does — the query never sees the width shrink
    expect(narrowing).not.toContain("container-type");
    expect(narrowing).toContain("overflow-x: hidden;");
  });

  it("names ONE region Live on the page, the Hub's own, whatever the shelf holds: its island carries no name, and a serving app's dot says Serving (AP-3's mend; §9 \"The shelf's islands\", corrected 2026-12-04)", async () => {
    giveClient();
    mount({ open: "artifacts" });
    // a live server serving (its dot), a second app with no dot, and the catalog's Hub
    act(() => setArtifactCatalog([artifact("Docs", "active", 1), artifact("Notes", "offline", 2)]));
    await settle();
    /** A region's accessible name as a reader computes it: its labelling elements' words, else its label. */
    const nameOf = (element: Element): string => {
      const by = element.getAttribute("aria-labelledby");
      if (by !== null)
        return by
          .split(/\s+/u)
          .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
          .join(" ")
          .trim();
      return element.getAttribute("aria-label")?.trim() ?? "";
    };
    const regions = [...document.querySelectorAll('section, [role="region"]')].filter(
      (element) => nameOf(element) === "Live",
    );
    expect(regions, "one region named Live").toHaveLength(1);
    expect(regions[0]?.classList.contains("vf-artifact-panel"), "the Hub's own").toBe(true);
    expect(regions[0]?.querySelector(".vf-artifact-header h2")?.textContent).toBe("Live");
    expect(
      shelf("artifacts")
        ?.querySelector(".vf-head-hub")
        ?.contains(regions[0] ?? null),
    ).toBe(true);
    // nothing else on the page is labelled Live: not the island, not a dot
    expect(document.querySelectorAll('[aria-label="Live"]')).toHaveLength(1);
    const dots = [...document.querySelectorAll(".vf-shelf-app__live")];
    expect(dots, "the one live server's dot").toHaveLength(1);
    expect(dots[0]?.getAttribute("role")).toBe("img");
    expect(dots[0]?.getAttribute("aria-label")).toBe(SHELF_WORDS.serving);
    expect(SHELF_WORDS.serving).toBe("Serving");
    // the dot's word is said inside its own app's button, beside the app's name
    const button = dots[0]?.closest(".vf-shelf-app__open");
    expect(button?.querySelector(".vf-shelf-app__name")?.textContent).toBe("Docs");
  });

  it("draws no fade at the shelf's foot, so the Hub's buttons are never faded — Fields keeps the explorer's (ruling 9)", () => {
    mount({ view: "godview", open: "artifacts" });
    const fade = "vf-mask-fade-bottom";
    expect(shelf("fields")?.classList.contains(fade)).toBe(true);
    expect(shelf("artifacts")).not.toBeNull();
    expect(shelf("artifacts")?.classList.contains(fade)).toBe(false);
  });
});

describe('MA-4c, as A3 reshapes it — the islands above Live (DESIGN.md §8 "Artifacts — the Artifacts shelf\'s contents", as amended 2026-12-03; L14, L17)', () => {
  /** The islands in a shelf: `MadeApps`' own root, named by its region. */
  const madeIn = (within: Element | null | undefined): HTMLElement | null =>
    within?.querySelector<HTMLElement>("section.vf-apps") ?? null;
  /** Whether `later` follows `earlier` in the document. */
  const follows = (earlier: Element | null | undefined, later: Element | null | undefined) =>
    earlier !== null &&
    earlier !== undefined &&
    later !== null &&
    later !== undefined &&
    (earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it("stands before Live in the shelf's one box — the islands, then Live on its own island — read over the window's client, the whole mesh", async () => {
    const door = appsDoor();
    act(() => setHeadAppsClient(door.client));
    mount({ open: "artifacts" });
    await settle();
    const box = shelf("artifacts")?.querySelector<HTMLElement>(".vf-head-hub");
    const live = liveIn(box);
    expect(live?.getAttribute("aria-label")).toBe("Live");
    const made = madeIn(box);
    expect(made?.getAttribute("aria-label"), "the islands, in the shelf's one box").toBe(
      SHELF_WORDS.region,
    );
    expect(made?.querySelector<HTMLInputElement>('input[type="search"]')?.placeholder).toBe(
      SHELF_WORDS.search,
    );
    expect(follows(made, live), "the islands come first, Live follows at the foot").toBe(true);
    // its doors are the window's, asked by the shelf itself (L14): the shelf's pings and its pages
    expect(door.methods()).toContain("index.apps.subscribe");
    expect(door.asked.find((call) => call.method === "index.apps.list")?.params).toMatchObject({
      scope: "mesh",
    });
  });

  it("hands the islands the window's apps, the one list the dot reads: each row an icon under No project (AP-3)", async () => {
    const door = appsDoor();
    act(() => setHeadAppsClient(door.client));
    act(() => setArtifactCatalog([artifact("Docs", "active", 0), artifact("Board", "active", 1)]));
    mount({ open: "artifacts" });
    await settle();
    const made = madeIn(shelf("artifacts")?.querySelector<HTMLElement>(".vf-head-hub"));
    const loose = made?.querySelector('.vf-shelf-island[data-island="loose"]');
    expect(
      [...(loose?.querySelectorAll(".vf-shelf-app__name") ?? [])].map((one) => one.textContent),
    ).toEqual(["Docs", "Board"]);
    act(() => setArtifactCatalog([artifact("Docs", "active", 0)]));
    expect(made?.querySelectorAll(".vf-shelf-app")).toHaveLength(1);
  });

  it("is the shelf's: it asks only while the shelf shows, and lets go once the sheet's fold ends, as Live does", async () => {
    vi.useFakeTimers();
    const door = appsDoor();
    act(() => setHeadAppsClient(door.client));
    mount({ circle: true });
    await settle();
    expect(door.asked, "nothing asked while the sheet is shut").toEqual([]);
    act(() => circle().click());
    await settle();
    expect(
      door.methods().filter((method) => method === "index.apps.subscribe"),
      "one subscription while the shelf shows",
    ).toHaveLength(1);
    act(() => pack().click());
    await act(async () => vi.advanceTimersByTimeAsync(599));
    expect(madeIn(shelf("artifacts")), "still in the shelf while it folds").not.toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(madeIn(shelf("artifacts"))).toBeNull();
    expect(door.released, "its subscription let go once the fold ended").toContain(
      "index.apps.subscribe",
    );
  });

  it("is the same sheet over a cover, grown from the package circle (PL-D2), and the pill holds no Apps shelf of its own", async () => {
    const door = appsDoor();
    act(() => setHeadAppsClient(door.client));
    mount({ view: "godview", open: "artifacts" });
    await settle();
    const covered = $('.vf-head-sheet [data-shelf="artifacts"]');
    expect(covered?.getAttribute("aria-label")).toBe("Apps");
    const live = liveIn(covered);
    const made = madeIn(covered);
    expect(made?.getAttribute("aria-label"), "the islands in the covered sheet").toBe(
      SHELF_WORDS.region,
    );
    expect(follows(made, live), "Live at the foot there too").toBe(true);
    expect($('[data-head-place] [data-shelf="artifacts"]')).toBeNull();
  });

  it("draws neither group where no daemon is asked — the catalog's live head, these tests — as the dot reads none (a PIN)", () => {
    mount({ open: "artifacts" });
    expect(liveIn(shelf("artifacts"))).toBeNull();
    expect(madeIn(shelf("artifacts"))).toBeNull();
  });

  it("is handed the window's client by the head's feed, inside FielddProvider, and loses it when the feed goes", async () => {
    const door = appsDoor();
    function Feed(): null {
      useArtifactCatalogFeed();
      return null;
    }
    const feedHost = document.createElement("div");
    document.body.appendChild(feedHost);
    const feedRoot = createRoot(feedHost);
    try {
      act(() =>
        feedRoot.render(
          <FielddProvider client={door.client as unknown as FielddClient}>
            <Feed />
          </FielddProvider>,
        ),
      );
      await settle();
      // the feed still streams the catalog into the package's dot
      expect(door.methods()).toContain("artifact.subscribe");
      mount({ open: "artifacts" });
      await settle();
      expect(
        madeIn(shelf("artifacts"))?.getAttribute("aria-label"),
        "the islands, over the client the feed handed the head",
      ).toBe(SHELF_WORDS.region);
      expect(door.methods()).toContain("index.apps.subscribe");
      act(() => feedRoot.unmount());
      await settle();
      expect(madeIn(shelf("artifacts")), "no client once the feed has gone").toBeNull();
    } finally {
      act(() => feedRoot.unmount());
      feedHost.remove();
    }
  });

  it("lets a feed that goes take only its own client: another feed's, put in before the first goes, stands", async () => {
    const first = appsDoor();
    const second = appsDoor();
    function Feed(): null {
      useArtifactCatalogFeed();
      return null;
    }
    const hosts = [document.createElement("div"), document.createElement("div")];
    for (const feedHost of hosts) document.body.appendChild(feedHost);
    const [firstRoot, secondRoot] = hosts.map((feedHost) => createRoot(feedHost));
    try {
      act(() =>
        firstRoot?.render(
          <FielddProvider client={first.client as unknown as FielddClient}>
            <Feed />
          </FielddProvider>,
        ),
      );
      await settle();
      act(() =>
        secondRoot?.render(
          <FielddProvider client={second.client as unknown as FielddClient}>
            <Feed />
          </FielddProvider>,
        ),
      );
      await settle();
      act(() => firstRoot?.unmount());
      await settle();
      mount({ open: "artifacts" });
      await settle();
      expect(
        madeIn(shelf("artifacts"))?.getAttribute("aria-label"),
        "the second feed's client still stands once the first feed has gone",
      ).toBe(SHELF_WORDS.region);
      expect(second.methods()).toContain("index.apps.subscribe");
      expect(first.methods()).not.toContain("index.apps.subscribe");
    } finally {
      act(() => firstRoot?.unmount());
      act(() => secondRoot?.unmount());
      for (const feedHost of hosts) feedHost.remove();
    }
  });

  it("stands Live on its own island right after the islands, 12 apart, whatever Live says", async () => {
    expect(declared(ruleIn(HEAD_CSS, ".vf-head-hub"), "gap"), "the islands' gap").toBe("12px");
    giveClient();
    mount({ open: "artifacts" });
    await settle();
    const live = liveIn(shelf("artifacts"));
    // MA-D16 (2026-11-24): an empty Live is its header and one row
    expect(live?.textContent).toContain("Publish a proxy or a folder");
    expect(live?.textContent).not.toContain("No apps yet");
    const island = live?.parentElement;
    expect(island?.parentElement?.children.length, "the islands, then Live's").toBe(2);
    expect(island?.previousElementSibling, "Live's island right after the islands").toBe(
      madeIn(shelf("artifacts")),
    );
  });

  it('says the shelf\'s words as DESIGN.md §9 "Apps" and "The shelf\'s islands" and the head\'s amendment rule them (MA-D13 (a); A3)', async () => {
    const design = readFileSync(join(process.cwd(), "../../DESIGN.md"), "utf8");
    const from = design.indexOf("**Apps** (track MA, ruled 2026-11-05");
    expect(from, 'DESIGN.md §9 "Apps"').toBeGreaterThan(-1);
    const apps = design
      .slice(from, design.indexOf("**The agents' words**", from))
      .replace(/\s+/gu, " ");
    const head = design
      .slice(
        design.indexOf("- **The head** (One Frame FR-2"),
        design.indexOf("- **The name pill**"),
      )
      .replace(/\s+/gu, " ");
    for (const word of [
      '"Close the apps"',
      '"Apps — vibe-field\'s source is unavailable"',
      '"Apps — 2 sources unavailable"',
      "**From your agents** and the made group's day headings retired with A3",
      '"Search apps and pages"',
      `"${SHELF_WORDS.empty}"`,
      `"${shelfShowAll(14).replace("14", "‹n›")}"`,
      `"${SHELF_WORDS.showFewer}"`,
    ]) {
      expect(apps, word).toContain(word);
    }
    expect(head).toContain('the covered sheet\'s name "Apps"');
    // and the head says them
    act(() => setArtifactCatalog([artifact("vibe-field", "source-unavailable", 0)]));
    const door = appsDoor();
    act(() => setHeadAppsClient(door.client));
    mount({ view: "godview", circle: true });
    expect(circle().title).toBe("Apps — vibe-field's source is unavailable");
    act(() => setSurfaceNow?.("artifacts"));
    await settle();
    const sheet = $(".vf-head-sheet");
    expect(sheet?.querySelector(".vf-head-pack")?.getAttribute("aria-label")).toBe(
      "Close the apps",
    );
    expect(sheet?.querySelector(".vf-head-sheet-name")?.textContent).toBe("Apps");
    expect(
      madeIn(sheet)?.querySelector<HTMLInputElement>('input[type="search"]')?.placeholder,
    ).toBe("Search apps and pages");
  });
});

describe("the Apps sheet, grown from the package circle in every view (PL-D2; A3)", () => {
  const circleSheet = (): HTMLElement | null => $(".vf-head-sheet");

  it("holds Apps alone above the cover, its head row the circle's own, outside the canvas's head", async () => {
    giveClient();
    mount({ view: "godview", open: "artifacts" });
    await settle();
    const sheet = circleSheet();
    expect(sheet?.dataset.open).toBe("true");
    expect(sheet?.hasAttribute("inert")).toBe(false);
    expect($(".vf-head")?.contains(sheet ?? null)).toBe(false);
    // the pill is the desk's and hides with it: its own sheet stays shut
    expect($("[data-head-place]")?.dataset.open).toBe("false");
    const own = sheet?.querySelector<HTMLButtonElement>(".vf-head-pack");
    expect(own?.getAttribute("aria-expanded")).toBe("true");
    expect(own?.title).toBe("Close  Esc");
    expect(sheet?.querySelector(".vf-head-sheet-name")?.textContent).toBe("Apps");
    expect(sheet?.querySelector('[data-shelf="fields"]')).toBeNull();
    expect(
      liveIn(sheet?.querySelector('[data-shelf="artifacts"]'))?.getAttribute("aria-label"),
    ).toBe("Live");
    // its dim over the cover, outside the head too
    const dim = $(".vf-head-dim");
    expect(dim?.dataset.open).toBe("true");
    expect(dim?.hasAttribute("data-covered")).toBe(true);
    expect($(".vf-head")?.contains(dim ?? null)).toBe(false);
    act(() => own?.click());
    expect(surfaceNow).toBeNull();
    expect(circleSheet()?.dataset.open).toBe("false");
    expect(circleSheet()?.hasAttribute("inert")).toBe(true);
  });

  it("keeps Fields with the pill: no covered sheet opens on them", () => {
    mount({ view: "history", open: "fields" });
    expect(circleSheet()?.dataset.open).toBe("false");
    expect($("[data-head-place]")?.dataset.open).toBe("false");
    expect($(".vf-head-dim")?.dataset.open).toBe("false");
  });

  it("grows from the circle on Canvas too, the pill staying the pill, its dim over the pill and the readout (A3)", () => {
    mount({ open: "artifacts" });
    expect(circleSheet()?.dataset.open).toBe("true");
    expect($("[data-head-place]")?.dataset.open).toBe("false");
    const dim = $(".vf-head-dim");
    expect(dim?.dataset.open).toBe("true");
    expect(dim?.hasAttribute("data-covered")).toBe(true);
  });

  it("shuts on its dim", () => {
    mount({ view: "godview", open: "artifacts" });
    act(() => ($(".vf-head-dim") as HTMLElement).click());
    expect(surfaceNow).toBeNull();
  });

  it("is drawn shut the moment the view changes, before the line's fold reaches the owner", () => {
    mount({ open: "artifacts" });
    act(() => setViewNow?.("godview"));
    // nothing here folds the owner on a change of view: the line does, in an effect
    expect(surfaceNow).toBe("artifacts");
    expect($("[data-head-place]")?.dataset.open).toBe("false");
    expect(circleSheet()?.dataset.open).toBe("false");
    expect($(".vf-head-dim")?.dataset.open).toBe("false");
  });

  it("grows from the circle's own box — 40 at x 96, top 8 — to the pill's sheet's width and 600 high, at 62, its dim at 61", () => {
    const shut = ruleIn(HEAD_CSS, ".vf-head-sheet");
    for (const measure of [
      "z-index: 62;",
      "top: 8px;",
      "left: 96px;",
      "width: 40px;",
      "height: 40px;",
      "border-radius: 20px;",
      "visibility: hidden;",
      "width 600ms var(--vf-ease-island)",
    ]) {
      expect(shut).toContain(measure);
    }
    const open = ruleIn(HEAD_CSS, '.vf-head-sheet[data-open="true"]');
    expect(open).toContain("width: min(56%, 34rem);");
    // MA-D16 (2026-11-24): the circle's sheet holds Apps alone, so it opens to 600; the pill's keeps 420
    expect(open).toContain("height: min(600px, calc(100% - 88px));");
    expect(ruleIn(HEAD_CSS, '.vf-head-place[data-open="true"]')).toContain(
      "height: min(420px, calc(100% - 88px));",
    );
    expect(open).toContain("border-radius: 22px 22px 40px 40px;");
    expect(ruleIn(HEAD_CSS, ".vf-head-dim[data-covered]")).toContain("z-index: 61;");
    // its head row: the package 6 in, the shelf's name 8 after it, at 13/600
    const row = ruleIn(HEAD_CSS, ".vf-head-sheet-row");
    expect(row).toContain("padding: 0 16px 0 6px;");
    expect(row).toContain("gap: 8px;");
    const name = ruleIn(HEAD_CSS, ".vf-head-sheet-name");
    expect(name).toContain("font-size: 13px;");
    expect(name).toContain("font-weight: 600;");
  });

  it("takes the circle's place with nothing moving: its package draws the circle's 18 where the circle drew it, its dot where the circle's is (M1; ruling 4)", () => {
    mount({ view: "godview", open: "artifacts", circle: true });
    const glyph = (at: Element | null | undefined): string | null | undefined =>
      at?.querySelector('svg[data-glyph="package"]')?.getAttribute("width");
    expect(glyph(circleSheet()?.querySelector(".vf-head-pack"))).toBe("18");
    expect(glyph($(".vf-package-button"))).toBe("18");
    // the pill holds no package of its own since A3
    expect($("[data-head-place] .vf-head-pack")).toBeNull();
    // by the stylesheets' numbers: the circle, 40 at its place, its dot 7 in from its top right…
    const circle = ruleIn(CIRCLE_CSS, ".vf-package-circle");
    const circleDot = ruleIn(CIRCLE_CSS, ".vf-package-dot");
    const [left, top, size] = [px(circle, "left"), px(circle, "top"), px(circle, "width")];
    // …and the sheet at the same place, its 40 row holding the 28 button 6 in, the dot 1 in
    const sheet = ruleIn(HEAD_CSS, ".vf-head-sheet");
    expect([px(sheet, "left"), px(sheet, "top")]).toEqual([left, top]);
    const row = ruleIn(HEAD_CSS, ".vf-head-sheet-row");
    const height = px(row, "height");
    const inset = Number(declared(row, "padding")?.split(" ")[3]?.replace("px", ""));
    const button = px(ruleIn(HEAD_CSS, ".vf-head-chev,\n.vf-head-pack"), "width");
    expect([height, inset, button]).toEqual([40, 6, 28]);
    // the glyph's centre is the circle's…
    const centre = [left + inset + button / 2, top + height / 2];
    expect(centre).toEqual([left + size / 2, top + size / 2]);
    // …and so are the dot's top and its right edge
    const dot = ruleIn(HEAD_CSS, ".vf-head-sheet-row .vf-head-pack-dot");
    expect(top + (height - button) / 2 + px(dot, "top")).toBe(top + px(circleDot, "top"));
    expect(left + inset + button - px(dot, "right")).toBe(left + size - px(circleDot, "right"));
  });

  it('keeps its package on — "Close  Esc" — until the fold ends, so nothing in its row changes as it folds into the circle (ruling 4)', () => {
    vi.useFakeTimers();
    mount({ view: "godview", open: "artifacts" });
    const own = (): HTMLButtonElement | null | undefined =>
      circleSheet()?.querySelector<HTMLButtonElement>(".vf-head-pack");
    clickTimes(own() as HTMLButtonElement, 1);
    expect(surfaceNow).toBeNull();
    expect(circleSheet()?.dataset.open).toBe("false");
    act(() => vi.advanceTimersByTime(599));
    expect(own()?.getAttribute("aria-expanded")).toBe("true");
    expect(own()?.title).toBe("Close  Esc");
    act(() => vi.advanceTimersByTime(1));
    expect(own()?.getAttribute("aria-expanded")).toBe("false");
    expect(own()?.title).toBe("Apps");
  });

  it("is shut into the bar's own control while Godview's terminals are maximized, read step for step as the circle reads it — top 3, 30 × 24, corners 8, no glass (GV-D11; ruling 3)", () => {
    vi.useFakeTimers();
    mount({ view: "godview", circle: true });
    /** Where the sheet's shut box stands — the circle's place, at every moment. */
    const box = (): "bar" | "head" => {
      const bar = circleSheet()?.hasAttribute("data-bar") === true;
      expect(bar).toBe($(".vf-package-circle")?.hasAttribute("data-bar") === true);
      return bar ? "bar" : "head";
    };
    expect(box()).toBe("head");
    act(() => publishGodviewDeck("maximized"));
    expect(box()).toBe("bar");
    // out of the bar on search's two steps: the control fades where it stands, and the sheet's
    // box stays with it until the head's circle comes back
    act(() => publishGodviewDeck("up"));
    expect(box()).toBe("bar");
    act(() => vi.advanceTimersByTime(153));
    expect(box()).toBe("bar");
    act(() => vi.advanceTimersByTime(1));
    expect(box()).toBe("head");
    // the box is the bar control's own (package-circle.css), at the circle's left
    const shut = ruleIn(HEAD_CSS, '.vf-head-sheet[data-bar][data-open="false"]');
    const control = ruleIn(CIRCLE_CSS, ".vf-package-circle[data-bar]");
    for (const property of [
      "top",
      "width",
      "height",
      "border-radius",
      "background",
      "backdrop-filter",
      "box-shadow",
    ]) {
      expect(declared(shut, property), property).toBe(declared(control, property));
    }
    expect([declared(shut, "top"), declared(shut, "background")]).toEqual(["3px", "transparent"]);
    expect(shut).not.toContain("left:");
    // and the sheet moves its top as it grows out of the bar and folds back into it
    for (const rule of [".vf-head-sheet", '.vf-head-sheet[data-open="true"]']) {
      expect(transitionOf(ruleIn(HEAD_CSS, rule), "top"), rule).toBe("600ms var(--vf-ease-island)");
    }
  });

  it("never changes size under reduced motion: from the circle or the bar it is always its size and place, and only fades, 90ms in and out (M6; ruling 2)", () => {
    // one rule for the sheet shut — by day, by night and into the bar
    const shared = '.vf-head-sheet[data-bar][data-open="false"]';
    const at = REDUCED_CSS.indexOf(`${shared} {`);
    expect(at).toBeGreaterThan(-1);
    expect(REDUCED_CSS.slice(0, at)).toMatch(/\.vf-head-sheet,\s*\.dark \.vf-head-sheet,\s*$/u);
    const shut = ruleIn(REDUCED_CSS, shared);
    const open = ruleIn(HEAD_CSS, '.vf-head-sheet[data-open="true"]');
    for (const property of [
      "width",
      "height",
      "border-radius",
      "background",
      "backdrop-filter",
      "box-shadow",
    ]) {
      expect(declared(shut, property), property).toBe(declared(open, property));
    }
    // at the sheet's own top, never the bar's 3
    expect(declared(shut, "top")).toBe(declared(ruleIn(HEAD_CSS, ".vf-head-sheet"), "top"));
    expect(declared(shut, "opacity")).toBe("0");
    expect(declared(shut, "transition")).toBe("opacity 90ms ease, visibility 0s linear 90ms");
    const shown = ruleIn(REDUCED_CSS, '.vf-head-sheet[data-open="true"]');
    expect(declared(shown, "opacity")).toBe("1");
    expect(declared(shown, "transition")).toBe("opacity 90ms ease");
  });

  it("folds over its 600ms as the cover lowers, Live still in it — the one sheet, never moving it to the pill (ruling 5)", async () => {
    vi.useFakeTimers();
    giveClient();
    mount({ view: "godview", open: "artifacts" });
    await settle();
    const live = liveIn(circleSheet());
    expect(live).not.toBeNull();
    act(() => setViewNow?.("canvas"));
    // the line folds the owner a frame later
    act(() => setSurfaceNow?.(null));
    expect(circleSheet()?.dataset.open).toBe("false");
    expect(liveIn(circleSheet())).toBe(live);
    expect($("[data-head-place]")?.dataset.open).toBe("false");
    act(() => vi.advanceTimersByTime(599));
    expect(liveIn(circleSheet())).toBe(live);
    act(() => vi.advanceTimersByTime(1));
    // the sheet stays drawn, shut, the circle's box on Canvas as anywhere; its shelf lets go
    expect(circleSheet()?.dataset.open).toBe("false");
    expect(liveIn(document.body)).toBeNull();
  });

  it("folds the same way as a cover rises over Canvas, Live still in it, and lets it go once the fold ends (ruling 5)", async () => {
    vi.useFakeTimers();
    giveClient();
    mount({ open: "artifacts" });
    await settle();
    const live = liveIn(circleSheet());
    expect(live).not.toBeNull();
    act(() => setViewNow?.("godview"));
    act(() => setSurfaceNow?.(null));
    expect(circleSheet()?.dataset.open).toBe("false");
    expect(liveIn(circleSheet())).toBe(live);
    act(() => vi.advanceTimersByTime(600));
    expect(liveIn(document.body)).toBeNull();
  });

  it("lays its dim at 61 only while the Apps sheet shows — the dim follows the sheet it dims (§10; ruling 7)", () => {
    mount({ open: "fields" });
    const dim = (): HTMLElement | null => $(".vf-head-dim");
    // the pill's sheet: its dim at 40, under the cover
    expect(dim()?.dataset.open).toBe("true");
    expect(dim()?.hasAttribute("data-covered")).toBe(false);
    // a cover rising over it never lifts that dim over the cover as it fades
    act(() => setViewNow?.("godview"));
    expect(dim()?.dataset.open).toBe("false");
    expect(dim()?.hasAttribute("data-covered")).toBe(false);
    act(() => setSurfaceNow?.(null));
    expect(dim()?.hasAttribute("data-covered")).toBe(false);
    // the covered sheet's: over the cover, under the frame
    act(() => setSurfaceNow?.("artifacts"));
    expect(dim()?.dataset.open).toBe("true");
    expect(dim()?.hasAttribute("data-covered")).toBe(true);
    act(() => setSurfaceNow?.(null));
    expect(dim()?.hasAttribute("data-covered")).toBe(false);
    // and on Canvas (A3): the same 61, over the pill and the readout the sheet reaches past
    act(() => setViewNow?.("canvas"));
    act(() => setSurfaceNow?.("artifacts"));
    expect(dim()?.dataset.open).toBe("true");
    expect(dim()?.hasAttribute("data-covered")).toBe(true);
  });

  it("lifts its dim over the cover at once and keeps it there through its own fade — and a status line stands over it (§10; ruling 7)", () => {
    const dim = ruleIn(HEAD_CSS, ".vf-head-dim");
    expect(declared(dim, "z-index")).toBe("40");
    const fade = transitionOf(dim, "opacity")?.split(" ")[0];
    expect(fade).toBe("500ms");
    expect(transitionOf(dim, "z-index")).toBe(`0s linear ${fade}`);
    const over = ruleIn(HEAD_CSS, ".vf-head-dim[data-covered]");
    expect(declared(over, "z-index")).toBe("61");
    expect(transitionOf(over, "z-index")).toBe("0s");
    // the status line: the same 61, later in the document — an honest state stays readable and
    // clickable while a sheet is open
    const status = readFileSync(join(process.cwd(), "src/frame/status-line.css"), "utf8");
    expect(declared(ruleIn(status, ".vf-status-line"), "z-index")).toBe("61");
    const layer = readFileSync(join(process.cwd(), "src/field/ChromeLayer.tsx"), "utf8");
    const head = layer.search(/<Head\s/u);
    expect(head).toBeGreaterThan(-1);
    expect(layer.search(/<StatusLine\s/u)).toBeGreaterThan(head);
  });

  it("lays its dim over search and History's circle too, which stand where the sheet opens: what a long filter shows past the sheet's edge lies behind it, as Godview's circles do (SA-3)", () => {
    const sheet = (file: string): string =>
      readFileSync(join(process.cwd(), "src/frame", file), "utf8");
    const layer = (css: string, selector: string): number =>
      Number(declared(ruleIn(css, selector), "z-index"));
    const cover = layer(sheet("view-frame.css"), ".vf-cover");
    const dim = layer(HEAD_CSS, ".vf-head-dim[data-covered]");
    const chrome = readFileSync(join(process.cwd(), "src/field/ChromeLayer.tsx"), "utf8");
    const head = chrome.search(/<Head\s/u);
    for (const [element, file, selector] of [
      ["FramePeek", "peek.css", ".vf-peek-find"],
      ["HistoryImportSign", "history-import-sign.css", ".vf-history-sign"],
    ] as const) {
      // over the cover of the view it serves; no higher than the dim, and before it in the document
      expect(layer(sheet(file), selector), selector).toBeGreaterThan(cover);
      expect(layer(sheet(file), selector), selector).toBeLessThanOrEqual(dim);
      const at = chrome.search(new RegExp(`<${element}\\s`, "u"));
      expect(at, element).toBeGreaterThan(-1);
      expect(at, element).toBeLessThan(head);
    }
  });

  it("takes the keyboard to its own package when the keyboard opens it from the circle — a pointer's open leaves the keyboard be — and Esc gives it back to the circle (ruling 8)", () => {
    mount({ view: "godview", circle: true });
    const circle = $(".vf-package-button") as HTMLButtonElement;
    const own = (): HTMLButtonElement | null | undefined =>
      circleSheet()?.querySelector<HTMLButtonElement>(".vf-head-pack");
    act(() => circle.focus());
    // a pointer's press: the sheet grows, and the keyboard stays where it was
    clickTimes(circle, 1);
    expect(surfaceNow).toBe("artifacts");
    expect(document.activeElement).toBe(circle);
    clickTimes(own() as HTMLButtonElement, 1);
    expect(surfaceNow).toBeNull();
    // Return or Space on the circle — a click with no count: the keyboard goes into the sheet
    clickTimes(circle, 0);
    expect(surfaceNow).toBe("artifacts");
    expect(document.activeElement).toBe(own());
    // Esc folds it, and the keyboard comes back to the circle
    press(document.activeElement as HTMLElement, { key: "Escape" });
    expect(surfaceNow).toBeNull();
    expect(document.activeElement).toBe(circle);
  });

  it("gives the keyboard back to the circle on any fold — its own package pressed from the keyboard (ruling 8)", () => {
    mount({ view: "godview", circle: true });
    const circle = $(".vf-package-button") as HTMLButtonElement;
    act(() => circle.focus());
    clickTimes(circle, 0);
    const own = circleSheet()?.querySelector<HTMLButtonElement>(".vf-head-pack");
    expect(document.activeElement).toBe(own);
    clickTimes(own as HTMLButtonElement, 0);
    expect(surfaceNow).toBeNull();
    expect(document.activeElement).toBe(circle);
  });
});
