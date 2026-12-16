import type { ActChoice } from "@vibecook/ice";
import type { MenuSlot } from "@vibecook/ice/desk";
import { type CardStockName, PLAIN_CARD_STOCK } from "@vibefield/contracts";
import { type ReactElement, useMemo, useState } from "react";
import { type HeldAnchor, type HeldSlot, handCells, handMenu } from "../field/desk/bar/bar-hand";
import {
  barCells,
  type Choosing,
  choiceGroups,
  menuGroups,
  type SelectionFacts,
} from "../field/desk/bar/bar-model";
import { wordsCells } from "../field/desk/bar/bar-words";
import { WORDS_MENU, type WordsPaste, wordsMenuGroups } from "../field/desk/bar/bar-words-more";
import {
  type PlaceAnchor,
  SelectionBarView,
  type WordsRow,
} from "../field/desk/bar/SelectionBarView";
import { deskLook } from "../field/desk/desk-layer";
import type { ObjectWords } from "../field/desk/desk-object-words";

// The selection bar's fixture ADAPTER (DK-11; docs/UI_SYSTEM.md): the shipping bar — `SelectionBarView` — over
// fixture selections, its cells and its small menu's rows read by the PRODUCT's own model (`barCells`, `menuGroups`,
// `choiceGroups`), one plate per state the canon draws (OM-D4 … OM-D9, 2026-12-16): the clock with its dials in a track and its seconds
// hand lit, the note and its pens, two objects with Clean up, taped with its lift in Duplicate's place, a missing face, a name the set
// lacks, the browser pane with its devices in a track, a choice's menu and More up, down, and with Custom size's fields open. What it
// replaces is only what a host supplies: the desk's anchor (a box on the plate where the brackets would be) and the selection's
// facts. The brackets themselves are the desk's GPU marks; the plate draws a stand-in outline so the bar has something to stand over.

const PEN_NAMES = ["felt", "ball", "fountain", "red"] as const;
const titled = (name: string): string => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;

/** The clock's own act glyph (examples/plugins/desk-clock `SECONDS_GLYPH`): data, as a kind declares it. */
const STOPWATCH = "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 13l3-3M10 2h4M12 2v3";

const NOTE: ObjectWords = { type: "desk.note", title: "Note", state: null, label: "Note" };
/** What each fixture kind's card is printed on, as its pack's manifest says: the catalog reads no pack. */
const STOCKS: Readonly<Record<string, CardStockName>> = {
  "desk.note": "note",
  "vibefield.comment-pad": "ivory",
  "vibefield.browser-pane": "low-iron",
  "vibefield.simulator": "cosmic",
};
/** Several objects' card is the mat's, as the product's is (`selectionStock`). */
const stockOf = (count: number, type: string | undefined): CardStockName =>
  count > 1 ? "mat" : (STOCKS[type ?? ""] ?? PLAIN_CARD_STOCK);
const PAD: ObjectWords = {
  type: "vibefield.comment-pad",
  title: "Comment pad",
  state: null,
  label: "Comment pad",
};
const CLOCK: ObjectWords = {
  type: "vibefield.example.desk-clock",
  title: "Clock",
  state: null,
  label: "Clock",
};
const PRINT: ObjectWords = { type: "desk.photo", title: "Print", state: null, label: "Print" };
const CLOCK_OFF: ObjectWords = { ...CLOCK, state: "plugin off", label: "Clock · plugin off" };
const PANE: ObjectWords = {
  type: "vibefield.browser-pane",
  title: "Browser pane",
  state: null,
  label: "Browser pane",
};

/** The pane's profile choices as its kind says them (plugins/browser-pane `profileChoices`): Default and two named
 * profiles by name alone (BP mend 3), the current one marked, New browser profile… asking for a Name, and Browser
 * settings…. */
const profiles = (current: string | undefined): readonly ActChoice[] => [
  ...[
    ["desk", "Default"],
    ["p-work00000000000000", "Work"],
    ["p-home00000000000000", "Home"],
  ].map(([id = "", label = ""]) => ({
    id,
    label,
    group: "profiles",
    ...(id === current ? { current: true } : {}),
  })),
  {
    id: "new-profile",
    label: "New browser profile…",
    group: "new",
    fields: [{ id: "name", label: "Name", kind: "text", value: "", maxLength: 40 }],
    verb: "Create",
  },
  { id: "browser-settings", label: "Browser settings…", group: "new" },
];

