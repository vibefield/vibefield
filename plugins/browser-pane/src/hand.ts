// THE PANE'S HAND ON THE EDITOR (PT-3 rulings 6–9 — its DOM half, after LT2's reference consumer, the rig's `createRigLiveHand`):
// the pane's DRIVER on one desk, joined by its object's DOM half at the mount. While a pane is IN HAND it LEASES the desk's one
// editor for the page — lent in the frame it is first seen held (a pickup by ⏎ or a double-click alike), again should a blur end
// it, let go when the pane leaves the hand (`live()`):
//  - keys go to the page raw (a key, down and up — a printable one TYPES: the field takes it, and its text reaches the page as
//    text), the IME's composition as `compose` and its commit as text;
//  - the browser's CHORDS stay the browser's (ruling 7): ⌘L the address, ⌘R reload (stop while it loads), ⌘[ / ⌘] back and
//    forward — the lease runs them and takes the key; every other key is the page's;
//  - ESC first exits page fullscreen, otherwise stays the desk's (`open.escape: "desk"`) to put the pane down;
//  - a press over the held pane keeps the editor's focus (its default would move the focus off the textarea and end the lease).
// A second LEASE MODE is the ADDRESS (ruling 8): the editor placed over the head's capsule, holding the page's address; ⏎ goes
// where it says (`resolveAddress`), through the page's navigation; Esc cancels back to the page's lease (the pane stays in hand).
// PK-3 (2026-12-16): a pane with NO ADDRESS YET (`hasNoAddress` — no page to take keys) is lent the ADDRESS'S lease when it is
// picked up, its capsule empty: typing goes there at once. A press over it keeps that lease; ⏎ with nothing typed keeps it;
// Esc is the desk's (one press puts it down, as over a page).
//
// And the one write of its own (ruling 9): a page's NAVIGATION writes the `url` prop NOT UNDOABLY — a page's navigation is not a
// desk edit (⌘Z never sends the page back), but the pane remembers where it was. The hand writes what the desk state says a
// page is at that its record has not read (`PaneLocal.addressed`); the record then reads it.
// WO-5 (2026-11-27): into the pane's keeping on this desktop (`PaneLocal.keep`: the desk's homes, home.ts), never the board,
// so no address goes with the board; where the desk keeps no homes for it, its board's url as before. And a pane that lives on
// another desktop is never the hand's: ICE picks it up all the same (the pick-up is per type: petition WO-4), so the hand puts
// it down through the desk's hold at once and lends it nothing, so the double-tap and ⏎ come to nothing (DESIGN.md §8).
//
// The held bar's acts reach the hand on their world (`handOf` — a tool's act is handed the world and the object, never the desk).

import {
  type EditorLease,
  type EditorPlace,
  type Entity,
  type KindDriver,
  type KindDriverHost,
  type LiveInput,
  type ObjectDomHost,
  type World,
  writable,
} from "@vibefield/plugin-sdk/desk";
import { hasNoAddress, resolveAddress } from "./address";
import { mountAddressEditor } from "./address-editor";
import { propsCell, urlCell } from "./device";
import { setKeeper } from "./home";
import { bandLayout, type HeldPart, type PaneGeometry } from "./law";
import { BLANK_PAGE, isPageUrl, paneAddressOf } from "./live";
import type { PaneLocal } from "./local";

/** The pane's hand on a desk: its driver, which its DOM half joins at the mount. */
export interface PaneHand extends KindDriver {
  join(dom: ObjectDomHost): void;
  /** A control's act (the held bar's slot, its chord, the head's control): back, forward, reload — stop while it loads — or the address. */
  tool(e: Entity, control: HeldPart): void;
  /** The editor over the head's capsule (⌘L, the capsule pressed, the bar's slot): the page's address to edit. */
  address(e: Entity): void;
  /** BP-S5b (2026-11-28) — a TAP the desk read at rest on `e`, drawn as `G`, at the world point (`wx`, `wy`): on its badge it
   * opens the badge's list. True: it was the badge's. */
  tapped(e: Entity, G: PaneGeometry, wx: number, wy: number): boolean;
  /** What the hand has done (a test's and a smoke's witness). */
  stats(): PaneHandStats;
}

export interface PaneHandStats {
  /** Leases lent for a page in hand, and for its address. */
  readonly pageLeases: number;
  readonly addressLeases: number;
  /** Inputs the lease sent its page, chords it ran, addresses it went to. */
  readonly sent: number;
  readonly chords: number;
  readonly went: number;
  /** `url` writes for a page's own navigation (never an undo step). */
  readonly urls: number;
}

