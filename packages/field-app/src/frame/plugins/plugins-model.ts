import {
  hostServedKind,
  hostServedRow,
  PLUGIN_POWER_WORDS,
  type PluginPowerId,
  type PluginPowerWords,
  type PluginRecord,
  type PluginRegistrySnapshot,
  type PluginRuntimeDiagnosticsSnapshot,
  type PluginRuntimeDoctorIssueCode,
  type PluginsCatalog,
  pluginOwnPowerLine,
  pluginPowerWords,
  type SettingsGetResult,
} from "@vibefield/contracts";
import {
  CATALOG_FOOT,
  COMMUNITY_WORDS,
  HELD_LINE,
  listCount,
  listTime,
  NO_LIST,
  PAGE_WORDS,
  READING,
  SETTINGS_WORDS,
  SWITCH_WORDS,
} from "./plugins-words";

// THE PLUGINS POPUP'S MODEL (MK-4a; DESIGN.md §8 "Plugins — the frame's second popup"): its size in
// a window (MK-E1), where the read of the plugin list stands and the line that says it, which
// plugins carry switches here and where each switch stands (MK-4c2a), what a plugin's powers are
// called (MK-4c), which plugins' runtime fieldd says failed (MK-5b), and a plugin's settings on its
// pack's page (MK-4c2b; BP-S6: the rows that keep no value). MK-S1…MK-S7 (2026-12-16; §8 "In
// packs"): the popup is one page of mats, a pack each (`packs-model.ts`), so Discover, Installed and
// Updates, their rows, the shelf and the foot went with their words. Pure: the controller and the
// tests read the same functions.

/** The popup as drawn (MK-D2): 960 × 640. */
export const PLUGINS_SIZE = { width: 960, height: 640 } as const;
/** Clear of each side of the window (MK-E1), as the Peek's 24. */
export const PLUGINS_SIDE_CLEAR = 24;
/** Above it: the drag strip's 52, and 8 (MK-E1). */
export const PLUGINS_TOP_CLEAR = 60;
/** Below it: the line's 72, and 8 (MK-E1). */
export const PLUGINS_FOOT_CLEAR = 80;

export interface PluginsLayout {
  readonly width: number;
  readonly height: number;
  /** its top, centred in the band between the head and the line */
  readonly top: number;
}

/** The popup's size and place in a window (or a plate) of this size (MK-E1):
 * min(960, W − 48) × min(640, H − 140), centred in the band [60, H − 80].
 * At the default 1180 × 780 it stands at 60…700, 110 in from each side. */
export function pluginsLayout(width: number, height: number): PluginsLayout {
  const w = Math.max(0, Math.min(PLUGINS_SIZE.width, width - 2 * PLUGINS_SIDE_CLEAR));
  const band = Math.max(0, height - PLUGINS_TOP_CLEAR - PLUGINS_FOOT_CLEAR);
  const h = Math.min(PLUGINS_SIZE.height, band);
  return { width: w, height: h, top: PLUGINS_TOP_CLEAR + (band - h) / 2 };
}

/** Where the window's read of the plugin list stands: no answer yet, a list
 * fieldd answered with (held or not), or neither door answered. */
export type PluginsRead =
  | { readonly kind: "asking" }
  | { readonly kind: "answered"; readonly catalog: PluginsCatalog }
  | { readonly kind: "away" };

/** Where the plugin list stands for the popup (§8 "Its states"): none configured, being read with
 * none held, none held and why, a list held (with its count), or neither door answered. */
export type ListState =
  | { readonly kind: "unconfigured" }
  | { readonly kind: "reading" }
  | { readonly kind: "no-list"; readonly words: string }
  | { readonly kind: "held"; readonly words: string }
  | { readonly kind: "away" };

/** A list is held when fieldd says when it was read. */
function held(catalog: PluginsCatalog): boolean {
  return catalog.checkedAt !== null;
}

export function catalogObjects(catalog: PluginsCatalog): number {
  return catalog.plugins.reduce((sum, entry) => sum + (entry.listing?.objects.length ?? 0), 0);
}

