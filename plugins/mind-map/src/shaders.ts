// The MIND MAP's OWN WGSL and its program: `.wgsl` FILES, which plugin-build inlines into the renderer bundle as their
// text, byte for byte. It asks the kit for the rest BY NAME: the slot's view block (`view`), the portal chain's cover
// (`portal`), the card primitives (`sdf` — its sheet and its pencil frames), the mat's light (`light` — the lamp's gobo,
// the night, the colour chain), and the desk's PEN: `hand` (`hand_ink` — the words read from an idea's glyph run and the
// face's atlas) and `marks` (`ink_marks` — its highlighters, its strikes and underlines, the selection's wash). The
// kit's text comes from the host's `ShaderText` (the desk's generated module in a browser).
//
// The reference below types the `.wgsl` imports wherever this module is compiled — in this package and in any program
// that reaches it.
/// <reference path="./wgsl.d.ts" />

import { type ComposeOptions, kitWgsl, type ShaderText } from "@vibefield/plugin-sdk/desk";
import { MapKnobs, MapPart, MapSheet } from "./record";
import SHEET_WGSL from "./sheet.wgsl";
import SHEET_PASS_WGSL from "./sheet-pass.wgsl";

// `SHEET_WGSL` — the map as a material (`sheet.wgsl`), a PURE module; `SHEET_PASS_WGSL` — the pass's ENTRY
// (`sheet-pass.wgsl`): its bindings, the vertex quad over each part, the fragment through the portal chain.
export { SHEET_PASS_WGSL, SHEET_WGSL };

/** The map pass's program: the kit's view · portal · sdf · light · hand · marks by name, then the map's records, module and entry. */
export function sheetShaders(text?: ShaderText): ComposeOptions {
  return kitWgsl(
    ["view", "portal", "sdf", "light", "hand", "marks"],
    {
      structs: [MapSheet, MapPart, MapKnobs],
      modules: [{ label: "mind-map/sheet.wgsl", text: SHEET_WGSL }],
      entry: { label: "mind-map/sheet-pass.wgsl", text: SHEET_PASS_WGSL },
    },
    text,
  );
}
