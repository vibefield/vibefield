// GP-0 (2026-12-03) — perf-gpu-pieces.mjs's launch, the Electron main it runs: ONE window on one scene of the GPU
// pieces' lab (`packages/field-app/src/design-system/GpuLab.tsx`, the catalog's page with `?lab=`), warmed, then read
// over a span, then gone. A profile of the run's own; never the app's. Run alone it does nothing useful.
//
// The job (written by the runner): `$VF_GPU_PIECES_JOB` names a JSON file — { page, search, profile, window:
// "offscreen" | "shown", width, height, fps, scale, warmMs, measureMs, watchdogMs, result, capture? (a PNG of the window at
// the span's end), cpuProfile? (a CPU profile of the span, GP-9) }. The answer, at `result`:
// { electron, chrome, window, seconds, before, after (CDP `Performance.getMetrics`, seconds), cpu: { renderer, gpu }
// (% of a core over the span, from `app.getAppMetrics`), frameIntervals (ms, the page's own animation frames),
// canvases: [{ width, height, cssWidth, cssHeight, shown, name }], mounted, errors }.
//
// A page that threw is no measurement (GP-5c, 2026-12-04: a change that blanked the scene read as the lab's floor):
// the answer carries `errors`, the page's uncaught errors and error-level console lines, and `mounted`, whether the
// scene stands in the page at the span's end; the runner refuses a launch with either wrong.
//
// What reading costs, said once: the page's frames are counted by an animation-frame callback of the lab's own, so a
// scene that would ask for no frame is asked for one each frame here, in both arms alike.
"use strict";

const { readFileSync, writeFileSync } = require("node:fs");
const { app, BrowserWindow } = require("electron");

const jobFile = process.env.VF_GPU_PIECES_JOB;
if (!jobFile) {
  console.error("gpu pieces lab: VF_GPU_PIECES_JOB names no job; run scripts/perf-gpu-pieces.mjs");
  process.exit(2);
}
const job = JSON.parse(readFileSync(jobFile, "utf8"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const answer = (result) => writeFileSync(job.result, JSON.stringify(result));

app.setPath("userData", job.profile);
app.setPath("sessionData", job.profile);
// a window that is covered, or never shown, still draws every frame it is asked for
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-features", "MacWebContentsOcclusion");
// an offscreen window has no display to take its pixel density from: the job says it
if (job.window === "offscreen")
  app.commandLine.appendSwitch("force-device-scale-factor", String(job.scale));

setTimeout(() => {
  answer({ error: `no answer in ${job.watchdogMs} ms` });
  app.exit(3);
}, job.watchdogMs);

/** Runs in the page: start counting its animation frames. */
function countFrames() {
  const lab = { intervals: [], last: performance.now(), on: true };
  const tick = (now) => {
    lab.intervals.push(now - lab.last);
    lab.last = now;
    if (lab.on) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.vfGpuPiecesLab = lab;
}

/** Runs in the page: the frames counted, and every canvas as it stands. */
function readPage() {
  const lab = window.vfGpuPiecesLab;
  lab.on = false;
  const canvases = [...document.querySelectorAll("canvas")].map((canvas) => {
    const box = canvas.getBoundingClientRect();
    const style = getComputedStyle(canvas);
    return {
      width: canvas.width,
      height: canvas.height,
      cssWidth: box.width,
      cssHeight: box.height,
      shown: box.width > 0 && box.height > 0 && style.visibility !== "hidden",
      name: canvas.className || canvas.id || "canvas",
    };
  });
  // the first interval is the wait for the first frame, not a frame's own
  return {
    frameIntervals: lab.intervals.slice(1),
    canvases,
    mounted: document.querySelector(".vf-ds-gpu-lab") !== null,
  };
}

const metricsOf = (answered) =>
  Object.fromEntries(answered.metrics.map((metric) => [metric.name, metric.value]));

/** Each process kind's CPU seconds so far, summed over its processes. */
function cpuSeconds() {
  const by = { renderer: 0, gpu: 0 };
  for (const each of app.getAppMetrics()) {
    const seconds = each.cpu.cumulativeCPUUsage ?? 0;
    if (each.type === "Tab") by.renderer += seconds;
    else if (each.type === "GPU") by.gpu += seconds;
  }
  return by;
}

app.whenReady().then(async () => {
  app.dock?.hide();
  const offscreen = job.window === "offscreen";
  const window = new BrowserWindow({
    width: job.width,
    height: job.height,
    show: false,
    title: "VibeField GPU pieces lab",
    webPreferences: { offscreen, backgroundThrottling: false },
  });
  const contents = window.webContents;
  const errors = [];
  contents.on("console-message", (event) => {
    if (event.level === "error" && errors.length < 5)
      errors.push(String(event.message).slice(0, 300));
  });
  if (offscreen) contents.setFrameRate(job.fps);
  await window.loadFile(job.page, { search: job.search });
  if (!offscreen) {
    window.showInactive();
    // GP-9 (2026-12-04): a shown window takes no pointer. The person's pointer passing over it never reaches the
    // scene (a desk wakes for a pointer), and a click meant for the window behind goes to that window.
    window.setIgnoreMouseEvents(true);
  }
  contents.debugger.attach("1.3");
  if (offscreen)
    await contents.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  await contents.debugger.sendCommand("Performance.enable");
  await sleep(job.warmMs);

  await contents.executeJavaScript(`(${countFrames})()`);
  // a scene's own counts, where it keeps any (GP-9): read at both ends of the span
  const counts = () => contents.executeJavaScript("globalThis.__vfGpuLab?.counts?.() ?? null");
  const countsBefore = await counts();
  // GP-9 (2026-12-04): a CPU profile of the span where the job asks for one. A launch that is profiled is slower by
  // the sampling; its figures are for reading the profile beside, never for a verdict.
  if (job.cpuProfile) {
    await contents.debugger.sendCommand("Profiler.enable");
    await contents.debugger.sendCommand("Profiler.setSamplingInterval", { interval: 200 });
    await contents.debugger.sendCommand("Profiler.start");
  }
  const before = metricsOf(await contents.debugger.sendCommand("Performance.getMetrics"));
  const cpuBefore = cpuSeconds();
  const started = process.hrtime.bigint();
  await sleep(job.measureMs);
  const after = metricsOf(await contents.debugger.sendCommand("Performance.getMetrics"));
  const cpuAfter = cpuSeconds();
  const seconds = Number(process.hrtime.bigint() - started) / 1e9;
  if (job.cpuProfile) {
    const { profile } = await contents.debugger.sendCommand("Profiler.stop");
    writeFileSync(job.cpuProfile, JSON.stringify(profile));
  }
  const countsAfter = await counts();
  const page = await contents.executeJavaScript(`(${readPage})()`);
  if (job.capture) writeFileSync(job.capture, (await contents.capturePage()).toPNG());

  answer({
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    window: job.window,
    seconds,
    before,
    after,
    cpu: {
      renderer: ((cpuAfter.renderer - cpuBefore.renderer) / seconds) * 100,
      gpu: ((cpuAfter.gpu - cpuBefore.gpu) / seconds) * 100,
    },
    ...page,
    counts: { before: countsBefore, after: countsAfter },
    errors,
  });
  app.exit(0);
});
