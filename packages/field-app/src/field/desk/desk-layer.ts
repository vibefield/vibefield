import { type CanvasEngine, type Entity, heldEntity, selectedEntities } from "@vibecook/ice";
import {
  DEFAULT_MAT_CONFIG,
  type DeskLayerFactory,
  deskLayer,
  GRID,
  type GridConfig,
  type ThemeName,
} from "@vibecook/ice/desk";
import { type Lent, LIVE, type LiveSources, service } from "@vibecook/ice/desk/kit";
import { deskPalette, deskTheme } from "@vibecook/ice/desk/objects";
import { type DeskLightValues, deskLightValues } from "@vibefield/contracts";
import {
  BROWSER_NAVIGATION,
  BROWSER_PROFILES,
  type BrowserNavigation,
  type BrowserProfiles,
  DESK_HOLD as DESK_HOLD_KEY,
  DESK_HOMES,
  type DeskHold,
  PANE_BADGES,
  type PaneBadges,
  SIMULATOR_DEVICES,
  type SimulatorDevices,
} from "@vibefield/plugin-sdk/desk";
import { HOST_SCOPE, RESERVED_HOMES, scopeHandle } from "../../plugin-host/kind-homes";
import { deskHand, deskText } from "./desk-assets";
import { deskLightLook, deskNightTheme } from "./desk-light";
import { deskPictures } from "./desk-pictures";
import { takePress } from "./desk-press";
import { typeOfEntity } from "./homes/home-cell";
import type { HostHomes } from "./homes/home-service";
import { PEERS } from "./peers/peers-model";

// THE DESK'S LAYER, as VibeField mounts it (DK-3; ICE `docs/api-reference.md` "@ice/desk", the worked
// example `apps/desk/src/App.tsx`): one factory per mount — `<Desk>` re-boots on a new identity, so
// the Canvas stage memoizes it per committed engine generation and per desk remount (the orchestrator's
// ruling 1: the device is the layer's; nothing is shared across generations).

/**
 * THE GRID (DESIGN.md §2.1 as DK-0d wrote it, §10): the engine's own fade-in law and mat, with the
 * rulers PRINTED at a margin of 0 — no unprinted mat between the window's edge and the rulers' frame:
 * the frame stands on the window's four edges, and the head's controls stand over the bands
 * (2026-10-29; the margin was 60, which kept the top ruler below the head's strip and the left
 * one clear of the notch, which left with HN-1, and left a gap of bare mat around the frame).
 */
/**
 * THE HAND'S RESERVES (DESIGN.md §8 "Tools in hand"; ICE I20 — `deskLayer({ hold })`): the held object's reading fit
 * keeps 116 under the view's top — the tools in hand stand at y 64, 40 tall, their foot at 104, and 12 more — and 100
 * above its foot — the line's 88 and 12; the bar travels into the hand in 560 ms on the island curve, the anchor
 * carrying it (`HeldAnchor.travelMs`). ICE's own 56 / 72 / 340 are its demo's.
 */
export const DESK_HOLD = { top: 116, band: 100, travelMs: 560 } as const;

/**
 * The pegboard (DESIGN.md §8 "The pegboard"; ICE I64, I66): the teak board (BD-D10), its header a plank laid over it
 * that what scrolls up slides under, its seam showing only once the board has scrolled (BD-D11), its holes round and
 * drilled blind (BD-D2 (a)), edge to edge (BD-D3 (a)), its names carved into it and filled (BD-D4 (d)) in the
 * product's sans (`deskTray`). No foot inset (BD-D12, 2026-12-16): nothing is laid over the board's content at its
 * bottom edge, which runs bare to the view's foot, and the controls float above it.
 */
export const DESK_TRAY = { board: "teak", bleed: true, plank: true } as const;

/** The board's options as the mount hands them: `DESK_TRAY`, and the names' face — the product's sans token, read off
 * the root, never a literal here; with none (a test's DOM) ICE cuts them in its own sans. */
