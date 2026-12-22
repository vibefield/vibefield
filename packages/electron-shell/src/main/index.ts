import { randomBytes, randomUUID } from "node:crypto";
import { accessSync, existsSync, constants as fsConstants, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { homedir, networkInterfaces, release, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  APP_INSTALL,
  APP_PREFERENCE_KEYS,
  AppPreferences,
  ArtifactListResult,
  CONTRACTS_VERSION,
  DESKTOP_APP_ID,
  DealtIconFace,
  type DesktopShellState,
  DesktopShellState as DesktopShellStateSchema,
  effectiveFaces,
  type FrameView,
  type FrameZoomAct,
  FrameZoomRequest,
  IPC_CHANNELS,
  LAYOUT,
  type ManagerExitRecord,
  PluginModuleResolution,
  releasePlatformKey,
  type ScreenshotCaptureResult,
  SHELL_BACKGROUND_RELAUNCH_ARG,
  SHELL_CLIPBOARD,
  type ShellCommand,
  ShellCommandRequest,
  type ShellExitRecord,
  SystemHealthV1,
  SystemShellAttachResult,
  type UpdateView,
  type UserRecord,
  type UsersCreateParams,
} from "@vibefield/contracts";
import { SupportBundleExportV1 } from "@vibefield/contracts/diagnostics";
import {
  awaitDeparture,
  type FielddHandle,
  type FielddSupervisor,
  tryAdopt,
} from "@vibefield/fieldd-supervisor";
import { type Logger, resolvePlatformLogRoot } from "@vibefield/logging";
import { ScreenshotTool } from "@vibefield/screenshot";
import { isQuiet, quietEnd } from "@vibefield/sound";
import { ownIdentity } from "@vibefield/trust";
import {
  canonicalRoot,
  createUser,
  ensureUsersRoot,
  mutateUsersFile,
  pendingDeletions,
  readUsersFile,
  setLastAttached,
  userRootFor,
} from "@vibefield/users";
import {
  app,
  BrowserWindow,
  ClipboardItem,
  clipboard,
  crashReporter,
  dialog,
  globalShortcut,
  MessageChannelMain,
  Notification,
  nativeImage,
  nativeTheme,
  powerMonitor,
  screen,
  session,
  shell,
  webContents,
} from "electron";
import { aboutPanelOptions } from "./about-panel";
import { applyDevelopmentDockIcon } from "./app-branding";
import { installAppMenu } from "./app-menu";
import type { AppMenuState } from "./app-menu-model";
import { PageProxy } from "./app-page-proxy";
import { installAppProtocol } from "./app-protocol";
import { appWindowPortsOver, shareBoardOf } from "./app-window-ports";
import { type AppWindowHost, createAppWindowHost } from "./app-windows";
import { ArtifactPreviewCapture, isArtifactPreviewSession } from "./artifact-preview-capture";
import { electronArtifactPreviewNative } from "./artifact-preview-native";
import { runAuditedSupportExport } from "./audited-support-export";
import { installDurableClose, prepareRendererClose } from "./close";
import { ConnectAsks, workingAgents } from "./connect-asks";
import { CrashArtifactManager, startLocalCrashReporter } from "./crash-artifacts";
import { createShellCustody } from "./custody/custody";
import { createElectronKeystore } from "./custody/keystore-electron";
import { resolveCustodyLevel } from "./custody/level";
import { probeResidentPair } from "./custody/resident-probe";
import {
  createDealtIconInstaller,
  type DealtIconInstaller,
  fielddDealer,
} from "./dealt-icons/mac-icon";
import { DealtIconPainter } from "./dealt-icons/painter";
import { dealtIconsDocumentUrl, openDealtIconSurface } from "./dealt-icons/surface";
import {
  DeleteAllData,
  finishDeletions,
  logsAreOurs,
  StartRemovals,
  sayUnfinished,
} from "./delete-all";
import { deletionStop } from "./delete-all-desktop";
import { createDesktopSound, type DesktopSound } from "./desktop-sound";
import { desktopDevelopmentExtension } from "./development-extension";
import { installLocalDiagnosticsPort } from "./diagnostics-port";
import { createDriveSystem } from "./drives";
import { buildSupervisor, dataRoot, sayFatalSmokeHome } from "./fieldd";
import {
  FIELDD_RECOVERY_INTENSITY,
  FielddDaemonBootFence,
  type FielddEnsure,
  FielddHandleCoordinator,
  type FielddRecoveryState,
  FielddStoppingError,
} from "./fieldd-handle-coordinator";
import { FielddLink } from "./fieldd-link";
import { HandPictures } from "./hand-pictures";
import {
  deletionAppsOf,
  type InstalledApps,
  staysOpenThroughFieldd,
  toldByFieldd,
  unavailableInstalledApps,
} from "./installed-apps";
import { startInstalledApps } from "./installed-apps/electron";
import type { AppIconPort } from "./installed-apps/ports";
import { appsStandingOutside } from "./installed-apps/record";
import type { InstalledAppSeal } from "./installed-apps/seal";
import {
  registerAppQuit,
  registerBrowserCache,
  registerBrowserDataClear,
  registerBrowserProfiles,
  registerClipboardRead,
  registerClipboardWriteImage,
  registerDeckSet,
  registerDeleteAllData,
  registerHandFile,
  registerHandKept,
  registerHandPicture,
  registerMediaGrantDoor,
  registerPictureSave,
  registerRendererReplace,
  registerScreenshotCapture,
  registerScreenshotPreview,
  registerScreenshotStillBytes,
  registerScreenshotStillKept,
  registerSimulatorSetup,
  registerSoundDoors,
  registerThemeSet,
  registerUpdateDoors,
  registerUsersRoster,
  registerUsersUpdate,
  registerVaultMaintenance,
  registerViewSet,
  registerWindowBootstrap,
  registerZoomHaptic,
} from "./ipc";
import { installLifecycle, type LifecycleFlow } from "./lifecycle";
import { LinkNoticeObserver } from "./link-notices";
import { LiveSurfaceAuthority } from "./live-surfaces/authority";
import {
  createProductionLiveSurfaceSupport,
  createRunPartitionClearer,
  endRunsOfGoneFieldd,
  type ProductionLiveSurfaceSupport,
} from "./live-surfaces/authority-production";
import {
  browserAgentPortOf,
  configureBrowserEngineIdentity,
} from "./live-surfaces/browser-electron-native";
import { engineAgentOf } from "./live-surfaces/browser-producer";
import { BrowserProfilesStore, browserProfilesDoors } from "./live-surfaces/browser-profiles";
import {
  browserProfilesPlacement,
  sayBrowserProfilesPlacement,
} from "./live-surfaces/browser-profiles-placement";
import { sweepRemovedBrowserProfiles } from "./live-surfaces/browser-profiles-sweep";
import { isGuardedBrowserSurfaceSession } from "./live-surfaces/browser-security";
import { createElectronLiveSurfaceTextureTransferApi } from "./live-surfaces/electron-texture-transfer";
import type { LiveSurfaceRuntimeAuthority } from "./live-surfaces/runtime";
import { type SimctlCallCounts, simctlCallCounts } from "./live-surfaces/simctl";
import {
  LiveSurfaceTextureForwarder,
  type LiveSurfaceTextureTransferBudget,
} from "./live-surfaces/texture-forwarder";
import { LiveSurfaceTicketTable } from "./live-surfaces/ticket-table";
import { LiveSurfaceWindowHost, liveSurfaceProductWindows } from "./live-surfaces/window-host";
import { ElectronLocalDiagnostics } from "./local-diagnostics";
import { createElectronLogging, type ElectronLogging } from "./logging";
import {
  personPathOnce,
  resolvePersonPath,
  shellIdentity,
  spawnPersonPathChild,
} from "./login-shell";
import { madeAppLocalFile } from "./made-app-local";
import { hearMainFaults } from "./main-faults";
import { MediaGrantHolder } from "./media-grant";
import {
  CHAT_NIGHT_FLAG,
  captureProbeHostResolverRules,
  firstHostAddress,
  hasQuitGate,
  isSmokeLike,
  keepsFramesWhenCovered,
  keepsGpu,
  mintsOnboarded,
  opensVitalsWithDesk,
  parseMode,
  rendererPolicyMode,
  smokeSimctlDeveloperDir,
} from "./modes";
import { NeedsNoticeObserver } from "./needs-notices";
import { createOwnerCheck } from "./owner-check";
import { pagesWitnessAsked } from "./pages/broker/index";
import { composePages, type PagesComposition, pagesEngineOf } from "./pages/compose";
import { agentInput } from "./pages/endpoint/input";
import { makeBridgeWss } from "./pages/endpoint/wss";
import { deletionWaits, ejectWaits, type PairHolders, vaultDoorWaits } from "./pair-holders";
import { readCensus, requestConsentedStop } from "./pair-stop";
import { localDay } from "./picture-save-door";
import { installPluginProtocol } from "./plugin-protocol";
import { RendererPluginProvenanceCatalog } from "./plugin-provenance";
import { createQuitGate, type QuitGate, type QuitPair } from "./quit-gate";
import { createQuitLatch, latchedSwitch } from "./quit-latch";
import { RecoveringFielddObservers } from "./recovering-fieldd-observers";
import { installRendererLogging } from "./renderer-logging";
import {
  assertPackagedResources,
  type DesktopResources,
  dropDevelopmentPagesEngine,
  resolveDevelopmentRepoRoot,
  resolveDevelopmentResources,
  resolvePackagedResources,
  takeDevelopmentPagesEngine,
} from "./resources";
import { registerShellSchemes } from "./scheme-registration";
import { withScreenshotScreenBounds } from "./screenshot-bounds";
import { screenshotHelperSupportsService } from "./screenshot-helper-capabilities";
import { ScreenshotShortcutController } from "./screenshot-shortcut";
import { checkStill, readStill } from "./screenshot-still-bytes";
import {
  installCsp,
  installMediaGrantHook,
  installNavigationPolicy,
  installPermissionPolicy,
  installWebContentsBackstop,
} from "./security";
import { buildCsp, importMapHashesFromHtml } from "./security-policy";
import { backfillMigratedSetupVariant } from "./setup-variant";
import { shellExitNotice } from "./shell-exit-notice";
import { RecoveringShellProvider } from "./shell-provider";
import { installSignalQuit } from "./signal-quit";
import { isolateSmokeProfile } from "./smoke-profile";
import { createSoundPlayer } from "./sound-player";
import { pruneStaleScores, SoundRenders } from "./sound-renders";
import { SoundObserver, type SoundPreferences } from "./sound-voice";
import { createSoundRenderer } from "./sound-worker";
import { installStillProtocol, resolveStill, resolveStillFile } from "./still-protocol";
import { SupportBundleError, SupportBundleService } from "./support-bundle";
import { startForSwitch } from "./switch-start";
import { fileThemeStore, THEME_FILE, ThemeOwner } from "./theme";
import { TrayController } from "./tray-controller";
import { TrayEvidenceMonitor } from "./tray-evidence";
import {
  type TraySnapshot,
  type TrayUpdateState,
  trayUpdateOf,
  type UpdateMenuActs,
  updateMenuEntry,
} from "./tray-model";
import { createElectronTrayRuntime } from "./tray-native";
import { tellUpdateChecks } from "./updates/automatic-checks";
import { wordsBox } from "./updates/controller";
import { readUpdateIdentity } from "./updates/identity";
import { createElectronApplyPort, installUpdateController } from "./updates/install";
import { bundlePathOf } from "./updates/location";
import { applyProfileUpdate, dealOwedFace } from "./users-profile";
import { sayUnshareRefused } from "./vault-away-acts";
import { updateCompatible } from "./vault-compatibility";
import { vaultDialogs, vaultRunner, vaultScope } from "./vault-desktop";
import { ejectDialogs, ejectPair, VaultEject, vaultVolume } from "./vault-eject";
import { type VaultDialogs, VaultMaintenance, vaultReads } from "./vault-maintenance";
import { ViewRegistry } from "./view";
import { installVitals, type VitalsHost } from "./vitals";
import { registerVitalsOpen } from "./vitals-door";
import { installWindowChords } from "./window-chords";
import { hasInsetLights, LightsRegistry } from "./window-lights";
import { WindowRegistry } from "./window-policy";
import { createMainWindow, loadRenderer } from "./windows";
import { createDesktopHaptics } from "./zoom-haptics";

// The composition root (ESR §5.2.1): mode → lock → lifecycle → CSP → supervisor
// → windows/IPC. Nothing else lives here — no discovery, no polling, no payload
// construction, no product logic. Smoke/spike implementations are a SEPARATE
// build artifact (dist/testing/smoke.cjs) reached only through the dynamic
// import below, which esbuild leaves external: the production main bundle
// contains none of that code (ESR-12), and packaging simply omits the file.

const MODE = parseMode(process.argv);
const RENDERER_POLICY_MODE = rendererPolicyMode(MODE, process.env["VF_GODVIEW_LAB_RENDERER"]);
// PT-S3 (P2) — a smoke's simctl developer directory, parsed once, beside the mode: read ONLY in a smoke-like mode
// (`modes.ts`), so production's simctl always asks xcode-select
const SMOKE_SIMCTL_DEVELOPER_DIR = smokeSimctlDeveloperDir(MODE, process.env);
// EY-1 1b (2026-11-19) — the pages engine's development copy, TAKEN here at module load: read once and removed from
// main's environment before Electron is ready, so no helper Electron starts and nothing main spawns inherits where the
// engine sits. A packaged app drops it unread: no environment moves a packaged engine. The development arm of the
// resource resolution reads this value.
const DEVELOPMENT_PAGES_ENGINE = app.isPackaged
  ? dropDevelopmentPagesEngine(process.env)
  : takeDevelopmentPagesEngine(process.env);
// TP-S3a — the direct terminal door (TP-D1 as ratified): a rollback flag, OFF
// until S3e; it widens the production CSP to the cells' loopback ports and, at
// S3b, routes the pool's transport. Parsed once, beside the mode.
// Smoke/headless runs have no GPU to talk to — a CI runner or an ssh session on
// Windows has no window station, and over ssh Chromium's GPU init fails outright.
// Force software rendering for smoke-like modes (harmless when a GPU is present);
// this is what lets `pnpm smoke` run over ssh and gate the Windows boot in CI.
// The Live Surfaces lab is smoke-like for isolation but deliberately exercises
// a real WebGPU device and its loss/replacement path, so it is the sole exception.
// Must precede `app.whenReady()`, so it lives here at module load.
// TP-S0c: `terminal-perf-lab` joins `live-surfaces-lab` in KEEPING hardware
// acceleration. A perf lab that measured a software rasteriser would publish
// numbers for a renderer nobody runs — the GPU path is the thing under test.
// MV-0: `godview-perf-lab` keeps it too — the swarm's WebGPU canvas is one of
// the four views it measures.
// DK-3: `smoke-canvas` keeps it too — the Canvas view is ICE's desk, drawn by
// WebGPU alone (no Canvas2D fallback, DK-D32), so a software run proves only
// that the registry loaded (r6b risk 1). The canvas smoke asserts DESK_READY
// and a pixel with the GPU on; `--disable-gpu` runs it the smokes' way, where
// the stage must show the unavailable card instead. DK-5: `smoke-plugin-restart`
// joins it — its soak remounts the desk across the restart. The rule is
// `keepsGpu` (modes.ts).
if (!keepsGpu(MODE, process.argv)) {
  app.disableHardwareAcceleration();
}
// TP-S0c: an OCCLUDED Chromium window stops presenting. Chromium suspends rAF
// and backgrounds the renderer when a window is covered or unfocused, which for
// a perf lab does not mean "slow" — it means zero: the lab's `single-pane` run
// collected frame samples in rotation 0 and none in rotations 1–3, from a window
// something else had come to sit on top of. These two switches keep the renderer
// awake so a measured zero is the terminal's and not the compositor's. They are
// mode-gated because a PRODUCTION shell should absolutely background an occluded
// window — that is a battery feature, and only the labs want it off: the perf lab
// and, since DK-9, the GPU-on desk smokes, whose idle and stillness rows count
// frames (`keepsFramesWhenCovered`, modes.ts). MV-0's Godview perf lab takes the
// two switches as well — and only them: its offscreen window keeps the page's
// default throttling, as MV measured it (window-policy's rule stays
// `keepsFramesWhenCovered`'s alone).
if (keepsFramesWhenCovered(MODE, process.argv) || MODE === "godview-perf-lab") {
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
  app.commandLine.appendSwitch("disable-renderer-backgrounding");
}
// Item 415 — row 38's same-host legs: the fixture's two ts.net names resolve to the address the probe's
// listeners bind on. Chromium reads its switches at start, so before ready; in `capture-webrtc-probe` alone
// (modes.test.ts pins every other mode to none), and the probe gets the same address.
const CAPTURE_PROBE_HOST =
  MODE === "capture-webrtc-probe" ? firstHostAddress(networkInterfaces()) : undefined;
const captureProbeRules = captureProbeHostResolverRules(MODE, CAPTURE_PROBE_HOST);
if (captureProbeRules !== undefined) {
  app.commandLine.appendSwitch("host-resolver-rules", captureProbeRules);
}
const VITE_URL = process.env["VITE_DEV_SERVER_URL"] ?? "http://localhost:5173";
const PRELOAD_PATH = join(__dirname, "..", "preload", "index.cjs");
/** VT-2 — the Vitals window's own preload, the narrowest in the app (`vitals/vitals-preload.ts`). */
const VITALS_PRELOAD_PATH = join(__dirname, "..", "preload", "vitals.cjs");
/** IN-2 — an app's window's strip preload, as narrow as Vitals' (`app-window/app-window-preload.ts`). */
const APP_WINDOW_PRELOAD_PATH = join(__dirname, "..", "preload", "app-window.cjs");
const DESKTOP_BOOT_ID = `desktop-${randomBytes(8).toString("hex")}`;
/** AL-5 (AL-D8) — fieldd relaunched this app after an unplanned exit that left sessions: the menu bar alone (macOS). */
const BACKGROUND_RELAUNCH =
  process.platform === "darwin" && process.argv.includes(SHELL_BACKGROUND_RELAUNCH_ARG);
/** IN-4 (2026-12-03) — an installed app started this VibeField (its tile was opened while VibeField was not running):
 * it starts quietly, without its own window, and the app gets its window when it connects. */
const LAUNCHED_BY_INSTALLED_APP =
  process.platform === "darwin" && process.argv.includes(APP_INSTALL.LAUNCH_ARG);
const DEVELOPMENT_EXTENSION = desktopDevelopmentExtension();

let supervisor: FielddSupervisor | null = null;
let fielddHandles: FielddHandleCoordinator | null = null;
/** WP12c — the quit flow, for the update apply's quit (assigned once the lifecycle is installed). */
let lifecycleFlow: LifecycleFlow | null = null;
/** AL-3 — the quit gate (built with the pairs in a gated mode) and the restore an aborted quit runs; null before the
 * pairs exist and after teardown, when a person's quit leaves the pairs as before. */
let quitGate: QuitGate | null = null;
/** Item 601 (2026-11-19) — holds every pair as the quit gate's hold does; set once main has its pairs, null before (a
 * signal then has nothing to hold). A signal's quit calls it through the lifecycle's `holdPairs`. */
let holdEveryPair: (() => void) | null = null;
let restoreAfterAbortedQuit: (() => void) | null = null;
/** AU-5 — install on quit, the updater's (assigned once it exists); null in a build with no updater and after teardown,
 * when a person's quit installs nothing. */
let quitInstaller: ((context: { readonly ended: number }) => Promise<void>) | null = null;
/** AL-6 (AL-D2) — a person's quit with Keep running when VibeField quits on: into the menu bar (true), or not (false:
 * the quit goes on). Assigned once the status item exists; null before and after teardown, when a quit quits. */
let quitKeepsRunning: (() => boolean) | null = null;
/** P8b-2 — the live fieldd client the plugin protocol authorizes against. Null
 * until the pair is up, which is the honest state: with no authority reachable,
 * no plugin module is servable. */
let pluginModuleClient: FielddHandle["client"] | null = null;
/** VT-2 (track VT) — Vitals in main: its window, the feed it reads while open, and the shell's roster for fieldd
 * (`vitals.ts`). `vitalsFieldd` is the live client, kept here so a host installed after the pair still hears it. */
let vitals: VitalsHost | null = null;
let vitalsFieldd: FielddHandle["client"] | null = null;
/** IN-2 (2026-12-03) — the apps' windows (`app-windows.ts`): made at the first open, closed at a quit. Their fieldd is
 * the live client, kept as Vitals keeps its own, for the page proxy (DS-9) and the doors the windows meet (IN-2
 * wiring, 2026-12-04: Share, the versions, the star, Recent). `appWindowShares` stops the share board they follow. */
let appWindows: AppWindowHost | null = null;
let appWindowFieldd: FielddHandle["client"] | null = null;
let appWindowShares: (() => void) | null = null;
/** VT-5 — the attached pair's user root, where Vitals' armed captures are kept (main's trace and count, fieldd's
 * profile: one folder, `LAYOUT.VITALS_CAPTURES_DIR`). Set as each attachment is wired. */
let vitalsUserRoot: string | null = null;
let logging: ElectronLogging | null = null;
let localDiagnostics: ElectronLocalDiagnostics | null = null;
let crashArtifacts: CrashArtifactManager | null = null;
let supportBundles: SupportBundleService | null = null;
/** WP12d (L3c-i, §13 C4) — the updater's doctor lines for the support bundle; null where no updater runs */
let updateDoctorLines: (() => readonly string[]) | null = null;
let trayController: TrayController | null = null;
/** AU-4 — the app menu's update item, redrawn from the updater's current view (assigned once the updater exists). Its
 * acts stop while the app quits, and `quitting` flips outside any update, so a quit's start and its abort redraw it;
 * null in a build with no updater and after teardown. */
let redrawUpdateMenu: (() => void) | null = null;
/** Closing the last window leaves VibeField running: on macOS always, elsewhere
 * while the status item keeps it (the lifecycle's rule, and TS-4's away notice). */
function staysResident(): boolean {
  return process.platform === "darwin" || (trayController?.keepsAliveWithoutWindows() ?? false);
}
let viewStates: ViewRegistry | null = null;
// Godview round 3 — each window's lights and the deck word they follow
// (GV-D11); null outside the windowed modes.
let windowLights: LightsRegistry | null = null;
// FR-4 — the app's one theme (FC-D5), main's; null outside the windowed modes.
let themeOwner: ThemeOwner | null = null;
// SNAP-D1 — the one screenshot tool per shell boot; null before the windowed
// modes construct it and after teardown (the door answers `disposed`).
let screenshotTool: ScreenshotTool | null = null;
let screenshotShortcut: ScreenshotShortcutController | null = null;
let primaryWindowOpener: (() => Promise<Electron.BrowserWindow>) | null = null;
/** IN-3, IN-4 (2026-12-03) — Install as App's one door (installed-apps/index.ts): the window's ⋯ asks it for an app's
 * state and its two presses, and the window's open door asks `openInstalled` first. Unavailable until main() builds it
 * and after teardown. */
let installedApps: InstalledApps = unavailableInstalledApps(
  process.platform === "darwin" ? "build" : "platform",
);
/** IN-3 (2026-12-04) — what fieldd tells main about an installed thing, carried to the door of the moment. */
const installedAppsTold = toldByFieldd(() => installedApps);
/** Delete all data (2026-12-20): a start's removal of a deleted vault, which Eject waits for. */
const startRemovals = new StartRemovals();
/** AP-2, IN-1, IN-3 (2026-12-04) — the installer's icon source of the moment: the attached user's painter and its
 * daemon's deal door (`dealt-icons/mac-icon.ts`). Null before an attachment and after its teardown: an app installed
 * then is written without an icon and re-iconed at its next sync. */
let dealtIconInstaller: DealtIconInstaller | null = null;
/** The installer's port (`installed-apps/ports.ts`) over that source. A face that is not a dealt face is no icon. */
const installedAppIcons: AppIconPort = {
  dealNow: async (target) => {
    const face = (await dealtIconInstaller?.dealNow(target)) ?? null;
    if (face === null) return null;
    // the port's face names a glyph only when the deal has one
    const { pattern, palette, glyph } = face;
    return glyph === undefined ? { pattern, palette } : { pattern, palette, glyph };
  },
  macIcon: async (face) => {
    const dealt = DealtIconFace.safeParse(face);
    return dealt.success ? ((await dealtIconInstaller?.macIcon(dealt.data)) ?? null) : null;
  },
};
const shellDisposers = new Set<() => void>();
const getSupervisor = () => supervisor;
const registry = new WindowRegistry();
/** HR-V5 (2026-11-28, S19.5) — main's one grant for History's service, handed over by the product window's video door
 * and added to that window's media requests for the asset route by the one hook (media-grant.ts). */
const mediaGrants = new MediaGrantHolder();
/** A window's own main frame has the keyboard: the zoom haptic and the sound attention are heard only from it. */
function windowInFront(sender: Electron.WebContents): boolean {
  return (
    !sender.isDestroyed() &&
    sender.isFocused() &&
    BrowserWindow.fromWebContents(sender)?.isFocused() === true
  );
}
const liveSurfaceTickets = new LiveSurfaceTicketTable<LiveSurfaceRuntimeAuthority>();
const liveSurfaceWindowHosts = new Map<number, LiveSurfaceWindowHost>();
const liveSurfaceTextureBudgets = new Map<string, LiveSurfaceTextureTransferBudget>();
// DT-1c — production surface custody. Assigned once resources resolve; null
// only before boot completes or after shell teardown (doors answer UNAVAILABLE).
let liveSurfaceAuthority: LiveSurfaceAuthority | null = null;
let liveSurfaceSupport: ProductionLiveSurfaceSupport | null = null;
// EY-1 (7b, 2026-11-19) — the pages plane (`pages/compose.ts`), on the same custody; null with none (an agent's
// call answers UNAVAILABLE) and after teardown.
let pagesPlane: PagesComposition | null = null;
// Item 287 — fieldd is started only through the attached pair's coordinator, which refuses while held for a stop
// and once disposed. With none attached (before boot, after teardown) nothing starts it. The bare
// `supervisor.ensure` road this replaced could not start a pair after teardown either, but only because the
// supervisor is disposed in the same run as the shell (lifecycle.ts; the guard in test/lifecycle.test.ts).
const ensureFieldd: FielddEnsure = (options) => {
  if (fielddHandles !== null) return fielddHandles.ensure(options);
  return Promise.reject(new FielddStoppingError("fieldd supervisor is unavailable"));
};

async function revealPrimaryWindow(): Promise<Electron.BrowserWindow> {
  if (primaryWindowOpener === null) {
    throw new Error("the primary window operation is not ready");
  }
  return primaryWindowOpener();
}

function disposeShellState(): Promise<void> {
  DEVELOPMENT_EXTENSION?.dispose();
  trayController?.dispose();
  trayController = null;
  viewStates?.dispose();
  viewStates = null;
  windowLights?.dispose();
  windowLights = null;
  themeOwner?.dispose();
  themeOwner = null;
  // A live helper dies with the shell: an overlay must never outlive the app
  // that asked for it, and its capture settles `disposed` rather than hanging.
  screenshotTool?.dispose();
  screenshotTool = null;
  screenshotShortcut?.dispose();
  screenshotShortcut = null;
  primaryWindowOpener = null;
  // IN-4 — the shim server stops with the shell; the installed apps end with VibeField's process
  installedApps.dispose();
  installedApps = unavailableInstalledApps("build");
  for (const dispose of shellDisposers) dispose();
  shellDisposers.clear();
  // EY-1 (7b): every run's engine is main's direct child and ends with the shell, before custody goes
  const pagesStopped = pagesPlane?.stop("quit");
  pagesPlane = null;
  liveSurfaceAuthority?.dispose();
  liveSurfaceAuthority = null;
  const surfacesStopped = liveSurfaceSupport?.dispose();
  liveSurfaceSupport = null;
  liveSurfaceWindowHosts.clear();
  liveSurfaceTextureBudgets.clear();
  liveSurfaceTickets.clear();
  fielddHandles?.dispose();
  fielddHandles = null;
  return Promise.all([surfacesStopped, pagesStopped]).then(() => {});
}

function installLiveSurfaceHost(window: Electron.BrowserWindow, logger: Logger): void {
  const webContentsId = window.webContents.id;
  const host = new LiveSurfaceWindowHost(
    window,
    liveSurfaceTickets,
    () => new MessageChannelMain(),
    logger.child({ component: "live-surfaces.window", windowId: String(window.id) }),
    (surfaceId, attachmentId, budget) =>
      new LiveSurfaceTextureForwarder(
        surfaceId,
        attachmentId,
        createElectronLiveSurfaceTextureTransferApi(window.webContents),
        2,
        budget,
      ),
    liveSurfaceTextureBudgets,
    {
      // EY-1 (1f, 2026-11-19): this window's desk says its room and declines made pages to custody
      onRoom: (agentPages) => liveSurfaceAuthority?.setRoom(webContentsId, agentPages),
      onMadeDeclined: (made) => liveSurfaceAuthority?.declineMade(webContentsId, made),
    },
  ).install();
  liveSurfaceWindowHosts.set(window.id, host);
  const dispose = (): void => {
    // Custody never outlives its window (DT-1c): reopen re-creates surfaces
    // from durable widget props.
    liveSurfaceAuthority?.releaseAllForWebContents(webContentsId);
    host.dispose();
    liveSurfaceWindowHosts.delete(window.id);
    shellDisposers.delete(dispose);
  };
  shellDisposers.add(dispose);
  window.webContents.once("destroyed", dispose);
}

const testing = () =>
  // @ts-expect-error TS2307 — dist/testing/smoke.cjs is a runtime-external
  // build artifact (package.json build --external); types ride the cast.
  import("../testing/smoke.cjs") as Promise<typeof import("../testing/smoke")>;

async function closeEvidence(): Promise<void> {
  try {
    await crashArtifacts?.markClean();
  } catch (error) {
    logging?.logger.error(
      "desktop.crash.clean_marker_failed",
      "Electron could not record its clean shutdown",
      error,
    );
  }
  crashArtifacts = null;
  supportBundles = null;
  localDiagnostics?.dispose();
  localDiagnostics = null;
  await logging?.close();
}

/** ESP-18 (item 341) — every user's agent-shim folder: VibeField's own launchers, never handed back as the person's
 * PATH. Read once, when the person's PATH is first asked; a users file that cannot be read gives none. */
function shimDirectoriesOf(rootReal: string): string[] {
  try {
    const users = readUsersFile(rootReal)?.users ?? [];
    return users.map((record) => join(userRootFor(rootReal, record), ...LAYOUT.AGENT_SHIMS_DIR));
  } catch {
    return [];
  }
}

// §4.3 — resolve paths without discovery. Development points at the
// checkout; a packaged app hangs every resource directly off Resources.
function desktopResources(): DesktopResources {
  return app.isPackaged
    ? resolvePackagedResources({
        resourcesPath: process.resourcesPath,
        electronExecPath: process.execPath,
      })
    : resolveDevelopmentResources({
        repoRoot: resolveDevelopmentRepoRoot(
          app.getAppPath(),
          process.env["VIBEFIELD_DEV_REPO_ROOT"],
        ),
        electronExecPath: process.execPath,
        // EY-1 1b: taken at module load (DEVELOPMENT_PAGES_ENGINE), before Electron is ready
        pagesEnginePath: DEVELOPMENT_PAGES_ENGINE,
      });
}

async function main(
  root: string,
  logRoot: string,
  shellLogging: ElectronLogging,
  diagnostics: ElectronLocalDiagnostics,
  crashes: CrashArtifactManager,
  support: SupportBundleService,
  /** UA-2/UA-3 — the attached user (users.json): identity for the supervisor
   * gate, name for the tray, canonical root for the profile-write IPC. */
  user: { userId: string; name: string; rootReal: string },
): Promise<void> {
  const logger = shellLogging.logger;
  // ESP-18 (item 341) — a packaged pair's PATH is the person's, asked of their login shell ONCE: begun here, so it is
  // under way while the window comes up, and awaited only by a pair's SPAWN (fieldd.ts → the supervisor's
  // spawnEnvironment), never by the window or an adoption. Development and every smoke keep the PATH they were given.
  const personPath = personPathOnce(() =>
    resolvePersonPath({
      mode: MODE,
      platform: process.platform,
      shell: shellIdentity().defaultShell,
      home: shellIdentity().home,
      env: process.env,
      spawn: spawnPersonPathChild,
      exists: existsSync,
      now: Date.now,
      log: logger.child({ component: "desktop.person-path" }),
      shimDirectories: shimDirectoriesOf(user.rootReal),
    }),
  );
  if (MODE === "production") void personPath();
  // BP-1c (BP-D9 (a)) — the desk browser keeps its sign-ins only where its profiles lie inside Electron's userData
  // (live-surfaces/browser-profiles-placement.ts). Checked ONCE, at start, on the attached user's profiles root: every
  // user's root is a sibling under the same data root, so the answer holds for a switch too. Said in the log here, and
  // as the desktop's capability truth (`DesktopShellState.browser`, below) for Settings' Browsing data card.
  // Corrected 2026-11-27 (BP-S6): the card went; the Browser's page in Plugins… says it, over its rows.
  const browserProfiles = browserProfilesPlacement(
    join(root, ...LAYOUT.BROWSER_PROFILES_DIR),
    app.getPath("userData"),
  );
  sayBrowserProfilesPlacement(
    browserProfiles,
    logger.child({ component: "live-surfaces.browser-profiles" }),
  );
  let crashEvidenceAvailable = true;
  let supportEvidenceAvailable = true;
  const appendShellAudit = async (record: Record<string, unknown>): Promise<void> => {
    const handle = await ensureFieldd().catch(() => {
      throw Object.assign(new Error("fieldd audit service is unavailable"), {
        kind: "AUDIT_UNAVAILABLE",
      });
    });
    await handle.client.request("audit.append", record);
  };
  // HN-3 (R-T 4) — a smoke drives the desk's real Copy, and a run isolates its profile and its
  // daemons but never the system clipboard, which is the person's (`gate:landing` runs on their
  // Mac). So in a MARKED run (`VF_SMOKE_RUN`, run-smoke.mjs's mark — testing/smoke-daemons.ts)
  // the copy door KEEPS the words instead of writing them and answers as it would: the act's own
  // record (`wrote`) stays the witness, and the canvas smoke reads what arrived here.
  // The terminal lab observes the same real copy door; it must isolate the clipboard too.
  const keepHarnessClipboard =
    process.env["VF_SMOKE_RUN"] !== undefined || MODE === "terminal-perf-lab";
  const harnessCopies: string[] | null = keepHarnessClipboard ? [] : null;
  // HN-5 — the same for a copy's picture: the clipboard's picture door keeps its PNG's size here
  // in a marked run, and the words written beside it in `harnessCopies`, instead of writing them,
  // and answers as it would.
  const harnessPictures: number[] | null = keepHarnessClipboard ? [] : null;
  const installDiagnostics = (window: Electron.BrowserWindow): void => {
    let supportDialogOpen = false;
    installLocalDiagnosticsPort({
      window,
      diagnostics,
      logger: logger.child({
        component: "diagnostics.port",
        windowId: String(window.id),
      }),
      actions: {
        openLogs: async () => {
          const error = await shell.openPath(logRoot);
          if (error !== "") {
            throw Object.assign(new Error("the logs directory could not be opened"), {
              kind: "INTERNAL",
            });
          }
          logger.info(
            "desktop.diagnostics.logs_opened",
            "The user opened the local logs directory",
          );
          return { opened: true };
        },
        listCrashes: () => crashes.refresh(),
        markCrashViewed: (request) => crashes.markViewed(request),
        previewSupport: (selection) => support.preview(selection),
        exportSupport: async (raw) => {
          if (supportDialogOpen) {
            throw new SupportBundleError(
              "RESOURCE_EXHAUSTED",
              "a support export is already active for this window",
            );
          }
          const request = SupportBundleExportV1.safeParse(raw);
          if (!request.success) {
            throw new SupportBundleError(
              "PRECONDITION_FAILED",
              "expected a valid support preview id",
            );
          }
          supportDialogOpen = true;
          try {
            return await runAuditedSupportExport({
              previewId: request.data.previewId,
              support,
              appendAudit: appendShellAudit,
              chooseDestination: () =>
                dialog.showSaveDialog(window, {
                  title: "Export VibeField Support Bundle",
                  defaultPath: join(
                    app.getPath("downloads"),
                    `VibeField-support-${new Date().toISOString().replace(/[:.]/g, "-")}.tar.gz`,
                  ),
                  buttonLabel: "Export",
                  filters: [{ name: "Compressed support bundle", extensions: ["gz"] }],
                  properties: ["createDirectory", "showOverwriteConfirmation"],
                }),
            });
          } finally {
            supportDialogOpen = false;
          }
        },
        copyText: async (raw) => {
          const text =
            typeof raw === "object" && raw !== null && "text" in raw ? raw.text : undefined;
          // the copy door's bound, by reference since HN-5: the picture door's words read it too
          if (
            typeof text !== "string" ||
            Buffer.byteLength(text, "utf8") > SHELL_CLIPBOARD.WRITE_TEXT_MAX_BYTES
          ) {
            throw Object.assign(new Error("expected bounded clipboard text"), {
              kind: "PRECONDITION_FAILED",
            });
          }
          if (harnessCopies !== null) {
            harnessCopies.push(text);
            return { copied: true };
          }
          // awaited: Electron's `clipboard.writeText` answers with a promise since Electron 44, and `copied`
          // is said only once the words are on the pasteboard (a write that fails is the door's error)
          await clipboard.writeText(text);
          return { copied: true };
        },
      },
    });
  };
  await app.whenReady();
  logger.info("desktop.lifecycle.ready", "Electron app is ready");
  // Item 378 — the preview capture's WebRTC fence, measured on a real Electron: the capture class on
  // main's own adapter, four times over a fixture page (item 415's two same-host legs among them).
  // No daemon and no window of the app's; it exits with its own code (0 wanted, 1 red, 2 blind).
  if (MODE === "capture-webrtc-probe") {
    const code = await (await testing()).runCaptureWebRtcProbe({
      dataDir: app.getPath("userData"),
      native: electronArtifactPreviewNative(),
      host: CAPTURE_PROBE_HOST,
    });
    app.exit(code);
    return;
  }
  try {
    await crashes.initialize();
  } catch (error) {
    crashEvidenceAvailable = false;
    logger.error(
      "desktop.crash.manifest_unavailable",
      "Electron crash artifacts are unavailable",
      error,
    );
  }
  try {
    await support.initialize();
  } catch (error) {
    supportEvidenceAvailable = false;
    logger.error(
      "desktop.support.initialization_failed",
      "Electron support bundle staging is unavailable",
      error,
    );
  }
  // ESP §6.2 — every session gate and contents guard is armed BEFORE the first
  // window exists, so no renderer can outrun its own policy.
  // P8b-3 (§11.6): the singleton import map is an inline script in the BUILT
  // index.html, admitted by its exact hash — computed here from the very file
  // the app protocol serves, so the policy and the document cannot drift
  // (build-deterministic bytes; a rebuilt map re-hashes on next boot). Dev has
  // no built html and a null CSP; absent file ⇒ no hashes ⇒ policy unchanged.
  // TP-S0c: the perf lab builds the SAME product renderer — same entry, same
  // plugins, same chunks, same production React — under a vite mode whose only
  // effects are one `define` and this output directory, under the ignored dev
  // root. So a lab build can never leave instrumented bytes sitting in the path
  // packaging picks up, and what it measures is the renderer that ships.
  // (`--mode` alone does NOT make `import.meta.env.DEV` true: mode and NODE_ENV
  // are separate in Vite and `build` pins the latter to production. The sampler
  // is admitted by an explicit door instead — `allowSamplingForPerfLab`.)
  // The driver passes the absolute path; the fallback keeps the mode runnable by
  // hand from a default build.
  const rendererRoot =
    MODE === "terminal-perf-lab"
      ? (process.env["VF_TERMINAL_PERF_LAB_RENDERER"] ??
        join(__dirname, "..", "..", "..", "..", ".vibefield", "terminal-perf-lab", "renderer"))
      : join(__dirname, "..", "renderer");
  let importMapHashes: string[] = [];
  try {
    importMapHashes = importMapHashesFromHtml(
      readFileSync(join(rendererRoot, "index.html"), "utf8"),
    );
  } catch {
    importMapHashes = [];
  }
  installCsp(RENDERER_POLICY_MODE, importMapHashes);
  // HR-V5 (2026-11-28, S19.5): the one hook that adds the product window's grant to its media requests for History's
  // asset route, armed with the other gates before the first window, in EVERY mode (dev too: a video plays there by
  // the same road). It adds nothing until the window's video door (registered beside the bootstrap below) holds one.
  installMediaGrantHook(session.defaultSession, mediaGrants);
  // The renderer's own origin. Dev serves from Vite instead, so the handler is
  // pointless there; every other mode loads vibefield-app://shell and would show
  // a blank window without it. Root is the built renderer beside dist/main.
  // P8b-2 (ESP §8.4) — the plugin module origin. Installed in EVERY mode
  // including dev: the app scheme is skipped in dev because Vite serves the
  // renderer, but plugin modules never come from Vite, and a staged plugin must
  // load the same way in dev as in production or the staged path is only ever
  // exercised at packaging time.
  installPluginProtocol({
    // The authority is fieldd, always asked, never cached (§8.4: a URL dies on
    // disable/reload/quarantine/revision change, and a cache here would be
    // exactly the staleness window that clause forbids).
    authorize: async (token) => {
      const client = pluginModuleClient;
      if (client === null || client.status !== "ready") return undefined;
      try {
        const raw = await client.request("plugins.resolveModule", { token });
        const parsed = PluginModuleResolution.safeParse(raw);
        if (!parsed.success) return undefined;
        return { path: parsed.data.path, contentType: parsed.data.contentType };
      } catch {
        // A refused token arrives as an RPC error; main treats "no" and "could
        // not ask" identically, because serving on a failure to reach the
        // authority would be serving without one.
        return undefined;
      }
    },
    onRefusal: (reason, url) => {
      logger.warn("desktop.security.plugin_module_refused", "A plugin-scheme request was refused", {
        reason,
        url,
      });
    },
  });
  const appCsp = buildCsp(RENDERER_POLICY_MODE, importMapHashes);
  if (MODE !== "dev") {
    installAppProtocol({
      root: rendererRoot,
      ...(appCsp !== null ? { csp: appCsp } : {}),
      onRefusal: (reason, url) => {
        logger.warn("desktop.security.app_asset_refused", "An app-scheme request was refused", {
          reason,
          url,
        });
      },
    });
  }
  // SNAP-3 — the still scheme, in EVERY mode: dev serves the renderer from
  // Vite, but a screenshot comes from the tool in dev too. It answers a
  // retained still by basename from the tool's own list, read at request time
  // (the ring moves), and nothing else on the disk.
  installStillProtocol({
    retained: () => screenshotTool?.retainedStills ?? [],
    onRefusal: (reason, url) => {
      logger.warn("desktop.security.still_refused", "A still-scheme request was refused", {
        reason,
        url,
      });
    },
  });
  installPermissionPolicy(session.defaultSession, (permission) => {
    logger.warn(
      "desktop.security.permission_denied",
      "A Chromium permission request was denied by policy",
      { permission },
    );
  });
  installWebContentsBackstop(
    RENDERER_POLICY_MODE,
    (contents) => {
      if (registry.ownsHost(contents)) return;
      // IN-2: an app window's strip is its host's own, made with the one web-preferences policy
      if (appWindows?.owns(contents) === true) return;
      logger.warn(
        "desktop.security.unregistered_webcontents",
        "A WebContents was created outside the window factory and received the backstop policy",
        { webContentsId: contents.id, type: contents.getType() },
      );
    },
    (contents) =>
      isArtifactPreviewSession(contents.session) ||
      isGuardedBrowserSurfaceSession(contents.session) ||
      // IN-2: an app's page, on its own partition, guarded by its window (app-windows.ts)
      appWindows?.isAppSession(contents.session) === true,
  );
  app.on("child-process-gone", (_event, details) => {
    logger.warn("desktop.process.child_gone", "An Electron child process exited", {
      type: details.type,
      reason: details.reason,
      exitCode: details.exitCode,
      ...(details.serviceName !== undefined ? { serviceName: details.serviceName } : {}),
      ...(details.name !== undefined ? { name: details.name } : {}),
    });
    void crashes.refresh(details.type).catch((error) => {
      logger.error(
        "desktop.crash.refresh_failed",
        "Electron could not refresh crash evidence after a child exited",
        error,
        { type: details.type },
      );
    });
  });

  const resources = desktopResources();
  // Fatal and typed before anything spawns: a missing or wrong-architecture
  // sidecar must read as a packaging failure with a doctor code, not as an exec
  // error later that looks like a missing file (§4.3, §14).
  assertPackagedResources(resources, { allowDevTrust: process.argv.includes("--allow-dev-trust") });

  let sckLabPaths:
    | {
        readonly kind: "fixture";
        readonly helperPath: string;
        readonly adapterPath: string;
        readonly fixturePath: string;
        readonly sessionCount: number;
      }
    | {
        readonly kind: "simulator";
        readonly helperPath: string;
        readonly adapterPath: string;
        readonly udid: string;
        readonly developerDir?: string;
        readonly rotate: boolean;
        readonly requireInactiveSpace: boolean;
      }
    | {
        readonly kind: "mixed";
        readonly helperPath: string;
        readonly adapterPath: string;
        readonly fixturePath: string;
        readonly fixtureCount: number;
        readonly udid: string;
        readonly developerDir?: string;
        readonly rotate: boolean;
        readonly requireInactiveSpace: boolean;
      }
    | undefined;
  const sckFixtureLab = process.env["VF_LIVE_SURFACES_SCK_LAB"] === "1";
  const simulatorLabUdid = process.env["VF_LIVE_SURFACES_SIMULATOR_UDID"];
  const rawSckSessionCount = process.env["VF_LIVE_SURFACES_SCK_SESSIONS"];
  const rawHelperCrashCount = process.env["VF_LIVE_SURFACES_HELPER_CRASHES"];
  const rawContinuousSoakMs = process.env["VF_LIVE_SURFACES_CONTINUOUS_SOAK_MS"];
  let continuousSoakMs: number | undefined;
  if (MODE === "live-surfaces-lab" && rawContinuousSoakMs !== undefined) {
    const parsed = Number(rawContinuousSoakMs);
    if (!Number.isSafeInteger(parsed) || parsed < 1_000 || parsed > 30 * 60_000) {
      throw new Error(
        "VF_LIVE_SURFACES_CONTINUOUS_SOAK_MS must be an integer from 1000 through 1800000",
      );
    }
    continuousSoakMs = parsed;
  }
  let sckSessionCount = 1;
  if (MODE === "live-surfaces-lab" && rawSckSessionCount !== undefined) {
    const parsed = Number(rawSckSessionCount);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 4) {
      throw new Error("VF_LIVE_SURFACES_SCK_SESSIONS must be an integer from 1 through 4");
    }
    sckSessionCount = parsed;
  }
  let helperCrashCount = 0;
  if (MODE === "live-surfaces-lab" && rawHelperCrashCount !== undefined) {
    const parsed = Number(rawHelperCrashCount);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 2) {
      throw new Error("VF_LIVE_SURFACES_HELPER_CRASHES must be an integer from 0 through 2");
    }
    helperCrashCount = parsed;
  }
  if (
    MODE === "live-surfaces-lab" &&
    !sckFixtureLab &&
    simulatorLabUdid !== undefined &&
    sckSessionCount !== 1
  ) {
    throw new Error("a Simulator-only lab owns exactly one SCK session");
  }
  if (MODE === "live-surfaces-lab" && helperCrashCount > 0 && continuousSoakMs === undefined) {
    throw new Error("helper crash recovery requires a continuous soak interval");
  }
  if (
    MODE === "live-surfaces-lab" &&
    helperCrashCount > 0 &&
    !sckFixtureLab &&
    simulatorLabUdid === undefined
  ) {
    throw new Error("helper crash recovery requires an SCK lab mode");
  }
  if (MODE === "live-surfaces-lab" && sckFixtureLab && simulatorLabUdid !== undefined) {
    const capture = resources.macosLiveSurfaceCapture;
    if (capture === null) throw new Error("the mixed SCK lab is available only on macOS");
    if (sckSessionCount < 2) throw new Error("a mixed SCK lab requires at least two sessions");
    sckLabPaths = {
      kind: "mixed",
      ...capture,
      fixturePath: join(dirname(capture.helperPath), "live-surface-capture-fixture"),
      fixtureCount: sckSessionCount - 1,
      udid: simulatorLabUdid,
      ...(process.env["DEVELOPER_DIR"] === undefined
        ? {}
        : { developerDir: process.env["DEVELOPER_DIR"] }),
      rotate: process.env["VF_LIVE_SURFACES_SIMULATOR_ROTATE"] === "1",
      requireInactiveSpace:
        process.env["VF_LIVE_SURFACES_SIMULATOR_REQUIRE_INACTIVE_SPACE"] === "1",
    };
  } else if (MODE === "live-surfaces-lab" && sckFixtureLab) {
    const capture = resources.macosLiveSurfaceCapture;
    if (capture === null) throw new Error("the ScreenCaptureKit lab is available only on macOS");
    sckLabPaths = {
      kind: "fixture",
      ...capture,
      fixturePath: join(dirname(capture.helperPath), "live-surface-capture-fixture"),
      sessionCount: sckSessionCount,
    };
  } else if (MODE === "live-surfaces-lab" && simulatorLabUdid !== undefined) {
    const capture = resources.macosLiveSurfaceCapture;
    if (capture === null)
      throw new Error("the Simulator Live Surface lab is available only on macOS");
    sckLabPaths = {
      kind: "simulator",
      ...capture,
      udid: simulatorLabUdid,
      ...(process.env["DEVELOPER_DIR"] === undefined
        ? {}
        : { developerDir: process.env["DEVELOPER_DIR"] }),
      rotate: process.env["VF_LIVE_SURFACES_SIMULATOR_ROTATE"] === "1",
      requireInactiveSpace:
        process.env["VF_LIVE_SURFACES_SIMULATOR_REQUIRE_INACTIVE_SPACE"] === "1",
    };
  }

  if (MODE === "live-surfaces-lab") {
    await (await testing()).runLiveSurfacesLab({
      root,
      registry,
      preloadPath: PRELOAD_PATH,
      beforeExit: closeEvidence,
      ...(continuousSoakMs === undefined ? {} : { continuousSoakMs }),
      ...(helperCrashCount === 0 ? {} : { helperCrashCount }),
      ...(sckLabPaths === undefined ? {} : { sck: sckLabPaths }),
    });
    return;
  }

  if (MODE === "spike-loro") {
    await (await testing()).runSpikeLoro({
      root,
      beforeExit: closeEvidence,
    });
    return;
  }

  try {
    const dockIcon = applyDevelopmentDockIcon(resources, {
      platform: process.platform,
      dock: process.platform === "darwin" ? (app.dock ?? null) : null,
      loadImage: (path) => nativeImage.createFromPath(path),
    });
    if (dockIcon.status === "applied") {
      logger.info(
        "desktop.identity.dock_icon_applied",
        "The development Electron bundle received VibeField's Dock icon",
        dockIcon,
      );
    }
  } catch (error) {
    logger.error(
      "desktop.identity.dock_icon_failed",
      "The development Electron bundle could not apply VibeField's Dock icon",
      error,
    );
  }
  const pluginProvenance = new RendererPluginProvenanceCatalog();
  /** The window's desktop state, published again with what it carries now (assigned once it can be). */
  let republishDesktopState: (() => void) | null = null;
  // Item 212 (RV #29) — the ONE link model (fieldd-link.ts): the ATTACHED pair's client status and its coordinator's
  // bounded recovery, projected to the status item's service row and the window's `desktopState.fieldd`. It is bound
  // to the attached pair at every attachment (wireAttachment); background pairs move none of it.
  const fielddLink = new FielddLink((view) => {
    trayController?.update({ link: view.link, serviceTries: view.serviceTries });
    republishDesktopState?.();
  });
  const observedSnapshots: {
    preferences?: unknown;
    health?: unknown;
    hasPreferences: boolean;
    hasHealth: boolean;
  } = { hasPreferences: false, hasHealth: false };
  let healthObservationUnavailable = false;
  let evidenceMonitor: TrayEvidenceMonitor | null = null;
  let enforceBackgroundEscapeHatch = (): void => undefined;
  let statusItemForced = BACKGROUND_RELAUNCH && MODE === "production";
  /** AL-6 — the effective `desktop.keepRunningOnQuit`, off until the preferences are read */
  let keepRunningOnQuit = false;
  /** SD-2 — Play sounds and Quiet as fieldd last said them; null until the preferences are read, and nothing plays
   * until then (an unread "off" is still the person's) */
  let soundPreferences: SoundPreferences | null = null;
  let desktopSound: DesktopSound | null = null;
  /** SD-2 — the attached user's voice; the attention door speaks to whichever is current */
  let soundObserver: SoundObserver | null = null;
  /** SD-2 — the status item's Quiet row: Play sounds, the player, and while Quiet holds, when it ends (in this Mac's
   * time format). Quiet ends by itself, so the row is redrawn at its moment. */
  let quietEnds: ReturnType<typeof setTimeout> | null = null;
  const publishSounds = (): void => {
    if (quietEnds !== null) clearTimeout(quietEnds);
    quietEnds = null;
    if (soundPreferences === null || desktopSound === null) return;
    const until = soundPreferences.quietUntil;
    const quiet = until !== undefined && isQuiet(until, Date.now());
    trayController?.update({
      sounds: {
        on: soundPreferences.sounds,
        player: desktopSound.state(),
        ...(quiet
          ? {
              quietUntilText: new Intl.DateTimeFormat(undefined, {
                hour: "numeric",
                minute: "2-digit",
              }).format(new Date(until)),
            }
          : {}),
      },
    });
    if (quiet) {
      quietEnds = setTimeout(publishSounds, Math.min(until - Date.now() + 50, 2 ** 31 - 1));
      quietEnds.unref();
    }
  };
  const applyPreferences = (raw: unknown): void => {
    observedSnapshots.preferences = raw;
    observedSnapshots.hasPreferences = true;
    const parsed = AppPreferences.safeParse(raw);
    if (!parsed.success) {
      logger.warn(
        "desktop.tray.preferences_rejected",
        "The app-preference stream returned an invalid snapshot",
        { issueCount: parsed.error.issues.length },
      );
      return;
    }
    trayController?.update({
      // AL-5 — a background relaunch's status item is its one presence: shown until a window opens, whatever Settings
      // says (an app nobody can see is the defect AL-D8 exists for)
      showTray: parsed.data.showTray || statusItemForced,
      backgroundShell: parsed.data.backgroundShell,
    });
    screenshotShortcut?.setEnabled(parsed.data.screenshotHotkey);
    keepRunningOnQuit = parsed.data.keepRunningOnQuit;
    soundPreferences = {
      sounds: parsed.data.sounds,
      ...(parsed.data.soundsQuietUntil === undefined
        ? {}
        : { quietUntil: parsed.data.soundsQuietUntil }),
    };
    desktopSound?.prepare();
    publishSounds();
    enforceBackgroundEscapeHatch();
  };
  const applyEvidenceHealth = (raw: unknown): void => {
    observedSnapshots.health = raw;
    observedSnapshots.hasHealth = true;
    healthObservationUnavailable = false;
    evidenceMonitor?.updateRemote(raw);
  };

  // ---- UA-5 — the per-user pair bundles and the attachment wiring ----
  // A PairBundle is the DURABLE half: supervisor + coordinator, one per user,
  // cached so a resident user's pair survives switch-away headless (UA-D3/
  // UA-D15). The attachment wiring — observers, shell provider, preview
  // capture — belongs to the ATTACHED user alone and is rebuilt every switch;
  // background pairs run headless with no shell.* provider (the AH-3
  // provider-absence honesty is the renderer-side face of that).
  interface PairBundle {
    supervisor: FielddSupervisor;
    handles: FielddHandleCoordinator;
  }
  // AL-7 (`thinking-app-lifecycle.md` §8.1) — an UNPLANNED exit (a crash, a Force Quit, a signal) is said once, as one
  // native notification (OS chrome; DESIGN.md §9's words in shell-exit-notice.ts). Clicking it opens the crash report
  // when the crash manager holds one for this exit, the window otherwise.
  const showUnplannedExitNotice = async (
    record: ShellExitRecord | null,
    managerExit: ManagerExitRecord | null,
  ): Promise<void> => {
    if (isSmokeLike(MODE) || !Notification.isSupported()) return;
    // a crash report is the SHELL's (Electron's crash reporter holds no fieldd dump)
    const shellCrashed = record !== null && !record.planned;
    let crashReport = false;
    if (record !== null && !record.planned) {
      const since = record.at - CRASH_REPORT_WINDOW_MS;
      const list = await crashes.refresh().catch(() => null);
      crashReport =
        list?.artifacts.some((artifact) => !artifact.viewed && artifact.createdAt >= since) ??
        false;
    }
    const words = shellExitNotice(record, managerExit, {
      time: (at) =>
        new Date(at).toLocaleTimeString(undefined, {
          hour: "2-digit",
          minute: "2-digit",
        }),
      crashReport,
    });
    if (words === null) return;
    const notice = new Notification({ title: words.title, body: words.body });
    notice.on("click", () => {
      const reveal = crashReport ? revealSurface("open-diagnostics") : revealPrimaryWindow();
      void reveal.catch((error: unknown) => {
        logger.error(
          "desktop.shell_lease.notice_reveal_failed",
          "The notice could not open VibeField",
          error,
        );
      });
    });
    notice.show();
    logger.info("desktop.shell_lease.notice_shown", "The unplanned exit was said", {
      shell: shellCrashed,
      fieldd: managerExit !== null,
      crashReport,
    });
  };
  /** AL-7 — this shell holds every pair it keeps a handle to: each handle (a fresh boot of that pair included)
   * claims the lease, and the ATTACHED user's unplanned last exit is said once; a background user's is logged. */
  const claimLease = async (userId: string, handle: FielddHandle): Promise<void> => {
    let lastExit: ShellExitRecord | null;
    let lastManagerExit: ManagerExitRecord | null;
    try {
      const parsed = SystemShellAttachResult.safeParse(
        await handle.client.request("system.shell.attach", {}, { timeoutMs: LEASE_ATTACH_MS }),
      );
      if (!parsed.success) return;
      lastExit = parsed.data.lastExit;
      lastManagerExit = parsed.data.lastManagerExit ?? null;
    } catch (error) {
      logger.warn(
        "desktop.shell_lease.attach_failed",
        "This shell could not claim the pair's lease",
        {
          error: error instanceof Error ? error.message : String(error),
        },
      );
      return;
    }
    const shellCrashed = lastExit !== null && !lastExit.planned;
    if (!shellCrashed && lastManagerExit === null) return;
    if (lastExit !== null && !lastExit.planned) {
      logger.warn(
        "desktop.shell_lease.unplanned_exit",
        "The last shell on this pair went without saying why (a crash, a Force Quit or a signal)",
        { attached: userId === attached.userId, sessions: lastExit.sessions, at: lastExit.at },
      );
    }
    if (lastManagerExit !== null) {
      logger.warn(
        "desktop.shell_lease.fieldd_lost",
        "The fieldd before this one went without a goodbye to the floor (a crash)",
        {
          attached: userId === attached.userId,
          sessions: lastManagerExit.sessions,
          at: lastManagerExit.at,
        },
      );
    }
    if (userId === attached.userId) await showUnplannedExitNotice(lastExit, lastManagerExit);
  };
  // Item 212 (RV #29) — the plugin-runtime soak SIGKILLs the fieldd it owns every cycle and waits for main's
  // automatic replacement, so under the house intensity a run past three cycles in ten minutes would end in a crash
  // loop the lab caused itself. The soak names its own (test-only, read through the testing bundle's door, said
  // once); every other mode, the plain restart smoke's one cycle included, keeps the house's.
  const soakIntensity =
    MODE === "smoke-plugin-restart" ? (await testing()).pluginRuntimeSoakRecoveryIntensity() : null;
  const recoveryIntensity = soakIntensity ?? FIELDD_RECOVERY_INTENSITY;
  if (soakIntensity !== null) {
    logger.info(
      "desktop.fieldd.recovery_intensity",
      "The plugin-runtime soak names its own fieldd recovery intensity",
      { max: soakIntensity.max, windowMs: soakIntensity.windowMs },
    );
  }
  // Item 212 (RV #29) — every pair's recovery, said in the log; the attached pair's is said in the window too
  const logRecovery = (userId: string, state: FielddRecoveryState): void => {
    switch (state.kind) {
      case "recovering":
        logger.warn(
          "desktop.fieldd.recovering",
          "fieldd went away and starting it again failed; main tries again after a pause",
          { userId, attempt: state.attempt, of: state.of },
        );
        return;
      case "vault-paused":
        logger.warn("desktop.fieldd.vault_paused", "Storage is paused until the user retries", {
          state: state.state,
        });
        return;
      case "crash-loop":
        logger.error(
          "desktop.fieldd.crash_loop",
          "fieldd kept going away; main stopped starting it until a person asks",
          undefined,
          { userId, failures: state.failures, windowMs: recoveryIntensity.windowMs },
        );
        return;
      // RV #67 — up, and its replies silent (the supervisor logs the wedge kill of one it spawned, with silentMs)
      case "unresponsive":
        logger.warn(
          "desktop.fieldd.unresponsive",
          "fieldd stopped answering main; its terminal sessions keep running",
          { userId },
        );
        return;
      case "ready":
        logger.info("desktop.fieldd.recovered", "fieldd is up and answering again", { userId });
        return;
    }
  };
  // OB custody, C1 — the level, decided ONCE per boot and before the first supervisor
  // is built, from what this build is (a packaged shell on macOS whose own signature carries a team and the hardened
  // runtime) and never from what the disk holds. `files` is every other build: no keystore is made (its maker is
  // handed here and never called) and nothing below changes. At `sealed` the shell's root is read under the OS
  // keystore here and each pair is handed its secrets on stdin. Nothing of it reaches a window or a person:
  // a root that is unavailable starts no pair through the gate in `ensurePairBundle`, as any failed
  // start, and every later start reads it again by itself; a root made in this boot has the older pair it can no
  // longer reach stopped before the first start goes on.
  const custody = createShellCustody<FielddHandle>({
    level: await resolveCustodyLevel({
      platform: process.platform,
      packaged: app.isPackaged,
      ownIdentity: () => ownIdentity(),
    }),
    vibefieldRoot: user.rootReal,
    keystore: createElectronKeystore,
    // in fuid order: the order the older pairs are judged in, and each user named by their id, never by a path
    userRoots: () =>
      [...(readUsersFile(user.rootReal)?.users ?? [])]
        .sort((a, b) => a.fuid - b.fuid)
        .map((record) => ({ userId: record.userId, root: userRootFor(user.rootReal, record) })),
    logRoot,
    // fieldd's `audit.append` on the pair that just came up. Never through `appendShellAudit`: that door begins
    // with an ensure, and what custody recorded before a pair existed must never be what starts one
    audit: (pair, record) => pair.client.request("audit.append", record),
    log: logger.child({ component: "custody" }),
  });
  logger.info("desktop.custody.level", "The shell's custody level for this boot", {
    level: custody.level,
    state: custody.state(),
  });
  const pairBundles = new Map<string, PairBundle>();
  // 2026-12-19 — Eject of the vault's drive (vault-eject.ts), made below beside the vault's door: every pair's
  // change and the quit's latch tell it to read again which vaults run on which drives
  let vaultEject: VaultEject | null = null;
  // 2026-12-22 — tells each fieldd how the switch in Settings → Updates stands (automatic-checks.ts); null in a build
  // that has no updates
  let updateChecks: ReturnType<typeof tellUpdateChecks> | null = null;
  // Item 290 (D4; DESIGN.md §9 "The quit's words") — the quit's latch: the quit gate's hold sets it and its release
  // clears it (the gate port below). A switch or a new user is refused under it in James's words; the log hears which.
  // Item 315 — the hold and its release republish the window's desktop state, which carries `quitting`, so the window
  // ignores a press while VibeField quits (DESIGN.md §9). Before the state's first publish there is nothing to
  // republish; that first publish reads the latch itself.
  const quitLatch = createQuitLatch({
    onRefused: (what) =>
      logger.info(
        "desktop.quit.switch_refused",
        "A switch was refused because VibeField is quitting",
        { what },
      ),
    onHeld: () => {
      republishDesktopState?.();
      void vaultEject?.refresh();
    },
  });
  // Item 601 (2026-11-19) — every pair held, the one way: the quit gate's port and a signal's quit (the lifecycle's
  // `holdPairs`) share it, so a quit that leaves the pairs never starts one in their place
  const holdAllPairs = (): void => {
    quitLatch.hold();
    for (const bundle of pairBundles.values()) bundle.handles.holdForStop();
  };
  holdEveryPair = holdAllPairs;
  let windowRendererBoundary: ReturnType<typeof registerWindowBootstrap> | null = null;
  const ensurePairBundle = (
    userId: string,
    userRoot: string,
    environment?: Readonly<Record<string, string>>,
  ): PairBundle => {
    const existing = pairBundles.get(userId);
    if (existing !== undefined) return existing;
    // OB custody, C1 — this user root's custody: its own derived secrets, the same provider each time (it remembers
    // the marks a rebuilt supervisor would otherwise forget); undefined at `files`
    const pairCustody = custody.forUserRoot(userRoot);
    const sup = buildSupervisor({
      mode: MODE,
      rendererPolicyMode: RENDERER_POLICY_MODE,
      root: userRoot,
      resources,
      viteUrl: VITE_URL,
      logRoot,
      logger,
      userId,
      ...(environment !== undefined ? { environment } : {}),
      personPath: async () => (await personPath())?.path,
      ...(pairCustody !== undefined ? { custody: pairCustody } : {}),
    });
    // OB custody, C1 — every start of this pair goes through custody's gate: while the root is unavailable, or the
    // older pair a new root can no longer reach is still being stopped, the supervisor is never asked (at `files`
    // the gate is the function it is given)
    const startPair: FielddSupervisor["ensure"] = (options) => sup.ensure(options);
    // Item 212 (RV #29) — each pair has its own coordinator, so its own bounded recovery under the house intensity
    // (the soak's in its lab); only the attached pair's moves the link (fielddLink ignores the others).
    const handles: FielddHandleCoordinator = new FielddHandleCoordinator({
      upstreamEnsure: custody.gate(startPair),
      intensity: recoveryIntensity,
      // Item 290 — a bundle born while a person's quit holds every pair starts held, so it starts nothing
      heldAtBirth: quitLatch.held,
      onEnsureError: (error) => {
        fielddLink.ensureFailed(handles);
        pluginProvenance.invalidate();
        healthObservationUnavailable = true;
        evidenceMonitor?.markRemoteUnavailable();
        // A renderer reload has a fresh preload bridge. A second refused
        // bootstrap can leave the link unchanged, so replay its current state
        // to the attached window even if no link transition was published.
        if (handles === fielddHandles && handles.recovery.kind === "vault-paused") {
          republishDesktopState?.();
        }
        logger.error(
          "desktop.fieldd.ensure_failed",
          "A fieldd adoption/spawn attempt failed",
          error,
        );
      },
      onListenerError: (error) => {
        logger.error(
          "desktop.fieldd.observer_bind_failed",
          "A main-process fieldd observer could not bind",
          error,
        );
      },
      onState: (state) => {
        fielddLink.recoveryChanged(handles, state);
        logRecovery(userId, state);
        void vaultEject?.refresh();
      },
    });
    handles.onHandle((handle) => void claimLease(userId, handle));
    handles.onHandle((handle) => updateChecks?.tell(handle.client));
    handles.onHandle((handle) => {
      handle.client.onStatusChange(() => void vaultEject?.refresh());
      void vaultEject?.refresh();
    });
    const bundle = { supervisor: sup, handles };
    pairBundles.set(userId, bundle);
    return bundle;
  };
  // GT-8b — a harness drives the real product, so in every smoke-like mode the
  // OS opener RECORDS instead of opening: no test run puts a page in the user's
  // browser or a window in their Finder. The godview smoke's link row reads it.
  const harnessShellOpens: { opened: string[]; revealed: string[] } | null = isSmokeLike(MODE)
    ? { opened: [], revealed: [] }
    : null;
  // IN-2 wiring (2026-12-04) — the apps' windows are made by ONE getter: at the first open, or when an installed app's
  // tile asks for its window first. Every door they meet is asked on main's own connection (app-window-ports.ts); the
  // installer's door is read at each use, since it starts after the window may.
  const appWindowAsk = async (method: string, payload: unknown): Promise<unknown> => {
    const client = appWindowFieldd;
    if (client === null) throw { kind: "UNAVAILABLE" };
    return await client.request(method, payload);
  };
  // Install as App is the attached person's only where the door holds their record (2026-12-20): Delete all data
  // moves every app of that record to the Trash, so nobody else's install goes into it.
  const appWindowPorts = appWindowPortsOver({
    ask: appWindowAsk,
    installed: () => installedApps.forWindowOf(vitalsUserRoot),
  });
  /** PB-2: the windows' cards and "· Public" follow this desktop's share board, on the live client */
  const followAppWindowShares = (client: FielddHandle["client"]): void => {
    appWindowShares?.();
    let stopped = false;
    let stop: (() => void) | null = null;
    appWindowShares = () => {
      stopped = true;
      stop?.();
    };
    const tell = (payload: unknown): void => {
      const shares = shareBoardOf(payload);
      if (shares !== undefined && !stopped) appWindows?.sharesChanged(shares);
    };
    void client
      .subscribe("artifact.share.subscribe", {}, (payload) => tell(payload))
      .then(
        (subscription) => {
          if (stopped) {
            subscription.unsubscribe();
            return;
          }
          stop = subscription.unsubscribe;
          tell(subscription.snapshot);
        },
        (error: unknown) =>
          logger.warn(
            "desktop.app_window.shares_unfollowed",
            "The apps' windows could not follow the share board; each card asks its own share",
            { reason: error instanceof Error ? error.name : "unknown" },
          ),
      );
  };
  const appWindowHost = (): AppWindowHost => {
    if (appWindows !== null) return appWindows;
    appWindows = createAppWindowHost({
      mode: MODE,
      viteUrl: VITE_URL,
      preloadPath: APP_WINDOW_PRELOAD_PATH,
      pageProxy: new PageProxy({
        ask: () => appWindowAsk("system.shell.pageProxy", {}),
        logger: logger.child({ component: "app-window.proxy" }),
      }),
      openExternal: (url) => shell.openExternal(url),
      writeClipboard: (text) => clipboard.writeText(text),
      quit: () => app.quit(),
      placesFile: join(app.getPath("userData"), "app-windows.json"),
      // IN-4's way in (openInShim): the doors a window uses today, asked as the local shell
      reveal: async (target) => {
        if (target.kind === "page") {
          await appWindowAsk("artifact.open", { appId: target.appId, reveal: true });
          return;
        }
        const listed = ArtifactListResult.parse(await appWindowAsk("artifact.list", {}));
        const row = listed.artifacts.find((each) => each.artifactId === target.artifactId);
        if (row === undefined) throw { kind: "NOT_FOUND" };
        await appWindowAsk("artifact.reveal", { artifactKey: row.artifactKey });
      },
      ports: () => appWindowPorts,
      logger: logger.child({ component: "app-window" }),
    });
    if (appWindowFieldd !== null) followAppWindowShares(appWindowFieldd);
    return appWindows;
  };
  // PT-S3 (D2) — and main's simctl calls are COUNTED, by name — never an argument, so never a UDID: the phone rows read
  // them on the live census (`state().simulator.simctl`). Production counts nothing.
  const harnessSimctlCalls: SimctlCallCounts | null = isSmokeLike(MODE) ? simctlCallCounts() : null;
  // Item 658 (2026-11-26) — the pages smoke's witness: made only unpackaged, in the canvas smoke, in a marked run
  // that asks for it (`--pages`). It hears main's pages lines and is handed, with main's ONE pages plane, to the
  // canvas smoke's pages rows; no other mode and no package ever makes it.
  const pagesWitness =
    !app.isPackaged && MODE === "smoke-canvas" && pagesWitnessAsked(process.env, process.argv)
      ? (await testing()).createPagesEngineWitness({ mark: process.env["VF_SMOKE_RUN"] })
      : null;
  // BP-S7 (2026-11-27) — the user roots whose deleted browser profiles' folders were swept in this process: each at its
  // first attachment, never again until the next start (a profile deleted while VibeField runs keeps its Electron session
  // until the app quits, so its folder waits for the next start's sweep)
  const sweptBrowserProfileRoots = new Set<string>();
  // VS (2026-12-19) — the vault's operations, one at a time for each person; made before the first attachment, which
  // tells it when that person's fieldd starts
  const maintenance = new VaultMaintenance(vaultRunner(resources));
  const wireAttachment = (
    bundle: PairBundle,
    userRoot: string,
  ): { offersConnect(): boolean; dispose(): void } => {
    // Item 212 (RV #29) — the link follows this pair now: its recovery as it stands, its client's word from the
    // observers below
    fielddLink.attach(bundle.handles);
    const observers = new RecoveringFielddObservers(bundle.handles, {
      onStatus: (status) => {
        if (status !== "ready") pluginProvenance.invalidate();
        fielddLink.clientStatus(status);
        logger.info("desktop.fieldd.link_state_changed", "fieldd link state changed", {
          status,
        });
      },
      observePlugins: (client) => pluginProvenance.observe(client),
      onPreferences: applyPreferences,
      onHealth: applyEvidenceHealth,
      onError: (kind, error) => {
        if (kind === "health") {
          healthObservationUnavailable = true;
          evidenceMonitor?.markRemoteUnavailable();
        }
        const [event, message] =
          kind === "plugins"
            ? [
                "desktop.plugins.log_provenance_unavailable",
                "Plugin log provenance could not follow the fieldd registry",
              ]
            : kind === "preferences"
              ? [
                  "desktop.tray.preferences_unavailable",
                  "Desktop behavior preferences could not be observed",
                ]
              : [
                  "desktop.tray.evidence_health_unavailable",
                  "The tray could not observe diagnostic evidence health",
                ];
        logger.error(event, message, error);
      },
    });
    const artifactPreviewCapture = new ArtifactPreviewCapture({
      dataDir: userRoot,
      native: electronArtifactPreviewNative(),
      // Item 519 (2026-11-18): a capture session that is never reused again, said with its reason alone.
      onSessionRetired: (reason, captures) =>
        logger.warn(
          "desktop.artifact_preview.session_retired",
          "A preview capture session was retired and will not be reused",
          { reason, captures },
        ),
    });
    // AP-2 (2026-12-03) — the dealt icons' painter: fieldd asks it for pictures (`shell.icons.draw`), and it draws each
    // in a hidden window of its own that loads the app's drawing document, then writes it under this user's root.
    // IN-1's Mac icon file is drawn by the same painter (`dealt-icons/mac-icon.ts`). The installer's port (IN-3) is
    // made over it just below: `dealNow(target)` asks this user's daemon to deal the app (a page is never dealt, AP-7a,
    // and never installed, AP-7b, 2026-12-04: the installer asks it of an app alone, and a page answers no face) and
    // draws its Mac set; `macIcon(face)` answers the file's bytes.
    const dealtIconPainter = new DealtIconPainter({
      dataDir: userRoot,
      open: () => openDealtIconSurface(dealtIconsDocumentUrl(MODE, VITE_URL)),
      logger,
    });
    const attachedIconInstaller = createDealtIconInstaller({
      painter: dealtIconPainter,
      deal: fielddDealer(() => bundle.handles.currentHandle?.client ?? null, logger),
      logger,
    });
    dealtIconInstaller = attachedIconInstaller;
    // P8b-2: keep the plugin protocol's authority pointed at the LIVE client.
    // Read at call time rather than captured, for the same reason the roster
    // reads its attachment at call time — a user switch or a daemon bounce
    // replaces the handle, and a captured one would authorize against a
    // connection that is no longer this device's fieldd.
    const stopPluginModuleClient = bundle.handles.onHandle((handle) => {
      pluginModuleClient = handle.client;
    });
    // VT-2: Vitals follows the LIVE client the same way, for the same reason.
    vitalsUserRoot = userRoot;
    const stopVitalsClient = bundle.handles.onHandle((handle) => {
      vitalsFieldd = handle.client;
      vitals?.setFieldd(handle.client);
    });
    // IN-2: the apps' windows follow the live client too, and its share board (IN-2 wiring)
    const stopAppWindowClient = bundle.handles.onHandle((handle) => {
      appWindowFieldd = handle.client;
      if (appWindows !== null) followAppWindowShares(handle.client);
    });
    const daemonBootFence = new FielddDaemonBootFence();
    const stopDaemonBootFence = bundle.handles.onHandle((handle) => {
      const transition = daemonBootFence.observe(handle);
      if (transition === null) return;
      const replacement = windowRendererBoundary?.requestAllReplacements() ?? {
        requested: 0,
        unavailable: 0,
      };
      // EY-1 (C3, 2026-11-24): a run is of the fieldd that named it. The new fieldd's pages room knows none of the old
      // one's runs, so the message that ends a run in main can never come for them: main ends them itself, custody's
      // half at once and the pages broker's through the plane's own door (`endRunsOfGoneFieldd`)
      const custody = liveSurfaceAuthority;
      const plane = pagesPlane;
      if (custody !== null) {
        endRunsOfGoneFieldd({
          custody,
          control: (params, ctx) =>
            plane === null ? Promise.reject({ kind: "UNAVAILABLE" }) : plane.control(params, ctx),
          warn: (event, fields) => logger.warn(event, "pages plane", fields),
        });
      }
      // EY-1 (C3, 2026-11-24): a run that made no page is the broker's alone, and custody names it to nobody
      void plane?.endEveryRun();
      logger.warn(
        "desktop.fieldd.boot_authority_changed",
        "fieldd restarted; every surviving window is replaced once its board is saved",
        { ...transition, ...replacement },
      );
    });
    // VS (2026-12-19): a fieldd of this person's started, so services a vault operation left down are up again: what
    // main keeps of it says so to the window made again
    const stopVaultServices = bundle.handles.onHandle(() => maintenance.started(userRoot));
    // BP-S3 (2026-11-27) — the attached user's browser profiles on this Mac, main's to keep, beside their folders: Clear
    // plans on the list, the mint reads it, and each change is told to every window of the user (the whole list). A
    // change that lands after a switch replaced this list tells nobody: the windows are the next user's then.
    const profileList: BrowserProfilesStore = new BrowserProfilesStore({
      file: join(userRoot, ...LAYOUT.BROWSER_PROFILES_FILE),
      logger: logger.child({ component: "live-surfaces.browser-profiles" }),
      onChanged: (list) => {
        if (liveSurfaceSupport?.browserProfiles !== profileList) return;
        for (const contents of registry.productContents()) {
          if (!contents.isDestroyed()) contents.send(IPC_CHANNELS.browserProfilesChanged, list);
        }
      },
    });
    // BP-S7 (2026-11-27) — THE SWEEP, at this start and before any mint: each deleted profile's folder is removed from
    // under this user's profiles' root alone (live-surfaces/browser-profiles-sweep.ts: a removed ref's digest-named
    // folder, resolved and held under the root first). It runs to its end here, before this user's support and custody
    // are made below, so no page has minted and no session of this process has opened a folder of this user's.
    // BP mend 3 (2026-11-28): and the list's leftover temporaries are removed, and each removed id no folder of stands
    // now is forgotten (deletions never run out: ids are never minted again, and the mint mints only listed ids)
    if (!sweptBrowserProfileRoots.has(userRoot)) {
      sweptBrowserProfileRoots.add(userRoot);
      profileList.sweepLeftovers(userRoot);
      const swept = sweepRemovedBrowserProfiles({
        list: profileList.read(),
        userRoot,
        packaged: app.isPackaged,
        logger: logger.child({ component: "live-surfaces.browser-profiles" }),
      });
      if (swept.forgettable.length > 0) void profileList.forget(swept.forgettable);
    }
    // DT-1c — production surface custody behind the provider doors. Window
    // resolution reads the live boundary at CALL time (it is assigned later in
    // boot, like requestReplacement's use below); hosts are looked up by the
    // webContents identity the boundary proved.
    liveSurfaceSupport = createProductionLiveSurfaceSupport({
      capture: resources.macosLiveSurfaceCapture,
      // PT-4: a browser page's persistent profile is its USER's — under the user's root, never Electron's own userData
      browserProfilesRoot: join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR),
      // BP-D6: a packaged shell's profiles (its cookie store encrypted — ESP-11's fuse) carry their own name, so an
      // unpackaged shell never opens one, whatever data root it was started on
      browserProfilesPackaged: app.isPackaged,
      // BP-S3: Clear plans on the person's list: one profile, or the desk's and every listed one
      browserProfiles: profileList,
      // PT-S2 (R4): a bound phone's Open Settings — the fixed Screen Recording address the screenshot door opens, through
      // the harness's gate: a smoke records it, and System Settings never opens under a test
      openSettings: () => {
        const url = "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";
        if (harnessShellOpens === null) return shell.openExternal(url);
        harnessShellOpens.opened.push(url);
        return Promise.resolve();
      },
      // Item 568: which simulators this shell booted, kept in its own userData, so one a crash left running is its own
      // again at the next start
      simulatorBootedFile: join(app.getPath("userData"), "simulator", "booted.json"),
      // PT-S3 (P2): a smoke's simctl developer directory, the probe's ONLY candidate (SIM-NONE points it at an empty one)
      ...(SMOKE_SIMCTL_DEVELOPER_DIR === undefined
        ? {}
        : { simctlCandidates: [SMOKE_SIMCTL_DEVELOPER_DIR] }),
      // PT-S3 (D2): a smoke's count of main's simctl calls, by name (above) — the census's `simctl`
      ...(harnessSimctlCalls === null ? {} : { simctlCalls: harnessSimctlCalls }),
      logger: logger.child({ component: "live-surfaces.capture" }),
      // EY-1 (7b, 2026-11-19): main's ONE control-target registry resolves a page's target by Electron's own id
      controlTargetResolver: (targetId) => webContents.fromDevToolsTargetId(targetId),
    });
    if (!app.isPackaged && process.env["FIELDD_DATA_DIR"] === undefined && !isSmokeLike(MODE)) {
      // BP-D6: an unpackaged shell started by hand on the packaged app's data root — said once, here
      logger.info(
        "desktop.live_surfaces.browser_profiles_unpackaged",
        "an unpackaged shell on the packaged app's data root keeps its own browser profiles; the packaged app's are never opened",
      );
    }
    liveSurfaceAuthority = new LiveSurfaceAuthority({
      resolveWindow: (identity) => windowRendererBoundary?.resolveCurrent(identity) ?? null,
      hostFor: (webContentsId) => {
        for (const host of liveSurfaceWindowHosts.values()) {
          if (!host.window.isDestroyed() && host.window.webContents.id === webContentsId) {
            return host;
          }
        }
        return null;
      },
      factories: liveSurfaceSupport.factories,
      enumeration:
        resources.macosLiveSurfaceCapture === null ? null : liveSurfaceSupport.enumeration,
      // PT-S2 (R11): answered everywhere — a shell with no capture half lists no device
      simulatorDevices: liveSurfaceSupport.simulatorDevices,
      // PT-S3 (D1): main's simulator census on `state()` — counts only, read and never made
      simulatorCensus: liveSurfaceSupport.census,
      logger: logger.child({ component: "live-surfaces.authority" }),
      // EY-1 (1f, 2026-11-19): a run's pages land in the windows that host a desk, and an ended
      // run's own session is emptied once its last page is gone
      productWindows: () => liveSurfaceProductWindows(liveSurfaceWindowHosts.values()),
      clearRunPartition: createRunPartitionClearer((partition) =>
        session.fromPartition(partition, { cache: true }),
      ),
      // EY-1 (7b, 2026-11-19): a page made for a run and let go unadopted ends the broker's wait
      // EY-1 (C8, 2026-11-24): custody's word goes on as custody said it, `failed` among them (a row holds this
      // line), and the pages plane's port names all four.
      onMadeDisposed: (run, surfaceId, why) => pagesPlane?.madeGone(run, surfaceId, why),
      // BP-S3 (2026-11-27): a named persistent profile mints only while the person's list holds it
      browserProfiles: profileList,
    });
    // EY-1 (7b, 2026-11-19) — the pages plane on main's custody: the registry's bindings, the authority's page
    // state, the support's page class. Nothing listens and no engine starts until an agent's first call.
    const pagesSupport = liveSurfaceSupport;
    const pagesAuthority = liveSurfaceAuthority;
    const pagesLogger = logger.child({ component: "pages" });
    pagesPlane = composePages({
      lookupBinding: (surfaceId) => pagesSupport.controlTargets?.lookupPrivate(surfaceId) ?? null,
      pageState: (surfaceId) => pagesAuthority.agentPageState(surfaceId),
      pageClass: (surfaceId) => pagesSupport.pageClass(surfaceId),
      custody: pagesAuthority,
      portOf: (contents) => browserAgentPortOf(contents),
      engine: () =>
        pagesEngineOf(
          engineAgentOf({
            chrome: process.versions.chrome,
            platform: process.platform,
            arch: process.arch,
            systemVersion: process.getSystemVersion(),
          }),
          process.versions,
        ),
      input: agentInput,
      makeWss: makeBridgeWss,
      broker: {
        enginePath: () => resources.pagesEnginePath,
        packaged: app.isPackaged,
        // a package's engine is judged by the team that signed this app
        appBundlePath:
          app.isPackaged && process.platform === "darwin" ? bundlePathOf(process.execPath) : null,
        env: process.env,
        // item 658 (2026-11-26): the supervisor's testing hook, the pages smoke's witness alone; every other start
        // passes none, so no engine child is held outside the supervisor
        ...(pagesWitness === null ? {} : { onSpawned: pagesWitness.onSpawned }),
      },
      log: {
        info: (event, fields) => {
          pagesWitness?.line(event, fields);
          pagesLogger.info(event, "pages plane", fields);
        },
        warn: (event, fields) => {
          pagesWitness?.line(event, fields);
          pagesLogger.warn(event, "pages plane", fields);
        },
      },
    });
    const shellProvider = new RecoveringShellProvider(
      bundle.handles,
      {
        parentWindow: () => BrowserWindow.getFocusedWindow() ?? registry.primary(),
        showOpenDialog: (parent, options) => dialog.showOpenDialog(parent, options),
        showSaveDialog: (parent, options) => dialog.showSaveDialog(parent, options),
        documentsPath: () => app.getPath("documents"),
        openExternal: (url) => {
          if (harnessShellOpens === null) return shell.openExternal(url);
          harnessShellOpens.opened.push(url);
          return Promise.resolve();
        },
        revealPath: (path) => {
          if (harnessShellOpens === null) return shell.showItemInFolder(path);
          harnessShellOpens.revealed.push(path);
        },
        // MA-D16 (2026-11-24): a made app's local view, found under THIS user's root by its app and its page's digest
        // (made-app-local.ts), then handed to the default browser through the same gate as every other open: a smoke
        // records the file's URL and opens nothing
        openMadeApp: async (params) => {
          const file = await madeAppLocalFile(userRoot, params);
          if (!file.ok) throw { kind: file.kind };
          if (harnessShellOpens === null) return shell.openExternal(file.url);
          harnessShellOpens.opened.push(file.url);
        },
        // IN-2 (2026-12-03): an app in a window of its own, made at the first open (app-windows.ts). A harness records
        // the app's URL and opens no window, as every open of a run does
        openAppWindow: async (params) => {
          if (harnessShellOpens !== null) {
            harnessShellOpens.opened.push(params.url);
            return;
          }
          await appWindowHost().open(params);
        },
        captureArtifactPreview: (params, signal) => artifactPreviewCapture.capture(params, signal),
        drawDealtIcon: async (params, signal) => ({
          drawn: true,
          ...(await dealtIconPainter.draw(params.face, params.set, signal)),
        }),
        // IN-3 (2026-12-04) — an installed copy follows its thing: fieldd tells a moved title, or this desktop's own
        // removal, and Install as App's door of the moment renames the copy or puts it in the Trash
        appRetitled: (params) => installedAppsTold.retitled(params),
        appGone: (params) => installedAppsTold.gone(params),
        requestRendererReplacement: ({ rendererParticipant }) => ({
          requested: windowRendererBoundary?.requestReplacement(rendererParticipant) === true,
        }),
        enumerateSurfaceSources: (params) => {
          const authority = liveSurfaceAuthority;
          if (authority === null) return Promise.reject({ kind: "UNAVAILABLE" });
          return authority.enumerate(params);
        },
        mintSurfaceTicket: async (params) => {
          const authority = liveSurfaceAuthority;
          if (authority === null) throw { kind: "UNAVAILABLE" };
          return authority.mint(params);
        },
        releaseSurface: async (params) => {
          const authority = liveSurfaceAuthority;
          if (authority === null) throw { kind: "UNAVAILABLE" };
          return authority.release(params);
        },
        controlSimulator: async (params, signal, deadlineAt) => {
          if (!liveSurfaceSupport) throw { kind: "UNAVAILABLE" };
          return liveSurfaceSupport.controlSimulator(params, signal, deadlineAt);
        },
        listSimulatorDevices: async () => {
          const authority = liveSurfaceAuthority;
          if (authority === null) throw { kind: "UNAVAILABLE" };
          return authority.simulatorDevices();
        },
        // EY-1 (7b, 2026-11-19): an agent's call on a page, answered by main's pages broker
        controlSurface: async (params, signal, deadlineAt) => {
          const plane = pagesPlane;
          if (plane === null) throw { kind: "UNAVAILABLE" };
          return plane.control(params, { signal, deadlineAt });
        },
      },
      logger.child({ component: "shell.provider" }),
    );
    // TS-4 (TS-D7) — after Not now: the status item's Connect Your Devices…
    // while this Mac is not connected, and the away notice when the last window
    // closes with agents running, once per 30 days (`connect-asks.ts`). Each
    // opens the Connect door the face menu's row opens.
    // the two deciders write through each other's door: typed, so neither infers the other
    const connectAsks: ConnectAsks = new ConnectAsks({
      now: () => Date.now(),
      ask: (moment): Promise<void> => linkNotices.setupMoment(moment, "asked"),
    });
    const openConnect = (): void => {
      void revealSurface("open-connect").catch((error: unknown) => {
        logger.error(
          "desktop.connect_ask.reveal_failed",
          "Connect Your Devices… could not open the Connect door",
          error,
        );
      });
    };
    // TS-5 (TS-D9; TS-D18 d) — the link's notices, said outside the app once:
    // connected, a device joined, the renewal 3 days out. A click opens
    // Settings → Devices. A smoke never puts one on the person's screen.
    const linkNotices: LinkNoticeObserver = new LinkNoticeObserver(
      bundle.handles,
      {
        now: () => Date.now(),
        focused: () => BrowserWindow.getFocusedWindow() !== null,
        notify: (words) => {
          if (isSmokeLike(MODE) || !Notification.isSupported()) return;
          const notice = new Notification({ title: words.title, body: words.body });
          notice.on("click", () => {
            void revealSurface("open-devices").catch((error: unknown) => {
              logger.error(
                "desktop.link_notice.reveal_failed",
                "The notice could not open Settings → Devices",
                error,
              );
            });
          });
          notice.show();
        },
      },
      connectAsks,
      (error) =>
        logger.error(
          "desktop.link_notice.observe_failed",
          "The link's notices could not follow fieldd",
          error,
        ),
    );
    // One OS notice whose click brings the primary window forward onto `opens`: an agent's notify (CP-3) and the
    // field's voice away (SD-3) share it. `silent` keeps macOS's own sound off where VibeField plays its own.
    const showViewNotice = (
      words: { readonly title: string; readonly body: string; readonly opens: FrameView },
      options: { readonly silent: boolean; readonly event: string },
    ): void => {
      const notice = new Notification({
        title: words.title,
        body: words.body,
        silent: options.silent,
      });
      notice.on("click", () => {
        void revealPrimaryWindow().then(
          (window) => {
            if (!window.isDestroyed()) viewStates?.ensure(window.webContents).set(words.opens);
          },
          (error: unknown) => {
            logger.error(options.event, "The notice could not open its view", error);
          },
        );
      });
      notice.show();
    };
    // CP-3 (CP3-D5 A) — an agent's notify, said outside the app while no
    // VibeField window is in front; the window's status line says it inside.
    // A click opens Chat, whoever told it. A smoke never puts one on the
    // person's screen.
    const needsNotices = new NeedsNoticeObserver(
      bundle.handles,
      {
        focused: () => BrowserWindow.getFocusedWindow() !== null,
        notify: (words) => {
          if (isSmokeLike(MODE) || !Notification.isSupported()) return;
          showViewNotice(words, { silent: false, event: "desktop.needs_notice.reveal_failed" });
        },
      },
      (error) =>
        logger.error(
          "desktop.needs_notice.observe_failed",
          "Agents' notices could not follow fieldd",
          error,
        ),
    );
    // SD-2 and SD-3 (DESIGN.md §14 "When it speaks", "Where it plays", "Away") — every desktop's agents through
    // fieldd's mesh board, heard by the field's voice: played while Play sounds is on and Quiet does not hold, in front
    // and away; and away, each request it says raises its notices too, silent, played or not (sound and notice are two
    // separate things). It listens where a player can play or the OS can show a notice. Neither a harness nor a MARKED
    // run (`VF_SMOKE_RUN`) ever shows one, as neither makes a sound.
    const voice =
      desktopSound?.state() === "ready" || Notification.isSupported()
        ? new SoundObserver(
            bundle.handles,
            {
              front: () => BrowserWindow.getFocusedWindow() !== null,
              theme: () => themeOwner?.current().resolved ?? "light",
              preferences: () => soundPreferences ?? { sounds: false },
              now: () => Date.now(),
              play: (cue, options) => desktopSound?.play(cue, options),
              notice: (words) => {
                if (isSmokeLike(MODE) || process.env["VF_SMOKE_RUN"] !== undefined) return;
                if (!Notification.isSupported()) return;
                showViewNotice(words, { silent: true, event: "desktop.away_notice.reveal_failed" });
              },
            },
            (error) =>
              logger.error(
                "desktop.sound.observe_failed",
                "The field's sounds could not follow fieldd",
                error,
              ),
          )
        : null;
    soundObserver = voice;
    const offerConnect = (): void => {
      trayController?.update({ connectDevices: connectAsks.offersConnect() });
    };
    const stopOffer = connectAsks.onChange(offerConnect);
    offerConnect();
    const onAway = (): void => {
      if (!staysResident() || isSmokeLike(MODE) || !Notification.isSupported()) return;
      const handle = bundle.handles.currentHandle;
      if (handle === null) return;
      void handle.client.request("agent.list", {}).then(
        (list) => {
          const words = connectAsks.away(workingAgents(list));
          if (words === null) return;
          const notice = new Notification({
            title: words.title,
            body: words.body,
            actions: [{ type: "button", text: "Connect…" }],
            closeButtonText: "Not now",
          });
          notice.on("click", openConnect);
          notice.on("action", openConnect);
          notice.show();
        },
        (error: unknown) =>
          logger.warn(
            "desktop.connect_ask.census_failed",
            "The away notice could not count agents",
            { reason: error instanceof Error ? error.message : String(error) },
          ),
      );
    };
    app.on("window-all-closed", onAway);
    return {
      // the status item may be made after the link was first read
      offersConnect: () => connectAsks.offersConnect(),
      dispose: () => {
        observers.dispose();
        app.off("window-all-closed", onAway);
        stopOffer();
        trayController?.update({ connectDevices: false });
        linkNotices.dispose();
        needsNotices.dispose();
        voice?.dispose();
        if (soundObserver === voice) soundObserver = null;
        shellProvider.dispose();
        stopDaemonBootFence();
        stopVaultServices();
        stopPluginModuleClient();
        pluginModuleClient = null;
        stopVitalsClient();
        if (dealtIconInstaller === attachedIconInstaller) dealtIconInstaller = null;
        dealtIconPainter.dispose();
        vitalsFieldd = null;
        vitals?.setFieldd(null);
        stopAppWindowClient();
        appWindowFieldd = null;
        appWindowShares?.();
        appWindowShares = null;
      },
    };
  };

  /** The live attachment — usersUpdate and the roster read it at CALL time,
   * never a captured boot value (the switch reassigns it). rootReal is the
   * VibeField root and never moves. */
  let attached = user;
  // AR-7 — the godview smoke types an agent's name into a pane, and nothing of
  // the machine owner's may answer it: its person (a throwaway HOME), a stub
  // standing in for the agent, and that stub recorded as the agent's ACTIVE
  // install are staged into this run's OWN root before the pair boots — fieldd
  // composes an agent's executable once, at boot — and the pair runs as the
  // person. Never into an injected FIELDD_DATA_DIR (someone else's root), never
  // for the direct proof. The perf lab also uses this isolated shell profile so
  // measurements never launch or prewarm the owner's agents.
  const typedAgent =
    (MODE === "smoke-godview" || MODE === "terminal-perf-lab" || MODE === "godview-perf-lab") &&
    !process.argv.includes("--terminal-direct-proof") &&
    process.env["FIELDD_DATA_DIR"] === undefined
      ? (await testing()).stageTypedAgent({ vibefieldRoot: user.rootReal })
      : undefined;
  // FG — the first-run smoke answers the Setup Assistant as a person of its own, staged the same way: a throwaway
  // HOME, the typed agent's one conversation, and one stub as every launchable row's active install.
  const firstRun =
    MODE === "smoke-first-run" && process.env["FIELDD_DATA_DIR"] === undefined
      ? (await testing()).stageFirstRun({ vibefieldRoot: user.rootReal })
      : undefined;
  const bootBundle = ensurePairBundle(
    user.userId,
    root,
    typedAgent?.environment ?? firstRun?.environment,
  );
  supervisor = bootBundle.supervisor;
  fielddHandles = bootBundle.handles;
  // SD-2 (DESIGN.md §14 "In VibeField") — the desktop's sound: the system-sound player, the renders made off main's
  // thread (one worker, bundled beside main as sound-worker.cjs, unref'd so it never holds a quit) and kept under
  // userData/sound/<score>, and the window's three doors. A harness renders and never plays (`audible`).
  const soundLogger = logger.child({ component: "sound" });
  const soundDir = join(app.getPath("userData"), "sound");
  const soundRenderer = createSoundRenderer({ path: join(__dirname, "sound-worker.cjs") });
  const sound = createDesktopSound({
    player: createSoundPlayer({
      platform: process.platform,
      path: resources.desktopSoundPlayerPath ?? null,
      onError: (error) =>
        soundLogger.warn("desktop.sound.unavailable", "The sound player is unavailable", {
          error,
        }),
    }),
    renders: new SoundRenders({
      dir: soundDir,
      render: (cue, options) => soundRenderer.render(cue, options),
      onFile: ({ cue, key, outcome, ms }) =>
        soundLogger.info(
          `desktop.sound.${outcome}`,
          outcome === "rendered"
            ? "A sound was rendered"
            : "A sound an earlier launch rendered was found",
          { cue, key, ms },
        ),
    }),
    theme: () => themeOwner?.current().resolved ?? "light",
    preferences: () => soundPreferences,
    // A harness never makes a sound: neither a harness mode nor a MARKED run (`VF_SMOKE_RUN`), which a packaged
    // production-mode app runs under in smoke:update. The output device is the person's, as their clipboard is (HN-3,
    // `keepHarnessClipboard` above); gate:landing runs on their Mac. A stray mark only quiets an app.
    audible: !isSmokeLike(MODE) && process.env["VF_SMOKE_RUN"] === undefined,
    log: soundLogger,
  });
  desktopSound = sound;
  publishSounds();
  registerSoundDoors(registry, windowInFront, {
    attention: (attention) => soundObserver?.attention(attention),
    preview: (cue) => sound.preview(cue),
    state: () => sound.state(),
  });
  void pruneStaleScores(soundDir).then((stale) => {
    if (stale.length > 0) {
      soundLogger.info("desktop.sound.pruned", "Older scores' renders were removed", {
        count: stale.length,
      });
    }
  });
  sound.prepare();
  let attachmentWiring = wireAttachment(bootBundle, root);
  let attachmentDisposer = (): void => attachmentWiring.dispose();
  shellDisposers.add(attachmentDisposer);
  // Quit path: background bundles are not reachable through the module-lets
  // disposeShellState/lifecycle own — the attached bundle is skipped here
  // because those paths already dispose it (and the supervisor via
  // getSupervisor).
  shellDisposers.add(() => {
    for (const bundle of pairBundles.values()) {
      if (bundle.handles === fielddHandles) continue;
      bundle.handles.dispose();
      const leave = lifecycleFlow?.leaveReason;
      void bundle.supervisor
        .dispose(leave === undefined ? undefined : { leave })
        .catch(() => undefined);
    }
    pairBundles.clear();
  });

  // ensure() starts NOW; the window never waits for it (ESR-8 / design-03
  // §4.3 v0.3 — the splash is the honest face while the daemon comes up).
  // Every later retry uses the same coordinator, so recovery rebinds main too.
  const fielddReady = fielddHandles.ensure();
  void fielddReady.catch(() => undefined);

  if (MODE === "smoke") {
    await (await testing()).runSmoke(await fielddReady, supervisor, root, closeEvidence);
    return;
  }

  windowRendererBoundary = registerWindowBootstrap(
    registry,
    // the guarded road, never the coordinator itself: a window destroyed after teardown retires its token
    // with none attached, and a bare `fielddHandles!` there was a TypeError at every quit (History QA, 2026-11-24)
    ensureFieldd,
    DESKTOP_BOOT_ID,
    logger.child({ component: "ipc.bootstrap" }),
  );
  // HR-V5 (2026-11-28, S19.5) — the product window's video door: the grant the thread hands over is held for the
  // hook armed above (one grant; the window's own `null` or its next document clears it)
  registerMediaGrantDoor(registry, mediaGrants, logger.child({ component: "ipc.media" }));

  // UA-3 — the Account page's profile write: main owns users.json (UA-D10),
  // mutates under the §3.3 lock, and refreshes the tray label in step.
  // UA-5: the handlers read `attached` at CALL time — a switch re-targets
  // them without re-registration.
  // UA-7: the record rules are `applyProfileUpdate`'s (users-profile.ts). A
  // refused face throws its sentence out of the lock with nothing written.
  registerUsersUpdate(
    registry,
    {
      read: async () => {
        const file = readUsersFile(attached.rootReal);
        const record = file?.users.find((u) => u.userId === attached.userId);
        if (record === undefined) {
          throw new Error("the attached user vanished from users.json");
        }
        return record;
      },
      apply: async (params) => {
        // The user the page asked about, read once: a switch landing while
        // this waits on the lock must not re-aim the write at the next user.
        const userId = attached.userId;
        const updated = await mutateUsersFile(attached.rootReal, {}, (file) => {
          applyProfileUpdate(file, userId, params);
        });
        const record = updated.users.find((u) => u.userId === userId);
        if (record === undefined) {
          throw new Error("the attached user vanished from users.json");
        }
        // A face write can move a face-less user's deal onto the face this user
        // just gave up, so the whole roster redraws, not just this row.
        if (params.name !== undefined || params.face !== undefined) {
          trayController?.update(trayUsers());
        }
        return record;
      },
    },
    logger.child({ component: "ipc.users" }),
  );

  // ---- UA-5 — attach/switch (UA-D15) and the roster surface ----
  /** UA-7: every user carries the face the machine SHOWS for them, i.e. the
   * written face or `effectiveFaces`' deal. It is the same policy the page
   * reads, so the tray and the Account page agree about who wears what. */
  const rosterFor = (): NonNullable<TraySnapshot["users"]>[number][] => {
    const users = readUsersFile(attached.rootReal)?.users ?? [];
    const faces = effectiveFaces(users);
    return users.map((u) => {
      const face = faces.get(u.userId)?.face.emoji;
      return {
        userId: u.userId,
        name: u.name,
        ...(face !== undefined ? { face } : {}),
        attached: u.userId === attached.userId,
      };
    });
  };
  /** The tray's user chrome from ONE roster read (UA-7): the user row is the
   * attached user's own entry in the list the Switch User submenu draws, so the
   * row and the submenu cannot disagree about a name or a face. */
  const trayUsers = (): Pick<TraySnapshot, "userName" | "userFace" | "users"> => {
    const users = rosterFor();
    const self = users.find((u) => u.attached);
    return {
      userName: self?.name ?? attached.name,
      ...(self?.face !== undefined ? { userFace: self.face } : {}),
      users,
    };
  };
  /** Attach = build-before-break: the target pair must answer ensure() before
   * anything detaches; a failed spawn/adopt leaves the current user whole
   * (the bundle stays cached for a retry). On success the module-lets swap —
   * every late-bound reader (windowBootstrap, ensureFieldd, tray prefs,
   * support context) follows — the attachment wiring rebuilds, the previous
   * pair stays headless when resident and stops (owned children only) when
   * not, and the window reloads: the renderer bootstrap generation re-mints
   * against the new pair for free. */
  let switching = false;
  // Delete all data (2026-12-19) — one person, after the system's owner check (delete-all.ts). Where the system gives
  // the app no such check, or the build has no worker, its door answers `unavailable` and the row is not drawn.
  const deletion = new DeleteAllData({
    rootReal: user.rootReal,
    logRoot,
    logsOurs: logsAreOurs({ logRoot }),
    run: vaultRunner(resources),
    log: logger.child({ component: "delete-all" }),
    ownerCheck: createOwnerCheck({
      platform: process.platform,
      path: resources.desktopOwnerCheckPath ?? null,
      onError: (error) =>
        logger.warn("desktop.owner_check.unavailable", "The system's owner check is unavailable", {
          error: String(error),
        }),
    }),
  });
  /** Which of the three acts that hold a person's pair runs now: each waits for the other two (pair-holders.ts). */
  const pairHolders = (): PairHolders => ({
    vault: maintenance.busy,
    eject: vaultEject?.busy ?? false,
    deletion: deletion.busy,
  });
  /** True only around the one switch a finished deletion makes itself, to the person it opens next. */
  let openingAfterDeletion = false;
  /** Item 290 — the switches and new users under way, which the quit's settle waits for (the gate port's `settle`) */
  const switchesInFlight = new Set<Promise<unknown>>();
  const tracked = <T>(pending: Promise<T>): Promise<T> => {
    switchesInFlight.add(pending);
    const forget = (): void => {
      switchesInFlight.delete(pending);
    };
    void pending.then(forget, forget);
    return pending;
  };
  const attachUserNow = async (targetUserId: string): Promise<UserRecord> => {
    const file = readUsersFile(attached.rootReal);
    if (file === null) throw new Error("users.json is unreadable");
    const target = file.users.find((u) => u.userId === targetUserId);
    if (target === undefined) throw new Error(`no such user: ${targetUserId}`);
    if (target.userId === attached.userId) return target;
    if (maintenance.busy) throw new Error("Finish the vault operation before switching users");
    if (vaultEject?.busy)
      throw new Error("Finish ejecting the vault's drive before switching users");
    if (deletion.busy && !openingAfterDeletion)
      throw new Error("Wait for the deletion to finish before switching users");
    if (switching) throw new Error("a user switch is already in flight");
    switching = true;
    try {
      const previousId = attached.userId;
      const previousRecord = file.users.find((u) => u.userId === previousId);
      const targetRoot = userRootFor(attached.rootReal, target);
      // Item 290 (D4) — refused while VibeField quits before any bundle is made, and refused again once the pair has
      // answered if the quit's hold came while it started: nothing re-targets mid-quit, and the pair it started is the
      // quit's second read's to stop (`latchedSwitch`)
      return await latchedSwitch(
        quitLatch,
        "switch",
        async () => {
          const bundle = ensurePairBundle(target.userId, targetRoot);
          // item 212 (RV #29): a switch to a person is that person asking for their field service (out of its crash
          // loop too), as the reloaded window's bootstrap would. A person whose vault keeps it from starting is still
          // switched to: their window says the pause (2026-12-19)
          const up = await startForSwitch(() => bundle.handles.ensure({ person: true }));
          if (!up) {
            logger.info(
              "desktop.users.attached_paused",
              "The shell re-targets to a user whose vault keeps their field service from starting",
              { userId: target.userId },
            );
          }
          return bundle;
        },
        (bundle) => {
          shellDisposers.delete(attachmentDisposer);
          attachmentWiring.dispose();
          supervisor = bundle.supervisor;
          fielddHandles = bundle.handles;
          attached = { userId: target.userId, name: target.name, rootReal: attached.rootReal };
          attachmentWiring = wireAttachment(bundle, targetRoot);
          attachmentDisposer = (): void => attachmentWiring.dispose();
          shellDisposers.add(attachmentDisposer);
          if (previousRecord !== undefined && previousRecord.resident === false) {
            const previous = pairBundles.get(previousId);
            pairBundles.delete(previousId);
            if (previous !== undefined) {
              previous.handles.dispose();
              // dispose stops OWNED children under a stop-owned policy; an
              // adopted external pair is not ours to kill — it stays, honestly,
              // and (AL-7) is told this shell left it on purpose
              void previous.supervisor.dispose({ leave: "user-switch" }).catch(() => undefined);
            }
          }
          void setLastAttached(attached.rootReal, target.userId, {}, (error) => {
            logger.warn(
              "desktop.users.last_attached_skipped",
              "The lastAttached hint could not be written (best-effort, never blocking)",
              { error: String(error) },
            );
          });
          // UA-7 (W6 as amended): the silent deal, switch half; the boot half sits
          // beside ensureUsersRoot. Called after the hint so the hint's 200ms lock
          // budget never waits behind it. Never awaited: the face the deal writes
          // is the face already shown, so nothing waits on it or redraws for it.
          void dealOwedFace(attached.rootReal, target.userId, { logger });
          trayController?.update(trayUsers());
          void vaultEject?.refresh();
          logger.info("desktop.users.attached", "The shell re-targeted to another user", {
            userId: target.userId,
            fuid: target.fuid,
          });
          registry.primary()?.webContents.reload();
          return target;
        },
      );
    } finally {
      switching = false;
    }
  };
  const attachUser = (targetUserId: string): Promise<UserRecord> =>
    tracked(attachUserNow(targetUserId));
  const createAndAttachNow = async (params: UsersCreateParams): Promise<UserRecord> => {
    // Item 290 (D4) — no user is made while VibeField quits
    quitLatch.refuse("new-user");
    if (maintenance.busy) throw new Error("Finish the vault operation before creating a user");
    if (vaultEject?.busy)
      throw new Error("Finish ejecting the vault's drive before creating a user");
    if (deletion.busy) throw new Error("Wait for the deletion to finish before creating a user");
    const { user: minted } = await createUser(
      attached.rootReal,
      {},
      {
        ...(params.name !== undefined ? { name: params.name } : {}),
        // the reloaded window runs the wizard's §6.2 second-user variant —
        // identity is decided THERE, the mint only needs to exist (and it
        // mints no face: pane 2 shows the deal and writes it, UA-D17)
        extras: { setupVariant: "second-user" },
      },
    );
    trayController?.update({ users: rosterFor() });
    return attachUser(minted.userId);
  };
  const createAndAttach = (params: UsersCreateParams): Promise<UserRecord> =>
    tracked(createAndAttachNow(params));
  registerUsersRoster(
    registry,
    {
      list: async () => {
        const file = readUsersFile(attached.rootReal);
        if (file === null) throw new Error("users.json is unreadable");
        return { attachedUserId: attached.userId, users: file.users };
      },
      create: (params) => createAndAttach(params),
      switchTo: (params) => attachUser(params.userId),
    },
    logger.child({ component: "ipc.users" }),
  );

  // GT-D3's terminal Backend RETIRED at TP-S3e: the renderer dials the cells'
  // T1 doors directly — main forks no bridge and holds no terminal transport.

  // FR-1: main owns each window's view (GT-D2's Godview bit, grown into the
  // frame's four), the menu names it, the renderer mirrors it. `redrawMenu` is
  // assigned below for the modes that have a menu; the states exist in every
  // windowed mode because the renderer needs its truth either way.
  let redrawMenu: (patch: Partial<AppMenuState>) => void = () => undefined;
  // AU-4 (AU-G9) — the app menu's Settings…, late-bound: the menu is installed
  // long before the window's reveal exists (a click before then does nothing)
  let openSettingsFromMenu: (() => void) | null = null;
  const views = new ViewRegistry({
    logger: logger.child({ component: "view" }),
    onChanged: (state, target) => {
      // The lights first: they follow the view inside this very step, so ⌘1
      // from a maximized deck puts them back with no word from the page.
      windowLights?.viewChanged(target);
      redrawMenu({ view: state.view, deck: windowLights?.peek(target).deck ?? null });
    },
  });
  viewStates = views;
  registerViewSet(registry, viewStates, logger.child({ component: "ipc.view" }));
  registerZoomHaptic(
    registry,
    windowInFront,
    createDesktopHaptics({
      platform: process.platform,
      path: resources.desktopHapticsPath ?? null,
      onError: (error) =>
        logger.warn("desktop.haptics.unavailable", "Trackpad feedback is unavailable", { error }),
    }),
  );
  // Godview round 3 (GV-D11, GV-D6): the page says its deck's state by name and
  // main owns what follows — where the window's lights stand, composed with the
  // view above, and whether ⌘W is lent to the panes. The lights exist only on a
  // Mac outside the harness modes; the word is held in every windowed mode,
  // because the menu's close item reads it on every platform.
  windowLights = new LightsRegistry({
    inset: hasInsetLights(process.platform, MODE),
    view: (target) => views.peek(target).view,
    windowOf: (target) => BrowserWindow.fromWebContents(target),
    logger: logger.child({ component: "window.lights" }),
    onChanged: (state, target) => redrawMenu({ view: views.peek(target).view, deck: state.deck }),
  });
  registerDeckSet(registry, windowLights, logger.child({ component: "ipc.deck" }));
  // DK-9: a window replaces its renderer at its own asking (a plugin's kinds changed)
  registerRendererReplace(
    registry,
    () => ensureFieldd({ person: true }),
    logger.child({ component: "ipc.renderer" }),
  );
  registerSimulatorSetup(registry, {
    check: async () => liveSurfaceSupport?.checkSimulatorSetup() ?? { stage: "unavailable" },
    open: async (target) => {
      if (!liveSurfaceSupport) throw new Error("Simulator setup is unavailable");
      await liveSurfaceSupport.openSimulatorSetup(target);
    },
  });
  // Storage may clear only the current user's previously measured HTTP cache.
  registerBrowserCache(registry, () => liveSurfaceSupport?.browserCache ?? null);
  registerVaultMaintenance(registry, async (owner, request, current) => {
    const handles = fielddHandles;
    const userId = attached.userId;
    const profile = vitalsUserRoot;
    if (!handles || !profile || switching || quitLatch.held) return { state: "unavailable" };
    if (!vaultReads(request) && !maintenance.busy && switchesInFlight.size > 0)
      return { state: "cancelled" };
    // an Eject or Delete all data holds the pair: one plain reason, which the sheets say, and which the pause screen's
    // Stop sharing links… hears in main's own box, as it hears its other ends (2026-12-20)
    const waiting = vaultDoorWaits(request, pairHolders());
    if (waiting !== null) {
      if (request.action === "unshare")
        await sayUnshareRefused(vaultDialogs(owner, dialog, shell), "busy");
      return waiting;
    }
    // A clean restart fences the old renderer. Only final native notices
    // may follow the same user and window across that transition.
    const sameUser = () =>
      !owner.isDestroyed() &&
      registry.primary() === owner &&
      !switching &&
      !quitLatch.held &&
      fielddHandles === handles &&
      attached.userId === userId &&
      vitalsUserRoot === profile;
    const scope = vaultScope({
      userId,
      profile,
      handles,
      dialogs: vaultDialogs(owner, dialog, shell),
      // On this computer's own drive: a vault beside the others the machine keeps, an export in the home folder.
      places: { vaults: join(attached.rootReal, "vaults"), exports: app.getPath("home") },
      // Main's own roster says whether this person has finished setup: no window is asked.
      settingUp: () =>
        readUsersFile(attached.rootReal)?.users.find((record) => record.userId === userId)
          ?.onboarded === false,
      current: () => sameUser() && current(),
      quitting: () => quitLatch.held,
    });
    const pending = maintenance.request(request, { ...scope, attached: sameUser });
    return vaultReads(request) ? pending : tracked(pending);
  });
  // The pause screen's Quit VibeField (2026-12-19): the status item's quit, which is a quit whatever Keep running when
  // VibeField quits says, since the person is about to restart this Mac
  registerAppQuit(registry, () => {
    if (lifecycleFlow === null) app.quit();
    else lifecycleFlow.quitFully();
  });
  // 2026-12-19 — Eject of the drive a person's vault is on (vault-eject.ts): the status item's row, and Finder's own
  // eject, which the drives hook hears. Each person's vault volume is read through the vault worker, and nothing of it
  // (a mount, a volume id) reaches a window. Off macOS, or with no vault worker, there is no Eject.
  const drives = createDriveSystem({
    platform: process.platform,
    path: resources.desktopDrivesPath ?? null,
    onError: (error) =>
      logger.warn("desktop.drives.unavailable", "The drives addon could not be loaded", {
        error: error instanceof Error ? error.message : String(error),
      }),
  });
  const ejectRun = vaultRunner(resources);
  if (drives !== null && ejectRun !== null) {
    const boxes = ejectDialogs(app, dialog, () => registry.primary());
    // the pause asks nothing: no picker ever opens from an Eject
    const pauseDialogs: VaultDialogs = {
      directory: async () => null,
      reveal: () => undefined,
      ...boxes,
    };
    vaultEject = new VaultEject({
      drives,
      pairs: () => {
        const users = readUsersFile(attached.rootReal)?.users ?? [];
        return [...pairBundles].flatMap(([userId, bundle]) => {
          const user = users.find((u) => u.userId === userId);
          if (user === undefined) return [];
          const profile = userRootFor(attached.rootReal, user);
          const handles = bundle.handles;
          return [
            ejectPair({
              userId,
              name: user.name,
              attached: userId === attached.userId,
              handles,
              volume: () => vaultVolume(ejectRun, profile),
              scope: () =>
                vaultScope({
                  profile,
                  userId,
                  handles,
                  dialogs: pauseDialogs,
                  current: () => !quitLatch.held && pairBundles.get(userId)?.handles === handles,
                  quitting: () => quitLatch.held,
                }),
            }),
          ];
        });
      },
      blocked: () =>
        ejectWaits(pairHolders(), startRemovals.running) || switching || quitLatch.held,
      // said in words of its own: a deletion in this run, or a vault a start is removing (2026-12-20)
      deleting: () => deletion.busy || startRemovals.running,
      quitting: () => quitLatch.held,
      track: tracked,
      dialogs: () => boxes,
      saveBoard: async () => {
        const primary = registry.primary();
        if (primary === null || primary.isDestroyed()) return "none";
        await prepareRendererClose(primary);
        return "saved";
      },
      reloadWindow: () => {
        const primary = registry.primary();
        if (primary !== null && !primary.isDestroyed()) primary.webContents.reload();
      },
      showDrive: (name) => trayController?.update({ vaultDrive: name ?? undefined }),
      log: (event, message, attrs) => logger.info(event, message, attrs),
    });
  }
  // Delete all data (2026-12-19): the attached person, read here and never from the page. The deleted person's pair
  // is stopped and held when the new person is opened, so its bundle is let go with nothing left to stop.
  registerDeleteAllData(registry, async (owner, request, current) => {
    const handles = fielddHandles;
    const userId = attached.userId;
    const profile = vitalsUserRoot;
    if (!handles || !profile || quitLatch.held) return { state: "unavailable" };
    const waiting = deletionWaits(request, pairHolders(), switching || switchesInFlight.size > 0);
    if (waiting !== null) return waiting;
    if (switching) return { state: "unavailable" };
    const sameUser = () =>
      !owner.isDestroyed() &&
      registry.primary() === owner &&
      !switching &&
      !quitLatch.held &&
      fielddHandles === handles &&
      attached.userId === userId &&
      vitalsUserRoot === profile;
    const pair = deletionStop({
      handles,
      userId,
      current: () => sameUser() && current(),
      quitting: () => quitLatch.held,
    });
    const dialogs = vaultDialogs(owner, dialog, shell);
    const pending = deletion.request(request, {
      profile,
      current: () => sameUser() && current(),
      stop: pair.stop,
      resume: pair.resume,
      // Install as App comes back at the next start, for the person VibeField then starts as.
      ...deletionAppsOf(() => installedApps, profile, {
        retire: () => {
          installedApps.dispose();
          installedApps = unavailableInstalledApps("build");
        },
        standing: appsStandingOutside,
      }),
      notice: (message, detail) => dialogs.notice(message, detail),
      open: async (successor) => {
        trayController?.update({ users: rosterFor() });
        openingAfterDeletion = true;
        try {
          await attachUser(successor.userId);
        } finally {
          openingAfterDeletion = false;
        }
        const previous = pairBundles.get(userId);
        pairBundles.delete(userId);
        previous?.handles.dispose();
        void previous?.supervisor.dispose({ leave: "user-switch" }).catch(() => undefined);
      },
    });
    return request.action === "status" ? pending : tracked(pending);
  });
  // BP-D4: Settings' Clear browsing data — the live-surface support clears this shell's profiles (none before it exists)
  // BP-S3 (2026-11-27): by the request, one profile or all. BP mend (2026-11-27): the browser profiles' `clear` is its one
  // asker; BP-D4's door, which asked with nothing, retired, and a request with nothing is no request
  registerBrowserDataClear(
    registry,
    async (request) => liveSurfaceSupport?.clearBrowsingData(request) ?? { profiles: 0, pages: 0 },
    logger.child({ component: "ipc.browser-data" }),
  );
  // BP-S3 (2026-11-27): the browser profiles' door, on the attached user's list, read at CALL time (a switch replaces
  // it; with no user attached the door is unavailable)
  // BP-S7 (2026-11-27): its Delete… is main's delete door, on that same user's support (the clear) and custody (its
  // pages): off the list, cleared at once, its open pages ended, in one request
  registerBrowserProfiles(
    registry,
    () => {
      const support = liveSurfaceSupport;
      const custody = liveSurfaceAuthority;
      const list = support?.browserProfiles ?? null;
      if (support === null || custody === null || list === null) return null;
      return browserProfilesDoors(
        list,
        {
          clear: (id) => support.clearRemovedProfile(id),
          end: (id) => custody.endBrowserProfile(id),
        },
        logger.child({ component: "live-surfaces.browser-profiles" }),
      );
    },
    logger.child({ component: "ipc.browser-profiles" }),
  );
  // VT-2c: Settings → Diagnostics' Open Vitals — the Window menu's own action, for the focused product window
  registerVitalsOpen({
    registry,
    open: () => (vitals === null ? null : () => vitals?.open()),
    logger: logger.child({ component: "ipc.vitals" }),
  });
  // Item 102: a paste in the deck or the sign-in terminal reads the clipboard here,
  // for a registered product window while it and its page hold the focus; the
  // grant set stays empty (ESP §7.4). Audited, best-effort: a paste never waits on
  // fieldd.
  const clipboardLogger = logger.child({ component: "ipc.clipboard" });
  registerClipboardRead(
    registry,
    {
      focused: (sender) =>
        BrowserWindow.fromWebContents(sender)?.isFocused() === true && sender.isFocused(),
      read: () => clipboard.readText(),
      audit: (record) => appendShellAudit(record),
      operationId: () => randomUUID(),
      onAuditFailed: (error) =>
        clipboardLogger.warn(
          "desktop.clipboard.audit_unavailable",
          "A clipboard read was answered, and its audit record could not be appended",
          { error: error instanceof Error ? error.message : String(error) },
        ),
    },
    clipboardLogger,
  );
  // HN-5: a copy's picture is written here, the read's other half — for a registered product
  // window, the text copy's rule, and NO focus gate (LC-18, VF-PM 16:10Z): a write leaks
  // nothing, where the read's gate is EL7's exposure rule (a page behind must not read what was
  // copied elsewhere). Its PNG is decoded first and refused when it holds no picture, and the
  // copy's words go beside it on the same item in ONE write, so neither replaces the other
  // (LC-19). No audit row: the words' copy door keeps none (LC-13). A marked run keeps the
  // picture's size and the words instead of writing them (R-T 4, as `harnessCopies`), after
  // every check a write passes.
  registerClipboardWriteImage(
    registry,
    {
      decode: (png: Uint8Array) => {
        const image = nativeImage.createFromBuffer(
          Buffer.from(png.buffer, png.byteOffset, png.byteLength),
        );
        return image.isEmpty() ? null : image;
      },
      // Electron 44's clipboard takes `ClipboardItem`s and answers with a promise. The two types are named
      // HERE and nowhere a page can reach (a ClipboardItem's keys are a capability: `text/uri-list` puts
      // real files on the pasteboard). The picture goes as the PNG of the DECODED image, so no byte the
      // page sent reaches the pasteboard as it came; the words go beside it in the same item, and one
      // `write` commits both together (LC-19).
      write: ({ image, text }) =>
        clipboard.write([
          new ClipboardItem({
            "image/png": new Blob([new Uint8Array(image.toPNG())], { type: "image/png" }),
            ...(text === undefined ? {} : { "text/plain": text }),
          }),
        ]),
      ...(harnessPictures === null || harnessCopies === null
        ? {}
        : {
            keep: (bytes: number, text: string | undefined) => {
              harnessPictures.push(bytes);
              if (text !== undefined) harnessCopies.push(text);
            },
          }),
    },
    clipboardLogger,
  );

  // FR-4: main owns the app's one theme (FC-D5) — Light · Dark · Auto, kept in
  // the shell's own profile, Auto following the OS through `nativeTheme`, and
  // projected back into it so a window's first frame already wears it. Built
  // before any window exists for exactly that reason.
  const themeLogger = logger.child({ component: "theme" });
  themeOwner = new ThemeOwner(
    nativeTheme,
    fileThemeStore(join(app.getPath("userData"), THEME_FILE), themeLogger),
    { logger: themeLogger },
  );
  registerThemeSet(registry, themeOwner, logger.child({ component: "ipc.theme" }));

  // SNAP-D1/D3 — the native screenshot helper. One tool per shell boot, one
  // capture at a time; the IPC door and the View menu's item ask it for the
  // SAME capture, so neither can hold an idea of "live" the other cannot see.
  // The helper's path is the §4.3 resource contract's (null = no helper for
  // this platform, and the tool says so); its lifecycle rides the desktop log.
  const screenshotLogger = logger.child({ component: "screenshot" });
  let screenshotHelperAvailable = false;
  if (resources.screenshotHelperPath !== null) {
    try {
      accessSync(resources.screenshotHelperPath, fsConstants.X_OK);
      screenshotHelperAvailable = true;
    } catch {
      // A peripheral is optional: leave the menu visible but disabled.
    }
  }
  screenshotTool = new ScreenshotTool({
    helperPath: resources.screenshotHelperPath,
    persistent:
      process.platform === "darwin" &&
      screenshotHelperSupportsService(resources.screenshotHelperPath),
    onEvent: (event) => {
      if (event.kind === "lifecycle") {
        screenshotLogger.info(event.event, "screenshot helper lifecycle", event.attrs);
      } else {
        screenshotLogger.debug(
          "screenshot.helper.stderr",
          "the screenshot helper wrote to stderr",
          {
            line: event.line,
          },
        );
      }
    },
  });
  // Load native frameworks off the shortcut path; pixels are captured only on request.
  if (screenshotHelperAvailable) void screenshotTool.prepare();
  const captureScreenshot = async (): Promise<ScreenshotCaptureResult> => {
    const result = await (screenshotTool?.capture() ??
      Promise.resolve({
        status: "error",
        code: "disposed",
        message: "the screenshot tool is not available",
      } as const));
    return withScreenshotScreenBounds(result, process.platform, screen.getAllDisplays(), (bounds) =>
      screen.screenToDipRect(null, bounds),
    );
  };
  registerScreenshotCapture(
    registry,
    captureScreenshot,
    logger.child({ component: "ipc.screenshot" }),
  );
  registerScreenshotPreview(
    registry,
    (url) => resolveStillFile(url, { retained: () => screenshotTool?.retainedStills ?? [] }),
    async (sender, path) => {
      if (process.platform === "darwin") {
        const window = BrowserWindow.fromWebContents(sender);
        if (window === null || window.isDestroyed()) throw new Error("preview window closed");
        window.previewFile(path, "Screenshot");
      } else {
        const error = await shell.openPath(path);
        if (error !== "") throw new Error(error);
      }
    },
  );
  // HN-D7 — a snapshot played onto the desk is printed from its own bytes: asked for by name, found
  // in the tool's ring (a lookup, not the disk), and judged by the handle it is read from — never
  // through a symlink, a regular file within the cap (`readStill`, EL7)
  registerScreenshotStillBytes(
    registry,
    (url) => resolveStill(url, screenshotTool?.retainedStills ?? []),
    readStill,
    logger.child({ component: "ipc.screenshot" }),
  );
  // HN-4 — …and played onto a pane, it pastes the still's path only while that path opens to the
  // still (`checkStill`: the same lookup and handle check, nothing read)
  registerScreenshotStillKept(
    registry,
    (url) => resolveStill(url, screenshotTool?.retainedStills ?? []),
    checkStill,
    logger.child({ component: "ipc.screenshot" }),
  );
  // OB-D10 A — a desk picture becomes a file at the play, in a private temp folder of this run, gone when the app quits
  const handPictures = new HandPictures();
  registerHandPicture(
    registry,
    (png) => handPictures.write(png),
    logger.child({ component: "ipc.screenshot" }),
  );
  registerHandFile(
    registry,
    (name, text) => handPictures.writeFile(name, text),
    logger.child({ component: "ipc.screenshot" }),
  );
  registerHandKept(registry, (path) => handPictures.kept(path));
  app.once("will-quit", () => handPictures.disposeSync());
  // Item 578: an image's picture is saved here, where the person chooses (DESIGN.md §8 "The bar grown": Download…).
  // The page hands over the bytes alone. Main makes the name, and its own save panel over the asking window names
  // the place: it opens at the folder the door last saved to in this run, else Downloads. A name the panel showed is
  // written as chosen (the panel asked before replacing it); one the door had to finish with its extension is
  // written only where no file stands. Audited best-effort, as the clipboard read is: a save never waits on fieldd.
  // A marked run (`VF_SMOKE_RUN`) opens no panel, as it writes no clipboard: a smoke must never wait on a person.
  const pictureLogger = logger.child({ component: "ipc.picture-save" });
  registerPictureSave(
    registry,
    {
      choose: async (sender, proposal) => {
        if (process.env["VF_SMOKE_RUN"] !== undefined) return null;
        const window = BrowserWindow.fromWebContents(sender);
        if (window === null) throw new Error("the asking window is gone");
        const result = await dialog.showSaveDialog(window, {
          defaultPath: join(proposal.folder ?? app.getPath("downloads"), proposal.name),
          filters: [{ name: "Picture", extensions: [...proposal.extensions] }],
          properties: ["createDirectory", "showOverwriteConfirmation"],
        });
        return result.canceled || result.filePath === "" ? null : result.filePath;
      },
      write: (path, bytes, how) => writeFile(path, bytes, { flag: how === "new" ? "wx" : "w" }),
      today: () => localDay(new Date()),
      audit: (record) => appendShellAudit(record),
      operationId: () => randomUUID(),
      onAuditFailed: (error) =>
        pictureLogger.warn(
          "desktop.picture_save.audit_unavailable",
          "An image's picture was saved or refused, and its audit record could not be appended",
          { error: error instanceof Error ? error.message : String(error) },
        ),
    },
    pictureLogger,
  );
  // A global capture can finish with every product window closed. Keep the
  // latest result for the next field, without revealing it before the freeze.
  let pendingScreenshotResult: ScreenshotCaptureResult | null = null;
  const takeScreenshot = (): void => {
    if (screenshotTool?.busy) return;
    const focused = BrowserWindow.getFocusedWindow();
    const recipient =
      focused !== null && registry.owns(focused.webContents) ? focused : registry.primary();
    void captureScreenshot()
      .then(async (result) => {
        // SNAP-3 — the page that will hold the still is told, whichever door
        // asked: the IPC door answers its own caller, and this path had none.
        const target =
          recipient !== null && !recipient.isDestroyed() ? recipient : registry.primary();
        if (target !== null && !target.isDestroyed()) {
          target.webContents.send(IPC_CHANNELS.screenshotResult, result);
        } else {
          pendingScreenshotResult = result;
        }
        if (result.status !== "error" || result.code !== "permission-denied") return;
        const darwin = process.platform === "darwin";
        const { response } = await dialog.showMessageBox({
          type: "warning",
          title: "Screen Recording",
          message: "Screen Recording is off for VibeField.",
          detail: darwin
            ? "Turn it on in System Settings › Privacy & Security › Screen Recording, then take the screenshot again."
            : result.message,
          buttons: darwin ? ["Open Settings", "OK"] : ["OK"],
          defaultId: 0,
          cancelId: darwin ? 1 : 0,
        });
        if (darwin && response === 0) {
          await shell.openExternal(
            "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
          );
        }
      })
      .catch((error) => {
        screenshotLogger.error(
          "screenshot.capture.failed",
          "Screenshot capture could not finish",
          error,
        );
      });
  };
  screenshotShortcut = new ScreenshotShortcutController({
    port: globalShortcut,
    platform: process.platform,
    helperAvailable: screenshotHelperAvailable,
    capture: () => {
      screenshotLogger.info(
        "screenshot.shortcut.pressed",
        "The OS delivered the global screenshot shortcut",
      );
      takeScreenshot();
    },
    onChanged: (state) => {
      screenshotLogger.info(
        "screenshot.shortcut.changed",
        "Screenshot shortcut registration changed",
        {
          status: state.status,
          accelerator: state.accelerator,
          message: state.message,
        },
      );
      if (trayController !== null) publishDesktopState(trayController.desktopState());
    },
  });
  /** The View menu's one action. The focused window is the subject — that is
   * what a menu item means — falling back to the primary window, which is the
   * only one v1 has and the one a hidden harness drives. */
  const setView = (view: FrameView): void => {
    const window = BrowserWindow.getFocusedWindow() ?? registry.primary();
    if (window === null || window.isDestroyed()) return;
    viewStates?.ensure(window.webContents).set(view);
  };
  /** The View menu's zoom (FR-4, 3b): the ACT, sent to the page whose head
   * answers it on Canvas — never Electron's page zoom, which scaled the whole
   * window. The subject is the focused product window, as for a capture, and
   * the primary when focus is elsewhere (a hidden harness, Studio). */
  const zoom = (act: FrameZoomAct): void => {
    const focused = BrowserWindow.getFocusedWindow();
    const window =
      focused !== null && registry.owns(focused.webContents) ? focused : registry.primary();
    if (window === null || window.isDestroyed()) return;
    window.webContents.send(IPC_CHANNELS.viewZoom, FrameZoomRequest.parse({ act }));
  };
  /** Close Window's action, needed only while Godview is the view: the item
   * drops `role: "close"` there to release ⌘W for the deck's panes, and the
   * role's own close behaviour has to be supplied by hand with it
   * (`app-menu-model`'s `closeWindowItem`). Same subject as `setView`. */
  const closeWindow = (): void => {
    const window = BrowserWindow.getFocusedWindow() ?? registry.primary();
    if (window === null || window.isDestroyed()) return;
    window.close();
  };

  // THE APPLICATION MENU, installed before the godview harness rather than
  // after it (GT-5a).
  //
  // It used to be installed below both smoke branches, on the reasoning that a
  // harness presents no UI — true of `smoke` and `smoke-canvas`, and false of
  // `smoke-godview`, whose window is SHOWN and typed into. The cost was that the
  // one function whose entire reason for existing is the ⌘W arbitration between
  // window and pane was never in place while the smoke pressed ⌘W: `redrawMenu`
  // stayed a no-op, so making the accelerator unconditional would have closed
  // the window in production with every row still green.
  //
  // The rule is a window somebody can press a key in — production, dev, and the
  // godview harness. `smoke` and `spike-loro` have already returned by here;
  // `smoke-canvas`'s window is hidden, so it would be installing accelerators
  // for nobody, and the first-run smoke's is pressed by its own walk alone,
  // which types a name and presses no chord.
  if (MODE !== "smoke-canvas" && MODE !== "smoke-plugin-restart" && MODE !== "smoke-first-run") {
    // VT-2 (track VT; DESIGN.md §8 "Vitals") — Vitals, where somebody can press a key: its window opens from the
    // Window menu, and while a fieldd is attached main names the shell's processes for it. It closes with the
    // desk's window, so nothing that waits for the last window to close ever waits on it.
    const vitalsHost = installVitals({
      mode: MODE,
      viteUrl: VITE_URL,
      preloadPath: VITALS_PRELOAD_PATH,
      adoptHostAuxiliary: (hostWindow) => registry.adoptHostAuxiliary(hostWindow),
      primary: () => registry.primary(),
      isBrowserPane: (contents) =>
        isArtifactPreviewSession(contents.session) ||
        isGuardedBrowserSurfaceSession(contents.session),
      shellLogs: () => localDiagnostics,
      userRoot: () => vitalsUserRoot,
      quit: () => app.quit(),
      logger,
    });
    vitals = vitalsHost;
    vitalsHost.setFieldd(vitalsFieldd);
    // VT-6: under `pnpm dev` it opens by itself with the desk's window, this desk and each later one
    const vitalsWithDesk = opensVitalsWithDesk(MODE, process.env);
    const stopVitalsWithDesk = registry.onPrimaryChanged((open) => {
      if (!open) vitalsHost.closeWindow();
      else if (vitalsWithDesk) vitalsHost.openWithDesk();
    });
    if (vitalsWithDesk) vitalsHost.openWithDesk();
    shellDisposers.add(() => {
      stopVitalsWithDesk();
      vitalsHost.dispose();
      if (vitals === vitalsHost) vitals = null;
    });
    redrawMenu = installAppMenu(process.platform === "darwin" ? "darwin" : "other", {
      setView,
      closeWindow,
      zoom,
      // SNAP-D5: no helper for this platform ⇒ the item stays, disabled.
      ...(screenshotHelperAvailable ? { takeScreenshot } : {}),
      openSettings: () => openSettingsFromMenu?.(),
      openVitals: () => vitalsHost.open(),
    });
  }

  // TP-S0c — the perf lab. Wired exactly like the godview smoke (the driving
  // pattern it reuses): a SHOWN window on the production factory, the real
  // daemon pair against an isolated data root, real panes through the
  // workspace's own doors. It differs in what it does with them — it drives a
  // scenario and reads the TP-S0a sampler instead of asserting rows.
  if (MODE === "terminal-perf-lab") {
    await (await testing()).runTerminalPerfLab({
      handle: await fielddReady,
      supervisor,
      root,
      registry,
      preloadPath: PRELOAD_PATH,
      viteUrl: VITE_URL,
      setView,
      beforeExit: closeEvidence,
      ...(harnessCopies === null ? {} : { copies: harnessCopies }),
      onWindow: (window) => {
        installDiagnostics(window);
        installRendererLogging({
          window,
          sink: shellLogging.renderer,
          pluginRouter: shellLogging.pluginRendererRouter,
          pluginResolver: pluginProvenance,
          desktopLogger: logger,
          onProcessGone: () => {
            void crashes.refresh("renderer").catch(() => undefined);
          },
        });
      },
    });
    return;
  }

  // MV-0 — the Godview perf lab: the same wiring as the terminal perf lab (a
  // SHOWN window, the real pair against an isolated root), driving a corpus
  // through the replay door and reading the renderer's probe per view.
  if (MODE === "godview-perf-lab") {
    await (await testing()).runGodviewPerfLab({
      handle: await fielddReady,
      supervisor,
      root,
      registry,
      preloadPath: PRELOAD_PATH,
      viteUrl: VITE_URL,
      beforeExit: closeEvidence,
      onWindow: (window) => {
        installRendererLogging({
          window,
          sink: shellLogging.renderer,
          pluginRouter: shellLogging.pluginRendererRouter,
          pluginResolver: pluginProvenance,
          desktopLogger: logger,
          onProcessGone: () => {
            void crashes.refresh("renderer").catch(() => undefined);
          },
        });
      },
    });
    return;
  }

  // TP-S3a — the door probe: the real pair, one session through fieldd's own
  // door, the renderer DOCUMENT and a WORKER dialing the cell's T1 doors with
  // the ticket's grant. `ConnectionAccepted` from both is the gate line.
  if (MODE === "terminal-door-probe") {
    await (await testing()).runTerminalDoorProbe({
      handle: await fielddReady,
      supervisor,
      root,
      registry,
      preloadPath: PRELOAD_PATH,
      viteUrl: VITE_URL,
      beforeExit: closeEvidence,
      onWindow: (window) => {
        installRendererLogging({
          window,
          sink: shellLogging.renderer,
          pluginRouter: shellLogging.pluginRendererRouter,
          pluginResolver: pluginProvenance,
          desktopLogger: logger,
          onProcessGone: () => {
            void crashes.refresh("renderer").catch(() => undefined);
          },
        });
      },
    });
    return;
  }

  if (MODE === "smoke-godview") {
    await (await testing()).runSmokeGodview({
      handle: await fielddReady,
      supervisor,
      root,
      registry,
      preloadPath: PRELOAD_PATH,
      viteUrl: VITE_URL,
      beforeExit: closeEvidence,
      terminalDirectProof: process.argv.includes("--terminal-direct-proof"),
      chatNight: process.argv.includes(CHAT_NIGHT_FLAG),
      ...(harnessShellOpens === null ? {} : { shellOpens: harnessShellOpens }),
      ...(harnessCopies === null ? {} : { copies: harnessCopies }),
      ...(typedAgent !== undefined ? { typedAgent } : {}),
      onWindow: (window) => {
        installLiveSurfaceHost(window, logger);
        installRendererLogging({
          window,
          sink: shellLogging.renderer,
          pluginRouter: shellLogging.pluginRendererRouter,
          pluginResolver: pluginProvenance,
          desktopLogger: logger,
          onProcessGone: () => {
            void crashes.refresh("renderer").catch((error) => {
              logger.error(
                "desktop.crash.refresh_failed",
                "Electron could not refresh crash evidence after a renderer exited",
                error,
              );
            });
          },
        });
        installDiagnostics(window);
      },
    });
    return;
  }

  if (MODE === "smoke-first-run") {
    await (await testing()).runSmokeFirstRun({
      handle: await fielddReady,
      supervisor,
      root,
      registry,
      preloadPath: PRELOAD_PATH,
      viteUrl: VITE_URL,
      beforeExit: closeEvidence,
      staged: firstRun,
      users: { root: user.rootReal, userId: user.userId },
      ...(harnessShellOpens === null ? {} : { shellOpens: harnessShellOpens }),
      onWindow: (window) => {
        installLiveSurfaceHost(window, logger);
        installRendererLogging({
          window,
          sink: shellLogging.renderer,
          pluginRouter: shellLogging.pluginRendererRouter,
          pluginResolver: pluginProvenance,
          desktopLogger: logger,
          onProcessGone: () => {
            void crashes.refresh("renderer").catch((error) => {
              logger.error(
                "desktop.crash.refresh_failed",
                "Electron could not refresh crash evidence after a renderer exited",
                error,
              );
            });
          },
        });
        installDiagnostics(window);
      },
    });
    return;
  }

  if (MODE === "smoke-canvas") {
    await (await testing()).runSmokeCanvas({
      handle: await fielddReady,
      supervisor,
      root,
      registry,
      preloadPath: PRELOAD_PATH,
      viteUrl: VITE_URL,
      beforeExit: closeEvidence,
      // PT-S3 (D3): the opener's record, as the godview smoke gets it — a phone's Open Settings is read there
      ...(harnessShellOpens === null ? {} : { shellOpens: harnessShellOpens }),
      ...(harnessCopies === null ? {} : { copies: harnessCopies }),
      ...(harnessPictures === null ? {} : { pictures: harnessPictures }),
      // item 658 (2026-11-26): the pages rows drive the plane the shell provider's controlSurface reaches, and stop
      // it as a quit does; handed only with the witness
      ...(pagesWitness === null
        ? {}
        : {
            pages: {
              witness: pagesWitness,
              control: async (p, ctx) => {
                const plane = pagesPlane;
                if (plane === null) throw { kind: "UNAVAILABLE" };
                return plane.control(p, ctx);
              },
              stop: async () => {
                await pagesPlane?.stop("quit");
              },
              // the rest of a quit for the pages: the call `disposeShellState` makes of the custody,
              // which ends each page's offscreen window before Electron is asked to exit
              closeSurfaces: () => {
                liveSurfaceAuthority?.dispose();
              },
            },
          }),
      onWindow: (window) => {
        installLiveSurfaceHost(window, logger);
        installRendererLogging({
          window,
          sink: shellLogging.renderer,
          pluginRouter: shellLogging.pluginRendererRouter,
          pluginResolver: pluginProvenance,
          desktopLogger: logger,
          onProcessGone: () => {
            void crashes.refresh("renderer").catch((error) => {
              logger.error(
                "desktop.crash.refresh_failed",
                "Electron could not refresh crash evidence after a renderer exited",
                error,
              );
            });
          },
        });
        installDiagnostics(window);
      },
      liveSurfaces: () => liveSurfaceAuthority?.state() ?? null,
    });
    return;
  }

  if (MODE === "smoke-plugin-restart") {
    await (await testing()).runSmokePluginRestart({
      handle: await fielddReady,
      onHandle: (listener) => fielddHandles!.onHandle(listener),
      supervisor,
      rendererBoundary: windowRendererBoundary!,
      logging: shellLogging,
      root,
      registry,
      preloadPath: PRELOAD_PATH,
      viteUrl: VITE_URL,
      beforeExit: closeEvidence,
      onWindow: (window) => {
        installLiveSurfaceHost(window, logger);
        installRendererLogging({
          window,
          sink: shellLogging.renderer,
          pluginRouter: shellLogging.pluginRendererRouter,
          pluginResolver: pluginProvenance,
          desktopLogger: logger,
          onProcessGone: () => {
            void crashes.refresh("renderer").catch((error) => {
              logger.error(
                "desktop.crash.refresh_failed",
                "Electron could not refresh crash evidence after a renderer exited",
                error,
              );
            });
          },
        });
        installDiagnostics(window);
      },
    });
    return;
  }

  let latestDesktopState: DesktopShellState | null = null;
  let latestDesktopRaw: DesktopShellState | null = null;
  // WP12d (L3c-i) — the updater's one projection rides desktopState to the Settings card (the tray reads the same)
  let latestUpdateView: UpdateView | null = null;
  const publishDesktopState = (raw: DesktopShellState): void => {
    latestDesktopRaw = raw;
    const state = DesktopShellStateSchema.parse({
      ...raw,
      ...(screenshotShortcut === null ? {} : { screenshotHotkey: screenshotShortcut.current() }),
      ...(latestUpdateView === null ? {} : { update: latestUpdateView }),
      // BP-1c — whether the desk browser keeps sign-ins here, as main found it at start (one word, never a path)
      browser: { signIns: browserProfiles.signIns },
      // item 212 (RV #29) — the attached person's field service, as the link model holds it (null while it is up)
      fieldd: fielddLink.view().fieldd,
      // item 315 — a person's quit has gone ahead: the latch's hold, read at every publish
      quitting: quitLatch.held,
    });
    latestDesktopState = state;
    const window = registry.primary();
    if (window !== null && !window.isDestroyed()) {
      window.webContents.send(IPC_CHANNELS.desktopState, state);
    }
  };
  republishDesktopState = () => {
    if (latestDesktopRaw !== null) publishDesktopState(latestDesktopRaw);
  };
  shellDisposers.add(() => {
    republishDesktopState = null;
  });

  primaryWindowOpener = () =>
    registry.revealPrimary(() => {
      performance.mark("vf:shell:window-created");
      const window = createMainWindow({
        mode: MODE,
        preloadPath: PRELOAD_PATH,
        show: true,
        iconPath: resources.windowIconPath,
      });
      return {
        window,
        prepare: async () => {
          installLiveSurfaceHost(window, logger);
          installRendererLogging({
            window,
            sink: shellLogging.renderer,
            pluginRouter: shellLogging.pluginRendererRouter,
            pluginResolver: pluginProvenance,
            desktopLogger: logger,
            onProcessGone: () => {
              void crashes.refresh("renderer").catch((error) => {
                logger.error(
                  "desktop.crash.refresh_failed",
                  "Electron could not refresh crash evidence after a renderer exited",
                  error,
                );
              });
            },
          });
          installDiagnostics(window);
          // ⌃⌘A, ⌘Q and ⌃⌘F — above the page (SNAP-3, AL-9): the canvas keymap's
          // ⌘A select-all swallowed the menu's ⌃⌘A, and a terminal pane's
          // ghosttea claimed ⌘Q and ⌃⌘F, so the menu never heard them. ⌘Q is the
          // menu's own `app.quit()`, so it reaches the census gate.
          installWindowChords(window, {
            quit: () => app.quit(),
            ...(screenshotHelperAvailable ? { screenshot: takeScreenshot } : {}),
          });
          installNavigationPolicy(window, MODE);
          // FR-4: told the theme on every load (a reload included) and change.
          themeOwner?.watch(window.webContents);
          installDurableClose(
            window,
            logger.child({ component: "window.close", windowId: String(window.id) }),
            () => {
              registry.markClosing(window);
            },
            () => lifecycleFlow?.osSessionEnding === true,
          );
          await loadRenderer(
            window,
            MODE,
            DEVELOPMENT_EXTENSION?.productRendererUrl(VITE_URL) ?? VITE_URL,
          );
          if (pendingScreenshotResult !== null) {
            window.webContents.send(IPC_CHANNELS.screenshotResult, pendingScreenshotResult);
            pendingScreenshotResult = null;
          }
          await DEVELOPMENT_EXTENSION?.onProductWindowReady({
            productWindow: window,
            rendererBaseUrl: VITE_URL,
            adoptHostAuxiliary: (hostWindow) => registry.adoptHostAuxiliary(hostWindow),
          });
          if (latestDesktopState !== null) {
            window.webContents.send(IPC_CHANNELS.desktopState, latestDesktopState);
          }
          // A fresh document believes it is on the canvas; main knows which view
          // the window is in. Correcting it here means a reload never leaves the
          // views track and the menu's mark disagreeing.
          viewStates?.ensure(window.webContents).republish();
          logger.info("desktop.window.renderer_loaded", "The main renderer finished loading", {
            windowId: String(window.id),
            webContentsId: window.webContents.id,
          });
        },
      };
    });

  const revealSurface = async (command: ShellCommand): Promise<void> => {
    const window = await revealPrimaryWindow();
    if (!window.isDestroyed()) {
      window.webContents.send(IPC_CHANNELS.shellCommand, ShellCommandRequest.parse({ command }));
    }
  };
  // AU-4 (AU-G9) — the app menu's Settings… is the status item's: the same command, which REVEALS Settings (the
  // page's ⌘, toggles it; this never closes it)
  openSettingsFromMenu = (): void => {
    void revealSurface("open-settings").catch((error: unknown) => {
      logger.error("desktop.app_menu.reveal_failed", "Settings… could not open Settings", error);
    });
  };
  const setAppPreference = async (
    key: (typeof APP_PREFERENCE_KEYS)[keyof typeof APP_PREFERENCE_KEYS],
    // a switch, or (SD-2) Quiet's end in epoch ms, or null to end it
    value: boolean | number | null,
  ): Promise<void> => {
    const handle = await ensureFieldd();
    await handle.client.request("storage.appPreferences.set", { key, value });
  };

  evidenceMonitor = new TrayEvidenceMonitor({
    writers: [
      shellLogging.desktop,
      shellLogging.renderer,
      shellLogging.utility,
      shellLogging.pluginRenderer,
    ],
    localAvailable: crashEvidenceAvailable && supportEvidenceAvailable,
    onChange: (evidence) => trayController?.update({ evidence }),
  });
  if (observedSnapshots.hasHealth) evidenceMonitor.updateRemote(observedSnapshots.health);
  else if (healthObservationUnavailable) evidenceMonitor.markRemoteUnavailable();
  shellDisposers.add(() => evidenceMonitor?.dispose());

  // WP12b (EDP §11.1; build-wp12-updater.md) — the updater, PACKAGED builds only: VibeField's signed-feed provider
  // (TD-3) behind one controller. The tray offers a manual check; one launch check runs after a bounded post-ready
  // delay and a resume checks when the last check is stale (EDP §11.2, no interval stays alive). The apply waits for
  // WP12c's gate — nothing installs on a quit.
  const updateIdentity = readUpdateIdentity(resources);
  // AU-4 (AU-G9) and LP (Q3.2) — About's options come from about-panel.ts. macOS only: the one app menu that
  // carries About.
  if (process.platform === "darwin") {
    app.setAboutPanelOptions(aboutPanelOptions(app.getVersion(), updateIdentity?.buildId));
  }
  // WP12c (L2b-ii, build-wp12-updater.md §10) — the apply's port: the census and the consented stop through the held
  // coordinator (from the stop on, nothing may start fieldd), Squirrel staged only after the stop, the quit flow's
  // update mode. macOS only; elsewhere a staged update stays `apply-unbuilt`.
  // WP12c / AL-3 — a quit that aborted before anything of the app's stopped (an update's re-check refused; a session
  // was born during a person's quit and they kept the app): the app stays, the window comes back. The lifecycle has
  // already cleared a quit's own state; an update's is cleared here.
  const restoreAfterAbort = (what: "update" | "quit"): void => {
    registry.cancelShutdown();
    if (what === "update") lifecycleFlow?.resetAfterAbortedQuit();
    trayController?.update({ quitting: false, decidingQuit: false });
    redrawUpdateMenu?.();
    void revealPrimaryWindow().catch((error: unknown) => {
      logger.error(
        what === "update" ? "desktop.update.restore_failed" : "desktop.quit.restore_failed",
        `The primary window could not reopen after an aborted ${what} quit`,
        error,
      );
    });
  };
  const applyPort =
    updateIdentity === null
      ? undefined
      : createElectronApplyPort({
          storageCompatible: (supportsVault) =>
            !maintenance.busy &&
            updateCompatible(() => {
              const roster = readUsersFile(attached.rootReal);
              if (!roster?.users.some((record) => record.userId === attached.userId)) return [];
              return roster.users.map((record) => userRootFor(attached.rootReal, record));
            }, supportsVault),
          platform: process.platform,
          fieldd: {
            ensure: () => ensureFieldd(),
            holdForStop: () => fielddHandles?.holdForStop() ?? null,
            releaseHold: () => fielddHandles?.releaseHold(),
          },
          quitFlow: () => lifecycleFlow,
          quitApp: () => app.quit(),
          restore: () => restoreAfterAbort("update"),
          log: logger,
        });
  const updates =
    updateIdentity === null
      ? null
      : installUpdateController({
          identity: updateIdentity,
          statePath: join(app.getPath("userData"), "updates", "state.json"),
          appendAudit: (record) => appendShellAudit(record),
          log: logger,
          ...(applyPort !== undefined ? { apply: applyPort } : {}),
          currentVersion: app.getVersion(),
          // EDP-34's context; the census (of the stop B3's verdict needs, RV #6) and the display clause (L3b-ii, B4:
          // `pmset`, read fresh by each silent evaluation) are the controller's
          safeWindowContext: () => ({
            windowless: registry.primary() === null,
            trayResident: trayController?.keepsAliveWithoutWindows() ?? false,
          }),
          // L3b-i — the policy's OS floor (B1), and the installed native plane against the release manifest (B3)
          hostOsVersion: () => process.getSystemVersion(),
          resourcesPath: process.resourcesPath,
          platformKey: releasePlatformKey(process.platform, process.arch),
          appName: app.getName(),
        });
  if (updates !== null) {
    updateChecks = tellUpdateChecks(
      updates,
      () => [...pairBundles.values()].flatMap(({ handles }) => handles.currentHandle?.client ?? []),
      logger,
    );
    shellDisposers.add(updateChecks.dispose);
  }
  if (updateIdentity?.originOverridden === true) {
    logger.warn(
      "desktop.update.origin_override",
      "A dev-keyed build reads updates from VIBEFIELD_UPDATE_ORIGIN",
      { origin: updateIdentity.origin },
    );
  }
  // AL-3 (ESR §7.3 as amended 2026-10-27; `quit-gate.ts`) — a person's quit stops every pair this shell can reach,
  // through the census gate: the pairs this run built (the attached user's among them), then every other user's
  // resident pair, found by an adopt-only probe — never a spawn: a quit must not start what it means to stop.
  if (hasQuitGate(MODE)) {
    const quitPair = (pair: {
      readonly label: string;
      readonly attached: boolean;
      readonly client: FielddHandle["client"];
      readonly root: string;
      readonly bootId: string;
      readonly close?: () => void;
    }): QuitPair => ({
      label: pair.label,
      attached: pair.attached,
      bootId: pair.bootId,
      census: () => readCensus(() => pair.client),
      stop: async (sessions, reason) => {
        const outcome = await requestConsentedStop(
          pair.client,
          { reason, sessions, native: true },
          QUIT_STOP_BOUND_MS,
        );
        // the run files go with the pair, so a relaunch never adopts a daemon on its way out
        if (outcome.ok) await awaitDeparture(pair.root, pair.bootId, QUIT_DEPARTURE_MS);
        return outcome;
      },
      ...(pair.close !== undefined ? { close: pair.close } : {}),
    });
    quitGate = createQuitGate({
      pairs: async () => {
        const users = readUsersFile(attached.rootReal)?.users ?? [];
        const pairs: QuitPair[] = [];
        const reached = new Set<string>();
        for (const [userId, bundle] of pairBundles) {
          const handle = bundle.handles.currentHandle;
          const user = users.find((u) => u.userId === userId);
          if (handle === null || user === undefined) continue;
          reached.add(userId);
          pairs.push(
            quitPair({
              label: user.name,
              attached: userId === attached.userId,
              client: handle.client,
              root: userRootFor(attached.rootReal, user),
              bootId: handle.info.bootId,
            }),
          );
        }
        const probed = await Promise.all(
          users
            .filter((user) => !reached.has(user.userId))
            .map(async (user) => {
              const root = userRootFor(attached.rootReal, user);
              // OB custody, C1 — at `sealed` each resident pair is paired with ITS OWN shell secret, derived for
              // that user's root (never one user's at another's door); at `files` this is the token-file probe it
              // was. No probe (null) while the root is unavailable: that pair is left running, as any unread pair is.
              const probe = await probeResidentPair({
                root,
                userId: user.userId,
                probeMs: RESIDENT_PROBE_MS,
                custody,
                adopt: tryAdopt,
              });
              if (probe === null || !probe.ok) return null;
              return quitPair({
                label: user.name,
                attached: user.userId === attached.userId,
                client: probe.client,
                root,
                bootId: probe.info.bootId,
                close: () => probe.client.close(),
              });
            }),
        );
        for (const pair of probed) if (pair !== null) pairs.push(pair);
        return pairs;
      },
      confirmEnabled: () => {
        const parsed = AppPreferences.safeParse(observedSnapshots.preferences);
        return parsed.success ? parsed.data.confirmQuit : true;
      },
      confirm: async (box) => {
        const options: Electron.MessageBoxOptions = {
          type: "warning",
          message: box.message,
          detail: box.detail,
          buttons: [...box.buttons],
          defaultId: box.defaultId,
          cancelId: box.cancelId,
          noLink: true,
          ...(box.suppressible
            ? { checkboxLabel: "Do not ask again", checkboxChecked: false }
            : {}),
        };
        const parent = registry.primary();
        // Item 290 (D2; DESIGN.md §9 "The quit's words") — while a quit box is up, the status item's Switch User, New
        // User… and Try Again do nothing; a Cancel gives them back, and a Quit leaves them to `quitting`
        trayController?.update({ decidingQuit: true });
        const answer =
          parent !== null && !parent.isDestroyed()
            ? await dialog.showMessageBox(parent, options)
            : await dialog.showMessageBox(options);
        const confirmed = answer.response !== box.cancelId;
        if (!confirmed) trayController?.update({ decidingQuit: false });
        return { confirmed, suppress: answer.checkboxChecked };
      },
      suppress: () => {
        void setAppPreference(APP_PREFERENCE_KEYS.CONFIRM_QUIT, false).catch((error: unknown) => {
          logger.warn(
            "desktop.quit.suppress_failed",
            "'Do not ask again' could not be saved; the next quit asks again",
            { error: error instanceof Error ? error.message : String(error) },
          );
        });
      },
      // Item 290 — the hold sets the quit's latch too, so a bundle born from now on starts held and a switch is refused
      hold: holdAllPairs,
      release: () => {
        quitLatch.release();
        for (const bundle of pairBundles.values()) bundle.handles.releaseHold();
      },
      // Item 290 — after the hold: the switches under way first (a new user still writing users.json; a bundle born now
      // starts held), then every pair's attempt in flight. Nothing starts here.
      settle: async () => {
        // A vault operation is among them: stopped here while it still can be, waited for once it is switching.
        maintenance.stopForQuit();
        while (switchesInFlight.size > 0) await Promise.allSettled([...switchesInFlight]);
        await Promise.all([...pairBundles.values()].map((bundle) => bundle.handles.settled()));
      },
      // AU-5 (LC-24, LC-25, LC-36) — the box's last line, only when this quit will try to install the ready update; a
      // move to Applications waiting for this quit installs nothing (the update waits for the copy in Applications)
      installLine: () =>
        lifecycleFlow?.movePending === true ? null : (updates?.quitInstallLine() ?? null),
      log: logger,
    });
    restoreAfterAbortedQuit = () => restoreAfterAbort("quit");
    // AL-D6 — logout, restart, power off (macOS, Linux): the quit that follows asks nothing
    const onOsShutdown = (): void => lifecycleFlow?.noteOsSessionEnding();
    powerMonitor.on("shutdown", onOsShutdown);
    shellDisposers.add(() => {
      powerMonitor.removeListener("shutdown", onOsShutdown);
      quitGate = null;
      restoreAfterAbortedQuit = null;
    });
  }
  // AU-4 (AU-L4) — the update's acts, ONE set: the status item's update item and the app menu's run the same three
  // through the same doors — the check, a person's Download, the restart with its native consent
  const updateActs =
    updates === null
      ? null
      : {
          check: async (): Promise<void> => {
            await updates.check("manual");
          },
          download: async (version: string): Promise<void> => {
            const outcome = await updates.downloadForPerson(version);
            logger.info("desktop.update.download_requested", "Download Update was chosen", {
              ok: outcome.ok,
              reason: outcome.ok ? null : outcome.reason,
            });
            // a menu has no page to say a refusal on: main's own words, in its box, as a restart's refusal is said
            if (!outcome.ok && outcome.words !== undefined) {
              await applyPort?.notify(wordsBox(outcome.words));
            }
          },
          restart:
            applyPort?.wired === true
              ? async (): Promise<void> => {
                  const outcome = await updates.restartToInstall();
                  logger.info("desktop.update.restart_requested", "Restart to Update was chosen", {
                    ok: outcome.ok,
                    reason: outcome.ok ? null : outcome.reason,
                  });
                }
              : null,
        };
  trayController = new TrayController({
    runtime: createElectronTrayRuntime(resources),
    initial: {
      link: fielddLink.view().link,
      serviceTries: fielddLink.view().serviceTries,
      evidence: evidenceMonitor.current(),
      update: { kind: "idle" },
      ...trayUsers(),
      backgroundShell: true,
      // Preference truth belongs to fieldd's D29′ settings document. Starting
      // absent avoids flashing a status item a returning user explicitly hid;
      // the snapshot below creates it moments later on the default path.
      showTray: false,
      windowOpen: registry.primary() !== null,
      quitting: false,
      connectDevices: attachmentWiring.offersConnect(),
    },
    actions: {
      openPrimaryWindow: async () => {
        await revealPrimaryWindow();
      },
      openSettings: () => revealSurface("open-settings"),
      openDiagnostics: () => revealSurface("open-diagnostics"),
      connectDevices: () => revealSurface("open-connect"),
      ...(updateActs !== null
        ? { checkForUpdates: updateActs.check, downloadUpdate: updateActs.download }
        : {}),
      ...(updateActs !== null && updateActs.restart !== null
        ? { restartToUpdate: updateActs.restart }
        : {}),
      ...(screenshotHelperAvailable ? { takeScreenshot: async () => takeScreenshot() } : {}),
      setBackgroundShell: (enabled) =>
        setAppPreference(APP_PREFERENCE_KEYS.BACKGROUND_SHELL, enabled),
      setTrayVisible: (enabled) => setAppPreference(APP_PREFERENCE_KEYS.SHOW_TRAY, enabled),
      // SD-2 (§14 "Quiet") — the status item's Quiet row: the person's synced preference, as Settings → Sound sets it
      quietSounds: (quiet) =>
        setAppPreference(
          APP_PREFERENCE_KEYS.SOUNDS_QUIET_UNTIL,
          quiet === null ? null : quietEnd(quiet, new Date()),
        ),
      switchUser: async (userId: string) => {
        await attachUser(userId);
      },
      newUser: async () => {
        await createAndAttach({});
      },
      // Item 212 (RV #29) — Try Again, under the service row in the crash loop: the person's ask, which starts the
      // attached person's field service once more and begins its count again
      retryFieldService: async () => {
        await fielddHandles?.ensure({ person: true });
      },
      // 2026-12-19 — Eject ‹drive›…, under the service row while the attached person's vault is on a drive to eject
      ...(vaultEject !== null
        ? {
            ejectVaultDrive: async () => {
              await vaultEject?.eject();
            },
          }
        : {}),
      // AL-6 — the status item's Quit VibeField quits, even while Keep running when VibeField quits is on
      quit: () => (lifecycleFlow === null ? app.quit() : lifecycleFlow.quitFully()),
    },
    onError: (stage, error) => {
      logger.error(
        "desktop.tray.operation_failed",
        "The native tray could not complete an operation",
        error,
        { stage },
      );
    },
    onNativeState: (state) => {
      const attrs = {
        reason: state.reason,
        platform: state.platform,
        guid: state.guid,
        imageKind: state.imageKind,
        image: state.image,
        bounds: state.native.bounds,
        displayBounds: state.native.displayBounds,
        placement: state.native.placement,
      };
      if (state.native.placement === "offscreen") {
        logger.warn(
          "desktop.tray.native_state",
          "The native status item exists but is outside every visible display",
          attrs,
        );
      } else {
        logger.info(
          "desktop.tray.native_state",
          "The native status item was created and inspected",
          attrs,
        );
      }
    },
    onDesktopState: publishDesktopState,
  });
  // 2026-12-19 — once the status item exists, Eject reads the running vaults' drives for its row and hears Finder's
  // eject of them (macOS: the drives hook); the shell's end stops it, so nothing is refused after VibeField goes
  if (vaultEject !== null) {
    const eject = vaultEject;
    if (!eject.start())
      logger.info("desktop.drives.unheard", "Finder's eject of a vault's drive is not heard here");
    shellDisposers.add(() => eject.stop());
  }
  if (updates !== null) {
    // AU-4 (AU-G9; AU-L4) — the app menu's update item runs the status item's acts; a failed act is logged as the
    // tray's are, never thrown into Electron's menu
    const menuActFailed = (act: string) => (error: unknown) => {
      logger.error(
        "desktop.app_menu.update_failed",
        "The app menu's update item could not act",
        error,
        { act },
      );
    };
    // guarded as the status item's are (`TrayController.runAction`): none runs while the app quits, so a click that
    // lands before the redraw has disabled the item does nothing
    const menuAct = (act: string, run: () => Promise<void>): void => {
      if (trayController?.current().quitting === true) return;
      void run().catch(menuActFailed(act));
    };
    const restartFromMenu = updateActs?.restart ?? null;
    const menuUpdateActs: UpdateMenuActs = {
      ...(updateActs !== null
        ? {
            check: () => menuAct("check", updateActs.check),
            download: (version: string) => menuAct("download", () => updateActs.download(version)),
          }
        : {}),
      ...(restartFromMenu !== null ? { restart: () => menuAct("restart", restartFromMenu) } : {}),
    };
    let menuUpdateKey = "";
    // C6 — ONE projection feeds the tray's item and the Settings card (through desktopState), so they cannot drift.
    // AU-4: and the app menu's update item, the status item's entry (`updateMenuEntry`). Download progress emits often,
    // so the menu is rebuilt only when what the item says or does changes: its label, whether it acts, the version a
    // Download names.
    const projectUpdateMenu = (update: TrayUpdateState): void => {
      const entry = updateMenuEntry(
        update,
        menuUpdateActs,
        trayController?.current().quitting !== true,
      );
      const key = JSON.stringify([
        entry.label,
        entry.enabled,
        update.kind === "available" ? update.version : null,
      ]);
      if (key !== menuUpdateKey) {
        menuUpdateKey = key;
        redrawMenu({ update: entry });
      }
    };
    const projectUpdate = (): void => {
      const view = updates.view();
      latestUpdateView = view;
      const update = trayUpdateOf(view);
      trayController?.update({ update });
      projectUpdateMenu(update);
      if (latestDesktopRaw !== null) publishDesktopState(latestDesktopRaw);
    };
    projectUpdate();
    shellDisposers.add(updates.subscribe(() => projectUpdate()));
    redrawUpdateMenu = () => projectUpdateMenu(trayUpdateOf(updates.view()));
    shellDisposers.add(() => {
      redrawUpdateMenu = null;
    });
    updateDoctorLines = () => updates.doctorLines();
    // C1 — the Settings card's host doors (the narrow preload set; no path, no URL)
    registerUpdateDoors(
      registry,
      {
        // AU-1 (LC-5) — a person's check answers when it settles; the tray's and the app menu's stay `check("manual")`
        check: () => updates.checkForPerson(),
        setEnabled: (enabled) => updates.setEnabled(enabled),
        setChannel: (channel) => updates.setChannel(channel),
        decline: (version) => updates.decline(version),
        download: (version) => updates.downloadForPerson(version),
        prepareRestart: async () => {
          const prepared = await updates.prepareRestart();
          if (!prepared.ok) return prepared;
          // the wire's records are plain (the contract passes unknown keys through): the sessions and the consent's
          // words are copied out field by field, so the controller's snapshot is never handed over by reference
          const { sessions, consent, ...rest } = prepared;
          return {
            ...rest,
            sessions: sessions.map(({ sessionId, title, cwd }) => ({
              sessionId,
              ...(title === undefined ? {} : { title }),
              ...(cwd === undefined ? {} : { cwd }),
            })),
            ...(consent === undefined
              ? {}
              : {
                  consent: {
                    message: consent.message,
                    lead: consent.lead,
                    listed: [...consent.listed],
                    more: consent.more,
                    confirm: consent.confirm,
                  },
                }),
          };
        },
        confirmRestart: (token) => updates.confirmRestart(token),
        doctor: () => updates.doctorLines(),
        // AU-7 (AU-G8; LC-10, LC-25, LC-37; main-process.md §8.4) — Move to Applications: a person's quit through the
        // gate, with the move after a COMPLETE stop (`quitThen`). A copy already in Applications needs none; a quit,
        // an update's quit or another move underway is busy. An existing copy in Applications goes to the Trash; one
        // that is running refuses the mover, and this one opens again where it was (logged, no words: the
        // single-instance lock makes it near-unreachable).
        moveToApplications: async () => {
          const where = updates.location;
          if (where !== "read-only" && where !== "elsewhere")
            return { ok: false, reason: "not-needed" };
          const flow = lifecycleFlow;
          if (flow === null) return { ok: false, reason: "busy" };
          const outcome = await flow.quitThen(async () =>
            app.moveToApplicationsFolder({
              conflictHandler: (conflict) => {
                logger.warn(
                  "desktop.update.move_conflict",
                  "A VibeField is already in Applications",
                  { conflict, replaced: conflict === "exists" },
                );
                return conflict === "exists";
              },
            }),
          );
          return outcome === "busy" ? { ok: false, reason: "busy" } : { ok: true, outcome };
        },
      },
      logger.child({ component: "ipc.update" }),
    );
    // AU-5 (AU-D9 A) — a person's quit that stopped every pair hands a ready update to Squirrel (the lifecycle calls it
    // only then); the controller says what it did (`desktop.update.quit_install`)
    quitInstaller = async (context) => {
      await updates.installOnQuit(context);
    };
    const launchCheck = setTimeout(() => void updates.check("launch"), UPDATE_LAUNCH_DELAY_MS);
    launchCheck.unref?.();
    // L3b-ii (B4) — the silent apply is considered after a resume (once its check settles), and a few seconds after
    // the last window closes (a window reopened at once closes the safe window's first clause again)
    const onResume = (): void => {
      void updates.check("resume").then(() => updates.considerSilentApply("resume"));
    };
    powerMonitor.on("resume", onResume);
    let silentAfterClose: ReturnType<typeof setTimeout> | null = null;
    const onAllClosed = (): void => {
      if (silentAfterClose !== null) clearTimeout(silentAfterClose);
      silentAfterClose = setTimeout(() => {
        silentAfterClose = null;
        void updates.considerSilentApply("window-closed");
      }, UPDATE_SILENT_AFTER_CLOSE_MS);
      silentAfterClose.unref?.();
    };
    app.on("window-all-closed", onAllClosed);
    // WP12c — while an update waits staged, the census is re-read now and then so the tray's verb says the sessions
    // it would end (EDP-35); the controller never reads it once the daemons have stopped.
    const censusWatch =
      applyPort?.wired === true
        ? setInterval(() => {
            if (updates.state.kind === "staged") void updates.refreshCensus();
          }, UPDATE_CENSUS_REFRESH_MS)
        : null;
    censusWatch?.unref?.();
    shellDisposers.add(() => {
      quitInstaller = null;
      clearTimeout(launchCheck);
      if (censusWatch !== null) clearInterval(censusWatch);
      powerMonitor.removeListener("resume", onResume);
      app.removeListener("window-all-closed", onAllClosed);
      if (silentAfterClose !== null) clearTimeout(silentAfterClose);
      updates.dispose();
    });
  }
  let primaryHasOpened = registry.primary() !== null;
  enforceBackgroundEscapeHatch = (): void => {
    const controller = trayController;
    if (
      primaryHasOpened &&
      process.platform !== "darwin" &&
      registry.primary() === null &&
      controller !== null &&
      !controller.current().quitting &&
      !controller.keepsAliveWithoutWindows()
    ) {
      logger.info(
        "desktop.lifecycle.background_escape_lost",
        "The shell is quitting because no window or usable tray escape hatch remains",
      );
      app.quit();
    }
  };
  const stopWindowObservation = registry.onPrimaryChanged((windowOpen) => {
    if (windowOpen) primaryHasOpened = true;
    if (windowOpen && statusItemForced) {
      // AL-5 — the window is open: the relaunch's menu-bar-only presence ends, the Dock icon comes back (AL-6's
      // background too)
      statusItemForced = false;
      app.dock?.show();
      trayController?.update({ inBackground: false });
      if (observedSnapshots.hasPreferences) applyPreferences(observedSnapshots.preferences);
    }
    trayController?.update({ windowOpen });
  });
  shellDisposers.add(stopWindowObservation);
  // AL-6 (AL-D2, §5.8) — Keep running when VibeField quits: a person's quit closes the window and leaves VibeField in
  // the menu bar, AL-5's presence (no Dock icon, the status item forced and saying so); nothing stops. Opening a window
  // ends it. macOS alone, and never without a status item to stay in.
  quitKeepsRunning = () => {
    const controller = trayController;
    if (process.platform !== "darwin" || isSmokeLike(MODE) || !keepRunningOnQuit) return false;
    if (controller === null) return false;
    statusItemForced = true;
    controller.update({ showTray: true, inBackground: true });
    app.dock?.hide();
    vitals?.closeWindow();
    // IN-2: quitting closes the apps' windows, warm or not, as it closes the desk's
    appWindows?.closeAll();
    registry.primary()?.close();
    return true;
  };
  shellDisposers.add(() => {
    quitKeepsRunning = null;
  });
  if (observedSnapshots.hasPreferences) applyPreferences(observedSnapshots.preferences);

  // IN-3, IN-4 (2026-12-03; IN-D1 (a), IN-D2 (c)) — Install as App: the app writer and the server the installed apps
  // connect to, started before the window so an app that started VibeField is answered at once. A harness installs
  // nothing; Windows and Linux are not offered it. An app's window in its own tile is IN-2's one window-making function
  // (the app window's), wired here in its place when it lands; until then an installed app gets no window and ends.
  const installedAppsLogger = logger.child({ component: "installed-apps" });
  // IN-4 (ruling 2, 2026-12-04; EL7): at custody's `sealed` level the installed apps' record is sealed with a secret
  // derived from custody's root for this user root (none while the root cannot be had); at `files`, unsealed
  const installedAppsCustody = custody.forUserRoot(root);
  const installedAppsSeal: InstalledAppSeal =
    installedAppsCustody === undefined
      ? { level: "files" }
      : {
          level: "sealed",
          secret: () => {
            try {
              return installedAppsCustody.installedAppsSecret();
            } catch {
              return null;
            }
          },
        };
  void startInstalledApps({
    platform: process.platform,
    harness: isSmokeLike(MODE),
    packaged: app.isPackaged,
    userRoot: root,
    home: homedir(),
    execPath: process.execPath,
    // IN-2 wiring: the app's window inside its installed app's tile, through the window's one function (`openInShim`)
    windows: { open: (ref, extra) => appWindowHost().openInShim(ref.target, extra) },
    icons: installedAppIcons,
    seal: installedAppsSeal,
    // AT-D2 (a): this desktop's installed set, told to its own fieldd (the shell-main principal on loopback)
    staysOpen: staysOpenThroughFieldd(
      async (method, params) => (await ensureFieldd()).client.request(method, params),
      installedAppsLogger,
    ),
    logger: installedAppsLogger,
  })
    .then((door) => {
      // a shell torn down while the door started never keeps it
      if (primaryWindowOpener === null) {
        door.dispose();
        return;
      }
      installedApps = door;
      // IN-2 wiring: an open window's ⋯ follows its installed copy's state
      door.onChanged((key, state) => appWindows?.installChanged(key, state));
    })
    .catch((error: unknown) => {
      logger.error("desktop.apps.start_failed", "Install as App could not start", error);
    });

  if (statusItemForced && trayController !== null) {
    // AL-5 (AL-D8) — relaunched by fieldd after an unplanned exit that left sessions: no window, no Dock icon, the
    // status item the one presence (the lease's record raises the notice when the pair is attached)
    trayController.update({ showTray: true });
    app.dock?.hide();
    logger.info(
      "desktop.lifecycle.background_relaunch",
      "Relaunched after an unplanned exit: the menu bar alone, until a window opens",
    );
  } else {
    statusItemForced = false;
    if (LAUNCHED_BY_INSTALLED_APP) {
      // IN-4 — only the app was asked for: VibeField stays without its window (its Dock icon brings it)
      logger.info(
        "desktop.lifecycle.started_for_installed_app",
        "Started by an installed app: no window of VibeField's own until one is asked for",
      );
    } else {
      await revealPrimaryWindow();
    }
  }
  await DEVELOPMENT_EXTENSION?.onHostReady();
}

