// @vitest-environment happy-dom

// GP-7 (2026-12-03): the theme's row, over the SHIPPING DesignSystemPage with every section stubbed but the two whose
// theme it reads: Godview (its stages and the profiles column's plates) and Onboarding (its frames' theme controls).
// design-system.test.tsx rendered the whole catalog for this row and then re-rendered it dark, and on CI's runner that
// render passed its 120 s hook budget (its PAGE_BUDGET_MS says why). Here the toggle is the page's own, and the stages,
// plates and frames are the shipping sections' over their fixtures; the other sections are bare `<section>`s with the
// ids the page looks up, as design-system-shell.test.tsx stubs them (item 213 (2)).

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DesignSystemPage } from "../src/design-system/DesignSystemPage";
import { TestIntersectionObserver } from "./design-system-stubs";

const { stub } = await vi.hoisted(() => import("./design-system-stubs"));
vi.mock(
  "../src/design-system/sections/FoundationsSection",
  stub("FoundationsSection", "foundations"),
);
vi.mock("../src/design-system/sections/GlyphsSection", stub("GlyphsSection", "glyphs"));
vi.mock(
  "../src/design-system/sections/CanvasGroundSection",
  stub("CanvasGroundSection", "canvas-ground"),
);
vi.mock("../src/design-system/sections/ControlsSection", stub("ControlsSection", "controls"));
vi.mock("../src/design-system/sections/StatusSection", stub("StatusSection", "status"));
vi.mock("../src/design-system/sections/ChromeSection", stub("ChromeSection", "chrome"));
vi.mock("../src/design-system/sections/SurfacesSection", stub("SurfacesSection", "surfaces"));
vi.mock(
  "../src/design-system/sections/LiveSurfacesSection",
  stub("LiveSurfacesSection", "live-surfaces"),
);
vi.mock("../src/design-system/sections/HistorySection", stub("HistorySection", "history"));
vi.mock("../src/design-system/sections/PluginsSection", stub("PluginsSection", "plugins"));
vi.mock("../src/design-system/sections/DevicesSection", stub("DevicesSection", "devices"));
vi.mock("../src/design-system/sections/InventorySection", stub("InventorySection", "inventory"));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

// The page's budget (design-system.test.tsx's PAGE_BUDGET_MS), kept as design-system-shell.test.tsx keeps it: a
// ceiling, never an assertion.
const PAGE_BUDGET_MS = 120_000;

beforeEach(async () => {
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  document.documentElement.removeAttribute("data-theme");
  globalThis.IntersectionObserver = TestIntersectionObserver;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root?.render(<DesignSystemPage />));
}, PAGE_BUDGET_MS);

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
}, PAGE_BUDGET_MS);

describe("design system page", { timeout: PAGE_BUDGET_MS }, () => {
  it("exposes theme: the page follows its toggle dark, and the stages and plates with it", async () => {
    const themeToggle = container?.querySelector<HTMLButtonElement>(".vf-ds-theme-toggle");
    expect(themeToggle?.getAttribute("aria-label")).toBe("Switch to dark mode");
    await act(async () => themeToggle?.click());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("vf-dark")).toBe("true");
    // One theme control per onboarding frame: eleven since AO-1 (2026-10-27),
    // when Ready and the second user's finishing folded into Setting up; twelve
    // since AO-3, the agent chapter's History pane; fourteen since AO-5's Agents
    // and Profiles; thirteen since TS-6 retired the posture pane (TS-D13); fourteen since the Storage step (VS,
    // 2026-12-19).
    expect(
      container?.querySelectorAll(
        '[data-onboarding-preview] button[aria-label="Switch to light mode"]',
      ),
    ).toHaveLength(14);
    // GV-D1: the head in the other theme too — the page is dark, so the frame's
    // tokens the head is drawn in are the night's (`.dark .vf-stories`), and
    // every stage that follows the page is Godview's dark.
    const darkStages = [
      ...(container?.querySelectorAll(".vf-ds-godview-frame > .vf-godview.theme-dark") ?? []),
    ];
    expect(darkStages.length).toBeGreaterThanOrEqual(5);
    for (const stage of darkStages) {
      expect(stage.closest(".dark")).toBe(document.documentElement);
      expect(stage.querySelectorAll(".vf-stories .vf-story").length).toBe(5);
    }
    // UM-3: the profiles column's plates follow the page into Godview's dark, every one (DV-5's three by machine too)
    const darkPlates = [...(container?.querySelectorAll("[data-profiles-plate]") ?? [])];
    expect(darkPlates).toHaveLength(17);
    for (const plate of darkPlates) expect(plate.classList.contains("theme-dark")).toBe(true);
  });
});
