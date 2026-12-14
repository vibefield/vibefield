import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  BROWSER_DESK_PROFILE_REF,
  BROWSER_PROFILE_COLORS,
  BROWSER_PROFILE_ID_MINTED_CHARS,
  BROWSER_PROFILE_ID_PATTERN,
  BROWSER_PROFILES_NAMED_MAX,
  BrowserProfiles,
  emptyBrowserProfiles,
  LAYOUT,
} from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  BROWSER_PROFILES_REMOVED_KEPT,
  BrowserProfilesStore,
  LEFTOVER_MIN_AGE_MS,
  mintBrowserProfileId,
  profilesRootOf,
  readBrowserProfiles,
} from "../src/main/live-surfaces/browser-profiles";
import { sweepRemovedBrowserProfiles } from "../src/main/live-surfaces/browser-profiles-sweep";
import { directoryLink, plantLeafLink } from "./link-fixtures";
import { tempDir } from "./temp-dir";

// BP-S3 (2026-11-27) — main keeps the person's browser profiles on this Mac in ONE file beside the profiles' folders
// (`<user root>/browser/profiles.json`, LAYOUT.BROWSER_PROFILES_FILE): written whole (a sibling temporary, then a
// rename), its writes one at a time, a file it can't read a NAMED failed state that every door answers and nothing is
// written over, and a label never in a log line. The contract's fixtures are read here as main's side of them.

const FIXTURES = join(import.meta.dirname, "../../contracts/fixtures");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

const [VIOLET, AQUA, ROSE, LIME] = BROWSER_PROFILE_COLORS;
const id = (seed: string) => `p-${seed.repeat(24).slice(0, 24)}`;
const WORK = id("w0");
const HOME = id("h1");
/** BP mend 4: a pid no process of this Mac stands under (past the kernel's most), and a clock past every leftover's age */
const DEAD = 99_999_000;
const LATER = Date.now() + 10 * LEFTOVER_MIN_AGE_MS;
/** `n` removed ids, none of the rows' own */
const filler = (n: number): string[] =>
  Array.from({ length: n }, (_, index) => `p-${String(index).padStart(24, "0")}`);
/** labels no log line may carry */
const CANARY = "Canary Profile Label Zeta";
const CANARY_TOO = "Second Canary Label Eta";

/** a fresh user root and its list's file, as main joins it */
function where(): { readonly userRoot: string; readonly file: string } {
  const userRoot = join(tempDir("vf-bp-s3-store-"), "users", "1");
  return { userRoot, file: join(userRoot, ...LAYOUT.BROWSER_PROFILES_FILE) };
}

/** a logger that keeps every argument it was handed, children included: the never-its-label sweep reads them all */
function said() {
  const lines: { level: string; event: string; message: string; rest: unknown[] }[] = [];
  const at =
    (level: string) =>
    (event: string, message: string, ...rest: unknown[]) => {
      lines.push({ level, event, message, rest });
    };
  const logger = {
    trace: at("trace"),
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    fatal: at("fatal"),
    child: () => logger,
  } as unknown as Logger;
  return { logger, lines };
}

function open(
  file: string,
  extra: Partial<ConstructorParameters<typeof BrowserProfilesStore>[0]> = {},
) {
  const { logger, lines } = said();
  const changes: BrowserProfiles[] = [];
  const store = new BrowserProfilesStore({
    file,
    logger,
    onChanged: (list) => changes.push(list),
    ...extra,
  });
  return { store, lines, changes };
}

function seed(file: string, list: unknown): string {
  mkdirSync(dirname(file), { recursive: true });
  const text = `${JSON.stringify(list, null, 2)}\n`;
  writeFileSync(file, text);
  return text;
}

const record = (profileId: string, label = "Work", color: string = VIOLET) => ({
  id: profileId,
  label,
  color,
  createdAt: "2026-11-27T06:20:11.482Z",
});

describe("BP-S3 — the list's file", () => {
  it("with no file, lists the empty list (the contract's fixture) and makes no file to say so", async () => {
    const { file } = where();
    const { store } = open(file);
    expect(await store.list()).toEqual({
      status: "listed",
      list: fixture("browser-profiles.empty"),
    });
    expect(readBrowserProfiles(file)).toEqual({ status: "listed", list: emptyBrowserProfiles() });
    expect(existsSync(file)).toBe(false);
    expect(existsSync(dirname(file))).toBe(false);
  });

  it("lists the contract's fixture as main keeps it", async () => {
    const { file } = where();
    seed(file, fixture("browser-profiles.valid"));
    expect(await open(file).store.list()).toEqual(fixture("browser-profiles-list-result.listed"));
  });

  it("is kept beside the profiles' folders, the person's own: 0600 in a 0700 folder", async () => {
    const { userRoot, file } = where();
    const { store } = open(file);
    await store.create({ label: "Work", color: VIOLET });
    expect(dirname(file)).toBe(dirname(join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR)));
    if (process.platform !== "win32") {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(dirname(file)).mode & 0o777).toBe(0o700);
    }
  });

  it("writes go to a temporary, then a rename: the old file is never rewritten in place, and nothing is left beside it", async () => {
    const { file } = where();
    const before = seed(file, { profiles: [record(WORK)], removed: [], lastUsed: "desk" });
    // a second name for the old file's bytes: a write in place would change what it reads, a rename leaves it as it was
    linkSync(file, `${file}.held`);
    const { store } = open(file);
    expect((await store.create({ label: "Home", color: AQUA })).status).toBe("done");
    expect(readFileSync(`${file}.held`, "utf8")).toBe(before);
    expect(readFileSync(file, "utf8")).not.toBe(before);
    // BP mend 4 (2026-11-29): the temporary was the profiles root's (made for it), and is gone from there too
    expect(readdirSync(dirname(file)).sort()).toEqual([
      "profiles",
      "profiles.json",
      "profiles.json.held",
    ]);
    expect(readdirSync(profilesRootOf(file))).toEqual([]);
  });

  it("a folder that takes no new name refuses the write as `unwritable` and leaves the file as it was: no write in place", async () => {
    if (process.platform === "win32") return;
    const { file } = where();
    const before = seed(file, { profiles: [record(WORK)], removed: [], lastUsed: "desk" });
    const { store, changes, lines } = open(file);
    chmodSync(dirname(file), 0o500);
    try {
      expect(await store.create({ label: CANARY, color: AQUA })).toEqual({
        status: "refused",
        reason: "unwritable",
      });
    } finally {
      chmodSync(dirname(file), 0o700);
    }
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(changes).toEqual([]);
    expect(lines.map((line) => [line.level, line.event])).toContainEqual([
      "warn",
      "desktop.live_surfaces.browser_profiles_unwritable",
    ]);
    expect(JSON.stringify(lines)).not.toContain(CANARY);
  });
});

