/**
 * DK-3 — the Canvas stage mounts the DESK, and what it wires per mount (the host swap).
 *
 * `<Desk>` and `deskLayer` are ICE's and draw nothing in happy-dom (no WebGPU), so this file
 * stands each in by a double that keeps their contract — `<Desk>` makes the layer from the factory
 * it is handed and calls `onReady`, undoing it at unmount; the layer's handle has a status the test
 * moves — and holds what the STAGE does with them:
 *   the THEME BRIDGE — the layer made in the owner's theme (the first frame painted in it, no
 *     flash) and re-dressed by `setTheme` with `deskLook`'s theme and palette on every
 *     change, only a change (item 583, 2026-11-20: the dark look carries the gentler night);
 *   DESK_READY — said once the layer is ready AND its first frame presented, after CANVAS_READY;
 *   `failed` — the unavailable card in ICE's words, Reload a REMOUNT (a new layer on this engine),
 *     none where reloading won't help; `degraded` — the status line's banner and its Reload;
 *   THE RELAUNCH HEAL (DK-5) by its RULE (DK-9) — a boot whose device never arrived is mounted again
 *     before any card (`DESK_RETRY`): a missing adapter three times over ~2 s, a refused device once;
 *     a device that arrived is never retried, nor a Reload the person asked for;
 *   a board from before the desk — its card, and no desk mounted at all;
 *   `window.__vfDesk` — installed for the mount, gone with it.
 * The real `<Desk>` with no GPU at all is `smoke:canvas --disable-gpu`'s (the card, nothing crashed).
 */
import type { DeskLayerOptions, DeskLayerStatus } from "@vibecook/ice/desk";
import { deskLightValues } from "@vibefield/contracts";
import { act, createElement, type ReactElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DESK_KEYMAP } from "../src/field/desk/desk-keys";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface FakeHandle {
  readonly opts: DeskLayerOptions;
  /** The context the layer was mounted with — its structural `catalog` (DK-9). */
  ctx?: { catalog?: { widgetTypes(): readonly { type: string }[] } };
  state: DeskLayerStatus;
  frames: number;
  /** ms since the mount the device arrived — undefined until it does (ICE's `perf().boot.device`). */
  device: number | undefined;
  presented: number | undefined;
  readonly listeners: Set<(s: DeskLayerStatus) => void>;
  readonly setTheme: ReturnType<typeof vi.fn>;
  readonly setAmbient: ReturnType<typeof vi.fn>;
  disposed: boolean;
  move(next: DeskLayerStatus): void;
}

const layers: FakeHandle[] = [];

function fakeHandle(opts: DeskLayerOptions): FakeHandle & Record<string, unknown> {
  const h = {
    opts,
    state: { state: "pending" } as DeskLayerStatus,
    frames: 0,
    device: undefined as number | undefined,
    presented: undefined as number | undefined,
    listeners: new Set<(s: DeskLayerStatus) => void>(),
    setTheme: vi.fn(),
    setAmbient: vi.fn(),
    disposed: false,
    move(next: DeskLayerStatus) {
      h.state = next;
      for (const fn of [...h.listeners]) fn(next);
    },
    status: () => h.state,
    onStatus(fn: (s: DeskLayerStatus) => void) {
      h.listeners.add(fn);
      return () => h.listeners.delete(fn);
    },
    available: () => h.state.state === "ready" || h.state.state === "degraded",
    perf: () => ({
      ticks: 0,
      ms: 0,
      frames: h.frames,
      frameMs: 0,
      kindTicks: {},
      driverAsks: 0,
      boot: {
        ...(h.device === undefined ? {} : { device: h.device }),
        ...(h.presented === undefined ? {} : { compiled: 2, presented: h.presented }),
      },
    }),
    submits: () => undefined,
    setGlyphs: vi.fn(),
    setPlate: vi.fn(),
    configureMat: vi.fn(),
    gpuMemory: () => undefined,
    pick: () => null,
    capture: async () => undefined,
    dispose() {
      h.disposed = true;
    },
  };
  return h;
}

vi.mock("@vibecook/ice/desk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vibecook/ice/desk")>();
  return {
    ...actual,
    deskLayer: (opts: DeskLayerOptions) => (ctx: FakeHandle["ctx"]) => {
      const h = fakeHandle(opts);
      if (ctx !== undefined) h.ctx = ctx;
      layers.push(h);
      return h;
    },
  };
});

