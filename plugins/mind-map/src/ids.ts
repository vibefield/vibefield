// The mind map's IDS — durable: its type lives in boards. Pure (no import), so the manifest's emit (plain Node,
// before any bundle exists) and the kind read the same strings.

/** The map's durable type id — its plugin's id itself (an object may take the bare id). */
export const MIND_MAP_TYPE = "vibefield.mind-map";

/** The map's KIND name — its key in the desk's registry. A kind's registry name IS its type: one id, no second namespace. */
export const MIND_MAP_KIND = MIND_MAP_TYPE;

/** The map's TEXT PART: what the desk's one editor's lease names while a map is written or worked by keys. */
export const MIND_MAP_PART = "mind-map.sheet";

/**
 * A NEW map's sheet as it spawns, world units: the fit of a blank tree — an empty centre in the centre's size with its
 * margin (law.ts `fitRect`; test/manifest.test.ts holds the two equal), so a map just laid needs no size written.
 */
export const MAP_SIZE = { w: 168, h: 154 } as const;

/** Where a new map's centre stands in its sheet, from its top-left (the sheet's middle). */
export const MAP_ANCHOR = { x: MAP_SIZE.w / 2, y: MAP_SIZE.h / 2 } as const;

/** How a map is drawn (WW-D10, an option of each map): a tree of long curves, or a web of words round the centre. */
export const MAP_SHAPES = ["tree", "web"] as const;
export type MapShape = (typeof MAP_SHAPES)[number];

/** What its words are written in (WW-D9, an option of each map): a colour a branch, or the sheet's one pen. */
export const MAP_COLOURS = ["branch", "ink"] as const;
export type MapColour = (typeof MAP_COLOURS)[number];

/** Where an idea's last words go (WW-D3, an option of each map): in a list under it, or a line each. */
export const MAP_LEAVES = ["list", "each"] as const;
export type MapLeaves = (typeof MAP_LEAVES)[number];

/** The pens the hand writes with — the kit's `PENS`, by name (the inks are the host's; test/manifest.test.ts holds them equal). */
export const MAP_PENS = ["felt", "ball", "fountain", "red"] as const;

/** The most characters a map's cell holds (the manifest's `maxLength`), the most ideas a map holds, and an idea's words. */
export const MAP_CELL_MAX = 400_000;
export const MAP_IDEAS_MAX = 2_000;
export const IDEA_TEXT_MAX = 400;