describe("BP-S3 — a file main can't read is a NAMED failed state, never an empty list", () => {
  // each with the failure's name the log line says it by (BP mend, 2026-11-27): JSON's own, or the list's shape's
  const corrupt = [
    ["not JSON", "{ not json", "SyntaxError"],
    ["empty", "", "SyntaxError"],
    [
      "not this shape",
      JSON.stringify({ profiles: "Work", removed: [], lastUsed: "desk" }),
      "ZodError",
    ],
    // (BP mend 3, 2026-11-28: a rule one record breaks — listed and removed, past the bound — sets that record aside,
    // below; the list stands. Only a file that is no list at all is `corrupt`.)
    [
      "no removed list",
      JSON.stringify({ profiles: [record(WORK, CANARY)], lastUsed: "desk" }),
      "ZodError",
    ],
    ["not an object", JSON.stringify([record(WORK, CANARY)]), "ZodError"],
  ] as const;

  for (const [what, text, code] of corrupt) {
    it(`answers ${what} as \`corrupt\` at every door, and writes nothing over it`, async () => {
      const { file } = where();
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      const { store, changes, lines } = open(file);
      expect(await store.list()).toEqual(fixture("browser-profiles-list-result.unreadable"));
      const refused = { status: "refused", reason: "unreadable" };
      expect(await store.create({ label: CANARY_TOO, color: VIOLET })).toEqual(refused);
      expect(await store.rename({ id: WORK, label: CANARY_TOO })).toEqual(refused);
      expect(await store.recolor({ id: WORK, color: ROSE })).toEqual(refused);
      expect(await store.remove({ id: WORK })).toEqual(refused);
      expect(await store.setLastUsed({ ref: BROWSER_DESK_PROFILE_REF })).toEqual(refused);
      // BP mend 3: Clear all is never taken away — the desk's and every open page's, the rest said unreached
      expect(store.toClear({ all: true })).toEqual({
        refs: [BROWSER_DESK_PROFILE_REF],
        open: true,
        unreached: true,
      });
      expect(store.toClear({ profile: WORK })).toEqual(refused);
      // the desk's folder is found without the list: it still clears
      expect(store.toClear({ profile: BROWSER_DESK_PROFILE_REF })).toEqual({
        refs: [BROWSER_DESK_PROFILE_REF],
        open: false,
      });
      expect(store.mintable(WORK)).toBe("unreadable");
      expect(readFileSync(file, "utf8")).toBe(text);
      expect(readdirSync(dirname(file))).toEqual(["profiles.json"]);
      expect(changes).toEqual([]);
      // said once, in words that say what to do, naming the list by its role and the failure by its name: never the
      // file (BP mend, 2026-11-27) and never what it holds
      const warned = lines.filter(
        (line) => line.event === "desktop.live_surfaces.browser_profiles_unreadable",
      );
      expect(warned).toHaveLength(1);
      expect(warned[0]?.level).toBe("warn");
      expect(warned[0]?.message).toMatch(/moved aside by hand/u);
      expect(warned[0]?.rest.at(-1)).toEqual({ problem: "corrupt", code });
      expect(JSON.stringify(lines)).not.toContain(dirname(file));
      expect(JSON.stringify(lines)).not.toContain(CANARY);
      expect(JSON.stringify(lines)).not.toContain(CANARY_TOO);
    });
  }

  // BP mend (2026-11-27): the unreadable line said the list's FULL PATH, and a path under the user's root names the
  // account (its folder is the user's id); the start's sweep reads the list, so a bad file said it at every start. The
  // line names the list by its role and the failure by its code (an errno's, or a parse failure's name), never a path.
  it("says the list by its role and the failure by its code — never the file's path or the user's id", async () => {
    const ACCOUNT = "48213977";
    const faults = [
      ["{ not json", { problem: "corrupt", code: "SyntaxError" }],
      [
        JSON.stringify({ profiles: [], removed: "all", lastUsed: "desk" }),
        { problem: "corrupt", code: "ZodError" },
      ],
      // a folder in the file's place: the read itself fails
      [null, { problem: "unreadable", code: "EISDIR" }],
    ] as const;
    for (const [text, attrs] of faults) {
      const userRoot = join(tempDir("vf-bp-mend-store-"), "users", ACCOUNT);
      const file = join(userRoot, ...LAYOUT.BROWSER_PROFILES_FILE);
      mkdirSync(text === null ? file : dirname(file), { recursive: true });
      if (text !== null) writeFileSync(file, text);
      const { store, lines } = open(file);
      expect((await store.list()).status).toBe("unreadable");
      store.mintable(WORK);
      const warned = lines.filter(
        (line) => line.event === "desktop.live_surfaces.browser_profiles_unreadable",
      );
      expect(warned, attrs.code).toHaveLength(1);
      expect(warned[0]?.message, attrs.code).toMatch(/^the browser profiles' list can't be read/u);
      expect(warned[0]?.rest.at(-1), attrs.code).toEqual(attrs);
      // the logger was handed no path at all, and nothing of the account
      const handed = JSON.stringify(lines);
      expect(handed, attrs.code).not.toMatch(/[\\/]/u);
      expect(handed, attrs.code).not.toContain(ACCOUNT);
      expect(handed, attrs.code).not.toContain("profiles.json");
    }
  });

  it("answers a file the read itself fails on (a folder in its place) as `unreadable`", async () => {
    const { file } = where();
    mkdirSync(file, { recursive: true });
    const { store } = open(file);
    expect(await store.list()).toEqual({ status: "unreadable", problem: "unreadable" });
    expect(await store.create({ label: "Work", color: VIOLET })).toEqual({
      status: "refused",
      reason: "unreadable",
    });
    expect(statSync(file).isDirectory()).toBe(true);
  });

  it("reads again once the file is moved aside by hand: the next list is the empty one, and a create writes", async () => {
    const { file } = where();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "{ not json");
    const { store, lines } = open(file);
    expect((await store.list()).status).toBe("unreadable");
    renameSync(file, `${file}.aside`);
    expect(await store.list()).toEqual({ status: "listed", list: emptyBrowserProfiles() });
    expect((await store.create({ label: "Work", color: VIOLET })).status).toBe("done");
    expect(readFileSync(`${file}.aside`, "utf8")).toBe("{ not json");
    // a second fault is said again: once per time the file goes bad
    writeFileSync(file, "[]");
    expect((await store.list()).status).toBe("unreadable");
    expect(
      lines.filter((line) => line.event === "desktop.live_surfaces.browser_profiles_unreadable"),
    ).toHaveLength(2);
  });
});