/** The hands by the world they act on — what a held tool's act (handed the world and the object) reaches. */
const hands = new WeakMap<World, PaneHand>();
export const handOf = (world: World): PaneHand | undefined => hands.get(world);

/**
 * BP-S5b (2026-11-28; finding 2) — THE BADGE AT REST, as the desk can tell it: ICE 0.23.0 names no part of an object at rest
 * (a kind's `hit` only picks there), but its desk routes every TAP — a press and release within the drag slop, the primary
 * button, no modifier — to the kinds' TEXT PARTS, with its world point and the object it exactly hit (none while an object
 * is in hand: in hand the badge is a named part of its own, `heldPartAt`). This part never takes the desk's editor: a tap on
 * a pane's badge opens the badge's list through the pane's hand, and every tap answers none, so the desk does with it what
 * it always does (the press selected the pane). One part a desk, whatever the pane.
 */
export function badgeTaps(dom: ObjectDomHost): {
  readonly part: string;
  tap(t: {
    readonly wx: number;
    readonly wy: number;
    readonly found: boolean;
    readonly hit: Entity | undefined;
  }): undefined;
} {
  return {
    part: "vibefield.browser-pane.badge",
    tap(t) {
      if (!t.found || t.hit === undefined) return undefined;
      const G = dom.geometryOf(t.hit) as PaneGeometry | undefined;
      if (G?.badge === undefined) return undefined;
      (dom.driver as PaneHand | undefined)?.tapped(t.hit, G, t.wx, t.wy);
      return undefined;
    },
  };
}

/** CDP's modifier mask (Alt 1, Ctrl 2, Meta 4, Shift 8 — `LiveInput` key's `mods`). */
const modsOf = (ev: KeyboardEvent): number =>
  (ev.altKey ? 1 : 0) | (ev.ctrlKey ? 2 : 0) | (ev.metaKey ? 4 : 0) | (ev.shiftKey ? 8 : 0);

/** The browser's chords in hand (ruling 7): ⌘ (or ctrl) with L, R, [ or ] — and what each runs. */
export function chordOf(
  ev: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">,
): HeldPart | undefined {
  if (!(ev.metaKey || ev.ctrlKey) || ev.altKey) return undefined;
  const k = ev.key.toLowerCase();
  if (k === "l") return "address";
  if (k === "r") return "reload";
  if (k === "[") return "back";
  if (k === "]") return "forward";
  return undefined;
}

/** A pane-frame rect (u, v centre and half extents) on the screen of the hand: its open extent drawn at `frame`. */
function onScreen(
  frame: { readonly cx: number; readonly cy: number; readonly s: number },
  extentV: number,
  u: number,
  v: number,
  hu: number,
  hv: number,
): EditorPlace {
  return {
    x: frame.cx + (u - hu) * frame.s,
    y: frame.cy + (v - extentV - hv) * frame.s,
    w: 2 * hu * frame.s,
    h: 2 * hv * frame.s,
    fontPx: Math.max(2 * hv * frame.s * 0.62, 6),
  };
}

/** PT-6a (M7 C1): how long a held pane's page must have been still — no frame arrived, no input sent — before the hand lets
 * the desk sleep (ms). */
export const HELD_QUIET_MS = 250;

/** The hand's seams a test fills: the cell its one write lands in (the pane type's url cell, from the catalog, by default);
 * the clock its quiet is read by (`performance.now()`, the faces' own). */
export interface PaneHandOptions {
  readonly cell?: () => ReturnType<typeof urlCell>;
  readonly now?: () => number;
  /** PI-1 (2026-11-24): whether pane `e` names a run (its `agentRun`): its address is written to `runAddress`, never to
   * `url`. By default read from the pane type's props cell; what cannot be read there is read as a run's. */
  readonly run?: (e: Entity) => boolean;
}

