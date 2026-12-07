// THE GLASS'S CARRIER (DESIGN.md §5 "The glass in the desk's frame"; LG-2b, 2026-12-06). A document may be given ONE
// carrier: something that draws a wearer's glass itself, in a frame of its own, where it can. A wearer that would wear
// the lens or the plain glass is offered to the carrier first; the carrier takes it now or later, and lets it go now or
// later, by the two calls the wearer hands it — and while it is carried the wearer wears `data-glass-carried` and no
// material of its own (glass.css). Nothing here knows what the carrier draws with.
//
// The rules, each kept here or in the wearer (use-glass-lens.ts):
// - a wearer is offered once it is a wearer (the class, no glass round it) in a window that can wear a lens; a nested
//   wearer, and any wearer in a window that cannot, is never offered;
// - the carrier's `carry` takes the lens, the light, the plain glass and their attributes off and puts the carried
//   attribute on; its `release` takes that off and wears the lens for the size the wearer stands at, in the same task,
//   with no settle;
// - a carrier given to a document is offered every wearer that stands in it; a carrier taken from the document lets every
//   wearer go (each wears its lens again in that task) and forgets them;
// - a wearer that stops being one withdraws its offer: the carrier forgets it, and the wearer leaves the carried state
//   itself;
// - a turn of the theme reaches the carrier once, after the wearers' own.

/** The attribute a carried wearer wears (glass.css: no ground, no backdrop filter, no shadow). */
export const GLASS_CARRIED_ATTRIBUTE = "data-glass-carried";

/** A wearer as its carrier sees it: its element, and the two calls that move it into the carrier and out. */
export interface GlassWearer {
  readonly element: HTMLElement;
  /** Carried: the lens, the light and the plain glass come off, `data-glass-carried` goes on. Twice is once. */
  carry(): void;
  /** Let go: `data-glass-carried` comes off and the lens for its size goes on, in this task. Twice is once. */
  release(): void;
}

/** What a document's carrier answers to. */
export interface GlassCarrier {
  /** A wearer offered: the carrier calls its `carry` and `release` as it decides, at once or later. Returns the call that
   * withdraws the offer — the carrier forgets the wearer, which leaves the carried state itself. */
  offer(wearer: GlassWearer): () => void;
  /** The document's theme turned: the tokens a carried wearer stands in may have moved. */
  themeTurned(): void;
}

/** A wearer standing in a document, and the carrier's withdraw for it while one is offered. */
interface Standing {
  readonly wearer: GlassWearer;
  withdraw: (() => void) | null;
}

interface Carrying {
  carrier: GlassCarrier | null;
  readonly standing: Set<Standing>;
}

const byDocument = new WeakMap<Document, Carrying>();

function carryingOf(document: Document): Carrying {
  const known = byDocument.get(document);
  if (known !== undefined) return known;
  const made: Carrying = { carrier: null, standing: new Set() };
  byDocument.set(document, made);
  return made;
}

/** Gives `document` its one carrier, offered every wearer standing there now. Returns the call that takes it away:
 * every wearer let go (its lens again, in that task) and forgotten. A second carrier while one stands throws. */
export function giveGlassCarrier(document: Document, carrier: GlassCarrier): () => void {
  const carrying = carryingOf(document);
  if (carrying.carrier !== null) throw new Error("this document has a glass carrier already");
  carrying.carrier = carrier;
  for (const each of [...carrying.standing]) each.withdraw = carrier.offer(each.wearer);
  let taken = false;
  return () => {
    if (taken || carrying.carrier !== carrier) return;
    taken = true;
    carrying.carrier = null;
    for (const each of [...carrying.standing]) {
      const withdraw = each.withdraw;
      each.withdraw = null;
      withdraw?.();
      each.wearer.release();
    }
  };
}

/** A wearer stands in `document`: offered to its carrier now if one stands, and to any given later. Returns the call
 * that withdraws it. (The wearer's own: use-glass-lens.ts.) */
export function standGlassWearer(document: Document, wearer: GlassWearer): () => void {
  const carrying = carryingOf(document);
  const standing: Standing = { wearer, withdraw: null };
  carrying.standing.add(standing);
  standing.withdraw = carrying.carrier?.offer(wearer) ?? null;
  return () => {
    if (!carrying.standing.delete(standing)) return;
    const withdraw = standing.withdraw;
    standing.withdraw = null;
    withdraw?.();
  };
}

/** The document's theme turned: its carrier is told, once. */
export function glassThemeTurned(document: Document): void {
  byDocument.get(document)?.carrier?.themeTurned();
}
