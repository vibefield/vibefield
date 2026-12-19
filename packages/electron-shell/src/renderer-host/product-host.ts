import { screenshotStillBasename, screenshotStillUrl } from "@vibefield/contracts";
import {
  type AppearanceOverrideSource,
  mountFieldApp,
  type ProductPresentationContextReporter,
} from "@vibefield/field-app";
import {
  type LiveSurfaceWindowMessageTarget,
  receiveLiveSurfaceRendererTransport,
} from "@vibefield/live-surfaces/renderer";
import { createRendererLoggingClient } from "./renderer-logger";

/** The shared Electron product adapter behind production and Studio entries. */
export function mountProductHost(
  opts: {
    appearanceOverrideSource?: AppearanceOverrideSource;
    disposeAppearanceOverride?: () => void;
    onPresentationContextChange?: ProductPresentationContextReporter;
  } = {},
): void {
  if (__VIBEFIELD_TERMINAL_PERF_LAB__) {
    void import("@vibefield/field-app/terminal-perf-lab").then((lab) => {
      lab.installTerminalPerfLab();
    });
  }
  // MV-0 — the Godview perf lab's bridges, only when the URL main built asks
  // (`godviewPerf=1`, set by `loadRenderer` for `--godview-perf-lab`); the
  // module is not even imported otherwise.
  if (new URLSearchParams(location.search).get("godviewPerf") === "1") {
    void import("@vibefield/field-app/godview-perf-lab").then((lab) => {
      lab.installGodviewPerfLab();
    });
  }

  const root = document.getElementById("root");
  if (root === null) throw new Error("renderer host: #root missing from product document");

  const liveSurfaceBridgeNonce = window.vibefield.claimLiveSurfacePortBridge();
  const liveSurfaceReceiver = receiveLiveSurfaceRendererTransport<VideoFrame>(
    window as unknown as LiveSurfaceWindowMessageTarget,
    liveSurfaceBridgeNonce,
  );
  let liveSurfaceTransport: Awaited<typeof liveSurfaceReceiver.transport> | null = null;
  let pageHidden = false;
  void liveSurfaceReceiver.transport.then((transport) => {
    if (pageHidden) transport.dispose();
    else liveSurfaceTransport = transport;
  });

  const logging = createRendererLoggingClient({
    send: (serializedBatch) => window.vibefield.submitRendererLogs(serializedBatch),
  });
  window.addEventListener(
    "pagehide",
    () => {
      pageHidden = true;
      liveSurfaceReceiver.dispose();
      liveSurfaceTransport?.dispose();
      liveSurfaceTransport = null;
      opts.disposeAppearanceOverride?.();
      logging.close();
    },
    { once: true },
  );

  mountFieldApp({
    container: root,
    ...(opts.appearanceOverrideSource === undefined
      ? {}
      : { appearanceOverrideSource: opts.appearanceOverrideSource }),
    ...(opts.onPresentationContextChange === undefined
      ? {}
      : { onPresentationContextChange: opts.onPresentationContextChange }),
    host: {
      forceOnboarding: __VIBEFIELD_FORCE_ONBOARDING__,
      platform: window.vibefield.platform,
      haptics: { zoomTick: () => window.vibefield.haptics.zoomTick() },
      // SD-2 — main's sound doors, straight onto the preload's narrow set
      sound: {
        attention: (attention) => window.vibefield.sound.attention(attention),
        preview: (cue) => window.vibefield.sound.preview(cue),
        state: () => window.vibefield.sound.state(),
      },
      logger: logging.logger,
      diagnostics: {
        query: (query) => window.vibefield.diagnostics.query(query),
        subscribe: async (query, onEvent) => {
          const subscription = await window.vibefield.diagnostics.subscribe(query, onEvent);
          return {
            snapshot: subscription.snapshot,
            dispose: async () => {
              await window.vibefield.diagnostics.unsubscribe(subscription.subId);
            },
          };
        },
        createLease: (request) => window.vibefield.diagnostics.createLease(request),
        listLeases: () => window.vibefield.diagnostics.listLeases(),
        revokeLease: (request) => window.vibefield.diagnostics.revokeLease(request),
        openLogs: () => window.vibefield.diagnostics.openLogs(),
        listCrashes: () => window.vibefield.diagnostics.listCrashes(),
        markCrashViewed: (request) => window.vibefield.diagnostics.markCrashViewed(request),
        previewSupport: (selection) => window.vibefield.diagnostics.previewSupport(selection),
        exportSupport: (request) => window.vibefield.diagnostics.exportSupport(request),
        copyText: (text) => window.vibefield.diagnostics.copyText(text),
      },
      // WP12d (L3c-i) — the desktop updater's doors, straight onto the preload's narrow set
      updates: {
        check: () => window.vibefield.update.check(),
        setEnabled: (enabled) => window.vibefield.update.setEnabled(enabled),
        setChannel: (channel) => window.vibefield.update.setChannel(channel),
        decline: (version) => window.vibefield.update.decline(version),
        download: (version) => window.vibefield.update.download(version),
        prepareRestart: () => window.vibefield.update.prepareRestart(),
        confirmRestart: (token) => window.vibefield.update.confirmRestart(token),
        doctor: () => window.vibefield.update.doctor(),
        moveToApplications: () => window.vibefield.update.moveToApplications(),
      },
      getConnection: async () => {
        const connection = await window.vibefield.getConnection();
        const { terminal, ...required } = connection;
        return terminal === undefined ? required : { ...required, terminal };
      },
      usersUpdate: (params) => window.vibefield.usersUpdate(params),
      usersList: () => window.vibefield.usersList(),
      usersCreate: (params) => window.vibefield.usersCreate(params),
      usersSwitch: (params) => window.vibefield.usersSwitch(params),
      replaceRenderer: (reason) => window.vibefield.replaceRenderer(reason),
      screenshotCapture: () => window.vibefield.screenshot.capture(),
      onScreenshotResult: (handler) => window.vibefield.screenshot.onResult(handler),
      screenshotStillUrl: (path) => screenshotStillUrl(path),
      screenshotPreview: (path) =>
        window.vibefield.screenshot.preview(screenshotStillBasename(path)),
      screenshotStillBytes: (path) =>
        window.vibefield.screenshot.stillBytes(screenshotStillBasename(path)),
      screenshotStillKept: (path) =>
        window.vibefield.screenshot.stillKept(screenshotStillBasename(path)),
      writeHandPicture: (png) => window.vibefield.screenshot.writeHandPicture(png),
      writeHandFile: (name, text) => window.vibefield.screenshot.writeHandFile(name, text),
      handFileKept: (path) => window.vibefield.screenshot.handFileKept(path),
      // HN-6 — a file brought in from another app, by its path: the preload's own read
      pathForFile: (file) => window.vibefield.pathForFile(file),
      onPrepareClose: (handler) => window.vibefield.onPrepareClose(handler),
      completeClose: (result) => window.vibefield.completeClose(result),
      onShellCommand: (handler) => window.vibefield.onShellCommand(handler),
      onDesktopState: (handler) => window.vibefield.onDesktopState(handler),
      view: {
        set: (view) => window.vibefield.view.set(view),
        onState: (handler) => window.vibefield.view.onState(handler),
        onZoom: (handler) => window.vibefield.view.onZoom(handler),
      },
      theme: {
        set: (preference) => window.vibefield.theme.set(preference),
        onState: (handler) => window.vibefield.theme.onState(handler),
      },
      deck: {
        set: (deck) => window.vibefield.deck.set(deck),
      },
      simulatorSetup: window.vibefield.simulatorSetup,
      vaultMaintenance: (request) => window.vibefield.vaultMaintenance(request),
      quit: () => window.vibefield.quit(),
      deleteAllData: (request) => window.vibefield.deleteAllData(request),
      browserCache: (request) => window.vibefield.browserCache(request),
      // BP-S3 — the person's browser profiles, straight onto the preload's doors (BP-S7: Delete… is main's delete door;
      // BP mend, 2026-11-27: `clear` is the one Clear, BP-D4's door retired)
      browserProfiles: {
        list: () => window.vibefield.browserProfiles.list(),
        create: (params) => window.vibefield.browserProfiles.create(params),
        rename: (params) => window.vibefield.browserProfiles.rename(params),
        recolor: (params) => window.vibefield.browserProfiles.recolor(params),
        delete: (params) => window.vibefield.browserProfiles.delete(params),
        setLastUsed: (params) => window.vibefield.browserProfiles.setLastUsed(params),
        clear: (request) => window.vibefield.browserProfiles.clear(request),
        onChanged: (handler) => window.vibefield.browserProfiles.onChanged(handler),
      },
      // VT-2c — Settings → Diagnostics' Open Vitals, straight onto the preload's one door
      vitals: {
        open: () => window.vibefield.vitals.open(),
      },
      // Item 102 — a terminal's paste reads through main's door; the web's read is denied here
      clipboard: {
        readText: () => window.vibefield.clipboard.readText(),
        // HN-5 — a copy's picture, and its words, through main's door; the web's write is denied
        writeImage: (png, text) => window.vibefield.clipboard.writeImage(png, text),
      },
      // HR-V5 (S19.5) — a video in Chat's thread plays from its address: the thread's newest grant, straight onto the
      // preload's one door; main adds it to this window's media requests for History's asset route
      media: {
        setGrant: (grant) => window.vibefield.media.setGrant(grant),
      },
      // Item 578 — a print's picture saved through main's own save panel; the page names no file and no place
      pictures: {
        save: (bytes) => window.vibefield.pictures.save(bytes),
      },
      // DT-2a: the claimed transport reaches the product instead of only being
      // parked here. The promise is handed over as-is — the pool behind the seam
      // awaits it — while the LIFETIME stays this adapter's: pagehide above
      // still disposes the receiver and the transport, in that order, because
      // the window generation that claimed the ports is what ends.
      liveSurfaces: { transport: liveSurfaceReceiver.transport },
    },
  });
}
