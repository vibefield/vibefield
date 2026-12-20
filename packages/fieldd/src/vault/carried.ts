import { type BigIntStats, constants } from "node:fs";
import { lstat, open, readdir, readlink, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
  AgentExtensionKeep,
  AgentProfileSetId,
  type APP_PREFERENCE_KEYS,
  canonicalJson,
  DealtIconDeal,
  isWellFormedPluginId,
  LAYOUT,
  PLUGIN_LIMITS,
  SETTINGS_DOC_SECTIONS,
} from "@vibefield/contracts";
import {
  EXTENSION_SKILL_FOLDER_NAME,
  mcpServerDefinition,
  ProfileSetSchema,
} from "@vibefield/puppeteer-core";
import { LoroDoc } from "loro-crdt";
import { folded, portable } from "./holdings";
import { directory, fingerprint, readSafe, sha256 } from "./migration-io";
import { registryPath } from "./owners";

// WHAT AN EXPORT CARRIES FROM THE PROFILE (2026-12-16). The vault holds the person's own work; their settings, terminal
// settings, agent profiles, MCP servers, skills, spark folders and flow scripts stay in the profile, and every export
// takes a copy of them. This file is the one authority on it: which names of the profile an export may hold
// (`profileName`), what of a file travels (`cleanCopy`), and how the profile is read (`carried`).
//
//  1. CARRY WHAT DESCRIBES OR REFUSES, OMIT WHAT ALLOWS. Never a credential, a key or a grant. Three files mix the two,
//     so a copy of each is made that holds only what is kept: the settings document, the agent profiles, and each
//     profile's MCP servers. An import makes that copy again from what the folder holds and writes only that, so a
//     folder made by somebody else cannot bring a grant in.
//  2. NOTHING IN THE PROFILE CAN FAIL AN EXPORT. What cannot be carried is left out, counted and named (`Left`). A file
//     that changes while it is copied is taken as it stands, and one that never holds still in a few tries is left out
//     and named (export.ts).
//  3. A link is never followed, with the one exception `sharedSkill` says.
//  4. None of this is in an owner's digest (owners.ts): a move must not be undone, nor an old copy kept, because a
//     setting changed.

const AT = "profile/";
const at = (parts: readonly string[]) => AT + parts.join("/");
const SETTINGS = at(LAYOUT.SETTINGS_DOC);
const TERMINAL = at(LAYOUT.TERMINAL_CONFIG_FILE);
const PROFILES = at(LAYOUT.AGENT_PROFILES_FILE);
const SERVERS = at(LAYOUT.AGENT_EXTENSIONS_DIR);
const SKILLS = at(LAYOUT.AGENT_SKILLS_DIR);
const PLUGINS = `${AT}plugins`;
/** The folders of `plugins/` that are VibeField's own, though a plugin could be called so. */
const PLUGIN_FOLDERS = [LAYOUT.PLUGINS_INSTALLED_DIR, LAYOUT.PLUGIN_CATALOG_DIR].map(at);
/** The person's own folders, and how many levels down the folders start that are carried whole or not at all: a skill
 * under its profile, a folder inside a spark's. */
const TREES = [
  { name: SKILLS, levels: 1 },
  { name: at(LAYOUT.SPARK_HOMES_DIR), levels: 1 },
  { name: at(LAYOUT.FLOWS_LIBRARY_DIR), levels: 0 },
];

/** Whether a name is in one of those folders, and not the folder itself. */
export const inTrees = (name: string) => TREES.some((tree) => name.startsWith(`${tree.name}/`));

/** Rebuilt by the tools that made them, at any depth, as a folder with a cache tag is (`rebuilt`), and what a file
 * manager leaves behind. Not named one by one: what an export never holds is said once, in words. */
const REBUILT = new Set([
  "node_modules",
  ".venv",
  "__pycache__",
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
]);
/** Claude Code's answers of "always allow" in one folder: a grant. An export that holds one was not made here. (The
 * `settings.json` beside it is the project's own and goes with the folder.) */
