import {
  comparePacks,
  isAlwaysInstalled,
  PACK_MAT,
  type PackPlace,
  type PluginRecord,
  type PluginRegistrySnapshot,
  type PluginsCatalog,
  type PluginsCatalogEntry,
  packMatSize,
} from "@vibefield/contracts";
import {
  controlsHere,
  type FailedHere,
  heldLine,
  stoppedAfterCrashes,
  type UnstartedHere,
} from "./plugins-model";
import { versionNewer } from "./plugins-updates";
import { INSTALLED_LINE } from "./plugins-words";

// PLUGINS, ONE MAT FOR EACH PACK (MK-S1…MK-S7, 2026-12-16; DESIGN.md §8 "Plugins — the frame's second popup", "In packs").
// A pack is one plugin: what a person installs and removes, whole. This module reads the packs from the registry snapshot
// the window holds and the plugin list the popup read, settles the order they stand in while the popup stands, lays their
// mats on the body's grid and walks the arrow keys across what lies on them. Pure: the controller, the view and the tests
// read the same functions.

/** One object of a pack, as Plugins says it: its manifest's row. */
export interface PackObject {
  readonly type: string;
  readonly name: string;
  /** what it is, one sentence to a person (the row's `description`) */
  readonly line: string | null;
  /** what your agents can do with it (its agent half's `says`) */
  readonly agents: string | null;
  /** for one that hangs on no hook: how one comes to the desk (its row's `arrives`), said in the place of the act */
  readonly arrives: string | null;
  /** where it lies on its pack's mat, CSS px from the mat's top left; null on a mat that is one press */
  readonly place: PackPlace | null;
}

/** Why a pack isn't as it should be, in the words Installed's row said it; `attention` marks the mat's name with the
 * attention dot (one that isn't working or is held), and `ink` says the line itself in the attention ink, as the row said
 * one fieldd stopped after it kept crashing (MK-5, N21). `retry`: what Try again does — turn it off and on (`restart`), or
 * on again after fieldd stopped it (`start`); null: nothing a press mends. */
export interface PackTrouble {
  readonly line: string;
  readonly attention: boolean;
  readonly ink?: "attention";
  readonly retry: "restart" | "start" | null;
}

export interface Pack {
  readonly id: string;
  /** its plugin's title: "Essential pack", "Browser" */
  readonly title: string;
  /** what the pack is, from its manifest (or the list's summary for one this desktop doesn't have) */
  readonly line: string | null;
  readonly objects: readonly PackObject[];
  /** the grid's columns its mat asks for (`picture.columns`); 1 for one that declares no picture */
  readonly columns: 1 | 2 | 3;
  /** its manifest declares where its objects lie, so each is a press of its own */
  readonly placed: boolean;
  /** its manifest declares a picture, so its mat keeps the desk's ground until the files are there; one that declares
   * none shows its objects' names on the ready fill */
  readonly pictured: boolean;
  /** discovered and on, or held by the community switch, which is installed and off */
  readonly installed: boolean;
  /** the Essential pack: no Install, no Remove */
  readonly always: boolean;
  /** how Install and Remove are done underneath: a pack whose files are on this desktop (it came with VibeField, or one
   * being written) is turned on and off; one from the plugin list is downloaded and uninstalled */
  readonly from: "here" | "list";
  /** whether a removal reaches the person's other desktops (the shared set carries it) */
  readonly synced: boolean;
  /** listed as a community plugin */
  readonly community: boolean;
  /** false when this VibeField can't run it: the list says so, or the registry does */
  readonly runs: boolean;
  /** the newer version the list holds, for one this desktop has; null: none */
  readonly update: string | null;
  readonly trouble: PackTrouble | null;
  /** its maker, for one VibeField doesn't make and the list names; null otherwise */
  readonly madeBy: string | null;
}

/** What the packs are read from. */
export interface PacksInput {
  readonly snapshot: PluginRegistrySnapshot | null;
  readonly catalog: PluginsCatalog | null;
  /** community plugins on (a listed community pack joins only then) */
  readonly community: boolean | null;
  readonly unstarted?: UnstartedHere | undefined;
  readonly failed?: FailedHere | undefined;
}

const NONE: ReadonlySet<string> = new Set<string>();

