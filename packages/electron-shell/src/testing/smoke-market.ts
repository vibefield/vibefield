// MK-6 — THE PLUGINS POPUP OVER A PLUGIN LIST OF THE RUN'S OWN: `pnpm smoke:market` (desk-gates
// row 37; DESIGN.md §8 "Plugins — the frame's second popup", "In packs"; its words §9 "The plugins' words").
//
// `apps/desktop/packaging/stage-market-fixture.mjs` stages a signed plugin list as the registry
// rung will serve one (index v1 with `listing` and `featured`), on file:// and signed by keys it
// mints in memory: the example desk clock listed as VibeField's own (R1), a community dial beside
// it (no rung), their artifacts, and their pictures pinned by their hashes. It launches
// smoke:canvas with `--market` once a run, each keyed to its own copy of the list alone
// (`FIELDD_PLUGIN_REGISTRY_URL` and `_KEY`, fieldd's development seam; `FIELDD_PLUGIN_DEV_ROOTS`
// empty, so the clock comes from the list alone), and tells it by `VF_MARKET_FIXTURE` which run
// it is:
//   listed   — the list as signed;
//   tampered — one byte of the clock's artifact flipped after signing: the list verifies, the
//              download does not;
//   forged   — the same list signed by a stranger's key: nothing of it is used;
//   offline  — the list's address names no file: the read finds nothing;
//   update   — the clock installed at its first version, then the list moved to a second that
//              asks for one power more.
// Each run's rows are MARKET_ROWS, below. Since PK-9 (2026-12-16) the popup is one page of mats, a pack each, with a band
// under them and a page for each pack (§8 "In packs"), and every row drives that page: a mat by its name, its pill, the
// band's act and switch, a pack's page and its card, each by the words a person reads. The tabs, the shelf, Installed's
// rows, Updates' rows and Show on the pegboard went with MK-S7, so no row reads them. A row whose part no slice builds
// is PARKED (C36, 2026-11-14: "A gate that is red at every landing teaches people to read past red"): it is
// left out of the run's rows and said, with its reason, on the run's SMOKE_MARKET_ROWS line; none is parked since PK-9
// (PICTURES moved to smoke:canvas's own rows, `smoke-more.ts`, where the Essential pack's mat has a picture to load).
// `VF_MARKET_ROWS` narrows a run to the rows it names.
// Every popup word a row reads is held to §9's insides: no key, signature, hash, rung, registry,
// manifest, worker, process, restart, reload, repository or daemon, no address and no id (James,
// 2026-11-10 00:46Z: "a user does not care about key or custody … it is either the app runs or
// crashed").
// The rows' judgement is pure and here; the runner is smoke.ts's `--market` branch of
// runSmokeCanvas, which prints a run's `SMOKE_MARKET_ROWS {…}` line (marketRowsLine) before its
// rows and one `SMOKE_MARKET {…}` line after them.

import {
  type PluginRecord,
  type PluginRegistrySnapshot,
  type PluginsCatalog,
  PluginsCatalog as PluginsCatalogSchema,
  PluginsInstallPrepareResult,
  PluginsListResult,
  packShortName,
} from "@vibefield/contracts";
import type { BrowserWindow } from "electron";
import {
  BAND_NAME,
  BOARD_SETTLED,
  bandNames,
  handsOver,
  layRows,
  MORE,
  matAt,
  openFromPalette,
  PACKS,
  PACKS_WORDS,
  POPUP,
  type Point,
  pillAt,
  sleep,
  wordsAt,
} from "./smoke-more";
import { BOARD_PACKS, filterChosen } from "./smoke-pegboard";

/** The flag the stager passes after `--smoke-canvas`: the market's rows, not the canvas's. */
export const MARKET_FLAG = "--market";

/** The run's fixture, JSON (the stager's). */
export const MARKET_FIXTURE_ENV = "VF_MARKET_FIXTURE";

/** A part of a run's rows, by name, comma-separated, a parked row among them; unset, every row
 * of the run but the parked. */
export const MARKET_ROWS_ENV = "VF_MARKET_ROWS";

export const MARKET_RUNS = ["listed", "tampered", "forged", "offline", "update"] as const;
export type MarketRun = (typeof MARKET_RUNS)[number];

/** The pictures the stager draws for the list's listings, by their sizes (index v1 pins a spread and a still per
 * listing): a day picture and a night one differ by a pixel of width. Plugins draws no picture of a pack read from the
 * list alone (PK-9), so no row reads them; the list's format still asks them. */
export const MARKET_PICTURE = {
  spread: { day: { w: 96, h: 60 }, night: { w: 97, h: 60 } },
  still: { day: { w: 48, h: 48 }, night: { w: 49, h: 48 } },
} as const;

/** One row of a run: its name, the slice whose acts it drives (null: the lane's), and, while it
 * is parked, why (C36): out of the run's rows unless `VF_MARKET_ROWS` names it. */
export interface MarketRow {
  readonly name: string;
  readonly needs: string | null;
  readonly parked?: string;
}

// PK-9 (2026-12-16): every row drives what is built — the mats, the band, a pack's page and its card — so none waits on
// a slice and none is parked. LAY took RISE's place, after INSTALL: CARRY then reads the clock's pack on the board, which
// hangs it only while the clock is installed (the stager hands no development plugin), and REMOVE takes it away.
export const MARKET_ROWS: Readonly<Record<MarketRun, readonly MarketRow[]>> = {
  listed: [
    { name: "READ", needs: null },
    { name: "COMMUNITY-CLOSED", needs: null },
    { name: "DOOR", needs: null },
    { name: "SHELF", needs: null },
    { name: "INSTALL", needs: null },
    { name: "LAY", needs: null },
    { name: "CARRY", needs: null },
    { name: "REMOVE", needs: null },
    { name: "COMMUNITY", needs: null },
  ],
  tampered: [
    { name: "READ", needs: null },
    { name: "DOOR", needs: null },
    { name: "FAILED", needs: null },
  ],
  forged: [
    { name: "READ", needs: null },
    { name: "DOOR", needs: null },
  ],
  offline: [
    { name: "READ", needs: null },
    { name: "DOOR", needs: null },
  ],
  update: [
    { name: "SETUP", needs: null },
    { name: "COUNT", needs: null },
    { name: "UPDATE", needs: null },
  ],
};

export interface MarketObject {
  readonly type: string;
  /** its pegboard label (`tray.label`) */
  readonly label: string;
}

export interface MarketPlugin {
  readonly id: string;
  /** its title as its manifest writes it */
  readonly title: string;
  readonly version: string;
  readonly objects: readonly MarketObject[];
}

/** The update run's second list: the version it moves the clock to, the powers it asks for more,
 * and the files the row copies over the list fieldd reads. */
export interface MarketNext {
  readonly version: string;
  readonly asks: readonly string[];
  readonly index: string;
  readonly signature: string;
  readonly into: string;
  readonly intoSignature: string;
}

export interface MarketFixture {
  readonly run: MarketRun;
  /** the address fieldd was handed */
  readonly list: string;
  /** the desk clock, listed as VibeField's own */
  readonly vibefield: MarketPlugin;
  /** the dial, listed with no rung: a community plugin */
  readonly community: MarketPlugin;
  readonly featured: readonly string[];
  readonly next: MarketNext | null;
}

const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === "string");

