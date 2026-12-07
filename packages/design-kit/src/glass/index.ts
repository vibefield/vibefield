// The liquid glass (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03, rebuilt on a lens model at LG-2a, 2026-12-06):
// the kit's `/glass` leaf. A wearer carries `GLASS_CLASS` and calls `useGlassLens` with a ref to itself; the rest is
// the material's own. LG-2b (2026-12-06): a document may be given ONE carrier (`giveGlassCarrier`), which draws a
// wearer's glass in a frame of its own and wears it as `GLASS_CARRIED_ATTRIBUTE` meanwhile. The sheet is imported by
// use-glass-lens.ts, the module that defines the class, never here: under the kit's `sideEffects` a bundler reaches a
// re-exported name past this file, and an import here was dropped from the catalog's bundle (LG-1's first capture).

export {
  GLASS_CARRIED_ATTRIBUTE,
  type GlassCarrier,
  type GlassWearer,
  giveGlassCarrier,
} from "./glass-carrier";
export {
  bezelOf,
  GLASS_INDEX,
  GLASS_LAMP,
  GLASS_RIM,
  LENS_DENSITY,
  LENS_FLAT,
  type LensMap,
  LIGHT_DENSITY,
  type LightMap,
  type LightStrengths,
  largestShift,
  lensMap,
  lightMap,
  refractShift,
  rimLight,
  roundRectEdge,
} from "./glass-optics";
export {
  acquireLens,
  acquireLight,
  GLASS_LUMINANCE,
  GUARD_STRENGTH,
  LENS_SVG_CLASS,
  type LensHandle,
  type LensSpec,
  type LightHandle,
  type LightSpec,
} from "./lens-registry";
export {
  GLASS_CLASS,
  GLASS_LENS_ATTRIBUTE,
  GLASS_LENS_PROPERTY,
  GLASS_LIGHT_PROPERTY,
  GLASS_PLAIN_ATTRIBUTE,
  GLASS_SETTLE_MS,
  glassLensSupported,
  useGlassLens,
  wearGlass,
} from "./use-glass-lens";
