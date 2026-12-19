// History after an import, its picture: two circles (track VS, 2026-12-19; DESIGN.md §8 "The Setup
// Assistant's Storage step", History). Pure: where your vault's circle and this Mac's stand in the picture's 560 × 150,
// each sized by its conversations (its area), set so they overlap by what the vault holds already — apart, overlapping,
// or one inside the other — found by halving the distance until the overlap's area is the count's.

/** The larger circle's radius. */
export const VENN_RADIUS = 62;

/** The picture's own px. */
export const VENN_WIDTH = 560;
export const VENN_HEIGHT = 150;

/** Where the vault's circle stands unless a wide right label needs room, and the gaps around the circles. */
const VAULT_X = 236;
const APART = 32;
const INSIDE = 10;
const LABEL_GAP = 18;
/** The room each label keeps beside the circles: its small capitals, its numeral and its line. */
const LEFT_LABEL = 110;
const RIGHT_LABEL = 168;
/** The room the two circles have between the labels. */
const PAIR_ROOM = VENN_WIDTH - LEFT_LABEL - RIGHT_LABEL - 2 * LABEL_GAP;

/** A circle's radius for a count where `scale` is the larger count's: area for area. */
function radius(count: number, scale: number): number {
  return VENN_RADIUS * Math.sqrt(count / scale);
}

/** The area two circles of radius `a` and `b`, `d` apart, share. */
export function lensArea(a: number, b: number, d: number): number {
  if (d >= a + b) return 0;
  if (d <= Math.abs(a - b)) return Math.PI * Math.min(a, b) ** 2;
  const x = (d * d + a * a - b * b) / (2 * d * a);
  const y = (d * d + b * b - a * a) / (2 * d * b);
  return (
    a * a * Math.acos(x) +
    b * b * Math.acos(y) -
    0.5 * Math.sqrt((-d + a + b) * (d + a - b) * (d - a + b) * (d + a + b))
  );
}

/** How far apart two circles stand for them to share `area`, by halving. */
export function distanceFor(a: number, b: number, area: number): number {
  let near = Math.abs(a - b);
  let far = a + b;
  for (let step = 0; step < 48; step += 1) {
    const mid = (near + far) / 2;
    if (lensArea(a, b, mid) > area) near = mid;
    else far = mid;
  }
  return (near + far) / 2;
}

export type VennCase = "alone" | "apart" | "overlap" | "inside";

export interface VennLayout {
  readonly vault: { readonly x: number; readonly y: number; readonly r: number };
  /** this Mac's circle; null while nothing on this Mac is ticked */
  readonly mac: { readonly x: number; readonly r: number } | null;
  readonly case: VennCase;
  /** the overlap drawn and said: what the vault holds of this Mac's, never more than either side counts */
  readonly held: number;
  /** the vault's label ends here, at its right */
  readonly vaultLabelEnd: number;
  /** this Mac's label starts here */
  readonly macLabelStart: number;
}

/** The overlap of two counts read at different moments: what the vault holds of this Mac's, held to both sides, so a
 * count that briefly runs ahead of the other never draws an overlap larger than either circle. */
export function vennHeld(counts: {
  readonly vault: number;
  readonly here: number;
  readonly held: number;
}): number {
  return Math.max(0, Math.min(counts.held, counts.here, counts.vault));
}

/** The two circles for the vault's conversations, this Mac's ticked ones, and how many of those the vault holds. */
export function vennLayout(counts: {
  readonly vault: number;
  readonly here: number;
  readonly held: number;
}): VennLayout {
  const here = Math.max(0, counts.here);
  const scale = Math.max(counts.vault, here, 1);
  const r1 = radius(Math.max(counts.vault, 0), scale);
  const y = VENN_HEIGHT / 2;
  if (here === 0) {
    return {
      vault: { x: VAULT_X, y, r: r1 },
      mac: null,
      case: "alone",
      held: 0,
      vaultLabelEnd: VAULT_X - r1 - LABEL_GAP,
      macLabelStart: VAULT_X + r1 + LABEL_GAP,
    };
  }
  const held = vennHeld({ vault: counts.vault, here, held: counts.held });
  const r2 = radius(here, scale);
  const shape: VennCase = held === 0 ? "apart" : held >= here ? "inside" : "overlap";
  const d =
    shape === "apart"
      ? r1 + r2 + APART
      : shape === "inside"
        ? Math.max(0, r1 - r2 - INSIDE)
        : distanceFor(r1, r2, (Math.PI * VENN_RADIUS ** 2 * held) / scale);
  // two circles too wide for the room between the labels are drawn smaller together, so every area keeps its share
  const wide = r1 + Math.max(d + r2, r1);
  const fit = Math.min(1, PAIR_ROOM / wide);
  const [a, b, apart] = [r1 * fit, r2 * fit, d * fit];
  // a wide right label moves the pair left, never past the room the vault's label keeps
  const reach = Math.max(apart + b, a) + LABEL_GAP + RIGHT_LABEL;
  const x = Math.max(LEFT_LABEL + LABEL_GAP + a, Math.min(VAULT_X, VENN_WIDTH - reach));
  return {
    vault: { x, y, r: a },
    mac: { x: x + apart, r: b },
    case: shape,
    held,
    vaultLabelEnd: x - a - LABEL_GAP,
    macLabelStart: Math.max(x + apart + b, x + a) + LABEL_GAP,
  };
}