/** The pane's device choices as its kind says them (plugins/browser-pane `deviceChoices`), the laptop current. */
const devices = (current: string | undefined): readonly ActChoice[] => [
  ...[
    ["laptop", "Laptop", "1280 × 800"],
    ["desktop", "Desktop", "1440 × 900"],
    ["tablet", "iPad Air 11″", "820 × 1180"],
    ["phone", "iPhone 17 Pro", "402 × 874"],
  ].map(([id = "", label = "", hint = ""]) => ({
    id,
    label,
    hint,
    glyph: id,
    group: "devices",
    ...(id === current ? { current: true } : {}),
  })),
  {
    id: "custom",
    label: "Custom size",
    glyph: "size",
    group: "custom",
    fields: [
      { id: "width", label: "Width", kind: "number", value: 1280, min: 320, max: 8192, step: 1 },
      { id: "height", label: "Height", kind: "number", value: 800, min: 240, max: 8192, step: 1 },
      {
        id: "agent",
        label: "User agent",
        kind: "text",
        value: "",
        maxLength: 512,
        placeholder: "The browser's own",
      },
    ],
  },
];
const paneActs = (
  current: string | undefined,
  profile: string | undefined = "p-work00000000000000",
  muted = false,
): SelectionFacts["menu"] => [
  { id: "profile", label: "Browser profile", glyph: "person", choices: profiles(profile) },
  { id: "device", label: "Device", glyph: "desktop", choices: devices(current) },
  { id: "sound", label: "Mute", glyph: muted ? "muted" : "sound", pressed: muted },
];

/** The clock's two acts as its kind says them (examples/plugins/desk-clock): its dials, each small, and its seconds hand, shown. Stand-in
 * paints from the product's palette, the same by day and by night as a clock's own are: the plugin's colours are the plugin's. */
const FELT = deskLook("light").palette.pens?.felt?.css ?? "currentColor";
const DIALS = [
  ["classic", "Classic dial", "var(--vf-card-stock)", "var(--vf-orange)"],
  ["station", "Station dial", "white", FELT],
  ["graphite", "Graphite dial", FELT, `color-mix(in srgb, ${FELT} 60%, white)`],
] as const;
const dials = (current: string): readonly ActChoice[] =>
  DIALS.map(([id, label, dial, rim]) => ({
    id,
    label,
    swatch: `radial-gradient(${dial} 57%, ${rim} 60%)`,
    ...(id === current ? { current: true } : {}),
  }));
const clockActs = (seconds: boolean): SelectionFacts["menu"] => [
  { id: "desk-clock.dial", label: "Dial", choices: dials("classic") },
  {
    id: "desk-clock.seconds",
    label: "Seconds hand",
    glyph: { path: STOPWATCH },
    pressed: seconds,
  },
];

/** The note's own pen as ICE's note says it: the desk's four, in the product's inks. */
const penActs = (): SelectionFacts["menu"] => [
  {
    id: "pen",
    label: "Pen",
    glyph: "pen",
    choices: PEN_NAMES.map((name) => ({
      id: name,
      label: `${titled(name)} pen`,
      swatch: inks(false).pen(name),
      ...(name === "fountain" ? { current: true } : {}),
    })),
  },
];

const PHONE: ObjectWords = {
  type: "vibefield.simulator",
  title: "iOS Simulator",
  state: null,
  label: "iOS Simulator",
};

/** The iPhone 17 Pro's finishes as the simulator's kind says them (track OM, OM-2, 2026-11-25): by name, each with its
 * swatch. The phone's own colours are the plugin's (DESIGN.md §5.1's finishes table), which the catalog may not import
 * and holds no colour literal of, so its swatches here are stand-ins from the product's tokens: the shape is the plate's
 * subject, not the colours. */
const PRO_FINISHES = [
  ["cosmic-orange", "Cosmic Orange", "var(--vf-orange)"],
  ["deep-blue", "Deep Blue", "var(--vf-ink-info)"],
  ["silver-17p", "Silver", "var(--vf-text-tertiary)"],
] as const;
const finishes = (current: string): readonly ActChoice[] =>
  PRO_FINISHES.map(([id, label, swatch]) => ({
    id,
    label,
    swatch,
    ...(id === current ? { current: true } : {}),
  }));

