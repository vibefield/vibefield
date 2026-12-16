import type { CanvasEngine, DocSession } from "@vibecook/ice";
import type { BlobStore } from "@vibecook/ice/desk/kit";
import {
  BOARD_TYPE,
  MINIMAT_TYPE,
  NOTE_TYPE,
  PHOTO_TYPE,
  printRect,
} from "@vibecook/ice/desk/objects";

// The first-run board is the first launch's lineup (2026-11-09): ICE's note, the mini mat Inbox, the whiteboard
// and the image (a print until MK-S3, 2026-12-16), in a working column. The calendar and the notebook are retired from
// the product (desk-objects.ts), and the comment pad's door is the selection bar's Comment. Only the bootstrap default
// board is seeded; user-created boards open empty. The image's bytes are stored before its object is placed.
//
// THE EXAMPLE CLOCK is not the product's (the orchestrator's ruling 1 at DK-8: "an example is an example"): a user's
// first board never carries it. It is a DEV/SMOKE SWITCH — laid only where the run asks for the examples: a dev build
// (`pnpm dev`, the dev plugin set stages it) or a smoke that loads the renderer with `?deskSeedExamples=1`
// (`smoke:canvas`, whose CLOCK row needs it) — and, as every seeded type, only while its plugin is on.

/** One seeded object: its type, its CENTRE in world units, its props. */
export interface SeedObject {
  readonly type: string;
  readonly cx: number;
  readonly cy: number;
  readonly props: Readonly<Record<string, unknown>>;
}

/**
 * VIBEFIELD'S OWN KIND: the COMMENT PAD (the Essential pack's, `plugins/essential`), blank. A user's first board no
 * longer carries it (the first launch's lineup, 2026-11-09, amending DK-D14): the selection bar's Comment is its door. It
 * is laid as an example, where the run asks for them (`smoke:canvas`'s pad rows read it). Named by its TYPE, as a host
 * names any plugin's kind (the seed imports no plugin; `essential-pack.test.ts` holds the string to the pack's), and laid
 * only while its kind is registered.
 */
export const SEED_PAD: SeedObject = {
  type: "vibefield.comment-pad",
  cx: 340,
  cy: 330,
  props: {},
};

/**
 * THE EXAMPLE PLUGIN'S CLOCK (DK-6 — the parity witness, `examples/plugins/desk-clock`): a DEV/SMOKE switch, never the
 * product's seed (ruling 1). Laid in the working column beside the whiteboard, WITHOUT its seconds hand: a minute clock
 * wakes the resting desk once a minute by its registered wake (a seconds clock, once a second), so a board still sleeps.
 */
export const SEED_CLOCK: SeedObject = {
  type: "vibefield.example.desk-clock",
  cx: 585,
  cy: 1095,
  props: { seconds: false },
};

/** The URL door a run asks for the example objects through (`smoke:canvas` loads the renderer with it). */
export const SEED_EXAMPLES = "deskSeedExamples";

/** Whether this run's first board lays the examples: a dev build, or a load that asks (`?deskSeedExamples=1`). */
export function seedsExamples(dev: boolean, search: string): boolean {
  return dev || new URLSearchParams(search).get(SEED_EXAMPLES) === "1";
}

/**
 * THE TRY BOARD (DK-10 — the ten-minute bar): the URL door a run lays a plugin author's kinds through,
 * `?deskTry=<type>[,<type>…]`. The first board then lays ONE object of each named type, side by side in a row centred
 * on the origin, and NOTHING ELSE — no product composition, no example, no print — so the arrival fit frames them alone
 * and the run's still is the author's object. It is a SMOKE'S door (`vibefield-plugin try` → `smoke:plugin`): how an
 * author sees a kind DRAWN in the product before the pegboard (DK-13) can lay one. Only a type the root canvas places
 * (its row provides `desk.object`) is laid; any other is passed by, and the smoke says which.
 */
export const SEED_TRY = "deskTry";

/** The most types one try board lays. */
export const SEED_TRY_MAX = 16;

/** The gap between two objects on the try board, world units. */
export const SEED_TRY_GAP = 48;

/** The types a load asks the try board for (`?deskTry=a,b`): trimmed, de-duplicated, in order, at most `SEED_TRY_MAX`. */
export function seedTryTypes(search: string): readonly string[] {
  const raw = new URLSearchParams(search).get(SEED_TRY);
  if (raw === null) return [];
  const types: string[] = [];
  for (const part of raw.split(",")) {
    const type = part.trim();
    if (type.length > 0 && !types.includes(type)) types.push(type);
  }
  return types.slice(0, SEED_TRY_MAX);
}

/** The try board's row: each object at its own size, side by side with `SEED_TRY_GAP` between, centred on (0, 0). */
export function tryRow(
  sized: readonly { readonly type: string; readonly w: number; readonly h: number }[],
): readonly SeedObject[] {
  const width =
    sized.reduce((sum, s) => sum + s.w, 0) + SEED_TRY_GAP * Math.max(0, sized.length - 1);
  let x = -width / 2;
  return sized.map((s) => {
    const at: SeedObject = { type: s.type, cx: x + s.w / 2, cy: 0, props: {} };
    x += s.w + SEED_TRY_GAP;
    return at;
  });
}

