// THE MAP'S HAND — its driver on one desk, joined by its object's DOM half: what joins the editor (editor.ts) to the
// document, to the desk's ONE focused field and to the hand that holds a map.
//
// - THE DOCUMENT. A change lands as ONE transaction on the map's own cells: its `map` cell, and with it the sheet's
//   size and where the centre's word stands in it, so the paper is always as big as the map (WW-D6) and the centre's
//   word never moves on the desk when the paper grows. A map changed with no size written (an agent's act, an option
//   taken on the bar) has its sheet's size written after it, never as an undo step: the size follows from the map.
// - THE FIELD. While a map is worked the desk's editor is LENT to it (an `EditorLease`): the field holds the words of
//   the idea leading — selected whole while the idea is selected, so a key typed writes over it, a caret while it is
//   written — and gives the map its keys, its typing (an input method's too), its copy, cut and paste, and the idle
//   that lands a draft. The field is invisible: the map draws its own words, caret and wash.
// - THE HAND. A map picked up is lent the field at once, and let go of it when it is put down. On the desk a tap on an
//   idea's words lends it (the desk routes every tap to the map's text part); the object's own press, drag and marquee
//   stay the desk's. In a hand the desk tells the map its presses (`KindLocal.held`); the keys held with a press (⌘,
//   ⇧, ⌥) are read here, where the browser says them.

import { getWidgetType, Position, Size } from "@vibefield/plugin-sdk/canvas";
import {
  Camera,
  DESK_HOLD,
  type EditorLease,
  type EditorPlace,
  type Entity,
  freshSeed,
  type KindDriver,
  type KindDriverHost,
  numberProp,
  type ObjectDomHost,
  PEN_FACES,
  type TextPart,
  type TextTap,
  type WritableSession,
  writable,
} from "@vibefield/plugin-sdk/desk";
import { setEditor } from "./acts";
import type { EditorPorts, Mods } from "./editor";
import { MAP_ANCHOR, MAP_CELL_MAX, MIND_MAP_PART, MIND_MAP_TYPE } from "./ids";
import { EM, MAP_FACE, SHEET } from "./law";
import { encodeMap, type MindMap } from "./model";
import { readClipPiece } from "./outline";
import type { SheetGeometry } from "./record";
import type { Fit, MapWriting } from "./writing";

/** The map's hand on a desk: its driver, which its DOM half joins when it is made. */
export interface MapHand extends KindDriver {
  /** The DOM half joins: the field, the container, and the map's text part for the desk's taps. */
  join(dom: ObjectDomHost): TextPart;
  /** What the hand has done (a test's and a smoke's witness). */
  stats(): MapHandStats;
}
export interface MapHandStats {
  /** Changes landed as undo steps, sizes written after a map changed with none, leases lent. */
  readonly commits: number;
  readonly fits: number;
  readonly leases: number;
}

/** What a transaction on the document writes through. */
type Tx = Parameters<Parameters<WritableSession["store"]["transaction"]>[0]>[0];

/** A group's component of the map's type: the cell a prop lives in. */
type Cell = NonNullable<ReturnType<typeof getWidgetType>>["groups"][number]["component"];

const isMac = (): boolean =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "");