export function deskTray(): typeof DESK_TRAY & { readonly nameFont?: string } {
  const sans = getComputedStyle(document.documentElement).getPropertyValue("--vf-font-sans").trim();
  return sans === "" ? DESK_TRAY : { ...DESK_TRAY, nameFont: sans };
}

/**
 * THE WIND'S WINDOW (DESIGN.md §6 M5; Q4, James 2026-10-28, the housekeeping page): how long after the last touch the mat's wind
 * blows before its 2 s ease (ICE's `ambientIdleMs`, 20 000 by default). The explorer's owed still waits for the desk's rest
 * (`desk-stills.ts`), so a thumbnail follows an edit by this and the ease. It is the time the desk already takes a pointer to have
 * stopped (`PEERS.idleMs`, §8 "Peers on the mat"): the desk rests ≈ 10 s after the last touch, where ICE's default read
 * 22,026–22,116 ms on smoke:canvas's REST row (79 rows at the 20 s budget, in 76 saved logs). Corrected 2026-11-17: this said
 * 22,033–22,085 ms: real readings, but a narrower range than the logs hold.
 */
export const DESK_WIND_IDLE_MS = PEERS.idleMs;

export const DESK_GRID: GridConfig = {
  fadeIn: GRID.fadeIn,
  mat: {
    ...DEFAULT_MAT_CONFIG,
    // The light of a desk nobody dressed (item 583; `desk-light.ts`): soft light with every row at its rest. The
    // room's light stays over the viewport while the desk moves underneath it.
    gobo: deskLightLook(deskLightValues(undefined)).gobo,
    ruler: { ...DEFAULT_MAT_CONFIG.ruler, on: true, margin: 0 },
  },
};

/** The grid of a desk under a person's light (item 583; DESIGN.md §8 "Settings → Canvas"): `DESK_GRID` with the
 * gobo their rows ask for. */
export function deskGrid(light: DeskLightValues): GridConfig {
  return { ...DESK_GRID, mat: { ...DESK_GRID.mat, gobo: deskLightLook(light).gobo } };
}

/** The desk dressed for one of the app's two themes: ICE's shipped theme and palette (D7), the
 * palette carrying VibeField's own tokens (`--vf-canvas-bg`, `--vf-select`, the note's paper). Since item 583 the
 * dark theme's mat is under the gentler night (DESIGN.md §2.1; `deskNightTheme`). */
export function deskLook(name: ThemeName): {
  readonly theme: ReturnType<typeof deskTheme>;
  readonly palette: ReturnType<typeof deskPalette>;
} {
  return { theme: deskNightTheme(deskTheme(name)), palette: deskPalette(name) };
}

