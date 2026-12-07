// @vitest-environment happy-dom
/**
 * LG-2b (2026-12-06) — THE GLASS'S CARRIER ON THE MOUNTED DESK (`desk-glass-carrier.ts`; DESIGN.md §5 "The glass in the
 * desk's frame"). The document's one carrier over a fake desk (its canvas, its status, its over pass door) and the kit's
 * own wearers (`wearGlass` on elements wearing the material's class, the tokens on their own style as the root's cascade
 * stands them). happy-dom lays nothing out, so each element's box is the row's; it draws no 2D canvas, so the lens's
 * pictures encode nothing. What holds:
 *   THE DOOR is asked of the desk once a wearer is offered, once a desk; a piece is carried once it says `ready`, and the
 *     door is woken when a piece is taken or let go, when a carried box may have moved, at a theme's turn;
 *   RULE 3: each fact turning lets every piece go to its lens in that task, and turning back carries it again — the view,
 *     the cover up and the cover moving, a recede (LG-2b's ruling: each stamp field.tsx sets on the scene and the frame's
 *     box, the lens by the end of the task that sets it, the frame again only once the box's own way back has ended),
 *     the desk's status, reduced transparency; a box outside the canvas lets that
 *     piece alone go; a ninth piece stays on its lens; a door `refused`, `struck` or `ended`, or a desk `failed`: the
 *     lens for good, until the next desk, which is asked again;
 *   EACH FRAME (`pieces`): every carried box read anew against the canvas, in the canvas's own CSS px through a recede's
 *     scale; one gone outside it let go in that call;
 *   NOTHING OF THE PAGE UNDER A PIECE (LG-2b's second ruling, which took the holes out): an item the page's layers report
 *     under a piece sends that piece alone to its lens — in the frame's own call when the piece came over it, in the task
 *     of the report while the desk sleeps (the door woken) — and it is carried again only once clear for the wait, a
 *     crossing back and forth inside it never flapping;
 *   DETACHED: every wearer back to its lens, the door removed, the reports no longer heard, the wait's timer stopped.
 */
import type { HostPassState, OverPassProgram } from "@vibecook/ice/desk";
import {
  GLASS_CARRIED_ATTRIBUTE,
  GLASS_CLASS,
  GLASS_LENS_ATTRIBUTE,
  wearGlass,
} from "@vibefield/design-kit/glass";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDeskGlass,
  type DeskGlass,
  type DeskGlassMountedDesk,
} from "../src/field/desk/glass/desk-glass-carrier";
import { createDeskGlassItems } from "../src/field/desk/glass/desk-glass-items";
import { DESK_GLASS } from "../src/field/desk/glass/desk-glass-model";
import type { DeskGlassPassSeams } from "../src/field/desk/glass/desk-glass-pass";

/** The tokens as the root's cascade stands them by day (tokens.css), on each wearer's own style. */
const DAY = {
  "--vf-chrome-solid": "#ffffff",
  "--vf-glass-tint": "16%",
  "--vf-glass-blur": "4px",
  "--vf-glass-thickness": "22px",
  "--vf-glass-bezel": "16px",
  "--vf-glass-saturate": "1.5",
  "--vf-glass-brightness": "1.04",
  "--vf-glass-guard-floor": "0.38",
  "--vf-glass-guard-ceiling": "none",
  "--vf-glass-highlight": "1",
  "--vf-glass-shade": "0.12",
  "--vf-glass-shadow":
    "0 8px 30px rgb(0 0 0 / 10%), 0 1.5px 4px rgb(0 0 0 / 10%), 0 0 0 0.5px rgb(0 0 0 / 7%)",
} as const;

/** Each element's box as the row lays it, by id: [x, y, width, height] in client px. */
const boxes = new Map<string, readonly [number, number, number, number]>();
/** The canvas's own CSS size (its client box), where a recede scales its client rect. */
let canvasSize: readonly [number, number] = [1440, 900];

const observed = new Map<Element, ResizeObserverCallback>();
class FakeResizeObserver {
  readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(element: Element): void {
    observed.set(element, this.callback);
  }
  unobserve(element: Element): void {
    observed.delete(element);
  }
  disconnect(): void {
    for (const [element, callback] of observed)
      if (callback === this.callback) observed.delete(element);
  }
}

