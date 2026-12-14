import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  BROWSER_DESK_PROFILE_REF,
  type BrowserProfiles,
  type BrowserProfilesListResult,
  LAYOUT,
} from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { describe, expect, it } from "vitest";
import { browserSurfaceProfileName } from "../src/main/live-surfaces/browser-security";
import { directoryLink } from "./link-fixtures";
import { tempDir } from "./temp-dir";

// BP-S7 (2026-11-27) — THE SWEEP: a deleted profile's folder is deleted at main's next start, before any mint, and from
// under the profiles' root alone. For each REMOVED id the list holds, main computes the folder's name with the shell's
// own digest (as Clear names it), joins it under `<user root>/browser/profiles`, resolves both, and deletes it only when
// the folder is a direct child of that root and the root is the user's own browser folder: no link out, no `..`. A
// listed profile's folder and the desk's are never touched; a folder already gone is fine; the log names the id and the
// outcome, never a label or a path. Every row here runs on real folders under a test's own temp root; nothing outside
// them is made or asked for.

const { sweepRemovedBrowserProfiles } = await import(
  "../src/main/live-surfaces/browser-profiles-sweep"
);

const id = (seed: string) => `p-${seed.repeat(24).slice(0, 24)}`;
const WORK = id("w0");
const HOME = id("h1");
const OLD = id("o2");
const GONE = id("g3");
/** a label no log line may carry */
const CANARY = "Canary Sweep Label Iota";

/** a user root as main joins it, its profiles' root under it, and a folder outside both */
function where() {
  const home = tempDir("vf-bp-s7-sweep-");
  const userRoot = join(home, "users", "1");
  const profilesRoot = join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR);
  mkdirSync(profilesRoot, { recursive: true });
  /** a folder of the person's that is no profile's: nothing here may reach it */
  const outside = join(tempDir("vf-bp-s7-outside-"), "Documents");
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, "keep.txt"), "the person's own\n");
  return { home, userRoot, profilesRoot, outside };
}

/** a profile's folder as this shell names it, made on disk as a page of it would leave it */
function folderOf(profilesRoot: string, ref: string, packaged = false): string {
  const folder = join(
    profilesRoot,
    browserSurfaceProfileName({ profile: { mode: "persistent", ref } }, packaged),
  );
  mkdirSync(join(folder, "Local Storage"), { recursive: true });
  writeFileSync(join(folder, "Cookies"), "cookies\n");
  writeFileSync(join(folder, "Local Storage", "000003.log"), "storage\n");
  return folder;
}

const record = (profileId: string, label: string) => ({
  id: profileId,
  label,
  color: "violet" as const,
  createdAt: "2026-11-27T06:20:11.482Z",
});

const listed = (list: Partial<BrowserProfiles>): BrowserProfilesListResult => ({
  status: "listed",
  list: { profiles: [], removed: [], lastUsed: BROWSER_DESK_PROFILE_REF, ...list },
});

/** a logger that keeps every argument it was handed */
function said() {
  const lines: { level: string; event: string; message: string; attrs: unknown }[] = [];
  const at = (level: string) => (event: string, message: string, attrs?: unknown) => {
    lines.push({ level, event, message, attrs });
  };
  const logger = {
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    fatal: at("fatal"),
    child: () => logger,
  } as unknown as Logger;
  return { logger, lines };
}

