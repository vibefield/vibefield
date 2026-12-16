import { PHONE_HELD_ACTS } from "./acts";
import { phoneLocalOf } from "./attach";
import { iosLabel } from "./setup";
// THE PHONE as a kind (PT-S1 — PORTALS' iOS Simulator, written exactly as a third party writes a kind: through
// `@vibefield/plugin-sdk/desk` alone, ICE design-016 K-L1/K-L2): its RENDER half (`simulatorProgram` — its own pass and WGSL,
// made on the root's mat, spawned into every other slot) and its WORLD half — `resolve` the phone where it lies (its MODEL's
// shape on its rect, mid-morph a blend, lifted by the desk's flux, resting on its camera, seen from its own eye) under the
// desk's one lamp, `record` its glass, its band and its screen from its props and its look — its LIVE face where it is bound
// (live.ts), and the face's honest state (face.ts) — `hit` its slab as drawn (what is picked is what is drawn: at rest every
// point of it is the phone, so a drag anywhere on it carries it), the frame the desk's marks go round (its silhouette as its
// eye sees it), its look from the palette (theme.ts), its desk state (local.ts) and its OPENING: USE — double-click or ⏎, as
// the notebook, the board and the pane open (the PT-S design §6 Q-2) — picked up into the hand at the reading size, its
// stream requested at native size. The held phone routes touch, keyboard and Home to its own guest when device input is
// available. An unconfigured phone opens its model and iOS picker on pickup, a sheet on its glass; in hand its tools are
// Home, Simulator settings… and Finish (acts.ts; track OM, OM-2, 2026-11-25). Until a model and an iOS version are chosen
// its screen is dark with the Apple logo alone in the middle (PK-4, 2026-12-16; MK-S6), on the desk and on the pegboard
// alike (its specimen is drawn with its desk state: it opens no face and asks for no device).
// WHERE IT LIVES (track WO, WO-5, 2026-11-27; DESIGN.md §8 "An object that lives on another desktop"): on the desktop that
// made it. There its binding is read from that desktop's store (home.ts), never the board. On every other desktop it is
// drawn COVERED: its own body in its model and finish, which travel, its screen off and over it the readout naming that
// desktop (§9's words); it never asks for a face, takes no input, offers no act and says no word in hand.

import {
  type HeldToolDef,
  type KindProgram,
  type LiveFace,
  type LiveSimulatorSpec,
  liveSimulatorFace,
  type MarkFrame,
  type ObjectContext,
  type ObjectHit,
  type ObjectKind,
  type OpenBinding,
  type ShaderText,
  stringProp,
} from "@vibefield/plugin-sdk/desk";
import { type Binding, bindingOf } from "./binding";
import {
  coveredWords,
  deviceName,
  type FacePlan,
  facePlan,
  faceWords,
  NO_FACE,
  UNSET_WORDS,
  VIEW_ONLY,
  waitingWords,
} from "./face";
import { PHONE_ON_ITS_BOARD, type PhoneWhere, phoneProps } from "./home";
import { DEFAULT_MODEL, PROP, SIMULATOR_KIND } from "./ids";
import {
  castPhone,
  finishOf,
  glowReach,
  modelOf,
  openExtent,
  PHONE,
  type PhoneGeometry,
  type PhoneLaw,
  type PhoneShape,
  phoneById,
  phoneReach,
  pickPhone,
  resolvePhone,
  shapeOf,
  silhouetteOf,
} from "./law";
import {
  type FinishValues,
  liveScreen,
  type PhoneInstance,
  type PhoneLookValues,
  SCREEN_OFF,
} from "./layout";
import { createSimulatorLocal, type SimulatorLocal } from "./local";
import type { PhoneModel } from "./model";
import { pinnedMorph, pinnedShown } from "./morph";
import { actAt } from "./notice";
import { PhonePass } from "./pass";
import { phoneShaders } from "./shaders";
import { phoneFinish, phoneLook, type SimulatorPalette } from "./theme";

/** The geometry the kind resolves: the law's, the finish it wears this frame (mid-morph, a blend), and — in hand — where its face's act lies. */
export interface SimulatorGeometry extends PhoneGeometry {
  readonly finish: FinishValues;
  /** In hand, the face's act's capsule: the lines its words took, on a screen of these points (notice.ts `actAt`). */
  readonly act?: { readonly lines: number; readonly points: readonly [number, number] };
}

/** The phone's `model` prop: a CoreSimulator device type (ids.ts). */
export const modelPropOf = (props: Readonly<Record<string, unknown>>): string =>
  stringProp(props, PROP.model, DEFAULT_MODEL);

