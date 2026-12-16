// THE BROWSER PANE as a kind (PT-1 — PORTALS' first, written exactly as a third party writes one: through
// `@vibefield/plugin-sdk/desk` alone, ICE design-016 K-L1/K-L2): its RENDER half (`browserPaneProgram` — its own pass
// and WGSL, made on the root's mat, spawned into every other slot) and its WORLD half — `resolve` the slab where it lies
// (cut to its size at its device's density, lifted by the desk's flux, seen from its own eye) under the desk's one lamp,
// `record` its glass, its page and its head from its props and its look, `hit` its slab as drawn (what is picked is what
// is drawn: the face, the arris — never a part at rest, so a drag anywhere on it moves it), the frame the desk's marks
// go round (the silhouette as its eye sees it), its look from the palette (theme.ts), its rung (the head's raster band),
// its desk state (the heads, the deferred pages' wake — local.ts) and its OPENING: picked up into the hand, read at the
// reading size — ICE's pick-up (design-015 §8), never a camera lean-in (PT-1 ruling 2).
//
// PT-3 — IN USE: in hand its page and its head's controls are NAMED PARTS (`heldPartAt` — at rest every point stays the pane),
// the wheel over it is the page's (`open.wheel: "kind"`), the cursor over its page is the page's own (`open.cursor`), Esc stays
// the desk's (one press puts it down), and the held bar's tools WORK — back, forward, reload (stop while it loads), the address
// (its DOM half's editor over the capsule — hand.ts), the device (PT-1's switch).

import {
  type HeldToolApi,
  type HeldToolDef,
  type HeldToolStateContext,
  type KindProgram,
  type LiveFace,
  type LiveInfo,
  type MarkFrame,
  type ObjectContext,
  type ObjectHit,
  type ObjectKind,
  type OpenBinding,
  type RungContext,
  type ShaderText,
  stringProp,
} from "@vibefield/plugin-sdk/desk";
import { displayOf, hasNoAddress, PROMPT } from "./address";
import { PANE_HELD_ACTS } from "./device";
import { deviceForProps, deviceIdentity } from "./devices";
import { handOf } from "./hand";
import { bandDensity, bandFor, headKey, headStateOf, pageStill, rungFor } from "./head";
import { stillBadge, stillSplit } from "./head-still";
import { PANE_ON_ITS_BOARD, type PaneWhere, paneProps } from "./home";
import { BROWSER_PANE_KIND, PANE_SCHEMES, type PaneScheme } from "./ids";
import {
  type BadgePlace,
  BROWSER,
  type BrowserLaw,
  castPane,
  glowReach,
  HELD_CONTROLS,
  type HeldPart,
  heldPartAt,
  openExtent,
  type PaneGeometry,
  type PaneShape,
  paneReach,
  resolvePane,
  shapeOf,
  silhouetteOf,
} from "./law";
import {
  type HeadPlan,
  livePlan,
  type PagePlan,
  type PaneInstance,
  type PaneLookValues,
} from "./layout";
import { paneAddressOf } from "./live";
import { createPaneLocal, type PaneLocal } from "./local";
import { coveredReadout, waitingReadout } from "./notice";
import { PanePass } from "./pass";
import { paneShaders } from "./shaders";
import { pageTexels } from "./start-page";
import { type BrowserPanePalette, lightOf, paneFinish, paneLook } from "./theme";

/** The page's colour scheme: the pane's own, or the desk's (the pages follow the desk into dark — the default). */
export function schemeOf(
  props: Readonly<Record<string, unknown>>,
  theme: "light" | "dark",
): "light" | "dark" {
  const s = stringProp(props, "scheme", "desk");
  const scheme = ((PANE_SCHEMES as readonly string[]).includes(s) ? s : "desk") as PaneScheme;
  return scheme === "desk" ? theme : scheme;
}

/**
 * What the page shows with no live face: for a pane with no address yet, the START PAGE (PK-3, 2026-12-16) — a still the
 * pass draws (start-page.ts) at the pane's viewport's texels, the same in every scheme — or nothing for any other address
 * (the dark film — a web page's before its first frame, and where no host lends `LIVE`; PT-2's live page is the face's
 * texture, `livePlan`).
 */
