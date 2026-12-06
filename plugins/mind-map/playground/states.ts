// Playground states — object type → state name → the props that state draws. The SDK's kind-conformance harness
// (`pnpm playground plugins/mind-map`, and test/kind.test.ts) validates each state's props against the manifest's
// declared schema FIRST, then drives the kind through it in every mode it declares (idle, selected, held, open,
// contained) at every zoom the desk's LOD names, WITH the product's palette (the map's ink is the host's pens).
//
// A still draws each state as ONE object at the size a new map spawns at, so a map bigger than that sheet is drawn
// smaller inside it (the kind's rule for a map whose size is not written yet): the stills witness that the program
// compiles and draws by day and by night, not how a map reads at its own size.
//
// Authoring-time only: this directory never enters a `.vfplugin`, the same way `scripts/` and `test/` do not.
import { encodeMap, fromOutline } from "../src/model";

const cell = (outline: string, seed: number): string => encodeMap(fromOutline(outline, seed));

/** A small map: a centre, three branches, leaves in lists, a keeper. */
const SMALL = `plan
  first
    read
    ask
    -
    try*
  second
    build
    test
  third`;

export default {
  "vibefield.mind-map": {
    // a new map, blank
    default: {},
    // a tree of long curves, a colour a branch (what a new map starts as)
    tree: { map: cell(SMALL, 7), seed: 7 },
    // the same ideas as a web of words round the centre, joined by lines
    web: { map: cell(SMALL, 7), seed: 7, shape: "web" },
    // one ink, a line each leaf, in the felt pen
    ink: { map: cell(SMALL, 7), seed: 7, colour: "ink", leaves: "each", pen: "felt" },
    // a branch folded away: its count stands under it
    folded: { map: cell("plan\n  + first\n    read\n    ask\n  second*\n  third", 3), seed: 3 },
  },
};