function pluginOf(v: unknown): MarketPlugin | null {
  const p = v as Partial<MarketPlugin> | null;
  if (p === null || typeof p !== "object") return null;
  if (typeof p.id !== "string" || typeof p.title !== "string" || typeof p.version !== "string")
    return null;
  if (!Array.isArray(p.objects) || p.objects.length === 0) return null;
  const objects = p.objects.filter(
    (o): o is MarketObject => typeof o?.type === "string" && typeof o.label === "string",
  );
  if (objects.length !== p.objects.length) return null;
  return { id: p.id, title: p.title, version: p.version, objects };
}

/** The update's second list; null when there is none; undefined when it does not parse. */
function nextOf(v: unknown): MarketNext | null | undefined {
  if (v === null || v === undefined) return null;
  const n = v as Partial<MarketNext>;
  if (
    typeof n.version !== "string" ||
    !strings(n.asks) ||
    typeof n.index !== "string" ||
    typeof n.signature !== "string" ||
    typeof n.into !== "string" ||
    typeof n.intoSignature !== "string"
  )
    return undefined;
  return {
    version: n.version,
    asks: n.asks,
    index: n.index,
    signature: n.signature,
    into: n.into,
    intoSignature: n.intoSignature,
  };
}

/** The run's fixture from the environment, or why there is none: never a guess. */
export function marketFixture(
  env: NodeJS.ProcessEnv,
): { fixture: MarketFixture } | { problem: string } {
  const raw = env[MARKET_FIXTURE_ENV];
  if (raw === undefined || raw.length === 0)
    return {
      problem: `${MARKET_FLAG} without ${MARKET_FIXTURE_ENV} (packaging/stage-market-fixture.mjs stages the list)`,
    };
  let parsed: Record<string, unknown> | null;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown> | null;
  } catch {
    return { problem: `${MARKET_FIXTURE_ENV} is not JSON` };
  }
  const bad = { problem: `${MARKET_FIXTURE_ENV} is not a market fixture` };
  if (parsed === null || typeof parsed !== "object") return bad;
  const run = parsed["run"] as MarketRun;
  const list = parsed["list"];
  const featured = parsed["featured"];
  const vibefield = pluginOf(parsed["vibefield"]);
  const community = pluginOf(parsed["community"]);
  const next = nextOf(parsed["next"]);
  if (
    !MARKET_RUNS.includes(run) ||
    typeof list !== "string" ||
    vibefield === null ||
    community === null ||
    !strings(featured) ||
    next === undefined
  )
    return bad;
  if ((run === "update") !== (next !== null))
    return { problem: `${MARKET_FIXTURE_ENV}: a ${run} run with next=${JSON.stringify(next)}` };
  return { fixture: { run, list, vibefield, community, featured, next } };
}

/** The rows a run runs, the parked rows of its own it leaves out, and the names no run has. */
export interface MarketRowsPicked {
  readonly rows: readonly MarketRow[];
  readonly parked: readonly MarketRow[];
  readonly unknown: readonly string[];
}

/** The rows a run runs: its own but the parked, or, when `VF_MARKET_ROWS` is set, those of its own
 * it names, parked or not (one list for every run); a name no run has is said. Every parked row
 * of the run it does not run is handed back, for the run's line to say (C36). */
