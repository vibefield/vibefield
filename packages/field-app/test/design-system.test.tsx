// @vitest-environment happy-dom

import type { AgentAccountUsageEntry } from "@vibefield/contracts";
import { stateStages } from "@vibefield/puppeteer-views";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { defaultProductAppearance } from "../src/appearance/product-appearance";
import { SPAWN_BLOOM_SETS, spawnBloomUsage } from "../src/design-system/godview-profiles-fixtures";
import { OnboardingPreview } from "../src/design-system/OnboardingPreview";
import { PaneLauncherPreview } from "../src/design-system/PaneLauncherPreview";
import { LIVE_FIXTURE_FILTERS } from "../src/design-system/peek-live-fixtures";
import { SpawnBloomPreview } from "../src/design-system/SpawnBloomPreview";
import { SwarmBodiesPreview } from "../src/design-system/SwarmBodiesPreview";
import { CanvasGroundSection } from "../src/design-system/sections/CanvasGroundSection";
import { ChromeSection } from "../src/design-system/sections/ChromeSection";
import { ControlsSection } from "../src/design-system/sections/ControlsSection";
import { DevicesSection } from "../src/design-system/sections/DevicesSection";
import { FoundationsSection } from "../src/design-system/sections/FoundationsSection";
import { GlyphsSection } from "../src/design-system/sections/GlyphsSection";
import { GodviewSection } from "../src/design-system/sections/GodviewSection";
import { HistorySection } from "../src/design-system/sections/HistorySection";
import { InventorySection } from "../src/design-system/sections/InventorySection";
import { LiveSurfacesSection } from "../src/design-system/sections/LiveSurfacesSection";
import { OnboardingSection } from "../src/design-system/sections/OnboardingSection";
import { PluginsSection } from "../src/design-system/sections/PluginsSection";
import { StatusSection } from "../src/design-system/sections/StatusSection";
import { SurfacesSection } from "../src/design-system/sections/SurfacesSection";
import { CHAT_REACH, HAND_REACH } from "../src/frame/cards/cards-model";
import { columnCircles } from "../src/godview/profiles-column/ProfilesColumn";
import { spawnFuelMap } from "../src/usage/spawn-fuel";
import { TestIntersectionObserver } from "./design-system-stubs";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

// A PAGE-SCALE BUDGET (DK-11, measured): every test here renders the WHOLE catalog page in its beforeEach, then re-renders
// or queries it whole. Alone that render takes 1.3–1.7 s and a test's body at most 0.9 s; inside the full `pnpm test` on a
// shared machine (load 111–310, 2026-10-05) the render took up to 31.5 s (mean 7–8 s) and a body up to 5.0 s — past
// vitest's 10 s hook and 5 s test defaults, so every gate failed here. 60 s gives the worst render measured about twice
// its time; a render that hangs still fails. The suite's other page-scale files budget 30–60 s (doc-manager, and
// history-search until the Peek retired it, 2026-10-08).
// *Corrected 2026-10-28 (item 85):* CI's runner is the slower host, and on it a render passed 60 s ("Hook timed out in
// 60000ms", verify run 40728506315's first attempt). There a row (render, body and unmount: vitest's own time) took
// 4.6–47.6 s in nine green runs of 10-27/28 and 22–84 s on that attempt. The page had not grown: alone on this Mac a row
// took 1.5–2.8 s at load 15–18 (×3, 24 rows), against 10-05's 1.3–1.7 s render and 0.9 s body. 120 s is twice the 60 s
// that render passed.
// *Item 213 (2), 2026-11-07:* only the two rows whose subject is the page — the inventory, and the theme with the
// component states — render it now. The four specimen rows mount their one preview each, and the Studio's two rows
// are design-system-shell.test.tsx's, over the shipping page with its other sections stubbed. On CI the whole render
// had been most of every row's time: the launcher's row, one read, reached 107.8 s, where its preview alone has
// never taken 2.2 s (lanes/item213/plan-2/plan.md §1).
// *Item 499, 2026-11-17:* the theme row is split in two. On CI it timed out in three of eight runs (168.9–205.8 s
// at 635eb8430, 2b78151b9 and 8bb55de91; 20.7–87.6 s when green): one body held the worker past the limit with the
// page's whole dark re-render and every component-state check behind it. The theme row keeps the toggle and the
// facts that need the page dark; "exposes representative component-state controls" takes the rest, on the light
// page, in their old order. Each still renders the whole page in its beforeEach; the dark re-render stays whole in
// the first.
// *GP-7, 2026-12-03:* no row renders the whole page now; each mounts the one section it reads. CI's verify was red here
// at 3f0738e0e and 6faba42c4 ("Hook timed out in 120000ms", one row and three; at 6faba42c4 the four whole-page rows
// took 141.6–177.8 s on the runner, the specimen rows 0.2–1.3 s). The page had grown to 42,152 elements, and a render of
// it is worse than the sum of its sections: happy-dom answers each uncached getComputedStyle on a connected element
// with a walk of the whole document for its style sheets, and a whole render makes about 1,300 of them (953 of them
// the spark faces' ground, read up every ancestor), so that term grows with the page twice. Alone on this Mac the page
// rendered in 3.2–3.6 s, 1.3–1.4 s of it those walks, and held 850 MB live; its fourteen sections, each mounted alone,
// rendered in 2.0 s together, the largest (History, Field chrome) in 0.6 s. The render is one synchronous stretch, so
// on the runner it also held the worker past birpc's 60 s and Chat's lazy thread failed to load
// (`[vitest-worker]: Timeout calling "fetch"` on rosetta-room's conversation modules). 120 s stays every row's
// ceiling: a section's mount is the heaviest step a row takes now.
const PAGE_BUDGET_MS = 120_000;

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  document.documentElement.removeAttribute("data-theme");
  globalThis.IntersectionObserver = TestIntersectionObserver;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
}, PAGE_BUDGET_MS);