describe("BP-S7 — the sweep deletes a removed profile's folder at the next start, and nothing else", () => {
  it("deletes each removed id's folder, by this shell's digest; a listed one's, the desk's and another shell's are untouched", () => {
    const { userRoot, profilesRoot } = where();
    const desk = folderOf(profilesRoot, BROWSER_DESK_PROFILE_REF);
    const work = folderOf(profilesRoot, WORK);
    const old = folderOf(profilesRoot, OLD);
    const home = folderOf(profilesRoot, HOME);
    // a packaged shell's folder of the same removed profile: BP-D6, an unpackaged shell never touches a signed build's
    const oldPackaged = folderOf(profilesRoot, OLD, true);
    const swept = sweepRemovedBrowserProfiles({
      list: listed({ profiles: [record(HOME, "Personal")], removed: [WORK, OLD] }),
      userRoot,
      packaged: false,
    });
    expect(existsSync(work)).toBe(false);
    expect(existsSync(old)).toBe(false);
    for (const kept of [desk, home, oldPackaged]) {
      expect(existsSync(join(kept, "Cookies")), kept).toBe(true);
      expect(readFileSync(join(kept, "Local Storage", "000003.log"), "utf8")).toBe("storage\n");
    }
    expect(swept).toMatchObject({ removed: 2, deleted: 2, gone: 0, refused: 0, failed: 0 });
    expect(swept.outcomes).toEqual([
      { id: WORK, outcome: "deleted" },
      { id: OLD, outcome: "deleted" },
    ]);
  });

  it("a packaged shell deletes its own (packaged) folder of a removed profile, and leaves the unpackaged one", () => {
    const { userRoot, profilesRoot } = where();
    const plain = folderOf(profilesRoot, WORK, false);
    const packaged = folderOf(profilesRoot, WORK, true);
    sweepRemovedBrowserProfiles({ list: listed({ removed: [WORK] }), userRoot, packaged: true });
    expect(existsSync(packaged)).toBe(false);
    expect(existsSync(join(plain, "Cookies"))).toBe(true);
  });

  it("a folder already gone is fine: said as gone, nothing else touched, and the next start says the same", () => {
    const { userRoot, profilesRoot } = where();
    const desk = folderOf(profilesRoot, BROWSER_DESK_PROFILE_REF);
    const { logger, lines } = said();
    const options = { list: listed({ removed: [GONE] }), userRoot, packaged: false, logger };
    for (let start = 0; start < 2; start += 1) {
      const swept = sweepRemovedBrowserProfiles(options);
      expect(swept).toMatchObject({ removed: 1, deleted: 0, gone: 1, refused: 0, failed: 0 });
      expect(swept.outcomes).toEqual([{ id: GONE, outcome: "gone" }]);
    }
    expect(existsSync(join(desk, "Cookies"))).toBe(true);
    // a gone folder is counted, never named one by one at every start (removals only grow)
    expect(lines.filter((line) => line.level === "warn")).toEqual([]);
    expect(
      lines.filter((line) => line.event === "desktop.live_surfaces.browser_profile_swept"),
    ).toEqual([]);
  });

  it("with no profiles' root on disk yet, every removed folder is gone and nothing is made", () => {
    const home = tempDir("vf-bp-s7-sweep-");
    const userRoot = join(home, "users", "1");
    mkdirSync(userRoot, { recursive: true });
    const swept = sweepRemovedBrowserProfiles({
      list: listed({ removed: [WORK] }),
      userRoot,
      packaged: false,
    });
    expect(swept).toMatchObject({ removed: 1, deleted: 0, gone: 1, refused: 0, failed: 0 });
    expect(existsSync(join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR))).toBe(false);
  });

  it("deletes nothing while the list can't be read, and says so by the list's problem alone", () => {
    const { userRoot, profilesRoot } = where();
    const work = folderOf(profilesRoot, WORK);
    const { logger, lines } = said();
    const swept = sweepRemovedBrowserProfiles({
      list: { status: "unreadable", problem: "corrupt" },
      userRoot,
      packaged: false,
      logger,
    });
    expect(swept).toMatchObject({ removed: 0, deleted: 0, gone: 0, refused: 0, failed: 0 });
    expect(existsSync(join(work, "Cookies"))).toBe(true);
    expect(lines.map((line) => [line.level, line.event, line.attrs])).toEqual([
      ["warn", "desktop.live_surfaces.browser_profiles_sweep_skipped", { problem: "corrupt" }],
    ]);
  });

  it("a folder holding a link out of it is deleted, and the link's target is not: nothing is followed", () => {
    const { userRoot, profilesRoot, outside } = where();
    const work = folderOf(profilesRoot, WORK);
    directoryLink(outside, join(work, "Shortcut"));
    sweepRemovedBrowserProfiles({ list: listed({ removed: [WORK] }), userRoot, packaged: false });
    expect(existsSync(work)).toBe(false);
    expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("the person's own\n");
  });
});

