// `@vibefield/plugin-essential` — the Essential pack as a package: its MANIFEST (host-read, authoring-emitted), its renderer
// MODULE, each object's binding, and the comment pad's own surface for tests. The host builds its objects from the manifest
// (§12.2) and from the exports the manifest names — never from anything else exported here.

export { ESSENTIAL_PACK } from "@vibefield/contracts";
export * from "./comment-pad/body";
export * from "./comment-pad/ids";
export * from "./comment-pad/kind";
export * from "./comment-pad/law";
export * from "./comment-pad/layout";
export { commentPad, padDriver } from "./comment-pad/object";
export {
  INK_LAYER,
  type InkBitmap,
  PadInk,
  PadPass,
  type PadRuns,
} from "./comment-pad/pass";
export { commentPadRow } from "./comment-pad/row";
export * from "./comment-pad/shaders";
export * from "./comment-pad/theme";
export * from "./comment-pad/typing";
export * from "./comment-pad/writing";
export { IMAGE_TYPE, MINI_MAT_TYPE, NOTE_TYPE, WHITEBOARD_TYPE } from "./ids";
export { image } from "./image/object";
export { essentialManifest } from "./manifest";
export { MINI_MAT_NAME_MAX } from "./mini-mat/law";
export { miniMat } from "./mini-mat/object";
export { NOTE_TEXT_MAX } from "./note/law";
export { note } from "./note/object";
export { ESSENTIAL_PICTURE } from "./picture";
export { default as essentialRenderer } from "./renderer";
export { whiteboard } from "./whiteboard/object";
