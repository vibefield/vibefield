import { ESSENTIAL_PACK } from "@vibefield/contracts";
import { type ReactElement, useLayoutEffect, useMemo, useRef, useState } from "react";
import { packGroup, packOfHung } from "../field/desk/pack-groups";
import { type BoardItem, searchBoard, searchWords } from "../field/desk/pegboard/board-search";
import { PegboardView } from "../field/desk/pegboard/PegboardView";
import {
  boardHold,
  boardPacks,
  chipUnderFit,
  type DrawnDrawer,
  filterOptions,
  packTitle,
  placeBand,
  placeEmpty,
  type ScreenRect,
} from "../field/desk/pegboard/pegboard-model";
import { foundWords, nothingWords } from "../field/desk/pegboard/pegboard-words";

// THE PEGBOARD'S CHROME IN THE CATALOG (DK-13; DESIGN.md §8 "The pegboard — Objects, behind the line"; UI_SYSTEM's
// catalog fidelity): the shipping view (`PegboardView`) over a fixture TRAY — the drawer where the desk would draw it,
// its clear header band, the packs it would offer — placed by the product's own model (`placeBand`, `boardPacks`,
// `filterOptions`). The board itself is the desk's, drawn on the GPU behind the line; here a plain stand-in in the
// wood's colour (`--vf-board-wood`) shows where it lies, edge to edge (BD-D3 (a)), as the selection bar's plates stand
// an object in for the desk's (DK-11). BD-2 (2026-12-05): the band carved into it — the field at rest, the filters with
// their brass bar, More in Plugins… at its right end. BD-6: the search over the fixture's objects by the product's own
// match (`searchBoard`), its matches laid together, the best ringed with its name chip (`chipUnderFit`); an empty
// search's words on the face (`placeEmpty`), the fixture's board standing empty as I64's does; and a plate by night.
// MK-S1 (2026-12-16): the board hangs PACKS — the Essential pack's Note, Mini mat and Whiteboard (the engine's own, their
// entries in the engine's words; its image and comment pad hang on no hook), the Browser and the iOS Simulator, each a
// pack of its own, their entries written as the host writes them (`packGroup`) — named by the fixture's records, as the
// window's are; a pack chosen shows its objects alone.

/** The packs the fixture board hangs, as the window's records name them. */
const PACKS = {
  essential: { id: ESSENTIAL_PACK, title: "Essential pack" },
  browser: { id: "vibefield.browser-pane", title: "Browser" },
  simulator: { id: "vibefield.simulator", title: "iOS Simulator" },
} as const;
const TITLES: ReadonlyMap<string, string> = new Map(
  Object.values(PACKS).map((pack) => [pack.id, pack.title]),
);

export const PEGBOARD_STATES = [
  "Out — All",
  "A pack chosen — Browser",
  "Past the band's room — the far end fading",
  "Rising — 80 % of the slide",
  "A specimen in the keyboard's focus",
  "A word typed — ess",
  "An empty search — synth",
  "By night — Essential chosen",
] as const;
export type PegboardState = (typeof PEGBOARD_STATES)[number];

/** A plate the catalog's column holds whole (840 of a 1200 page's 842): the field in use, the four filters and More in
 * Plugins… side by side in its band. */
const PLATE = { width: 840, height: 300 } as const;

/** A stand-in specimen: where the board would draw it (screen rect in the plate), its name and its entry's category. */
type StandIn = ScreenRect & {
  readonly type: string;
  readonly label: string;
  readonly category: string;
};

interface BoardFixture {
  readonly width: number;
  readonly drawer: DrawnDrawer & { readonly h: number };
  /** the pack chosen ("" All) */
  readonly category: string;
  /** stand-in specimens on the board (screen rects in the plate) */
  readonly specimens: readonly StandIn[];
  readonly focused: string | null;
  /** words in the field as the plate opens */
  readonly query?: string;
  /** drawn by night whatever the page's theme */
  readonly night?: boolean;
}

/** The drawer out at slide `p` in a plate `width` wide: the board edge to edge, 220 tall, its foot flush with the
 * plate's when out; its header from its top (a board that bleeds has no arris). */
const drawerAt = (p: number, width: number = PLATE.width): BoardFixture["drawer"] => {
  const h = 220;
  const y = PLATE.height - h * p;
  return { x: 0, y, w: width, h, p, header: { y, h: 48 } };
};

/** The objects the fixture board hangs: their names, their entries' categories and sizes (about half their hangs), in
 * the lay's order (the engine's words, "paper" and "surfaces", sort between the Essential pack's mark and the rest's). */
