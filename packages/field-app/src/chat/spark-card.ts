import type { CardOrigin, SparkSession } from "../frame/cards/cards-model";
import type { SparkEntry } from "./spark-status";

// A SPARK'S CARD (CF, 2026-12-16; DESIGN.md §8 "Make a card, in Godview and in Chat", "A card"): Make a card in Chat's head
// deals the spark it heads. The card names what the spark is — its name, the seed its night and its star are dealt from,
// and its own session once it has started — and never what it is doing. PURE.

/** The spark a card made in its head names: its own session is the one its record names, else the board's. */
export function sparkCardSession(entry: SparkEntry): SparkSession {
  const { spark } = entry;
  const run = spark.session?.runtimeRunId ?? entry.run?.runtimeRunId;
  return {
    who: "spark",
    spark: spark.id,
    name: spark.name,
    seed: spark.face.seed,
    ...(run === undefined ? {} : { run }),
  };
}

/** Where its card says it came from: Chat, and the spark ("Chat · Vela · just now"). */
export const sparkCardOrigin = (entry: SparkEntry): CardOrigin => ({
  view: "assistant",
  place: entry.spark.name,
  how: "copy",
});