function countWords(catalog: PluginsCatalog): string {
  return listCount(catalog.plugins.length, catalogObjects(catalog));
}

export function listState(read: PluginsRead, reading: boolean): ListState {
  if (read.kind === "asking") return { kind: "reading" };
  if (read.kind === "away") return { kind: "away" };
  const { catalog } = read;
  if (catalog.state === "unconfigured") return { kind: "unconfigured" };
  if (held(catalog)) return { kind: "held", words: countWords(catalog) };
  if (reading || catalog.state === "unread" || catalog.state === "reading") {
    return { kind: "reading" };
  }
  if (catalog.state === "unreachable") return { kind: "no-list", words: NO_LIST.unreachable };
  if (catalog.state === "refused") return { kind: "no-list", words: NO_LIST.refused };
  return { kind: "held", words: countWords(catalog) };
}

export interface FootSentence {
  readonly words: string;
  /** said in the attention ink (§2.5): a list past its date */
  readonly attention: boolean;
}

/** The list's line after the last mat (§8 "In packs", "The list's line"; §9 "Reading the list"):
 * what the list holds and when it was read; none while no list is configured or neither door
 * answered. MK-O3D: a read list's line ends "· community off" while the switch is read and off. */
export function listLine(
  read: PluginsRead,
  reading: boolean,
  now: number,
  communityOff = false,
): FootSentence | null {
  const say = (words: string, attention = false): FootSentence => ({ words, attention });
  if (read.kind === "asking") return say(READING);
  if (read.kind === "away") return null;
  const { catalog } = read;
  if (catalog.state === "unconfigured") return null;
  if (catalog.checkedAt === null) {
    if (reading || catalog.state === "unread" || catalog.state === "reading") return say(READING);
    if (catalog.state === "unreachable") return say(NO_LIST.unreachable);
    if (catalog.state === "refused") return say(NO_LIST.refused);
    return say(countWords(catalog));
  }
  const when = listTime(catalog.checkedAt, now);
  if (reading || catalog.state === "reading") return say(CATALOG_FOOT.reading(when));
  if (catalog.state === "unreachable") return say(CATALOG_FOOT.unreachable(when));
  if (catalog.state === "refused") return say(CATALOG_FOOT.refused);
  if (catalog.state === "stale") return say(CATALOG_FOOT.stale, true);
  const ready = CATALOG_FOOT.ready(countWords(catalog), when);
  return say(communityOff ? `${ready} · ${COMMUNITY_WORDS.footOff}` : ready);
}

/** Whether a plugin runs a service of its own. */
function runsService(record: PluginRecord): boolean {
  return record.service !== "none";
}

/** Whether a plugin's switches stand in Plugins (MK-4c2a; N18, the MK inventory's A2 at its lean): every plugin's,
 * whatever its source — Built in, Development, Sideloaded, or from the plugin list, whatever the list held says of
 * it — but one held while community plugins are off (`heldLine`). The window reads no source to decide it: fieldd
 * decides the stop (O3-C), keeping a held plugin held whatever its switch asks (`plugin-registry.ts`, `setEnabled`),
 * and reads no installed plugin while no plugin list is configured (item 279's S2). A held plugin's switch would not
 * move, so it has none, and its line says why. MK-4c2a gave the switches to a Built in or Development plugin alone
 * (2026-11-11), before fieldd held any; Settings → Plugins kept the others' until this widened
 * (MK-5, 2026-11-14) and keeps none now. The row, the page, every power's switch and the settings ask
 * this one function. */
export function controlsHere(record: PluginRecord): boolean {
  return heldLine(record) === null;
}

/** A switch's key, never shown: a plugin's one switch (its Install and Remove for a pack whose
 * files are here, and its Try again), one of its powers', or an object's on the pegboard (MK-D9).
 * The controller keeps what is under way and what fieldd refused by it. */
export const switchKey = {
  one: (id: string): string => `one:${id}`,
  power: (id: string, capability: string): string => `power:${id}:${capability}`,
  peg: (object: string): string => `peg:${object}`,
} as const;