app.setName("VibeField");
configureBrowserEngineIdentity();
if (process.platform === "win32") app.setAppUserModelId(DESKTOP_APP_ID);
// ESP §6.1 step 2 — privileged schemes MUST be declared before ready; Electron
// refuses the registration afterwards, and a scheme that is not `standard`
// cannot host the renderer's ES-module graph. Registered in every mode so the
// declaration cannot drift from the mode that serves it.
// ONE call for all shell schemes — a second registerSchemesAsPrivileged call
// strips `secure` from the first call's schemes while `standard` survives (the
// P8b-2 smoke:canvas regression; account in scheme-registration.ts).
registerShellSchemes();
// ESP-4/§6.1 — process-wide renderer sandboxing, before ready and before any
// window policy runs. Independent of per-window `sandbox:true` (which stays)
// and of the RunAsNode fuse: three controls, three surfaces, no substitutes.
app.enableSandbox();
// DK-5 — a smoke-like run never touches the app's SHARED profile (main/smoke-profile.ts): its
// own `--user-data-dir`, or (BP-1c) a smoke HOME minted under the short root here, before ready.
const SMOKE_PROFILE = isolateSmokeProfile(MODE, process.argv, {
  setUserData: (path) => app.setPath("userData", path),
});
if (!isSmokeLike(MODE)) {
  try {
    startLocalCrashReporter({
      start: (config) => crashReporter.start(config),
      bootId: DESKTOP_BOOT_ID,
      appVersion: app.getVersion(),
      contractsVersion: CONTRACTS_VERSION,
      channel: MODE,
    });
  } catch {
    process.stderr.write("VibeField local crash reporter failed to initialize\n");
  }
}

