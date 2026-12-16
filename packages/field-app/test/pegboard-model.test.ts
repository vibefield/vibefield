/**
 * DK-13 — THE PEGBOARD'S MODEL (field/desk/pegboard/pegboard-model.ts; DESIGN.md §8 "The pegboard — Objects, behind the
 * line"; R14, R19, P3c): what the filters offer (All, then the packs of what hangs — MK-S1, 2026-12-16: by their
 * records' names, in the packs' order, none of a plugin off or switched off the pegboard — no counts), what the board
 * holds (`boardHold`: a search's matches, else the chosen pack's objects, else All), where the
 * board's header band stands (BD-2: the board's clear header, its ends 28 in from the board's, fading over the slide's
 * last 40 %), and where the specimens hang (reading order; the row above and below for ↑ ↓). Since DK-17b (ICE I37) the
 * walk ← →, the focus itself and the scroll that shows it are ICE's (`tray.focus`), tested in ICE's tray-focus suite.
 * MK-4d: where a set shown after an install lands and what a showing does next (MK-D8's fallback B, MK-E14). BD-4: where
 * an empty search's words stand, and the rects the board keeps clear of holes under them. BD-5: where the name chip
 * stands.
 */
import { specimenFit } from "@vibecook/ice/kernel";
import { ESSENTIAL_PACK, type PluginRegistrySnapshot } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { packGroup } from "../src/field/desk/pack-groups";
import {
  type BoardSpecimen,
  bandOpacity,
  boardHold,
  boardPacks,
  boardSpecimens,
  chipUnderFit,
  chipUnderPointer,
  emptyClearRects,
  filterOptions,
  type LaidSpecimen,
  offBoard,
  PEGBOARD,
  packTitle,
  packTitlesOf,
  placeBand,
  placeEmpty,
  type RevealFacts,
  revealPlan,
  revealStep,
  rowStep,
} from "../src/field/desk/pegboard/pegboard-model";

/** Two packs as the host writes their objects' entries (MK-S1): the Browser, and a maker's clocks. */
const BROWSER = packGroup({ id: "vibefield.browser-pane", title: "Browser" });
const CLOCKS = packGroup({ id: "acme.clockwork", title: "Clockwork pack" });
/** The window's records: each pack's name. */
const TITLES = new Map([
  [ESSENTIAL_PACK, "Essential pack"],
  ["vibefield.browser-pane", "Browser"],
  ["acme.clockwork", "Clockwork pack"],
]);
/** What a board hangs, in the lay's order: the engine's own in the engine's words, then the packs the host wrote. */
const HUNG = [
  { type: "desk.note", category: "paper" },
  { type: "desk.minimat", category: "surfaces" },
  { type: "desk.board", category: "surfaces" },
  { type: "vibefield.browser-pane", category: BROWSER },
  { type: "acme.clock", category: CLOCKS },
];
const PACKS = boardPacks(HUNG, new Set(), TITLES);