const GRANTS = /\/\.claude\/settings\.local\.json$/i;
/** A drive may open that file by another spelling: macOS takes a long s for an s, and some pass over marks that do not
 * show. So the folder, and whatever is directly in it, is taken by a plain name or not at all. */
function disguised(name: string): boolean {
  const shown = (part = "") =>
    part
      .normalize("NFKC")
      .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
      .toLowerCase();
  return name
    .split("/")
    .some(
      (part, i, parts) =>
        /[^ -~]/.test(part) && (shown(part) === ".claude" || shown(parts[i - 1]) === ".claude"),
    );
}

const invalid = () => new Error("Unreadable profile settings");

/** macOS takes a path of 1,023 bytes. A folder as deep as that here could be imported nowhere with a longer name of its
 * own, and one file that cannot be written fails the whole import. */
const LONGEST = 800;

/** The profile, and the folders an import makes in it before the first entry. */
export const PROFILE_FOLDERS = ["profile", "profile/registries", "profile/index", "profile/fieldd"];
/** The two records of the profile that go with the vault, and that the owners' digest covers (owners.ts): a change to
 * one is a change of the vault. What is published is written without its share keys, and what the person cleared from
 * History is signed again where it is imported. The digest of a move covers a third, which never travels: this
 * computer's History answers (`index/enrollment.json`) are asked again wherever a vault is imported. */
export const RECORDS = [registryPath, LAYOUT.INDEX_MARKS_FILE];
const records = RECORDS.map(at);
/** Whether an export may hold this name from the profile. A name taken off this list, or off `carriedName`'s, stops
 * every earlier export that holds it from being imported. */
export const profileName = (name: string, kind: string) =>
  records.includes(name) ? kind === "file" : carriedName(name, kind);

/** Whether this is one of the names this file reads from the profile. */
export function carriedName(name: string, kind: string): boolean {
  if (kind !== "directory" && kind !== "file") return false;
  for (const tree of TREES) {
    if (name === tree.name) return kind === "directory";
  }
  if (inTrees(name)) return !GRANTS.test(name) && !disguised(name);
  const folder = kind === "directory" ? name : dirname(name);
  if (folder.startsWith(`${PLUGINS}/`)) {
    const id = folder.slice(PLUGINS.length + 1);
    return (
      isWellFormedPluginId(id) &&
      !PLUGIN_FOLDERS.includes(folder) &&
      (kind === "directory" || name === `${folder}/config.json`)
    );
  }
  if (kind === "directory")
    return [dirname(SETTINGS), dirname(TERMINAL), dirname(PROFILES), SERVERS, PLUGINS].includes(
      name,
    );
  return folder === SERVERS
    ? name.endsWith(".json") &&
        AgentProfileSetId.safeParse(name.slice(SERVERS.length + 1, -".json".length)).success
    : [SETTINGS, TERMINAL, PROFILES].includes(name);
}

/** Why something was left out: a link · a socket, a pipe or a device · a folder of another drive · a name another
 * system cannot hold, or two names that are one there · still being written · not readable · too many files ·
 * an MCP server whose command or address may hold a key · in the vault, nothing a store of ours writes. */
const LEFT_WHY = [
  "link",
  "special",
  "drive",
  "name",
  "changed",
  "unreadable",
  "many",
  "server",
  "stray",
] as const;
type LeftWhy = (typeof LEFT_WHY)[number];
/** What an export left out: how many, and the first of them by their names in the profile, or in the vault. */
export type Left = { total: number; items: { path: string; why: LeftWhy }[] };
const NAMED = 50;
const NAMED_CHARS = 512;
export const nothingLeft = (): Left => ({ total: 0, items: [] });
export function leave(left: Left, name: string, why: LeftWhy) {
  left.total++;
  if (left.items.length >= NAMED) return;
  const path = name.startsWith(AT) ? name.slice(AT.length) : name;
  left.items.push({ path: path.slice(0, NAMED_CHARS), why });
}
export function validLeft(left: Left): boolean {
  return (
    Number.isSafeInteger(left?.total) &&
    Array.isArray(left.items) &&
    left.items.length <= NAMED &&
    left.total >= left.items.length &&
    left.items.every(
      (item) =>
        typeof item?.path === "string" &&
        item.path.length <= NAMED_CHARS &&
        (LEFT_WHY as readonly string[]).includes(item.why),
    )
  );
}