// D10 — establish shell ownership synchronously, before any stream writer can
// race. The primary logs both acquisition and the second-instance callback;
// a rejected secondary cannot append to the primary's physical stream.
const hasInstanceLock = isSmokeLike(MODE) || app.requestSingleInstanceLock();
if (!hasInstanceLock) {
  app.quit();
} else {
  void (async () => {
    performance.mark("vf:shell:boot-start");
    // BP-1c — a smoke HOME (SMOKE_PROFILE.home) is this run's data root too: its userData and its data root are one
    const root = dataRoot(MODE, SMOKE_PROFILE);
    const logRoot = isSmokeLike(MODE)
      ? join(root, "logs")
      : resolvePlatformLogRoot({ allowOverride: MODE === "dev" });
    app.setAppLogsPath(logRoot);
    logging = await createElectronLogging({
      logRoot,
      dataRoot: root,
      bootId: DESKTOP_BOOT_ID,
    });
    localDiagnostics = new ElectronLocalDiagnostics(logging);
    // UA-1 — resolve the attached user BEFORE anything touches product state:
    // migrate-or-mint under the users.json lock (§3.3/§4). Everything holding
    // product state below (crash, support, previews, the daemon pair) roots at
    // the USER root; logging and the instance lock stay on the VibeField root
    // above it. Smoke-like runs with an INJECTED root may not mint — an
    // injected FIELDD_DATA_DIR is someone else's data (the smoke.ts law,
    // extended from deletion to writing).
    const usersLogger = logging.logger.child({ component: "users" });
    // The same condition twice, named once: a smoke-like run with an INJECTED
    // root may neither mint into nor amend someone else's users.json.
    const mayWriteUsers = !(isSmokeLike(MODE) && process.env["FIELDD_DATA_DIR"] !== undefined);
    // Delete all data (2026-12-19) — a deletion an earlier run began goes on here. What comes before anybody is
    // attached is only its person's leaving users.json, so the door below never resolves them. The vault's, the
    // root's and the logs' removal go on beside the start, and what they could not finish is said when they end: a
    // large vault or a drive that hangs never keeps VibeField from opening. Nothing here can stop a start: a users
    // folder that cannot be read is logged, and VibeField opens.
    if (mayWriteUsers) {
      try {
        const rootReal = canonicalRoot(root);
        if (pendingDeletions(rootReal).length > 0) {
          const ports = {
            rootReal,
            logRoot,
            logsOurs: logsAreOurs({ logRoot }),
            run: vaultRunner(desktopResources()),
            log: usersLogger,
            // Eject waits while a vault is being removed (2026-12-20)
            removals: startRemovals,
          };
          const { rest } = await finishDeletions(ports);
          void rest
            .then(async (outcomes) => {
              if (isSmokeLike(MODE)) return;
              await app.whenReady();
              await sayUnfinished(
                outcomes,
                async (box) => {
                  const { response } = await dialog.showMessageBox({
                    type: "info",
                    message: box.message,
                    detail: box.detail,
                    buttons: box.offerStop ? ["Keep Trying", "Stop Trying"] : ["OK"],
                    defaultId: 0,
                    cancelId: 0,
                    noLink: true,
                  });
                  return box.offerStop && response === 1 ? "stop" : "keep";
                },
                ports,
              );
            })
            .catch((error: unknown) => {
              usersLogger.warn("desktop.delete.say_failed", "A deletion's end could not be said", {
                error: String(error),
              });
            });
        }
      } catch (error) {
        usersLogger.warn(
          "desktop.delete.start_skipped",
          "A deletion an earlier run began could not go on at this start",
          { error: String(error) },
        );
      }
    }
    const ensured = await ensureUsersRoot(root, {
      allowMint: mayWriteUsers,
      // UA-3w as amended (2026-10-31, track FG) — a test harness never meets the
      // Setup Assistant: it has no hands to answer it with, and a held boot
      // would read as a hung smoke. The one that answers it does
      // (`answersSetup`: the first-run smoke, which walks it).
      mintOnboarded: mintsOnboarded(MODE),
      onEvent: (event, attrs) => usersLogger.info(event, "user-directory event", attrs),
    });
    const userRoot = ensured.userRoot;
    if (mayWriteUsers) {
      // UA-3w — roots migrated before the marker existed still deserve the
      // welcome-back wording. Awaited (it is one lock round-trip on a path that
      // just took several) but never fatal — it swallows its own failures.
      await backfillMigratedSetupVariant(ensured.rootReal, ensured.user.userId, {
        onEvent: (event, message, attrs) => usersLogger.info(event, message, attrs),
      });
      // UA-7 (W6 as amended): the silent deal, boot half; `attachUser` holds
      // the switch half. A user who finished setup before faces existed gets
      // the face the machine already shows them, written down, and is never
      // sent back into the wizard for it. Unlike the backfill it is NOT
      // awaited: the face it writes is the one already shown, so the boot has
      // nothing to wait for, and a held lock must not hold the window.
      void dealOwedFace(ensured.rootReal, ensured.user.userId, { logger: usersLogger });
    }
    if (ensured.migrated || ensured.created) {
      usersLogger.info(
        ensured.migrated ? "desktop.users.migrated" : "desktop.users.minted",
        ensured.migrated
          ? "The flat-v1 tree moved under users/<fuid>"
          : "A fresh user was minted for this machine",
        { userId: ensured.user.userId, fuid: ensured.user.fuid },
      );
    }
    crashArtifacts = new CrashArtifactManager({
      dataRoot: userRoot,
      crashDumpsRoot: isSmokeLike(MODE) ? join(root, "crashes") : app.getPath("crashDumps"),
      bootId: DESKTOP_BOOT_ID,
      appVersion: app.getVersion(),
      logger: logging.logger.child({ component: "crash.artifacts" }),
    });
    const evidenceLogging = logging;
    supportBundles = new SupportBundleService({
      dataRoot: userRoot,
      logRoot,
      crashArtifacts,
      logger: logging.logger.child({ component: "support.bundle" }),
      aliases: {
        home: homedir(),
        temp: tmpdir(),
        logs: logRoot,
        data: root,
      },
      // WP12d (L3c-i, §13 C4) — the bundle's first doctor surface: the updater's lines, as Settings shows them
      doctor: () => ({
        updates:
          updateDoctorLines === null
            ? { state: "unavailable", reason: "no updater runs in this build" }
            : { lines: [...updateDoctorLines()] },
      }),
      // WP12 L2a — what the RUNNING pair says it is (an app update may leave an older pair adopted until replaced)
      daemonBuilds: async () => {
        const handle = await ensureFieldd();
        const answer: unknown = await handle.client.request("system.health", {}).catch(() => null);
        // Item 600 (2026-11-19): main reads one field of the answer, parsed by the contract's own
        // field, so a field main never reads cannot hide a good build; anything else reads
        // "unknown", as before
        const field =
          typeof answer === "object" && answer !== null && "nativeBuild" in answer
            ? answer.nativeBuild
            : undefined;
        const build = SystemHealthV1.shape.nativeBuild.safeParse(field);
        return {
          fielddBuild: handle.info.buildId ?? "unrecorded",
          fieldNativeBuild:
            build.success && typeof build.data === "string" ? build.data : "unknown",
        };
      },
      versions: {
        vibeField: app.getVersion(),
        pluginHostBuild: app.getVersion(),
        electron: process.versions.electron ?? "unknown",
        node: process.versions.node,
        rustToolchain: "not-reported",
        contracts: CONTRACTS_VERSION,
        os: `${process.platform}-${release()}`,
        arch: process.arch,
      },
      collectContext: async () => {
        let fieldd: unknown = { state: "unavailable" };
        try {
          const handle = await ensureFieldd();
          fieldd = await handle.client.request("system.health");
        } catch {
          fieldd = { state: "unavailable" };
        }
        return {
          electronLogging: [
            evidenceLogging.desktop.health(),
            evidenceLogging.renderer.health(),
            evidenceLogging.utility.health(),
            evidenceLogging.pluginRenderer.health(),
          ],
          fieldd,
        };
      },
    });
    const logger = logging.logger;
    logger.info("desktop.lifecycle.boot_started", "Electron shell boot started", {
      mode: MODE,
      electronVersion: process.versions.electron ?? "unknown",
    });
    // VT-4a — nothing dies silently: an error nobody caught and the runtime's own warnings reach main's log
    hearMainFaults(logger);
    if (SMOKE_PROFILE !== null) {
      logger.info("desktop.smoke.profile", "A smoke-like run has its own Electron profile", {
        userData: SMOKE_PROFILE.userData,
        minted: SMOKE_PROFILE.minted,
        home: SMOKE_PROFILE.home,
        // BP-1c — a handed folder NAMED as a smoke home that is not this run's (or holds a run's data root already):
        // the run rooted its data apart, so its teardown never touches what is there
        ...(SMOKE_PROFILE.refusedHome === undefined
          ? {}
          : { refusedHome: SMOKE_PROFILE.refusedHome }),
      });
    }
    if (!isSmokeLike(MODE)) {
      logger.info("desktop.lifecycle.instance_lock_acquired", "Primary app instance lock acquired");
    }
    const flow = installLifecycle({
      registry,
      getSupervisor,
      openPrimaryWindow: async () => {
        await revealPrimaryWindow();
      },
      keepAliveWithoutWindows: staysResident,
      // IN-4 — a second start an installed app asked for reveals nothing: the app connects by itself
      quietSecondInstance: (argv) => argv.includes(APP_INSTALL.LAUNCH_ARG),
      onQuitRequested: () => {
        // VT-2: the Vitals window goes first, so the quit never waits on a window that holds nothing
        vitals?.closeWindow();
        // IN-2: and the apps' windows, warm or not: a quit closes them (an app's page holds nothing of VibeField's)
        appWindows?.closeAll();
        registry.beginShutdown();
        trayController?.update({ quitting: true });
        redrawUpdateMenu?.();
      },
      disposeShell: disposeShellState,
      logger,
      closeLogging: closeEvidence,
      getQuitGate: () => quitGate,
      // Item 601 (2026-11-19) — a signal's quit holds every pair, as the gate's hold does
      holdPairs: () => holdEveryPair?.(),
      keepRunningOnQuit: () => quitKeepsRunning?.() ?? false,
      onQuitAborted: () => restoreAfterAbortedQuit?.(),
      installOnQuit: async (context) => {
        await quitInstaller?.(context);
      },
    });
    lifecycleFlow = flow;
    // AL-4 — a signal is never a person's quit: dev's runner restarts the shell (the next one adopts the pairs), or
    // ends its session and stops the daemons itself. Only ⌘Q, the Dock, the tray and the menu meet the gate.
    // AU-5a (LC-26's read) — production too, and every other build: Electron 43 turns SIGTERM, SIGINT and SIGHUP into
    // an ordinary quit, which met the census gate and stopped the pairs while only dev installed this handler.
    installSignalQuit(process, () => {
      flow.leavePairsOnQuit("signal");
      app.quit();
    });
    try {
      await main(userRoot, logRoot, logging, localDiagnostics, crashArtifacts, supportBundles, {
        userId: ensured.user.userId,
        name: ensured.user.name,
        rootReal: ensured.rootReal,
      });
    } catch (error) {
      // item 134 — a smoke gone fatal before its run names its kept HOME, as a red run's teardown does
      sayFatalSmokeHome(MODE, root);
      flow.fatal(error);
    }
  })().catch(async () => {
    // Static emergency only: this path means the desktop writer itself could
    // not initialize, so it must never recurse through logging or echo errors.
    process.stderr.write("VibeField shell failed before logging initialized\n");
    await closeEvidence();
    app.exit(1);
  });
}