describe("the filters (R19, P3c; MK-S1: the filters are your packs)", () => {
  it("are the packs of what the board hangs — the engine's own the Essential pack's — in the packs' order, by their records' names", () => {
    expect(PACKS).toEqual([
      {
        id: ESSENTIAL_PACK,
        title: "Essential pack",
        word: "Essential",
        types: ["desk.note", "desk.minimat", "desk.board"],
      },
      {
        id: "vibefield.browser-pane",
        title: "Browser",
        word: "Browser",
        types: ["vibefield.browser-pane"],
      },
      { id: "acme.clockwork", title: "Clockwork pack", word: "Clockwork", types: ["acme.clock"] },
    ]);
    // the packs' order, whatever order the hung types come in
    expect(boardPacks([...HUNG].reverse(), new Set(), TITLES).map((p) => p.id)).toEqual([
      ESSENTIAL_PACK,
      "vibefield.browser-pane",
      "acme.clockwork",
    ]);
  });

  it("puts All first, then each pack by its word — no counts", () => {
    expect(filterOptions(PACKS)).toEqual([
      { id: "", label: "All" },
      { id: ESSENTIAL_PACK, label: "Essential" },
      { id: "vibefield.browser-pane", label: "Browser" },
      { id: "acme.clockwork", label: "Clockwork" },
    ]);
    expect(filterOptions([])).toEqual([{ id: "", label: "All" }]);
  });

  it("does not offer a pack whose every object hangs nowhere — its plugin off, or each switched off the pegboard", () => {
    // the clock's plugin off (the mount's off set), the Browser switched off the pegboard (MK-D9), one note too
    const off = offBoard(new Set(["acme.clock"]), ["vibefield.browser-pane", "desk.note"]);
    expect([...off].sort()).toEqual(["acme.clock", "desk.note", "vibefield.browser-pane"]);
    expect(boardPacks(HUNG, off, TITLES)).toEqual([
      {
        id: ESSENTIAL_PACK,
        title: "Essential pack",
        word: "Essential",
        types: ["desk.minimat", "desk.board"],
      },
    ]);
    // nothing switched off: the mount's own set, as it was
    const mounted = new Set(["acme.clock"]);
    expect(offBoard(mounted, undefined)).toBe(mounted);
    expect(offBoard(mounted, [])).toBe(mounted);
  });

  it("names the Essential pack “Essential” with no record to read, and offers no pack no record names yet, nor a type that names none", () => {
    const hung = [...HUNG, { type: "acme.stand-in", category: "portals" }];
    expect(filterOptions(boardPacks(hung, new Set(), new Map()))).toEqual([
      { id: "", label: "All" },
      { id: ESSENTIAL_PACK, label: "Essential" },
    ]);
    expect(boardPacks(hung, new Set(), TITLES).flatMap((p) => p.types)).not.toContain(
      "acme.stand-in",
    );
    expect(packTitle(ESSENTIAL_PACK, new Map())).toBe("Essential");
    expect(packTitle("acme.clockwork", new Map())).toBeUndefined();
    expect(packTitle("acme.clockwork", TITLES)).toBe("Clockwork pack");
  });

  it("reads each pack's name off the window's records, by its id — none with no snapshot", () => {
    const snapshot = {
      generation: 1,
      problems: [],
      plugins: [
        { id: ESSENTIAL_PACK, title: "Essential pack" },
        { id: "vibefield.simulator", title: "iOS Simulator" },
      ],
    } as unknown as PluginRegistrySnapshot;
    expect([...packTitlesOf(snapshot)]).toEqual([
      [ESSENTIAL_PACK, "Essential pack"],
      ["vibefield.simulator", "iOS Simulator"],
    ]);
    expect(packTitlesOf(null).size).toBe(0);
  });

  it("fades the header band in over the slide's last 40 %, eased", () => {
    expect(bandOpacity(0)).toBe(0);
    expect(bandOpacity(0.6)).toBe(0);
    expect(bandOpacity(0.8)).toBeCloseTo(0.5, 6);
    expect(bandOpacity(0.7)).toBeCloseTo(0.15625, 6);
    expect(bandOpacity(1)).toBe(1);
    expect(bandOpacity(1.2)).toBe(1);
  });
});

describe("what the board holds (MK-S1: one `tray.only`)", () => {
  const browser = PACKS[1];
  it("holds a search's matches whatever pack is chosen — an empty list too, which holds the face empty", () => {
    expect(boardHold(["desk.note"], browser)).toEqual(["desk.note"]);
    expect(boardHold([], browser)).toEqual([]);
    expect(boardHold(["desk.note"], undefined)).toEqual(["desk.note"]);
  });

  it("holds the chosen pack's objects with no search, and nothing on All — every object", () => {
    expect(boardHold(null, browser)).toEqual(["vibefield.browser-pane"]);
    expect(boardHold(null, PACKS[0])).toEqual(["desk.note", "desk.minimat", "desk.board"]);
    expect(boardHold(null, undefined)).toBeNull();
  });
});