/** A switch fieldd refused to move: whose it is (a power's, or the plugin's
 * own when `capability` is null), and the way it was being turned. */
export interface Refusal {
  readonly id: string;
  readonly capability: string | null;
  readonly turningOn: boolean;
  /** fieldd refused it because the plugin is updating (`PLUGIN_UPDATING`, item 440): said in its own words */
  readonly updating?: boolean;
  /** MK-S1: the plugin's one switch turned as Install (`install`) or Remove (`remove`) of its pack, said in those words */
  readonly as?: "install" | "remove";
  /** MK-D9: an object's switch on the pegboard, by its type (`capability` null) */
  readonly object?: string;
}

/** Whether a snapshot shows a refused switch the way it was being turned, so
 * its refusal is stale and goes (VF-PM 2026-11-11 19:05:12Z, 4; §8 "Installed",
 * MK-4c2a's rider). A plugin gone from the snapshot, or a switch gone from its
 * page, keeps nothing to say either. */
export function refusalStale(refusal: Refusal, snapshot: PluginRegistrySnapshot): boolean {
  if (refusal.object !== undefined)
    return !(snapshot.offPegboard ?? []).includes(refusal.object) === refusal.turningOn;
  const record = snapshot.plugins.find((plugin) => plugin.id === refusal.id);
  if (record === undefined) return true;
  const shown =
    refusal.capability === null
      ? switchable(record)
        ? shownOn(record)
        : undefined
      : powerSwitchOf(record, refusal.capability)?.on;
  return shown === undefined || shown === refusal.turningOn;
}

/** Whether its one switch stands: switches here, and a state a switch turns
 * (on or off; one that isn't working has none, as Settings → Plugins' row). */
export function switchable(record: PluginRecord): boolean {
  return controlsHere(record) && (record.state === "enabled" || record.state === "disabled");
}

/** MK-5 (N21; §9 "Installed, off and Remove…"): whether fieldd stopped a plugin's
 * service after it kept crashing, three times in ten minutes (the service host's
 * ladder, `fieldd/src/service-host.ts`). The plugin is still on; turning it on
 * again (`plugins.enable`) starts it fresh. */
export function stoppedAfterCrashes(record: PluginRecord): boolean {
  return record.enabled && record.state === "enabled" && record.service === "quarantined";
}

/** What a plugin's one switch shows: on while it is on and running, off while it
 * is off or stopped after it kept crashing, so a press turns it on (§9: "turn it
 * on to try again"). The row, the page and a refusal read it here. */
function shownOn(record: PluginRecord): boolean {
  return record.enabled && !stoppedAfterCrashes(record);
}

/** A power's switch on a plugin's page (MK-4c2a; §8 "Its switches"): what it
 * shows (`on`) and whether it takes a press (`live`). */
export interface PowerSwitch {
  readonly on: boolean;
  readonly live: boolean;
}

/** Whether the page can say a power: a core power in its plain words, or one
 * a plugin names (`x.`), by its declaring plugin's words or MK's. An id that is
 * neither is said only as a power VibeField can't describe (James's MK-O34 pick
 * B), and as before (MK-4c2a) it never has a switch. */
function sayable(id: string): boolean {
  return pluginPowerWords(id, { onMac: false }) !== undefined || id.startsWith("x.");
}

/** The ONE read of a power's switch (VF-PM 2026-11-11 19:05:12Z, 3), which the
 * page and the controller both ask: null when the page gives it no switch — no
 * switches here, a power it never asked for or the page can't say, or one it
 * can't have here (any reason but `revoked`). `on` is what fieldd grants: what
 * it holds while on, and while off (when fieldd grants it nothing) what it would
 * hold once on, every power it asked for less one taken back (contracts
 * `computeEffectiveGrants`). `live` while it is on and working. */
export function powerSwitchOf(record: PluginRecord, capability: string): PowerSwitch | null {
  if (!controlsHere(record) || !sayable(capability)) return null;
  if (!record.requestedCapabilities.includes(capability)) return null;
  const denied = record.deniedCapabilities.find((entry) => entry.capability === capability);
  if (denied !== undefined && denied.reason !== "revoked") return null;
  return {
    on: record.enabled ? record.grantedCapabilities.includes(capability) : denied === undefined,
    live: record.enabled && record.state === "enabled",
  };
}

