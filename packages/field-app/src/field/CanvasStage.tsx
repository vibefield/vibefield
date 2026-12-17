import { Camera, type CanvasEngine, type WidgetType } from "@vibecook/ice";
import {
  createLiveTexture,
  type DeskLayerHandle,
  type DeskLayerStatus,
  objectKindOf,
} from "@vibecook/ice/desk";
import { Desk, type LayerFactory } from "@vibecook/ice/react";
import type { LiveSurfaceFrameMetadataV1 } from "@vibefield/contracts";
import type { PluginRegistry } from "@vibefield/plugin-runtime";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  emitDeskReadyMarker,
  emitDeskRetryMarker,
  emitDeskUnavailableMarker,
} from "../development-console";
import { openPluginPage } from "../frame/plugin-page-door";
import { sayStatus, withdrawStatus } from "../frame/status-line";
import { getHost, peekHost } from "../host";
import { getRendererLogger } from "../logging";
import { currentWindowClient } from "../plugin-host/plugin-client";
import { getPluginRegistrySnapshot } from "../plugin-host/plugin-registry-store";
import type { WindowKinds } from "../plugin-host/window-kinds";
import { createDeskLiveSources, type DeskLiveSources } from "../surfaces/live/desk-live";
import { createLiveEyes } from "../surfaces/live/live-eyes";
import { createLiveGate } from "../surfaces/live/live-gate";
import { pageStills } from "../surfaces/live/page-stills";
import {
  createSimulatorDevices,
  type DeskSimulatorDevices,
  simulatorObjectsStand,
} from "../surfaces/live/simulator-devices";
import { createStillDecoder, createStillTaker } from "../surfaces/live/still-taker";
import { getSurfacePool, surfaceGraceMs } from "../surfaces/pool";
import { useAppTheme } from "../theme";
import { type MadePaneLeaving, madePaneLeaving } from "./desk/agent/made-panes";
import { AtWorkOnTheMat } from "./desk/at-work/AtWorkOnTheMat";
import { DeskUnavailableView } from "./desk/DeskUnavailableView";
import { deskCensus, installDeskDoor, type MountedDesk, publishDesk } from "./desk/desk-door";
import { type DeskFeed, feedDesk } from "./desk/desk-feed";
import { deskGpu, HEAL_DELAYS_MS, type HealKind, healDelay, healKind } from "./desk/desk-gpu";
import { cedeEnterToButtons, DESK_KEYMAP } from "./desk/desk-keys";
import { deskHold, deskLook, fieldDeskLayer } from "./desk/desk-layer";
import { useDeskLight } from "./desk/desk-light-live";
import { announceMissing } from "./desk/desk-notices";
import { objectWords, stagedTitles } from "./desk/desk-object-words";
import { type DeskUnavailableWords, degradedNotice, unavailableWords } from "./desk/desk-words";
import { deskHomesService, livesHereOf } from "./desk/homes/home-service";
import { homesFor, subscribeHomes } from "./desk/homes/homes";
import { PeersOnTheMat } from "./desk/peers/PeersOnTheMat";
import { paneBadgesOf, paneProfileOf } from "./desk/profiles/pane-profile";
import { badgeListFollow, badgeOnScreen, profileMenu } from "./desk/profiles/profile-menu";
import { browserProfilesDoor } from "./desk/profiles/profiles-door";
import { windowProfiles } from "./desk/profiles/window-profiles";
import { bindDeskZoomFeedback } from "./desk/zoom-feedback";

interface BenchFaceClock {
  arrived: number | null;
  frames: { source: number | null; host: number; arrived: number | null; presented: number }[];
}

function timingFace(key: string): BenchFaceClock | undefined {
  return (globalThis as { __vfSurfaceClocks?: Record<string, BenchFaceClock> }).__vfSurfaceClocks?.[
    key
  ];
}

