// The Mind map pack's picture (MK-S2, 2026-12-16; DESIGN.md §8 "In packs", "The pictures"): on its mat one sheet at 0.3 of its
// size with a small map on it, as a new map is drawn: a tree, a colour a branch, a line each; on its page the same sheet
// larger. A pack of one object places nothing in its manifest (its whole mat is its object's), so this scene says where the
// sheet lies.
// `plugin-playground plugins/mind-map --picture` draws it on Dawn into assets/picture/.
//
// Authoring-time only, as states.ts is: this directory never enters a `.vfplugin`.
import { MAP_SIZE, MIND_MAP_TYPE } from "../src/ids";
import { encodeMap, fromOutline } from "../src/model";

const SEED = 7;
const LAUNCH = `launch
  film*
    four songs
    one take
  words
    the page
    a title
  build
    sign it
    test it
  people
    Sam
    Ana
  prices
    by Friday`;

const sheet = {
  type: MIND_MAP_TYPE,
  x: -MAP_SIZE.w / 2,
  w: MAP_SIZE.w,
  h: MAP_SIZE.h,
  props: { map: encodeMap(fromOutline(LAUNCH, SEED)), seed: SEED },
};

export default {
  // centred across, its top 36 down the 184-tall mat
  mat: { zoom: 0.3, objects: [{ ...sheet, y: (36 - 184 / 2) / 0.3 }] },
  page: { zoom: 0.56, objects: [{ ...sheet, y: -MAP_SIZE.h / 2 }] },
};
