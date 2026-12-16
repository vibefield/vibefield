// THE MAP'S EDITOR — what a person does to a map with the keys and the pointer, on one desk. No DOM and no GPU: it
// reads the map as it is drawn through a VIEW (the writing's), and reaches the document and the platform's field through
// PORTS (the hand's), so its whole behaviour is driven by a test as it is by the desk.
//
// A map is worked OPENED, in the hand, and nowhere else (2026-12-16): lying on the desk it is a still.
//
// THE KEYS are the mind-map apps' own (the design's check of XMind, FreeMind, Freeplane, MindNode, MindMeister and
// iThoughts). Two states, as in every one of them:
//   AN IDEA SELECTED (the contour round it, no caret): ⇥ a new idea under it · ↩ after it · ⇧↩ before it · ⌥⇥ over
//   it · typing writes over it · F2 or ⌘↩ writes in it · ⌫ takes it away with what stands under it · ⌘⌫ only it · the
//   arrows walk (its own family first) · ⌘↑ ⌘↓ move it among the ideas beside it · ⇧⇥ out a level · Space folds it ·
//   ⌘D copies it beside itself · Esc leaves the map.
//   WRITING (the caret): ↩ done, the idea stays selected · ⇥ done and a new idea under it · Esc puts back what it said
//   (a new idea goes) · ↩ on an empty idea starts a new list · ⌫ on an empty idea takes it away · the arrows are the
//   caret's.
//   NOTHING SELECTED (a click on the bare paper): no contour, and no key of an idea's does anything; an arrow selects
//   the idea last selected again, ⌘A all, and a paste goes under the centre.
//   Both: ⇧⌘E a ring · ⌘U a line under · ⇧⌘X a line through · ⇧⌘H the highlighter · ⌘Z ⇧⌘Z.
// SEVERAL ideas: ⌘-click one in or out, ⇧-click the ideas beside it, a box drawn on the bare paper (⇧ adds), ⇧ and an
// arrow, ⌘A all, ⌥⌘A the ideas under it. The last one taken LEADS: typing, ⇥ and ↩ are its; ⌫, a copy, ⌘D, Space, the
// marks and a drag are all of theirs.
// A DRAG carries the ideas selected with what stands under them: let go on an idea and they go under it, at its top or
// bottom edge before or after it; ⌥ lays a copy there, written again; on nothing they glide home.
//
// WHAT IS WRITTEN WHEN. Words being typed, and an idea just made for them, are a DRAFT: drawn at once, landed in the
// document as one step when the writing ends (↩, ⇥, a second without a key, the pen put down), so ⌘Z undoes a typing,
// never a keystroke, and an idea made and left empty leaves nothing. Every other act lands at once, one step each.

import {
  carryRun,
  type Entity,
  type InkPiece,
  type InkTypedRun,
  type InkValue,
  keepRun,
  lift,
  paste as pasteInk,
  replace,
  wordAt,
} from "@vibefield/plugin-sdk/desk";
import type { Pt } from "./geometry";
import { IDEA_TEXT_MAX } from "./ids";
import { EM, type Extent } from "./law";
import {
  cloneMap,
  countOf,
  encodeMap,
  type Idea,
  isCount,
  isShown,
  type MindMap,
  order,
} from "./model";
import {
  addAfter,
  addBefore,
  addOver,
  addUnder,
  canDrop,
  type Drop,
  dropTo,
  duplicate,
  everyLetter,
  foldMany,
  isFull,
  layTrees,
  type MarkField,
  markIdeas,
  markRange,
  moveAmong,
  newList,
  outdent,
  removeIdea,
  ringIdeas,
  takeBranches,
  takeOnly,
  topsOf,
  treeOf,
} from "./ops";
import { type ClipPiece, htmlOf, inkPieceOf, type Piece, plainOf, readPaste } from "./outline";

/** The modifier keys held: `mod` is ⌘ on a Mac and Ctrl elsewhere (the hand says which). */
export interface Mods {
  readonly shift: boolean;
  readonly alt: boolean;
  readonly mod: boolean;
}
export const NO_MODS: Mods = { shift: false, alt: false, mod: false };

/** A key press as the editor reads it. */
export interface KeyPress extends Mods {
  readonly key: string;
  readonly code: string;
}

/** A point of the pointer on the sheet: sheet units from the centre's word. */
export interface PointerAt extends Mods {
  readonly x: number;
  readonly y: number;
  /** The press's click count (1, 2, 3…); 0 on a move. */
  readonly count: number;
  /** How far a press may move and still be a click, sheet units (the hand's: a few px at the size it is read at). */
  readonly slop?: number;
}

/** What the editor reads of a map as it is drawn (the writing's doors). */
export interface EditorView {
  /** The map as the document holds it. */
  committed(e: Entity): MindMap | undefined;
  /** Draw this map instead of the document's (undefined: the document's again); `typed`: the idea being typed in. */
  setDraft(e: Entity, map: MindMap | undefined, typed?: number): void;
  /** The session moved (the lead, the ideas selected, the caret, a drag, the box): draw it. */
  touch(e: Entity): void;
  /** The idea whose words lie at a point of the sheet (0: none). */
  ideaAt(e: Entity, x: number, y: number): number;
  /** An idea's words as shown: their box, the size they are written at. */
  boxOf(e: Entity, id: number): (Extent & { readonly k: number }) | undefined;
  /** The caret's index nearest a point, in an idea's words. */
  indexAt(e: Entity, id: number, x: number, y: number): number;
  /** The ideas shown, in the map's order (a fold's count among them). */
  shown(e: Entity): readonly number[];
  /** Each idea is drawn from here next, gliding to its place (a drop: from where it was let go). */
  seed(e: Entity, from: ReadonlyMap<number, Pt>): void;
  /** Are an idea's last words written in lists (a new list can start among them)? */
  lists(e: Entity): boolean;
  /** Bring an idea onto the sheet if it is off it. */
  reveal(e: Entity, id: number): void;
  /** Show the whole map on the sheet. */
  whole(e: Entity): void;
}

/** What the editor asks of its host (the hand's doors): the document, its history and the platform's field. */
export interface EditorPorts {
  /** Write `map` as the document's map: one undo step, or none of its own (`undoable` false). False: nothing was written. */
  commit(e: Entity, map: MindMap, opts: { readonly undoable: boolean }): boolean;
  undo(): boolean;
  redo(): boolean;
  /** The field holds `value`, its range [from, to) selected (`from` = `to`: a caret). */
  field(value: string, from: number, to: number): void;
  /** A fresh seed for a glyph, or an idea, just written. */
  fresh(): number;
  /** The session is over: the field is let go (`esc`: the person left the map; the object in hand is put down). */
  ended(how: "esc" | "blur"): void;
}

