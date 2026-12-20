import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  FORGOTTEN_FOR_MAX,
  FORGOTTEN_FOR_NAME,
  forgetPersonBefore,
  forgetWindowNames,
  PERSON_LOCAL_NAMES,
  PERSON_LOCAL_PREFIXES,
  PERSON_SESSION_NAMES,
  PERSON_SESSION_PREFIXES,
} from "../src/window-leftovers";

// WHAT THE WINDOW'S OWN STORAGE KEEPS OF ONE PERSON (2026-12-19; src/window-leftovers.ts). Four holds:
//  · forgetting takes exactly the names that are a person's, and leaves the computer's look;
//  · it is done ONCE for a new person, with every picture on the shelf, and never again at a later start of theirs,
//    when the window's names can be another person's;
//  · every name is still spelled by the module that owns it (a renamed one fails here, not in a deleted person's
//    successor's window);
//  · every file of the product that touches the window's storage is said to be a person's or the computer's, so a new
//    one cannot keep something of a person without this list hearing of it.

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../src");
const source = (file: string): string => readFileSync(join(SRC, file), "utf8");

/** A Storage with what a window really holds: only the calls the forgetting uses, and the map to look into. */
function store(entries: Record<string, string>) {
  const held = new Map(Object.entries(entries));
  return {
    held,
    get length() {
      return held.size;
    },
    key: (index: number) => [...held.keys()][index] ?? null,
    getItem: (name: string) => held.get(name) ?? null,
    setItem: (name: string, value: string) => {
      held.set(name, value);
    },
    removeItem: (name: string) => {
      held.delete(name);
    },
  };
}

const COMPUTERS_LOCAL = {
  "vf-godview-appearance-v1": "{}",
  "vf-godview-deck-edge-v1": "12",
  "vf-godview-device-host-v1": "studio",
  "vf-godview-monitor-view-v1": "board",
  "vf-godview-monitor-stage-v1": "{}",
  "vf-godview-prewarm-v1": "off",
  "vf-frame-stats-visible-v1": "true",
  "vf-dark": "1",
  [FORGOTTEN_FOR_NAME]: '["someone-earlier"]',
  // close to a person's name, and not one
  "vf-last-doc-of-nobody": "x",
  "vf.historyish": "x",
};
const COMPUTERS_SESSION = { "vf:switch-arrival": "{}", "vf-made-paneless": "x" };

describe("forgetting what the window kept of one person", () => {
  it("takes every name that is a person's from both stores, and leaves the computer's", () => {
    const local = store({
      ...COMPUTERS_LOCAL,
      "vf-last-doc": "board-of-the-deleted",
      "vf-godview-deck-v1": '{"root":{"sessionId":"s1"}}',
      "vf-run-panes": "[]",
      "vf-terminal-release-v1:s1:exited": "{}",
      "vf-terminal-release-v1:s2:unused": "{}",
      "vibefield.desk.homes.pending.board-of-the-deleted": "[]",
      "vf.history.search.recent": '["what they looked for"]',
      "vf.history.tr-site-icons": "off",
    });
    const session = store({
      ...COMPUTERS_SESSION,
      "vf-window-doc": "board-of-the-deleted",
      "vf-godview-filters-v1": '{"project":"theirs"}',
      "vf-godview-deck-state-v1": "up",
      "vf-plugins-carry": "{}",
      "vf-made-pane\u0000board\u0000pane": "made-1",
    });
    expect(forgetWindowNames({ local, session })).toBe(13);
    expect(Object.fromEntries(local.held)).toEqual(COMPUTERS_LOCAL);
    expect(Object.fromEntries(session.held)).toEqual(COMPUTERS_SESSION);
    // again is nothing
    expect(forgetWindowNames({ local, session })).toBe(0);
  });

  it("a session name is never taken from local storage, nor a local one from the session", () => {
    const local = store({ "vf-window-doc": "x", "vf-godview-filters-v1": "x" });
    const session = store({ "vf-last-doc": "x", "vf.history.search.recent": "x" });
    expect(forgetWindowNames({ local, session })).toBe(0);
    expect(local.held.size + session.held.size).toBe(4);
  });

  it("a store that cannot be had, or refuses, costs only what it holds", () => {
    const session = store({ "vf-window-doc": "x" });
    const refusing = {
      length: 1,
      key: () => {
        throw new Error("storage refused");
      },
      removeItem: () => undefined,
    };
    expect(forgetWindowNames({ local: refusing, session })).toBe(1);
    expect(forgetWindowNames({ local: undefined, session: undefined })).toBe(0);
    expect(session.held.size).toBe(0);
  });
});