function objectsOf(record: PluginRecord): PackObject[] {
  const places = new Map((record.picture?.places ?? []).map((place) => [place.object, place]));
  const several = record.contributions.objects.length > 1;
  return record.contributions.objects.map((object) => ({
    type: object.type,
    name: object.title,
    line: object.description ?? null,
    agents: object.agent?.says ?? null,
    arrives: object.arrives ?? null,
    place: several ? (places.get(object.type) ?? null) : null,
  }));
}

/** What an installed pack's row would have said of it, when that is not "fine" (§9 "Installed, off and Remove…"). */
function troubleOf(
  record: PluginRecord,
  listed: PluginsCatalogEntry | undefined,
  listHeld: boolean,
  notWorking: boolean,
): PackTrouble | null {
  if (record.state === "invalid" || record.state === "incompatible")
    return { line: INSTALLED_LINE.cantRun(record.title), attention: true, retry: null };
  const held = heldLine(record);
  if (held !== null) return { line: held, attention: true, retry: null };
  if (!record.enabled) return null;
  if (stoppedAfterCrashes(record))
    return {
      line: INSTALLED_LINE.stopped,
      attention: true,
      ink: "attention",
      retry: controlsHere(record) ? "start" : null,
    };
  if (notWorking)
    return {
      line: INSTALLED_LINE.broken(record.title),
      attention: true,
      retry: controlsHere(record) && record.state === "enabled" ? "restart" : null,
    };
  if (record.source === "registry" && listHeld && listed === undefined)
    return { line: INSTALLED_LINE.unlisted, attention: false, retry: null };
  return null;
}

function packOfRecord(
  record: PluginRecord,
  catalog: PluginsCatalog | null,
  notWorking: boolean,
): Pack {
  const listed = catalog?.plugins.find((entry) => entry.id === record.id);
  const listHeld = catalog !== null && catalog.checkedAt !== null;
  const objects = objectsOf(record);
  const placed = objects.length > 1 && objects.every((object) => object.place !== null);
  const fromList = record.source === "registry";
  return {
    id: record.id,
    title: record.title,
    line: record.description ?? null,
    objects,
    columns: record.picture?.columns ?? 1,
    placed,
    pictured: record.picture !== undefined,
    installed: record.enabled || record.held === "community-off",
    always: isAlwaysInstalled(record.id),
    from: fromList ? "list" : "here",
    synced: fromList || record.source === "bundled",
    community: listed?.listedAs === "community",
    runs: record.state !== "invalid" && record.state !== "incompatible",
    update:
      fromList && listed !== undefined && versionNewer(listed.latest.version, record.version)
        ? listed.latest.version
        : null,
    trouble: troubleOf(record, listed, listHeld, notWorking),
    madeBy: listed?.listedAs === "community" ? (listed.listing?.publisherName ?? null) : null,
  };
}

/** A pack this desktop doesn't have, read from the list alone: its objects by their labels, no picture. */
function packOfEntry(entry: PluginsCatalogEntry): Pack {
  const listing = entry.listing;
  return {
    id: entry.id,
    title: listing?.title ?? entry.id,
    line: listing?.summary ?? null,
    objects: (listing?.objects ?? []).map((object) => ({
      type: object.type,
      name: object.label,
      line: null,
      agents: null,
      arrives: null,
      place: null,
    })),
    columns: 1,
    placed: false,
    pictured: false,
    installed: false,
    always: false,
    from: "list",
    synced: true,
    community: entry.listedAs === "community",
    runs: entry.compatible,
    update: null,
    trouble: null,
    madeBy: entry.listedAs === "community" ? (listing?.publisherName ?? null) : null,
  };
}

/** Every pack Plugins shows: each this desktop has discovered, and each the list held offers that it doesn't — a
 * community one only while community plugins are on. Unordered: `packOrder` and `holdOrder` place them. */
export function packsOf(input: PacksInput): Pack[] {
  const { snapshot, catalog, community } = input;
  const unstarted = input.unstarted ?? NONE;
  const failed = input.failed ?? NONE;
  const records = snapshot?.plugins ?? [];
  const here = new Set(records.map((record) => record.id));
  return [
    ...records.map((record) =>
      packOfRecord(record, catalog, unstarted.has(record.id) || failed.has(record.id)),
    ),
    ...(catalog?.plugins ?? [])
      .filter((entry) => !here.has(entry.id))
      .filter((entry) => entry.listedAs !== "community" || community === true)
      .map(packOfEntry),
  ];
}

