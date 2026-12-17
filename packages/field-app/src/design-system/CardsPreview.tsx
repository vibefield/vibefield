import { AGENT_MARK_PROVIDERS } from "@vibefield/puppeteer-view-sdk/toolkit";
import { type CSSProperties, type ReactElement, useState } from "react";
import { type CopiedObject, cardObjectOf, copyName } from "../field/desk/copy/copy-face";
import { CardFace } from "../frame/cards/CardFace";
import { CardsView } from "../frame/cards/CardsView";
import { CarriedCardView } from "../frame/cards/CarriedCardLayer";
import type { CardBox, CarriedCard } from "../frame/cards/card-drag";
import {
  CARD_W,
  CARDS_LINE_RIGHT,
  type Card,
  type CardOrigin,
  type CardPreview,
  type CardWindow,
  CHAT_REACH,
  type Face,
  fileCardOf,
  HAND_REACH,
  layoutCards,
  layoutRaised,
  messageCardOf,
  pictureCardOf,
  reachedIndex,
  reachLift,
  sessionCardOf,
  termCardOf,
  textCardOf,
  wordsShowOf,
} from "../frame/cards/cards-model";
import {
  COPY_PLACES,
  OUTSIDE_WORDS,
  TARGET_WORDS,
  WAITING_WORDS,
} from "../frame/cards/cards-words";
import {
  type LivePicture,
  NoPicture,
  PanePicture,
  SparkPicture,
} from "../frame/cards/inspect/pictures";
import { usePrintedStockFor } from "../frame/cards/press/use-printed-stock";

// The hand's fixture ADAPTER (track HN; docs/UI_SYSTEM.md): the shipping fan —
// `CardsView`, placed by the product's own model (`layoutCards`, `layoutRaised`,
// `reachLift`) — the shipping `CardFace`, over fixture cards, one of each kind
// (and the two the desk's Copy deals, named by the product's own `copyName`,
// and what another app, Settings and History deal, in the product's own words
// and provenances), and the shipping `CarriedCardView` over a card carried to
// a pane. What it replaces is only what a host supplies: the cards (a picture
// the catalog draws itself, as the edge tray's fixtures did), the pointer, the
// drag, the clock, the window and the keys (the Mac's). The markup and the CSS
// are the product's.

/** The plates' clock: every card was dealt a few minutes before it. */
const NOW = Date.UTC(2026, 9, 29, 14, 10);
const minutesAgo = (m: number): number => NOW - m * 60_000;
function origin(view: CardOrigin["view"], place: string): CardOrigin {
  return { view, place, how: "copy" };
}

/** A fixture picture: an SVG the catalog draws itself, so a card shows a real
 * image without a still on disk (the product's come through the shell's
 * `vibefield-still://` scheme, which the catalog does not have). */