const facts = (over: Partial<SelectionFacts>): SelectionFacts => ({
  count: 1,
  locked: false,
  menu: [],
  words: [NOTE],
  openable: false,
  downloadable: false,
  commentable: true,
  elsewhere: false,
  ...over,
});

export const BAR_STATES = [
  "One — the clock: its dials, its seconds hand lit",
  "One — the note: its pens",
  "One — a print: Open, Download…",
  "Two — Clean up first",
  "Taped — its lift where Duplicate stood",
  "A missing face",
  "A label, and a name the set lacks",
  "The pane — profile, devices, Mute lit",
  "Two panes on two devices — none raised, Mixed",
  "More — up, away from the object",
  "More — down, near the top",
  "More — what the pane's track leaves out",
  "Custom size… — its fields open",
  "A choice's menu — Browser profile",
  "More — fitting neither way, it scrolls",
  "Disabled now, and a colour of its own",
  "The simulator's Finish",
  "Lives on another desktop — the board's acts",
] as const;
export type BarState = (typeof BAR_STATES)[number];

interface Plate {
  readonly facts: SelectionFacts;
  /** The plate's view: 560 wide, 400 tall — taller for an open menu (the line's reserve, 80, at its foot). */
  readonly height: number;
  /** Where the selection's brackets stand on the plate. */
  readonly box: {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
  };
  readonly open: boolean;
  /** The act whose choices the open menu lists (none: More's), and a row whose fields stand open. */
  readonly choosing?: string;
  readonly expanded?: string;
}

const PLATES: Record<BarState, Plate> = {
  "One — the clock: its dials, its seconds hand lit": {
    facts: facts({ words: [CLOCK], menu: clockActs(true), openable: true }),
    height: 400,
    box: { x0: 210, y0: 220, x1: 350, y1: 360 },
    open: false,
  },
  "One — the note: its pens": {
    facts: facts({ menu: penActs() }),
    height: 400,
    box: { x0: 200, y0: 220, x1: 360, y1: 370 },
    open: false,
  },
  "One — a print: Open, Download…": {
    facts: facts({ words: [PRINT], openable: true, downloadable: true }),
    height: 400,
    box: { x0: 170, y0: 210, x1: 390, y1: 370 },
    open: false,
  },
  "Two — Clean up first": {
    facts: facts({ count: 2, words: [NOTE, PAD], menu: penActs() }),
    height: 400,
    box: { x0: 150, y0: 210, x1: 410, y1: 360 },
    open: false,
  },
  "Taped — its lift where Duplicate stood": {
    facts: facts({ locked: true, menu: penActs() }),
    height: 400,
    box: { x0: 200, y0: 220, x1: 360, y1: 350 },
    open: false,
  },
  "A missing face": {
    facts: facts({ words: [CLOCK_OFF], menu: clockActs(true) }),
    height: 400,
    box: { x0: 210, y0: 220, x1: 350, y1: 360 },
    open: false,
  },
  "A label, and a name the set lacks": {
    facts: facts({
      words: [PAD],
      menu: [
        { id: "shuffle", label: "Shuffle" },
        { id: "lap", label: "Lap", glyph: "stopwatch" },
      ],
    }),
    height: 400,
    box: { x0: 190, y0: 220, x1: 370, y1: 360 },
    open: false,
  },
  "The pane — profile, devices, Mute lit": {
    facts: facts({ words: [PANE], menu: paneActs("laptop", undefined, true), openable: true }),
    height: 400,
    box: { x0: 120, y0: 200, x1: 440, y1: 380 },
    open: false,
  },
  "Two panes on two devices — none raised, Mixed": {
    facts: facts({ count: 2, words: [PANE], menu: paneActs(undefined, "none") }),
    height: 400,
    box: { x0: 90, y0: 200, x1: 470, y1: 380 },
    open: false,
  },
  "More — up, away from the object": {
    facts: facts({ menu: penActs() }),
    height: 560,
    box: { x0: 200, y0: 340, x1: 360, y1: 460 },
    open: true,
  },
  "More — down, near the top": {
    facts: facts({ words: [CLOCK], menu: clockActs(false), openable: true }),
    height: 560,
    box: { x0: 210, y0: 30, x1: 350, y1: 170 },
    open: true,
  },
  "More — what the pane's track leaves out": {
    facts: facts({ words: [PANE], menu: paneActs("laptop"), openable: true }),
    height: 560,
    box: { x0: 120, y0: 360, x1: 440, y1: 480 },
    open: true,
  },
  "Custom size… — its fields open": {
    facts: facts({ words: [PANE], menu: paneActs("laptop"), openable: true }),
    height: 640,
    box: { x0: 120, y0: 500, x1: 440, y1: 580 },
    open: true,
    expanded: "choice:device:custom",
  },
  // BP-S5b: the pane's Browser profile menu, Work current, New browser profile… at its foot
  "A choice's menu — Browser profile": {
    facts: facts({ words: [PANE], menu: paneActs("laptop"), openable: true }),
    height: 560,
    box: { x0: 120, y0: 360, x1: 440, y1: 480 },
    open: true,
    choosing: "profile",
  },
  "More — fitting neither way, it scrolls": {
    facts: facts({ menu: penActs() }),
    height: 320,
    box: { x0: 200, y0: 200, x1: 360, y1: 260 },
    open: true,
  },
  "Disabled now, and a colour of its own": {
    facts: facts({
      words: [PANE],
      menu: [
        { id: "sound", label: "Mute", glyph: "sound", pressed: false, enabled: false },
        // a kind's own colour as its word; here the product palette's blue marker, no literal
        { id: "ink", label: "Ink", swatch: inks(false).marker("blue") },
      ],
    }),
    height: 400,
    box: { x0: 160, y0: 220, x1: 400, y1: 360 },
    open: false,
  },
  "The simulator's Finish": {
    facts: facts({
      words: [PHONE],
      menu: [
        { id: "finish", label: "Finish", choices: finishes("cosmic-orange") },
        { id: "simulator-settings", label: "Simulator settings…", glyph: "gear" },
      ],
      openable: true,
    }),
    height: 400,
    box: { x0: 225, y0: 156, x1: 335, y1: 392 },
    open: false,
  },
  // WO-4 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop"): a pane that lives on another desktop
  // carries the board's acts alone, never its own, and no Open
  "Lives on another desktop — the board's acts": {
    facts: facts({ words: [PANE], menu: paneActs("laptop"), openable: true, elsewhere: true }),
    height: 400,
    box: { x0: 120, y0: 200, x1: 440, y1: 380 },
    open: false,
  },
};

