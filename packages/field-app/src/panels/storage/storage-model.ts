import {
  type STORAGE_TILES,
  type StorageMeasurement,
  type StoragePart,
  type StorageUsageResult,
  storageTileOf,
} from "@vibefield/contracts";
import { formatBytes } from "../../format/bytes";

// SETTINGS → STORAGE, ITS ONE MODEL (DESIGN.md §8 "Settings → Storage", 2026-12-19). Pure: from `storage.usage`, the
// page's three parts (App preferences, Vault, Cache), each with its tiles, the total, the drives and their room, the
// vault's old copy, and every word a part says of itself. The grouping is the contract's one table (`storageTileOf`).
// A figure is never made up: one not yet counted is counting, one the reading could not make is unmeasured, one that
// missed some files is "at least" what it counted, and a vault whose drive is away is as last known.

/** A size as the page knows it. */
export type Figure =
  | { readonly kind: "counting" }
  | { readonly kind: "unmeasured" }
  | { readonly kind: "measured"; readonly bytes: number; readonly partial: boolean }
  /** the vault's drive is away: its last complete reading, from `vaultLast` */
  | { readonly kind: "last"; readonly bytes: number; readonly at: number };

export type TileKey<P extends StoragePart = StoragePart> = Extract<
  keyof (typeof STORAGE_TILES)[P],
  string
>;

export interface TileModel {
  readonly key: string;
  readonly bytes: number;
  readonly partial: boolean;
}

export interface PartModel {
  readonly part: StoragePart;
  readonly figure: Figure;
  /** every tile of the part the reading counted, largest first; a tile of nothing is left out */
  readonly tiles: readonly TileModel[];
}

export interface DriveModel {
  /** its display name, or null where the platform gives none */
  readonly name: string | null;
  /** its free space and whether it is low; null: not read (for the vault's drive, it is away) */
  readonly room: { readonly free: number; readonly total: number; readonly low: boolean } | null;
}

export interface StorageModel {
  /** a reading is under way and none is held / none could be made / one is held */
  readonly state: "counting" | "unavailable" | "measured";
  readonly measuredAt: number | null;
  readonly total: Figure;
  readonly parts: { readonly [P in StoragePart]: PartModel };
  /** a vault is bound (a profile with none is a developer's: every kind is the profile's) */
  readonly bound: boolean;
  /** the vault's drive is away: its block is as last known */
  readonly away: boolean;
  /** the vault and the profile share one drive: the vault is on this Mac */
  readonly together: boolean;
  readonly profileDrive: DriveModel | null;
  readonly vaultDrive: DriveModel | null;
  /** a moved vault's old copy that nothing uses */
  readonly old: { readonly bytes: number; readonly drive: string | null } | null;
  /** what an export carries: the vault and your setup; null while either is not known */
  readonly exportBytes: number | null;
  /** what a move copies, and so frees where the vault was: the vault's WHOLE folder, its cache areas included
   * (History's pages and exports, the working files the Cache part shows), the reading's vault side, every kind; null
   * where it was not counted whole. The Move row and the Move sheet say this one figure, never the Vault part alone. */
  readonly moveBytes: number | null;
  /** how the vault changed since the oldest comparable reading of the last 30 days; null where none compares */
  readonly vaultChange: { readonly bytes: number; readonly since: number } | null;
}

const PARTS: readonly StoragePart[] = ["prefs", "vault", "cache"];

type Side = "profile" | "vault";
type Source = { side: Side; rows: StorageMeasurement["categories"]; partial: boolean } | null;

function foldPart(
  part: StoragePart,
  sources: readonly { side: Side; source: Source }[],
  bound: boolean,
): { tiles: TileModel[]; missing: boolean; partial: boolean } {
  const tiles = new Map<string, { bytes: number; partial: boolean }>();
  let missing = false;
  let partial = false;
  for (const { side, source } of sources) {
    if (source === null) {
      missing = true;
      continue;
    }
    if (source.partial) partial = true;
    for (const row of source.rows) {
      const at = storageTileOf(side, row.kind, bound);
      if (at.part !== part) continue;
      const tile = tiles.get(at.tile) ?? { bytes: 0, partial: false };
      tiles.set(at.tile, { bytes: tile.bytes + row.bytes, partial: tile.partial || row.partial });
      if (row.partial) partial = true;
    }
  }
  return {
    tiles: [...tiles.entries()]
      .map(([key, tile]) => ({ key, ...tile }))
      .filter((tile) => tile.bytes > 0 || tile.partial)
      .sort((a, b) => b.bytes - a.bytes),
    missing,
    partial,
  };
}

const sum = (tiles: readonly TileModel[]): number =>
  tiles.reduce((total, tile) => total + tile.bytes, 0);

