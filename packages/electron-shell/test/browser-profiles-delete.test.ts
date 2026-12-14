import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BROWSER_DESK_PROFILE_REF,
  BROWSER_PROFILE_COLORS,
  BROWSER_PROFILES_NAMED_MAX,
  BrowserDataClearAnswer,
  BrowserProfiles,
  emptyBrowserProfiles,
  LAYOUT,
  type LiveSurfaceBrowserSourceV1,
  type LiveSurfaceErrorV1,
  type ShellSurfacesMintParams,
} from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LiveSurfaceAuthority } from "../src/main/live-surfaces/authority";
import { createProductionLiveSurfaceSupport } from "../src/main/live-surfaces/authority-production";
import {
  BrowserProfilesStore,
  writeBrowserProfilesFile,
} from "../src/main/live-surfaces/browser-profiles";
import { browserSurfaceProfileName } from "../src/main/live-surfaces/browser-security";
import { tempDir } from "./temp-dir";

// BP-S7 (2026-11-27) — MAIN'S DELETE DOOR (Delete…, BP-D19 A): one request, in this order — the id off the list and
// removed for good (BP-S3's remove), its data cleared at once (Clear of one, by its id), and every page open in it ended,
// each page's closing summary saying why (`profile-removed`), so no page stays open in a profile the list no longer holds.
// It answers typed, as BP-S3's doors do. Electron is a stub here: the browser native records the folders it is asked to
// clear, and a browser page is a record of its source, its folder, its reloads and how it was ended. The list, the
// support and custody are main's own.

const fakes = vi.hoisted(() => ({
  /** every step in the order it happened: the list's writes, the clears begun, the pages ended */
  steps: [] as string[],
  /** each profile folder the native was asked to clear, in order */
  cleared: [] as string[],
  /** each browser page made: its surface, its source, its folder, its reloads, and what it was ended with */
  pages: [] as {
    surfaceId: string;
    source: LiveSurfaceBrowserSourceV1;
    folder: string | undefined;
    reloads: number;
    ended: unknown;
    closed: boolean;
  }[],
  /** a clear that fails (the session refused it) */
  clearFails: false,
}));

vi.mock("electron", () => ({ BrowserWindow: class {}, session: {} }));

vi.mock("../src/main/live-surfaces/browser-electron-native", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/main/live-surfaces/browser-electron-native")>();
  class ElectronBrowserSurfaceNative {
    async clearProfile(path: string): Promise<void> {
      fakes.steps.push(`clear ${path}`);
      if (fakes.clearFails) throw Object.assign(new Error("the session refused"), { code: "EIO" });
      fakes.cleared.push(path);
    }
  }
  return { ...actual, ElectronBrowserSurfaceNative };
});

vi.mock("../src/main/live-surfaces/browser-producer", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/main/live-surfaces/browser-producer")>();
  const { join: joinPath } = await import("node:path");
  const { browserSurfaceProfileName: nameOf } = await import(
    "../src/main/live-surfaces/browser-security"
  );
  class BrowserLiveSurfaceRuntime {
    readonly surfaceId: string;
    readonly source: LiveSurfaceBrowserSourceV1;
    readonly #page: (typeof fakes.pages)[number];
    constructor(options: {
      surfaceId: string;
      source: LiveSurfaceBrowserSourceV1;
      profilesRoot?: string;
      profilesPackaged?: boolean;
    }) {
      this.surfaceId = options.surfaceId;
      this.source = options.source;
      const persistent = options.source.profile.mode === "persistent";
      this.#page = {
        surfaceId: options.surfaceId,
        source: options.source,
        folder:
          persistent && options.profilesRoot !== undefined
            ? joinPath(
                options.profilesRoot,
                nameOf(options.source, options.profilesPackaged === true),
              )
            : undefined,
        reloads: 0,
        ended: undefined,
        closed: false,
      };
      fakes.pages.push(this.#page);
    }
    attach(): never {
      throw new Error("no window attaches in these rows");
    }
    persistentProfilePath(): string | undefined {
      return this.#page.folder;
    }
    isClosed(): boolean {
      return this.#page.closed;
    }
    async navigate(command: { action: string }): Promise<void> {
      if (command.action === "reload") this.#page.reloads += 1;
    }
    dispose(ended?: unknown): void {
      if (this.#page.closed) return;
      this.#page.closed = true;
      this.#page.ended = ended;
      fakes.steps.push(`end ${this.surfaceId}`);
    }
  }
  return { ...actual, BrowserLiveSurfaceRuntime };
});