/** What a plugin held while community plugins are off says, on its row and its page (MK-O3D;
 * James's MK-O3 pick, "Stop"); null for any other. fieldd's `held` says why a row is off and
 * decides nothing: a row it calls held that is on is read as on. */
export function heldLine(record: PluginRecord): string | null {
  if (record.enabled || record.held !== "community-off") return null;
  if (record.contributions.objects.length > 0) return HELD_LINE.objects;
  return runsService(record) ? HELD_LINE.service : HELD_LINE.bare;
}

/** The plugins that cannot start in THIS WINDOW (item 476), by id: one whose update lane would not
 * open, whose module would not import or whose activation failed. fieldd's record cannot say it of
 * one window, so the window keeps the set (`plugin-host/unstarted-plugins.ts`) and hands it in; why
 * a plugin is in it is never shown. */
export interface UnstartedHere {
  has(id: string): boolean;
}

/** MK-5b: the plugins whose runtime fieldd says failed, by id (`runtimeFailures`), which the frame
 * reads while the popup stands and hands in beside the window's own set; why is never shown. */
export interface FailedHere {
  has(id: string): boolean;
}

/** MK-5b (§8 "Installed", MK-5b's drawing): the Doctor's codes that say a plugin's runtime failed —
 * a controller that failed, a behavior generation that failed, a breaker suspended. A warning, or
 * an error of any other code (a scope not quiet, a target not current, an update), is Settings →
 * Diagnostics' alone. */
const FAILED_CODES: ReadonlySet<string> = new Set<PluginRuntimeDoctorIssueCode>([
  "controller-failed",
  "behavior-generation-failed",
  "behavior-suspended",
]);

/** MK-5b: the plugins whose runtime fieldd says failed, by id, read from its runtime read
 * (`plugins.runtime.subscribe`) by the Doctor's codes, never its words: its service failed, or, in
 * a window still connected, its renderer or its behaviors did. fieldd keeps a disconnected
 * window's last report as evidence (`plugin-runtime-diagnostics.ts`, `retirePlugin`'s note); a
 * failure there is not read. A window has left when either of fieldd's two words says so: the
 * Doctor's `renderer-disconnected` issue, or the renderer's own `connected`. fieldd cuts a plugin's
 * issues at their limit after each window's mark (`doctorIssues`), and its renderers at the
 * controllers' budget, so either may lack what the other says. Whether a plugin is on is the
 * registry's to say (`installedRows`). */
export function runtimeFailures(runtime: PluginRuntimeDiagnosticsSnapshot): ReadonlySet<string> {
  const failed = new Set<string>();
  for (const plugin of runtime.plugins) {
    const left = new Set([
      ...plugin.issues
        .filter((issue) => issue.code === "renderer-disconnected")
        .map((issue) => issue.participantId),
      ...plugin.renderers
        .filter((renderer) => !renderer.connected)
        .map((renderer) => renderer.participantId),
    ]);
    const fails = plugin.issues.some(
      (issue) =>
        FAILED_CODES.has(issue.code) &&
        (issue.participantId === undefined || !left.has(issue.participantId)),
    );
    if (fails) failed.add(plugin.pluginId);
  }
  return failed;
}

/** One line the install card says of what a plugin adds: an object, its tools. `key` tells lines
 * apart and is never shown. */
export interface PageLine {
  readonly key: string;
  readonly words: string;
  readonly under?: string;
}

/** One power on a plugin's page: what it lets the plugin do; under it, a core
 * power's Mac note or a plugin's own power's description; and whose power it
 * is, for a plugin's own. `key` is the power's id: it tells powers apart and
 * names it to fieldd, and is never shown. MK-4c2a: its switch, on or off (null:
 * none), and why it can't have it here. */
export interface PagePower {
  readonly key: string;
  readonly words: string;
  readonly under: string | null;
  readonly whose: string | null;
  readonly switch: boolean | null;
  readonly cant: string | null;
}