function counting(): StorageModel {
  const part = (p: StoragePart): PartModel => ({
    part: p,
    figure: { kind: "counting" },
    tiles: [],
  });
  return {
    state: "counting",
    measuredAt: null,
    total: { kind: "counting" },
    parts: { prefs: part("prefs"), vault: part("vault"), cache: part("cache") },
    bound: false,
    away: false,
    together: false,
    profileDrive: null,
    vaultDrive: null,
    old: null,
    exportBytes: null,
    moveBytes: null,
    vaultChange: null,
  };
}

/** The page, from `storage.usage` (null: none held), and whether a reading is under way. */
export function storageModelOf(usage: StorageUsageResult | null, looking: boolean): StorageModel {
  if (usage === null) {
    const model = counting();
    if (looking) return model;
    const part = (p: StoragePart): PartModel => ({
      part: p,
      figure: { kind: "unmeasured" },
      tiles: [],
    });
    return {
      ...model,
      state: "unavailable",
      total: { kind: "unmeasured" },
      parts: { prefs: part("prefs"), vault: part("vault"), cache: part("cache") },
    };
  }
  const bound = usage.vault !== undefined;
  const drive = (holds: "profile" | "vault"): DriveModel | null => {
    const volume = usage.volumes.find((v) => v.holds === holds || v.holds === "both");
    return volume === undefined ? null : { name: volume.name, room: volume.capacity };
  };
  const vaultDrive = bound ? drive("vault") : null;
  const away = bound && usage.vault === null && vaultDrive !== null && vaultDrive.room === null;
  const last = away ? (usage.vaultLast ?? null) : null;
  const profile: Source =
    usage.profile === null
      ? null
      : { side: "profile", rows: usage.profile.categories, partial: usage.profile.partial };
  const vault: Source =
    !bound || usage.vault === null || usage.vault === undefined
      ? null
      : { side: "vault", rows: usage.vault.categories, partial: usage.vault.partial };
  const sourcesOf: { readonly [P in StoragePart]: { side: Side; source: Source }[] } = bound
    ? {
        prefs: [{ side: "profile", source: profile }],
        vault: [{ side: "vault", source: vault }],
        // the vault's drive away, the cache counts this Mac's part: the drive's part waits for it
        cache: away
          ? [{ side: "profile", source: profile }]
          : [
              { side: "profile", source: profile },
              { side: "vault", source: vault },
            ],
      }
    : {
        prefs: [{ side: "profile", source: profile }],
        vault: [{ side: "profile", source: profile }],
        cache: [{ side: "profile", source: profile }],
      };
  const parts = {} as { [P in StoragePart]: PartModel };
  for (const part of PARTS) {
    const folded = foldPart(part, sourcesOf[part], bound);
    if (part === "vault" && last !== null) {
      const lastFold = foldPart(
        "vault",
        [{ side: "vault", source: { side: "vault", rows: last.categories, partial: false } }],
        bound,
      );
      parts.vault = {
        part,
        figure: { kind: "last", bytes: sum(lastFold.tiles), at: last.measuredAt },
        tiles: lastFold.tiles,
      };
      continue;
    }
    const everyMissing = sourcesOf[part].every(({ source }) => source === null);
    parts[part] = {
      part,
      figure: everyMissing
        ? { kind: "unmeasured" }
        : { kind: "measured", bytes: sum(folded.tiles), partial: folded.partial || folded.missing },
      tiles: everyMissing ? [] : folded.tiles,
    };
  }
  const old = usage.retained ?? null;
  const figures = PARTS.map((part) => parts[part].figure);
  const known = figures.filter(
    (figure): figure is Extract<Figure, { bytes: number }> =>
      figure.kind === "measured" || figure.kind === "last",
  );
  const total: Figure =
    known.length === 0
      ? { kind: "unmeasured" }
      : {
          kind: "measured",
          bytes: known.reduce((t, figure) => t + figure.bytes, 0) + (old?.bytes ?? 0),
          partial:
            known.length < figures.length ||
            known.some((figure) => figure.kind === "measured" && figure.partial),
        };
  const setup = parts.prefs.tiles.find((tile) => tile.key === "setup");
  const vaultFigure = parts.vault.figure;
  return {
    state: "measured",
    measuredAt: usage.measuredAt,
    total,
    parts,
    bound,
    away,
    together: usage.volumes.some((volume) => volume.holds === "both"),
    profileDrive: drive("profile"),
    vaultDrive,
    old,
    exportBytes:
      vaultFigure.kind === "measured" &&
      !vaultFigure.partial &&
      parts.prefs.figure.kind === "measured" &&
      !parts.prefs.figure.partial
        ? vaultFigure.bytes + (setup?.bytes ?? 0)
        : null,
    moveBytes:
      bound &&
      usage.vault !== null &&
      usage.vault !== undefined &&
      !usage.vault.partial &&
      usage.vault.categories.every((row) => !row.partial)
        ? usage.vault.bytes
        : null,
    vaultChange:
      usage.vault?.change !== null &&
      usage.vault?.change !== undefined &&
      usage.vault.comparedAt !== null
        ? { bytes: usage.vault.change, since: usage.vault.comparedAt }
        : null,
  };
}

