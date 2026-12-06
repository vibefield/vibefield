// WHAT IS DONE TO A MAP — every change a person, a paste or an agent makes, as a function on a working copy
// (`cloneMap`): the caller writes the copy's cell as one transaction, one undo step. Pure. The conventions are the
// mind-map apps' own (the design's check of six of them): a new idea is made under, after, before or over the one
// selected; an idea is taken away with what stands under it, or alone, its ideas moving up into its place; ideas move
// among the ones beside them, out a level, or onto another idea; a branch is copied beside itself, or laid from a
// clipboard's pieces, written again in a fresh hand.

import {
  highlightOf,
  type InkValue,
  lift,
  mark,
  paste,
  strikeOf,
  underlineOf,
} from "@vibefield/plugin-sdk/desk";
import { IDEA_TEXT_MAX, MAP_IDEAS_MAX } from "./ids";
import { addIdea, type Idea, ideaOf, isCount, isUnder, type MindMap } from "./model";
import type { Piece } from "./outline";

/** The fields of a letter's mark a map's words take from a key, and the ring an idea takes whole. */
export type MarkField = "underline" | "strike" | "highlight";

const has = (map: MindMap, id: number): boolean => map.ideas.has(id) && !isCount(id);
/** An idea's words as a status line says them. */
export const quote = (map: MindMap, id: number): string => {
  const t = map.ideas.get(id)?.ink.text ?? "";
  return `“${t === "" ? "…" : t.length <= 40 ? t : `${t.slice(0, 39)}…`}”`;
};

/** The ideas of `ids` no other of them holds: a branch is copied, moved or taken away once. */
export function topsOf(map: MindMap, ids: readonly number[]): number[] {
  const set = new Set(ids);
  return ids.filter((id) => {
    for (let p = map.ideas.get(id)?.parent ?? 0; p !== 0; p = map.ideas.get(p)?.parent ?? 0)
      if (set.has(p)) return false;
    return true;
  });
}

/** A list's first idea starts no list of its own: the break an idea carried into first place is dropped. */
function settle(map: MindMap, pid: number): void {
  const first = map.ideas.get(pid)?.kids[0];
  if (first !== undefined) ideaOf(map, first).brk = false;
}

/** Is the map full (a new idea would pass the most a map holds)? */
export const isFull = (map: MindMap, more = 1): boolean => map.ideas.size + more > MAP_IDEAS_MAX;

// ------------------------------------------------------------------------------------------------------ new ideas

/** A new idea after `id` among the ideas beside it (under the centre when `id` is the centre). Its id. */
export function addAfter(map: MindMap, id: number, seed: number): number {
  const i = ideaOf(map, id);
  if (i.parent === 0) return addUnder(map, id, seed);
  const kids = ideaOf(map, i.parent).kids;
  return addIdea(map, i.parent, seed, kids.indexOf(id) + 1).id;
}
/** A new idea before `id`: a list that began at `id` begins at the new one. */
export function addBefore(map: MindMap, id: number, seed: number): number {
  const i = ideaOf(map, id);
  if (i.parent === 0) return addUnder(map, id, seed, 0);
  const kids = ideaOf(map, i.parent).kids;
  const n = addIdea(map, i.parent, seed, kids.indexOf(id));
  if (i.brk) {
    n.brk = true;
    i.brk = false;
  }
  return n.id;
}
/** A new idea under `id` (last, or at `at`); a folded idea unfolds to show it. */
export function addUnder(map: MindMap, id: number, seed: number, at?: number): number {
  const i = ideaOf(map, id);
  if (i.fold) i.fold = false;
  return addIdea(map, id, seed, at).id;
}
/** A new idea OVER `id`: in its place, `id` under it. Undefined for the centre (nothing stands over it). */
export function addOver(map: MindMap, id: number, seed: number): number | undefined {
  const i = ideaOf(map, id);
  if (i.parent === 0) return undefined;
  const parent = ideaOf(map, i.parent);
  const n = addIdea(map, parent.id, seed, parent.kids.indexOf(id));
  parent.kids.splice(parent.kids.indexOf(id), 1);
  n.kids.push(id);
  i.parent = n.id;
  n.brk = i.brk;
  i.brk = false;
  return n.id;
}
/** A new LIST starts at `id` (↩ on an empty idea): only among leaves, and never at a list's first idea. */
export function newList(map: MindMap, id: number): boolean {
  const i = ideaOf(map, id);
  const kids = i.parent === 0 ? [] : ideaOf(map, i.parent).kids;
  const at = kids.indexOf(id);
  if (at <= 0 || i.brk || i.kids.length > 0) return false;
  if (ideaOf(map, kids[at - 1] as number).kids.length > 0) return false;
  i.brk = true;
  return true;
}
/** `id` out a level: after its parent, among its parent's own. False for the centre's ideas and the centre. */
export function outdent(map: MindMap, id: number): boolean {
  const i = ideaOf(map, id);
  if (i.parent === 0) return false;
  const parent = ideaOf(map, i.parent);
  if (parent.parent === 0) return false;
  parent.kids.splice(parent.kids.indexOf(id), 1);
  const gp = ideaOf(map, parent.parent);
  gp.kids.splice(gp.kids.indexOf(parent.id) + 1, 0, id);
  i.parent = gp.id;
  i.brk = false;
  settle(map, parent.id);
  return true;
}

