import type { PluginsCatalogState } from "@vibefield/contracts";
import { objectOf, type Pack, type Pick } from "./packs-model";
import { type InstallFlow, installLive } from "./plugins-install";
import { type Refusal, switchKey } from "./plugins-model";
import type { UpdateFlow } from "./plugins-updates";
import {
  INSTALL_WORDS,
  PACK_WORDS,
  REMOVE_WORDS,
  SWITCH_WORDS,
  UPDATE_WORDS,
} from "./plugins-words";

// THE BAND AND A MAT'S PILL (MK-S2, MK-S4, 2026-12-16; DESIGN.md §8 "In packs", "The band", "The act", "What a mat needs",
// "On the pegboard"): what is picked and what can be done with it — its name, one line about it and one of what your agents
// can do; the act, Put one on the desk, or Install for a pack you don't have; the pegboard's switch; and Details. A pack
// that isn't working says so here in its row's own words, and its Try again is the act. Pure: the controller holds the
// flows and the requests, and the tests read the same functions.

/** The act, at the band's right: one control or words. */
export type PackAct =
  /** Put one on the desk (§8 "The act") */
  | { readonly kind: "lay" }
  /** how one comes to the desk, for an object that hangs on no hook: its manifest's `arrives` */
  | { readonly kind: "how"; readonly words: string }
  | { readonly kind: "install"; readonly live: boolean; readonly note: string | null }
  /** a step under way, said in words: Installing… */
  | { readonly kind: "step"; readonly words: string }
  /** a pack that isn't working: Try again turns it off and on, or on again */
  | { readonly kind: "retry"; readonly live: boolean }
  | { readonly kind: "needs-newer" }
  /** nothing to put on a desk */
  | { readonly kind: "none" };

/** On the pegboard (MK-D9): the object hangs, or not; `live` while a press would be sent. */
export interface PegSwitch {
  readonly on: boolean;
  readonly live: boolean;
}

export interface Band {
  readonly name: string;
  /** one line about it: what it is, or what is wrong with its pack in its row's words */
  readonly line: string | null;
  /** the line is said in the attention ink (a pack fieldd stopped after it kept crashing) */
  readonly attention: boolean;
  /** what your agents can do with it */
  readonly agents: string | null;
  readonly act: PackAct;
  /** null: not drawn (an object that hangs nowhere, a pack you don't have, an older fieldd that keeps no such set) */
  readonly peg: PegSwitch | null;
  /** Details stands (every pack but the one always installed) */
  readonly details: boolean;
  /** a refusal, said under the acts: never fieldd's text */
  readonly note: string | null;
}

/** What the band and a pill read besides the pack. */
export interface ActsInput {
  readonly flow: InstallFlow | null;
  readonly update: UpdateFlow | null;
  /** updates that didn't happen, by pack */
  readonly unmade: ReadonlySet<string>;
  /** the switches' requests out, and those fieldd refused, by key (`switchKey`) */
  readonly under: ReadonlySet<string>;
  readonly refused: ReadonlyMap<string, Refusal>;
  readonly state: PluginsCatalogState | null;
  readonly community: boolean | null;
  readonly away: boolean;
  /** the objects off the pegboard, as the snapshot says them; undefined: an older fieldd keeps no such set, and the
   * switch is not drawn */
  readonly offPegboard: readonly string[] | undefined;
  /** a lay the desk refused, said on the band of the thing it was for */
  readonly unlaid: { readonly pick: Pick; readonly words: string } | null;
}

/** Whether a listed pack's Install is closed while community plugins are off (fieldd refuses it, MK-2c). */
const closed = (pack: Pack, community: boolean | null): boolean =>
  pack.from === "list" && pack.community && community !== true;

/** Whether an Install of this pack may be pressed now. A pack whose files are here takes one request, held while its last
 * is out; a listed pack downloads first, while the list allows (`installLive`) and no other install was committed. */
function installable(pack: Pack, input: ActsInput): boolean {
  if (input.away || !pack.runs) return false;
  if (pack.from === "here") return !input.under.has(switchKey.one(pack.id));
  const committed = input.flow?.at.step === "installing";
  const updating = input.update !== null && input.update.at.step !== "card";
  return (
    installLive(input.state, false) && !committed && !updating && !closed(pack, input.community)
  );
}

