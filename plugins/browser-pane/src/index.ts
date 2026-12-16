// `@vibefield/plugin-browser-pane` — VibeField's browser pane as a plugin: the MANIFEST (host-read, authoring-emitted),
// the renderer MODULE, and the kind's own surface for tests. The host builds the object from the manifest (§12.2) and the
// kind from the export the manifest names — never from anything else exported here.
export * from "./address";
export * from "./device";
export * from "./devices";
export { chordOf, createPaneHand, handOf, type PaneHand, type PaneHandStats } from "./hand";
export * from "./head";
export {
  BADGE_MASK_MARGIN,
  badgeMasks,
  createFaviconPictures,
  cutBadge,
  decodeFavicon,
  drawHead,
  FAVICON_PICTURES_MAX,
  type HeadContext,
  headBitmap,
  headRaster,
  type LaidBadge,
} from "./head-canvas";
export {
  packRuns,
  type StillHead,
  type StillNotice,
  stillBadge,
  stillHead,
  stillNotice,
  stillSplit,
  unpackHead,
  unpackNotice,
} from "./head-still";
export * from "./home";
export * from "./ids";
export * from "./kind";
export * from "./law";
export * from "./layout";
export * from "./live";
export {
  createPaneLocal,
  type PaneExtent,
  type PaneHandDoors,
  type PaneLocal,
} from "./local";
export { browserPaneManifest } from "./manifest";
export * from "./notice";
export {
  drawNotice,
  drawReadout,
  type NoticeContext,
  noticeBytes,
  wrapTwo,
} from "./notice-canvas";
export { browserPane } from "./object";
export { PageTexture } from "./page";
export { PAGE_REMAKE_MS, PanePass, type PaneStats, PaneSurface } from "./pass";
export * from "./profile";
export { default as browserPaneRenderer } from "./renderer";
export * from "./shaders";
export { GLOBE, GLOBE_SHARE, PAGE_TEXELS_MAX, pageTexels, startPage } from "./start-page";
export * from "./theme";
