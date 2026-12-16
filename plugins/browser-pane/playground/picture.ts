// The Browser pack's picture (MK-S2, 2026-12-16; DESIGN.md §8 "In packs", "The pictures"): on its mat one pane, a laptop's,
// lying whole at 0.275 of its size; on its page the same pane beside a phone's, as a person sets one up. A pack of one object
// places nothing in its manifest (its whole mat is its object's), so this scene says where the pane lies. Each is a new pane,
// with no address yet: its screen dark, one white globe in the middle (MK-S5). `plugin-playground plugins/browser-pane
// --picture` draws it on Dawn into assets/picture/.
//
// Authoring-time only, as states.ts is: this directory never enters a `.vfplugin`.

const PANE = "vibefield.browser-pane";
/** A laptop's pane at its true size (the row's). */
const W = 698.16;
const H = 461.94;
/** A phone's pane: the phone's own display across, a phone's cut. */
const PHONE = { w: 201, h: 422 };

export default {
  mat: {
    zoom: 0.275,
    // centred across, its top 40 down the 184-tall mat
    objects: [{ type: PANE, x: -W / 2, y: (40 - 184 / 2) / 0.275, w: W, h: H }],
  },
  page: {
    zoom: 0.5,
    objects: [
      { type: PANE, x: -118 - W / 2, y: -H / 2, w: W, h: H },
      {
        type: PANE,
        x: 366 - PHONE.w / 2,
        y: 8 - PHONE.h / 2,
        w: PHONE.w,
        h: PHONE.h,
        props: { device: "phone" },
      },
    ],
  },
};
