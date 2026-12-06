// THE MAP — a mind map's ideas (WW-D1): every idea is its own thing with its OWN INK, the kit's ink value (its words,
// each letter's seed and each letter's marks), held by its parent in order. `brk` says an idea starts a new LIST among
// its leaf siblings (WW-D3), `ring` that it is a keeper (WW-D5), `fold` that its ideas are folded away.
//
// THE CELL. The kit gives a plugin kind its own props and no entities of its own yet, so the whole map is ONE cell of
// the object — the string prop `map` — and every change to a map is that cell written whole in one transaction. Inside
// it each idea keeps its own row: `[id, parent, flags, seed, text, seeds, marks]`, the rows in outline order (an idea
// after its parent, siblings in their order), so the tree is read back from the rows alone. An idea's `seed` is its own
// hand: a letter with no stored seed is written in it (`glyphSeed(seed, index)`, the kit's rule for a sheet), so words an
// agent or a paste lays cost no stored seeds until they are typed in. The reader is tolerant: a row it cannot read is
// left out with everything under it, and a cell it cannot read at all is a blank map.
//
// Pure: no GPU, no DOM, no clock. A fresh seed is the caller's (`fresh`), so a test's map is the same hand each time.

import {
  encodeMarks,
  encodeSeeds,
  glyphSeed,
  type InkValue,
  inkOf,
  replace,
} from "@vibefield/plugin-sdk/desk";

/** One idea of a map. */
export interface Idea {
  readonly id: number;
  /** The idea it stands under; 0 for the centre. */
  parent: number;
  /** Its own ideas, in order. */
  kids: number[];
  brk: boolean;
  ring: boolean;
  fold: boolean;
  /** Its own hand: the seed of a letter that stores none. */
  seed: number;
  ink: InkValue;
  /** A fold's COUNT (the view's alone, `viewOf`): how many ideas the idea it stands under holds. */
  count?: number;
}

/** A map: its ideas by id, its centre, and the next id it gives. */
export interface MindMap {
  readonly ideas: Map<number, Idea>;
  root: number;
  next: number;
}

/** The cell's version this build writes. */
export const MAP_CELL_VERSION = 1;

const FLAG = { brk: 1, ring: 2, fold: 4 } as const;

/** An ink of no words in the hand `seed`. */
export const blankInk = (seed: number): InkValue => inkOf({ text: "", seeds: "", marks: "" }, seed);

/** The centre's id in a map that was never written. */
export const FIRST_ID = 1;

/** A map never written: one empty centre, in the sheet's own hand. */
export function blankMap(sheetSeed: number): MindMap {
  const seed = sheetSeed | 0;
  const ideas = new Map<number, Idea>();
  ideas.set(FIRST_ID, {
    id: FIRST_ID,
    parent: 0,
    kids: [],
    brk: false,
    ring: false,
    fold: false,
    seed,
    ink: blankInk(seed),
  });
  return { ideas, root: FIRST_ID, next: FIRST_ID + 1 };
}

/** The idea `id` of `map`; a map never names an idea it does not hold, so a miss is the caller's error. */
export function ideaOf(map: MindMap, id: number): Idea {
  const idea = map.ideas.get(id);
  if (idea === undefined) throw new Error(`mind-map: no idea ${id}`);
  return idea;
}

/** A new idea under `parent` at place `at` among its ideas (the end by default), with no words yet. */
export function addIdea(map: MindMap, parent: number, seed: number, at?: number): Idea {
  const id = map.next;
  map.next += 1;
  const idea: Idea = {
    id,
    parent,
    kids: [],
    brk: false,
    ring: false,
    fold: false,
    seed: seed | 0,
    ink: blankInk(seed | 0),
  };
  map.ideas.set(id, idea);
  if (parent !== 0) {
    const kids = ideaOf(map, parent).kids;
    kids.splice(at === undefined ? kids.length : Math.max(0, Math.min(kids.length, at)), 0, id);
  } else map.root = id;
  return idea;
}

