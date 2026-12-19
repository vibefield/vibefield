import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  distanceFor,
  lensArea,
  VENN_RADIUS,
  VENN_WIDTH,
  vennHeld,
  vennLayout,
} from "../src/setup/history-venn";

// VS (2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step", History) — the two circles after an import: each
// sized by its conversations, overlapping by what the vault holds already.

const VENN_CSS = readFileSync(join(process.cwd(), "src/setup/history-venn.css"), "utf8");

describe("the two circles", () => {
  it("measures the area two circles share, from apart to one inside the other", () => {
    expect(lensArea(62, 20, 100)).toBe(0);
    expect(lensArea(62, 20, 10)).toBeCloseTo(Math.PI * 400);
    const half = lensArea(10, 10, 0) / 2;
    expect(lensArea(10, 10, distanceFor(10, 10, half))).toBeCloseTo(half, 3);
  });

  it("sizes each circle by its conversations, the larger at 62, by area", () => {
    const layout = vennLayout({ vault: 1388, here: 347, held: 0 });
    expect(layout.vault.r).toBe(VENN_RADIUS);
    expect(layout.mac?.r).toBeCloseTo(VENN_RADIUS / 2);
    // this Mac with more than the vault: the Mac's circle is the larger
    const more = vennLayout({ vault: 100, here: 400, held: 0 });
    expect(more.mac?.r).toBe(VENN_RADIUS);
    expect(more.vault.r).toBeCloseTo(VENN_RADIUS / 2);
  });

  it("stands them apart, overlapping by what the vault holds, or one inside the other", () => {
    const apart = vennLayout({ vault: 1388, here: 242, held: 0 });
    expect(apart.case).toBe("apart");
    const gap = (apart.mac?.x ?? 0) - apart.vault.x - apart.vault.r - (apart.mac?.r ?? 0);
    expect(gap).toBeCloseTo(32);
    const overlap = vennLayout({ vault: 1388, here: 365, held: 312 });
    expect(overlap.case).toBe("overlap");
    const d = (overlap.mac?.x ?? 0) - overlap.vault.x;
    const shared = lensArea(overlap.vault.r, overlap.mac?.r ?? 0, d);
    expect(shared).toBeCloseTo((Math.PI * VENN_RADIUS ** 2 * 312) / 1388, 1);
    const inside = vennLayout({ vault: 1388, here: 353, held: 353 });
    expect(inside.case).toBe("inside");
    expect((inside.mac?.x ?? 0) - inside.vault.x).toBeCloseTo(
      inside.vault.r - (inside.mac?.r ?? 0) - 10,
    );
    // nothing ticked on this Mac: the vault alone
    expect(vennLayout({ vault: 1388, here: 0, held: 0 })).toMatchObject({
      case: "alone",
      mac: null,
    });
  });

  it("never draws an overlap larger than the vault's circle, where what it holds runs ahead of its own count", () => {
    // the store's held count read before its total caught up: 300 held of a vault that says 100
    const counts = { vault: 100, here: 400, held: 300 };
    expect(vennHeld(counts)).toBe(100);
    const layout = vennLayout(counts);
    expect(layout.held).toBe(100);
    const d = (layout.mac?.x ?? 0) - layout.vault.x;
    const shared = lensArea(layout.vault.r, layout.mac?.r ?? 0, d);
    expect(shared).toBeLessThanOrEqual(Math.PI * layout.vault.r ** 2 + 0.01);
    expect(shared).toBeCloseTo(Math.PI * layout.vault.r ** 2, 0);
  });

  it("never draws an overlap larger than this Mac's circle, where what the vault holds runs ahead of this Mac's count", () => {
    const counts = { vault: 1388, here: 50, held: 80 };
    expect(vennHeld(counts)).toBe(50);
    const layout = vennLayout(counts);
    expect(layout).toMatchObject({ case: "inside", held: 50 });
    // this Mac's circle stands wholly inside the vault's
    const d = (layout.mac?.x ?? 0) - layout.vault.x;
    expect(d + (layout.mac?.r ?? 0)).toBeLessThanOrEqual(layout.vault.r);
  });

  it("keeps both labels inside the picture, moving the pair left for a wide right label", () => {
    for (const counts of [
      { vault: 1388, here: 365, held: 312 },
      { vault: 1388, here: 1388, held: 0 },
      { vault: 50, here: 5000, held: 10 },
    ]) {
      const layout = vennLayout(counts);
      expect(layout.vaultLabelEnd).toBeGreaterThanOrEqual(110);
      expect(layout.macLabelStart + 168).toBeLessThanOrEqual(VENN_WIDTH + 0.001);
    }
  });

  it("arrives once on the island curve, and stands under reduced motion", () => {
    expect(VENN_CSS).not.toMatch(/infinite|alternate/u);
    expect(VENN_CSS).toContain(
      "animation: vf-history-venn-arrive 600ms var(--vf-ease-island) 120ms both;",
    );
    const reduced = VENN_CSS.slice(VENN_CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toContain("animation: none;");
    expect(VENN_CSS).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/iu);
  });
});
