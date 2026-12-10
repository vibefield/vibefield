/**
 * The board's port (track BD, BD-3, 2026-12-05; DESIGN.md §8 "The pegboard"): the three doors the redrawn board's
 * chrome asks of ICE beyond the tray door it always had (petition I64: the set held, an empty one too, the host's clear
 * rects, the hovered specimen), the adapter over the desk's own door and the fixture's.
 */
import type { DeskTrayDoor } from "@vibecook/ice/desk";
import { afterEach, describe, expect, it } from "vitest";
import {
  boardPort,
  doorPort,
  fixturePort,
  setBoardPortForTest,
} from "../src/field/desk/pegboard/board-port";

afterEach(() => setBoardPortForTest(null));

describe("the port over the desk's tray door (ICE I64)", () => {
  /** The tray door's three doors the port reads, keeping each ask. */
  function trayDoor(hovered: ReturnType<DeskTrayDoor["anchor"]>["hovered"]) {
    const asked: unknown[][] = [];
    const door = {
      only: (...args: unknown[]) => {
        asked.push(["only", ...args]);
        return null;
      },
      clear: (rects: unknown) => {
        asked.push(["clear", rects]);
        return [];
      },
      anchor: () => ({ hovered }),
    } as unknown as DeskTrayDoor;
    return { door, asked };
  }

  it("holds a search's set — an empty one too — and lays every object again for none", () => {
    const { door, asked } = trayDoor(null);
    const port = doorPort(door);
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
    const { door, asked } = trayDoor(hovered);
    const port = doorPort(door);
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
    port.only(["desk.note"]);
    port.only([]);
    port.only(null);
    port.clear([{ x0: 1, y0: 2, x1: 3, y1: 4 }]);
    expect(port.held).toEqual([["desk.note"], [], null]);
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
