// A SAVE THE DRIVE REFUSED, IN THE WINDOW (2026-12-16; DESIGN.md §8 "The status line"). The real persistence controller
// over a real ICE document, its lane a stand-in that refuses as fieldd's does: the board says it is not saved, the save
// is tried again until one lands, and then it says saved. What it replaced: "saving", for as long as nobody edited.
import { type CanvasEngine, defineQuery, Position, PrefabId } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { FielddRpcError } from "@vibefield/fieldd-client";
import type { DocLaneClient, DocLaneStatus } from "@vibefield/fieldd-client/doclane";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBoardStatus, setBoardStatus } from "../src/board-status";
import type { DocManager, DocPersistenceLease, DocSessionPending } from "../src/doc-manager";
import { bindPersistence, SAVE_RETRY_MS } from "../src/field/persistence-controller";
import { buildRegistry, createFieldEngine } from "../src/field-engine";
import { getStatusNotice, resetStatusLineForTest, statusLineSaid } from "../src/frame/status-line";

const refusal = () => new FielddRpcError("UNAVAILABLE", "document storage write failed: ENOSPC");
const UNSAVED = "This field isn't saved yet. Keep this window open while VibeField tries again.";
const UNSAVABLE =
  "This field can't be saved from this window any more. Copy what you need from it, then close the window and open it again.";

/** A lane that takes saves, or refuses them, or is away. */
class Lane {
  status: DocLaneStatus = "attached";
  lastPutAt: number | null = null;
  refuses = false;
  /** refuses with this instead: what fieldd answers for good, or what passes */
  with: () => FielddRpcError = refusal;
  /** refuses edits alone, as fieldd refuses one whose base it lacks */
  refusesEdits = false;
  readonly kept: Array<{ kind: "checkpoint" | "update"; bytes: Uint8Array }> = [];
  asked = 0;
  readonly #listeners = new Set<() => void>();
  #take(kind: "checkpoint" | "update", bytes: Uint8Array) {
    this.asked += 1;
    if (this.status !== "attached")
      return Promise.reject(new FielddRpcError("UNAVAILABLE", "doc lane not attached", true));
    if (this.refuses || (this.refusesEdits && kind === "update"))
      return Promise.reject(this.with());
    this.kept.push({ kind, bytes });
    this.lastPutAt = Date.now();
    return Promise.resolve({ revisionId: "r", byteLength: bytes.byteLength });
  }
  put = (bytes: Uint8Array) => this.#take("checkpoint", bytes);
  putUpdate = (bytes: Uint8Array) => this.#take("update", bytes);
  onPush = () => () => undefined;
  onStatusChange = (fn: () => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };
  goes(status: DocLaneStatus) {
    this.status = status;
    for (const fn of this.#listeners) fn();
  }
}

const widgets = defineQuery([Position, PrefabId]);
function count(ce: CanvasEngine): number {
  let n = 0;
  ce.world.query(widgets).each((batch) => {
    for (const _ of batch) n += 1;
  });
  return n;
}
function edit(ce: CanvasEngine): void {
  ce.ops.spawnWidget(NOTE_TYPE, { x: 40 * count(ce), y: 40, w: 200, h: 200 });
  ce.world.sync();
}

let ce: CanvasEngine;
let lane: Lane;
let lease: DocPersistenceLease;
let unbind: () => void;
/** The state the board's row said, in order, once per change. */
let said: string[];