/** A power's words on a page, never its id (§9 "The powers' plain words"): a
 * core power in its plain words, the Mac's note under it on a Mac; a plugin's
 * own power by the title and description its declaring plugin wrote, and whose
 * it is; one whose declaring plugin is not installed here, by MK's words. Any
 * other id is a power VibeField has no words for: it is said as one VibeField
 * can't describe (James's MK-O34 pick B, 2026-11-12 06:12:24Z), with nothing
 * under it and no "whose", and like any power it is a line of its own (VF-PM
 * 2026-11-14 03:11Z, MK's lean). O2-C: the install card says its powers with
 * the same words (`plugins-install.ts`). */
export function powerWords(
  id: string,
  record: PluginRecord,
  declared: ReadonlyMap<string, { title: string; description: string; by: PluginRecord }>,
  onMac: boolean,
): Pick<PagePower, "key" | "words" | "under" | "whose"> {
  const core = pluginPowerWords(id, { onMac });
  if (core !== undefined) {
    const entry: PluginPowerWords = PLUGIN_POWER_WORDS[id as PluginPowerId];
    return {
      key: id,
      words: core,
      under: onMac && entry.macNote !== undefined ? entry.macNote : null,
      whose: null,
    };
  }
  const own = declared.get(id);
  if (own !== undefined) {
    return {
      key: id,
      words: own.title,
      under: own.description,
      whose: pluginOwnPowerLine(own.by.title, own.by.id === record.id),
    };
  }
  if (id.startsWith("x.")) {
    return { key: id, words: PAGE_WORDS.ownUnknown, under: null, whose: null };
  }
  return { key: id, words: PAGE_WORDS.unnamed, under: null, whose: null };
}

/** The powers a page lists, before one it can't name is left out: with switches here, each it
 * asked for (MK-4c2a; N18, every plugin but a held one); held while community plugins are off, when
 * it holds none, each it asked for that fieldd does not deny it, which it would hold once on
 * (MK-O3D; §8 "Read only first"). A held plugin is never on (`heldLine`), so no page with no
 * switches lists what a plugin holds while it is on, as MK-4c's did. */
function powersListed(record: PluginRecord): readonly string[] {
  if (controlsHere(record)) return record.requestedCapabilities;
  return record.requestedCapabilities.filter(
    (id) => !record.deniedCapabilities.some((entry) => entry.capability === id),
  );
}

/** What it can do, on its pack's page. A plugin held while community plugins are off has no switches here, and lists
 * `powersListed`'s powers, read only (MK-O3D). Every other (MK-4c2a; N18; §8 "Its switches") lists
 * each power it asked for: its switch as `powerSwitchOf` reads it, and for one it can't have here
 * (any reason but `revoked`), no switch and why. */
export function packPowers(
  record: PluginRecord,
  snapshot: PluginRegistrySnapshot,
  onMac: boolean,
): PagePower[] {
  const declared = new Map<string, { title: string; description: string; by: PluginRecord }>();
  for (const plugin of snapshot.plugins) {
    for (const power of plugin.contributions.capabilities) {
      declared.set(power.id, { title: power.title, description: power.description, by: plugin });
    }
  }
  const switches = controlsHere(record);
  const ids = powersListed(record);
  const powers: PagePower[] = [];
  for (const id of ids) {
    const said = powerWords(id, record, declared, onMac);
    if (!switches) {
      powers.push({ ...said, switch: null, cant: null });
      continue;
    }
    const denied = record.deniedCapabilities.find((entry) => entry.capability === id);
    const cant =
      denied !== undefined && denied.reason !== "revoked" ? SWITCH_WORDS.cant[denied.reason] : null;
    powers.push({ ...said, switch: powerSwitchOf(record, id)?.on ?? null, cant });
  }
  return powers;
}

/** How the page draws a value a plugin keeps (MK-4c2b; §8 "Its settings"): the kinds Settings → Plugins' form drew,
 * read from the same declared schema in the same order (its `controlKind`; N18 deleted the form). A yes-or-no takes
 * the kit's switch, a choice a menu, words or a number a field, and a secret a masked field. */
