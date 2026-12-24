/**
 * SA-5 (2026-12-24) — the row of pinned sparks, pure (`chat/spark-pins.ts`; DESIGN.md §8 "The sparks' row"): which
 * sparks stand in it and in what order, when there is no room for one more pin, and what is said then (§9). The ids
 * and their order are the feed's, sparks-feed-pins.test.ts's.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SPARK_PINS_MAX, type SparkId } from "@vibefield/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pinsFull, pinsFullWords, rowSparks } from "../src/chat/spark-pins";

const VELA: SparkId = "sp-vela01";
const JUNO: SparkId = "sp-j8n4w2re";
const LYRA: SparkId = "sp-lyra01";
const KIWI: SparkId = "sp-9q2wloft1";
const PINS: readonly SparkId[] = [VELA, JUNO];

describe("who stands in the row", () => {
  it("is the guests at the left end, then the pins in the order they were made", () => {
    expect(rowSparks(PINS, [LYRA])).toEqual([LYRA, VELA, JUNO]);
    expect(rowSparks(PINS, [LYRA, KIWI])).toEqual([LYRA, KIWI, VELA, JUNO]);
    expect(rowSparks([], [LYRA])).toEqual([LYRA]);
  });

  it("holds each spark once: a pinned one keeps its pin's place, and one whose chat is open while you talk to it is one guest", () => {
    expect(rowSparks(PINS, [JUNO])).toEqual([VELA, JUNO]);
    expect(rowSparks(PINS, [JUNO, LYRA])).toEqual([LYRA, VELA, JUNO]);
    expect(rowSparks(PINS, [LYRA, LYRA])).toEqual([LYRA, VELA, JUNO]);
  });

  it("is the pins themselves while no guest joins them, so a row that did not change is the same array", () => {
    expect(rowSparks(PINS, [])).toBe(PINS);
    expect(rowSparks(PINS, [VELA])).toBe(PINS);
  });
});

describe("whether there is room for one more pin", () => {
  const five: readonly SparkId[] = Array.from(
    { length: SPARK_PINS_MAX },
    (_, at) => `sp-pinned${at}`,
  );

  it("is full for a spark that isn't pinned once as many are as fieldd keeps, and not one sooner", () => {
    expect(pinsFull([], KIWI)).toBe(false);
    expect(pinsFull(five.slice(1), KIWI)).toBe(false);
    expect(pinsFull(five, KIWI)).toBe(true);
    // more than the row holds, however they came to be: still no room
    expect(pinsFull([...five, LYRA], KIWI)).toBe(true);
  });

  it("is never full for a pinned one, whose pin can always be taken off", () => {
    for (const pinned of five) expect(pinsFull(five, pinned)).toBe(false);
  });

  it("says so in DESIGN.md's words, for the spark that can't be pinned", () => {
    expect(pinsFullWords("Vela")).toBe("Five sparks are pinned. Unpin one to pin Vela.");
    expect(pinsFullWords("Kiwi")).toBe("Five sparks are pinned. Unpin one to pin Kiwi.");
    const here = dirname(fileURLToPath(import.meta.url));
    const design = readFileSync(join(here, "../../../DESIGN.md"), "utf8").replace(/\s+/g, " ");
    expect(design).toContain(`Pin answers "${pinsFullWords("Vela")}"`);
  });
});

describe("the limit is the contract's own (SPARK_PINS_MAX)", () => {
  afterEach(() => {
    vi.doUnmock("@vibefield/contracts");
    vi.resetModules();
  });

  it("moves the room and the words together", async () => {
    vi.resetModules();
    vi.doMock("@vibefield/contracts", () => ({ SPARK_PINS_MAX: 3 }));
    const three = await import("../src/chat/spark-pins");
    expect(three.pinsFull([VELA, JUNO], KIWI)).toBe(false);
    expect(three.pinsFull([VELA, JUNO, LYRA], KIWI)).toBe(true);
    expect(three.pinsFullWords("Kiwi")).toBe("Three sparks are pinned. Unpin one to pin Kiwi.");
  });
});
