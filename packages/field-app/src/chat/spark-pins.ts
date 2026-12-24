import { SPARK_PINS_MAX, type SparkId } from "@vibefield/contracts";

// THE ROW OF PINNED SPARKS, PURE (SA-5, 2026-12-24; DESIGN.md §8 "The sparks' row"): who stands in it and in what
// order, and what is said where Pin stood while there is no room. The pins are the feed's (`useSparkPins`: the order
// they were made in, which every window and the phone read off the sparks' own records); who visits is the caller's to
// say.

/** The row, left to right: the guests (a spark that isn't pinned, while its chat is open or you talk to it), then the
 * pins. Each spark stands once: a pinned one in its pin's place, a guest named twice where it was named first. With no
 * guest it is `pins` itself, so what draws the row draws again only when a pin moves. */
export function rowSparks(
  pins: readonly SparkId[],
  guests: readonly SparkId[],
): readonly SparkId[] {
  const visiting = [...new Set(guests)].filter((guest) => !pins.includes(guest));
  return visiting.length === 0 ? pins : [...visiting, ...pins];
}

/** Whether there is no room to pin `spark`: it isn't pinned, and as many are as fieldd keeps (`SPARK_PINS_MAX`). Never
 * true of a pinned one, whose pin can always be taken off. */
export function pinsFull(pins: readonly SparkId[], spark: SparkId): boolean {
  return pins.length >= SPARK_PINS_MAX && !pins.includes(spark);
}

const COUNT_WORDS: readonly string[] = ["One", "Two", "Three", "Four", "Five"];

/** What Pin answers while there is no room for the spark called `name` (DESIGN.md §9 "The sparks' row's words"). */
export function pinsFullWords(name: string): string {
  const pinned = COUNT_WORDS[SPARK_PINS_MAX - 1] ?? String(SPARK_PINS_MAX);
  return `${pinned} sparks are pinned. Unpin one to pin ${name}.`;
}