/** Every keymap override the stage handed `<Desk>`, per render (DK-17: none — the desk's keymap is the one; WO mend B2,
 * 2026-11-28: the desk's own ⌘D alone, desk-keys.ts). */
const deskOverrides: unknown[] = [];

vi.mock("@vibecook/ice/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vibecook/ice/react")>();
  function Desk({
    engine,
    layer,
    onReady,
    keymapOverrides,
  }: {
    engine?: { catalog: unknown };
    layer: (ctx: unknown) => { dispose(): void };
    onReady?: (h: unknown) => (() => void) | undefined;
    keymapOverrides?: unknown;
  }): ReactElement {
    deskOverrides.push(keymapOverrides);
    useEffect(() => {
      const handle = layer({ catalog: engine?.catalog });
      const undo = onReady?.({ layer: handle });
      return () => {
        if (typeof undo === "function") undo();
        handle.dispose();
      };
    }, [engine, layer, onReady]);
    return createElement("div", { "data-fake-desk": "" });
  }
  return { ...actual, Desk };
});

const { CanvasStage } = await import("../src/field/CanvasStage");
const { createFieldEngine, buildRegistry, seedField } = await import("../src/field-engine");
const { createDeskBlobStore } = await import("../src/field/desk/desk-blobs");
const { resetDeskNoticesForTest } = await import("../src/field/desk/desk-notices");
const { emitCanvasReadyMarker, resetDeskMarkersForTest } = await import(
  "../src/development-console"
);
const { getStatusNotice, resetStatusLineForTest, STATUS_STAND_MS, statusLineSaid } = await import(
  "../src/frame/status-line"
);
const { resetAppThemeForTest, setAppTheme } = await import("../src/theme");
const { BEFORE_THE_DESK, DEGRADED_SENTENCE } = await import("../src/field/desk/desk-words");
const { DESK_WIND_IDLE_MS, deskLook } = await import("../src/field/desk/desk-layer");
const { holdDeskLight } = await import("../src/field/desk/desk-light-live");
const { DEVICE_RETRY_MS, HEAL_DELAYS_MS, REFUSE_DEVICE, REFUSE_FIRST_DEVICE } = await import(
  "../src/field/desk/desk-gpu"
);

const NO_GPU =
  "no desk — the adapter, the device or the pipelines were refused: WebGPU is unavailable here (no navigator.gpu)";
const NO_ADAPTER =
  "no desk — the adapter, the device or the pipelines were refused: WebGPU: requestAdapter() returned null";
const PIPELINES =
  "no desk — the adapter, the device or the pipelines were refused: GPUPipelineError: invalid shader module";
/** A `requestDevice` rejected with no device in hand — an adapter lost mid-request. */
const REFUSED_DEVICE =
  "no desk — the adapter, the device or the pipelines were refused: OperationError: the adapter was lost";
const NO_ADAPTER_WAITS = HEAL_DELAYS_MS["no-adapter"];
const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)));
const retries = (): Record<string, unknown>[] =>
  logs
    .filter((l) => l.startsWith("DESK_RETRY "))
    .map((l) => JSON.parse(l.slice("DESK_RETRY ".length)) as Record<string, unknown>);

let host: HTMLDivElement;
let root: Root;
let logs: string[];