/** AL-7 — how long a pair has to answer the lease claim before this shell logs it and goes on. */
const LEASE_ATTACH_MS = 2_000;
/** AL-7 — a crash report written this long before the exit's record still belongs to that exit. */
const CRASH_REPORT_WINDOW_MS = 60_000;
/** AL-3 — a quit's consented stop: fieldd answers once the floor has stopped (its own bound covers the drain), so this
 * is the update's bound. */
const QUIT_STOP_BOUND_MS = 20_000;
/** AL-3 — how long a quit waits for a stopped pair's run files to go (fieldd's plugin deactivation alone is up to 5 s). */
const QUIT_DEPARTURE_MS = 8_000;
/** AL-3 — the adopt-only probe of another user's resident pair (the supervisor's own adoption budget). */
const RESIDENT_PROBE_MS = 1_500;
/** WP12b — the bounded post-ready delay before the one launch check (EDP §11.2). */
const UPDATE_LAUNCH_DELAY_MS = 30_000;
/** WP12c — how often a staged update re-reads the session census for the tray's verb. */
const UPDATE_CENSUS_REFRESH_MS = 60_000;
/** L3b-ii (B4) — how long after the last window closes the silent apply is considered (a reopened window wins). */
const UPDATE_SILENT_AFTER_CLOSE_MS = 5_000;