const WIDTH = 560;

/** One plate: the shipping bar over a fixture selection, placed from the plate's own anchor. */
export function SelectionBarPlate({ state }: { state: BarState }): ReactElement {
  const plate = PLATES[state];
  const [open, setOpen] = useState(plate.open);
  const [choosing, setChoosing] = useState<Choosing | null>(
    plate.choosing === undefined ? null : { of: "act", id: plate.choosing },
  );
  const cells = useMemo(() => barCells(plate.facts, "mac"), [plate]);
  const chosen = plate.facts.menu.find((act) => act.id === choosing?.id);
  const groups = useMemo(
    () => (chosen === undefined ? menuGroups(plate.facts, "mac") : choiceGroups("act", chosen)),
    [plate, chosen],
  );
  const anchor = useMemo<PlaceAnchor>(
    () => ({
      box: plate.box,
      count: plate.facts.count,
      view: { width: WIDTH, height: plate.height },
    }),
    [plate],
  );
  const { x0, y0, x1, y1 } = plate.box;
  return (
    <div className="vf-ds-bar-plate" data-state={state} style={{ height: plate.height }}>
      <div
        className="vf-ds-bar-object"
        style={{ left: x0 + 6, top: y0 + 6, width: x1 - x0 - 12, height: y1 - y0 - 12 }}
      />
      <div
        className="vf-ds-bar-brackets"
        style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }}
      />
      <SelectionBarView
        cells={cells}
        groups={groups}
        menuLabel={chosen?.label ?? plate.facts.words[0]?.title ?? ""}
        stock={stockOf(plate.facts.count, plate.facts.words[0]?.type)}
        shown
        stepAside={false}
        open={open}
        choosing={open ? choosing : null}
        {...(plate.expanded === undefined ? {} : { expandedRow: plate.expanded })}
        onOpenChange={(next) => {
          setChoosing(null);
          setOpen(next);
        }}
        onChoosing={(next) => {
          const folds = open && choosing?.id === next.id;
          setChoosing(folds ? null : next);
          setOpen(!folds);
        }}
        onCell={() => undefined}
        onRow={() => setOpen(false)}
        fixed={anchor}
      />
      <span className="vf-ds-bar-caption">{state}</span>
    </div>
  );
}

