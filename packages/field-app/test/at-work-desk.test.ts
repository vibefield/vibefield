// @vitest-environment happy-dom
/**
 * Item 550 (2026-11-18); GP-6e (2026-12-04) — THE AT-WORK MARKS ON THE MOUNTED DESK (DESIGN.md §8 "At work on the mat",
 * "Where"). PLACEMENT: every marked object's silhouette on screen — its kind's frame over the geometry the desk drew
 * (else its rect, square to the mat), through the camera by the model's port of ICE's `frameOnScreen` (its body read
 * from ICE's own dist); the object in hand at the hand's pose, every other one dimmed, and its silhouette the cover.
 * THE KEEPER: the desk is asked for the marks' pass at its first mark — never at its mount — and a remounted desk again,
 * the old door let go; while a mark stands (or still leaves) the desk's own step is hooked for the DOM form and its wake
 * registered, and with none nothing is; the DOM form is stepped there, from the desk's reads, while the pass cannot
 * draw, and never in the pass's form; a board's change wakes the desk through the pass's door in its form and the
 * desk's own step in the DOM form; the pass is handed the layer's memory, verdict and DOM; a declined desk (the smokes'
 * DOM row) is asked nothing; and the desk going takes the marks at once. Red first: each row says what must hold.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Entity } from "@vibecook/ice";
import type { HostPassDoor, HostPassProgram, HostPassState } from "@vibecook/ice/desk";
import { AGENT_CATALOG, type ObjectsPresenceSnapshot } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { AT_WORK_ATLAS, type AtWorkAtlas } from "../src/field/desk/at-work/at-work-atlas";
import {
  AT_WORK_WAKE,
  type AtWorkDeskReads,
  type AtWorkMountedDesk,
  atWorkHandFrame,
  atWorkWorldFrame,
  createAtWorkDesk,
  placeAtWork,
} from "../src/field/desk/at-work/at-work-desk";
import { type AtWorkLayer, createAtWorkLayer } from "../src/field/desk/at-work/at-work-layer";
import { screenFrameOf } from "../src/field/desk/at-work/at-work-model";
import type { AtWorkPassSeams } from "../src/field/desk/at-work/at-work-pass";
import { createAtWorkStore } from "../src/field/desk/at-work/at-work-store";

const e = (n: number): Entity => n as Entity;

describe("ICE's frameOnScreen, ported (the model's own)", () => {
  it("is (c − cam)·z, h·z, r·z with the same turn — pinned by fixture numbers", () => {
    expect(
      screenFrameOf(
        { cx: 640, cy: -120, hx: 150, hy: 90, angle: 0.25, r: 12 },
        { x: 400, y: -300, zoom: 0.5 },
      ),
    ).toEqual({ cx: 120, cy: 90, hx: 75, hy: 45, angle: 0.25, r: 6 });
    const near = screenFrameOf(
      { cx: 10.5, cy: 20.25, hx: 5, hy: 2.5, angle: -0.1, r: 1 },
      { x: -4.5, y: 0.25, zoom: 2.2 },
    );
    expect(near.cx).toBeCloseTo(33, 9);
    expect(near.cy).toBeCloseTo(44, 9);
    expect(near.hx).toBeCloseTo(11, 9);
    expect(near.hy).toBeCloseTo(5.5, 9);
    expect(near.r).toBeCloseTo(2.2, 9);
    expect(near.angle).toBe(-0.1);
    // a camera at the origin and zoom 1 is the world itself
    const world = { cx: 3, cy: 4, hx: 5, hy: 6, angle: 7, r: 8 };
    expect(screenFrameOf(world, { x: 0, y: 0, zoom: 1 })).toEqual(world);
  });

  it("is ICE's body read as the port does", () => {
    // ICE's entry is resolved through its package's `default` export condition and its chunks scanned for the
    // function: an EL8 to a release that changes the three lines reddens this row
    const dist = dirname(createRequire(import.meta.url).resolve("@vibecook/ice"));
    const bodies = readdirSync(dist)
      .filter((name) => name.endsWith(".js"))
      .map((name) => readFileSync(join(dist, name), "utf8"))
      .flatMap((text) => /function frameOnScreen\(f, cam\) \{([^}]*\})/u.exec(text)?.[1] ?? []);
    expect(bodies).toHaveLength(1);
    expect((bodies[0] ?? "").replace(/\s+/gu, " ").trim()).toBe(
      "const z = cam.zoom; return { cx: (f.cx - cam.x) * z, cy: (f.cy - cam.y) * z, hx: f.hx * z, hy: f.hy * z, angle: f.angle, r: f.r * z }",
    );
  });
});

describe("an object's silhouette, as the desk drew it", () => {
  it("is its kind's frame over the geometry when both exist", () => {
    const drawn = { cx: 1, cy: 2, hx: 3, hy: 4, angle: 0.5, r: 6 };
    const seen: unknown[] = [];
    const kind = {
      frame: (g: never) => {
        seen.push(g);
        return drawn;
      },
    };
    expect(atWorkWorldFrame(kind, { lifted: 1 }, { x: 0, y: 0 }, { w: 10, h: 10 })).toBe(drawn);
    expect(seen).toEqual([{ lifted: 1 }]);
  });

  it("is the rect, square to the mat, with no kind, a kind with no frame, or no geometry yet — never frame(undefined)", () => {
    const rect = { cx: 60, cy: 50, hx: 50, hy: 30, angle: 0, r: 0 };
    let called = 0;
    const kind = {
      frame: () => {
        called += 1;
        return rect;
      },
    };
    const pos = { x: 10, y: 20 };
    const size = { w: 100, h: 60 };
    expect(atWorkWorldFrame(undefined, { g: 1 }, pos, size)).toEqual(rect);
    expect(atWorkWorldFrame({}, { g: 1 }, pos, size)).toEqual(rect);
    expect(atWorkWorldFrame(kind, undefined, pos, size)).toEqual(rect);
    expect(called).toBe(0);
    expect(atWorkWorldFrame(undefined, undefined, undefined, size)).toBeNull();
  });

  it("is the rect where the kind cannot read what the desk kept: its plugin off or the kind faulted, the missing face's", () => {
    // ICE's missing face keeps a record of its own in the kind's place (`{ missing: true, … }`), and the catalog still has the kind
    const kind = {
      frame: (g: { readonly box: readonly number[] }) => ({
        cx: g.box[0] as number,
        cy: 0,
        hx: 1,
        hy: 1,
        angle: 0,
        r: 9,
      }),
    };
    const missing = { missing: true, cx: 60, cy: 50, hx: 50, hy: 30 };
    expect(atWorkWorldFrame(kind, missing, { x: 10, y: 20 }, { w: 100, h: 60 })).toEqual({
      cx: 60,
      cy: 50,
      hx: 50,
      hy: 30,
      angle: 0,
      r: 0,
    });
  });
});

/** A desk as placement reads it: objects by key, frames by entity, a hand. */
function readsOf(over: Partial<AtWorkDeskReads> = {}): AtWorkDeskReads {
  const keys = new Map([
    ["k1", e(1)],
    ["k2", e(2)],
  ]);
  return {
    resolve: (key) => keys.get(key),
    worldFrame: (entity) =>
      entity === e(1)
        ? { cx: 100, cy: 100, hx: 40, hy: 20, angle: 0, r: 4 }
        : { cx: 300, cy: 100, hx: 30, hy: 30, angle: 0.1, r: 0 },
    heldFrame: () => null,
    handOn: () => false,
    inHand: () => undefined,
    // the object the hand draws is the one in hand unless a row says the hand still carries one home
    carried: over.carried ?? over.inHand ?? (() => undefined),
    fade: () => 1,
    camera: () => ({ x: 50, y: 50, zoom: 2 }),
    view: () => ({ width: 800, height: 600 }),
    ...over,
  };
}