/** A drag of ideas as it is drawn. */
export interface DragLook {
  /** The ideas carried: the top ones, then all of them (those and all under them), and where each was when it was lifted. */
  readonly ids: readonly number[];
  readonly moving: ReadonlySet<number>;
  readonly from: ReadonlyMap<number, Pt>;
  readonly delta: Pt;
  /** Where it would drop now, and whether as a copy (⌥). */
  readonly over: Drop | undefined;
  readonly copy: boolean;
}
/** A box drawn on the paper, and the ideas it touches. */
export interface BoxLook {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly ids: readonly number[];
}
/** The session as it is drawn. */
export interface SessionLook {
  readonly e: Entity;
  /** The idea leading (the keys' own), and every idea selected (it among them); 0 and none: nothing is selected. */
  readonly lead: number;
  readonly picked: ReadonlySet<number>;
  readonly writing: boolean;
  /** The letters selected in the idea being written (`from` = `to`: the caret). */
  readonly sel: readonly [number, number];
  readonly drag: DragLook | undefined;
  readonly box: BoxLook | undefined;
}

/** What a copy puts on the clipboard: the words, a rich list, and the piece only a map (or a note) reads. */
export interface Lifted {
  readonly text: string;
  readonly html: string;
  readonly piece: string;
}
/** What a paste brings. */
export interface Pasted {
  readonly text: string;
  readonly html?: string | undefined;
  readonly piece?: ClipPiece | undefined;
}

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly paper: boolean;
  readonly text: boolean;
  readonly anchor: number;
  readonly index: number;
  readonly again: boolean;
  readonly many: boolean;
  readonly add: boolean;
  moved: boolean;
}
interface Drag {
  ids: number[];
  moving: Set<number>;
  from: Map<number, Pt>;
  delta: Pt;
  over: Drop | undefined;
  copy: boolean;
}
interface Session {
  readonly e: Entity;
  /** The idea leading (0: nothing is selected), and the one that led last (an arrow goes back to it). */
  lead: number;
  last: number;
  picked: Set<number>;
  writing: boolean;
  sel: [number, number];
  /** The map being worked on, drawn instead of the document's until it lands. */
  draft: MindMap | undefined;
  /** What the idea being written said when the writing began (Esc puts it back), and whether it was just made. */
  editFrom:
    | {
        readonly id: number;
        readonly ink: InkValue;
        readonly fresh: boolean;
        readonly back: number;
      }
    | undefined;
  /** A word being typed over a selection (the kit's: its letters keep the marks the replaced ones shared). */
  run: InkTypedRun | undefined;
  press: Press | undefined;
  drag: Drag | undefined;
  box: (BoxLook & { readonly add: boolean; readonly base: readonly number[] }) | undefined;
}

/** How near an idea's words a press must fall to be on them, sheet units across and down. */
const NEAR = { x: 6, y: 4 } as const;

/** What is on now, for the ideas the map's acts work on (`MapEditor.now`). */
export interface MapNow {
  readonly ring: boolean;
  readonly highlight: boolean;
  readonly strike: boolean;
  /** Undefined: none of them has an idea under it. */
  readonly fold: boolean | undefined;
}

export class MapEditor {
  private s: Session | undefined;
  /** What was selected when the field was taken from a map still in the hand (a press on the bar takes it): the session goes on with it. */
  private kept:
    | { readonly e: Entity; readonly lead: number; readonly ids: readonly number[] }
    | undefined;
  private readonly view: EditorView;
  private ports: EditorPorts | undefined;

  constructor(view: EditorView) {
    this.view = view;
  }

  /** The hand joins: the document's doors and the field's. Undefined: it left (a session still open ends). */
  attach(ports: EditorPorts | undefined): void {
    if (ports === undefined && this.s !== undefined) this.drop();
    this.ports = ports;
  }

  /** The session as it is drawn, or undefined: no map is being worked. */
  look(): SessionLook | undefined {
    const s = this.s;
    if (s === undefined) return undefined;
    return {
      e: s.e,
      lead: s.lead,
      picked: s.picked,
      writing: s.writing,
      sel: s.sel,
      drag: s.drag === undefined ? undefined : { ...s.drag },
      box: s.box,
    };
  }
  /** The map being worked, or undefined. */
  on(): Entity | undefined {
    return this.s?.e;
  }
  /** Is a draft open (words written and not yet landed)? */
  open(): boolean {
    return this.s?.draft !== undefined;
  }

  // ------------------------------------------------------------------------------------------------- the map in hand

  /** The map as the session sees it: its draft, else the document's. */
  private map(): MindMap | undefined {
    const s = this.s;
    if (s === undefined) return undefined;
    return s.draft ?? this.view.committed(s.e);
  }
  private idea(id: number): Idea | undefined {
    return this.map()?.ideas.get(id);
  }
  private textOf(id: number): string {
    return this.idea(id)?.ink.text ?? "";
  }
  /** The working copy: the draft, made from the document's map at its first change. */
  private work(): MindMap | undefined {
    const s = this.s;
    if (s === undefined) return undefined;
    if (s.draft === undefined) {
      const base = this.view.committed(s.e);
      if (base === undefined) return undefined;
      s.draft = cloneMap(base);
    }
    return s.draft;
  }
  /** The draft shown (while it is not landed). */
  private show(typed?: number): void {
    const s = this.s;
    if (s !== undefined) this.view.setDraft(s.e, s.draft, typed);
  }
  /**
   * LAND the draft: the document's map from now, one undo step (or none of its own). A draft that changed nothing lands
   * nothing. False: the document refused it (read-only) and the draft is dropped.
   */
  private land(undoable = true): boolean {
    const s = this.s;
    if (s === undefined || s.draft === undefined) return true;
    const draft = s.draft;
    const base = this.view.committed(s.e);
    s.draft = undefined;
    s.run = undefined;
    if (base !== undefined && encodeMap(base) === encodeMap(draft)) {
      this.view.setDraft(s.e, undefined);
      return true;
    }
    const ok = this.ports?.commit(s.e, draft, { undoable }) === true;
    this.view.setDraft(s.e, undefined);
    return ok;
  }
  /** The idea leading brought onto the sheet (a key, words, a paste, an act of the bar worked on it). */
  reveal(): void {
    if (this.s !== undefined) this.view.reveal(this.s.e, this.s.lead);
  }
  /** The words being written land now, the idea selected (the bar is about to change the map another way). */
  settle(): void {
    if (this.s?.writing === true) this.finish();
    else this.land();
  }
  /** The whole map on the sheet. */
  whole(): void {
    if (this.s !== undefined) this.view.whole(this.s.e);
  }
  /** One act on the working copy, landed at once: `act` answers false when it changed nothing. */
  private act(fn: (map: MindMap) => boolean, undoable = true): boolean {
    if (this.s?.writing === true) this.finish(true);
    else this.land();
    const map = this.work();
    if (map === undefined) return false;
    if (!fn(map)) {
      if (this.s !== undefined) this.s.draft = undefined;
      return false;
    }
    return this.land(undoable);
  }
  private field(value: string, from: number, to: number): void {
    this.ports?.field(value, from, to);
  }
  private touch(): void {
    if (this.s !== undefined) this.view.touch(this.s.e);
  }

  // ------------------------------------------------------------------------------------------------ select and write

