// What the plugin's tests share: the reference's word web as an outline, a bigger map, and a face with no file — every
// letter half an em wide, so a layout is the same numbers on every host.
import type { HandMetrics } from "@vibefield/plugin-sdk/desk";

/** The reference: water at the centre, four branches, their leaves in lists, six keepers ringed. */
export const WATER = `water
  blue
    sky
      twilight
      haze
      atmosphere
    music*
    blues
    bluegrass
    jazz
    -
    indigo
    cerulean
    turquoise
    azure
    cyan
  Ocean
    tides
      flow*
      ebb
      Moon
    swell
    waves
    surf
  ice
    snow
    glacier
    polar
    arctic
    -
    cool
    refresh*
    frosty
  boat
    kayak
    river
    rapids
    adventure*
    waterfall
    -
    voyage
    calm*
    rhythm*
    wake
    horizon`;

/** A wide, deep map: `n` branches, each with ideas of its own and leaves under them. */
export function bigOutline(n: number, per = 5, leaves = 4): string {
  const out = ["the plan"];
  for (let b = 0; b < n; b += 1) {
    out.push(`  branch ${b + 1}`);
    for (let i = 0; i < per; i += 1) {
      out.push(`    part ${b + 1}.${i + 1}`);
      for (let l = 0; l < leaves; l += 1) out.push(`      a longer leaf of words ${l + 1}`);
    }
  }
  return out.join("\n");
}

/** A face with no file: every letter half an em wide, a space a third, no kerning. */
export const MONO: HandMetrics = {
  ascent: 0.96,
  descent: 0.3,
  advance: (ch) => (ch === " " ? 0.33 : 0.5),
};