/** Wait, in act's turns, until `read` answers: what a plate draws once its room's hold has left (HG-W1). */
async function until<T>(read: () => T | null | undefined, label: string, ms = 5_000): Promise<T> {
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

function button(label: string): HTMLButtonElement {
  const match = Array.from(container?.querySelectorAll("button") ?? []).find(
    (candidate) =>
      candidate.textContent?.trim() === label || candidate.getAttribute("aria-label") === label,
  );
  if (match === undefined) throw new Error(`Design-system button not found: ${label}`);
  return match;
}

// GP-7 (2026-12-03): no row here renders the whole catalog. Each mounts the SHIPPING section it reads — the exported
// section component, with the props the page hands it on a light page — and holds what it held there. The page's own
// rows are elsewhere, over the shipping page with the other sections stubbed: the nav's links to its sections and the
// Overview's line in design-system-shell.test.tsx, the theme's toggle in design-system-theme.test.tsx. Why: the whole
// page's render costs the sum of its sections and a term that grows with the page twice over (PAGE_BUDGET_MS says
// which), and on CI's runner it had passed the 120 s hook budget in every verify since 2026-12-01.
describe("design system page", { timeout: PAGE_BUDGET_MS }, () => {
  it("renders the complete single-page inventory — Foundations: the text ramp, every tier on every chrome ground", async () => {
    await act(async () => root?.render(<FoundationsSection />));
    expect(container?.querySelector("#foundations")).not.toBeNull();
    // Item 127 (DESIGN.md §2.4): the ramp's measured chip — every tier on every chrome ground of the theme, each
    // with its floor, which row 32's catalog walk holds it to
    const TIER_TOKENS = { t1: "primary", t2: "secondary", t3: "tertiary", t4: "faint" } as const;
    const grounds = ["--vf-chrome-solid", "--vf-canvas-bg", "--vf-fill", "--vf-fill-hover"];
    const chips = [
      ...(container?.querySelectorAll<HTMLElement>("[data-ds-text-ramp] [data-ramp-tier]") ?? []),
    ];
    expect(chips.map((chip) => [chip.dataset.rampGround, chip.dataset.rampTier])).toEqual(
      grounds.flatMap((ground) => ["t1", "t2", "t3", "t4"].map((tier) => [ground, tier])),
    );
    for (const chip of chips) {
      const tier = chip.dataset.rampTier as keyof typeof TIER_TOKENS;
      expect(chip.dataset.rampFloor).toBe(tier === "t4" ? "3" : "4.5");
      expect(chip.style.color).toBe(`var(--vf-text-${TIER_TOKENS[tier]})`);
      expect(chip.closest<HTMLElement>("[data-ramp-ground-of]")?.style.backgroundColor).toBe(
        `var(${chip.dataset.rampGround})`,
      );
    }
  });

  it("renders the complete single-page inventory — Glyphs: the shipping set, every name of it, and Apps' package", async () => {
    await act(async () => root?.render(<GlyphsSection />));
    expect(container?.querySelector("#glyphs")).not.toBeNull();
    // DESIGN.md §13: the glyph section mounts the shipping set from the kit leaf, all 87 (SD-2's
    // `sound` made it 65, OB-UI's three type glyphs — type-text, type-image, type-ref — 68, and IK's
    // words bar three — strike, underline, clear-marks — 71, and round two's `highlighter` 72; SG-D1 A's `session` came
    // and `panes` retired, 72 still; IN-2's `star` 73; the object menus' thirteen 86; SA-7's `pin` 87): the wrapper's three
    // (round 3) among them, drawn by the shipping component.
    expect(container?.querySelectorAll("#glyphs .vf-ds-glyph")).toHaveLength(87);
    for (const name of ["minimize", "maximize", "restore"]) {
      const tile = [...(container?.querySelectorAll("#glyphs .vf-ds-glyph") ?? [])].find(
        (figure) => figure.querySelector("code")?.textContent === name,
      );
      expect(tile?.querySelector("svg.vf-glyph"), name).not.toBeNull();
      expect(tile?.querySelector("small")?.textContent, name).toBe("instrument");
    }
    // HN-8 (§13): Apps' glyph in a button is `package`, the pill's button's and the covered
    // views' circle's, at rest and at the circle's 18 — never `sidepanel`, the retired side
    // panel's toggle, inverted. (Named for the button, "Apps" since MA-4c: the head's `artifacts`
    // plate is below.)
    const artifactsButton = container?.querySelector<HTMLElement>('#glyphs button[title="Apps"]');
    const packageGlyph = artifactsButton?.querySelector("[data-glyph]");
    expect(packageGlyph?.getAttribute("data-glyph")).toBe("package");
    expect(packageGlyph?.getAttribute("width")).toBe("18");
    expect(artifactsButton?.dataset.active).toBe("false");
  });

  it("renders the complete single-page inventory — Canvas ground: the actual field, and its workbench", async () => {
    await act(async () =>
      root?.render(
        <CanvasGroundSection
          dark={false}
          appearance={defaultProductAppearance()}
          onAppearanceChange={() => undefined}
        />,
      ),
    );
    expect(container?.querySelector("#canvas-ground")).not.toBeNull();
    expect(container?.textContent).toContain("The actual field, under glass");
    expect(container?.textContent).toContain("Infinite canvas and visual tuning workbench");
  });

  it("renders the complete single-page inventory — Field chrome: its stages, the frame's plates, the line, the pegboard, the head, the package circle, the bar and the hand", async () => {
    await act(async () =>
      root?.render(<ChromeSection dark={false} onToggleTheme={() => undefined} />),
    );
    expect(container?.querySelector("#chrome")).not.toBeNull();
    expect(container?.textContent).toContain("Field chrome playground");
    // GV-D1, as the Control room's row holds it: the chrome's own Godview stages (the package circle's plates over
    // Godview) wear the head too
    const stages = [...(container?.querySelectorAll(".vf-ds-godview-frame > .vf-godview") ?? [])];
    expect(stages.length).toBeGreaterThanOrEqual(1);
    for (const stage of stages) {
      expect(stage.classList.contains("theme-light")).toBe(true);
      expect(
        [
          ...stage.querySelectorAll(
            '.vf-stories-slot .vf-stories [role="group"][aria-label="Monitor view"] button',
          ),
        ].map((button) => button.getAttribute("aria-label")),
      ).toEqual(["SWARM view", "LIST view", "RAIN view", "TIMELINE view", "SPEND view"]);
      expect(stage.querySelector(".vf-godview-header")).toBeNull();
    }
    // One Frame FR-1: the view frame on fixtures — the shipping track and cover
    // over a field, and a plate per state the page's Chrome & Composer plates
    // show for the frame (the last the keys as Windows prints them).
    expect(container?.querySelector(".vf-ds-frame-stage .vf-views-line")).not.toBeNull();
    expect(container?.querySelector(".vf-ds-frame-stage .vf-cover")).not.toBeNull();
    expect(
      [...(container?.querySelectorAll(".vf-ds-views-plate") ?? [])].map((plate) =>
        plate.getAttribute("data-state"),
      ),
    ).toEqual(["rest", "cmd", "gv", "hx", "import", "chat", "needs", "unread", "rest"]);
    // CH-D4, SP-1d — Chat's cell's dot on the shipping track: orange while a spark needs you, cyan while a thread
    // is unread, each named for what it says
    const chatCell = (state: string): Element | null | undefined =>
      container?.querySelector(
        `.vf-ds-views-plate[data-state="${state}"] .vf-views-cell[data-view="assistant"]`,
      );
    expect(chatCell("needs")?.querySelector(".vf-views-dot")?.getAttribute("data-mark")).toBe(
      "needs",
    );
    expect(chatCell("needs")?.getAttribute("aria-label")).toBe("Chat, a spark needs you");
    expect(chatCell("unread")?.querySelector(".vf-views-dot")?.getAttribute("data-mark")).toBe(
      "unread",
    );
    expect(chatCell("unread")?.getAttribute("aria-label")).toBe("Chat, a thread is unread");
    expect(chatCell("gv")?.querySelector(".vf-views-dot")).toBeNull();
    // AO-4b — History's arc on the shipping track, on the canvas while it imports
    const importing = container?.querySelector('.vf-ds-views-plate[data-state="import"]');
    expect(
      importing?.querySelector('.vf-views-cell[data-view="history"] .vf-views-arc'),
    ).not.toBeNull();
    expect(
      importing?.querySelector('.vf-views-cell[data-view="history"]')?.getAttribute("aria-label"),
    ).toBe("History, reading");
    // One Frame FR-2, LN-D1: the line — live on its real controller over the
    // frame's field (the track at its left end), and a plate per state the Cards
    // in Hand page draws for it, the last Godview's keys as Windows prints them.
    expect(container?.querySelector(".vf-ds-frame-stage .vf-line > .vf-views-line")).not.toBeNull();
    // …its capture a fixture door whose tool comes up and is let go (ViewFramePreview): the live
    // snapshot is ready, never the no-door wait the catalog once drew for it
    const liveSnapshot = container?.querySelector(".vf-ds-frame-stage .vf-line-snapshot");
    expect(liveSnapshot?.hasAttribute("aria-disabled")).toBe(false);
    expect(liveSnapshot?.getAttribute("title")).toBe("Snapshot  ⌃⌘A");
    expect(
      [...(container?.querySelectorAll(".vf-ds-line-plate") ?? [])].map(
        (plate) => `${plate.getAttribute("data-state")}:${plate.getAttribute("data-keys")}`,
      ),
    ).toEqual([
      "rest:mac",
      "snap-hover:mac",
      "snap-on:mac",
      "snap-waits:mac",
      "objects:mac",
      "held:mac",
      "gv:mac",
      "hx:mac",
      "opened:mac",
      "refused:mac",
      "gv:other",
    ]);
    // no draft on any plate, nor on the live line (LN-D3: the typing lives where it is read)
    expect(container?.querySelector(".vf-line-input, .vf-line-send, .vf-at-menu")).toBeNull();
    // the snapshot's states on the shipping view: a ghost at rest, under the pointer, filled
    // while the tool is up, faint where no capture door is
    const plate = (state: string): Element | null =>
      container?.querySelector(`.vf-ds-line-plate[data-state="${state}"]`) ?? null;
    const snap = (state: string): Element | null =>
      plate(state)?.querySelector(".vf-line-snapshot") ?? null;
    expect(snap("rest")?.getAttribute("title")).toBe("Snapshot  ⌃⌘A");
    expect(snap("snap-hover")?.hasAttribute("data-hot")).toBe(true);
    expect(snap("snap-on")?.getAttribute("data-on")).toBe("true");
    expect(snap("snap-waits")?.getAttribute("aria-disabled")).toBe("true");
    expect(snap("snap-waits")?.getAttribute("title")).toBe("Snapshot — no capture here");
    // the note at its two places, in the product's own words: a new terminal over the create
    const opened = plate("opened")?.querySelector(".vf-line-note");
    expect(opened?.getAttribute("data-at")).toBe("create");
    expect(opened?.textContent).toBe("Terminal opened in the active pane");
    // D6 — the failure: a paste too large for its pane, said from the line's left edge
    // (`inputRefusalNote` over a fixture refusal)
    const refused = plate("refused")?.querySelector(".vf-line-note");
    expect(refused?.getAttribute("data-at")).toBe("line");
    expect(refused?.getAttribute("data-stand")).toBe("read");
    expect(refused?.textContent).toBe(
      "Not pasted into vibe-field — 300 KB, and one paste carries 261 KB of it; save it to a file and use its path",
    );
    // HN-7 — History's plate: its create is New terminal, named for the project the room shows,
    // and the caption under the plates says what they draw (the design lens's 14: it said
    // "History's Resume waiting")
    expect(plate("hx")?.querySelector(".vf-line-create")?.getAttribute("title")).toBe(
      "New terminal in vibe-field  ⌘T",
    );
    const lineCaption = plate("hx")?.parentElement?.nextElementSibling?.textContent ?? "";
    expect(lineCaption).toContain("History's New terminal in the project the room shows");
    expect(lineCaption).not.toContain("History's Resume");
    // DK-13 — the pegboard: a plate per state over a fixture tray, the shipping band placed by the product's model;
    // MK-S1 — it hangs packs, its filters their names
    const boardPlates = [...(container?.querySelectorAll<HTMLElement>(".vf-ds-board-plate") ?? [])];
    expect(boardPlates.map((p) => p.dataset.state)).toEqual([
      "Out — All",
      "A pack chosen — Browser",
      "Past the band's room — the far end fading",
      "Rising — 80 % of the slide",
      "A specimen in the keyboard's focus",
      "A word typed — ess",
      "An empty search — synth",
      "By night — Essential chosen",
    ]);
    const boardPlate = (state: string): HTMLElement | undefined =>
      boardPlates.find((p) => p.dataset.state === state);
    // BD-2 — the band carved into the board's stand-in: the field at rest, the filters, More in Plugins at its end
    const out = boardPlate("Out — All");
    expect(out?.querySelector(".vf-pegboard-band .vf-pegboard-more")?.textContent).toBe(
      "More in Plugins",
    );
    expect(out?.querySelector(".vf-pegboard-field")?.getAttribute("data-in-use")).toBe("false");
    expect(out?.querySelector<HTMLInputElement>(".vf-pegboard-field-input")?.placeholder).toBe(
      "Search",
    );
    expect(
      [...(out?.querySelectorAll(".vf-pegboard-track > button") ?? [])].map((b) => b.textContent),
    ).toEqual(["All", "Essential", "Browser", "iOS Simulator"]);
    expect(
      [...(out?.querySelectorAll('.vf-pegboard-board [role="option"]') ?? [])].map(
        (o) => o.textContent,
      ),
    ).toEqual(["Note", "Mini mat", "Whiteboard", "Browser", "iOS Simulator"]);
    const browser = boardPlate("A pack chosen — Browser");
    expect(
      browser?.querySelector('.vf-pegboard-track > button[aria-pressed="true"]')?.textContent,
    ).toBe("Browser");
    expect(browser?.querySelectorAll(".vf-ds-board-specimen")).toHaveLength(1);
    const focusPlate = boardPlate("A specimen in the keyboard's focus");
    expect(focusPlate?.querySelector(".vf-pegboard-ring[data-shown]")).not.toBeNull();
    // BD-5 — the focused object's name on its chip under the ring
    expect(focusPlate?.querySelector(".vf-pegboard-chip[data-shown]")?.textContent).toBe("Note");
    // BD-3 — a word typed: the field in use, no filter chosen, only what it finds laid, the best ringed and named; the
    // pack's name finds its objects (MK-S1)
    const typed = boardPlate("A word typed — ess");
    expect(typed?.querySelector<HTMLInputElement>(".vf-pegboard-field-input")?.value).toBe("ess");
    expect(typed?.querySelector(".vf-pegboard-field")?.getAttribute("data-in-use")).toBe("true");
    expect(typed?.querySelector('.vf-pegboard-track > button[aria-pressed="true"]')).toBeNull();
    expect(
      [...(typed?.querySelectorAll('.vf-pegboard-board [role="option"]') ?? [])].map(
        (o) => o.textContent,
      ),
    ).toEqual(["Note", "Mini mat", "Whiteboard"]);
    expect(typed?.querySelectorAll(".vf-ds-board-specimen")).toHaveLength(3);
    expect(typed?.querySelector(".vf-pegboard-chip[data-shown]")?.textContent).toBe("Note");
    expect(typed?.querySelector(".vf-pegboard-said")?.textContent).toBe("3 objects match");
    // BD-4 — an empty search: the board stands empty, its sentence and its offer on the face
    const empty = boardPlate("An empty search — synth");
    expect(empty?.querySelectorAll(".vf-ds-board-specimen")).toHaveLength(0);
    expect(empty?.querySelector(".vf-pegboard-empty-said")?.textContent).toBe(
      "Nothing on your board matches “synth”.",
    );
    expect(empty?.querySelector(".vf-pegboard-offer")?.textContent).toBe(
      "Search Plugins for “synth”",
    );
    // by night, whatever the page's theme: the plate wears the night's tokens
    const night = boardPlate("By night — Essential chosen");
    expect(night?.classList.contains("dark")).toBe(true);
    expect(
      night?.querySelector('.vf-pegboard-track > button[aria-pressed="true"]')?.textContent,
    ).toBe("Essential");
    // a pack chosen lays its objects alone, as the board holds them
    expect(night?.querySelectorAll(".vf-ds-board-specimen")).toHaveLength(3);
    expect(
      Number(
        boardPlate("Rising — 80 % of the slide")?.querySelector<HTMLElement>(".vf-pegboard-band")
          ?.style.opacity,
      ),
    ).toBeCloseTo(0.5, 6);
    // One Frame FR-3: the head — a plate per state the page's head plates draw
    // (and FitPath and renaming, which the brief adds), the zoom's keys as
    // Windows says them last; the live head in the playground.
    expect(
      [...(container?.querySelectorAll(".vf-ds-head-plate") ?? [])].map(
        (plate) => `${plate.getAttribute("data-state")}:${plate.getAttribute("data-keys")}`,
      ),
    ).toEqual([
      "top:mac",
      "package-dot:mac",
      "folder:mac",
      "narrow:mac",
      "renaming:mac",
      "explorer:mac",
      "artifacts:mac",
      "covered:mac",
      "zoom:mac",
      "palette:mac",
      "sync-question:mac",
      "zoom:other",
    ]);
    const headPlate = (state: string, keys = "mac"): Element | null =>
      container?.querySelector(`.vf-ds-head-plate[data-state="${state}"][data-keys="${keys}"]`) ??
      null;
    expect(headPlate("top")?.querySelector(".vf-head-path")?.textContent).toBe("Studio desk");
    expect(headPlate("top")?.textContent).not.toContain("Root");
    expect(
      [...(headPlate("folder")?.querySelectorAll(".vf-head-crumb, .vf-head-here") ?? [])].map(
        (name) => name.textContent,
      ),
    ).toEqual(["Studio desk", "Sketches"]);
    expect(headPlate("renaming")?.querySelector<HTMLInputElement>(".vf-head-rename")?.value).toBe(
      "Studio desk",
    );
    expect(headPlate("explorer")?.querySelector(".vf-head-docs > :first-child")?.textContent).toBe(
      "New field",
    );
    expect(
      [...(headPlate("zoom")?.querySelectorAll(".vf-head-zoom-menu .vf-menu-key") ?? [])].map(
        (key) => key.textContent,
      ),
    ).toEqual(["⌘+", "⌘−", "⇧1", "⌘0"]);
    expect(
      [
        ...(headPlate("zoom", "other")?.querySelectorAll(".vf-head-zoom-menu .vf-menu-key") ?? []),
      ].map((key) => key.textContent),
    ).toEqual(["Ctrl+Plus", "Ctrl+Minus", "Shift+1", "Ctrl+0"]);
    // TS-6 (TS-D13) — the sync question in the explorer, in place of its tiles
    const question = headPlate("sync-question");
    expect(question?.querySelector('form[aria-label="Sync question"]')).not.toBeNull();
    expect(question?.querySelector(".vf-head-docs")?.hasAttribute("hidden")).toBe(true);
    expect(question?.querySelectorAll('input[type="checkbox"]')).toHaveLength(3);
    // HN-8 (PL-D1, PL-D2), as A3 (2026-12-03) moves Apps' door: the pill holds the field alone,
    // and the package circle stands at the head's left in every plate, with its standing dot in
    // its own plate; the Apps sheet grows from it over the desk and under a cover alike
    const top = headPlate("top");
    expect(top?.querySelector("[data-head-place] .vf-head-pack")).toBeNull();
    expect(top?.querySelector(".vf-head-rule")).toBeNull();
    const pack = top?.querySelector<HTMLButtonElement>(".vf-package-button");
    expect(pack?.title).toBe("Apps");
    expect(top?.querySelector(".vf-package-dot")).toBeNull();
    const dotted = headPlate("package-dot");
    expect(dotted?.querySelector(".vf-package-circle .vf-package-dot")).not.toBeNull();
    expect(dotted?.querySelector<HTMLButtonElement>(".vf-package-button")?.title).toBe(
      "Apps — vibe-field's source is unavailable",
    );
    const artifacts = headPlate("artifacts");
    const on = artifacts?.querySelector<HTMLButtonElement>(
      '.vf-head-sheet .vf-head-pack[aria-expanded="true"]',
    );
    expect(on?.title).toBe("Close  Esc");
    expect(artifacts?.querySelector('[data-head-place][data-open="true"]')).toBeNull();
    expect(artifacts?.querySelector(".vf-head-chev")?.getAttribute("title")).toBe("Fields");
    expect(
      artifacts?.querySelector('[data-shelf="artifacts"][data-shown] .vf-artifact-panel'),
    ).not.toBeNull();
    // MA-4c (MA-D13 (a)): the shelf is Apps on screen, and the Hub's header over its tiles is Live
    expect(
      artifacts?.querySelector('[data-shelf="artifacts"][data-shown]')?.getAttribute("aria-label"),
    ).toBe("Apps");
    expect(
      artifacts?.querySelector('[data-shelf="artifacts"] .vf-artifact-header h2')?.textContent,
    ).toBe("Live");
    // A3 (§8 as amended 2026-12-03): the islands, then Live on its own island, in the one box —
    // the shipping shelf over its fixture adapter, never a copy
    for (const plate of ["artifacts", "covered"] as const) {
      const hub = headPlate(plate)?.querySelector(
        '.vf-head-sheet [data-shelf="artifacts"][data-shown] .vf-head-hub',
      );
      const groups = Array.from(hub?.children ?? []);
      expect(
        groups.map((group) => group.className.split(" ").at(-1)),
        plate,
      ).toEqual(["vf-shelf", "vf-shelf-island"]);
      expect(groups[0]?.getAttribute("aria-label"), plate).toBe("Apps and pages");
      expect(groups[0]?.querySelectorAll(".vf-shelf-island").length, plate).toBeGreaterThan(2);
      // AP-3's mend: the island carries no name; the Hub inside it is the one region named Live
      expect(groups[1]?.hasAttribute("aria-label"), plate).toBe(false);
      expect(
        groups[1]?.querySelector(".vf-artifact-panel")?.getAttribute("aria-label"),
        plate,
      ).toBe("Live");
      expect(hub?.querySelectorAll('[aria-label="Live"]').length, plate).toBe(1);
    }
    const covered = headPlate("covered");
    expect(covered?.querySelector(".vf-head")?.hasAttribute("data-covered")).toBe(true);
    expect(covered?.querySelector('[data-head-place][data-open="true"]')).toBeNull();
    const circleSheet = covered?.querySelector('.vf-head-sheet[data-open="true"]');
    expect(circleSheet?.querySelector(".vf-head-sheet-name")?.textContent).toBe("Apps");
    expect(
      circleSheet?.querySelector('[data-shelf="artifacts"] .vf-artifact-panel'),
    ).not.toBeNull();
    expect(
      headPlate("palette")?.querySelector('[role="dialog"][aria-label="Command palette"]'),
    ).not.toBeNull();
    expect(container?.querySelector(".vf-ds-field-stage .vf-head-zoom")).not.toBeNull();
    expect(plate("objects")?.querySelector('.vf-line-create[aria-expanded="true"]')).not.toBeNull();
    // in hand the create is faint — "Put it down first" (R14)
    expect(plate("held")?.querySelector(".vf-line-create")?.getAttribute("title")).toBe(
      "Put it down first",
    );
    expect(plate("held")?.querySelector(".vf-line-create")?.getAttribute("aria-disabled")).toBe(
      "true",
    );
    // HN-7 (LN-D2): History's create is New terminal in the project the room shows — never
    // waiting on a chosen session (its Resume is the palette's row: the History plates below)
    const hx = plate("hx")?.querySelector(".vf-line-create");
    expect(hx?.hasAttribute("aria-disabled")).toBe(false);
    expect(hx?.getAttribute("title")).toBe("New terminal in vibe-field  ⌘T");
    expect(hx?.querySelector("[data-shown] [data-glyph]")?.getAttribute("data-glyph")).toBe(
      "start",
    );
    // HN-8 (PL-D2) — the package circle: the shipping view at the head's left over each covered
    // view's own ground, in the head's own words — over Godview's stage, its Stories row there to
    // keep its side from it; over History's band, a source unavailable; and in the terminals'
    // title bar while they are maximized, folded there, two sources unavailable
    const packagePlates = [
      ...(container?.querySelectorAll<HTMLElement>(".vf-ds-package-plate") ?? []),
    ];
    expect(packagePlates.map((p) => p.dataset.state)).toEqual(["godview", "history", "bar"]);
    const packagePlate = (state: string): HTMLElement | undefined =>
      packagePlates.find((p) => p.dataset.state === state);
    const overGodview = packagePlate("godview");
    expect(overGodview?.querySelector(".vf-godview .vf-stories")).not.toBeNull();
    expect(overGodview?.querySelector(".vf-package-circle")?.hasAttribute("data-bar")).toBe(false);
    expect(overGodview?.querySelector(".vf-package-dot")).toBeNull();
    expect(overGodview?.querySelector(".vf-package-button")?.getAttribute("title")).toBe("Apps");
    const overHistory = packagePlate("history");
    expect(overHistory?.querySelector(".vf-history")).not.toBeNull();
    expect(overHistory?.querySelector(".vf-package-circle .vf-package-dot")).not.toBeNull();
    expect(overHistory?.querySelector(".vf-package-button")?.getAttribute("title")).toBe(
      "Apps — vibe-field's source is unavailable",
    );
    const inTheBar = packagePlate("bar");
    expect(inTheBar?.querySelector(".vf-godview")?.getAttribute("data-godview-deck")).toBe(
      "maximized",
    );
    expect(inTheBar?.querySelector(".vf-package-circle")?.getAttribute("data-bar")).toBe("true");
    expect(inTheBar?.querySelector(".vf-package-circle .vf-package-dot")).not.toBeNull();
    expect(inTheBar?.querySelector(".vf-package-button")?.getAttribute("aria-label")).toBe(
      "Apps — 2 sources unavailable",
    );
    // OM-D4 … OM-D9 — the bar over a selection: a plate a state, the shipping view over the product's own model
    const barPlates = [...(container?.querySelectorAll<HTMLElement>(".vf-ds-bar-plate") ?? [])];
    const barPlate = (state: string): HTMLElement | undefined =>
      barPlates.find((p) => p.dataset.state === state);
    /** A row as a reader meets it: a track by its settings (the one it is on in brackets), a cell by its act, `|` a rule. */
    const rowOf = (p: HTMLElement | undefined, face: string): (string | null)[] =>
      [...(p?.querySelector(`[data-face-row="${face}"]`)?.children ?? [])].map((el) => {
        if (el.classList.contains("vf-bar-rule")) return "|";
        if (!el.hasAttribute("data-track"))
          return el.getAttribute("data-tool") ?? el.getAttribute("data-act") ?? el.textContent;
        return [...el.querySelectorAll<HTMLElement>("[data-choice]")]
          .map((c) =>
            c.getAttribute("aria-checked") === "true" ? `[${c.dataset.choice}]` : c.dataset.choice,
          )
          .join(" ");
      });
    expect(rowOf(barPlate("The pane — profile, devices, Mute lit"), "selection")).toEqual([
      "copy",
      "|",
      "open",
      "act:profile",
      "[laptop] desktop tablet phone",
      "act:sound",
      "|",
      "duplicate",
      "more",
      "|",
      "delete",
    ]);
    const menuRows = (p: HTMLElement | undefined): string[] =>
      [...(p?.querySelectorAll<HTMLElement>(".vf-bar-menu [data-row]") ?? [])].map(
        (el) => `${el.dataset.row}${el.getAttribute("aria-disabled") === "true" ? ":waits" : ""}`,
      );
    expect(menuRows(barPlate("More — up, away from the object"))).toEqual([
      "comment",
      "front",
      "back",
      "tape",
    ]);
    expect(menuRows(barPlate("More — what the pane's track leaves out"))).toEqual([
      "choice:device:custom",
      "comment",
      "front",
      "back",
      "tape",
    ]);
    // the fields open under their row, the button in the kind's word
    expect(
      barPlate("Custom size… — its fields open")?.querySelectorAll("[data-choice-fields] input"),
    ).toHaveLength(3);
    // DK-12 — the tools in hand: a plate per specimen, the shipping bar in its hand's role, its tools in their order
    const hands = barPlates.filter((p) => p.dataset.state?.startsWith("In hand"));
    expect(
      hands.map((p) => p.querySelector("[data-selection-bar]")?.getAttribute("data-face")),
    ).toEqual(["hand", "hand", "hand", "hand", "hand"]);
    expect(hands.map((p) => rowOf(p, "hand").slice(2, -2).join(" · "))).toEqual([
      "turn:-1 · turn:1 · pen:felt · pen:ball · pen:fountain · pen:red · undo · | · Page 1",
      "marker:black · marker:blue · marker:red · marker:green · eraser · fine [bullet] chisel · wipe · undo · redo",
      "month:-1 · month:1 · today · pen · | · September",
      "[classic] station graphite · seconds · ring24 · zone-back · zone-ahead · | · 10:08:42",
      "tool:profile · [laptop] desktop tablet phone · sound · more · | · Lumen Reader",
    ]);
    // IK — the words bar: a plate per state, the shipping bar over the selected words in its words' row, its cells read by
    // the product's own model; the pens a track, the highlighters and More each their menu
    const wordsPlates = barPlates.filter((p) => p.dataset.state?.startsWith("Words"));
    expect(
      wordsPlates.map((p) => p.querySelector("[data-selection-bar]")?.hasAttribute("data-words")),
    ).toEqual([true, true, true, true, true, true]);
    expect(rowOf(wordsPlates[0], "words")).toEqual([
      "felt ball [fountain] red",
      "word:ink.highlight",
      "|",
      "word:ink.strike",
      "word:ink.underline",
      "word:ink.clear",
      "|",
      "more",
    ]);
    // no pen shared and no highlight: none marked, the stripe hollow
    expect(rowOf(wordsPlates[1], "words")[0]).toBe("felt ball fountain red");
    expect(
      wordsPlates[1]
        ?.querySelector('[data-act="word:ink.highlight"] .vf-bar-paint')
        ?.hasAttribute("data-hollow"),
    ).toBe(true);
    // V5b — the keys ICE's written part declares, in the tips
    const tipOf = (act: string): string | null | undefined =>
      wordsPlates[0]?.querySelector(`[data-act="word:${act}"]`)?.getAttribute("title");
    expect(["ink.highlight", "ink.strike", "ink.underline", "ink.clear"].map(tipOf)).toEqual([
      "Highlight: Yellow",
      "Strike  ⇧⌘X",
      "Underline  ⌘U",
      "Clear",
    ]);
    // the highlighters; the words' More where the host has the clipboard door, and where it has none, so Paste waits; at a bare
    // caret Paste | Select all alone, from More alone, over no wash
    expect(wordsPlates.slice(2).map(menuRows)).toEqual([
      ["yellow", "green", "pink", "blue", "orange", "none"].map((n) => `choice:ink.highlight:${n}`),
      ["words:cut", "words:copy", "words:paste", "words:selectAll"],
      ["words:cut", "words:copy", "words:paste:waits", "words:selectAll"],
      ["words:paste", "words:selectAll"],
    ]);
    expect(rowOf(wordsPlates[5], "words")).toEqual(["more"]);
    expect(wordsPlates[5]?.querySelector(".vf-ds-bar-wash")).toBeNull();
    // HN — the hand: a plate per state, each the shipping fan (and the carried card) placed by the
    // product's own model over fixture cards, and never taking the page's keyboard
    const cardPlates = [...(container?.querySelectorAll<HTMLElement>(".vf-ds-cards-plate") ?? [])];
    expect(cardPlates.map((p) => p.dataset.state)).toEqual([
      "rest",
      "reached",
      "chat",
      "raised",
      "carried",
      "from",
      "from",
      "from",
      "inspect",
      "inspect",
      "inspect",
      "inspect",
      "inspect",
      "inspect",
    ]);
    const cardPlate = (state: string): HTMLElement | undefined =>
      cardPlates.find((p) => p.dataset.state === state);
    expect(cardPlate("rest")?.querySelectorAll(".vf-cards .vf-card")).toHaveLength(11);
    expect(cardPlate("rest")?.querySelector(".vf-card-x")).toBeNull();
    const reached = cardPlate("reached");
    expect(reached?.querySelectorAll(".vf-card-x")).toHaveLength(1);
    // the card reached says its name, then where it came from: it prints neither (CF, 2026-12-16)
    const note = "ask the framer about the big…Canvas · 2m ago";
    expect(reached?.querySelector(".vf-cards-label")?.textContent).toBe(note);
    // …and the same reach while Chat shows (SP-1d; the product's CHAT_REACH): the third card rises only its tip to
    // the panel's foot, never over the composer, where every other view lifts it whole
    const thirdY = (state: string): number =>
      Number.parseFloat(
        cardPlate(state)
          ?.querySelector<HTMLElement>('[data-slot="fx-note"] .vf-cards-lift')
          ?.style.getPropertyValue("--vf-cards-y") ?? "",
      );
    expect(thirdY("rest") - thirdY("reached")).toBeCloseTo(HAND_REACH.lift, 1);
    expect(thirdY("rest") - thirdY("chat")).toBeCloseTo(CHAT_REACH.lift, 1);
    expect(cardPlate("chat")?.querySelectorAll(".vf-card-x")).toHaveLength(1);
    expect(cardPlate("chat")?.querySelector(".vf-cards-label")?.textContent).toBe(note);
    const raisedFan = cardPlate("raised")?.querySelector(".vf-cards");
    expect(raisedFan?.getAttribute("role")).toBe("listbox");
    expect(raisedFan?.querySelector("[data-focus]")?.getAttribute("data-slot")).toBe("fx-agent");
    // …and six cards picked up, each a dialog with a callout a mark, what it is on its right, and no bar (CF,
    // 2026-12-16; §8 "Picking one up")
    const inspected = cardPlates.filter((p) => p.dataset.state === "inspect");
    expect(inspected.map((p) => p.dataset.inspect)).toEqual([
      "fx-note",
      "fx-agent",
      "fx-shell",
      "fx-vela",
      "fx-browser",
      "fx-map",
    ]);
    for (const plate of inspected) {
      const layer = plate.querySelector<HTMLElement>(".vf-cards-held");
      expect(layer?.dataset.phase).toBe("up");
      expect(layer?.getAttribute("role")).toBe("dialog");
      expect([...plate.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
        "Remove",
        "Done",
      ]);
    }
    expect(inspected.map((p) => p.querySelectorAll(".vf-card-inspect-name").length)).toEqual([
      2, 1, 1, 1, 1, 3,
    ]);
    expect(document.activeElement?.closest(".vf-ds-cards-plate")).toBeFalsy();
    const carriedPlate = cardPlate("carried");
    const keptPlace = carriedPlate?.querySelector('[data-slot="fx-text"]');
    expect(keptPlace?.getAttribute("data-phase")).toBe("hidden");
    const carriedCard = carriedPlate?.querySelector(".vf-cards-carried .vf-card");
    expect(carriedCard?.getAttribute("data-card")).toBe("fx-text");
    expect(carriedPlate?.querySelector(".vf-cards-carried-ring")).not.toBeNull();
    const answer = carriedPlate?.querySelector(".vf-cards-carried-label");
    expect(answer?.textContent).toBe("Paste into vibe-field");
    // …where a paste, a copy in Settings and one in History came from, each card reached on its
    // own plate, the product's own provenance above it (LC-21: a paste says its act alone)
    const fromPlates = cardPlates.filter((p) => p.dataset.state === "from");
    expect(fromPlates.map((p) => p.dataset.reach)).toEqual([
      "fx-from-paste",
      "fx-from-settings",
      "fx-from-history",
    ]);
    const over = fromPlates.map((p) => p.querySelector(".vf-cards-label")?.textContent);
    expect(over).toEqual([
      "Can you check the routes tab…⌘V · just now",
      "james-mac-miniCanvas · Settings · just now",
      "/Users/james/vibe-field/pack…History · just now",
    ]);
    // …and the faces on the shipping CardFace: a card of every maker by day and by the Moon, a drag's three waiting
    // ones, a terminal's copy, a message and two objects at once, and what another app, Settings and History deal
    const faceRows = [...(container?.querySelectorAll(".vf-ds-card-faces") ?? [])];
    const stocksOf = (row: Element): string =>
      [...row.querySelectorAll<HTMLElement>(".vf-card")].map((c) => c.dataset.stock).join(" ");
    const everyMaker = "house kraft note holo black night night low-iron ivory cosmic photo";
    expect(faceRows.map(stocksOf)).toEqual([
      everyMaker,
      everyMaker,
      "photo kraft house",
      "house house mat",
      "kraft house house house",
    ]);
    const waitingWords = faceRows[2]?.querySelector('[data-stock="house"]');
    expect(waitingWords?.hasAttribute("data-waiting")).toBe(true);
    expect(waitingWords?.querySelector(".vf-card-wait")?.textContent).toBe("Text from another app");
    expect(faceRows.map((row) => row.classList.contains("dark"))).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    // no card says a name of its own but what its maker's preview is, and no state: an agent's is its title, its project,
    // its model and its effort
    expect(faceRows[0]?.querySelector('[data-stock="holo"] .vf-card-face')?.textContent).toBe(
      "Redraw the hand's cardsvibe-fieldopus 5.5 · high",
    );
    // …and Make a card's paper card wears the stock of the card it makes: the panes' and the bar's plates
    expect(container?.querySelector('.vf-bar .vf-paper-card[data-stock="note"]')).not.toBeNull();
  });

  it("renders the complete single-page inventory — Control room: Godview's stages, the profiles column, the deck, Live now and the spawn bloom", async () => {
    await act(async () => root?.render(<GodviewSection />));
    expect(container?.querySelector("#godview")).not.toBeNull();
    expect(container?.textContent).toContain("Godview stage");
    // GV-D1: every Godview stage wears the head — the shipping view, mounted
    // by the shipping monitor, never a copy — with the registry's five circles
    // and nothing of the instrument bar it replaced.
    const stages = [...(container?.querySelectorAll(".vf-ds-godview-frame > .vf-godview") ?? [])];
    expect(stages.length).toBeGreaterThanOrEqual(5);
    for (const stage of stages) {
      expect(stage.classList.contains("theme-light")).toBe(true);
      expect(
        [
          ...stage.querySelectorAll(
            '.vf-stories-slot .vf-stories [role="group"][aria-label="Monitor view"] button',
          ),
        ].map((button) => button.getAttribute("aria-label")),
      ).toEqual(["SWARM view", "LIST view", "RAIN view", "TIMELINE view", "SPEND view"]);
      expect(stage.querySelector(".vf-godview-header")).toBeNull();
    }
    expect(container?.textContent).toContain(
      "Swarm bodies — every drawn state, on the package's own fixtures",
    );
    // MV-7: spend's specimen, on the shipping view through GodviewPreview and its fixture door
    expect(container?.textContent).toContain("Spend — where the money went");
    expect(container?.querySelector("[data-godview-spend-catalog] .vf-godview")).not.toBeNull();
    // UM-3 (DESIGN.md §8 "Godview's profiles column") — the column's plates: the shipping view on the
    // Agent Profiles fixtures at their own clock, each state a Godview root of its own in the page's theme
    const plates = [...(container?.querySelectorAll<HTMLElement>("[data-profiles-plate]") ?? [])];
    expect(plates.map((plate) => plate.dataset.profilesPlate)).toEqual([
      "one-typical",
      "one-near",
      "one-first",
      "several-typical",
      "several-near",
      "several-first",
      "popover",
      "popover-refreshing",
      "plan-tiers",
      "add",
      "limit",
      "unavailable",
      "no-door",
      "still",
      // DV-5: by machine, a pill per desktop under its cap
      "machines",
      "machines-lens",
      "machines-asleep",
    ]);
    for (const plate of plates) {
      expect(plate.classList.contains("vf-godview")).toBe(true);
      expect(plate.classList.contains("theme-light")).toBe(true);
      expect(plate.querySelector(".vf-profiles-column")).not.toBeNull();
    }
    const columnPlate = (id: string): Element | null | undefined =>
      container?.querySelector(`[data-profiles-plate="${id}"]`);
    const circles = (id: string): Element[] => [
      ...(columnPlate(id)?.querySelectorAll(".vf-profiles-circle") ?? []),
    ];
    const said = (id: string): (string | null)[] =>
      circles(id).map((circle) => circle.getAttribute("aria-label"));
    // UM-6 (UM-D30 R1): the pinned card's head holds ↻ beside ×; while it reads it is busy and the age says so
    const refresh = (id: string) =>
      columnPlate(id)?.querySelector<HTMLButtonElement>(".vf-profiles-pop-refresh");
    expect(refresh("popover")?.getAttribute("aria-busy")).toBe("false");
    expect(refresh("popover-refreshing")?.getAttribute("aria-busy")).toBe("true");
    expect(refresh("popover-refreshing")?.disabled).toBe(true);
    expect(
      columnPlate("popover-refreshing")?.querySelector(".vf-profiles-pop-age")?.textContent,
    ).toBe("Reading usage…");
    // one profile: This Mac, a plain button; its tightest plan ahead of pace, then its week at 92%
    expect(said("one-typical")).toEqual(["This Mac, tightest 64%"]);
    expect(circles("one-typical")[0]?.hasAttribute("aria-pressed")).toBe(false);
    expect(said("one-near")).toEqual(["This Mac, tightest 92%"]);
    expect(columnPlate("one-near")?.querySelector('[data-part="hot-dot"]')).not.toBeNull();
    // a first read breathes, and says no tightest yet
    expect(said("one-first")).toEqual(["This Mac"]);
    expect(columnPlate("one-first")?.querySelector(".vf-bands-breath")).not.toBeNull();
    // several profiles: each circle the lens, none chosen
    expect(said("several-typical")).toEqual([
      "This Mac, tightest 64%, click to show only its sessions",
      "Work, tightest 91%, click to show only its sessions",
      "Client demo, no meters, click to show only its sessions",
    ]);
    expect(circles("several-typical").map((c) => c.getAttribute("aria-pressed"))).toEqual([
      "false",
      "false",
      "false",
    ]);
    expect(said("several-near")[0]).toBe("This Mac, tightest 92%, click to show only its sessions");
    expect(
      columnPlate("several-first")?.querySelectorAll(".vf-bands-breath").length,
    ).toBeGreaterThan(0);
    // the popover, pinned by a click on the lens: This Mac's sessions only, its plans in rows
    const pinned = columnPlate("popover")?.querySelector('.vf-profiles-item[data-pinned=""]');
    expect(pinned?.getAttribute("data-profile")).toBe("native");
    // UM-R-F (c3): the pinned card's circle wears the quiet tell
    expect(pinned?.querySelector(".vf-profiles-circle")?.hasAttribute("data-pinned")).toBe(true);
    expect(pinned?.querySelector(".vf-profiles-circle")?.getAttribute("aria-pressed")).toBe("true");
    const pop = pinned?.querySelector('.vf-profiles-pop[role="dialog"]');
    expect(pop?.getAttribute("aria-label")).toBe("This Mac");
    expect(pop?.querySelector(".vf-profiles-pop-tag")?.textContent).toBe("default");
    expect(pop?.querySelector(".vf-profiles-pop-age")?.textContent).toBe("Read 40 minutes ago");
    expect(
      [...(pop?.querySelectorAll<HTMLElement>(".vf-profiles-pop-row") ?? [])].map(
        (row) => row.dataset.kind,
      ),
    ).toEqual(["reading", "reading", "needs-you"]);
    expect(pop?.querySelector(".vf-profiles-pop-row-act")?.textContent).toBe("Sign in");
    expect(pop?.querySelector(".vf-profiles-pop-none")?.textContent).toMatch(/ shows no meter$/u);
    expect(pop?.querySelector(".vf-profiles-pop-lens")?.textContent).toBe(
      "Showing only This Mac's sessions · click it again for all",
    );
    // DESIGN.md §8 "A plan's tier": Studio's made-up tiers on the shipping popover,
    // through the fixture data alone: three badges as given, one empty capsule beside a badge
    const tiers = columnPlate("plan-tiers")?.querySelector('.vf-profiles-pop[role="dialog"]');
    expect(
      [...(tiers?.querySelectorAll(".vf-plan-tier:not([data-unread])") ?? [])]
        .map((badge) => badge.textContent)
        .sort(),
    ).toEqual(["200", "20x", "Business"]);
    expect(tiers?.querySelectorAll(".vf-plan-tier[data-unread]")).toHaveLength(1);
    // the add's card, and the limit moment in the card's place (AO-6b, UM-D23): the shipping card
    // over the shipping rule's fixture, beside the add
    expect(
      columnPlate("add")?.querySelector('.vf-profiles-addcard[role="tooltip"] b')?.textContent,
    ).toBe("Add a profile…");
    const limit = columnPlate("limit")?.querySelector(
      ".vf-profiles-add-item > .vf-profiles-moment > .vf-profiles-limit",
    );
    expect(limit?.querySelector(".vf-profiles-limit-use")?.textContent).toBe("92% · 7 days");
    expect(limit?.querySelector(".vf-profiles-limit-title")?.textContent).toBe(
      "Another subscription?",
    );
    expect([...(limit?.querySelectorAll("button") ?? [])].map((b) => b.textContent)).toEqual([
      "Add a profile…",
      "Not now",
    ]);
    // usage that cannot be read, and no profiles door: every circle dashed (ruling 10, §8 "Honest states"),
    // and said so — in the Bands circle's own words (the review)
    expect(circles("unavailable")).toHaveLength(3);
    for (const circle of [...circles("unavailable"), ...circles("no-door")]) {
      expect(circle.querySelector('circle[data-part="empty"]')).not.toBeNull();
    }
    expect(said("unavailable")).toEqual([
      "This Mac: usage unavailable, click to show only its sessions",
      "Work: usage unavailable, click to show only its sessions",
      "Client demo, no meters, click to show only its sessions",
    ]);
    expect(said("no-door")).toEqual(["This Mac, no meters"]);
    // the first read held still: Godview's animations off, as under Reduce Motion (M6)
    expect(columnPlate("still")?.getAttribute("data-godview-animations")).toBe("off");
    expect(columnPlate("still")?.querySelector(".vf-bands-breath")).not.toBeNull();
    // every stage wears the column; the profile filter's is the lens on Work, reading the profile
    // tabs' fixture door's usage
    const lens = container?.querySelector("[data-godview-profiles-catalog] .vf-profiles-column");
    expect(lens?.querySelectorAll(".vf-profiles-circle")).toHaveLength(4);
    expect(
      lens?.querySelector('.vf-profiles-circle[aria-pressed="true"]')?.getAttribute("aria-label"),
    ).toBe("Work, tightest 91%, showing only its sessions");
    // Round 3 (GV-D7, GV-D12): the Lip's specimen is the shipping stage — its groove
    // in its pill, its well — holding panes that wear the shipping frame.
    expect(container?.textContent).toContain("Deck — the Lip: the groove and the well");
    const lip = container?.querySelector("[data-godview-lip-catalog] .vf-godview");
    expect(lip?.querySelector('[role="separator"] .vf-godview-deck-groove')).not.toBeNull();
    const well = lip?.querySelector(".vf-godview-deck-well > .vf-godview-terminal-deck-body");
    expect(well?.querySelectorAll(".ghostty-pane").length).toBeGreaterThanOrEqual(2);
    expect(well?.querySelector(".ghostty-pane.is-active .vf-pane-frame")).not.toBeNull();
    // …the Lip's first button, live on the page (GV-D7), beside the separator
    const minimize = lip?.querySelector('button[aria-label="Minimize the terminals"]');
    expect(minimize?.closest('[role="separator"]')).toBeNull();
    expect(minimize?.closest(".vf-godview-terminal-deck")).not.toBeNull();
    // GV-D6: the terminals away — the monitor alone, the sheet kept, unseen and inert
    expect(container?.textContent).toContain("Deck — away: the monitor alone");
    // GV-D11: maximized — the same stage, its bar the window's title bar: the
    // sheet laid out at the top, a hairline, minimize and restore at its end
    expect(container?.textContent).toContain("Deck — maximized: the bar as the title bar");
    const full = container?.querySelector("[data-godview-maximized-catalog] .vf-godview");
    expect(full?.getAttribute("data-godview-deck")).toBe("maximized");
    expect(full?.getAttribute("data-godview-deck-layout")).toBe("maximized");
    expect(full?.querySelector(".vf-godview-deck-controls > .vf-godview-deck-hair")).not.toBeNull();
    expect(
      full?.querySelector('button[aria-label="Restore the terminals to their place"]'),
    ).not.toBeNull();
    const away = container?.querySelector("[data-godview-away-catalog] .vf-godview");
    expect(away?.getAttribute("data-godview-deck")).toBe("away");
    expect(away?.querySelector(".vf-godview-terminal-deck")?.hasAttribute("inert")).toBe(true);
    expect(away?.querySelector(".vf-godview-monitor-stage")).not.toBeNull();
    // Godview's six Peek plates (History's two are its row's)
    const history = (state: string): Element | null =>
      container?.querySelector(`.vf-ds-history-plate[data-state="${state}"]`) ?? null;
    expect(
      [...(container?.querySelectorAll(".vf-ds-peek-plate") ?? [])].map((plate) =>
        plate.getAttribute("data-state"),
      ),
    ).toEqual([
      "peek-live",
      "peek-unconnected",
      "peek-filtered",
      "peek-suggest",
      "peek-filter-menu",
      "peek-everything-lens",
    ]);
    // P2 — Godview's Live now, the same controller over the monitor's door as a
    // fixture holds it: waiting first, a shell last; SE-D1 — no filter on, so no
    // token, and + Filter at the field's end; this Mac's runs say their profile,
    // the peer's its desktop alone
    const live = history("peek-live");
    const words = (plate: Element | null, selector: string): string[] =>
      [...(plate?.querySelectorAll(selector) ?? [])].map((each) => each.textContent ?? "");
    expect(
      [...(live?.querySelectorAll('.vf-peek-row[data-kind="live"] .vf-peek-dot') ?? [])].map(
        (dot) => dot.getAttribute("data-state"),
      ),
    ).toEqual(["blocked", "blocked", "working", "shell"]);
    expect(words(live, ".vf-peek-row .vf-peek-os")).toEqual(["studio"]);
    expect(words(live, ".vf-peek-row .vf-peek-prof")).toEqual(["Work", "This Mac", "This Mac"]);
    expect(live?.querySelector(".vf-peek-field-token")).toBeNull();
    expect(live?.querySelector('[data-peek-dd="filter"] .vf-peek-filter')).not.toBeNull();
    // SE-D1/SE-D2 — filtered: the desktop's token, then the profile's, in the
    // field and on the button alike, and the fixture door's runs narrowed by both
    const filtered = history("peek-filtered");
    expect(words(filtered, ".vf-peek-field-token-label")).toEqual(["MacBook Pro", "Work"]);
    expect(words(filtered, ".vf-peek-token-part")).toEqual(["MacBook Pro", "Work"]);
    expect(words(filtered, '.vf-peek-row[data-kind="live"] .vf-peek-title')).toEqual([
      "billing-api",
    ]);
    // a typed name offers its filter, first in the list and hot, ⇥ printed
    const suggest = history("peek-suggest");
    const offer = suggest?.querySelector('.vf-peek-row[role="option"]');
    expect(offer?.getAttribute("data-kind")).toBe("offer");
    expect(offer?.getAttribute("aria-selected")).toBe("true");
    expect(offer?.querySelector(".vf-peek-title")?.textContent).toBe("Show only Work's sessions");
    expect(offer?.querySelector(".vf-peek-when")?.textContent).toBe("1 session");
    expect(suggest?.querySelector(".vf-peek-open")?.textContent).toBe("Add the filter⇥");
    // + Filter open: the work column's Projects and Agents (WL-1), then Profiles before Desktops, each count
    // every session's; the agents are the fixture's own catalog rows (AR-L1: the test names no vendor)
    const menu = history("peek-filter-menu");
    expect(menu?.querySelector(".vf-peek-filter")?.getAttribute("aria-expanded")).toBe("true");
    expect(words(menu, ".vf-peek-menu .vf-menu-eye")).toEqual([
      "Projects",
      "Agents",
      "Profiles",
      "Desktops",
    ]);
    const [first, second] = LIVE_FIXTURE_FILTERS.agents;
    expect(words(menu, ".vf-peek-menu .vf-menu-row")).toEqual([
      "Every project4 sessions",
      "vibe-field1 session",
      "billing-apiwaiting",
      "deploywaiting",
      "scratch1 session",
      "Any agent4 sessions",
      `${first?.label}waiting`,
      `${second?.label}waiting`,
      "Shell1 session",
      "Every profile4 sessions",
      "This Mac2 sessions",
      "Workwaiting",
      "All desktops3 agents",
      "MacBook Pro · here2 agents",
      "studio1 agent",
    ]);
    // UM-D28 — Everything under Godview's Work: no profile token, and the foot
    // says it looks through every profile and where Work comes back
    const everythingLens = history("peek-everything-lens");
    expect(everythingLens?.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe(
      "Everything",
    );
    expect(everythingLens?.querySelector(".vf-peek-field-token")).toBeNull();
    expect(everythingLens?.querySelector(".vf-peek-said")?.textContent).toBe(
      "Your latest sessions · every word you type must match · every profile; Work comes back on Live now",
    );
    // TS-4 — this Mac not connected: its runs alone, This Mac alone draws no
    // token, and + Filter's Desktops end on the ghost row
    const unconnected = history("peek-unconnected");
    expect(unconnected?.querySelector(".vf-peek-row .vf-peek-os")).toBeNull();
    expect(unconnected?.querySelector(".vf-peek-field-token")).toBeNull();
    act(() =>
      unconnected
        ?.querySelector<HTMLButtonElement>('[data-peek-dd="filter"] .vf-peek-filter')
        ?.click(),
    );
    expect(unconnected?.querySelector(".vf-peek-menu [data-ghost]")?.textContent).toBe(
      "Your other devicesConnect…",
    );
    // *Item 213 (2), 2026-11-07:* rows 6 and 7 mount their specimens alone now, so the page's own mounting of them —
    // which their old lookups of the two bloom wrappers and their page-wide caption count held — is held here
    // (the independent read's F1).
    expect(container?.querySelector("[data-spawn-bloom-catalog] .vf-monitor-swarm")).not.toBeNull();
    expect(
      container?.querySelector("[data-spawn-bloom-list-catalog] .vf-monitor-list-new"),
    ).not.toBeNull();
    expect(container?.querySelectorAll(".vf-pane-launcher-cap-under")).toHaveLength(4);
  });

  it("renders the complete single-page inventory — History: the room's plates, its offers, and the Peek at rest and open", async () => {
    await act(async () => root?.render(<HistorySection />));
    expect(container?.querySelector("#history")).not.toBeNull();
    // History's search is the frame's Peek (2026-10-08): no History plate
    // draws the room's own search, the empty transcript names ⌘F (K2), and the
    // Peek's plates mount the shipping controller — the button at rest, and
    // the popup drawn open in the plate, never taking the page's focus.
    const history = (state: string): Element | null =>
      container?.querySelector(`.vf-ds-history-plate[data-state="${state}"]`) ?? null;
    expect(container?.querySelector(".vf-ds-history-plate .ah-launcher")).toBeNull();
    // HG-W1: the room plate's room stands its hold while the fixture index answers (its floor once it has shown), then
    // draws its columns
    const measure = await until(
      () => history("room")?.querySelector(".ah-col--measure"),
      "the room plate's transcript column, past the room's hold",
    );
    expect(measure.textContent).toContain("Pick a session, or search with ⌘F.");
    // PJ-4 — History by project's plate (its rows: history-projects-plate.test.tsx)
    expect(history("projects")?.querySelector(".vf-history .ah-frame")).not.toBeNull();
    // HG-2 — History before its past: the shipping card on the glass over the sample room (the layer's rules:
    // history-glass.test.tsx); HR-V3 (HR-D9) — it stands while no session is listed, over a live index
    expect(
      history("before")?.querySelector(
        ".vf-history-glass .vf-history-glass-card .vf-history-consent",
      ),
    ).not.toBeNull();
    expect(
      history("before")?.querySelector(".vf-history-glass .vf-history-sample[inert]"),
    ).not.toBeNull();
    // HN-7 — Resume's plates draw it where it lives now: the palette's History row, after New
    // terminal (the line's create there, the project shown in its tooltip)
    for (const state of ["chosen", "running"]) {
      const rows = [...(history(state)?.querySelectorAll(".vf-command-palette [data-row]") ?? [])];
      expect(rows.map((row) => row.getAttribute("data-row"))).toContain("chosen-session");
      expect(history(state)?.querySelector(".vf-line-create")?.getAttribute("title")).toBe(
        "New terminal in vibe-field  ⌘T",
      );
    }
    // HR-V3 (HR-D23) — earlier sessions, offered once: the shipping offer row at the room's head
    const head = history("offer")?.querySelector(".vf-history .vf-history-offer");
    expect(head?.querySelector(".vf-history-offer-words")?.textContent).toMatch(
      /^.+ has earlier sessions on this Mac\. 240 MB from outside VibeField, last used in August\.$/u,
    );
    expect([...(head?.querySelectorAll("button") ?? [])].map((b) => b.textContent)).toEqual([
      "Bring them in",
      "Not now",
    ]);
    // HR-V3 (HR-D31) — the update row, said once at the room's head with both its acts
    const update = history("update")?.querySelector(
      '.vf-history .vf-history-offer[data-kind="update"]',
    );
    expect(update?.querySelector(".vf-history-offer-words")?.textContent).toBe(
      "History now keeps what you run in VibeField. Sessions from outside VibeField still wait until you bring them in.",
    );
    expect([...(update?.querySelectorAll("button") ?? [])].map((b) => b.textContent)).toEqual([
      "OK",
      "History Settings…",
    ]);
    // History's two Peek plates (Godview's six are its row's)
    expect(
      [...(container?.querySelectorAll(".vf-ds-peek-plate") ?? [])].map((plate) =>
        plate.getAttribute("data-state"),
      ),
    ).toEqual(["peek-closed", "peek-open"]);
    expect(history("peek-closed")?.querySelector(".vf-peek-button kbd")?.textContent).toBe("⌘F");
    expect(history("peek-closed")?.querySelector(".vf-peek-pop")).toBeNull();
    expect(
      history("peek-open")?.querySelector<HTMLInputElement>(".vf-peek-pop .vf-peek-field input")
        ?.value,
    ).toBe("plus");
    expect(document.activeElement?.closest(".vf-peek-pop")).toBeFalsy();
  });

  it("renders the complete single-page inventory — Coverage index", async () => {
    await act(async () => root?.render(<InventorySection />));
    expect(container?.querySelector("#inventory")).not.toBeNull();
    expect(container?.textContent).toContain("The interface, accounted for");
  });

  it("renders the complete single-page inventory — Controls, Status, Live surfaces, Plugins and Devices stand under their ids", async () => {
    for (const [id, section] of [
      ["controls", () => <ControlsSection />],
      ["status", () => <StatusSection />],
      ["live-surfaces", () => <LiveSurfacesSection />],
      ["plugins", () => <PluginsSection />],
      ["devices", () => <DevicesSection />],
    ] as const) {
      await act(async () => root?.render(section()));
      expect(container?.querySelector(`#${id}`), id).not.toBeNull();
    }
  });

  it("stands Settings → History and Settings → Sparks on their shipping views, one fixture reading per state (HR-V4)", async () => {
    await act(async () => root?.render(<SurfacesSection />));
    const stage = (name: string): Element | null =>
      container?.querySelector(`[data-${name}-settings-catalog]`) ?? null;
    const press = async (at: Element | null, label: string): Promise<void> => {
      const hit = Array.from(at?.querySelectorAll("button") ?? []).find(
        (each) => each.textContent?.trim() === label,
      );
      if (hit === undefined) throw new Error(`no button "${label}"`);
      await act(async () => hit.click());
    };
    // Settings → History: This Mac's agents, Agent Profiles, Sparks, On this Mac — each Clear… on its own row
    const history = stage("history");
    expect(Array.from(history?.querySelectorAll("section h3") ?? [], (h) => h.textContent)).toEqual(
      ["This Mac", "Agent Profiles", "Sparks", "On this Mac"],
    );
    expect(history?.querySelector('[data-bulk="sparks"]')?.textContent).toContain(
      "14 sparks' conversations",
    );
    // a kind being cleared: its own Clear… gone, the question it asked standing under it, its pill at Clearing…
    await press(history, "clearing");
    const asked = history?.querySelector(".vf-settings-ask");
    expect(asked?.querySelector(".vf-settings-ask-question")?.textContent).toMatch(
      /^Clear the .+ sessions you ran in VibeField\?$/u,
    );
    expect(asked?.querySelector("[data-running]")?.textContent).toBe("Clearing…");
    // no spark conversation kept: the page's own sentence in the row's place, Sparks settings kept
    await press(history, "no spark conversations");
    const sparksRow = history?.querySelector('[data-bulk="sparks"]');
    expect(sparksRow?.querySelector(".vf-history-settings-row-name")?.textContent).toBe(
      "No spark conversations are kept on this Mac.",
    );
    expect(sparksRow?.querySelector(".vf-history-settings-row-line")).toBeNull();
    await press(history, "one spark");
    expect(
      history?.querySelector('[data-bulk="sparks"] .vf-history-settings-row-name')?.textContent,
    ).toBe("1 spark's conversations");
    // Settings → Sparks: three sparks shown, the rest folded, the ones you deleted on one row
    const sparks = stage("sparks");
    expect(sparks?.querySelector(".vf-sparks-settings-total")?.textContent).toBe(
      "5 sparks · 212 conversations · 671.1 MB",
    );
    expect(sparks?.querySelectorAll(".vf-sparks-settings-row[data-spark]")).toHaveLength(3);
    expect(sparks?.querySelector('[data-row="more"]')?.textContent).toContain("2 more sparks");
    expect(sparks?.querySelector('[data-row="deleted"]')?.textContent).toContain(
      "3 sparks you deleted",
    );
    await press(sparks, "refused");
    expect(sparks?.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't stop 1 spark. Nothing was removed.",
    );
    await press(sparks, "deleted only");
    expect(sparks?.querySelector('[data-row="deleted"]')).not.toBeNull();
    expect(
      Array.from(sparks?.querySelectorAll("button") ?? []).find(
        (each) => each.textContent?.trim() === "Clear spark history…",
      )?.disabled,
    ).toBe(false);
    await press(sparks, "unread");
    expect(sparks?.textContent).toContain("Couldn't read spark history.");
  });

  it("exposes representative component-state controls — Field chrome: the playground's head, and the board its line raises", async () => {
    await act(async () =>
      root?.render(<ChromeSection dark={false} onToggleTheme={() => undefined} />),
    );
    // One Frame FR-3: the playground's head runs on its real controller — its
    // chevron grows the pill into the fields explorer through the one owner.
    const place = container?.querySelector<HTMLElement>(".vf-ds-field-stage [data-head-place]");
    expect(place?.dataset.open).toBe("false");
    await act(async () =>
      place?.querySelector<HTMLButtonElement>('button[aria-label="Fields"]')?.click(),
    );
    expect(place?.dataset.open).toBe("true");
    // A3: the package circle at the head's left grows the Apps sheet over the desk, folding the
    // pill's Fields (one surface). The catalog has no daemon to ask, so the shelf holds neither
    // the islands nor Live (FL-2): the plates above hold them on their fixture adapters.
    const stage = container?.querySelector<HTMLElement>(".vf-ds-field-stage");
    await act(async () => stage?.querySelector<HTMLButtonElement>(".vf-package-button")?.click());
    expect(place?.dataset.open).toBe("false");
    const artifacts = stage?.querySelector('.vf-head-sheet [data-shelf="artifacts"][data-shown]');
    expect(artifacts).not.toBeNull();
    expect(artifacts?.querySelector(".vf-head-hub")?.children).toHaveLength(0);
    // The old Objects sheet is gone (DK-13, R21): the playground's line raises the PEGBOARD behind it — the
    // desk's drawer's stand-in with the shipping filters in its band — and its ⊕ is what turns to ✕; the stage
    // neither recedes nor dims (no sheet, no backdrop).
    expect(container?.querySelector(".vf-widget-tray")).toBeNull();
    const playground = container?.querySelector(".vf-ds-field-stage");
    expect(playground?.querySelector("[data-tray-toggle]")).toBeNull();
    expect(playground?.querySelector(".vf-ds-stage-board .vf-pegboard")).toBeNull();
    await act(async () => playground?.querySelector<HTMLButtonElement>(".vf-line-create")?.click());
    expect(playground?.querySelector('.vf-line-create[aria-expanded="true"]')).not.toBeNull();
    expect(playground?.getAttribute("data-board-open")).toBe("true");
    expect(playground?.querySelector(".vf-ds-stage-board .vf-ds-board-standin")).not.toBeNull();
    expect(
      playground?.querySelector(
        '.vf-ds-stage-board .vf-pegboard-track > button[aria-pressed="true"]',
      )?.textContent,
    ).toBe("All");
    expect(container?.querySelector(".vf-ds-field-stage .vf-head-zoom")).not.toBeNull();
    // the chrome playground's and the view frame's stage (FR-1); the workbench's is Canvas ground's row
    // and the at-work live plate's desk (GP-6e, 2026-12-04)
    expect(container?.querySelectorAll('[data-ground-renderer="unavailable"]')).toHaveLength(3);
  });

  it("exposes representative component-state controls — Control room: the monitor's list, System control, and the swarm's bodies", async () => {
    await act(async () => root?.render(<GodviewSection />));
    expect(container?.querySelector(".vf-godview .vf-monitor-list")).not.toBeNull();
    // System control is the palette's act in a development build of the product
    // (none in production, LP-6); the stage specimen stages the catalog's own
    // button for the shipping panel.
    const control = container?.querySelector<HTMLButtonElement>(
      '.vf-ds-godview-controls button[aria-controls="vf-godview-tweak-panel"]',
    );
    expect(control?.textContent).toBe("System control");
    expect(control?.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("vf-godview-tweak-panel")).toBeNull();
    await act(async () => control?.click());
    expect(control?.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("vf-godview-tweak-panel")?.textContent).toContain(
      "SYSTEM CONTROL",
    );
    await act(async () => control?.click());
    expect(document.getElementById("vf-godview-tweak-panel")).toBeNull();
    // The swarm's bodies (AR-5): the views package's own fixtures on the
    // SHIPPING view, through the view host since MV-5. A happy-dom window has
    // no WebGPU, so the view says so — the same honest line the product draws,
    // and its report, which the slot mirrors on its own element — while every
    // body stays reachable as a button, and the buttons between them name
    // every drawn state the design record has.
    const bodies = container?.querySelector<HTMLElement>("[data-swarm-bodies-catalog]");
    expect(
      bodies?.querySelector("[data-monitor-view-slot]")?.getAttribute("data-monitor-view-renderer"),
    ).toBe("unavailable");
    expect(bodies?.textContent).toContain("WEBGPU UNAVAILABLE");
    const bodyButtons = Array.from(bodies?.querySelectorAll(".vf-monitor-swarm-list button") ?? []);
    expect(bodyButtons).toHaveLength(stateStages(0).length);
    expect(
      new Set(bodyButtons.map((body) => body.getAttribute("data-agent-bubble-visual"))),
    ).toEqual(new Set(["terminal-empty", "terminal-running", "idle", "working", "blocked"]));
  });

  it("exposes representative component-state controls — Panels & overlays: the panels, and the Hub's plate populated", async () => {
    await act(async () => root?.render(<SurfacesSection />));
    expect(container?.querySelector(".vf-artifact-panel")).not.toBeNull();
    expect(container?.querySelector(".vf-command-palette")).not.toBeNull();
    expect(container?.querySelector(".vf-loading-veil")).not.toBeNull();
    expect(container?.querySelector(".vf-settings-dialog")).not.toBeNull();
    expect(container?.textContent).toContain("Publish a proxy or a folder");

    await act(async () => {
      button("populated").click();
      await Promise.resolve();
      await Promise.resolve();
    });
    // AP-3: a catalog with serves is the same one row (its serves are icons on the islands), its
    // count in the header
    expect(container?.querySelector(".vf-artifact-header span")?.textContent).toMatch(/ shared$/u);
    expect(container?.textContent).not.toContain("VibeField docs");
    // HN-8: the Hub's plate gives it the Apps shelf's width, on Live's own island (A3), a container
    // the island's form answers — the panel, its one row with Publish…
    const shelf = container?.querySelector(".vf-ds-shelf-stage");
    expect(shelf?.firstElementChild?.matches('.vf-shelf-island[data-island="live"]')).toBe(true);
    expect(shelf?.firstElementChild?.firstElementChild?.className).toBe("vf-artifact-panel");
    expect(shelf?.querySelector(".vf-artifact-empty-row button")?.textContent).toBe("Publish…");
  });

  it("exposes representative component-state controls — Onboarding: fourteen frames, each on the shipping glass over the field's still", async () => {
    await act(async () =>
      root?.render(<OnboardingSection dark={false} onToggleTheme={() => undefined} />),
    );
    // AO-1 (2026-10-27): pane 3 retired, and Ready and the second user's
    // finishing folded into Setting up — the end of every path — whose own
    // refusals (the answers not saved, the desk that could not open) are frames.
    // AO-3 adds the agent chapter's History pane, AO-5 its Agents and Profiles.
    // TS-6 (TS-D13): the sync question's pane left setup for the first new field.
    // VS (2026-12-19): Storage, right after You.
    expect(container?.querySelectorAll("[data-onboarding-preview]")).toHaveLength(14);
    for (const state of [
      "welcome",
      "field",
      "storage",
      "agents",
      "profiles",
      "history",
      "connect",
      "setting-up",
      "deriving",
      "welcome-back",
      "setting-up-second-user",
      "setting-up-write-failed",
      "setting-up-desk-failed",
      "users",
    ]) {
      expect(container?.querySelector(`[data-onboarding-preview="${state}"]`)).not.toBeNull();
    }
    expect(container?.querySelectorAll(".vf-wizard-shell")).toHaveLength(14);
    // FG-6: every frame stands the shipping glass on the shipping field, over the field's still as
    // a window that can't run the field stands it — no canvas, and the browser's glass over it.
    expect(
      container?.querySelectorAll('.vf-ds-onboarding-production > .vf-field[data-field="still"]'),
    ).toHaveLength(14);
    expect(container?.querySelectorAll('.vf-wizard-shell[data-ground="field"]')).toHaveLength(14);
    expect(container?.querySelector(".vf-ds-onboarding-production .vf-field-canvas")).toBeNull();
    expect(container?.querySelector(".vf-ds-onboarding-production [data-glass]")).toBeNull();
  });

  it("exposes representative component-state controls — Canvas ground: the workbench and its tweaks", async () => {
    await act(async () =>
      root?.render(
        <CanvasGroundSection
          dark={false}
          appearance={defaultProductAppearance()}
          onAppearanceChange={() => undefined}
        />,
      ),
    );
    expect(container?.querySelector("[data-ground-workbench]")).not.toBeNull();
    expect(container?.querySelector("[data-visual-tweak-controls]")).not.toBeNull();
    // the workbench's stage; the chrome playground's and the view frame's are Field chrome's row
    expect(container?.querySelectorAll('[data-ground-renderer="unavailable"]')).toHaveLength(1);
  });
});

// The same describe's name, on purpose: each row keeps its full name ("design system page > …"), so its CI times
// read on across this change (item 213 (2)'s per-row watch).
describe("design system page", { timeout: PAGE_BUDGET_MS }, () => {
  it("keeps every onboarding state lab interactive", async () => {
    await act(async () =>
      root?.render(<OnboardingPreview dark={false} onToggleTheme={() => undefined} />),
    );
    const frame = (state: string): HTMLElement => {
      const match = container?.querySelector<HTMLElement>(`[data-onboarding-preview="${state}"]`);
      if (match === null || match === undefined) {
        throw new Error(`Onboarding preview not found: ${state}`);
      }
      return match;
    };
    const choose = async (state: string, label: string): Promise<void> => {
      const match = Array.from(frame(state).querySelectorAll("button")).find(
        (candidate) => candidate.textContent?.trim() === label,
      );
      if (match === undefined) throw new Error(`Onboarding state control not found: ${label}`);
      await act(async () => match.click());
    };

    await choose("field", "error");
    expect(frame("field").textContent).toContain("The profile service refused this write.");

    // VS — the Storage step's every face, the shipping view over its fixture drives and export
    expect(frame("storage").textContent).toContain("This Mac · 212 GB free");
    await choose("storage", "choosing");
    expect(frame("storage").textContent).toContain("Can't hold a vault");
    await choose("storage", "another drive");
    expect(frame("storage").textContent).toContain("Keep it connected while VibeField is open.");
    await choose("storage", "little room");
    expect(frame("storage").textContent).toContain("Pick one with more room.");
    await choose("storage", "import");
    expect(frame("storage").textContent).toContain("1,388 conversations");
    await choose("storage", "too little room");
    expect(frame("storage").textContent).toContain("Takes 84 GB of 6.2 GB free");
    await choose("storage", "importing");
    expect(frame("storage").textContent).toContain("52.9 of 84 GB");
    await choose("storage", "moving");
    expect(frame("storage").textContent).toContain("Moving your vault to Studio SSD…");
    await choose("storage", "failed");
    expect(frame("storage").textContent).toContain("Couldn't move your vault.");
    await choose("storage", "not started again");
    expect(frame("storage").textContent).toContain("VibeField's services didn't start again.");
    expect(
      Array.from(frame("storage").querySelectorAll("button")).some(
        (b) => b.textContent === "Try again",
      ),
    ).toBe(true);
    expect(frame("storage").querySelector(".vf-storage-choice")).toBeNull();
    await choose("storage", "no doors");
    expect(frame("storage").querySelector(".vf-storage-choice")).toBeNull();
    // VS — History after an import, in its three cases (a new Mac's step passes by itself)
    await choose("history", "after migration assistant");
    expect(frame("history").textContent).toContain("Your history came with you.");
    expect(frame("history").textContent).toContain("312 already in your vault");
    await choose("history", "own history");
    expect(frame("history").textContent).toContain("new to your vault");
    await choose("history", "nothing new");
    expect(frame("history").textContent).toContain("This Mac's own are among them already.");
    await choose("history", "found");
    // VS — Profiles after an import: the profile that came, with its tag and its Sign in…
    await choose("profiles", "from your vault");
    expect(frame("profiles").textContent).toContain(
      "Work came with your vault, without its sign-in.",
    );
    expect(frame("profiles").textContent).toContain("From your vault");

    // TS-2 — every face of the Connect pane, through the production derivation:
    // the adapter hands `linkFace` a wire snapshot, so a face the catalog can
    // show is one the shipping surfaces can show (UA-P-0g's rule, kept).
    await choose("connect", "connected");
    expect(frame("connect").textContent).toContain("Connected.");
    expect(frame("connect").textContent).toContain("james@example.com");
    await choose("connect", "approval");
    expect(frame("connect").textContent).toContain("Waiting for approval.");
    expect(frame("connect").textContent).toContain("truffle-vibefield-studio");
    await choose("connect", "signed out");
    expect(frame("connect").textContent).toContain("Sign in to Tailscale again.");
    await choose("connect", "removed");
    expect(frame("connect").textContent).toContain("This Mac was removed from your network.");
    // TS-8b — a network that requires device logs, refusing a capture or a link
    // that stood before, and a Mac Tailnet Lock holds (DESIGN.md §9)
    await choose("connect", "logs required");
    expect(frame("connect").textContent).toContain("Your network requires device logs.");
    expect(frame("connect").textContent).toContain("Send logs on this network");
    await choose("connect", "connected before");
    expect(frame("connect").textContent).toContain("Your network requires device logs.");
    await choose("connect", "connected");
    await choose("connect", "not yet trusted");
    expect(frame("connect").textContent).toContain("Connected, not yet trusted.");
    expect(frame("connect").textContent).toContain("truffle-vibefield-studio");
    await choose("connect", "refused");
    expect(frame("connect").textContent).toContain("That account already has a field here.");
    expect(frame("connect").textContent).toContain('the local user "Work" is already linked');
    await choose("connect", "ask");
    expect(frame("connect").textContent).toContain("Your field, on every device.");
    expect(frame("connect").textContent).toContain("Private connections with Tailscale.");
    await choose("connect", "what it sees");
    expect(frame("connect").textContent).toContain("Only you can reach this Mac.");
    await choose("connect", "devices");
    await choose("connect", "Continue with Tailscale");
    expect(frame("connect").textContent).toContain("Opening Tailscale…");

    // AO-1 — Setting up, fed the boot machine's states by hand: one line under the logo
    // (FG-D21 B), with nothing under it while the desk opens (item 281: the steps' words go to
    // the log), then the welcome on that line.
    const standing = (state: string): Element | null =>
      frame(state).querySelector('.vf-wizard-status-words:not([data-state="out"])');
    const said = (state: string): [string, string] => [
      standing(state)?.querySelector(".vf-wizard-status-line")?.textContent ?? "",
      standing(state)?.querySelector(".vf-wizard-status-sub")?.textContent ?? "",
    ];
    expect(said("setting-up")).toEqual(["Opening your field…", ""]);
    await choose("setting-up", "ready");
    expect(said("setting-up")).toEqual([
      "Welcome to your field, James.",
      "Open Settings from your face in the bottom-left corner, or press ⌘,.",
    ]);
    expect(standing("setting-up")?.getAttribute("data-ink")).toBe("true");
    // the answers being written: the desk's line, nothing under it yet
    await choose("setting-up", "saving");
    expect(said("setting-up")).toEqual(["Opening your field…", ""]);
    // AO-4b — History's line once the desk is ready, in the room's words with its count under it,
    // and Start now once the first pass has run 8s past the desk
    await choose("setting-up", "finding");
    expect(said("setting-up")).toEqual(["Discovering conversations…", "1,215 files checked"]);
    expect(frame("setting-up").textContent).not.toContain("Start now");
    await choose("setting-up", "slow");
    expect(said("setting-up")).toEqual(["Discovering conversations…", "1,215 files checked"]);
    expect(frame("setting-up").textContent).toContain("Start now");
    expect(frame("setting-up").textContent).toContain(
      "Your history is still loading. You can start now and follow its progress in History.",
    );
    await choose("setting-up", "ready");
    expect(said("setting-up")[0]).toBe("Welcome to your field, James.");
    expect(frame("setting-up").textContent).not.toContain("Start now");

    // AO-3 — the History pane: its rows with every tick on (HR-D22: a tick, never a switch), then a no.
    expect(
      frame("history").querySelectorAll('[role="checkbox"][aria-checked="true"]'),
    ).toHaveLength(3);
    expect(frame("history").querySelector('[role="switch"]')).toBeNull();
    expect(frame("history").textContent).toContain("Bring in history");
    expect(frame("history").textContent).toContain(
      "What you run in VibeField is kept in History either way.",
    );
    await choose("history", "none ticked");
    expect(frame("history").textContent).toContain("Continue");
    expect(frame("history").textContent).not.toContain("Continue without history");
    await choose("history", "looking");
    expect(frame("history").textContent).toContain("Looking for past sessions…");

    // AO-5 — the Agents pane: ready rows and a supported one missing, the
    // preview agents behind More agents, then a Mac with none.
    expect(frame("agents").textContent).toContain("Your agents are ready.");
    expect(frame("agents").querySelectorAll('.vf-agents-pane-row[data-state="ready"]').length).toBe(
      2,
    );
    expect(frame("agents").textContent).toContain("Not on this Mac");
    expect(
      frame("agents").querySelector(".vf-agents-pane-more")?.getAttribute("aria-expanded"),
    ).toBe("false");
    await choose("agents", "more");
    expect(
      frame("agents").querySelector(".vf-agents-pane-more")?.getAttribute("aria-expanded"),
    ).toBe("true");
    await choose("agents", "first");
    expect(frame("agents").textContent).toContain("Add your first agent.");
    expect(frame("agents").textContent).toContain("Add agents anytime in Settings → Agents.");
    await choose("agents", "unavailable");
    expect(frame("agents").textContent).toContain("Your agents.");
    expect(frame("agents").textContent).toContain("Try again");

    // AO-5 — the Profiles pane: This Mac's own sign-ins and the offer, then Add
    // a profile… grown in place, a step at a time.
    expect(frame("profiles").textContent).toContain("Your accounts, side by side.");
    expect(frame("profiles").querySelector(".vf-profiles-pane-add")).not.toBeNull();
    await choose("profiles", "second person");
    expect(frame("profiles").textContent).toContain(
      "These sign-ins belong to this Mac, so everyone using VibeField here shares them.",
    );
    await choose("profiles", "name");
    expect(frame("profiles").querySelector("#vf-profiles-pane-name")).not.toBeNull();
    await choose("profiles", "signing in");
    expect(frame("profiles").querySelector(".vf-profiles-signin")).not.toBeNull();
    expect(frame("profiles").textContent).toContain("Finish or cancel the sign-in first.");
    await choose("profiles", "ready");
    expect(frame("profiles").textContent).toContain(
      "Work is ready, with its own settings, skills, and servers.",
    );
  });

  it("mounts the spawn bloom on the shipping monitor with its fixture door, and a create lands as a new terminal (SB-3)", async () => {
    // GodviewSection mounts these two specimens in catalog wrappers of its own (:165, :174); here each is mounted
    // alone, the swarm in this row's container and the list in a second one beside it.
    await act(async () => root?.render(<SpawnBloomPreview view="swarm" />));
    const bloom = container;
    if (!bloom) throw new Error("This row's container is not mounted");
    // The SHIPPING swarm view: happy-dom has no WebGPU, so it draws its honest
    // line and its keyboard list — the fixture's three agents; the profiles
    // its managed profiles call for are chosen in search's Live now (GV-D3,
    // P2), so the bar draws no tabs.
    expect(bloom.querySelector(".vf-monitor-swarm")?.textContent).toContain("WEBGPU UNAVAILABLE");
    expect(
      bloom.querySelector("[data-monitor-view-slot]")?.getAttribute("data-monitor-view-renderer"),
    ).toBe("unavailable");
    expect(
      bloom.querySelectorAll(".vf-monitor-swarm-list li button:not([data-swarm-new-terminal])"),
    ).toHaveLength(3);
    expect(bloom.querySelector("[data-profile-tab]")).toBeNull();

    // The hidden list's keys door is there, beside the bodies.
    expect(bloom.querySelector("[data-swarm-new-terminal]")).not.toBeNull();

    // The list view: its ＋ opens the same tree as a two-step menu (SB-D11), in
    // the bloom's order (the feed's) with the keys landing on the default;
    // choosing Work asks the fixture door, which answers `mounted` under it,
    // and the catalog keeps the birth as a deck would — a new terminal row.
    const list = document.createElement("div");
    document.body.appendChild(list);
    const listRoot = createRoot(list);
    onTestFinished(() => {
      try {
        act(() => listRoot.unmount());
      } finally {
        list.remove();
      }
    }, PAGE_BUDGET_MS);
    await act(async () => listRoot.render(<SpawnBloomPreview view="list" />));
    const before = list.querySelectorAll(".vf-monitor-list-row").length;
    await act(async () => list.querySelector<HTMLButtonElement>(".vf-monitor-list-new")?.click());
    const menu = list.querySelector('[role="menu"][aria-label="New terminal"]');
    expect(
      Array.from(menu?.querySelectorAll('[data-bloom-bud-kind="profile"]') ?? []).map((item) =>
        item.getAttribute("data-bloom-bud-id"),
      ),
    ).toEqual(["native", "work", "demo"]);
    expect(document.activeElement?.getAttribute("data-bloom-bud-id")).toBe("work");
    await act(async () => menu?.querySelector<HTMLElement>('[data-bloom-bud-id="work"]')?.click());
    expect(list.querySelectorAll(".vf-monitor-list-row")).toHaveLength(before + 1);
    expect(list.querySelector(".vf-monitor-ack")?.textContent).toBe(
      "terminal opened under Work in the active pane",
    );
  });

  it("shows the launcher of a pane born under a profile — New · Under Work, and an agent with no sign-in (SB-3)", async () => {
    await act(async () => root?.render(<PaneLauncherPreview />));
    const captions = Array.from(container?.querySelectorAll(".vf-pane-launcher-cap-under") ?? []);
    // two specimens, each in the light and the dark deck
    expect(captions).toHaveLength(4);
    for (const caption of captions) expect(caption.textContent).toContain("Under Work");
    expect(
      captions[0]?.parentElement?.parentElement?.querySelector('[data-profile-glyph="briefcase"]'),
    ).not.toBeNull();
    expect(
      container?.querySelector('.vf-pane-launcher-agent.is-off[title$="· no sign-in"]'),
    ).not.toBeNull();
    expect(container?.textContent).toContain("can’t launch: no sign-in");
  });

  it("keeps the swarm's state matrix live and inspectable", async () => {
    await act(async () => root?.render(<SwarmBodiesPreview />));
    const catalog = container?.querySelector<HTMLElement>("[data-swarm-bodies-catalog]");
    if (!catalog) throw new Error("Swarm bodies catalog not found");

    expect(catalog.getAttribute("data-swarm-bodies-theme")).toBe("light");
    expect(catalog.classList.contains("theme-light")).toBe(true);
    await act(async () => button("DARK THEME").click());
    expect(catalog.getAttribute("data-swarm-bodies-theme")).toBe("dark");
    expect(catalog.classList.contains("theme-dark")).toBe(true);

    // The motion switch is the host's theme (MV-W4): off, the view holds still
    await act(async () => button("PAUSE MOTION").click());
    expect(catalog.getAttribute("data-godview-animations")).toBe("off");
    expect(button("REPLAY ARRIVALS").disabled).toBe(true);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 32)));
    expect(catalog.querySelector(".vf-monitor-swarm")?.classList.contains("is-still")).toBe(true);

    // Selecting a body is the host's verb (`commands.select`); the catalog's
    // adapter answers it the way a deck would, by making the row current.
    const first = catalog.querySelector<HTMLButtonElement>(".vf-monitor-swarm-list button");
    expect(first?.getAttribute("aria-current")).toBeNull();
    await act(async () => {
      first?.click();
      // the view host hands the view its next input on the next frame
      await new Promise((resolve) => setTimeout(resolve, 32));
    });
    expect(first?.getAttribute("aria-current")).toBe("true");
  });

  it("draws the Progress specimen as the veil draws its face: the bar alone, no words (item 281's veil)", async () => {
    // The Status section alone, as the rows above mount their one preview each (item 213 (2)).
    await act(async () => root?.render(<StatusSection />));
    const face = container?.querySelector<HTMLElement>(".vf-ds-progress-face");
    if (!face) throw new Error("The Progress specimen is not mounted");
    const fill = face.querySelector<HTMLElement>(".vf-ds-progress-track > span");
    expect(fill?.style.width).toBe("62%");
    expect(face.textContent).toBe("");
  });
});