// ── DK-12 — THE TOOLS IN HAND (§8 "Tools in hand"): the same shipping bar in its hand's role, over a fixture HAND — the
// four specimens' slots as their kinds declare them (ICE's notebook, whiteboard and calendar; the example plugin's
// clock: its dials in a track, its two switches, its own drawings; and the browser pane, whose track leaves its Turn and Custom
// size to the hand's own More), the inks the PRODUCT's palette hands the kinds (`deskLook`), the mode in hand and the
// kind's word — its cells read by the product's own model (`handCells`). The plate is the top of the desk's view: the
// bar under the head at y 64, and the held object's stand-in in the reading fit's band (116 under the top, 100 over
// the foot).

/** The clock's own drawings (examples/plugins/desk-clock `glyphs.ts`): data, as the kind declares them. */
const CLOCK_GLYPHS = {
  seconds: STOPWATCH,
  ring24:
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM12 3v2M21 12h-2M12 21v-2M3 12h2",
  back: "M12 20a8 8 0 1 0-8-8M4 12l-2-3M4 12l3-2M12 8v4l2 2",
  ahead: "M12 20a8 8 0 1 1 8-8M20 12l2-3M20 12l-3-2M12 8v4l-2 2",
  dial: "M7 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM17 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 21a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
} as const;

export const HAND_STATES = [
  "In hand — the notebook",
  "In hand — the whiteboard",
  "In hand — the calendar",
  "In hand — the clock",
  "In hand — the browser pane",
] as const;
export type HandState = (typeof HAND_STATES)[number];

/** The product's inks for the pens and the markers, by name — what the kinds' looks hand their slots as swatches. */
function inks(dark: boolean): { pen(name: string): string; marker(name: string): string } {
  const palette = deskLook(dark ? "dark" : "light").palette as unknown as {
    readonly pens: Readonly<Record<string, { readonly css: string }>>;
    readonly markers: Readonly<Record<string, { readonly css: string }>>;
  };
  return {
    pen: (name) => palette.pens[name]?.css ?? "",
    marker: (name) => palette.markers[name]?.css ?? "",
  };
}

