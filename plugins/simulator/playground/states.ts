// Playground states (plugin spec §24.2 "every state render fixture") — object type → state name → the props that state draws.
// The SDK's kind-conformance harness (`pnpm playground plugins/simulator`, and test/kind.test.ts) validates each state's props
// against the manifest's declared schema FIRST, then drives the kind through it in every mode it declares (idle, selected,
// held, open — it opens: ICE's pick-up) at every zoom the desk's LOD names. `--still` draws each one on Dawn by day and by
// night (the faces by playground/live.ts — the plugin's fixture), held to test/still.golden.json once the first gated run
// blesses it (never by hand).
//
// Authoring-time only: this directory never enters a `.vfplugin`, the same way `scripts/` and `test/` do not.
import { SIMULATOR_TYPE, type SimulatorProps } from "../src/ids";
import { FIXTURE_MAC } from "./fixture-mac";

/** A phone of the device's own type, bound to it — the face the fixture's Mac answers for it. */
const bound = (deviceType: string, runtime: string): Partial<SimulatorProps> => ({
  model: deviceType,
  binding: { deviceType, runtime },
});

const faces: Record<string, Partial<SimulatorProps>> = Object.fromEntries(
  FIXTURE_MAC.map((d) => [d.is, bound(d.deviceType, d.runtime)]),
);

const states: Record<string, Record<string, Partial<SimulatorProps>>> = {
  [SIMULATOR_TYPE]: {
    // a new phone: the 17 Pro in its silver, bound to nothing — its screen dark, the Apple logo in the middle (PK-4,
    // 2026-12-16: lent the words' raster that draws it, playground/services.ts)
    default: {},
    // a phone made before PK-4, which keeps the finish its cell holds: its model's first, Cosmic Orange
    "cosmic-orange": { finish: "cosmic-orange" },
    // a home-button phone, unbound: its white front, the logo on its LCD, its steel-less aluminium band
    "iphone-8": { model: "com.apple.CoreSimulator.SimDeviceType.iPhone-8", finish: "silver-8" },
    // the nine honest faces, each on the device the fixture's Mac answers it for
    ...faces,
    // WO-5 (2026-11-27) — a phone on a desktop it does not live on: its own body, its screen covered, naming the Mac mini it
    // lives on (DESIGN.md §8). Its still is lent the desk's homes saying so (playground/services.ts); the harness, which
    // lends none, draws it as the phone its board says (a new one, unbound)
    covered: {},
  },
};

export default states;