/** The phone's `finish` prop ("" where none: its model's first). */
export const finishPropOf = (props: Readonly<Record<string, unknown>>): string =>
  stringProp(props, PROP.finish, "");

/** The spec a bound phone opens its face with (the SDK's `LiveSimulatorSpec`): its binding, its device's name, the desk's scheme. */
export const simulatorSpec = (
  binding: Binding,
  label: string,
  scheme: "light" | "dark",
): LiveSimulatorSpec => ({
  source: "ios-simulator",
  deviceType: binding.deviceType,
  runtime: binding.runtime,
  ...(binding.dedicated ? { dedicated: true } : {}),
  label,
  scheme,
});

/** The framebuffer a bound phone's stream is asked at in use: its bound type's (else its model's), px. */
export const nativeOf = (binding: Binding, model: PhoneModel): readonly [number, number] =>
  (phoneById(binding.deviceType) ?? model).screen.px;

/** Home's drawing: a house (OM-D4, 2026-12-16; it was the one word among the bar's drawings). */
export const HOME_GLYPH = { path: "M4 11.5 12 4.5l8 7M6.5 9.5V19h11V9.5M10.5 19v-5h3v5" } as const;

/** Home is a hardware action on the held device. A window-only capture has no input connection. Beside it the phone's two
 * acts, Finish and Simulator settings… (acts.ts). */
export const SIMULATOR_TOOLS: readonly HeldToolDef[] = [
  {
    id: "home",
    label: "Home",
    kind: "action",
    run: (api) =>
      phoneLocalOf(api.world)?.send(api.entity, {
        kind: "key",
        phase: "down",
        key: "Home",
        code: "Home",
        mods: 0,
        repeat: false,
      }),
    state: (api) =>
      (api.local as SimulatorLocal | undefined)?.interactive(api.entity)
        ? { enabled: true, label: "Home", glyph: HOME_GLYPH }
        : { enabled: false, label: VIEW_ONLY },
  },
  ...PHONE_HELD_ACTS,
];

/** The phone's program for a host's shader text (the kit's pieces from it; its own from shaders.ts): its pass on the root's mat. */
export function simulatorProgram(text?: ShaderText): KindProgram<PhoneInstance> {
  return {
    name: SIMULATOR_KIND,
    stratum: "things",
    create: async (device, format, mat) =>
      PhonePass.create(device, format, phoneShaders(text), mat),
  };
}

export interface SimulatorKindOptions {
  /** The host's shader text for the kit's pieces; the desk's generated module unless a host says. */
  readonly text?: ShaderText;
  readonly law?: PhoneLaw;
}

/** The phone's OPENING: picked up into the hand at the reading size — its body — its word the device's name. */
export function simulatorOpening(): OpenBinding {
  return {
    extent: ({ rect, props }) => openExtent(rect, shapeOf(modelOf(modelPropOf(props)))),
    pose: "camera",
    tools: SIMULATOR_TOOLS,
    wheel: "kind",
    escape: "desk",
    // the face's act is a part in hand: a pointer over it
    cursor: ({ part }) => (part === "act" ? "pointer" : undefined),
    // the device's name: the host's word for it, else the phone's. WO-5 (2026-11-27): a phone that does not live here says
    // no word (its device is not here to name)
    readout: ({ props, entity, local }) => {
      const phone = local as SimulatorLocal | undefined;
      const where = phone?.where(entity) ?? PHONE_ON_ITS_BOARD;
      if (where.is !== "here") return undefined;
      const p = phoneProps(props(), where);
      const said = liveSimulatorFace(phone?.screen(entity)?.info);
      const binding = bindingOf(p);
      const name = deviceName(binding, modelOf(modelPropOf(p)));
      return binding?.dedicated ? `${name} · ${iosLabel(binding.runtime)}` : (said?.device ?? name);
    },
  };
}

/** What a phone's face shows now, read off its desk state (none: unbound, a specimen, no `LIVE` lent, no face yet). */
function planOf(
  local: SimulatorLocal | undefined,
  e: ObjectContext["entity"],
  name: string,
  law: PhoneLaw,
  binding?: Binding,
): FacePlan {
  const screen = local?.screen(e);
  if (screen === undefined) return NO_FACE;
  const plan = facePlan(screen.info, screen.state, name, local?.texture(e) !== undefined, law);
  if (binding?.dedicated && screen.info.extra?.configurationUnavailable === true)
    return {
      ...plan,
      act: null,
      line: `${name} with ${iosLabel(binding.runtime)} is unavailable on this Mac.`,
    };
  return plan;
}