/** A specimen's hand as the anchor carries it: its slots in their declared order, the mode in hand, its word. */
function handOf(state: HandState, dark: boolean): Pick<HeldAnchor, "tools" | "active" | "readout"> {
  const ink = inks(dark);
  const pen = (name: string, label: string, hint: string): HeldSlot => ({
    id: `pen:${name}`,
    label,
    kind: "mode",
    hint,
    glyph: "pen",
    swatch: ink.pen(name),
  });
  const marker = (name: string, hint: string): HeldSlot => ({
    id: `marker:${name}`,
    label: `${name.charAt(0).toUpperCase()}${name.slice(1)} marker`,
    kind: "mode",
    hint,
    glyph: "pen",
    swatch: ink.marker(name),
  });
  // with nothing to undo it waits (ICE I67)
  const undo: HeldSlot = {
    id: "undo",
    label: "Undo",
    kind: "action",
    hint: "⌘Z",
    glyph: "undo",
    enabled: false,
  };
  switch (state) {
    case "In hand — the notebook":
      return {
        tools: [
          {
            id: "turn:-1",
            label: "Previous page",
            kind: "action",
            hint: "←",
            glyph: "chevron-left",
          },
          { id: "turn:1", label: "Next page", kind: "action", hint: "→", glyph: "chevron" },
          pen("felt", "Felt pen", "1"),
          pen("ball", "Ballpoint", "2"),
          pen("fountain", "Fountain pen", "3"),
          pen("red", "Red pen", "4"),
          undo,
        ],
        active: "pen:fountain",
        readout: "Page 1",
      };
    case "In hand — the whiteboard":
      return {
        tools: [
          marker("black", "1"),
          marker("blue", "2"),
          marker("red", "3"),
          marker("green", "4"),
          { id: "eraser", label: "Eraser", kind: "mode", hint: "E", glyph: "eraser" },
          {
            id: "tip",
            label: "Tip",
            kind: "action",
            hint: "T",
            glyph: "tip",
            choices: TIPS.map(([id, label, path]) => ({
              id,
              label,
              glyph: { path, fill: true },
              ...(id === "bullet" ? { current: true } : {}),
            })),
          },
          { id: "wipe", label: "Wipe the board", kind: "action", hint: "⌘⌫", glyph: "wipe" },
          { id: "undo", label: "Undo", kind: "action", hint: "⌘Z", glyph: "undo" },
          {
            id: "redo",
            label: "Redo",
            kind: "action",
            hint: "⇧⌘Z",
            glyph: "redo",
            enabled: false,
          },
        ],
        active: "marker:blue",
      };
    case "In hand — the calendar":
      return {
        tools: [
          {
            id: "month:-1",
            label: "Previous month",
            kind: "action",
            hint: "←",
            glyph: "chevron-left",
          },
          { id: "month:1", label: "Next month", kind: "action", hint: "→", glyph: "chevron" },
          { id: "today", label: "Today", kind: "action", hint: "T", glyph: "today" },
          { id: "pen", label: "The pen", kind: "mode", hint: "P", glyph: "pen" },
        ],
        active: "pen",
        readout: "September",
      };
    case "In hand — the clock":
      return {
        tools: [
          {
            id: "dial",
            label: "Dial",
            kind: "action",
            hint: "F",
            glyph: { path: CLOCK_GLYPHS.dial },
            choices: dials("classic"),
          },
          {
            id: "seconds",
            label: "Seconds hand",
            kind: "action",
            hint: "S",
            glyph: { path: CLOCK_GLYPHS.seconds },
            pressed: true,
          },
          {
            id: "ring24",
            label: "24-hour ring",
            kind: "action",
            hint: "H",
            glyph: { path: CLOCK_GLYPHS.ring24 },
            pressed: false,
          },
          {
            id: "zone-back",
            label: "An hour back",
            kind: "action",
            hint: "[",
            glyph: { path: CLOCK_GLYPHS.back },
          },
          {
            id: "zone-ahead",
            label: "An hour ahead",
            kind: "action",
            hint: "]",
            glyph: { path: CLOCK_GLYPHS.ahead },
          },
        ],
        active: "",
        readout: "10:08:42",
      };
    case "In hand — the browser pane":
      return {
        tools: [
          {
            id: "profile",
            label: "Browser profile",
            kind: "action",
            glyph: "person",
            choices: profiles("p-work00000000000000"),
          },
          {
            id: "device",
            label: "Device",
            kind: "action",
            glyph: "desktop",
            choices: devices("laptop"),
          },
          { id: "sound", label: "Mute", kind: "action", glyph: "sound", pressed: false },
        ],
        active: "",
        readout: "Lumen Reader",
      };
  }
}

/** A marker's three tips (ICE's whiteboard draws each as it lays a line): stand-ins, a bar of each width. */
const TIPS = [
  ["fine", "Fine tip", "M5 11.3h14v1.4H5Z"],
  ["bullet", "Bullet tip", "M5 10.4h14v3.2H5Z"],
  ["chisel", "Chisel tip", "M5 9.2h14v5.6H5Z"],
] as const;

/** The plate's view: the top of a desk 660 wide, which holds the widest hand (the pane's), and 400 tall. */
const HAND_VIEW = { width: 660, height: 400 } as const;
/** The reading fit's band on the plate: 116 under its top, 100 over its foot (the layer's `hold`). */
const FIT = { top: 116, bottom: 400 - 100 } as const;

/** One plate: the shipping bar as the tools in hand, under the head, over a held object's stand-in. */
export function HandPlate({ state, dark }: { state: HandState; dark: boolean }): ReactElement {
  const held = useMemo(() => handOf(state, dark), [state, dark]);
  const hand = useMemo(() => handCells(held, "mac"), [held]);
  const rest = useMemo(() => handMenu(held.tools), [held]);
  const [open, setOpen] = useState(false);
  const anchor = useMemo<PlaceAnchor>(() => ({ box: null, count: 1, view: HAND_VIEW }), []);
  return (
    <div className="vf-ds-bar-plate" data-state={state} style={HAND_VIEW}>
      <div
        className="vf-ds-bar-object"
        style={{
          left: 150,
          top: FIT.top,
          width: HAND_VIEW.width - 300,
          height: FIT.bottom - FIT.top,
        }}
      />
      <SelectionBarView
        cells={NO_CELLS}
        groups={rest}
        menuLabel="Tools in hand"
        shown
        stepAside={false}
        open={open}
        onOpenChange={setOpen}
        onCell={() => undefined}
        onRow={() => undefined}
        held
        hand={hand}
        onHand={() => undefined}
        fixed={anchor}
      />
      <span className="vf-ds-bar-caption">{state}</span>
    </div>
  );
}

