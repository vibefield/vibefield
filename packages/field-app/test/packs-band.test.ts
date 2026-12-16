import { describe, expect, it } from "vitest";
import {
  CATALOG_SHELF,
  CATALOG_UPDATES,
  PACKS_FIXTURE_REMOVED_SNAPSHOT,
  PACKS_FIXTURE_SNAPSHOT,
  PLUGINS_FIXTURE_OUTDATED_SNAPSHOT,
  PLUGINS_FIXTURE_SNAPSHOT,
  withPacks,
} from "../src/design-system/plugins-fixtures";
import { type ActsInput, bandOf, pillOf } from "../src/frame/plugins/packs-band";
import { type Pack, packsOf, thingsOf } from "../src/frame/plugins/packs-model";
import { switchKey } from "../src/frame/plugins/plugins-model";
import {
  INSTALL_WORDS,
  REMOVE_WORDS,
  SWITCH_WORDS,
  UPDATE_WORDS,
} from "../src/frame/plugins/plugins-words";

// MK-S2, MK-S4 (2026-12-16; DESIGN.md §8 "In packs", "The band", "The act", "What a mat needs", "On the pegboard") — what
// the band says of what is picked and what can be done with it, and what a mat's pill needs.

const IDLE: ActsInput = {
  flow: null,
  update: null,
  unmade: new Set(),
  under: new Set(),
  refused: new Map(),
  state: "ready",
  community: false,
  away: false,
  offPegboard: [],
  unlaid: null,
};
const packOf = (id: string, snapshot = PACKS_FIXTURE_SNAPSHOT, catalog = CATALOG_SHELF): Pack => {
  const pack = packsOf({ snapshot, catalog, community: true }).find((one) => one.id === id);
  if (pack === undefined) throw new Error(`no pack ${id}`);
  return pack;
};
const essential = packOf("vibefield.essential");
const at = (pack: Pack, object: string | null) => ({ pack: pack.id, object });