/** An idea's words set whole (an agent's, a paste's): the kit's `replace` — every letter written in a fresh hand. */
export function setText(idea: Idea, text: string, fresh: () => number): void {
  idea.ink = replace(idea.ink, 0, idea.ink.text.length, text, fresh);
}

/** An idea's words set whole in ITS OWN hand: no seed is stored (the letters take the idea's seed by their place). */
export function setOwnText(idea: Idea, text: string, marks = ""): void {
  idea.ink = inkOf({ text, seeds: "", marks }, idea.seed);
}

/** How deep an idea stands: 0 the centre. */
export function depthOf(map: MindMap, id: number): number {
  let d = 0;
  let i = map.ideas.get(id);
  while (i !== undefined && i.parent !== 0) {
    d += 1;
    i = map.ideas.get(i.parent);
  }
  return d;
}

/** The ideas in outline order (the order words arrive in). */
export function order(map: MindMap): number[] {
  const out: number[] = [];
  const walk = (id: number): void => {
    out.push(id);
    for (const k of ideaOf(map, id).kids) walk(k);
  };
  if (map.root !== 0 && map.ideas.has(map.root)) walk(map.root);
  return out;
}

/** Is `id` the idea `under`, or an idea anywhere under it? */
export function isUnder(map: MindMap, id: number, under: number): boolean {
  let i = map.ideas.get(id);
  while (i !== undefined) {
    if (i.id === under) return true;
    i = i.parent === 0 ? undefined : map.ideas.get(i.parent);
  }
  return false;
}

/** How many ideas stand under an idea, at every depth. */
export function countUnder(map: MindMap, id: number): number {
  let n = 0;
  const walk = (k: number): void => {
    for (const c of ideaOf(map, k).kids) {
      n += 1;
      walk(c);
    }
  };
  walk(id);
  return n;
}

/** A copy a change is made on: every idea its own object, the inks shared (an ink is never changed in place). */
export function cloneMap(map: MindMap): MindMap {
  const ideas = new Map<number, Idea>();
  for (const [id, i] of map.ideas) ideas.set(id, { ...i, kids: i.kids.slice() });
  return { ideas, root: map.root, next: map.next };
}

// ---------------------------------------------------------------------------------------------------------------------
// FOLDS: a folded idea shows none of its ideas, only how many there are, written after it as a word of its own ("+12").
// The layout and the sheet are made from this VIEW of the map; the map keeps everything. A count is laid as an idea
// under its idea, at FOLD_BASE + the idea's id.
// ---------------------------------------------------------------------------------------------------------------------

export const FOLD_BASE = 1 << 24;
export const isCount = (id: number): boolean => id >= FOLD_BASE;
/** The idea a count stands under. */
export const countOf = (id: number): number => id - FOLD_BASE;

/** The map as the sheet shows it, and the map it shows. */
export interface MapView extends MindMap {
  /** The whole map (itself when nothing is folded). */
  readonly full: MindMap;
}

const countInks = new Map<string, InkValue>();
/** A count's words, in a hand of its own (from its idea and its number: a new number is written afresh). */
function countInk(cid: number, n: number): InkValue {
  const key = `${cid}|${n}`;
  let ink = countInks.get(key);
  if (ink === undefined) {
    ink = inkOf({ text: `+${n}`, seeds: "", marks: "" }, (Math.imul(cid, 31) + n * 7 + 3) | 0);
    if (countInks.size > 4096) countInks.clear();
    countInks.set(key, ink);
  }
  return ink;
}

/**
 * The map as the sheet shows it: a folded idea's ideas left out, its count under it. An idea's object is shared with the
 * map (read only); a folded one is a copy whose one idea is its count.
 */