// ── IK — THE WORDS BAR (DESIGN.md §8 "The words bar"): the same shipping bar over the words selected on a sheet being
// written, its cells read by the product's own model (`wordsCells`) from fixture WORDS acts as a kind declares them — the
// shape of ICE's ink acts: the desk's four pens in a track, Highlight ▾ over its five highlighters and None, Strike
// and Underline as switches, Clear — their glyphs §13's names, their colours the product's own palette's, as ICE's note says them
// (I67). A plate a state: the words' row, the same with no pen shared and no highlight, the highlighters' menu open, and the
// words' More (V5b) — its rows read by the product's own model (`wordsMenuGroups`) — where the host has the clipboard door (the app;
// round two), and where it has none, so Paste waits. The plate stages the sheet, its brackets and the words' wash, which the desk
// draws in the product; the place is the view's, over the words' box. The switches and Highlight carry the keys ICE's written
// part declares (⇧⌘X, ⌘U, ⇧⌘H), printed in their tips.

const HIGHLIGHTER_NAMES = ["yellow", "green", "pink", "blue", "orange"] as const;

/** The product's highlighters, by name. */
const highlighter = (name: string): string => {
  const palette = deskLook("light").palette as unknown as {
    readonly calendars?: {
      readonly highlighters?: Readonly<Record<string, { readonly css: string }>>;
    };
  };
  return palette.calendars?.highlighters?.[name]?.css ?? "";
};

/** The words acts as the anchor carries them (`WordsAnchor.menu`; ICE's `inkActs` on I61/I62's shape), each as it stands
 * for the words now — the words' value `current` on one choice. */
function wordsMenu(now: {
  readonly pen?: string;
  readonly highlight?: string;
  readonly strike: boolean;
  readonly underline: boolean;
}): MenuSlot[] {
  const current = (id: string, at: string | undefined) => (id === at ? { current: true } : {});
  return [
    {
      id: "ink.pen",
      label: "Pen",
      glyph: "pen",
      choices: PEN_NAMES.map((name) => ({
        id: name,
        label: `${titled(name)} pen`,
        swatch: inks(false).pen(name),
        ...current(name, now.pen),
      })),
    },
    {
      id: "ink.highlight",
      label: "Highlight",
      glyph: "highlighter",
      keys: "⇧⌘H",
      choices: [
        ...HIGHLIGHTER_NAMES.map((name) => ({
          id: name,
          label: titled(name),
          swatch: highlighter(name),
          ...current(name, now.highlight),
        })),
        { id: "none", label: "None", ...current("none", now.highlight) },
      ],
    },
    { id: "ink.strike", label: "Strike", glyph: "strike", keys: "⇧⌘X", pressed: now.strike },
    {
      id: "ink.underline",
      label: "Underline",
      glyph: "underline",
      keys: "⌘U",
      pressed: now.underline,
    },
    { id: "ink.clear", label: "Clear", glyph: "clear-marks" },
  ];
}

export const WORDS_STATES = [
  "Words — the fountain pen, yellow, underlined",
  "Words — no pen shared, no highlight",
  "Words — the highlighters",
  "Words — More",
  "Words — More with no clipboard door: Paste waits",
  "Words — at a bare caret: Paste | Select all",
] as const;
export type WordsState = (typeof WORDS_STATES)[number];

const MARKED = wordsMenu({ pen: "fountain", highlight: "yellow", strike: false, underline: true });

const WORDS_PLATES: Record<
  WordsState,
  {
    readonly menu: readonly MenuSlot[];
    readonly open?: string;
    /** The words' More grown, by the page's road to the clipboard. */
    readonly more?: WordsPaste;
    /** Round two: the caret's rows grown at a bare caret (a right-click on the sheet being written). */
    readonly caret?: true;
  }
> = {
  "Words — the fountain pen, yellow, underlined": { menu: MARKED },
  "Words — no pen shared, no highlight": {
    menu: wordsMenu({ highlight: "none", strike: false, underline: false }),
  },
  "Words — the highlighters": { menu: MARKED, open: "ink.highlight" },
  "Words — More": { menu: MARKED, more: "door" },
  "Words — More with no clipboard door: Paste waits": { menu: MARKED, more: "none" },
  // at a caret no words are selected, so no acts: the row is a words row with none (More alone), as the product's
  "Words — at a bare caret: Paste | Select all": { menu: [], more: "door", caret: true },
};