// PU-R — the spawn bloom's specimen wears its profiles' circles: the catalog's usage rows, read as the stage reads
// them (`columnCircles`), give each profile's bud its fuel (`spawnFuelMap`). Pure: no page is rendered.
describe("the spawn bloom's fuel in the catalog (PU-R)", () => {
  const NOW = new Date("2026-11-17T12:00:00.000Z");
  const catalogFuel = () => {
    let rows: readonly AgentAccountUsageEntry[] = [];
    spawnBloomUsage(NOW).subscribeRows?.((next) => {
      rows = next;
    })?.();
    return spawnFuelMap(
      columnCircles(SPAWN_BLOOM_SETS, rows, NOW, { usageUnavailable: false }),
      [48, 42],
    );
  };

  it("D1: This Mac and Work wear their circles at 48 and 42, This Mac's five hours in the orange; Demo is plain", () => {
    const fuel = catalogFuel();
    expect([...fuel.keys()]).toEqual(["native", "work", "demo"]);
    expect(fuel.get("native")?.drawn?.map((drawing) => drawing.size)).toEqual([48, 42]);
    expect(fuel.get("work")?.drawn?.map((drawing) => drawing.size)).toEqual([48, 42]);
    expect(
      fuel.get("native")?.drawn?.[0]?.arcs?.some((arc) => arc.tone === "hot" && arc.percent === 88),
    ).toBe(true);
    expect(fuel.get("demo")).toEqual({ word: "No meters" });
  });

  it("D2 (O5): Work's second agent needs a sign-in: its thread beside the reading, at 46%, and the words name the reading", () => {
    const work = catalogFuel().get("work");
    expect(work?.drawn?.[0]?.arcs?.filter((arc) => arc.dash !== undefined)).toEqual([
      expect.objectContaining({
        r: 19.48,
        width: 1.78,
        dash: [0.01, 4.64],
        tone: "ink",
        percent: 46,
      }),
    ]);
    expect(work?.word).toMatch(/: 61% of 7 days$/);
  });
});
