#!/usr/bin/env node
// THE GPU PIECES' PAIRED RUNNER (GP-0, 2026-12-03). What do the window's own GPU surfaces cost — Chat's live faces
// on their stage, the stills, the night, the floating pieces' material — in a base build and in a change? It opens
// ONE scene of the GPU pieces' lab at a time (`packages/field-app/src/design-system/GpuLab.tsx`: a shipping view alone
// in a window, on its catalog fixture) in each arm's catalog build, a fresh Electron each launch, and reads the
// launches paired, as `perf-godview.mjs` does (L14): every round launches the base (A), the change (B) and the base
// again (A′), B between the two; the effect is the median of B − A and the null arm the median of A′ − A
// (`perf-gpu-pieces-method.mjs`). Out of CI: it wants this Mac's GPU.
//
//   node scripts/perf-gpu-pieces.mjs [--a <root>] [--b <root>] [--scenes "chat?state=thread,chat,chrome"]
//     [--rounds 5] [--seconds 8] [--warm 3] [--size 1440x900] [--window offscreen|shown] [--fps 60] [--scale 2]
//     [--out <dir>] [--label <text>] [--no-build] [--electron <binary>] [--profile] [--b-query <text>]
//
// One root (the default: this checkout as both arms) is the A/A: the run IS the null arm. `--b-query` (LG-2b,
// 2026-12-06) appends its text to every scene's query in the change's (B) launches alone, so one build is read against
// itself: `--scenes "glass?pan=1&by=lens" --b-query "&by=frame"` reads the glass drawn by the desk's frame against the
// browser's lens over the same desk, the base's launches (A and A′) the lens's. Each root is built first
// (`pnpm --filter @vibefield/electron-shell build:design` in that checkout, the catalog's own build); `--no-build`
// reads the builds as they stand. Both arms run on THIS checkout's Electron, so only the page differs; `--electron`
// names another by its binary's path, for a host where the lab is laid as files with no install of its own (GP-9: the
// scripts, and each arm's built catalog under `<root>/.vibefield/studio/catalog-renderer`).
//
// The window is offscreen by default (never on the display, never focused; its frames pinned at `--fps`, its pixel
// density at `--scale`): there the main thread's rows and the canvas rows are true and the compositor's are not the
// display's. `--window shown` puts the window on the display, never focused, at the display's own rate: the rows to
// read for what the GPU process and the compositor do. Say so before a shown run on a Mac someone is using.
//
// `--profile` (GP-9) records a CPU profile of each A and B launch's span beside the run (`<scene>-<arm>-r<round>
// .cpuprofile`): where the main thread's time goes. Such a run is for the profiles; its table is slower by the
// sampling and is no verdict.
//
// A scene is `name` or `name?query` (the lab's own: `state=` for Chat's plate, `theme=dark`, `faces=flat`, the desk's
// `marks=` and `load=`, the glass scene's `pan=1` and `by=`). Every launch's line in `runs.jsonl` says how long before
// it the person last touched the Mac (`idleS`, and `idleEndS` after it): a shown window takes no pointer, and the line
// says whether anyone was there.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureElectronBinary } from "./electron-binary.mjs";
import {
  detailRates,
  launchMetrics,
  launchSearch,
  roundOrder,
  sceneRows,
  sceneTable,
} from "./perf-gpu-pieces-method.mjs";

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MAIN = join(HERE, "scripts", "perf-gpu-pieces-main.cjs");
const CATALOG = join(".vibefield", "studio", "catalog-renderer", "design-system.html");

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 || args[at + 1] === undefined ? fallback : args[at + 1];
};
const flag = (name) => args.includes(`--${name}`);

const rootA = resolve(option("a", HERE));
const rootB = resolve(option("b", rootA));
const scenes = option("scenes", "chat?state=thread,chat,chrome").split(",").filter(Boolean);
const rounds = Number(option("rounds", "5"));
const seconds = Number(option("seconds", "8"));
const warm = Number(option("warm", "3"));
const [width, height] = option("size", "1440x900").split("x").map(Number);
const windowMode = option("window", "offscreen") === "shown" ? "shown" : "offscreen";
const fps = Number(option("fps", "60"));
const scale = Number(option("scale", "2"));
const label = option("label", "");
const bQuery = option("b-query", "");
const out = resolve(
  option(
    "out",
    join(HERE, ".vibefield", "perf-gpu-pieces", new Date().toISOString().replace(/[:.]/g, "-")),
  ),
);

const load = () =>
  spawnSync("sysctl", ["-n", "vm.loadavg"], { encoding: "utf8" }).stdout.trim() || "unknown";
/** Seconds since the person's last input (the HID system's idle time), or null where it cannot be read. GP-9
 * (2026-12-04): a shown run on a Mac someone is using is read beside this, launch by launch. */
const idleSeconds = () => {
  const out = spawnSync("ioreg", ["-c", "IOHIDSystem"], { encoding: "utf8" }).stdout ?? "";
  const nanos = /"HIDIdleTime" = (\d+)/.exec(out)?.[1];
  return nanos === undefined ? null : Math.round(Number(nanos) / 1e9);
};
const head = (root) =>
  spawnSync("git", ["-C", root, "rev-parse", "--short", "HEAD"], {
    encoding: "utf8",
  }).stdout.trim();

function build(root) {
  console.log(`build: the catalog in ${root}`);
  const built = spawnSync("pnpm", ["--filter", "@vibefield/electron-shell", "build:design"], {
    cwd: root,
    stdio: "inherit",
  });
  if (built.status !== 0) throw new Error(`the catalog's build failed in ${root}`);
}