/** The bare caret on the caret plate: as wide as the part says, a line tall. */
const CARET_BOX = { x0: 260, y0: 244, x1: 262, y1: 266 } as const;

/** A plate whose menu is open stands its sheet this much lower, and is this tall, so the menu opens UP as it does mid-desk. */
const MORE_DROP = 180;
const MORE_HEIGHT = 560;

/** The sheet on the plate (its brackets 6 out of it), and the words selected on it. */
const SHEET_BOX = { x0: 170, y0: 190, x1: 390, y1: 350 } as const;
const WORDS_BOX = { x0: 214, y0: 244, x1: 336, y1: 266 } as const;

/** A box stood `dy` lower. */
const at = (box: { x0: number; y0: number; x1: number; y1: number }, dy: number) => ({
  x0: box.x0,
  y0: box.y0 + dy,
  x1: box.x1,
  y1: box.y1 + dy,
});

/** One plate: the shipping bar over the words selected on a stand-in sheet, placed from the plate's own words. */
export function WordsPlate({ state }: { state: WordsState }): ReactElement {
  const plate = WORDS_PLATES[state];
  const words = useMemo<WordsRow>(() => ({ cells: wordsCells(plate.menu) }), [plate]);
  const opens = plate.more !== undefined || plate.open !== undefined;
  const [open, setOpen] = useState(opens);
  const [choosing, setChoosing] = useState<Choosing | null>(
    plate.open === undefined ? null : { of: "word", id: plate.open },
  );
  const chosen = plate.menu.find((act) => act.id === choosing?.id);
  const groups = useMemo(
    () =>
      chosen !== undefined
        ? choiceGroups("word", chosen)
        : wordsMenuGroups("mac", plate.more ?? "door", plate.caret ? "caret" : "words"),
    [plate, chosen],
  );
  const drop = opens ? MORE_DROP : 0;
  const height = opens ? MORE_HEIGHT : 400;
  const sheet = at(SHEET_BOX, drop);
  const wordsBox = at(plate.caret ? CARET_BOX : WORDS_BOX, drop);
  const caret = plate.caret === true;
  // V7 (§8 "The words bar" — Place, B): the bar's height from the sheet's brackets, centred over the words or the caret —
  // the product's own place, read by the view from this anchor as the controller hands it
  const anchor = useMemo<PlaceAnchor>(
    () => ({
      box: at(SHEET_BOX, drop),
      across: at(caret ? CARET_BOX : WORDS_BOX, drop),
      count: 1,
      view: { width: WIDTH, height },
    }),
    [caret, drop, height],
  );
  return (
    <div className="vf-ds-bar-plate" data-state={state} style={{ height }}>
      <div
        className="vf-ds-bar-object"
        style={{
          left: sheet.x0 + 6,
          top: sheet.y0 + 6,
          width: sheet.x1 - sheet.x0 - 12,
          height: sheet.y1 - sheet.y0 - 12,
        }}
      />
      <div
        className="vf-ds-bar-brackets"
        style={{
          left: sheet.x0,
          top: sheet.y0,
          width: sheet.x1 - sheet.x0,
          height: sheet.y1 - sheet.y0,
        }}
      />
      {caret ? null : (
        // the words' wash, which the desk draws in the product (none at a bare caret: nothing is selected)
        <div
          className="vf-ds-bar-wash"
          style={{
            left: wordsBox.x0,
            top: wordsBox.y0,
            width: wordsBox.x1 - wordsBox.x0,
            height: wordsBox.y1 - wordsBox.y0,
          }}
        />
      )}
      <SelectionBarView
        cells={NO_CELLS}
        groups={groups}
        menuLabel={chosen?.label ?? WORDS_MENU}
        shown
        stepAside={false}
        open={open}
        choosing={open ? choosing : null}
        onOpenChange={(next) => {
          setChoosing(null);
          setOpen(next);
        }}
        onChoosing={(next) => {
          const folds = open && choosing?.id === next.id;
          setChoosing(folds ? null : next);
          setOpen(!folds);
        }}
        onCell={() => undefined}
        onRow={() => setOpen(false)}
        words={words}
        onWords={() => undefined}
        fixed={anchor}
      />
      <span className="vf-ds-bar-caption">{state}</span>
    </div>
  );
}

const NO_CELLS: Parameters<typeof SelectionBarView>[0]["cells"] = [];