export function pagePlan(url: string, S: PaneShape): PagePlan | null {
  if (!hasNoAddress(url)) return null;
  const [width, height] = pageTexels(S.viewport);
  return { key: `start|${width}x${height}`, width, height };
}

/** A held control's act from the bar (or its chord, when the keymap has it): the hand on this world runs it on the pane in hand. */
const runControl =
  (control: HeldPart) =>
  (api: HeldToolApi): void =>
    handOf(api.world)?.tool(api.entity, control);

/** A held page's words as a tool's state reads them: off the pane's desk state (ICE I49 — `HeldToolStateContext.local`);
 * none where no desk answers, or the pane shows no live page (a still, the film). */
const pageOf = (c: HeldToolStateContext) => (c.local as PaneLocal | undefined)?.page(c.entity);
const infoOf = (c: HeldToolStateContext): LiveInfo | undefined => pageOf(c)?.info;

/** ↻ while the page loads: Stop — the head's ✕. */
export const STOP_GLYPH = { path: "M7 7 L17 17 M17 7 L7 17" } as const;

/** Navigation stays on the GPU header; hidden tool definitions retain standard browser shortcuts. The tools in hand
 * show the pane's two acts, Device and Mute (device.ts; track OM, OM-1). A loading page offers Stop in place of Reload. */
export const PANE_TOOLS: readonly HeldToolDef[] = [
  {
    id: "back",
    bar: false,
    label: "Back",
    kind: "action",
    keys: ["mod+["],
    hint: "⌘[",
    glyph: { path: "M14.5 5.5 L8 12 L14.5 18.5" },
    run: runControl("back"),
    state: (c) => ({ enabled: infoOf(c)?.back === true }),
  },
  {
    id: "forward",
    bar: false,
    label: "Forward",
    kind: "action",
    keys: ["mod+]"],
    hint: "⌘]",
    glyph: { path: "M9.5 5.5 L16 12 L9.5 18.5" },
    run: runControl("forward"),
    state: (c) => ({ enabled: infoOf(c)?.forward === true }),
  },
  {
    id: "reload",
    bar: false,
    label: "Reload",
    kind: "action",
    keys: ["mod+r"],
    hint: "⌘R",
    glyph: { path: "M18.5 12 A6.5 6.5 0 1 1 15.6 6.6 M18.5 4.5 V9 H14" },
    run: runControl("reload"),
    state: (c) => {
      const page = pageOf(c);
      if (page?.state.is === "failed")
        return page.state.retry === undefined ? { enabled: false } : undefined;
      return page?.info.loading !== undefined ? { glyph: STOP_GLYPH, label: "Stop" } : undefined;
    },
  },
  {
    id: "address",
    bar: false,
    label: "Address",
    kind: "action",
    keys: ["mod+l"],
    hint: "⌘L",
    glyph: { path: "M7 8.5 H17 A3.5 3.5 0 0 1 17 15.5 H7 A3.5 3.5 0 0 1 7 8.5 Z" },
    run: runControl("address"),
  },
  ...PANE_HELD_ACTS,
];

/** The pane's program for a host's shader text (the kit's pieces from it; its own from shaders.ts): its pass on the root's mat. */
export function browserPaneProgram(text?: ShaderText): KindProgram<PaneInstance> {
  return {
    name: BROWSER_PANE_KIND,
    stratum: "things",
    create: async (device, format, mat) => PanePass.create(device, format, paneShaders(text), mat),
  };
}

export interface BrowserPaneKindOptions {
  /** The host's shader text for the kit's pieces; the desk's generated module unless a host says. */
  readonly text?: ShaderText;
  readonly law?: BrowserLaw;
}

