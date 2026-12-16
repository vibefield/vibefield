/**
 * DK-13 — THE PEGBOARD'S FOOT (field/desk/desk-layer.ts; DESIGN.md §8 "The pegboard"; ICE I21): the field's layer hands
 * the desk a narrow bottom strip — until BD-D12 (2026-12-16), where nothing is laid over the board's bottom edge: no
 * foot is asked. BD (ICE I64, I66): the teak board (BD-D10), edge to edge, its
 * header a plank (BD-D11), its names carved in the product's sans token. ICE's `deskLayer` is watched: what the field
 * asks of it is the row.
 */
import type { CanvasEngine } from "@vibecook/ice";
import { describe, expect, it, vi } from "vitest";

const asked: unknown[] = [];
vi.mock("@vibecook/ice/desk", async (original) => ({
  ...(await original<typeof import("@vibecook/ice/desk")>()),
  deskLayer: (opts: unknown) => {
    asked.push(opts);
    return () => ({});
  },
}));

describe("the field's desk layer (I21, I64, I66)", () => {
  it("asks for the teak board edge to edge under its plank, and no foot: its bottom edge is bare", async () => {
    const { DESK_TRAY, fieldDeskLayer } = await import("../src/field/desk/desk-layer");
    expect(DESK_TRAY).toEqual({ board: "teak", bleed: true, plank: true });
    fieldDeskLayer({ engine: { docs: {} } as unknown as CanvasEngine, theme: "light" });
    expect(asked).toHaveLength(1);
    // no sans token on this DOM's root: ICE cuts the names in its own sans
    expect((asked[0] as { tray?: unknown }).tray).toEqual({
      board: "teak",
      bleed: true,
      plank: true,
    });
  });

  it("hands the names the product's sans, read off the root's token", async () => {
    const { deskTray } = await import("../src/field/desk/desk-layer");
    document.documentElement.style.setProperty("--vf-font-sans", "-apple-system, sans-serif");
    try {
      expect(deskTray()).toEqual({
        board: "teak",
        bleed: true,
        plank: true,
        nameFont: "-apple-system, sans-serif",
      });
    } finally {
      document.documentElement.style.removeProperty("--vf-font-sans");
    }
  });
});
