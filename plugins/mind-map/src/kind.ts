// THE MIND MAP as a kind — written as a third party writes one, through `@vibefield/plugin-sdk/desk` alone: its RENDER
// half (`mindMapProgram` — its own pass and WGSL, made on the root's mat, spawned into every other slot) and its WORLD
// half — `resolve` the sheet where it lies (lifted in a hand, fading as a ghost) under the desk's one lamp, and the view
// the map is drawn at on it; `record` its paper and whose parts it draws, from its look and its writing; `hit` its sheet
// (and, in a hand, which part: an idea's words or the paper); its chip in a container's face; the frame the desk's marks
// go round; its look from the palette (the host's pens and the desk's highlighters; its own paper — theme.ts); its desk
// state (the writing — writing.ts); and its OPENING. Lying on the desk a map is a still: a press on it is the desk's.
// Opened, as the whiteboard is, its sheet keeps its size and is a view onto an endless map: the wheel slides it, the
// pointer selects, drags and boxes its ideas, and the keys are the map's.

import {
  type ChildShape,
  HIGHLIGHTERS,
  type KindProgram,
  type Lamp,
  type MarkFrame,
  type ObjectContext,
  type ObjectHit,
  type ObjectKind,
  PAPER_FINISH,
  PENS,
  type RGB,
  type RungContext,
  type ShaderText,
  sdRoundBox,
  stringProp,
} from "@vibefield/plugin-sdk/desk";
import { MAP_TOOLS } from "./acts";
import { MIND_MAP_KIND } from "./ids";
import { SHEET, type SheetLaw, sheetReach, VIEW } from "./law";
import { SheetPass } from "./pass";
import type { SheetGeometry, SheetInstance } from "./record";
import { sheetShaders } from "./shaders";
import { keepMapLook, type MapLook, type MindMapPalette, mapLook, optionPaints } from "./theme";
import type { View } from "./view";
import { createMapWriting, type MapWriting } from "./writing";

/** The sheet's geometry and what a press on it is told in a hand: the part at a point of the sheet. */
export interface MapGeometry extends SheetGeometry {
  /** The part at a point of the sheet (sheet units), where a desk state answers. */
  readonly partAt: ((x: number, y: number) => "idea" | "sheet") | undefined;
}

/**
 * A map's sheet lying where its rect says under the lamp, in a hand by `lift` (0 … 1), fading by `fade`, the map drawn
 * on it at `view` (the map's point at the sheet's centre, and its size there) — the pass's geometry, the pick's too.
 */
export function resolveSheet(
  rect: { readonly cx: number; readonly cy: number; readonly w: number; readonly h: number },
  flux: { readonly lift: number; readonly fade: number },
  lamp: Lamp,
  view: View,
  held: boolean,
  law: SheetLaw = SHEET,
): SheetGeometry {
  // the lift scales the sheet about its own centre, the map on it with it
  const up = 1 + (law.lift.scale - 1) * flux.lift;
  const scale = up * view.k;
  const { cx, cy } = rect;
  const dx = lamp.x - cx;
  const dy = lamp.y - cy;
  const h = Math.max(lamp.h, 1e-6);
  let sx = -dx / h;
  let sy = -dy / h;
  const s = Math.hypot(sx, sy);
  if (s > law.shadow.slopeMax) {
    sx *= law.shadow.slopeMax / s;
    sy *= law.shadow.slopeMax / s;
  }
  return {
    centre: [cx, cy],
    half: [(rect.w / 2) * up, (rect.h / 2) * up],
    origin: [cx - view.x * scale, cy - view.y * scale],
    scale,
    lift: law.lift.height * flux.lift,
    radius: law.radius * up,
    slope: [sx, sy],
    shadow: {
      sigma: law.shadow.sigma,
      alpha: law.shadow.alpha + (law.shadow.alphaHeld - law.shadow.alpha) * flux.lift,
      sigmaPerUnit: law.shadow.sigmaPerUnit,
    },
    thickness: law.thickness,
    alpha: flux.fade,
    held,
  };
}

/** Is a world point on the sheet as drawn (the CPU mirror of the shader's `sdf_round_box`)? */
export const onSheet = (G: SheetGeometry, wx: number, wy: number): boolean =>
  sdRoundBox(wx - G.centre[0], wy - G.centre[1], G.half[0], G.half[1], G.radius) <= 0;

/** The map's program for a host's shader text (the kit's pieces from it; its own from shaders.ts): its pass on the root's mat. */
export function mindMapProgram(text?: ShaderText): KindProgram<SheetInstance> {
  return {
    name: MIND_MAP_KIND,
    stratum: "things",
    create: async (device, format, mat) =>
      SheetPass.create(device, format, sheetShaders(text), mat),
  };
}

export interface MindMapKindOptions {
  /** The host's shader text for the kit's pieces; the desk's generated module unless a host says. */
  readonly text?: ShaderText;
  readonly law?: SheetLaw;
}