describe("BP-S3 — create", () => {
  it("mints a well-formed id (`p-` and 24 of [a-z0-9]), keeps the label trimmed and the light, stamps when, and tells every window the whole list", async () => {
    const { file } = where();
    const { store, changes } = open(file, { now: () => Date.UTC(2026, 10, 27, 6, 30) });
    const result = await store.create({ label: "  Work  ", color: LIME });
    if (result.status !== "done") throw new Error(`refused: ${result.reason}`);
    expect(result.profile.id).toMatch(BROWSER_PROFILE_ID_PATTERN);
    expect(result.profile.id).toMatch(/^p-[a-z0-9]{24}$/u);
    expect(result.profile).toEqual({
      id: result.profile.id,
      label: "Work",
      color: LIME,
      createdAt: "2026-11-27T06:30:00.000Z",
    });
    const kept = BrowserProfiles.parse(JSON.parse(readFileSync(file, "utf8")));
    expect(kept).toEqual({ profiles: [result.profile], removed: [], lastUsed: "desk" });
    expect(changes).toEqual([kept]);
  });

  it("mints its ids from a CSPRNG: never the same twice, each of the rule", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 2000; i += 1) {
      const minted = mintBrowserProfileId();
      expect(minted).toHaveLength(2 + BROWSER_PROFILE_ID_MINTED_CHARS);
      expect(minted).toMatch(BROWSER_PROFILE_ID_PATTERN);
      ids.add(minted);
    }
    expect(ids.size).toBe(2000);
  });

  it("never mints an id the list holds or removed: it draws again", async () => {
    const { file } = where();
    seed(file, { profiles: [record(WORK)], removed: [HOME], lastUsed: "desk" });
    const fresh = id("f3");
    const drawn = [WORK, HOME, fresh];
    const { store } = open(file, { mintId: () => drawn.shift() ?? id("x9") });
    const result = await store.create({ label: "Third", color: ROSE });
    expect(result.status === "done" && result.profile.id).toBe(fresh);
  });

  it("refuses a 65th profile (Default and 63 named make 64) as `full`, and writes nothing", async () => {
    const { file } = where();
    const full = {
      profiles: Array.from({ length: BROWSER_PROFILES_NAMED_MAX }, (_, index) =>
        record(`p-${String(index).padStart(24, "0")}`),
      ),
      removed: [],
      lastUsed: "desk",
    };
    const before = seed(file, full);
    const { store, changes } = open(file);
    expect(await store.create({ label: "One more", color: AQUA })).toEqual({
      status: "refused",
      reason: "full",
    });
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(changes).toEqual([]);
    // one removed, one more fits again
    expect((await store.remove({ id: full.profiles[0]?.id ?? "" })).status).toBe("done");
    expect((await store.create({ label: "One more", color: AQUA })).status).toBe("done");
  });
});