const HUNG = [
  { type: "desk.note", label: "Note", category: "paper", w: 60, h: 60, dy: 0 },
  { type: "desk.minimat", label: "Mini mat", category: "surfaces", w: 106, h: 80, dy: 4 },
  { type: "desk.board", label: "Whiteboard", category: "surfaces", w: 120, h: 80, dy: 0 },
  {
    type: "vibefield.browser-pane",
    label: "Browser",
    category: packGroup(PACKS.browser),
    w: 104,
    h: 69,
    dy: 8,
  },
  {
    type: "vibefield.simulator",
    label: "iOS Simulator",
    category: packGroup(PACKS.simulator),
    w: 38,
    h: 78,
    dy: 2,
  },
] as const;

/** Stand-ins for `types` (the lay's order), laid together from the board's left as its lay lays them, 30 apart. */
const layOut = (drawer: BoardFixture["drawer"], types: readonly string[]): StandIn[] => {
  const top = drawer.header.y + drawer.header.h + 34;
  let x = drawer.x + (drawer.w - 520) / 2 + 34;
  return HUNG.filter((h) => types.includes(h.type)).map((h) => {
    const at = x;
    x += h.w + 30;
    return {
      type: h.type,
      label: h.label,
      category: h.category,
      x0: at,
      y0: top + h.dy,
      x1: at + h.w,
      y1: top + h.dy + h.h,
    };
  });
};

const SPECIMENS = (drawer: BoardFixture["drawer"]): StandIn[] =>
  layOut(
    drawer,
    HUNG.map((h) => h.type),
  );

/** The packs the fixture board offers, by the product's own reading of what hangs. */
const BOARD_PACKS = boardPacks(
  HUNG.map((h) => ({ type: h.type, category: h.category })),
  new Set(),
  TITLES,
);

/** What the product's match reads of a stand-in: its name and its pack's, no descriptions; its order the fixture's
 * lay's, so a tie falls as the board hangs them. */
const itemOf = (s: StandIn): BoardItem => ({
  type: s.type,
  hang: { w: s.x1 - s.x0, h: s.y1 - s.y0, pegs: [[0, 0]], accessory: "hook" },
  category: s.category,
  order: HUNG.findIndex((h) => h.type === s.type),
  label: s.label,
  pack: packTitle(packOfHung(s.type, s.category) ?? "", TITLES) ?? "",
  about: [],
});

const FIXTURES: Record<PegboardState, () => BoardFixture> = {
  "Out — All": () => {
    const drawer = drawerAt(1);
    return {
      width: PLATE.width,
      drawer,
      category: "",
      specimens: SPECIMENS(drawer),
      focused: null,
    };
  },
  "A pack chosen — Browser": () => {
    const drawer = drawerAt(1);
    return {
      width: PLATE.width,
      drawer,
      category: PACKS.browser.id,
      specimens: SPECIMENS(drawer),
      focused: null,
    };
  },
  "Past the band's room — the far end fading": () => {
    const drawer = drawerAt(1, 520);
    return { width: 520, drawer, category: "", specimens: [], focused: null };
  },
  "Rising — 80 % of the slide": () => {
    const drawer = drawerAt(0.8);
    return {
      width: PLATE.width,
      drawer,
      category: "",
      specimens: SPECIMENS(drawer),
      focused: null,
    };
  },
  "A specimen in the keyboard's focus": () => {
    const drawer = drawerAt(1);
    return {
      width: PLATE.width,
      drawer,
      category: "",
      specimens: SPECIMENS(drawer),
      focused: "desk.note",
    };
  },
  "A word typed — ess": () => {
    const drawer = drawerAt(1);
    return {
      width: PLATE.width,
      drawer,
      category: "",
      specimens: SPECIMENS(drawer),
      focused: null,
      query: "ess",
    };
  },
  "An empty search — synth": () => {
    const drawer = drawerAt(1);
    return {
      width: PLATE.width,
      drawer,
      category: "",
      specimens: SPECIMENS(drawer),
      focused: null,
      query: "synth",
    };
  },
  "By night — Essential chosen": () => {
    const drawer = drawerAt(1);
    return {
      width: PLATE.width,
      drawer,
      category: ESSENTIAL_PACK,
      specimens: SPECIMENS(drawer),
      focused: null,
      night: true,
    };
  },
};

/**
 * The board's stand-in and the shipping chrome over it, placed from a fixture drawer. What it lays is what the board
 * would hold (`boardHold`): a pack chosen lays its objects alone; words in its field search the fixture's objects by the
 * product's own match: the matches laid together, the best ringed with its name under the ring, no filter chosen; words
 * that find nothing leave the board standing empty, its sentence and offer on the face; a filter pressed ends the
 * search, as the board's own does.
 */