/** The bytes a figure stands for, or null where it stands for none. */
export function figureBytes(figure: Figure): number | null {
  return figure.kind === "measured" || figure.kind === "last" ? figure.bytes : null;
}

/** A figure in the page's words: "9.5 GB", "at least 9.5 GB", "Counting…", "Couldn't measure". */
export function figureWords(figure: Figure): string {
  switch (figure.kind) {
    case "counting":
      return STORAGE_WORDS.counting;
    case "unmeasured":
      return STORAGE_WORDS.unmeasured;
    case "last":
      return formatBytes(figure.bytes);
    case "measured":
      return figure.partial
        ? figure.bytes === 0
          ? STORAGE_WORDS.unmeasured
          : `at least ${formatBytes(figure.bytes)}`
        : formatBytes(figure.bytes);
  }
}

/** A size the reading counted, said everywhere it is drawn: "at least ‹size›" where it missed some files, "Couldn't
 * measure" where it counted none of a part it could not walk (2026-12-19). */
export function sizeWordsOf(bytes: number, partial: boolean): string {
  if (!partial) return formatBytes(bytes);
  return bytes === 0 ? STORAGE_WORDS.unmeasured : `at least ${formatBytes(bytes)}`;
}

/** A drive's name in a sentence: its own, or the page's way of saying which. */
export function driveWords(drive: DriveModel | null, side: "profile" | "vault"): string {
  return drive?.name ?? (side === "profile" ? "this Mac's drive" : "your vault's drive");
}

/** When the page last measured: "Checked just now", "Checked 2 min ago", "Checked at 18:04", "Checked 14 Dec". */
export function checkedWords(at: number, now: number, prefix = "Checked"): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return `${prefix} just now`;
  if (minutes < 60) return `${prefix} ${minutes} min ago`;
  const then = new Date(at);
  const today = new Date(now);
  if (then.toDateString() === today.toDateString())
    return `${prefix} at ${then.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
  return `${prefix} ${then.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}

/** "yesterday at 18:04", "at 18:04" or "on 14 Dec at 18:04": when the vault was last checked, said in a sentence. */
export function whenWords(at: number, now: number): string {
  const then = new Date(at);
  const time = then.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const day = new Date(now);
  if (then.toDateString() === day.toDateString()) return `today at ${time}`;
  day.setDate(day.getDate() - 1);
  if (then.toDateString() === day.toDateString()) return `yesterday at ${time}`;
  return `on ${then.toLocaleDateString(undefined, { day: "numeric", month: "short" })} at ${time}`;
}

/** "up 18.8 GB since 19 Nov", "down 2 GB since …", "no change since …". */
export function changeWords(change: { bytes: number; since: number }): string {
  const since = new Date(change.since).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
  if (change.bytes === 0) return `no change since ${since}`;
  return `${change.bytes > 0 ? "up" : "down"} ${formatBytes(Math.abs(change.bytes))} since ${since}`;
}

/** A tile's names: the whole, the short one a chip and a small tile say, and the one inside a sentence. */
export interface TileWords {
  readonly name: string;
  readonly short: string;
  readonly lower: string;
  readonly line: string;
  /** the panel's closing sentence: what can be done about it, or why nothing is */
  readonly note: string | null;
  /** a tag beside its name on its panel ("Goes with an export") */
  readonly tag?: string;
}

/** The page's words (DESIGN.md §8 "Settings → Storage"). */
export const STORAGE_WORDS = {
  pageLine: "How much room VibeField takes, and what it’s for.",
  uses: "VibeField uses",
  measuring: "Measuring…",
  counting: "Counting…",
  unmeasured: "Couldn’t measure",
  notMeasured: "Not measured yet.",
  lookAgain: "Look again",
  unavailable: "Storage information is unavailable. Try again when VibeField is connected.",
  withLast: "With your vault as last checked.",
  lastKnown: "last known",
  oldCopy: (bytes: number) => `+ ${formatBytes(bytes)} old copy`,
  manage: "Manage",
  back: "Back to Storage",
  freeUp: "Free up space",
  safest: "The safest first.",
  allData: "All your data",
  exportFirst: "Export it first if you might want it again.",
  lowLine: (drive: string, free: number) => `${drive} is almost full: ${formatBytes(free)} free.`,
  lowBelow: "Below, the ways to free space, the safest first.",
  freeNow: (drive: string, free: number) => `${drive} has ${formatBytes(free)} free now.`,
  awayTitle: (drive: string) => `${drive} isn’t connected.`,
  awayLine: (when: string | null) =>
    `Your vault is on it: your boards, sparks, History and apps open again when it’s back.${when === null ? "" : ` Its size here is as last checked, ${when}.`}`,
  notConnected: (drive: string) => `Your vault is on ${drive}, which isn’t connected.`,
} as const;