describe("BP-S3 — rename, recolour, remove and the one used last", () => {
  it("renames and recolours one listed profile and leaves the others as they were", async () => {
    const { file } = where();
    seed(file, {
      profiles: [record(WORK), record(HOME, "Home", AQUA)],
      removed: [],
      lastUsed: "desk",
    });
    const { store, changes } = open(file);
    expect(await store.rename({ id: WORK, label: " Studio " })).toEqual({
      status: "done",
      profile: record(WORK, "Studio"),
    });
    expect(await store.recolor({ id: WORK, color: ROSE })).toEqual({
      status: "done",
      profile: record(WORK, "Studio", ROSE),
    });
    const kept = BrowserProfiles.parse(JSON.parse(readFileSync(file, "utf8")));
    expect(kept.profiles).toEqual([record(WORK, "Studio", ROSE), record(HOME, "Home", AQUA)]);
    expect(changes).toHaveLength(2);
    expect(changes.at(-1)).toEqual(kept);
  });

  it("refuses a profile that is not listed, never one, or removed, as `not-listed`", async () => {
    const { file } = where();
    const before = seed(file, { profiles: [record(WORK)], removed: [HOME], lastUsed: "desk" });
    const { store, changes } = open(file);
    const notListed = { status: "refused", reason: "not-listed" };
    for (const other of [HOME, id("n4")]) {
      expect(await store.rename({ id: other, label: "Mine" })).toEqual(notListed);
      expect(await store.recolor({ id: other, color: ROSE })).toEqual(notListed);
      expect(await store.remove({ id: other })).toEqual(notListed);
      expect(await store.setLastUsed({ ref: other })).toEqual(notListed);
    }
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(changes).toEqual([]);
  });

  it("remove takes the profile off the list and keeps its id removed for good; the desk's is then the one used last", async () => {
    const { file, userRoot } = where();
    seed(file, { profiles: [record(WORK), record(HOME, "Home")], removed: [], lastUsed: WORK });
    // its folder is BP-S7's to clear and delete, never a removal's here
    const folder = join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR, "a".repeat(40));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "Cookies"), "kept");
    const { store, changes } = open(file);
    expect(await store.remove({ id: WORK })).toEqual({ status: "done" });
    expect(BrowserProfiles.parse(JSON.parse(readFileSync(file, "utf8")))).toEqual({
      profiles: [record(HOME, "Home")],
      removed: [WORK],
      lastUsed: BROWSER_DESK_PROFILE_REF,
    });
    expect(await store.remove({ id: HOME })).toEqual({ status: "done" });
    const after = BrowserProfiles.parse(JSON.parse(readFileSync(file, "utf8")));
    expect(after.removed).toEqual([WORK, HOME]);
    expect(changes.map((list) => list.removed)).toEqual([[WORK], [WORK, HOME]]);
    expect(readFileSync(join(folder, "Cookies"), "utf8")).toBe("kept");
  });

  it("sets the one used last to the desk's or a listed id, and writes nothing for the same one again", async () => {
    const { file } = where();
    seed(file, { profiles: [record(WORK)], removed: [], lastUsed: "desk" });
    const { store, changes } = open(file);
    expect(await store.setLastUsed({ ref: WORK })).toEqual({ status: "done" });
    expect(BrowserProfiles.parse(JSON.parse(readFileSync(file, "utf8"))).lastUsed).toBe(WORK);
    const before = readFileSync(file, "utf8");
    expect(await store.setLastUsed({ ref: WORK })).toEqual({ status: "done" });
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(changes).toHaveLength(1);
    expect(await store.setLastUsed({ ref: BROWSER_DESK_PROFILE_REF })).toEqual({ status: "done" });
    expect(changes.map((list) => list.lastUsed)).toEqual([WORK, BROWSER_DESK_PROFILE_REF]);
  });
});

describe("BP-S3 — what main's mint and Clear read of the list", () => {
  it("names a ref's standing for the mint: listed, removed, unlisted", () => {
    const { file } = where();
    seed(file, { profiles: [record(WORK)], removed: [HOME], lastUsed: "desk" });
    const { store } = open(file);
    expect(store.mintable(WORK)).toBe("listed");
    expect(store.mintable(HOME)).toBe("removed");
    expect(store.mintable(id("n4"))).toBe("unlisted");
    expect(store.mintable("Work")).toBe("unlisted");
  });

  it("reads the file at each ask, so a removal is refused at the next mint", async () => {
    const { file } = where();
    const { store } = open(file);
    const made = await store.create({ label: "Work", color: VIOLET });
    if (made.status !== "done") throw new Error(made.reason);
    expect(store.mintable(made.profile.id)).toBe("listed");
    await store.remove({ id: made.profile.id });
    expect(store.mintable(made.profile.id)).toBe("removed");
  });

  it("plans Clear: one profile, the desk's or a listed one, alone; all, the desk's and every listed one with the open pages'", () => {
    const { file } = where();
    seed(file, {
      profiles: [record(WORK), record(HOME, "Home")],
      removed: [id("g2")],
      lastUsed: "desk",
    });
    const { store } = open(file);
    expect(store.toClear({ profile: BROWSER_DESK_PROFILE_REF })).toEqual({
      refs: [BROWSER_DESK_PROFILE_REF],
      open: false,
    });
    expect(store.toClear({ profile: HOME })).toEqual({ refs: [HOME], open: false });
    expect(store.toClear({ profile: id("g2") })).toEqual({
      status: "refused",
      reason: "not-listed",
    });
    expect(store.toClear({ profile: id("n4") })).toEqual({
      status: "refused",
      reason: "not-listed",
    });
    expect(store.toClear({ all: true })).toEqual({
      refs: [BROWSER_DESK_PROFILE_REF, WORK, HOME],
      open: true,
    });
  });
});

describe("BP-S3 — a label never reaches a log line: a log names a profile by its id", () => {
  it("creates, renames, recolours, removes and refuses, and no line carries a label", async () => {
    const { file } = where();
    const { store, lines } = open(file);
    const made = await store.create({ label: CANARY, color: VIOLET });
    if (made.status !== "done") throw new Error(made.reason);
    await store.rename({ id: made.profile.id, label: CANARY_TOO });
    await store.recolor({ id: made.profile.id, color: AQUA });
    await store.setLastUsed({ ref: made.profile.id });
    await store.rename({ id: id("n4"), label: CANARY });
    await store.remove({ id: made.profile.id });
    expect(lines.length).toBeGreaterThan(0);
    const text = JSON.stringify(lines);
    expect(text).not.toContain(CANARY);
    expect(text).not.toContain(CANARY_TOO);
    // and the changes are said, by id
    expect(lines.map((line) => line.event)).toEqual(
      expect.arrayContaining([
        "desktop.live_surfaces.browser_profile_created",
        "desktop.live_surfaces.browser_profile_renamed",
        "desktop.live_surfaces.browser_profile_removed",
      ]),
    );
    expect(text).toContain(made.profile.id);
  });
});