describe("placement, per frame", () => {
  it("places each key it can resolve through the camera, in order, and skips the rest", () => {
    const placed = placeAtWork(["k2", "gone", "k1"], readsOf());
    expect(placed.map((p) => p.key)).toEqual(["k2", "k1"]);
    expect(placed[1]?.frame).toEqual({ cx: 100, cy: 100, hx: 80, hy: 40, angle: 0, r: 8 });
    expect(placed.every((p) => !p.dimmed && !p.heldByYou && p.fade === 1)).toBe(true);
  });

  it("follows the object in hand at the hand's pose, and dims every other one's marks", () => {
    const placed = placeAtWork(
      ["k1", "k2"],
      readsOf({
        inHand: () => e(1),
        handOn: (entity) => entity === e(1),
        heldFrame: (_entity, world) => ({
          cx: 500,
          cy: 400,
          hx: 200,
          hy: 100,
          angle: 0,
          r: world.r * 2.5,
        }),
      }),
    );
    expect(placed[0]).toEqual({
      key: "k1",
      frame: { cx: 500, cy: 400, hx: 200, hy: 100, angle: 0, r: 10 },
      heldByYou: true,
      fade: 1,
      dimmed: false,
      held: true,
    });
    expect(placed[1]?.dimmed).toBe(true);
    expect(placed[1]?.heldByYou).toBe(false);
    expect(placed[1]?.held).toBe(false);
  });

  it("keeps the cover and the hand's place through the put-back, while the object flies home (2026-11-24)", () => {
    // Done pressed: the fact is gone (nothing in hand), but the hand still carries the pane home at its landing frame
    const landing = { cx: 420, cy: 330, hx: 150, hy: 75, angle: 0, r: 7 };
    const reads = readsOf({
      inHand: () => undefined,
      carried: () => e(1),
      heldFrame: (entity) => (entity === e(1) ? landing : null),
    });
    expect(atWorkHandFrame(reads)).toEqual(landing);
    const placed = placeAtWork(["k1", "k2"], reads);
    // its own mark flies with it; the one behind is no longer dimmed (the desk comes back) but still lies under it
    expect(placed[0]).toMatchObject({ key: "k1", frame: landing, held: true, dimmed: false });
    expect(placed[1]).toMatchObject({ key: "k2", held: false, dimmed: false });
  });

  it("says the object in hand's silhouette, marked or not, as the cover of every other one's marks (2026-11-24)", () => {
    // nothing in hand: no cover
    expect(atWorkHandFrame(readsOf())).toBeNull();
    // a third object, not marked, in hand at the hand's pose: its silhouette covers the marks behind it
    const hand = { cx: 500, cy: 400, hx: 200, hy: 100, angle: 0, r: 10 };
    const reads = readsOf({
      inHand: () => e(3),
      handOn: (entity) => entity === e(3),
      heldFrame: (entity) => (entity === e(3) ? hand : null),
    });
    expect(atWorkHandFrame(reads)).toEqual(hand);
    // a drag's hand (no pose): the object through the camera, as placement takes it
    const dragged = readsOf({ inHand: () => e(1), handOn: () => true });
    expect(atWorkHandFrame(dragged)).toEqual({ cx: 100, cy: 100, hx: 80, hy: 40, angle: 0, r: 8 });
  });

  it("takes a drag's hand (no pose) through the camera, paused, and clamps the desk's fade", () => {
    const placed = placeAtWork(
      ["k1"],
      readsOf({ handOn: () => true, fade: () => 1.4, inHand: () => e(1) }),
    );
    expect(placed[0]?.frame).toEqual({ cx: 100, cy: 100, hx: 80, hy: 40, angle: 0, r: 8 });
    expect(placed[0]?.heldByYou).toBe(true);
    expect(placed[0]?.fade).toBe(1);
  });
});

