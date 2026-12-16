// PT-3 — THE PANE'S HAND ON THE EDITOR (src/hand.ts): its driver on a FAKE desk — a hand that holds a pane or not, the desk's one
// editor (lent, released, its textarea's value and keyup), a container a press lands on, the document a write commits into —
// and a FAKE desk state that records what the hand asks of it. While a pane is in hand the PAGE's lease holds the keys: a key goes
// to the page raw (a printable one types, its text the page's), the IME's composition and its commit too; Esc is the desk's; the
// browser's chords are the lease's (⌘L ⌘R ⌘[ ⌘]). The ADDRESS lease edits the page's address over the head's capsule: ⏎ goes
// there, Esc back to the page. A press over the held pane keeps the editor's focus. A page's own navigation writes its url NOT
// undoably, once per address. The held bar's acts reach the hand on their world.
import type {
  BrowserNavigationCommand,
  EditorLease,
  EditorPlace,
  Entity,
  HeldToolApi,
  KindDriverHost,
  LiveInput,
  ObjectDomHost,
  World,
} from "@vibefield/plugin-sdk/desk";
import { describe, expect, it, vi } from "vitest";
import {
  bandLayout,
  chordOf,
  createPaneHand,
  type HeldPart,
  handOf,
  openExtent,
  PANE_ON_ITS_BOARD,
  PANE_SIZE,
  PANE_TOOLS,
  type PaneWhere,
  paneProps,
  resolvePane,
  SAMPLE_URL,
  shapeOf,
} from "../src";
import { HELD_QUIET_MS } from "../src/hand";
import { LAMP } from "../src/law";

// PI-1 (2026-11-24): the props cell the hand's DEFAULT run reader reads (`propsCell`, the catalog's `props` group; a test
// tree may not name the SDK's canvas door, so the lookup is stood in here). None unless a row names one (the rows that tell
// the hand outright pass `run`).
const catalog = vi.hoisted(() => ({ cell: undefined as unknown }));
vi.mock("../src/device", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, propsCell: () => catalog.cell };
});

const PAGE = "http://127.0.0.1:4321/page";
const NEXT = "http://127.0.0.1:4321/next";
const S = shapeOf(PANE_SIZE);
const RECT = { cx: 300, cy: 200, w: PANE_SIZE.w, h: PANE_SIZE.h };
const G = resolvePane(RECT, { lift: 0, hover: 0, fade: 1 }, S, LAMP, undefined, 0, true);
const EXT = openExtent(RECT, S);
/** The held pane on screen: its extent's centre at (600, 400), 0.4 CSS px a desk unit. */
const FRAME = { cx: 600, cy: 400, s: 0.4 };

