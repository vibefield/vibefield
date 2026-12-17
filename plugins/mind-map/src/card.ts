// A MAP ON ITS CARD IN THE HAND (track CF, 2026-12-16; DESIGN.md §8 "A card", an object that draws its own) — pure. The
// card is the map's own paper with the map written on it: the tree (layout-tree.ts) as the desk lays it, its leaves in
// lists, narrow and with its centre high, for a card is tall and a fan of them shows its head; each branch in its colour,
// deeper than on the desk, its hue blooming on the paper toward where it grows; its keepers ringed in the red pen. The
// same for a web: a card shows what the ideas are, not how their sheet joins them. A map of one ink is written in its pen
// and has no hues to bloom.
//
// A map too big to be read whole is cut until its smallest words read: its deepest ideas go first, then the last of the
// centre's. A folded idea's own are left out, and what an idea says is cut to a line or two. Nothing is counted: a card
// says what a map is.

import type {
  AgentReadApi,
  CardDrawing,
  CardMark,
  HandMetrics,
  RGB,
} from "@vibefield/plugin-sdk/desk";
import { stringProp } from "@vibefield/plugin-sdk/desk";
import { mapOf } from "./agent";
import { branchColours, fromOklch } from "./colours";
import type { Pt } from "./geometry";
import { CARD, EM, HUE, MAP_HAND, TREE_RANK } from "./law";
import { layoutTree } from "./layout-tree";
import type { Laid, Measured } from "./measure";
import { type Idea, ideaOf, isBlank, type MindMap, order, setOwnText } from "./model";
import { oneLine } from "./outline";
import { curveEnds, ringLine, ringOf } from "./strokes";
import { madeMapLook } from "./theme";

