// The iOS Simulator pack's picture (MK-S2, 2026-12-16; DESIGN.md §8 "In packs", "The pictures"): on its mat one iPhone 17 Pro
// in its silver, bound and live, standing whole at 0.325 of its size; on its page three of them in the model's three
// finishes. A pack of one object places nothing in its manifest (its whole mat is its object's), so this scene says where the
// phone lies. Each screen is the plugin's fixture (playground/live.ts: the synthetic screen, no Apple artwork).
// `plugin-playground plugins/simulator --picture` draws it on Dawn into assets/picture/.
//
// Authoring-time only, as states.ts is: this directory never enters a `.vfplugin`.
import { FIXTURE_MAC } from "./fixture-mac";

const PHONE = "vibefield.simulator";
/** An iPhone 17 Pro at its true size (the row's). */
const W = 188.71;
const H = 393.7;
const live = FIXTURE_MAC.find((d) => d.is === "live");
if (live === undefined) throw new Error("the fixture's Mac answers no live phone");
/** The live phone in one of its model's finishes. */
const phone = (finish: string) => ({
  model: live.deviceType,
  finish,
  binding: { deviceType: live.deviceType, runtime: live.runtime },
});

export default {
  mat: {
    zoom: 0.325,
    // centred across, its top 40 down the 184-tall mat
    objects: [
      { type: PHONE, x: -W / 2, y: (40 - 184 / 2) / 0.325, w: W, h: H, props: phone("silver-17p") },
    ],
  },
  page: {
    zoom: 0.58,
    objects: ["cosmic-orange", "silver-17p", "deep-blue"].map((finish, i) => ({
      type: PHONE,
      x: (i - 1) * 250 - W / 2,
      y: -H / 2,
      w: W,
      h: H,
      props: phone(finish),
    })),
  },
};