describe("the header band (BD-2; BD-D3 (a), BD-D5, BD-D6)", () => {
  it("is the board's clear header, its ends 28 in from the board's: edge to edge, the window's", () => {
    expect(PEGBOARD.end).toBe(28);
    // the board edge to edge in a 1180 window (ICE I64's bleed): the band from 28 to 1152, its middle the window's
    const bleed = { x: 0, y: 437, w: 1180, p: 1, header: { y: 437, h: 48 } };
    expect(placeBand(bleed)).toEqual({ x: 28, y: 437, w: 1124, h: 48, opacity: 1 });
    // a drawer not laid edge to edge (ICE's lay without `bleed`: 1120 wide, an arris of 1.5): the same rule on its board
    const drawer = { x: 30, y: 437, w: 1120, p: 1, header: { y: 438.5, h: 48 } };
    const band = placeBand(drawer);
    expect(band).toEqual({ x: 58, y: 438.5, w: 1064, h: 48, opacity: 1 });
    expect((band?.x ?? 0) + (band?.w ?? 0) / 2).toBe(drawer.x + drawer.w / 2);
  });

  it("follows the drawer every frame of its slide — its y with it, its opacity with the slide — and is nothing with no drawer", () => {
    const mid = placeBand({ x: 0, y: 600, w: 1180, p: 0.8, header: { y: 600, h: 48 } });
    expect(mid?.y).toBe(600);
    expect(mid?.opacity).toBeCloseTo(0.5, 6);
    expect(placeBand(null)).toBeNull();
    // a board narrower than its two ends: no band to lay out, never a negative one
    expect(placeBand({ x: 0, y: 0, w: 40, p: 1, header: { y: 0, h: 48 } })?.w).toBe(0);
  });
});

const laid = (
  type: string,
  x: number,
  y: number,
  w = 120,
  h = 160,
  natural = { w: 220, h: 280 },
): LaidSpecimen => ({ type, label: type, hang: { x, y, w, h }, natural });

describe("the specimens where the board draws them (R14)", () => {
  it("is the kernel's fit in each hang, offset by the drawer as drawn and its scroll, in the lay's order", () => {
    // the specimens in their sibling order; the lay's: a b on its first line, c on its second
    const specimens = boardSpecimens(
      [laid("b", 200, 80), laid("c", 40, 280), laid("a", 40, 80)],
      ["a", "b", "c"],
      { x: 30, y: 437 },
      20,
    );
    expect(specimens.map((s) => s.type)).toEqual(["a", "b", "c"]);
    expect(specimens.map((s) => s.row)).toEqual([0, 0, 1]);
    const fit = specimenFit({ x: 40, y: 80, w: 120, h: 160 }, { w: 220, h: 280 });
    expect(specimens[0]?.rect).toEqual({
      x0: 30 + fit.x,
      y0: 437 + fit.y - 20,
      x1: 30 + fit.x + fit.w,
      y1: 437 + fit.y + fit.h - 20,
    });
  });

  it("leaves out a type the lay does not name", () => {
    expect(
      boardSpecimens([laid("a", 40, 80), laid("b", 200, 80)], ["b"], { x: 0, y: 0 }, 0),
    ).toHaveLength(1);
  });
});

const spec = (type: string, row: number, x0: number, w = 80): BoardSpecimen => ({
  type,
  label: type,
  row,
  rect: { x0, y0: row, x1: x0 + w, y1: row + 100 },
});