export interface FieldDeskLayerOptions {
  readonly engine: CanvasEngine;
  /** The theme the first frame is painted in — the owner's at the mount (no flash). */
  readonly theme: ThemeName;
  /** The desk's remount within its engine generation (Reload): the layer's name in the roster says it. */
  readonly mount?: number;
  /** Item 583 — the light the first frame is drawn under: the person's rows when they are known at the mount; absent,
   * every row at its rest. The mounted desk follows them after that through its feed (`desk-feed.ts`). */
  readonly light?: DeskLightValues;
  /** The device's live GPU memory by label from the boot on (dev builds — Settings → Advanced). */
  readonly gpuLedger?: boolean;
  /** Where the layer acquires its device — `navigator.gpu` unless given (desk-gpu.ts's forced
   * first failure, the relaunch heal's smoke door). */
  readonly gpu?: GPU;
  /** Told the layer's OWN device once it arrives (ICE's `onDevice`) — the smokes' GPU faults reach it (DK-16), and the live
   * service's writers are made on it (PT-2). */
  readonly onDevice?: (device: GPUDevice) => void;
  /** PT-2 — the desk's live pages (`surfaces/live/desk-live.ts`), lent under ICE's `LIVE`: a portal kind's face opens on it.
   * PT-3 — their `navigation`, lent beside it under `BROWSER_NAVIGATION`: a page navigated by its face's key. */
  readonly live?: LiveSources & { readonly navigation?: BrowserNavigation };
  /** PT-S2 (R11) — this Mac's Simulator devices as a phone's attach reads them (`surfaces/live/simulator-devices.ts`), lent
   * beside them under `SIMULATOR_DEVICES`: the device a phone binds to, answered from the host's last read. */
  readonly devices?: SimulatorDevices;
  /** Track OM, OM-2 (2026-11-25) — the desk's hold (`deskHold` below), lent beside them under the SDK's `DESK_HOLD`: a
   * kind's act picks one of the selected up (the simulator's Simulator settings… its phone, to open its sheet there). */
  readonly deskHold?: DeskHold;
  /** WO-4 (2026-11-27) — where the desk's objects live (`homes/home-service.ts`), lent beside them under the SDK's
   * `DESK_HOMES`: a kind that lives where it is made asks whether this desktop runs an object, where it lives when not,
   * and reads and writes the props it keeps on its own desktop. WO mend B (2026-11-28): lent to each kind as its own view
   * (`deskScopeLent`, as WO mend B2 named it), never desk-wide. */
  readonly deskHomes?: HostHomes;
  /** BP-S4 (2026-11-28) — the badge each browser pane wears (`profiles/pane-profile.ts` `paneBadgesOf`), lent under the
   * SDK's `PANE_BADGES`: its browser profile's name and light, none for Default, a run's pane or one living elsewhere. */
  readonly badges?: PaneBadges;
  /** BP-S5b (2026-11-28) — this Mac's browser profiles and the person's switch (`profiles/profiles-door.ts`), lent under
   * the SDK's `BROWSER_PROFILES`: the badge's list and the bar's Browser profile cell take a pane's profile through it,
   * kept on its Mac (never the board, never an undo step). */
  readonly profiles?: BrowserProfiles;
}

/**
 * THE DESK'S HOLD (track OM, OM-2, 2026-11-25; the SDK's `DESK_HOLD`), over the engine's ops: a kind's act picks one of the
 * selected objects up — ICE's own pick-up (`ops.open`), the one a double-click makes — and the selection becomes it alone.
 * Refused, nothing changed: an object that is not among the selected, and what core refuses itself (its type does not open,
 * or another object is in hand — `open` throws before it writes, as the bar's Open is refused, bar-acts.ts).
 * WO-4 (2026-11-27): and an object that does not live on this desktop (`livesHere`, the mounted desk's homes: DESIGN.md
 * §8, "A double-click does not pick it up"), before core is asked.
 * WO-5 (2026-11-27): and its put-down, core's own (`ops.putDown`), of the object in hand alone: a kind puts down an object of
 * its own that this desktop does not run, which ICE's double-tap and ⏎ picked up all the same (their check is per type:
 * petition WO-4). Nothing else is put down, and nothing is asked of the selection.
 */
export function deskHold(
  engine: CanvasEngine,
  opts: { readonly livesHere?: (entity: Entity) => boolean } = {},
): DeskHold {
  return {
    pickUp(entity) {
      if (!selectedEntities(engine.world).includes(entity)) return false;
      if (opts.livesHere?.(entity) === false) return false;
      try {
        engine.ops.open(entity);
      } catch {
        return false;
      }
      // `open` selected it alone as it took it up; said again for an object already in hand, which `open` leaves as it is
      engine.ops.setSelection([entity]);
      return true;
    },
    putDown(entity) {
      if (heldEntity(engine.world) !== entity) return false;
      engine.ops.putDown();
      return true;
    },
  };
}

/**
 * The layer the field mounts: the engine catalog's object types (the layer reads them — `objects`
 * adds none), the shipped hand (`text`) and its baked faces, the pen (`hand`, IK), the document a note's typing commits into (`docs` — the
 * facade's, the one VibeField opens, autosaves and attaches presence to), the renderer-local byte
 * store (`blobs`, DK-D21), the grid, the hand's reserves (`hold`, DK-12 — the tools in hand under the head), the
 * pegboard's bottom fade (`tray`, DK-13), the wind's window (`ambientIdleMs`, Q4), and the desk's LIVE pages when the stage lends them (PT-2:
 * `services` — a portal kind's face; PT-S2, this Mac's Simulator devices beside them — a phone's attach; OM-2, the desk's hold
 * — a kind's act picking an object up; the kv service rides later). The room's other people are VibeField's to draw (DK-16, DESIGN.md §8
 * "Peers on the mat"; ICE I26): `cursors: false`, so the host mounts no remote cursors of ICE's and nobody is drawn twice —
 * the desk's children draw each peer by face (`peers/PeersOnTheMat.tsx`), and their observers arm the world.
 */
