// WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop", §9; WO-D1 A and WO-D2 A) — THE PANE WHERE IT
// LIVES. The desk lends `DESK_HOMES`, asked by the pane's durable key: where it lives, and what it keeps on this desktop.
//  - Here, it reads what stays (its address, its run, its mute, the Custom device's settings) from the desk's homes, never
//    the board: a board that still carries an address opens nothing.
//  - Elsewhere it is COVERED: no face is ever asked for (no mint), its film carries the readout in §9's words, its capsule
//    says nothing, and nothing of it takes input; "is offline" while the roster says so; nothing said while it settles.
//  - Its acts (Device, Mute) keep what stays on this desktop and write the board only what travels.
//  - Where no homes are lent (a Node still, the kind harness, an older host), its board's props are its own, as before.
import {
  DEFAULT_GRID,
  DESK_HOMES,
  type DeskHomeDesktop,
  type DeskHomes,
  type DeskHomeWait,
  type Entity,
  type HeldEvent,
  type KindHost,
  kindPalette,
  LIVE,
  type LiveFace,
  lampOf,
  type ObjectContext,
  type World,
} from "@vibefield/plugin-sdk/desk";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { COVERED_HOME } from "../playground/services";
import {
  bandDensity,
  bandFor,
  browserPaneKind,
  COVERED_WORDS,
  coveredReadout,
  createPaneLocal,
  HEAD_RASTER,
  type HeadRaster,
  headKey,
  headStateOf,
  noticeScale,
  PANE_ACTS,
  PANE_SIZE,
  type PaneGeometry,
  type PaneInstance,
  paneLook,
  type ReadoutSpec,
  readoutKey,
  SAMPLE_URL,
  shapeOf,
  stillHead,
  stillNotice,
} from "../src";

const KEY = "13918995204487956201-1";
const PAGE = "http://127.0.0.1:4321/page";
const MINI: DeskHomeDesktop = { device: "local-mini", name: "Mac mini", online: true };