// ----------------------------------------------------------------------------------------------------- taking away

/** Take one idea away, its ideas lifted into its place. Answers the idea to select next, or undefined for the centre. */
export function removeIdea(map: MindMap, id: number): number | undefined {
  const i = map.ideas.get(id);
  if (i === undefined || i.parent === 0) return undefined;
  const parent = ideaOf(map, i.parent);
  const at = parent.kids.indexOf(id);
  parent.kids.splice(at, 1, ...i.kids);
  for (const k of i.kids) ideaOf(map, k).parent = parent.id;
  const after = parent.kids[at];
  if (i.brk && after !== undefined) ideaOf(map, after).brk = true;
  map.ideas.delete(id);
  settle(map, parent.id);
  if (i.kids.length > 0) return i.kids[0];
  if (at > 0) return parent.kids[at - 1];
  return after ?? parent.id;
}

/** What a taking-away did: the idea to select next, how many went, and how many of those were chosen. */
export interface Taken {
  readonly next: number;
  readonly gone: number;
  readonly tops: number;
  readonly first: number;
}
/** Take ideas away with everything under them. Undefined when none can go (the centre stays). */
export function takeBranches(map: MindMap, ids: readonly number[]): Taken | undefined {
  const keep = topsOf(
    map,
    ids.filter((id) => has(map, id)),
  ).filter((id) => ideaOf(map, id).parent !== 0);
  const first = keep[0];
  if (first === undefined) return undefined;
  const parent = ideaOf(map, ideaOf(map, first).parent);
  const at = parent.kids.indexOf(first);
  let gone = 0;
  const drop = (k: number): void => {
    for (const c of ideaOf(map, k).kids) drop(c);
    map.ideas.delete(k);
    gone += 1;
  };
  for (const id of keep) {
    const i = ideaOf(map, id);
    const p = ideaOf(map, i.parent);
    const k = p.kids.indexOf(id);
    p.kids.splice(k, 1);
    const after = p.kids[k];
    if (i.brk && after !== undefined) ideaOf(map, after).brk = true;
    drop(id);
    settle(map, p.id);
  }
  const before = at > 0 ? parent.kids[at - 1] : undefined;
  return { next: before ?? parent.kids[at] ?? parent.id, gone, tops: keep.length, first };
}
/** Take only these ideas away: what stood under each moves up into its place. Undefined when none can go. */
export function takeOnly(
  map: MindMap,
  ids: readonly number[],
): { readonly next: number; readonly lifted: number; readonly gone: number } | undefined {
  const own = ids.filter((id) => has(map, id) && ideaOf(map, id).parent !== 0);
  if (own.length === 0) return undefined;
  let lifted = 0;
  let next: number | undefined;
  let gone = 0;
  for (const id of own) {
    const i = map.ideas.get(id);
    if (i === undefined) continue;
    lifted += i.kids.length;
    const r = removeIdea(map, id);
    gone += 1;
    if (next === undefined) next = r;
  }
  return { next: next !== undefined && map.ideas.has(next) ? next : map.root, lifted, gone };
}

// ---------------------------------------------------------------------------------------------------------- moving

/**
 * Up (−1) or down (1) among the ideas beside them, each a place, a run of them together. A list's break stays where it
 * stood. False when nothing can move (they are first, or last, or the centre).
 */
export function moveAmong(map: MindMap, ids: readonly number[], d: -1 | 1): boolean {
  const own = ids.filter((id) => has(map, id) && ideaOf(map, id).parent !== 0);
  if (own.length === 0) return false;
  const set = new Set(own);
  let moved = false;
  const plan = [...new Set(own.map((id) => ideaOf(map, id).parent))].map((pid) => {
    const order = ideaOf(map, pid).kids.slice();
    const brk = order.map((k) => ideaOf(map, k).brk);
    const swap = (a: number, b: number): void => {
      const t = order[a] as number;
      order[a] = order[b] as number;
      order[b] = t;
      moved = true;
    };
    if (d < 0) {
      for (let i = 1; i < order.length; i += 1)
        if (set.has(order[i] as number) && !set.has(order[i - 1] as number)) swap(i - 1, i);
    } else
      for (let i = order.length - 2; i >= 0; i -= 1)
        if (set.has(order[i] as number) && !set.has(order[i + 1] as number)) swap(i + 1, i);
    return { pid, order, brk };
  });
  if (!moved) return false;
  for (const p of plan) {
    ideaOf(map, p.pid).kids = p.order;
    p.order.forEach((k, n) => {
      ideaOf(map, k).brk = p.brk[n] as boolean;
    });
  }
  return true;
}

