import { THING_GONE_WORDS } from "../frame/cards/cards-words";
import {
  type CardThing,
  heldBefore,
  type Standing,
  type ThingSource,
} from "../frame/cards/things/card-things";
import {
  boardRowNow,
  boardRowsNow,
  followSparksFeed,
  sparkEntryNow,
  sparksReadingNow,
} from "./sparks-feed";

// THIS DESKTOP'S AGENTS AND ITS SPARKS, AS A CARD'S THINGS (CF, 2026-12-17; DESIGN.md §8 "The hand", a card goes with its
// thing): read off the window's one feed, which runs for the window's life, so an agent's card asks fieldd nothing more. An
// agent is there while its run is alive on the field board; a spark while the list holds it. A board or a list not read yet,
// or that can't be, is unsure.

export function feedThings(): ThingSource {
  const held = heldBefore();
  const agent = (run: string): Standing => {
    if (!Array.isArray(boardRowsNow())) return "unsure";
    const row = boardRowNow(run);
    if (row !== null && !row.alive) return { gone: THING_GONE_WORDS.agent };
    return held(`agent ${run}`, row !== null, THING_GONE_WORDS.agent);
  };
  const spark = (id: string): Standing =>
    sparksReadingNow() === "ready"
      ? held(`spark ${id}`, sparkEntryNow(id) !== null, THING_GONE_WORDS.spark)
      : "unsure";
  return {
    keeps: (thing: CardThing) =>
      thing.is === "spark" || (thing.is === "agent" && thing.device === undefined),
    read: (thing) =>
      thing.is === "agent"
        ? agent(thing.run)
        : thing.is === "spark"
          ? spark(thing.spark)
          : "unsure",
    follow: followSparksFeed,
  };
}
