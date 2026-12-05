import { type ReactElement, useLayoutEffect, useRef, useState } from "react";
import { PegboardView } from "../field/desk/pegboard/PegboardView";
import {
  type DrawnDrawer,
  filterOptions,
  placeBand,
  type ScreenRect,
} from "../field/desk/pegboard/pegboard-model";

// THE PEGBOARD'S CHROME IN THE CATALOG (DK-13; DESIGN.md §8 "The pegboard — Objects, behind the line"; UI_SYSTEM's
// catalog fidelity): the shipping view (`PegboardView`) over a fixture TRAY — the drawer where the desk would draw it,
// its clear header band, the categories the lay would offer — placed by the product's own model (`placeBand`,
// `filterOptions`). The board itself is the desk's, drawn on the GPU behind the line; here a plain stand-in in the
// wood's colour (`--vf-board-wood`) shows where it lies, edge to edge (BD-D3 (a)), as the selection bar's plates stand
// an object in for the desk's (DK-11). BD-2 (2026-12-05): the band carved into it — the field at rest, the filters with
// their brass bar, More in Plugins… at its right end.

/** The categories the first board's lay offers: VibeField's comment pad, ICE's six built-ins, the example clock. */
const CATEGORIES = [
  { id: "comments", label: "Comments", count: 1 },
  { id: "paper", label: "Paper", count: 4 },
  { id: "surfaces", label: "Surfaces", count: 2 },
  { id: "things", label: "Things", count: 1 },
] as const;

export const PEGBOARD_STATES = [
  "Out — All",
  "A category chosen — Surfaces",
  "Past the band's room — the far end fading",
  "Rising — 80 % of the slide",
  "A specimen in the keyboard's focus",
] as const;
export type PegboardState = (typeof PEGBOARD_STATES)[number];

/** A plate the default window's band fits in: the field in use, the five filters and More in Plugins… side by side. */
const PLATE = { width: 960, height: 300 } as const;

interface BoardFixture {
  readonly width: number;
  readonly drawer: DrawnDrawer & { readonly h: number };
  readonly category: string;
  /** stand-in specimens on the board (screen rects in the plate) */
  readonly specimens: readonly (ScreenRect & { readonly type: string; readonly label: string })[];
  readonly focused: string | null;
}

/** The drawer out at slide `p` in a plate `width` wide: the board edge to edge, 220 tall, its foot flush with the
 * plate's when out; its header from its top (a board that bleeds has no arris). */
const drawerAt = (p: number, width: number = PLATE.width): BoardFixture["drawer"] => {
  const h = 220;
  const y = PLATE.height - h * p;
  return { x: 0, y, w: width, h, p, header: { y, h: 48 } };
};

const SPECIMENS = (drawer: BoardFixture["drawer"]): BoardFixture["specimens"] => {
  const top = drawer.header.y + drawer.header.h + 34;
  const left = drawer.x + (drawer.w - 520) / 2;
  return [
    {
      type: "vibefield.comment-pad",
      label: "Comment pad",
      x0: left + 34,
      y0: top,
      x1: left + 104,
      y1: top + 90,
    },
    { type: "desk.note", label: "Note", x0: left + 134, y0: top, x1: left + 214, y1: top + 80 },
    {
      type: "desk.photo",
      label: "Print",
      x0: left + 244,
      y0: top + 6,
      x1: left + 354,
      y1: top + 82,
    },
    {
      type: "desk.notebook",
      label: "Notebook",
      x0: left + 384,
      y0: top,
      x1: left + 474,
      y1: top + 110,
    },
  ];
};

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
  "A category chosen — Surfaces": () => {
    const drawer = drawerAt(1);
    return { width: PLATE.width, drawer, category: "surfaces", specimens: [], focused: null };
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
};

/** The board's stand-in and the shipping chrome over it, placed from a fixture drawer. */
export function BoardStandIn({
  drawer,
  category,
  onCategory,
  specimens = [],
  focused = null,
}: {
  drawer: DrawnDrawer & { readonly h: number };
  category: string;
  onCategory: (id: string) => void;
  specimens?: BoardFixture["specimens"];
  focused?: string | null;
}): ReactElement {
  const [query, setQuery] = useState("");
  const ring = specimens.find((s) => s.type === focused) ?? null;
  return (
    <>
      <div
        className="vf-ds-board-standin"
        style={{ left: drawer.x, top: drawer.y, width: drawer.w, height: drawer.h }}
        aria-hidden
      />
      {specimens.map((s) => (
        <div
          key={s.type}
          className="vf-ds-board-specimen"
          style={{ left: s.x0, top: s.y0, width: s.x1 - s.x0, height: s.y1 - s.y0 }}
          aria-hidden
        />
      ))}
      <PegboardView
        open
        options={filterOptions(CATEGORIES)}
        category={category}
        onCategory={onCategory}
        band={placeBand(drawer)}
        query={query}
        fieldInUse={query !== ""}
        onQuery={setQuery}
        onClearQuery={() => setQuery("")}
        specimens={specimens.map((s) => ({ type: s.type, label: s.label }))}
        focused={focused}
        ring={ring}
      />
    </>
  );
}

/** One plate: the pegboard's chrome over a fixture tray. */
export function PegboardPlate({ state }: { state: PegboardState }): ReactElement {
  const fixture = FIXTURES[state]();
  const [category, setCategory] = useState(fixture.category);
  return (
    <div
      className="vf-ds-board-plate"
      data-state={state}
      style={{ width: fixture.width, height: PLATE.height }}
    >
      <BoardStandIn
        drawer={fixture.drawer}
        category={category}
        onCategory={setCategory}
        specimens={fixture.specimens}
        focused={fixture.focused}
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