/** What of a person's setup these entries hold, as the person counts it. `copy`: the bytes of a copy made here, by its
 * name. */
export function carriedCounts(
  entries: readonly { kind: string; name: string }[],
  copy: (name: string) => Buffer | undefined,
) {
  /** The folders `levels` below a tree: a skill under its profile, a spark's folder. */
  const folders = (tree: string, levels: number) =>
    entries.filter(
      (e) =>
        e.kind === "directory" &&
        e.name.startsWith(`${tree}/`) &&
        e.name.slice(tree.length + 1).split("/").length === levels,
    ).length;
  let profiles = 0;
  try {
    const sets: unknown = JSON.parse(copy(PROFILES)?.toString("utf8") ?? "{}").sets;
    if (Array.isArray(sets)) profiles = sets.length;
  } catch {
    // a copy that does not read holds no profile anybody can count
  }
  return {
    settings: entries.some((e) => e.kind === "file" && e.name === SETTINGS),
    profiles,
    skills: folders(SKILLS, 2),
    sparkFolders: folders(at(LAYOUT.SPARK_HOMES_DIR), 1),
  };
}

// --- the three copies ---------------------------------------------------------

const S = SETTINGS_DOC_SECTIONS;
type Keep = (key: string, value: unknown) => boolean;
const never: Keep = () => false;
const digest = (key: string) => /^[0-9a-f]{64}$/.test(key);
const clock: Keep = (key, value) => digest(key) && Number.isSafeInteger(value);
const field = (value: unknown, name: string) =>
  value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)[name]
    : undefined;
function tuple(key: string, parts: number) {
  try {
    const value: unknown = JSON.parse(key);
    return (
      Array.isArray(value) &&
      value.length === parts &&
      value.every((part) => typeof part === "string")
    );
  } catch {
    return false;
  }
}

/** Every app preference, decided. Community plugins is a permission: absent, it is off. */
const PREFERENCES: Record<(typeof APP_PREFERENCE_KEYS)[keyof typeof APP_PREFERENCE_KEYS], boolean> =
  {
    "desktop.showTray": true,
    "desktop.backgroundShell": true,
    "desktop.screenshotHotkey": true,
    "desktop.confirmQuit": true,
    "desktop.keepRunningOnQuit": true,
    "desktop.sounds": true,
    "desktop.soundsQuietUntil": true,
    "mesh.syncPosture": true,
    "mesh.connectAsks": true,
    "plugins.community": false,
    "desk.light": true,
    "diagnostics.recordVitals": true,
  };
const preferences = new Map(Object.entries(PREFERENCES));

/** Every section of the settings document, decided; one this build does not know is omitted. Keys are omitted and no
 * value is ever rewritten, because this document merges with the person's other desktops. */
