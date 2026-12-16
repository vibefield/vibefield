import type { PackPicture } from "@vibefield/contracts";
import {
  COMMENT_PAD_TYPE,
  IMAGE_TYPE,
  MINI_MAT_TYPE,
  NOTE_TYPE,
  WHITEBOARD_TYPE,
} from "./ids";

/** The pack's mat (DESIGN.md §8 "In packs"): its five objects on one line, each at its true size at 0.345 of it, standing on
 * one foot with room under it for their names. `playground/picture.ts` draws it from these very places. */
export const ESSENTIAL_PICTURE: PackPicture = {
  columns: 3,
  places: [
    { object: IMAGE_TYPE, x: 30, y: 93, w: 138, h: 103.5 },
    { object: NOTE_TYPE, x: 218, y: 127.5, w: 69, h: 69 },
    { object: COMMENT_PAD_TYPE, x: 336.5, y: 100, w: 76, h: 96.5 },
    { object: WHITEBOARD_TYPE, x: 462, y: 86, w: 165.5, h: 110.5 },
    { object: MINI_MAT_TYPE, x: 677, y: 31, w: 221, h: 165.5 },
  ],
};
