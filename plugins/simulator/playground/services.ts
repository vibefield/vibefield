// The services a still lends a state (apps/plugin-playground `src/services-stills.ts`, BP-S5a's door). WO-5 (2026-11-27):
// the `covered` state is a phone on a desktop it does not live on (DESIGN.md §8 "An object that lives on another desktop"),
// so its still is lent the desk's homes (`DESK_HOMES`) saying so: it lives on the Mac mini, which is online.
//
// PK-4 (2026-12-16; MK-S6): a state whose phone is UNSET (no device chosen for it, on the desktop it lives on), and the
// pack's own PICTURE (`plugin-playground --picture` asks by the name "picture"; playground/picture.ts lays unset phones), is lent the
// words' raster (`WORDS_RASTER`) the product's DOM half lends, drawn here on a Node canvas: the product's own `drawWords`
// (notice-canvas.ts) in the Mac's system font, registered from its file. So its still shows the Apple logo as the product
// draws it at run time, and no raster of the logo is committed: the package carries no picture of it. Where that file will
// not register (another OS), nothing is lent and the phone's screen stays dark. Every other state is lent nothing, and is
// drawn as it always was.
//
// Authoring-time only: this directory never enters a `.vfplugin`, the same way `scripts/` and `test/` do not.
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { DESK_HOMES, type DeskHomes, service } from "@vibefield/plugin-sdk/desk";
import { bindingOf } from "../src/binding";
import { SIMULATOR_TYPE } from "../src/ids";
import { WORDS_RASTER, type WordsRaster } from "../src/notice";
import { drawWords, type WordsContext, wordsBytes } from "../src/notice-canvas";
import states from "./states";

/** Where the covered phone lives, as the roster names it. */
export const COVERED_HOME = { device: "fixture-mac-mini", name: "Mac mini", online: true } as const;

/** The desk's homes on a desktop the phone does not live on: it lives on the Mac mini, and nothing of it is kept here. */
export const elsewhereHomes: DeskHomes = {
  livesHere: () => false,
  homeOf: () => COVERED_HOME,
  homeProps: () => undefined,
  setHomeProps: async () => {
    throw new Error("the phone does not live on this desktop");
  },
  subscribe: () => () => {},
};

/** The Mac's system font, as a file: the face the product's renderer sets the logo in (`-apple-system`), and the family the
 * Node canvas registers it under. */
const SYSTEM_FONT = "/System/Library/Fonts/SFNS.ttf";
const SYSTEM_FAMILY = "SFNS";

let made: WordsRaster | null | undefined;

/** The words' raster a still is lent: `drawWords` on one Node canvas, in the system font — made once, or null where the
 * font's file will not register. */
function systemRaster(): WordsRaster | undefined {
  if (made === undefined) {
    if (GlobalFonts.registerFromPath(SYSTEM_FONT, SYSTEM_FAMILY) === null) made = null;
    else {
      const canvas = createCanvas(1, 1);
      const ctx = canvas.getContext("2d") as unknown as WordsContext;
      made = {
        notice(spec) {
          const drawn = drawWords(canvas, ctx, spec, SYSTEM_FAMILY);
          return drawn === undefined
            ? undefined
            : { ...drawn, bytes: wordsBytes(ctx, drawn.width, drawn.height) };
        },
      };
    }
  }
  return made ?? undefined;
}

/** The states whose phone is unset: no binding, and not the covered one (it lives on another desktop). */
const UNSET = new Set(
  Object.entries(states[SIMULATOR_TYPE] ?? {})
    .filter(([state, props]) => state !== "covered" && bindingOf(props) === undefined)
    .map(([state]) => state),
);

export default (state: string) => {
  if (state === "covered") return [service(DESK_HOMES, elsewhereHomes)];
  const raster = state === "picture" || UNSET.has(state) ? systemRaster() : undefined;
  return raster === undefined ? [] : [service(WORDS_RASTER, raster)];
};