const penOf = (look: MapLook, props: Readonly<Record<string, unknown>>): RGB | undefined =>
  look.pens[stringProp(props, "pen", "ball")] ?? Object.values(look.pens)[0];

/** The mind map's kind, whole (`ObjectKind`): its program and its world half. */
export function mindMapKind(
  opts: MindMapKindOptions = {},
): ObjectKind<MapGeometry, SheetInstance, MapLook> {
  const law = opts.law ?? SHEET;
  return {
    ...mindMapProgram(opts.text),
    reach: sheetReach(law),
    local: (host) => createMapWriting(host),
    // the record reads the view's zoom and dpr ONLY through the raster's density: a zoom within a rung remakes nothing, and
    // a map the pen writes whole stands at one rung for every zoom
    rung: (c: RungContext): number =>
      (c.local as MapWriting | undefined)?.rungOf(c.entity, c.zoom * c.dpr) ?? 0,
    resolve(ctx: ObjectContext): MapGeometry {
      const w = ctx.local as MapWriting | undefined;
      const view = w?.viewOf(ctx.entity, ctx.props, ctx.rect, ctx.held?.e) ?? {
        x: 0,
        y: 0,
        k: VIEW.own,
      };
      const e = ctx.entity;
      return {
        ...resolveSheet(ctx.rect, ctx.flux, ctx.lamp, view, ctx.held !== undefined, law),
        partAt: w === undefined ? undefined : (x, y) => w.partAt(e, x, y),
      };
    },
    record(G: MapGeometry, ctx: ObjectContext): SheetInstance {
      const look = ctx.look as MapLook | undefined;
      const ink = look === undefined ? undefined : penOf(look, ctx.props);
      if (look === undefined || ink === undefined)
        throw new Error(
          "mind-map: the map's ink is the host's — the palette names no `pens` (theme.ts `MindMapPalette`)",
        );
      const drawn = (ctx.local as MapWriting | undefined)?.draw(
        ctx.entity,
        ctx.props,
        ctx.rect,
        look,
        ctx.view.zoom * ctx.view.dpr,
      );
      return {
        geometry: G,
        key: ctx.entity,
        paper: look.paper,
        grain: law.grain,
        ink,
        pencil: look.pencil,
        pencilAlpha: look.pencilAlpha,
        washAlpha: look.washAlpha,
        highlight: look.highlight,
        epoch: drawn?.epoch ?? 0,
        span: drawn?.span ?? [0, 1],
        pens: PENS.map((name) => look.pens[name] ?? ink),
        highlighters: HIGHLIGHTERS.map((name) => look.highlighters[name]),
        stops: drawn?.stops ?? [ink, ink, ink, ink],
      };
    },
    hit(G: MapGeometry, wx: number, wy: number): ObjectHit | null {
      if (!onSheet(G, wx, wy)) return null;
      // on the desk the sheet is the object (a tap selects, a drag moves); in a hand a press is an idea's or the paper's
      if (!G.held || G.partAt === undefined) return "content";
      return G.partAt((wx - G.origin[0]) / G.scale, (wy - G.origin[1]) / G.scale);
    },
    // far inside a container's face: a sheet of its paper
    chip(G: MapGeometry, ctx: ObjectContext): ChildShape | null {
      const look = ctx.look as MapLook | undefined;
      if (look === undefined) return null;
      return {
        finish: PAPER_FINISH,
        cx: G.centre[0],
        cy: G.centre[1],
        hx: G.half[0],
        hy: G.half[1],
        angle: 0,
        radius: G.radius,
        colour: look.paper,
        height: G.thickness * 0.5,
      };
    },
    // the desk's marks go round the sheet as drawn
    frame: (G: MapGeometry): MarkFrame => ({
      cx: G.centre[0],
      cy: G.centre[1],
      hx: G.half[0],
      hy: G.half[1],
      angle: 0,
      r: G.radius,
    }),
    // the look is kept for the acts' swatches, which are declared with no host
    theme: (palette): MapLook => keepMapLook(mapLook(palette as MindMapPalette)),
    choiceSwatches: optionPaints,
    // opened, it is worked: the sheet fills the hand as the whiteboard's face does, and keeps that size whatever the
    // map; the plain wheel slides the map under it (a pinch, and ⌘ with the wheel, are the map's too — hand.ts); a press
    // names an idea or the paper; the keys are the map's (Esc first: it ends a writing, then puts the map down); and the
    // bar's tools are its own
    open: {
      extent: (c) => c.rect,
      wheel: "kind",
      escape: "kind",
      tools: MAP_TOOLS,
      cursor: (c) => {
        const w = c.local as MapWriting | undefined;
        if (w?.carried() === true) return "grabbing";
        return c.part === "idea" && w?.editor.look()?.writing === true ? "text" : undefined;
      },
    },
  };
}