describe("BP-S3 — one change at a time", () => {
  it("a create and a remove asked together leave a parseable file with both done", async () => {
    const { file } = where();
    seed(file, { profiles: [record(WORK), record(HOME, "Home")], removed: [], lastUsed: "desk" });
    const { store, changes } = open(file);
    const [created, removed] = await Promise.all([
      store.create({ label: "New", color: ROSE }),
      store.remove({ id: WORK }),
    ]);
    if (created.status !== "done") throw new Error(created.reason);
    expect(removed).toEqual({ status: "done" });
    const kept = BrowserProfiles.parse(JSON.parse(readFileSync(file, "utf8")));
    expect(kept.profiles.map((profile) => profile.id)).toEqual([HOME, created.profile.id]);
    expect(kept.removed).toEqual([WORK]);
    expect(changes).toHaveLength(2);
    expect(changes.at(-1)).toEqual(kept);
  });

  it("many asked at once all land, in the order asked, and the file parses after each", async () => {
    const { file } = where();
    const { store, changes } = open(file);
    const asked = Array.from({ length: 12 }, (_, index) =>
      store.create({
        label: `Profile ${index}`,
        color: BROWSER_PROFILE_COLORS[index % 4] ?? VIOLET,
      }),
    );
    const results = await Promise.all(asked);
    expect(results.every((result) => result.status === "done")).toBe(true);
    const kept = BrowserProfiles.parse(JSON.parse(readFileSync(file, "utf8")));
    expect(kept.profiles.map((profile) => profile.label)).toEqual(
      Array.from({ length: 12 }, (_, index) => `Profile ${index}`),
    );
    expect(changes.map((list) => list.profiles.length)).toEqual(
      Array.from({ length: 12 }, (_, index) => index + 1),
    );
  });

  it("a write that fails answers `unwritable`, tells nobody, and the next change still goes", async () => {
    const { file } = where();
    let failNext = true;
    const { store, changes, lines } = open(file, {
      write: async (path, text) => {
        if (failNext) {
          failNext = false;
          throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
        }
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
      },
    });
    expect(await store.create({ label: CANARY, color: VIOLET })).toEqual({
      status: "refused",
      reason: "unwritable",
    });
    expect(existsSync(file)).toBe(false);
    expect(changes).toEqual([]);
    expect((await store.create({ label: "Work", color: VIOLET })).status).toBe("done");
    expect(changes).toHaveLength(1);
    expect(JSON.stringify(lines)).not.toContain(CANARY);
  });
});

// BP mend 3 (2026-11-28) — ONE RECORD THIS BUILD CAN'T READ NEVER LOCKS THE LIST. A light it does not know (a later
// build's) is read, and its record stands; a record that fails outright is set aside alone — listed nowhere, minted never,
// said by its id (never its label) — and written back as it was with every change, so the build that wrote it finds it.
describe("BP mend 3 — a record this build can't read is set aside alone; the list stands", () => {
  it("a light this build does not know is read: its record is listed, minted and cleared, and a change keeps it as it was", async () => {
    const { file } = where();
    seed(file, {
      profiles: [record(WORK, "Work", "amber"), record(HOME, "Home")],
      removed: [],
      lastUsed: WORK,
    });
    const { store } = open(file);
    const list = await store.list();
    expect(list.status).toBe("listed");
    expect(list.status === "listed" ? list.list.profiles.map((p) => [p.id, p.color]) : []).toEqual([
      [WORK, "amber"],
      [HOME, VIOLET],
    ]);
    expect(store.mintable(WORK)).toBe("listed");
    expect(store.toClear({ profile: WORK })).toEqual({ refs: [WORK], open: false });
    expect(await store.rename({ id: HOME, label: "Personal" })).toMatchObject({ status: "done" });
    const kept = JSON.parse(readFileSync(file, "utf8"));
    expect(kept.profiles[0]).toEqual(record(WORK, "Work", "amber"));
  });

  it("a record that fails outright is set aside alone: the others are listed and minted, every change goes on, and it is written back as it was", async () => {
    const { file } = where();
    const broken = { ...record(HOME, CANARY), createdAt: "yesterday", later: { kept: true } };
    seed(file, { profiles: [record(WORK), broken], removed: [], lastUsed: HOME, later: 7 });
    const { store, lines } = open(file);
    const list = await store.list();
    expect(list.status === "listed" ? list.list.profiles.map((p) => p.id) : list).toEqual([WORK]);
    // the one used last was the set-aside one: the desk's, as the list reads it
    expect(list.status === "listed" ? list.list.lastUsed : list).toBe(BROWSER_DESK_PROFILE_REF);
    expect(store.mintable(WORK)).toBe("listed");
    expect(store.mintable(HOME)).toBe("unlisted");
    expect(store.toClear({ all: true })).toEqual({
      refs: [BROWSER_DESK_PROFILE_REF, WORK],
      open: true,
      unreached: true,
    });
    const made = await store.create({ label: "Clients", color: AQUA });
    expect(made.status).toBe("done");
    const written = JSON.parse(readFileSync(file, "utf8"));
    expect(written.profiles.at(-1)).toEqual(broken);
    expect(written.later).toBe(7);
    // said by its id, once, never by its label
    const aside = lines.filter(
      (line) => line.event === "desktop.live_surfaces.browser_profiles_set_aside",
    );
    expect(aside).toHaveLength(1);
    expect(aside[0]?.rest.at(-1)).toEqual({ entries: [HOME], count: 1 });
    expect(JSON.stringify(lines)).not.toContain(CANARY);
  });

  it("an id listed twice, one listed and removed, and one past the most a list holds are each set aside alone — by place where it has no id", async () => {
    const { file } = where();
    const named = Array.from({ length: BROWSER_PROFILES_NAMED_MAX }, (_, index) =>
      record(`p-${String(index).padStart(24, "0")}`, `P${index}`),
    );
    const past = record(id("x9"), CANARY_TOO);
    seed(file, {
      profiles: [
        ...named,
        record(WORK),
        past,
        record(named[0]?.id ?? "", "Again"),
        { label: CANARY },
      ],
      removed: [WORK, 7],
      lastUsed: "desk",
    });
    const { store, lines } = open(file);
    const list = await store.list();
    expect(list.status === "listed" ? list.list.profiles.length : list).toBe(
      BROWSER_PROFILES_NAMED_MAX,
    );
    expect(list.status === "listed" ? list.list.removed : list).toEqual([WORK]);
    const aside = lines.find(
      (line) => line.event === "desktop.live_surfaces.browser_profiles_set_aside",
    );
    const entries = (aside?.rest.at(-1) as { entries: string[] } | undefined)?.entries ?? [];
    expect(entries).toEqual([
      "removed[1]",
      WORK,
      past.id,
      named[0]?.id,
      `profiles[${BROWSER_PROFILES_NAMED_MAX + 3}]`,
    ]);
    expect(JSON.stringify(lines)).not.toContain(CANARY);
    expect(JSON.stringify(lines)).not.toContain(CANARY_TOO);
  });
});