export type ValueKind =
  | "secret"
  | "choice"
  | "text"
  | "integer"
  | "number"
  | "switch"
  | "unsupported";

/** Every kind of row the page draws (BP-S6, 2026-11-27; §8 "Two more kinds of row", BP-D21 A): a value, and the two
 * that keep none, a list the plugin keeps and an act that asks first. */
export type SettingKind = ValueKind | "list" | "act";

/** The parts of a declared JSON Schema a setting is drawn from (contracts `JsonSchemaObject`: passthrough). */
interface SchemaView {
  readonly type?: unknown;
  readonly enum?: unknown;
  readonly minimum?: unknown;
  readonly maximum?: unknown;
  readonly default?: unknown;
}

export function settingKind(scope: string, schema: object): ValueKind {
  const view = schema as SchemaView;
  if (scope === "secret") return "secret";
  if (Array.isArray(view.enum)) return "choice";
  if (view.type === "string") return "text";
  if (view.type === "integer") return "integer";
  if (view.type === "number") return "number";
  if (view.type === "boolean") return "switch";
  return "unsupported";
}

/** One setting on a plugin's page: its key names it to fieldd and is never shown; its title and description are the
 * plugin's own words. */
export interface PageSetting {
  readonly key: string;
  readonly title: string;
  readonly description: string | null;
  readonly kind: ValueKind;
  /** a choice's options, in the plugin's order */
  readonly options: readonly unknown[];
  /** a number's bounds */
  readonly min: number | null;
  readonly max: number | null;
  /** its declared default, shown while nothing is kept */
  readonly fallback: unknown;
}

/** BP-S6: what serves a row that keeps no value, as the page resolves it: a method of the plugin's own service, or the
 * host, for a power the plugin holds, by the host's name for what it serves under it. */
export type RowServer =
  | { readonly by: "service"; readonly method: string }
  | { readonly by: "power"; readonly power: string; readonly source: string };

/** BP-S6: what an act asks before it acts, in place (RemoveQuestion's pattern): its line (an item's names its item),
 * the confirm word, and whether it destroys, so the confirm trails in the danger ink. */
export interface PageAsk {
  readonly line: string;
  readonly confirm: string;
  readonly destroys: boolean;
}

/** BP-S6: one act a list's items may take: its id, its word, its ask, and whether it takes the item off the list
 * (then it stands in the danger ink on its item, as Delete… does). */
export interface PageItemAct {
  readonly id: string;
  readonly act: string;
  readonly ask: PageAsk;
  readonly removes: boolean;
}

/** BP-S6: a list the plugin keeps (§8 "Two more kinds of row"): its title and line as any row's, its server, the acts
 * its items may take, and its own act under it, which asks for a new item's name. */
export interface PageList {
  readonly key: string;
  readonly title: string;
  readonly description: string | null;
  readonly kind: "list";
  readonly server: RowServer;
  readonly itemActs: readonly PageItemAct[];
  readonly add: { readonly act: string; readonly confirm: string } | null;
}

/** BP-S6: an act that asks first: its title and line as any row's, its server, its word and its ask. */
export interface PageAct {
  readonly key: string;
  readonly title: string;
  readonly description: string | null;
  readonly kind: "act";
  readonly server: RowServer;
  readonly act: string;
  readonly ask: PageAsk;
}

/** BP-S6: a row that keeps no value. */
export type PageServedRow = PageList | PageAct;

/** A plugin's settings section (MK-4c2b; §8 "Its settings", as corrected for James's MK-O6 pick: no Undo and no
 * Redo on the page). */
export interface PageSettings {
  /** the values it keeps, in the plugin's order */
  readonly rows: readonly PageSetting[];
  /** BP-S6: the rows that keep no value, after the values, in the plugin's order: each one a server it can be served
   * by here */
  readonly served: readonly PageServedRow[];
  /** whether its settings take input: it is on and working (fieldd refuses a set while it is off) */
  readonly live: boolean;
  /** the foot: where a synced setting can be undone, or that none syncs */
  readonly foot: string;
  /** said 6 under the head while it is off */
  readonly offLine: string | null;
}