const SECTIONS: Record<(typeof S)[keyof typeof S], Keep> = {
  [S.PLUGIN_PREFIX]: () => true,
  [S.APP]: (key) => preferences.get(key) === true,
  [S.INSTALL_SET]: never,
  // Whatever is listed from the registry is downloaded and installed. A plugin that comes with the app is not: its row
  // is what makes the two refusals below apply to it (`SettingsDocService.installSet`), so without it every such plugin
  // the person turned off would come back on, with every capability they took away.
  [S.INSTALL_SET_PLUGINS]: (id, value) =>
    isWellFormedPluginId(id) && field(value, "source") === "bundled",
  [S.INSTALL_SET_ENABLED]: (id, value) => isWellFormedPluginId(id) && value === false,
  [S.INSTALL_SET_GRANTS]: (key, value) => tuple(key, 2) && field(value, "decision") === "revoked",
  [S.INSTALL_SET_REVOCATIONS]: (key) => tuple(key, 3),
  [S.INSTALL_SET_REMOVALS]: (key) => tuple(key, 2),
  // Which objects hang on the pegboard grants nothing, so it travels as a preference does.
  [S.INSTALL_SET_OFF_PEGBOARD]: (type, value) =>
    type.length > 0 && type.length <= PLUGIN_LIMITS.ID_MAX * 2 && value === true,
  [S.DEVICES_REFUSED]: (key) => tuple(key, 2),
  // Written again when a phone next connects.
  [S.DEVICES_PHONES]: never,
  // A star opens nothing: it keeps a page open that the person opened, and which are open does not travel.
  [S.MADE_APPS_KEPT]: clock,
  [S.DEALT_ICONS]: (key, value) => digest(key) && DealtIconDeal.safeParse(value).success,
  [S.MADE_APPS_OPENED]: clock,
  // The apps installed on one Mac, each key naming it. An installed page's address stays open.
  [S.APPS_INSTALLED]: never,
};
const sections = new Map<string, Keep>(Object.entries(SECTIONS));
function section(root: string): Keep {
  if (root.startsWith(S.PLUGIN_PREFIX))
    return isWellFormedPluginId(root.slice(S.PLUGIN_PREFIX.length))
      ? SECTIONS[S.PLUGIN_PREFIX]
      : never;
  return sections.get(root) ?? never;
}

/** A value JSON says whole. Settings are; another desktop's newer build could merge in one that is not. */
function plain(value: unknown): boolean {
  if (Array.isArray(value)) return value.every(plain);
  if (value instanceof Uint8Array) return false;
  if (value !== null && typeof value === "object") return Object.values(value).every(plain);
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

/** A NEW document holding only the kept keys. Deleting from a fork and exporting it keeps every deleted key's name, and
 * the deletions would reach the person's other desktops as their own (measured on loro-crdt 1.13.8). Its author is
 * named from its content, so the same settings are the same bytes, and two different copies are never one author. */
function settingsCopy(bytes: Buffer): Buffer {
  const doc = new LoroDoc();
  const copy = new LoroDoc();
  try {
    doc.import(bytes);
    const kept: Record<string, unknown> = {};
    for (const [root, id] of Object.entries(doc.getShallowValue())) {
      if (!id.endsWith(":Map")) continue;
      const keep = section(root);
      const rows = Object.entries(doc.getMap(root).toJSON() as Record<string, unknown>).filter(
        ([key, value]) => plain(value) && keep(key, value),
      );
      if (rows.length) kept[root] = Object.fromEntries(rows);
    }
    const text = canonicalJson(kept);
    copy.setPeerId(BigInt(`0x${sha256(text).slice(0, 16)}`) >> 1n);
    for (const [root, rows] of Object.entries(JSON.parse(text) as Record<string, object>))
      for (const [key, value] of Object.entries(rows)) copy.getMap(root).set(key, value);
    copy.commit();
    return Buffer.from(copy.export({ mode: "snapshot" }));
  } finally {
    doc.free();
    copy.free();
  }
}

const json = (value: unknown) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);

/** The profiles by name, with no account in them: sign-ins never travel, and an account's folder is an absolute path,
 * which would lead a vault imported on the same computer to the first profile's sign-ins. A profile with no folder is
 * given one at its next sign-in. Servers, skills and sparks name a profile by the id kept here. */
const ProfileCopy = ProfileSetSchema.omit({ directory: true }).strip();
function profilesCopy(bytes: Buffer): Buffer {
  const file = JSON.parse(bytes.toString("utf8"));
  if (file?.version !== 2 || !Array.isArray(file.sets)) throw invalid();
  const sets = (file.sets as unknown[])
    .map((set) => ProfileCopy.parse(set))
    .filter((set) => set.kind === "managed");
  const named = sets.some((set) => set.id === file.defaultSet);
  return json({
    version: 2,
    ...(named ? { defaultSet: file.defaultSet } : {}),
    sets,
    profiles: [],
  });
}