export function mapHand(h: KindDriverHost): MapHand {
  const writing = h.local as MapWriting | undefined;
  const editor = writing?.editor;
  let dom: ObjectDomHost | undefined;
  /** The lease the field is lent under, and the map it is for. */
  let lease: EditorLease | undefined;
  let leased: Entity | undefined;
  /** What the field should hold: applied at once while the lease holds the field, else handed over when it is lent. */
  let want: { value: string; from: number; to: number } | undefined;
  let seeded = false;
  /** A paste's rich flavour, read where the browser says it (the lease is handed the words alone). */
  let pasteHtml: string | undefined;
  /** ⇧⌥⌘C: the copy under way takes the ideas alone. */
  let copyOnly = false;
  /** The map last seen in a hand. */
  let wasHeld: Entity | undefined;
  /** The last size written for each map, and the last one tried (never the same one twice running: a document that
   * cannot be written leaves a map's size owed, and the desk asleep). */
  const fitted = new Map<Entity, string>();
  const tried = new Map<Entity, string>();
  const fitKey = (fit: Fit): string => `${fit.w}|${fit.h}|${fit.ax}|${fit.ay}`;
  const counts = { commits: 0, fits: 0, leases: 0 };

  const cellOf = (prop: string): Cell | undefined => {
    const type = getWidgetType(MIND_MAP_TYPE);
    const group = type?.propToGroup[prop];
    return group === undefined ? undefined : type?.groups.find((g) => g.name === group)?.component;
  };
  const propsIn = (e: Entity, cell: Cell): Readonly<Record<string, unknown>> =>
    (h.world.get(e, cell) ?? {}) as Readonly<Record<string, unknown>>;

  /**
   * The sheet's size written with what the map now takes: its size, where the centre's word stands in it, and its place
   * moved so that word stays where it is on the desk. Into `tx`, the caller's transaction.
   */
  const writeFit = (tx: Tx, e: Entity, fit: Fit): void => {
    const cell = cellOf("ax");
    const pos = h.world.get(e, Position);
    if (cell === undefined || pos === undefined) return;
    const was = propsIn(e, cell);
    const ax = numberProp(was, "ax", MAP_ANCHOR.x);
    const ay = numberProp(was, "ay", MAP_ANCHOR.y);
    tx.edit(e)
      .set(cell, { ...was, ax: fit.ax, ay: fit.ay })
      .set(Position, { x: pos.x + ax - fit.ax, y: pos.y + ay - fit.ay })
      .set(Size, { w: fit.w, h: fit.h });
    fitted.set(e, fitKey(fit));
  };

  const commit: EditorPorts["commit"] = (e, map: MindMap, opts) => {
    const session = writable(h.docs);
    const cell = cellOf("map");
    if (writing === undefined || session === undefined || cell === undefined) return false;
    // nothing is written of an object the document no longer holds (a removed map, still drawn through its fade)
    if (session.store.keyOf(e) === undefined) return false;
    const words = encodeMap(map);
    if (words.length > MAP_CELL_MAX) return false;
    const fit = writing.fitOf(e, map);
    session.store.transaction(
      (tx) => {
        tx.edit(e).set(cell, { ...propsIn(e, cell), map: words });
        if (fit !== undefined) writeFit(tx, e, fit);
      },
      { undoable: opts.undoable },
    );
    writing.adopt(e, words, map);
    counts.commits += 1;
    h.wake();
    return true;
  };

  /** The maps whose written size is not their sheet's: written now, no undo step of its own. */
  const settle = (): void => {
    if (writing === undefined) return;
    const session = writable(h.docs);
    for (const [e, fit] of writing.misfits()) {
      if (editor?.on() === e && editor.open()) continue;
      const key = fitKey(fit);
      if (fitted.get(e) === key || tried.get(e) === key) continue; // written already, or it could not be
      tried.set(e, key);
      // a document that cannot be written, or an object it does not hold (a specimen on the pegboard): drawn as it is
      if (session === undefined || session.store.keyOf(e) === undefined) continue;
      session.store.transaction(
        (tx) => {
          writeFit(tx, e, fit);
        },
        { undoable: false },
      );
      counts.fits += 1;
    }
  };

  const element = (): HTMLTextAreaElement | undefined => dom?.editor.element;
  const holds = (): boolean => lease !== undefined && dom?.editor.lease() === lease;
  /** The field made to hold what is wanted (its value and its range), while the lease holds it. */
  const apply = (): void => {
    const el = element();
    if (el === undefined || want === undefined || !holds()) return;
    if (el.value !== want.value) el.value = want.value;
    try {
      el.setSelectionRange(want.from, want.to);
    } catch {
      // a field that is not focusable yet takes its range at its next lend
    }
  };

  /** The map in a hand, settled or flying in — never one flying home. */
  const inHand = (): Entity | undefined => {
    const hand = h.hand();
    return hand !== undefined && !hand.landing && h.isKind(hand.entity) ? hand.entity : undefined;
  };
  const geometry = (e: Entity): SheetGeometry | undefined =>
    h.geometryOf(e) as SheetGeometry | undefined;

  /** Where the field stands (container px): over the words of the idea leading, so an input method opens by them. */
  const place = (): EditorPlace | null => {
    const e = leased;
    const look = editor?.look();
    if (dom === undefined || writing === undefined || e === undefined || look === undefined)
      return null;
    const box = writing.view.boxOf(e, look.lead);
    if (box === undefined) return null;
    const font = PEN_FACES[MAP_FACE] ?? { family: "Caveat", weight: 500 };
    const hand = h.hand();
    let x0: number;
    let y0: number;
    let s: number;
    if (hand !== undefined && hand.entity === e) {
      // in a hand: the open extent (the object's rect) drawn at the hand's frame
      const at = writing.toExtent(e, box.x0, box.y0);
      const to = writing.toExtent(e, box.x1, box.y1);
      if (at === undefined || to === undefined) return null;
      const k = (to[0] - at[0]) / Math.max(box.x1 - box.x0, 1e-6);
      s = hand.frame.s * (k > 0 ? k : 1);
      x0 = hand.frame.cx + at[0] * hand.frame.s;
      y0 = hand.frame.cy + at[1] * hand.frame.s;
    } else {
      const G = geometry(e);
      const cam = h.world.getResource(Camera);
      if (G === undefined || cam === undefined) return null;
      s = G.scale * cam.zoom;
      x0 = (G.origin[0] + box.x0 * G.scale - cam.x) * cam.zoom;
      y0 = (G.origin[1] + box.y0 * G.scale - cam.y) * cam.zoom;
    }
    return {
      x: x0,
      y: y0,
      w: Math.max(EM, box.x1 - box.x0) * s,
      h: (box.y1 - box.y0) * s,
      fontPx: EM * box.k * s,
      font,
    };
  };

  /** A lease for map `e`: the field's value, keys, typing, clipboard and end are the map's while it is lent. */
  const leaseFor = (e: Entity): EditorLease => {
    const mine: EditorLease = {
      part: MIND_MAP_PART,
      entity: e,
      label: "write on the mind map",
      // what the field holds as the lease begins; then the field's own (a session is open — the field is the truth)
      value: () => {
        if (seeded || want === undefined) return null;
        seeded = true;
        const w = want;
        queueMicrotask(() => {
          if (want === w) apply();
        });
        return w.value;
      },
      input(value) {
        if (editor === undefined) return;
        const el = element();
        // the field emptied with an idea selected, not written: its words were cut (or deleted from a menu) — the ideas go
        if (value === "" && editor.look()?.writing === false) {
          editor.cut();
          return;
        }
        editor.input(value, el?.selectionStart ?? value.length);
        want = undefined;
      },
      keydown(ev) {
        if (editor === undefined || ev.isComposing || ev.keyCode === 229) return false;
        const mod = isMac() ? ev.metaKey : ev.ctrlKey;
        if (ev.key === "Alt") {
          editor.alt(true);
          return false;
        }
        // ⇧⌥⌘C: the ideas selected alone, through the platform's own copy (the lease's lift answers it)
        if (mod && ev.shiftKey && ev.altKey && ev.code === "KeyC") {
          copyOnly = true;
          try {
            element()?.ownerDocument.execCommand("copy");
          } finally {
            copyOnly = false;
          }
          return true;
        }
        return editor.key({ key: ev.key, code: ev.code, shift: ev.shiftKey, alt: ev.altKey, mod });
      },
      caret() {},
      selection(from, to) {
        editor?.moved(from, to);
      },
      lift() {
        const c = editor?.copy(copyOnly);
        return c === undefined ? undefined : { text: c.text, html: c.html, piece: c.piece };
      },
      lay(paste) {
        const html = pasteHtml;
        pasteHtml = undefined;
        editor?.paste({ text: paste.text, html, piece: readClipPiece(paste.piece) });
        return true;
      },
      place,
      idle() {
        editor?.idle();
      },
      ended() {
        if (lease !== mine) return;
        lease = undefined;
        leased = undefined;
        want = undefined;
        editor?.ended();
      },
      live: () => h.world.isAlive(e),
    };
    return mine;
  };

  /** The field made ready for map `e` (a lease of its own, not lent yet). */
  const ready = (e: Entity): EditorLease => {
    if (lease === undefined || leased !== e) {
      lease = leaseFor(e);
      leased = e;
      seeded = false;
      want = undefined;
    }
    return lease;
  };
  /** The field lent for map `e`, the session on it begun (its centre selected, or what was selected). */
  const lend = (e: Entity): void => {
    if (dom === undefined || editor === undefined) return;
    const mine = ready(e);
    if (editor.on() !== e && !editor.begin(e)) {
      lease = undefined;
      leased = undefined;
      return;
    }
    if (dom.editor.lease() !== mine) {
      seeded = false;
      dom.editor.lend(mine);
      counts.leases += 1;
    }
    apply();
  };

  const ports: EditorPorts = {
    commit,
    undo: () => h.docs.undo?.() ?? false,
    redo: () => h.docs.redo?.() ?? false,
    field(value, from, to) {
      want = { value, from, to };
      seeded = false;
      apply();
      if (holds()) seeded = true;
    },
    fresh: freshSeed,
    ended(how) {
      const mine = lease;
      const e = leased;
      lease = undefined;
      leased = undefined;
      want = undefined;
      if (mine !== undefined && dom?.editor.lease() === mine) dom.editor.release(mine);
      // Esc on a map in a hand: the person left the map, so it is put down
      if (how === "esc" && e !== undefined && inHand() === e) {
        wasHeld = undefined;
        dom?.use(DESK_HOLD)?.putDown?.(e);
      }
    },
  };

  const modsOf = (ev: {
    shiftKey: boolean;
    altKey: boolean;
    metaKey: boolean;
    ctrlKey: boolean;
  }): Mods => ({
    shift: ev.shiftKey,
    alt: ev.altKey,
    mod: isMac() ? ev.metaKey : ev.ctrlKey,
  });
  /** The keys held with a press, and how far a press may move and still be a click: told to the writing before the desk tells it the press. */
  const onPointer = (ev: PointerEvent): void => {
    const hand = h.hand();
    writing?.setMods(modsOf(ev), hand === undefined ? undefined : 4 / Math.max(hand.frame.s, 1e-3));
  };
  const onKeyUp = (ev: KeyboardEvent): void => {
    if (ev.key === "Alt") editor?.alt(false);
  };
  const onPaste = (ev: ClipboardEvent): void => {
    if (ev.target === element() && holds())
      pasteHtml = ev.clipboardData?.getData("text/html") || undefined;
  };
  /** A press over the map in hand keeps the field's focus: its default would move the focus off the field and end the lease. */
  const onDown = (ev: PointerEvent): void => {
    onPointer(ev);
    const e = leased;
    const hand = h.hand();
    if (
      dom === undefined ||
      writing === undefined ||
      e === undefined ||
      hand === undefined ||
      hand.entity !== e
    )
      return;
    if (ev.target === dom.editor.element) return;
    const rect = writing.rectOf(e);
    if (rect === undefined) return;
    const r = dom.container.getBoundingClientRect();
    // the object's rect (the open extent) at the hand's frame, and the paper grown past it under the pen
    const grown = editor?.open() === true ? SHEET.overhang : 0;
    if (
      Math.abs(ev.clientX - r.left - hand.frame.cx) <= (rect.w / 2 + grown) * hand.frame.s &&
      Math.abs(ev.clientY - r.top - hand.frame.cy) <= (rect.h / 2 + grown) * hand.frame.s
    ) {
      if (!holds()) lend(e);
      ev.preventDefault();
    }
  };

  /** THE MAP'S TEXT PART: a tap on an idea's words of a map lying on the desk lends it the field. */
  const part: TextPart = {
    part: MIND_MAP_PART,
    tap(t: TextTap) {
      if (dom === undefined || editor === undefined || !t.found || t.hit === undefined)
        return undefined;
      const e = t.hit;
      if (!h.isKind(e) || !h.world.isAlive(e)) return undefined;
      const G = geometry(e);
      if (G === undefined) return undefined;
      const mine = ready(e);
      const x = (t.wx - G.origin[0]) / G.scale;
      const y = (t.wy - G.origin[1]) / G.scale;
      if (!editor.tap(e, x, y)) {
        // the bare paper: the desk's own (the press selected the map); a session on it stays as it is
        if (editor.on() !== e) {
          lease = undefined;
          leased = undefined;
        }
        return undefined;
      }
      counts.leases += dom.editor.lease() === mine ? 0 : 1;
      seeded = false;
      return { lease: mine };
    },
  };

  const hand: MapHand = {
    join(d) {
      dom = d;
      editor?.attach(ports);
      if (editor !== undefined) setEditor(h.world, editor);
      const w = d.container.ownerDocument.defaultView;
      d.container.addEventListener("pointerdown", onDown, { capture: true });
      d.container.addEventListener("pointermove", onPointer, { capture: true });
      d.container.addEventListener("pointerup", onPointer, { capture: true });
      w?.addEventListener("keyup", onKeyUp, true);
      w?.addEventListener("paste", onPaste, true);
      return part;
    },
    stats: () => ({ ...counts }),
    follow() {
      settle();
      if (dom === undefined || editor === undefined) return;
      const e = inHand();
      if (e === undefined) {
        // put down: the pen with it
        if (wasHeld !== undefined && editor.on() === wasHeld) editor.leave("blur");
        wasHeld = undefined;
        return;
      }
      wasHeld = e;
      // a map in a hand holds the field: lent as it is picked up, and again should a blur have ended it
      if (!holds() || leased !== e || editor.on() !== e) lend(e);
    },
    // nothing to follow: no size owed that was not tried, and the map in hand (if any) holds the field
    idle: () => {
      if (writing !== undefined)
        for (const [e, fit] of writing.misfits()) {
          if (editor?.on() === e && editor.open()) continue;
          const key = fitKey(fit);
          if (fitted.get(e) !== key && tried.get(e) !== key) return false;
        }
      const e = inHand();
      if (e === undefined) return wasHeld === undefined;
      return holds() && leased === e && editor?.on() === e;
    },
    dispose() {
      setEditor(h.world, undefined);
      editor?.attach(undefined);
      const w = dom?.container.ownerDocument.defaultView;
      dom?.container.removeEventListener("pointerdown", onDown, { capture: true });
      dom?.container.removeEventListener("pointermove", onPointer, { capture: true });
      dom?.container.removeEventListener("pointerup", onPointer, { capture: true });
      w?.removeEventListener("keyup", onKeyUp, true);
      w?.removeEventListener("paste", onPaste, true);
      const mine = lease;
      lease = undefined;
      leased = undefined;
      if (mine !== undefined && dom?.editor.lease() === mine) dom.editor.release(mine);
      dom = undefined;
    },
  };
  return hand;
}