/** What the hand points at on a phone IN HAND: its face's act (where it offers one), the phone (`content`), or nothing. */
export function heldPartAt(
  G: SimulatorGeometry,
  wx: number,
  wy: number,
  law: PhoneLaw = PHONE,
): ObjectHit | null {
  const pick = pickPhone(G, wx, wy, law);
  if (pick === null) return null;
  if (
    pick.part === "screen" &&
    G.act !== undefined &&
    actAt(G.act.points, G.act.lines, pick.point[0], pick.point[1])
  )
    return "act";
  return "content";
}

/**
 * WO-5 (2026-11-27) — A COVERED PHONE (DESIGN.md §8 "An object that lives on another desktop", WO-D1 A): its own body, its
 * screen off (the dark panel), and over it, where it lives on another desktop, the readout naming that desktop (§9: "‹Mac›
 * runs this", "‹Mac› is offline" while the roster says so, over "iOS Simulator"). One whose home is not settled yet says
 * so (WO mend A, 2026-11-28: "Checking where this runs"). It never asks for a face; one it held while it lived here (a claim that lost late: the host has closed it) is
 * let go. It offers no act, and takes no input (the local's `held`).
 */
function coveredRecord(
  G: SimulatorGeometry,
  ctx: ObjectContext,
  look: PhoneLookValues,
  where: Exclude<PhoneWhere, { readonly is: "here" }>,
  local: SimulatorLocal | undefined,
): PhoneInstance {
  if (local?.screen(ctx.entity) !== undefined) local.drop(ctx.entity);
  local?.offer(ctx.entity, undefined);
  const said =
    where.is === "elsewhere" ? coveredWords(where.desktop, look) : waitingWords(where.why, look);
  const notice = local?.notice(ctx.entity, G.shape.points, said.words, said.ink);
  return {
    geometry: G,
    finish: G.finish,
    look,
    screen: SCREEN_OFF,
    mark: NO_FACE.mark,
    ...(notice === undefined ? {} : { notice }),
  };
}