/** WO mend B (2026-11-28; B5) — what the desk lends of where its objects live: no `DESK_HOMES` that every
 * kind would share, but the host's handle (plugin-host/kind-homes.ts), through which each kind the host built is handed
 * its own view (`HostHomes.forKind`): its own objects' staying props, the names it declares, never a run's custody.
 * WO mend B2 (2026-11-28): the handle scopes every service that names an object to the kind that asks (its type, read
 * off the board open now), and is lent on every desk, homes or none. Beside it, the name `DESK_HOMES` is the desk's: a
 * stub that refuses everything, so no DOM half can lend one and a DOM half that asks it by name is refused. */
export function deskScopeLent(engine: CanvasEngine, homes?: HostHomes): readonly Lent[] {
  const typeOfKey = (key: string): string | undefined => {
    const e = engine.docs.current()?.store.resolve(key as never) as Entity | undefined;
    return e === undefined || !engine.world.isAlive(e) ? undefined : typeOfEntity(engine.world, e);
  };
  return [
    service(
      HOST_SCOPE,
      scopeHandle({
        typeOfKey,
        typeOfEntity: (e) => (engine.world.isAlive(e) ? typeOfEntity(engine.world, e) : undefined),
        ...(homes === undefined ? {} : { homes: (type: string) => homes.forKind(type) }),
        // BP mend 4 (2026-11-29): the person's press on the bar, for what only the person may move (desk-press.ts)
        pressed: (key: string) => takePress(engine, key),
      }),
    ),
    service(DESK_HOMES, RESERVED_HOMES),
  ];
}

export function fieldDeskLayer(opts: FieldDeskLayerOptions): DeskLayerFactory {
  const light = opts.light ?? deskLightValues(undefined);
  const services = [
    ...(opts.live === undefined ? [] : [service(LIVE, opts.live)]),
    ...(opts.live?.navigation === undefined
      ? []
      : [service(BROWSER_NAVIGATION, opts.live.navigation)]),
    ...(opts.devices === undefined ? [] : [service(SIMULATOR_DEVICES, opts.devices)]),
    ...(opts.deskHold === undefined ? [] : [service(DESK_HOLD_KEY, opts.deskHold)]),
    ...(opts.badges === undefined ? [] : [service(PANE_BADGES, opts.badges)]),
    ...(opts.profiles === undefined ? [] : [service(BROWSER_PROFILES, opts.profiles)]),
    // WO mend B2: the host's own two, last on every desk (BP mend 4, 2026-11-29: after the badges and the profiles too)
    ...deskScopeLent(opts.engine, opts.deskHomes),
  ];
  return deskLayer({
    ...deskLook(opts.theme),
    objects: [],
    name: `vibefield/desk#${opts.mount ?? 0}`,
    text: deskText(),
    // IK (2026-11-25; ICE I59): the same faces baked — lent to every kind as `HAND_FACES`, so a note writes with the pen
    hand: deskHand(),
    docs: opts.engine.docs,
    blobs: deskPictures(),
    grid: deskGrid(light),
    hold: DESK_HOLD,
    tray: deskTray(),
    ambientIdleMs: DESK_WIND_IDLE_MS,
    // Wind at Still (item 583): the desk's ambient never blows. Any other wind keeps ICE's `idle` policy unasked.
    ...(deskLightLook(light).ambient === "still" ? { ambient: "still" as const } : {}),
    cursors: false,
    ...(opts.gpuLedger === true ? { gpuLedger: true } : {}),
    ...(opts.gpu === undefined ? {} : { gpu: opts.gpu }),
    ...(opts.onDevice === undefined ? {} : { onDevice: opts.onDevice }),
    services,
  });
}