// THE CANVAS STAGE (§5.4.3; DK-3, the host swap): the DESK drawn — ICE's `<Desk engine layer>` over
// this generation's engine, mounted INSIDE the generation-keyed recede wrapper, so one stage lifetime
// is one engine generation and one layer (the orchestrator's ruling 1: the device is the layer's,
// nothing is shared across generations; StrictMode's development twin costs one more device, ~5 ms).
// Owns NO document or chrome state. What it wires per mount, in `onReady` — each undone by the
// cleanup it returns (StrictMode's discarded mount included):
//   the theme bridge — the app's ThemeOwner (main's, mirrored by `theme.ts`) → `handle.setTheme(
//     deskTheme(name), deskPalette(name))` on every change, and the layer MADE in the owner's state,
//     so the first frame is painted in it (no flash);
//   the plates (a lazy module — no `fetch`, ruling 8) and the rulers' glyph atlas, once the mat is here;
//   the status: `failed` → the unavailable card (Reload = a desk remount, a new layer on this engine);
//     `degraded` → the status line's banner with its Reload, the desk drawing on beneath it;
//   THE RELAUNCH HEAL (DK-5, desk-gpu.ts) by its RULE (DK-9): a mount of the heal's chain — the
//     boot's first and each retry it made — `failed` with no device yet is mounted again: a missing
//     adapter up to three times over ~2 s, a refused device once; then the card. A Reload the person
//     asked for is outside the chain and never retried;
//   DESK_READY (ready AND the first frame presented, after CANVAS_READY) and `window.__vfDesk`;
//   THE WORDS (DK-11, desk-object-words.ts) — the chrome's words for an object of a type on this mount, read
//     against the kinds the layer was MOUNTED without — and the status line's notices (desk-notices.ts): each
//     type on the board the desk draws as missing said once, at the first frame and whenever the faults move.
// And as the desk's child, PEERS ON THE MAT (DK-16, desk/peers/): the room's other people drawn by VibeField — the layer
// mounted with ICE's remote cursors off — while the desk draws; and before them AT WORK ON THE MAT (item 550,
// 2026-11-18, desk/at-work/): who is at work on the board's objects, VibeField's own layer under the peers.
// THE KINDS (DK-9, plugin-host/window-kinds.ts; ICE I25 — the kind set is fixed for a layer's life): the
// layer is mounted with the catalog's kinds LESS those of a plugin that is off (the structural `catalog`
// a host hands its layer, read at the mount alone), so a disabled plugin's objects wear ICE's missing
// face; and when the window's kinds change, the desk REMOUNTS (a new mount, a new layer on this engine).
// The old composition — the R3F ground and its portal, the GL bridge and router, the GL lanes, the
// cursor halo — left with ICE 0.14.0; DK-2's stub of the ground folded in here: the catalog's
// specimen (`design-system/DeskPreview.tsx`) mounts the same layer (`fieldDeskLayer`) on an engine
// of its own, and nothing else distinguished the two.

export interface CanvasStageProps {
  ce: CanvasEngine;
  /** The document generation this stage was keyed on (DESK_READY and the door say it). */
  generation: number;
  /** A board refused at open (ruling 7 — from before the desk): the card, and no desk at all. */
  refused?: DeskUnavailableWords | null;
  /** DK-9 — the window's kinds: the types the desk is mounted without, and when they change. */
  kinds?: WindowKinds;
  /** PT-2 — the window's plugin registry: the live pages' gate reads an object's plugin and its grants (none: no LIVE lent). */
  registry?: PluginRegistry<WidgetType>;
  /** PT-5b — the document this stage shows: a page's last still is kept under it, on this device (none: no stills). */
  docId?: string;
  /** A sheet or a popup is open over the desk: its wind rests (DESIGN.md §6 M5, 2026-12-16). */
  underSheet?: boolean;
}

const NO_KINDS_CHANGE = (): (() => void) => () => undefined;
const KINDS_UNCHANGED = (): number => 0;