/** The pane's OPENING: picked up into the hand at the reading size — the page and the head — its word the address as printed. */
export function paneOpening(law: BrowserLaw = BROWSER): OpenBinding {
  return {
    // the page plus the head, in the pane's own desk units, centred as its rect is
    extent: ({ rect, props }) => openExtent(rect, shapeOf(rect, deviceForProps(props), law)),
    pose: "camera",
    tools: PANE_TOOLS,
    // PT-3 — the wheel over it is its page's (the hand never pans for it); Esc the desk's (one press puts it down)
    wheel: "kind",
    escape: "desk",
    // the cursor over its page is the page's own; over a control the head's (a lit chevron, the reload, the capsule)
    cursor: ({ entity, part, local }) => {
      const info = (local as PaneLocal | undefined)?.page(entity)?.info;
      if (part === "page") return info?.cursor;
      if (part === "back") return info?.back === true ? "pointer" : undefined;
      if (part === "forward") return info?.forward === true ? "pointer" : undefined;
      return (HELD_CONTROLS as readonly string[]).includes(part) ? "pointer" : undefined;
    },
    // a live page's word is its TITLE when it has one (PT-4 ruling 5 — the address stays on the head's capsule), else the
    // address it is at (its producer's truth — a redirect's); a still's the address it was given. WO-5: a pane that does
    // not live here says no word (its page is not here to name)
    readout: ({ props, entity, local }) => {
      const pane = local as PaneLocal | undefined;
      const where = pane?.where(entity) ?? PANE_ON_ITS_BOARD;
      if (where.is !== "here") return undefined;
      const info = pane?.page(entity)?.info;
      return (
        info?.title?.trim() ||
        displayOf(info?.address ?? paneAddressOf(paneProps(props(), where)).url) ||
        PROMPT
      );
    },
  };
}

/** BP mend 3 — the badge's place on the G the desk keeps for this build (resolve made it; the record lays the head). */
function placeBadge(G: PaneGeometry, place: BadgePlace | undefined): void {
  const kept = G as { badge?: BadgePlace };
  if (place === undefined) delete kept.badge;
  else kept.badge = place;
}

/** The film's words' light as a CSS colour: the look's notice ink (PT-5b). */
const inkOf = (look: PaneLookValues): string => {
  const [r, g, b] = look.notice;
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
};

/** A head's plan from its key and the lent raster's bitmap — none lent (a Node still): the committed raster its key names,
 * if one says it, else none. BP-S5a: and where it laid its badge, when it wears one (the service's raster says, or the
 * committed one). */
function headPlanOf(key: string, bitmap: HeadPlan["bitmap"]): HeadPlan {
  const split =
    bitmap !== undefined ? { height: bitmap.height, h: bitmap.h, at: bitmap.at } : stillSplit(key);
  return bitmap !== undefined
    ? { key, bitmap, split, badge: bitmap.badge }
    : split !== undefined
      ? { key, still: key, split, badge: stillBadge(key) }
      : { key };
}

/**
 * WO-5 (2026-11-27) — A COVERED PANE (DESIGN.md §8 "An object that lives on another desktop", WO-D1 A): its own body — its
 * glass in its finish, its device's cut, its head with its size readout and an empty capsule — and its screen covered: no
 * page, the film's black, and over it, where it lives on another desktop, the readout naming that desktop (§9's words: "‹Mac›
 * runs this", "‹Mac› is offline" while the roster says so, over "Browser · open it on ‹Mac›"). A pane whose home is not
 * settled yet says so over its film (WO mend A, 2026-11-28: "Checking where this runs"). It never asks for a face; one it held while it lived here (a claim that lost
 * late: the host has closed it) is let go. It takes no input (the local's `held`), and is never laid in hand.
 */
function coveredRecord(
  G: PaneGeometry,
  ctx: ObjectContext,
  look: PaneLookValues,
  where: Exclude<PaneWhere, { readonly is: "here" }>,
  local: PaneLocal | undefined,
): PaneInstance {
  const S = G.shape;
  if (local?.page(ctx.entity) !== undefined) local.drop(ctx.entity);
  const state = headStateOf("", S, undefined, null, undefined, false, { covered: true });
  const tpu = bandDensity(S, bandFor(ctx.view.zoom * ctx.view.dpr));
  const laid = local?.head(ctx.entity, S, state, tpu);
  const notice = local?.notice(
    ctx.entity,
    S,
    where.is === "elsewhere" ? coveredReadout(where.desktop) : waitingReadout(where.why),
    inkOf(look),
  );
  return {
    geometry: G,
    finish: paneFinish(look, stringProp(ctx.props, "finish", "low-iron")),
    look,
    page: null,
    brightness: 1,
    loading: -1,
    head: headPlanOf(laid?.key ?? headKey(S, state, tpu), laid?.bitmap),
    ...(notice === undefined ? {} : { notice }),
  };
}

