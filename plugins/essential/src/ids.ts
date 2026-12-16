// The Essential pack's OBJECT TYPES, by the names its folders wear. Durable: they are stored in every board that holds one, so
// they never change, whatever the object is called (the image's type still says "photo", which is the engine's word). Pure, so
// the manifest's emit (plain Node, before any bundle exists) and the code read the same strings.
import { ESSENTIAL_PACK } from "@vibefield/contracts";
import { COMMENT_PAD_TYPE } from "./comment-pad/ids";

export { ESSENTIAL_PACK };

export const IMAGE_TYPE = "desk.photo";
export const NOTE_TYPE = "desk.note";
export const WHITEBOARD_TYPE = "desk.board";
export const MINI_MAT_TYPE = "desk.minimat";
export { COMMENT_PAD_TYPE };