describe("once for a new person, and never again", () => {
  const theirs = () => ({
    "vf-last-doc": "a-board",
    "vf-godview-deck-v1": '{"root":{"sessionId":"s1"}}',
    "vf-terminal-release-v1:s1:exited": "{}",
    "vf.history.search.recent": '["what they looked for"]',
  });
  const shelf = () => ({ forgetAll: vi.fn(async () => 3) });

  it("the first window forgets the names and every picture on the shelf, and remembers whom it did it for", async () => {
    const local = store({ ...theirs(), "vf-godview-appearance-v1": "{}" });
    const session = store({ "vf-window-doc": "a-board" });
    const pictures = shelf();
    expect(await forgetPersonBefore("C", { local, session, pictures })).toBe(true);
    expect(Object.fromEntries(local.held)).toEqual({
      "vf-godview-appearance-v1": "{}",
      [FORGOTTEN_FOR_NAME]: '["C"]',
    });
    expect(session.held.size).toBe(0);
    expect(pictures.forgetAll).toHaveBeenCalledOnce();
  });

  it("a later start of that person forgets nothing: the names are another person's by then", async () => {
    const local = store(theirs());
    const session = store({});
    const pictures = shelf();
    await forgetPersonBefore("C", { local, session, pictures });
    // the person at the keyboard went back to somebody else, who worked: the names are theirs now
    for (const [name, value] of Object.entries(theirs())) local.setItem(name, `B's ${value}`);
    session.setItem("vf-window-doc", "B's board");
    // and the window opens for C again, still before they finished setup
    expect(await forgetPersonBefore("C", { local, session, pictures })).toBe(false);
    expect(local.getItem("vf-last-doc")).toBe("B's a-board");
    expect(local.getItem("vf.history.search.recent")).toContain("B's");
    expect(session.getItem("vf-window-doc")).toBe("B's board");
    expect(pictures.forgetAll).toHaveBeenCalledOnce();
  });

  it("each new person is one more id: two of them never undo each other's remembering", async () => {
    const local = store(theirs());
    const session = store({});
    const pictures = shelf();
    await forgetPersonBefore("C", { local, session, pictures });
    await forgetPersonBefore("E", { local, session, pictures });
    expect(pictures.forgetAll).toHaveBeenCalledTimes(2);
    local.setItem("vf-last-doc", "somebody's");
    expect(await forgetPersonBefore("C", { local, session, pictures })).toBe(false);
    expect(await forgetPersonBefore("E", { local, session, pictures })).toBe(false);
    expect(local.getItem("vf-last-doc")).toBe("somebody's");
    expect(JSON.parse(local.getItem(FORGOTTEN_FOR_NAME) ?? "")).toEqual(["C", "E"]);
  });

  it("keeps the newest ids and no more", async () => {
    const local = store({});
    const pictures = shelf();
    for (let n = 0; n < FORGOTTEN_FOR_MAX + 3; n += 1)
      await forgetPersonBefore(`person-${n}`, { local, session: store({}), pictures });
    const kept = JSON.parse(local.getItem(FORGOTTEN_FOR_NAME) ?? "") as string[];
    expect(kept).toHaveLength(FORGOTTEN_FOR_MAX);
    expect(kept.at(-1)).toBe(`person-${FORGOTTEN_FOR_MAX + 2}`);
    expect(kept[0]).toBe("person-3");
  });

  it("a window stopped before the pictures went does it all again at its next start", async () => {
    const local = store(theirs());
    const pictures = {
      forgetAll: vi.fn<() => Promise<number>>().mockRejectedValueOnce(new Error("the window went")),
    };
    await expect(forgetPersonBefore("C", { local, session: store({}), pictures })).rejects.toThrow(
      "the window went",
    );
    expect(local.getItem(FORGOTTEN_FOR_NAME)).toBeNull();
    pictures.forgetAll.mockResolvedValueOnce(2);
    expect(await forgetPersonBefore("C", { local, session: store({}), pictures })).toBe(true);
    expect(pictures.forgetAll).toHaveBeenCalledTimes(2);
    expect(local.getItem(FORGOTTEN_FOR_NAME)).toBe('["C"]');
  });

  it("a list it cannot read is no list: it forgets, and writes a good one", async () => {
    const local = store({ ...theirs(), [FORGOTTEN_FOR_NAME]: "not json" });
    expect(await forgetPersonBefore("C", { local, session: store({}), pictures: shelf() })).toBe(
      true,
    );
    expect(local.getItem(FORGOTTEN_FOR_NAME)).toBe('["C"]');
    expect(local.getItem("vf-last-doc")).toBeNull();
  });
});

