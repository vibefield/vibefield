import type { DeskTrayDoor } from "@vibecook/ice/desk";
import { boardDoor } from "./board-door";
import type { ScreenRect } from "./pegboard-model";

// THE BOARD'S PORT (track BD, BD-3…BD-5, 2026-12-05; DESIGN.md §8 "The pegboard"): the three doors the redrawn board's
// chrome asks of ICE beyond its 0.24.0 tray door — a search's matches laid as a HELD set that may stand empty, the
// rects on the face where the board's own words stand and no hole is drilled, and the specimen under the pointer — in
// one small shape, so the chrome is written once against the seam ICE's petition I64 adds. Its adapters: TODAY's, over
// 0.24.0 (a non-empty set by `only`; no hold, no clear rects, no hovered specimen); the RELEASE's, over I64's doors;
// and a FIXTURE for tests, which keeps what it is asked. The pegboard reads the mounted desk's port here alone
// (`boardPort`), today's until the pin moves to I64's release, where `portOver` becomes `releasePort`.

/** A specimen under the pointer as the last frame drew it: its type and its object's rect on screen (CSS px). */
export interface HoveredSpecimen {
  readonly id: string;
  readonly rect: ScreenRect | null;
}

export interface BoardPort {
  /** Whether a held set may stand empty (I64): without it an empty search lays every object. */
  readonly holdsEmpty: boolean;
  /** Lay only `types` — a search's matches, in any order — as a held set; null lays every object again. */
  only(types: readonly string[] | null): void;
  /** The rects on the face where no hole is drilled — CSS px from the drawer's top-left, sliding with it — or none. */
  clear(rects: readonly ScreenRect[] | null): void;
  /** The specimen the pointer is over, as the last frame drew it, or null. */
  hovered(): HoveredSpecimen | null;
}

/**
 * TODAY's port, over ICE 0.24.0's tray door: a non-empty set by `only` (I54); an empty one cannot stand (0.24.0 reads an
 * empty list as no set), so it lays every object; no clear rects are kept and no specimen is hovered.
 */
export function todayPort(door: DeskTrayDoor): BoardPort {
  return {
    holdsEmpty: false,
    only(types) {
      door.only(types === null || types.length === 0 ? null : types);
    },
    clear: () => undefined,
    hovered: () => null,
  };
}

/** The doors ICE's release adds to the tray's (petition I64), as the seam writes them. */
export interface HoldingTrayDoor {
  only(types: readonly string[] | null, opts?: { readonly hold?: boolean }): unknown;
  clear(rects: readonly ScreenRect[] | null): void;
  anchor(): { readonly hovered: HoveredSpecimen | null };
}

/** The RELEASE's port, over I64's doors: the set held (so an empty one stands), the host's clear rects, the hovered. */
export function releasePort(door: HoldingTrayDoor): BoardPort {
  return {
    holdsEmpty: true,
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

/** A fixture port that holds what it is asked as I64 does (an empty set too), drawing nothing. */
export function fixturePort(): FixtureBoardPort {
  const port: FixtureBoardPort = {
    holdsEmpty: true,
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

/** The port over a door: today's, until the pin moves to ICE's I64 release. */
let portOver: (door: DeskTrayDoor) => BoardPort = todayPort;

/** The port of the desk mounted now, or null with no desk. */
export function boardPort(): BoardPort | null {
  const door = boardDoor();
  return door === null ? null : portOver(door);
}

/** Test seam: the port over a door (a fixture's); null puts today's back. */
export function setBoardPortForTest(over: ((door: DeskTrayDoor) => BoardPort) | null): void {
  portOver = over ?? todayPort;
}