describe("BP-S7 — the desk's folder is never deleted", () => {
  it("not by an id named `desk` in a list (the contract never lets one be removed), nor by a name computed to be the desk's", () => {
    const { userRoot, profilesRoot } = where();
    const desk = folderOf(profilesRoot, BROWSER_DESK_PROFILE_REF);
    const deskPackaged = folderOf(profilesRoot, BROWSER_DESK_PROFILE_REF, true);
    // a list that names the desk's id removed: past the contract's own rule, and still nothing goes
    const forced = listed({ removed: [BROWSER_DESK_PROFILE_REF] as never });
    const byId = sweepRemovedBrowserProfiles({ list: forced, userRoot, packaged: false });
    expect(byId.outcomes).toEqual([
      { id: BROWSER_DESK_PROFILE_REF, outcome: "refused", why: "not-an-id" },
    ]);
    // a digest that names a removed id's folder as the desk's (the shell's own never could): refused as kept
    const deskName = browserSurfaceProfileName({
      profile: { mode: "persistent", ref: BROWSER_DESK_PROFILE_REF },
    });
    const byName = sweepRemovedBrowserProfiles({
      list: listed({ removed: [WORK] }),
      userRoot,
      packaged: false,
      folderName: (ref, packaged) =>
        ref === WORK
          ? deskName
          : browserSurfaceProfileName({ profile: { mode: "persistent", ref } }, packaged),
    });
    expect(byName.outcomes).toEqual([{ id: WORK, outcome: "refused", why: "kept" }]);
    for (const kept of [desk, deskPackaged])
      expect(existsSync(join(kept, "Cookies")), kept).toBe(true);
  });

  // BP mend (2026-11-27): main's list is parsed whole before the sweep reads it, so a removed entry is always an id; a
  // list handed past that parse is refused entry by entry (`not-an-id`), and the line never echoes the entry: it is no
  // id, so it may be any text, a path or a label. It says its length alone, as the mint's refusal of such a ref does.
  it("a removed entry that is no id is refused by its length alone: its text, a path or a label, is never said", () => {
    const { userRoot, profilesRoot } = where();
    const work = folderOf(profilesRoot, WORK);
    const { logger, lines } = said();
    const strays = [profilesRoot, CANARY];
    const swept = sweepRemovedBrowserProfiles({
      list: listed({ removed: [...strays, WORK] as never }),
      userRoot,
      packaged: false,
      logger,
    });
    expect(swept.outcomes).toEqual([
      { id: profilesRoot, outcome: "refused", why: "not-an-id" },
      { id: CANARY, outcome: "refused", why: "not-an-id" },
      { id: WORK, outcome: "deleted" },
    ]);
    expect(existsSync(work)).toBe(false);
    expect(
      lines
        .filter((line) => line.event === "desktop.live_surfaces.browser_profile_swept")
        .map((line) => line.attrs),
    ).toEqual([
      { length: profilesRoot.length, outcome: "refused", why: "not-an-id" },
      { length: CANARY.length, outcome: "refused", why: "not-an-id" },
      { id: WORK, outcome: "deleted" },
    ]);
    const handed = JSON.stringify(lines);
    expect(handed).not.toMatch(/[\\/]/u);
    expect(handed).not.toContain(CANARY);
  });

  it("nor a listed profile's folder, by a name computed to be it", () => {
    const { userRoot, profilesRoot } = where();
    const home = folderOf(profilesRoot, HOME);
    const homeName = browserSurfaceProfileName({ profile: { mode: "persistent", ref: HOME } });
    const swept = sweepRemovedBrowserProfiles({
      list: listed({ profiles: [record(HOME, "Personal")], removed: [WORK] }),
      userRoot,
      packaged: false,
      folderName: (ref, packaged) =>
        ref === WORK
          ? homeName
          : browserSurfaceProfileName({ profile: { mode: "persistent", ref } }, packaged),
    });
    expect(swept.outcomes).toEqual([{ id: WORK, outcome: "refused", why: "kept" }]);
    expect(existsSync(join(home, "Cookies"))).toBe(true);
  });
});

