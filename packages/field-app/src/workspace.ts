// The workspace chunk (ESR slice 4; design-03 §4.3 v0.3): everything heavy —
// ICE, three, loro, plugins, HUD, panels — behind ONE dynamic seam. The splash
// bundle stays tiny; the boot machine eagerly imports this right after first
// paint and the reveal gates on it plus document warmth. Nothing outside the
// boot layer may import this module statically (that would drag the world back
// into the initial graph — the bundle assertion enforces it).
import { setSparkFaceLog } from "@vibefield/design-kit/spark-face";
import { getRendererLogger } from "./logging";

export { FielddProvider } from "@vibefield/fieldd-client/react";
export { DocManager } from "./doc-manager";
export { FieldView } from "./field";
// 2026-12-16: the window's connection, for the pictures its boards hold (fieldd keeps them).
export { configureDeskPictures } from "./field/desk/desk-pictures";
// P8b-3: the staged loader lives behind this seam too — it imports the plugin
// host, which is workspace weight, and the boot machine reaches it the same way
// it reaches DocManager (through the module it already dynamically imported).
export { prepareFieldPlugins } from "./field-engine";
// TP-S3/G23: bootstrap config is applied only after this heavy chunk lands, so
// the splash bundle does not pull the terminal worker/runtime into first paint.
export { configureTerminalPool } from "./terminal/pool";
// 2026-12-19: what the window's own storage keeps of one person, forgotten once at the Setup Assistant's gate for a
// person who stands where a deleted one stood. Behind this seam so the splash bundle carries none of it.
export { forgetPersonBefore } from "./window-leftovers";

// GP-5b (2026-12-03): the spark faces say here, once, why they are the flat star — no WebGPU, the worker or its pipeline
// refused, the device lost twice within ten seconds (DESIGN.md §2.10). The faces render behind this chunk, so the door
// is set before the first one asks.
setSparkFaceLog((event, message) =>
  getRendererLogger().child({ component: "spark-face" }).warn(event, message),
);
