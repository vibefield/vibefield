// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import type {
  CatalogPort,
  HistoryRoomHandle,
  ImportSign,
  RoomPorts,
} from "@vibefield/rosetta-room";
import { act, createElement, createRef, type ReactElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { historyFixturePorts } from "../src/design-system/history-fixtures";
import { publishImportSign } from "../src/frame/import-sign-door";
import { HistoryRoomView } from "../src/history/HistoryRoomView";
import {
  HISTORY_REVEAL_BOUND_MS,
  type HistoryHolding,
  roomHasDrawnProjects,
  useHeldUntilDrawn,
} from "../src/history/history-hold";

// HG-2 (track HG; HG-D1…HG-D6 ruled by James 2026-11-08; DESIGN.md §8 "History" — before its past, the room behind
// glass; §5 History's sample; §6 History's motions): while the room is before its past, the view stands the room
// itself behind the History pane — the package's demo through the shipping by-project adapter, frosted, inert and
// hidden, keeping nothing and asking fieldd nothing — and the pane in the Setup Assistant's glass, centred in the
// room's box. The room's own consent slot holds only a marker, and the view draws the sample and the card in its own
// layer, and both leave in their own time. HR-V3 (HR-D9, 2026-11-26): the layer stands while the controller says the
// room is before its past (`before`: no session listed), never on the marker.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (path: string): string => readFileSync(join(HERE, path), "utf8");

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.restoreAllMocks();
});

async function mount(view: ReactElement): Promise<void> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(view));
}

async function rerender(view: ReactElement): Promise<void> {
  await act(async () => root?.render(view));
}

