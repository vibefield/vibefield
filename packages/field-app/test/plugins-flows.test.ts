import { Camera, Viewport } from "@vibecook/ice";
import type { FrameView } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  PACKS_FIXTURE_SNAPSHOT,
  PLUGINS_FIXTURE_DOWNLOADS,
  PLUGINS_FIXTURE_ROSTER,
  PLUGINS_FIXTURE_SNAPSHOT,
} from "../src/design-system/plugins-fixtures";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { OUTCOME_WORDS, TARGET_WORDS } from "../src/frame/cards/cards-words";
import { packsOf } from "../src/frame/plugins/packs-model";
import {
  dropCarry,
  keepCarry,
  PLUGINS_CARRY_FRESH_MS,
  takeCarry,
} from "../src/frame/plugins/plugins-carry";
import { type LayDoors, layOnDesk, putOneOnDesk } from "../src/frame/plugins/plugins-lay";
import { removable, removeQuestion } from "../src/frame/plugins/plugins-remove";
import {
  asksFirst,
  removedObjects,
  updateAct,
  versionNewer,
} from "../src/frame/plugins/plugins-updates";
import { REMOVE_WORDS, UPDATE_WORDS } from "../src/frame/plugins/plugins-words";

// The flows under the mats (MK-S1, MK-S2, 2026-12-16; DESIGN.md §8 "In packs"): Remove this pack…'s one question, an
// update's steps and card, the note the window keeps across coming back fresh, and Put one on the desk.

const packOf = (id: string, snapshot = PACKS_FIXTURE_SNAPSHOT) => {
  const pack = packsOf({ snapshot, catalog: null, community: null }).find((one) => one.id === id);
  if (pack === undefined) throw new Error(`no pack ${id}`);
  return pack;
};

describe("Remove this pack… (§8 'Remove'; §9 'Removing')", () => {
  it("stands on every installed pack but the Essential pack", () => {
    expect(removable(packOf("vibefield.browser-pane"))).toBe(true);
    expect(removable(packOf("vibefield.essential"))).toBe(false);
    expect(removable(packOf("example.desk-clock", PLUGINS_FIXTURE_SNAPSHOT))).toBe(false);
  });

  it("asks once what goes and what stays: from all your desktops, or this Mac when it is the only one", () => {
    const browser = packOf("vibefield.browser-pane");
    expect(removeQuestion(browser, PLUGINS_FIXTURE_ROSTER, true)).toBe(
      "Remove Browser? It goes from all your desktops. The ones on your desks stay, and draw as missing until you install it again.",
    );
    const alone = PLUGINS_FIXTURE_ROSTER.filter((device) => device.self);
    expect(removeQuestion(browser, alone, true)).toBe(REMOVE_WORDS.ask("Browser", "this Mac"));
    expect(removeQuestion(browser, alone, false)).toBe(REMOVE_WORDS.ask("Browser", "this PC"));
    // the roster unread: every desktop, for it does go from all of them
    expect(removeQuestion(browser, null, true)).toBe(REMOVE_WORDS.ask("Browser", null));
    // a pack being written is no other desktop's
    const kv = packOf("example.kv-service", PLUGINS_FIXTURE_SNAPSHOT);
    expect(removeQuestion(kv, PLUGINS_FIXTURE_ROSTER, true)).toBe(
      REMOVE_WORDS.ask("Key-value store", "this Mac"),
    );
  });
});

