import { BrowserWindow, screen } from "electron";
import { APP_ENTRY_URL } from "./app-protocol";
import { isSmokeLike, keepsFramesWhenCovered, type ShellMode } from "./modes";
import { HEAD_LIGHTS, hasInsetLights } from "./window-lights";
import {
  assertSecurePreferences,
  drawingPreferences,
  mainWindowPreferences,
  webPreferences,
} from "./window-policy";

// Runtime window construction (ESR §5.2.2–5.2.3): ALL BrowserWindow creation
// flows through here with the one web-preferences policy. The registry lives in
// window-policy.ts (pure, testable).

/** darwin outside test modes: fill the primary work area with inset traffic
 * lights. Applied HERE per window — never via a global browser-window-created
 * listener that would mutate every future window indiscriminately (§5.2.3).
 * The lights are built on the head's axis; `window-lights.ts` owns that
 * position and the one they take while Godview's deck is maximized. */
export function createMainWindow(opts: {
  mode: ShellMode;
  preloadPath: string;
  show: boolean;
  iconPath?: string | null;
  /** MV-3c — offscreen rendering, for a lab window that is never shown (the
   * Godview perf lab and capture, M31/M32); every other window leaves it unset */
  offscreen?: { deviceScaleFactor: number } | undefined;
}): BrowserWindow {
  const fillWorkArea = hasInsetLights(process.platform, opts.mode);
  const win = new BrowserWindow({
    titleBarStyle: fillWorkArea ? "hiddenInset" : "default",
    // conditional spread: exactOptionalPropertyTypes forbids an explicit undefined
    ...(fillWorkArea ? { trafficLightPosition: { ...HEAD_LIGHTS } } : {}),
    width: 1180,
    height: 780,
    // SA-13 (2026-12-25; DESIGN.md §8 "Godview's head — Stories"): the smallest window the head and a spark's chat are
    // drawn for. A smoke or a lab makes its own window smaller.
    ...(isSmokeLike(opts.mode) ? {} : { minWidth: 920, minHeight: 520 }),
    show: opts.show,
    title: "VibeField",
    ...(opts.iconPath ? { icon: opts.iconPath } : {}),
    // The pre-paint is `--vf-field-ground` (DESIGN.md §2.1, #04050F), the first face's ground (track FG); main
    // can't read CSS, so this is its named projection (FG-D25, UI_SYSTEM.md), held equal by wearing-the-mat.
    backgroundColor: "#04050f",
    // DK-11: a mode that counts a covered window's frames keeps its page visible when covered (window-policy.ts);
    // MV-3c: a lab window that is never shown renders offscreen
    webPreferences: assertSecurePreferences({
      ...mainWindowPreferences(opts.preloadPath, keepsFramesWhenCovered(opts.mode, process.argv)),
      ...(opts.offscreen !== undefined ? { offscreen: opts.offscreen } : {}),
    }),
  });
  if (fillWorkArea) win.setBounds(screen.getPrimaryDisplay().workArea);
  // Dev opens the tools by default (James, 2026-08-02) — detached, so the
  // canvas keeps its geometry. Every other mode stays clean.
  if (opts.mode === "dev") win.webContents.openDevTools({ mode: "detach" });
  return win;
}

/** Hardened non-product renderer factory. Capability comes from its preload;
 * the factory permits presentation and session selection only. */
export function createHostAuxiliaryWindow(opts: {
  title: string;
  preloadPath: string;
  partition: string;
  width: number;
  height: number;
  backgroundColor: string;
  show: boolean;
}): BrowserWindow {
  return new BrowserWindow({
    title: opts.title,
    width: opts.width,
    height: opts.height,
    show: opts.show,
    backgroundColor: opts.backgroundColor,
    webPreferences: assertSecurePreferences({
      ...webPreferences(opts.preloadPath),
      partition: opts.partition,
    }),
  });
}

/** AP-2 (2026-12-03) — the dealt icons' drawing window (DESIGN.md §8 "The dealt icon"): never shown, unfocusable, on
 * the app's own session (where the app's origin and its content policy are served), with no preload. It loads the
 * drawing document and nothing else, draws while hidden, and is closed when its drawings are done. */
