// @vitest-environment happy-dom
/**
 * DK-13 — THE PEGBOARD'S CONTROLLER (field/desk/pegboard/Pegboard.tsx over PegboardView.tsx; DESIGN.md §8 "The pegboard —
 * Objects, behind the line"; R14, R19, P3c; plan addendum 47). Over a real field engine — the seeded first board, its
 * pegboard LAID by core's own tray lay through the pose seam (`stack.trayPose`) — and a tray door that keeps ICE's
 * `handle.tray` contract over that world (core's tray ops; the anchor publishing as the desk would after a frame):
 *   ONE SURFACE AT A TIME — the board out is the frame's "objects"; another surface shuts it; the desk shutting it folds
 *     "objects"; "objects" asked of the owner opens it, and a refusal (in hand) folds the ask;
 *   THE HEADER BAND (BD-2) — placed imperatively per publish over the board's clear header, never a render per frame:
 *     THE FILTERS — All, then the packs in the lay's order (P3c: none whose every kind's plugin is off); a click
 *     chooses (`tray.category`) — between the search field and More in Plugins…;
 *   THE KEYS — a keyboard open takes the focus: the first specimen ringed where the board draws it, → ↓ move, ⏎ lays it at
 *     the view's centre (one undo step, selected; the board folds), Esc closes (before the desk's keymap), the pointer
 *     takes the ring away, the focus goes back where it was. Since DK-17b (ICE I37) the keys drive ICE's own doors — the
 *     door here keeps `tray.focus` / `anchor().focused` / `tray.lay` over core's real ops (`focusTray`, `trayFocus`,
 *     `ops.layFromTray`), the scroll into view core's lay's own;
 *   MORE IN PLUGINS… (MK-4d, MK-D1; BD-D5 (a)) — at the band's right end, after the filters in Tab's order; a press
 *     hands the frame the board's chosen pack (MK-S1: `{ pack }`), or a search's words (`{ words }`);
 *   THE PACKS (MK-S1, 2026-12-16) — over the window's records of the packs this suite's desk draws (`pack-records.ts`),
 *     the Browser's entry written as the host writes a pack's, the engine's own the Essential pack's: each filter by its
 *     pack's name; a pack chosen held as the board's set (`tray.only`), which a search's matches win over; what a person
 *     switched off the pegboard (`offPegboard`) hidden from the board (`tray.hide`), offered by no filter and found by no
 *     search, as the desk mounts and at each snapshot;
 *   THE SEARCH (BD-3; BD-D6…D8 (a)) — the field's words laid as the board's set through its port (today's, over this
 *     door's core `only`), the best focused and ringed once it hangs; a letter anywhere but a field and ⌘F bring the
 *     caret to the field; the field's arrows walk the board and its ⏎ lays; Esc clears, then folds; a filter pressed
 *     and the board folding end it; what it finds said to assistive tech;
 *   AN EMPTY SEARCH (BD-4; BD-D9 (a)) — over a port that holds an empty set (the fixture's, as I64's does): its sentence
 *     and its offer on the face, placed from the anchor, the rects they stand on handed to the board; the offer, ⏎ and
 *     More in Plugins carrying the words to Discover;
 *   THE NAME CHIP (BD-5; BD-D4 (d)) — the focused object's name under the ring, or the hovered specimen's (the port's,
 *     a fixture's here) under the pointer the window heard; none while the board slides, in hand or under a cover;
 *   A SET SHOWN AFTER AN INSTALL (MK-4d; MK-D8's fallback B, MK-E14) — Canvas first over a covered view, the board
 *     raised on the set's first category in the board's order with its first object focused, across an install's
 *     remount.
 */
import {
  Camera,
  type CanvasEngine,
  closeTray,
  type Entity,
  ensureTray,
  focusTray,
  openTray,
  Position,
  PrefabId,
  Size,
  scrollTray,
  selectedEntities,
  setTrayCategory,
  setTrayHidden,
  setTrayOnly,
  specimensOf,
  Tray,
  toggleTray,
  trayCategories,
  trayCategory,
  trayEntity,
  trayEntryCount,
  trayFocus,
  trayHidden,
  trayHung,
  trayOnly,
  trayOpen,
  Viewport,
} from "@vibecook/ice";
import type { DeskTrayDoor, TrayAnchor } from "@vibecook/ice/desk";
import { DRAWER } from "@vibecook/ice/desk";
import { screenToWorld } from "@vibecook/ice/kernel";
import { ESSENTIAL_PACK, type PluginManifestV1 } from "@vibefield/contracts";
import { act, createElement, type ReactElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDeskBlobStore } from "../src/field/desk/desk-blobs";
import {
  deskCensus,
  deskObjects,
  type MountedDesk,
  publishDesk,
} from "../src/field/desk/desk-door";
import { packGroup } from "../src/field/desk/pack-groups";
import {
  boardReveal,
  hungOf,
  requestBoardFocus,
  resetBoardRevealForTest,
  showOnBoard,
  takeBoardFocusRequest,
  useBoardFacts,
  useBoardLineDoor,
  useBoardNames,
} from "../src/field/desk/pegboard/board-door";
import { fixturePort, setBoardPortForTest } from "../src/field/desk/pegboard/board-port";
import { readBoardStats, resetBoardStatsForTest } from "../src/field/desk/pegboard/board-stats";
import { type BoardPluginsAt, Pegboard } from "../src/field/desk/pegboard/Pegboard";
import {
  BOARD_LISTBOX_ID,
  moreOf,
  PegboardView,
  specimenOptionId,
} from "../src/field/desk/pegboard/PegboardView";
import {
  boardPacks,
  boardSpecimens,
  emptyClearRects,
  packTitlesOf,
  placeBand,
} from "../src/field/desk/pegboard/pegboard-model";
import {
  buildRegistry,
  createFieldEngine,
  loadDevBundledPlugins,
  seedField,
} from "../src/field-engine";
import type { FrameSurface } from "../src/frame/frame-surface";
import { type FieldHost, setHost } from "../src/host";
import { setPluginRegistrySnapshot } from "../src/plugin-host/plugin-registry-store";
import type { BundledRendererPlugin } from "../src/plugin-host/staged-loader";
import { packManifest, packSnapshot } from "./pack-records";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW = { width: 1180, height: 748 };
/** The drawer as the desk draws it out in a 1180 × 748 view (ICE's `drawerRect`: 1120 wide, 44 % high). */
const DRAWER_OUT = { x: 30, y: 419, w: 1120, h: 329 };
/** The drawer's width for this test: the first launch's lineup hangs one row at the real one. */
let drawerWidth = DRAWER_OUT.w;

interface TestDoor extends DeskTrayDoor {
  /** The desk drew a frame that moved what the anchor says: its subscribers are told. */
  publish(over?: { p?: number }): void;
  /** `open()` refuses (an object in hand — R14). */
  refuse: boolean;
}

let ce: CanvasEngine;
let door: TestDoor;
let unpublish: () => void;
let host: HTMLDivElement;
let root: Root;
let surfaceNow: FrameSurface | null;
let setSurfaceNow: (next: FrameSurface | null) => void;
/** Whether a view covers the desk, as ChromeLayer hands it (MK-E14). */
let setCoveredNow: (next: boolean) => void;
/** Where More in Plugins… (and an empty search's offer) asked the frame to open the popup, press by press (MK-4d;
 * MK-S1: the chosen pack, or a search's words). */
let mores: BoardPluginsAt[];
let clock = 0;
let p = 1;
/** A stand-in for ICE's keymap on the window's bubble phase: what reached it un-taken (its gate 1). */
let keymapHeard: string[];
const keymap = (event: KeyboardEvent): void => {
  if (!event.defaultPrevented) keymapHeard.push(event.key);
};

const step = (): void => {
  clock += 16;
  ce.step(clock);
};