/** Fold or unfold: each idea with ideas under it folds, or each unfolds, as `lead` goes. How many, and which way; undefined: none can. */
export function foldMany(
  map: MindMap,
  ids: readonly number[],
  lead: number,
): { readonly folded: boolean; readonly n: number } | undefined {
  const withKids = ids.filter((id) => has(map, id) && ideaOf(map, id).kids.length > 0);
  const first = withKids[0];
  if (first === undefined) return undefined;
  const led = map.ideas.get(lead);
  const by = led !== undefined && led.kids.length > 0 ? led : ideaOf(map, first);
  const want = !by.fold;
  for (const id of withKids) ideaOf(map, id).fold = want;
  return { folded: want, n: withKids.length };
}

/** Where a drop goes: under an idea (last), or before or after it among its family. */
export interface Drop {
  readonly id: number;
  readonly where: "under" | "before" | "after";
}

/** May these ideas be dropped there (never on themselves, under their own branch, or beside the centre)? */
export function canDrop(map: MindMap, ids: readonly number[], o: Drop): boolean {
  const own = topsOf(
    map,
    ids.filter((id) => has(map, id) && ideaOf(map, id).parent !== 0),
  );
  const t = map.ideas.get(o.id);
  if (own.length === 0 || t === undefined || isCount(o.id)) return false;
  if (own.some((id) => isUnder(map, o.id, id))) return false;
  return (o.where === "under" ? o.id : t.parent) !== 0;
}

/**
 * A DROP: the ideas go under `o.id` (last), or before or after it among its family. `copy` leaves them where they are
 * and lays a copy there, written again. Answers the ideas now there and, for a copy, each with the idea it copies;
 * undefined when there is nowhere to put them.
 */
export function dropTo(
  map: MindMap,
  ids: readonly number[],
  o: Drop,
  copy: boolean,
  fresh: () => number,
): { readonly made: number[]; readonly pairs: [number, number][] } | undefined {
  if (!canDrop(map, ids, o)) return undefined;
  const own = topsOf(
    map,
    ids.filter((id) => has(map, id) && ideaOf(map, id).parent !== 0),
  );
  const t = ideaOf(map, o.id);
  const pid = o.where === "under" ? o.id : t.parent;
  const par = ideaOf(map, pid);
  if (par.fold) par.fold = false;
  const pairs: [number, number][] = [];
  if (copy) {
    const at =
      o.where === "under" ? undefined : par.kids.indexOf(o.id) + (o.where === "after" ? 1 : 0);
    const laid = layTrees(
      map,
      pid,
      own.map((id) => treeOf(map, id)),
      at,
      fresh,
      pairs,
    );
    return { made: laid.made, pairs };
  }
  for (const id of own) {
    const i = ideaOf(map, id);
    const p = ideaOf(map, i.parent);
    const k = p.kids.indexOf(id);
    p.kids.splice(k, 1);
    const after = p.kids[k];
    if (i.brk && after !== undefined) ideaOf(map, after).brk = true;
    i.brk = false;
    settle(map, p.id);
  }
  let at =
    o.where === "under" ? par.kids.length : par.kids.indexOf(o.id) + (o.where === "after" ? 1 : 0);
  // a list that began at the idea they are put before now begins at the first of them
  if (o.where === "before" && t.brk) {
    ideaOf(map, own[0] as number).brk = true;
    t.brk = false;
  }
  for (const id of own) {
    par.kids.splice(at, 0, id);
    at += 1;
    ideaOf(map, id).parent = pid;
  }
  settle(map, pid);
  return { made: own, pairs };
}

// ------------------------------------------------------------------------------------------------ lifting and laying

/** An idea and what stands under it as a piece: its words and their marks (the seeds stay behind: a paste is written again). */
export function treeOf(map: MindMap, id: number, only = false): Piece {
  const i = ideaOf(map, id);
  const piece = lift(i.ink, 0, i.ink.text.length);
  return {
    src: id,
    text: piece.text,
    marks: piece.marks,
    ring: i.ring,
    fold: !only && i.fold && i.kids.length > 0,
    brk: i.brk,
    kids: only ? [] : i.kids.map((k) => treeOf(map, k)),
  };
}

