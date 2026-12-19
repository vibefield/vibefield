import { FielddClient } from "@vibefield/fieldd-client";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { AppearanceOverrideSource } from "./appearance";
import { BootRoot } from "./boot/BootRoot";
import { createBootMachine } from "./boot/machine";
import { type FieldHost, setHost } from "./host";
import { setRendererLogger } from "./logging";
import { hearPageFaults } from "./page-faults";
import { LongFrameReporter } from "./page-frames";
import { mountFrameStatsOverlay } from "./perf/frame-stats-overlay";
import type { ProductPresentationContextReporter } from "./presentation-context";
import { stampInitialTheme } from "./theme";
import "./tw.css";

// The window IS the field (2026-07-21, James): no app bar, no tabs — chrome
// floats over the canvas (DESIGN.md §1); diagnostics live inside the Settings
// panel. ESR slice 4 (design-03 §4.3 v0.3): the mount is SYNCHRONOUS — the
// splash paints before any await — and the boot machine runs bootstrap, the
// eager workspace import, the document warm-up, and the stability gate behind
// it. The reveal fires once, fully warm. Everything heavy lives in the
// workspace chunk; this module stays splash-bundle small.

export function mountFieldApp(opts: {
  container: HTMLElement;
  host: FieldHost;
  appearanceOverrideSource?: AppearanceOverrideSource;
  onPresentationContextChange?: ProductPresentationContextReporter;
}): void {
  setHost(opts.host);
  setRendererLogger(opts.host.logger);
  // VT-4a — nothing dies silently: this page's uncaught errors and unhandled rejections reach the log
  hearPageFaults(opts.host.logger);
  performance.mark("vf:renderer:entry");

  const makeClient = (conn: { port: number; token: string }) => {
    const client = new FielddClient({
      url: `ws://127.0.0.1:${conn.port}`,
      token: conn.token,
    });
    client.connect();
    return client;
  };
  const machine = createBootMachine({
    host: opts.host,
    importWorkspace: () => import("./workspace"),
    makeClient,
  });

  // VT-3c — this window's long frames reach fieldd's census through the window's own client, once it has one.
  // Nothing runs at rest: the platform's observer wakes it only when a frame was long.
  const frames = new LongFrameReporter({
    client: () => machine.client,
    logger: opts.host.logger,
  });

  opts.host.onPrepareClose((requestId, reason) => {
    void (async () => {
      try {
        if (reason === "restart") {
          // 2026-12-16: fieldd restarted, and main replaces this document once the board is saved. One that says not yet
          // is asked again
          await machine.ready?.manager.letGoToNext(async () =>
            makeClient(await opts.host.getConnection()),
          );
          opts.host.completeClose({ requestId, ok: true });
          return;
        }
        if (reason === "deleted") {
          // 2026-12-19: this window's person deleted all their data, and main replaces this document next. Nothing is
          // saved. The pictures this window kept of their boards and pages go: only it can name them
          await machine.ready?.manager.forgetPictures();
          opts.host.completeClose({ requestId, ok: true });
          return;
        }
        // PRC-3d: seal every plugin/window authority before document/engine and product-client
        // teardown. Cleanup may still need those host doors, so the exact renderer targets go first.
        await machine.closePlugins();
        await machine.ready?.manager.shutdown();
        frames.dispose();
        machine.client?.close();
        opts.host.completeClose({ requestId, ok: true });
      } catch (error) {
        opts.host.completeClose({
          requestId,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
  });

  // synchronous first paint (ESR §5.4.2) — no await before this render, the
  // theme stamped ahead of it, and the render FLUSHED: the product entry is
  // render-blocking, so the first frame this window paints is this one. That
  // is the switch's seam (DESIGN.md §8): the window a switch left converged on
  // exactly the frame drawn here, so the reload between them never shows.
  stampInitialTheme();
  const root = createRoot(opts.container);
  flushSync(() => {
    root.render(
      <BootRoot
        machine={machine}
        {...(opts.appearanceOverrideSource === undefined
          ? {}
          : { appearanceOverrideSource: opts.appearanceOverrideSource })}
        {...(opts.onPresentationContextChange === undefined
          ? {}
          : { onPresentationContextChange: opts.onPresentationContextChange })}
      />,
    );
  });
  // A reload behind another window can start hidden on Windows and never
  // receive a frame. Bootstrap still has to connect to fieldd in that case.
  // start() is idempotent. Keep the first-frame mark tied to a real frame.
  const startIfHidden = () => {
    if (document.hidden) machine.start();
  };
  document.addEventListener("visibilitychange", startIfHidden);
  startIfHidden();
  requestAnimationFrame(() => {
    document.removeEventListener("visibilitychange", startIfHidden);
    performance.mark("vf:renderer:first-frame");
    machine.start();
  });

  const dragRegion = document.createElement("div");
  dragRegion.className = "app-drag";
  dragRegion.setAttribute("aria-hidden", "true");
  document.body.prepend(dragRegion);

  // App-level frame stats (⌘⌥⇧F, or `__vfFrameStats` from the console). Mounted
  // beside the drag region rather than inside the tree so it outlives every
  // remount below it — the canvas stack remounts on doc generation, the Godview
  // monitor unmounts on close — and so its 4Hz repaint never enters React's
  // reconciliation. Hidden until asked for, and its rAF loop only runs while it
  // is showing.
  mountFrameStatsOverlay();
}