function trayDoor(engine: CanvasEngine): TestDoor {
  const w = engine.world;
  const listeners = new Set<() => void>();
  const fact = (): number => {
    const tray = trayEntity(w);
    return tray === undefined ? 0 : (w.get(tray, Tray)?.scroll ?? 0);
  };
  /** The scroll as the desk last DREW it — the fact as of the last frame (a publish), trailing a scroll set since. */
  let drawnScroll = 0;
  /** The focus as the last frame drew it (I37's `anchor().focused`): its type and its object where the board drew it. */
  let drawnFocus: TrayAnchor["focused"] = null;
  /** The host's clear rects as they stand (I64's `clear`): no row draws the board, so they are kept and returned. */
  let cleared: ReturnType<DeskTrayDoor["clear"]> = [];
  const frame = () => {
    const scroll = drawnScroll;
    return {
      ...DRAWER_OUT,
      w: drawerWidth,
      y: VIEW.height - DRAWER_OUT.h * p,
      p,
      max: 2000,
      pitch: DRAWER.pitch,
      scroll,
      face: DRAWER_OUT.h,
      head: DRAWER.header,
      foot: 4,
    };
  };
  const self: TestDoor = {
    refuse: false,
    open: () => (self.refuse ? false : openTray(w)),
    close: () => closeTray(w),
    toggle: () => (self.refuse && !trayOpen(w) ? false : toggleTray(w)),
    isOpen: () => trayOpen(w),
    scroll(px?: number) {
      if (px !== undefined) scrollTray(w, px);
      const tray = trayEntity(w);
      return tray === undefined ? 0 : (w.get(tray, Tray)?.scroll ?? 0);
    },
    state: () =>
      ({ frame: frame(), specimens: [] }) as unknown as ReturnType<DeskTrayDoor["state"]>,
    pin: () => undefined,
    category(id?: string) {
      if (id !== undefined) setTrayCategory(w, id);
      return trayCategory(w);
    },
    categories: () => trayCategories(w),
    // ICE 0.18.0's set and hidden types (I54) and I64's hold, written as the desk's own door writes them,
    // less the publish its `only` asks, which no row here reads (MK-7, 2026-11-19; BD, 2026-12-05)
    only(types, opts) {
      if (types !== undefined) setTrayOnly(w, types, opts);
      return trayOnly(w);
    },
    clear(rects) {
      if (rects !== undefined) cleared = rects ?? [];
      return cleared;
    },
    hide(types) {
      if (types !== undefined) setTrayHidden(w, types);
      return trayHidden(w);
    },
    anchor(): TrayAnchor {
      const f = frame();
      const out = trayOpen(w);
      return {
        open: out,
        drawer: out
          ? { x: f.x, y: f.y, w: f.w, p, header: { y: f.y + DRAWER.arris, h: DRAWER.header } }
          : null,
        view: VIEW,
        night: 0,
        held: false,
        entries: trayEntryCount(w),
        category: trayCategory(w),
        categories: trayCategories(w),
        only: trayOnly(w),
        focused: drawnFocus,
        // no row draws the board, so no specimen is under a pointer here: the chip's pointer rows use the fixture's
        hovered: null,
      };
    },
    focus: (to) => focusTray(w, to),
    lay(id, opts) {
      const type = id ?? trayFocus(w);
      if (type === "") return undefined;
      const camera = w.getResource(Camera);
      if (camera === undefined) return undefined;
      const at = opts?.at ?? { x: VIEW.width / 2, y: VIEW.height / 2 };
      return engine.ops.layFromTray(
        type,
        opts?.space === "world" ? at : screenToWorld(at.x, at.y, camera),
      );
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    publish(over = {}) {
      if (over.p !== undefined) p = over.p;
      act(() => {
        step();
        drawnScroll = fact();
        const id = trayFocus(w);
        const drawer = self.anchor().drawer;
        const at =
          drawer === null
            ? undefined
            : laidNow(engine, drawer, drawnScroll).find((d) => d.type === id);
        drawnFocus = id === "" ? null : { id, rect: at === undefined ? null : at.rect };
        for (const fn of [...listeners]) fn();
      });
    },
  } as TestDoor;
  return self;
}

function Harness(): ReactElement {
  const [surface, setSurface] = useState<FrameSurface | null>(null);
  const [covered, setCovered] = useState(false);
  surfaceNow = surface;
  setSurfaceNow = setSurface;
  setCoveredNow = setCovered;
  return createElement(Pegboard, {
    surface,
    onSurfaceChange: setSurface,
    covered,
    // the frame's door, as ChromeLayer's `openPlugins` is: the popup is the frame's one open surface
    onMorePlugins: (at: BoardPluginsAt) => {
      mores.push(at);
      setSurface("plugins");
    },
  });
}

const q = <T extends Element = HTMLElement>(selector: string): T => {
  const el = host.querySelector<T>(selector);
  if (el === null) throw new Error(`no ${selector}`);
  return el;
};
const filters = (): string[] =>
  [...host.querySelectorAll(".vf-pegboard-track > button")].map((b) => b.textContent ?? "");
const board = (): HTMLElement => q(".vf-pegboard-board");
const focusedType = (): string | null =>
  host.querySelector('.vf-pegboard-board [aria-selected="true"]')?.getAttribute("data-type") ??
  null;
const key = (
  k: string,
  target: EventTarget = document.activeElement ?? document.body,
): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

/** Where the board draws each specimen now: the model over the world's laid specimens, the drawer and the scroll. */
function drawnNow() {
  const drawer = door.anchor().drawer;
  if (drawer === null) return [];
  return laidNow(ce, drawer, door.scroll());
}

/** The specimens core laid on `engine`'s board, where a drawer at `drawer` scrolled by `scroll` draws their objects. */
function laidNow(engine: CanvasEngine, drawer: { x: number; y: number }, scroll: number) {
  const w = engine.world;
  const tray = trayEntity(w);
  if (tray === undefined) return [];
  const laid = specimensOf(w, tray).map((e) => {
    const type = w.get(e, PrefabId)?.id as string;
    const at = w.get(e, Position) as { x: number; y: number };
    const size = w.get(e, Size) as { w: number; h: number };
    const widget = engine.catalog.widget(type);
    return {
      type,
      label: widget?.tray?.label ?? type,
      hang: { x: at.x, y: at.y, w: size.w, h: size.h },
      natural: widget?.defaultSize ?? { w: 1, h: 1 },
    };
  });
  return boardSpecimens(laid, trayHung(w), drawer, scroll);
}

/** The ring as the controller wrote it: its rect on screen. */
function ringRect(): { x0: number; y0: number; x1: number; y1: number } | null {
  const ring = q(".vf-pegboard-ring");
  if (ring.dataset.shown !== "true") return null;
  const m = /^translate\(([-\d.]+)px, ([-\d.]+)px\)$/u.exec(ring.style.transform);
  if (m === null) return null;
  const x0 = Number(m[1]);
  const y0 = Number(m[2]);
  return {
    x0,
    y0,
    x1: x0 + Number.parseFloat(ring.style.width),
    y1: y0 + Number.parseFloat(ring.style.height),
  };
}

/** The packs this suite's desk draws: the Essential pack (ICE's own objects, and the comment pad, which hangs on no
 * hook) and the Browser, a pack of one. */
const PACKS = [packManifest("essential"), packManifest("browser-pane")];
/** The Browser's object, its pack's id (MK-S1: one plugin, one object). */
const PANE = "vibefield.browser-pane";

/** The dev set with every object's group its pack's, as the host writes it when it builds the type (`packGroup`). */
async function bundledInPacks(): Promise<BundledRendererPlugin[]> {
  return (await loadDevBundledPlugins()).map((bundled) => {
    const manifest = bundled.manifest;
    const objects = manifest.contributes?.objects?.map((o) =>
      o.tray === undefined ? o : { ...o, tray: { ...o.tray, category: packGroup(manifest) } },
    );
    if (objects === undefined) return bundled;
    const contributes = { ...manifest.contributes, objects };
    return { ...bundled, manifest: { ...manifest, contributes } as PluginManifestV1 };
  });
}

/** The packs the board offers now, by the product's own reading of what hangs (`boardPacks`). */
const packsNow = () => boardPacks(hungOf(ce), new Set(), packTitlesOf(packSnapshot(PACKS)));

async function mountDesk(off: ReadonlySet<string> = new Set(), mount = 0): Promise<void> {
  ce = createFieldEngine(
    buildRegistry({ generation: -1, staged: [], bundled: await bundledInPacks() }),
  );
  await seedField(ce, ce.docs.create(), createDeskBlobStore());
  ce.world.setResource(Viewport, { w: VIEW.width, h: VIEW.height, dpr: 1 });
  ensureTray(ce.world);
  door = trayDoor(ce);
  // the pose seam: the desk's word on the drawer as drawn — core's tray lay hangs the specimens across it
  ce.stack.trayPose.current = { frame: () => door.state().frame };
  step();
  step();
  const desk: MountedDesk = {
    engine: ce,
    handle: { tray: door } as unknown as MountedDesk["handle"],
    generation: 1,
    mount,
    theme: "light",
    off,
  };
  unpublish = publishDesk(desk);
}

beforeEach(async () => {
  // the window's host, as mountFieldApp wires it before anything runs: the board's ⌘F reads its platform (BD-3)
  setHost({ platform: "darwin" } as unknown as FieldHost);
  resetBoardStatsForTest();
  resetBoardRevealForTest();
  mores = [];
  // the window's records of the packs the desk draws, as the feed hands them (MK-S1)
  setPluginRegistrySnapshot(packSnapshot(PACKS));
  keymapHeard = [];
  clock = 0;
  p = 1;
  window.addEventListener("keydown", keymap);
  await mountDesk();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(Harness)));
});

afterEach(() => {
  drawerWidth = DRAWER_OUT.w;
  act(() => root.unmount());
  host.remove();
  unpublish();
  window.removeEventListener("keydown", keymap);
  ce.dispose();
  vi.restoreAllMocks();
});

const openBoard = (): void => {
  act(() => {
    door.toggle();
  });
  door.publish({ p: 1 });
};