export function createPaneHand(h: KindDriverHost, opts: PaneHandOptions = {}): PaneHand {
  const cellOf = opts.cell ?? urlCell;
  const now = opts.now ?? (() => performance.now());
  /** The pane's board props: its props cell and its page's cell (its url's), as the world holds them. */
  const boardOf = (e: Entity): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const cell of [propsCell(), cellOf()])
      if (cell !== undefined)
        Object.assign(out, (h.world.get(e, cell) ?? {}) as Readonly<Record<string, unknown>>);
    return out;
  };
  /** WO-5 (2026-11-27): the pane's props as its record reads them — what it keeps on this desktop over its board's. */
  const propsOf = (e: Entity): Readonly<Record<string, unknown>> =>
    local()?.propsOf(e, boardOf(e)) ?? boardOf(e);
  /** WO-5: a pane in hand that this desktop does not run (it lives elsewhere, or where is not settled). */
  const away = (e: Entity): boolean => {
    const pane = local();
    return pane !== undefined && pane.where(e).is !== "here";
  };
  const isRun =
    opts.run ??
    ((e: Entity): boolean => {
      // PI-1 (2026-11-24): "cannot tell" (no props cell, no `agentRun` in it) is a run's: its moves go to `runAddress`,
      // which no reader opens for a person's pane, never to `url`. Only a definite "" names no run. WO-5: read where its
      // record reads it (a run is kept on this desktop, never on the board)
      return propsOf(e)["agentRun"] !== "";
    });
  /** PI-1 (2026-11-24): the prop pane `e`'s address lives in: a run's pane's `runAddress`, a person's pane's `url`. */
  const addressProp = (e: Entity): "runAddress" | "url" => (isRun(e) ? "runAddress" : "url");
  /** PK-3 (2026-12-16): pane `e` has no page to take keys — a pane with no address yet (a run's is always a live page). */
  const unaddressed = (e: Entity): boolean => {
    const { url, live } = paneAddressOf(propsOf(e));
    return !live && hasNoAddress(url);
  };
  let dom: ObjectDomHost | undefined;
  let addressEditor: ReturnType<typeof mountAddressEditor> | undefined;
  /** A FIELD OF THE HOST'S CHROME holds the keyboard (track OM, OM-1: the selection bar's Custom fields, in hand): the
   * page does not take it back while the person types there — a press over the pane does. Only a field outside the
   * desk's own container counts, and never the desk's one editor. */
  const chromeTyping = (): boolean => {
    const doc = dom?.container.ownerDocument;
    const el = doc?.activeElement as HTMLElement | null | undefined;
    if (dom === undefined || el == null || el === doc?.body || el === dom.editor.element)
      return false;
    if (dom.container.contains(el)) return false;
    return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(el.tagName);
  };
  /** The pane the editor is lent for, and the lease holding it — the page's or the address's (two leases: ICE's editor keeps a
   * lease it already holds and never asks its value again, so a switch of mode is a hand-over from one lease to the other). */
  let leased: Entity | undefined;
  let current: EditorLease | undefined;
  /** What the field held when the page was last sent its text (the page's lease empties the field each frame). */
  let sent = "";
  /** The address the address's lease starts from — handed to the field at its lend ("" empties it: PK-3, a pane with no
   * address yet); undefined once its session is open. */
  let seed: string | undefined;
  /** What the hand last wrote to each pane's `url` (a write awaits its record). */
  const written = new Map<Entity, string>();
  const counts = { pageLeases: 0, addressLeases: 0, sent: 0, chords: 0, went: 0, urls: 0 };
  const local = (): PaneLocal | undefined => h.local as PaneLocal | undefined;
  const send = (input: LiveInput): void => {
    if (leased !== undefined && local()?.send(leased, input) === true) counts.sent += 1;
  };
  /** The kind's pane in hand, settled or flying in — never one flying home. */
  const inHand = (): Entity | undefined => {
    const hand = h.hand();
    return hand !== undefined && !hand.landing && h.isKind(hand.entity) ? hand.entity : undefined;
  };
  const onKeyUp = (ev: KeyboardEvent): void => {
    if (current !== pageLease || chordOf(ev) !== undefined) return;
    send({ kind: "key", key: ev.key, code: ev.code, phase: "up", mods: modsOf(ev), repeat: false });
  };
  /** A press over the held pane keeps the editor's focus: its default would blur the field and end the lease mid-typing. */
  const onDown = (ev: PointerEvent): void => {
    if (current === addressLease && ev.target === dom?.editor.element) return;
    const e = leased;
    const hand = h.hand();
    const at = e === undefined ? undefined : local()?.layout(e);
    if (
      dom === undefined ||
      e === undefined ||
      hand === undefined ||
      hand.entity !== e ||
      at === undefined
    )
      return;
    const r = dom.container.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const y = ev.clientY - r.top;
    if (
      Math.abs(x - hand.frame.cx) <= (at.ext.w / 2) * hand.frame.s &&
      Math.abs(y - hand.frame.cy) <= (at.ext.h / 2) * hand.frame.s
    ) {
      // PK-3: a pane with no address keeps its address's lease (re-focused): there is no page to hand the keys to
      if (current === addressLease && unaddressed(e)) dom.editor.lend(addressLease);
      else if (current === addressLease) lend(e, pageLease);
      // A toolbar action or inactive native window can leave the lease held while
      // focus is elsewhere. Re-focus it without resetting the pending text buffer.
      else if (current === pageLease) dom.editor.lend(pageLease);
      ev.preventDefault();
    }
  };

  /** The editor lent for pane `e` — its page's lease or its address's; the one holding it hands over (the focus stays). */
  const lend = (e: Entity, lease: EditorLease): void => {
    if (dom === undefined) return;
    // PK-3 (2026-12-16): the address's lease already held for this pane is only focused again — never seeded again, or the
    // next frame's `value()` would put the seed over what is being typed (a capsule pressed while its field is open)
    const again = leased === e && current === lease && dom.editor.lease() === lease;
    leased = e;
    current = lease;
    sent = "";
    if (lease === addressLease && !again) {
      // WO-5: the address it keeps on this desktop (its board's where no homes are kept for it); PK-3: none (an empty
      // capsule) while it has no address yet
      const saved = propsOf(e)[addressProp(e)];
      const at = local()?.page(e)?.info.address ?? (typeof saved === "string" ? saved : "");
      seed = hasNoAddress(at) ? "" : at;
    }
    dom.editor.lend(lease, lease === addressLease ? (seed?.length ?? 0) : undefined);
    if (lease === addressLease) {
      addressEditor?.show(true);
      counts.addressLeases += 1;
      dom.editor.element.select();
    } else counts.pageLeases += 1;
    dom.editor.element.addEventListener("keyup", onKeyUp);
  };

  const run = (e: Entity, control: HeldPart): void => {
    if (control === "address") lend(e, addressLease);
    else local()?.act(e, control);
  };

  /** The address typed, gone to: a web page through the page's navigation; anything else written as the pane's url.
   * WO-5 (2026-11-27): a run's pane is a live page at any address, at about:blank for one that is no web page (live.ts
   * `paneAddressOf`): its page is sent there by this act, since the record no longer follows the url it reads. */
  const go = (e: Entity, text: string): void => {
    const url = resolveAddress(text);
    counts.went += 1;
    if (isPageUrl(url) && local()?.navigate(e, { action: "go", url }) === true) return;
    if (!isPageUrl(url) && isRun(e)) local()?.navigate(e, { action: "go", url: BLANK_PAGE });
    write(e, url);
  };

  /** The pane's `url` prop, written NOT undoably (ruling 9): a page's navigation is not a desk edit — into the url's own cell, so
   * an undo of the desk's edits to the pane's other props never re-asserts the address it replaced. PI-1 (2026-11-24): a run's
   * pane's address goes to its `runAddress` in the same cell, and its `url` is never written.
   * WO-5 (2026-11-27): kept on this desktop (`PaneLocal.keep`, the desk's homes), never written to the board: the board's
   * cell is written only where the desk keeps no homes for the pane (a host older than WO-4, a desk with no homes started),
   * and nothing at all where it does not live here. */
  const write = (e: Entity, url: string): void => {
    const prop = addressProp(e);
    if (propsOf(e)[prop] === url) return;
    const kept = local()?.keep(e, { [prop]: url });
    if (kept === "refused") return;
    if (kept === "kept") {
      counts.urls += 1;
      return;
    }
    const cell = cellOf();
    const session = writable(h.docs);
    if (cell === undefined || session === undefined) return;
    // WO mend C6 (2026-11-30): nothing is written of an entity the document no longer holds: a removed pane, still drawn
    // through the fade of its delete with its face, whose page moved under it. The store refuses an edit of one by a
    // throw, and a throw here is a strike against the kind (ICE's frame counts three, then draws every pane missing)
    if (session.store.keyOf(e) === undefined) return;
    const props = (h.world.get(e, cell) ?? {}) as Readonly<Record<string, unknown>>;
    if (props[prop] === url) return;
    session.store.transaction(
      (tx) => {
        tx.edit(e).set(cell, { ...props, [prop]: url });
      },
      { undoable: false },
    );
    counts.urls += 1;
  };

  /** The lease is over for `lease` — unless another of the hand's took the editor over (then it is that one's). */
  const ended = (lease: EditorLease): void => {
    // Also on hand-over to the page: `current` already names the new lease then.
    if (lease === addressLease) addressEditor?.show(false);
    if (current !== lease) return;
    dom?.editor.element.removeEventListener("keyup", onKeyUp);
    current = undefined;
    leased = undefined;
  };

  /** Where the editor stands: over the page's top line (where a page's IME candidates would show), or over the head's capsule. */
  /** BP-S5b (2026-11-28): a press on the badge IN HAND — its list grows from the badge where the hand's frame shows it. */
  const badgeInHand = (e: Entity): void => {
    const hand = h.hand();
    const at = local()?.layout(e);
    const place = local()?.badgePlace(e);
    if (hand === undefined || hand.entity !== e || at === undefined || place === undefined) return;
    const extentV = at.ext.cy - at.G.centre[1];
    const [u, v, hu, hv] = place.cap;
    const box = onScreen(hand.frame, extentV, u, v, hu, hv);
    local()?.openList(e, {
      on: "screen",
      cx: box.x + box.w / 2,
      cy: box.y + box.h / 2,
      w: box.w,
      h: box.h,
    });
  };

  const placeFor = (over: "page" | "address"): EditorPlace | null => {
    const e = leased;
    const hand = h.hand();
    const at = e === undefined ? undefined : local()?.layout(e);
    if (e === undefined || hand === undefined || hand.entity !== e || at === undefined) return null;
    const S = at.G.shape;
    const extentV = at.ext.cy - at.G.centre[1];
    if (over === "address") {
      const L = bandLayout(S);
      const [ax, ay, ahx, ahy] = L.address;
      const right = L.reload === null ? ax + ahx : L.reload[0] - L.glyph * 0.8;
      const left = ax - ahx;
      return onScreen(hand.frame, extentV, (left + right) / 2, ay, (right - left) / 2, ahy);
    }
    const [px, py, phx, phy] = S.page;
    const line = Math.min(phy, 10 * S.scale);
    return onScreen(hand.frame, extentV, px, py - phy + line, phx, line);
  };

  /** THE PAGE'S LEASE: its keys, its text, its IME — the browser's chords the lease's own, Esc the desk's. */
  const pageLease: EditorLease = {
    part: "vibefield.browser-pane.page",
    label: "type on the page",
    // emptied each frame: what the field typed went to the page
    value: () => {
      sent = "";
      return "";
    },
    input(v) {
      const add = v.startsWith(sent) ? v.slice(sent.length) : v;
      sent = v;
      if (add !== "") send({ kind: "text", text: add });
    },
    compose(text, caret) {
      send({ kind: "compose", text, caret });
    },
    commit(text) {
      if (text !== "") send({ kind: "text", text });
      sent = dom?.editor.element.value ?? "";
    },
    keydown(ev) {
      const e = leased;
      if (e === undefined) return false;
      // Exit page fullscreen first; otherwise Escape puts the pane back on the canvas.
      if (ev.key === "Escape" && local()?.page(e)?.info.extra?.fullscreen !== true) return false;
      const chord = chordOf(ev);
      if (chord !== undefined) {
        counts.chords += 1;
        run(e, chord);
        return true;
      }
      send({
        kind: "key",
        key: ev.key,
        code: ev.code,
        phase: "down",
        mods: modsOf(ev),
        repeat: ev.repeat,
      });
      // a printable key TYPES: the field takes it, its text the page's
      return !(ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey);
    },
    caret() {},
    place: () => placeFor("page"),
    idle() {},
    ended: () => ended(pageLease),
    live: () => leased !== undefined && inHand() === leased,
  };

  /** THE ADDRESS'S LEASE (ruling 8): the page's address to edit over the head's capsule — ⏎ goes there, Esc back to the page. */
  const addressLease: EditorLease = {
    part: "vibefield.browser-pane.address",
    label: "the page's address",
    // the page's address as the lease begins (none: an empty field); then the field's own (a session is open — the field
    // is the truth)
    value: () => {
      const v = seed;
      seed = undefined;
      return v ?? null;
    },
    input() {},
    keydown(ev) {
      const e = leased;
      if (e === undefined) return false;
      if (ev.key === "Enter" && !ev.isComposing) {
        const text = dom?.editor.element.value ?? "";
        // PK-3: nothing typed on a pane with no address goes nowhere, and the capsule keeps the keys
        if (text.trim() === "" && unaddressed(e)) return true;
        if (text.trim() !== "") go(e, text);
        lend(e, pageLease);
        return true;
      }
      const chord = chordOf(ev);
      if (chord === "address") {
        dom?.editor.element.select();
        return true;
      }
      if (chord !== undefined) {
        run(e, chord);
        return true;
      }
      // Escape cancels; Tab returns keyboard focus to the page.
      if (ev.key === "Escape" || ev.key === "Tab") {
        // PK-3: a pane with no address has no page to return to — Esc is the desk's (not taken: it puts the pane down),
        // and Tab is taken, the keys left in the capsule
        if (unaddressed(e)) return ev.key === "Tab";
        lend(e, pageLease);
        return true;
      }
      return false;
    },
    caret() {},
    place: () => placeFor("address"),
    idle() {},
    ended: () => ended(addressLease),
    live: () => leased !== undefined && inHand() === leased,
  };

  const hand: PaneHand = {
    join(d) {
      dom = d;
      addressEditor = mountAddressEditor(d);
      d.container.addEventListener("pointerdown", onDown, { capture: true });
      local()?.bind({ address: (e) => lend(e, addressLease), badge: badgeInHand });
    },
    tool: run,
    address: (e) => lend(e, addressLease),
    tapped: (e, G, wx, wy) => local()?.tapped(e, G, wx, wy) === true,
    stats: () => ({ ...counts }),
    follow() {
      // ruling 9: a page's own navigation, written into its url — once per address, never an undo step
      const at = local()?.addressed();
      if (at !== undefined)
        for (const [e, url] of at) {
          if (written.get(e) === url) continue;
          written.set(e, url);
          write(e, url);
        }
      const e = inHand();
      // WO-5 (2026-11-27): a pane this desktop does not run is not the hand's — put down at once through the desk's hold
      // (a host older than WO-5 lends no put-down: it stays in hand, and still nothing of it is lent or sent)
      if (e !== undefined && away(e)) {
        local()?.hold()?.putDown?.(e);
        const holding = dom?.editor.lease();
        if (holding === pageLease || holding === addressLease) dom?.editor.release(holding);
        return;
      }
      if (dom === undefined || e === undefined || chromeTyping()) return;
      const holding = dom.editor.lease();
      if (leased === e && (holding === pageLease || holding === addressLease)) return;
      // PK-3: a pane with no address yet takes typing into its capsule at once
      lend(e, unaddressed(e) ? addressLease : pageLease);
    },
    // idle once every address a page went to has been written (or refused — a read-only document) and nothing is held —
    // PT-6a (M7 C1): or the pane is held, its lease the hand's, and its page has not stirred it (a frame arrived, an input sent)
    // for HELD_QUIET_MS: the desk sleeps. What moves wakes it: a frame's arrival (the face wakes its kind), the hand's input,
    // the lease's end (the editor wakes the loop — and the hand, not idle while the lease is not its, lends it again); the
    // head's own motions are its kind's `due`. (Before: never idle while held — a still page held stepped the desk every frame.)
    idle: () => {
      for (const [e, url] of local()?.addressed() ?? []) if (written.get(e) !== url) return false;
      const e = inHand();
      // WO-5: a pane in hand that does not live here is owed its put-down, where the host lends one
      if (e !== undefined && away(e) && local()?.hold()?.putDown !== undefined) return false;
      if (chromeTyping()) return true;
      if (e === undefined) return leased === undefined;
      // (the lease's end clears `leased` — `ended` — so a hand whose lease went is not idle until it lends again)
      if (leased !== e) return false;
      return now() - (local()?.stirred(e) ?? Number.NEGATIVE_INFINITY) >= HELD_QUIET_MS;
    },
    dispose() {
      hands.delete(h.world);
      setKeeper(h.world, undefined);
      dom?.container.removeEventListener("pointerdown", onDown, { capture: true });
      const holding = dom?.editor.lease();
      if (holding === pageLease || holding === addressLease) dom?.editor.release(holding);
      addressEditor?.dispose();
      local()?.bind(undefined);
    },
  };
  hands.set(h.world, hand);
  // WO-5: the pane's acts (Device, Mute) read and keep its props through the desk's local, by their world
  const keeper = local();
  if (keeper !== undefined) setKeeper(h.world, keeper);
  return hand;
}
