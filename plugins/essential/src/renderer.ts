import { defineRendererPlugin } from "@vibefield/plugin-sdk";

// The renderer MODULE (spec §10.1). Each object's code half is the NAMED export its manifest row's `binding.kind` names,
// which the host reads off this module's namespace before the desk's first frame: the comment pad's kind is compiled through
// `defineObject`, and the engine's four are taken as the engine made them. Nothing is registered here. `activate` stays the
// module's entry, as for every plugin, and the pack needs nothing of it.

export { commentPad } from "./comment-pad/object";
export { image } from "./image/object";
export { miniMat } from "./mini-mat/object";
export { note } from "./note/object";
export { whiteboard } from "./whiteboard/object";

export default defineRendererPlugin({
  activate() {
    // nothing to bind: every object is a static export, and the pack asks for no command, surface or behavior
  },
});