// A DEFINITION THAT MAY HOLD A KEY. `mcpServerDefinition` refuses a header an agent keeps apart, an address with a
// question in it, a secret-named flag whose words are set apart, and a token standing alone. What it passes and this does
// not: a header among the arguments, a key named in one word, in JSON, in a connection string or in a command inside a
// command, and an address that is itself the key. A key in a place of its own, with nothing to say so, passes both.

/** An argument that sends a header (`mcp-remote --header "X-Team: a"`). */
const HEADER = /^--headers?(?:=|$)|^(?:-H\s*)?[\w-]+:\s/i;
/** What a key is called, as a word of its own: `apiKey`, `ACCESS_TOKEN` and `--pat`, and neither `monkey` nor
 * `keycloak`. Asked of text whose capitals were parted (`accessToken` as `access_token`). */
const KEY_WORD =
  "(?<![a-z])(?:apikey|key|token|secret|pass|passw(?:or)?d|pwd|passphrase|pat|credential|auth|authorization|cookie)s?";
const KEPT_KEY = [
  // key=value, "key": "value". Not a port (`key:8080`), nor a variable's name in place of a value.
  new RegExp(`${KEY_WORD}["'\\\\]*\\s*(?:=|:(?!//|\\d+(?:/|\\s|$)))\\s*["'\\\\]*[^\\s"'\\\\$]`),
  // --some-key value
  new RegExp(`(?:^|[\\s"'])--?(?:[a-z0-9]+[-_.])*${KEY_WORD}\\s+["']?[^\\s"'$-]`),
  /\bbearer\s+[^\s$]/,
];
/** A part of an address's path that nobody would type, letters and digits by turns: Zapier's and Pipedream's addresses
 * are their own keys. */
const unguessable = (part: string) =>
  part.length >= 16 &&
  part
    .split(/[^a-z0-9]+/i)
    .some((piece) => piece.length >= 8 && (piece.match(/\d+|[a-z]+/gi) ?? []).length >= 4);