/** §8 "The order": the Essential pack; the packs you have, by name; then the ones you could add, VibeField's by name and
 * then the community's by name. */
export function packOrder(packs: readonly Pack[]): string[] {
  const rank = (pack: Pack): number => (pack.installed || pack.always ? 0 : pack.community ? 2 : 1);
  return [...packs].sort((a, b) => rank(a) - rank(b) || comparePacks(a, b)).map((pack) => pack.id);
}

/** The order while the popup stands: the one it settled as it opened, so a mat never moves under the hand — one installed
 * or removed stays where it was. A pack gone leaves its place; one that arrives later (the list read after the opening)
 * joins after the rest, in `packOrder`'s order among its fellows. */
export function holdOrder(held: readonly string[], packs: readonly Pack[]): string[] {
  const now = new Set(packs.map((pack) => pack.id));
  const kept = held.filter((id) => now.has(id));
  const had = new Set(kept);
  return [...kept, ...packOrder(packs.filter((pack) => !had.has(pack.id)))];
}

/** The packs in a held order. */
export function inOrder(packs: readonly Pack[], order: readonly string[]): Pack[] {
  const by = new Map(packs.map((pack) => [pack.id, pack]));
  return order.flatMap((id) => {
    const pack = by.get(id);
    return pack === undefined ? [] : [pack];
  });
}

// ── what is picked ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** One thing that can be picked: an object on a mat of several, or a whole mat (`object` its one object's type, or null
 * for a pack with nothing to lay, or several and no picture to place them on). */
export interface Pick {
  readonly pack: string;
  readonly object: string | null;
}

export const samePick = (a: Pick | null, b: Pick | null): boolean =>
  a !== null && b !== null && a.pack === b.pack && a.object === b.object;

/** The things a pack lays out to be picked, in its own order. */
export function thingsOf(pack: Pack): Pick[] {
  if (pack.placed) return pack.objects.map((object) => ({ pack: pack.id, object: object.type }));
  return [
    { pack: pack.id, object: pack.objects.length === 1 ? (pack.objects[0]?.type ?? null) : null },
  ];
}

/** The object a pick names, when it names one. */
export function objectOf(pack: Pack, pick: Pick): PackObject | null {
  return pick.object === null
    ? null
    : (pack.objects.find((object) => object.type === pick.object) ?? null);
}

/** §8 "Search": whether a thing holds every typed word — against an object's name and lines and its pack's name; a whole
 * mat of no one object holds its pack's name, its line and its objects' names. */
export function matches(pack: Pack, pick: Pick, query: string): boolean {
  const words = query
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word !== "");
  if (words.length === 0) return true;
  const object = objectOf(pack, pick);
  const said = (
    object === null
      ? [pack.title, pack.line ?? "", ...pack.objects.map((one) => one.name)]
      : [pack.title, object.name, object.line ?? "", object.arrives ?? "", object.agents ?? ""]
  )
    .join("\n")
    .toLowerCase();
  return words.every((word) => said.includes(word));
}

/** What is picked as the popup opens: the first thing of a pack its door named; else the first thing that can be put on a
 * desk (an image says how one comes, so the note is picked before it); else the first thing at all. */
export function firstPick(packs: readonly Pack[], asked: string | null): Pick | null {
  const named = asked === null ? undefined : packs.find((pack) => pack.id === asked);
  if (named !== undefined) return thingsOf(named)[0] ?? null;
  const all = packs.flatMap(thingsOf);
  const lays = all.find((pick) => {
    const pack = packs.find((one) => one.id === pick.pack);
    const object = pack === undefined ? null : objectOf(pack, pick);
    return object !== null && object.arrives === null;
  });
  return lays ?? all[0] ?? null;
}

// ── the grid ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The body's side padding (§8: padded 2 16 12). */
export const BODY_PAD = 16;
/** Rows of mats stand 10 apart (§8). */
export const ROW_GAP = 10;

/** How many of the grid's columns fit a popup this wide: three at 960, then two, then one. */
export function gridColumns(popupWidth: number): 1 | 2 | 3 {
  const room = popupWidth - 2 * BODY_PAD;
  const fits = (n: number): boolean => packMatSize(n as 1 | 2 | 3).w <= room;
  return fits(3) ? 3 : fits(2) ? 2 : 1;
}