// BP mend 3 (2026-11-28) — MAIN HOLDS THE NAME RULE: a create's or a rename's name is never Default's and never another
// listed profile's, compared as the person reads them (case aside), refused `taken` — two windows racing, or any code that
// reaches the door, never make two of one name. (At most 40: the params' schema, contracts.)
describe("BP mend 3 — main holds the name rule", () => {
  it("refuses Default and a listed profile's name, case aside, at a create and a rename; its own name in another case renames", async () => {
    const { file } = where();
    seed(file, {
      profiles: [record(WORK, "Work"), record(HOME, "Home")],
      removed: [],
      lastUsed: "desk",
    });
    const { store, changes } = open(file);
    const taken = { status: "refused", reason: "taken" };
    for (const label of ["work", " WORK ", "Default", "default"])
      expect(await store.create({ label, color: ROSE }), label).toEqual(taken);
    expect(await store.rename({ id: HOME, label: "work" })).toEqual(taken);
    expect(await store.rename({ id: HOME, label: "DEFAULT" })).toEqual(taken);
    expect(changes).toEqual([]);
    expect(await store.rename({ id: WORK, label: "WORK" })).toMatchObject({
      status: "done",
      profile: { label: "WORK" },
    });
    // two asked at once with one name: one is made
    const [a, b] = await Promise.all([
      store.create({ label: "Clients", color: ROSE }),
      store.create({ label: "clients", color: LIME }),
    ]);
    expect([a.status, b.status]).toEqual(["done", "refused"]);
  });
});

// BP mend 3 (2026-11-28) — THE READ IS BOUNDED, AND THE LIST'S LEFTOVERS ARE SWEPT: a file past the bound is a named state
// (`oversize`), never read and never written over; a crash's temporaries beside the list are removed at the start — files
// of the temporary's own name alone, never a link, never this process's own.
describe("BP mend 3 — an oversize file is a named state; the list's leftover temporaries are swept", () => {
  it("answers a file past the bound as `oversize` at every door, and writes nothing over it", async () => {
    const { file } = where();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      `{"profiles":[],"removed":[],"lastUsed":"desk","pad":"${"x".repeat(1024 * 1024)}"}`,
    );
    const { store, lines } = open(file);
    expect(await store.list()).toEqual({ status: "unreadable", problem: "oversize" });
    expect(await store.create({ label: "Work", color: VIOLET })).toEqual({
      status: "refused",
      reason: "unreadable",
    });
    expect(store.mintable(WORK)).toBe("unreadable");
    expect(statSync(file).size).toBeGreaterThan(1024 * 1024);
    expect(
      lines
        .find((line) => line.event === "desktop.live_surfaces.browser_profiles_unreadable")
        ?.rest.at(-1),
    ).toEqual({
      problem: "oversize",
    });
  });

  it("removes a crash's temporaries at the start; this process's own, a link of that name and every other file stay", () => {
    const { userRoot, file } = where();
    seed(file, emptyBrowserProfiles());
    // BP mend 4 (2026-11-29): the temporaries live in the profiles root, and a dead process's alone are taken
    const folder = profilesRootOf(file);
    mkdirSync(folder, { recursive: true });
    const left = [
      `profiles.json.tmp-${DEAD}-0123456789ab`,
      `profiles.json.tmp-${DEAD + 1}-abcdefabcdef`,
    ];
    for (const name of left) writeFileSync(join(folder, name), "{");
    const mine = `profiles.json.tmp-${process.pid}-aaaaaaaaaaaa`;
    writeFileSync(join(folder, mine), "{");
    const outside = join(tempDir("vf-bp-mend3-outside-"), "keep.txt");
    writeFileSync(outside, "the person's own\n");
    plantLeafLink(outside, join(folder, "profiles.json.tmp-77-bbbbbbbbbbbb"));
    writeFileSync(join(folder, "profiles.json.tmp-12-notours"), "{");
    writeFileSync(join(folder, "notes.txt"), "kept\n");
    const { store, lines } = open(file);
    expect(store.sweepLeftovers(userRoot, LATER)).toBe(2);
    expect(readdirSync(folder).sort()).toEqual(
      [
        "notes.txt",
        mine,
        "profiles.json.tmp-12-notours",
        "profiles.json.tmp-77-bbbbbbbbbbbb",
      ].sort(),
    );
    expect(readFileSync(outside, "utf8")).toBe("the person's own\n");
    expect(JSON.stringify(lines)).not.toContain(folder);
    // a list folder that is not the user's own is not swept
    expect(store.sweepLeftovers(tempDir("vf-bp-mend3-other-"), LATER)).toBe(0);
  });
});

