import type { DeskGlassBox } from "./desk-glass-model";

// WHAT THE PAGE STANDS OVER THE CANVAS (LG-2b's ruling of 2026-12-06; DESIGN.md §5 "The glass in the desk's frame",
// "What lies under a piece"). The glass is drawn in the desk's canvas, so anything a page layer draws over the canvas
// would stand ON a piece's glass. No layer wears a clip for it (a clip on a full-size layer is a mask worked every
// frame); instead each layer that places things over the canvas reports the boxes of what it placed, when it places
// them, and the carrier sends a piece with something under it to its lens. One registry a window, beside the carrier:
// a reporter (any object: the layer that places) says its boxes, in the canvas's CSS px, replacing what it said before;
// boxes unchanged are no news; a reporter that places nothing says so once (`clear`). Its listeners are told of each
// change, and `revision` turns with each, so a reader can tell whether it has seen the latest.

export interface DeskGlassItems {
  /** What `reporter` placed over the canvas now: its boxes (CSS px of the desk's canvas), in place of what it said
   * before. The same boxes again are no change. */
  report(reporter: object, boxes: readonly DeskGlassBox[]): void;
  /** `reporter` places nothing now (hidden, gone). */
  clear(reporter: object): void;
  /** Every box reported now. */
  boxes(): readonly DeskGlassBox[];
  /** Turns with each change. */
  revision(): number;
  /** Told of each change. Returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
}

/** Two lists of boxes alike, number for number. */
function same(a: readonly DeskGlassBox[], b: readonly DeskGlassBox[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = b[i];
    if (p === undefined || q === undefined) return false;
    if (p.x !== q.x || p.y !== q.y || p.width !== q.width || p.height !== q.height) return false;
  }
  return true;
}

export function createDeskGlassItems(): DeskGlassItems {
  const byReporter = new Map<object, readonly DeskGlassBox[]>();
  const listeners = new Set<() => void>();
  let all: readonly DeskGlassBox[] | null = [];
  let revision = 0;

  const changed = (): void => {
    revision += 1;
    all = null;
    for (const fn of [...listeners]) fn();
  };

  return {
    report(reporter, boxes) {
      const was = byReporter.get(reporter);
      if (was !== undefined ? same(was, boxes) : boxes.length === 0) return;
      if (boxes.length === 0) byReporter.delete(reporter);
      else
        byReporter.set(
          reporter,
          boxes.map(({ x, y, width, height }) => ({ x, y, width, height })),
        );
      changed();
    },
    clear(reporter) {
      if (!byReporter.delete(reporter)) return;
      changed();
    },
    boxes() {
      all ??= [...byReporter.values()].flat();
      return all;
    },
    revision: () => revision,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

/** The window's one registry: what the at-work marks, the peers and the pegboard's chrome place over the canvas. */
export const deskGlassItems: DeskGlassItems = createDeskGlassItems();
