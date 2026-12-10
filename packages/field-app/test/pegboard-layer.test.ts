/**
 * DK-13 — THE PEGBOARD'S FOOT (field/desk/desk-layer.ts; DESIGN.md §8 "The pegboard"; ICE I21): the field's layer hands
 * the desk a narrow bottom strip: 16 px of fade above a 4 px border. BD (2026-12-05; ICE I64): and the walnut board,
 * edge to edge, its names carved in the product's sans token. ICE's `deskLayer` is watched: what the field asks of it is
 * the row.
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

describe("the field's desk layer (I21, I64)", () => {
  it("keeps the bottom fade and border within 20 px, and asks for the walnut board edge to edge", async () => {
    const { DESK_TRAY, fieldDeskLayer } = await import("../src/field/desk/desk-layer");
    expect(DESK_TRAY).toEqual({ foot: 4, footFade: 16, board: "walnut", bleed: true });
    fieldDeskLayer({ engine: { docs: {} } as unknown as CanvasEngine, theme: "light" });
    expect(asked).toHaveLength(1);
    // no sans token on this DOM's root: ICE cuts the names in its own sans
    expect((asked[0] as { tray?: unknown }).tray).toEqual({
      foot: 4,
      footFade: 16,
      board: "walnut",
      bleed: true,
    });
  });

  it("hands the names the product's sans, read off the root's token", async () => {
    const { deskTray } = await import("../src/field/desk/desk-layer");
    document.documentElement.style.setProperty("--vf-font-sans", "-apple-system, sans-serif");
    try {
      expect(deskTray()).toEqual({
        foot: 4,
        footFade: 16,
        board: "walnut",
        bleed: true,
        nameFont: "-apple-system, sans-serif",
      });
    } finally {
      document.documentElement.style.removeProperty("--vf-font-sans");
    }
  });
});