describe("each name is its owner's", () => {
  // the owner's file, and the line that spells the name there
  const owners: readonly (readonly [name: string, file: string, spelled: string])[] = [
    ["vf-last-doc", "doc-manager.ts", 'const LAST_DOC_KEY = "vf-last-doc";'],
    ["vf-window-doc", "doc-manager.ts", 'const WINDOW_DOC_KEY = "vf-window-doc";'],
    [
      "vf-godview-deck-v1",
      "godview/deck-restore.ts",
      'export const DECK_STORAGE_KEY = "vf-godview-deck-v1";',
    ],
    ["vf-run-panes", "surfaces/live/desk-live.ts", 'const RUN_PANES_KEY = "vf-run-panes";'],
    [
      "vf-terminal-release-v1:",
      "terminal/release-outbox.ts",
      'const PREFIX = "vf-terminal-release-v1:";',
    ],
    [
      "vibefield.desk.homes.pending.",
      "field/desk/homes/homes.ts",
      "`vibefield.desk.homes.pending.$" + "{docId}`",
    ],
    [
      "vf.history.",
      "history/HistoryRoomView.tsx",
      'export const HISTORY_STORAGE_PREFIX = "vf.history.";',
    ],
    [
      "vf-godview-filters-v1",
      "godview/filter-state.ts",
      'export const GODVIEW_FILTERS_STORAGE_KEY = "vf-godview-filters-v1";',
    ],
    [
      "vf-godview-deck-state-v1",
      "godview/deck-state.ts",
      'export const DECK_STATE_STORAGE_KEY = "vf-godview-deck-state-v1";',
    ],
    ["vf-plugins-carry", "frame/plugins/plugins-carry.ts", 'const CARRY_KEY = "vf-plugins-carry";'],
    [
      "vf-made-pane\u0000",
      "surfaces/live/desk-live.ts",
      'const MADE_SHELF_PREFIX = "vf-made-pane\\u0000";',
    ],
  ];

  it("names every one of them, once", () => {
    expect(owners.map(([name]) => name).sort()).toEqual(
      [
        ...PERSON_LOCAL_NAMES,
        ...PERSON_LOCAL_PREFIXES,
        ...PERSON_SESSION_NAMES,
        ...PERSON_SESSION_PREFIXES,
      ].sort(),
    );
  });

  it.each(owners)("%j is spelled by %s", (_name, file, spelled) => {
    expect(source(file)).toContain(spelled);
  });
});

describe("every file that touches the window's storage is accounted for", () => {
  // "person": it keeps something of the person who uses the window, under a name the list above forgets.
  // "computer": what it keeps is this computer's, whoever sits down.
  const accounted: Record<string, string> = {
    "boot/switch.ts": "computer: the note a switch leaves for the window it is about to become",
    "doc-manager.ts": "person: the last board, and this window's board",
    "field/desk/homes/homes.ts": "person: a board's homes not yet written into it",
    "frame/plugins/plugins-carry.ts": "person: the plugins popup's note across a fresh window",
    "godview/GodviewDeck.tsx": "person: the deck's layout, under deck-restore's name",
    "godview/GodviewOverlay.tsx": "computer: the prewarm switch",
    "godview/deck-appearance.ts": "computer: Godview's look",
    "godview/deck-edge.ts": "computer: where the deck's edge stands",
    "godview/deck-restore.ts":
      "person: the deck's layout. computer: the name this computer's shells call it",
    "godview/deck-state.ts": "person: where the deck was left",
    "godview/filter-state.ts": "person: Godview's filters",
    "godview/last-run.ts": "person: the deck's layout, under deck-restore's name",
    "godview/monitor/monitor-tuning.ts": "computer: the monitor's view and stage",
    "godview/monitor/useMonitorAgents.ts":
      "computer: it says the word in a comment, and keeps nothing",
    "history/HistoryRoomView.tsx": "person: History's room, under its prefix",
    "perf/frame-stats-overlay.ts": "computer: the frame-stats switch",
    "surfaces/live/desk-live.ts": "person: runs' panes, and the pages made for them",
    "terminal/pool/terminal-pool.ts": "person: it hands local storage to the release outbox",
    "theme.ts": "computer: a theme from before the theme was main's",
    "window-leftovers.ts": "the list itself",
  };

  function touching(dir: string, found: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      // the catalog is not the product: its stages keep fixtures of their own
      if (entry.isDirectory()) {
        if (relative(SRC, path) !== "design-system") touching(path, found);
      } else if (
        /\.tsx?$/.test(entry.name) &&
        /\b(?:localStorage|sessionStorage)\b/.test(readFileSync(path, "utf8"))
      ) {
        found.push(relative(SRC, path).split("\\").join("/"));
      }
    }
    return found;
  }

  it("lists them all: a new one is said to be a person's or the computer's before it lands", () => {
    expect(touching(SRC).sort()).toEqual(Object.keys(accounted).sort());
  });
});