// ———————————————————————————————————————————————————————————————— the keeper (GP-6e)

/** The root's tokens as a fixture theme spells them (the layer's test's own). */
const TOKENS: Readonly<Record<string, string>> = {
  "--vf-atwork-neutral": "rgb(177 170 157)",
  "--vf-atwork-pearl": "rgb(240 231 214)",
  "--vf-atwork-pearl-deep": "rgb(137 130 153)",
  "--vf-atwork-pearl-rose": "rgb(253 196 227)",
  "--vf-atwork-pearl-aqua": "rgb(167 237 236)",
  "--vf-atwork-print": "rgb(22 23 27)",
  "--vf-atwork-cast": "rgb(14 26 10)",
  "--vf-atwork-cast-night": "rgb(5 5 9)",
  "--vf-sticker-edge": "rgb(255 255 255)",
  "--vf-sticker-cut": "rgb(0 0 0 / 12%)",
};

/** An atlas that bakes nothing but answers every cell. */
function stubAtlas(): AtWorkAtlas {
  const { cell, cols } = AT_WORK_ATLAS;
  const data = new Uint8Array(cols * cell * cell * 2);
  return {
    canBake: () => true,
    mark: () => 2,
    count: () => 3,
    star: () => null,
    crewSeat: () => [0, 0] as const,
    texels: () => ({ data, width: cols * cell, height: cell, revision: 1 }),
    subscribe: () => () => {},
  };
}

/** A door the test moves: its word, its wakes, its removal. */
interface FakeDoor extends HostPassDoor {
  readonly program: HostPassProgram;
  wakes: number;
  removed: boolean;
  move(state: HostPassState, reason?: string): void;
}