/** A desk state that records what the hand asks of it — the page's words its test sets. */
function fakeLocal() {
  const calls = {
    sent: [] as { e: Entity; input: LiveInput }[],
    acts: [] as { e: Entity; control: HeldPart }[],
    navigations: [] as { e: Entity; command: BrowserNavigationCommand }[],
  };
  let addressed = new Map<Entity, string>();
  let bound: { address(e: Entity): void } | undefined;
  /** PT-6a (M7 C1): when pane 1's page last stirred it (the faces' stamp), and the clock a send stamps by */
  let stirredAt: number | undefined;
  let clock: () => number = () => 0;
  /** PK-3: whether pane 1 shows a page (a pane with no address yet shows none) */
  let paged = true;
  const info = {
    address: PAGE,
    loading: undefined as number | undefined,
    extra: undefined as Record<string, unknown> | undefined,
  };
  /** WO-5 (2026-11-27): where the pane lives (here, on its own board props, unless a row says otherwise), what it keeps
   * on this desktop, and what the desk's hold was asked to put down */
  let where: PaneWhere = PANE_ON_ITS_BOARD;
  const kept: { e: Entity; patch: Readonly<Record<string, unknown>> }[] = [];
  const putDown: Entity[] = [];
  const keeping = (): "store" | "board" | "away" =>
    where.is !== "here" ? "away" : where.kept === undefined ? "board" : "store";
  const local = {
    where: () => where,
    propsOf: (_e: Entity, board: Readonly<Record<string, unknown>>) => paneProps(board, where),
    keeping,
    keep: (e: Entity, patch: Readonly<Record<string, unknown>>) => {
      const how = keeping();
      if (how === "store" && where.is === "here") {
        kept.push({ e, patch });
        where = { is: "here", kept: { ...where.kept, ...patch } };
        return "kept" as const;
      }
      return how === "away" ? ("refused" as const) : ("board" as const);
    },
    hold: () => ({
      pickUp: () => false,
      putDown: (e: Entity) => {
        putDown.push(e);
        return true;
      },
    }),
    send: (e: Entity, input: LiveInput) => {
      calls.sent.push({ e, input });
      stirredAt = clock();
      return true;
    },
    stirred: (e: Entity) => (e === 1 ? stirredAt : undefined),
    act: (e: Entity, control: HeldPart) => calls.acts.push({ e, control }),
    navigate: (e: Entity, command: BrowserNavigationCommand) => {
      calls.navigations.push({ e, command });
      return true;
    },
    layout: (e: Entity) => (e === 1 ? { G, ext: EXT, zoom: FRAME.s } : undefined),
    page: (e: Entity) =>
      e === 1 && paged ? { key: "k-1", state: { is: "live" as const }, info } : undefined,
    addressed: () => addressed,
    bind: (hand: { address(e: Entity): void } | undefined) => {
      bound = hand;
    },
  };
  return {
    local,
    calls,
    info,
    kept,
    putDown,
    /** WO-5: the pane lives `at` from now */
    live: (at: PaneWhere) => {
      where = at;
    },
    setAddressed: (m: Map<Entity, string>) => {
      addressed = m;
    },
    bound: () => bound,
    /** a frame of pane 1's page arrived (or the local sent it the hand's input) at `at` */
    stir: (at: number) => {
      stirredAt = at;
    },
    clockBy: (now: () => number) => {
      clock = now;
    },
    /** PK-3: pane 1 shows no page from now (a pane with no address yet) */
    unpage: () => {
      paged = false;
    },
  };
}