  /**
   * Begin on map `e`, an idea selected: `id`, or what was selected when the field was last taken from it, or its centre.
   * A session on another map ends first.
   */
  begin(e: Entity, id?: number): boolean {
    if (this.s !== undefined && this.s.e !== e) this.leave("blur");
    const map = this.view.committed(e);
    if (map === undefined || this.ports === undefined) return false;
    if (this.s === undefined)
      this.s = {
        e,
        lead: 0,
        last: 0,
        picked: new Set(),
        writing: false,
        sel: [0, 0],
        draft: undefined,
        editFrom: undefined,
        run: undefined,
        press: undefined,
        drag: undefined,
        box: undefined,
      };
    this.select(id !== undefined && map.ideas.has(id) ? id : map.root);
    const kept = this.kept;
    this.kept = undefined;
    if (id === undefined && kept?.e === e) {
      if (kept.lead === 0) this.clear();
      else if (map.ideas.has(kept.lead)) this.choose(kept.ids, kept.lead);
    }
    return true;
  }
  /** Is nothing selected on map `e` in the hand (a press on the bar, which takes the field, included)? */
  bare(e: Entity): boolean {
    const s = this.s ?? this.kept;
    return s !== undefined && s.e === e && s.lead === 0;
  }
  /**
   * WHAT IS ON NOW, for the bar's switches: each mark on every idea selected that has words (or, with letters selected in a
   * writing, on those letters), and whether they are folded: `fold` undefined where none has an idea under it. Undefined
   * while this map is not worked.
   */
  now(e: Entity): MapNow | undefined {
    const s = this.s;
    const map = this.map();
    if (s === undefined || s.e !== e || map === undefined) return undefined;
    const ideas = this.chosen().flatMap((id) => map.ideas.get(id) ?? []);
    const worded = ideas.filter((i) => i.ink.text.length > 0);
    const letters = s.writing && s.sel[1] > s.sel[0];
    const has = (field: MarkField): boolean =>
      worded.length > 0 &&
      worded.every((i) =>
        letters
          ? everyLetter(i.ink, s.sel[0], s.sel[1], field)
          : everyLetter(i.ink, 0, i.ink.text.length, field),
      );
    const parents = ideas.filter((i) => i.kids.length > 0);
    const led = parents.find((i) => i.id === s.lead) ?? parents[0];
    return {
      ring: worded.length > 0 && worded.every((i) => i.ring),
      highlight: has("highlight"),
      strike: has("strike"),
      fold: led?.fold,
    };
  }
  /** The map is put down: the next time it is opened begins at its centre. */
  forget(): void {
    this.kept = undefined;
  }

  /** SELECT an idea: the contour round it and no caret; the keys act on the idea. */
  select(id: number): void {
    const s = this.s;
    if (s === undefined) return;
    if (s.writing && s.lead !== id) this.finish(true);
    const i = this.idea(id);
    if (i === undefined) return;
    s.lead = id;
    s.writing = false;
    s.editFrom = undefined;
    s.run = undefined;
    s.picked = new Set([id]);
    s.sel = [0, i.ink.text.length];
    this.field(i.ink.text, 0, i.ink.text.length);
    this.touch();
  }

  /** Nothing selected: what was being written lands, the contour lets go, and the field holds no words. */
  clear(): void {
    const s = this.s;
    if (s === undefined || s.lead === 0) return;
    const back = s.editFrom?.back ?? 0;
    if (s.writing) this.finish(true);
    // (an idea just made and left empty went with its writing: the one it was made from is gone back to)
    s.last = this.idea(s.lead) === undefined ? back : s.lead;
    s.lead = 0;
    s.writing = false;
    s.editFrom = undefined;
    s.run = undefined;
    s.picked = new Set();
    s.sel = [0, 0];
    this.field("", 0, 0);
    this.touch();
  }

  /** WRITE in an idea, the caret at `index` (its end by default). `fresh`: just made, so Esc takes it away, back to `back`. */
  write(id: number, index?: number, fresh = false, back = 0): void {
    const s = this.s;
    if (s === undefined) return;
    if (s.writing && s.lead !== id) this.finish(true);
    const i = this.idea(id);
    if (i === undefined) return;
    if (!s.writing || s.lead !== id) s.editFrom = { id, ink: i.ink, fresh, back };
    s.lead = id;
    s.picked = new Set([id]);
    const n = i.ink.text.length;
    const at = index === undefined ? n : Math.max(0, Math.min(n, index));
    s.sel = [at, at];
    s.writing = true;
    s.run = undefined;
    this.field(i.ink.text, at, at);
    this.touch();
  }

  /** A key typed on a selected idea writes over it: the one leading alone, its words as they were kept for Esc. */
  private beginOver(): void {
    const s = this.s;
    const i = s === undefined ? undefined : this.idea(s.lead);
    if (s === undefined || i === undefined || s.writing) return;
    s.picked = new Set([i.id]);
    s.editFrom = { id: i.id, ink: i.ink, fresh: false, back: 0 };
    s.writing = true;
  }

  /** Done writing: the words stay and the idea stays selected. An idea left empty goes, as nothing was written. */
  finish(quiet = false): void {
    const s = this.s;
    if (s === undefined || !s.writing) return;
    s.writing = false;
    s.editFrom = undefined;
    s.run = undefined;
    const i = this.idea(s.lead);
    if (i !== undefined && i.ink.text.length === 0 && i.parent !== 0 && i.kids.length === 0) {
      const map = this.work();
      const back = map === undefined ? undefined : this.unmake(map, i.id);
      this.land();
      if (!quiet)
        this.select(
          back !== undefined && this.idea(back) !== undefined ? back : (this.map()?.root ?? 0),
        );
      return;
    }
    this.land();
    if (!quiet) this.select(s.lead);
  }
  /** An idea taken out of the working copy as if it was never made (its id given back when it was the last made). */
  private unmake(map: MindMap, id: number): number | undefined {
    const next = removeIdea(map, id);
    if (id === map.next - 1) map.next -= 1;
    return next;
  }

  /** Esc while writing: the idea says again what it said when the writing began; a new idea goes. */
  putBack(): void {
    const s = this.s;
    if (s === undefined || !s.writing) return;
    const from = s.editFrom;
    const i = this.idea(s.lead);
    if (i === undefined || from === undefined || from.id !== i.id) {
      this.finish();
      return;
    }
    s.writing = false;
    s.editFrom = undefined;
    s.run = undefined;
    if (from.fresh && i.kids.length === 0) {
      const map = this.work();
      const next = map === undefined ? undefined : this.unmake(map, i.id);
      this.land();
      const back = from.back !== 0 && this.idea(from.back) !== undefined ? from.back : next;
      this.select(
        back !== undefined && this.idea(back) !== undefined ? back : (this.map()?.root ?? 0),
      );
      return;
    }
    if (i.ink !== from.ink) {
      const mine = this.work()?.ideas.get(i.id);
      if (mine !== undefined) mine.ink = from.ink;
      this.land();
    }
    this.select(i.id);
  }

  /** Leave the map: the pen down, nothing selected. */
  leave(how: "esc" | "blur"): void {
    const s = this.s;
    if (s === undefined) return;
    if (s.writing) this.finish(true);
    this.land();
    this.s = undefined;
    this.view.setDraft(s.e, undefined);
    this.view.touch(s.e);
    this.ports?.ended(how);
  }
  /** The session dropped where it stands (the hand left, the map went): its draft lands if it can. */
  private drop(): void {
    const s = this.s;
    if (s === undefined) return;
    if (s.writing) this.finish(true);
    this.land();
    this.s = undefined;
    this.view.setDraft(s.e, undefined);
    this.view.touch(s.e);
  }