describe("↑ ↓ — the row above or below (R14; ← → are ICE's walk in the lay's order)", () => {
  // two rows: a b c over d e
  const board = [
    spec("a", 80, 40),
    spec("b", 80, 200),
    spec("c", 80, 360),
    spec("d", 280, 40, 240),
    spec("e", 280, 330),
  ];

  it("moves to the nearest by its centre in the row above or below, staying at an edge row", () => {
    // b's centre 240: d's centre 160 (|80|), e's 370 (|130|) → d
    expect(rowStep(board, 1, "ArrowDown")).toBe(3);
    // c's centre 400: e's 370 → e
    expect(rowStep(board, 2, "ArrowDown")).toBe(4);
    // e's centre 370: a 80, b 240, c 400 → c
    expect(rowStep(board, 4, "ArrowUp")).toBe(2);
    expect(rowStep(board, 0, "ArrowUp")).toBe(0);
    expect(rowStep(board, 3, "ArrowDown")).toBe(3);
  });

  it("says nothing with nothing focused, nor on an empty board — the controller then asks ICE for the first", () => {
    expect(rowStep(board, -1, "ArrowDown")).toBeNull();
    expect(rowStep([], -1, "ArrowUp")).toBeNull();
  });
});

describe("an empty search's words (BD-4; BD-D9 (a))", () => {
  /** Edge to edge in a 1180 window, its header from its top. */
  const BLEED = { x: 0, y: 437, w: 1180, p: 1, header: { y: 437, h: 48 } };

  it("stand on the board's centre line, the sentence's line 66 under the face's top, sliding with the drawer", () => {
    expect(placeEmpty(BLEED)).toEqual({ x: 590, y: 437 + 48 + 66, opacity: 1 });
    // today's drawer, an arris above its header: the face's top is the header's foot
    const drawer = { x: 30, y: 437, w: 1120, p: 0.8, header: { y: 438.5, h: 48 } };
    const place = placeEmpty(drawer);
    expect(place?.x).toBe(590);
    expect(place?.y).toBe(438.5 + 48 + 66);
    expect(place?.opacity).toBeCloseTo(bandOpacity(0.8), 6);
    expect(placeEmpty(null)).toBeNull();
  });

  it("hand the board what they stand on as inked, from the drawer's top-left: the sentence 16 tall, the offer's contents 18, 34 under it", () => {
    expect(emptyClearRects(BLEED, 300, 210)).toEqual([
      { x0: 440, y0: 106, x1: 740, y1: 122 },
      { x0: 485, y0: 139, x1: 695, y1: 157 },
    ]);
    // fixed to the drawer: a slide moves none of them, a header under an arris moves both
    expect(emptyClearRects({ ...BLEED, y: 600, header: { y: 600, h: 48 } }, 300, 210)).toEqual(
      emptyClearRects(BLEED, 300, 210),
    );
    expect(
      emptyClearRects({ x: 30, y: 437, w: 1120, p: 1, header: { y: 438.5, h: 48 } }, 300, 0),
    ).toEqual([{ x0: 410, y0: 107.5, x1: 710, y1: 123.5 }]);
    // nothing measured: no rect
    expect(emptyClearRects(BLEED, 0, 0)).toEqual([]);
  });
});

describe("the name chip (BD-5; BD-D4 (d))", () => {
  it("stands its top edge centred 10 under the focused object's fit, or 4 right of the pointer and 24 under it", () => {
    expect(chipUnderFit({ x0: 100, y0: 500, x1: 220, y1: 580 })).toEqual({ x: 160, y: 590 });
    expect(chipUnderPointer({ x: 300, y: 600 })).toEqual({ x: 304, y: 624 });
    expect([PEGBOARD.chipUnder, PEGBOARD.chipRight, PEGBOARD.chipBelow]).toEqual([10, 4, 24]);
  });
});