describe("BP-S7 — a folder computed to a path outside the profiles' root is refused, and nothing is deleted", () => {
  it("a digest that answers `../x` is refused before any path is made of it: its sibling outside the root stands", () => {
    const { userRoot, profilesRoot } = where();
    // what `../x` would reach from the root: the user's browser folder's own `x`
    const sibling = join(profilesRoot, "..", "x");
    mkdirSync(sibling, { recursive: true });
    writeFileSync(join(sibling, "keep.txt"), "not a profile\n");
    const work = folderOf(profilesRoot, WORK);
    const { logger, lines } = said();
    const swept = sweepRemovedBrowserProfiles({
      list: listed({ removed: [WORK] }),
      userRoot,
      packaged: false,
      logger,
      folderName: () => "../x",
    });
    expect(swept.outcomes).toEqual([{ id: WORK, outcome: "refused", why: "not-a-digest" }]);
    expect(swept).toMatchObject({ deleted: 0, refused: 1 });
    expect(readFileSync(join(sibling, "keep.txt"), "utf8")).toBe("not a profile\n");
    // the removed profile's own folder is not reached either: its name was not the digest's
    expect(existsSync(join(work, "Cookies"))).toBe(true);
    expect(JSON.stringify(lines)).not.toContain("../x");
  });

  it("a root whose removed profile's folder is a link out of it is refused: the link and what it points at both stand", () => {
    const { userRoot, profilesRoot, outside } = where();
    const name = browserSurfaceProfileName({ profile: { mode: "persistent", ref: WORK } });
    const link = join(profilesRoot, name);
    directoryLink(outside, link);
    const swept = sweepRemovedBrowserProfiles({
      list: listed({ removed: [WORK] }),
      userRoot,
      packaged: false,
    });
    expect(swept.outcomes).toEqual([{ id: WORK, outcome: "refused", why: "link" }]);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("the person's own\n");
  });

  it("a profiles' root that is itself a link out of the user's browser folder is refused whole: nothing under it goes", () => {
    const home = tempDir("vf-bp-s7-sweep-");
    const userRoot = join(home, "users", "1");
    mkdirSync(join(userRoot, "browser"), { recursive: true });
    // the person's folder, holding a folder by the removed profile's very name
    const elsewhere = join(tempDir("vf-bp-s7-outside-"), "Elsewhere");
    const name = browserSurfaceProfileName({ profile: { mode: "persistent", ref: WORK } });
    mkdirSync(join(elsewhere, name), { recursive: true });
    writeFileSync(join(elsewhere, name, "keep.txt"), "the person's own\n");
    directoryLink(elsewhere, join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR));
    const { logger, lines } = said();
    const swept = sweepRemovedBrowserProfiles({
      list: listed({ removed: [WORK, OLD] }),
      userRoot,
      packaged: false,
      logger,
    });
    expect(swept.outcomes).toEqual([
      { id: WORK, outcome: "refused", why: "root-moved" },
      { id: OLD, outcome: "refused", why: "root-moved" },
    ]);
    expect(readFileSync(join(elsewhere, name, "keep.txt"), "utf8")).toBe("the person's own\n");
    expect(JSON.stringify(lines)).not.toContain(realpathSync.native(elsewhere));
  });

  it("something that is no folder, standing by the removed profile's name, is refused and left", () => {
    const { userRoot, profilesRoot } = where();
    const name = browserSurfaceProfileName({ profile: { mode: "persistent", ref: WORK } });
    writeFileSync(join(profilesRoot, name), "a file\n");
    const swept = sweepRemovedBrowserProfiles({
      list: listed({ removed: [WORK] }),
      userRoot,
      packaged: false,
    });
    expect(swept.outcomes).toEqual([{ id: WORK, outcome: "refused", why: "not-a-folder" }]);
    expect(readFileSync(join(profilesRoot, name), "utf8")).toBe("a file\n");
  });
});

