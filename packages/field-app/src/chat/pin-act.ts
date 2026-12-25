import { SPARK_PINS_RESOURCE, type SparkId, type SparkSummary } from "@vibefield/contracts";
import { useRef } from "react";
import { sayStatus } from "../frame/status-line";
import { pinsFull, pinsFullWords } from "./spark-pins";
import { type SparkPinner, useSparkPinner, useSparkPins } from "./sparks-feed";

// PIN AND UNPIN, PRESSED IN A HEAD (SA-7, 2026-12-24; DESIGN.md §8 "A spark's chat, over any view", Its head; §9 "The
// sparks' row's words"). One act for the two heads that offer it, Chat's own and that of a chat over another view: each
// draws it in its own way and says what came of it in its own place. While the row is full Pin stays a press, which
// sends nothing and is answered in words; a sixth pin that fieldd refuses, five having been made on another screen
// meanwhile, is answered in the same ones.

export interface PinAct {
  /** the spark stands in the sparks' row: the act is Unpin */
  readonly pinned: boolean;
  /** Pin or Unpin; undefined with no spark, or while no feed runs: then neither is drawn */
  readonly onPin: (() => void) | undefined;
}

/** Pin or Unpin for the head that shows `spark`. `say` is told what a press came to: null as it begins, then, if it
 * could not be done, why, and whether that is the full row. A spark's next press waits for the answer to its last. */
export function usePinAct(
  spark: SparkSummary | undefined,
  say: (words: string | null, full: boolean) => void,
): PinAct {
  const pins = useSparkPins();
  const pinner = useSparkPinner();
  const running = useRef(new Set<SparkId>());
  if (spark === undefined) return { pinned: false, onPin: undefined };
  const pinned = pins.includes(spark.id);
  const press = async (door: SparkPinner): Promise<void> => {
    if (running.current.has(spark.id)) return;
    say(null, false);
    if (pinsFull(pins, spark.id)) {
      say(pinsFullWords(spark.name), true);
      return;
    }
    running.current.add(spark.id);
    try {
      await door(spark.id, !pinned);
    } catch (error) {
      const full = rowFull(error);
      say(full ? pinsFullWords(spark.name) : refusalWords(spark.name, !pinned, error), full);
    } finally {
      running.current.delete(spark.id);
    }
  };
  return { pinned, onPin: pinner === null ? undefined : () => void press(pinner) };
}

/** What a press came to, on the status line: for the head with no room for it, and for one that is gone. */
export function sayPinOnLine(spark: SparkId, words: string): void {
  sayStatus({ id: `spark-pin:${spark}`, text: words });
}

/** Why a pin was not made, or not taken off, in fieldd's words. */
function refusalWords(name: string, pinning: boolean, error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  return `Couldn't ${pinning ? "pin" : "unpin"} ${name}: ${reason}`;
}

/** fieldd's refusal of one pin too many, told by what it says ran out: another full bound on the same call is not it.
 * Read structurally, as `interruptRefusal` reads one. */
function rowFull(error: unknown): boolean {
  const refusal = error as { kind?: unknown; details?: { resource?: unknown } } | null;
  return (
    refusal?.kind === "RESOURCE_EXHAUSTED" && refusal.details?.resource === SPARK_PINS_RESOURCE
  );
}