export function createDealtIconWindow(): BrowserWindow {
  return new BrowserWindow({
    show: false,
    frame: false,
    focusable: false,
    resizable: false,
    skipTaskbar: true,
    width: 64,
    height: 64,
    paintWhenInitiallyHidden: true,
    webPreferences: assertSecurePreferences(drawingPreferences()),
  });
}

/** VT-2 (track VT, 2026-11-24) — the Vitals window (DESIGN.md §8 "Vitals"): a second window of the app's own, in
 * every build. It stands on the app's own session, where the app's origin and its content policy are served; what
 * it may do comes from its preload alone, which hands it one read-only stream and no daemon token. */
export function createVitalsWindow(opts: { preloadPath: string; show: boolean }): BrowserWindow {
  return new BrowserWindow({
    title: "Vitals",
    width: 1080,
    height: 720,
    // the list is 360 wide, and the lanes' heads need the rest to say their legend on one line
    minWidth: 920,
    minHeight: 420,
    show: opts.show,
    // The pre-paint is `--vf-godview-dark-monitor-bg` (DESIGN.md §2.7, #0A0A0A), the control room's ground; main
    // can't read CSS, so this is its named projection (UI_SYSTEM.md), held equal by field-app's vitals.test.tsx.
    backgroundColor: "#0a0a0a",
    webPreferences: assertSecurePreferences(webPreferences(opts.preloadPath)),
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Production loads the app's OWN origin; dev polls the Vite server up.
 *
 * `loadFile()` is gone (ESP §8.3 stage F2): a `file:` document is why
 * `GrantFileProtocolExtraPrivileges` had to stay on, and it also cannot host an
 * ES-module graph without that privilege. Serving the same directory over
 * `vibefield-app://shell` gives the renderer a real, single origin — which is
 * what makes CSP `'self'` a precise statement — and let the fuse close.
 *
 * Smoke-canvas takes this path too, deliberately: it means the custom origin is
 * exercised on every `pnpm smoke:canvas`, not only when someone builds a package.
 *
 * `search` adds a harness's own doors to the production URL (DK-5: `smoke:canvas`'s
 * relaunch-heal row loads `deskRefuseFirstDevice=1`); nothing but a smoke passes one.
 *
 * One door rides the launch environment instead, in every mode, a packaged app's
 * production included (item 567, 2026-11-19): `VF_SIMULATOR_PREVIEW_BATCHING` "0"
 * or "1" sets `simulatorPreviewBatch`, the simulator preview's batching turned off
 * or forced on (unset, it is automatic). It changes smoothness only, and a launch
 * from Finder carries none; windows-branding.test.ts holds it in production and dev. */
export async function loadRenderer(
  win: BrowserWindow,
  mode: ShellMode,
  viteUrl: string,
  search: Readonly<Record<string, string>> = {},
): Promise<void> {
  const url = new URL(mode === "dev" ? viteUrl : APP_ENTRY_URL);
  const previewBatch = process.env["VF_SIMULATOR_PREVIEW_BATCHING"];
  if (previewBatch === "0" || previewBatch === "1") {
    url.searchParams.set("simulatorPreviewBatch", previewBatch);
  }
  if (mode !== "dev") {
    if (mode === "smoke-godview" || mode === "terminal-perf-lab" || mode === "godview-perf-lab") {
      url.searchParams.set("godviewMarkers", "1");
    }
    for (const [key, value] of Object.entries(search)) url.searchParams.set(key, value);
    // MV-0 — the Godview perf lab: the probe + player bridges (`lab-bridge.ts`)
    // and the replay door in place of the live subscriptions (`door-instruments.ts`)
    if (mode === "godview-perf-lab") {
      url.searchParams.set("godviewPerf", "1");
      url.searchParams.set("godviewReplay", "1");
      // MV-5 — a lab launch asked for the dev server's renderer (the SIGTRAP
      // probe's dev run: the swarm's worker served by Vite), with the same switches
      if (process.env["VF_GODVIEW_LAB_RENDERER"] === "dev") {
        const dev = new URL(viteUrl);
        for (const [key, value] of url.searchParams) dev.searchParams.set(key, value);
        await win.loadURL(dev.href);
        return;
      }
    }
    await win.loadURL(url.href);
    return;
  }
  const devUrl = url.href;
  for (let i = 0; i < 40; i++) {
    try {
      await win.loadURL(devUrl);
      return;
    } catch {
      await sleep(500); // vite still booting
    }
  }
  throw new Error("vite dev server never came up");
}