/** Each part's name and its one line (the rows', and its page's head). */
export const PART_WORDS: { readonly [P in StoragePart]: { name: string; line: string } } = {
  prefs: {
    name: "App preferences",
    line: "Your settings and sign-ins, and the files your agents keep for themselves. It stays on this Mac.",
  },
  vault: {
    name: "Vault",
    line: "Your data in VibeField, in one folder: boards, sparks, History, and the apps and pages your agents publish.",
  },
  cache: {
    name: "Cache",
    line: "Previews, browser cache, temporary files and logs. Safe to clear: VibeField makes again what it needs.",
  },
};

export const TILE_WORDS: {
  readonly [P in StoragePart]: { readonly [K in TileKey<P>]: TileWords };
} = {
  prefs: {
    agents: {
      name: "Agents’ own folders",
      short: "Agents’ folders",
      lower: "agents’ own folders",
      line: "Each agent’s sign-in, its settings, and the session files it keeps for itself.",
      note: "They’re the agents’ own. VibeField reads their sessions into History and leaves the folders to them.",
    },
    setup: {
      name: "Your setup",
      short: "Your setup",
      lower: "your setup",
      tag: "Goes with an export",
      line: "Spark folders, skills, Agent Profiles, flow scripts and your settings.",
      note: "Yours: change it where it lives, in Sparks, Agents and Settings. It goes with an export.",
    },
    browser: {
      name: "Browser sign-ins and site data",
      short: "Browser data",
      lower: "browser sign-ins and site data",
      line: "What sites keep for your panes’ browsers, their sign-ins included.",
      note: "What the browsers keep only for speed is under Cache.",
    },
    own: {
      name: "VibeField’s own files",
      short: "VibeField’s files",
      lower: "VibeField’s own files",
      line: "What VibeField keeps to run here, and files left over from before your vault or an earlier version.",
      note: "Not cleared from this page.",
    },
  },
  vault: {
    history: {
      name: "History",
      short: "History",
      lower: "History",
      line: "Your agents’ sessions: the ones run here and the ones brought in.",
      note: null,
    },
    published: {
      name: "Published apps and pages",
      short: "Published",
      lower: "published apps and pages",
      line: "Every version your agents published, so their links keep working.",
      note: null,
    },
    boards: {
      name: "Boards",
      short: "Boards",
      lower: "boards",
      line: "Your boards and the pictures on them.",
      note: null,
    },
    appdata: {
      name: "App and plugin data",
      short: "App data",
      lower: "app and plugin data",
      line: "What your apps and plugins save.",
      note: null,
    },
    sparks: {
      name: "Sparks",
      short: "Sparks",
      lower: "sparks",
      line: "Your sparks’ records, crews and conversations.",
      note: null,
    },
  },
  cache: {
    browser: {
      name: "Browser cache",
      short: "Browser cache",
      lower: "browser cache",
      line: "Pages, scripts and pictures your panes’ browsers keep to open sites faster. Sign-ins stay.",
      note: null,
    },
    previews: {
      name: "Previews",
      short: "Previews",
      lower: "previews",
      line: "Pictures of your apps, pages and boards. A clear removes the ones VibeField can draw again.",
      note: null,
    },
    captured: {
      name: "Pages from History",
      short: "From History",
      lower: "pages from History",
      line: "Pages your agents made, and the copies taken from History to show them.",
      note: null,
    },
    temporary: {
      name: "Temporary files",
      short: "Temporary",
      lower: "temporary files",
      line: "What History used while bringing sessions in.",
      note: null,
    },
    logs: {
      name: "Logs and reports",
      short: "Logs",
      lower: "logs and reports",
      line: "What VibeField noted while it ran, kept for fixing problems.",
      note: null,
    },
  },
};

/** A tile's words, by its part and the contract's key for it. */
export function tileWords(part: StoragePart, key: string): TileWords {
  return (TILE_WORDS[part] as Record<string, TileWords>)[key]!;
}