describe("the band (§8 'The band', 'The act')", () => {
  it("says an object's name, its line and what your agents can do, with Put one on the desk and On the pegboard", () => {
    const band = bandOf(essential, at(essential, "desk.note"), IDLE);
    expect(band).toEqual({
      name: "Note",
      line: "A sticky note. Tap it and write.",
      attention: false,
      agents: "Your agents can read it, write on it, mark its words and lay new ones.",
      act: { kind: "lay" },
      peg: { on: true, live: true },
      // the Essential pack's objects have no Details
      details: false,
      note: null,
    });
  });

  it("says how one comes in place of the act and the switch for an object that hangs on no hook", () => {
    const band = bandOf(essential, at(essential, "desk.photo"), IDLE);
    expect([band.act, band.peg]).toEqual([
      { kind: "how", words: "Drop or paste a picture on the desk." },
      null,
    ]);
  });

  it("reads the pegboard's switch from the snapshot's set, and draws none for an older fieldd that keeps none", () => {
    const off = bandOf(essential, at(essential, "desk.note"), {
      ...IDLE,
      offPegboard: ["desk.note"],
    });
    expect(off.peg).toEqual({ on: false, live: true });
    const turning = bandOf(essential, at(essential, "desk.note"), {
      ...IDLE,
      under: new Set([switchKey.peg("desk.note")]),
    });
    expect(turning.peg?.live).toBe(false);
    expect(
      bandOf(essential, at(essential, "desk.note"), { ...IDLE, offPegboard: undefined }).peg,
    ).toBeNull();
    // a refusal is the switch's, in its words
    const refused = bandOf(essential, at(essential, "desk.note"), {
      ...IDLE,
      refused: new Map([
        [
          switchKey.peg("desk.note"),
          { id: essential.id, capability: null, turningOn: false, object: "desk.note" },
        ],
      ]),
    });
    expect(refused.note).toBe(SWITCH_WORDS.refused(false));
  });

  it("offers Details on every pack but the Essential pack", () => {
    const browser = packOf("vibefield.browser-pane");
    expect(bandOf(browser, thingsOf(browser)[0] ?? at(browser, null), IDLE).details).toBe(true);
  });

  it("offers Install on a pack you don't have, one request for one whose files are here, its step while it runs", () => {
    const removed = packOf("vibefield.browser-pane", PACKS_FIXTURE_REMOVED_SNAPSHOT);
    const thing = at(removed, "vibefield.browser-pane");
    expect(bandOf(removed, thing, IDLE).act).toEqual({ kind: "install", live: true, note: null });
    expect(bandOf(removed, thing, IDLE).peg).toBeNull();
    const sent = { ...IDLE, under: new Set([switchKey.one(removed.id)]) };
    expect(bandOf(removed, thing, sent).act).toEqual({
      kind: "step",
      words: INSTALL_WORDS.installing(0),
    });
    expect(bandOf(removed, thing, { ...IDLE, away: true }).act).toMatchObject({
      kind: "install",
      live: false,
    });
    const refused = {
      ...IDLE,
      refused: new Map([
        [
          switchKey.one(removed.id),
          { id: removed.id, capability: null, turningOn: true, as: "install" as const },
        ],
      ]),
    };
    expect(bandOf(removed, thing, refused).note).toBe(INSTALL_WORDS.failed("Browser"));
  });

  it("holds a listed pack's Install while the list is offline or another install was sent, and says why", () => {
    const things = packOf("vibefield.desk-things");
    const thing = thingsOf(things)[0] ?? at(things, null);
    expect(bandOf(things, thing, { ...IDLE, state: "unreachable" }).act).toEqual({
      kind: "install",
      live: false,
      note: INSTALL_WORDS.offline,
    });
    expect(
      bandOf(things, thing, {
        ...IDLE,
        flow: { id: "vibefield.other", at: { step: "installing", objects: 1 } },
      }).act,
    ).toMatchObject({ live: false });
    // one the list says can't run here
    const burndown = packOf("vibefield.burndown");
    expect(bandOf(burndown, thingsOf(burndown)[0] ?? at(burndown, null), IDLE).act).toEqual({
      kind: "needs-newer",
    });
  });

  it("says what is wrong with a pack that isn't working, in its row's words, and its Try again is the act", () => {
    const simulator = packsOf({
      snapshot: PACKS_FIXTURE_SNAPSHOT,
      catalog: null,
      community: null,
      failed: new Set(["vibefield.simulator"]),
    }).find((pack) => pack.id === "vibefield.simulator");
    if (simulator === undefined) throw new Error("no simulator");
    const band = bandOf(simulator, at(simulator, "vibefield.simulator"), IDLE);
    expect([band.line, band.attention, band.act]).toEqual([
      "iOS Simulator isn't working right now",
      // its mat's name takes the dot; the line keeps its ink, as the row's did
      false,
      { kind: "retry", live: true },
    ]);
  });

  it("says a pack with nothing to lay by its line, with Details and no act", () => {
    const kv = packOf("example.kv-service", withPacks(PLUGINS_FIXTURE_SNAPSHOT), CATALOG_SHELF);
    const band = bandOf(kv, at(kv, null), IDLE);
    expect([band.name, band.act, band.peg, band.details]).toEqual([
      "Key-value store",
      { kind: "none" },
      null,
      true,
    ]);
  });

  it("says a lay the desk refused on the band of the thing it was for, and a removal fieldd refused", () => {
    const note = at(essential, "desk.note");
    expect(bandOf(essential, note, { ...IDLE, unlaid: { pick: note, words: "No" } }).note).toBe(
      "No",
    );
    expect(
      bandOf(essential, at(essential, "desk.board"), {
        ...IDLE,
        unlaid: { pick: note, words: "No" },
      }).note,
    ).toBeNull();
    const browser = packOf("vibefield.browser-pane");
    const refused = {
      ...IDLE,
      refused: new Map([
        [
          switchKey.one(browser.id),
          { id: browser.id, capability: null, turningOn: false, as: "remove" as const },
        ],
      ]),
    };
    expect(bandOf(browser, at(browser, "vibefield.browser-pane"), refused).note).toBe(
      REMOVE_WORDS.refused,
    );
  });
});

describe("what a mat needs (§8 'What a mat needs')", () => {
  it("says nothing for a pack that is fine, and nothing ever on the Essential pack's", () => {
    expect(pillOf(essential, IDLE)).toBeNull();
    expect(pillOf(packOf("vibefield.browser-pane"), IDLE)).toBeNull();
  });

  it("says Install on a pack you don't have, and its step while it runs", () => {
    const removed = packOf("vibefield.browser-pane", PACKS_FIXTURE_REMOVED_SNAPSHOT);
    expect(pillOf(removed, IDLE)).toEqual({ words: "Install", press: "install", live: true });
    expect(pillOf(removed, { ...IDLE, under: new Set([switchKey.one(removed.id)]) })).toEqual({
      words: "Installing…",
      press: null,
      live: false,
    });
    // a community pack while community plugins are off says nothing: the tile turns them on
    expect(pillOf(packOf("acme.unlisted"), IDLE)).toBeNull();
  });

  it("says Update on a pack the list holds a newer version of, and Updating… while it runs", () => {
    const notes = packOf(
      "vibefield.notes",
      withPacks(PLUGINS_FIXTURE_OUTDATED_SNAPSHOT),
      CATALOG_UPDATES,
    );
    expect(pillOf(notes, IDLE)).toEqual({ words: "Update", press: "update", live: true });
    expect(
      pillOf(notes, {
        ...IDLE,
        update: { id: notes.id, where: "mat", at: { step: "downloading" } },
      }),
    ).toEqual({ words: "Updating…", press: null, live: false });
    // an update that didn't happen is said on its band, and its pill offers it again
    expect(
      bandOf(notes, thingsOf(notes)[0] ?? at(notes, null), { ...IDLE, unmade: new Set([notes.id]) })
        .note,
    ).toBe(UPDATE_WORDS.failed(notes.title));
  });
});
