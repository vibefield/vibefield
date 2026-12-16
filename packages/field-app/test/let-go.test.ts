// WHAT A WINDOW OWES BEFORE ITS DOCUMENT IS REPLACED OR CLOSED (2026-12-16): the words being written are in the board it
// saved, and the shell is answered in time however far away fieldd is. The real DocManager and persistence controller over
// a real ICE document, its lane a stand-in. board-unsaved-daemon.test.ts holds the same against a real fieldd.
import { defineQuery, Position, PrefabId } from "@vibecook/ice";
import { createNoteTyping, NOTE_INK, NOTE_PROPS, NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { type FielddClient, FielddRpcError } from "@vibefield/fieldd-client";
import type { DocLaneClient } from "@vibefield/fieldd-client/doclane";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocManager, type DocSessionPending } from "../src/doc-manager";
import { bindPersistence } from "../src/field/persistence-controller";
import { buildRegistry, createFieldEngine } from "../src/field-engine";

const cleanup: Array<() => void> = [];
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
  vi.useRealTimers();
});

const client = (status: "ready" | "reconnecting") =>
  ({ status, request: async () => ({}), close: vi.fn() }) as unknown as FielddClient;

/** A board bound to its window; `kept` is every whole save its lane took. */
function open(take: () => Promise<void> = async () => undefined) {
  const kept: Uint8Array[] = [];
  const lane = {
    status: "attached",
    lastPutAt: null,
    put: async (bytes: Uint8Array) => {
      await take();
      kept.push(bytes.slice());
    },
    // whole saves only, so the last one kept is the board
    putUpdate: () => Promise.reject(new FielddRpcError("PRECONDITION_FAILED", "no base")),
    onPush: () => () => undefined,
    onStatusChange: () => () => undefined,
    drain: async () => undefined,
  } as unknown as DocLaneClient;
  const ce = createFieldEngine(buildRegistry());
  cleanup.push(() => ce.dispose());
  ce.docs.create();
  ce.world.sync();
  return { kept, lane, ce };
}

function bind(board: ReturnType<typeof open>, manager: DocManager) {
  const pending = { generation: 0, docId: "d", lane: board.lane } as unknown as DocSessionPending;
  cleanup.push(bindPersistence({ ce: board.ce, manager, pending, lane: board.lane }));
}

describe("a window that lets its board go", () => {
  it.each([
    ["is replaced", (manager: DocManager) => manager.letGoToNext(async () => client("ready"))],
    ["closes", (manager: DocManager) => manager.shutdown()],
  ])("keeps the words still being written as it %s", async (_how, letGo) => {
    const board = open();
    const manager = new DocManager(client("ready"));
    bind(board, manager);
    const { ce } = board;
    const note = ce.ops.spawnWidget(NOTE_TYPE, { x: 0, y: 0, w: 200, h: 200 });
    ce.world.sync();
    const typing = createNoteTyping({
      world: ce.world,
      docs: ce.docs,
      ink: NOTE_INK,
      props: NOTE_PROPS,
    } as unknown as Parameters<typeof createNoteTyping>[0]);
    cleanup.push(
      manager.registerReopen(0, { endInput: () => void typing.end(), export: () => null }),
    );
    typing.begin(note as never);
    typing.input("what I was writing", 18);

    const gone = letGo(manager);
    await vi.advanceTimersByTimeAsync(2_000);
    await gone;

    const again = createFieldEngine(buildRegistry());
    cleanup.push(() => again.dispose());
    expect(again.docs.open(board.kept.at(-1) as Uint8Array).ok).toBe(true);
    again.world.sync();
    const words: Array<string | undefined> = [];
    again.world.query(defineQuery([Position, PrefabId])).each((batch) => {
      for (const row of batch) words.push(again.world.get(batch.entity(row), NOTE_INK)?.text);
    });
    expect(words).toEqual(["what I was writing"]);
  });

  it("answers 'not yet' in time though the way to fieldd takes longer, and takes that way once", async () => {
    const board = open(() => Promise.reject(new FielddRpcError("UNAVAILABLE", "away")));
    const manager = new DocManager(client("reconnecting"));
    bind(board, manager);
    const dial = vi.fn(() => new Promise<FielddClient>(() => undefined));
    const answers: string[] = [];
    for (let ask = 0; ask < 2; ask += 1) {
      void manager.letGoToNext(dial).then(
        () => answers.push("saved"),
        () => answers.push("not yet"),
      );
      await vi.advanceTimersByTimeAsync(11_000); // the shell waits 15 s
      expect(answers).toHaveLength(ask + 1);
    }
    expect(answers).toEqual(["not yet", "not yet"]);
    expect(dial).toHaveBeenCalledTimes(1);
  });
});