export function CanvasStage({
  ce,
  generation,
  refused = null,
  kinds,
  registry,
  docId,
  underSheet = false,
}: CanvasStageProps): ReactElement {
  // (a stage is one document's — keyed by its generation: a ref, so the mount's service is not made again by it)
  const docIdRef = useRef(docId);
  docIdRef.current = docId;
  const theme = useAppTheme().resolved;
  const themeRef = useRef(theme);
  /** The theme the mounted layer wears — made in it, or last re-dressed to it. */
  const wornRef = useRef(theme);
  // the desk's keymap hears the whole window while a stage stands: ⏎ on a button the keyboard stands on is the button's
  useEffect(() => cedeEnterToButtons(), []);
  // Item 583 — the light the desk wears: the person's rows (a row of Settings → Canvas in hand included), `null`
  // until they have been read once. A ref for the mount and the feed, so a change of light never remounts the desk.
  const light = useDeskLight();
  const lightRef = useRef(light);
  lightRef.current = light;
  const feedRef = useRef<DeskFeed | null>(null);
  // A ref for the mount and the feed, as the light's is: a sheet opening never remounts the desk.
  const underSheetRef = useRef(underSheet);
  underSheetRef.current = underSheet;
  const handleRef = useRef<DeskLayerHandle | null>(null);
  /** The types the mounted layer was made WITHOUT (DK-9's off set, as read at its mount — DK-11's words). */
  const mountedOffRef = useRef<ReadonlySet<string>>(new Set());
  /** The titles the window staged its plugins' objects with, read at the mount (MK-4d, N23: the bar's words). */
  const mountedStagedRef = useRef<Readonly<Record<string, string>>>({});
  const deskRef = useRef<MountedDesk | null>(null);
  /** The mounted layer's own device once it arrived (DK-16 — the smokes' GPU faults reach it through the door). */
  const deviceRef = useRef<GPUDevice | null>(null);
  // The desk's own generation within the engine's: Reload remounts the layer (a new factory —
  // `<Desk>` disposes the mount and makes the next), the engine and its document untouched.
  const [mount, setMount] = useState(0);
  const [status, setStatus] = useState<DeskLayerStatus>({ state: "pending" });
  const remount = useCallback(() => setMount((n) => n + 1), []);
  // DK-9: the window's kinds changed (a plugin turned off or on) — a new mount, mounted with them
  const kindsStore = useMemo(
    () =>
      kinds === undefined
        ? { subscribe: NO_KINDS_CHANGE, version: KINDS_UNCHANGED }
        : {
            subscribe: (fn: () => void) => kinds.subscribe(fn),
            version: () => kinds.version(),
          },
    [kinds],
  );
  const kindsVersion = useSyncExternalStore(
    kindsStore.subscribe,
    kindsStore.version,
    kindsStore.version,
  );
  const kindsSeen = useRef(kindsVersion);
  useEffect(() => {
    if (kindsSeen.current === kindsVersion) return;
    kindsSeen.current = kindsVersion;
    remount();
  }, [kindsVersion, remount]);
  // The relaunch heal, per stage — per engine generation: the mounts of its chain (the boot's first,
  // and each retry it made) and the retries each kind has spent (desk-gpu.ts `HEAL_DELAYS_MS`).
  const [retrying, setRetrying] = useState(false);
  const healRef = useRef<{ chain: Set<number>; tries: Record<HealKind, number> }>({
    chain: new Set([0]),
    tries: { "no-adapter": 0, refused: 0 },
  });

  // A new factory per engine and per remount: `<Desk>` re-boots on a new identity, never on a render.
  const { layer, live, devices, madePanes } = useMemo<{
    layer: LayerFactory;
    live: DeskLiveSources | undefined;
    devices: DeskSimulatorDevices | undefined;
    madePanes: MadePaneLeaving;
  }>(() => {
    const dressed = themeRef.current;
    const search = typeof location === "undefined" ? "" : location.search;
    const query = new URLSearchParams(search);
    const benchmark = query.get("simulatorBenchmark") === "1";
    const previewBatch = query.get("simulatorPreviewBatch");
    const gpu = deskGpu(mount, search);
    // PT-2 — THE DESK'S LIVE PAGES, one service per mount: its writers on THIS mount's device (`onDevice`), its pages in the
    // window's LSF pool (whose grace keeps a page attached across a remount), its gate the window's registry — by the object
    const eyes = createLiveEyes(ce);
    // EY-1 (1f, 2026-11-19): the one path a run's pane leaves the desk by (made-panes.ts); item 550b (2026-11-24): at
    // its run's end, on its at-work leaving
    const madePanes = madePaneLeaving(ce);
    const live =
      registry === undefined
        ? undefined
        : createDeskLiveSources({
            pool: () => {
              try {
                return getSurfacePool(getHost());
              } catch {
                return null; // no host wired (a harness): no live surfaces, said by each face
              }
            },
            mintClient: currentWindowClient,
            // WO-2 (2026-11-27): and by where the object lives — the mounted desk's homes, read at each ask
            gate: createLiveGate({ engine: ce, registry, homes: () => homesFor(ce) }),
            device: () => deviceRef.current ?? undefined,
            writer: createLiveTexture,
            ...(previewBatch !== "0"
              ? {
                  // Two moving phones can share a redraw. The diagnostic override also compares a lone phone and browser.
                  minimumMovingSimulators: previewBatch === "1" ? 1 : 2,
                  batchPreviews: () =>
                    !benchmark ||
                    (globalThis as { __vfImmediatePreviews?: boolean }).__vfImmediatePreviews !==
                      true,
                }
              : {}),
            ...(benchmark
              ? {
                  onArrived(key: string) {
                    const face = timingFace(key);
                    if (face) face.arrived = performance.now();
                  },
                  onPresented(key: string, frame: LiveSurfaceFrameMetadataV1) {
                    const face = timingFace(key);
                    if (!face || face.frames.length >= 2048) return;
                    face.frames.push({
                      source: frame.producerTimestamp
                        ? Number(frame.producerTimestamp.timestampUs) / 1000
                        : null,
                      host: Number(frame.hostReceivedAtUs) / 1000,
                      arrived: face.arrived,
                      presented: performance.now(),
                    });
                  },
                }
              : {}),
            // PT-5b — the last still (kept on this device's shelf under the document and the object; the host's two hands
            // on a page's pixels) and the cap's eyes (how near the view's centre a pane lies; whether its object stands)
            docId: () => docIdRef.current,
            stills: pageStills(),
            takeStill: createStillTaker(),
            decodeStill: createStillDecoder(),
            far: eyes.far,
            exists: eyes.exists,
            graceMs: surfaceGraceMs,
            // EY-1 (1f): a run's pane mints into its run's own session, and leaves the desk by the one path
            runOf: eyes.runOf,
            // BP-S4 (2026-11-28): a person's pane opens in its own browser profile, kept on this Mac and read against
            // this Mac's list; a list that moves (or a pane's kept profile) is read again
            profileOf: (key) => paneProfileOf(ce, key, windowProfiles().state()),
            onProfiles: (fn) => {
              const offList = windowProfiles().subscribe(fn);
              const offHomes = subscribeHomes(fn);
              return () => {
                offList();
                offHomes();
              };
            },
            leave: (key, why) =>
              madePanes.leave(key, why === "never-reached" ? "never-reached" : "run-ended"),
          });
    // PT-S2 (R11) — THIS MAC'S SIMULATOR DEVICES, as a phone's attach reads them: read on the window's product connection
    // while a phone stands on the board (an object whose plugin holds the Simulator's scopes — the same registry's grants)
    const devices =
      registry === undefined
        ? undefined
        : createSimulatorDevices({
            mintClient: currentWindowClient,
            setup: peekHost()?.simulatorSetup,
            wanted: simulatorObjectsStand({ engine: ce, registry }),
          });
    const homes = deskHomesService(ce);
    const profiles = browserProfilesDoor({
      engine: ce,
      list: () => windowProfiles().state(),
      onList: (fn) => windowProfiles().subscribe(fn),
      onHomes: subscribeHomes,
      livesHere: homes.livesHere,
      runOf: eyes.runOf,
      keep: (key, patch) => homes.setHomeProps(key, patch),
      main: peekHost()?.browserProfiles,
      // BP mend 4 (2026-11-29; H4): the page a switch leaves stays until fieldd keeps it
      ...(live === undefined ? {} : { holdLeft: (key: string) => live.holdLeft(key) }),
      openList: (key, at) => {
        const camera = ce.world.getResource(Camera);
        const view = handleRef.current?.selection?.anchor().view ?? {
          width: window.innerWidth,
          height: window.innerHeight,
        };
        if (camera === undefined) return false;
        return profileMenu().open({
          key,
          badge: badgeOnScreen(at, camera),
          view: { width: view.width, height: view.height },
          door: profiles,
          // BP mend 3 (2026-11-28): it closes once the camera or the pane moves, as a choice's list does
          follow: badgeListFollow(ce, () => handleRef.current?.selection, key),
        });
      },
      // BP mend 2 (2026-11-28) — Browser settings…: the page of the plugin whose kind the pane is, by the window's
      // registry (no plugin's id spelled here), opened through the frame's door into Plugins… (`openPlugins`)
      ...(registry === undefined
        ? {}
        : { ownerOf: (type) => registry.ownerOf(type), openPage: openPluginPage }),
    });
    const factory = fieldDeskLayer({
      engine: ce,
      theme: dressed,
      mount,
      ...(lightRef.current === null ? {} : { light: lightRef.current }),
      gpuLedger: import.meta.env.DEV,
      ...(gpu === undefined ? {} : { gpu }),
      onDevice: (device) => {
        deviceRef.current = device;
      },
      ...(live === undefined ? {} : { live }),
      ...(devices === undefined ? {} : { devices }),
      // track OM, OM-2 (2026-11-25) — THE DESK'S HOLD over this engine's ops: a kind's act picks one of the selected up
      // (the simulator's Simulator settings… its phone, its sheet opening on the glass); WO-4: never one that lives on
      // another desktop
      deskHold: deskHold(ce, { livesHere: livesHereOf(ce, homes) }),
      // WO-4 (2026-11-27) — WHERE THE DESK'S OBJECTS LIVE, lent to kinds (the mounted desk's homes, the window's roster)
      deskHomes: homes,
      // BP-S4 (2026-11-28) — THE BADGE EACH BROWSER PANE WEARS: its profile's name and light, read where it lives
      badges: paneBadgesOf({
        engine: ce,
        list: () => windowProfiles().state(),
        onList: (fn) => windowProfiles().subscribe(fn),
        onHomes: subscribeHomes,
        livesHere: homes.livesHere,
        runOf: eyes.runOf,
      }),
      // BP-S5b (2026-11-28) — THE SWITCH: this Mac's profiles, a pane's own, the person's choice kept on its Mac (the
      // home store, never the board: no undo step), and the badge's list, the window's own menu grown from the badge
      profiles,
    });
    // the kinds of what is ON (DK-9): a plugin that is off has its types left out of the catalog the
    // layer is mounted with — read once, at the mount, as ICE reads it
    const off = kinds?.off() ?? new Set<string>();
    // and the titles its plugins were staged with, kept after a record leaves the registry (MK-4d, N23)
    const staged = stagedTitles(kinds?.current().staged ?? []);
    const layer: LayerFactory = (ctx) => {
      deviceRef.current = null; // the new layer's own device arrives with its boot
      const handle =
        off.size === 0
          ? factory(ctx)
          : factory({
              ...ctx,
              catalog: {
                widgetTypes: () => ctx.catalog.widgetTypes().filter((type) => !off.has(type.type)),
              },
            });
      handleRef.current = handle;
      mountedOffRef.current = off;
      mountedStagedRef.current = staged;
      wornRef.current = dressed;
      return handle;
    };
    return { layer, live, devices, madePanes };
  }, [ce, mount, kinds, registry]);
  // the mount's faces closed with it (its kinds close theirs on their own dispose — this is the service's word); and, PT-5a
  // (ruling 5), the desk's PARK told to it as the frame gate announces it (ICE I41): a parked desk's kinds are not ticked
  // and cannot ask, so the service pauses their pages and gives each its last ask back at the unpark
  // item 550b (2026-11-24): a run's pane still waiting on its at-work leaving is not taken off by a mount that went
  useEffect(() => () => madePanes.dispose(), [madePanes]);
  useEffect(() => {
    if (live === undefined) return;
    const frame = ce.engine.frame;
    if (frame.isParked()) live.park(true);
    const off = frame.onParked((parked) => live.park(parked));
    return () => {
      off();
      live.dispose();
    };
  }, [live, ce]);
  // PT-S2 — the devices' looks run with the mount (a discarded memo's twin never starts one)
  useEffect(() => devices?.watch(), [devices]);

  // THE LIGHT BRIDGE (item 583): every change of the person's light re-dresses the live desk through its feed — the
  // mat's gobo and the wind as config, the plate when the plant changed. Nothing is remounted.
  useEffect(() => {
    if (light !== null) feedRef.current?.setLight(light);
  }, [light]);

  // THE WIND UNDER A SHEET (2026-12-16; DESIGN.md §6 M5): a desk behind an open sheet eases to still, so it draws
  // nothing there until something on it changes.
  useEffect(() => {
    feedRef.current?.setUnderSheet(underSheet);
  }, [underSheet]);

  // THE THEME BRIDGE (ruling 2; r4 §4): every change of the owner's answer re-dresses the live desk
  // — and only a change: the layer was MADE in the theme it wears (`wornRef`).
  useEffect(() => {
    themeRef.current = theme;
    const handle = handleRef.current;
    if (handle === null || wornRef.current === theme) return;
    const look = deskLook(theme);
    handle.setTheme(look.theme, look.palette);
    wornRef.current = theme;
    if (deskRef.current !== null) deskRef.current.theme = theme;
  }, [theme]);

  const onReady = useCallback(() => {
    const handle = handleRef.current;
    if (handle === null) return;
    const log = getRendererLogger().child({ component: "canvas.desk" });
    let ended = false;
    let readySaid = false;
    let frame: number | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    // the chrome's words for a type ON THIS MOUNT: against the kinds the layer was made without (I25 — a plugin
    // turned on again draws only at the next mount: "reload to draw it"), the registry and the desk's faults now
    const mountedOff = mountedOffRef.current;
    const staged = mountedStagedRef.current;
    const words = (type: string) =>
      objectWords(type, {
        snapshot: getPluginRegistrySnapshot(),
        off: mountedOff,
        faults: (handle.status().faults ?? []).map((fault) => fault.kind),
        kinded: objectKindOf(ce.catalog.widget(type)) !== undefined,
        staged,
      });
    const desk: MountedDesk = {
      engine: ce,
      handle,
      generation,
      mount,
      theme: themeRef.current,
      words,
      off: mountedOff,
      device: () => deviceRef.current,
      ...(live === undefined ? {} : { live }),
      // PT-S3 (D5) — the devices the mount's phones attach by, read on the door
      ...(devices === undefined ? {} : { devices }),
      ...(docIdRef.current === undefined ? {} : { docId: docIdRef.current }),
    };
    deskRef.current = desk;
    const unpublish = publishDesk(desk);
    // the light, its plant's plate and the rulers' atlas, the moment the mat is here
    const feed = feedDesk(handle, ce, lightRef.current, { underSheet: underSheetRef.current });
    feedRef.current = feed;
    const undoDoor = installDeskDoor(desk, feed.platesSet);
    const haptics = peekHost()?.haptics;
    const undoZoomFeedback =
      haptics === undefined ? () => {} : bindDeskZoomFeedback(ce, () => haptics.zoomTick());
    // the status line says each type the desk draws as missing — once (desk-notices.ts)
    const announce = (): void => {
      announceMissing(Object.keys(deskCensus(ce)), words);
    };
    let faultsSeen = (handle.status().faults ?? []).length;

    // DESK_READY: the status `ready` AND the first frame presented (its GPU work done).
    const awaitFirstFrame = (): void => {
      if (ended || readySaid) return;
      const perf = handle.perf();
      if (perf.frames >= 1 && perf.boot.presented !== undefined) {
        readySaid = true;
        emitDeskReadyMarker({ generation, mount, boot: perf.boot, frames: perf.frames });
        announce();
        return;
      }
      frame = requestAnimationFrame(awaitFirstFrame);
    };

    const heard = (next: DeskLayerStatus): void => {
      if (ended) return;
      // THE RELAUNCH HEAL: a mount of the heal's chain whose device never arrived (a late GPU process
      // answers an adapter request with null; an adapter lost mid-request refuses its device) — no
      // card yet, no DESK_UNAVAILABLE: a new mount after the kind's next wait, while its budget lasts.
      const kind = healKind(next, handle.perf().boot);
      const heal = healRef.current;
      const afterMs =
        kind !== null && heal.chain.has(mount) ? healDelay(kind, heal.tries[kind]) : undefined;
      if (kind !== null && afterMs !== undefined) {
        heal.tries[kind] += 1;
        heal.chain.add(mount + 1);
        const failed = unavailableWords(next);
        const attempt = heal.tries[kind];
        const of = HEAL_DELAYS_MS[kind].length;
        setRetrying(true);
        log.warn("renderer.desk.retrying", "The desk found no device at boot; retrying", {
          kind,
          message: failed?.detail ?? "",
          generation,
          mount,
          attempt,
          of,
          afterMs,
        });
        emitDeskRetryMarker({
          generation,
          mount,
          kind,
          ...(failed?.detail === undefined ? {} : { message: failed.detail }),
          attempt,
          of,
          afterMs,
        });
        retryTimer = setTimeout(() => {
          retryTimer = null;
          setStatus({ state: "pending" });
          setRetrying(false);
          remount();
        }, afterMs);
        return;
      }
      setStatus(next);
      if (next.state === "ready") awaitFirstFrame();
      // a kind gone missing after the first frame (quarantined at three strikes — ICE I24): said once
      const faults = (next.faults ?? []).length;
      if (faults !== faultsSeen) {
        faultsSeen = faults;
        if (readySaid) announce();
      }
      const notice = degradedNotice(next);
      if (notice === null) withdrawStatus("desk-degraded");
      else sayStatus({ id: "desk-degraded", ...notice, act: { label: "Reload", run: remount } });
      const words = unavailableWords(next);
      if (words !== null) {
        log.warn("renderer.desk.unavailable", "The desk cannot draw", {
          kind: words.kind,
          message: words.detail ?? "",
          generation,
          mount,
        });
        emitDeskUnavailableMarker({
          kind: words.kind,
          title: words.title,
          reload: words.reload,
          ...(words.detail === undefined ? {} : { message: words.detail }),
        });
      }
    };
    const offStatus = handle.onStatus(heard);
    heard(handle.status());

    return () => {
      ended = true;
      if (frame !== null) cancelAnimationFrame(frame);
      if (retryTimer !== null) clearTimeout(retryTimer);
      offStatus();
      feed.dispose();
      if (feedRef.current === feed) feedRef.current = null;
      withdrawStatus("desk-degraded");
      undoDoor();
      undoZoomFeedback();
      unpublish();
      if (deskRef.current === desk) deskRef.current = null;
      if (handleRef.current === handle) handleRef.current = null;
    };
  }, [ce, generation, mount, remount, live, devices]);

  if (refused !== null) {
    return (
      <div className="field-canvas" data-desk="refused">
        <DeskUnavailableView words={refused} />
      </div>
    );
  }
  const words = retrying ? null : unavailableWords(status);
  const drawing = !retrying && (status.state === "ready" || status.state === "degraded");
  return (
    <div className="field-canvas" data-desk={retrying ? "retrying" : status.state}>
      <Desk engine={ce} layer={layer} onReady={onReady} keymapOverrides={DESK_KEYMAP}>
        <AtWorkOnTheMat drawing={drawing} docId={docId} />
        <PeersOnTheMat drawing={drawing} />
      </Desk>
      {words === null ? null : <DeskUnavailableView words={words} onReload={remount} />}
    </div>
  );
}