export function viewOf(map: MindMap): MapView {
  let any = false;
  for (const i of map.ideas.values())
    if (i.fold && i.kids.length > 0) {
      any = true;
      break;
    }
  if (!any) return { ideas: map.ideas, root: map.root, next: map.next, full: map };
  const ideas = new Map<number, Idea>();
  const walk = (id: number): void => {
    const i = ideaOf(map, id);
    if (i.fold && i.kids.length > 0) {
      const cid = FOLD_BASE + id;
      const n = countUnder(map, id);
      ideas.set(id, { ...i, kids: [cid] });
      ideas.set(cid, {
        id: cid,
        parent: id,
        kids: [],
        brk: false,
        ring: false,
        fold: false,
        seed: 0,
        ink: countInk(cid, n),
        count: n,
      });
      return;
    }
    ideas.set(id, i);
    for (const k of i.kids) walk(k);
  };
  if (map.root !== 0 && map.ideas.has(map.root)) walk(map.root);
  return { ideas, root: map.root, next: map.next, full: map };
}

/** Is `id` shown (no idea above it folded)? */
export function isShown(map: MindMap, id: number): boolean {
  let i = map.ideas.get(id);
  if (i === undefined) return false;
  while (i.parent !== 0) {
    const p = map.ideas.get(i.parent);
    if (p === undefined) return false;
    if (p.fold) return false;
    i = p;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// the cell
// ---------------------------------------------------------------------------------------------------------------------

/** One idea's row as the cell keeps it: the seeds an idea stores are those its own hand would not give. */
interface Row {
  readonly seed: number;
  readonly text: string;
  readonly seeds: string;
  readonly marks: string;
}

/** An ink's row as this build encodes it, and (for an ink read from a cell) as the cell had it. */
const rows = new WeakMap<InkValue, Row>();
const raws = new WeakMap<InkValue, Row>();
const sameRow = (a: Row | undefined, b: Row): boolean =>
  a !== undefined &&
  a.seed === b.seed &&
  a.text === b.text &&
  a.seeds === b.seeds &&
  a.marks === b.marks;

/** The seeds an idea stores: its letters' seeds up to the last one its own hand would not give (the rest are derived). */
function storedSeeds(ink: InkValue, seed: number): string {
  let last = -1;
  for (let i = ink.seeds.length - 1; i >= 0; i -= 1)
    if ((ink.seeds[i] as number) !== glyphSeed(seed, i)) {
      last = i;
      break;
    }
  return last < 0 ? "" : encodeSeeds(ink.seeds.slice(0, last + 1));
}

function rowOf(idea: Idea): Row {
  const had = rows.get(idea.ink);
  if (had !== undefined && had.seed === idea.seed) return had;
  const row: Row = {
    seed: idea.seed,
    text: idea.ink.text,
    seeds: storedSeeds(idea.ink, idea.seed),
    marks: encodeMarks(idea.ink.marks),
  };
  rows.set(idea.ink, row);
  return row;
}

/** The map as its cell: the rows in outline order, each trimmed of its empty tail. */
export function encodeMap(map: MindMap): string {
  const out: unknown[] = [];
  for (const id of order(map)) {
    const i = ideaOf(map, id);
    const r = rowOf(i);
    const flags = (i.brk ? FLAG.brk : 0) | (i.ring ? FLAG.ring : 0) | (i.fold ? FLAG.fold : 0);
    const row: unknown[] = [i.id, i.parent, flags, i.seed, r.text, r.seeds, r.marks];
    while (row.length > 4 && row[row.length - 1] === "") row.pop();
    out.push(row);
  }
  return JSON.stringify({ v: MAP_CELL_VERSION, n: map.next, i: out });
}

const isId = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v < FOLD_BASE;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * A cell read as a map (`sheetSeed`: the sheet's own seed, a blank map's hand). An idea whose row is unchanged since
 * `prev` keeps `prev`'s ink object, so what was laid and written for it is found again by identity. Tolerant: an empty
 * cell, one that is no JSON, a newer version's, or one with no centre is a blank map; a row that cannot be read, repeats
 * an id or names a parent not yet read is left out, with everything under it.
 */
export function decodeMap(cell: string, sheetSeed: number, prev?: MindMap): MindMap {
  if (cell === "")
    return prev !== undefined &&
      isBlank(prev) &&
      prev.ideas.get(prev.root)?.seed === (sheetSeed | 0)
      ? prev
      : blankMap(sheetSeed);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cell);
  } catch {
    return blankMap(sheetSeed);
  }
  if (typeof parsed !== "object" || parsed === null) return blankMap(sheetSeed);
  const { v, n, i } = parsed as { v?: unknown; n?: unknown; i?: unknown };
  if (v !== MAP_CELL_VERSION || !Array.isArray(i)) return blankMap(sheetSeed);
  const ideas = new Map<number, Idea>();
  let root = 0;
  let most = 0;
  for (const raw of i) {
    if (!Array.isArray(raw)) continue;
    const [id, parent, flags, seed, text, seeds, marks] = raw as unknown[];
    if (!isId(id) || ideas.has(id)) continue;
    if (parent === 0 ? root !== 0 : !(isId(parent) && ideas.has(parent))) continue;
    const s = typeof seed === "number" && Number.isFinite(seed) ? seed | 0 : 0;
    const f = typeof flags === "number" ? flags | 0 : 0;
    const row: Row = { seed: s, text: str(text), seeds: str(seeds), marks: str(marks) };
    const was = prev?.ideas.get(id);
    let ink: InkValue;
    if (was !== undefined && (sameRow(rows.get(was.ink), row) || sameRow(raws.get(was.ink), row)))
      ink = was.ink;
    else {
      ink = inkOf({ text: row.text, seeds: row.seeds, marks: row.marks }, s);
      raws.set(ink, row);
    }
    const idea: Idea = {
      id,
      parent: parent as number,
      kids: [],
      brk: (f & FLAG.brk) !== 0,
      ring: (f & FLAG.ring) !== 0,
      fold: (f & FLAG.fold) !== 0,
      seed: s,
      ink,
    };
    ideas.set(id, idea);
    if (parent === 0) root = id;
    else (ideas.get(parent as number) as Idea).kids.push(id);
    most = Math.max(most, id);
  }
  if (root === 0) return blankMap(sheetSeed);
  const next = typeof n === "number" && Number.isSafeInteger(n) && n > most ? n : most + 1;
  return { ideas, root, next };
}

