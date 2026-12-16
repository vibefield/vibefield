// A spark's face (DESIGN.md §2.10) — the kit's `./spark-face` entry. Pure at import: the engine is
// loaded by the first face that mounts (./engine.ts).
export {
  bakeFlatStars,
  createDrivenStage,
  type DrivenFace,
  type DrivenStage,
  type FlatStarBake,
  type FlatStarBakeOptions,
  type FlatStarBakeStage,
} from "./driven";
export {
  loadSparklings,
  SPARK_FRAME,
  type Sparklings,
  type SparkPalette,
  sparkFaceScale,
} from "./engine";
export { type FlatStarShape, flatStar } from "./flat-star";
export { type SparkFaceLog, setSparkFaceLog } from "./gpu/stage-client";
export {
  SparkHatch,
  type SparkHatchHandle,
  type SparkHatchProps,
  type SparkHatchSky,
  skyPointOf,
} from "./hatch";
export {
  lendNight,
  NIGHT_EASE_OUT_S,
  NIGHT_REST_AFTER_S,
  type NightEngine,
  type NightHandle,
  type NightLend,
  nightRestRate,
  nightRestTarget,
  SparkNight,
  type SparkNightProps,
  startNight,
} from "./night";
export {
  type FlatStarFigure,
  flatStarFigure,
  type SparkPicture,
  sparkPicture,
} from "./picture";
export {
  SparkFace,
  type SparkFaceProps,
  SparkFaceRenderer,
  type SparkFaceRendering,
  useSparklings,
} from "./SparkFace";
export { SparkStage, type SparkStageProps } from "./stage";
export {
  SPARK_NEEDS_YOU,
  SPARK_REST,
  SPARK_STATUSES,
  type SparkMood,
  type SparkStatus,
  sparkStatusWord,
} from "./statuses";
export { FREE_FACE_ROOM, type StillFace, stillKey } from "./stills";