/** The phone's kind, whole (`ObjectKind`): its program and its world half. */
export function simulatorKind(
  opts: SimulatorKindOptions = {},
): ObjectKind<SimulatorGeometry, PhoneInstance, PhoneLookValues> {
  const law = opts.law ?? PHONE;
  return {
    ...simulatorProgram(opts.text),
    reach: phoneReach(law),
    local: (host) => createSimulatorLocal(host),
    resolve(ctx: ObjectContext): SimulatorGeometry {
      const look = ctx.look as PhoneLookValues | undefined;
      if (look === undefined)
        throw new Error(
          "simulator: no look — the desk hands every kind the look its `theme` makes",
        );
      const local = ctx.local as SimulatorLocal | undefined;
      // WO-5 (2026-11-27) — where it lives (home.ts): here its binding is the one this desktop keeps; elsewhere it is
      // unbound, never in hand (it takes no part)
      const where = local?.where(ctx.entity) ?? PHONE_ON_ITS_BOARD;
      const here = where.is === "here";
      const props = phoneProps(ctx.props, where);
      const model = modelOf(modelPropOf(props));
      const finish = phoneFinish(look, finishOf(model, finishPropOf(props)));
      // the shape it shows: a morph a still pinned; else its desk's morph clock (a change of model morphs it); else its model's.
      // The clock sees a change of model only here, when the phone is resolved — and the desk resolves only what lies within
      // a slot's reach — so a change that landed while the phone was culled morphs when the phone is next drawn, not when it
      // landed: the reveal shows what changed (accepted for v1, the orchestrator's R2 Q2, 2026-10-29; no ICE ask)
      const pin = pinnedMorph(ctx.asset);
      const shown =
        pin !== undefined
          ? pinnedShown(pin, model, finish, phoneFinish(look, pin.from.finishes[0] ?? ""), law)
          : (local?.shown(ctx.entity, model, finish) ?? { shape: shapeOf(model), finish });
      const S: PhoneShape = shown.shape;
      const binding = here ? bindingOf(props) : undefined;
      const plan =
        binding === undefined
          ? NO_FACE
          : planOf(local, ctx.entity, deviceName(binding, model), law, binding);
      // by night a BOUND phone's glow may reach round it: the quad grows to hold it, read from the props alone (the pane's `lit`).
      // Not from the face: the first resolve runs before the record has opened one, and a quad sized then would clip the glow
      // when the stream lands. A screen that is off draws no glow in the larger quad (the shader scales it by `on`); a still
      // glows and spills at its brightness (0.7, or 0.16 under words — the shader scales it by that too), so the reach holds
      // for a still as for the stream.
      const glow = ctx.theme.name === "dark" && binding !== undefined ? glowReach(law) : 0;
      const held = here && ctx.held !== undefined;
      const G = resolvePhone(ctx.rect, ctx.flux, S, ctx.lamp, law, glow, held);
      // in hand, its face's act is a part where its words are drawn (the capsule lies under their lines)
      const lines = held && plan.act !== null ? local?.lines(ctx.entity) : undefined;
      return {
        ...G,
        finish: shown.finish,
        ...(lines === undefined ? {} : { act: { lines, points: S.points } }),
      };
    },
    record(G: SimulatorGeometry, ctx: ObjectContext): PhoneInstance {
      const look = ctx.look as PhoneLookValues | undefined;
      if (look === undefined)
        throw new Error(
          "simulator: no look — the desk hands every kind the look its `theme` makes",
        );
      const local = ctx.local as SimulatorLocal | undefined;
      // WO-5 (2026-11-27) — a phone that does not live here is drawn COVERED (DESIGN.md §8): it never asks for a face
      const where = local?.where(ctx.entity) ?? PHONE_ON_ITS_BOARD;
      if (where.is !== "here") return coveredRecord(G, ctx, look, where, local);
      const props = phoneProps(ctx.props, where);
      const model = modelOf(modelPropOf(props));
      const binding = bindingOf(props);
      const name = deviceName(binding, model);
      // a BOUND phone's screen is a LIVE face the host opens by the phone's durable key; an unbound one closes the one it had
      // (PK-4, 2026-12-16: only one it had — a drop lets its words go, and an unset phone's words are its logo, laid once)
      let face: LiveFace | undefined;
      if (binding !== undefined)
        face = local?.face(
          ctx.entity,
          simulatorSpec(binding, name, ctx.theme.name),
          nativeOf(binding, model),
        );
      else if (local?.screen(ctx.entity) !== undefined) local.drop(ctx.entity);
      const plan = face === undefined ? NO_FACE : planOf(local, ctx.entity, name, law, binding);
      local?.offer(ctx.entity, plan.act?.run);
      if (G.held) local?.laid(ctx.entity, G, ctx.rect.cx, ctx.rect.cy, ctx.view.zoom);
      const t = face?.texture();
      // the face's words, light over the screen (drawn by the lent raster; none lent — a Node still — the committed raster
      // its key names, else no words). PK-4 (2026-12-16; MK-S6): an unset phone's are its mark, the Apple logo alone — none
      // where no raster is lent, as no raster of it is committed
      const said = binding === undefined ? UNSET_WORDS : faceWords(plan, look);
      const notice =
        said === undefined
          ? undefined
          : local?.notice(ctx.entity, G.shape.points, said.words, said.ink);
      return {
        geometry: G,
        finish: G.finish,
        look,
        // the stream, or its last still, at the face's brightness; else the panel, off — and a frame of another aspect
        // (another device's stream, mid-morph) cropped to fill, never stretched
        screen:
          plan.frame && t !== undefined
            ? liveScreen(t, plan.brightness, t.width / t.height)
            : SCREEN_OFF,
        mark: plan.mark,
        ...(notice === undefined ? {} : { notice }),
        ...(face === undefined || local === undefined
          ? {}
          : { live: { e: ctx.entity, face, sight: local.sight } }),
      };
    },
    // what is drawn is what is picked: the slab as its eye sees it. At rest every point of it is the phone itself (`content`):
    // a drag anywhere carries it. IN HAND its face's act is a part (`heldPartAt`), the rest the phone's.
    hit: (G: SimulatorGeometry, wx: number, wy: number): ObjectHit | null =>
      G.held === true
        ? heldPartAt(G, wx, wy, law)
        : castPhone(G, wx, wy, law) === null
          ? null
          : "content",
    // the desk's marks go round the silhouette as the phone's own eye sees it (its corner, magnified as it is)
    frame: (G: SimulatorGeometry): MarkFrame => {
      const s = silhouetteOf(G);
      return { cx: s.cx, cy: s.cy, hx: s.hx, hy: s.hy, angle: 0, r: s.r };
    },
    theme: (palette): PhoneLookValues => phoneLook(palette as SimulatorPalette),
    open: simulatorOpening(),
  };
}
