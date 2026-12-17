import { faceOf } from "../card-landing";
import type { Card } from "../cards-model";

/**
 * WHAT A CARD IS A HANDLE TO, AND WHETHER IT IS STILL THERE (CF, 2026-12-17; DESIGN.md §8 "The hand", a card goes with its
 * thing). A card made from something that lives names it; whether that thing is there is asked of what keeps it, never
 * remembered on the card. Three answers, and only `gone` ever takes a card: a source that cannot be read, or that does not
 * reach the thing now, is `unsure`, and so is one that has never held it, for what it does not hold yet has not gone.
 *
 * A source is asked again whenever it says it may have changed (`follow`), for every card, so nothing depends on hearing one
 * event. The sources stand beside what they read: the desk's board (`field/desk/copy/desk-things.ts`), the window's feed of
 * runs and sparks (`chat/feed-things.ts`), and the terminals and the other desktops (`godview/monitor/session-things.ts`).
 */

/** One thing a card is a handle to. */
export type CardThing =
  | { readonly is: "object"; readonly docId: string; readonly key: string }
  /** `device`: another desktop's, by its id; absent, this one's */
  | { readonly is: "agent"; readonly run: string; readonly device?: string }
  | { readonly is: "terminal"; readonly terminal: string; readonly device?: string }
  | { readonly is: "spark"; readonly spark: string };

/** Is it still there: `gone` carries why, as the line says it. */
export type Standing = "there" | "unsure" | { readonly gone: string };

/** What keeps some things, and can say whether one is there. */
export interface ThingSource {
  /** it is the one to ask of this thing */
  readonly keeps: (thing: CardThing) => boolean;
  readonly read: (thing: CardThing) => Standing;
  /** Heard whenever an answer may have moved. A source that reads nothing until somebody asks opens with the first
   * follower and closes with the last. */
  readonly follow: (moved: () => void) => () => void;
}

/** Answers for a source that says only what it holds now: what it has held and holds no more has gone; what it never held is
 * unsure. `name`: the thing's own, one for each thing. */
export function heldBefore(): (name: string, holds: boolean, gone: string) => Standing {
  const held = new Set<string>();
  return (name, holds, gone) => {
    if (holds) {
      held.add(name);
      return "there";
    }
    return held.has(name) ? { gone } : "unsure";
  };
}

/** Every thing a card is a handle to; none for a copy. PURE. */
export function thingsOf(card: Card): readonly CardThing[] {
  if (card.from !== undefined) {
    const { docId, keys } = card.from;
    return keys.map((key) => ({ is: "object", docId, key }));
  }
  const face = card.faces[0];
  if (face.type !== "session") return [];
  if (face.who === "spark") return [{ is: "spark", spark: face.spark }];
  const where = face.device === undefined ? {} : { device: face.device };
  return face.who === "agent"
    ? [{ is: "agent", run: face.run, ...where }]
    : [{ is: "terminal", terminal: face.terminal, ...where }];
}

/** Is this face the live thing itself, and not a copy of it? PURE. */
export function isLiveFace(card: Card, face: string | undefined): boolean {
  const { type } = face === undefined ? card.faces[0] : faceOf(card, face);
  return type === "ref" || type === "session";
}

export class CardThings {
  #sources: readonly ThingSource[] = [];
  /** what takes a card away once its thing has gone (`hand-follows.ts`) */
  readonly #keepers = new Set<() => void>();
  readonly #followers = new Set<{ readonly resume: () => void; readonly moved: () => void }>();

  /** The window's sources, while they stand. Returns the undo. */
  install(sources: readonly ThingSource[]): () => void {
    this.#use(sources);
    return () => {
      if (this.#sources === sources) this.#use([]);
    };
  }

  /** Whether what this card is a handle to is there: gone when any of it has gone, unsure when any of it is. */
  standing(card: Card): Standing {
    let sure = true;
    for (const thing of thingsOf(card)) {
      const said = this.#sources.find((source) => source.keeps(thing))?.read(thing) ?? "unsure";
      if (typeof said === "object") return said;
      if (said === "unsure") sure = false;
    }
    return sure ? "there" : "unsure";
  }

  /** Hear whenever this card's answer may have moved. */
  follow(card: Card, moved: () => void): () => void {
    const things = thingsOf(card);
    if (things.length === 0) return () => undefined;
    let offs: readonly (() => void)[] = [];
    const follower = {
      moved,
      resume: () => {
        const was = offs;
        offs = this.#sources
          .filter((source) => things.some((thing) => source.keeps(thing)))
          .map((source) => source.follow(moved));
        for (const off of was) off();
      },
    };
    follower.resume();
    this.#followers.add(follower);
    return () => {
      this.#followers.delete(follower);
      for (const off of offs) off();
      offs = [];
    };
  }

  /** Who lets a card go once its thing has gone. Returns the undo. */
  keep(settle: () => void): () => void {
    this.#keepers.add(settle);
    return () => {
      this.#keepers.delete(settle);
    };
  }

  /** Ask of every kept card now, without waiting to hear: what letting one go does first. */
  settle(): void {
    for (const settle of [...this.#keepers]) settle();
  }

  #use(sources: readonly ThingSource[]): void {
    this.#sources = sources;
    for (const { resume, moved } of [...this.#followers]) {
      resume();
      moved();
    }
  }
}

/** The window's one, as the hand is. */
export const cardThings = new CardThings();