/** BP-S6: whether a plugin holds a power, for a row the host serves under it: what fieldd grants it while it is on,
 * and while it is off what it would hold once on, each power it asked for less one fieldd denies it (contracts
 * `computeEffectiveGrants`, as `powerSwitchOf` reads it). */
export function holdsPower(record: PluginRecord, capability: string): boolean {
  if (!record.requestedCapabilities.includes(capability)) return false;
  if (record.enabled) return record.grantedCapabilities.includes(capability);
  return !record.deniedCapabilities.some((entry) => entry.capability === capability);
}

type DeclaredRow = NonNullable<
  NonNullable<PluginRecord["contributions"]["settings"]>["rows"]
>[number];

/** What serves a declared row here, or null: a row served by both or by neither (the manifest's law refuses both), or
 * the host for a power the plugin never asks for, gives no row.
 * BP mend 3 (2026-11-28; DESIGN.md §8 "Its settings", ‹draft›): a row the host serves stands while the plugin is off,
 * failed or denied its power — it acts on what the host keeps (the Browser's: main's browser profiles), and the host's
 * Clear needs no plugin. It was given only while the plugin held the power, so a Browser that was off or denied left no
 * Clear anywhere. A plugin that never asks for the power still gives none (the law refuses its manifest besides). */
function serverOf(record: PluginRecord, row: DeclaredRow): RowServer | null {
  const declared = row.servedBy as { service?: unknown; power?: unknown; source?: unknown };
  if (typeof declared.service === "string") {
    return declared.power === undefined ? { by: "service", method: declared.service } : null;
  }
  if (typeof declared.power !== "string" || typeof declared.source !== "string") return null;
  // BP mend 4 (2026-11-29; Q9): placed on the page of the plugin that contributes the kind the host serves the rows for
  // alone (the Browser's, for `surface.browser`): another plugin that asks the power draws nothing of main's
  const kind = hostServedKind(declared.power);
  if (kind === undefined || !record.contributions.objects.some((object) => object.type === kind))
    return null;
  return record.requestedCapabilities.includes(declared.power)
    ? { by: "power", power: declared.power, source: declared.source }
    : null;
}

/** BP mend 3 — whether a served row takes input: a row the host serves whatever the plugin's state (the host keeps what it
 * acts on), a row of the plugin's own service while the plugin is on and working. */
export const servedRowLive = (row: PageServedRow, settings: Pick<PageSettings, "live">): boolean =>
  row.server.by === "power" || settings.live;

/** BP-S6: a declared row that keeps no value, as the page draws it, or null where nothing here serves it. BP mend 3
 * (2026-11-28; contracts `HOST_SERVED_ROWS`): a row the host serves for a power says the HOST's words — its title, its
 * line, its act word, its ask, whether it destroys or removes, a list's add — whatever the record carries; a source the
 * host does not serve, or a kind other than the host's, gives no row. A manifest places such a row, never words it. */
function servedRowOf(record: PluginRecord, declared: DeclaredRow): PageServedRow | null {
  const server = serverOf(record, declared);
  if (server === null) return null;
  let row: DeclaredRow = declared;
  if (server.by === "power") {
    const pinned = hostServedRow(server.power, server.source);
    if (pinned === undefined || pinned.kind !== declared.kind) return null;
    row = { ...pinned, id: declared.id, servedBy: declared.servedBy } as DeclaredRow;
  }
  const said = { key: row.id, title: row.title, description: row.description ?? null, server };
  if (row.kind === "act") {
    return {
      ...said,
      kind: "act",
      act: row.act,
      ask: { line: row.ask.line, confirm: row.ask.confirm, destroys: row.destroys },
    };
  }
  return {
    ...said,
    kind: "list",
    itemActs: (row.itemActs ?? []).map((act) => ({
      id: act.id,
      act: act.act,
      ask: { line: act.ask.line, confirm: act.ask.confirm, destroys: act.destroys },
      removes: act.removes === true,
    })),
    add: row.add === undefined ? null : { act: row.add.act, confirm: row.add.confirm },
  };
}