function fakeDoor(program: HostPassProgram): FakeDoor {
  let state: HostPassState = "pending";
  const listeners = new Set<(state: HostPassState, reason?: string) => void>();
  const door: FakeDoor = {
    program,
    wakes: 0,
    removed: false,
    status: () => state,
    onStatus(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    wake() {
      door.wakes += 1;
    },
    remove() {
      door.removed = true;
    },
    move(next, reason) {
      state = next;
      for (const fn of [...listeners]) fn(next, reason);
    },
  };
  return door;
}

const ROW_AGENT = AGENT_CATALOG[0]?.id ?? "agent";

const marked = (...keys: string[]): ObjectsPresenceSnapshot => ({
  objects: keys.map((key) => ({
    ref: `vf:obj/${key.padEnd(8, "0").slice(0, 8)}`,
    docId: "doc-1",
    key,
    agents: [
      {
        run: `run-${key}`,
        handle: `run-${key} in vibe-field`,
        agent: ROW_AGENT,
        state: "open",
        since: 1,
      },
    ] as ObjectsPresenceSnapshot["objects"][number]["agents"],
  })),
});

/** A desk as the keeper reads it, its steps run by the test; a layer of the product's own over stand-ins. */
function stage(opts: { declined?: boolean } = {}) {
  const store = createAtWorkStore();
  let clock = 1_000;
  const doors: FakeDoor[] = [];
  const asked: AtWorkPassSeams[] = [];
  /** the desk's step hooks, its registered wakes and its outside wakes */
  const hooks = new Set<() => void>();
  const wakes = new Map<string, (now: number) => number>();
  const woken: string[] = [];
  const layer: AtWorkLayer = createAtWorkLayer({
    now: () => clock,
    setTimer: () => 0,
    clearTimer: () => {},
    token: (name) => TOKENS[name] ?? "",
    sparkSeed: () => null,
    sparkStatus: () => null,
    atlas: stubAtlas,
    stage: {
      load: () => new Promise(() => {}),
      create: () => null,
      canvas: () => null,
    },
  });
  layer.attach(document.createElement("div"));
  const engine = {
    engine: {
      afterStep(hook: () => void) {
        hooks.add(hook);
        return () => {
          hooks.delete(hook);
        };
      },
      frame: {
        wakeWhen(name: string, due: (now: number) => number) {
          wakes.set(name, due);
          return () => {
            wakes.delete(name);
          };
        },
        wake(reason: string) {
          woken.push(reason);
        },
      },
    },
  };
  let desk: AtWorkMountedDesk | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: AtWorkMountedDesk | null): void => {
    desk = next;
    for (const fn of [...listeners]) fn();
  };
  const later: (() => void)[] = [];
  const keeper = createAtWorkDesk({
    layer,
    now: () => clock,
    program: (seams) => {
      asked.push(seams);
      return { name: "at-work", create: () => new Promise(() => {}) };
    },
    store,
    current: () => desk,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    readsOf: () => readsOf(),
    declined: () => opts.declined === true,
    later: (fn) => {
      later.push(fn);
    },
  });
  /** ICE's `<Desk>` makes a mount, and the stage's `onReady` publishes it */
  const mount = (): (() => void) => {
    const handle = {
      hostPass(program: HostPassProgram) {
        const door = fakeDoor(program);
        doors.push(door);
        return door;
      },
    };
    publish({ engine, handle, docId: "doc-1" } as unknown as AtWorkMountedDesk);
    return () => publish(null);
  };
  /** the pass draws from here: its door ready (the tokens are read at attach; the atlas bakes) */
  const ready = (): void => doors.at(-1)?.move("ready");
  return {
    store,
    layer,
    keeper,
    doors,
    asked,
    hooks,
    wakes,
    woken,
    later,
    mount,
    ready,
    /** one step of the desk `ms` on: its hooks, as ICE runs them after the reflectors */
    step(ms = 16) {
      clock += ms;
      for (const hook of [...hooks]) hook();
    },
    clock: () => clock,
  };
}

