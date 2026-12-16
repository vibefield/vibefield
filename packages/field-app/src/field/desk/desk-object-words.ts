import {
  type EngineObject,
  ESSENTIAL_OBJECTS,
  isEngineObject,
  type PluginRecord,
  type PluginRegistrySnapshot,
} from "@vibefield/contracts";

// THE BAR'S WORDS FOR AN OBJECT (DK-9, DK-11; DK-D18 as amended — "ICE's MISSING FACE is the one face, and
// VibeField's selection bar prints the type's name"; DESIGN.md §8 "The missing face", R11, R12, R24): what the
// chrome says of an object, above all of one the desk draws as missing — its type's human name (its pack's row's
// title, the title this window staged its pack with, an object the engine draws its own name, else "Object" — never
// the type id since MK-4d, the MK inventory's N23) and WHY it wears that face, in one of five words:
//
//   "plugin off"          — its plugin is disabled (the desk was remounted without its kind);
//   "plugin gone"         — its plugin was uninstalled (a staged plugin whose record left the registry);
//   "can't draw here"     — a type this build never registered (a ghost stub's faceless type — a board from
//                           another desktop); it said "no kind" until item 282 (IS-282-7, 2026-11-11);
//   "reload to draw it"   — its plugin is on, but the desk was mounted without its kind (ICE I25: the kind set
//                           is fixed for a layer's life — a plugin turned on again, or new to this engine, draws
//                           at the next mount); it said "remount to draw it" until item 282 (IS-282-7, 2026-11-11);
//   "can't draw"          — its kind FAULTED: refused at create or quarantined (ICE I24, `status().faults`).
//
// The bar prints the label where the kind's acts would stand ("Clock · plugin off"), the grown menu's eyebrow
// says it in capitals, the status line says it once (desk-notices.ts) — each reads THESE words, never the
// desk's raw fault (the plan's Phase 3 addendum (23)).
//
// MK-S1 (2026-12-16): the Essential pack is always installed, so neither "plugin off" nor "plugin gone" is ever said of
// one of its objects, whatever a record or its absence says.

export type ObjectWordState =
  | "plugin off"
  | "plugin gone"
  | "can't draw here"
  | "reload to draw it"
  | "can't draw";

export interface ObjectWords {
  readonly type: string;
  /** The type's human name: its pack's object row title, the title this window staged its pack with, an object the
   * engine draws its own name (`ENGINE_OBJECT_NAMES`), else `UNNAMED_OBJECT` — never the type id. */
  readonly title: string;
  /** Why the desk draws it as missing; null when its kind draws it. */
  readonly state: ObjectWordState | null;
  /** What the bar prints: "Clock · plugin off" (the title alone when the kind draws it). */
  readonly label: string;
}

/** What the words are read from: the registry, and the desk as it was mounted. */
export interface ObjectWordFacts {
  readonly snapshot: PluginRegistrySnapshot | null;
  /** the types whose kinds the desk was MOUNTED without (window-kinds.ts — the layer's, read at its mount) */
  readonly off: ReadonlySet<string>;
  /** the kinds the desk names in `status().faults` */
  readonly faults: readonly string[];
  /** the engine catalog has a kind for it (a type with no kind is a ghost stub's) */
  readonly kinded: boolean;
  /** the titles this window staged its plugins' objects with, by type (`stagedTitles`, read at the desk's mount):
   * with no record to read — its plugin removed, or the registry not read — an object keeps its name until the
   * window opens again (MK-4d, N23) */
  readonly staged?: Readonly<Record<string, string>>;
}

/** What the bar names an object it has no name for (MK-4d, the MK inventory's N23; DESIGN.md §9 "The plugins'
 * words", "Never on screen", MK's word, ‹draft›): never its type id — "Object · can't draw here". */
export const UNNAMED_OBJECT = "Object";

/** What the objects the engine draws are called with no record to read (MK-S1, 2026-12-16; DESIGN.md §9 "In packs"): the
 * names their pack's rows give them, so a board's notes are Notes with fieldd away (essential-pack.test.ts holds the two
 * together). The image's type still says "photo", the engine's word. */
export const ENGINE_OBJECT_NAMES: Readonly<Record<EngineObject, string>> = {
  "desk.photo": "Image",
  "desk.note": "Note",
  "desk.board": "Whiteboard",
  "desk.minimat": "Mini mat",
};

const engineName = (type: string): string | undefined =>
  isEngineObject(type) ? ENGINE_OBJECT_NAMES[type] : undefined;

/** An object of the Essential pack, which is always installed (contracts' `isAlwaysInstalled`). */
const alwaysInstalled = (type: string): boolean =>
  (ESSENTIAL_OBJECTS as readonly string[]).includes(type);

/** The titles a window staged its plugins' objects with, by type — each staged plugin's record at staging
 * (`WindowKinds.current().staged`), which the window keeps after its record leaves the registry. */
export function stagedTitles(
  staged: readonly { readonly record: PluginRecord }[],
): Readonly<Record<string, string>> {
  const titles: Record<string, string> = {};
  for (const { record } of staged) {
    for (const row of record.contributions.objects ?? []) titles[row.type] = row.title;
  }
  return titles;
}

export function objectWords(type: string, facts: ObjectWordFacts): ObjectWords {
  const owner = facts.snapshot?.plugins.find((record) =>
    (record.contributions.objects ?? []).some((row) => row.type === type),
  );
  const row = owner?.contributions.objects?.find((candidate) => candidate.type === type);
  const title = row?.title ?? facts.staged?.[type] ?? engineName(type) ?? UNNAMED_OBJECT;
  const state = stateOf(type, facts, owner?.enabled);
  return { type, title, state, label: state === null ? title : `${title} · ${state}` };
}

function stateOf(
  type: string,
  facts: ObjectWordFacts,
  /** its plugin's `enabled`, or undefined when no plugin here declares the type */
  enabled: boolean | undefined,
): ObjectWordState | null {
  if (facts.faults.includes(type)) return "can't draw";
  const always = alwaysInstalled(type);
  if (enabled === false && !always) return "plugin off";
  if (facts.off.has(type)) {
    // mounted without its kind, its plugin not disabled: with no registry to read (the daemon away) it is off,
    // as the desk was told; a record gone from the registry was uninstalled; one that is on waits for a mount.
    // An always-installed pack's is never off nor gone: it waits for a mount
    if (always) return "reload to draw it";
    if (facts.snapshot === null) return "plugin off";
    return enabled === undefined ? "plugin gone" : "reload to draw it";
  }
  if (!facts.kinded) return enabled === true ? "reload to draw it" : "can't draw here";
  return null;
}

/** The grown menu's eyebrow for one type (DESIGN.md §8 "The bar grown"): its name, and a missing face's word —
 * in the mat's print, capitals: "NOTE", "CLOCK · PLUGIN OFF". */
export const eyebrowOf = (words: ObjectWords): string => words.label.toUpperCase();