async function until<T>(read: () => T | null | undefined, label: string, ms = 8_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value !== null && value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`until: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

/** A made load (item 267): the runner's one thread busy for `ms`, no timer, microtask or poll running meanwhile,
 * as on a loaded runner. CI's looked at the leave ~90ms after it committed (verify 42536110838 read 390 of 480). */
function busy(ms: number): void {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // busy: nothing else runs
  }
}

/** The leave's made load: a fifth of a second, so a length read from the row's own looks comes in near 300. */
const LOAD_MS = 200;

/** The demo's room behind an index that waits for consent until `grant()`: the catalog's consent state (an empty
 * topology, the ingest phase that says why), then the demo's own status. */
function consentPorts(): { ports: RoomPorts; grant: () => void } {
  const waiting = historyFixturePorts("consent");
  const ready = historyFixturePorts("room");
  let granted = false;
  const catalog: CatalogPort = {
    ...waiting.catalog,
    status: () => (granted ? ready.catalog.status() : waiting.catalog.status()),
  };
  return {
    ports: { ...waiting, catalog },
    grant: () => {
      granted = true;
    },
  };
}

/** What the controller hands the view as its card: any node; the card's own rows are history-consent's. */
const CARD = createElement("div", { className: "hg-card-probe" }, "the card");

/** The view as the controller hands it: the card, and the room before its past unless `before` says otherwise. */
const view = (ports: RoomPorts, extra: Record<string, unknown> = {}): ReactElement =>
  createElement(HistoryRoomView, {
    ports,
    storage: null,
    keys: "mac",
    card: CARD,
    before: true,
    ...extra,
  });

const glass = (): Element | null => host?.querySelector(".vf-history > .vf-history-glass") ?? null;
const sample = (): Element | null => glass()?.querySelector(".vf-history-sample") ?? null;
const nameOf = (row: Element): string | null | undefined =>
  row.querySelector(".ah-project-list-item__header strong")?.textContent;

/** The leave's length from the DOM's own times (item 267): a MutationObserver over the host stamps the layer's flip
 * to its leave and the layer's removal as each change is handed to it, so a row's `until` only waits for the length
 * and a late look cannot move it. */
function watchLeave() {
  const target = host;
  if (target === null) throw new Error("no host to watch");
  let flipped: number | null = null;
  let length: number | null = null;
  const observer = new MutationObserver(() => {
    const at = performance.now();
    const layer = glass();
    if (flipped === null && layer?.getAttribute("data-phase") === "leave") flipped = at;
    if (flipped !== null && layer === null) {
      length = at - flipped;
      observer.disconnect();
    }
  });
  observer.observe(target, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-phase"],
  });
  return { started: () => flipped, length: () => length };
}

/** The sample, once its room has drawn the demo's projects and opened at its chosen session. */
async function sampleDrawn(): Promise<Element> {
  await until(
    () => ((sample()?.querySelectorAll(".ah-project-list-item").length ?? 0) >= 8 ? true : null),
    "the sample's projects",
  );
  // the demo's chosen session, in its project: a row the host hands an act marks itself `.is-selected` (its
  // `aria-current` is on the row's inner hit), so the row's class is read, as the projects plate's test reads it
  const chosen = await until(
    () =>
      sample()?.querySelector(
        ".ah-project-list-item.is-selected .ah-project-list-item__header strong",
      ),
    "the sample's chosen project",
  );
  expect(chosen.textContent).toBe("vibe-field");
  await until(
    () => sample()?.querySelector(".ah-session-list-item.is-selected"),
    "the sample's chosen session",
  );
  const found = sample();
  if (found === null) throw new Error("no sample");
  return found;
}

describe("History before its past — the room behind glass (HG-2; HG-D1, HG-D2)", () => {
  it("stands the sample and the card in the view's own layer while the room is before its past, the room's slot holding only a marker", async () => {
    const { ports } = consentPorts();
    await mount(view(ports));
    const layer = await until(glass, "the view's layer over the room");
    expect(layer.querySelector(".vf-history-sample")).not.toBeNull();
    // the card the controller handed the view stands in the layer's card frame, centred in the room's box
    expect(layer.querySelector(".vf-history-glass-card .hg-card-probe")?.textContent).toBe(
      "the card",
    );
    // the room's own consent slot: a marker, never the card
    const room = await until(
      () => host?.querySelector(".vf-history > .vf-history-room .ah-frame"),
      "the room's frame",
    );
    await until(
      () => room.querySelector(".vf-history-consent-marker"),
      "the room's consent marker",
    );
    expect(room.querySelector(".hg-card-probe")).toBeNull();
    expect(host?.querySelectorAll(".hg-card-probe")).toHaveLength(1);
  }, 20_000);

  it("is the room itself, inert and hidden from assistive tech, opened at the demo's chosen session", async () => {
    const { ports } = consentPorts();
    await mount(view(ports));
    await until(glass, "the layer");
    const found = await sampleDrawn();
    expect(found.hasAttribute("inert")).toBe(true);
    expect(found.getAttribute("aria-hidden")).toBe("true");
    // rosetta's frame on the host surface, its projects VibeField's own names (the shipping by-project adapter)
    expect(found.querySelector('.ah-frame[data-ah-surface="host"]')).not.toBeNull();
    const names = [...found.querySelectorAll(".ah-project-list-item")].map(nameOf);
    expect(names).toEqual(expect.arrayContaining(["vibe-field", "rosetta", "puppeteer"]));
    // the projects plate's host inputs, by the shipping builder: Live now heads ①
    expect(found.querySelector('.ah-section[data-section="live"]')?.textContent).toBe("Live now");
  }, 30_000);

  it("keeps no preferences and asks fieldd nothing", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const calls: string[] = [];
    const client = {
      status: "ready",
      onStatusChange: () => () => undefined,
      subscribe: async (method: string) => {
        calls.push(`subscribe ${method}`);
        throw new Error("no subscriptions here");
      },
      request: async (method: string) => {
        calls.push(method);
        return {};
      },
    } as unknown as FielddClient;
    const { ports } = consentPorts();
    // the room behind keeps nothing either (storage null), so a write under the room's prefix is the sample's
    await mount(createElement(FielddProvider, { client }, view(ports)));
    await until(glass, "the layer");
    await sampleDrawn();
    await wait(200);
    expect(calls).toEqual([]);
    expect(setItem.mock.calls.filter(([key]) => String(key).startsWith("vf.history."))).toEqual([]);
  }, 30_000);

  it("draws no layer while the index reads, and none for a host that hands no card", async () => {
    // sessions are listed: the controller says the room is not before its past
    await mount(view(historyFixturePorts("room"), { before: false }));
    await until(
      () =>
        (host?.querySelectorAll(".vf-history > .vf-history-room .ah-project-list-item").length ??
          0) > 0
          ? true
          : null,
      "the room's own projects",
    );
    expect(glass()).toBeNull();
    expect(host?.querySelector(".vf-history-sample")).toBeNull();
    await act(async () => root?.unmount());
    host?.remove();
    // the catalog's consent plate without a card: the room's own words, no sample (nothing is before its past)
    await mount(
      createElement(HistoryRoomView, {
        ports: historyFixturePorts("consent"),
        storage: null,
        keys: "mac",
      }),
    );
    await until(() => host?.querySelector('[data-face="consent"]'), "the room's own consent words");
    expect(glass()).toBeNull();
  }, 30_000);

  it("stands nothing once a session is listed, though an older daemon still waits: the glass is keyed on the listing, never the marker (HR-D9)", async () => {
    const { ports } = consentPorts();
    await mount(view(ports, { before: false }));
    const room = await until(
      () => host?.querySelector(".vf-history > .vf-history-room .ah-frame"),
      "the room's frame",
    );
    // the room's slot holds the marker, so its own "Waiting for consent" is never drawn, and no layer stands
    await until(
      () => room.querySelector(".vf-history-consent-marker"),
      "the room's consent marker",
    );
    expect(room.querySelector('[data-face="consent"]')).toBeNull();
    await wait(100);
    expect(glass()).toBeNull();
    expect(host?.querySelector(".hg-card-probe")).toBeNull();
  }, 20_000);

  it("requests no animation frames at rest", async () => {
    const { ports } = consentPorts();
    await mount(view(ports));
    await until(glass, "the layer");
    await sampleDrawn();
    await wait(800);
    const frames = vi.spyOn(window, "requestAnimationFrame");
    await wait(600);
    expect(frames).not.toHaveBeenCalled();
  }, 30_000);
});

describe("History's motions before its past (HG-2; HG-D5, HG-D6; DESIGN.md §6)", () => {
  it("develops once each time History shows, never on a render of its own", async () => {
    const { ports } = consentPorts();
    await mount(view(ports, { shown: true }));
    const layer = await until(glass, "the layer");
    expect(layer.getAttribute("data-showing")).toBe("a");
    await rerender(view(ports, { shown: true }));
    expect(glass()?.getAttribute("data-showing")).toBe("a");
    // ⌘3 out: nothing replays while History is hidden
    await rerender(view(ports, { shown: false }));
    expect(glass()?.getAttribute("data-showing")).toBe("a");
    // and back: it develops again, by the other of its two names, so the animation restarts
    await rerender(view(ports, { shown: true }));
    expect(glass()?.getAttribute("data-showing")).toBe("b");
    await rerender(view(ports, { shown: false }));
    await rerender(view(ports, { shown: true }));
    expect(glass()?.getAttribute("data-showing")).toBe("a");
  }, 20_000);

  it("waits for History to show before it develops, when the room is drawn hidden", async () => {
    const { ports } = consentPorts();
    await mount(view(ports, { shown: false }));
    const layer = await until(glass, "the layer");
    expect(layer.hasAttribute("data-showing")).toBe(false);
    await rerender(view(ports, { shown: true }));
    expect(glass()?.getAttribute("data-showing")).toBe("a");
  }, 20_000);

  it("leaves at once when a session is listed: the card and the sample go in their own time, the card's words whole", async () => {
    const { ports, grant } = consentPorts();
    const room = createRef<HistoryRoomHandle>();
    await mount(view(ports, { roomRef: room }));
    await until(glass, "the layer");
    const { length } = watchLeave();
    grant();
    // a session is listed: the controller says the room is no longer before its past
    await rerender(view(ports, { roomRef: room, before: false }));
    await act(async () => room.current?.refreshStatus());
    // the act committed the leave and armed its 480ms timer: the runner is busy before the row looks (item 267)
    busy(LOAD_MS);
    const leaving = await until(
      () => host?.querySelector('.vf-history-glass[data-phase="leave"]'),
      "the leave",
      4_000,
    );
    // the card leaves with its words, never cut away mid-fade
    expect(leaving.querySelector(".hg-card-probe")).not.toBeNull();
    expect(leaving.querySelector(".vf-history-sample")).not.toBeNull();
    // the sample's 480ms fade is the leave's length, timed by the DOM however late the row looks
    expect(await until(length, "the layer gone", 4_000)).toBeGreaterThanOrEqual(400);
  }, 20_000);

  it("leaves in one 120ms fade under reduced motion", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          addListener: () => undefined,
          removeListener: () => undefined,
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    );
    const { ports, grant } = consentPorts();
    const room = createRef<HistoryRoomHandle>();
    await mount(view(ports, { roomRef: room }));
    await until(glass, "the layer");
    const { started, length } = watchLeave();
    grant();
    await rerender(view(ports, { roomRef: room, before: false }));
    await act(async () => room.current?.refreshStatus());
    // React can finish the 120ms fade before the first poll. Check the
    // observer's recorded transition after removal, when a live query
    // can no longer see the leave phase.
    const elapsed = await until(length, "the layer gone", 4_000);
    expect(started()).not.toBeNull();
    expect(glass()).toBeNull();
    expect(elapsed).toBeLessThan(400);
  }, 20_000);
});

// History QA (2026-11-24; DESIGN.md §8 "History" — before its past, "The first reading holds behind the glass"):
// from Bring in history until fieldd's first projects are listed, the view keeps the glass, the hold stands in the
// card's place, and the room under it is not shown.
describe("the first reading holds behind the glass (History QA, 2026-11-24)", () => {
  // what the controller hands the view: that it holds, and the phase; the words are the import's sign, read where
  // they are drawn
  const HOLD = { phase: "backfilling" } as const;
  const signed = (title: string, count: string | null): void =>
    publishImportSign({ tone: "working", step: 1, title, count } as ImportSign);
  afterEach(() => publishImportSign(null));

  it("stands the sample and the hold, never the card, and marks the view held so the room is not shown", async () => {
    const ports = historyFixturePorts("room");
    await mount(view(ports, { hold: HOLD, before: false }));
    await act(async () => signed("Discovering conversations", "1,333 files checked"));
    const layer = await until(glass, "the view's layer");
    expect(layer.getAttribute("data-face")).toBe("hold");
    expect(layer.querySelector(".vf-history-sample")).not.toBeNull();
    const hold = layer.querySelector(".vf-history-glass-hold.vf-history-hold");
    expect(hold?.getAttribute("role")).toBe("status");
    expect(hold?.querySelector(".vf-history-hold-mark .vf-history-mark")).not.toBeNull();
    expect(hold?.querySelector(".vf-history-hold-line")?.textContent).toBe(
      "Discovering conversations…",
    );
    expect(hold?.querySelector(".vf-history-hold-sub")?.textContent).toBe("1,333 files checked");
    expect(layer.querySelector(".vf-history-glass-card")).toBeNull();
    expect(host?.querySelector(".vf-history")?.hasAttribute("data-held")).toBe(true);
    // the room is mounted under it all the while (it reads the import, and has its projects when shown)
    expect(host?.querySelector(".vf-history > .vf-history-room .ah-frame")).not.toBeNull();
  }, 20_000);

  it("keeps the layer from the card to the hold: no leave between them, and the card goes", async () => {
    const { ports, grant } = consentPorts();
    const room = createRef<HistoryRoomHandle>();
    await mount(view(ports, { roomRef: room }));
    const layer = await until(glass, "the layer");
    expect(layer.getAttribute("data-face")).toBe("card");
    // the grant lands and the controller says the reading holds
    grant();
    await rerender(view(ports, { roomRef: room, hold: HOLD, before: false }));
    await act(async () => room.current?.refreshStatus());
    await until(
      () => host?.querySelector('.vf-history-glass[data-face="hold"]'),
      "the hold in the card's place",
      4_000,
    );
    expect(glass()).toBe(layer); // the same layer: the sample never left
    expect(glass()?.getAttribute("data-phase")).toBe("rest");
    expect(host?.querySelector(".hg-card-probe")).toBeNull();
    // a new line of the same hold is the same layer still
    await rerender(view(ports, { roomRef: room, hold: { phase: "live" }, before: false }));
    expect(glass()?.getAttribute("data-phase")).toBe("rest");
    expect(glass()?.querySelector(".vf-history-hold-line")?.textContent).toBe(
      "Gathering your projects…",
    );
  }, 20_000);

  it("leaves when the hold ends, the hold's words whole through the leave, and the room is shown again at once", async () => {
    const ports = historyFixturePorts("room");
    await mount(view(ports, { hold: HOLD, before: false }));
    await act(async () => signed("Discovering conversations", "1,333 files checked"));
    await until(glass, "the layer");
    const { length } = watchLeave();
    await rerender(view(ports, { hold: null, before: false }));
    const leaving = await until(
      () => host?.querySelector('.vf-history-glass[data-phase="leave"]'),
      "the leave",
      4_000,
    );
    expect(leaving.querySelector(".vf-history-hold-line")?.textContent).toBe(
      "Discovering conversations…",
    );
    expect(leaving.querySelector(".vf-history-sample")).not.toBeNull();
    expect(host?.querySelector(".vf-history")?.hasAttribute("data-held")).toBe(false);
    expect(await until(length, "the layer gone", 4_000)).toBeGreaterThanOrEqual(400);
  }, 20_000);

  it("the sheet hides the held room and brings it up over the sample's 480ms", () => {
    const layer = read("../src/history/history-glass.css");
    expect(rule(layer, ".vf-history[data-held] > .vf-history-room")).toMatch(
      /visibility: hidden;[\s\S]*opacity: 0;/u,
    );
    expect(rule(layer, ".vf-history > .vf-history-room")).toContain("opacity 480ms ease");
    expect(rule(layer, ".vf-history-glass-hold")).toContain(
      "inset: var(--vf-history-head) 0 var(--vf-history-reserve) 0;",
    );
  });
});

/** One rule's body in a sheet, by its exact selector at the start of a line. */
const rule = (css: string, selector: string): string => {
  const at = css.indexOf(`\n${selector} {`);
  if (at < 0) throw new Error(`no rule ${selector}`);
  return css.slice(at, css.indexOf("\n}", at));
};

describe("the glass's sheets (HG-2; DESIGN.md §5 History's sample, §6, §8; vitest loads no CSS)", () => {
  // read as the file is collected, and a sheet not written yet reads as empty, so each rule fails on its own
  const sheet = (path: string): string => {
    try {
      return read(path);
    } catch {
      return "";
    }
  };
  const layer = sheet("../src/history/history-glass.css");
  const card = sheet("../src/history/history-card.css");

  it("frosts the sample with ONE filter on its own layer — never a backdrop filter — and lets no pointer reach it", () => {
    const body = rule(layer, ".vf-history-sample");
    expect(body).toContain(
      "filter: blur(var(--vf-history-sample-blur)) saturate(var(--vf-history-sample-saturate));",
    );
    expect(body).toContain("opacity: var(--vf-history-sample-opacity);");
    expect(body).toContain("pointer-events: none;");
    expect(layer).not.toContain("backdrop-filter");
    // every motion inside the sample is stopped: it waits on nothing (§6 keeps loops for a wait on a fact)
    expect(layer).toMatch(
      /\.vf-history-sample \*,\n\.vf-history-sample \*::before,\n\.vf-history-sample \*::after \{[^}]*animation: none !important;[^}]*transition: none !important;/u,
    );
  });

  it("centres the card in the room's box, under the head band and above the reserve", () => {
    const frame = rule(layer, ".vf-history-glass-card");
    expect(frame).toContain("inset: var(--vf-history-head) 0 var(--vf-history-reserve) 0;");
    expect(frame).toContain("place-items: center;");
    expect(frame).toContain("pointer-events: none;");
    expect(rule(layer, ".vf-history-glass-card > *")).toContain("pointer-events: auto;");
  });

  it("develops from a 24px blur at nothing over 640ms on the island curve, the card 160ms behind it", () => {
    for (const name of ["a", "b"] as const) {
      expect(rule(layer, `.vf-history-glass[data-showing="${name}"] .vf-history-sample`)).toContain(
        `animation: vf-history-develop-${name} 640ms var(--vf-ease-island) both;`,
      );
      expect(layer).toContain(
        `@keyframes vf-history-develop-${name} {\n  from {\n    opacity: 0;\n    filter: blur(24px) saturate(var(--vf-history-sample-saturate));\n  }\n}`,
      );
      expect(
        rule(layer, `.vf-history-glass[data-showing="${name}"] .vf-history-glass-card > *`),
      ).toContain(`animation: vf-history-form-${name} 560ms var(--vf-ease-island) 160ms both;`);
      expect(layer).toContain(
        `@keyframes vf-history-form-${name} {\n  from {\n    opacity: 0;\n    transform: scale(0.985);\n  }\n}`,
      );
    }
  });

  it("leaves with the card in 240ms on the retract curve and the sample over 480ms, each one 120ms fade reduced", () => {
    expect(
      rule(layer, '.vf-history-glass[data-phase="leave"] .vf-history-glass-card > *'),
    ).toContain("animation: vf-history-card-out 240ms cubic-bezier(0.4, 0, 1, 1) both;");
    expect(layer).toContain(
      "@keyframes vf-history-card-out {\n  to {\n    opacity: 0;\n    transform: scale(0.985);\n  }\n}",
    );
    expect(rule(layer, '.vf-history-glass[data-phase="leave"] .vf-history-sample')).toContain(
      "animation: vf-history-sample-out 480ms ease both;",
    );
    // reduced motion: one 120ms `ease` fade each, no blur or scale — over the room's own floor (M6), which would
    // cut every motion in the view to nothing
    const reduced = layer.slice(layer.indexOf("@media (prefers-reduced-motion: reduce)"));
    for (const name of ["a", "b"] as const) {
      expect(reduced).toContain(`animation: vf-history-fade-${name} 120ms ease both !important;`);
      expect(layer).toContain(
        `@keyframes vf-history-fade-${name} {\n  from {\n    opacity: 0;\n  }\n}`,
      );
    }
    expect(reduced).toContain("animation: vf-history-fade-out 120ms ease both !important;");
    expect(layer).toContain("@keyframes vf-history-fade-out {\n  to {\n    opacity: 0;\n  }\n}");
  });

  it("frames the pane in the Setup Assistant's glass, 496 wide, padded 32 32 26", () => {
    const glassCard = rule(card, ".vf-history-consent");
    expect(glassCard).toContain("width: min(100%, 496px);");
    expect(glassCard).toContain("padding: 32px 32px 26px;");
    expect(glassCard).toContain("border-radius: var(--vf-radius-island);");
    expect(glassCard).toContain("background: var(--vf-wizard-surface);");
    expect(glassCard).toContain(
      "backdrop-filter: blur(var(--vf-wizard-blur)) saturate(var(--vf-wizard-saturate));",
    );
    expect(glassCard).toContain(
      "box-shadow:\n    var(--vf-shadow-island),\n    inset 0 0 0 1px var(--vf-wizard-edge),\n    inset 0 1px 0 var(--vf-wizard-edge-light);",
    );
    // the sample line under the act: 12px in t3
    const line = rule(card, ".vf-history-consent-sample");
    expect(line).toContain("font-size: 12px;");
    expect(line).toContain("color: var(--vf-text-tertiary);");
  });
});

describe("History's sample in tokens.css (HG-2; DESIGN.md §5, projected)", () => {
  const tokens = read("../../design-kit/src/tokens.css");
  const value = (theme: ":root" | ".dark", name: string): string | undefined => {
    const start = tokens.indexOf(`\n${theme} {`);
    const block = tokens.slice(start, tokens.indexOf("\n}", start));
    return new RegExp(`\\s${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim();
  };

  it("names the frost once and its opacity by theme: 7px, 0.9, 62% by day and 56% by night", () => {
    expect(value(":root", "--vf-history-sample-blur")).toBe("7px");
    expect(value(":root", "--vf-history-sample-saturate")).toBe("0.9");
    expect(value(":root", "--vf-history-sample-opacity")).toBe("62%");
    expect(value(".dark", "--vf-history-sample-opacity")).toBe("56%");
    // one value in both themes: the night block names no blur or saturation of its own
    expect(value(".dark", "--vf-history-sample-blur")).toBeUndefined();
    expect(value(".dark", "--vf-history-sample-saturate")).toBeUndefined();
  });
});

// History QA (2026-11-24; DESIGN.md §8 "History", "When it lets go"): a project listed is not yet a project drawn.
// Measured in a development build: the room came up at 13% with the one bucket in it, about half a second before
// its list was drawn. The view keeps the hold until the room's own list shows its projects, or the bound passes.
describe("the hold lets go when the room has drawn its projects (History QA, 2026-11-24)", () => {
  const HOLD: HistoryHolding = { phase: "backfilling" };
  let box: HTMLDivElement | null = null;
  function Probe({ holding }: { holding: HistoryHolding | null }): ReactElement {
    const room = useRef<HTMLDivElement | null>(null);
    const held = useHeldUntilDrawn(holding, room);
    return createElement("div", {
      ref: (element: HTMLDivElement | null) => {
        room.current = element;
        box = element;
      },
      "data-held": held !== null ? "" : undefined,
    });
  }
  const held = (): boolean => box?.hasAttribute("data-held") === true;
  const row = (): HTMLElement => {
    const item = document.createElement("div");
    item.className = "ah-project-list-item";
    return item;
  };

  it("reads the room's list: one row may be the bucket, more than one is the projects", () => {
    const room = document.createElement("div");
    expect(roomHasDrawnProjects(room)).toBe(false);
    room.appendChild(row());
    expect(roomHasDrawnProjects(room)).toBe(false);
    room.appendChild(row());
    expect(roomHasDrawnProjects(room)).toBe(true);
  });

  it("keeps the hold after the listing until the room's list is drawn", async () => {
    await mount(createElement(Probe, { holding: HOLD }));
    expect(held()).toBe(true);
    // the bucket alone is drawn when the controller's hold ends: the view still holds
    await act(async () => void box?.appendChild(row()));
    await rerender(createElement(Probe, { holding: null }));
    expect(held()).toBe(true);
    await wait(60);
    expect(held()).toBe(true);
    // the room draws its projects: the hold lets go
    await act(async () => void box?.appendChild(row()));
    await until(() => (held() ? null : true), "the hold to let go once the list is drawn");
  });

  it("lets go at once when the list is already drawn, and never holds what was not held", async () => {
    await mount(createElement(Probe, { holding: HOLD }));
    await act(async () => {
      box?.appendChild(row());
      box?.appendChild(row());
    });
    await rerender(createElement(Probe, { holding: null }));
    await until(() => (held() ? null : true), "the hold to let go");
    await act(async () => root?.unmount());
    root = null;
    await mount(createElement(Probe, { holding: null }));
    expect(held()).toBe(false);
  });

  it("lets go at the bound when the list never shows more than the bucket", async () => {
    expect(HISTORY_REVEAL_BOUND_MS).toBe(1_500);
    await mount(createElement(Probe, { holding: HOLD }));
    await rerender(createElement(Probe, { holding: null }));
    await wait(HISTORY_REVEAL_BOUND_MS - 400);
    expect(held()).toBe(true);
    await until(() => (held() ? null : true), "the hold to let go at the bound", 2_000);
  });

  it("holds again when a second reading begins before the first has let go", async () => {
    await mount(createElement(Probe, { holding: HOLD }));
    await rerender(createElement(Probe, { holding: null }));
    expect(held()).toBe(true);
    await rerender(createElement(Probe, { holding: { phase: "live" } }));
    await wait(HISTORY_REVEAL_BOUND_MS + 200);
    expect(held()).toBe(true);
  });
});