const { deleteBrowserProfile } = await import("../src/main/live-surfaces/browser-profiles");

beforeEach(() => {
  fakes.steps.length = 0;
  fakes.cleared.length = 0;
  fakes.pages.length = 0;
  fakes.clearFails = false;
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

const persistent = (ref: string): LiveSurfaceBrowserSourceV1 =>
  ({
    kind: "browser",
    initialUrl: "https://example.test/",
    profile: { mode: "persistent", ref },
    logicalViewport: { width: 320, height: 180 },
  }) as LiveSurfaceBrowserSourceV1;

/** the closing summary's error a page ended for its deleted profile carries: contracts' fixture, read here as main's side */
const PROFILE_REMOVED = (
  JSON.parse(
    readFileSync(
      join(
        import.meta.dirname,
        "../../contracts/fixtures/live-surface-summary.profile-removed.json",
      ),
      "utf8",
    ),
  ) as { error: LiveSurfaceErrorV1 }
).error;

/** main's half for one attached user: the list, the support (Clear) and custody (the mint) on it, one product window */
function main() {
  const userRoot = join(tempDir("vf-bp-s7-delete-"), "users", "1");
  const profilesRoot = join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR);
  const { logger, lines } = said();
  const listFile = join(userRoot, ...LAYOUT.BROWSER_PROFILES_FILE);
  const store = new BrowserProfilesStore({
    file: listFile,
    logger,
    write: async (file, text) => {
      await writeBrowserProfilesFile(file, text);
      fakes.steps.push("list written");
    },
  });
  const support = createProductionLiveSurfaceSupport({
    capture: null,
    browserProfilesRoot: profilesRoot,
    browserProfiles: store,
    logger,
  });
  const custody = new LiveSurfaceAuthority({
    resolveWindow: () => ({ webContentsId: 7 }),
    hostFor: () => ({ issue: () => ({ v: 1, token: `ticket-${"x".repeat(40)}` }) }),
    factories: support.factories,
    enumeration: null,
    browserProfiles: store,
    logger,
  });
  const steps = {
    clear: (profileId: string) => support.clearRemovedProfile(profileId),
    end: (profileId: string) => custody.endBrowserProfile(profileId),
  };
  /** a pane's page minted in a profile, under its own reuse key */
  let panes = 0;
  const open = (ref: string): string => {
    panes += 1;
    const params: ShellSurfacesMintParams = {
      rendererParticipant: { participantId: "desk", incarnation: "desk:1" },
      source: persistent(ref),
      reuseKey: `pane-${panes}`,
    };
    return custody.mint(params).surfaceId;
  };
  /** a profile's folder as this (unpackaged) shell names it, made on disk as a page of it would have */
  const folderOf = (ref: string): string => {
    const folder = join(
      profilesRoot,
      browserSurfaceProfileName({ profile: { mode: "persistent", ref } }, false),
    );
    mkdirSync(folder, { recursive: true });
    return folder;
  };
  const made = async (label: string): Promise<string> => {
    const answer = await store.create({ label, color: BROWSER_PROFILE_COLORS[0] });
    if (answer.status !== "done") throw new Error(answer.reason);
    return answer.profile.id;
  };
  return {
    store,
    support,
    custody,
    steps,
    open,
    folderOf,
    made,
    lines,
    logger,
    profilesRoot,
    listFile,
  };
}

const pageOf = (surfaceId: string) => {
  const page = fakes.pages.find((one) => one.surfaceId === surfaceId);
  if (page === undefined) throw new Error(`no page ${surfaceId}`);
  return page;
};

describe("BP-S7 — the delete door takes the profile off the list, clears it at once and ends its open pages", () => {
  // BP mend 3 (2026-11-28): its pages are ended BEFORE its clear begins (it began the clear first: a page's last write, a
  // cookie set as it unloads, could land in the data the clear empties)
  it("off the list, then its pages ended, then its clear — and touches no other profile: its folder alone is cleared, its pages alone are ended, each told why", async () => {
    const m = main();
    const work = await m.made("Work");
    const home = await m.made("Personal");
    const workFolder = m.folderOf(work);
    m.folderOf(home);
    m.folderOf(BROWSER_DESK_PROFILE_REF);
    const workPages = [m.open(work), m.open(work)];
    const homePage = m.open(home);
    const deskPage = m.open(BROWSER_DESK_PROFILE_REF);
    fakes.steps.length = 0;
    expect(await deleteBrowserProfile(m.store, m.steps, { id: work }, m.logger)).toEqual({
      status: "done",
    });
    // 1. off the list, kept removed; 2. its pages ended; 3. its folder's clear begun — before the answer
    expect(fakes.steps).toEqual([
      "list written",
      ...workPages.map((surfaceId) => `end ${surfaceId}`),
      `clear ${workFolder}`,
    ]);
    const list = await m.store.list();
    if (list.status !== "listed") throw new Error("the list can't be read");
    expect(list.list.profiles.map((profile) => profile.id)).toEqual([home]);
    expect(list.list.removed).toEqual([work]);
    expect(fakes.cleared).toEqual([workFolder]);
    for (const surfaceId of workPages) {
      expect(pageOf(surfaceId).closed).toBe(true);
      expect(pageOf(surfaceId).ended).toEqual(PROFILE_REMOVED);
      // reloaded by nobody: a page that is ended is not loaded again first
      expect(pageOf(surfaceId).reloads).toBe(0);
    }
    for (const surfaceId of [homePage, deskPage]) {
      expect(pageOf(surfaceId).closed).toBe(false);
      expect(pageOf(surfaceId).ended).toBeUndefined();
    }
    // custody holds none of the deleted profile's pages, and a reload's re-bind of one is refused
    expect(m.custody.state().runtimes).toBe(2);
    expect(() =>
      m.custody.mint({
        rendererParticipant: { participantId: "desk", incarnation: "desk:2" },
        source: persistent(work),
        reuseKey: "pane-1",
      }),
    ).toThrowError(expect.objectContaining({ kind: "PRECONDITION_FAILED" }));
  });

  it("says the id and its counts, never a label", async () => {
    const m = main();
    const work = await m.made("Canary Delete Label Kappa");
    m.folderOf(work);
    m.open(work);
    await deleteBrowserProfile(m.store, m.steps, { id: work }, m.logger);
    const deleted = m.lines.filter(
      (line) => line.event === "desktop.live_surfaces.browser_profile_deleted",
    );
    expect(deleted.map((line) => [line.level, line.attrs])).toEqual([
      ["info", { id: work, cleared: 1, pages: 1 }],
    ]);
    expect(JSON.stringify(m.lines)).not.toContain("Canary Delete Label Kappa");
  });

  it("a clear that fails still ends the pages and answers done: the profile is off the list, its folder goes at the next start", async () => {
    const m = main();
    const work = await m.made("Work");
    m.folderOf(work);
    const page = m.open(work);
    fakes.clearFails = true;
    expect(await deleteBrowserProfile(m.store, m.steps, { id: work }, m.logger)).toEqual({
      status: "done",
    });
    expect(pageOf(page).ended).toEqual(PROFILE_REMOVED);
    expect(
      m.lines
        .filter((line) => line.event === "desktop.live_surfaces.browser_profile_delete_uncleared")
        .map((line) => [line.level, line.attrs]),
    ).toEqual([["warn", { id: work, code: "EIO" }]]);
    const list = await m.store.list();
    expect(list.status === "listed" && list.list.removed).toEqual([work]);
  });
});

describe("BP-S7 — a delete that is refused touches nothing", () => {
  it("a delete of the desk's profile is refused before the list is asked: nothing cleared, no page ended", async () => {
    const m = main();
    await m.made("Work");
    const desk = m.folderOf(BROWSER_DESK_PROFILE_REF);
    const page = m.open(BROWSER_DESK_PROFILE_REF);
    const before = readFileSync(join(m.profilesRoot, "..", "profiles.json"), "utf8");
    fakes.steps.length = 0;
    expect(
      await deleteBrowserProfile(m.store, m.steps, { id: BROWSER_DESK_PROFILE_REF } as never),
    ).toEqual({ status: "refused", reason: "not-listed" });
    expect(fakes.steps).toEqual([]);
    expect(fakes.cleared).not.toContain(desk);
    expect(pageOf(page).closed).toBe(false);
    expect(readFileSync(join(m.profilesRoot, "..", "profiles.json"), "utf8")).toBe(before);
    // nor can custody be asked to end the desk's pages by any road
    expect(m.custody.endBrowserProfile(BROWSER_DESK_PROFILE_REF)).toBe(0);
    expect(pageOf(page).closed).toBe(false);
  });

  it("a delete of an id the list does not hold is refused, typed (`not-listed`): never one, or one deleted already", async () => {
    const m = main();
    const work = await m.made("Work");
    m.folderOf(work);
    const page = m.open(work);
    const never = `p-${"n4".repeat(12)}`;
    fakes.steps.length = 0;
    expect(await deleteBrowserProfile(m.store, m.steps, { id: never })).toEqual({
      status: "refused",
      reason: "not-listed",
    });
    expect(fakes.steps).toEqual([]);
    expect(pageOf(page).closed).toBe(false);
    // deleted once: a second delete of it is refused the same way, and clears and ends nothing more
    expect((await deleteBrowserProfile(m.store, m.steps, { id: work })).status).toBe("done");
    fakes.steps.length = 0;
    expect(await deleteBrowserProfile(m.store, m.steps, { id: work })).toEqual({
      status: "refused",
      reason: "not-listed",
    });
    expect(fakes.steps).toEqual([]);
  });

  it("a delete while the list can't be read is refused `unreadable`: nothing cleared, no page ended", async () => {
    const m = main();
    const work = await m.made("Work");
    m.folderOf(work);
    const page = m.open(work);
    const { writeFileSync } = await import("node:fs");
    writeFileSync(join(m.profilesRoot, "..", "profiles.json"), "{ not json");
    fakes.steps.length = 0;
    expect(await deleteBrowserProfile(m.store, m.steps, { id: work })).toEqual({
      status: "refused",
      reason: "unreadable",
    });
    expect(fakes.steps).toEqual([]);
    expect(pageOf(page).closed).toBe(false);
  });
});

describe("BP-S7 — the support clears a REMOVED profile alone, and only one", () => {
  it("clears its folder by this shell's name and reloads no page; a listed, a never-listed and the desk's are refused", async () => {
    const m = main();
    const work = await m.made("Work");
    const home = await m.made("Personal");
    const workFolder = m.folderOf(work);
    m.folderOf(home);
    m.folderOf(BROWSER_DESK_PROFILE_REF);
    expect((await m.store.remove({ id: work })).status).toBe("done");
    for (const refused of [home, `p-${"n4".repeat(12)}`, BROWSER_DESK_PROFILE_REF])
      await expect(m.support.clearRemovedProfile(refused), refused).rejects.toThrow(
        /only a deleted browser profile/u,
      );
    expect(fakes.cleared).toEqual([]);
    expect(await m.support.clearRemovedProfile(work)).toEqual({ profiles: 1, pages: 0 });
    expect(fakes.cleared).toEqual([workFolder]);
  });
});

describe("BP-S7 — after a delete, Clear all answers within its bound", () => {
  it("with the most profiles a person has, a page open in one: deleted and another made, Clear all counts 64 and its answer parses", async () => {
    const m = main();
    // Seed the existing profiles in one durable write. Create the last
    // one through the store and verify the real limit before deleting.
    const list = BrowserProfiles.parse({
      ...emptyBrowserProfiles(),
      profiles: Array.from({ length: BROWSER_PROFILES_NAMED_MAX - 1 }, (_, n) => ({
        id: `p-${String(n).padStart(24, "0")}`,
        label: `P${n}`,
        color: BROWSER_PROFILE_COLORS[0],
        createdAt: new Date(0).toISOString(),
      })),
    });
    await writeBrowserProfilesFile(m.listFile, JSON.stringify(list));
    const ids = [...list.profiles.map((profile) => profile.id), await m.made("Last")];
    expect(await m.store.create({ label: "Over", color: BROWSER_PROFILE_COLORS[0] })).toEqual({
      status: "refused",
      reason: "full",
    });
    for (const ref of [BROWSER_DESK_PROFILE_REF, ...ids]) m.folderOf(ref);
    const [first] = ids;
    if (first === undefined) throw new Error("no profile");
    m.open(first);
    expect(await deleteBrowserProfile(m.store, m.steps, { id: first })).toEqual({
      status: "done",
    });
    const another = await m.made("Another");
    m.folderOf(another);
    // (BP-S3's removal alone left that page open in its folder, and Clear all counted desk, 63 and it: 65, past the
    // answer's bound, so it failed its parse after clearing)
    const answer = await m.support.clearBrowsingData({ all: true });
    expect(answer).toEqual({ profiles: 64, pages: 0 });
    expect(BrowserDataClearAnswer.safeParse(answer).success).toBe(true);
  });
});