/** A plugin's settings: null unless its switches stand here (`controlsHere`: every plugin's, whatever its source, but
 * one held while community plugins are off, N18; a held page carries no section and asks fieldd nothing, U2) and it
 * declares a setting. BP-S6: a row that keeps no value counts, where it is served here. */
export function settingsOf(record: PluginRecord): PageSettings | null {
  if (!controlsHere(record)) return null;
  const entries = Object.entries(record.contributions.settings?.properties ?? {});
  const served = (record.contributions.settings?.rows ?? []).flatMap((row) => {
    const drawn = servedRowOf(record, row);
    return drawn === null ? [] : [drawn];
  });
  if (entries.length === 0 && served.length === 0) return null;
  const rows = entries.map(([key, property]): PageSetting => {
    const schema = property.schema as SchemaView;
    return {
      key,
      title: property.title,
      description: property.description ?? null,
      kind: settingKind(property.scope, property.schema),
      options: Array.isArray(schema.enum) ? schema.enum : [],
      min: typeof schema.minimum === "number" ? schema.minimum : null,
      max: typeof schema.maximum === "number" ? schema.maximum : null,
      fallback: schema.default,
    };
  });
  const synced = entries.some(([, property]) => property.scope === "user");
  // BP mend 3: a page whose every row is the host's takes input while the plugin is off, so it says nothing of turning on
  const hostsAll = rows.length === 0 && served.every((row) => row.server.by === "power");
  return {
    rows,
    served,
    live: record.enabled && record.state === "enabled",
    foot: synced ? SETTINGS_WORDS.footSynced : SETTINGS_WORDS.footHere,
    offLine: record.enabled || hostsAll ? null : SETTINGS_WORDS.off,
  };
}

/** What a setting's control shows for fieldd's answer, as Settings' form read it until N18 deleted it: a
 * secret's field is empty (fieldd never sends a window what is kept); a switch is on when the value, or the default
 * while nothing is kept, is `true`; a choice is its option's place, "" with none; a field holds the value's words. */
export function settingDraft(setting: PageSetting, got: SettingsGetResult): string {
  if (setting.kind === "secret") return "";
  const current = got.isSet ? got.value : setting.fallback;
  if (setting.kind === "switch") return current === true ? "true" : "false";
  if (setting.kind === "choice") {
    const at = setting.options.findIndex((option) => String(option) === String(current));
    return at >= 0 ? String(at) : "";
  }
  return current === undefined || current === null ? "" : String(current);
}

/** What a field sends on ↵ or on leaving it (§8: nothing when it is unchanged), as Settings decides it: a secret
 * sends what was typed, never an empty field; a number sends a number, never a blank or one that isn't; words send
 * the words. `null` sends nothing. */
export function settingToSend(
  setting: PageSetting,
  draft: string,
  got: SettingsGetResult,
): { readonly value: unknown } | null {
  if (setting.kind === "secret") return draft.length > 0 ? { value: draft } : null;
  if (draft === settingDraft(setting, got)) return null;
  if (setting.kind === "integer" || setting.kind === "number") {
    if (draft.trim() === "") return null;
    const number = Number(draft);
    return Number.isNaN(number) ? null : { value: number };
  }
  if (setting.kind === "text") return { value: draft };
  return null;
}

/** A setting's way back on its page (MK-4c2c; James's click, 2026-11-14 08:19:36Z, "Yes, add them to the plugin's
 * page"): as Settings' Reset stood (on its form, while one is kept, until N18), a kept value goes back to its default
 * in one press, and a kept secret is removed, asking first, since only typing it again brings it back. None while
 * nothing is kept. fieldd's one door does both (`storage.settings.reset`). */
export type SettingAct = "toDefault" | "forget";

export function settingAct(setting: PageSetting, got: SettingsGetResult): SettingAct | null {
  if (!got.isSet) return null;
  return setting.kind === "secret" ? "forget" : "toDefault";
}