/** The desk's one editor: what is lent, its textarea (value, keyup, select), its release. */
function fakeEditor() {
  const listeners = new Map<string, (ev: KeyboardEvent) => void>();
  let held: EditorLease | undefined;
  const lends: { lease: EditorLease; caret: number | undefined }[] = [];
  const attributes = new Map<string, string>();
  const element = {
    getAttribute: (key: string) => attributes.get(key) ?? null,
    setAttribute: (key: string, value: string) => attributes.set(key, value),
    removeAttribute: (key: string) => attributes.delete(key),
    value: "",
    selected: 0,
    toggleAttribute() {},
    addEventListener: (type: string, fn: (ev: KeyboardEvent) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    select() {
      element.selected += 1;
    },
  };
  const editor = {
    element,
    // as ICE's (desk/src/host/editor.ts): a lease that holds it is only focused again; another ENDS first, then the new one's
    // value is asked as it begins (null: keep the field's own)
    lend(lease: EditorLease, caret?: number) {
      lends.push({ lease, caret });
      if (held === lease) return;
      held?.ended();
      held = lease;
      const v = lease.value();
      element.value = v ?? element.value;
    },
    release(lease?: EditorLease) {
      if (lease === undefined || lease === held) {
        held?.ended();
        held = undefined;
      }
    },
    lease: () => held,
  };
  return {
    editor,
    element,
    lends,
    keyup: (ev: Partial<KeyboardEvent>) => listeners.get("keyup")?.(ev as KeyboardEvent),
  };
}

function setup(
  opts: {
    inHand?: boolean;
    readOnly?: boolean;
    now?: () => number;
    /** true or false tells the hand outright; "read" leaves it its own reader (the catalog's props cell). */
    run?: boolean | "read";
    agentRun?: string;
  } = {},
) {
  const L = fakeLocal();
  if (opts.now !== undefined) L.clockBy(opts.now);
  const E = fakeEditor();
  const writes: { e: Entity; value: unknown; opts: unknown }[] = [];
  const props: Record<string, unknown> = {
    url: PAGE,
    device: "laptop",
    ...(opts.agentRun === undefined ? {} : { agentRun: opts.agentRun }),
  };
  const cell = { name: "props" } as never;
  let inHand = opts.inHand ?? true;
  /** WO mend C6 (2026-11-30): whether the document keys the pane (a removed pane is keyed no longer) */
  let keyed = true;
  const world = {
    get: (_e: Entity, c: unknown) => (c === cell ? props : undefined),
  } as unknown as World;
  const docs = {
    current: () => ({
      store: {
        keyOf: (e: Entity) => (keyed && e === 1 ? "pane-1" : undefined),
        transaction(fn: (tx: unknown) => void, o: unknown) {
          fn({
            edit: (e: Entity) => ({
              set: (_c: unknown, value: unknown) => {
                writes.push({ e, value, opts: o });
              },
            }),
          });
        },
      },
      liveWriter: {},
      readOnly: opts.readOnly === true,
      versionReport: () => ({
        docSchema: 1,
        localSchema: 1,
        newerInDoc: [],
        olderInDoc: [],
        renamedInDoc: {},
      }),
    }),
  };
  const h = {
    world,
    docs,
    local: L.local,
    look: () => undefined,
    isKind: (e: Entity) => e === 1,
    kind: () => undefined,
    provides: () => undefined,
    geometryOf: () => G,
    heldToWorld: () => undefined,
    hand: () => (inHand ? { entity: 1 as Entity, landing: false, frame: FRAME } : undefined),
    refused: () => {},
    wake: () => {},
  } as unknown as KindDriverHost;
  // PI-1 (2026-11-24): whether the pane names a run (its `agentRun`), as the hand is told — or read by its own reader
  const runs = opts.run === "read" ? {} : { run: () => opts.run === true };
  const hand = createPaneHand(h, {
    cell: () => cell,
    ...(opts.now === undefined ? {} : { now: opts.now }),
    ...runs,
  });
  const downs: ((ev: PointerEvent) => void)[] = [];
  const dom = {
    container: {
      ownerDocument: { createElement: () => ({ textContent: "", remove() {} }) },
      appendChild() {},
      addEventListener: (_t: string, fn: (ev: PointerEvent) => void) => downs.push(fn),
      removeEventListener: () => downs.splice(0),
      getBoundingClientRect: () => ({ left: 10, top: 20 }),
    },
    editor: E.editor,
    driver: hand,
  } as unknown as ObjectDomHost;
  hand.join(dom);
  const lease = (): EditorLease => {
    const l = E.editor.lease();
    if (l === undefined) throw new Error("nothing lent");
    return l;
  };
  return {
    ...L,
    ...E,
    hand,
    world,
    writes,
    props,
    cell,
    lease,
    press: (x: number, y: number, target?: unknown) => {
      const ev = { clientX: x, clientY: y, target, preventDefault: vi.fn() };
      for (const fn of downs) fn(ev as unknown as PointerEvent);
      return ev.preventDefault;
    },
    letGo: () => {
      inHand = false;
    },
    unkey: () => {
      keyed = false;
    },
  };
}

/** A key as the editor's textarea sees it. */
const key = (k: string, more: Partial<KeyboardEvent> = {}): KeyboardEvent =>
  ({
    key: k,
    code: k.length === 1 ? `Key${k.toUpperCase()}` : k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    ...more,
  }) as KeyboardEvent;

describe("the pane's hand on the editor (PT-3 rulings 6–9)", () => {
  it("lends the PAGE's lease in the frame a pane is first held, again after a blur, and lets it go when the pane leaves the hand", () => {
    const t = setup();
    t.hand.follow(0);
    expect(t.lends).toHaveLength(1);
    expect(t.lease().part).toBe("vibefield.browser-pane.page");
    expect(t.lease().live?.()).toBe(true);
    // held still: no second lend
    t.hand.follow(1);
    expect(t.lends).toHaveLength(1);
    // a blur ended it: lent again
    t.editor.release();
    t.hand.follow(2);
    expect(t.lends).toHaveLength(2);
    // the pane put down: the lease is no longer live, and the hand is idle
    const lease = t.lease();
    t.letGo();
    expect(lease.live?.()).toBe(false);
    t.editor.release();
    expect(t.hand.idle?.()).toBe(true);
    expect(t.hand.stats()).toMatchObject({ pageLeases: 2, addressLeases: 0 });
  });

  it("uses Escape to exit page fullscreen, then lets a subsequent Escape put the pane down", () => {
    const t = setup();
    t.hand.follow(0);
    t.info.extra = { fullscreen: true };
    expect(t.lease().keydown(key("Escape"))).toBe(true);
    expect(t.calls.sent.at(-1)?.input).toMatchObject({ kind: "key", key: "Escape", phase: "down" });
    t.info.extra = undefined;
    const sent = t.calls.sent.length;
    expect(t.lease().keydown(key("Escape"))).toBe(false);
    expect(t.calls.sent).toHaveLength(sent);
  });

  it("PT-6a (M7, C1) — a HELD pane lets the desk SLEEP once its lease is the hand's and its page has not stirred it for 250 ms; a frame's arrival, a key, a wheel and the lease's end each wake it (before: never idle while held — a still page held stepped the desk every frame)", () => {
    let t0 = 1_000;
    const t = setup({ now: () => t0 });
    // held: the first frame lends the page's lease — then, nothing stirring, the hand is idle
    expect(t.hand.idle?.()).toBe(false);
    t.hand.follow(0);
    expect(t.lends).toHaveLength(1);
    expect(t.hand.idle?.()).toBe(true);
    // a frame of its page arrives: awake for 250 ms from it
    t.stir(t0);
    expect(t.hand.idle?.()).toBe(false);
    t0 += HELD_QUIET_MS - 1;
    expect(t.hand.idle?.()).toBe(false);
    t0 += 1;
    expect(t.hand.idle?.()).toBe(true);
    // a key through the lease: sent to the page — awake again
    t.lease().keydown(key("a"));
    expect(t.calls.sent.at(-1)?.input).toMatchObject({ kind: "key", phase: "down" });
    expect(t.hand.idle?.()).toBe(false);
    t0 += HELD_QUIET_MS;
    expect(t.hand.idle?.()).toBe(true);
    // a wheel over the page (the local sends the hand's own input): awake
    t.stir(t0);
    expect(t.hand.idle?.()).toBe(false);
    t0 += HELD_QUIET_MS;
    expect(t.hand.idle?.()).toBe(true);
    // the lease's end (a blur): not idle until it is lent again, whatever the quiet
    t.editor.release();
    expect(t.hand.idle?.()).toBe(false);
    t.hand.follow(1);
    expect(t.lends).toHaveLength(2);
    expect(t.hand.idle?.()).toBe(true);
    // an address its record has not read: never idle (as before)
    t.setAddressed(new Map([[1 as Entity, NEXT]]));
    expect(t.hand.idle?.()).toBe(false);
  });

  it("keys go to the page RAW — a printable one types, its text the page's — the IME's composition and its commit; Esc is the desk's", () => {
    const t = setup();
    t.hand.follow(0);
    const lease = t.lease();
    // a printable key: sent down, then the FIELD types it (false — the editor does not prevent it), its text the page's
    expect(lease.keydown(key("a"))).toBe(false);
    lease.input("a");
    lease.input("ab");
    // a key the field does not type (an arrow, ⌘C): sent, and taken
    expect(lease.keydown(key("ArrowLeft"))).toBe(true);
    expect(lease.keydown(key("c", { metaKey: true }))).toBe(true);
    t.keyup({
      key: "a",
      code: "KeyA",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: true,
    });
    // the IME: its composition as it runs, then its commit as text
    lease.compose?.("", 0);
    lease.compose?.("にほ", 2);
    lease.commit?.("日本");
    // Esc: declined — the keymap puts the pane down in one press; nothing sent
    const before = t.calls.sent.length;
    expect(lease.keydown(key("Escape"))).toBe(false);
    expect(t.calls.sent).toHaveLength(before);
    expect(t.calls.sent.map((c) => c.input)).toEqual([
      { kind: "key", key: "a", code: "KeyA", phase: "down", mods: 0, repeat: false },
      { kind: "text", text: "a" },
      { kind: "text", text: "b" },
      { kind: "key", key: "ArrowLeft", code: "ArrowLeft", phase: "down", mods: 0, repeat: false },
      { kind: "key", key: "c", code: "KeyC", phase: "down", mods: 4, repeat: false },
      { kind: "key", key: "a", code: "KeyA", phase: "up", mods: 8, repeat: false },
      { kind: "compose", text: "", caret: 0 },
      { kind: "compose", text: "にほ", caret: 2 },
      { kind: "text", text: "日本" },
    ]);
    // the page lease empties the field each frame: what it typed went to the page
    expect(lease.value()).toBe("");
  });

  it("the browser's CHORDS are the lease's (ruling 7): ⌘L the address, ⌘R reload, ⌘[ back, ⌘] forward — taken, never sent", () => {
    const t = setup();
    t.hand.follow(0);
    const lease = t.lease();
    expect(lease.keydown(key("r", { metaKey: true }))).toBe(true);
    expect(lease.keydown(key("[", { metaKey: true, code: "BracketLeft" }))).toBe(true);
    expect(lease.keydown(key("]", { ctrlKey: true, code: "BracketRight" }))).toBe(true);
    expect(t.calls.acts).toEqual([
      { e: 1, control: "reload" },
      { e: 1, control: "back" },
      { e: 1, control: "forward" },
    ]);
    // ⌘L takes up the address: the editor lent again, in the address's mode
    expect(lease.keydown(key("l", { metaKey: true }))).toBe(true);
    expect(t.lends).toHaveLength(2);
    expect(t.hand.stats()).toMatchObject({ chords: 4, addressLeases: 1 });
    // none of them reached the page; their release neither
    t.keyup({
      key: "r",
      code: "KeyR",
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    });
    expect(t.calls.sent).toEqual([]);
    // the chords as the lease reads them: ⌘ or ctrl, never with ⌥
    expect(chordOf({ key: "L", metaKey: true, ctrlKey: false, altKey: false })).toBe("address");
    expect(chordOf({ key: "r", metaKey: true, ctrlKey: false, altKey: true })).toBeUndefined();
    expect(chordOf({ key: "r", metaKey: false, ctrlKey: false, altKey: false })).toBeUndefined();
    expect(chordOf({ key: "k", metaKey: true, ctrlKey: false, altKey: false })).toBeUndefined();
  });

  it("the ADDRESS: the editor over the head's capsule holding the page's address; ⏎ goes there through the page, Esc back to the page", () => {
    const t = setup();
    t.hand.follow(0);
    t.hand.address(1 as Entity);
    const lease = t.lease();
    // the field starts from the page's address, selected, and then keeps what is typed
    expect(t.element.value).toBe(PAGE);
    expect(t.element.selected).toBe(1);
    expect(t.lends.at(-1)?.caret).toBe(PAGE.length);
    expect(lease.value()).toBeNull();
    // placed over the capsule: its rect in the pane's frame, drawn at the hand's frame
    const [ax, ay, ahx, ahy] = bandLayout(S).address;
    const extentV = EXT.cy - RECT.cy;
    const place = lease.place() as EditorPlace;
    expect(place.x).toBeCloseTo(FRAME.cx + (ax - ahx) * FRAME.s, 9);
    expect(place.y).toBeCloseTo(FRAME.cy + (ay - extentV - ahy) * FRAME.s, 9);
    const L = bandLayout(S);
    expect(place.w).toBeCloseTo((L.reload![0] - L.glyph * 0.8 - (ax - ahx)) * FRAME.s, 9);
    expect(t.element.getAttribute("inputmode")).toBe("url");
    // Clicking the editor keeps native caret/selection handling; clicking the page cancels the draft.
    expect(t.press(610, 420, t.element)).not.toHaveBeenCalled();
    expect(t.lease().part).toBe("vibefield.browser-pane.address");
    // typing goes to the field, never the page
    lease.input("http://127.0.0.1:4321/n");
    expect(t.calls.sent).toEqual([]);
    // ⏎: the page goes where it says, through its navigation — and the page's lease is back
    t.element.value = NEXT;
    expect(lease.keydown(key("Enter"))).toBe(true);
    expect(t.calls.navigations).toEqual([{ e: 1, command: { action: "go", url: NEXT } }]);
    expect(t.hand.stats()).toMatchObject({ went: 1, pageLeases: 2 });
    const page = t.lease();
    expect(page.value()).toBe("");
    // Esc in the address: back to the page, TAKEN — the pane stays in hand
    t.hand.address(1 as Entity);
    expect(t.lease().keydown(key("Escape"))).toBe(true);
    expect(t.hand.stats().pageLeases).toBe(3);
    // Empty Enter returns to the current page without replacing its address.
    t.hand.address(1 as Entity);
    t.element.value = "";
    t.lease().keydown(key("Enter"));
    expect(t.calls.navigations).toHaveLength(1);
    expect(t.writes).toEqual([]);
  });

  it("a press over the held pane keeps the editor's focus; one beside it does not", () => {
    const t = setup();
    t.hand.follow(0);
    // the container's px: the client point less its rect's corner (10, 20)
    expect(t.press(FRAME.cx + 10, FRAME.cy + 20)).toHaveBeenCalledOnce();
    expect(
      t.press(FRAME.cx + 10 + (EXT.w / 2) * FRAME.s + 5, FRAME.cy + 20),
    ).not.toHaveBeenCalled();
  });

  it("re-focuses the page on a pane press without sending already typed text again", () => {
    const t = setup();
    t.hand.follow(0);
    const page = t.lease();
    page.input("a");
    t.press(FRAME.cx + 10, FRAME.cy + 20);
    expect(t.lends).toHaveLength(2);
    expect(t.lease()).toBe(page);
    page.input("ab");
    expect(t.calls.sent.map((call) => call.input)).toEqual([
      { kind: "text", text: "a" },
      { kind: "text", text: "b" },
    ]);
  });

  it("a page's own NAVIGATION writes its url NOT undoably (ruling 9), once per address — and nothing into a read-only document", () => {
    const t = setup({ inHand: false });
    t.setAddressed(new Map([[1 as Entity, NEXT]]));
    // the hand is not idle while a page is at an address its record has not read
    expect(t.hand.idle?.()).toBe(false);
    t.hand.follow(0);
    t.hand.follow(1);
    expect(t.writes).toEqual([
      { e: 1, value: { url: NEXT, device: "laptop" }, opts: { undoable: false } },
    ]);
    expect(t.hand.stats().urls).toBe(1);
    // written: nothing more to follow until the record reads it
    expect(t.hand.idle?.()).toBe(true);
    const ro = setup({ inHand: false, readOnly: true });
    ro.setAddressed(new Map([[1 as Entity, NEXT]]));
    ro.hand.follow(0);
    expect(ro.writes).toEqual([]);
    // refused once is not asked again every frame: the hand rests
    expect(ro.hand.idle?.()).toBe(true);
  });

  it("PI-1 (2026-11-24): a RUN's page's own navigation writes its runAddress, never its url (a reader that does not know the run reads url alone)", () => {
    const t = setup({ inHand: false, run: true });
    t.setAddressed(new Map([[1 as Entity, NEXT]]));
    t.hand.follow(0);
    expect(t.writes).toEqual([
      {
        e: 1,
        value: { url: PAGE, device: "laptop", runAddress: NEXT },
        opts: { undoable: false },
      },
    ]);
  });

  describe("PI-1 (2026-11-24): the hand's own run reader (the pane type's props cell)", () => {
    const followed = (o: { agentRun?: string; catalogued: boolean }) => {
      const t = setup({
        inHand: false,
        run: "read",
        ...(o.agentRun === undefined ? {} : { agentRun: o.agentRun }),
      });
      catalog.cell = o.catalogued ? t.cell : undefined;
      try {
        t.setAddressed(new Map([[1 as Entity, NEXT]]));
        t.hand.follow(0);
      } finally {
        catalog.cell = undefined;
      }
      return t.writes.map((w) => w.value as Record<string, unknown>);
    };
    it("a pane whose props name a run: its page's moves go to runAddress", () => {
      const w = followed({ agentRun: "run-1", catalogued: true });
      expect(w).toHaveLength(1);
      expect(w[0]).toMatchObject({ url: PAGE, runAddress: NEXT });
    });
    it("a pane whose props name none (an empty agentRun): its page's moves go to url, as before", () => {
      const w = followed({ agentRun: "", catalogued: true });
      expect(w).toHaveLength(1);
      expect(w[0]).toMatchObject({ url: NEXT });
      expect(w[0]?.["runAddress"]).toBeUndefined();
    });
    it("CANNOT TELL (no props cell in the catalog, or a cell with no agentRun) is read as a run's: url is never written", () => {
      for (const o of [{ catalogued: false }, { catalogued: true }]) {
        const w = followed(o);
        expect(w, JSON.stringify(o)).toHaveLength(1);
        expect(w[0]?.["url"], JSON.stringify(o)).toBe(PAGE);
        expect(w[0]?.["runAddress"], JSON.stringify(o)).toBe(NEXT);
      }
    });
  });

  it("the held bar's acts reach the hand on their WORLD: back, forward and reload the page's, the address the hand's", () => {
    const t = setup();
    t.hand.follow(0);
    expect(handOf(t.world)).toBe(t.hand);
    const api = { world: t.world, entity: 1 as Entity } as unknown as HeldToolApi;
    const tool = (id: string) => PANE_TOOLS.find((x) => x.id === id);
    tool("back")?.run?.(api);
    tool("forward")?.run?.(api);
    tool("reload")?.run?.(api);
    expect(t.calls.acts.map((a) => a.control)).toEqual(["back", "forward", "reload"]);
    tool("address")?.run?.(api);
    expect(t.hand.stats().addressLeases).toBe(1);
    // the hand binds the desk state's door to its address (a press on the capsule takes it up)
    t.bound()?.address(1 as Entity);
    expect(t.hand.stats().addressLeases).toBe(2);
    t.hand.dispose?.();
    expect(handOf(t.world)).toBeUndefined();
    expect(t.bound()).toBeUndefined();
  });
});

// WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop", WO-D2 A): a pane keeps its address on the
// desktop it lives on, never on the board; and a pane that lives elsewhere is not the hand's — the double-tap and ⏎ that
// picked it up (ICE's pick-up is per type: petition WO-4) come to nothing, since the hand puts it down at once.
describe("PK-3 — a pane with no address yet takes typing in its capsule at once", () => {
  /** A held pane with no address yet: no page, its url `url` (a new pane's by default). */
  const unaddressed = (url = SAMPLE_URL, opts: Parameters<typeof setup>[0] = {}) => {
    const t = setup(opts);
    t.props["url"] = url;
    t.unpage();
    return t;
  };

  it("picked up, it is lent the ADDRESS's lease, its field emptied — never the address it was made with", () => {
    for (const url of [SAMPLE_URL, "about:blank", ""]) {
      const t = unaddressed(url);
      t.element.value = "left over";
      t.hand.follow(0);
      expect(t.lease().part, url).toBe("vibefield.browser-pane.address");
      expect(t.element.value, url).toBe("");
      expect(t.lends.at(-1)?.caret, url).toBe(0);
      expect(t.hand.stats(), url).toMatchObject({ pageLeases: 0, addressLeases: 1 });
      // held still: no second lend
      t.hand.follow(1);
      expect(t.lends, url).toHaveLength(1);
    }
  });

  it("⏎ with nothing typed keeps the capsule; ⏎ with an address goes there, and the keys go to the page", () => {
    const t = unaddressed();
    t.hand.follow(0);
    const lease = t.lease();
    expect(lease.keydown(key("Enter"))).toBe(true);
    expect(t.lease()).toBe(lease);
    expect(t.calls.navigations).toEqual([]);
    expect(t.writes).toEqual([]);
    t.element.value = NEXT;
    expect(lease.keydown(key("Enter"))).toBe(true);
    expect(t.calls.navigations).toEqual([{ e: 1, command: { action: "go", url: NEXT } }]);
    expect(t.lease().part).toBe("vibefield.browser-pane.page");
  });

  it("Esc is the desk's (not taken: one press puts the pane down); Tab is taken, the keys left in the capsule; a press over the pane keeps the capsule", () => {
    const t = unaddressed();
    t.hand.follow(0);
    const lease = t.lease();
    expect(lease.keydown(key("Escape"))).toBe(false);
    expect(lease.keydown(key("Tab"))).toBe(true);
    expect(t.lease()).toBe(lease);
    expect(t.press(FRAME.cx + 10, FRAME.cy + 20)).toHaveBeenCalledOnce();
    expect(t.lease()).toBe(lease);
    expect(t.hand.stats()).toMatchObject({ pageLeases: 0, addressLeases: 1 });
  });

  it("its capsule pressed again while the field is open keeps what is typed: a lease already held is never seeded again", () => {
    for (const t of [unaddressed(), setup()]) {
      t.hand.follow(0);
      t.hand.address(1 as Entity);
      t.element.value = "exa";
      t.hand.address(1 as Entity);
      // the next frame asks the lease its value: the field's own (null), never the seed over the typing
      expect(t.lease().value()).toBeNull();
      expect(t.element.value).toBe("exa");
    }
  });

  it("a pane with an address, and a run's pane at a new pane's address (a live page), are lent the page's lease as before", () => {
    const addressed = setup();
    addressed.hand.follow(0);
    expect(addressed.lease().part).toBe("vibefield.browser-pane.page");
    const run = unaddressed(SAMPLE_URL, { agentRun: "run-1" });
    run.hand.follow(0);
    expect(run.lease().part).toBe("vibefield.browser-pane.page");
  });
});

describe("WO-5 — the hand where a pane lives", () => {
  it("a page's own navigation is KEPT on this desktop, never written to the board's url", () => {
    const t = setup({ inHand: false });
    t.live({ is: "here", kept: { url: PAGE } });
    t.setAddressed(new Map([[1 as Entity, NEXT]]));
    t.hand.follow(0);
    t.hand.follow(1);
    expect(t.kept).toEqual([{ e: 1, patch: { url: NEXT } }]);
    // nothing reached the board, and it is one write once
    expect(t.writes).toEqual([]);
    expect(t.hand.stats().urls).toBe(1);
    expect(t.hand.idle?.()).toBe(true);
    // a run's pane, kept here: its page's moves are kept as its runAddress, its url never
    const run = setup({ inHand: false, run: "read" });
    run.live({ is: "here", kept: { agentRun: "run-1", runAddress: PAGE } });
    run.setAddressed(new Map([[1 as Entity, NEXT]]));
    run.hand.follow(0);
    expect(run.kept).toEqual([{ e: 1, patch: { runAddress: NEXT } }]);
    expect(run.writes).toEqual([]);
  });

  it("a run's page sent to an address that is no web page goes to about:blank by the hand's own act (the record follows no url now), its runAddress kept", () => {
    const t = setup({ run: "read" });
    t.live({ is: "here", kept: { agentRun: "run-1", runAddress: PAGE } });
    t.hand.follow(0);
    t.hand.address(1 as Entity);
    t.element.value = "about:blank";
    t.lease().keydown(key("Enter"));
    expect(t.calls.navigations).toEqual([{ e: 1, command: { action: "go", url: "about:blank" } }]);
    expect(t.kept).toEqual([{ e: 1, patch: { runAddress: "about:blank" } }]);
    expect(t.writes).toEqual([]);
  });

  it("the address it edits starts at the address it keeps here, never the board's", () => {
    const t = setup();
    t.live({ is: "here", kept: { url: NEXT } });
    t.info.address = undefined as unknown as string;
    t.hand.follow(0);
    t.hand.address(1 as Entity);
    // the board says PAGE; the pane keeps NEXT on this desktop
    expect(t.editor.element.value).toBe(NEXT);
  });

  it("a pane that lives on ANOTHER desktop is put down at once through the desk's hold — no lease, no key, nothing written", () => {
    const t = setup();
    t.live({
      is: "elsewhere",
      desktop: { device: "local-mini", name: "Mac mini", online: true },
    });
    // in hand (ICE took it up all the same): not idle until it is put down
    expect(t.hand.idle?.()).toBe(false);
    t.hand.follow(0);
    expect(t.putDown).toEqual([1]);
    expect(t.editor.lease()).toBeUndefined();
    expect(t.hand.stats().pageLeases).toBe(0);
    // its page's moves are none of this desktop's to write
    t.setAddressed(new Map([[1 as Entity, NEXT]]));
    t.hand.follow(1);
    expect(t.writes).toEqual([]);
    expect(t.kept).toEqual([]);
    // one whose home is not settled yet is not this desktop's either
    const w = setup();
    w.live({ is: "waiting" });
    w.hand.follow(0);
    expect(w.putDown).toEqual([1]);
    expect(w.editor.lease()).toBeUndefined();
  });
});

// WO mend C6 (2026-11-30). A removed pane is drawn through the fade of its delete and can hold its face, so its page can
// move under it and the hand's `follow` be told. The store refuses an edit of an entity it no longer holds by a throw,
// and a throw in `follow` is a strike against the kind. On a desk that keeps no homes for the pane (the plugin
// playground, an older host) the hand writes the board itself: it asks the document first.
describe("WO mend C6 — the hand writes nothing of an entity the document no longer holds", () => {
  it("its page moved: keyed, its board is written as before; keyed no longer, nothing is written and nothing counted", () => {
    const t = setup({ inHand: false });
    t.setAddressed(new Map([[1 as Entity, NEXT]]));
    t.hand.follow(0);
    expect(t.writes).toHaveLength(1);
    expect(t.hand.stats().urls).toBe(1);
    const gone = setup({ inHand: false });
    gone.unkey();
    gone.setAddressed(new Map([[1 as Entity, NEXT]]));
    gone.hand.follow(0);
    expect(gone.writes).toEqual([]);
    expect(gone.hand.stats().urls).toBe(0);
  });
});