function fixtureStill(label: string, hue: number): string {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='288' height='180'>` +
    `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${hue} 70% 62%)'/><stop offset='1' stop-color='hsl(${hue + 30} 70% 40%)'/></linearGradient></defs>` +
    `<rect width='288' height='180' fill='url(#g)'/>` +
    `<rect x='24' y='28' width='240' height='96' rx='12' fill='rgba(255,255,255,0.22)'/>` +
    `<text x='28' y='158' font-family='ui-sans-serif' font-size='18' fill='rgba(255,255,255,0.9)'>${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** An agent the toolkit has a mark for, picked by index as its fixtures pick theirs. */
const MARKED = AGENT_MARK_PROVIDERS[0];

const TEXT = textCardOf(
  "Never drop a paste unsaid. Say its size and how much of it one paste carries, both as Finder counts the text.",
  { id: "fx-text", origin: origin("history", "claude·2"), at: minutesAgo(18) },
);

const FILE = fileCardOf(
  {
    name: "routes.ts",
    path: "packages/fieldd/src/files/routes.ts",
    folder: "packages/fieldd/src/files/",
    lines:
      'export const ROUTES = {\n  list: "files.list",\n  read: "files.read",\n  watch: "files.watch",\n} as const;',
  },
  { id: "fx-file", origin: origin("history", "files"), at: minutesAgo(8) },
);

const AGENT = sessionCardOf(
  {
    who: "agent",
    handle: "claude·2",
    run: "run-fx-agent",
    ...(MARKED === undefined ? {} : { agent: MARKED }),
    title: "Redraw the hand's cards",
    project: "vibe-field",
    model: "opus 5.5",
    effort: "high",
  },
  { id: "fx-agent", origin: origin("godview", "swarm"), at: minutesAgo(5) },
);

const TERM = termCardOf(
  "$ pnpm --filter @vibefield/fieldd test files\n ✓ files-worker.test.ts (14)\n ✓ route-table.test.ts (9)\n Test Files  2 passed (2)\n      Tests  23 passed (23)",
  { id: "fx-term", origin: origin("godview", "claude·2"), at: minutesAgo(4) },
);

const MSG = messageCardOf(
  {
    speaker: "Vela",
    time: "14:09",
    words:
      "codex·2 wants to push to main. claude·2 is still writing the LANDED entry, so I'd hold the push until that lands.",
  },
  { id: "fx-msg", origin: origin("assistant", "Vela"), at: minutesAgo(1) },
);

const PICT = pictureCardOf(
  {
    title: "Snapshot",
    width: 1440,
    height: 900,
    src: fixtureStill("Godview · swarm", 214),
    path: "/var/folders/T/vibefield-still-0007.png",
  },
  { id: "fx-pict", origin: { view: "canvas", how: "snapshot" }, at: NOW - 20_000 },
);

/** A desk object's still, drawn as `fixtureStill` draws: its own shape, edge to edge, as the capture door cuts it. */
function objectStill(width: number, height: number, body: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'>${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** A Live face of one object, over its still. */
function liveOf(kindName: string, title: string, src: string, width: number, height: number): Face {
  return {
    id: "live",
    type: "ref",
    label: "Live",
    ref: "vf:obj/fixture0",
    kindName,
    title,
    still: { src, width, height },
  };
}

/** A Picture face: the same still, as the host deals it. */
function pictOf(src: string, width: number, height: number): Face {
  return { id: "image", type: "image", label: "Picture", src, width, height };
}

/** A map's sheet: its paper, and its ideas as they lie on it. */
const MAP_STILL = objectStill(
  600,
  400,
  "<rect width='600' height='400' fill='rgb(243,235,220)'/><path d='M370 200C400 200 400 130 430 130M370 200C400 200 400 270 430 270M230 200C200 200 200 230 170 230' fill='none' stroke='rgb(20,80,100)' stroke-width='3'/><g font-family='cursive' fill='rgb(20,60,90)'><text x='240' y='210' font-size='26'>spring show</text><text x='438' y='136' font-size='20'>prints</text><text x='438' y='276' font-size='20'>space</text><text x='110' y='236' font-size='20'>sound</text></g>",
);

const NOTE_WORDS = "ask the framer about the big print before friday";
const NOTE: Card = {
  id: "fx-note",
  at: minutesAgo(2),
  origin: { view: "canvas", how: "copy" },
  title: NOTE_WORDS,
  object: {
    kind: "desk.note",
    title: "Note",
    stock: "note",
    preview: { as: "hand", words: NOTE_WORDS },
    tools: 5,
  },
  faces: [
    liveOf(
      "Note",
      NOTE_WORDS,
      objectStill(200, 200, "<rect width='200' height='200' fill='rgb(246,231,169)'/>"),
      400,
      400,
    ),
    {
      id: "words",
      type: "text",
      label: "Its words",
      format: "plain",
      text: NOTE_WORDS,
      show: wordsShowOf(NOTE_WORDS),
    },
  ],
};

type Drawing = Extract<CardPreview, { as: "drawn" }>["drawing"];
type Mark = Drawing["marks"][number];
type RGB = readonly [number, number, number];

/** What a mind map's kind draws of one, by hand: the catalog reads no pack, so it stands in for the plugin's answer. */
const MAP_DRAWING: Drawing = (() => {
  const teal: RGB = [0, 0.27, 0.24];
  const olive: RGB = [0.27, 0.24, 0];
  const plum: RGB = [0.36, 0.06, 0.33];
  const words = (text: string, x: number, y: number, size: number, ...ink: RGB[]): Mark => ({
    as: "words",
    text,
    x,
    y,
    size,
    ink,
  });
  /** The pen's curve from the centre to an idea. */
  const curve = (from: number, to: number, down: number, ink: RGB): Mark => ({
    as: "stroke",
    points: Array.from({ length: 13 }, (_, at) => {
      const t = at / 12;
      return [from + (to - from) * t, 52 + down * t * t * (3 - 2 * t)] as const;
    }),
    width: 0.5,
    ink,
  });
  const ring: Mark = {
    as: "stroke",
    points: Array.from({ length: 33 }, (_, at) => {
      const turn = -2 + (at / 32) * 6.9;
      return [98 + Math.cos(turn) * 11.5, 51.6 + Math.sin(turn) * 3.2] as const;
    }),
    width: 0.36,
    ink: [0.75, 0.22, 0.17],
  };
  return {
    marks: [
      words("spring show", 57, 55, 10, teal, olive, plum),
      curve(78, 88, -10, teal),
      words("prints", 96, 44, 6, teal),
      words("framer by fri", 98, 53, 4, teal),
      ring,
      curve(78, 88, 14, olive),
      words("space", 96, 68, 6, olive),
      curve(36, 28, 8, plum),
      words("sound", 20, 62, 6, plum),
    ],
    bloom: {
      x: 57,
      y: 52,
      hues: [
        { angle: -15, colour: [0.56, 0.95, 0.91] },
        { angle: 20, colour: [0.93, 0.89, 0.6] },
        { angle: 165, colour: [1, 0.81, 0.97] },
      ],
    },
  };
})();

const MAP_OUTLINE = "- spring show\n  - prints\n    - **framer by fri**\n  - space\n  - sound";
const MAP: Card = {
  id: "fx-map",
  at: minutesAgo(2),
  origin: { view: "canvas", how: "copy" },
  title: "Mind map",
  object: {
    kind: "vibefield.mind-map",
    title: "Mind map",
    stock: "ivory",
    preview: { as: "drawn", drawing: MAP_DRAWING },
    tools: 6,
  },
  faces: [
    liveOf("Mind map", "Mind map", MAP_STILL, 600, 400),
    pictOf(MAP_STILL, 600, 400),
    {
      id: "outline",
      type: "text",
      label: "Outline",
      format: "markdown",
      text: MAP_OUTLINE,
      show: wordsShowOf(MAP_OUTLINE),
    },
  ],
};

const BROWSER: Card = {
  id: "fx-browser",
  at: minutesAgo(3),
  origin: { view: "canvas", how: "copy" },
  title: "Release notes",
  object: {
    kind: "vibefield.browser-pane",
    title: "Browser",
    stock: "low-iron",
    preview: { as: "still", corner: 0.02 },
    tools: 29,
  },
  // its Picture in its Live's place: the desk names a page to nobody yet (DESIGN.md §8 "A card")
  faces: [
    pictOf(
      objectStill(
        960,
        640,
        "<rect width='960' height='640' rx='19' fill='rgb(255,255,255)'/><rect width='960' height='56' rx='19' fill='rgb(241,242,244)'/><rect x='210' y='16' width='540' height='26' rx='13' fill='rgb(255,255,255)'/><rect y='56' width='960' height='230' fill='rgb(52,84,120)'/><text x='40' y='180' font-family='ui-sans-serif' font-size='64' font-weight='700' fill='rgb(255,255,255)'>Release notes</text><rect x='40' y='330' width='560' height='22' rx='6' fill='rgb(42,45,51)'/><rect x='40' y='380' width='860' height='14' rx='6' fill='rgb(201,204,210)'/><rect x='40' y='412' width='800' height='14' rx='6' fill='rgb(201,204,210)'/><rect x='40' y='444' width='840' height='14' rx='6' fill='rgb(201,204,210)'/>",
      ),
      960,
      640,
    ),
  ],
};

const PHONE: Card = {
  id: "fx-phone",
  at: minutesAgo(6),
  origin: { view: "canvas", how: "copy" },
  title: "iPhone 17 Pro",
  object: {
    kind: "vibefield.simulator",
    title: "iOS Simulator",
    stock: "cosmic",
    preview: { as: "still", corner: 0.075 },
  },
  faces: [
    liveOf(
      "iOS Simulator",
      "iPhone 17 Pro",
      objectStill(
        440,
        920,
        "<rect width='440' height='920' rx='69' fill='rgb(27,27,29)'/><rect x='16' y='16' width='408' height='888' rx='54' fill='rgb(70,104,190)'/><rect x='150' y='36' width='140' height='38' rx='19' fill='rgb(10,10,12)'/>",
      ),
      440,
      920,
    ),
  ],
};

const SHELL = sessionCardOf(
  {
    who: "terminal",
    terminal: "fx-shell",
    folder: "vibe-field",
    desktop: "MacBook Pro",
    shell: "zsh",
  },
  { id: "fx-shell", origin: origin("godview", "vibe-field"), at: minutesAgo(7) },
);

const VELA = sessionCardOf(
  { who: "spark", spark: "fx-vela", name: "Vela", seed: 29, run: "fx-run-vela" },
  { id: "fx-vela", origin: origin("assistant", "Vela"), at: minutesAgo(9) },
);

const LYRA = sessionCardOf(
  { who: "spark", spark: "fx-lyra", name: "Lyra", seed: 7 },
  { id: "fx-lyra", origin: origin("assistant", "Lyra"), at: minutesAgo(12) },
);

/** One card of every maker, oldest first, as a hand holds them. */
export const CARD_FIXTURES: readonly Card[] = [
  TEXT,
  FILE,
  NOTE,
  AGENT,
  SHELL,
  VELA,
  LYRA,
  BROWSER,
  MAP,
  PHONE,
  PICT,
];

/** Two objects on the desk as the desk's Copy reads them (`copySelection`'s `CopiedObject`). */
function copied(type: string, title: string): CopiedObject {
  return { type, words: { type, title, state: null, label: title }, props: {} };
}

/** Two objects the desk's Make a card takes at once (§8 "Make a card"): one card of them both, named and made as the
 * product names and makes it ("2 objects", on the mat's stock). */
const TOGETHER = [copied("desk.note", "Note"), copied("desk.clock", "Clock")];

/** What words can be besides prose, a terminal's copy and a message; and several objects at once. */
export const MORE_FIXTURES: readonly Card[] = [
  TERM,
  MSG,
  {
    ...pictureCardOf(
      {
        title: copyName(TOGETHER),
        width: 1280,
        height: 720,
        src: fixtureStill("Studio desk", 32),
      },
      { id: "fx-objects", origin: { view: "canvas", how: "copy" }, at: NOW - 30_000 },
    ),
    object: cardObjectOf(TOGETHER),
  },
];

/** What a drag from another app shows before it is let go: only its kind — a picture, three
 * files, and words, as the product's `waitingCardOf` deals them (HN-D2). The words' name is the
 * longest a waiting card has, so the plate shows how the head sets it. */
export const WAITING_FIXTURES: readonly Card[] = [
  pictureCardOf(
    { title: "", width: 0, height: 0, src: "" },
    { id: "fx-wait-pict", origin: { view: "outside", how: "drag" }, at: NOW, waiting: true },
  ),
  fileCardOf(
    { name: WAITING_WORDS.files(3) },
    { id: "fx-wait-file", origin: { view: "outside", how: "drag" }, at: NOW, waiting: true },
  ),
  textCardOf("", {
    id: "fx-wait-text",
    origin: { view: "outside", how: "drag" },
    at: NOW,
    waiting: true,
  }),
];

/** What another app, Settings and History deal (HN-5, HN-6; DESIGN.md §8 "The hand"): a file
 * dragged in from another app — not words, so a blank page, its kind and its size (in the
 * product's own words) said in the bar over it when it is picked up (round 5, item 405) — words
 * ⌘V brought in with no caret, a device's name copied in Settings over Canvas, and a path
 * History's room copied. */
export const FROM_FIXTURES: readonly Card[] = [
  fileCardOf(
    {
      name: "report.pdf",
      path: "/Users/james/Desktop/report.pdf",
      folder: "james/Desktop",
      facts: OUTSIDE_WORDS.facts("PDF", 2_400_000),
    },
    { id: "fx-from-file", origin: { view: "outside", how: "drag" }, at: minutesAgo(3) },
  ),
  textCardOf("Can you check the routes table before the cut? The files worker moved.", {
    id: "fx-from-paste",
    origin: { view: "outside", how: "paste" },
    at: NOW - 20_000,
  }),
  textCardOf("james-mac-mini", {
    id: "fx-from-settings",
    origin: { view: "canvas", place: COPY_PLACES.settings, how: "copy" },
    at: NOW - 15_000,
  }),
  textCardOf("/Users/james/vibe-field/packages/fieldd/src/files/routes.ts", {
    id: "fx-from-history",
    origin: { view: "history", how: "copy" },
    at: NOW - 10_000,
  }),
];

/** The cards of FROM_FIXTURES a plate reaches, to read where each came from above it (§8 "The
 * hand", Holding them): a paste with no caret, a copy made in Settings over Canvas, and one
 * History's room made. */
export const FROM_REACHED = ["fx-from-paste", "fx-from-settings", "fx-from-history"] as const;

/** The page's hand plates, in its order: `chat` is the reach while Chat shows (SP-1d), the product's `CHAT_REACH`. */
export const CARDS_STATES = ["rest", "reached", "chat", "raised", "carried"] as const;
export type CardsState = (typeof CARDS_STATES)[number];

/** A plate is the window's foot at this size; a card picked up is told over a whole window. */
const PLATE: CardWindow = { width: 900, height: 360 };
const INSPECT_PLATE: CardWindow = { width: 1180, height: 780 };
const NONE = new Map<string, null>();

/** Carried: the hand's text card out of the fan and over a pane, which answers what letting go
 * will do — its box ringed, "Paste into vibe-field" over the card (§8 "The hand"). */
const PANE: CardBox = { left: 150, top: 28, width: 470, height: 200 };
const CARRIED: CarriedCard = {
  card: TEXT,
  source: "hand",
  x: 400,
  y: 150,
  grab: { x: 46, y: 40 },
  answer: { kind: "pane", ok: true, label: TARGET_WORDS.pane("vibe-field") },
  opening: null,
  phase: "carry",
  drag: 1,
  tilt: -4,
  ducked: false,
  ring: PANE,
  cell: null,
  home: null,
};

/** The carried layer stands fixed to the window: held in a plate, the plate is its window. */
const CONTAINED: CSSProperties = { contain: "layout" };

/** The pane under the carried card: a stand-in panel — the catalog's own, never a pane's markup. */
const PANE_STAND_IN: CSSProperties = {
  position: "absolute",
  left: PANE.left,
  top: PANE.top,
  width: PANE.width,
  height: PANE.height,
  borderRadius: 8,
  background: "var(--vf-chrome-solid)",
  boxShadow: "0 0 0 1px var(--vf-hairline), var(--vf-shadow-island)",
};

/** The press for this page's cards (DESIGN.md §5 "the press"; item 403): the shipping hook, handed the page's theme as a
 * host hands the product its own (never the theme's owner). It says the light and the window's pixel density on the root,
 * which every card's own print is made for (one a stock, the first time one is worn), and prints the back they share.
 * Where WebGL2 is refused, as in a browser without it, nothing is printed and the cards keep their flat paper. It draws
 * nothing of its own. */
export function CardsPress({ dark }: { readonly dark: boolean }): null {
  usePrintedStockFor(dark);
  return null;
}

/** The hand in one state, placed by the product's own model over the mat. The
 * line's place at the left (`CARDS_LINE_RIGHT`) is left empty. */
export function CardsPlate({ state }: { state: CardsState }): ReactElement {
  const win = PLATE;
  const raised = state === "raised";
  const lay = raised ? layoutRaised : layoutCards;
  const layout = lay(CARD_FIXTURES.length, win, CARDS_LINE_RIGHT);
  // reached, in any view or in Chat: the pointer on the third card's middle, as the product measures it
  const reaching = state === "reached" || state === "chat";
  const third = layout.slots[2];
  const pointerX = reaching && third !== undefined ? third.x + CARD_W / 2 : null;
  const lifts = reachLift(layout.slots, pointerX);
  const carried = state === "carried" ? CARRIED : null;
  return (
    <div
      className="vf-ds-cards-plate"
      data-state={state}
      {...(carried === null ? {} : { style: CONTAINED })}
    >
      {carried !== null && <div aria-hidden="true" style={PANE_STAND_IN} />}
      <CardsView
        cards={CARD_FIXTURES}
        layout={layout}
        lifts={lifts}
        reach={state === "chat" ? CHAT_REACH : HAND_REACH}
        reached={reachedIndex(lifts)}
        raised={raised}
        focus={raised ? 3 : -1}
        held={null}
        arriving={NONE}
        carried={carried?.card.id ?? null}
        nudged={null}
        now={NOW}
        keys="mac"
        reducedMotion={false}
        win={win}
      />
      {carried !== null && <CarriedCardView carried={carried} viewport={win} />}
    </div>
  );
}

/** The cards the page picks up, one a plate: what each of their marks gives is told beside them (§8 "Picking one up"). */
export const INSPECTED = [
  "fx-note",
  "fx-agent",
  "fx-shell",
  "fx-vela",
  "fx-browser",
  "fx-map",
] as const;

/** What a host reads live for a session's picture: here a pane's facts and a spark's last words that never were. */
const FIXTURE_LIVE: LivePicture = (face) =>
  face.who === "spark" ? (
    <SparkPicture name={face.name} seed={face.seed} status="running">
      Two of the three are in. I am holding the push until the last one says so.
    </SparkPicture>
  ) : (
    <PanePicture
      face={face}
      facts={
        face.who === "agent"
          ? { state: "Working", tone: "working", readout: "opus 5.5 · high", context: 41 }
          : {}
      }
    >
      <NoPicture words="The catalog has no terminal to watch." />
    </PanePicture>
  );

/** A card picked up, over a window of its own: still, its first mark lit by the pointer or the keys as the product's
 * are. */
export function CardsInspectPlate({ card: id }: { readonly card: string }): ReactElement {
  const [lit, setLit] = useState<string | null>(null);
  const card = CARD_FIXTURES.find((each) => each.id === id) ?? NOTE;
  return (
    <div className="vf-ds-cards-plate" data-state="inspect" data-inspect={id}>
      <CardsView
        cards={CARD_FIXTURES}
        layout={layoutCards(CARD_FIXTURES.length, INSPECT_PLATE, CARDS_LINE_RIGHT)}
        lifts={CARD_FIXTURES.map(() => 0)}
        reached={-1}
        raised={false}
        focus={-1}
        held={{ card, phase: "up" }}
        arriving={NONE}
        carried={null}
        nudged={null}
        now={NOW}
        keys="mac"
        reducedMotion={false}
        win={INSPECT_PLATE}
        lit={lit}
        onLight={setLit}
        livePicture={FIXTURE_LIVE}
      />
    </div>
  );
}

/** Where those came from, each over its own card as the reach shows it: the hand of FROM_FIXTURES
 * at rest, the pointer on that card's middle as the product measures it — the card up whole, and
 * above it where it came from. */
export function CardsFromPlate({ reach }: { readonly reach: string }): ReactElement {
  const layout = layoutCards(FROM_FIXTURES.length, PLATE, CARDS_LINE_RIGHT);
  const slot = layout.slots[FROM_FIXTURES.findIndex((card) => card.id === reach)];
  const lifts = reachLift(layout.slots, slot === undefined ? null : slot.x + CARD_W / 2);
  return (
    <div className="vf-ds-cards-plate" data-state="from" data-reach={reach}>
      <CardsView
        cards={FROM_FIXTURES}
        layout={layout}
        lifts={lifts}
        reached={reachedIndex(lifts)}
        raised={false}
        focus={-1}
        held={null}
        arriving={NONE}
        carried={null}
        nudged={null}
        now={NOW}
        keys="mac"
        reducedMotion={false}
        win={PLATE}
      />
    </div>
  );
}

/** Faces at twice their size, by the page's light or by the Moon's: a card of every maker, a drag's three waiting ones,
 * and what another app, Settings and History deal. */
export function CardFacesPlate({
  cards,
  night = false,
}: {
  cards: readonly Card[];
  night?: boolean;
}): ReactElement {
  return (
    <div className={night ? "vf-ds-card-faces dark" : "vf-ds-card-faces"}>
      {cards.map((card) => (
        <div key={card.id} className="vf-ds-card-2x">
          <div className="vf-ds-card-2x-inner">
            <CardFace card={card} />
          </div>
        </div>
      ))}
    </div>
  );
}