/** The window's reduced transparency, as its media query answers. */
const media = { matches: false, listeners: new Set<() => void>() };

beforeEach(() => {
  boxes.clear();
  canvasSize = [1440, 900];
  media.matches = false;
  media.listeners.clear();
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.stubGlobal("CSS", {
    supports: (property: string, value?: string) =>
      property === "backdrop-filter" && value === "url(#a)",
  });
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        get matches() {
          return query.includes("reduced-transparency") && media.matches;
        },
        addEventListener: (_: string, fn: () => void) => media.listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => media.listeners.delete(fn),
      }) as unknown as MediaQueryList,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    (() =>
      ({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => undefined,
      }) as unknown as CanvasRenderingContext2D) as unknown as HTMLCanvasElement["getContext"],
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return `data:image/png;base64,${this.width}x${this.height}`;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [x, y, width, height] = boxes.get(this.id) ?? [0, 0, 0, 0];
    return new DOMRect(x, y, width, height);
  });
  for (const [name, at] of [
    ["offsetWidth", 2],
    ["offsetHeight", 3],
  ] as const) {
    vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(function (this: HTMLElement) {
      return boxes.get(this.id)?.[at] ?? 0;
    });
  }
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.id === "desk-canvas" ? canvasSize[0] : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.id === "desk-canvas" ? canvasSize[1] : 0;
  });
});