/** A mat as laid: where it stands on the body (its top left, CSS px from the grid's own) and how much of its picture's
 * size it shows (`scale` below 1 on a grid narrower than the columns it asks for: it keeps its picture's shape). */
export interface LaidMat {
  readonly pack: string;
  readonly span: 1 | 2 | 3;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly scale: number;
}

/** The mats on a grid of `columns`, in order, as CSS grid lays them in row flow: one that won't fit the rest of a row
 * starts the next; a row is as tall as its tallest mat. */
export function layMats(packs: readonly Pack[], columns: 1 | 2 | 3): LaidMat[] {
  const step = PACK_MAT.COLUMN + PACK_MAT.GAP;
  const sized = packs.map((pack) => {
    const span = Math.min(pack.columns, columns) as 1 | 2 | 3;
    const asked = packMatSize(pack.columns);
    const w = packMatSize(span).w;
    const scale = w / asked.w;
    return { pack: pack.id, span, w, h: asked.h * scale, scale };
  });
  const rows: { col: number; mats: (typeof sized)[number][] }[] = [];
  let row: { col: number; mats: (typeof sized)[number][] } = { col: 0, mats: [] };
  const placed: { mat: (typeof sized)[number]; row: number; col: number }[] = [];
  for (const mat of sized) {
    if (row.col + mat.span > columns && row.mats.length > 0) {
      rows.push(row);
      row = { col: 0, mats: [] };
    }
    placed.push({ mat, row: rows.length, col: row.col });
    row.mats.push(mat);
    row.col += mat.span;
  }
  rows.push(row);
  const tops: number[] = [];
  let y = 0;
  for (const one of rows) {
    tops.push(y);
    y += Math.max(0, ...one.mats.map((mat) => mat.h)) + ROW_GAP;
  }
  return placed.map(({ mat, row: at, col }) => ({ ...mat, x: col * step, y: tops[at] ?? 0 }));
}

/** Where a thing stands on the grid, for the arrow keys: its foot's middle. */
interface Spot {
  readonly pick: Pick;
  readonly x: number;
  readonly y: number;
}

function spotsOf(packs: readonly Pack[], laid: readonly LaidMat[]): Spot[] {
  const by = new Map(packs.map((pack) => [pack.id, pack]));
  return laid.flatMap((mat) => {
    const pack = by.get(mat.pack);
    if (pack === undefined) return [];
    return thingsOf(pack).map((pick) => {
      const place = objectOf(pack, pick)?.place;
      return place === undefined || place === null || !pack.placed
        ? { pick, x: mat.x + mat.w / 2, y: mat.y + mat.h }
        : {
            pick,
            x: mat.x + (place.x + place.w / 2) * mat.scale,
            y: mat.y + (place.y + place.h) * mat.scale,
          };
    });
  });
}

export type WalkKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

/** Each key's way across the grid. */
const WAY: Readonly<Record<WalkKey, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
export const isWalkKey = (key: string): key is WalkKey =>
  key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight";

/** §8 "Keys": the nearest thing that way, across mats — of those that hold the typed words, while words are typed. Each
 * candidate is weighed by how far along the key's way it lies and, twice and more, how far across; nothing that way keeps
 * the pick. */
export function walk(
  packs: readonly Pack[],
  laid: readonly LaidMat[],
  from: Pick | null,
  key: WalkKey,
  query = "",
): Pick | null {
  const by = new Map(packs.map((pack) => [pack.id, pack]));
  const spots = spotsOf(packs, laid).filter((spot) => {
    const pack = by.get(spot.pick.pack);
    return pack !== undefined && matches(pack, spot.pick, query);
  });
  const at = spots.find((spot) => samePick(spot.pick, from)) ?? spots[0];
  if (at === undefined) return from;
  if (!samePick(at.pick, from)) return at.pick;
  const [dx, dy] = WAY[key];
  let best: Spot | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const spot of spots) {
    if (spot === at) continue;
    const ax = spot.x - at.x;
    const ay = spot.y - at.y;
    const along = ax * dx + ay * dy;
    if (along <= 8) continue;
    const across = Math.abs(ax * dy) + Math.abs(ay * dx);
    const score = along + across * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = spot;
    }
  }
  return best === null ? from : best.pick;
}