/** The pane's kind, whole (`ObjectKind`): its program and its world half. */
export function browserPaneKind(
  opts: BrowserPaneKindOptions = {},
): ObjectKind<PaneGeometry, PaneInstance, PaneLookValues> {
  const law = opts.law ?? BROWSER;
  return {
    ...browserPaneProgram(opts.text),
    reach: paneReach(law),
    // the record reads the view's zoom and dpr ONLY through the head's band: a zoom within a rung remakes nothing
    rung: (c: RungContext): number => rungFor(c.zoom * c.dpr),
    local: (host) => createPaneLocal(host),
    resolve(ctx: ObjectContext): PaneGeometry {
      // WO-5 (2026-11-27) — where it lives (home.ts): here its props are its board's with what it keeps on this desktop;
      // elsewhere its shape alone — no page, so no glow, no failure, no badge, and never in hand (it takes no part)
      const local = ctx.local as PaneLocal | undefined;
      const where = local?.where(ctx.entity) ?? PANE_ON_ITS_BOARD;
      const props = paneProps(ctx.props, where);
      const here = where.is === "here";
      const S = shapeOf(ctx.rect, deviceForProps(props), law);
      // by night a lit page's glow reaches round the pane: the quad grows to hold it (a still's, or a live page's) — and
      // (BP-S5a) a browser profile's badge's, whose light lays a pool of its own
      const { url, live, run } = paneAddressOf(props);
      const badged = here && !run && local?.badge(ctx.entity) !== undefined;
      const lit = here && ctx.theme.name === "dark" && (hasNoAddress(url) || live || badged);
      // PT-5a — a failed page (as its face last said: a state that moves remakes the pane): its film carries a notice
      const state = here ? local?.page(ctx.entity)?.state : undefined;
      const G = resolvePane(
        ctx.rect,
        ctx.flux,
        S,
        ctx.lamp,
        law,
        lit ? glowReach(law) : 0,
        here && ctx.held !== undefined,
        state?.is === "failed" ? { retry: state.retry !== undefined } : undefined,
      );
      // BP-S5b (2026-11-28; finding 2): where its last head laid its badge — a control of the head's own, which opens the
      // badge's list (in hand a named part; at rest the desk's tap: object.ts)
      const place = badged ? local?.badgePlace(ctx.entity) : undefined;
      return place === undefined ? G : { ...G, badge: place };
    },
    record(G: PaneGeometry, ctx: ObjectContext): PaneInstance {
      const look = ctx.look as PaneLookValues | undefined;
      if (look === undefined)
        throw new Error(
          "browser-pane: no look — the desk hands every kind the look its `theme` makes",
        );
      const local = ctx.local as PaneLocal | undefined;
      // WO-5 (2026-11-27) — a pane that does not live here is drawn COVERED (DESIGN.md §8): it never asks for a face
      const where = local?.where(ctx.entity) ?? PANE_ON_ITS_BOARD;
      if (where.is !== "here") return coveredRecord(G, ctx, look, where, local);
      const props = paneProps(ctx.props, where);
      // EY S2a — the address as the one rule reads it: a run's pane is a live page whatever its own (`paneAddressOf`)
      const { url, live, run } = paneAddressOf(props);
      const S = G.shape;
      const scheme = schemeOf(props, ctx.theme.name);
      // PT-2 — a web page is a LIVE FACE the host opens by the pane's durable key; any other address closes the one it had
      let face: LiveFace | undefined;
      if (live)
        face = local?.face(
          ctx.entity,
          {
            source: "browser",
            url,
            viewport: S.viewport,
            deviceScaleFactor: S.device.dpr,
            scheme,
            label: displayOf(url) || "Browser",
            muted: props.muted === true,
            // PT-4 — the device the page is seen as: its layout, its fingers, the agent it announces
            device: deviceIdentity(S.device),
          },
          S,
        );
      else local?.drop(ctx.entity);
      if (face !== undefined) {
        // PT-3 — the url it read (the page's own moves are told from it; WO-5: never followed); EY S2a — a run's page's
        // address is its own
        local?.urlRead(ctx.entity, url, run);
      }
      // The head works before there is a page: a pane with no address yet needs the capsule to open its first one.
      if (ctx.held !== undefined)
        local?.laid(ctx.entity, G, openExtent(ctx.rect, S), ctx.view.zoom);
      const words = face === undefined ? undefined : local?.page(ctx.entity);
      // PT-5a (ruling 3) — A FAILED PAGE; PT-5b (ruling 2) — and whether what the host shows of the page is its last
      // STILL: a photograph, never passed off as the page
      const failed = words?.state.is === "failed" ? words.state : undefined;
      const still = pageStill(words?.info);
      // BP-S5a — the browser profile's BADGE the host says the pane wears; a run's pane, whose pages never use your profiles,
      // wears none whatever it says
      const badge = run ? undefined : local?.badge(ctx.entity);
      // PT-4 — the page's favicon as the head can print it now (its picture decoded), the generic mark where it has none;
      // PT-5a — what the capsule says for a moment instead of its address (a download refused); PT-5b — the REST MARK on
      // the capsule of a pane that shows a photograph (never a failed one's: nothing says a rested page failed, and a
      // failed page is not at rest)
      const state = headStateOf(
        url,
        S,
        words?.info,
        local?.icon(ctx.entity, words?.info),
        // (BP mend 3: and a refused switch's words, which need no page)
        local?.saying(ctx.entity),
        still !== undefined && failed === undefined,
        {
          interactive: ctx.held !== undefined,
          hint: ctx.flux.hover > 0.85,
          muted: props.muted === true,
          badge,
        },
      );
      const tpu = bandDensity(S, bandFor(ctx.view.zoom * ctx.view.dpr));
      const laid = local?.head(ctx.entity, S, state, tpu);
      const head = headPlanOf(laid?.key ?? headKey(S, state, tpu), laid?.bitmap);
      // BP mend 3 (2026-11-28): the badge's tap target and its list's anchor are the head's JUST laid — this build's, never
      // the last one's. The desk keeps this G for its picks (pickPane, the tap, the held part, the list's rect), so it is
      // given the place now: a redirect that moves the address, or a capsule saying something (no badge), moves them too.
      placeBadge(G, badge === undefined ? undefined : local?.badgePlace(ctx.entity));
      const t = face?.texture();
      // A FAILED PAGE says why in a person's words (the lent raster draws them — none lent, no words), with "Try again"
      // where there is something to try — over the FILM, or (PT-5b) over the page's last still where the host shows one
      // (the still is of the address that failed), dimmed further. Never the page's last frame, never the engine's own
      // error page: the host hides both.
      const notice =
        failed === undefined ? undefined : local?.notice(ctx.entity, S, failed, inkOf(look));
      return {
        geometry: G,
        finish: paneFinish(look, stringProp(props, "finish", "low-iron")),
        look,
        // what the host shows of a live page — its frame, or its last still — the film where it shows nothing (before the
        // first frame with no still; a failed page with none of the address that failed); else the start page, or the film
        page:
          face === undefined
            ? pagePlan(url, S)
            : t === undefined || (failed !== undefined && still === undefined)
              ? null
              : livePlan(t),
        // PT-5b — a photograph of the page is a step dimmer than the page; under a failure's words dimmer still
        brightness:
          still === undefined
            ? 1
            : failed !== undefined
              ? law.display.stillUnder
              : law.display.still,
        loading: words?.info.loading ?? -1,
        head,
        ...(notice === undefined ? {} : { notice }),
        ...(badge === undefined ? {} : { badge: { light: lightOf(look, badge.color) } }),
        ...(face === undefined || local === undefined
          ? {}
          : { live: { e: ctx.entity, face, sight: local.sight } }),
      };
    },
    // what is drawn is what is picked: the slab as its eye sees it — the face, the arris (a wall, were one seen). At rest
    // every point of it is the pane itself (`content`): a drag on the head or the page moves it. IN HAND (PT-3 ruling 2) its
    // page and its head's controls are named parts — presses there are the kind's (`heldPartAt`), the rest is the pane's.
    hit: (G: PaneGeometry, wx: number, wy: number): ObjectHit | null =>
      G.held === true ? heldPartAt(G, wx, wy) : castPane(G, wx, wy) === null ? null : "content",
    // the desk's marks go round the silhouette as the pane's own eye sees it (its corner, magnified as it is)
    frame: (G: PaneGeometry): MarkFrame => {
      const s = silhouetteOf(G);
      return { cx: s.cx, cy: s.cy, hx: s.hx, hy: s.hy, angle: 0, r: s.r };
    },
    theme: (palette): PaneLookValues => paneLook(palette as BrowserPanePalette),
    open: paneOpening(law),
  };
}