export function marketRows(run: MarketRun, env: NodeJS.ProcessEnv): MarketRowsPicked {
  const own = MARKET_ROWS[run];
  const asked = (env[MARKET_ROWS_ENV] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const known = (name: string): boolean =>
    MARKET_RUNS.some((any) => MARKET_ROWS[any].some((row) => row.name === name));
  const rows =
    asked.length === 0
      ? own.filter((row) => row.parked === undefined)
      : own.filter((row) => asked.includes(row.name));
  return {
    rows,
    parked: own.filter((row) => row.parked !== undefined && !rows.includes(row)),
    unknown: asked.filter((name) => !known(name)),
  };
}

/** The run's SMOKE_MARKET_ROWS line: the rows it runs, by name, and each parked row it leaves out
 * with its reason, so a parked row is said, never silent (C36). */
export function marketRowsLine(run: MarketRun, picked: MarketRowsPicked): string {
  const rows = picked.rows.map((row) => row.name);
  const parked = Object.fromEntries(picked.parked.map((row) => [row.name, row.parked]));
  return `SMOKE_MARKET_ROWS ${JSON.stringify({ run, rows, parked })}`;
}

/** What fieldd's list should say on each run. */
export function expectedCatalogState(run: MarketRun): "ready" | "refused" | "unreachable" {
  if (run === "forged") return "refused";
  if (run === "offline") return "unreachable";
  return "ready";
}

/** With no list held and a read that failed (§9, MK-4a's; `plugins-words.ts` NO_LIST). */
export const NO_LIST_WORDS = {
  refused: "VibeField couldn't use the plugin list · Diagnostics has the details",
  unreachable: "Offline · no plugin list yet",
} as const;

/** A held list read and current (§9 "Reading the list"; `plugins-words.ts` CATALOG_FOOT.ready), the line after the last
 * mat: "12 plugins, 31 objects · checked 14:02", a list from another day with its day, and "· community off" while the
 * community switch is. */
export const READY_FOOT =
  /^\d+ plugins?, \d+ objects? · checked (?:[A-Z][a-z]{2} \d{1,2}, )?\d{2}:\d{2}(?: · community off)?$/u;

/** The popup as READ reads it: the list's line after the last mat, and every word it shows. */
export interface PopupSeen {
  readonly line: string;
  /** every word the popup shows, as the page lays it out */
  readonly all: string;
}

/** READ: fieldd's list, and the list's line for it. What is wrong, in words. */
export function judgeRead(
  fixture: MarketFixture,
  catalog: PluginsCatalog,
  seen: PopupSeen,
): string[] {
  const problems: string[] = [];
  const want = expectedCatalogState(fixture.run);
  if (catalog.state !== want) problems.push(`fieldd's list is ${catalog.state}, not ${want}`);
  if (want === "ready") {
    if (catalog.checkedAt === null) problems.push("fieldd's list is ready with no time");
    for (const [plugin, kind] of [
      [fixture.vibefield, "vibefield"],
      [fixture.community, "community"],
    ] as const) {
      const listed = catalog.plugins.find((entry) => entry.id === plugin.id)?.listedAs;
      if (listed !== kind)
        problems.push(`${plugin.id} is listed as ${listed ?? "nothing"}, not ${kind}`);
    }
    if (JSON.stringify(catalog.featured) !== JSON.stringify(fixture.featured))
      problems.push(
        `the pick is ${JSON.stringify(catalog.featured)}, not ${JSON.stringify(fixture.featured)}`,
      );
    if (!READY_FOOT.test(seen.line))
      problems.push(
        `the list's line says "${seen.line}", not "N plugins, N objects · checked HH:MM"`,
      );
    return problems;
  }
  if (catalog.checkedAt !== null) problems.push("a list is held from a run that read none");
  const words = NO_LIST_WORDS[want];
  if (seen.line !== words) problems.push(`the list's line says "${seen.line}", not "${words}"`);
  return problems;
}

/** §9's insides (the plugins' words, its last bullet; §8 "Its words"): never read in the popup. */
export const INSIDE_WORDS = [
  "key",
  "keys",
  "signature",
  "signatures",
  "signed",
  "hash",
  "hashes",
  "rung",
  "rungs",
  "registry",
  "registries",
  "manifest",
  "sidecar",
  "custody",
  "token",
  "tokens",
  "daemon",
  "daemons",
  "worker",
  "workers",
  "process",
  "processes",
  "restart",
  "restarted",
  "reload",
  "reloaded",
  "repository",
] as const;

/** Every inside word, address and id the popup says, each with a little of what stood around it.
 * `literals` are the run's ids, object types and power ids, which a person never reads either. */
export function judgeInsideWords(text: string, literals: readonly string[]): string[] {
  const problems: string[] = [];
  const around = (at: number, length: number): string =>
    text.slice(Math.max(0, at - 30), at + length + 30).replace(/\s+/gu, " ");
  for (const word of INSIDE_WORDS) {
    const hit = new RegExp(`\\b${word}\\b`, "iu").exec(text);
    if (hit !== null)
      problems.push(`the popup says "${word}" (…${around(hit.index, word.length)}…)`);
  }
  const address = /\b(?:https?|file):\/\/\S*/iu.exec(text);
  if (address !== null) problems.push(`the popup shows an address (…${around(address.index, 8)}…)`);
  for (const literal of literals) {
    const at = text.indexOf(literal);
    if (at >= 0) problems.push(`the popup shows ${literal} (…${around(at, literal.length)}…)`);
  }
  return problems;
}

/** A refusal as main's fieldd client says it: its kind, and the plugin kind and reason
 * code fieldd put in its data. A `details` nested in the data is read too (the mgmt shape). */
export interface RefusalSeen {
  readonly kind: string | null;
  readonly pluginKind: string | null;
  readonly reasonCode: string | null;
}

export function refusalOf(error: unknown): RefusalSeen | null {
  if (!(error instanceof Error)) return null;
  const raised = error as Error & { kind?: unknown; details?: unknown };
  const details = (raised.details ?? null) as Record<string, unknown> | null;
  const inner = (details?.["details"] ?? null) as Record<string, unknown> | null;
  const field = (name: string): string | null => {
    const value = details?.[name] ?? inner?.[name];
    return typeof value === "string" ? value : null;
  };
  return {
    kind: typeof raised.kind === "string" ? raised.kind : null,
    pluginKind: field("pluginKind"),
    reasonCode: field("reasonCode"),
  };
}

/** A door that must refuse, judged by what it raised (null: it answered). Never the error's
 * message: a refusal's own words can carry an address. */
export function judgeRefused(label: string, raised: unknown, want: Partial<RefusalSeen>): string[] {
  if (raised === null) return [`${label}: answered, not refused`];
  const seen = refusalOf(raised);
  if (seen === null) return [`${label}: failed with no refusal of fieldd's`];
  const problems: string[] = [];
  for (const name of ["kind", "pluginKind", "reasonCode"] as const) {
    const wanted = want[name];
    if (wanted !== undefined && seen[name] !== wanted)
      problems.push(`${label}: refused with ${name} ${seen[name]}, not ${wanted}`);
  }
  return problems;
}

/** A row fieldd lists from the plugin list: installed, on, at its version. */
export function judgeListedRow(
  snapshot: PluginRegistrySnapshot,
  id: string,
  version: string,
): string[] {
  const row: PluginRecord | undefined = snapshot.plugins.find((r) => r.id === id);
  if (row === undefined) return [`${id}: no row`];
  const problems: string[] = [];
  if (row.source !== "registry") problems.push(`${id}: its row is ${row.source}, not registry`);
  if (row.state !== "enabled" || !row.enabled)
    problems.push(
      `${id}: ${row.state}${row.lastError ? ` (${row.lastError.kind})` : ""}, not enabled`,
    );
  if (row.version !== version) problems.push(`${id}: at ${row.version}, not ${version}`);
  return problems;
}

/** Nothing of the plugin was installed. */
export function judgeAbsent(snapshot: PluginRegistrySnapshot, id: string): string[] {
  return snapshot.plugins.some((r) => r.id === id) ? [`${id}: a row stands, installed`] : [];
}

/** One mat as a person reads it: its name (", not installed" after a pack's name for one you don't have, as assistive
 * tech hears it), the words of its pill (null: none), and whether typed words dimmed it. */
export interface MatSeen {
  readonly name: string;
  readonly pill: string | null;
  readonly dim: boolean;
}

/** The packs in the order they stand, and where the community tile stands among the body's tiles. */
export interface ShelfSeen {
  readonly mats: readonly MatSeen[];
  /** where "Community plugins" stands among the body's tiles: its index, or -1 */
  readonly communityTile: number;
  readonly tiles: number;
}

/** A mat's name read back into its pack's title and whether you have it. */
export function packOfMat(name: string): { readonly title: string; readonly installed: boolean } {
  const not = name.endsWith(PACKS_WORDS.notInstalled);
  return {
    title: not ? name.slice(0, -PACKS_WORDS.notInstalled.length) : name,
    installed: !not,
  };
}

/** SHELF (and COMMUNITY): the Essential pack's mat first; every pack you have before every one you don't; VibeField's own
 * listed pack on its mat with Install in its pill until it is installed; the community pack only while community plugins
 * are on, and then after VibeField's; the community tile at the order's end. */
export function judgeShelf(
  fixture: MarketFixture,
  shelf: ShelfSeen,
  communityOn: boolean,
): string[] {
  const problems: string[] = [];
  const mats = shelf.mats.map((mat) => ({ ...mat, ...packOfMat(mat.name) }));
  if (mats[0]?.title !== PACKS_WORDS.essential)
    problems.push(`the first mat is ${mats[0]?.title ?? "nothing"}, not the Essential pack`);
  const lastHad = mats.map((m) => m.installed).lastIndexOf(true);
  const firstNot = mats.findIndex((m) => !m.installed);
  if (firstNot >= 0 && lastHad > firstNot)
    problems.push(
      `${mats[firstNot]?.title}, which you don't have, stands before ${mats[lastHad]?.title}, which you do`,
    );
  const own = mats.findIndex((m) => m.title === fixture.vibefield.title);
  const theirs = mats.findIndex((m) => m.title === fixture.community.title);
  const ownMat = mats[own];
  if (ownMat === undefined) problems.push(`${fixture.vibefield.title} has no mat`);
  else {
    if (ownMat.installed) problems.push(`${fixture.vibefield.title} stands installed`);
    if (ownMat.pill !== PACKS_WORDS.install)
      problems.push(
        `${fixture.vibefield.title}'s pill says ${JSON.stringify(ownMat.pill)}, not ${PACKS_WORDS.install}`,
      );
  }
  if (!communityOn && theirs >= 0)
    problems.push(`${fixture.community.title} has a mat while community plugins are off`);
  if (communityOn && theirs < 0)
    problems.push(`${fixture.community.title} has no mat with community plugins on`);
  if (communityOn && theirs >= 0 && own > theirs)
    problems.push("a community pack stands before VibeField's");
  if (shelf.communityTile !== shelf.tiles - 1)
    problems.push(
      `"Community plugins" stands at ${shelf.communityTile} of ${shelf.tiles}, not at the end`,
    );
  return problems;
}

/** SHELF's search: the words typed are an object's name; the band names it (the first match is picked) and its pack's
 * mat stands undimmed. */
export function judgeSearch(plugin: MarketPlugin, band: string | null, shelf: ShelfSeen): string[] {
  const object = plugin.objects[0];
  if (object === undefined) return [];
  const problems: string[] = [];
  if (band !== object.label)
    problems.push(`"${object.label}" picked ${JSON.stringify(band)}, not ${object.label}`);
  const mat = shelf.mats.find((m) => packOfMat(m.name).title === plugin.title);
  if (mat === undefined) problems.push(`"${object.label}" left ${plugin.title} no mat`);
  else if (mat.dim) problems.push(`"${object.label}" dimmed ${plugin.title}'s mat`);
  return problems;
}

/** INSTALL's card: what the pack adds by its objects' names, that it asks for nothing beyond drawing them, and where it
 * installs (one desktop: this one). */
export function judgeCard(plugin: MarketPlugin, words: string): string[] {
  const said = words.replace(/\s+/gu, " ");
  const problems: string[] = [];
  for (const want of [
    ...plugin.objects.map((o) => o.label),
    "Nothing beyond drawing its own objects",
  ])
    if (!said.includes(want)) problems.push(`the card does not say "${want}"`);
  if (!/It installs on this (?:Mac|PC)\./u.test(said))
    problems.push("the card does not say where it installs");
  return problems;
}

/** REMOVE's question (§9 "In packs", "Removing"): it names the pack, the one desktop it goes from (a fresh run's roster
 * holds one), and that the ones on your desks stay and draw as missing. */
export function judgeRemoveAsk(title: string, words: string): string[] {
  const said = words.replace(/\s+/gu, " ");
  const problems: string[] = [];
  if (!said.includes(`Remove ${title}?`))
    problems.push(`the question does not ask "Remove ${title}?"`);
  if (!/It goes from this (?:Mac|PC)\./u.test(said))
    problems.push("the question does not say it goes from this desktop alone");
  if (!said.includes("draw as missing"))
    problems.push("the question does not say the ones on your desks draw as missing");
  return problems;
}

/** CARRY: Plugins as More in Plugins… opened it from the board on a pack — the band's name, the mat pressed (picked), and
 * whether the board folded. */
export interface CarrySeen {
  readonly band: string | null;
  readonly pressed: string | null;
  readonly folded: boolean;
}

export function judgeCarry(seen: CarrySeen, title: string, label: string): string[] {
  const problems: string[] = [];
  if (seen.band !== label)
    problems.push(
      `Plugins opened from ${title} with the band on ${JSON.stringify(seen.band)}, not ${label}`,
    );
  if (seen.pressed !== null && packOfMat(seen.pressed).title !== title)
    problems.push(`Plugins opened from ${title} with ${seen.pressed} picked`);
  if (!seen.folded) problems.push("the board did not fold as More in Plugins opened Plugins");
  return problems;
}

// ── the driver ────────────────────────────────────────────────────────────────────────────────

export interface MarketDriver {
  readonly win: BrowserWindow;
  readonly fixture: MarketFixture;
  readonly rows: readonly MarketRow[];
  /** a request over main's fieldd client (smoke.ts hands `opts.handle.client`'s, as its other
   * branches do), never the window's */
  readonly request: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
  /** copies a file over another (the update run's second list): the runner's, so this module
   * writes nothing */
  readonly copy: (from: string, to: string) => void;
  readonly shotDir: string | undefined;
  readonly say: (line: string) => void;
}

const POPUP_OPEN = `document.querySelector(${JSON.stringify(POPUP)}) !== null`;
const POPUP_SHUT = `document.querySelector(${JSON.stringify(POPUP)}) === null`;
const PALETTE_OPEN = `document.querySelector(".vf-palette-layer[data-visible]") !== null`;
const ME_OPEN = `document.querySelector(".vf-me[data-open]") !== null`;
/** Item 646 (2026-11-21): what the window was when a row threw, read once in its catch: the desk's generation,
 * mount and status, which of the popup, the palette and the Me menu stand, and the focused element by its tag
 * and first class. Facts of the chrome only, never an object's text. */
const WINDOW_FACTS = `(() => {
  const d = globalThis.__vfDesk;
  const a = document.activeElement;
  const first = a === null ? "" : String(a.className ?? "").split(" ")[0];
  return JSON.stringify({
    generation: d?.generation ?? null,
    mount: d?.mount ?? null,
    desk: d?.status?.().state ?? null,
    popup: ${POPUP_OPEN},
    palette: ${PALETTE_OPEN},
    me: ${ME_OPEN},
    focus: a === null ? null : a.tagName + (first === "" ? "" : "." + first),
  });
})()`;
/** Which desk stands: the door's document generation and its mount within it (-1: no door). */
interface DeskAt {
  readonly generation: number;
  readonly mount: number;
}
/** Item 652 (2026-11-21), PK-9: what the popup showed when a row on its acts threw: the page that stands (its name), the
 * band's name, and the mats by their names, the picked one marked. */
const POPUP_FACTS = `(() => {
  const pop = document.querySelector(${JSON.stringify(POPUP)});
  if (pop === null) return JSON.stringify(null);
  return JSON.stringify({
    page: pop.querySelector(".vf-pack-page h2")?.textContent ?? null,
    band: ${BAND_NAME},
    mats: [...pop.querySelectorAll(".vf-pack-slot > .vf-pack-mat")].map(
      (m) => (m.getAttribute("aria-label") ?? "") + (m.getAttribute("aria-pressed") === "true" ? " (picked)" : ""),
    ),
  });
})()`;
/** The community tile's switch, by its name. */
const COMMUNITY_SWITCH = `${PACKS} [role="switch"][aria-label="Community plugins"]`;
/** Item 652 (2026-11-21): the community tile's switch when COMMUNITY threw: on, and whether it takes
 * a press. */
const SWITCH_FACTS = `(() => {
  const s = document.querySelector(${JSON.stringify(COMMUNITY_SWITCH)});
  if (s === null) return JSON.stringify(null);
  return JSON.stringify({
    checked: s.getAttribute("aria-checked"),
    disabled: s.disabled === true || s.getAttribute("aria-disabled") === "true",
  });
})()`;

/** The popup read whole: the list's line, its words, the band's name, and the mats in their order with the community
 * tile's place among the body's tiles. */
const POPUP_READ = `(() => {
  const pop = document.querySelector(${JSON.stringify(POPUP)});
  if (pop === null) return null;
  const text = (el) => (el?.textContent ?? "").replace(/\\s+/gu, " ").trim();
  const body = pop.querySelector(${JSON.stringify(`[aria-label="${PACKS_WORDS.body}"]`)});
  const tiles = body === null ? [] : [...body.children];
  const mats = tiles.flatMap((tile) => {
    const mat = [...tile.children].find((c) => c.classList.contains("vf-pack-mat"));
    if (mat === undefined) return [];
    const pill = [...tile.children].find((c) => c.classList.contains("vf-pack-pill"));
    return [{ name: mat.getAttribute("aria-label") ?? "", pill: pill === undefined ? null : text(pill), dim: mat.getAttribute("data-dim") === "true" }];
  });
  return {
    line: text(pop.querySelector('.vf-pack-list-line [role="status"]')),
    all: pop.innerText,
    band: ${BAND_NAME},
    shelf: { mats, communityTile: tiles.findIndex((t) => t.hasAttribute("data-community-tile")), tiles: tiles.length },
  };
})()`;

interface PopupRead extends PopupSeen {
  readonly band: string | null;
  readonly shelf: ShelfSeen;
}

/** An expression: a pack's page stands, named `title`, and says `words` (its act, its Remove). */
const pageSays = (title: string, words: readonly string[]): string => `(() => {
  const page = document.querySelector(${JSON.stringify(`${POPUP} .vf-pack-page`)});
  if (page === null || page.querySelector("h2")?.textContent !== ${JSON.stringify(title)}) return false;
  const said = (page.innerText ?? "").replace(/\\s+/gu, " ");
  return ${JSON.stringify(words)}.every((w) => said.includes(w));
})()`;

/** An expression: the popup says these words, its spaces folded. */
const saysIn = (words: string): string =>
  `(document.querySelector(${JSON.stringify(POPUP)})?.innerText ?? "").replace(/\\s+/gu, " ").includes(${JSON.stringify(words)})`;

/** An expression: the community tile's switch, its centre scrolled into sight; null while none stands. */
const COMMUNITY_SWITCH_AT = `(() => {
  const s = document.querySelector(${JSON.stringify(COMMUNITY_SWITCH)});
  if (s === null) return null;
  s.scrollIntoView({ block: "nearest" });
  const r = s.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
})()`;

/** An expression: the name of the mat picked (pressed), or null. */
const PICKED_MAT = `document.querySelector(${JSON.stringify(`${PACKS} .vf-pack-mat[aria-pressed="true"]`)})?.getAttribute("aria-label") ?? null`;

/** An expression: the field holds the keyboard. */
const FIELD_FOCUSED = `document.activeElement === document.querySelector(${JSON.stringify(`${POPUP} input`)})`;

/** An expression: the mat named `name` stands among the packs. */
const matNamed = (name: string): string =>
  `[...document.querySelectorAll(${JSON.stringify(`${PACKS} .vf-pack-mat`)})].some((m) => m.getAttribute("aria-label") === ${JSON.stringify(name)})`;

/** §7's statement, word for word (§9 "Community plugins"; trust-and-distribution §7). */
const STATEMENT =
  "Community plugins run with the app's access. VibeField reviews the first listing and rebuilds every version from source; nothing isolates their code from yours.";

/** The market's rows for one run. The problems, each in words, and what each row saw. */
export async function marketRunRows(
  d: MarketDriver,
): Promise<{ problems: string[]; facts: Record<string, unknown> }> {
  const { fixture } = d;
  const hands = handsOver(d.win, d.shotDir);
  const { js, until, key } = hands;
  const problems: string[] = [];
  const facts: Record<string, unknown> = {};
  const installed = fixture.vibefield;
  const firstObject = installed.objects[0] as MarketObject;
  const literals = [
    fixture.vibefield.id,
    fixture.community.id,
    ...fixture.vibefield.objects.map((o) => o.type),
    ...fixture.community.objects.map((o) => o.type),
    ...(fixture.next?.asks ?? []),
    fixture.list,
  ];

  // fieldd's answers, parsed, never cast
  const plugins = async (): Promise<PluginRegistrySnapshot> =>
    PluginsListResult.parse(await d.request("plugins.list"));
  /** fieldd's list polled until `holds`; the snapshot either way, for the judge to say what
   * stands */
  const pluginsUntil = async (
    holds: (snapshot: PluginRegistrySnapshot) => boolean,
    timeoutMs: number,
  ): Promise<PluginRegistrySnapshot> => {
    const deadline = Date.now() + timeoutMs;
    let snapshot = await plugins();
    while (!holds(snapshot) && Date.now() < deadline) {
      await sleep(200);
      snapshot = await plugins();
    }
    return snapshot;
  };
  /** fieldd's list once a commit's record has reached it: the commit door can answer before it
   * has (`PluginsInstallResult`'s note), so a row read once could flake */
  const listedUntil = (id: string, version: string): Promise<PluginRegistrySnapshot> =>
    pluginsUntil(
      (s) => s.plugins.some((r) => r.id === id && r.version === version && r.enabled),
      20_000,
    );
  /** fieldd's list once an uninstall's row has left it, as REMOVE waits */
  const goneUntil = (id: string): Promise<PluginRegistrySnapshot> =>
    pluginsUntil((s) => !s.plugins.some((r) => r.id === id), 20_000);
  const catalog = async (): Promise<PluginsCatalog> =>
    PluginsCatalogSchema.parse(await d.request("plugins.catalog.get", {}));
  /** what a door raised, or null when it answered */
  const raisedBy = async (method: string, params: Record<string, unknown>): Promise<unknown> => {
    try {
      await d.request(method, params);
      return null;
    } catch (error) {
      return error;
    }
  };
  const prepare = async (id: string) =>
    PluginsInstallPrepareResult.parse(await d.request("plugins.install.prepare", { id }));

  // the popup, read and driven
  const swept = new Set<string>();
  const read = async (label: string): Promise<PopupRead> => {
    const seen = await js<PopupRead | null>(POPUP_READ);
    if (seen === null) throw new Error(`${label}: the popup is not open`);
    for (const p of judgeInsideWords(seen.all, literals)) {
      if (swept.has(p)) continue;
      swept.add(p);
      problems.push(`${label} WORDS: ${p}`);
    }
    return seen;
  };
  /** Plugins opened by the palette's act, its read on open awaited (`openFromPalette`) */
  const open = (act: "plugins" | "plugins-updates" = "plugins"): Promise<void> =>
    openFromPalette(hands, act);
  const fold = async (): Promise<void> => {
    for (let i = 0; i < 3 && !(await js<boolean>(POPUP_SHUT)); i += 1) await key("Escape");
    await until("the popup folded", 5_000, POPUP_SHUT);
  };
  const pressIn = async (scope: string, words: readonly string[], label: string): Promise<void> => {
    if (!(await hands.pressWords(scope, words)))
      throw new Error(`${label}: no ${words.join(" / ")} in the popup`);
  };
  const pressPoint = async (expression: string, label: string): Promise<void> => {
    // 2026-11-30: measured once it holds still, as `pressWords` measures (smoke-more.ts `atRest`)
    const at = await hands.atRest(expression);
    if (at === null) throw new Error(label);
    await hands.press(at);
  };
  /** a mat pressed by its name, and the band naming what it picked */
  const pick = async (plugin: MarketPlugin, object: MarketObject): Promise<void> => {
    await pressPoint(matAt(plugin.title), `no mat named ${plugin.title} among the packs`);
    await until(`the band on ${object.label}`, 5_000, bandNames(object.label));
  };
  /** a wait that answers whether it held, never throws, polled across the window coming back (a read while the document
   * is replaced fails, and is no answer) */
  const heldAcross = async (
    label: string,
    timeoutMs: number,
    expression: string,
  ): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if ((await js<unknown>(expression).catch(() => false)) === true) return true;
      await sleep(200);
    }
    d.say(`SMOKE_MARKET_WAIT ${fixture.run} ${JSON.stringify({ label, timeoutMs })}`);
    return false;
  };

  // the desk under it
  const census = (): Promise<Record<string, number>> => js("globalThis.__vfDesk.census()");
  // A plugin new to the window's realm reopens the board on a new engine (DK-9's GENERATION move), whose
  // desk counts its mounts from 0 again, so a remount is the door's generation or its mount moved, never
  // the mount alone grown (item 651, 2026-11-21)
  const mount = (): Promise<DeskAt> =>
    js(
      "({ generation: globalThis.__vfDesk?.generation ?? -1, mount: globalThis.__vfDesk?.mount ?? -1 })",
    );
  const remounted = (label: string, from: DeskAt): Promise<void> =>
    until(
      `${label} (the desk from generation ${from.generation}, mount ${from.mount})`,
      30_000,
      `(() => {
        const d = globalThis.__vfDesk;
        if (d === undefined || d.status().state !== "ready") return false;
        return d.generation !== ${from.generation} || d.mount !== ${from.mount};
      })()`,
    );
  const drawsAs = async (type: string): Promise<unknown> =>
    (await js<{ state: unknown }>(`globalThis.__vfDesk.words(${JSON.stringify(type)})`)).state;

  const rows: Record<string, () => Promise<void>> = {
    // the read on open: the palette's Plugins…, fieldd's list, the list's line for it after the last mat
    READ: async () => {
      await open();
      const seen = await read("READ");
      const held = await catalog();
      problems.push(...judgeRead(fixture, held, seen).map((p) => `READ: ${p}`));
      facts["READ"] = { state: held.state, line: seen.line, entries: held.plugins.length };
      await hands.shoot(`mk-6-market-${fixture.run}-read.png`);
      await fold();
    },
    // fieldd refuses a community install while community plugins are off, before it fetches
    // anything past the list (MK-2c)
    "COMMUNITY-CLOSED": async () => {
      const raised = await raisedBy("plugins.install.prepare", { id: fixture.community.id });
      problems.push(
        ...judgeRefused("COMMUNITY-CLOSED", raised, {
          kind: "PRECONDITION_FAILED",
          pluginKind: "PLUGIN_CAPABILITY_DENIED",
          reasonCode: "COMMUNITY_SWITCH_CLOSED",
        }),
        ...judgeAbsent(await plugins(), fixture.community.id).map((p) => `COMMUNITY-CLOSED: ${p}`),
      );
      facts["COMMUNITY-CLOSED"] = refusalOf(raised);
    },
    // the install card's doors (MK-O2B) over the run's list: what each run's list allows
    DOOR: async () => {
      if (fixture.run !== "listed") {
        const raised = await raisedBy("plugins.install.prepare", { id: installed.id });
        const want =
          fixture.run === "offline"
            ? { kind: "UNAVAILABLE", pluginKind: "PLUGIN_SOURCE_UNAVAILABLE" }
            : { kind: "PRECONDITION_FAILED", pluginKind: "PLUGIN_ARTIFACT_MISMATCH" };
        problems.push(
          ...judgeRefused("DOOR", raised, want),
          ...judgeAbsent(await plugins(), installed.id).map((p) => `DOOR: ${p}`),
        );
        facts["DOOR"] = refusalOf(raised);
        return;
      }
      // prepared, then thrown away: nothing installed
      const first = await prepare(installed.id);
      const named = `${first.record.id}@${first.record.version}`;
      if (named !== `${installed.id}@${installed.version}`)
        problems.push(`DOOR: the card's row is ${named}, not ${installed.id}@${installed.version}`);
      problems.push(
        ...judgeAbsent(await plugins(), installed.id).map((p) => `DOOR prepared: ${p}`),
      );
      const discarded = (await d.request("plugins.install.discard", {
        candidate: first.candidate,
      })) as { discarded?: unknown };
      if (discarded.discarded !== true) problems.push("DOOR: the discard held nothing");
      problems.push(
        ...judgeAbsent(await plugins(), installed.id).map((p) => `DOOR discarded: ${p}`),
      );
      // prepared and installed: its row, and the desk drawing its kind
      const from = await mount();
      const second = await prepare(installed.id);
      await d.request("plugins.install.commit", { candidate: second.candidate });
      problems.push(
        ...judgeListedRow(
          await listedUntil(installed.id, installed.version),
          installed.id,
          installed.version,
        ).map((p) => `DOOR installed: ${p}`),
      );
      await remounted("the desk remounted with the clock's kind", from);
      const state = await drawsAs(firstObject.type);
      if (state !== null)
        problems.push(`DOOR: the desk draws ${firstObject.type} as ${String(state)}`);
      // removed again, its data kept
      await d.request("plugins.uninstall", { id: installed.id });
      problems.push(
        ...judgeAbsent(await goneUntil(installed.id), installed.id).map(
          (p) => `DOOR removed: ${p}`,
        ),
      );
      facts["DOOR"] = { discarded: discarded.discarded, installed: true, removed: true };
    },
    // the mats: the Essential pack first, the packs you have before the ones you don't, VibeField's own with Install in
    // its pill, no community pack while community plugins are off, the community tile last; then an object's name typed
    // picks it and leaves its pack's mat undimmed (MK-D4; PK-9)
    SHELF: async () => {
      await open();
      const seen = await read("SHELF");
      problems.push(...judgeShelf(fixture, seen.shelf, false).map((p) => `SHELF: ${p}`));
      // the caret stands in the field as the popup opens
      for (const character of firstObject.label) await key(character, [], true);
      await until(
        `the field holding "${firstObject.label}"`,
        5_000,
        `document.querySelector(${JSON.stringify(`${POPUP} input`)})?.value === ${JSON.stringify(firstObject.label)}`,
      );
      await until(`the band on ${firstObject.label}`, 5_000, bandNames(firstObject.label)).catch(
        () => undefined,
      );
      const searched = await read("SHELF search");
      problems.push(
        ...judgeSearch(installed, searched.band, searched.shelf).map((p) => `SHELF: ${p}`),
      );
      facts["SHELF"] = { shelf: seen.shelf, band: searched.band };
      await fold();
    },
    // Install from the pack's pill: its page, and the card in the act's place; Cancel throws the download away; ↵ in the
    // field asks again and ↵ on the card installs it; the page then offers Put one on the desk and Remove this pack…
    INSTALL: async () => {
      await open();
      await pressPoint(
        pillAt(installed.title, PACKS_WORDS.install),
        `no Install in ${installed.title}'s pill`,
      );
      const question = `Install ${installed.title}?`;
      await until("the install card", 20_000, saysIn(question));
      const card = await read("INSTALL card");
      problems.push(...judgeCard(installed, card.all).map((p) => `INSTALL: ${p}`));
      await hands.shoot("mk-6-market-card.png");
      await pressIn(POPUP, ["Cancel"], "INSTALL");
      await until("the act says Install again", 5_000, `!(${saysIn(question)})`);
      problems.push(
        ...judgeAbsent(await plugins(), installed.id).map((p) => `INSTALL cancelled: ${p}`),
      );
      // Cancel hands the field the keyboard; on a page ↵ there presses the page's act, and on the card its Install
      await until("the field holding the keyboard", 5_000, FIELD_FOCUSED);
      const from = await mount();
      await key("Return");
      await until("the install card again", 20_000, saysIn(question));
      await key("Return");
      const done = await heldAcross(
        "the page offering Put one on the desk",
        30_000,
        pageSays(installed.title, [PACKS_WORDS.lay, PACKS_WORDS.remove]),
      );
      if (!done)
        problems.push(
          `INSTALL: ${installed.title}'s page did not offer ${PACKS_WORDS.lay} and ${PACKS_WORDS.remove}`,
        );
      problems.push(
        ...judgeListedRow(
          await listedUntil(installed.id, installed.version),
          installed.id,
          installed.version,
        ).map((p) => `INSTALL: ${p}`),
      );
      await remounted("the desk remounted with the clock's kind", from);
      await read("INSTALL installed");
      facts["INSTALL"] = { installed: true, page: done };
      await fold();
    },
    // Put one on the desk from the pack's mat: folded, laid in the middle of the view, selected, ⌘Z; over Godview, Canvas
    // first (PK-9; it read RISE, Show on the pegboard, which went with the tabs)
    LAY: async () => {
      problems.push(
        ...(await layRows({
          win: d.win,
          shotDir: d.shotDir,
          say: d.say,
          title: installed.title,
          object: firstObject,
          openPlugins: () => open(),
        })),
      );
    },
    // More in Plugins… opens Plugins with the board's chosen pack's object picked (MK-S1, MK-S7, 2026-12-16; it opened
    // Discover on the board's category, item 433): the board raised and its slide done (its header band fades in over the
    // slide's last 40 %, so a press before then lands on the dimmed desk), then on All and then on the installed clock's
    // pack, by the words on its filter, each press waited on (a board already on that pack would prove nothing), More in
    // Plugins pressed at the band's right end (BD-2, 2026-12-05), and the popup read once the band names what it picked:
    // the clock's object, on the clock's mat, the board folded
    CARRY: async () => {
      const pack = packShortName(installed.title);
      await hands.pressAt(".vf-line-create");
      await until("the board's slide done", 10_000, BOARD_SETTLED);
      await sleep(350); // the band's fade, the bar's 240 ms (MORE's settled)
      if (!(await hands.pressWords(".vf-pegboard-track", [BOARD_PACKS.all])))
        throw new Error("the board offers no All");
      await until("the board on All", 5_000, filterChosen(BOARD_PACKS.all));
      if (!(await hands.pressWords(".vf-pegboard-track", [pack])))
        throw new Error(`the board offers no ${pack}`);
      await until(`the board on ${pack}`, 5_000, filterChosen(pack));
      if (!(await hands.pressWords(".vf-pegboard", [MORE.words])))
        throw new Error("no More in Plugins at the header band's right end");
      await until("Plugins open from More in Plugins", 5_000, POPUP_OPEN);
      await until(`the band naming what it picked`, 5_000, `${BAND_NAME} !== null`).catch(
        () => undefined,
      );
      const seen: CarrySeen = {
        band: await js<string | null>(BAND_NAME),
        pressed: await js<string | null>(PICKED_MAT),
        folded: await js<boolean>("globalThis.__vfDesk.pegboard()?.anchor.open !== true"),
      };
      problems.push(
        ...judgeCarry(seen, installed.title, firstObject.label).map((p) => `CARRY: ${p}`),
      );
      facts["CARRY"] = { pack, ...seen };
      await hands.shoot("mk-6-market-carry.png");
      await fold();
    },
    // Remove this pack… on its page asks one question; Remove takes the row away, the clock left on the desk draws as
    // missing, and the pack's mat stands again as one you don't have
    REMOVE: async () => {
      const onDesk = (await census())[firstObject.type] ?? 0;
      await open();
      await pick(installed, firstObject);
      await pressIn(POPUP, [PACKS_WORDS.details], "REMOVE");
      await until(
        `${installed.title}'s page`,
        5_000,
        pageSays(installed.title, [PACKS_WORDS.remove]),
      );
      await pressIn(POPUP, [PACKS_WORDS.remove], "REMOVE");
      await until("Remove's question", 5_000, saysIn(`Remove ${installed.title}?`));
      // the question says "all your desktops" until the roster answers (`removeQuestion`): asked for, then judged as it is
      await until("the question naming one desktop", 5_000, saysIn("It goes from this ")).catch(
        () => undefined,
      );
      const asked = await read("REMOVE question");
      problems.push(...judgeRemoveAsk(installed.title, asked.all).map((p) => `REMOVE: ${p}`));
      await hands.shoot("mk-6-market-remove.png");
      await pressIn(`${POPUP} .vf-pack-sure`, ["Remove"], "REMOVE");
      const gone = await goneUntil(installed.id);
      problems.push(...judgeAbsent(gone, installed.id).map((p) => `REMOVE: ${p}`));
      if (onDesk > 0)
        await until(
          "the clock on the desk drawn as missing",
          30_000,
          `globalThis.__vfDesk.words(${JSON.stringify(firstObject.type)}).state !== null`,
        );
      const back = await heldAcross(
        `${installed.title}'s mat as one you don't have`,
        10_000,
        matNamed(`${installed.title}${PACKS_WORDS.notInstalled}`),
      );
      if (!back) problems.push(`REMOVE: ${installed.title}'s mat did not stand as not installed`);
      facts["REMOVE"] = { onDesk, back };
      await fold();
    },
    // the community tile's switch asks, in place, with §7's statement (this run's root is a fresh
    // desktop, so O3-D's shown-here mark has not been set); the dial's mat then joins the packs after
    // VibeField's, and fieldd prepares it
    COMMUNITY: async () => {
      await open();
      await pressPoint(COMMUNITY_SWITCH_AT, "no switch on the community tile");
      await until("Turn on community plugins?", 5_000, saysIn("Turn on community plugins?"));
      const asked = await read("COMMUNITY ask");
      if (!asked.all.replace(/\s+/gu, " ").includes(STATEMENT))
        problems.push("COMMUNITY: the ask does not say §7's statement word for word");
      await pressIn(POPUP, ["Turn on community plugins"], "COMMUNITY");
      await until(
        "the dial's mat",
        20_000,
        matNamed(`${fixture.community.title}${PACKS_WORDS.notInstalled}`),
      );
      const seen = await read("COMMUNITY on");
      problems.push(...judgeShelf(fixture, seen.shelf, true).map((p) => `COMMUNITY: ${p}`));
      const prepared = await prepare(fixture.community.id);
      await d.request("plugins.install.discard", { candidate: prepared.candidate });
      facts["COMMUNITY"] = { shelf: seen.shelf };
      await fold();
    },
    // a download that does not match the list: plain words on the pack's page, a way to try again, nothing installed
    FAILED: async () => {
      await open();
      await pressPoint(
        pillAt(installed.title, PACKS_WORDS.install),
        `no Install in ${installed.title}'s pill`,
      );
      const words = `VibeField didn't install ${installed.title}. Nothing changed.`;
      await until("the failed install's words", 20_000, saysIn(words));
      await read("FAILED");
      if ((await js<Point | null>(wordsAt(POPUP, ["Try again"]))) === null)
        problems.push("FAILED: no Try again");
      problems.push(...judgeAbsent(await plugins(), installed.id).map((p) => `FAILED: ${p}`));
      facts["FAILED"] = { said: true };
      await fold();
    },
    // the update run: the clock installed at its first version through the doors, then the list
    // moved on (its second, signed by the same key, copied over the one fieldd reads)
    SETUP: async () => {
      const next = fixture.next as MarketNext;
      const from = await mount();
      const prepared = await prepare(installed.id);
      await d.request("plugins.install.commit", { candidate: prepared.candidate });
      problems.push(
        ...judgeListedRow(
          await listedUntil(installed.id, installed.version),
          installed.id,
          installed.version,
        ).map((p) => `SETUP: ${p}`),
      );
      // the install reopens the board on a new engine; COUNT's palette waits until that desk stands
      // (item 651, 2026-11-21)
      await remounted("the desk remounted with the clock's kind", from);
      d.copy(next.signature, next.intoSignature);
      d.copy(next.index, next.into);
      facts["SETUP"] = { installed: installed.version, next: next.version };
    },
    // the read finds it: fieldd counts 1, the clock's mat carries Update in its pill, and the Me menu's "1 update"
    COUNT: async () => {
      await open("plugins-updates");
      const seen = await read("COUNT");
      const held = await catalog();
      problems.push(...judgeRead(fixture, held, seen).map((p) => `COUNT: ${p}`));
      if (held.updates !== 1) problems.push(`COUNT: fieldd counts ${held.updates} updates, not 1`);
      const pill =
        seen.shelf.mats.find((m) => packOfMat(m.name).title === installed.title)?.pill ?? null;
      if (pill !== PACKS_WORDS.update)
        problems.push(
          `COUNT: ${installed.title}'s pill says ${JSON.stringify(pill)}, not ${PACKS_WORDS.update}`,
        );
      await fold();
      await hands.pressAt(".vf-me-face");
      await until("the Me menu", 5_000, `document.querySelector(".vf-me[data-open]") !== null`);
      const end = await js<string | null>(`(() => {
        const row = [...document.querySelectorAll(".vf-me-row")].find(
          (r) => r.querySelector(".vf-me-row-label")?.textContent === "Plugins…",
        );
        return row?.querySelector(".vf-me-row-end")?.textContent ?? null;
      })()`);
      if (end !== "1 update")
        problems.push(`COUNT: the Me menu's Plugins… ends ${JSON.stringify(end)}`);
      facts["COUNT"] = { updates: held.updates, pill, me: end };
      await key("Escape");
    },
    // Update from the clock's pill asks for more, so its card stands on the pack's page; its Update takes it, and the
    // pack's page stands again offering Put one on the desk once the update is in — across the window coming back, where
    // it does (MK-E6, the carry); fieldd's row at the new version
    UPDATE: async () => {
      const next = fixture.next as MarketNext;
      await open("plugins-updates");
      await pressPoint(
        pillAt(installed.title, PACKS_WORDS.update),
        `no Update in ${installed.title}'s pill`,
      );
      // the update card's question and its lead before the new powers (mk-uc's §9 words, ‹draft›)
      await until("the update's card", 20_000, saysIn(`Update ${installed.title}?`));
      const card = await read("UPDATE card");
      if (!card.all.replace(/\s+/gu, " ").includes("This version can also:"))
        problems.push('UPDATE: the card does not say "This version can also:"');
      await hands.shoot("mk-6-market-update-card.png");
      const loads = await js<number>("performance.timeOrigin");
      await pressIn(`${POPUP} .vf-plugins-card`, [PACKS_WORDS.update], "UPDATE");
      const back = await heldAcross(
        `${installed.title}'s page after the update`,
        60_000,
        pageSays(installed.title, [PACKS_WORDS.lay]),
      );
      if (!back)
        problems.push(
          `UPDATE: ${installed.title}'s page did not stand offering ${PACKS_WORDS.lay} after the update`,
        );
      const reloaded = (await js<number>("performance.timeOrigin").catch(() => loads)) !== loads;
      problems.push(
        ...judgeListedRow(
          await listedUntil(installed.id, next.version),
          installed.id,
          next.version,
        ).map((p) => `UPDATE: ${p}`),
      );
      if (back) await read("UPDATE installed");
      facts["UPDATE"] = { version: next.version, back, reloaded };
      await fold();
    },
  };

  /** Item 646 (2026-11-21) — after a row threw: the popup folded (its Esc answers the nearest first, so up to
   * three), the palette and the Me menu shut, and after the listed run's DOOR the clock it installed taken away
   * (DOOR throws before its own uninstall, so INSTALL found it installed). What it did, in words. */
  const tidy = async (name: string): Promise<string[]> => {
    const did: string[] = [];
    for (let i = 0; i < 3 && !(await js<boolean>(POPUP_SHUT)); i += 1) {
      await key("Escape");
      did.push("the popup: Esc");
    }
    if (await js<boolean>(PALETTE_OPEN)) {
      await key("Escape");
      did.push("the palette: Esc");
    }
    if (await js<boolean>(ME_OPEN)) {
      await key("Escape");
      did.push("the Me menu: Esc");
    }
    if (name === "DOOR" && fixture.run === "listed") {
      if ((await plugins()).plugins.some((r) => r.id === installed.id)) {
        await d.request("plugins.uninstall", { id: installed.id });
        const gone = await goneUntil(installed.id);
        did.push(
          gone.plugins.some((r) => r.id === installed.id)
            ? `${installed.id} still listed after its uninstall`
            : `${installed.id} uninstalled`,
        );
      }
    }
    return did;
  };

  // Item 652 (2026-11-21): the rows whose reds the window's facts could not split say more of what
  // they met, read once at the throw; they say, and mend nothing
  const rowFacts = async (name: string): Promise<string | null> => {
    if (name === "COMMUNITY") {
      const shown = await d.request("plugins.community.statement.get", {}).then(
        (answer) => JSON.stringify((answer as { shownHere?: unknown }).shownHere ?? null),
        () => "unread",
      );
      return `the switch ${await js<string>(SWITCH_FACTS)}; the statement shown here ${shown}`;
    }
    if (["SHELF", "INSTALL", "LAY", "CARRY", "REMOVE", "FAILED", "COUNT", "UPDATE"].includes(name))
      return `the popup ${await js<string>(POPUP_FACTS)}`;
    return null;
  };

  for (const row of d.rows) {
    const run = rows[row.name];
    const before = problems.length;
    try {
      if (run === undefined) throw new Error(`no row named ${row.name}`);
      await run();
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      const waits = row.needs !== null ? ` (it waits on ${row.needs})` : "";
      const seen = await js<string>(WINDOW_FACTS).catch(() => "unread");
      const listed = await plugins()
        .then((s) =>
          JSON.stringify(s.plugins.map((r) => `${r.id}@${r.version}${r.enabled ? "" : " off"}`)),
        )
        .catch(() => "unread");
      const more = await rowFacts(row.name).catch(() => "its facts unread");
      problems.push(
        `${row.name}: ${why}${waits} (window ${seen}; fieldd lists ${listed}${more === null ? "" : `; ${more}`})`,
      );
      // item 646 (2026-11-21): a red row runs its own tidy, so the next row starts where it would have and a
      // knock-on never reads as a second red; what the tidy did is said, never counted
      const did = await tidy(row.name).catch((e: unknown) => [
        `the tidy failed: ${e instanceof Error ? e.message : String(e)}`,
      ]);
      if (did.length > 0)
        d.say(`SMOKE_MARKET_TIDY ${fixture.run} ${row.name} ${JSON.stringify(did)}`);
    }
    const said = { ok: problems.length === before, problems: problems.slice(before) };
    d.say(
      `SMOKE_MARKET_ROW ${fixture.run} ${row.name} ${JSON.stringify({ ...said, facts: facts[row.name] ?? null })}`,
    );
  }
  return { problems, facts };
}

/** Every expression the rows here send the window, each built as a row builds it: the tests compile them all, for a slip
 * in one would show only in a running app. */
export const MARKET_READS: Readonly<Record<string, string>> = {
  WINDOW_FACTS,
  POPUP_FACTS,
  SWITCH_FACTS,
  POPUP_READ,
  COMMUNITY_SWITCH_AT,
  PICKED_MAT,
  FIELD_FOCUSED,
  saysIn: saysIn("Install Desk clock?"),
  notSaysIn: `!(${saysIn("Install Desk clock?")})`,
  pageSays: pageSays("Desk clock", [PACKS_WORDS.lay, PACKS_WORDS.remove]),
  matNamed: matNamed("Desk dial, not installed"),
};