// BP mend 3 (2026-11-28) — DELETIONS NEVER RUN OUT: a removed id the start's sweep found no folder of leaves `removed`
// (`forget`). Ids are never minted again and the mint mints only listed ids, so a forgotten id opens nothing.
describe("BP mend 3 — a swept id is forgotten", () => {
  it("forget takes swept ids off `removed` past the newest kept, the oldest first; one it does not hold is left alone, and none left writes nothing", async () => {
    // BP mend 4 (2026-11-29; Q5): the newest BROWSER_PROFILES_REMOVED_KEPT removals stay removed
    const { file } = where();
    const kept = filler(BROWSER_PROFILES_REMOVED_KEPT);
    seed(file, { profiles: [record(HOME)], removed: [WORK, ...kept], lastUsed: "desk" });
    const { store, changes } = open(file);
    expect(await store.forget([WORK, id("z8"), ...kept])).toEqual({ status: "done" });
    const list = await store.list();
    expect(list.status === "listed" ? list.list.removed : list).toEqual(kept);
    expect(changes).toHaveLength(1);
    expect(await store.forget([WORK, ...kept])).toEqual({ status: "done" });
    expect(changes).toHaveLength(1);
    // a forgotten id is unlisted: the mint refuses it as one never listed
    expect(store.mintable(WORK)).toBe("unlisted");
  });

  it("with the most removals the list keeps, Delete is refused until the next start's sweep, then goes again", async () => {
    const { file } = where();
    const removed = Array.from(
      { length: 4096 },
      (_, index) => `p-${String(index).padStart(24, "0")}`,
    );
    seed(file, { profiles: [record(WORK)], removed, lastUsed: "desk" });
    const { store } = open(file);
    expect(await store.remove({ id: WORK })).toEqual({ status: "refused", reason: "full" });
    await store.forget(removed);
    expect(await store.remove({ id: WORK })).toEqual({ status: "done" });
  });
});

// BP mend 4 (2026-11-29; Q3, Q10, Q11) — THE LIST'S TEMPORARY LIVES IN THE PROFILES ROOT, so every file main deletes is
// under one root (`<user root>/browser/profiles`, LAYOUT.BROWSER_PROFILES_DIR), and it is renamed onto the list (one
// volume: atomic). The start's cleanup looks there alone and takes a dead process's old plain file of the temporary's
// exact name alone; the folder sweep and the cleanup each refuse the other's shape. The list's read never blocks.
describe("BP mend 4 — the list's temporary, in the profiles root", () => {
  it("the first write makes the profiles root and writes its temporary there, renamed onto the list: nothing is left", async () => {
    const { userRoot, file } = where();
    const root = join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR);
    expect(profilesRootOf(file)).toBe(root);
    const written: string[] = [];
    const { store } = open(file);
    expect(existsSync(root)).toBe(false);
    expect((await store.create({ label: "Work", color: VIOLET })).status).toBe("done");
    expect(statSync(root).isDirectory()).toBe(true);
    if (process.platform !== "win32") expect(statSync(root).mode & 0o777).toBe(0o700);
    // the list is whole, and no temporary stands beside it or in the root
    expect(readBrowserProfiles(file).status).toBe("listed");
    written.push(...readdirSync(dirname(file)), ...readdirSync(root));
    expect(written.filter((name) => name.includes(".tmp-"))).toEqual([]);
    expect(readdirSync(dirname(file)).sort()).toEqual(["profiles", "profiles.json"]);
  });

  it("the cleanup refuses a link (never followed), a name off the exact pattern, and anything outside the profiles root", () => {
    const { userRoot, file } = where();
    seed(file, emptyBrowserProfiles());
    const root = profilesRootOf(file);
    mkdirSync(root, { recursive: true });
    const outside = join(tempDir("vf-bp-mend4-outside-"), "keep.txt");
    writeFileSync(outside, "the person's own\n");
    const link = `profiles.json.tmp-${DEAD}-bbbbbbbbbbbb`;
    plantLeafLink(outside, join(root, link));
    const off = [
      `profiles.json.tmp-${DEAD}-0123456789a`,
      `profiles.json.tmp-${DEAD}-0123456789abc`,
      `profiles.json.tmp-${DEAD}-0123456789AB`,
      `profiles.json.tmp-x${DEAD}-0123456789ab`,
      `xprofiles.json.tmp-${DEAD}-0123456789ab`,
      `profiles.json.tmp-${DEAD}-0123456789ab.old`,
    ];
    for (const name of off) writeFileSync(join(root, name), "{");
    // the old place, beside the list: outside the profiles root, never looked at
    const besideList = `profiles.json.tmp-${DEAD}-cccccccccccc`;
    writeFileSync(join(dirname(file), besideList), "{");
    const { store } = open(file);
    expect(store.sweepLeftovers(userRoot, LATER)).toBe(0);
    expect(readdirSync(root).sort()).toEqual([link, ...off].sort());
    expect(readFileSync(outside, "utf8")).toBe("the person's own\n");
    expect(existsSync(join(dirname(file), besideList))).toBe(true);
  });

  it("the cleanup refuses a profiles root that is a link out of the user's root", () => {
    const { userRoot, file } = where();
    seed(file, emptyBrowserProfiles());
    const elsewhere = tempDir("vf-bp-mend4-elsewhere-");
    const left = `profiles.json.tmp-${DEAD}-0123456789ab`;
    writeFileSync(join(elsewhere, left), "{");
    directoryLink(elsewhere, profilesRootOf(file));
    expect(open(file).store.sweepLeftovers(userRoot, LATER)).toBe(0);
    expect(existsSync(join(elsewhere, left))).toBe(true);
  });

  it("the folder sweep never takes a temporary's name, and the cleanup never takes a profile's folder", () => {
    const { userRoot, file } = where();
    seed(file, { profiles: [], removed: [WORK], lastUsed: "desk" });
    const root = profilesRootOf(file);
    mkdirSync(root, { recursive: true });
    const temporary = `profiles.json.tmp-${DEAD}-0123456789ab`;
    // a profile's folder (a digest's name), and a folder by the temporary's own name
    const digest = "0123456789abcdef0123456789abcdef01234567";
    mkdirSync(join(root, digest));
    writeFileSync(join(root, digest, "Cookies"), "kept");
    const tmpFolder = `profiles.json.tmp-${DEAD + 1}-0123456789ab`;
    mkdirSync(join(root, tmpFolder));
    writeFileSync(join(root, temporary), "{");
    // the sweep, asked to delete the temporary by name (its digest seam), refuses it: no digest's name
    const swept = sweepRemovedBrowserProfiles({
      list: readBrowserProfiles(file),
      userRoot,
      packaged: false,
      folderName: () => temporary,
    });
    expect(swept.outcomes).toEqual([{ id: WORK, outcome: "refused", why: "not-a-digest" }]);
    expect(existsSync(join(root, temporary))).toBe(true);
    // the cleanup takes the plain file alone: never the profile's folder, never a folder of the temporary's name
    expect(open(file).store.sweepLeftovers(userRoot, LATER)).toBe(1);
    expect(readdirSync(root).sort()).toEqual([digest, tmpFolder].sort());
    expect(readFileSync(join(root, digest, "Cookies"), "utf8")).toBe("kept");
  });

  it("Q10: the cleanup never takes a live process's temporary, nor one younger than its bound", () => {
    const { userRoot, file } = where();
    seed(file, emptyBrowserProfiles());
    const root = profilesRootOf(file);
    mkdirSync(root, { recursive: true });
    // another main (this row's parent stands for it) writing its change
    const live = `profiles.json.tmp-${process.ppid}-0123456789ab`;
    writeFileSync(join(root, live), "{");
    const young = `profiles.json.tmp-${DEAD}-abcdefabcdef`;
    writeFileSync(join(root, young), "{");
    const { store } = open(file);
    expect(store.sweepLeftovers(userRoot, Date.now())).toBe(0);
    expect(readdirSync(root).sort()).toEqual([live, young].sort());
    // once old, the dead process's goes; the live one's stays
    expect(store.sweepLeftovers(userRoot, LATER)).toBe(1);
    expect(readdirSync(root)).toEqual([live]);
  });

  it("Q11: a FIFO planted as the list never blocks the read: unreadable by its kind, at once", async () => {
    if (process.platform === "win32") return;
    const { file } = where();
    mkdirSync(dirname(file), { recursive: true });
    execFileSync("/usr/bin/mkfifo", [file]);
    // a writer that opens the FIFO after 3 s and closes it: a read that blocks waits for it, one that does not never
    const writer = spawn("/bin/sh", ["-c", `sleep 3; : > "$1"`, "sh", file], { stdio: "ignore" });
    onTestFinished(() => {
      writer.kill("SIGKILL");
    });
    const { store, lines } = open(file);
    const began = Date.now();
    const read = store.read();
    const took = Date.now() - began;
    expect(read).toEqual({ status: "unreadable", problem: "unreadable" });
    expect(took).toBeLessThan(1000);
    expect(
      lines
        .find((line) => line.event === "desktop.live_surfaces.browser_profiles_unreadable")
        ?.rest.at(-1),
    ).toEqual({ problem: "unreadable", code: "ENOTFILE" });
  });
});