describe("an update (MK-UC; §8 'In packs': Update on its mat, its card on the pack's page)", () => {
  it("compares versions as fieldd does", () => {
    expect(versionNewer("0.7.0", "0.6.1")).toBe(true);
    expect(versionNewer("0.6.1", "0.6.1")).toBe(false);
    expect(versionNewer("1.0.0-beta.1", "0.9.9")).toBe(true);
  });

  it("asks first when fieldd says it can do more, doesn't say, or an object would go missing", () => {
    expect(asksFirst([], [])).toBe(false);
    expect(asksFirst(null, [])).toBe(true);
    expect(asksFirst(["net.outbound"], [])).toBe(true);
    expect(asksFirst([], ["Clock"])).toBe(true);
    const had = PLUGINS_FIXTURE_SNAPSHOT.plugins.find(
      (plugin) => plugin.id === "example.desk-clock",
    );
    if (had === undefined) throw new Error("no clock");
    expect(
      removedObjects(had, { ...had, contributions: { ...had.contributions, objects: [] } }),
    ).toEqual(["Clock"]);
  });

  it("puts its download, its card or Updating… where the act stands on its pack's page, and nothing on another's", () => {
    const record = Object.values(PLUGINS_FIXTURE_DOWNLOADS)[0];
    if (record === undefined) throw new Error("no download");
    expect(updateAct(null, "a", null, true, false)).toBeNull();
    expect(
      updateAct({ id: "a", where: "mat", at: { step: "downloading" } }, "b", null, true, false),
    ).toBeNull();
    expect(
      updateAct({ id: "a", where: "mat", at: { step: "downloading" } }, "a", null, true, false),
    ).toEqual({
      kind: "downloading",
    });
    expect(
      updateAct(
        { id: "a", where: "page", at: { step: "updating", version: "2.0.0" } },
        "a",
        null,
        true,
        false,
      ),
    ).toEqual({ kind: "installing", words: UPDATE_WORDS.updating });
    const card = updateAct(
      {
        id: "a",
        where: "page",
        at: { step: "card", candidate: "c", record, asksFor: [], removes: ["Clock"] },
      },
      "a",
      null,
      true,
      true,
    );
    expect(card).toMatchObject({ kind: "card", live: false, card: { confirm: "Update" } });
  });
});

describe("the window coming back fresh (MK-E6)", () => {
  afterEach(() => sessionStorage.clear());

  it("keeps the pack's page it stood on, or the mats, and reads it once within a minute", () => {
    keepCarry({ page: "vibefield.browser-pane" }, 1000);
    expect(takeCarry(1000 + 5000)).toEqual({ page: "vibefield.browser-pane" });
    expect(takeCarry(1000 + 5000)).toBeNull();
    keepCarry({ page: null }, 1000);
    expect(takeCarry(1000 + PLUGINS_CARRY_FRESH_MS + 1)).toBeNull();
    keepCarry({ page: null }, 1000);
    dropCarry();
    expect(takeCarry(1000)).toBeNull();
  });

  it("reads a note of the tabs' shape as none", () => {
    sessionStorage.setItem(
      "vf-plugins-carry",
      JSON.stringify({ v: 1, at: 1000, page: { id: "x", from: "installed" }, rest: [], done: [] }),
    );
    expect(takeCarry(1000)).toBeNull();
  });
});

// ── Put one on the desk ─────────────────────────────────────────────────────────────────────────────────────────────

/** A desk on a fixture engine: its view's top left is world (100, 50) at 2 screen px a world unit, 1180 × 780 px. */
function deskOf(options: { readonly readOnly?: boolean; readonly throws?: boolean } = {}) {
  const spawned: Array<{ type: string; at: Record<string, unknown> }> = [];
  const selected: unknown[][] = [];
  const desk = {
    engine: {
      world: {
        getResource: (resource: unknown) =>
          resource === Viewport
            ? { w: 1180, h: 780 }
            : resource === Camera
              ? { x: 100, y: 50, zoom: 2 }
              : undefined,
      },
      docs: { current: () => ({ readOnly: options.readOnly ?? false }) },
      catalog: {
        widget: (type: string) =>
          type === "desk.note"
            ? { defaultSize: { w: 220, h: 220 } }
            : type === "vibefield.browser-pane"
              ? { defaultSize: { w: 600, h: 400 }, tray: { label: "Browser", props: { url: "" } } }
              : undefined,
      },
      ops: {
        spawnWidget: (type: string, at: Record<string, unknown>) => {
          if (options.throws === true) throw new Error("the board refused it");
          spawned.push({ type, at });
          return spawned.length;
        },
        setSelection: (entities: unknown[]) => selected.push(entities),
      },
    },
  } as unknown as MountedDesk;
  return { desk, spawned, selected };
}