/** A pack you don't have, being installed now: the words its act and its pill say. */
function installing(pack: Pack, input: ActsInput): string | null {
  if (pack.from === "here")
    return input.under.has(switchKey.one(pack.id)) ? INSTALL_WORDS.installing(0) : null;
  const at = input.flow?.id === pack.id ? input.flow.at : null;
  if (at?.step === "installing") return INSTALL_WORDS.installing(at.objects);
  return at?.step === "downloading" ? INSTALL_WORDS.downloading : null;
}

function actOf(pack: Pack, pick: Pick, input: ActsInput): PackAct {
  if (!pack.installed) {
    if (!pack.runs) return pack.from === "list" ? { kind: "needs-newer" } : { kind: "none" };
    const step = installing(pack, input);
    if (step !== null) return { kind: "step", words: step };
    return {
      kind: "install",
      live: installable(pack, input),
      note:
        pack.from !== "list"
          ? null
          : input.state === "unreachable"
            ? INSTALL_WORDS.offline
            : closed(pack, input.community) && input.community === false
              ? INSTALL_WORDS.communityOff
              : null,
    };
  }
  const trouble = pack.trouble;
  if (trouble?.retry !== null && trouble?.retry !== undefined)
    return { kind: "retry", live: !input.away && !input.under.has(switchKey.one(pack.id)) };
  if (trouble?.attention === true) return { kind: "none" };
  const object = objectOf(pack, pick);
  if (object === null) return { kind: "none" };
  if (object.arrives !== null) return { kind: "how", words: object.arrives };
  return { kind: "lay" };
}

/** A refusal that belongs on this band, in §9's words. */
function noteOf(pack: Pack, pick: Pick, input: ActsInput): string | null {
  if (
    input.unlaid !== null &&
    input.unlaid.pick.pack === pick.pack &&
    input.unlaid.pick.object === pick.object
  )
    return input.unlaid.words;
  if (input.unmade.has(pack.id)) return UPDATE_WORDS.failed(pack.title);
  const one = input.refused.get(switchKey.one(pack.id));
  if (one !== undefined) {
    if (one.updating === true) return SWITCH_WORDS.updating;
    if (one.as === "install") return INSTALL_WORDS.failed(pack.title);
    if (one.as === "remove") return REMOVE_WORDS.refused;
    return SWITCH_WORDS.refused(one.turningOn);
  }
  const peg = pick.object === null ? undefined : input.refused.get(switchKey.peg(pick.object));
  if (peg !== undefined)
    return peg.updating === true ? SWITCH_WORDS.updating : SWITCH_WORDS.refused(peg.turningOn);
  return null;
}

/** The band for what is picked. */
export function bandOf(pack: Pack, pick: Pick, input: ActsInput): Band {
  const object = objectOf(pack, pick);
  const act = actOf(pack, pick, input);
  const peg =
    act.kind === "lay" && object !== null && input.offPegboard !== undefined
      ? {
          on: !input.offPegboard.includes(object.type),
          live: !input.away && !input.under.has(switchKey.peg(object.type)),
        }
      : null;
  return {
    name: object?.name ?? pack.title,
    line: pack.trouble?.line ?? object?.line ?? pack.line,
    attention: pack.trouble?.ink === "attention",
    agents: object?.agents ?? null,
    act,
    peg,
    details: !pack.always,
    note: noteOf(pack, pick, input),
  };
}

/** What a mat needs, in its pill at its top right (§8 "What a mat needs"): Install on a pack you don't have, Update on one
 * with a new version, its step while it runs; a pack that is fine says nothing. */
export interface Pill {
  readonly words: string;
  /** what a press does; null: a step under way, said in words */
  readonly press: "install" | "update" | null;
  readonly live: boolean;
}

export function pillOf(pack: Pack, input: ActsInput): Pill | null {
  if (pack.always) return null;
  if (!pack.installed) {
    if (!pack.runs || closed(pack, input.community)) return null;
    const step = installing(pack, input);
    if (step !== null) return { words: PACK_WORDS.installing, press: null, live: false };
    return { words: PACK_WORDS.install, press: "install", live: installable(pack, input) };
  }
  if (pack.update === null) return null;
  const update = input.update?.id === pack.id ? input.update.at.step : null;
  if (update === "downloading" || update === "updating")
    return { words: PACK_WORDS.updating, press: null, live: false };
  const busy =
    (input.update !== null && input.update.at.step !== "card") ||
    input.flow?.at.step === "downloading" ||
    input.flow?.at.step === "installing";
  return {
    words: PACK_WORDS.update,
    press: "update",
    live: installLive(input.state, input.away) && !busy,
  };
}
