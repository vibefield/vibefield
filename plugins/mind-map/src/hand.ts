// THE MAP'S HAND — its driver on one desk, joined by its object's DOM half: what joins the editor (editor.ts) to the
// document, to the desk's ONE focused field and to the hand a map is opened in.
//
// - THE DOCUMENT. A change lands as ONE transaction on the map's own cell. The object's place and size are never
//   written here: a map's sheet is one size, whatever the map.
// - THE FIELD. While a map is opened the desk's editor is LENT to it (an `EditorLease`): the field holds the words of
//   the idea leading — selected whole while the idea is selected, so a key typed writes over it, a caret while it is
//   written — and gives the map its keys, its typing (an input method's too), its copy, cut and paste, and the idle
//   that lands a draft. The field is invisible: the map draws its own words, caret and wash.
// - THE HAND. A map opened is lent the field at once, and lets go of it when it is put down. On the desk a map takes
//   nothing: no tap, no key, no press. Opened, the desk tells it its presses and its plain wheel (`KindLocal.held`); the
//   keys held with a press (⌘, ⇧, ⌥) are read here, where the browser says them, and so is what the hand would keep for
//   itself and an endless map needs: a pinch or ⌘ with the wheel (the desk brings the OBJECT closer with it; here the
//   sheet stays and the MAP comes closer), and a drag with Space or the middle button, which slides the map.

import {
  DESK_HOLD,
  type EditorLease,
  type EditorPlace,
  type Entity,
  freshSeed,
  type KindDriver,
  type KindDriverHost,
  type ObjectDomHost,
  PEN_FACES,
  type TextPart,
  writable,
} from "@vibefield/plugin-sdk/desk";
import { setEditor } from "./acts";
import { cellOf } from "./cells";
import type { EditorPorts, Mods } from "./editor";
import { MAP_CELL_MAX, MIND_MAP_PART } from "./ids";
import { EM, MAP_FACE, VIEW } from "./law";
import { encodeMap, type MindMap } from "./model";
import { readClipPiece } from "./outline";
import type { MapWriting } from "./writing";

