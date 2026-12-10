import type { DeskTrayDoor } from "@vibecook/ice/desk";
import { boardDoor } from "./board-door";
import type { ScreenRect } from "./pegboard-model";

// THE BOARD'S PORT (track BD, BD-3…BD-5, 2026-12-05; DESIGN.md §8 "The pegboard"): the three doors the redrawn board's
// chrome asks of ICE beyond the tray door it always had — a search's matches laid as a HELD set that may stand empty,
// the rects on the face where the board's own words stand and no hole is drilled, and the specimen under the pointer
// (petition I64, ICE 0.25.0) — in one small shape: the mounted desk's tray door behind it in the product (`doorPort`),
// a FIXTURE in tests, which keeps what it is asked. The pegboard reads the mounted desk's port here alone (`boardPort`).

/** A specimen under the pointer as the last frame drew it: its type and its object's rect on screen (CSS px). */
export interface HoveredSpecimen {
  readonly id: string;
  readonly rect: ScreenRect | null;
}

export interface BoardPort {
  /** Lay only `types` — a search's matches, in any order — as a held set, an empty one too; null lays every object. */
  only(types: readonly string[] | null): void;
  /** The rects on the face where no hole is drilled — CSS px from the drawer's top-left, sliding with it — or none. */
  clear(rects: readonly ScreenRect[] | null): void;
  /** The specimen the pointer is over, as the last frame drew it, or null. */
  hovered(): HoveredSpecimen | null;
}

/** The port over a desk's tray door (ICE I64): the set held, so an empty one stands; the host's clear rects; the hovered. */
export function doorPort(door: DeskTrayDoor): BoardPort {
  return {
    only(types) {
      if (types === null) door.only(null);
      else door.only(types, { hold: true });
    },
    clear(rects) {
      door.clear(rects);
    },
    hovered: () => door.anchor().hovered,
  };
}

/** A FIXTURE port: what the chrome asked of it, kept in order, and the hovered specimen a test hands it. */
export interface FixtureBoardPort extends BoardPort {
  /** Each set asked (`only`), as asked; null, every object again. */
  readonly held: (readonly string[] | null)[];
  /** Each clear asked, as asked; null, none. */
  readonly cleared: (readonly ScreenRect[] | null)[];
  /** The specimen under the pointer it says (`hovered()`). */
  hover: HoveredSpecimen | null;
}

/** A fixture port that holds what it is asked as the desk's door does (an empty set too), drawing nothing. */
export function fixturePort(): FixtureBoardPort {
  const port: FixtureBoardPort = {
    held: [],
    cleared: [],
    hover: null,
    only(types) {
      port.held.push(types === null ? null : [...types]);
    },
    clear(rects) {
      port.cleared.push(rects === null ? null : [...rects]);
    },
    hovered: () => port.hover,
  };
  return port;
}

/** The port over a door: the desk's own, or a test's. */
let portOver: (door: DeskTrayDoor) => BoardPort = doorPort;

/** The port of the desk mounted now, or null with no desk. */
export function boardPort(): BoardPort | null {
  const door = boardDoor();
  return door === null ? null : portOver(door);
}

/** Test seam: the port over a door (a fixture's); null puts the desk's own back. */
export function setBoardPortForTest(over: ((door: DeskTrayDoor) => BoardPort) | null): void {
  portOver = over ?? doorPort;
}