/**
 * Lay pieces as ideas under `under` (at `index` among its ideas, else last), each written in a fresh hand with its marks
 * laid over it; `pairs` gets [the idea it was lifted from, the new idea]. A map takes no more than it holds: the rest are
 * left out. Answers the top ones and how many were laid.
 */
export function layTrees(
  map: MindMap,
  under: number,
  trees: readonly Piece[],
  index: number | undefined,
  fresh: () => number,
  pairs?: [number, number][],
): { readonly made: number[]; readonly count: number } {
  const made: number[] = [];
  let count = 0;
  const lay = (t: Piece, p: number, at: number | undefined, top: boolean): number | undefined => {
    if (isFull(map)) return undefined;
    const n = addIdea(map, p, fresh(), at);
    count += 1;
    const text = t.text.replace(/\s*\n\s*/g, " ").slice(0, IDEA_TEXT_MAX);
    n.ink = paste(n.ink, 0, 0, { text, marks: t.text === text ? t.marks : "" }, fresh);
    if (t.strike === true) n.ink = mark(n.ink, 0, n.ink.text.length, { strike: true });
    n.ring = t.ring;
    n.brk = top ? false : t.brk;
    if (pairs !== undefined && t.src !== undefined) pairs.push([t.src, n.id]);
    for (const k of t.kids) lay(k, n.id, undefined, false);
    settle(map, n.id);
    n.fold = t.fold && n.kids.length > 0;
    return n.id;
  };
  let at = index;
  for (const t of trees) {
    const id = lay(t, under, at, true);
    if (id !== undefined) made.push(id);
    if (at !== undefined) at += 1;
  }
  return { made, count };
}

/** Each idea copied beside itself with what stands under it, written again. The copies; undefined when none can be. */
export function duplicate(
  map: MindMap,
  ids: readonly number[],
  fresh: () => number,
): number[] | undefined {
  const own = topsOf(
    map,
    ids.filter((id) => has(map, id)),
  ).filter((id) => ideaOf(map, id).parent !== 0);
  if (own.length === 0) return undefined;
  const made: number[] = [];
  for (const id of own) {
    const i = ideaOf(map, id);
    const at = ideaOf(map, i.parent).kids.indexOf(id) + 1;
    made.push(...layTrees(map, i.parent, [treeOf(map, id)], at, fresh).made);
  }
  return made;
}

// ----------------------------------------------------------------------------------------------------------- marks

/** Does every letter of [from, to) carry `field` (a toggle's state)? False for no letter at all. */
export function everyLetter(ink: InkValue, from: number, to: number, field: MarkField): boolean {
  let any = false;
  for (let k = from; k < to; k += 1) {
    const ch = ink.text[k];
    if (ch === " " || ch === "\n") continue;
    any = true;
    const m = ink.marks[k] ?? 0;
    const v =
      field === "underline" ? underlineOf(m) : field === "strike" ? strikeOf(m) : highlightOf(m);
    if (v === 0) return false;
  }
  return any;
}

const changeOf = (field: MarkField, on: boolean) =>
  field === "highlight"
    ? ({ highlight: on ? "yellow" : null } as const)
    : field === "strike"
      ? { strike: on }
      : { underline: on };

/** A mark over [from, to) of one idea's words: on, or off when every letter there has it. False for no words. */
export function markRange(idea: Idea, from: number, to: number, field: MarkField): boolean {
  if (idea.ink.text.length === 0 || to <= from) return false;
  idea.ink = mark(idea.ink, from, to, changeOf(field, !everyLetter(idea.ink, from, to, field)));
  return true;
}
/** A mark on several ideas' whole words: on all of them, or off all of them when every one has it. How many, and which way. */
export function markIdeas(
  map: MindMap,
  ids: readonly number[],
  field: MarkField,
): { readonly on: boolean; readonly n: number } | undefined {
  const own = ids
    .filter((id) => has(map, id) && ideaOf(map, id).ink.text.length > 0)
    .map((id) => ideaOf(map, id));
  if (own.length === 0) return undefined;
  const on = !own.every((i) => everyLetter(i.ink, 0, i.ink.text.length, field));
  for (const i of own) i.ink = mark(i.ink, 0, i.ink.text.length, changeOf(field, on));
  return { on, n: own.length };
}
/** A ring round several ideas: on all of them, or off all of them when every one is ringed. */
export function ringIdeas(
  map: MindMap,
  ids: readonly number[],
): { readonly on: boolean; readonly n: number } | undefined {
  const own = ids
    .filter((id) => has(map, id) && ideaOf(map, id).ink.text.length > 0)
    .map((id) => ideaOf(map, id));
  if (own.length === 0) return undefined;
  const on = !own.every((i) => i.ring);
  for (const i of own) i.ring = on;
  return { on, n: own.length };
}