afterEach(() => {
  undo?.();
  undo = null;
  for (const stop of stops.splice(0)) stop();
  observed.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

let undo: (() => void) | null = null;
const stops: (() => void)[] = [];

/** A door the row moves: its state, its listeners, its wakes, whether it was removed. */
function fakeDoor() {
  const door = {
    state: "pending" as HostPassState,
    listeners: new Set<(state: HostPassState) => void>(),
    wakes: 0,
    removed: false,
    status: () => door.state,
    onStatus(fn: (state: HostPassState) => void) {
      door.listeners.add(fn);
      return () => door.listeners.delete(fn);
    },
    wake() {
      door.wakes += 1;
    },
    remove() {
      door.removed = true;
    },
    /** The door moves, and says so. */
    to(state: HostPassState) {
      door.state = state;
      for (const fn of [...door.listeners]) fn(state);
    },
  };
  return door;
}

/** A desk the row moves: its canvas, its status and the doors it was asked for. */
function fakeDesk() {
  const canvas = document.createElement("canvas");
  canvas.id = "desk-canvas";
  document.body.append(canvas);
  boxes.set("desk-canvas", [0, 0, 1440, 900]);
  const desk = {
    state: "ready" as "pending" | "ready" | "degraded" | "failed",
    listeners: new Set<() => void>(),
    doors: [] as ReturnType<typeof fakeDoor>[],
    programs: [] as OverPassProgram[],
    to(state: "pending" | "ready" | "degraded" | "failed") {
      desk.state = state;
      for (const fn of [...desk.listeners]) fn();
    },
  };
  const mounted: DeskGlassMountedDesk = {
    handle: {
      canvas,
      status: () => ({ state: desk.state }),
      onStatus(fn) {
        desk.listeners.add(fn as () => void);
        return () => desk.listeners.delete(fn as () => void);
      },
      overPass(program) {
        desk.programs.push(program);
        const door = fakeDoor();
        desk.doors.push(door);
        return door;
      },
    } as DeskGlassMountedDesk["handle"],
  };
  return { desk, mounted };
}

/** A wearer of the material, laid at its box, wearing the kit's glass. */
function wearer(id: string, box: readonly [number, number, number, number]): HTMLElement {
  const element = document.createElement("div");
  element.id = id;
  element.className = GLASS_CLASS;
  element.style.borderRadius = `${Math.min(box[2], box[3]) / 2}px`;
  for (const [name, value] of Object.entries(DAY)) element.style.setProperty(name, value);
  document.body.append(element);
  boxes.set(id, box);
  stops.push(wearGlass(element));
  return element;
}

/** A clock and its timers the row moves (`advance`), for the wait for a clear page. */
function fakeClock() {
  const clock = {
    now: 0,
    next: 1,
    timers: new Map<number, { readonly at: number; readonly fn: () => void }>(),
    setTimer(fn: () => void, ms: number): unknown {
      const id = clock.next++;
      clock.timers.set(id, { at: clock.now + ms, fn });
      return id;
    },
    clearTimer(id: unknown): void {
      clock.timers.delete(id as number);
    },
    /** Time moves to `to`; each timer due by then fires, in its order. */
    advance(to: number): void {
      for (;;) {
        const due = [...clock.timers.entries()]
          .filter(([, t]) => t.at <= to)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        clock.timers.delete(due[0]);
        clock.now = due[1].at;
        due[1].fn();
      }
      clock.now = to;
    },
  };
  return clock;
}

const carried = (element: HTMLElement): boolean => element.hasAttribute(GLASS_CARRIED_ATTRIBUTE);
const onLens = (element: HTMLElement): boolean =>
  !carried(element) && element.hasAttribute(GLASS_LENS_ATTRIBUTE);

/** The world the carrier is given: a desk, the view, a cover, the layers, and the pass's seams once asked. */
function harness(opts: { cover?: boolean } = {}) {
  const first = fakeDesk();
  const world = {
    current: first.mounted as DeskGlassMountedDesk | null,
    deskListeners: new Set<() => void>(),
    canvas: true,
    viewListeners: new Set<() => void>(),
    pass: null as DeskGlassPassSeams | null,
  };
  const cover = opts.cover === true ? document.createElement("div") : null;
  const running: Animation[] = [];
  if (cover !== null) {
    cover.className = "vf-cover";
    cover.setAttribute("data-cover", "down");
    cover.getAnimations = () => running;
    document.body.append(cover);
  }
  // the boxes the field recedes, at rest as field.tsx stamps them: the scene (the canvas's) and the frame's box
  const scene = document.createElement("div");
  scene.className = "field-scene";
  for (const name of ["data-sheet-open", "data-popup-recede", "data-doc-loading"])
    scene.setAttribute(name, "false");
  const frameBox = document.createElement("div");
  frameBox.className = "field-recede";
  frameBox.setAttribute("data-peek-recede", "false");
  /** each box's own running transitions, as `getAnimations` answers them */
  const moving = new Map<Element, Animation[]>([
    [scene, []],
    [frameBox, []],
  ]);
  for (const box of [scene, frameBox]) {
    box.getAnimations = () => moving.get(box) ?? [];
    document.body.append(box);
  }
  const items = createDeskGlassItems();
  const clock = fakeClock();
  const glass: DeskGlass = createDeskGlass({
    document,
    current: () => world.current,
    subscribe: (fn) => {
      world.deskListeners.add(fn);
      return () => world.deskListeners.delete(fn);
    },
    canvasShown: () => world.canvas,
    subscribeView: (fn) => {
      world.viewListeners.add(fn);
      return () => world.viewListeners.delete(fn);
    },
    cover: () => cover,
    recedes: () => [scene, frameBox],
    items,
    now: () => clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    program: (seams) => {
      world.pass = seams;
      return { name: "glass", create: async () => ({}) as never };
    },
  });
  const attach = (): void => {
    undo = glass.attach();
  };
  const publish = (mounted: DeskGlassMountedDesk | null): void => {
    world.current = mounted;
    for (const fn of [...world.deskListeners]) fn();
  };
  const viewTo = (canvas: boolean): void => {
    world.canvas = canvas;
    for (const fn of [...world.viewListeners]) fn();
  };
  /** One frame of the desk, as ICE asks the pass. */
  const frame = (width = 1440, height = 900) =>
    world.pass?.pieces({
      view: { camX: 0, camY: 0, zoom: 1, width, height, dpr: 2 },
      size: { w: width * 2, h: height * 2 },
    }) ?? [];
  return {
    glass,
    world,
    first,
    cover,
    running,
    scene,
    frameBox,
    moving,
    items,
    clock,
    attach,
    publish,
    viewTo,
    frame,
  };
}

const LINE = [470, 828, 500, 52] as const;
const CIRCLE = [96, 16, 40, 40] as const;

describe("the carrier asks the desk for its pass, and carries what is offered once the door is ready", () => {
  it("asks the door once a wearer is offered, carries every wearer once it says ready, and wakes it for the pieces taken", () => {
    const h = harness();
    h.attach();
    expect(h.first.desk.doors).toHaveLength(0);
    const line = wearer("line", LINE);
    const circle = wearer("circle", CIRCLE);
    expect(h.first.desk.doors).toHaveLength(1);
    const door = h.first.desk.doors[0];
    if (door === undefined) throw new Error("no door");
    // pending: the lens
    expect([onLens(line), onLens(circle)]).toEqual([true, true]);
    door.to("ready");
    expect([carried(line), carried(circle)]).toEqual([true, true]);
    expect(line.hasAttribute(GLASS_LENS_ATTRIBUTE)).toBe(false);
    expect(door.wakes).toBe(1);
    expect(h.glass.record()).toMatchObject({ offered: 2, carried: 2, verdict: "carry", asked: 1 });
    // a wearer offered once the door stands is carried at its offer, and the door woken
    const pill = wearer("pill", [152, 16, 180, 40]);
    expect(carried(pill)).toBe(true);
    expect(door.wakes).toBe(2);
    expect(h.first.desk.doors).toHaveLength(1);
  });

  it("asks a wearer standing when it is given, at the attach", () => {
    const h = harness();
    const line = wearer("line", LINE);
    expect(onLens(line)).toBe(true);
    h.attach();
    expect(h.first.desk.doors).toHaveLength(1);
    h.first.desk.doors[0]?.to("ready");
    expect(carried(line)).toBe(true);
  });
});

/** A harness attached with two pieces carried. */
function carrying(opts: { cover?: boolean } = {}) {
  const h = harness(opts);
  h.attach();
  const line = wearer("line", LINE);
  const circle = wearer("circle", CIRCLE);
  const door = h.first.desk.doors[0];
  if (door === undefined) throw new Error("no door");
  door.to("ready");
  expect([carried(line), carried(circle)]).toEqual([true, true]);
  return { ...h, line, circle, door };
}

describe("rule 3: a fact turning lets every piece go to its lens in that task, and turning back carries it again", () => {
  it("the view: a covered view shows", () => {
    const h = carrying();
    h.viewTo(false);
    expect([onLens(h.line), onLens(h.circle)]).toEqual([true, true]);
    expect(h.glass.record().verdict).toBe("lens");
    h.viewTo(true);
    expect([carried(h.line), carried(h.circle)]).toEqual([true, true]);
  });

  it("the cover: up, then falling while its transitions run, then away", async () => {
    const h = carrying({ cover: true });
    const cover = h.cover;
    if (cover === null) throw new Error("no cover");
    cover.setAttribute("data-cover", "up");
    await Promise.resolve();
    expect(onLens(h.line)).toBe(true);
    // lowered: its transitions run, the cover falls
    h.running.push({} as Animation);
    cover.setAttribute("data-cover", "down");
    await Promise.resolve();
    expect(onLens(h.line)).toBe(true);
    // its last transition ends
    h.running.length = 0;
    const end = new Event("transitionend");
    cover.dispatchEvent(end);
    expect([carried(h.line), carried(h.circle)]).toEqual([true, true]);
  });

  // LG-2b's ruling: a recede is a fact — the lens in the task its stamp is set, back only once its own way back ends
  for (const [which, stamp] of [
    ["a sheet's 0.98 on the canvas (the scene)", "data-sheet-open"],
    ["Plugins over Canvas (the scene)", "data-popup-recede"],
    ["a document loading's 0.992 and fade (the scene)", "data-doc-loading"],
    ["the Peek's 0.98 on the frame's pieces (the frame's box)", "data-peek-recede"],
  ] as const) {
    it(`a recede — ${which}: the lens in the task its stamp is set, the frame again only once its way back has ended`, async () => {
      const h = carrying();
      const box = stamp === "data-peek-recede" ? h.frameBox : h.scene;
      const wakes = h.door.wakes;
      // the stamp is set (field.tsx's commit): by the end of that task, before any frame, every piece wears its lens
      box.setAttribute(stamp, "true");
      await Promise.resolve();
      expect([onLens(h.line), onLens(h.circle)]).toEqual([true, true]);
      expect(h.glass.record().verdict).toBe("lens");
      expect(h.door.wakes).toBe(wakes + 1);
      expect(h.frame()).toEqual([]);
      // its transition out ends: still receded, still the lens
      box.dispatchEvent(new Event("transitionend"));
      expect(onLens(h.line)).toBe(true);
      // the way back: the stamp at rest, the box's own transition running — the lens still
      h.moving.set(box, [{} as Animation]);
      box.setAttribute(stamp, "false");
      await Promise.resolve();
      expect(onLens(h.line)).toBe(true);
      // a child's transition ending is not the box's
      const child = document.createElement("span");
      box.append(child);
      child.dispatchEvent(new Event("transitionend", { bubbles: true }));
      expect(onLens(h.line)).toBe(true);
      // the box's own last transition ends: carried again
      h.moving.set(box, []);
      box.dispatchEvent(new Event("transitionend"));
      expect([carried(h.line), carried(h.circle)]).toEqual([true, true]);
    });
  }

  it("a recede cancelled on its way back ends there too, and a stamp at rest with no transition (reduced motion) carries at once", async () => {
    const h = carrying();
    h.scene.setAttribute("data-sheet-open", "true");
    await Promise.resolve();
    h.moving.set(h.scene, [{} as Animation]);
    h.scene.setAttribute("data-sheet-open", "false");
    await Promise.resolve();
    expect(onLens(h.line)).toBe(true);
    h.moving.set(h.scene, []);
    h.scene.dispatchEvent(new Event("transitioncancel"));
    expect(carried(h.line)).toBe(true);
    // reduced motion: nothing runs, so the stamp alone says
    h.frameBox.setAttribute("data-peek-recede", "true");
    await Promise.resolve();
    expect(onLens(h.line)).toBe(true);
    h.frameBox.setAttribute("data-peek-recede", "false");
    await Promise.resolve();
    expect(carried(h.line)).toBe(true);
  });

  it("the desk's status: not drawing, then drawing again — degraded still draws", () => {
    const h = carrying();
    h.first.desk.to("pending");
    expect(onLens(h.line)).toBe(true);
    h.first.desk.to("degraded");
    expect(carried(h.line)).toBe(true);
  });

  it("reduced transparency", () => {
    const h = carrying();
    media.matches = true;
    for (const fn of [...media.listeners]) fn();
    expect([onLens(h.line), onLens(h.circle)]).toEqual([true, true]);
    media.matches = false;
    for (const fn of [...media.listeners]) fn();
    expect(carried(h.line)).toBe(true);
  });

  it("a box leaving the canvas lets that piece alone go, by the window's resize; back inside, it is carried again", () => {
    const h = carrying();
    boxes.set("circle", [1420, 16, 40, 40]);
    window.dispatchEvent(new Event("resize"));
    expect([carried(h.line), onLens(h.circle)]).toEqual([true, true]);
    boxes.set("circle", [96, 16, 40, 40]);
    window.dispatchEvent(new Event("resize"));
    expect(carried(h.circle)).toBe(true);
  });

  it("carries the first eight offered, and a ninth wears its lens", () => {
    const h = harness();
    h.attach();
    const all = Array.from({ length: 9 }, (_, i) =>
      wearer(`piece-${i}`, [20 + i * 60, 300, 40, 40]),
    );
    h.first.desk.doors[0]?.to("ready");
    expect(all.map(carried)).toEqual([true, true, true, true, true, true, true, true, false]);
    expect(onLens(all[8] as HTMLElement)).toBe(true);
  });

  for (const state of ["refused", "struck", "ended"] as const) {
    it(`a door that says ${state}: the lens for good, until the next desk — which is asked again`, () => {
      const h = carrying();
      h.door.to(state);
      expect([onLens(h.line), onLens(h.circle)]).toEqual([true, true]);
      expect(h.glass.record().verdict).toBe("never");
      // every other fact turning and back changes nothing
      h.viewTo(false);
      h.viewTo(true);
      window.dispatchEvent(new Event("resize"));
      expect(onLens(h.line)).toBe(true);
      expect(h.first.desk.doors).toHaveLength(1);
      // a desk mounted again is a new desk
      const next = fakeDesk();
      h.publish(next.mounted);
      expect(h.door.removed).toBe(true);
      expect(next.desk.doors).toHaveLength(1);
      next.desk.doors[0]?.to("ready");
      expect([carried(h.line), carried(h.circle)]).toEqual([true, true]);
    });
  }

  it("a desk that cannot draw: the lens for good", () => {
    const h = carrying();
    h.first.desk.to("failed");
    expect(onLens(h.line)).toBe(true);
    h.first.desk.to("ready");
    expect(onLens(h.line)).toBe(true);
    expect(h.glass.record().verdict).toBe("never");
  });

  it("no desk: the lens", () => {
    const h = carrying();
    h.publish(null);
    expect([onLens(h.line), onLens(h.circle)]).toEqual([true, true]);
    expect(h.door.removed).toBe(true);
  });
});

describe("each frame: the carried boxes read anew, in the canvas's own CSS px", () => {
  it("answers each carried piece where it stands in that frame, with its corner and its tokens", () => {
    const h = carrying();
    const first = h.frame();
    expect(first.map((p) => [p.x, p.y, p.width, p.height, p.radius])).toEqual([
      [470, 828, 500, 52, 26],
      [96, 16, 40, 40, 20],
    ]);
    expect(first[0]?.tokens.tint).toEqual([1, 1, 1, 0.16]);
    // the line grew between frames: the next frame reads it, no plain state, no settle
    boxes.set("line", [450, 828, 540, 52]);
    expect(h.frame()[0]?.width).toBe(540);
    expect(carried(h.line)).toBe(true);
  });

  it("reads them through a recede's scale: the canvas's client rect at 0.98, the boxes in its own px", () => {
    const h = carrying();
    // the scene receded about its centre: the canvas's rect shrinks, its own size stands
    boxes.set("desk-canvas", [14.4, 9, 1411.2, 882]);
    const [line] = h.frame();
    expect(line?.x).toBeCloseTo((470 - 14.4) / 0.98, 6);
    expect(line?.width).toBeCloseTo(500 / 0.98, 6);
  });

  it("lets a piece gone outside the canvas go in that frame's call — it is not drawn, and wears its lens", () => {
    const h = carrying();
    boxes.set("circle", [-10, 16, 40, 40]);
    const pieces = h.frame();
    expect(pieces).toHaveLength(1);
    expect(onLens(h.circle)).toBe(true);
    expect(carried(h.line)).toBe(true);
  });

  it("wakes the door when a carried box may have moved (its ResizeObserver) and at a theme's turn, and for nothing else", async () => {
    const h = carrying();
    const before = h.door.wakes;
    h.frame();
    h.frame();
    expect(h.door.wakes).toBe(before);
    const report = observed.get(h.line);
    if (report === undefined) throw new Error("the line is not observed");
    report([], {} as ResizeObserver);
    expect(h.door.wakes).toBe(before + 1);
    document.documentElement.classList.toggle("dark", true);
    await Promise.resolve();
    await Promise.resolve();
    expect(h.door.wakes).toBe(before + 2);
    document.documentElement.classList.toggle("dark", false);
  });
});

describe("nothing of the page under a piece: an item a layer reports there sends that piece to its lens", () => {
  /** The at-work marks' layer, as the registry hears it. */
  const MARKS = {};
  /** A chip on the line's glass, and one well clear of every piece. */
  const ON_LINE = { x: 600, y: 840, width: 80, height: 22 };
  const CLEAR = { x: 700, y: 400, width: 80, height: 22 };

  it("lets the piece that came over an item go in that frame's own call: it alone is not drawn, the others are", () => {
    const h = carrying();
    h.items.report(MARKS, [CLEAR]);
    expect(h.frame()).toHaveLength(2);
    // the line moved over the item between frames: this frame's call reads it there
    boxes.set("line", [650, 380, 500, 52]);
    const pieces = h.frame();
    expect(pieces.map((p) => p.x)).toEqual([96]);
    expect(onLens(h.line)).toBe(true);
    expect(carried(h.circle)).toBe(true);
    expect(h.glass.record().paged).toBe(1);
  });

  it("lets a carried piece go in the task of the report that put an item under it, and wakes a sleeping desk", () => {
    const h = carrying();
    h.frame();
    const before = h.door.wakes;
    h.items.report(MARKS, [ON_LINE]);
    expect(onLens(h.line)).toBe(true);
    expect(carried(h.circle)).toBe(true);
    expect(h.door.wakes).toBe(before + 1);
    expect(h.frame().map((p) => p.x)).toEqual([96]);
    // a report that moves nothing under a carried piece wakes nothing
    h.items.report(MARKS, [ON_LINE, CLEAR]);
    h.items.report({}, [{ x: 0, y: 300, width: 10, height: 10 }]);
    expect(h.door.wakes).toBe(before + 1);
  });

  it("counts an item inside the frost's reach round the piece as under it, and one past it as clear", () => {
    const h = carrying();
    h.frame();
    const m = DESK_GLASS.margin;
    h.items.report(MARKS, [{ x: 470 - m - 10, y: 840, width: 10, height: 22 }]);
    expect(carried(h.line)).toBe(true);
    h.items.report(MARKS, [{ x: 470 - m - 9, y: 840, width: 10, height: 22 }]);
    expect(onLens(h.line)).toBe(true);
  });

  it("carries it again only once the page has been clear of it for the wait, and wakes the door then", () => {
    const h = carrying();
    h.frame();
    h.clock.advance(1_000);
    h.items.report(MARKS, [ON_LINE]);
    expect(onLens(h.line)).toBe(true);
    const before = h.door.wakes;
    // the chip leaves at 1 100: the wait counts from then
    h.clock.advance(1_100);
    h.items.report(MARKS, [CLEAR]);
    expect(onLens(h.line)).toBe(true);
    expect(h.glass.record().paged).toBe(1);
    h.clock.advance(1_100 + DESK_GLASS.clearMs - 1);
    expect(onLens(h.line)).toBe(true);
    h.clock.advance(1_100 + DESK_GLASS.clearMs);
    expect(carried(h.line)).toBe(true);
    expect(h.door.wakes).toBe(before + 1);
    expect(h.glass.record().paged).toBe(0);
    expect(h.frame().map((p) => p.x)).toEqual([470, 96]);
  });

  it("does not flap while a chip crosses the rim back and forth inside the wait", () => {
    const h = carrying();
    h.frame();
    const before = h.door.wakes;
    for (const [at, item] of [
      [0, ON_LINE],
      [50, CLEAR],
      [100, ON_LINE],
      [150, CLEAR],
    ] as const) {
      h.clock.advance(at);
      h.items.report(MARKS, [item]);
    }
    h.clock.advance(150 + DESK_GLASS.clearMs - 1);
    expect(onLens(h.line)).toBe(true);
    // one let go, one carry: two wakes over the whole crossing
    h.clock.advance(150 + DESK_GLASS.clearMs);
    expect(carried(h.line)).toBe(true);
    expect(h.door.wakes).toBe(before + 2);
  });

  it("holds a piece offered over an item on its lens from its offer, and takes it once the item is gone and the wait over", () => {
    const h = carrying();
    h.items.report(MARKS, [{ x: 250, y: 20, width: 40, height: 22 }]);
    const pill = wearer("pill", [152, 16, 180, 40]);
    expect(onLens(pill)).toBe(true);
    h.items.clear(MARKS);
    h.clock.advance(DESK_GLASS.clearMs);
    expect(carried(pill)).toBe(true);
  });
});

describe("detached", () => {
  it("lets every wearer go to its lens, removes the door, hears no report, stops the wait, and can be given again", () => {
    const h = carrying();
    h.frame();
    // the line under a chip, then clear of it: its wait runs
    const marks = {};
    h.items.report(marks, [{ x: 600, y: 840, width: 80, height: 22 }]);
    h.items.report(marks, []);
    expect(h.clock.timers.size).toBe(1);
    undo?.();
    undo = null;
    expect([onLens(h.line), onLens(h.circle)]).toEqual([true, true]);
    expect(h.door.removed).toBe(true);
    expect(h.clock.timers.size).toBe(0);
    const wakes = h.door.wakes;
    h.items.report({}, [{ x: 96, y: 16, width: 40, height: 40 }]);
    expect(h.door.wakes).toBe(wakes);
    // the kit holds no carrier now: another may be given
    const again = harness();
    again.attach();
    expect(again.first.desk.doors).toHaveLength(1);
  });
});