const roots = { a: rootA, b: rootB, a2: rootA };
if (!flag("no-build")) for (const root of new Set([rootA, rootB])) build(root);
for (const root of new Set([rootA, rootB])) {
  if (!existsSync(join(root, CATALOG)))
    throw new Error(`${join(root, CATALOG)} is not built: run without --no-build`);
}

const electron = option("electron", undefined) ?? ensureElectronBinary(HERE).binary;
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "vf-gpu-pieces-"));
let launches = 0;

/** One launch of one scene in one arm: its metrics, or null where it gave no answer. */
function launch(arm, scene, round) {
  launches += 1;
  const [name] = scene.split("?");
  const job = join(work, `job-${launches}.json`);
  const result = join(work, `result-${launches}.json`);
  writeFileSync(
    job,
    JSON.stringify({
      page: join(roots[arm], CATALOG),
      search: launchSearch(scene, arm, bQuery),
      profile: join(work, `profile-${launches}`),
      window: windowMode,
      width,
      height,
      fps,
      scale,
      warmMs: warm * 1000,
      measureMs: seconds * 1000,
      watchdogMs: (warm + seconds) * 1000 + 30_000,
      result,
      // the first round's picture of each arm, so a reader sees what was measured
      ...(round === 1 && arm !== "a2" ? { capture: join(out, `${name}-${arm}.png`) } : {}),
      ...(flag("profile") && arm !== "a2"
        ? { cpuProfile: join(out, `${name}-${arm}-r${round}.cpuprofile`) }
        : {}),
    }),
  );
  const at = load();
  const idleAt = idleSeconds();
  // Electron as itself, whatever the shell that runs this says
  const { ELECTRON_RUN_AS_NODE: _asNode, ...env } = process.env;
  const ran = spawnSync(electron, [MAIN], {
    env: { ...env, VF_GPU_PIECES_JOB: job },
    encoding: "utf8",
  });
  const read = existsSync(result)
    ? JSON.parse(readFileSync(result, "utf8"))
    : { error: "no result" };
  // a page that threw, or whose scene is gone, draws nothing: its figures are the floor's, never the scene's
  const raw =
    read.error === undefined && (read.mounted === false || (read.errors?.length ?? 0) > 0)
      ? {
          error: `the page ${read.mounted === false ? "lost its scene" : "logged an error"}: ${read.errors?.[0] ?? "nothing in its console"}`,
        }
      : read;
  const line = {
    scene,
    round,
    arm,
    load: at,
    idleS: idleAt,
    idleEndS: idleSeconds(),
    exit: ran.status,
  };
  if (raw.error !== undefined) {
    console.log(`  ${scene} round ${round} ${arm}: NO ANSWER (${raw.error})`);
    return { ...line, error: raw.error, metrics: null };
  }
  const metrics = launchMetrics(raw);
  console.log(
    `  ${scene} round ${round} ${arm}: task ${metrics.taskMs.toFixed(1)} ms/s · renderer ${metrics.rendererCpu.toFixed(2)}% · gpu ${metrics.gpuCpu.toFixed(2)}% · ${metrics.framesPerSecond.toFixed(1)} fps · ${metrics.canvases} canvases ${metrics.canvasMegapixels.toFixed(2)} MP · load ${at}`,
  );
  return {
    ...line,
    electron: raw.electron,
    chrome: raw.chrome,
    canvases: raw.canvases,
    metrics,
    detail: detailRates(raw),
  };
}

const runs = [];
const tables = [];
console.log(
  `gpu pieces: A ${rootA} @ ${head(rootA)} · B ${rootB} @ ${head(rootB)}${bQuery === "" ? "" : ` + ${bQuery}`} · ${rounds} rounds · window ${windowMode}`,
);
for (const scene of scenes) {
  const byRound = [];
  for (let round = 1; round <= rounds; round += 1) {
    const arms = {};
    for (const arm of roundOrder(round)) {
      const ran = launch(arm, scene, round);
      runs.push(ran);
      arms[arm] = ran.metrics;
    }
    byRound.push(arms);
  }
  tables.push(sceneTable(scene, sceneRows(byRound)));
}

const versions = runs.find((run) => run.electron !== undefined);
const summary = [
  `# GPU pieces — ${rootA === rootB && bQuery === "" ? "A/A (the null arm alone)" : "base against change"}${label === "" ? "" : ` — ${label}`}`,
  "",
  `- base (A): \`${rootA}\` @ ${head(rootA)}`,
  `- change (B): \`${rootB}\` @ ${head(rootB)}${bQuery === "" ? "" : `, each scene's query and \`${bQuery}\``}`,
  `- Electron ${versions?.electron ?? "?"} (Chromium ${versions?.chrome ?? "?"}), ${option("electron", undefined) === undefined ? "this checkout's" : "the one named by --electron"}, for both arms`,
  `- window: ${windowMode} ${width}×${height}${windowMode === "offscreen" ? ` at ${fps} fps and ${scale} px a point (the compositor's rows are not the display's)` : " on the display, never focused, at the display's rate"}`,
  `- ${rounds} rounds a scene, each A · B · A′ (order turned each round); ${warm} s warm, ${seconds} s read; a fresh process a launch`,
  "- the effect is the median over rounds of B − A; it reads only where it stands clear of the largest |A′ − A|",
  "- the lab counts frames with an animation-frame callback of its own, in both arms alike",
  "",
  ...tables.flatMap((table) => [table, ""]),
].join("\n");
writeFileSync(join(out, "summary.md"), summary);
writeFileSync(join(out, "runs.jsonl"), `${runs.map((run) => JSON.stringify(run)).join("\n")}\n`);
console.log(`\n${summary}\nwritten: ${join(out, "summary.md")}`);