/** An idea's words as a card has room for them: whole, or cut at a space (or where there is none) and said to go on. */
function head(words: string, most: number): string {
  if (words.length <= most) return words;
  const cut = words.slice(0, most - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > most / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The map cut to its ideas no deeper than `depth`, the centre's first `most`, what is folded or says nothing left out. */
function cutTo(map: MindMap, depth: number, most: number): MindMap {
  const ideas = new Map<number, Idea>();
  const says = (id: number): boolean => {
    const idea = ideaOf(map, id);
    return oneLine(idea.ink.text) !== "" || idea.kids.length > 0;
  };
  const take = (id: number, at: number): void => {
    const was = ideaOf(map, id);
    const kids =
      at >= depth || was.fold
        ? []
        : was.kids.filter(says).slice(0, at === 0 ? most : was.kids.length);
    const idea: Idea = { ...was, kids };
    setOwnText(idea, head(oneLine(was.ink.text), at === 0 ? CARD.words.centre : CARD.words.idea));
    ideas.set(id, idea);
    for (const k of kids) take(k, at + 1);
  };
  take(map.root, 0);
  return { ideas, root: map.root, next: map.next };
}

/** The map's cuts, from the whole of it down to its centre and one idea. */
function* cuts(map: MindMap): Generator<MindMap> {
  for (let depth = TREE_RANK.length - 1; depth >= 1; depth -= 1)
    yield cutTo(map, depth, CARD.branches);
  for (let most = CARD.branches - 1; most >= 1; most -= 1) yield cutTo(map, 1, most);
}

/** A point of the laid map on the card: `s` card units a sheet unit, then (`x`, `y`). */
interface Fit {
  readonly s: number;
  readonly x: number;
  readonly y: number;
}

/** A map laid, its keepers' rings with it, and where it stands on the card. */
interface Placed {
  readonly map: MindMap;
  readonly laid: Laid;
  readonly rings: ReadonlyMap<number, { readonly line: readonly Pt[]; readonly width: number }>;
  readonly fit: Fit;
}

/** As large as its room takes it, whole, its centre's words where a fan shows them. */
function fitOf(laid: Laid, centre: Measured, rings: Placed["rings"]): Fit {
  let { x0, y0, x1, y1 } = laid.box;
  for (const { line } of rings.values())
    for (const [x, y] of line) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  const { room } = CARD;
  const half = centre.h / 2;
  const s = Math.min(
    CARD.em / EM,
    (room.x1 - room.x0) / (x1 - x0),
    (room.y1 - room.y0) / (y1 - y0),
    (CARD.foot - room.y0) / (half - y0),
  );
  const highest = room.y0 - y0 * s;
  const lowest = Math.min(CARD.foot - half * s, room.y1 - y1 * s);
  return {
    s,
    x: (room.x0 + room.x1) / 2 - ((x0 + x1) / 2) * s,
    y: Math.max(highest, Math.min(lowest, CARD.centre)),
  };
}

/** Where a map's ideas wrap, sheet units at the hand's own size: at its longest word, within what a card can hold. */
function wrapOf(map: MindMap, hand: HandMetrics): number {
  const [least, most] = CARD.wrap;
  let longest: number = least;
  for (const { ink } of map.ideas.values())
    for (const word of ink.text.split(" ")) {
      let wide = 0;
      for (const ch of word) wide += hand.advance(ch);
      longest = Math.max(longest, wide);
    }
  // each letter strays from its size by as much as the hand's own jitter: the word as written fits too
  return Math.min(most, longest * (1 + MAP_HAND.jitter.scale)) * EM;
}

/** The most of the map that reads on a card, laid and placed. */
function place(map: MindMap, hand: HandMetrics): Placed | null {
  let placed: Placed | null = null;
  for (const cut of cuts(map)) {
    if (cut.ideas.size > CARD.ideas) continue;
    const laid = layoutTree(cut, hand, {
      lists: "list",
      wrap: wrapOf(cut, hand),
      stand: CARD.stand,
    });
    const rings = new Map<number, { line: readonly Pt[]; width: number }>();
    let least = Number.POSITIVE_INFINITY;
    for (const [id, m] of laid.measured) {
      least = Math.min(least, m.k * EM);
      if (!ideaOf(cut, id).ring || m.ink.text === "") continue;
      const ring = ringOf(id, m, laid.at.get(id) as Pt);
      rings.set(id, { line: ringLine(ring), width: 2 * ring.hw });
    }
    const fit = fitOf(laid, laid.measured.get(cut.root) as Measured, rings);
    placed = { map: cut, laid, rings, fit };
    if (least * fit.s >= CARD.least) break;
  }
  return placed;
}

/** What a map's card shows, or null for its still: a map with nothing written on it yet. */
export function mapCard(api: AgentReadApi, hand: HandMetrics): CardDrawing | null {
  const map = mapOf(api);
  // the host's pens, as the desk the map lies on last gave them
  const look = madeMapLook();
  const placed = isBlank(map) || look === undefined ? null : place(map, hand);
  if (placed === null || look === undefined) return null;
  const { laid, rings, fit } = placed;

  const coloured = stringProp(api.props(), "colour", "branch") !== "ink";
  const pen =
    look.pens[stringProp(api.props(), "pen", "ball")] ?? (Object.values(look.pens)[0] as RGB);
  const own = pen.map((channel) => channel * CARD.pen) as unknown as RGB;
  const colours = branchColours(map, CARD.tones);
  const red = look.pens["red"] ?? own;
  /** An idea's hue as light and as strong as `tone` says; the centre's is the first branch's. */
  const hued = ([l, c]: readonly [number, number], id: number): RGB =>
    fromOklch(l, c, colours.hue.get(id) ?? HUE.start);

  const on = ([x, y]: Pt): Pt => [x * fit.s + fit.x, y * fit.s + fit.y];
  const stroke = (points: readonly Pt[], width: number, ink: RGB): CardMark => ({
    as: "stroke",
    points: points.map(on),
    width: Math.max(CARD.stroke, width * fit.s),
    ink,
  });
  const marks: CardMark[] = [];
  const curves = new Map(laid.curves.map((c) => [c.id, c]));
  // as the pen writes a map: the curve to an idea just before its words, a keeper's ring just after
  for (const id of order(placed.map)) {
    const m = laid.measured.get(id) as Measured;
    const [cx, cy] = laid.at.get(id) as Pt;
    const curve = curves.get(id);
    if (curve !== undefined) {
      const [from, to] = curveEnds(curve);
      marks.push(stroke(curve.pts, from + to, coloured ? hued(CARD.line, id) : own));
    }
    const ink = !coloured
      ? [own]
      : id === map.root
        ? colours.centre
        : [colours.word.get(id) as RGB];
    for (const line of m.L.lines) {
      const text = m.ink.text.slice(line.start, line.end).trimEnd();
      if (text === "") continue;
      // a line that wrapped is as wide as its space too, which is not written
      const spaces = line.end - line.start - text.length;
      const wide = line.width - spaces * hand.advance(" ") * m.k * EM;
      const [x, y] = on([cx - m.cx + wide / 2, cy - m.cy + line.y]);
      marks.push({ as: "words", text, x, y, size: m.k * EM * fit.s, ink });
    }
    const ring = rings.get(id);
    if (ring !== undefined) marks.push(stroke(ring.line, ring.width, red));
  }
  if (!coloured) return { marks };

  const branches = ideaOf(placed.map, map.root).kids;
  const hues = branches.map((id) => {
    const [x, y] = laid.at.get(id) as Pt;
    return { angle: (Math.atan2(y, x) * 180) / Math.PI, colour: hued(CARD.bloom, id) };
  });
  // a centre with nothing round it yet blooms in its own colour
  if (hues.length === 0) hues.push({ angle: 0, colour: hued(CARD.bloom, map.root) });
  return { marks, bloom: { x: fit.x, y: fit.y, hues } };
}