beforeEach(() => {
  layers.length = 0;
  resetDeskMarkersForTest();
  resetStatusLineForTest();
  resetDeskNoticesForTest();
  resetAppThemeForTest();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  logs = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

async function mountStage(refused: boolean = false, kinds?: unknown, seeded = false) {
  const ce = createFieldEngine(buildRegistry());
  // DK-11: a board laid with the first-run seed (the six and the pad), for the rows that read its census
  if (seeded)
    await seedField(ce, ce.docs.create(), createDeskBlobStore(), undefined, { examples: true });
  await act(async () =>
    root.render(
      createElement(CanvasStage, {
        ce,
        generation: 7,
        refused: refused ? BEFORE_THE_DESK : null,
        ...(kinds === undefined ? {} : { kinds: kinds as never }),
      }),
    ),
  );
  return ce;
}

/** A plugin that can be turned off: the browser pane. Its object's type is its plugin's id. */
const PANE = "vibefield.browser-pane";
/** The comment pad, of the Essential pack, which is always installed (MK-S1, 2026-12-16). */
const PAD = "vibefield.comment-pad";

/** The records as the window staged them: what names their objects while the registry has none (MK-4d). */
const STAGED = [
  { record: { id: PANE, contributions: { objects: [{ type: PANE, title: "Browser" }] } } },
  {
    record: {
      id: "vibefield.essential",
      contributions: { objects: [{ type: PAD, title: "Comment pad" }] },
    },
  },
];

/** The window's kinds as the stage reads them (DK-9): the types left off the desk, and a version. */
function fakeKinds(off: readonly string[] = []) {
  const listeners = new Set<() => void>();
  let version = 0;
  let current = new Set(off);
  return {
    off: () => current,
    /** The plugins the window staged (MK-4d, N23: the bar's words read their titles). */
    current: () => ({ staged: STAGED }),
    version: () => version,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** A plugin turned off or on: the off set moves and the stage is told. */
    move(next: readonly string[]) {
      current = new Set(next);
      version += 1;
      for (const fn of [...listeners]) fn();
    },
  };
}

const mountedTypes = (h: FakeHandle): string[] =>
  (h.ctx?.catalog?.widgetTypes() ?? []).map((type) => type.type);

const current = (): FakeHandle => {
  const h = layers.at(-1);
  if (h === undefined) throw new Error("no layer was made");
  return h;
};

describe("the Canvas stage mounts the desk", () => {
  it("makes the layer in the owner's theme and re-dresses it on every change — only a change", async () => {
    await act(async () => setAppTheme("light"));
    await mountStage();
    expect(layers).toHaveLength(1);
    expect(current().opts.theme).toEqual(deskLook("light").theme);
    expect(current().opts.palette).toEqual(deskLook("light").palette);
    expect(current().setTheme).not.toHaveBeenCalled(); // the first frame is already in it
    await act(async () => setAppTheme("dark"));
    expect(current().setTheme).toHaveBeenCalledTimes(1);
    const dark = deskLook("dark");
    expect(current().setTheme).toHaveBeenLastCalledWith(dark.theme, dark.palette);
    await act(async () => setAppTheme("dark"));
    expect(current().setTheme).toHaveBeenCalledTimes(1);
    expect((globalThis as { __vfDesk?: { theme(): string } }).__vfDesk?.theme()).toBe("dark");
  });

  it("paints the first frame in the owner's state whatever it is — a dark owner, a dark layer", async () => {
    await act(async () => setAppTheme("dark"));
    await mountStage();
    expect(current().opts.theme).toEqual(deskLook("dark").theme);
    expect(current().opts.palette).toEqual(deskLook("dark").palette);
    expect(current().setTheme).not.toHaveBeenCalled();
  });

  it("mounts the layer with the field's wiring: the catalog's kinds, the hand, the document, the store, the grid", async () => {
    const ce = await mountStage();
    const opts = current().opts;
    expect(opts.objects).toEqual([]);
    expect(opts.docs).toBe(ce.docs);
    expect(opts.text).toBeDefined();
    expect(opts.blobs).toBeDefined();
    expect(opts.grid?.mat.ruler.on).toBe(true);
    // the rulers' frame on the window's edges — no bare mat around it (DESIGN.md §10 "The mat's places", 2026-10-29)
    expect(opts.grid?.mat.ruler.margin).toBe(0);
    // DK-16 (I26): VibeField draws the room's people itself, so the host mounts none of ICE's — nobody drawn twice
    expect(opts.cursors).toBe(false);
    // DK-12 — the hand's reserves (I20): the reading fit keeps 116 under the top (the tools in hand stand at y 64, 40
    // tall, and 12) and 100 over the foot (the line's 88 and 12), the bar's travel 560 ms — ICE's 56 / 72 / 340 are its demo's
    expect(opts.hold).toEqual({ top: 116, band: 100, travelMs: 560 });
  });

  it("hands <Desk> its own ⌘D alone — the desk's keymap is the one, and `c` connects nothing (DK-D24)", async () => {
    // DK-17 (the retire table's keymap row): the field's `c` override and its tool switcher left; ICE's keymap
    // drops a tool letter the desk's canvas does not allow (`desk.select` and `pan` only) by itself.
    // *Corrected WO mend B2, 2026-11-28:* this said no override at all. The stage hands one, the desk's ⌘D (a copy
    // that keeps what its source keeps here, as Duplicate does); every other key is ICE's own.
    deskOverrides.length = 0;
    const ce = await mountStage();
    expect(deskOverrides.length).toBeGreaterThan(0);
    expect(deskOverrides.every((overrides) => overrides === DESK_KEYMAP)).toBe(true);
    expect(DESK_KEYMAP.map((k) => [k.key, k.mod === true, k.shift === true])).toEqual([
      ["d", true, false],
    ]);
    expect(ce.canvas.tools().map((tool) => tool.id)).toEqual(["desk.select", "pan"]);
  });

  it("says DESK_READY once ready AND the first frame presented — and after CANVAS_READY", async () => {
    await mountStage();
    const h = current();
    await act(async () => h.move({ state: "ready" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(logs.some((l) => l.startsWith("DESK_READY "))).toBe(false); // no frame yet
    h.frames = 1;
    h.device = 1;
    h.presented = 12;
    await new Promise((r) => setTimeout(r, 50));
    expect(logs.some((l) => l.startsWith("DESK_READY "))).toBe(false); // CANVAS_READY first
    emitCanvasReadyMarker(1, 1, 0);
    const said = logs.filter((l) => l.startsWith("CANVAS_READY ") || l.startsWith("DESK_READY "));
    expect(said.map((l) => l.split(" ")[0])).toEqual(["CANVAS_READY", "DESK_READY"]);
    expect(JSON.parse(said[1]?.slice("DESK_READY ".length) ?? "{}")).toMatchObject({
      generation: 7,
      mount: 0,
      frames: 1,
      boot: { presented: 12 },
    });
  });

  it("shows the card when the desk fails, ICE's message verbatim, and Reload REMOUNTS the layer", async () => {
    await mountStage();
    const first = current();
    first.device = 3; // the device arrived; its pipelines were refused — nothing late to retry
    await act(async () => first.move({ state: "failed", message: PIPELINES }));
    const card = host.querySelector("[data-desk-unavailable]");
    expect(card?.getAttribute("data-desk-unavailable")).toBe("refused");
    expect(card?.querySelector("strong")?.textContent).toBe("The desk couldn't start its graphics");
    expect(card?.querySelector(".vf-ui-unavailable-state__detail")?.textContent).toBe(PIPELINES);
    const reload = [...(card?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Reload",
    );
    expect(reload).toBeDefined();
    await act(async () => reload?.click());
    expect(layers).toHaveLength(2); // a new layer on the same engine
    expect(first.disposed).toBe(true);
    expect(host.querySelector("[data-desk-unavailable]")).toBeNull(); // pending again
  });

  it("offers no Reload — and no retry — where there is no WebGPU at all", async () => {
    await mountStage();
    await act(async () => current().move({ state: "failed", message: NO_GPU }));
    const card = host.querySelector("[data-desk-unavailable]");
    expect(card?.getAttribute("data-desk-unavailable")).toBe("no-webgpu");
    expect(card?.querySelector("strong")?.textContent).toBe("This computer can't draw the desk");
    expect([...(card?.querySelectorAll("button") ?? [])]).toHaveLength(0);
    expect(layers).toHaveLength(1); // a page with no WebGPU cannot grow one: no retry
    expect(logs.some((l) => l.startsWith("DESK_RETRY "))).toBe(false);
  });

  it("retries a boot whose adapter never answered — the late GPU process — after half a second, with no card meanwhile (the relaunch heal)", async () => {
    await mountStage();
    emitCanvasReadyMarker(1, 1, 0);
    const first = current();
    await act(async () => first.move({ state: "failed", message: NO_ADAPTER }));
    expect(host.querySelector("[data-desk-unavailable]")).toBeNull();
    expect(host.querySelector('[data-desk="retrying"]')).not.toBeNull();
    expect(layers).toHaveLength(1);
    expect(logs.some((l) => l.startsWith("DESK_UNAVAILABLE "))).toBe(false);
    expect(retries()).toEqual([
      {
        generation: 7,
        mount: 0,
        kind: "no-adapter",
        message: NO_ADAPTER,
        attempt: 1,
        of: 3,
        afterMs: NO_ADAPTER_WAITS[0],
      },
    ]);
    await wait((NO_ADAPTER_WAITS[0] ?? 0) + 60);
    expect(layers).toHaveLength(2); // a new mount on the same engine
    expect(first.disposed).toBe(true);
    const second = current();
    expect(second.opts.name).toBe("vibefield/desk#1");
    expect(host.querySelector("[data-desk-unavailable]")).toBeNull();
    await act(async () => second.move({ state: "ready" }));
    second.frames = 1;
    second.device = 2;
    second.presented = 9;
    await new Promise((r) => setTimeout(r, 50));
    const ready = logs.find((l) => l.startsWith("DESK_READY "));
    expect(JSON.parse(ready?.slice("DESK_READY ".length) ?? "{}")).toMatchObject({
      generation: 7,
      mount: 1,
    });
  });

  it("retries a missing adapter THREE times over ~2 s, then the card — no Reload where it finds none — and no more (DK-9's rule)", async () => {
    await mountStage();
    emitCanvasReadyMarker(1, 1, 0);
    expect(NO_ADAPTER_WAITS.reduce((a, b) => a + b, 0)).toBe(2_000);
    for (const [index, afterMs] of NO_ADAPTER_WAITS.entries()) {
      await act(async () => current().move({ state: "failed", message: NO_ADAPTER }));
      expect(host.querySelector("[data-desk-unavailable]")).toBeNull(); // no card while it retries
      expect(retries().at(-1)).toMatchObject({ mount: index, attempt: index + 1, of: 3, afterMs });
      await wait(afterMs + 60);
    }
    expect(layers).toHaveLength(4);
    await act(async () => current().move({ state: "failed", message: NO_ADAPTER }));
    const card = host.querySelector("[data-desk-unavailable]");
    expect(card?.getAttribute("data-desk-unavailable")).toBe("no-adapter");
    expect(card?.querySelector("strong")?.textContent).toBe("This computer can't draw the desk");
    expect(card?.querySelector(".vf-ui-unavailable-state__detail")?.textContent).toBe(NO_ADAPTER);
    expect([...(card?.querySelectorAll("button") ?? [])]).toHaveLength(0);
    expect(retries()).toHaveLength(3);
    expect(logs.filter((l) => l.startsWith("DESK_UNAVAILABLE "))).toHaveLength(1);
    await new Promise((r) => setTimeout(r, (NO_ADAPTER_WAITS.at(-1) ?? 0) + 60));
    expect(layers).toHaveLength(4); // three means three
  });

  it("retries a REFUSED device — an adapter lost mid-request — ONCE, then the card with its Reload; that Reload is never retried (DK-9's rule)", async () => {
    await mountStage();
    emitCanvasReadyMarker(1, 1, 0);
    await act(async () => current().move({ state: "failed", message: REFUSED_DEVICE }));
    expect(host.querySelector("[data-desk-unavailable]")).toBeNull();
    expect(retries()).toEqual([
      {
        generation: 7,
        mount: 0,
        kind: "refused",
        message: REFUSED_DEVICE,
        attempt: 1,
        of: 1,
        afterMs: DEVICE_RETRY_MS,
      },
    ]);
    await wait(DEVICE_RETRY_MS + 60);
    expect(layers).toHaveLength(2);
    await act(async () => current().move({ state: "failed", message: REFUSED_DEVICE }));
    const card = host.querySelector("[data-desk-unavailable]");
    expect(card?.getAttribute("data-desk-unavailable")).toBe("refused");
    expect(retries()).toHaveLength(1); // once means once
    expect(logs.filter((l) => l.startsWith("DESK_UNAVAILABLE "))).toHaveLength(1);
    const reload = [...(card?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Reload",
    );
    expect(reload).toBeDefined();
    await act(async () => reload?.click());
    expect(layers).toHaveLength(3);
    await act(async () => current().move({ state: "failed", message: REFUSED_DEVICE }));
    // the person's Reload is outside the heal's chain: its failure is the card at once
    expect(
      host.querySelector("[data-desk-unavailable]")?.getAttribute("data-desk-unavailable"),
    ).toBe("refused");
    expect(retries()).toHaveLength(1);
    await new Promise((r) => setTimeout(r, DEVICE_RETRY_MS + 60));
    expect(layers).toHaveLength(3);
  });

  it("never retries a Reload the person asked for, even with the heal's budget unspent — it is outside the chain", async () => {
    await mountStage();
    emitCanvasReadyMarker(1, 1, 0);
    const first = current();
    first.device = 3; // the boot's device arrived; its pipelines were refused — not the heal's
    await act(async () => first.move({ state: "failed", message: PIPELINES }));
    const reload = [...host.querySelectorAll("[data-desk-unavailable] button")].find(
      (b) => b.textContent === "Reload",
    ) as HTMLButtonElement | undefined;
    await act(async () => reload?.click());
    expect(layers).toHaveLength(2);
    // the Reload's mount finds no adapter — healable by kind, but no heal mount: the card at once
    await act(async () => current().move({ state: "failed", message: NO_ADAPTER }));
    expect(
      host.querySelector("[data-desk-unavailable]")?.getAttribute("data-desk-unavailable"),
    ).toBe("no-adapter");
    expect(retries()).toHaveLength(0);
    await new Promise((r) => setTimeout(r, (NO_ADAPTER_WAITS[0] ?? 0) + 60));
    expect(layers).toHaveLength(2);
  });

  it("hands the boot's FIRST mount a GPU with no adapter under the smoke's door — and the retry the real one", async () => {
    const before = `${location.pathname}${location.search}`;
    const gpu = {
      requestAdapter: async () => ({ fake: true }),
      getPreferredCanvasFormat: () => "bgra8unorm",
      wgslLanguageFeatures: new Set<string>(),
    };
    Object.defineProperty(navigator, "gpu", { value: gpu, configurable: true });
    history.replaceState(
      null,
      "",
      `${location.pathname}?godviewMarkers=1&${REFUSE_FIRST_DEVICE}=1`,
    );
    try {
      await mountStage();
      const refusing = current().opts.gpu;
      expect(refusing).toBeDefined();
      expect(await refusing?.requestAdapter()).toBeNull();
      await act(async () => current().move({ state: "failed", message: NO_ADAPTER }));
      await wait((NO_ADAPTER_WAITS[0] ?? 0) + 60);
      expect(layers).toHaveLength(2);
      expect(current().opts.gpu).toBeUndefined(); // the layer's own navigator.gpu
    } finally {
      history.replaceState(null, "", before);
      Reflect.deleteProperty(navigator, "gpu");
    }
  });

  it("hands the first N mounts an adapter that REFUSES its device under the smoke's refusal door — the adapter otherwise its own", async () => {
    const before = `${location.pathname}${location.search}`;
    const adapter = {
      features: new Set(["timestamp-query"]),
      requestDevice: async () => ({ device: true }),
    };
    const gpu = {
      requestAdapter: async () => adapter,
      getPreferredCanvasFormat: () => "bgra8unorm",
      wgslLanguageFeatures: new Set<string>(),
    };
    Object.defineProperty(navigator, "gpu", { value: gpu, configurable: true });
    history.replaceState(null, "", `${location.pathname}?${REFUSE_DEVICE}=2`);
    try {
      await mountStage();
      const refusing = current().opts.gpu;
      expect(refusing).toBeDefined();
      const lent = (await refusing?.requestAdapter()) as unknown as typeof adapter;
      expect(lent.features.has("timestamp-query")).toBe(true); // the real adapter's own members
      await expect(lent.requestDevice()).rejects.toThrow(/the device was refused/);
      await act(async () => current().move({ state: "failed", message: REFUSED_DEVICE }));
      await wait(DEVICE_RETRY_MS + 60);
      expect(layers).toHaveLength(2);
      expect(current().opts.gpu).toBeDefined(); // mount 1 of 2 refused too
      await act(async () => current().move({ state: "failed", message: REFUSED_DEVICE }));
      const reload = [...host.querySelectorAll("[data-desk-unavailable] button")].find(
        (b) => b.textContent === "Reload",
      ) as HTMLButtonElement | undefined;
      await act(async () => reload?.click());
      expect(layers).toHaveLength(3);
      expect(current().opts.gpu).toBeUndefined(); // mount 2: the layer's own navigator.gpu
    } finally {
      history.replaceState(null, "", before);
      Reflect.deleteProperty(navigator, "gpu");
    }
  });

  it("DK-16: lends the door the mount's OWN device as it arrives — the smokes' faults reach it, a new mount's its own", async () => {
    const before = `${location.pathname}${location.search}`;
    history.replaceState(null, "", `${location.pathname}?deskFaults=1`);
    try {
      await mountStage();
      const door = () => (globalThis as { __vfDesk?: { gpuFault?(k: string): boolean } }).__vfDesk;
      expect(door()?.gpuFault?.("lose")).toBe(false); // the device has not arrived
      const destroyed: string[] = [];
      const device = {
        destroy: () => destroyed.push("first"),
        queue: { onSubmittedWorkDone: () => Promise.resolve() },
      } as unknown as GPUDevice;
      current().opts.onDevice?.(device);
      expect(door()?.gpuFault?.("lose")).toBe(true);
      expect(destroyed).toEqual(["first"]);
      // the card's Reload makes a new layer: its device is its own, the old one forgotten
      await act(async () =>
        current().move({ state: "failed", message: "the device was lost: destroyed: gone" }),
      );
      const reload = [...host.querySelectorAll("[data-desk-unavailable] button")].find(
        (b) => b.textContent === "Reload",
      ) as HTMLButtonElement | undefined;
      await act(async () => reload?.click());
      expect(layers).toHaveLength(2);
      expect(door()?.gpuFault?.("lose")).toBe(false);
    } finally {
      history.replaceState(null, "", before);
    }
  });

  it("puts a degraded desk on the status line with its Reload, and withdraws it when it clears", async () => {
    await mountStage();
    const message = "an uncaptured GPU error — GPUOutOfMemoryError: out of memory";
    await act(async () => current().move({ state: "degraded", message }));
    expect(host.querySelector("[data-desk-unavailable]")).toBeNull(); // the desk draws on
    // DK-17 (plan (75)): VibeField's sentence first, ICE's message after it as the detail
    expect(getStatusNotice()?.text).toBe(DEGRADED_SENTENCE);
    expect(getStatusNotice()?.detail).toBe(message);
    expect(getStatusNotice()?.act?.label).toBe("Reload");
    await act(async () => getStatusNotice()?.act?.run());
    expect(layers).toHaveLength(2);
    expect(getStatusNotice()).toBeNull(); // the old mount's notice went with it
  });

  it("shows a refused board's card and mounts no desk at all", async () => {
    await mountStage(true);
    expect(layers).toHaveLength(0);
    expect(host.querySelector("[data-fake-desk]")).toBeNull();
    const card = host.querySelector("[data-desk-unavailable]");
    expect(card?.getAttribute("data-desk-unavailable")).toBe("before-the-desk");
    expect(card?.querySelector("strong")?.textContent).toBe("This board is from before the desk");
  });

  it("DK-9: mounts the layer WITHOUT the kinds of a plugin that is off — its objects wear ICE's missing face", async () => {
    await mountStage(false, fakeKinds([PANE]));
    const types = mountedTypes(current());
    expect(types).toContain("desk.note"); // the desk's own, and every kind that is on
    expect(types).not.toContain(PANE);
  });

  it("DK-9: REMOUNTS when the window's kinds change — a new mount, the layer made with the kinds of what is on", async () => {
    const kinds = fakeKinds();
    await mountStage(false, kinds);
    const first = current();
    expect(mountedTypes(first)).toContain(PANE);
    await act(async () => kinds.move([PANE])); // the pane's plugin turned off
    expect(layers).toHaveLength(2);
    expect(first.disposed).toBe(true);
    expect(current().opts.name).toBe("vibefield/desk#1");
    expect(mountedTypes(current())).not.toContain(PANE);
    await act(async () => kinds.move([])); // and on again
    expect(layers).toHaveLength(3);
    expect(mountedTypes(current())).toContain(PANE);
  });

  it('DK-9: the door says the bar\'s words — a kind that is off: its title and "plugin off"', async () => {
    await mountStage(false, fakeKinds([PANE]));
    const door = (
      globalThis as { __vfDesk?: { words(type: string): { label: string; state: string | null } } }
    ).__vfDesk;
    // MK-4d (N23): with no record to read, its name is the one the window staged its plugin with
    expect(door?.words(PANE)).toMatchObject({
      state: "plugin off",
      label: "Browser · plugin off",
    });
    // MK-S1: the engine's objects keep their own names with no record to read
    expect(door?.words("desk.note")).toMatchObject({ state: null, label: "Note" });
    expect(door?.words("desk.photo")).toMatchObject({ state: null, label: "Image" });
    // and a type nothing here names is "Object", never its type id
    expect(door?.words("vendor.absent.thing")).toMatchObject({
      state: "can't draw here",
      label: "Object · can't draw here",
    });
  });

  it('MK-S1: never says "plugin off" of an Essential object — one the mount was made without waits for the next', async () => {
    await mountStage(false, fakeKinds([PAD]));
    const door = (
      globalThis as { __vfDesk?: { words(type: string): { label: string; state: string | null } } }
    ).__vfDesk;
    expect(door?.words(PAD)).toMatchObject({
      state: "reload to draw it",
      label: "Comment pad · reload to draw it",
    });
  });

  it("DK-11: says each type the desk draws as missing on the status line ONCE, at the mount's first frame — a remount says nothing again", async () => {
    const kinds = fakeKinds([PANE]);
    const ce = await mountStage(false, kinds, true);
    // a browser pane on the board, its plugin off
    ce.ops.spawnWidget(PANE, { x: 900, y: 0, w: 640, h: 400, props: {}, undoable: false });
    ce.world.sync();
    const presented = async (h: FakeHandle): Promise<void> => {
      h.frames = 1;
      h.device = 1;
      h.presented = 12;
      await act(async () => h.move({ state: "ready" }));
      await wait(50);
    };
    expect(statusLineSaid()).toEqual([]); // nothing before the first frame
    await presented(current());
    const once = [
      {
        id: `missing:${PANE}:plugin off`,
        text: "Browser · plugin off",
      },
    ];
    expect(statusLineSaid()).toEqual(once);
    expect(getStatusNotice()?.text).toBe("Browser · plugin off");
    await wait(STATUS_STAND_MS + 50); // said, and gone: the line's own dedupe no longer stands in for "once"
    expect(getStatusNotice()).toBeNull();
    // the window's kinds move again with the pane still off — a new mount: its word is not said a second time
    await act(async () => kinds.move([PANE]));
    expect(layers).toHaveLength(2);
    await presented(current());
    expect(statusLineSaid().filter((n) => n.id.startsWith("missing:"))).toEqual(once);
  });

  it("rests the desk's wind while a sheet is open over it, on the SAME layer — a sheet never remounts the desk (DESIGN.md §6 M5, 2026-12-16)", async () => {
    const ce = createFieldEngine(buildRegistry());
    const draw = (underSheet: boolean) =>
      act(async () =>
        root.render(createElement(CanvasStage, { ce, generation: 7, refused: null, underSheet })),
      );
    // the wind is told its policy once the light is known: the person's rows at their rest
    await act(async () => holdDeskLight(deskLightValues(undefined)));
    await draw(false);
    const desk = current();
    await act(async () => desk.move({ state: "ready" }));
    expect(desk.setAmbient).toHaveBeenLastCalledWith("idle", DESK_WIND_IDLE_MS);
    await draw(true);
    expect(desk.setAmbient).toHaveBeenLastCalledWith("idle", 0);
    await draw(false);
    expect(desk.setAmbient).toHaveBeenLastCalledWith("idle", DESK_WIND_IDLE_MS);
    expect(current()).toBe(desk);
    expect(desk.disposed).toBe(false);
    await act(async () => holdDeskLight(null));
  });

  it("installs window.__vfDesk for its mount and takes it away with it", async () => {
    await mountStage();
    const door = (globalThis as { __vfDesk?: { generation: number; mount: number } }).__vfDesk;
    expect(door).toMatchObject({ generation: 7, mount: 0 });
    await act(async () => root.render(createElement("div")));
    expect((globalThis as { __vfDesk?: unknown }).__vfDesk).toBeUndefined();
  });
});