export interface SeedOptions {
  /** Lay the example objects (the comment pad, the clock) — a dev build's and a smoke's; never a user's first board. */
  readonly examples?: boolean;
  /** A TRY BOARD (`?deskTry=`): lay one object of each of these types, and nothing else. */
  readonly try?: readonly string[];
}

/** The product's composition, laid at once (the image follows its picture) — and the examples where the run asks. */
export function seedObjects(_now: Date, opts: SeedOptions = {}): readonly SeedObject[] {
  const product: SeedObject[] = [
    { type: NOTE_TYPE, cx: 100, cy: 330, props: { seed: 1 } },
    { type: MINIMAT_TYPE, cx: 320, cy: 750, props: { name: "Inbox" } },
    { type: BOARD_TYPE, cx: 240, cy: 1180, props: {} },
  ];
  return opts.examples === true ? [...product, SEED_PAD, SEED_CLOCK] : product;
}

/** Where the image lies (its centre): the working column's foot, under the whiteboard. */
export const SEED_IMAGE_AT = { cx: 200, cy: 1520 } as const;

/** The types the product's seed lays, one each — the census a first-run board holds (ICE's four active kinds; the
 * comment pad and the example clock join it only where the run asks for the examples). */
export const SEED_TYPES: readonly string[] = [NOTE_TYPE, MINIMAT_TYPE, BOARD_TYPE, PHOTO_TYPE];

/**
 * Seed a live document: the product's composition laid now (one transaction each, not undoable — the
 * user's first ⌘Z stays clean) and the example clock where the run asks for the examples, then the image
 * once its picture is in `blobs`. Resolves when the image is laid; a board switched away meanwhile gets no
 * image. Each object is laid only where the root canvas places it (the desk places what provides
 * `desk.object` — the six do, the pad and the clock do; a type the catalog lacks — its plugin off — is
 * passed by).
 */
export async function seedDesk(
  ce: CanvasEngine,
  session: DocSession,
  blobs: BlobStore,
  now: Date = new Date(),
  opts: SeedOptions = {},
): Promise<void> {
  const placeable = ce.catalog.placementFor(ce.catalog.rootCanvas.id);
  const lay = (type: string, at: { x: number; y: number; w: number; h: number }, props: object) => {
    if (!placeable.has(type)) return;
    // WO mend C (2026-11-30): the ONE spawn the host makes outside its maker (homes/host-make.ts), and pinned as that
    // (desk-homes-host-make.test.ts). The engine's own modules define no home cell (an older build's reading of a
    // board with homes is held on exactly that, desk-home-older-build.test.ts), and the maker would bring the homes
    // in. It hands over nothing that stays: the composition lays no kind that lives where it is made, and a try
    // board lays one with no props at all, so the homes stamp it as they stamp any making and have nothing to clear.
    ce.ops.spawnWidget(type, { ...at, props: { ...props }, undoable: false });
  };
  if (opts.try !== undefined && opts.try.length > 0) {
    // THE TRY BOARD: the named types alone, each at its declared size (a type the catalog lacks, or the root canvas
    // does not place, is passed by) — no composition, no example, no image
    const sized = opts.try.flatMap((type) => {
      const size = ce.catalog.widget(type)?.defaultSize;
      return size === undefined || !placeable.has(type) ? [] : [{ type, w: size.w, h: size.h }];
    });
    for (const s of tryRow(sized)) {
      const size = sized.find((one) => one.type === s.type);
      if (size === undefined) continue;
      lay(s.type, { x: s.cx - size.w / 2, y: s.cy - size.h / 2, w: size.w, h: size.h }, s.props);
    }
    ce.world.sync();
    return;
  }
  for (const s of seedObjects(now, opts)) {
    const size = ce.catalog.widget(s.type)?.defaultSize;
    if (size === undefined) continue;
    lay(s.type, { x: s.cx - size.w / 2, y: s.cy - size.h / 2, w: size.w, h: size.h }, s.props);
  }
  ce.world.sync(); // project the seeds before the first frame

  // The sample is a lazy module (its base64 rides its own chunk, never the boot graph).
  const { SAMPLE_IMAGE, sampleImageBytes } = await import("./desk-sample-image");
  const hash = await blobs.put(sampleImageBytes(), SAMPLE_IMAGE.type);
  if (ce.docs.current() !== session) return;
  const { width, height } = SAMPLE_IMAGE;
  const r = printRect(SEED_IMAGE_AT.cx, SEED_IMAGE_AT.cy, width, height);
  lay(PHOTO_TYPE, { x: r.x, y: r.y, w: r.w, h: r.h }, { blob: hash, width, height, angle: 0 });
  ce.world.sync();
}