  /** The field's lease is over (a blur, another object's turn): the session ends, its draft landed, and what was selected is kept. */
  ended(): void {
    const s = this.s;
    this.drop();
    if (s !== undefined) this.kept = { e: s.e, lead: s.lead, ids: [...s.picked] };
  }
  /** A second without a key: the words written so far land (one undo step); the writing goes on. */
  idle(): void {
    const s = this.s;
    if (s === undefined || s.draft === undefined || !s.writing) return;
    const i = this.idea(s.lead);
    // an idea just made and still empty is not landed: it would be an empty idea in the document
    if (i === undefined || (i.ink.text.length === 0 && i.kids.length === 0 && i.parent !== 0))
      return;
    const from = s.editFrom;
    const draft = s.draft;
    if (this.ports?.commit(s.e, draft, { undoable: true }) === true) {
      s.draft = undefined;
      s.run = undefined;
      this.view.setDraft(s.e, undefined);
      // what Esc puts back is still what the idea said before the writing began; it is no longer "just made"
      if (from !== undefined) s.editFrom = { ...from, fresh: false };
    }
  }
  /**
   * The document's map moved under the session (an undo, an agent, another desktop): what is selected is found again,
   * and what is gone lets go. A draft open is carried onto the new map where its idea still stands.
   */
  outside(e: Entity): void {
    const s = this.s;
    if (s === undefined || s.e !== e) return;
    const map = this.view.committed(e);
    if (map === undefined) {
      this.s = undefined;
      this.ports?.ended("blur");
      return;
    }
    if (s.draft !== undefined) {
      const mine = s.draft.ideas.get(s.lead);
      const theirs = map.ideas.get(s.lead);
      const next = cloneMap(map);
      if (mine !== undefined && theirs !== undefined)
        (next.ideas.get(s.lead) as Idea).ink = mine.ink;
      else if (mine !== undefined && s.editFrom?.fresh === true && next.ideas.has(mine.parent)) {
        // an idea just made here: made again on the map as it now stands, under the same idea
        const made = addUnder(next, mine.parent, mine.seed);
        const n = next.ideas.get(made) as Idea;
        n.ink = mine.ink;
        n.brk = mine.brk;
        s.lead = made;
        s.editFrom = { ...s.editFrom, id: made };
      }
      s.draft = next;
      this.show(s.writing ? s.lead : undefined);
    }
    const now = this.map();
    if (now === undefined) return;
    if (s.lead !== 0 && !now.ideas.has(s.lead)) {
      s.writing = false;
      s.editFrom = undefined;
      s.lead = now.root;
    }
    s.picked = new Set([...s.picked].filter((id) => now.ideas.has(id)));
    if (s.lead !== 0) s.picked.add(s.lead);
    s.drag = undefined;
    s.box = undefined;
    s.press = undefined;
    const text = this.textOf(s.lead);
    if (s.writing) {
      const at = Math.min(s.sel[0], text.length);
      const to = Math.min(s.sel[1], text.length);
      s.sel = [at, to];
      this.field(text, at, to);
    } else this.field(text, 0, text.length);
    this.touch();
  }

  // -------------------------------------------------------------------------------------------------- several ideas

