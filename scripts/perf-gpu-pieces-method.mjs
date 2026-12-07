// HOW THE GPU PIECES' LAB READS ITS RUNS (GP-0, 2026-12-03) — pure, so a test can hold it
// (`packages/electron-shell/test/gpu-pieces-perf-method.test.ts`); `perf-gpu-pieces.mjs` runs the launches and writes
// what these make of them.
//
// The method is `perf-godview.mjs`'s (L14): a round launches the base (A), the change (B) and the base again (A′),
// each a fresh process. The effect is the median over rounds of B − A; the null arm is the median of A′ − A, read the
// same way in the same session, and an effect no larger than the null arm's own spread is weather. No absolute
// figure is a verdict: a loaded Mac moves every one of them.

/** The metrics a launch reports, in the summary's order: its key, its words, its unit, and the digits it is said to. */
export const GPU_PIECES_METRICS = [
  ["taskMs", "main thread, all tasks", "ms/s", 1],
  ["scriptMs", "main thread, script", "ms/s", 1],
  ["layoutStyleMs", "main thread, layout and style", "ms/s", 1],
  ["rendererCpu", "renderer process", "% of a core", 2],
  ["gpuCpu", "GPU process", "% of a core", 2],
  ["framesPerSecond", "frames a second", "", 1],
  ["frameP95Ms", "frame interval, p95", "ms", 1],
  // GP-9 (2026-12-04): a scene's own counts, where it keeps any (the desk scene's): what it DREW in the span, beside
  // what the drawing cost. A scene that counts nothing says "—".
  ["deskFrames", "the desk's frames a second", "", 1],
  ["keptFrames", "of them from its kept copy", "", 1],
  ["marksDraws", "the marks' draws a second", "", 1],
  ["loopSteps", "the loop's steps a second", "", 1],
  ["canvases", "canvases shown", "", 0],
  ["canvasMegapixels", "canvas backing store", "megapixels", 2],
];

/** The middle of a list of numbers; null for none. */
export function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** A launch's page query: the lab's scene by name, the scene's own query, and in the change's arm alone (B) the
 * runner's `--b-query` appended to it (LG-2b, 2026-12-06: one build read against itself — the lab reads a name given
 * twice at its last). `scene` is `name` or `name?query`. */
export function launchSearch(scene, arm, bQuery = "") {
  const at = scene.indexOf("?");
  const name = at === -1 ? scene : scene.slice(0, at);
  const query = at === -1 ? "" : scene.slice(at + 1);
  const extra = arm === "b" ? bQuery.replace(/^[?&]+/u, "") : "";
  return [`lab=${name}`, query, extra].filter((part) => part !== "").join("&");
}

/** The order a round launches its arms in: B always between two launches of its base (L14). */
export function roundOrder(round) {
  return round % 2 === 1 ? ["a", "b", "a2"] : ["a2", "b", "a"];
}

/**
 * One scene's rows: for each metric the base's and the change's medians, the paired effect (the median over rounds of
 * B − A), the null arm (the median of A′ − A) and its spread (the largest |A′ − A| of any round), and whether the
 * effect stands clear of that spread. `rounds` is `[{ a, b, a2 }]`, each arm a launch's metrics.
 */
export function sceneRows(rounds) {
  return GPU_PIECES_METRICS.map(([key, words, unit, digits]) => {
    const of = (arm) => rounds.map((round) => round[arm]?.[key]).filter(Number.isFinite);
    const paired = (x, y) =>
      rounds
        .map((round) => [round[x]?.[key], round[y]?.[key]])
        .filter(([p, q]) => Number.isFinite(p) && Number.isFinite(q))
        .map(([p, q]) => p - q);
    const effects = paired("b", "a");
    const nulls = paired("a2", "a");
    const effect = median(effects);
    const spread = nulls.length === 0 ? null : Math.max(...nulls.map(Math.abs));
    return {
      key,
      words,
      unit,
      digits,
      base: median(of("a")),
      change: median(of("b")),
      effect,
      nullArm: median(nulls),
      spread,
      clear: effect !== null && spread !== null && Math.abs(effect) > spread,
    };
  });
}

const said = (value, digits) => (value === null ? "—" : value.toFixed(digits));
const signed = (value, digits) =>
  value === null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(digits)}`;

/** A scene's rows as a markdown table. */
export function sceneTable(scene, rows) {
  const lines = [
    `### ${scene}`,
    "",
    "| measure | base | change | change − base (paired) | base − base (null arm, largest) | reads |",
    "|---|---|---|---|---|---|",
  ];
  for (const row of rows) {
    const unit = row.unit === "" ? "" : ` ${row.unit}`;
    const percent =
      row.effect !== null && row.base !== null && row.base !== 0
        ? ` (${signed((row.effect / row.base) * 100, 0)}%)`
        : "";
    lines.push(
      `| ${row.words} | ${said(row.base, row.digits)}${unit} | ${said(row.change, row.digits)}${unit} | ${signed(row.effect, row.digits)}${percent} | ${said(row.spread, row.digits)} | ${row.effect === null ? "not read" : row.clear ? "clear of the null arm" : "inside the null arm"} |`,
    );
  }
  return lines.join("\n");
}

/** A scene's further counts (GP-9): every name its `detail` holds at the span's end, as a rate over the span; a name
 * the first read lacks counts from zero. For the run's own lines: what woke a desk, by reason. */
export function detailRates(raw) {
  const from = raw.counts?.before?.detail ?? {};
  const to = raw.counts?.after?.detail ?? {};
  const rates = {};
  for (const [name, value] of Object.entries(to)) {
    const first = Number.isFinite(from[name]) ? from[name] : 0;
    if (Number.isFinite(value)) rates[name] = (value - first) / raw.seconds;
  }
  return rates;
}

/** What a launch's raw reads come to: per-second and per-core figures over the measured span. */
export function launchMetrics(raw) {
  const seconds = raw.seconds;
  const perSecond = (key) => ((raw.after[key] - raw.before[key]) * 1000) / seconds;
  const intervals = [...raw.frameIntervals].sort((a, b) => a - b);
  const p95 = intervals.length === 0 ? null : intervals[Math.floor(0.95 * (intervals.length - 1))];
  const shown = raw.canvases.filter((canvas) => canvas.shown);
  // a scene's own counts (GP-9): a rate where both reads hold a number, else nothing
  const counted = (key) => {
    const from = raw.counts?.before?.[key];
    const to = raw.counts?.after?.[key];
    return Number.isFinite(from) && Number.isFinite(to) ? (to - from) / seconds : null;
  };
  return {
    taskMs: perSecond("TaskDuration"),
    scriptMs: perSecond("ScriptDuration"),
    layoutStyleMs: perSecond("LayoutDuration") + perSecond("RecalcStyleDuration"),
    rendererCpu: raw.cpu.renderer,
    gpuCpu: raw.cpu.gpu,
    framesPerSecond: raw.frameIntervals.length / seconds,
    frameP95Ms: p95,
    deskFrames: counted("deskFrames"),
    keptFrames: counted("keptFrames"),
    marksDraws: counted("marksDraws"),
    loopSteps: counted("loopSteps"),
    canvases: shown.length,
    canvasMegapixels: shown.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0) / 1e6,
  };
}