describe("one surface at a time (§10)", () => {
  it("folds the frame's open surface into Objects when the board is out, and shuts the board when another opens", () => {
    openBoard();
    expect(surfaceNow).toBe("objects");
    act(() => setSurfaceNow("palette"));
    expect(trayOpen(ce.world)).toBe(false);
    expect(surfaceNow).toBe("palette");
  });

  it("folds Objects when the desk shuts the board itself (its Esc, a click on the dimmed desk, a take handed out)", () => {
    openBoard();
    act(() => closeTray(ce.world));
    door.publish();
    expect(surfaceNow).toBeNull();
  });

  it("opens the board when Objects is asked of the owner — and folds the ask when the desk refuses it (R14)", () => {
    act(() => setSurfaceNow("objects"));
    expect(trayOpen(ce.world)).toBe(true);
    act(() => setSurfaceNow(null));
    expect(trayOpen(ce.world)).toBe(false);
    door.refuse = true;
    act(() => setSurfaceNow("objects"));
    expect(trayOpen(ce.world)).toBe(false);
    expect(surfaceNow).toBeNull();
  });

  it("is inert while shut: nothing of it reachable", () => {
    expect(q(".vf-pegboard").hasAttribute("inert")).toBe(true);
    openBoard();
    expect(q(".vf-pegboard").hasAttribute("inert")).toBe(false);
    expect(q(".vf-pegboard").getAttribute("data-open")).toBe("true");
  });
});