beforeEach(() => {
  vi.useFakeTimers();
  resetStatusLineForTest();
  setBoardStatus({ state: "live", lastSavedAt: null });
  ce = createFieldEngine(buildRegistry());
  ce.docs.create();
  ce.world.sync();
  lane = new Lane();
  said = [];
  const manager = {
    registerPersistence: (_generation: number, given: DocPersistenceLease) => {
      lease = given;
      return () => undefined;
    },
    stillOwed: () => undefined,
  } as unknown as DocManager;
  unbind = bindPersistence({
    ce,
    manager,
    pending: { generation: 1, docId: "doc" } as DocSessionPending,
    lane: lane as unknown as DocLaneClient,
  });
});
afterEach(() => {
  unbind();
  ce.dispose();
  resetStatusLineForTest();
  vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const note = () => {
  const { state } = getBoardStatus();
  if (said.at(-1) !== state) said.push(state);
};

describe("a save the drive refused", () => {
  it("is said, and tried again with nobody touching the board, until it lands", async () => {
    await pass(1_000); // ICE starts dirty: the first save
    expect(getBoardStatus().state).toBe("live");
    expect(getStatusNotice()).toBeNull(); // an ordinary save says nothing

    lane.refuses = true;
    edit(ce);
    const atEdit = lane.kept.length;
    await pass(1_000);
    expect(getBoardStatus()).toMatchObject({ state: "unsaved", lastSavedAt: lane.lastPutAt });
    expect(getStatusNotice()?.text).toBe(UNSAVED);

    // each try says nothing new, and they come apart
    const asked: number[] = [];
    for (let i = 0; i < 60; i += 1) {
      const before = lane.asked;
      await pass(1_000);
      note();
      if (lane.asked > before) asked.push(i);
    }
    expect(said).toEqual(["unsaved"]);
    expect(asked.length).toBeGreaterThanOrEqual(4);
    expect(asked.length).toBeLessThanOrEqual(6);
    expect(getStatusNotice()?.text).toBe(UNSAVED);
    expect(statusLineSaid().filter((notice) => notice.text === UNSAVED)).toHaveLength(1);
    expect(lane.kept).toHaveLength(atEdit);

    lane.refuses = false;
    await pass(SAVE_RETRY_MS.most);
    expect(getBoardStatus()).toMatchObject({ state: "live", lastSavedAt: lane.lastPutAt });
    expect(getStatusNotice()?.text).toBe("Saved");
    await pass(3_000);
    expect(getStatusNotice()).toBeNull();

    // what landed is the whole board, the refused edit in it
    const last = lane.kept.at(-1);
    expect(last?.kind).toBe("checkpoint");
    const again = createFieldEngine(buildRegistry());
    expect(again.docs.open(last?.bytes as Uint8Array).ok).toBe(true);
    again.world.sync();
    expect(count(again)).toBe(count(ce));
    again.dispose();
    // and nothing is tried once it has
    const settled = lane.asked;
    await pass(120_000);
    expect(lane.asked).toBe(settled);
  });

  it("lands with the next edit, and that ends the tries", async () => {
    await pass(1_000);
    lane.refuses = true;
    edit(ce);
    await pass(1_000);
    expect(getBoardStatus().state).toBe("unsaved");
    lane.refuses = false;
    edit(ce);
    await pass(1_000);
    expect(getBoardStatus().state).toBe("live");
    const settled = lane.asked;
    await pass(120_000);
    expect(lane.asked).toBe(settled);
  });

  it("is not said for an edit fieldd refused and then took whole", async () => {
    await pass(1_000);
    edit(ce);
    await pass(1_000);
    expect(lane.kept.at(-1)?.kind).toBe("update");
    lane.refusesEdits = true;
    edit(ce);
    await pass(1_000);
    expect(lane.kept.at(-1)?.kind).toBe("checkpoint");
    expect(getBoardStatus().state).toBe("live");
    expect(statusLineSaid()).toEqual([]);
  });

  it("refuses a switch and a close as ever, and what it owes leaves with the board", async () => {
    await pass(1_000);
    lane.refuses = true;
    edit(ce);
    await expect(lease.flush()).rejects.toThrow("ENOSPC");
    expect(getBoardStatus().state).toBe("unsaved");
    await expect(lease.close()).rejects.toThrow("ENOSPC");
    await expect(lease.flush()).rejects.toThrow("ENOSPC");
    lane.refuses = false;
    await lease.close(); // the dialog's Retry
    await lease.saved(); // and nobody waits for a board that closed
    expect(getBoardStatus().state).toBe("live");
    lane.refuses = true;
    unbind();
    setBoardStatus({ state: "live", lastSavedAt: null }); // another board's
    const settled = lane.asked;
    await pass(120_000);
    expect(lane.asked).toBe(settled);
    expect(getBoardStatus().state).toBe("live");
  });

  it("is not promised another try when fieldd refused it for good, and nothing is tried but the next edit", async () => {
    await pass(1_000);
    lane.refuses = true;
    edit(ce);
    await pass(1_000);
    expect(getStatusNotice()?.text).toBe(UNSAVED);
    // the board was compacted while this window's lane was away (fieldd's own answer)
    lane.with = () =>
      new FielddRpcError(
        "PRECONDITION_FAILED",
        "checkpoint was built across this document's compacted base; reopen the document",
      );
    await pass(SAVE_RETRY_MS.first * 2);
    expect(getStatusNotice()?.text).toBe(UNSAVABLE);
    expect(getBoardStatus()).toMatchObject({
      state: "unsaved",
      detail: "can't be saved from this window",
    });
    const asked = lane.asked;
    await pass(3_600_000);
    expect(lane.asked).toBe(asked);
    expect(getStatusNotice()?.text).toBe(UNSAVABLE);
    // the lane going and coming back changes nothing of it
    lane.goes("reconnecting");
    setBoardStatus({ state: "live", lastSavedAt: null }); // as DocManager says of a lane that is back
    lane.goes("attached");
    await pass(60_000);
    expect(lane.asked).toBe(asked);
    expect(getBoardStatus().state).toBe("unsaved");
    edit(ce);
    await pass(1_000);
    expect(lane.asked).toBeGreaterThan(asked);
    expect(getStatusNotice()?.text).toBe(UNSAVABLE);
    // and a save that does land ends it
    lane.refuses = false;
    edit(ce);
    await pass(1_000);
    expect(getStatusNotice()?.text).toBe("Saved");
    expect(getBoardStatus().state).toBe("live");
  });

  it("keeps trying for a reply that did not come and a fault inside fieldd", async () => {
    await pass(1_000);
    lane.refuses = true;
    for (const kind of ["TIMEOUT", "INTERNAL", "UNAVAILABLE"]) {
      lane.with = () => new FielddRpcError(kind, "no");
      const asked = lane.asked;
      edit(ce);
      await pass(60_000);
      expect(lane.asked, kind).toBeGreaterThan(asked + 1);
      expect(getStatusNotice()?.text, kind).toBe(UNSAVED);
    }
  });

  it("holds whoever would reload the window until one lands, and no longer", async () => {
    await pass(1_000);
    expect(lease.unsaved()).toBe(false);
    await lease.saved(); // nothing is owed: at once, and nothing is sent
    const settled = lane.asked;
    edit(ce);
    expect(lease.unsaved()).toBe(true); // drawn, and not yet asked to be saved
    lane.refuses = true;
    let done = false;
    const saved = lease.saved().then(() => {
      done = true;
    });
    await pass(600_000);
    expect(done).toBe(false);
    expect(lane.asked).toBeLessThan(settled + 30); // the retries' own beat
    edit(ce); // the window is in use meanwhile
    lane.refuses = false;
    await pass(SAVE_RETRY_MS.most);
    await saved;
    expect(lease.unsaved()).toBe(false);
    const again = createFieldEngine(buildRegistry());
    expect(again.docs.open(lane.kept.at(-1)?.bytes as Uint8Array).ok).toBe(true);
    again.world.sync();
    expect(count(again)).toBe(count(ce));
    again.dispose();
  });

  it("is over with the board: one that was deleted saves nothing more and holds nobody", async () => {
    await pass(1_000);
    lane.refuses = true;
    edit(ce);
    await pass(1_000);
    let released = false;
    void lease.saved().then(() => {
      released = true;
    });
    lease.abandon();
    expect(getStatusNotice()).toBeNull();
    expect(lease.unsaved()).toBe(false);
    await lease.flush(); // the switch away from it
    await pass(0);
    expect(released).toBe(true);
    const settled = lane.asked;
    edit(ce);
    await pass(120_000);
    expect(lane.asked).toBe(settled);
  });

  it("takes its notice away with the board it was about", async () => {
    await pass(1_000);
    lane.refuses = true;
    edit(ce);
    await pass(1_000);
    expect(getStatusNotice()?.text).toBe(UNSAVED);
    unbind();
    expect(getStatusNotice()).toBeNull();
  });
});

describe("a lane that is away", () => {
  it("reads as reconnecting, never as saving, and the save goes the moment it is back", async () => {
    await pass(1_000);
    lane.goes("reconnecting");
    edit(ce);
    await pass(1_000);
    expect(getBoardStatus()).toMatchObject({ state: "detached", detail: "reconnecting" });
    expect(getStatusNotice()).toBeNull(); // the field service says it in its own words
    const asked = lane.asked;
    await pass(60_000);
    expect(lane.asked).toBe(asked); // there is nothing to try
    lane.goes("attached");
    await pass(10);
    expect(getBoardStatus().state).toBe("live");
    expect(lane.kept.at(-1)?.kind).toBe("checkpoint");
  });
});