function mayHoldKey(words: readonly string[]): boolean {
  const line = words.join(" ");
  const parted = line.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  return (
    words.some((word) => HEADER.test(word)) ||
    KEPT_KEY.some((kept) => kept.test(parted)) ||
    (line.match(/\bhttps?:\/\/[^\s"'?#]+/gi) ?? []).some((address) =>
      address.split("/").slice(3).some(unguessable),
    )
  );
}

/** What each server runs or where it is, and the names of what it reads. The lists that say a value is held in the
 * keychain and which agent was given it stay behind: the values do, and a server would be given without its value and
 * without asking for it. A definition that may hold a key is left out and named. */
function serversCopy(bytes: Buffer, name: string, left: Left): Buffer {
  const keep = AgentExtensionKeep.parse(JSON.parse(bytes.toString("utf8")));
  const servers: Record<string, unknown> = {};
  for (const server of Object.keys(keep.servers).sort()) {
    const { definition: from, keptAt } = keep.servers[server]!;
    const words = from.transport === "stdio" ? [from.command, ...from.args] : [from.url];
    const definition = mayHoldKey(words) ? undefined : mcpServerDefinition(from);
    if (definition) servers[server] = { definition, keptAt };
    else leave(left, `${name}: ${server}`, "server");
  }
  return json({ version: 1, servers, values: [], given: {} });
}

/** The most a copy may be, so that an import can hold it whole. */
export const MAX_COPY = 64 * 1024 * 1024;
/** Whether this name is a copy made here, not the file as it stood. */
export const copied = (name: string) =>
  name === SETTINGS || name === PROFILES || dirname(name) === SERVERS;
/** What of this file an export holds and an import writes. Throws for a file it cannot read. */
export function cleanCopy(name: string, bytes: Buffer, left: Left): Buffer {
  if (name === SETTINGS) return settingsCopy(bytes);
  return name === PROFILES ? profilesCopy(bytes) : serversCopy(bytes, name, left);
}

// --- reading the profile --------------------------------------------------------

type CarriedEntry =
  | { kind: "directory"; name: string }
  | { kind: "file"; name: string; body: Buffer }
  | ({ kind: "file"; name: string; path: string; stamp: string } & Permissions);
type Permissions = { readOnly: boolean; executable?: true };
/** What of a file's permissions travels: that nobody may write it, and that its owner may run it. An imported file is
 * the person's alone, so no more. Windows keeps no bit that says a file may run (a file there runs by its name), so an
 * export made there says it of none; an export opens only on the kind of computer that made it (2026-12-20). */
export const permissions = (name: string, mode: bigint): Permissions => ({
  readOnly: (mode & 0o222n) === 0n,
  ...(inTrees(name) && (mode & 0o100n) !== 0n ? { executable: true as const } : {}),
});
/** How many entries, and how many bytes of the manifest. */
type Room = { entries: number; bytes: number };
type Folder = { name: string; path: string; dev: bigint };
/** Entries that stand or fall together, what they take, and what was left out among them. */
type Part = { name: string; entries: CarriedEntry[]; used: Room; left: Left };
class TooMany extends Error {}

/** The trees' own bound. A spark can clone a whole system's source. */
const TREE_ENTRIES = 50_000;
const part = (name: string): Part => ({
  name,
  entries: [],
  used: { entries: 0, bytes: 0 },
  left: nothingLeft(),
});
const over = (used: Room, room: Room) => used.entries > room.entries || used.bytes > room.bytes;
/** An entry's line in the manifest is under 160 bytes beside its name. */
function add(to: Part, entry: CarriedEntry, room: Room) {
  to.entries.push(entry);
  to.used.entries++;
  to.used.bytes += 160 + Buffer.byteLength(JSON.stringify(entry.name));
  if (over(to.used, room)) throw new TooMany();
}

/** Parts up to a bound. Past it the largest goes, so what stays is the most parts that fit, whatever their order. */
class Shelf {
  readonly parts: Part[] = [];
  readonly used: Room = { entries: 0, bytes: 0 };
  readonly gone = new Set<string>();
  private readonly room: Room;
  constructor(
    room: Room,
    private readonly left: Left,
  ) {
    this.room = { entries: Math.max(0, room.entries), bytes: Math.max(0, room.bytes) };
  }
  async put(name: string, fill: (to: Part, room: Room) => Promise<void>) {
    const next = part(name);
    try {
      await fill(next, this.room);
    } catch (error) {
      if (!(error instanceof TooMany)) throw error;
      this.drop(name);
      return;
    }
    this.count(next, 1);
    this.parts.push(next);
    while (over(this.used, this.room)) {
      const largest = this.parts.reduce((a, b) => (b.used.entries > a.used.entries ? b : a));
      this.parts.splice(this.parts.indexOf(largest), 1);
      this.count(largest, -1);
      this.drop(largest.name);
    }
  }
  private count({ used }: Part, sign: 1 | -1) {
    this.used.entries += sign * used.entries;
    this.used.bytes += sign * used.bytes;
  }
  private drop(name: string) {
    this.gone.add(name);
    leave(this.left, name, "many");
  }
}

/** A file that went away or moved under the reading says ENOENT, or nothing of the system's. */
export function reason(error: unknown): LeftWhy {
  const { code } = error as NodeJS.ErrnoException;
  return code === undefined || code === "ENOENT" ? "changed" : "unreadable";
}
async function look(path: string): Promise<BigIntStats | undefined> {
  try {
    return await lstat(path, { bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** A folder its maker says can be rebuilt: it holds the standard tag (https://bford.info/cachedir), as cargo's does. */
async function rebuilt(folder: string) {
  const path = join(folder, "CACHEDIR.TAG");
  try {
    if (!(await lstat(path)).isFile()) return false;
    const file = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    try {
      const mark = "Signature: 8a477f597d28d172789f06886806bc55";
      const { buffer, bytesRead } = await file.read(Buffer.alloc(mark.length), 0, mark.length, 0);
      return buffer.toString("latin1", 0, bytesRead) === mark;
    } finally {
      await file.close();
    }
  } catch {
    return false;
  }
}

/** Codex reads skills only from `~/.agents/skills`. Turning one on for it moves the copy there and leaves a link in the
 * profile's folder, so what that link leads to is the one copy there is. Exactly that link is followed, to a real
 * folder of the same name; every other is left out. */
async function sharedSkill(link: string, name: string): Promise<Folder | undefined> {
  if (!name.startsWith(`${SKILLS}/`)) return undefined;
  const [, skill, ...deeper] = name.slice(SKILLS.length + 1).split("/");
  if (!skill || deeper.length || !EXTENSION_SKILL_FOLDER_NAME.test(skill)) return undefined;
  try {
    const shared = await realpath(join(homedir(), ".agents", "skills"));
    const target = resolve(dirname(link), await readlink(link));
    if (basename(target) !== skill || (await realpath(dirname(target))) !== shared)
      return undefined;
    const path = join(shared, skill);
    return { name, path, dev: (await directory(path)).dev };
  } catch {
    return undefined;
  }
}

/** A folder and its files into `to`. Answers the folders in it. */
async function gather(from: Folder, to: Part, room: Room): Promise<Folder[]> {
  let names: string[];
  try {
    names = (await readdir(from.path)).sort();
  } catch (error) {
    leave(to.left, from.name, reason(error));
    return [];
  }
  add(to, { kind: "directory", name: from.name }, room);
  const folders: Folder[] = [];
  const taken = new Set<string>();
  for (const base of names) {
    const name = `${from.name}/${base}`;
    if (REBUILT.has(base) || GRANTS.test(name)) continue;
    if (
      !portable(name) ||
      disguised(name) ||
      Buffer.byteLength(name) > LONGEST ||
      taken.has(folded(base))
    ) {
      leave(to.left, name, "name");
      continue;
    }
    const path = join(from.path, base);
    let info: BigIntStats;
    try {
      info = await lstat(path, { bigint: true });
    } catch (error) {
      leave(to.left, name, reason(error));
      continue;
    }
    if (info.isSymbolicLink()) {
      const shared = await sharedSkill(path, name);
      if (shared) folders.push(shared);
      else leave(to.left, name, "link");
    } else if (info.dev !== from.dev) leave(to.left, name, "drive");
    else if (info.isDirectory()) folders.push({ name, path, dev: from.dev });
    else if (info.isFile()) {
      const stands = { path, stamp: fingerprint(info), ...permissions(name, info.mode) };
      add(to, { kind: "file", name, ...stands }, room);
    } else leave(to.left, name, "special");
    taken.add(folded(base));
  }
  return folders;
}
async function gatherAll(from: Folder, to: Part, room: Room) {
  for (const folder of await gather(from, to, room))
    if (!(await rebuilt(folder.path))) await gatherAll(folder, to, room);
}

/** The person's folders. When they are more than one export takes, the files directly in each spark's folder come
 * first (its brief is one, and without it the spark cannot start), and the folders in them after, the largest left out
 * whole: half a folder is worth less than none, and a cloned project is where the many files are. */
async function trees(profile: string, room: Room, left: Left): Promise<Part[]> {
  const limit: Room = { ...room, entries: Math.min(room.entries, TREE_ENTRIES) };
  const own = new Shelf(limit, left);
  const inside: Folder[] = [];
  async function level(folder: Folder, levels: number) {
    let folders: Folder[] = [];
    await own.put(folder.name, async (to) => {
      folders = await gather(folder, to, limit);
    });
    for (const inner of folders) {
      if (levels > 0) await level(inner, levels - 1);
      else if (!(await rebuilt(inner.path))) inside.push(inner);
    }
  }
  for (const { name, levels } of TREES) {
    const path = join(profile, ...name.slice(AT.length).split("/"));
    try {
      const info = await look(path);
      if (info?.isDirectory()) await level({ name, path, dev: info.dev }, levels);
      else if (info) leave(left, name, info.isSymbolicLink() ? "link" : "special");
    } catch (error) {
      leave(left, name, reason(error));
    }
  }
  const held = (name: string): boolean =>
    name === "profile" || (!own.gone.has(name) && held(dirname(name)));
  const deep = new Shelf(
    { entries: limit.entries - own.used.entries, bytes: limit.bytes - own.used.bytes },
    left,
  );
  for (const folder of inside)
    if (held(folder.name)) await deep.put(folder.name, (to, space) => gatherAll(folder, to, space));
  return [...own.parts.filter((each) => held(each.name)), ...deep.parts];
}

/** Everything an export takes from this profile that fits this room. Every folder comes before what is in it. */
export async function carried(
  profile: string,
  room: Room,
  left = nothingLeft(),
): Promise<{ entries: CarriedEntry[]; left: Left }> {
  const files = new Shelf(room, left);
  const path = (name: string) => join(profile, ...name.slice(AT.length).split("/"));
  async function names(folder: string) {
    try {
      const info = await look(path(folder));
      if (info?.isDirectory()) return (await readdir(path(folder))).sort();
      if (info) leave(left, folder, info.isSymbolicLink() ? "link" : "special");
    } catch (error) {
      leave(left, folder, reason(error));
    }
    return [];
  }
  /** The file as it stands, or its copy. `spare`: the copy an interrupted save kept beside it. */
  async function take(name: string, spare?: string) {
    let why: LeftWhy | undefined;
    for (const from of spare ? [name, spare] : [name]) {
      try {
        const info = await look(path(from));
        if (!info) continue;
        // An agent profile can be called Aux, and a plugin aux.mixer.
        if (!portable(name)) return leave(left, name, "name");
        if (!info.isFile() || (info.nlink !== 1n && !copied(name))) {
          why = info.isFile() || info.isSymbolicLink() ? "link" : "special";
          continue;
        }
        await files.put(name, async (to, space) => {
          add(to, { kind: "directory", name: dirname(name) }, space);
          if (!copied(name)) {
            const entry = { name, path: path(name), stamp: fingerprint(info), readOnly: false };
            add(to, { kind: "file", ...entry }, space);
            return;
          }
          const body = cleanCopy(name, await readSafe(path(from), 4 * MAX_COPY), to.left);
          // What an import would not write as it stands is not worth keeping.
          if (body.length > MAX_COPY || !cleanCopy(name, body, nothingLeft()).equals(body))
            throw invalid();
          add(to, { kind: "file", name, body }, space);
        });
        return;
      } catch {
        why ??= "unreadable";
      }
    }
    if (why) leave(left, name, why);
  }
  await take(SETTINGS, `${SETTINGS}.last-good`);
  await take(TERMINAL);
  await take(PROFILES);
  for (const base of await names(SERVERS))
    if (carriedName(`${SERVERS}/${base}`, "file")) await take(`${SERVERS}/${base}`);
  for (const id of await names(PLUGINS))
    if (carriedName(`${PLUGINS}/${id}`, "directory")) await take(`${PLUGINS}/${id}/config.json`);
  const { entries: spent, bytes } = files.used;
  const folders = await trees(
    profile,
    { entries: room.entries - spent, bytes: room.bytes - bytes },
    left,
  );

  const made = new Set(PROFILE_FOLDERS);
  const entries: CarriedEntry[] = [];
  function folder(name: string) {
    if (made.has(name)) return;
    folder(dirname(name));
    made.add(name);
    entries.push({ kind: "directory", name });
  }
  for (const each of [...files.parts, ...folders]) {
    for (const entry of each.entries) {
      if (entry.kind === "directory") folder(entry.name);
      else entries.push(entry);
    }
    left.total += each.left.total;
    left.items.push(...each.left.items.slice(0, NAMED - left.items.length));
  }
  return { entries, left };
}