// BP mend 4 (2026-11-29; Q5, Q6) — A DELETED PROFILE STAYS DELETED: its id stays removed after the next start's sweep
// while it is among the newest removals kept, and no set-aside record brings a forgotten id back (one listed and
// removed, or a second copy of a removed id).
describe("BP mend 4 — a removal stays removed", () => {
  it("Q5: a profile deleted here is still removed after the next start's sweep and forget", async () => {
    const { file } = where();
    seed(file, { profiles: [record(HOME)], removed: [WORK], lastUsed: "desk" });
    const { store } = open(file);
    expect(await store.forget([WORK])).toEqual({ status: "done" });
    expect(store.mintable(WORK)).toBe("removed");
    const list = await store.list();
    expect(list.status === "listed" ? list.list.removed : list).toEqual([WORK]);
  });

  it("Q6: a record listed AND removed is set aside, and its id is never forgotten: never listed again", async () => {
    const { file } = where();
    const older = filler(BROWSER_PROFILES_REMOVED_KEPT);
    seed(file, {
      profiles: [record(HOME, "Home", AQUA), record(WORK)],
      removed: [WORK, ...older],
      lastUsed: "desk",
    });
    const { store } = open(file);
    expect(store.mintable(WORK)).toBe("removed");
    expect(await store.forget([WORK])).toEqual({ status: "done" });
    expect(store.mintable(WORK)).toBe("removed");
    const list = await store.list();
    expect(list.status === "listed" ? list.list.profiles.map((p) => p.id) : list).toEqual([HOME]);
  });

  it("Q6: an id listed twice: deleted, then forgotten, its second copy never comes back under it", async () => {
    const { file } = where();
    const older = filler(BROWSER_PROFILES_REMOVED_KEPT);
    seed(file, {
      profiles: [record(WORK, "Work"), record(WORK, "Old", ROSE)],
      removed: older,
      lastUsed: "desk",
    });
    const { store } = open(file);
    expect(await store.remove({ id: WORK })).toEqual({ status: "done" });
    expect(store.mintable(WORK)).toBe("removed");
    await store.forget([WORK]);
    expect(store.mintable(WORK)).toBe("removed");
    const list = await store.list();
    expect(list.status === "listed" ? list.list.profiles : list).toEqual([]);
  });
});
