import { describe, expect, it } from "vitest";
import { MIDDLE } from "../src/frame/cards/face/middle";
import { dealNight, nightInks, underName } from "../src/frame/cards/press/night-print";
import { colourOf, type Rgb } from "../src/frame/cards/press/press-colours";
import { GROUND_TOKENS } from "../src/frame/cards/press/press-numbers";
import { PERIWINKLE, tokenOf } from "./card-press-bench";

// A SPARK'S NIGHT (CF-D6 (a); DESIGN.md §5 "The night"): its sky from its palette, its band and its stars from its seed. The
// deal is the one the design was picked by, so its numbers are pinned: a change to the order they are drawn in would give
// every spark another card.

const rgb = (name: string): Rgb => colourOf(tokenOf(name))?.rgb ?? [0, 0, 0];

describe("a night is its seed's", () => {
  it("deals the stars the design dealt: the count, the band's angle, the first and the last of them", () => {
    const deals = [
      // the last of Vela's is a ray star under its name, the last of Lyra's one over it
      [
        29,
        -0.668942,
        176,
        30,
        [59.0074, 77.9631, 0.2383, 0.4726],
        [84.5796, 124.4199, 0.6257, 0.95],
      ],
      [7, -0.65948, 166, 26, [26.8076, 102.5275, 0.265, 0.1238], [59.9911, 98.6954, 0.7432, 0.95]],
      [
        37,
        -0.588598,
        169,
        31,
        [114.5296, 51.2829, 0.2691, 0.2755],
        [101.6707, 37.5316, 0.7166, 0.95],
      ],
    ] as const;
    for (const [seed, angle, count, glossy, first, last] of deals) {
      const deal = dealNight(seed);
      expect(deal.angle).toBeCloseTo(angle, 5);
      expect(deal.stars).toHaveLength(count);
      expect(deal.stars.filter((star) => star.glossy)).toHaveLength(glossy);
      for (const [at, star] of [
        [first, deal.stars[0]],
        [last, deal.stars.at(-1)],
      ] as const)
        expect([star?.x, star?.y, star?.r, star?.ink].map((n) => Number(n?.toFixed(4)))).toEqual(
          at,
        );
    }
  });

  it("is the same every time, and no other seed's", () => {
    expect(dealNight(29)).toEqual(dealNight(29));
    expect(dealNight(29)).not.toEqual(dealNight(30));
  });

  it("keeps the sky quiet round its name, and its ray stars off its star and its name, for every seed", () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      for (const star of dealNight(seed).stars) {
        const onName = star.y > 100 && star.y < 122 && Math.abs(star.x - MIDDLE.x) < 46;
        if (onName) expect(star.ink).toBeLessThanOrEqual(0.25);
        if (star.rays === 0) continue;
        expect(onName).toBe(false);
        expect(Math.hypot(star.x - MIDDLE.x, star.y - MIDDLE.star)).toBeGreaterThanOrEqual(40);
      }
    }
  });
});

describe("a night is its palette's", () => {
  const inks = nightInks(PERIWINKLE, rgb(GROUND_TOKENS.night), rgb(GROUND_TOKENS.nightInk));

  it("falls from its deep hue, 62% toward the deep, to its two deep hues mixed at 40% and taken to 82%", () => {
    const [top, , foot] = inks?.sky ?? [];
    expect(top?.map(Math.round)).toEqual([19, 24, 84]);
    for (const [channel, value] of [38.4, 61.5, 171.5].entries())
      expect(foot?.[channel]).toBeCloseTo(value, 0);
    expect(inks?.halo).toEqual([169, 164, 255]);
  });

  it("is under its name what the sky is there, its band and the last of its halo over it", () => {
    const under = inks === null ? [] : underName(inks);
    const [, middle, foot] = inks?.sky ?? [];
    for (const channel of [0, 1, 2])
      expect(under[channel]).toBeGreaterThan(middle?.[channel] ?? 255);
    expect(under[2]).toBeLessThan((foot?.[2] ?? 0) + 10);
  });

  it("is no night where the palette or a token holds no such colour", () => {
    expect(nightInks({ ...PERIWINKLE, deep: ["#2433b8"] }, [0, 0, 0], [255, 255, 255])).toBeNull();
  });
});