describe("BP-S7 — the sweep's log names the id and the outcome, never a label or a path", () => {
  it("says each deleted and refused id with its outcome, and the counts once", () => {
    const { userRoot, profilesRoot, outside } = where();
    folderOf(profilesRoot, WORK);
    directoryLink(
      outside,
      join(profilesRoot, browserSurfaceProfileName({ profile: { mode: "persistent", ref: OLD } })),
    );
    const { logger, lines } = said();
    sweepRemovedBrowserProfiles({
      list: listed({ profiles: [record(HOME, CANARY)], removed: [WORK, OLD, GONE] }),
      userRoot,
      packaged: false,
      logger,
    });
    expect(lines.map((line) => [line.level, line.event, line.attrs])).toEqual([
      ["info", "desktop.live_surfaces.browser_profile_swept", { id: WORK, outcome: "deleted" }],
      [
        "warn",
        "desktop.live_surfaces.browser_profile_swept",
        { id: OLD, outcome: "refused", why: "link" },
      ],
      [
        "info",
        "desktop.live_surfaces.browser_profiles_swept",
        { removed: 3, deleted: 1, gone: 1, refused: 1, failed: 0 },
      ],
    ]);
    const text = JSON.stringify(lines);
    expect(text).not.toContain(CANARY);
    for (const path of [userRoot, realpathSync.native(userRoot), outside])
      expect(text).not.toContain(path);
    expect(text).not.toContain(
      browserSurfaceProfileName({ profile: { mode: "persistent", ref: WORK } }),
    );
  });

  it("says nothing at all with nothing removed", () => {
    const { userRoot } = where();
    const { logger, lines } = said();
    const swept = sweepRemovedBrowserProfiles({
      list: listed({}),
      userRoot,
      packaged: false,
      logger,
    });
    expect(swept).toMatchObject({ removed: 0, deleted: 0, gone: 0, refused: 0, failed: 0 });
    expect(lines).toEqual([]);
  });
});

// BP mend 3 (2026-11-28) — DELETIONS NEVER RUN OUT: the sweep names the removed ids no folder of stands now, by either kind
// of shell's name (BP-D6), and main forgets them (the store's `forget`). It deletes nothing more for it: the other kind's
// folder is only looked at (lstat), under the same held root, and a refused or failed folder keeps its id removed.
describe("BP mend 3 — the sweep names the ids the list may forget", () => {
  it("a deleted or gone folder's id is forgettable; one whose other kind's folder stands, or that was refused, is not", () => {
    const { userRoot, profilesRoot, outside } = where();
    folderOf(profilesRoot, WORK);
    folderOf(profilesRoot, OLD);
    const oldPackaged = folderOf(profilesRoot, OLD, true);
    // a link by HOME's folder's name: refused, never followed
    directoryLink(
      outside,
      join(
        profilesRoot,
        browserSurfaceProfileName({ profile: { mode: "persistent", ref: HOME } }, false),
      ),
    );
    const swept = sweepRemovedBrowserProfiles({
      list: listed({ removed: [WORK, OLD, GONE, HOME] }),
      userRoot,
      packaged: false,
    });
    expect(swept.outcomes.map((one) => [one.id, one.outcome])).toEqual([
      [WORK, "deleted"],
      [OLD, "deleted"],
      [GONE, "gone"],
      [HOME, "refused"],
    ]);
    expect(swept.forgettable).toEqual([WORK, GONE]);
    // the other kind's folder is looked at, never deleted
    expect(existsSync(join(oldPackaged, "Cookies"))).toBe(true);
    expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("the person's own\n");
  });

  it("with no profiles' root, every removed id is forgettable; while the list can't be read, none is", () => {
    const home = tempDir("vf-bp-mend3-sweep-");
    const userRoot = join(home, "users", "1");
    mkdirSync(userRoot, { recursive: true });
    expect(
      sweepRemovedBrowserProfiles({ list: listed({ removed: [WORK] }), userRoot, packaged: true })
        .forgettable,
    ).toEqual([WORK]);
    expect(
      sweepRemovedBrowserProfiles({
        list: { status: "unreadable", problem: "corrupt" },
        userRoot,
        packaged: false,
      }).forgettable,
    ).toEqual([]);
  });
});