describe("the keeper on the mounted desk (GP-6e)", () => {
  it("asks the desk for the marks' pass at its first mark, never at its mount, and a remounted desk again — the old door let go", () => {
    const s = stage();
    s.keeper.attach();
    const unmount = s.mount();
    expect(s.doors).toHaveLength(0);
    expect(s.layer.record().pass).toBe("unasked");
    s.store.publish("doc-1", marked("k1"));
    expect(s.doors).toHaveLength(1);
    expect(s.doors[0]?.program.name).toBe("at-work");
    expect(s.layer.record().pass).toBe("pending");
    // more rows ask nothing more of the same desk
    s.store.publish("doc-1", marked("k1", "k2"));
    expect(s.doors).toHaveLength(1);
    // a Reload: the old mount goes, the new desk is asked at once (a mark stands)
    unmount();
    expect(s.doors[0]?.removed).toBe(true);
    s.mount();
    expect(s.doors).toHaveLength(2);
    expect(s.keeper.record().asked).toBe(2);
  });

  it("hooks the desk's step and the DOM form's wake while a mark stands, none with no mark, and lets go after the step in which the last one left", () => {
    const s = stage();
    s.keeper.attach();
    s.mount();
    expect(s.hooks.size).toBe(0);
    expect(s.wakes.size).toBe(0);
    s.store.publish("doc-1", marked("k1"));
    expect(s.hooks.size).toBe(1);
    expect([...s.wakes.keys()]).toEqual([AT_WORK_WAKE]);
    // the DOM form (the door pending) steps the mark; the feed ends and the mark leaves
    s.step();
    expect(s.layer.busy()).toBe(true);
    s.store.publish("doc-1", marked());
    expect(s.hooks.size).toBe(1);
    for (let i = 0; i < 60 && s.later.length === 0; i += 1) s.step(50);
    expect(s.layer.busy()).toBe(false);
    // never inside the step's own walk of its hooks: after it
    expect(s.hooks.size).toBe(1);
    for (const fn of s.later.splice(0)) fn();
    expect(s.hooks.size).toBe(0);
    expect(s.wakes.size).toBe(0);
  });

  it("steps the DOM form on the desk's step while the pass cannot draw, from the desk's reads — and not in the pass's form", () => {
    const s = stage();
    s.keeper.attach();
    s.mount();
    s.store.publish("doc-1", marked("k1", "gone"));
    s.step();
    expect(s.layer.form()).toBe("dom");
    expect(s.layer.shape().form).toBe("dom");
    expect(s.layer.shape().objects.map((o) => o.key)).toEqual(["k1"]);
    const frames = s.layer.record().frames;
    s.ready();
    expect(s.layer.form()).toBe("pass");
    s.step();
    expect(s.layer.record().frames).toBe(frames);
    // the DOM form's wake asks nothing in the pass's form
    expect(s.wakes.get(AT_WORK_WAKE)?.(s.clock())).toBe(Number.POSITIVE_INFINITY);
  });

  it("wakes the desk for a board's change: its own step in the DOM form, the pass's door in its form, nothing for a write that leaves its board", () => {
    const s = stage();
    s.keeper.attach();
    s.mount();
    s.store.publish("doc-1", marked("k1"));
    expect(s.woken.at(-1)).toBe(AT_WORK_WAKE);
    const woken = s.woken.length;
    s.ready();
    const door = s.doors[0];
    const wakes = door?.wakes ?? 0;
    s.store.publish("doc-1", marked("k1", "k2"));
    expect(door?.wakes).toBe(wakes + 1);
    expect(s.woken.length).toBe(woken);
    // a write that leaves this desk's board as it stands (another board's rows from elsewhere) wakes nothing
    s.store.elsewhere("doc-2", []);
    expect(door?.wakes).toBe(wakes + 1);
  });

  it("hands the pass the layer's memory, its verdict and its DOM", () => {
    const s = stage();
    s.keeper.attach();
    s.mount();
    s.store.publish("doc-1", marked("k1"));
    const seams = s.asked[0];
    expect(seams?.memory).toBe(s.layer.memory);
    expect(seams?.hidden?.()).toBe(false);
    s.layer.setHidden("cover");
    expect(seams?.hidden?.()).toBe(true);
    s.layer.setHidden(null);
    expect(seams?.board().objects.has("k1")).toBe(true);
    expect(seams?.atlas).toBe(s.layer.atlas());
    expect(
      seams?.present?.({ drawn: [], hand: null, view: { width: 800, height: 600 }, now: 0 }),
    ).toBe(false);
  });

  it("asks a declined desk nothing (the smokes' DOM row): the DOM form stands", () => {
    const s = stage({ declined: true });
    s.keeper.attach();
    s.mount();
    s.store.publish("doc-1", marked("k1"));
    expect(s.doors).toHaveLength(0);
    s.step();
    expect(s.layer.form()).toBe("dom");
    expect(s.layer.record().why).toMatch(/no mark has asked/u);
    expect(s.layer.shape().objects.map((o) => o.key)).toEqual(["k1"]);
  });

  it("takes the marks with the desk at once when it goes", () => {
    const s = stage();
    s.keeper.attach();
    const unmount = s.mount();
    s.store.publish("doc-1", marked("k1"));
    s.step();
    expect(s.layer.busy()).toBe(true);
    unmount();
    expect(s.layer.busy()).toBe(false);
    expect(s.layer.shape().objects).toEqual([]);
    expect(s.hooks.size).toBe(0);
  });
});