/** The map's hand on a desk: its driver, which its DOM half joins when it is made. */
export interface MapHand extends KindDriver {
  /** The DOM half joins: the field and the container. Answers the map's text part, which takes no tap. */
  join(dom: ObjectDomHost): TextPart;
  /** What the hand has done (a test's and a smoke's witness). */
  stats(): MapHandStats;
}
export interface MapHandStats {
  /** Changes landed, and leases lent. */
  readonly commits: number;
  readonly leases: number;
}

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
  /** Space is down, and whether a drag used it; a drag sliding the map: where it was, and its pointer. */
  let space: { used: boolean; readonly shift: boolean } | undefined;
  let slide: { x: number; y: number; readonly pointer: number } | undefined;
  const counts = { commits: 0, leases: 0 };

  const commit: EditorPorts["commit"] = (e, map: MindMap, opts) => {
    const session = writable(h.docs);
    const cell = cellOf("map");
    if (writing === undefined || session === undefined || cell === undefined) return false;
    // nothing is written of an object the document no longer holds (a removed map, still drawn through its fade)
    if (session.store.keyOf(e) === undefined) return false;
    const words = encodeMap(map);
    if (words.length > MAP_CELL_MAX) return false;
    session.store.transaction(
      (tx) => {
        tx.edit(e).set(cell, { ...(h.world.get(e, cell) ?? {}), map: words });
      },
      { undoable: opts.undoable },
    );
    writing.adopt(e, words, map);
    counts.commits += 1;
    h.wake();
    return true;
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
    // the open extent is the sheet, drawn at the hand's frame
    const at = writing.toSheet(e, box.x0, box.y0);
    const to = writing.toSheet(e, box.x1, box.y1);
    if (hand === undefined || hand.entity !== e || at === undefined || to === undefined)
      return null;
    const x0 = hand.frame.cx + at[0] * hand.frame.s;
    const y0 = hand.frame.cy + at[1] * hand.frame.s;
    const s = ((to[0] - at[0]) / Math.max(box.x1 - box.x0, 1e-6)) * hand.frame.s;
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
        // Space on an idea selected: held with a drag it slides the map; let go with none, it is the map's key (a fold)
        if (ev.key === " " && !mod && !ev.altKey && editor.look()?.writing === false) {
          if (!ev.repeat) space = { used: false, shift: ev.shiftKey };
          return true;
        }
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
  /** The field lent for map `e`, the session on it begun (its centre selected, or what was when the field was last taken). */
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
      space = undefined;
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
  /** The map in hand under the pointer's event: its point on the sheet (the open extent's units), and whether it is on it. */
  const onSheet = (
    ev: MouseEvent,
  ):
    | { readonly e: Entity; readonly x: number; readonly y: number; readonly on: boolean }
    | undefined => {
    const e = inHand();
    const at = h.hand();
    if (dom === undefined || writing === undefined || e === undefined || at === undefined)
      return undefined;
    const r = dom.container.getBoundingClientRect();
    const x = (ev.clientX - r.left - at.frame.cx) / at.frame.s;
    const y = (ev.clientY - r.top - at.frame.cy) / at.frame.s;
    const size = writing.sizeOf(e);
    const on = size !== undefined && Math.abs(x) <= size.w / 2 && Math.abs(y) <= size.h / 2;
    return { e, x, y, on };
  };
  /** What a press and a wheel are read with: told to the writing before the desk tells it the press. */
  const sayPx = (): void => {
    const at = h.hand();
    if (at !== undefined) writing?.setPx(1 / Math.max(at.frame.s, 1e-3));
  };
  const onPointer = (ev: PointerEvent): void => {
    writing?.setMods(modsOf(ev));
    sayPx();
    if (slide === undefined || ev.pointerId !== slide.pointer) return;
    const e = inHand();
    if (ev.type === "pointerup" || ev.type === "pointercancel" || e === undefined) {
      slide = undefined;
      writing?.setCarried(undefined);
      return;
    }
    // the paper's own way: the map goes with the pointer
    writing?.pan(e, slide.x - ev.clientX, slide.y - ev.clientY);
    slide.x = ev.clientX;
    slide.y = ev.clientY;
  };
  const onKeyUp = (ev: KeyboardEvent): void => {
    if (ev.key === "Alt") editor?.alt(false);
    if (ev.key !== " " || space === undefined) return;
    const { used, shift } = space;
    space = undefined;
    if (!used && holds()) editor?.key({ key: " ", code: "Space", shift, alt: false, mod: false });
  };
  const onPaste = (ev: ClipboardEvent): void => {
    if (ev.target === element() && holds())
      pasteHtml = ev.clipboardData?.getData("text/html") || undefined;
  };
  /** A press over the map in hand keeps the field's focus: its default would move the focus off the field and end the lease. */
  const onDown = (ev: PointerEvent): void => {
    onPointer(ev);
    if (dom === undefined || ev.target === dom.editor.element) return;
    const at = onSheet(ev);
    if (at === undefined || !at.on) return;
    if (!holds()) lend(at.e);
    if (ev.button === 1 || (ev.button === 0 && space !== undefined)) {
      if (space !== undefined) space.used = true;
      slide = { x: ev.clientX, y: ev.clientY, pointer: ev.pointerId };
      writing?.setCarried(ev.button === 0 ? "press" : "point");
    }
    ev.preventDefault();
  };
  /**
   * A pinch, or ⌘ with the wheel, while a map is in the hand: the MAP comes closer about the pointer, its sheet as large as
   * it was. The desk would bring the object closer, so the event goes no further: it is heard at the window, before the
   * desk's own listener. A plain wheel is told to the map by the desk itself (`open.wheel`).
   */
  const onWheel = (ev: WheelEvent): void => {
    sayPx();
    if (!ev.ctrlKey && !ev.metaKey) return;
    const at = onSheet(ev);
    if (at === undefined || dom?.container.contains(ev.target as Node | null) !== true) return;
    ev.preventDefault();
    ev.stopPropagation();
    const line = ev.deltaMode === 1 ? 16 : 1;
    writing?.zoom(at.e, at.x, at.y, Math.exp(-ev.deltaY * line * VIEW.rate));
  };

  const hand: MapHand = {
    join(d) {
      dom = d;
      editor?.attach(ports);
      if (editor !== undefined) setEditor(h.world, editor);
      const w = d.container.ownerDocument.defaultView;
      d.container.addEventListener("pointerdown", onDown, { capture: true });
      d.container.addEventListener("pointermove", onPointer, { capture: true });
      w?.addEventListener("wheel", onWheel, { capture: true, passive: false });
      w?.addEventListener("pointerup", onPointer, true);
      w?.addEventListener("pointercancel", onPointer, true);
      w?.addEventListener("keyup", onKeyUp, true);
      w?.addEventListener("paste", onPaste, true);
      // it takes no tap: a map lying on the desk is a still, and the hand leases the field itself
      return { part: MIND_MAP_PART };
    },
    stats: () => ({ ...counts }),
    follow() {
      if (dom === undefined || editor === undefined) return;
      const e = inHand();
      if (e === undefined) {
        // put down: the pen with it
        if (wasHeld !== undefined && editor.on() === wasHeld) editor.leave("blur");
        if (wasHeld !== undefined) editor.forget();
        wasHeld = undefined;
        return;
      }
      wasHeld = e;
      sayPx();
      // a map in a hand holds the field: lent as it is picked up, and again should a blur have ended it
      if (!holds() || leased !== e || editor.on() !== e) lend(e);
    },
    // nothing to follow: the map in hand (if any) holds the field
    idle: () => {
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
      w?.removeEventListener("wheel", onWheel, { capture: true });
      w?.removeEventListener("pointerup", onPointer, true);
      w?.removeEventListener("pointercancel", onPointer, true);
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