function doorsOf(view: FrameView, desk: MountedDesk | null, turns = true) {
  const said: string[] = [];
  let now = view;
  const asked: FrameView[] = [];
  const doors: LayDoors = {
    view: () => now,
    toCanvas: async () => {
      asked.push("canvas");
      if (turns) now = "canvas";
    },
    desk: () => desk,
    say: (words) => said.push(words),
  };
  return { doors, said, asked };
}

describe("Put one on the desk (§8 'The act')", () => {
  it("lays one at its own size in the middle of the desk you see, picked, by one spawn", () => {
    const { desk, spawned, selected } = deskOf();
    expect(layOnDesk(desk, "desk.note")).toEqual({ ok: true });
    // the view is 590 × 390 world units from (100, 50): its middle is (395, 245)
    expect(spawned).toEqual([
      { type: "desk.note", at: { x: 395 - 110, y: 245 - 110, w: 220, h: 220 } },
    ]);
    expect(selected).toEqual([[1]]);
  });

  it("refuses on a board this window may not write, on no desk, for a kind the desk doesn't hold, and when ICE throws", () => {
    expect(layOnDesk(deskOf({ readOnly: true }).desk, "desk.note")).toEqual({
      ok: false,
      words: TARGET_WORDS.deskReadOnly,
    });
    expect(layOnDesk(null, "desk.note")).toEqual({ ok: false, words: OUTCOME_WORDS.notPlaced });
    expect(layOnDesk(deskOf().desk, "desk.unknown")).toEqual({
      ok: false,
      words: OUTCOME_WORDS.notPlaced,
    });
    expect(layOnDesk(deskOf({ throws: true }).desk, "desk.note")).toEqual({
      ok: false,
      words: OUTCOME_WORDS.notPlaced,
    });
  });

  it("on Canvas folds the popup once it is laid, and keeps it standing when the desk takes nothing", async () => {
    let folded = 0;
    const laid = deskOf();
    expect(
      await putOneOnDesk("desk.note", () => (folded += 1), doorsOf("canvas", laid.desk).doors),
    ).toEqual({
      ok: true,
    });
    expect(folded).toBe(1);
    const refused = await putOneOnDesk(
      "desk.note",
      () => (folded += 1),
      doorsOf("canvas", deskOf({ readOnly: true }).desk).doors,
    );
    expect([refused.ok, folded]).toEqual([false, 1]);
  });

  it("under another view folds first, turns to Canvas through the frame's door, and lays one there", async () => {
    const laid = deskOf();
    const { doors, asked, said } = doorsOf("godview", laid.desk);
    let folded = 0;
    expect(await putOneOnDesk("desk.note", () => (folded += 1), doors)).toEqual({ ok: true });
    expect([folded, asked, laid.spawned.length, said]).toEqual([1, ["canvas"], 1, []]);
  });

  it("says on the status line why none was laid when the turn to Canvas was refused or the desk went", async () => {
    const refusedTurn = doorsOf("godview", deskOf().desk, false);
    expect(await putOneOnDesk("desk.note", () => undefined, refusedTurn.doors)).toMatchObject({
      ok: false,
    });
    expect(refusedTurn.said).toEqual([OUTCOME_WORDS.notPlaced]);
    const noDesk = doorsOf("history", null);
    await putOneOnDesk("desk.note", () => undefined, noDesk.doors);
    expect(noDesk.said).toEqual([OUTCOME_WORDS.notPlaced]);
  });
});
