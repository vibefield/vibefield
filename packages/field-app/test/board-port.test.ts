/**
 * The board's port (track BD, BD-3, 2026-12-05; DESIGN.md §8 "The pegboard"): the three doors the redrawn board's
 * chrome asks of ICE beyond its 0.24.0 tray door, and the adapters over them — today's (a non-empty set by `only`, no
 * hold, no clear rects, no hovered specimen), the release's (ICE I64: the set held, an empty one too, the host's clear
 * rects, the hovered specimen) and the fixture's.
 */
import type { DeskTrayDoor } from "@vibecook/ice/desk";
import { afterEach, describe, expect, it } from "vitest";
import {
  boardPort,
  fixturePort,
  type HoldingTrayDoor,
  releasePort,
  setBoardPortForTest,
  todayPort,
} from "../src/field/desk/pegboard/board-port";

afterEach(() => setBoardPortForTest(null));

/** A tray door that keeps what `only` was asked, as 0.24.0's takes it. */
function onlyDoor(): { door: DeskTrayDoor; asked: unknown[][] } {
  const asked: unknown[][] = [];
  const door = { only: (...args: unknown[]) => asked.push(args) } as unknown as DeskTrayDoor;
  return { door, asked };
}

describe("today's port, over ICE 0.24.0", () => {
  it("lays a non-empty set by `only`, and every object again for an empty one or none — it holds no empty set", () => {
    const { door, asked } = onlyDoor();
    const port = todayPort(door);
    expect(port.holdsEmpty).toBe(false);
    port.only(["desk.note", "desk.board"]);
    port.only([]);
    port.only(null);
    expect(asked).toEqual([[["desk.note", "desk.board"]], [null], [null]]);
  });

  it("keeps no clear rects and says no specimen under the pointer", () => {
    const { door, asked } = onlyDoor();
    const port = todayPort(door);
    port.clear([{ x0: 0, y0: 0, x1: 10, y1: 10 }]);
    port.clear(null);
    expect(port.hovered()).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe("the release's port, over ICE I64", () => {
  /** I64's doors as the seam writes them, keeping each ask. */
  function holdingDoor(hovered: ReturnType<HoldingTrayDoor["anchor"]>["hovered"]) {
    const asked: unknown[][] = [];
    const door: HoldingTrayDoor = {
      only: (...args) => asked.push(["only", ...args]),
      clear: (rects) => {
        asked.push(["clear", rects]);
      },
      anchor: () => ({ hovered }),
    };
    return { door, asked };
  }

  it("holds a search's set — an empty one too — and lays every object again for none", () => {
    const { door, asked } = holdingDoor(null);
    const port = releasePort(door);
    expect(port.holdsEmpty).toBe(true);
    port.only(["desk.note"]);
    port.only([]);
    port.only(null);
    expect(asked).toEqual([
      ["only", ["desk.note"], { hold: true }],
      ["only", [], { hold: true }],
      ["only", null],
    ]);
  });

  it("hands the board the rects its own words stand on, and reads the specimen under the pointer from the anchor", () => {
    const hovered = { id: "desk.board", rect: { x0: 10, y0: 20, x1: 90, y1: 80 } };
    const { door, asked } = holdingDoor(hovered);
    const port = releasePort(door);
    const rects = [{ x0: 400, y0: 76, x1: 780, y1: 92 }];
    port.clear(rects);
    port.clear(null);
    expect(asked).toEqual([
      ["clear", rects],
      ["clear", null],
    ]);
    expect(port.hovered()).toEqual(hovered);
  });
});

describe("the fixture's port", () => {
  it("keeps every set and every clear it is asked, as asked, and says the hovered specimen it is handed", () => {
    const port = fixturePort();
    expect(port.holdsEmpty).toBe(true);
    port.only(["desk.note"]);
    port.only(null);
    port.clear([{ x0: 1, y0: 2, x1: 3, y1: 4 }]);
    expect(port.held).toEqual([["desk.note"], null]);
    expect(port.cleared).toEqual([[{ x0: 1, y0: 2, x1: 3, y1: 4 }]]);
    expect(port.hovered()).toBeNull();
    port.hover = { id: "desk.note", rect: null };
    expect(port.hovered()).toEqual({ id: "desk.note", rect: null });
  });
});

describe("the mounted desk's port (`boardPort`)", () => {
  it("is none with no desk mounted, whatever adapter stands", () => {
    expect(boardPort()).toBeNull();
    const port = fixturePort();
    setBoardPortForTest(() => port);
    expect(boardPort()).toBeNull();
  });
});
