import { defineRendererPlugin } from "@vibefield/plugin-sdk";

// The renderer MODULE. The map's code half is the NAMED export its manifest row's `binding.kind` names — `mindMap` —
// which the host reads off this module's namespace and compiles through `defineObject` before the desk's first frame;
// nothing about the kind is registered here. `activate` stays the module's entry, as for every plugin, and the map
// needs nothing of it.

export { mindMap } from "./object";

export default defineRendererPlugin({
  activate() {
    // nothing to bind: the kind is a static export, and the map asks for no command, surface or behavior
  },
});