describe("a set shown after an install (MK-4d; MK-D8's fallback B)", () => {
  it("chooses the set's first pack in the board's order, and there focuses the set's first object", () => {
    // the set names the Browser first, the whiteboard second: the board's order puts the Essential pack first
    expect(revealPlan(["vibefield.browser-pane", "desk.board"], PACKS, HUNG, new Set())).toEqual({
      pack: ESSENTIAL_PACK,
      type: "desk.board",
    });
    // within a pack, the set's own order
    expect(revealPlan(["desk.minimat", "desk.note"], PACKS, HUNG, new Set())).toEqual({
      pack: ESSENTIAL_PACK,
      type: "desk.minimat",
    });
    expect(revealPlan(["acme.clock"], PACKS, HUNG, new Set())).toEqual({
      pack: "acme.clockwork",
      type: "acme.clock",
    });
  });

  it("leaves out what the board hangs nowhere, and waits while none of the set hangs", () => {
    const off = offBoard(new Set(["desk.note"]), ["desk.board", "desk.minimat"]);
    const packs = boardPacks(HUNG, off, TITLES);
    expect(
      revealPlan(["desk.note", "desk.board", "vibefield.browser-pane"], packs, HUNG, off),
    ).toEqual({ pack: "vibefield.browser-pane", type: "vibefield.browser-pane" });
    expect(revealPlan(["desk.note", "desk.board"], packs, HUNG, off)).toBeNull();
    // a kind a remount is still to bring
    expect(revealPlan(["acme.kanban.board"], PACKS, HUNG, new Set())).toBeNull();
    expect(revealPlan([], PACKS, HUNG, new Set())).toBeNull();
  });

  it("shows under All a set whose pack the board does not offer — no name yet, or none — its first that hangs focused", () => {
    const hung = [...HUNG, { type: "acme.loose", category: "" }];
    expect(revealPlan(["acme.gone", "acme.loose"], PACKS, hung, new Set())).toEqual({
      pack: "",
      type: "acme.loose",
    });
    // no record names the clocks' pack: no filter offers it, so its object shows under All
    const unnamed = boardPacks(HUNG, new Set(), new Map([[ESSENTIAL_PACK, "Essential pack"]]));
    expect(revealPlan(["acme.clock"], unnamed, HUNG, new Set())).toEqual({
      pack: "",
      type: "acme.clock",
    });
  });
});

describe("what a showing does next (MK-4d; MK-E14)", () => {
  const asked: RevealFacts = {
    covered: false,
    askedCanvas: false,
    onCanvas: false,
    surface: "plugins",
    open: false,
    held: false,
    desk: "1.0",
    shownOn: null,
  };

  it("asks for Canvas first over a covered view and waits there — dropped if the popup folds while the view stays covered", () => {
    expect(revealStep({ ...asked, covered: true })).toBe("canvas");
    expect(revealStep({ ...asked, covered: true, askedCanvas: true })).toBe("wait");
    expect(revealStep({ ...asked, covered: true, askedCanvas: true, surface: null })).toBe("drop");
  });

  it("is dropped by a cover that comes once it stood on Canvas — the person's own move, Canvas never asked back", () => {
    // ⌘2 while the board rises, or while it waits for an install's remount
    expect(revealStep({ ...asked, covered: true, onCanvas: true })).toBe("drop");
    expect(
      revealStep({ ...asked, covered: true, onCanvas: true, surface: "objects", shownOn: "1.0" }),
    ).toBe("drop");
    // after a Canvas it asked for, the same
    expect(revealStep({ ...asked, covered: true, askedCanvas: true, onCanvas: true })).toBe("drop");
  });

  it("raises the board on Canvas over the popup, unless an object is in hand, and lays it once it is out", () => {
    expect(revealStep(asked)).toBe("raise");
    // Canvas reached: the popup folded with the change of view
    expect(revealStep({ ...asked, askedCanvas: true, surface: null })).toBe("raise");
    expect(revealStep({ ...asked, held: true })).toBe("drop");
    expect(revealStep({ ...asked, surface: "objects", open: true })).toBe("out");
  });

  it("is dropped when the board folds on the desk it was out on, and raised again on the desk a remount brings", () => {
    expect(revealStep({ ...asked, surface: null, shownOn: "1.0" })).toBe("drop");
    expect(revealStep({ ...asked, surface: "palette", shownOn: "1.0" })).toBe("drop");
    expect(revealStep({ ...asked, surface: null, shownOn: "1.0", desk: "1.1" })).toBe("raise");
    // …unless the person opened another surface meanwhile
    expect(revealStep({ ...asked, surface: "palette", shownOn: "1.0", desk: "1.1" })).toBe("drop");
  });
});