describe("the filters (R19, P3c; MK-S1: the filters are your packs)", () => {
  /** The filter pressed now, by its word. */
  const pressed = (): string | null =>
    host.querySelector('.vf-pegboard-track > button[aria-pressed="true"]')?.textContent ?? null;

  it("are All, then the packs of what the board hangs, in the packs' order, each by its pack's name — no counts", () => {
    openBoard();
    // the engine's own (Note, Mini mat, Whiteboard) are the Essential pack's, whatever their entries' words
    expect(filters()).toEqual(["All", "Essential", "Browser"]);
    expect(packsNow().map((p) => p.types)).toEqual([
      ["desk.note", "desk.minimat", "desk.board"],
      [PANE],
    ]);
    expect(pressed()).toBe("All");
  });

  it("offer no pack no record names yet — its objects hang under All", () => {
    act(() => setPluginRegistrySnapshot(packSnapshot([])));
    openBoard();
    expect(filters()).toEqual(["All", "Essential"]);
    // its records read: the Browser offered again
    act(() => setPluginRegistrySnapshot(packSnapshot(PACKS)));
    expect(filters()).toEqual(["All", "Essential", "Browser"]);
  });

  it("choose a pack by a click: the board holds its objects alone (`tray.only`), never ICE's category — and All holds none", () => {
    openBoard();
    act(() => q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${PANE}"]`).click());
    expect(trayOnly(ce.world)).toEqual([PANE]);
    door.publish();
    expect(trayHung(ce.world)).toEqual([PANE]);
    expect(trayCategory(ce.world)).toBe("");
    expect(pressed()).toBe("Browser");
    act(() =>
      q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${ESSENTIAL_PACK}"]`).click(),
    );
    expect(trayOnly(ce.world)).toEqual(["desk.board", "desk.minimat", "desk.note"]);
    door.publish();
    expect(trayHung(ce.world)).toEqual(["desk.note", "desk.minimat", "desk.board"]);
    expect(pressed()).toBe("Essential");
    act(() => q<HTMLButtonElement>('.vf-pegboard-track > button[data-id=""]').click());
    expect(trayOnly(ce.world)).toBeNull();
    door.publish();
    expect(trayHung(ce.world)).toHaveLength(4);
  });

  it("choose by ← → Home End as the kit's control does, the pack held as each is chosen", () => {
    openBoard();
    const all = q<HTMLButtonElement>('.vf-pegboard-track > button[data-id=""]');
    act(() => all.focus());
    key("ArrowRight", all);
    expect(pressed()).toBe("Essential");
    expect(trayOnly(ce.world)).toEqual(["desk.board", "desk.minimat", "desk.note"]);
    key("End", document.activeElement ?? all);
    expect(pressed()).toBe("Browser");
    expect(trayOnly(ce.world)).toEqual([PANE]);
    key("Home", document.activeElement ?? all);
    expect(pressed()).toBe("All");
    expect(trayOnly(ce.world)).toBeNull();
  });

  it("offer no pack whose every object's plugin is off (P3c)", async () => {
    // the Browser's pack is its object alone
    act(() => root.unmount());
    unpublish();
    ce.dispose();
    await mountDesk(new Set([PANE]));
    root = createRoot(host);
    act(() => root.render(createElement(Harness)));
    openBoard();
    expect(filters()).toEqual(["All", "Essential"]);
  });

  it("end the pack chosen when the board folds: it rises on All", () => {
    openBoard();
    act(() => q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${PANE}"]`).click());
    expect(trayOnly(ce.world)).toEqual([PANE]);
    act(() => door.close());
    door.publish();
    expect(trayOnly(ce.world)).toBeNull();
    openBoard();
    expect(pressed()).toBe("All");
    expect(trayOnly(ce.world)).toBeNull();
  });

  it("stand in the header band, following the drawer every frame of its slide — placed, never rendered, per frame", () => {
    openBoard();
    const renders = readBoardStats().renders;
    for (const slide of [0.62, 0.7, 0.8, 0.9, 1]) {
      door.publish({ p: slide });
      const place = placeBand(door.anchor().drawer);
      const el = q(".vf-pegboard-band");
      expect(el.style.transform).toBe(`translate(${place?.x}px, ${place?.y}px)`);
      expect(el.style.width).toBe(`${place?.w}px`);
      expect(Number(el.style.opacity)).toBeCloseTo(place?.opacity ?? -1, 6);
      expect(el.contains(q(".vf-pegboard-filters"))).toBe(true);
    }
    expect(readBoardStats().renders).toBe(renders);
    const stats = readBoardStats();
    expect(stats.placements).toBeLessThanOrEqual(2 * stats.publishes);
  });
});

describe("an object switched off the pegboard (MK-D9; MK-S1) — it hangs nowhere", () => {
  const field = (): HTMLInputElement => q<HTMLInputElement>(".vf-pegboard-field-input");
  const typeInField = (text: string): void => {
    const input = field();
    act(() => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  /** The person's switches as the feed hands them: a snapshot of the same records, these objects off the pegboard. */
  const switchOff = (types: readonly string[]): void =>
    act(() => setPluginRegistrySnapshot(packSnapshot(PACKS, { offPegboard: types })));
  /** The lists the controller told the desk to hide, call by call (a read asks with none). */
  const told = (spy: { mock: { calls: unknown[][] } }): unknown[] =>
    spy.mock.calls.flatMap(([types]) => (types === undefined ? [] : [types]));

  it("is hidden from the board as the snapshot says it — told once, outside the desk's frame — and offered by no filter", () => {
    openBoard();
    const hides = vi.spyOn(door, "hide");
    switchOff([PANE]);
    expect(trayHidden(ce.world)).toEqual([PANE]);
    door.publish();
    expect(trayHung(ce.world)).not.toContain(PANE);
    expect(filters()).not.toContain("Browser");
    // a publish, the slide's frames, a snapshot that says the same: nothing told again
    door.publish({ p: 0.9 });
    door.publish({ p: 1 });
    switchOff([PANE]);
    expect(told(hides)).toEqual([[PANE]]);
    // switched back on: it hangs, and its filter stands again
    switchOff([]);
    expect(trayHidden(ce.world)).toEqual([]);
    door.publish();
    expect(trayHung(ce.world)).toContain(PANE);
    expect(filters()).toContain("Browser");
    expect(told(hides)).toEqual([[PANE], []]);
  });

  it("takes the board's choice back to All when the chosen pack's every object goes — and holds what is left of one", () => {
    openBoard();
    act(() =>
      q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${ESSENTIAL_PACK}"]`).click(),
    );
    switchOff(["desk.note"]);
    expect(trayOnly(ce.world)).toEqual(["desk.board", "desk.minimat"]);
    act(() => q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${PANE}"]`).click());
    expect(trayOnly(ce.world)).toEqual([PANE]);
    switchOff([PANE]);
    door.publish();
    expect(trayOnly(ce.world)).toBeNull();
    expect(q('.vf-pegboard-track > button[aria-pressed="true"]').textContent).toBe("All");
  });

  it("is told to each new desk, which starts with none — and stacks with a plugin that is off", async () => {
    switchOff(["desk.note"]);
    expect(trayHidden(ce.world)).toEqual(["desk.note"]);
    // the remount a plugin switched off brings: a new world, the Browser's kind not drawn
    act(() => root.unmount());
    unpublish();
    ce.dispose();
    await mountDesk(new Set([PANE]), 1);
    expect(trayHidden(ce.world)).toEqual([]);
    root = createRoot(host);
    act(() => root.render(createElement(Harness)));
    // the person's switch told to the new desk; the plugin's off set is the mount's, never told as hidden
    expect(trayHidden(ce.world)).toEqual(["desk.note"]);
    openBoard();
    expect(trayHung(ce.world)).not.toContain("desk.note");
    expect(filters()).not.toContain("Browser");
    expect(trayHung(ce.world).length).toBeGreaterThan(0);
  });

  it("is found by no search — the board's empty search stands, and finds it again once it is back", async () => {
    switchOff(["desk.note"]);
    openBoard();
    typeInField("no");
    door.publish();
    expect(q(".vf-pegboard-said").textContent).toBe("Nothing on your board matches “no”.");
    expect(trayOnly(ce.world)).toEqual([]);
    switchOff([]);
    door.publish();
    await act(async () => {
      await Promise.resolve();
    });
    door.publish();
    expect(q(".vf-pegboard-said").textContent).toBe("1 object matches");
    expect(trayOnly(ce.world)).toEqual(["desk.note"]);
    expect(trayFocus(ce.world)).toBe("desk.note");
  });

  it("keeps the keyboard's focus on the board when the focused object goes — on the first that still hangs", async () => {
    act(() => {
      requestBoardFocus();
      door.toggle();
    });
    door.publish({ p: 1 });
    await act(async () => {
      await Promise.resolve();
    });
    door.publish();
    const first = trayFocus(ce.world);
    expect(first).toBe(trayHung(ce.world)[0]);
    expect(document.activeElement).toBe(board());
    switchOff([first]);
    door.publish();
    await act(async () => {
      await Promise.resolve();
    });
    door.publish();
    expect(trayHung(ce.world)).not.toContain(first);
    expect(trayFocus(ce.world)).toBe(trayHung(ce.world)[0]);
    expect(focusedType()).toBe(trayHung(ce.world)[0]);
    expect(ringRect()).not.toBeNull();
  });
});

describe("inserting by keyboard (R14) — on ICE's own doors (I37)", () => {
  const raise = (): void => {
    act(() => {
      requestBoardFocus();
      door.toggle();
    });
    door.publish({ p: 1 });
    // the focus the board took moved ICE's: that move is a frame, and the ring is placed from what it drew
    door.publish();
  };
  /** The ring 2 out from where the last frame drew ICE's focused object (`anchor().focused.rect`). */
  const ringOnFocus = () => {
    const rect = door.anchor().focused?.rect;
    if (rect === null || rect === undefined) return null;
    return { x0: rect.x0 - 2, y0: rect.y0 - 2, x1: rect.x1 + 2, y1: rect.y1 + 2 };
  };
  // the ring where ICE's anchor puts it, to the CSSOM's own grain: a width or a height reads back at six decimals
  // ("213.44498px" for 213.444979…), so a hang whose size is no round number never round-trips exactly
  const expectRingOnFocus = () => {
    const ring = ringRect();
    const want = ringOnFocus();
    expect(ring === null).toBe(want === null);
    for (const k of ["x0", "y0", "x1", "y1"] as const)
      expect(ring?.[k]).toBeCloseTo(want?.[k] ?? 0, 5);
  };

  it("takes the focus when the keyboard raised the board, the first specimen ringed where the board draws it", () => {
    raise();
    expect(document.activeElement).toBe(board());
    const specimens = [...board().querySelectorAll('[role="option"]')].map((o) =>
      o.getAttribute("data-type"),
    );
    expect(specimens.length).toBeGreaterThan(2);
    // ICE's focus — the board's first — and the listbox says it
    expect(trayFocus(ce.world)).toBe(specimens[0]);
    expect(focusedType()).toBe(specimens[0]);
    // ringed 2 out from where the board draws its object (the focus ring's offset), to the CSSOM's grain
    const at = drawnNow().find((d) => d.type === specimens[0]);
    const ring = ringRect();
    expect(ring).not.toBeNull();
    expect(ring?.x0).toBeCloseTo((at?.rect.x0 ?? 0) - 2, 5);
    expect(ring?.y0).toBeCloseTo((at?.rect.y0 ?? 0) - 2, 5);
    expect(ring?.x1).toBeCloseTo((at?.rect.x1 ?? 0) + 2, 5);
    expect(ring?.y1).toBeCloseTo((at?.rect.y1 ?? 0) + 2, 5);
    expectRingOnFocus();
  });

  it("rings ICE's first when the board holds the keyboard with no focus event — B in a window that is not the key window (DK-13's path)", async () => {
    // not the key window: the focus moves to the board, its event waits (here it never reaches React)
    const hold = (event: Event): void => event.stopImmediatePropagation();
    window.addEventListener("focus", hold, true);
    window.addEventListener("focusin", hold, true);
    try {
      raise();
    } finally {
      window.removeEventListener("focus", hold, true);
      window.removeEventListener("focusin", hold, true);
    }
    expect(document.activeElement).toBe(board());
    // the publish that found the board holding the keyboard took this open's first stop: ICE's first, asked a
    // microtask after it; the frame that focus asked for rings it
    await Promise.resolve();
    door.publish();
    const first = [...board().querySelectorAll('[role="option"]')][0]?.getAttribute("data-type");
    expect(trayFocus(ce.world)).toBe(first);
    expect(focusedType()).toBe(first);
    expect(ringRect()).not.toBeNull();
    expectRingOnFocus();
  });

  it("asks ICE for the first again when B raised the board before its first lay — a microtask after the publish, never inside it", async () => {
    // ICE's focus finds nothing hung yet as the drawer starts to rise: its `focus` answers "" and writes no specimen
    const real = door.focus.bind(door);
    let laid = false;
    const asks = vi.spyOn(door, "focus").mockImplementation((to) => (laid ? real(to) : ""));
    raise();
    expect(document.activeElement).toBe(board());
    expect(trayFocus(ce.world)).toBe("");
    expect(focusedType()).toBeNull();
    // the first lay lands: its publish asks for the first — but not inside the publish (the desk's frame)
    laid = true;
    asks.mockClear();
    door.publish();
    expect(asks).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(asks).toHaveBeenCalledWith("first");
    // the frame that focus asked for: ICE's anchor says the first, and the listbox and the ring follow it
    door.publish();
    const first = [...board().querySelectorAll('[role="option"]')][0]?.getAttribute("data-type");
    expect(trayFocus(ce.world)).toBe(first);
    expect(focusedType()).toBe(first);
    expectRingOnFocus();
    // ICE holding a focus, a publish asks nothing more
    asks.mockClear();
    door.publish();
    await Promise.resolve();
    expect(asks).not.toHaveBeenCalled();
  });

  it("moves to the row below with ↓ — focused by its id, ICE scrolling the board to show it, the ring following its anchor", () => {
    // the first launch's lineup hangs one row at the real width: a narrow drawer gives it a row below
    drawerWidth = 260;
    raise();
    const rows = new Set(drawnNow().map((d) => d.row));
    expect(rows.size).toBeGreaterThan(1);
    const from = drawnNow().find((d) => d.type === focusedType());
    const scrolls = vi.spyOn(door, "scroll");
    key("ArrowDown");
    // the focus moved at once (ICE's fact); the scroll that shows it is the lay's, in the frame the move asks for
    expect(focusedType()).toBe(trayFocus(ce.world));
    door.publish();
    const to = drawnNow().find((d) => d.type === focusedType());
    expect(to?.row).toBeGreaterThan(from?.row ?? Number.POSITIVE_INFINITY);
    expect(door.scroll()).toBeGreaterThan(0);
    // VibeField scrolled nothing itself (DK-13's own scroll into view retired): every call a read
    expect(scrolls.mock.calls.every((c) => c[0] === undefined)).toBe(true);
    expectRingOnFocus();
    expect(ringRect()?.y0).toBeCloseTo((to?.rect.y0 ?? 0) - 2, 6);
  });

  it("moves between the specimens with the arrows, claiming them from the desk's keymap", () => {
    raise();
    const options = [...board().querySelectorAll('[role="option"]')].map((o) =>
      o.getAttribute("data-type"),
    );
    const right = key("ArrowRight");
    expect(right.defaultPrevented).toBe(true);
    // ICE's walk in the lay's order is the listbox's reading order
    expect(trayFocus(ce.world)).toBe(options[1]);
    expect(focusedType()).toBe(options[1]);
    key("ArrowLeft");
    expect(focusedType()).toBe(options[0]);
    // never wrapping: ← at the first stays there
    key("ArrowLeft");
    expect(focusedType()).toBe(options[0]);
    expect(keymapHeard).toEqual([]);
  });

  it("lays the focused one at the view's centre with ⏎ — the tray's own take: selected, ONE undo step — and ICE folds the board", () => {
    raise();
    key("ArrowRight");
    const type = focusedType();
    if (type === null) throw new Error("nothing focused");
    const before = deskCensus(ce)[type] ?? 0;
    const had = new Set(deskObjects(ce, type).map((o) => o.entity));
    const lays = vi.spyOn(door, "lay");
    const closes = vi.spyOn(door, "close");
    const enter = key("Enter");
    expect(enter.defaultPrevented).toBe(true);
    // ICE's door, asked with nothing: the focused specimen at the view's centre
    expect(lays).toHaveBeenCalledWith();
    // the board folded by the lay itself (core's `closeTray`), never by VibeField's close
    expect(trayOpen(ce.world)).toBe(false);
    expect(closes).not.toHaveBeenCalled();
    act(() => step());
    expect(deskCensus(ce)[type]).toBe(before + 1);
    expect(readBoardStats().inserts).toBe(1);
    door.publish();
    expect(surfaceNow).toBeNull();
    // the new one, selected, its centre on the view's centre, at its own size
    const made = deskObjects(ce, type).find((o) => !had.has(o.entity))?.entity as Entity;
    expect(selectedEntities(ce.world)).toEqual([made]);
    const camera = ce.world.getResource(Camera);
    if (camera === undefined) throw new Error("no camera");
    const centre = screenToWorld(VIEW.width / 2, VIEW.height / 2, camera);
    const at = ce.world.get(made, Position) as { x: number; y: number };
    const size = ce.world.get(made, Size) as { w: number; h: number };
    // the component's floats: a size like the pane's 698.16, and its centre, read back at float32's grain
    const natural = ce.catalog.widget(type)?.defaultSize;
    expect(size.w).toBeCloseTo(natural?.w ?? Number.NaN, 3);
    expect(size.h).toBeCloseTo(natural?.h ?? Number.NaN, 3);
    expect(at.x + size.w / 2).toBeCloseTo(centre.x, 3);
    expect(at.y + size.h / 2).toBeCloseTo(centre.y, 3);
    act(() => {
      ce.docs.undo();
      step();
    });
    expect(deskCensus(ce)[type] ?? 0).toBe(before);
  });

  it("lays nothing and keeps the board out when ICE refuses the lay (nothing focused it hangs)", () => {
    raise();
    vi.spyOn(door, "lay").mockReturnValue(undefined);
    const before = JSON.stringify(deskCensus(ce));
    key("Enter");
    act(() => step());
    expect(JSON.stringify(deskCensus(ce))).toBe(before);
    expect(readBoardStats().inserts).toBe(0);
    expect(trayOpen(ce.world)).toBe(true);
    expect(surfaceNow).toBe("objects");
  });

  it("closes the board on Esc before the desk's keymap hears it — but not from a field being typed in", () => {
    raise();
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    key("Escape", input);
    expect(trayOpen(ce.world)).toBe(true);
    input.remove();
    const esc = key("Escape", document.body);
    expect(esc.defaultPrevented).toBe(true);
    expect(trayOpen(ce.world)).toBe(false);
    expect(keymapHeard).toEqual(["Escape"]);
  });

  it("lets the pointer take the ring away, and gives the focus back where it was when the board folds", () => {
    const before = document.createElement("button");
    document.body.append(before);
    before.focus();
    raise();
    expect(q(".vf-pegboard-ring").dataset.shown).toBe("true");
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(q(".vf-pegboard-ring").dataset.shown).toBeUndefined();
    key("Escape", board());
    door.publish();
    expect(document.activeElement).toBe(before);
    before.remove();
  });
});

describe("the line's door to the board (board-door.ts)", () => {
  it("says the board's facts — out, in hand — and toggles it, asking for the focus only from the keyboard", () => {
    let line: ReturnType<typeof useBoardLineDoor> = null;
    let facts: ReturnType<typeof useBoardFacts> = null;
    function Probe(): null {
      line = useBoardLineDoor();
      facts = useBoardFacts();
      return null;
    }
    const probe = document.createElement("div");
    const probeRoot = createRoot(probe);
    act(() => probeRoot.render(createElement(Probe)));
    expect(facts).toEqual({ open: false, held: false });
    takeBoardFocusRequest();
    act(() => {
      expect(line?.toggle(false)).toBe(true);
    });
    expect(takeBoardFocusRequest()).toBe(false);
    door.publish();
    expect(facts).toEqual({ open: true, held: false });
    act(() => {
      line?.toggle(false);
    });
    door.publish();
    act(() => {
      expect(line?.toggle(true)).toBe(true);
    });
    expect(takeBoardFocusRequest()).toBe(true);
    act(() => {
      line?.toggle(false);
    });
    // refused (in hand): the ask for the focus is dropped with it
    door.refuse = true;
    act(() => {
      expect(line?.toggle(true)).toBe(false);
    });
    expect(takeBoardFocusRequest()).toBe(false);
    act(() => probeRoot.unmount());
  });

  it("says an object in hand", () => {
    let facts: ReturnType<typeof useBoardFacts> = null;
    const anchor = door.anchor.bind(door);
    door.anchor = () => ({ ...anchor(), held: true });
    function Probe(): null {
      facts = useBoardFacts();
      return null;
    }
    const probe = document.createElement("div");
    const probeRoot = createRoot(probe);
    act(() => probeRoot.render(createElement(Probe)));
    expect(facts).toEqual({ open: false, held: true });
    act(() => probeRoot.unmount());
  });
});

describe("past the band's width (R19)", () => {
  it("says where more lies beyond: the end, both, the start — or nothing when it fits", () => {
    expect(moreOf({ scrollLeft: 0, clientWidth: 200, scrollWidth: 400 })).toBe("end");
    expect(moreOf({ scrollLeft: 80, clientWidth: 200, scrollWidth: 400 })).toBe("both");
    expect(moreOf({ scrollLeft: 200, clientWidth: 200, scrollWidth: 400 })).toBe("start");
    expect(moreOf({ scrollLeft: 0, clientWidth: 400, scrollWidth: 400 })).toBeNull();
  });

  it("marks the track as it scrolls, so the end where more lies fades", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(400);
    const box = document.createElement("div");
    const boxRoot = createRoot(box);
    act(() =>
      boxRoot.render(
        createElement(PegboardView, {
          open: true,
          options: [
            { id: "", label: "All" },
            { id: PANE, label: "Browser" },
          ],
          category: "",
          onCategory: () => undefined,
          query: "",
          fieldInUse: false,
          specimens: [],
          focused: null,
        }),
      ),
    );
    const track = box.querySelector<HTMLElement>(".vf-pegboard-track");
    if (track === null) throw new Error("no track");
    expect(track.dataset.more).toBe("end");
    act(() => {
      track.scrollLeft = 200;
      track.dispatchEvent(new Event("scroll"));
    });
    expect(track.dataset.more).toBe("start");
    act(() => boxRoot.unmount());
  });
});

describe("More in Plugins… (MK-4d; MK-D1; BD-D5 (a))", () => {
  const more = (): HTMLButtonElement => q<HTMLButtonElement>(".vf-pegboard-more");

  it("says More in Plugins at the band's right end, `plugin` at 15 before it and a chevron at 9 after it — after the filters in Tab's order", () => {
    openBoard();
    expect(more().textContent).toBe("More in Plugins");
    const glyphs = [...more().querySelectorAll("svg")];
    expect(glyphs.map((g) => g.getAttribute("data-glyph"))).toEqual(["plugin", "chevron"]);
    expect(glyphs.map((g) => g.getAttribute("width"))).toEqual(["15", "9"]);
    expect(glyphs.every((g) => g.getAttribute("aria-hidden") === "true")).toBe(true);
    // in the band, after the field and the filters; the board's listbox after them all — the document's order is Tab's
    const band = q(".vf-pegboard-band");
    expect(band.lastElementChild).toBe(more());
    const before = (a: Node, b: Node): boolean =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(before(q(".vf-pegboard-field-input"), q(".vf-pegboard-track"))).toBe(true);
    expect(before(q(".vf-pegboard-track"), more())).toBe(true);
    expect(before(more(), board())).toBe(true);
  });

  it("stands while the board hangs nothing — it is the door to more objects, and no longer steps aside (MK-4d's pill did)", () => {
    openBoard();
    const anchor = door.anchor.bind(door);
    door.anchor = () => ({ ...anchor(), entries: 0 });
    door.publish();
    expect(more().hasAttribute("data-aside")).toBe(false);
    expect(more().closest("[inert]")).toBeNull();
    door.anchor = anchor;
  });

  it("hands the frame the board's chosen pack by its id — none on All — and the board folds as the popup opens", () => {
    openBoard();
    act(() => more().click());
    expect(mores).toEqual([{}]);
    expect(surfaceNow).toBe("plugins");
    expect(trayOpen(ce.world)).toBe(false);
    // a pack chosen: the popup opens on it (MK-S1), its id read back from the board's group
    openBoard();
    act(() => q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${PANE}"]`).click());
    door.publish();
    act(() => more().click());
    expect(mores).toEqual([{}, { pack: PANE }]);
  });
});

describe("the search (BD-3; BD-D6, BD-D7, BD-D8 (a))", () => {
  // The first board hangs Note (Paper), Browser (Portals), Mini mat and Whiteboard (Surfaces), in that lay order.
  const field = (): HTMLInputElement => q<HTMLInputElement>(".vf-pegboard-field-input");
  const said = (): string => q(".vf-pegboard-said").textContent ?? "";
  /** Words typed into the field as a person types them: the field's own input event. */
  const typeInField = (text: string): void => {
    const input = field();
    act(() => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  /** The frame that lays the asked set, the best's focus asked after it, and the frame that draws that focus. */
  const settle = async (): Promise<void> => {
    door.publish();
    await act(async () => {
      await Promise.resolve();
    });
    door.publish();
  };
  const chord = (k: string, target: EventTarget = document.body): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", {
      key: k,
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };
  afterEach(() => setBoardPortForTest(null));

  it("lays only what the words find, as the board's set — the best focused and ringed, no filter chosen", async () => {
    openBoard();
    typeInField("no");
    await settle();
    expect(trayOnly(ce.world)).toEqual(["desk.note"]);
    expect(trayHung(ce.world)).toEqual(["desk.note"]);
    // no filter is chosen while a search stands: no word pressed, no bar
    expect(host.querySelector('.vf-pegboard-track > button[aria-pressed="true"]')).toBeNull();
    expect(host.querySelector(".vf-pegboard-track .vf-ui-segmented-thumb[data-thumb]")).toBeNull();
    // the best, ICE's focus — the listbox and the combobox say it, and the ring stands over it
    expect(trayFocus(ce.world)).toBe("desk.note");
    expect(focusedType()).toBe("desk.note");
    expect(field().getAttribute("aria-activedescendant")).toBe(specimenOptionId("desk.note"));
    expect(ringRect()).not.toBeNull();
    expect(said()).toBe("1 object matches");
    // other words: the set follows them, best first, ties in the lay's order — "desk" inside the mini mat's row and the
    // Browser's pack's description, a pack of one (MK-S1), one point each
    typeInField("desk");
    await settle();
    expect(trayOnly(ce.world)).toEqual(["desk.minimat", PANE]);
    expect([...trayHung(ce.world)].sort()).toEqual(["desk.minimat", PANE]);
    expect(trayFocus(ce.world)).toBe(trayHung(ce.world)[0]);
    expect(said()).toBe("2 objects match");
  });

  it("is a combobox over the board's listbox, in use while it holds the caret or words — Search at rest, Search objects in use", () => {
    openBoard();
    const input = field();
    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-label")).toBe("Search objects");
    expect(input.getAttribute("aria-controls")).toBe(BOARD_LISTBOX_ID);
    expect(board().id).toBe(BOARD_LISTBOX_ID);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(input.placeholder).toBe("Search");
    expect(q(".vf-pegboard-field").dataset.inUse).toBe("false");
    act(() => input.focus());
    expect(q(".vf-pegboard-field").dataset.inUse).toBe("true");
    expect(input.placeholder).toBe("Search objects");
    expect(host.querySelector(".vf-pegboard-field-clear")).toBeNull();
    typeInField("mat");
    act(() => input.blur());
    // words keep it in use; the × clears them and gives the caret back
    expect(q(".vf-pegboard-field").dataset.inUse).toBe("true");
    const clear = q<HTMLButtonElement>(".vf-pegboard-field-clear");
    expect(clear.getAttribute("aria-label")).toBe("Clear the search");
    act(() => clear.click());
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
  });

  it("starts a search with any printable key but a space while the board is out — B too — before the line or the desk's keymap hears it", async () => {
    // raised from the keyboard: the board holds it
    act(() => {
      requestBoardFocus();
      door.toggle();
    });
    door.publish({ p: 1 });
    expect(document.activeElement).toBe(board());
    const b = key("b");
    expect(b.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe("b");
    expect(field().selectionStart).toBe(1);
    await settle();
    expect(trayOnly(ce.world)).toEqual(["vibefield.browser-pane"]);
    expect(trayFocus(ce.world)).toBe("vibefield.browser-pane");
    // in the field its letters are its own (no claim): the field types them
    expect(key("r", field()).defaultPrevented).toBe(false);
    // a space, a chord, a key with no letter: not the search's
    expect(key(" ", document.body).defaultPrevented).toBe(false);
    expect(key("Tab", document.body).defaultPrevented).toBe(false);
    expect(keymapHeard).toEqual(["r", " ", "Tab"]);
    // shut, the board takes no letter
    act(() => door.close());
    door.publish();
    expect(key("n", document.body).defaultPrevented).toBe(false);
    expect(field().value).toBe("");
  });

  it("puts the caret in the field on ⌘F while the board is out, and there selects its words — and takes no ⌘F shut", () => {
    openBoard();
    const asked = chord("f");
    expect(asked.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(field());
    typeInField("note");
    chord("f", field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 4]);
    act(() => door.close());
    door.publish();
    expect(chord("f").defaultPrevented).toBe(false);
  });

  it("walks the board from the field — the arrows ICE's — and ⏎ lays the focused one: the best, until you walk", async () => {
    openBoard();
    // the note by its name, the mini mat by its row's "notes": the best focused
    typeInField("note");
    await settle();
    expect(trayFocus(ce.world)).toBe("desk.note");
    const toward = trayHung(ce.world).indexOf("desk.note") === 0 ? "ArrowRight" : "ArrowLeft";
    const walked = key(toward, field());
    expect(walked.defaultPrevented).toBe(true);
    expect(trayFocus(ce.world)).toBe("desk.minimat");
    expect(document.activeElement).toBe(field());
    const lays = vi.spyOn(door, "lay");
    const before = deskCensus(ce)["desk.minimat"] ?? 0;
    expect(key("Enter", field()).defaultPrevented).toBe(true);
    expect(lays).toHaveBeenCalledWith();
    act(() => step());
    expect(deskCensus(ce)["desk.minimat"]).toBe(before + 1);
    expect(trayOpen(ce.world)).toBe(false);
    door.publish();
    expect(surfaceNow).toBeNull();
    expect(keymapHeard).toEqual([]);
  });

  it("lays the best with ⏎ before its focus lands — the frame that lays the set not yet drawn", () => {
    openBoard();
    act(() => {
      focusTray(ce.world, "first");
    });
    expect(trayFocus(ce.world)).toBe(trayHung(ce.world)[0]);
    expect(trayFocus(ce.world)).not.toBe("desk.board");
    typeInField("w");
    const lays = vi.spyOn(door, "lay");
    key("Enter", field());
    expect(lays).toHaveBeenCalledWith("desk.board");
  });

  it("clears its words with Esc and folds the board with a second — the desk's keymap hearing neither", async () => {
    openBoard();
    typeInField("no");
    await settle();
    const first = key("Escape", field());
    expect(first.defaultPrevented).toBe(true);
    expect(field().value).toBe("");
    expect(trayOnly(ce.world)).toBeNull();
    expect(trayOpen(ce.world)).toBe(true);
    door.publish();
    expect(trayHung(ce.world)).toHaveLength(4);
    key("Escape", field());
    expect(trayOpen(ce.world)).toBe(false);
    door.publish();
    expect(surfaceNow).toBeNull();
    expect(keymapHeard).toEqual([]);
  });

  it("ends when a filter is pressed — the board holding that pack's objects", async () => {
    openBoard();
    typeInField("no");
    await settle();
    act(() => q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${PANE}"]`).click());
    expect(field().value).toBe("");
    expect(trayOnly(ce.world)).toEqual([PANE]);
    door.publish();
    expect(q('.vf-pegboard-track > button[aria-pressed="true"]').textContent).toBe("Browser");
  });

  it("wins over the pack chosen while it stands — across every pack — and gives the board back to it once its words go", async () => {
    openBoard();
    act(() => q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${PANE}"]`).click());
    expect(trayOnly(ce.world)).toEqual([PANE]);
    typeInField("no");
    await settle();
    expect(trayOnly(ce.world)).toEqual(["desk.note"]);
    expect(trayFocus(ce.world)).toBe("desk.note");
    expect(host.querySelector('.vf-pegboard-track > button[aria-pressed="true"]')).toBeNull();
    key("Escape", field());
    expect(trayOnly(ce.world)).toEqual([PANE]);
    expect(q('.vf-pegboard-track > button[aria-pressed="true"]').textContent).toBe("Browser");
  });

  it("ends when the board folds: the field empty and the set let go, the board on All when it rises again", async () => {
    openBoard();
    typeInField("mat");
    await settle();
    expect(trayOnly(ce.world)).toEqual(["desk.minimat"]);
    act(() => door.close());
    door.publish();
    expect(field().value).toBe("");
    expect(trayOnly(ce.world)).toBeNull();
    expect(said()).toBe("");
    openBoard();
    expect(trayHung(ce.world)).toHaveLength(4);
  });

  it("says an empty search, and holds the board empty — ICE's held set laying nothing (I64)", async () => {
    openBoard();
    typeInField("synth");
    await settle();
    expect(said()).toBe("Nothing on your board matches “synth”.");
    expect(trayOnly(ce.world)).toEqual([]);
    expect(trayHung(ce.world)).toEqual([]);
  });

  it("asks the board's port for the set — an empty one held as asked (ICE I64)", async () => {
    const port = fixturePort();
    setBoardPortForTest(() => port);
    openBoard();
    typeInField("synth");
    typeInField("no");
    typeInField("");
    expect(port.held).toEqual([[], ["desk.note"], null]);
    // the same set again (its order moved, or a lay that changed nothing it finds) asks nothing more: the note by its
    // name, the mini mat by its row's "notes", for either
    typeInField("note");
    typeInField("not");
    expect(port.held).toEqual([[], ["desk.note"], null, ["desk.note", "desk.minimat"]]);
    // the best's focus, asked a microtask after
    await act(async () => {
      await Promise.resolve();
    });
    expect(trayFocus(ce.world)).toBe("desk.note");
  });

  it("drops a showing still standing when the person types (MK-4d: their move) — a showing and a search never stand together", async () => {
    // the showing raised the board; its lay has not landed yet
    act(() => showOnBoard(["desk.note"]));
    expect(trayOpen(ce.world)).toBe(true);
    expect(boardReveal()).not.toBeNull();
    typeInField("w");
    expect(boardReveal()).toBeNull();
    await settle();
    expect(trayFocus(ce.world)).toBe("desk.board");
  });

  it("hands More in Plugins the search's words while one stands — never a pack (BD-D9)", async () => {
    openBoard();
    typeInField("no");
    await settle();
    act(() => q<HTMLButtonElement>(".vf-pegboard-more").click());
    expect(mores).toEqual([{ words: "no" }]);
    expect(surfaceNow).toBe("plugins");
    expect(trayOpen(ce.world)).toBe(false);
  });

  it("offers Plugins with ⏎ in the field while nothing matches, its words on the board ICE holds empty (I64)", async () => {
    openBoard();
    typeInField("synth");
    await settle();
    // the held empty set lays nothing, so the words stand on the bare face
    expect(host.querySelector(".vf-pegboard-empty")).not.toBeNull();
    expect(key("Enter", field()).defaultPrevented).toBe(true);
    expect(mores).toEqual([{ words: "synth" }]);
    expect(surfaceNow).toBe("plugins");
  });
});

describe("an empty search (BD-4; BD-D9 (a)) — the board standing empty (ICE I64)", () => {
  const field = (): HTMLInputElement => q<HTMLInputElement>(".vf-pegboard-field-input");
  const typeInField = (text: string): void => {
    const input = field();
    act(() => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  /** What the sentence and the offer span as the window inks them (this page lays nothing out). */
  const inks = (): void => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const width = this.matches(".vf-pegboard-empty-said > span")
        ? 300
        : this.matches(".vf-pegboard-offer")
          ? 210
          : 0;
      return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, width, height: 0 } as DOMRect;
    });
  };
  let port: ReturnType<typeof fixturePort>;
  beforeEach(() => {
    port = fixturePort();
    setBoardPortForTest(() => port);
  });
  afterEach(() => setBoardPortForTest(null));

  it("says so on the face, under the band, and offers Plugins carrying the words — drawn as More in Plugins… is", () => {
    openBoard();
    typeInField("synth");
    expect(port.held.at(-1)).toEqual([]);
    const empty = q(".vf-pegboard-empty");
    expect(empty.querySelector(".vf-pegboard-empty-said")?.textContent).toBe(
      "Nothing on your board matches “synth”.",
    );
    // said by the status line to assistive tech; the face's sentence is not said twice
    expect(empty.querySelector(".vf-pegboard-empty-said")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(q(".vf-pegboard-said").textContent).toBe("Nothing on your board matches “synth”.");
    const offer = q<HTMLButtonElement>(".vf-pegboard-offer");
    expect(offer.textContent).toBe("Search Plugins for “synth”");
    expect([...offer.querySelectorAll("svg")].map((g) => g.getAttribute("data-glyph"))).toEqual([
      "plugin",
      "chevron",
    ]);
    // placed from the anchor: its sentence's line 66 under the face's top, on the board's centre line
    const drawer = door.anchor().drawer;
    if (drawer === null) throw new Error("no drawer");
    expect(empty.style.transform).toBe(
      `translate(${drawer.x + drawer.w / 2}px, ${drawer.header.y + drawer.header.h + 66 - 8}px) translateX(-50%)`,
    );
    // the last stop of Tab: after the board
    expect((board().compareDocumentPosition(offer) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(
      true,
    );
    // the words go: so do the sentence and the offer
    typeInField("");
    expect(host.querySelector(".vf-pegboard-empty")).toBeNull();
  });

  it("hands the board the rects its words stand on, fixed to the drawer — and none once they go", () => {
    inks();
    openBoard();
    typeInField("synth");
    const drawer = door.anchor().drawer;
    if (drawer === null) throw new Error("no drawer");
    expect(port.cleared.at(-1)).toEqual(emptyClearRects(drawer, 300, 210));
    // a slide's frames move no rect: nothing more is handed
    const handed = port.cleared.length;
    door.publish({ p: 0.9 });
    door.publish({ p: 1 });
    expect(port.cleared).toHaveLength(handed);
    // a narrower board moves them
    drawerWidth = 900;
    door.publish();
    const narrow = door.anchor().drawer;
    if (narrow === null) throw new Error("no drawer");
    expect(port.cleared.at(-1)).toEqual(emptyClearRects(narrow, 300, 210));
    typeInField("synthe");
    typeInField("no");
    expect(port.cleared.at(-1)).toBeNull();
  });

  it("opens Plugins on Discover searching the words — the offer, and ⏎ in the field", () => {
    openBoard();
    typeInField("synth");
    act(() => q<HTMLButtonElement>(".vf-pegboard-offer").click());
    expect(mores).toEqual([{ words: "synth" }]);
    expect(surfaceNow).toBe("plugins");
    expect(trayOpen(ce.world)).toBe(false);
    // folded, the search ended: the board hands no rect any more
    expect(port.cleared.at(-1) ?? null).toBeNull();
    openBoard();
    typeInField("synth");
    key("Enter", field());
    expect(mores).toEqual([{ words: "synth" }, { words: "synth" }]);
  });
});

describe("the name chip (BD-5; BD-D4 (d))", () => {
  const chip = (): HTMLElement => q(".vf-pegboard-chip");
  const shown = (): boolean => chip().dataset.shown === "true";
  const raise = (): void => {
    act(() => {
      requestBoardFocus();
      door.toggle();
    });
    door.publish({ p: 1 });
    door.publish();
  };
  const moveTo = (x: number, y: number): void => {
    act(() => {
      window.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y }));
    });
  };
  /** The name the board carves under the specimen the lay hangs at `index` (its packs' order). */
  const hungName = (index: number): string | undefined =>
    ce.catalog.widget(trayHung(ce.world)[index] ?? "")?.tray?.label;
  afterEach(() => setBoardPortForTest(null));

  it("says the focused object's name under the keyboard's ring, its top centred 10 under the object's fit", () => {
    raise();
    const fit = door.anchor().focused?.rect;
    if (fit === null || fit === undefined) throw new Error("nothing focused");
    expect(chip().textContent).toBe(hungName(0));
    expect(shown()).toBe(true);
    expect(chip().style.transform).toBe(
      `translate(${(fit.x0 + fit.x1) / 2}px, ${fit.y1 + 10}px) translateX(-50%)`,
    );
    // the walk moves it with the ring, its name with it
    key("ArrowRight");
    door.publish();
    expect(chip().textContent).toBe(hungName(1));
    expect(chip().getAttribute("aria-hidden")).toBe("true");
  });

  it("stands none while the board slides, while an object is in hand or under a cover, nor once the pointer takes the ring", () => {
    raise();
    expect(shown()).toBe(true);
    door.publish({ p: 0.9 });
    expect(shown()).toBe(false);
    door.publish({ p: 1 });
    expect(shown()).toBe(true);
    const anchor = door.anchor.bind(door);
    door.anchor = () => ({ ...anchor(), held: true });
    door.publish();
    expect(shown()).toBe(false);
    door.anchor = anchor;
    door.publish();
    expect(shown()).toBe(true);
    act(() => setCoveredNow(true));
    expect(shown()).toBe(false);
    act(() => setCoveredNow(false));
    expect(shown()).toBe(true);
    // the pointer takes the ring away; on today's ICE no specimen is under it
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(shown()).toBe(false);
  });

  it("says the name of the specimen under the pointer (the board's hovered, I64), 4 right of it and 24 under — from the window's own pointer", () => {
    const port = fixturePort();
    setBoardPortForTest(() => port);
    openBoard();
    // the pointer over the face, the board drawing the whiteboard under it
    port.hover = { id: "desk.board", rect: { x0: 260, y0: 560, x1: 380, y1: 660 } };
    moveTo(300, 600);
    expect(chip().textContent).toBe("Whiteboard");
    expect(shown()).toBe(true);
    expect(chip().style.transform).toBe("translate(304px, 624px) translateX(-50%)");
    moveTo(310, 640);
    expect(chip().style.transform).toBe("translate(314px, 664px) translateX(-50%)");
    // the board's next frame: no specimen under it
    port.hover = null;
    door.publish();
    expect(shown()).toBe(false);
    // off the window, the pointer is nowhere
    port.hover = { id: "desk.board", rect: null };
    moveTo(300, 600);
    expect(shown()).toBe(true);
    act(() => {
      document.documentElement.dispatchEvent(new Event("pointerleave"));
    });
    expect(shown()).toBe(false);
  });

  it("follows the keyboard's ring before the pointer's specimen", () => {
    const port = fixturePort();
    setBoardPortForTest(() => port);
    raise();
    port.hover = { id: "desk.board", rect: null };
    moveTo(300, 600);
    expect(hungName(0)).not.toBe("Whiteboard");
    expect(chip().textContent).toBe(hungName(0));
  });
});

describe("a set shown after an install (MK-4d; MK-D8's fallback B, MK-E14)", () => {
  /** The board's first pack and its last, in the board's order (`boardPacks`), each with an object of it: its types,
   * sorted as the board's held set reads them back (`tray.only`). */
  const ends = () => {
    const packs = packsNow();
    const first = packs[0];
    const last = packs[packs.length - 1];
    const one = (pack: typeof first) => {
      const type = pack?.types[0];
      if (pack === undefined || type === undefined) throw new Error("a pack that hangs nothing");
      return { pack: pack.id, word: pack.word, held: [...pack.types].sort(), type };
    };
    if (first?.id === last?.id) throw new Error("one pack");
    return { first: one(first), last: one(last) };
  };
  /** The frames and microtasks a showing takes to land: the board out, its pack chosen and held, its object focused. */
  const land = async (): Promise<void> => {
    door.publish({ p: 1 });
    await act(async () => {
      await Promise.resolve();
    });
    door.publish();
    await act(async () => {
      await Promise.resolve();
    });
    door.publish();
    await act(async () => {
      await Promise.resolve();
    });
    door.publish();
  };
  const pressed = (): string | null =>
    host.querySelector('.vf-pegboard-track > button[aria-pressed="true"]')?.textContent ?? null;

  it("raises the board over the popup on the set's first pack in the board's order — chosen, held alone — its first object there focused, the board holding the keyboard", async () => {
    const { first, last } = ends();
    act(() => setSurfaceNow("plugins"));
    // the set's own order names the last pack's object first: the board's order chooses the pack
    act(() => showOnBoard([last.type, first.type]));
    expect(surfaceNow).toBe("objects");
    expect(trayOpen(ce.world)).toBe(true);
    await land();
    expect(trayOnly(ce.world)).toEqual(first.held);
    expect(pressed()).toBe(first.word);
    expect(trayFocus(ce.world)).toBe(first.type);
    expect(document.activeElement).toBe(board());
    expect(focusedType()).toBe(first.type);
    expect(ringRect()).not.toBeNull();
    expect(boardReveal()).toBeNull();
    // ⏎ lays it, as the board's own keys do
    const before = deskCensus(ce)[first.type] ?? 0;
    key("Enter");
    act(() => step());
    expect(deskCensus(ce)[first.type]).toBe(before + 1);
  });

  it("goes to Canvas first over a covered view (MK-E14), and raises the board once the frame is there", async () => {
    const asked: string[] = [];
    setHost({
      view: {
        set: (view: string) => {
          asked.push(view);
          return Promise.resolve({ view });
        },
        onState: () => () => undefined,
      },
    } as unknown as FieldHost);
    const { last } = ends();
    act(() => {
      setCoveredNow(true);
      setSurfaceNow("plugins");
    });
    act(() => showOnBoard([last.type]));
    expect(asked).toEqual(["canvas"]);
    expect(trayOpen(ce.world)).toBe(false);
    expect(surfaceNow).toBe("plugins");
    // the frame is on Canvas: the board rises there, on the set
    act(() => setCoveredNow(false));
    expect(surfaceNow).toBe("objects");
    await land();
    expect(trayOnly(ce.world)).toEqual(last.held);
    expect(trayFocus(ce.world)).toBe(last.type);
    expect(asked).toEqual(["canvas"]);
  });

  it("raises nothing on a later visit to Canvas once the popup folded over a cover that never moved", () => {
    setHost({
      view: { set: () => Promise.resolve(), onState: () => () => undefined },
    } as unknown as FieldHost);
    const { last } = ends();
    act(() => {
      setCoveredNow(true);
      setSurfaceNow("plugins");
    });
    act(() => showOnBoard([last.type]));
    act(() => setSurfaceNow(null));
    expect(boardReveal()).toBeNull();
    act(() => setCoveredNow(false));
    expect(trayOpen(ce.world)).toBe(false);
    expect(surfaceNow).toBeNull();
  });

  /** A host whose view door records each view asked of it: Canvas is the only one a showing may ask. */
  const recordingHost = (): string[] => {
    const asked: string[] = [];
    setHost({
      view: {
        set: (view: string) => {
          asked.push(view);
          return Promise.resolve({ view });
        },
        onState: () => () => undefined,
      },
    } as unknown as FieldHost);
    return asked;
  };

  it("goes, asking for no Canvas, when a view covers the desk while the board rises — before its first frame", async () => {
    const asked = recordingHost();
    const { last } = ends();
    act(() => setSurfaceNow("plugins"));
    act(() => showOnBoard([last.type]));
    expect(surfaceNow).toBe("objects");
    // ⌘2 before the desk drew a frame of the rise: the person's own move, never taken back to Canvas
    act(() => setCoveredNow(true));
    expect(asked).toEqual([]);
    expect(boardReveal()).toBeNull();
    // the lay it had asked for finds no showing: the set's pack is never chosen
    await land();
    expect(trayOnly(ce.world)).toBeNull();
    expect(asked).toEqual([]);
  });

  it("goes, asking for no Canvas, when a view covers the desk while the board waits for an install's remount", async () => {
    const asked = recordingHost();
    const pane = "vibefield.browser-pane";
    act(() => root.unmount());
    unpublish();
    ce.dispose();
    await mountDesk(new Set([pane]));
    root = createRoot(host);
    act(() => root.render(createElement(Harness)));
    act(() => setSurfaceNow("plugins"));
    act(() => showOnBoard([pane]));
    await land();
    // out, and waiting: the desk draws no pane yet
    expect(trayOpen(ce.world)).toBe(true);
    expect(boardReveal()).not.toBeNull();
    // ⌘3: the person went to another view
    act(() => setCoveredNow(true));
    expect(asked).toEqual([]);
    expect(boardReveal()).toBeNull();
    // the install's remount then raises nothing, and asks for nothing
    const old = ce;
    await act(async () => {
      await mountDesk(new Set(), 1);
    });
    old.dispose();
    expect(trayOpen(ce.world)).toBe(false);
    expect(asked).toEqual([]);
  });

  it("is dropped when the board folds before it lands, and asks nothing while an object is in hand (R14)", () => {
    const { last } = ends();
    act(() => setSurfaceNow("plugins"));
    act(() => showOnBoard([last.type]));
    door.publish({ p: 1 });
    key("Escape", document.body);
    door.publish();
    expect(boardReveal()).toBeNull();
    expect(surfaceNow).toBeNull();
    // in hand the desk refuses the board: nothing rises, and nothing waits to
    const anchor = door.anchor.bind(door);
    door.anchor = () => ({ ...anchor(), held: true });
    door.refuse = true;
    act(() => setSurfaceNow("plugins"));
    act(() => showOnBoard([last.type]));
    expect(boardReveal()).toBeNull();
    expect(trayOpen(ce.world)).toBe(false);
    expect(surfaceNow).toBe("plugins");
  });

  it("goes when the person chooses on the board before it lands — a filter, or a key", async () => {
    const { first, last } = ends();
    act(() => setSurfaceNow("plugins"));
    act(() => showOnBoard([last.type]));
    door.publish({ p: 1 });
    const filter = q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${first.pack}"]`);
    act(() => filter.click());
    expect(boardReveal()).toBeNull();
    // the lay it had asked for finds no showing: the person's pack stands
    await act(async () => {
      await Promise.resolve();
    });
    door.publish();
    expect(trayOnly(ce.world)).toEqual(first.held);
    expect(pressed()).toBe(first.word);
    // a key on the board, the same
    act(() => showOnBoard([last.type]));
    act(() => board().focus());
    key("ArrowRight");
    expect(boardReveal()).toBeNull();
  });

  it("waits while the desk draws none of the set, and raises the board again on the desk an install's remount brings", async () => {
    const pane = "vibefield.browser-pane";
    act(() => root.unmount());
    unpublish();
    ce.dispose();
    await mountDesk(new Set([pane]));
    root = createRoot(host);
    act(() => root.render(createElement(Harness)));
    act(() => setSurfaceNow("plugins"));
    act(() => showOnBoard([pane]));
    // raised at once, the popup folding as it rises; the desk draws no pane, so nothing is laid or focused for it
    expect(surfaceNow).toBe("objects");
    await land();
    expect(trayFocus(ce.world)).toBe("");
    expect(boardReveal()).not.toBeNull();
    // the install's remount: a new desk that draws the pane. The board on it is shut, so Objects folds, and the
    // showing raises the board again there
    const old = ce;
    await act(async () => {
      await mountDesk(new Set(), 1);
    });
    old.dispose();
    expect(surfaceNow).toBe("objects");
    expect(trayOpen(ce.world)).toBe(true);
    await land();
    expect(trayOnly(ce.world)).toEqual([pane]);
    expect(pressed()).toBe("Browser");
    expect(trayFocus(ce.world)).toBe(pane);
    expect(boardReveal()).toBeNull();
  });
});

describe("the board's names, for the popup (MK-4d's names; MK-O10 pick A; packs since MK-S1)", () => {
  it("names each pack the board offers by its filter's word, in its order, and renders only when they change", async () => {
    const seen: (ReadonlyMap<string, string> | null)[] = [];
    function Names(): null {
      seen.push(useBoardNames());
      return null;
    }
    const said = (): [string, string][] => [...(seen.at(-1) ?? [])];
    const probe = createRoot(document.createElement("div"));
    act(() => probe.render(createElement(Names)));
    try {
      expect(said()).toEqual([
        [ESSENTIAL_PACK, "Essential"],
        [PANE, "Browser"],
      ]);
      // the board out, its slide frame by frame, a pack chosen: the same names, no render
      const renders = seen.length;
      openBoard();
      door.publish({ p: 0.5 });
      door.publish({ p: 1 });
      act(() => q<HTMLButtonElement>(`.vf-pegboard-track > button[data-id="${PANE}"]`).click());
      door.publish();
      expect(seen.length).toBe(renders);
      // a pack switched off the pegboard whole: no name for it
      act(() => setPluginRegistrySnapshot(packSnapshot(PACKS, { offPegboard: [PANE] })));
      expect(said()).toEqual([[ESSENTIAL_PACK, "Essential"]]);
      // the desk gone: no names; the next desk mounted: its board's
      act(() => unpublish());
      expect(seen.at(-1)).toBeNull();
      act(() => setPluginRegistrySnapshot(packSnapshot(PACKS)));
      const old = ce;
      await act(async () => {
        await mountDesk(new Set(), 1);
      });
      old.dispose();
      expect(said()).toEqual([
        [ESSENTIAL_PACK, "Essential"],
        [PANE, "Browser"],
      ]);
    } finally {
      act(() => probe.unmount());
    }
  });
});