/** Is the map one that was never written: the centre alone, wordless? */
export function isBlank(map: MindMap): boolean {
  if (map.ideas.size !== 1) return false;
  const c = map.ideas.get(map.root);
  return c !== undefined && c.ink.text === "" && !c.ring;
}

/** A seeded source of seeds (a test's map, a still's: the same handwriting each time it is made). */
export function seeder(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    s ^= s >>> 13;
    return s | 0;
  };
}

/**
 * A map from an outline (a state's, a test's): two spaces a level; a line of "-" starts a new list among the leaves; a
 * trailing "*" rings the idea; a leading "+ " folds it. Each idea takes a seed from `fresh` and writes in its own hand.
 */
export function fromOutline(
  src: string,
  sheetSeed: number,
  fresh = seeder(sheetSeed * 7919 + 13),
): MindMap {
  const map: MindMap = { ideas: new Map(), root: 0, next: FIRST_ID };
  const stack: number[] = [];
  let brk = false;
  for (const raw of src.split("\n")) {
    if (raw.trim() === "") continue;
    const depth = Math.floor((raw.length - raw.trimStart().length) / 2);
    let text = raw.trim();
    if (text === "-") {
      brk = true;
      continue;
    }
    const ring = text.endsWith("*");
    if (ring) text = text.slice(0, -1).trim();
    const fold = text.startsWith("+ ");
    if (fold) text = text.slice(2).trim();
    if (depth > stack.length || (depth === 0 && map.root !== 0)) continue;
    stack.length = depth;
    const idea = addIdea(
      map,
      depth === 0 ? 0 : (stack[depth - 1] as number),
      depth === 0 ? sheetSeed : fresh(),
    );
    setOwnText(idea, text);
    idea.ring = ring;
    idea.fold = fold;
    if (brk) {
      idea.brk = true;
      brk = false;
    }
    stack[depth] = idea.id;
  }
  return map.root === 0 ? blankMap(sheetSeed) : map;
}