  /** The ideas selected, in the map's order, as the sheet shows them (a fold hides what stands under it). */
  chosen(): number[] {
    const s = this.s;
    const map = this.map();
    if (s === undefined || map === undefined || !map.ideas.has(s.lead)) return [];
    if (s.picked.size <= 1) return [s.lead];
    const out = order(map).filter((id) => s.picked.has(id) && isShown(map, id));
    if (!out.includes(s.lead)) out.push(s.lead);
    return out;
  }
  /** SELECT several: the last leads unless `lead` says. One alone is `select`. */
  choose(ids: readonly number[], lead?: number): void {
    const s = this.s;
    if (s === undefined) return;
    const seen = new Set<number>();
    const own = ids.filter((id) => {
      if (isCount(id) || this.idea(id) === undefined || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const last = own[own.length - 1];
    if (last === undefined) return;
    const led = lead !== undefined && seen.has(lead) ? lead : last;
    if (own.length === 1) {
      this.select(led);
      return;
    }
    if (s.writing) this.finish(true);
    s.lead = led;
    s.writing = false;
    s.editFrom = undefined;
    s.picked = seen;
    const text = this.textOf(led);
    s.sel = [0, text.length];
    this.field(text, 0, text.length);
    this.touch();
  }
  /** ⌘-click: this idea in, or out again. */
  toggle(id: number): void {
    const s = this.s;
    if (s === undefined) return;
    const ids = this.chosen();
    if (ids.includes(id)) {
      if (ids.length === 1) {
        this.clear();
        return;
      }
      const rest = ids.filter((x) => x !== id);
      this.choose(rest, s.lead === id ? rest[rest.length - 1] : s.lead);
      return;
    }
    this.choose([...ids, id], id);
  }
  /** ⇧-click: the ideas beside it, from the one leading to this one; one from elsewhere joins them. */
  range(id: number): void {
    const s = this.s;
    const map = this.map();
    if (s === undefined || map === undefined) return;
    const a = map.ideas.get(s.lead);
    const b = map.ideas.get(id);
    if (a === undefined || b === undefined || a.id === id) {
      this.select(id);
      return;
    }
    const keep = this.chosen();
    if (a.parent !== 0 && a.parent === b.parent) {
      const kids = map.ideas.get(a.parent)?.kids ?? [];
      const i = kids.indexOf(a.id);
      const j = kids.indexOf(id);
      if (i >= 0 && j >= 0) {
        const run = kids.slice(Math.min(i, j), Math.max(i, j) + 1);
        this.choose([...keep.filter((x) => !run.includes(x)), ...run], id);
        return;
      }
    }
    this.choose([...keep, id], id);
  }
  /** ⌘A: every idea the sheet shows (a folded branch stays folded, and its ideas come with a copy). */
  selectAll(): void {
    const s = this.s;
    if (s === undefined) return;
    const all = this.view.shown(s.e).filter((id) => !isCount(id) && this.idea(id) !== undefined);
    if (all.length > 0) this.choose(all, all.includes(s.lead) ? s.lead : all[0]);
  }
  /** ⌥⌘A: the ideas right under the one leading. */
  selectKids(): void {
    const s = this.s;
    const i = s === undefined ? undefined : this.idea(s.lead);
    if (s === undefined || i === undefined || i.fold || i.kids.length === 0) return;
    this.choose(i.kids, i.kids[0]);
  }

  // -------------------------------------------------------------------------------------------------------- the acts

  /** A new idea, written at once: made in the draft, landed with its words (left empty, it leaves nothing). */
  private make(add: (map: MindMap, seed: number) => number | undefined): boolean {
    const s = this.s;
    if (s === undefined || this.ports === undefined) return false;
    if (s.writing) this.finish(true);
    else this.land();
    const back = s.lead;
    const map = this.work();
    if (map === undefined || isFull(map)) {
      s.draft = undefined;
      return false;
    }
    const id = add(map, this.ports.fresh());
    if (id === undefined) {
      s.draft = undefined;
      return false;
    }
    this.show(id);
    this.write(id, 0, true, back);
    return true;
  }
  addUnder(): boolean {
    const id = this.s?.lead ?? 0;
    return this.make((map, seed) => (map.ideas.has(id) ? addUnder(map, id, seed) : undefined));
  }
  addAfter(): boolean {
    const id = this.s?.lead ?? 0;
    return this.make((map, seed) => (map.ideas.has(id) ? addAfter(map, id, seed) : undefined));
  }
  addBefore(): boolean {
    const id = this.s?.lead ?? 0;
    return this.make((map, seed) => (map.ideas.has(id) ? addBefore(map, id, seed) : undefined));
  }
  addOver(): boolean {
    const id = this.s?.lead ?? 0;
    return this.make((map, seed) => (map.ideas.has(id) ? addOver(map, id, seed) : undefined));
  }
  /** ⇧⇥: the idea leading, out a level (while writing, the writing goes on). */
  outdent(): boolean {
    const s = this.s;
    if (s === undefined) return false;
    const id = s.lead;
    const writing = s.writing;
    const at = s.sel[0];
    if (writing) {
      // the words so far go with it: one step
      const map = this.work();
      if (map === undefined || !outdent(map, id)) return false;
      this.show(id);
      this.touch();
      return true;
    }
    const ok = this.act((map) => outdent(map, id));
    if (ok) this.select(id);
    else if (writing) this.write(id, at);
    return ok;
  }
  /** ⌫: the ideas selected go, with what stands under them. */
  take(): boolean {
    const ids = this.chosen();
    let next = 0;
    const ok = this.act((map) => {
      const t = takeBranches(map, ids);
      if (t === undefined) return false;
      next = t.next;
      return true;
    });
    if (ok) this.select(next);
    return ok;
  }
  /** ⌘⌫: only the ideas selected go; what stood under each moves up into its place. */
  takeOnly(): boolean {
    const ids = this.chosen();
    let next = 0;
    const ok = this.act((map) => {
      const t = takeOnly(map, ids);
      if (t === undefined) return false;
      next = t.next;
      return true;
    });
    if (ok) this.select(next);
    return ok;
  }
  /** ⌘↑ ⌘↓: the ideas selected, a place up or down among the ones beside them. */
  shift(d: -1 | 1): boolean {
    const s = this.s;
    if (s === undefined) return false;
    const ids = this.chosen();
    const lead = s.lead;
    const ok = this.act((map) => moveAmong(map, ids, d));
    if (ok) this.choose(ids, lead);
    return ok;
  }
  /** Space: what stands under the ideas selected folds away, or comes back. A fold is no undo step, as a look is none. */
  fold(): boolean {
    const s = this.s;
    if (s === undefined) return false;
    const ids = this.chosen();
    const lead = s.lead;
    const ok = this.act((map) => foldMany(map, ids, lead) !== undefined, false);
    if (ok) this.choose(ids, lead);
    return ok;
  }
  /** ⌘D: each idea selected copied beside itself, with what stands under it, written again. */
  duplicate(): boolean {
    const ids = this.chosen();
    const ports = this.ports;
    if (ports === undefined) return false;
    let made: number[] = [];
    const ok = this.act((map) => {
      const m = duplicate(map, ids, ports.fresh);
      if (m === undefined || m.length === 0) return false;
      made = m;
      return true;
    });
    if (ok) this.choose(made);
    return ok;
  }
  /** A mark from a key: a ring round the ideas selected, or a line or the highlighter on their words (while writing: on the letters selected). */
  mark(field: MarkField | "ring"): boolean {
    const s = this.s;
    if (s === undefined) return false;
    if (s.writing && field !== "ring" && s.sel[1] > s.sel[0]) {
      // the letters selected, in the draft: landed with the writing
      const mine = this.work()?.ideas.get(s.lead);
      if (mine === undefined || !markRange(mine, s.sel[0], s.sel[1], field)) return false;
      s.run = undefined;
      this.show(s.lead);
      this.touch();
      return true;
    }
    const ids = this.chosen();
    const lead = s.lead;
    const writing = s.writing;
    const at = s.sel;
    const ok = this.act(
      (map) => (field === "ring" ? ringIdeas(map, ids) : markIdeas(map, ids, field)) !== undefined,
    );
    if (writing) this.write(lead, at[0]);
    else this.touch();
    return ok;
  }

  // --------------------------------------------------------------------------------------------------- the clipboard

  /**
   * COPY: the ideas selected, each with what stands under it (`only`: the ideas alone) — or, while writing, the letters
   * selected. Undefined: nothing to copy.
   */
  copy(only = false): Lifted | undefined {
    const s = this.s;
    const map = this.map();
    if (s === undefined || map === undefined) return undefined;
    if (s.writing) {
      const i = map.ideas.get(s.lead);
      if (i === undefined || s.sel[1] <= s.sel[0]) return undefined;
      const piece = lift(i.ink, s.sel[0], s.sel[1]);
      const words: Piece = {
        text: piece.text,
        marks: piece.marks,
        ring: false,
        fold: false,
        brk: false,
        kids: [],
      };
      return { text: piece.text, html: htmlOf([words]), piece: JSON.stringify(piece) };
    }
    const ids = only ? this.chosen() : topsOf(map, this.chosen());
    if (ids.length === 0) return undefined;
    const trees = ids.map((id) => treeOf(map, id, only));
    for (const t of trees) t.brk = false;
    const text = plainOf(trees);
    const clip: ClipPiece = { text, map: trees };
    return { text, html: htmlOf(trees), piece: JSON.stringify(clip) };
  }
  /** After a CUT's copy reached the clipboard: the letters selected go, or the ideas selected with what stands under them. */
  cut(): boolean {
    const s = this.s;
    if (s === undefined) return false;
    if (s.writing) {
      const mine = this.work()?.ideas.get(s.lead);
      if (mine === undefined || this.ports === undefined || s.sel[1] <= s.sel[0]) return false;
      mine.ink = replace(mine.ink, s.sel[0], s.sel[1], "", this.ports.fresh);
      s.sel = [s.sel[0], s.sel[0]];
      s.run = undefined;
      this.field(mine.ink.text, s.sel[0], s.sel[0]);
      this.show(s.lead);
      this.touch();
      return true;
    }
    return this.take();
  }
  /**
   * PASTE. While writing: the words at the caret, in one line (a note's piece keeps its marks). On an idea selected:
   * under it, last (nothing selected: under the centre) — a map's own branches as they were copied, else a rich list's items, else the text's lines — and
   * what was laid is selected. How many ideas were laid (0: none; while writing, 1 for words).
   */
  paste(d: Pasted): number {
    const s = this.s;
    const ports = this.ports;
    if (s === undefined || ports === undefined) return 0;
    if (s.writing) {
      const mine = this.work()?.ideas.get(s.lead);
      if (mine === undefined) return 0;
      const note = inkPieceOf(d.piece);
      const words = d.text
        .replace(/\r\n?/g, "\n")
        .replace(/[ \t]*\n[ \t\n]*/g, " ")
        .replace(/\t/g, " ");
      const piece: InkPiece | undefined =
        note !== undefined && !note.text.includes("\n") ? note : undefined;
      const laying = piece === undefined ? words : piece.text;
      if (laying.trim() === "") return 0;
      const room = IDEA_TEXT_MAX - (mine.ink.text.length - (s.sel[1] - s.sel[0]));
      if (room <= 0) return 0;
      const cut = laying.slice(0, room);
      mine.ink =
        piece !== undefined && cut === piece.text
          ? pasteInk(mine.ink, s.sel[0], s.sel[1], piece, ports.fresh)
          : replace(mine.ink, s.sel[0], s.sel[1], cut, ports.fresh);
      const at = s.sel[0] + cut.length;
      s.sel = [at, at];
      s.run = undefined;
      this.field(mine.ink.text, at, at);
      this.view.setDraft(s.e, s.draft);
      this.touch();
      this.reveal();
      return 1;
    }
    const under = s.lead === 0 ? (this.map()?.root ?? 0) : s.lead;
    const { trees } = readPaste({
      plain: d.text,
      ...(d.html === undefined ? {} : { html: d.html }),
      piece: d.piece,
    });
    if (trees.length === 0) return 0;
    let made: number[] = [];
    let count = 0;
    const ok = this.act((map) => {
      const i = map.ideas.get(under);
      if (i === undefined) return false;
      if (i.fold) i.fold = false;
      const laid = layTrees(map, under, trees, undefined, ports.fresh);
      made = laid.made;
      count = laid.count;
      return laid.count > 0;
    });
    if (!ok) return 0;
    this.choose(made, made[0]);
    this.reveal();
    return count;
  }

  // -------------------------------------------------------------------------------------------------------- the field

  /** The platform's value after an input: the words carried onto the idea leading (typing on a selected idea writes over it). */
  input(value: string, caret: number): void {
    const s = this.s;
    const ports = this.ports;
    if (s === undefined || ports === undefined) return;
    if (s.lead === 0) {
      // nothing is selected to write on: the field stays empty
      this.field("", 0, 0);
      return;
    }
    if (!s.writing) this.beginOver();
    const mine = this.work()?.ideas.get(s.lead);
    if (mine === undefined) return;
    // an idea is one line, and holds only so many letters: the field is put right when it says otherwise
    let text = value.replace(/[\r\n\t]+/g, " ");
    if (text.length > IDEA_TEXT_MAX) text = text.slice(0, IDEA_TEXT_MAX);
    const at = Math.min(caret, text.length);
    const r = carryRun(mine.ink, text, ports.fresh, at, s.run);
    mine.ink = r.ink;
    s.run = r.run;
    s.sel = [at, at];
    if (text !== value) this.field(text, at, at);
    this.show(s.lead);
    this.touch();
    this.reveal();
  }
  /** The field's range moved (the caret, letters selected). */
  moved(from: number, to: number): void {
    const s = this.s;
    if (s === undefined || !s.writing) return;
    const n = this.textOf(s.lead).length;
    const a = Math.max(0, Math.min(n, Math.min(from, to)));
    const b = Math.max(0, Math.min(n, Math.max(from, to)));
    if (a === s.sel[0] && b === s.sel[1]) return;
    s.sel = [a, b];
    s.run = keepRun(s.run, a, b);
    this.touch();
  }
  private setSel(a: number, b: number): void {
    const s = this.s;
    if (s === undefined) return;
    s.sel = [Math.min(a, b), Math.max(a, b)];
    s.run = undefined;
    this.field(this.textOf(s.lead), s.sel[0], s.sel[1]);
    this.touch();
  }

  // --------------------------------------------------------------------------------------------------------- the keys

  /** A key press: true when the map took it (the platform's own act is prevented), false when it is the field's or the desk's. */
  key(k: KeyPress): boolean {
    const took = this.press(k);
    if (took) this.reveal();
    return took;
  }
  private press(k: KeyPress): boolean {
    const s = this.s;
    if (s === undefined) return false;
    const key = k.key;
    const lower = key.length === 1 ? key.toLowerCase() : key;
    if (k.mod && !k.alt && lower === "z") {
      if (s.writing) this.finish(true);
      else this.land();
      if (k.shift) this.ports?.redo();
      else this.ports?.undo();
      return true;
    }
    if (s.lead !== 0 && this.idea(s.lead) === undefined) return false;
    if (k.mod && k.shift && !k.alt && lower === "e") return this.done(this.mark("ring"));
    if (k.mod && !k.shift && !k.alt && lower === "u") return this.done(this.mark("underline"));
    if (k.mod && k.shift && !k.alt && lower === "x") return this.done(this.mark("strike"));
    if (k.mod && k.shift && !k.alt && lower === "h") return this.done(this.mark("highlight"));
    if (s.drag !== undefined && key === "Escape") {
      this.cancelDrag();
      return true;
    }
    return s.writing ? this.writingKey(k) : this.chosenKey(k);
  }
  /** A key the map took, whatever came of it. */
  private done(_did: boolean): true {
    return true;
  }
  private writingKey(k: KeyPress): boolean {
    const s = this.s as Session;
    const i = this.idea(s.lead) as Idea;
    const mod = k.mod;
    if (k.key === "Enter") {
      // an idea is one line: ⇧↩ adds none. ↩ on an empty idea starts a new list among leaves written in lists
      if (k.shift && !mod) return true;
      if (!mod && !k.alt && i.ink.text.length === 0 && i.parent !== 0) {
        if (this.view.lists(s.e)) {
          const mine = this.work();
          if (mine !== undefined && newList(mine, i.id)) {
            this.show(i.id);
            this.touch();
          }
        }
        return true;
      }
      this.finish();
      return true;
    }
    if (k.key === "Tab") {
      if (k.shift) return this.done(this.outdent());
      if (i.ink.text.length === 0 && i.parent !== 0 && !k.alt) return true; // write this idea first
      this.finish(true);
      return this.done(k.alt ? this.addOver() : this.addUnder());
    }
    if (k.key === "Escape") {
      this.putBack();
      return true;
    }
    if (k.key === "F2") {
      this.finish();
      return true;
    }
    if (k.key === "Backspace" && i.ink.text.length === 0 && s.sel[0] === 0 && s.sel[1] === 0) {
      if (i.parent === 0) return true;
      // an empty idea goes, and the one before it is written on
      s.writing = false;
      s.editFrom = undefined;
      const map = this.work();
      const next = map === undefined ? undefined : this.unmake(map, i.id);
      this.land();
      if (next !== undefined && this.idea(next) !== undefined) this.write(next);
      else this.select(this.map()?.root ?? 0);
      return true;
    }
    return false;
  }
  private chosenKey(k: KeyPress): boolean {
    const s = this.s as Session;
    const mod = k.mod;
    const key = k.key;
    if (key === "Tab")
      return this.done(k.shift ? this.outdent() : k.alt ? this.addOver() : this.addUnder());
    if (key === "Enter") {
      if (mod) this.write(s.lead);
      else if (k.shift) this.addBefore();
      else this.addAfter();
      return true;
    }
    if (key === "F2") {
      this.write(s.lead);
      return true;
    }
    if (key === "Backspace" || key === "Delete")
      return this.done(mod ? this.takeOnly() : this.take());
    if (key === "Escape") {
      this.leave("esc");
      return true;
    }
    if (key === " " && !mod && !k.alt) return this.done(this.fold());
    if (key.startsWith("Arrow")) {
      const up = key === "ArrowUp";
      const down = key === "ArrowDown";
      if ((mod || k.alt) && (up || down)) return this.done(this.shift(up ? -1 : 1));
      if (mod || k.alt) return true;
      this.walk(
        key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0,
        up ? -1 : down ? 1 : 0,
        k.shift,
      );
      return true;
    }
    if (mod && !k.shift && !k.alt && key.toLowerCase() === "d") return this.done(this.duplicate());
    // ⌘A every idea, ⌥⌘A the ideas under it (by the key's place: ⌥ changes the letter it types)
    if (mod && !k.shift && (k.code === "KeyA" || key.toLowerCase() === "a")) {
      if (k.alt) this.selectKids();
      else this.selectAll();
      return true;
    }
    // a key that writes: it writes over the idea, whose words stand selected in the field (the input says what it wrote)
    return false;
  }

  // ------------------------------------------------------------------------------------------------------ the arrows

  private centre(id: number): Pt | undefined {
    const s = this.s;
    const b = s === undefined ? undefined : this.view.boxOf(s.e, id);
    return b === undefined ? undefined : [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  }
  /** The nearest idea from `from` the way (dx, dy), among `among`, within a cone (the cosine of its half angle). */
  private nearest(
    from: number,
    dx: number,
    dy: number,
    among: readonly number[],
    cone: number,
  ): number | undefined {
    const c0 = this.centre(from);
    if (c0 === undefined) return undefined;
    let best: number | undefined;
    let score = Number.POSITIVE_INFINITY;
    for (const id of among) {
      if (id === from || isCount(id)) continue;
      const c = this.centre(id);
      if (c === undefined) continue;
      const vx = c[0] - c0[0];
      const vy = c[1] - c0[1];
      const d = Math.hypot(vx, vy);
      if (d < 1) continue;
      const cos = (vx * dx + vy * dy) / d;
      if (cos < cone) continue;
      const sc = d * (2 - cos);
      if (sc < score) {
        score = sc;
        best = id;
      }
    }
    return best;
  }
  /**
   * The arrows: the next idea that way is selected, the idea's own family first; with ⇧ it joins the ones selected and
   * leads. With nothing selected, the idea last selected is again.
   */
  walk(dx: number, dy: number, extend = false): boolean {
    const s = this.s;
    const map = this.map();
    if (s === undefined || map === undefined) return false;
    if (s.lead === 0) {
      this.select(map.ideas.has(s.last) ? s.last : map.root);
      return true;
    }
    const i = map.ideas.get(s.lead);
    if (i === undefined) return false;
    const fam: number[] = [];
    if (i.parent !== 0) {
      fam.push(i.parent);
      const sib = map.ideas.get(i.parent)?.kids ?? [];
      const at = sib.indexOf(i.id);
      if (at > 0) fam.push(sib[at - 1] as number);
      if (at >= 0 && at < sib.length - 1) fam.push(sib[at + 1] as number);
    }
    if (!i.fold) for (const k of i.kids) fam.push(k);
    const pick =
      this.nearest(i.id, dx, dy, fam, 0.42) ??
      this.nearest(i.id, dx, dy, this.view.shown(s.e), 0.5);
    if (pick === undefined) return false;
    if (extend) {
      const ids = this.chosen();
      this.choose(ids.includes(pick) ? ids : [...ids, pick], pick);
    } else this.select(pick);
    return true;
  }

  // ----------------------------------------------------------------------------------------------------- the pointer

  /** The ideas a box on the paper touches (their words' boxes), in the map's order. */
  private inBox(x0: number, y0: number, x1: number, y1: number): number[] {
    const s = this.s;
    if (s === undefined) return [];
    const lx = Math.min(x0, x1);
    const hx = Math.max(x0, x1);
    const ly = Math.min(y0, y1);
    const hy = Math.max(y0, y1);
    return this.view.shown(s.e).filter((id) => {
      if (isCount(id)) return false;
      const b = this.view.boxOf(s.e, id);
      return b !== undefined && b.x1 >= lx && b.x0 <= hx && b.y1 >= ly && b.y0 <= hy;
    });
  }
  /**
   * Where a drag would put what it carries: ON an idea, under it (last); at an idea's top or bottom edge, or in the gap
   * beside it, BEFORE or AFTER it in its family. The centre takes a drop only on itself; what is carried takes none.
   */
  private dropAt(x: number, y: number): Drop | undefined {
    const s = this.s;
    const d = s?.drag;
    const map = this.map();
    if (s === undefined || d === undefined || map === undefined) return undefined;
    let best: (Drop & { readonly score: number }) | undefined;
    for (const id of this.view.shown(s.e)) {
      if (isCount(id) || d.moving.has(id)) continue;
      const i = map.ideas.get(id);
      const b = this.view.boxOf(s.e, id);
      if (i === undefined || b === undefined) continue;
      const cx = (b.x0 + b.x1) / 2;
      const cy = (b.y0 + b.y1) / 2;
      const hx = (b.x1 - b.x0) / 2 + NEAR.x;
      const hy = (b.y1 - b.y0) / 2 + NEAR.y;
      const slack = 0.45 * EM * b.k;
      const ax = Math.abs(x - cx);
      const ay = Math.abs(y - cy);
      if (ax > hx || ay > hy + slack) continue;
      // the middle of an idea is UNDER it; its top and bottom edges, and the gap just past them, BEFORE and AFTER it
      let where: Drop["where"] = "under";
      let score = ay / hy;
      if (i.parent === 0) {
        if (ay > hy) continue;
      } else if (ay > 0.5 * hy) {
        where = y < cy ? "before" : "after";
        // an idea's foot is where its own ideas begin: nothing goes AFTER it there (the next idea's top edge says so)
        if (where === "after" && !i.fold && i.kids.length > 0) continue;
        score = 0.5 + (0.5 * Math.abs(ay - hy)) / Math.max(slack, 0.5 * hy);
      }
      score += (ax / hx) * 0.05;
      const drop: Drop = { id, where };
      if (!canDrop(map, d.ids, drop)) continue;
      if (best === undefined || score < best.score) best = { ...drop, score };
    }
    return best === undefined ? undefined : { id: best.id, where: best.where };
  }
  /** A drag starts: the idea pressed, or every idea selected when it is one of them, with all that stands under them. */
  private liftIdeas(p: Press, alt: boolean): boolean {
    const s = this.s;
    const map = this.map();
    if (s === undefined || map === undefined) return false;
    const ids = (p.many ? topsOf(map, this.chosen()) : [p.id]).filter((id) => {
      const i = map.ideas.get(id);
      return i !== undefined && i.parent !== 0;
    });
    if (ids.length === 0) return false; // the centre stays where the map puts it
    if (s.writing) this.finish(true);
    const shown = new Set(this.view.shown(s.e));
    const moving = new Set<number>();
    const add = (id: number): void => {
      if (moving.has(id)) return;
      if (shown.has(id)) moving.add(id);
      const i = map.ideas.get(id);
      if (i === undefined) return;
      if (i.fold) {
        // a folded idea carries its count with it
        for (const c of shown) if (isCount(c) && countOf(c) === id) moving.add(c);
        return;
      }
      for (const k of i.kids) add(k);
    };
    for (const id of ids) add(id);
    const from = new Map<number, Pt>();
    for (const id of moving) {
      const c = this.centre(id);
      if (c !== undefined) from.set(id, c);
    }
    s.drag = { ids, moving, from, delta: [0, 0], over: undefined, copy: alt };
    return true;
  }
  /** What a drag carries goes home (it glides from where it is). */
  cancelDrag(): void {
    const s = this.s;
    if (s === undefined) return;
    s.drag = undefined;
    s.press = undefined;
    this.touch();
  }
  /** ⌥ held or let go while a drag carries ideas: a copy, or a move again. */
  alt(on: boolean): void {
    const d = this.s?.drag;
    if (d === undefined || d.copy === on) return;
    d.copy = on;
    this.touch();
  }

  /** A press on the sheet (the object in hand). True: on the map (an idea, or the paper). */
  down(p: PointerAt): boolean {
    const s = this.s;
    if (s === undefined) return false;
    const hit = this.view.ideaAt(s.e, p.x, p.y);
    const none = {
      paper: false,
      text: false,
      anchor: 0,
      index: 0,
      again: false,
      many: false,
      add: false,
      moved: false,
    };
    if (hit === 0) {
      // the bare paper: a drag draws the box
      s.press = { ...none, id: 0, x: p.x, y: p.y, paper: true, add: p.shift };
      return true;
    }
    if (isCount(hit)) {
      // a fold's count unfolds it
      const owner = countOf(hit);
      this.select(owner);
      this.fold();
      return true;
    }
    const index = this.view.indexAt(s.e, hit, p.x, p.y);
    if (s.writing && s.lead === hit) {
      // in the words being written: ⇧ stretches what is selected, two clicks take a word, three the idea, else the caret
      if (p.shift) {
        const a = s.sel[0] === index ? s.sel[1] : s.sel[0];
        this.setSel(a, index);
        s.press = { ...none, id: hit, x: p.x, y: p.y, text: true, anchor: a };
      } else if (p.count === 2) {
        const w = wordAt(this.textOf(hit), index);
        this.setSel(w.from, w.to);
      } else if (p.count >= 3) this.setSel(0, this.textOf(hit).length);
      else {
        this.write(hit, index);
        s.press = { ...none, id: hit, x: p.x, y: p.y, text: true, anchor: index };
      }
      return true;
    }
    if (p.mod) {
      this.toggle(hit);
      return true;
    }
    if (p.shift) {
      this.range(hit);
      return true;
    }
    const many = s.picked.has(hit) && this.chosen().length > 1;
    // a click on the idea already selected (or a second click) writes there
    const again = (s.lead === hit && !s.writing && !many) || p.count === 2;
    if (!again && !many) this.select(hit);
    else if (p.count === 2 && s.lead !== hit) this.select(hit);
    s.press = { ...none, id: hit, x: p.x, y: p.y, index, again, many };
    return true;
  }
  /** The press's pointer moved: letters, the box, or what a drag carries follow it. */
  move(p: PointerAt): void {
    const s = this.s;
    const press = s?.press;
    if (s === undefined || press === undefined) return;
    if (!press.moved) {
      const slop = (p.slop ?? 4) * (press.text ? 0.4 : 1);
      if (Math.hypot(p.x - press.x, p.y - press.y) < slop) return;
      press.moved = true;
      if (!press.paper && !press.text && !this.liftIdeas(press, p.alt)) {
        s.press = undefined;
        return;
      }
    }
    if (press.text) {
      if (s.writing && s.lead === press.id)
        this.setSel(press.anchor, this.view.indexAt(s.e, press.id, p.x, p.y));
      return;
    }
    if (press.paper) {
      if (s.box === undefined) {
        if (s.writing) this.finish(true);
        s.box = {
          x0: press.x,
          y0: press.y,
          x1: p.x,
          y1: p.y,
          add: press.add,
          base: press.add ? this.chosen() : [],
          ids: [],
        };
      }
      const hits = this.inBox(s.box.x0, s.box.y0, p.x, p.y);
      s.box = {
        ...s.box,
        x1: p.x,
        y1: p.y,
        ids: s.box.add ? [...new Set([...s.box.base, ...hits])] : hits,
      };
    } else if (s.drag !== undefined) {
      s.drag.delta = [p.x - press.x, p.y - press.y];
      s.drag.over = this.dropAt(p.x, p.y);
      s.drag.copy = p.alt;
    }
    this.touch();
  }
  /**
   * The press ended (`cancelled`: taken from it): the box selects, the drag drops or glides home, a click writes or
   * selects — and one on the bare paper, or a box with nothing in it, leaves nothing selected (⇧ keeps what was).
   */
  up(p: PointerAt, cancelled = false): void {
    const s = this.s;
    const press = s?.press;
    if (s === undefined || press === undefined) return;
    s.press = undefined;
    if (press.paper) {
      const b = s.box;
      s.box = undefined;
      if (!cancelled) {
        if (b !== undefined && b.ids.length > 0)
          this.choose(b.ids, b.ids.includes(s.lead) ? s.lead : b.ids[b.ids.length - 1]);
        else if (!press.add) this.clear();
        else if (s.writing) this.finish();
      }
      this.touch();
      return;
    }
    if (press.text) return;
    if (s.drag !== undefined) {
      const d = s.drag;
      s.drag = undefined;
      const ports = this.ports;
      if (!cancelled && d.over !== undefined && ports !== undefined) {
        const over = d.over;
        const copy = p.alt || d.copy;
        // where each was let go: they glide on from there
        const at = new Map<number, Pt>();
        for (const [id, f] of d.from) at.set(id, [f[0] + d.delta[0], f[1] + d.delta[1]]);
        let made: number[] = [];
        let pairs: [number, number][] = [];
        const ok = this.act((map) => {
          const r = dropTo(map, d.ids, over, copy, ports.fresh);
          if (r === undefined) return false;
          made = r.made;
          pairs = r.pairs;
          return true;
        });
        if (ok) {
          if (copy) {
            const seeds = new Map<number, Pt>();
            for (const [src, dst] of pairs) {
              const f = at.get(src);
              if (f !== undefined) seeds.set(dst, f);
            }
            this.view.seed(s.e, seeds);
          } else this.view.seed(s.e, at);
          this.choose(made);
        }
      }
      this.touch();
      return;
    }
    if (cancelled) return;
    if (press.again) this.write(press.id, press.index);
    else if (press.many) this.select(press.id);
  }
}