/** The desk's homes as a row sets them: where the pane lives, what it keeps here, who listens, what was written. */
function fakeHomes(at: {
  here: boolean;
  kept?: Record<string, unknown>;
  home?: DeskHomeDesktop | null;
  /** WO mend A (2026-11-28): why it waits, as the desk says it */
  waiting?: DeskHomeWait | null;
}) {
  const listeners = new Set<() => void>();
  const written: { key: string; patch: Readonly<Record<string, unknown>> }[] = [];
  const state = { ...at };
  const homes: DeskHomes = {
    livesHere: () => state.here,
    homeOf: () => (state.here ? null : (state.home ?? null)),
    homeProps: () => (state.here ? { ...(state.kept ?? {}) } : undefined),
    waiting: () => (state.here || state.home ? null : (state.waiting ?? null)),
    setHomeProps: async (key, patch) => {
      if (!state.here) throw new Error("not here");
      written.push({ key, patch });
      state.kept = { ...state.kept, ...patch };
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return {
    homes,
    written,
    listeners,
    /** where it lives moves, and the desk says so */
    move(next: typeof at) {
      Object.assign(state, next);
      for (const fn of [...listeners]) fn();
    },
  };
}

/** A host lending the desk's homes, LIVE (a face per open), and the head's raster (its readouts recorded). */
function fakeHost(homes: DeskHomes | undefined) {
  const opened: { key: string; spec: Readonly<Record<string, unknown>> }[] = [];
  const faces: (LiveFace & { closed: number; inputs: unknown[] })[] = [];
  const readouts: ReadoutSpec[] = [];
  const remade: Entity[] = [];
  /** WO mend C4 (2026-11-30): whether the document keys the pane (a pane removed from the board is keyed no longer) */
  const keyed = { on: true };
  const head: HeadRaster = {
    raster: () => undefined,
    readout: (spec) => {
      readouts.push(spec);
      return {
        bytes: new Uint8Array(4) as Uint8Array<ArrayBuffer>,
        width: 1,
        height: 1,
        block: [640, 336, 300, 100],
      };
    },
  };
  const live = {
    open(key: string, spec: Readonly<Record<string, unknown>>) {
      opened.push({ key, spec });
      const face = {
        key,
        closed: 0,
        inputs: [] as unknown[],
        texture: () => undefined,
        take: () => false,
        state: () => ({ is: "live" as const }),
        info: () => ({}),
        demand: () => {},
        input(e: unknown) {
          face.inputs.push(e);
        },
        close() {
          face.closed += 1;
        },
      };
      faces.push(face as never);
      return face;
    },
  };
  const host: KindHost = {
    pass: () => undefined,
    use: <T>(key: { name: string }) =>
      (key.name === LIVE.name
        ? live
        : key.name === HEAD_RASTER.name
          ? head
          : key.name === DESK_HOMES.name
            ? homes
            : undefined) as T,
    keyOf: (e: Entity) => (keyed.on && e === 1 ? KEY : undefined),
    remake: (e: Entity) => {
      remade.push(e);
    },
    wake: () => {},
  };
  return { host, opened, faces, readouts, remade, keyed };
}

const k = browserPaneKind();
const look = k.theme?.(kindPalette(productPalette.light), "light");
const ctxOf = (
  props: Record<string, unknown>,
  local: unknown,
  extra: Partial<ObjectContext> = {},
): ObjectContext =>
  ({
    entity: 1 as Entity,
    rect: { cx: 0, cy: 0, w: PANE_SIZE.w, h: PANE_SIZE.h },
    props,
    flux: { lift: 0, hover: 0, ring: 0, fade: 1 },
    look,
    theme: { name: "light" },
    lamp: lampOf(DEFAULT_GRID.mat.plane),
    view: { camX: 0, camY: 0, zoom: 1, width: 1200, height: 800, dpr: 2 },
    grid: DEFAULT_GRID,
    dt: 0,
    local,
    ...extra,
  }) as ObjectContext;
const recordOf = (
  props: Record<string, unknown>,
  local: unknown,
  extra?: Partial<ObjectContext>,
) => {
  const ctx = ctxOf(props, local, extra);
  const G = k.resolve(ctx) as PaneGeometry;
  return { G, r: k.record(G, ctx) as PaneInstance };
};

describe("WO-5 — the pane reads what stays from where it lives", () => {
  it("here: its address is the one kept on this desktop — a page opens there though the board says a new pane's; a board's address opens nothing", () => {
    const h = fakeHomes({ here: true, kept: { url: PAGE } });
    const t = fakeHost(h.homes);
    const local = createPaneLocal(t.host);
    const { r } = recordOf({}, local);
    expect(t.opened.map((o) => o.spec["url"])).toEqual([PAGE]);
    expect(r.live?.face).toBe(t.faces[0]);
    // a board that still carries an address (an older build wrote it): nothing opens, the pane is what it keeps (none: no
    // address yet, the start page)
    const none = fakeHost(fakeHomes({ here: true, kept: {} }).homes);
    const start = recordOf({ url: PAGE }, createPaneLocal(none.host)).r;
    expect(none.opened).toEqual([]);
    expect(start.page?.key).toMatch(/^start\|/);
  });

  it("here: a run kept on this desktop is the record's run — its face opens at the run's address, never at the board's url", () => {
    const h = fakeHomes({ here: true, kept: { agentRun: "run-1", runAddress: PAGE } });
    const t = fakeHost(h.homes);
    recordOf({ url: "https://y.example/" }, createPaneLocal(t.host));
    expect(t.opened.map((o) => o.spec["url"])).toEqual([PAGE]);
  });

  it("here: its mute is the one it keeps (the face is opened muted)", () => {
    const t = fakeHost(fakeHomes({ here: true, kept: { url: PAGE, muted: true } }).homes);
    recordOf({ muted: false }, createPaneLocal(t.host));
    expect(t.opened[0]?.spec["muted"]).toBe(true);
  });

  it("no homes lent (a still, the harness, an older host): its board's props are its own, as before", () => {
    const t = fakeHost(undefined);
    recordOf({ url: PAGE }, createPaneLocal(t.host));
    expect(t.opened.map((o) => o.spec["url"])).toEqual([PAGE]);
  });
});

describe("WO-5 — the COVERED pane, on a desktop it does not live on", () => {
  it("mints nothing: no face is asked for, its film is black, its capsule says nothing, and §9's readout covers its page", () => {
    const h = fakeHomes({ here: false, home: MINI });
    const t = fakeHost(h.homes);
    const local = createPaneLocal(t.host);
    // a board that still carries an address (before the desktop it lives on moved it) reaches nothing here
    const { r } = recordOf({ url: PAGE, agentRun: "run-1", runAddress: PAGE }, local);
    expect(t.opened).toEqual([]);
    expect(r.live).toBeUndefined();
    expect(r.page).toBeNull();
    expect(local.said(1 as Entity)).toMatchObject({ display: "", favicon: null, covered: true });
    expect(t.readouts).toHaveLength(1);
    expect(t.readouts[0]?.readout).toEqual({
      name: "Mac mini",
      verb: "runs this",
      caption: "Browser · open it on Mac mini",
    });
    expect(COVERED_WORDS.caption("Mac mini")).toBe("Browser · open it on Mac mini");
    expect(r.notice).toBeDefined();
  });

  it("says '‹Mac› is offline' while the roster says so, over the same caption", () => {
    const t = fakeHost(fakeHomes({ here: false, home: { ...MINI, online: false } }).homes);
    recordOf({}, createPaneLocal(t.host));
    expect(t.readouts[0]?.readout).toEqual({
      name: "Mac mini",
      verb: "is offline",
      caption: "Browser · open it on Mac mini",
    });
  });

  it("while where it lives settles: covered, saying so (WO mend A, 2026-11-28, A7), no face", () => {
    // *Corrected WO mend A:* this row held the settling pane dark with nothing said, an undesigned state; DESIGN.md §9
    // gives it its words now
    const t = fakeHost(fakeHomes({ here: false, home: null }).homes);
    const { r } = recordOf({ url: PAGE }, createPaneLocal(t.host));
    expect(t.opened).toEqual([]);
    expect(r.page).toBeNull();
    expect(t.readouts[0]?.readout).toEqual({
      name: "Checking",
      verb: "where this runs",
      caption: "Browser",
    });
    expect(r.notice).toBeDefined();
    // while the desk cannot know where it lives (fieldd's UNAVAILABLE), it says that instead
    const unknown = fakeHost(
      fakeHomes({
        here: false,
        home: null,
        waiting: { why: "unavailable", service: "objects.home", state: "device-id-not-kept" },
      }).homes,
    );
    recordOf({ url: PAGE }, createPaneLocal(unknown.host));
    expect(unknown.opened).toEqual([]);
    expect(unknown.readouts[0]?.readout).toEqual({
      name: "Can't check",
      verb: "where this runs",
      caption: "Browser",
    });
  });

  it("its still is committed: the covered head (no address, the size readout kept) and its readout, by day and by night, under the keys its record asks", () => {
    const S = shapeOf(PANE_SIZE);
    const tpu = bandDensity(S, bandFor(2));
    const covered = stillHead(
      headKey(S, headStateOf("", S, undefined, null, undefined, false, { covered: true }), tpu),
    );
    const unaddressed = stillHead(headKey(S, headStateOf(SAMPLE_URL, S), tpu));
    const film = stillHead(headKey(S, headStateOf("file:///notes.html", S), tpu));
    const frost = (bm: typeof covered) => {
      let n = 0;
      if (bm !== undefined)
        for (let i = 0; i < bm.width * bm.h; i++) if ((bm.bytes[i * 4 + 3] as number) > 128) n++;
      return n;
    };
    expect(covered).toBeDefined();
    // the size readout is engraved (a new pane's head at rest cuts none, PK-3); the address is not — fewer frosted texels
    // than a head that cuts an address
    expect(frost(covered)).toBeGreaterThan(50);
    expect(frost(unaddressed)).toBe(0);
    expect(frost(covered)).toBeLessThan(frost(film));
    for (const name of ["light", "dark"] as const) {
      const [r, g, b] = paneLook(kindPalette(productPalette[name])).notice;
      const key = readoutKey({
        viewport: S.viewport,
        scale: noticeScale(S.viewport),
        readout: coveredReadout(COVERED_HOME),
        ink: `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`,
      });
      expect(stillNotice(key), name).toBeDefined();
    }
  });

  it("takes no input: in hand it has no parts, and a press on its page reaches nothing", () => {
    const t = fakeHost(fakeHomes({ here: false, home: MINI }).homes);
    const local = createPaneLocal(t.host);
    const held = { e: 1, open: true, grow: 1, snap: true } as NonNullable<ObjectContext["held"]>;
    const { G } = recordOf({}, local, { held });
    expect(G.held).not.toBe(true);
    expect(k.hit(G, G.centre[0], G.centre[1])).toBe("content");
    const press: HeldEvent = {
      type: "pointer",
      phase: "down",
      x: 0,
      y: 0,
      part: "page",
      button: 0,
      buttons: 1,
      count: 1,
    };
    local.held?.(1 as Entity, [press]);
    expect(t.faces).toEqual([]);
    expect(local.faces().sent).toBe(0);
  });

  it("a face it held while it lived here is let go once it lives elsewhere (a claim that lost late), and the desk remakes it when its home moves", () => {
    const h = fakeHomes({ here: true, kept: { url: PAGE } });
    const t = fakeHost(h.homes);
    const local = createPaneLocal(t.host);
    recordOf({}, local);
    expect(t.opened).toHaveLength(1);
    h.move({ here: false, home: MINI });
    expect(t.remade).toContain(1);
    const { r } = recordOf({}, local);
    expect(t.faces[0]?.closed).toBe(1);
    expect(r.live).toBeUndefined();
    expect(t.readouts).toHaveLength(1);
    local.dispose?.();
    expect(h.listeners.size).toBe(0);
  });
});

// WO mend C4 (2026-11-30). The desk draws a removed object through the fade of its delete: its kind's record runs each
// frame of it with the props of its last record, and its `forget` comes when the fade ends. The document keys a removed
// object no longer (field-app's desk-homes-removed-unkeyed.test.ts holds that on a real document), so its home cannot be
// asked: from WO-5 a removed pane read as its board's own, a new pane's address, and let go of its page at the fade's
// first frame.
describe("WO mend C4 — a pane removed from the board, through the fade of its delete", () => {
  it("keeps its page to the fade's end: keyed no longer, it reads what it was last told, and forget alone closes its face", () => {
    const h = fakeHomes({ here: true, kept: { url: PAGE } });
    const t = fakeHost(h.homes);
    const local = createPaneLocal(t.host);
    const before = recordOf({}, local).r;
    expect(t.opened).toHaveLength(1);
    expect(before.live).toBeDefined();
    // removed: the board's props are those of its last record (a new pane's address), and no key answers
    t.keyed.on = false;
    const fading = recordOf({}, local).r;
    expect(t.faces[0]?.closed).toBe(0);
    expect(t.opened).toHaveLength(1);
    expect(fading.live).toBeDefined();
    local.forget?.(1 as Entity);
    expect(t.faces[0]?.closed).toBe(1);
  });

  it("one that lived elsewhere stays covered through its fade: a board that carries an address opens nothing", () => {
    const t = fakeHost(fakeHomes({ here: false, home: MINI }).homes);
    const local = createPaneLocal(t.host);
    recordOf({ url: PAGE }, local);
    t.keyed.on = false;
    const { r } = recordOf({ url: PAGE }, local);
    expect(t.opened).toEqual([]);
    expect(r.live).toBeUndefined();
    expect(r.notice).toBeDefined();
  });

  it("forgotten, nothing is remembered: keyed again it is asked afresh, and unkeyed it is its board's own", () => {
    const h = fakeHomes({ here: true, kept: { url: PAGE } });
    const t = fakeHost(h.homes);
    const local = createPaneLocal(t.host);
    recordOf({}, local);
    t.keyed.on = false;
    local.forget?.(1 as Entity);
    // unkeyed with nothing remembered (a tray's specimen, an object the document has not named yet): its board's props
    recordOf({}, local);
    expect(t.opened).toHaveLength(1);
    // the entity keyed again (an undo's object), its home another desktop's by now: covered, never the old answer
    h.move({ here: false, home: MINI });
    t.keyed.on = true;
    const { r } = recordOf({}, local);
    expect(t.opened).toHaveLength(1);
    expect(r.live).toBeUndefined();
    expect(t.readouts).toHaveLength(1);
  });
});

// WO mend C6 (2026-11-30). A removed pane is drawn through its delete's fade from what it was last told (C4), so it reads
// "here" with what it kept. Its acts and its hand must write nothing of it: the store refuses an edit of an entity it no
// longer holds by a throw, and a throw in the hand's `follow` is a strike against the kind (three, and every pane on the
// desk is drawn missing). It answered "board" (the caller writes the board's cell); it answers as a pane that is away.
describe("WO mend C6 — nothing of a removed pane is written", () => {
  it("keyed no longer, with something kept: `keeping` says away and `keep` refuses, and the store is asked nothing", () => {
    const h = fakeHomes({ here: true, kept: { url: PAGE } });
    const t = fakeHost(h.homes);
    const local = createPaneLocal(t.host);
    recordOf({}, local);
    expect(local.keeping(1 as Entity)).toBe("store");
    t.keyed.on = false;
    expect(local.keeping(1 as Entity)).toBe("away");
    expect(local.keep(1 as Entity, { url: "https://example.com/moved" })).toBe("refused");
    expect(h.written).toEqual([]);
    // forgotten (the fade ended), no answer is held for it: the same entity unkeyed is one that was never keyed
    local.forget?.(1 as Entity);
    expect(local.keeping(1 as Entity)).toBe("board");
  });

  it("a keyed pane keeps as before, and an entity that was never keyed is its board's, as before", () => {
    const h = fakeHomes({ here: true, kept: { url: PAGE } });
    const t = fakeHost(h.homes);
    const local = createPaneLocal(t.host);
    expect(local.keep(1 as Entity, { muted: true })).toBe("kept");
    expect(h.written).toEqual([{ key: KEY, patch: { muted: true } }]);
    // entity 2 has no key and never had one (a tray's specimen): nothing is remembered of it, so its board is its own
    expect(local.keeping(2 as Entity)).toBe("board");
    expect(local.keep(2 as Entity, { muted: true })).toBe("board");
  });
});

// (Its acts' writes — the mute and the Custom device's settings kept here, the device and its cut on the board — are held
// in field-app's desk-homes-kinds.test.ts, "WO mend B — the pane's acts write where each prop lives", over the real type the
// host builds from this manifest. *Corrected 2026-11-28 (WO mend B):* no row there held them until then.)
describe("WO-5 — its acts read what it keeps", () => {
  it("Mute says Unmute for a pane muted on this desktop, whatever the board says; the Custom agent offered is the one kept here", () => {
    const h = fakeHomes({
      here: true,
      kept: { muted: true, userAgentMode: "custom", userAgent: "Agent/1.0" },
    });
    const local = createPaneLocal(fakeHost(h.homes).host);
    const world = {} as World;
    const sound = PANE_ACTS.find((a) => a.id === "sound");
    const state = sound?.state?.({
      world,
      entities: [1 as Entity],
      props: () => ({ muted: false }),
      local,
    } as never);
    expect(state?.label).toBe("Unmute");
    const device = PANE_ACTS.find((a) => a.id === "device");
    const choices = device?.choices?.({
      world: { get: () => undefined } as unknown as World,
      entities: [1 as Entity],
      props: () => ({ device: "custom", userAgentMode: "device", userAgent: "" }),
      local,
    } as never);
    const custom = choices?.find((c) => c.id === "custom");
    expect(custom?.fields?.find((f) => f.id === "agent")?.value).toBe("Agent/1.0");
  });
});