export function BoardStandIn({
  drawer,
  category,
  onCategory,
  specimens = [],
  focused = null,
  initialQuery = "",
}: {
  drawer: DrawnDrawer & { readonly h: number };
  category: string;
  onCategory: (id: string) => void;
  specimens?: readonly StandIn[];
  focused?: string | null;
  initialQuery?: string;
}): ReactElement {
  const [query, setQuery] = useState(initialQuery);
  const [fieldFocused, setFieldFocused] = useState(false);
  const words = searchWords(query);
  const searching = words !== "";
  const matches = useMemo(
    () => (searching ? searchBoard(query, specimens.map(itemOf)) : []),
    [searching, query, specimens],
  );
  const held = boardHold(
    searching ? matches.map((m) => m.type) : null,
    BOARD_PACKS.find((pack) => pack.id === category),
  );
  const shown =
    held === null
      ? specimens
      : layOut(
          drawer,
          held.filter((type) => specimens.some((s) => s.type === type)),
        );
  const best = searching ? (matches[0]?.type ?? null) : focused;
  const ring = shown.find((s) => s.type === best) ?? null;
  const nothing = searching && matches.length === 0;
  return (
    <>
      <div
        className="vf-ds-board-standin"
        style={{ left: drawer.x, top: drawer.y, width: drawer.w, height: drawer.h }}
        aria-hidden
      />
      {shown.map((s) => (
        <div
          key={s.type}
          className="vf-ds-board-specimen"
          style={{ left: s.x0, top: s.y0, width: s.x1 - s.x0, height: s.y1 - s.y0 }}
          aria-hidden
        />
      ))}
      <PegboardView
        open
        options={filterOptions(BOARD_PACKS)}
        category={searching ? null : category}
        onCategory={(id) => {
          setQuery("");
          onCategory(id);
        }}
        band={placeBand(drawer)}
        query={query}
        fieldInUse={fieldFocused || query !== ""}
        onQuery={setQuery}
        onFieldFocus={() => setFieldFocused(true)}
        onFieldBlur={() => setFieldFocused(false)}
        onClearQuery={() => setQuery("")}
        specimens={shown.map((s) => ({ type: s.type, label: s.label }))}
        focused={best}
        ring={ring}
        said={searching ? (nothing ? nothingWords(words) : foundWords(matches.length)) : ""}
        empty={nothing ? words : ""}
        emptyPlace={nothing ? placeEmpty(drawer) : null}
        chip={ring?.label ?? null}
        chipPlace={ring === null ? null : chipUnderFit(ring)}
      />
    </>
  );
}

/** One plate: the pegboard's chrome over a fixture tray — by night where its fixture says, whatever the page's. */
export function PegboardPlate({ state }: { state: PegboardState }): ReactElement {
  const fixture = FIXTURES[state]();
  const [category, setCategory] = useState(fixture.category);
  return (
    <div
      className={fixture.night === true ? "vf-ds-board-plate dark" : "vf-ds-board-plate"}
      data-state={state}
      style={{ width: fixture.width, height: PLATE.height }}
    >
      <BoardStandIn
        drawer={fixture.drawer}
        category={category}
        onCategory={setCategory}
        specimens={fixture.specimens}
        focused={fixture.focused}
        initialQuery={fixture.query ?? ""}
      />
      <span className="vf-ds-board-caption">{state}</span>
    </div>
  );
}

/**
 * The board in a SCENE (the Chrome section's playground, the view frame's stage): risen behind the line while Objects is
 * out — edge to edge over the scene's measured box (BD-D3 (a)); 44 % of its height, 220 … 640; its foot flush with the
 * scene's — with the shipping band carved into it. It is the scenes' stand-in for the desk's own drawer, which only a
 * desk draws.
 */
export function StageBoard({ open }: { open: boolean }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [category, setCategory] = useState("");
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return;
    // a scene with no layout (a test's window) is the playground's nominal 1180 × 640
    const measure = (): void =>
      setSize(el.clientWidth > 0 ? { w: el.clientWidth, h: el.clientHeight } : { w: 1180, h: 640 });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  const drawer =
    size === null || !open || size.w <= 0
      ? null
      : (() => {
          const h = Math.min(640, Math.max(220, Math.round(0.44 * size.h)));
          const y = size.h - h;
          return { x: 0, y, w: size.w, h, p: 1, header: { y, h: 48 } };
        })();
  return (
    <div ref={box} className="vf-ds-stage-board" data-open={open ? "true" : "false"}>
      {drawer === null || size === null ? null : (
        <BoardStandIn drawer={drawer} category={category} onCategory={setCategory} />
      )}
    </div>
  );
}
